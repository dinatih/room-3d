import { Bone, SkinnedMesh, Vector3, MathUtils, type BufferGeometry, type Group } from 'three';
import { DEFAULT_FACE_SHAPE, FACE_RANGE, type FaceShape } from './faceShape';

// Compact falloff keeps edits local and avoids a visible edge at the limits of each feature.
function falloff(distance: number, radius: number) {
  return 1 - MathUtils.smoothstep(Math.abs(distance), 0, radius);
}

export function prepareStyleFace(scene: Group) {
  scene.updateMatrixWorld(true);

  function landmark(name: string) {
    const bone = scene.getObjectByName(name);
    if (!(bone instanceof Bone)) throw new Error(`Repère du visage introuvable · ${name}`);
    return bone.getWorldPosition(new Vector3());
  }

  const eye = landmark('b__CAS_L_EyeArea__');
  const otherEye = landmark('b__CAS_R_EyeArea__');
  const brow = landmark('b__L_MidBrow__');
  const cheek = landmark('b__L_Cheek__');
  const nose = landmark('b__CAS_NoseTip__');
  const mouth = landmark('b__mouth_slot');
  const chin = landmark('b__CAS_Chin__');
  // The auRig's eyes are 7.2 cm apart before the character's stature scaling.
  const cm = eye.distanceTo(otherEye) / 7.2;
  const faceCenter = (eye.x + otherEye.x) / 2;
  const target = new Vector3(faceCenter, (brow.y + chin.y) / 2, eye.z);
  const geometries = new Set<BufferGeometry>();
  scene.traverse(object => {
    if (!(object instanceof SkinnedMesh)) return;
    object.frustumCulled = false;
    geometries.add(object.geometry);
  });
  const meshes = [...geometries].flatMap(geometry => {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!;
    if (bounds.max.y < chin.y - 2.5 * cm || bounds.min.y > brow.y + 3 * cm) return [];
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    return [{ position, normal, basePosition: position.clone(), baseNormal: normal.clone() }];
  });
  let applied = DEFAULT_FACE_SHAPE;

  function apply(shape: FaceShape) {
    if (applied === shape) return;
    applied = shape;
    const neutral = Object.values(shape).every(value => value === 0);
    const amount = {
      cheeks: (shape.cheeks ?? 0) / FACE_RANGE,
      jaw: (shape.jaw ?? 0) / FACE_RANGE,
      chin: (shape.chin ?? 0) / FACE_RANGE,
      eyeWidth: (shape.eyeWidth ?? 0) / FACE_RANGE,
      eyeOpening: (shape.eyeOpening ?? 0) / FACE_RANGE,
      eyeTilt: (shape.eyeTilt ?? 0) / FACE_RANGE,
      browHeight: (shape.browHeight ?? 0) / FACE_RANGE,
      noseWidth: (shape.noseWidth ?? 0) / FACE_RANGE,
      mouthWidth: (shape.mouthWidth ?? 0) / FACE_RANGE,
      lipFullness: (shape.lipFullness ?? 0) / FACE_RANGE,
    };

    function deform(x: number, y: number, z: number, out: Vector3) {
      const signedX = x - faceCenter;
      const side = Math.sign(signedX);
      const absX = Math.abs(signedX);
      const eyeX = absX - Math.abs(eye.x - faceCenter);
      const eyeY = y - eye.y;
      const front = MathUtils.smoothstep(z, chin.z - 9 * cm, chin.z - 3 * cm);
      const eyeFront = MathUtils.smoothstep(z, eye.z - cm, eye.z + cm);
      const eyeArea = falloff(eyeX, 3.35 * cm) * falloff(eyeY, 2.5 * cm) * eyeFront;
      const browArea = falloff(absX - Math.abs(brow.x - faceCenter), 3.25 * cm)
        * falloff(y - brow.y - .35 * cm, 1.9 * cm) * eyeFront;
      const noseArea = falloff(signedX, 2.55 * cm) * falloff(y - nose.y, 3 * cm) * eyeFront;
      const mouthY = y - mouth.y;
      const mouthArea = falloff(signedX, 4.8 * cm) * falloff(mouthY, 2.3 * cm) * eyeFront;
      const jawArea = falloff(y - chin.y - 1.9 * cm, 3.8 * cm) * front;
      const cheekArea = falloff(y - cheek.y - 2.4 * cm, 3.7 * cm) * front;
      const chinArea = falloff(signedX, 3.7 * cm) * falloff(y - chin.y, 2.5 * cm) * front;

      // The same deformation moves the eye surface, lids and lashes so makeup stays aligned.
      out.set(
        x + .24 * amount.eyeWidth * side * eyeX * eyeArea
          + signedX * (.67 * amount.noseWidth * noseArea + .42 * amount.mouthWidth * mouthArea
            + .19 * amount.jaw * jawArea + .13 * amount.cheeks * cheekArea),
        y + (.55 * amount.eyeOpening * eyeY + .31 * amount.eyeTilt * eyeX) * eyeArea
          + .55 * cm * amount.browHeight * browArea - .75 * cm * amount.chin * chinArea
          + .58 * amount.lipFullness * mouthY * mouthArea,
        z + .22 * cm * amount.lipFullness * mouthArea,
      );
    }

    const deformed = new Vector3();
    const dx = new Vector3();
    const dy = new Vector3();
    const dz = new Vector3();
    const transformedNormal = new Vector3();
    const cross = new Vector3();
    const normalSample = .005 * cm;
    for (const { position, normal, basePosition, baseNormal } of meshes) {
      for (let i = 0; i < position.count; i++) {
        const x = basePosition.getX(i);
        const y = basePosition.getY(i);
        const z = basePosition.getZ(i);
        const nx = baseNormal.getX(i);
        const ny = baseNormal.getY(i);
        const nz = baseNormal.getZ(i);
        if (neutral) {
          position.setXYZ(i, x, y, z);
          normal.setXYZ(i, nx, ny, nz);
          continue;
        }
        deform(x, y, z, deformed);
        position.setXYZ(i, deformed.x, deformed.y, deformed.z);
        // The inverse transpose of the local deformation keeps the authored UV seams smooth.
        deform(x + normalSample, y, z, dx);
        deform(x, y + normalSample, z, dy);
        deform(x, y, z + normalSample, dz);
        dx.sub(deformed);
        dy.sub(deformed);
        dz.sub(deformed);
        transformedNormal.crossVectors(dy, dz).multiplyScalar(nx)
          .addScaledVector(cross.crossVectors(dz, dx), ny)
          .addScaledVector(cross.crossVectors(dx, dy), nz).normalize();
        normal.setXYZ(i, transformedNormal.x, transformedNormal.y, transformedNormal.z);
      }
      position.needsUpdate = true;
      normal.needsUpdate = true;
    }
  }

  return { apply, target };
}
