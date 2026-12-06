import * as THREE from 'three';

export interface DogRigRestProfile {
  hipY: number;
  headScaleRef: number;
  positions: Map<string, THREE.Vector3>;
}

const _worldPos = new THREE.Vector3();
const _headPos = new THREE.Vector3();
const _neckPos = new THREE.Vector3();
const _rootInv = new THREE.Matrix4();

/**
 * Capture rest-pose bone positions (in parent-local space) plus hip height and
 * neck-to-head length in unscaled root-local space for a Sims 4 178-bone dog
 * skeleton (`alRig` / `adRig`).
 */
export function captureDogRigRestProfile(root: THREE.Object3D): DogRigRestProfile {
  root.updateMatrixWorld(true);
  _rootInv.copy(root.matrixWorld).invert();
  const positions = new Map<string, THREE.Vector3>();
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      positions.set(obj.name, obj.position.clone());
    }
  });
  const rootBind = root.getObjectByName('b__ROOT_bind__');
  const hipY = rootBind ? rootBind.getWorldPosition(_worldPos).applyMatrix4(_rootInv).y : 0.278;
  const head = root.getObjectByName('b__Head__');
  const neck = root.getObjectByName('b__Neck2__');
  const headScaleRef = head && neck
    ? head.getWorldPosition(_headPos).applyMatrix4(_rootInv).distanceTo(
        neck.getWorldPosition(_neckPos).applyMatrix4(_rootInv),
      )
    : 0.036;
  return { hipY, headScaleRef, positions };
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

/**
 * Adapt a raw Sims 4 `.alrig.glb` / `.adrig.glb` AnimationClip to a target
 * 178-bone dog skeleton (e.g. Ushiro or Ulotte HD rebuilt onto `alRig`).
 *
 * - Quaternion tracks apply 1-to-1 (target bones share `alRig` rest frames).
 * - Static bone position tracks (vertebrae, limb lengths) are stripped so the
 *   target breed keeps its exact anatomical proportions (Teckel vs Shiba).
 * - Dynamic position tracks (`b__ROOT_bind__`, clavicles, hip sockets, face)
 *   are transferred as scaled displacements relative to the reference rig rest.
 */
export function adaptSims4DogClip(
  clip: THREE.AnimationClip,
  targetScene: THREE.Object3D,
  referenceProfile: DogRigRestProfile,
): THREE.AnimationClip {
  const targetProfile = captureDogRigRestProfile(targetScene);
  const hipScale = referenceProfile.hipY > 1e-5 ? targetProfile.hipY / referenceProfile.hipY : 1;
  const headScale = referenceProfile.headScaleRef > 1e-5
    ? targetProfile.headScaleRef / referenceProfile.headScaleRef
    : hipScale;
  const headBones = collectHeadDescendants(targetScene);

  const tracks: THREE.KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    if (!track.name.endsWith('.position')) {
      tracks.push(track.clone());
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
    tracks.push(cloned);
  }

  return new THREE.AnimationClip(clip.name, clip.duration, tracks, clip.blendMode);
}
