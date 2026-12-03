import * as THREE from 'three';
import { getTriangleHitPointInfo, MeshBVH } from 'three-mesh-bvh';

const surfaces = new WeakMap<THREE.BufferGeometry, MeshBVH>();
// Same finished fabric clearance as the Native sportswear collider.
const FABRIC_CLEARANCE_METRES = 0.0024;

/** Fit in bind space, before either skeleton moves. Keep loose fabric at its original distance. */
export function fitAstraGarment(garment: THREE.SkinnedMesh, body: THREE.SkinnedMesh): THREE.BufferGeometry {
  const skin = body.geometry;
  let surface = surfaces.get(skin);
  if (!surface) {
    surface = new MeshBVH(skin, { indirect: true });
    surfaces.set(skin, surface);
  }
  const morphName = 'Galbe Classic 2';
  const morphIndex = body.morphTargetDictionary?.[morphName];
  const bodyDelta = morphIndex === undefined ? undefined : skin.morphAttributes.position?.[morphIndex];
  if (!bodyDelta || !skin.morphTargetsRelative) throw new Error('Galbe Astra introuvable');
  const geometry = garment.geometry.clone();
  const positions = geometry.getAttribute('position');
  const morph = new THREE.Float32BufferAttribute(new Float32Array(positions.count * 3), 3);
  const bodyJoints = skin.getAttribute('skinIndex');
  const bodyWeights = skin.getAttribute('skinWeight');
  const garmentJoints = geometry.getAttribute('skinIndex');
  const garmentWeights = geometry.getAttribute('skinWeight');
  const jointWeights = new Map<number, number>();
  const toBody = body.bindMatrix.clone().invert().multiply(garment.bindMatrix);
  const toGarment = toBody.clone().invert();
  const deltaTransform = new THREE.Matrix3().setFromMatrix4(toGarment);
  const point = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const hit = { point: new THREE.Vector3(), faceIndex: 0, distance: 0 };
  const triangle = {
    face: { a: 0, b: 0, c: 0, materialIndex: 0, normal: new THREE.Vector3() },
    uv: new THREE.Vector2(), barycoord: new THREE.Vector3(),
  };
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i).applyMatrix4(toBody);
    if (!surface.closestPointToPoint(point, hit)) throw new Error('Surface Astra vide');
    const { face, barycoord } = getTriangleHitPointInfo(hit.point, skin, hit.faceIndex, triangle);
    const gap = offset.subVectors(point, hit.point).dot(face.normal);
    point.addScaledVector(face.normal, Math.max(0, FABRIC_CLEARANCE_METRES - gap)).applyMatrix4(toGarment);
    positions.setXYZ(i, point.x, point.y, point.z);
    delta.fromBufferAttribute(bodyDelta, face.a).multiplyScalar(barycoord.x)
      .addScaledVector(offset.fromBufferAttribute(bodyDelta, face.b), barycoord.y)
      .addScaledVector(offset.fromBufferAttribute(bodyDelta, face.c), barycoord.z)
      .applyMatrix3(deltaTransform);
    morph.setXYZ(i, delta.x, delta.y, delta.z);

    // Use Astra's hip and shoulder weights at the same surface sample as the morph.
    jointWeights.clear();
    for (const [vertex, fraction] of [[face.a, barycoord.x], [face.b, barycoord.y], [face.c, barycoord.z]]) {
      for (let slot = 0; slot < bodyWeights.itemSize; slot++) {
        const weight = bodyWeights.getComponent(vertex, slot) * fraction;
        if (weight <= 0) continue;
        const joint = bodyJoints.getComponent(vertex, slot);
        jointWeights.set(joint, (jointWeights.get(joint) ?? 0) + weight);
      }
    }
    const influences = [...jointWeights].sort((a, b) => b[1] - a[1]).slice(0, garmentWeights.itemSize);
    const total = influences.reduce((sum, entry) => sum + entry[1], 0);
    if (!total) throw new Error('Sommet du vêtement sans influence sur Astra');
    for (let slot = 0; slot < garmentWeights.itemSize; slot++) {
      const [joint, weight] = influences[slot] ?? [0, 0];
      garmentJoints.setComponent(i, slot, joint);
      garmentWeights.setComponent(i, slot, weight / total);
    }
  }
  morph.name = morphName;
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = [morph];
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
