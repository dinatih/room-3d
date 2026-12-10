import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { resolveAnimationId } from '../animations/animationResolver';
import { getSims4CacheAurigUrl, SIMS4_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { isMakeHumanLaraId, type CharacterConfig } from '../characterConfig';
import type { PreviewPlayback } from './characterTypes';

/** Map a Studio CharacterConfig into shared Character props for Sims 4 auRig skinning. */
export function getStudioCharacterProps(model: CharacterConfig) {
  const isMakeHuman = isMakeHumanLaraId(model.id);
  return {
    id: model.id,
    variant: model.variant,
    name: model.name,
    modelPath: model.path,
    targetHeight: model.height,
    isLara: !isMakeHuman && model.isLara !== false,
    isActive: false,
    isPreview: true,
    isGridPartner: true,
    useNativeHead: isMakeHuman,
    externallyPosed: true,
    previewHairColor: isMakeHuman ? 'naturel' : undefined,
  } as const;
}

export const SIMS4_AURIG_DEFAULT_ROOT_Y = 1.0122;

export interface BreastBoneState {
  bone: THREE.Bone;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  restScale: THREE.Vector3;
}

export interface BreastPhysicsState {
  spineBone: THREE.Bone | null;
  breastBones: BreastBoneState[];
  prevSpinePos: THREE.Vector3 | null;
  prevSpineVel: THREE.Vector3;
  disp: THREE.Vector3;
  vel: THREE.Vector3;
}

const _spineWorldPos = new THREE.Vector3();
const _spineDeltaVel = new THREE.Vector3();
const _parentWorldQInv = new THREE.Quaternion();
const _localAccel = new THREE.Vector3();
const _localGrav = new THREE.Vector3();
const _breastEuler = new THREE.Euler(0, 0, 0, 'ZXY');
const _breastQ = new THREE.Quaternion();

const referenceClipsCache = new Map<string, Promise<THREE.AnimationClip[]>>();
const onDemandClipCache = new Map<string, Promise<THREE.AnimationClip>>();

/** Resolve an animation key, alias, or Sims 4 manifest id into its native auRig clip name. */
export function resolveSims4ClipName(characterAnim?: string): string | null {
  const id = resolveAnimationId(characterAnim || 'idle');
  if (id === 't-pose') return null;
  if (id.startsWith('sims4-')) return id.slice('sims4-'.length).replace(/-/g, '_');
  return id;
}

/** Map a shared preview clock sample onto an animation clip's playback time. */
export function previewPlaybackTime(playback: PreviewPlayback, duration: number): number {
  if (playback.sceneDuration !== undefined || playback.loop === false || playback.time === duration) {
    return Math.min(playback.time, duration);
  }
  return playback.time % duration;
}

/** Scale auRig root translation tracks so shorter/taller proportions match ground stride. */
export function adaptClipToRootScale(clip: THREE.AnimationClip, rootScale: number): THREE.AnimationClip {
  if (Math.abs(rootScale - 1) <= 0.005) return clip;
  const scaled = clip.clone();
  for (const track of scaled.tracks) {
    if (track.name === 'b__ROOT_bind__.position') {
      for (let i = 0; i < track.values.length; i++) {
        track.values[i] *= rootScale;
      }
    }
  }
  return scaled;
}

/** Measure root bone Y ratio vs the default auRig proportion. */
export function computeAurigRootPosScale(bones: THREE.Bone[]): number {
  const rootBindBone = bones.find((bone) => bone.name === 'b__ROOT_bind__');
  if (rootBindBone && rootBindBone.position.y > 0.1) {
    return rootBindBone.position.y / SIMS4_AURIG_DEFAULT_ROOT_Y;
  }
  return 1;
}

/** Load an isolated GLTF/GLB instance (with Draco decoding) for rigs or skins. */
export async function loadAurigGlb(path: string): Promise<GLTF> {
  const draco = new DRACOLoader().setDecoderPath('/draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  try {
    return await loader.loadAsync(path);
  } finally {
    draco.dispose();
  }
}

/** Load and cache embedded auRig reference clips from a reference GLB bundle. */
export function loadSims4ReferenceClips(glbPath = SIMS4_GLB_PATH): Promise<THREE.AnimationClip[]> {
  const cached = referenceClipsCache.get(glbPath);
  if (cached) return cached;
  const pending = loadAurigGlb(glbPath)
    .then((gltf) => gltf.animations)
    .catch((err) => {
      referenceClipsCache.delete(glbPath);
      throw err;
    });
  referenceClipsCache.set(glbPath, pending);
  return pending;
}

/** Resolve and cache a native auRig clip from the reference bundle or an on-demand .aurig.glb URL. */
export async function loadSims4AurigClip(
  clipName: string,
  resolveClipUrl: (name: string) => string = getSims4CacheAurigUrl,
  referenceGlbPath = SIMS4_GLB_PATH,
): Promise<THREE.AnimationClip> {
  try {
    const refClips = await loadSims4ReferenceClips(referenceGlbPath);
    const embedded = refClips.find((clip) => clip.name === clipName);
    if (embedded) return embedded;
  } catch {
    // Fall through to on-demand URL if reference bundle is unavailable or lacks this clip.
  }

  const url = resolveClipUrl(clipName);
  const cached = onDemandClipCache.get(url);
  if (cached) return cached;

  const pending = loadAurigGlb(url)
    .then((gltf) => {
      const clip = gltf.animations[0];
      if (!clip) {
        throw new Error(`Aucune piste trouvée dans ${url}`);
      }
      return clip;
    })
    .catch((err) => {
      onDemandClipCache.delete(url);
      throw err;
    });
  onDemandClipCache.set(url, pending);
  return pending;
}

/** Capture spine and CAS breast bone rest transforms for secondary spring motion. */
export function createBreastPhysicsState(root: THREE.Object3D): BreastPhysicsState {
  const bones: THREE.Bone[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) bones.push(obj as THREE.Bone);
  });
  const spineBone =
    bones.find((bone) => bone.name === 'b__Spine2__') ??
    bones.find((bone) => bone.name === 'b__Spine1__') ??
    null;
  const breastBones = bones
    .filter((bone) => bone.name === 'b__CAS_L_Breast__' || bone.name === 'b__CAS_R_Breast__')
    .map((bone) => ({
      bone,
      restPos: bone.position.clone(),
      restQuat: bone.quaternion.clone(),
      restScale: bone.scale.clone(),
    }));
  return {
    spineBone,
    breastBones,
    prevSpinePos: null,
    prevSpineVel: new THREE.Vector3(),
    disp: new THREE.Vector3(),
    vel: new THREE.Vector3(),
  };
}

