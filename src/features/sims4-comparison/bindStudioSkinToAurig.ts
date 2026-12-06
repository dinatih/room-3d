import { Box3, Matrix4, Quaternion, Vector3, type Bone, type Group, type Mesh, type Object3D } from 'three';
import { resolveTargetBoneName } from '../scene/retargeting/boneResolver';
import { palmFrame } from '../scene/retargeting/fingerRestFrames';
import { SIMS4_BONE_NAMES } from '../scene/retargeting/sims4BoneNames';

const NATIVE_ALTERNATES = /^(?:bikini_|body_nude_|body_bare_feet_clothed|body_legs_barefoot|hair_classic|hair_fmv|handgun_)/;

export function bindStudioSkinToAurig(studio: Group, aurig: Group, native: boolean, heightMetres: number, disposeRemovedGeometry = true) {
  function removeMeshes(root: Group, remove: (mesh: Mesh) => boolean) {
    const meshes: Mesh[] = [];
    root.traverse(node => { if ((node as Mesh).isMesh && remove(node as Mesh)) meshes.push(node as Mesh); });
    for (const mesh of meshes) {
      mesh.removeFromParent();
      if (disposeRemovedGeometry) mesh.geometry.dispose();
    }
  }

  if (native) removeMeshes(studio, mesh => NATIVE_ALTERNATES.test(mesh.name));
  removeMeshes(aurig, () => true);

  const bounds = new Box3().setFromObject(studio);
  const height = bounds.max.y - bounds.min.y;
  if (!Number.isFinite(height) || height <= 0) throw new Error('Dimensions du modèle Studio invalides');
  const scale = heightMetres / height;
  const skin = new Matrix4().makeScale(scale, scale, scale);
  skin.elements[13] = -bounds.min.y * scale;
  const display = studio.clone(false);
  display.name = 'StudioSkin';
  display.matrixAutoUpdate = false;
  display.matrix.copy(skin);
  display.add(studio);
  aurig.add(display);
  return { heightMetres, update: createAurigPoseBinder(aurig)(studio) };
}

/** Capture the animation rig's rest pose before the mixer or duo controller starts. */
export function createAurigPoseBinder(aurig: Group) {
  aurig.updateWorldMatrix(true, true);
  const inverse = new Matrix4().copy(aurig.matrixWorld).invert();
  const rest = new Map<string, Matrix4>();
  aurig.traverse(node => {
    if ((node as Bone).isBone) rest.set(node.name, new Matrix4().multiplyMatrices(inverse, node.matrixWorld));
  });
  return (studio: Object3D) => bindPose(studio, aurig, rest);
}

