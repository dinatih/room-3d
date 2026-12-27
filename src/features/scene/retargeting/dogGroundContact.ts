import { Matrix4, Vector3, type Object3D, type SkinnedMesh } from 'three';

/**
 * Measure the lowest point of the posed skin in the actor's local space.
 * With attached skinning, the mesh's world matrix cancels its own
 * bindMatrixInverse after deformation.
 */
export function createDogGroundContact(scene: Object3D) {
  const surfaces: Array<{
    mesh: SkinnedMesh;
    points: Float32Array;
    joints: Uint16Array;
    weights: Float32Array;
    verticalRows: Float32Array;
  }> = [];
  const point = new Vector3();
  scene.traverse(object => {
    const mesh = object as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    if (mesh.bindMode !== 'attached') throw new Error('Canine floor contact requires attached skinning');
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    const points = new Float32Array(position.count * 3);
    const joints = new Uint16Array(position.count * 4);
    const weights = new Float32Array(joints.length);
    for (let vertex = 0; vertex < position.count; vertex++) {
      point.fromBufferAttribute(position, vertex).applyMatrix4(mesh.bindMatrix).toArray(points, vertex * 3);
      for (let influence = 0; influence < 4; influence++) {
        const index = vertex * 4 + influence;
        joints[index] = skinIndex.getComponent(vertex, influence) * 4;
        weights[index] = skinWeight.getComponent(vertex, influence);
      }
    }
    surfaces.push({ mesh, points, joints, weights, verticalRows: new Float32Array(mesh.skeleton.bones.length * 4) });
  });
  if (!surfaces.length) throw new Error('Dog floor contact requires a skinned mesh');

  const actorInverse = new Matrix4();
  const jointMatrix = new Matrix4();
  return (actor: Object3D, restOffset: number) => {
    scene.position.y = restOffset;
    actor.updateWorldMatrix(true, true);
    actorInverse.copy(actor.matrixWorld).invert();
    let lowest = Infinity;
    for (const { mesh, points, joints, weights, verticalRows } of surfaces) {
      const { bones, boneInverses } = mesh.skeleton;
      for (let joint = 0; joint < bones.length; joint++) {
        const m = jointMatrix.multiplyMatrices(actorInverse, bones[joint].matrixWorld).multiply(boneInverses[joint]).elements;
        const row = joint * 4;
        verticalRows[row] = m[1];
        verticalRows[row + 1] = m[5];
        verticalRows[row + 2] = m[9];
        verticalRows[row + 3] = m[13];
      }
      for (let p = 0, influence = 0; p < points.length; p += 3) {
        const x = points[p], y = points[p + 1], z = points[p + 2];
        let height = 0;
        for (let end = influence + 4; influence < end; influence++) {
          const row = joints[influence];
          height += weights[influence] * (verticalRows[row] * x + verticalRows[row + 1] * y + verticalRows[row + 2] * z + verticalRows[row + 3]);
        }
        lowest = Math.min(lowest, height);
      }
    }
    scene.position.y = restOffset + Math.max(0, -lowest);
  };
}
