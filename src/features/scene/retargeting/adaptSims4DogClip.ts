import * as THREE from 'three';

interface RestBoneEntry {
  name: string;
  parentName: string | null;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

export interface DogRigRestProfile {
  hipY: number;
  headScaleRef: number;
  restFrontY: number;
  restHindY: number;
  frontReach: number;
  hindReach: number;
  positions: Map<string, THREE.Vector3>;
  hierarchy: RestBoneEntry[];
}

const FRONT_CONTACT_BONES = ['b__L_Mid0__', 'b__R_Mid0__', 'b__L_Mid1__', 'b__R_Mid1__'] as const;
const HIND_CONTACT_BONES = [
  'b__L_Foot__',
  'b__R_Foot__',
  'b__L_Toe0__',
  'b__R_Toe0__',
  'b__L_Toe1__',
  'b__R_Toe1__',
] as const;
const HIND_REST_PAW_BONES = ['b__L_Toe0__', 'b__R_Toe0__', 'b__L_Toe1__', 'b__R_Toe1__'] as const;
const TAIL_CHAIN_BONES = [
  'b__Tail0__',
  'b__Tail1__',
  'b__Tail2__',
  'b__Tail3__',
  'b__Tail4__',
  'b__Tail5__',
  'b__Tail6__',
] as const;
const COMPENSATED_BONES = [
  'b__L_UpperArm__',
  'b__R_UpperArm__',
  'b__L_Thigh__',
  'b__R_Thigh__',
  'b__Neck0__',
] as const;

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const _tmpVec = new THREE.Vector3();
const _headPos = new THREE.Vector3();
const _neckPos = new THREE.Vector3();
const _pelvisPos = new THREE.Vector3();
const _sp4Pos = new THREE.Vector3();
const _rootInv = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpQuat2 = new THREE.Quaternion();
const _deltaQuat = new THREE.Quaternion();

function smoothStep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function getWorldPosInRoot(obj: THREE.Object3D | undefined, rootInv: THREE.Matrix4, out: THREE.Vector3): THREE.Vector3 | null {
  if (!obj) return null;
  obj.getWorldPosition(out).applyMatrix4(rootInv);
  return out;
}

function minBoneWorldY(
  bonesByName: Map<string, THREE.Bone>,
  names: readonly string[],
  rootInv: THREE.Matrix4,
): number {
  let minY = Infinity;
  for (const name of names) {
    const bone = bonesByName.get(name);
    if (!bone) continue;
    bone.getWorldPosition(_tmpVec).applyMatrix4(rootInv);
    if (_tmpVec.y < minY) minY = _tmpVec.y;
  }
  return Number.isFinite(minY) ? minY : 0;
}

/**
 * Capture rest-pose bone hierarchy, positions, hip height, neck-to-head scale,
 * and standing paw heights in unscaled root-local space for a Sims 4 `alRig`
 * 178-bone dog skeleton.
 */
export function captureDogRigRestProfile(root: THREE.Object3D): DogRigRestProfile {
  root.updateMatrixWorld(true);
  _rootInv.copy(root.matrixWorld).invert();
  const positions = new Map<string, THREE.Vector3>();
  const hierarchy: RestBoneEntry[] = [];
  const bonesByName = new Map<string, THREE.Bone>();

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const bone = obj as THREE.Bone;
      positions.set(bone.name, bone.position.clone());
      bonesByName.set(bone.name, bone);
      const parentBone = bone.parent && (bone.parent as THREE.Bone).isBone ? (bone.parent as THREE.Bone) : null;
      hierarchy.push({
        name: bone.name,
        parentName: parentBone ? parentBone.name : null,
        position: bone.position.clone(),
        quaternion: bone.quaternion.clone(),
      });
    }
  });

  const rootBind = bonesByName.get('b__ROOT_bind__');
  const hipY = rootBind ? rootBind.getWorldPosition(_tmpVec).applyMatrix4(_rootInv).y : 0.278;
  const head = bonesByName.get('b__Head__');
  const neck = bonesByName.get('b__Neck2__');
  const headScaleRef =
    head && neck
      ? head.getWorldPosition(_headPos).applyMatrix4(_rootInv).distanceTo(
          neck.getWorldPosition(_neckPos).applyMatrix4(_rootInv),
        )
      : 0.036;

  const restFrontY = minBoneWorldY(bonesByName, FRONT_CONTACT_BONES, _rootInv);
  const restHindY = minBoneWorldY(bonesByName, HIND_REST_PAW_BONES, _rootInv);
  const sp4 = getWorldPosInRoot(bonesByName.get('b__Spine4__'), _rootInv, _sp4Pos);
  const pelvis = getWorldPosInRoot(bonesByName.get('b__Pelvis__'), _rootInv, _pelvisPos);
  const frontReach = Math.max(1e-4, (sp4 ? sp4.y : hipY) - restFrontY);
  const hindReach = Math.max(1e-4, (pelvis ? pelvis.y : hipY) - restHindY);

  return {
    hipY,
    headScaleRef,
    restFrontY,
    restHindY,
    frontReach,
    hindReach,
    positions,
    hierarchy,
  };
}