function bindPose(studio: Object3D, aurig: Group, rest: Map<string, Matrix4>) {
  aurig.updateWorldMatrix(true, true);

  const modelInverse = new Matrix4().copy(aurig.matrixWorld).invert();
  const modelMatrix = (node: Object3D, out: Matrix4) => out.multiplyMatrices(modelInverse, node.matrixWorld);
  const matrix = new Matrix4();
  const position = (node: Object3D) => new Vector3().setFromMatrixPosition(modelMatrix(node, matrix));
  const rotation = (node: Object3D, out: Quaternion) => out.setFromRotationMatrix(modelMatrix(node, matrix).extractRotation(matrix));
  const driverPosition = (node: Object3D) => new Vector3().setFromMatrixPosition(rest.get(node.name)!);
  const driverRotation = (node: Object3D) => new Quaternion().setFromRotationMatrix(matrix.extractRotation(rest.get(node.name)!));
  const joints = new Map<Bone, { name: string; driver: Bone }>();
  const studioBones = new Map<string, Bone>();
  for (const [name, auName] of Object.entries(SIMS4_BONE_NAMES)) {
    const sourceName = resolveTargetBoneName(studio, name);
    const bone = sourceName && studio.getObjectByName(sourceName) as Bone | undefined;
    const driver = aurig.getObjectByName(name === 'Hips' ? 'b__Pelvis__' : auName) as Bone | undefined;
    if (bone && driver) {
      joints.set(bone, { name, driver });
      studioBones.set(name, bone);
    }
  }

  const palmAlignments = new Map<string, Quaternion>();
  for (const hand of ['LeftHand', 'RightHand']) {
    const [wrist, index, middle, pinky] = ['', 'Index1', 'Middle1', 'Pinky1'].map(suffix => studioBones.get(hand + suffix));
    if (!wrist || !index || !middle || !pinky) continue;
    const studioPalm = palmFrame(position(wrist), position(index), position(middle), position(pinky));
    const driverPalm = palmFrame(
      driverPosition(joints.get(wrist)!.driver), driverPosition(joints.get(index)!.driver),
      driverPosition(joints.get(middle)!.driver), driverPosition(joints.get(pinky)!.driver),
    );
    palmAlignments.set(hand, driverPalm.multiply(studioPalm.invert()));
  }

  // Walk the Studio hierarchy in parent-first order. The original bind matrices,
  // joint lengths and weights continue to drive every vertex, including clothing.
  const bindings: { bone: Bone; driver: Bone; offset: Quaternion }[] = [];
  studio.traverse(node => {
    const bone = node as Bone;
    const joint = joints.get(bone);
    if (!joint) return;
    const { name, driver } = joint;
    const boneRest = rotation(bone, new Quaternion());
    const sourceRest = driverRotation(driver);
    const palm = palmAlignments.get(name.startsWith('Left') ? 'LeftHand' : 'RightHand');
    let alignment = new Quaternion();
    const finger = name.match(/^(?:Left|Right)Hand(?:Thumb|Index|Middle|Ring|Pinky)([123])$/);
    if (palm && name.endsWith('Hand')) {
      alignment = palm;
    } else if (palm && finger) {
      const segment = Number(finger[1]);
      const chain = name.slice(0, -1);
      const next = studioBones.get(chain + (segment + 1));
      const previous = studioBones.get(chain + (segment - 1));
      const studioTipName = segment === 3 && resolveTargetBoneName(studio, chain + 4);
      const studioTip = studioTipName ? studio.getObjectByName(studioTipName) : undefined;
      const studioEnd = next ?? studioTip;
      // Without a fingertip joint, use the preceding segment's axis in local coordinates.
      const studioAxis = studioEnd
        ? position(studioEnd).sub(position(bone))
        : previous && position(bone).sub(position(previous))
          .applyQuaternion(rotation(previous, new Quaternion()).invert()).applyQuaternion(boneRest);
      const driverAxis = next
        ? driverPosition(joints.get(next)!.driver).sub(driverPosition(driver))
        : previous && driverPosition(driver).sub(driverPosition(joints.get(previous)!.driver))
          .applyQuaternion(driverRotation(joints.get(previous)!.driver).invert()).applyQuaternion(sourceRest);
      if (studioAxis && driverAxis) {
        alignment.setFromUnitVectors(studioAxis.normalize().applyQuaternion(palm), driverAxis.normalize()).multiply(palm);
      }
    } else if (name.endsWith('Arm')) {
      const child = bone.children.find(node => {
        const childJoint = joints.get(node as Bone);
        return childJoint && childJoint.driver.parent === driver && !childJoint.name.endsWith('Twist');
      }) as Bone | undefined;
      if (child) {
        const studioAxis = position(child).sub(position(bone));
        const aurigAxis = driverPosition(joints.get(child)!.driver).sub(driverPosition(driver));
        if (studioAxis.lengthSq() && aurigAxis.lengthSq()) {
          alignment.setFromUnitVectors(studioAxis.normalize(), aurigAxis.normalize());
        }
      }
    }
    const offset = sourceRest.invert().multiply(alignment).multiply(boneRest);
    bindings.push({ bone, driver, offset });
  });
  const hips = bindings.find(({ driver }) => driver.name === 'b__Pelvis__');
  if (!hips || !bindings.some(({ driver }) => driver.name === 'b__Head__')) {
    throw new Error('Bassin ou tête du modèle Studio introuvable');
  }
  const driverHipsRest = new Vector3().setFromMatrixPosition(rest.get(hips.driver.name)!);
  const studioHipsRest = position(hips.bone);
  const parent = new Quaternion();
  const current = new Quaternion();
  const pelvis = new Vector3();
  const inverseParent = new Matrix4();

  return () => {
    aurig.updateWorldMatrix(true, true);
    modelInverse.copy(aurig.matrixWorld).invert();
    pelvis.setFromMatrixPosition(modelMatrix(hips.driver, matrix)).sub(driverHipsRest).add(studioHipsRest);
    inverseParent.copy(modelMatrix(hips.bone.parent!, matrix)).invert();
    hips.bone.position.copy(pelvis.applyMatrix4(inverseParent));
    for (const { bone, driver, offset } of bindings) {
      bone.parent!.updateWorldMatrix(true, false);
      rotation(bone.parent!, parent).invert();
      bone.quaternion.copy(parent.multiply(rotation(driver, current)).multiply(offset));
      bone.updateMatrix();
    }
  };
}
