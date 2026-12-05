import { Box3, Matrix3, Matrix4, Quaternion, Skeleton, SkinnedMesh, Vector3, type Bone, type Group, type Object3D } from 'three';
import { resolveTargetBoneName } from '../scene/retargeting/boneResolver';
import { SIMS4_BONE_NAMES } from '../scene/retargeting/sims4BoneNames';

const NATIVE_ALTERNATES = /^(?:bikini_|body_nude_|body_bare_feet_clothed|body_legs_barefoot|hair_classic|hair_fmv|handgun_)/;
const jointPosition = (matrix: Matrix4) => new Vector3().setFromMatrixPosition(matrix);

export function bindStudioSkinToAurig(source: Group, target: Group, native: boolean): Group {
  source.updateMatrixWorld(true);
  target.updateMatrixWorld(true);
  const targetMeshes: SkinnedMesh[] = [];
  target.traverse(node => { if ((node as SkinnedMesh).isSkinnedMesh) targetMeshes.push(node as SkinnedMesh); });
  const rig = targetMeshes[0]?.skeleton;
  if (!rig) throw new Error('Squelette auRig introuvable');
  const sourceMeshes: SkinnedMesh[] = [];
  source.traverse(node => {
    if ((node as SkinnedMesh).isSkinnedMesh && !(native && NATIVE_ALTERNATES.test(node.name))) sourceMeshes.push(node as SkinnedMesh);
  });
  const height = (meshes: SkinnedMesh[]) => meshes.reduce((box, mesh) => box.expandByObject(mesh), new Box3()).getSize(new Vector3()).y;
  const scale = height(targetMeshes) / height(sourceMeshes);
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Dimensions de la peau à convertir invalides');

  const joints = new Map<Object3D, Bone>();
  for (const [name, auName] of Object.entries(SIMS4_BONE_NAMES)) {
    const sourceName = resolveTargetBoneName(source, name);
    const from = sourceName && source.getObjectByName(sourceName) as Bone | undefined;
    const to = rig.getBoneByName(name === 'Hips' ? 'b__Pelvis__' : auName);
    // Native can resolve its upper arm as a clavicle and its upper chest as two spine joints.
    if (from && to) joints.set(from, to);
  }
  const headName = resolveTargetBoneName(source, 'Head');
  const head = headName && source.getObjectByName(headName);
  if (!head || !joints.has(head)) throw new Error('Tête du modèle Studio introuvable');

  const targetRest = new Map(rig.bones.map((bone, index) => [bone, rig.boneInverses[index]]));
  for (const mesh of targetMeshes) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
  }

  for (const mesh of sourceMeshes) {
    const { bones, boneInverses } = mesh.skeleton;
    const rest = new Map<Object3D, Vector3>(bones.map((bone, index) => [bone, jointPosition(boneInverses[index].clone().invert())]));
    const hips = rig.getBoneByName('b__Pelvis__')!;
    const mapped: Bone[] = [];
    const fits: Matrix4[] = [];
    for (const bone of bones) {
      let ancestor: Object3D | null = bone;
      while (ancestor && !joints.has(ancestor)) ancestor = ancestor.parent;
      const destination = (ancestor && joints.get(ancestor)) || hips;
      mapped.push(destination);

      let face = ancestor;
      while (face && face !== head) face = face.parent;
      const anchor: Object3D = face === head ? head : ancestor ?? bone;
      const pivot = rest.get(anchor)!;
      const targetAnchor = joints.get(anchor) ?? hips;
      const point = jointPosition(targetRest.get(targetAnchor)!.clone().invert());
      const rotation = new Quaternion();
      // Use the nearest mapped child on each limb to turn the source bind pose into auRig.
      const end = anchor !== head && bones.find(child => joints.get(child)?.parent === targetAnchor && child.parent === anchor);
      if (end) {
        const from = rest.get(end)!.clone().sub(pivot);
        const to = jointPosition(targetRest.get(joints.get(end)!)!.clone().invert()).sub(point);
        if (from.lengthSq() && to.lengthSq()) rotation.setFromUnitVectors(from.normalize(), to.normalize());
      }
      fits.push(new Matrix4().compose(point, rotation, new Vector3().setScalar(scale))
        .multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z)).multiply(mesh.bindMatrix));
    }

    const geometry = mesh.geometry;
    const { position, normal, skinIndex, skinWeight } = geometry.attributes;
    const blend = new Matrix4();
    const normalMatrix = new Matrix3();
    const vector = new Vector3();
    for (let vertex = 0; vertex < position.count; vertex++) {
      blend.elements.fill(0);
      for (let slot = 0; slot < skinWeight.itemSize; slot++) {
        const weight = skinWeight.getComponent(vertex, slot);
        if (!weight) continue;
        const fit = fits[skinIndex.getComponent(vertex, slot)].elements;
        for (let i = 0; i < 16; i++) blend.elements[i] += weight * fit[i];
      }
      vector.fromBufferAttribute(position, vertex).applyMatrix4(blend);
      position.setXYZ(vertex, vector.x, vector.y, vector.z);
      vector.fromBufferAttribute(normal, vertex).applyNormalMatrix(normalMatrix.getNormalMatrix(blend));
      normal.setXYZ(vertex, vector.x, vector.y, vector.z);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const rebinding = new SkinnedMesh(geometry, mesh.material);
    rebinding.name = mesh.name;
    rebinding.bind(new Skeleton(mapped, mapped.map(bone => targetRest.get(bone)!)), new Matrix4());
    target.add(rebinding);
  }
  return target;
}