/** Restore CAS breast bones to their authored rest pose and clear spring velocity. */
export function resetBreastPhysicsToRest(state: BreastPhysicsState): void {
  for (let i = 0; i < state.breastBones.length; i++) {
    const st = state.breastBones[i];
    st.bone.position.copy(st.restPos);
    st.bone.quaternion.copy(st.restQuat);
    st.bone.scale.copy(st.restScale);
  }
  state.prevSpinePos = null;
  state.prevSpineVel.set(0, 0, 0);
  state.disp.set(0, 0, 0);
  state.vel.set(0, 0, 0);
}

/** Advance damped spring and gravity response on Sims 4 CAS breast bones. */
export function stepBreastSpringPhysics(
  state: BreastPhysicsState,
  delta: number,
  enabled: boolean,
  intensity: number,
): void {
  const { breastBones, spineBone } = state;
  if (breastBones.length === 0) return;
  if (!spineBone || !enabled || intensity <= 0) {
    resetBreastPhysicsToRest(state);
    return;
  }

  spineBone.updateMatrixWorld(true);
  spineBone.getWorldPosition(_spineWorldPos);
  const dt = Math.min(delta, 0.04);
  if (state.prevSpinePos && dt > 1e-4) {
    _spineDeltaVel
      .subVectors(_spineWorldPos, state.prevSpinePos)
      .divideScalar(dt)
      .clampLength(0, 600);
    // Acceleration in cm/s^2 converted to m/s^2
    _localAccel.subVectors(_spineDeltaVel, state.prevSpineVel).divideScalar(dt * 100);
    state.prevSpineVel.copy(_spineDeltaVel);
    if (spineBone.parent) {
      spineBone.parent.getWorldQuaternion(_parentWorldQInv).invert();
      _localAccel.applyQuaternion(_parentWorldQInv);
    }
    const stiffness = 68;
    const damping = 9.0;
    const accelX = -_localAccel.x * 0.012 * intensity - stiffness * state.disp.x - damping * state.vel.x;
    const accelY = -_localAccel.y * 0.012 * intensity - stiffness * state.disp.y - damping * state.vel.y;
    const accelZ = -_localAccel.z * 0.012 * intensity - stiffness * state.disp.z - damping * state.vel.z;
    state.vel.x += accelX * dt;
    state.vel.y += accelY * dt;
    state.vel.z += accelZ * dt;
    state.disp.addScaledVector(state.vel, dt).clampLength(0, 0.035 * intensity);
  } else {
    state.prevSpinePos = _spineWorldPos.clone();
  }
  state.prevSpinePos.copy(_spineWorldPos);

  for (let i = 0; i < breastBones.length; i++) {
    const st = breastBones[i];
    const parent = st.bone.parent;
    _localGrav.set(0, -1, 0);
    if (parent) {
      parent.getWorldQuaternion(_parentWorldQInv).invert();
      _localGrav.applyQuaternion(_parentWorldQInv);
    }
    // In auRig Spine1 space: +X is spine up, +Y is anterior (+Z world), +-Z is left/right
    const sagY = Math.max(-0.018, Math.min(0.018, _localGrav.y * 0.010 * intensity + state.disp.y));
    const sagX = Math.max(-0.022, Math.min(0.022, _localGrav.x * 0.012 * intensity + state.disp.x));
    const sagZ = Math.max(-0.015, Math.min(0.015, _localGrav.z * 0.008 * intensity + state.disp.z));

    st.bone.position.set(st.restPos.x + sagX, st.restPos.y + sagY, st.restPos.z + sagZ);
    _breastEuler.set(sagZ * 6.0, sagX * 4.0, sagY * 5.0, 'ZXY');
    _breastQ.setFromEuler(_breastEuler);
    st.bone.quaternion.copy(st.restQuat).multiply(_breastQ);

    const squash = 1.0 + Math.max(-0.18, Math.min(0.18, state.disp.x * 4.5));
    const volumeInv = 1.0 / Math.sqrt(Math.max(0.5, squash));
    st.bone.scale.set(st.restScale.x * squash, st.restScale.y * volumeInv, st.restScale.z * volumeInv);
  }
}