function collectHeadDescendants(root: THREE.Object3D): Set<string> {
  const head = root.getObjectByName('b__Head__');
  const set = new Set<string>();
  if (!head) return set;
  head.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) set.add(obj.name);
  });
  return set;
}

function hasArticulatedTailSkinning(root: THREE.Object3D): boolean {
  const articulated = new Set<string>(['b__Tail1__', 'b__Tail2__', 'b__Tail3__', 'b__Tail4__', 'b__Tail5__', 'b__Tail6__']);
  let found = false;
  root.traverse((obj) => {
    if (found || !(obj as THREE.SkinnedMesh).isSkinnedMesh) return;
    const mesh = obj as THREE.SkinnedMesh;
    const bones = mesh.skeleton?.bones;
    const idxAttr = mesh.geometry.getAttribute('skinIndex');
    const wtAttr = mesh.geometry.getAttribute('skinWeight');
    if (!bones || !idxAttr || !wtAttr) return;
    const tailJointIndices = new Set<number>();
    bones.forEach((b, i) => {
      if (articulated.has(b.name)) tailJointIndices.add(i);
    });
    if (tailJointIndices.size === 0) return;
    for (let v = 0; v < idxAttr.count; v++) {
      for (let k = 0; k < 4; k++) {
        if (wtAttr.getComponent(v, k) > 0.01 && tailJointIndices.has(idxAttr.getComponent(v, k))) {
          found = true;
          return;
        }
      }
    }
  });
  return found;
}

function buildBoneOnlyRig(hierarchy: RestBoneEntry[]): {
  root: THREE.Group;
  bonesByName: Map<string, THREE.Bone>;
} {
  const root = new THREE.Group();
  const bonesByName = new Map<string, THREE.Bone>();
  for (const entry of hierarchy) {
    const bone = new THREE.Bone();
    bone.name = entry.name;
    bone.position.copy(entry.position);
    bone.quaternion.copy(entry.quaternion);
    bonesByName.set(entry.name, bone);
  }
  for (const entry of hierarchy) {
    const bone = bonesByName.get(entry.name)!;
    const parent = entry.parentName ? bonesByName.get(entry.parentName) : null;
    if (parent) parent.add(bone);
    else root.add(bone);
  }
  return { root, bonesByName };
}

function pushQuatValue(arr: number[], q: THREE.Quaternion, prev: THREE.Quaternion | null): THREE.Quaternion {
  const out = q.clone();
  if (prev && out.dot(prev) < 0) {
    out.set(-out.x, -out.y, -out.z, -out.w);
  }
  arr.push(out.x, out.y, out.z, out.w);
  return out;
}

/**
 * Adapt a raw Sims 4 `.alrig.glb` AnimationClip to a target 178-bone dog
 * skeleton (Ushiro Shiba Inu or Ulotte HD Dachshund rebuilt onto `alRig`).
 *
 * - Strips non-moving structural bone position offsets so each breed keeps its
 *   true spine and limb lengths.
 * - Solves root pitch + pelvis height per keyframe so grounded paws (both
 *   front and hind, standing, walking, sitting, or sleeping) remain cleanly on
 *   the floor without tilting long-backed breeds upright or sinking paws.
 * - Preserves limb and head world orientations via exact parent-inverse
 *   compensation on `UpperArm`, `Thigh`, and `Neck0`, and prevents articulated
 *   tails from clipping underground.
 */
