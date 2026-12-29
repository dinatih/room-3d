import * as THREE from 'three';

export const DEFAULT_SIMS4_CARTOON_FACE = {
  cartoonFaces: false,
  cartoonFaceIntensity: 1,
};

export type Sims4CartoonFaceSettings = typeof DEFAULT_SIMS4_CARTOON_FACE;

const REQUIRED_BONES = [
  'b__L_Eye__',
  'b__R_Eye__',
  'b__CAS_L_EyeArea__',
  'b__CAS_R_EyeArea__',
  'b__L_MidBrow__',
  'b__CAS_NoseTip__',
  'b__mouth_slot',
  'b__L_Mouth__',
  'b__CAS_Chin__',
] as const;

const REFERENCE_FACE_HEIGHT_CM = 9.97;
const JACOBIAN_EPS_CM = 0.005;
const IRIS_UV_GAIN = 0.34;

function smoothstep(t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

function gauss2(dx: number, dy: number, rx: number, ry: number): number {
  const u = dx / rx;
  const v = dy / ry;
  return Math.exp(-(u * u + v * v));
}

function bindPoseBonePositionCm(skeleton: THREE.Skeleton, boneIndex: number, inverse: THREE.Matrix4, out: THREE.Vector3): THREE.Vector3 {
  inverse.copy(skeleton.boneInverses[boneIndex]).invert();
  return out.setFromMatrixPosition(inverse).multiplyScalar(100);
}

function collectEyeVertices(
  joints: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  weights: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  boneIndex: number,
): number[] {
  const indices: number[] = [];
  for (let i = 0; i < joints.count; i++) {
    if (
      (joints.getX(i) === boneIndex && weights.getX(i) > 0.5)
      || (joints.getY(i) === boneIndex && weights.getY(i) > 0.5)
      || (joints.getZ(i) === boneIndex && weights.getZ(i) > 0.5)
      || (joints.getW(i) === boneIndex && weights.getW(i) > 0.5)
    ) {
      indices.push(i);
    }
  }
  return indices;
}

export interface Sims4CartoonFaceBinding {
  apply(settings: Sims4CartoonFaceSettings): void;
  dispose(): void;
}

/**
 * Attach a smooth, bag-free cartoon face morph target (larger tall eyes, lifted brows,
 * softer nose/chin, subtle smile) and matching iris UV zoom to a Sims 4 head mesh.
 *
 * Uses the skeleton's inverse bind matrices so the deformation is identical regardless
 * of actor scale (1 in comparator, 100 in Studio) or current animation pose.
 */
export function bindSims4CartoonFace(rig: THREE.Object3D): Sims4CartoonFaceBinding | null {
  let targetMesh: THREE.SkinnedMesh | null = null;
  let eyeLIndices: number[] = [];
  let eyeRIndices: number[] = [];
  const boneIndices = new Map<string, number>();

  rig.traverse(object => {
    if (targetMesh) return;
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || Array.isArray(mesh.material) || mesh.material.name !== 'Sims4_Body_Mat') return;
    const skeleton = mesh.skeleton;
    if (!skeleton) return;
    const indexByName = new Map(skeleton.bones.map((bone, index) => [bone.name, index]));
    if (!REQUIRED_BONES.every(name => indexByName.has(name))) return;
    const joints = mesh.geometry.getAttribute('skinIndex');
    const weights = mesh.geometry.getAttribute('skinWeight');
    if (!joints || !weights) return;
    const left = collectEyeVertices(joints, weights, indexByName.get('b__L_Eye__')!);
    const right = collectEyeVertices(joints, weights, indexByName.get('b__R_Eye__')!);
    if (left.length === 0 || right.length === 0) return;

    targetMesh = mesh;
    eyeLIndices = left;
    eyeRIndices = right;
    for (const name of REQUIRED_BONES) boneIndices.set(name, indexByName.get(name)!);
  });

  if (!targetMesh) return null;
  const mesh: THREE.SkinnedMesh = targetMesh;
  const baseGeometry = mesh.geometry;
  const posAttr = baseGeometry.getAttribute('position');
  const normAttr = baseGeometry.getAttribute('normal');
  const uvAttr = baseGeometry.getAttribute('uv');
  if (!posAttr || !normAttr || !uvAttr) return null;

  const inv = new THREE.Matrix4();
  const landmark = (name: string) => bindPoseBonePositionCm(mesh.skeleton, boneIndices.get(name)!, inv, new THREE.Vector3());

  const eyeLArea = landmark('b__CAS_L_EyeArea__');
  const eyeRArea = landmark('b__CAS_R_EyeArea__');
  const eyeX = 0.5 * (Math.abs(eyeLArea.x) + Math.abs(eyeRArea.x));
  const eyeY = 0.5 * (eyeLArea.y + eyeRArea.y);
  const browY = landmark('b__L_MidBrow__').y;
  const noseTip = landmark('b__CAS_NoseTip__');
  const mouthSlot = landmark('b__mouth_slot');
  const cornerX = Math.abs(landmark('b__L_Mouth__').x);
  const chin = landmark('b__CAS_Chin__');
  const k = Math.max(eyeY - chin.y, 8) / REFERENCE_FACE_HEIGHT_CM;

  // Compute left eyeball center and UV island bounds in mesh-local bind space.
  let ballCx = 0;
  let ballCy = 0;
  let maxZ = -Infinity;
  let uvMinU = Infinity;
  let uvMaxU = -Infinity;
  let uvMinV = Infinity;
  let uvMaxV = -Infinity;
  for (const i of eyeLIndices) {
    ballCx += posAttr.getX(i) * 100;
    ballCy += posAttr.getY(i) * 100;
    const z = posAttr.getZ(i) * 100;
    if (z > maxZ) maxZ = z;
    const u = uvAttr.getX(i);
    const v = uvAttr.getY(i);
    if (u < uvMinU) uvMinU = u;
    if (u > uvMaxU) uvMaxU = u;
    if (v < uvMinV) uvMinV = v;
    if (v > uvMaxV) uvMaxV = v;
  }
  ballCx /= eyeLIndices.length;
  ballCy /= eyeLIndices.length;
  const ballCz = maxZ - 0.8 * k;
  const irisCenterU = 0.5 * (uvMinU + uvMaxU);
  const irisCenterV = 0.5 * (uvMinV + uvMaxV);

  const isEye = new Uint8Array(posAttr.count);
  for (const i of eyeLIndices) isEye[i] = 1;
  for (const i of eyeRIndices) isEye[i] = 1;

  // Precomputed constants for the smooth C-infinity Gaussian cartoon face field.
  const eyeW = 0.28;
  const eyeH = 0.48;
  const eyeSep = 0.14 * k;
  const eyeDrop = 0.10 * k;
  const browUp = 0.36 * k;
  const noseScale = -0.14;
  const noseUp = 0.12 * k;
  const chinShort = 0.18 * k;
  const chinNarrow = -0.06;
  const smile = 0.16 * k;

  const evalOffset = (x: number, y: number, z: number, out: [number, number, number]) => {
    const ax = Math.abs(x);
    const eyeFront = smoothstep((z - (ballCz - 3.6 * k)) / (2.8 * k));
    const bridgeClear = smoothstep((ax - 0.55 * k) / (1.35 * k));
    // Deform outer eye corners smoothly with the eyeball to prevent sclera clipping.
    const templeClear = 1 - smoothstep((ax - 6.6 * k) / (1.8 * k));

    const dxL = x - ballCx;
    const dxR = x + ballCx;
    const dyE = y - ballCy;
    const gL = gauss2(dxL, dyE, 2.75 * k, 2.15 * k) * eyeFront * bridgeClear * templeClear;
    const gR = gauss2(dxR, dyE, 2.75 * k, 2.15 * k) * eyeFront * bridgeClear * templeClear;
    const gSum = gL + gR;

    const bL = gauss2(x - eyeX, y - browY, 2.7 * k, 1.35 * k) * eyeFront * bridgeClear;
    const bR = gauss2(x + eyeX, y - browY, 2.7 * k, 1.35 * k) * eyeFront * bridgeClear;

    const noseFront = smoothstep((z - (noseTip.z - 3.8 * k)) / (2.6 * k));
    const nose = gauss2(x, y - noseTip.y + 0.3 * k, 2.0 * k, 1.8 * k) * noseFront;

    const chinFront = smoothstep((z - (chin.z - 3.2 * k)) / (2.4 * k));
    const chinAboveNeck = smoothstep((y - (chin.y - 0.2 * k)) / (1.4 * k));
    const chinW = gauss2(x, y - chin.y - 0.9 * k, 3.4 * k, 2.4 * k) * chinFront * chinAboveNeck;

    const mouthFront = smoothstep((z - (mouthSlot.z - 3.8 * k)) / (2.4 * k));
    const cL = gauss2(x - cornerX, y - mouthSlot.y, 1.2 * k, 1.2 * k) * mouthFront;
    const cR = gauss2(x + cornerX, y - mouthSlot.y, 1.2 * k, 1.2 * k) * mouthFront;

    out[0] = (eyeW * dxL + eyeSep) * gL + (eyeW * dxR - eyeSep) * gR + x * (noseScale * nose + chinNarrow * chinW);
    out[1] = (eyeH * dyE - eyeDrop) * gSum + browUp * (bL + bR) + noseUp * nose + chinShort * chinW + smile * (cL + cR);
    out[2] = 0.04 * k * gSum + noseScale * 0.35 * k * nose;
  };

  const count = posAttr.count;
  const posDelta = new Float32Array(count * 3);
  const normDelta = new Float32Array(count * 3);
  const d0: [number, number, number] = [0, 0, 0];
  const d1: [number, number, number] = [0, 0, 0];

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i) * 100;
    const y = posAttr.getY(i) * 100;
    const z = posAttr.getZ(i) * 100;
    evalOffset(x, y, z, d0);
    posDelta[i * 3] = d0[0] / 100;
    posDelta[i * 3 + 1] = d0[1] / 100;
    posDelta[i * 3 + 2] = d0[2] / 100;

    if (isEye[i] || (d0[0] === 0 && d0[1] === 0 && d0[2] === 0)) continue;

    // Local inverse-transpose normal transform so shading stays smooth across UV seams.
    evalOffset(x + JACOBIAN_EPS_CM, y, z, d1);
    const jxx = JACOBIAN_EPS_CM + d1[0] - d0[0];
    const jyx = d1[1] - d0[1];
    const jzx = d1[2] - d0[2];

    evalOffset(x, y + JACOBIAN_EPS_CM, z, d1);
    const jxy = d1[0] - d0[0];
    const jyy = JACOBIAN_EPS_CM + d1[1] - d0[1];
    const jzy = d1[2] - d0[2];

    evalOffset(x, y, z + JACOBIAN_EPS_CM, d1);
    const jxz = d1[0] - d0[0];
    const jyz = d1[1] - d0[1];
    const jzz = JACOBIAN_EPS_CM + d1[2] - d0[2];

    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);
    const mx = (jyy * jzz - jzy * jyz) * nx + (jyz * jzx - jzz * jyx) * ny + (jyx * jzy - jyy * jzx) * nz;
    const my = (jzy * jxz - jxy * jzz) * nx + (jzz * jxx - jxz * jzx) * ny + (jzx * jxy - jzy * jxx) * nz;
    const mz = (jxy * jyz - jyy * jxz) * nx + (jxz * jyx - jxx * jyz) * ny + (jxx * jyy - jxy * jyx) * nz;
    const len = Math.hypot(mx, my, mz);
    if (len > 1e-12) {
      normDelta[i * 3] = mx / len - nx;
      normDelta[i * 3 + 1] = my / len - ny;
      normDelta[i * 3 + 2] = mz / len - nz;
    }
  }

  // Clone geometry so shared GLTF clones never mutate each other's UVs or morph targets.
  const morphGeometry = baseGeometry.clone();
  morphGeometry.morphTargetsRelative = true;
  const posTargets = [...(morphGeometry.morphAttributes.position ?? [])];
  const normTargets = [...(morphGeometry.morphAttributes.normal ?? [])];
  const morphIndex = posTargets.length;
  posTargets.push(new THREE.BufferAttribute(posDelta, 3));
  normTargets.push(new THREE.BufferAttribute(normDelta, 3));
  morphGeometry.morphAttributes.position = posTargets;
  morphGeometry.morphAttributes.normal = normTargets;

  const eyeVertices = [...eyeLIndices, ...eyeRIndices];
  const baseEyeUvs = new Float32Array(eyeVertices.length * 2);
  const morphUvAttr = morphGeometry.getAttribute('uv');
  for (let idx = 0; idx < eyeVertices.length; idx++) {
    const v = eyeVertices[idx];
    baseEyeUvs[idx * 2] = morphUvAttr.getX(v);
    baseEyeUvs[idx * 2 + 1] = morphUvAttr.getY(v);
  }

  mesh.geometry = morphGeometry;
  mesh.updateMorphTargets();
  let lastStrength = -1;

  return {
    apply(settings) {
      const strength = settings.cartoonFaces ? Math.max(0, settings.cartoonFaceIntensity) : 0;
      if (strength === lastStrength) return;
      lastStrength = strength;
      if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[morphIndex] = strength;

      const irisScale = 1 + IRIS_UV_GAIN * strength;
      for (let idx = 0; idx < eyeVertices.length; idx++) {
        const v = eyeVertices[idx];
        const bu = baseEyeUvs[idx * 2];
        const bv = baseEyeUvs[idx * 2 + 1];
        const nu = Math.min(uvMaxU, Math.max(uvMinU, irisCenterU + (bu - irisCenterU) / irisScale));
        const nv = Math.min(uvMaxV, Math.max(uvMinV, irisCenterV + (bv - irisCenterV) / irisScale));
        morphUvAttr.setXY(v, nu, nv);
      }
      morphUvAttr.needsUpdate = true;
    },
    dispose() {
      mesh.geometry = baseGeometry;
      delete mesh.morphTargetInfluences;
      delete mesh.morphTargetDictionary;
      morphGeometry.dispose();
    },
  };
}
