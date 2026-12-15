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
  const eyeCrop = { center: new Vector3(faceCenter, eye.y + .5 * cm, eye.z), width: 15 * cm };
  const crops = {
    face: { center: new Vector3(faceCenter, (chin.y + eye.y) / 2 + 3.8 * cm, eye.z), width: 30 * cm },
    eyes: eyeCrop,
    lids: eyeCrop,
    lips: { center: new Vector3(faceCenter, mouth.y, mouth.z), width: 10.5 * cm },
  };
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
      eyeRoundness: (shape.eyeRoundness ?? 0) / FACE_RANGE,
      eyeSpacing: (shape.eyeSpacing ?? 0) / FACE_RANGE,
      eyeDepth: (shape.eyeDepth ?? 0) / FACE_RANGE,
      eyeAsymmetry: (shape.eyeAsymmetry ?? 0) / FACE_RANGE,
      lidFold: (shape.lidFold ?? 0) / FACE_RANGE,
      lidHood: (shape.lidHood ?? 0) / FACE_RANGE,
      innerFold: (shape.innerFold ?? 0) / FACE_RANGE,
      browHeight: (shape.browHeight ?? 0) / FACE_RANGE,
      noseWidth: (shape.noseWidth ?? 0) / FACE_RANGE,
      mouthWidth: (shape.mouthWidth ?? 0) / FACE_RANGE,
      lipFullness: (shape.lipFullness ?? 0) / FACE_RANGE,
      lipRoundness: (shape.lipRoundness ?? 0) / FACE_RANGE,
      lipBalance: (shape.lipBalance ?? 0) / FACE_RANGE,
      mouthCorners: (shape.mouthCorners ?? 0) / FACE_RANGE,
      cupidBow: (shape.cupidBow ?? 0) / FACE_RANGE,
      cupidAsymmetry: (shape.cupidAsymmetry ?? 0) / FACE_RANGE,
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
      const eyeSocket = falloff(eyeX, 3.55 * cm) * falloff(eyeY, 3.1 * cm) * eyeFront;
      const eyelidWidth = falloff(eyeX, 2.8 * cm) * eyeFront;
      const lidArch = falloff(eyeX, 2.6 * cm);
      const creaseY = eyeY - (.85 + .67 * lidArch) * cm;
      const lidCrease = falloff(creaseY, .56 * cm) * eyelidWidth;
      const upperLid = falloff(creaseY, 1.2 * cm) * eyelidWidth;
      const innerLid = falloff(eyeX + 1.55 * cm, 1.08 * cm) * falloff(eyeY - .38 * cm, .9 * cm) * eyeFront;
      const browArea = falloff(absX - Math.abs(brow.x - faceCenter), 3.25 * cm)
        * falloff(y - brow.y - .35 * cm, 1.9 * cm) * eyeFront;
      const noseArea = falloff(signedX, 2.55 * cm) * falloff(y - nose.y, 3 * cm) * eyeFront;
      const mouthY = y - mouth.y;
      const mouthArea = falloff(signedX, 4.8 * cm) * falloff(mouthY, 2.3 * cm) * eyeFront;
      const lipCenter = falloff(signedX, 2.6 * cm) * mouthArea;
      const lipCorner = falloff(absX - 2.6 * cm, 1.55 * cm) * falloff(mouthY, 1.35 * cm) * eyeFront;
      const upperLip = falloff(mouthY - .6 * cm, .82 * cm) * eyeFront;
      const cupidPeak = falloff(absX - .87 * cm, .78 * cm) * upperLip;
      const cupidDip = falloff(signedX, .68 * cm) * upperLip;
      const jawArea = falloff(y - chin.y - 1.9 * cm, 3.8 * cm) * front;
      const cheekArea = falloff(y - cheek.y - 2.4 * cm, 3.7 * cm) * front;
      const chinArea = falloff(signedX, 3.7 * cm) * falloff(y - chin.y, 2.5 * cm) * front;

      // Move the eye surfaces and their makeup together. Sculpt the upper fold around the eye socket.
      out.set(
        x + side * (.24 * amount.eyeWidth * eyeX * eyeArea + .67 * cm * amount.eyeSpacing * eyeSocket
          + .18 * cm * amount.innerFold * innerLid)
          + signedX * (.67 * amount.noseWidth * noseArea + .42 * amount.mouthWidth * mouthArea
            + .19 * amount.jaw * jawArea + .13 * amount.cheeks * cheekArea),
        y + ((.55 * amount.eyeOpening + amount.eyeRoundness * (.42 * falloff(eyeX, 1.9 * cm) - .16)) * eyeY
          + .38 * amount.eyeTilt * eyeX) * eyeArea
          + side * .31 * cm * amount.eyeAsymmetry * eyeSocket
          - cm * (.64 * amount.lidHood * upperLid + .32 * amount.innerFold * innerLid)
          + .55 * cm * amount.browHeight * browArea - .75 * cm * amount.chin * chinArea
          + (.58 * amount.lipFullness * mouthY + .52 * amount.lipBalance * Math.abs(mouthY)) * mouthArea
          + .43 * amount.lipRoundness * mouthY * lipCenter + .55 * cm * amount.mouthCorners * lipCorner
          + cm * (amount.cupidBow * (.27 * cupidPeak - .22 * cupidDip) + .27 * amount.cupidAsymmetry * side * cupidPeak),
        z + cm * (.72 * amount.eyeDepth * eyeSocket + .35 * amount.lidHood * upperLid
          - .28 * amount.lidFold * lidCrease + .20 * amount.innerFold * innerLid
          + .22 * amount.lipFullness * mouthArea + .27 * amount.lipRoundness * lipCenter),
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

  return { apply, target, crops };
}