export interface DogTargetAnalysis {
  profile: DogRigRestProfile;
  headBones: Set<string>;
  articulatedTail: boolean;
}

export function prepareDogTarget(targetScene: THREE.Object3D): DogTargetAnalysis {
  return {
    profile: captureDogRigRestProfile(targetScene),
    headBones: collectHeadDescendants(targetScene),
    articulatedTail: hasArticulatedTailSkinning(targetScene),
  };
}

const adaptedDogClipCache = new WeakMap<THREE.AnimationClip, Map<string, THREE.AnimationClip>>();

export function adaptSims4DogClip(
  clip: THREE.AnimationClip,
  targetScene: THREE.Object3D,
  referenceProfile: DogRigRestProfile,
  precomputedTarget?: DogTargetAnalysis,
  cacheKey?: string,
): THREE.AnimationClip {
  if (cacheKey) {
    const cached = adaptedDogClipCache.get(clip)?.get(cacheKey);
    if (cached) return cached;
  }
  const targetAnalysis = precomputedTarget ?? prepareDogTarget(targetScene);
  const targetProfile = targetAnalysis.profile;
  const hipScale = referenceProfile.hipY > 1e-5 ? targetProfile.hipY / referenceProfile.hipY : 1;
  const headScale =
    referenceProfile.headScaleRef > 1e-5
      ? targetProfile.headScaleRef / referenceProfile.headScaleRef
      : hipScale;
  const headBones = targetAnalysis.headBones;

  const baseTracks: THREE.KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    if (!track.name.endsWith('.position')) {
      baseTracks.push(track.clone());
      continue;
    }
    const boneName = track.name.slice(0, -'.position'.length);
    const refRest = referenceProfile.positions.get(boneName);
    const targetRest = targetProfile.positions.get(boneName);
    if (!refRest || !targetRest) continue;

    const vals = track.values;
    let maxDelta = 0;
    for (let i = 0; i < vals.length; i += 3) {
      const dx = Math.abs(vals[i] - refRest.x);
      const dy = Math.abs(vals[i + 1] - refRest.y);
      const dz = Math.abs(vals[i + 2] - refRest.z);
      if (dx > maxDelta) maxDelta = dx;
      if (dy > maxDelta) maxDelta = dy;
      if (dz > maxDelta) maxDelta = dz;
    }

    // Strip non-moving structural offsets so target keeps its own spine/limb lengths.
    if (maxDelta < 1e-4 && boneName !== 'b__ROOT_bind__') continue;

    const scale = headBones.has(boneName) ? headScale : hipScale;
    const cloned = track.clone();
    const out = cloned.values;
    for (let i = 0; i < out.length; i += 3) {
      out[i] = targetRest.x + (vals[i] - refRest.x) * scale;
      out[i + 1] = targetRest.y + (vals[i + 1] - refRest.y) * scale;
      out[i + 2] = targetRest.z + (vals[i + 2] - refRest.z) * scale;
    }
    baseTracks.push(cloned);
  }

  const baseClip = new THREE.AnimationClip(clip.name, clip.duration, baseTracks, clip.blendMode);

  // Build bone-only reference & target evaluation rigs to adapt posture per frame.
  const refEval = buildBoneOnlyRig(referenceProfile.hierarchy);
  const tgtEval = buildBoneOnlyRig(targetProfile.hierarchy);
  const refRootBind = refEval.bonesByName.get('b__ROOT_bind__');
  const tgtRootBind = tgtEval.bonesByName.get('b__ROOT_bind__');
  if (!refRootBind || !tgtRootBind) return baseClip;

  const refMixer = new THREE.AnimationMixer(refEval.root);
  const tgtMixer = new THREE.AnimationMixer(tgtEval.root);
  refMixer.clipAction(clip).play();
  tgtMixer.clipAction(baseClip).play();

  const duration = Math.max(0, clip.duration);
  const frameStep = 1 / 30;
  const sampleTimes: number[] = [];
  if (duration <= 1e-4) {
    sampleTimes.push(0);
  } else {
    const count = Math.max(2, Math.round(duration / frameStep) + 1);
    for (let i = 0; i < count; i++) {
      sampleTimes.push((i / (count - 1)) * duration);
    }
  }

  const articulatedTail = targetAnalysis.articulatedTail;
  const frontReachRatio = targetProfile.frontReach / referenceProfile.frontReach;
  const hindReachRatio = targetProfile.hindReach / referenceProfile.hindReach;

  const rootPosValues: number[] = [];
  const rootQuatValues: number[] = [];
  let prevRootQuat: THREE.Quaternion | null = null;

  const compQuatValues = new Map<string, number[]>();
  const prevCompQuat = new Map<string, THREE.Quaternion | null>();
  for (const bname of COMPENSATED_BONES) {
    compQuatValues.set(bname, []);
    prevCompQuat.set(bname, null);
  }
  const clavPosValues = new Map<string, number[]>([
    ['b__L_Clavicle__', []],
    ['b__R_Clavicle__', []],
  ]);
  const tail0QuatValues: number[] = [];
  let prevTail0Quat: THREE.Quaternion | null = null;

  const origWorldQuats = new Map<string, THREE.Quaternion>();
  const origRootPos = new THREE.Vector3();
  const origRootQuat = new THREE.Quaternion();
  const origClavPos = new Map<string, THREE.Vector3>();
  const origTail0Quat = new THREE.Quaternion();
  const pitchAxis = new THREE.Vector3();
  const spineVec = new THREE.Vector3();
  const horizFwd = new THREE.Vector3();
  const refInv = new THREE.Matrix4();
  const tgtInv = new THREE.Matrix4();

  const tgtPelvis = tgtEval.bonesByName.get('b__Pelvis__');
  const tgtSp4 = tgtEval.bonesByName.get('b__Spine4__');
  const tgtTail0 = tgtEval.bonesByName.get('b__Tail0__');

  function applyRootPitchAndCompensate(theta: number): { frontY: number; hindY: number } {
    tgtRootBind!.position.copy(origRootPos);
    tgtRootBind!.quaternion.copy(origRootQuat);
    if (Math.abs(theta) > 1e-5) {
      _deltaQuat.setFromAxisAngle(pitchAxis, theta);
      tgtRootBind!.quaternion.premultiply(_deltaQuat);
    }
    tgtEval.root.updateMatrixWorld(true);

    if (Math.abs(theta) > 1e-5) {
      for (const bname of COMPENSATED_BONES) {
        const bone = tgtEval.bonesByName.get(bname);
        const origW = origWorldQuats.get(bname);
        if (!bone || !bone.parent || !origW) continue;
        bone.parent.getWorldQuaternion(_tmpQuat).invert();
        bone.quaternion.copy(_tmpQuat).multiply(origW);
      }
      tgtEval.root.updateMatrixWorld(true);
    } else {
      for (const bname of COMPENSATED_BONES) {
        const bone = tgtEval.bonesByName.get(bname);
        const origW = origWorldQuats.get(bname);
        if (!bone || !bone.parent || !origW) continue;
        bone.parent.getWorldQuaternion(_tmpQuat).invert();
        bone.quaternion.copy(_tmpQuat).multiply(origW);
      }
    }

    tgtInv.copy(tgtEval.root.matrixWorld).invert();
    return {
      frontY: minBoneWorldY(tgtEval.bonesByName, FRONT_CONTACT_BONES, tgtInv),
      hindY: minBoneWorldY(tgtEval.bonesByName, HIND_CONTACT_BONES, tgtInv),
    };
  }

  for (const t of sampleTimes) {
    refMixer.setTime(t);
    refEval.root.updateMatrixWorld(true);
    refInv.copy(refEval.root.matrixWorld).invert();

    const refFrontY = minBoneWorldY(refEval.bonesByName, FRONT_CONTACT_BONES, refInv);
    const refHindY = minBoneWorldY(refEval.bonesByName, HIND_CONTACT_BONES, refInv);
    const refTailY = minBoneWorldY(refEval.bonesByName, TAIL_CHAIN_BONES, refInv);

    tgtMixer.setTime(t);
    tgtEval.root.updateMatrixWorld(true);
    tgtInv.copy(tgtEval.root.matrixWorld).invert();

    origRootPos.copy(tgtRootBind.position);
    origRootQuat.copy(tgtRootBind.quaternion);
    for (const bname of COMPENSATED_BONES) {
      const bone = tgtEval.bonesByName.get(bname);
      if (bone) {
        const q = origWorldQuats.get(bname) ?? new THREE.Quaternion();
        bone.getWorldQuaternion(q);
        origWorldQuats.set(bname, q);
      }
    }
    for (const cname of ['b__L_Clavicle__', 'b__R_Clavicle__'] as const) {
      const cb = tgtEval.bonesByName.get(cname);
      if (cb) origClavPos.set(cname, cb.position.clone());
    }
    if (tgtTail0) origTail0Quat.copy(tgtTail0.quaternion);

    tgtRootBind.getWorldQuaternion(_tmpQuat);
    const torsoUpY = _tmpVec.set(0, 1, 0).applyQuaternion(_tmpQuat).y;

    if (tgtPelvis && tgtSp4) {
      tgtPelvis.getWorldPosition(_pelvisPos).applyMatrix4(tgtInv);
      tgtSp4.getWorldPosition(_sp4Pos).applyMatrix4(tgtInv);
      spineVec.subVectors(_sp4Pos, _pelvisPos);
      horizFwd.set(spineVec.x, 0, spineVec.z);
    } else {
      horizFwd.set(0, 0, 1);
      spineVec.set(0, 0, 1);
    }

    if (horizFwd.lengthSq() > 1e-6) {
      pitchAxis.crossVectors(WORLD_UP, horizFwd.normalize()).normalize();
    } else {
      pitchAxis.set(1, 0, 0);
    }

    const frontWeight = torsoUpY > 0.25 ? smoothStep(0.08, 0.015, Math.max(0, refFrontY - referenceProfile.restFrontY)) : 0;
    const hindWeight = torsoUpY > 0.25 ? smoothStep(0.08, 0.015, Math.max(0, refHindY - referenceProfile.restHindY)) : 0;

    const refFootY = minBoneWorldY(refEval.bonesByName, ['b__L_Foot__', 'b__R_Foot__'], refInv);
    const refToeY = minBoneWorldY(refEval.bonesByName, HIND_REST_PAW_BONES, refInv);
    const refPelvis = getWorldPosInRoot(refEval.bonesByName.get('b__Pelvis__'), refInv, _pelvisPos);
    const sittingOnHock = refFootY < refToeY + 0.005 && torsoUpY > 0.25 && torsoUpY < 0.85;
    const pelvisSitFloor = sittingOnHock && refPelvis ? refPelvis.y * hipScale : -Infinity;
    const origPelvisY = tgtPelvis ? tgtPelvis.getWorldPosition(_tmpVec).applyMatrix4(tgtInv).y : origRootPos.y;
    const tail0SitFloor = sittingOnHock ? targetProfile.restHindY : -Infinity;

    const desiredFrontY =
      refFrontY <= referenceProfile.restFrontY
        ? targetProfile.restFrontY * (refFrontY / Math.max(1e-4, referenceProfile.restFrontY))
        : targetProfile.restFrontY + (refFrontY - referenceProfile.restFrontY) * frontReachRatio;
    const desiredHindY =
      refHindY <= referenceProfile.restHindY
        ? targetProfile.restHindY * (refHindY / Math.max(1e-4, referenceProfile.restHindY))
        : targetProfile.restHindY + (refHindY - referenceProfile.restHindY) * hindReachRatio;

    const computeRequiredDy = (hindY: number, tail0Y: number) =>
      Math.max(desiredHindY - hindY, pelvisSitFloor - origPelvisY, tail0SitFloor - tail0Y);

    let bestTheta = 0;
    const pitchWeight = Math.min(frontWeight, hindWeight);
    if (pitchWeight > 0.01 && spineVec.lengthSq() > 1e-5) {
      const basePitch = Math.atan2(spineVec.y, Math.hypot(spineVec.x, spineVec.z));
      // Around +pitchAxis (right-hand rule around +X), +theta pitches the spine DOWN
      // (alpha_new = basePitch - theta), so keep alpha_new within [-15°, +65°] (preserving basePitch if already outside).
      const minAlpha = Math.min(THREE.MathUtils.degToRad(-15), basePitch);
      const maxAlpha = Math.max(THREE.MathUtils.degToRad(65), basePitch);
      const minTheta = basePitch - maxAlpha;
      const maxTheta = basePitch - minAlpha;

      const f = (theta: number) => {
        const res = applyRootPitchAndCompensate(theta);
        const curTail0Y = tgtTail0 ? tgtTail0.getWorldPosition(_tmpVec).applyMatrix4(tgtInv).y : Infinity;
        return (res.frontY + computeRequiredDy(res.hindY, curTail0Y)) - desiredFrontY;
      };

      const err0 = f(0);
      if (Math.abs(err0) > 0.002) {
        let a = THREE.MathUtils.clamp(0, minTheta, maxTheta);
        let fa = f(a);
        // Moving pitchAxis +theta rotates front (+Z) downward (-Y), so fa > 0 wants +theta.
        let b = THREE.MathUtils.clamp(Math.sign(fa) * 0.45, minTheta, maxTheta);
        let fb = f(b);
        for (let iter = 0; iter < 5; iter++) {
          if (Math.abs(fb) < 0.001 || Math.abs(fb - fa) < 1e-6) break;
          const next = THREE.MathUtils.clamp(b - (fb * (b - a)) / (fb - fa), minTheta, maxTheta);
          if (Math.abs(next - b) < 1e-4) {
            b = next;
            break;
          }
          a = b;
          fa = fb;
          b = next;
          fb = f(b);
        }
        bestTheta = Math.abs(fb) < Math.abs(err0) ? b * pitchWeight : 0;
      }
    }

    const posed = applyRootPitchAndCompensate(bestTheta);

    // Compute vertical root shift to plant supported paws at their scaled ground clearance.
    const wSum = frontWeight + hindWeight;
    let dy = 0;
    if (wSum > 0.01) {
      const posedTail0Y = tgtTail0 ? tgtTail0.getWorldPosition(_tmpVec).applyMatrix4(tgtInv).y : Infinity;
      const dyHind = computeRequiredDy(posed.hindY, posedTail0Y);
      const dyFront = desiredFrontY - posed.frontY;
      if (hindWeight > 0.01 && frontWeight > 0.01) {
        // Anchor hind support cleanly when spine pitch hit its anatomical ceiling, then
        // resolve small remaining front clearance gently via shoulder shrug.
        dy = dyHind * hindWeight;
      } else {
        dy = (dyFront * frontWeight + dyHind * hindWeight) / wSum;
      }
    } else {
      const curMin = Math.min(posed.frontY, posed.hindY);
      const refFloor = Math.min(refFrontY, refHindY);
      if (curMin < 0.01 && refFloor >= 0) {
        dy = 0.01 - curMin;
      }
    }

    tgtRootBind.position.y += dy;
    tgtEval.root.updateMatrixWorld(true);

    // Gently absorb any clamped shoulder residual along world Y so paws never clip underground.
    const clavResidual = frontWeight > 0.5 ? (desiredFrontY - (posed.frontY + dy)) * frontWeight : 0;
    const maxClavLift = targetProfile.frontReach * 0.14;
    const clampedLift = THREE.MathUtils.clamp(clavResidual, -maxClavLift * 0.35, maxClavLift);
    for (const cname of ['b__L_Clavicle__', 'b__R_Clavicle__'] as const) {
      const cb = tgtEval.bonesByName.get(cname);
      const baseP = origClavPos.get(cname);
      if (!cb || !baseP) continue;
      cb.position.copy(baseP);
      if (Math.abs(clampedLift) > 0.002 && cb.parent) {
        cb.parent.getWorldQuaternion(_tmpQuat).invert();
        _tmpVec.set(0, clampedLift, 0).applyQuaternion(_tmpQuat);
        cb.position.add(_tmpVec);
      }
      clavPosValues.get(cname)!.push(cb.position.x, cb.position.y, cb.position.z);
    }

    // Prevent articulated tails (Ulotte) from clipping below the floor in sitting/sleeping poses.
    if (tgtTail0) {
      tgtTail0.quaternion.copy(origTail0Quat);
      if (articulatedTail) {
        tgtEval.root.updateMatrixWorld(true);
        tgtInv.copy(tgtEval.root.matrixWorld).invert();
        const curTailY = minBoneWorldY(tgtEval.bonesByName, TAIL_CHAIN_BONES, tgtInv);
        const tailFloor = Math.min(0.02, Math.max(0.01, refTailY * hipScale));
        if (curTailY < tailFloor && refTailY >= -0.005) {
          const testTail = (angle: number) => {
            tgtTail0.quaternion.copy(origTail0Quat);
            tgtTail0.parent!.getWorldQuaternion(_tmpQuat);
            _tmpQuat2.copy(_tmpQuat).invert();
            _deltaQuat.setFromAxisAngle(pitchAxis, angle);
            // Apply world pitch rotation in Tail0's parent space.
            tgtTail0.quaternion.premultiply(_tmpQuat).premultiply(_deltaQuat).premultiply(_tmpQuat2);
            tgtEval.root.updateMatrixWorld(true);
            tgtInv.copy(tgtEval.root.matrixWorld).invert();
            return minBoneWorldY(tgtEval.bonesByName, TAIL_CHAIN_BONES, tgtInv) - tailFloor;
          };
          const ePos = testTail(-0.4);
          const eNeg = testTail(0.4);
          let bestA = Math.abs(ePos) < Math.abs(eNeg) ? -0.4 : 0.4;
          let a = 0;
          let fa = curTailY - tailFloor;
          let b = bestA;
          let fb = testTail(b);
          for (let it = 0; it < 4; it++) {
            if (Math.abs(fb) < 0.001 || Math.abs(fb - fa) < 1e-6) break;
            const nxt = THREE.MathUtils.clamp(b - (fb * (b - a)) / (fb - fa), -1.2, 1.2);
            a = b;
            fa = fb;
            b = nxt;
            fb = testTail(b);
          }
          testTail(b);
        }
      }
      prevTail0Quat = pushQuatValue(tail0QuatValues, tgtTail0.quaternion, prevTail0Quat);
    }

    rootPosValues.push(tgtRootBind.position.x, tgtRootBind.position.y, tgtRootBind.position.z);
    prevRootQuat = pushQuatValue(rootQuatValues, tgtRootBind.quaternion, prevRootQuat);
    for (const bname of COMPENSATED_BONES) {
      const bone = tgtEval.bonesByName.get(bname);
      if (bone) {
        prevCompQuat.set(bname, pushQuatValue(compQuatValues.get(bname)!, bone.quaternion, prevCompQuat.get(bname) ?? null));
      }
    }
  }

  refMixer.stopAllAction();
  tgtMixer.stopAllAction();

  const replacedNames = new Set<string>([
    'b__ROOT_bind__.position',
    'b__ROOT_bind__.quaternion',
    ...COMPENSATED_BONES.map((b) => `${b}.quaternion`),
    'b__L_Clavicle__.position',
    'b__R_Clavicle__.position',
    ...(articulatedTail ? ['b__Tail0__.quaternion'] : []),
  ]);

  const finalTracks = baseTracks.filter((tr) => !replacedNames.has(tr.name));
  const timeArr = new Float32Array(sampleTimes);

  finalTracks.push(new THREE.VectorKeyframeTrack('b__ROOT_bind__.position', timeArr, new Float32Array(rootPosValues)));
  finalTracks.push(new THREE.QuaternionKeyframeTrack('b__ROOT_bind__.quaternion', timeArr, new Float32Array(rootQuatValues)));
  for (const bname of COMPENSATED_BONES) {
    const vals = compQuatValues.get(bname)!;
    if (vals.length === sampleTimes.length * 4) {
      finalTracks.push(new THREE.QuaternionKeyframeTrack(`${bname}.quaternion`, timeArr, new Float32Array(vals)));
    }
  }
  for (const cname of ['b__L_Clavicle__', 'b__R_Clavicle__'] as const) {
    const vals = clavPosValues.get(cname)!;
    if (vals.length === sampleTimes.length * 3) {
      finalTracks.push(new THREE.VectorKeyframeTrack(`${cname}.position`, timeArr, new Float32Array(vals)));
    }
  }
  if (articulatedTail && tail0QuatValues.length === sampleTimes.length * 4) {
    finalTracks.push(new THREE.QuaternionKeyframeTrack('b__Tail0__.quaternion', timeArr, new Float32Array(tail0QuatValues)));
  }

  const result = new THREE.AnimationClip(clip.name, clip.duration, finalTracks, clip.blendMode);
  if (cacheKey) {
    let byKey = adaptedDogClipCache.get(clip);
    if (!byKey) { byKey = new Map(); adaptedDogClipCache.set(clip, byKey); }
    byKey.set(cacheKey, result);
  }
  return result;
}
