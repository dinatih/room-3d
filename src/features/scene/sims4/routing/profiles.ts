import * as THREE from 'three';
import type { AgentProfile } from './obstacles';

const DOWN = new THREE.Vector3(0, -1, 0);
const TORSO_BONE_PATTERN = /spine|chest|pelvis|hip|torso|clavicle|collar/i;
const SIMS_ARM_PATTERN = /^b__([LR])_(UpperArm|ShoulderTwist)__$/i;
const SIMS_FOREARM_PATTERN = /^b__([LR])_Forearm__$/i;

interface ArmAxis {
  pivot: THREE.Vector3;
  toDown: THREE.Quaternion;
}

function armSideForBone(bone: THREE.Bone): 'L' | 'R' | undefined {
  const name = bone.userData.humanoidBone ?? bone.name;
  const sims = SIMS_ARM_PATTERN.exec(name);
  if (sims) return sims[1].toUpperCase() as 'L' | 'R';
  if (/^Left(?:Arm|ArmTwist|UpperArm)$/i.test(name)) return 'L';
  if (/^Right(?:Arm|ArmTwist|UpperArm)$/i.test(name)) return 'R';
  return undefined;
}

function buildArmAxes(bones: THREE.Bone[], rootInverse: THREE.Matrix4): Partial<Record<'L' | 'R', ArmAxis>> {
  const upperArms: Partial<Record<'L' | 'R', THREE.Bone>> = {};
  const forearms: Partial<Record<'L' | 'R', THREE.Bone>> = {};
  for (const bone of bones) {
    const name = bone.userData.humanoidBone ?? bone.name;
    const simsUpper = /^b__([LR])_UpperArm__$/i.exec(name);
    if (simsUpper) upperArms[simsUpper[1].toUpperCase() as 'L' | 'R'] = bone;
    else if (/^Left(?:Arm|UpperArm)$/i.test(name)) upperArms.L = bone;
    else if (/^Right(?:Arm|UpperArm)$/i.test(name)) upperArms.R = bone;

    const simsFore = SIMS_FOREARM_PATTERN.exec(name);
    if (simsFore) forearms[simsFore[1].toUpperCase() as 'L' | 'R'] = bone;
    else if (/^LeftForeArm$/i.test(name)) forearms.L = bone;
    else if (/^RightForeArm$/i.test(name)) forearms.R = bone;
  }
  const axes: Partial<Record<'L' | 'R', ArmAxis>> = {};
  for (const side of ['L', 'R'] as const) {
    const upper = upperArms[side];
    const fore = forearms[side];
    if (!upper || !fore) continue;
    const pivot = new THREE.Vector3().setFromMatrixPosition(upper.matrixWorld).applyMatrix4(rootInverse);
    const elbow = new THREE.Vector3().setFromMatrixPosition(fore.matrixWorld).applyMatrix4(rootInverse);
    const armDir = elbow.sub(pivot);
    if (armDir.lengthSq() === 0) continue;
    armDir.normalize();
    axes[side] = { pivot, toDown: new THREE.Quaternion().setFromUnitVectors(armDir, DOWN) };
  }
  return axes;
}

/** Measure the standing torso and shoulder girdle around the root before locomotion. */
export function measureHumanProfile(root: THREE.Object3D, height: number): AgentProfile {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  let radius = 0;
  const vertex = new THREE.Vector3();
  const relative = new THREE.Vector3();
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse(node => { if ((node as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(node as THREE.SkinnedMesh); });
  const nude = meshes.filter(m => /nude|naked/i.test(m.name));
  for (const mesh of nude.length ? nude : meshes) {
    mesh.skeleton.update();
    const armAxes = buildArmAxes(mesh.skeleton.bones, inverse);
    const indices = mesh.geometry.getAttribute('skinIndex'), weights = mesh.geometry.getAttribute('skinWeight');
    const positions = mesh.geometry.getAttribute('position');
    const matrix = inverse.clone().multiply(mesh.matrixWorld);
    for (let i = 0; i < positions.count; i++) {
      let dominant = 0;
      for (let j = 1; j < 4; j++) if (weights.getComponent(i, j) > weights.getComponent(i, dominant)) dominant = j;
      const bone = mesh.skeleton.bones[indices.getComponent(i, dominant)];
      const boneName = bone.userData.humanoidBone ?? bone.name;
      const isTorso = TORSO_BONE_PATTERN.test(boneName);
      const armSide = !isTorso ? armSideForBone(bone) : undefined;
      const armAxis = armSide ? armAxes[armSide] : undefined;
      if (!isTorso && !armAxis) continue;
      // Skinning includes the armature's scale, which can differ from the mesh's
      // scale (Xbot embeds a 0.01 mesh transform under a centimetre armature).
      mesh.getVertexPosition(i, vertex).applyMatrix4(matrix);
      // Rotate A-pose upper-arm/deltoid skin down to the standing arm axis so
      // shoulders clear walls without inflating the body to the A-pose span.
      if (armAxis) {
        relative.copy(vertex).sub(armAxis.pivot).applyQuaternion(armAxis.toDown).add(armAxis.pivot);
        vertex.copy(relative);
      }
      // The inverse removes root scale. Apply it once to get scene centimetres.
      radius = Math.max(radius, Math.hypot(vertex.x * root.scale.x, vertex.z * root.scale.z));
    }
  }
  if (!(radius > 0)) throw new Error(`No bind-pose body vertices for ${root.name}`);
  return { radius, height };
}
