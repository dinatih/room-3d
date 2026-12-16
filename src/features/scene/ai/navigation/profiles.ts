import * as THREE from 'three';
import type { AgentProfile } from './obstacles';

/** Measure the torso and shoulder girdle around the root before locomotion. */
export function measureHumanProfile(root: THREE.Object3D, height: number): AgentProfile {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  let radius = 0;
  const vertex = new THREE.Vector3();
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse(node => { if ((node as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(node as THREE.SkinnedMesh); });
  const nude = meshes.filter(m => /nude|naked/i.test(m.name));
  for (const mesh of nude.length ? nude : meshes) {
    mesh.skeleton.update();
    const indices = mesh.geometry.getAttribute('skinIndex'), weights = mesh.geometry.getAttribute('skinWeight');
    const positions = mesh.geometry.getAttribute('position');
    const matrix = inverse.clone().multiply(mesh.matrixWorld);
    for (let i = 0; i < positions.count; i++) {
      let dominant = 0;
      for (let j = 1; j < 4; j++) if (weights.getComponent(i, j) > weights.getComponent(i, dominant)) dominant = j;
      const bone = mesh.skeleton.bones[indices.getComponent(i, dominant)];
      if (!/spine|chest|pelvis|hip|torso|clavicle|collar|shoulder/i.test(bone.userData.humanoidBone ?? bone.name)) continue;
      // Skinning includes the armature's scale, which can differ from the mesh's
      // scale (Xbot embeds a 0.01 mesh transform under a centimetre armature).
      mesh.getVertexPosition(i, vertex).applyMatrix4(matrix);
      // The inverse removes root scale. Apply it once to get scene centimetres.
      radius = Math.max(radius, Math.hypot(vertex.x * root.scale.x, vertex.z * root.scale.z));
    }
  }
  if (!(radius > 0)) throw new Error(`No bind-pose body vertices for ${root.name}`);
  return { radius, height };
}
