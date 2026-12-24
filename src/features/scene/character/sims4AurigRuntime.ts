import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getAnimationDef, resolveAnimationId } from '../animations/animationResolver';
import { getSims4CacheAurigUrl, SIMS4_GLB_PATH } from '../../sims4-comparison/sims4Types';
import type { PreviewPlayback } from './characterTypes';

export const SIMS4_AURIG_DEFAULT_ROOT_Y = 1.0122;

export interface BreastBoneState { bone: THREE.Bone; restPos: THREE.Vector3; restQuat: THREE.Quaternion; restScale: THREE.Vector3; }
export interface BreastPhysicsState {
  spineBone: THREE.Bone | null; breastBones: BreastBoneState[];
  prevSpinePos: THREE.Vector3 | null; prevSpineVel: THREE.Vector3; disp: THREE.Vector3; vel: THREE.Vector3;
}

const _spineWorldPos = new THREE.Vector3(), _spineDeltaVel = new THREE.Vector3(), _parentWorldQInv = new THREE.Quaternion();
const _localAccel = new THREE.Vector3(), _localGrav = new THREE.Vector3(), _breastEuler = new THREE.Euler(0, 0, 0, 'ZXY'), _breastQ = new THREE.Quaternion();
const referenceClipsCache = new Map<string, Promise<THREE.AnimationClip[]>>();
const onDemandClipCache = new Map<string, Promise<THREE.AnimationClip>>();

export function resolveSims4ClipName(characterAnim?: string): string | null {
  const id = resolveAnimationId(characterAnim || 'idle');
  if (id === 't-pose') return null;
  return id.startsWith('sims4-') ? id.slice('sims4-'.length).replace(/-/g, '_') : id;
}

export function previewPlaybackTime(playback: PreviewPlayback, duration: number): number {
  if (playback.sceneDuration !== undefined || playback.loop === false || playback.time === duration) return Math.min(playback.time, duration);
  return playback.time % duration;
}

export function adaptClipToRootScale(clip: THREE.AnimationClip, rootScale: number, horizontalScale = rootScale): THREE.AnimationClip {
  if (Math.abs(rootScale - 1) <= 0.005 && Math.abs(horizontalScale - 1) <= 0.005) return clip;
  const scaled = clip.clone();
  for (const track of scaled.tracks) {
    if (track.name === 'b__ROOT_bind__.position') {
      for (let i = 0; i < track.values.length; i += 3) {
        track.values[i] *= horizontalScale;
        track.values[i + 1] *= rootScale;
        track.values[i + 2] *= horizontalScale;
      }
    }
  }
  return scaled;
}

export function computeAurigRootPosScale(bones: THREE.Bone[]): number {
  const rootBindBone = bones.find((bone) => bone.name === 'b__ROOT_bind__');
  return rootBindBone && rootBindBone.position.y > 0.1 ? rootBindBone.position.y / SIMS4_AURIG_DEFAULT_ROOT_Y : 1;
}

export function resetSceneSkeletonToRest(scene: THREE.Object3D): void {
  scene.traverse((obj) => { if ((obj as THREE.SkinnedMesh).isSkinnedMesh) (obj as THREE.SkinnedMesh).skeleton.pose(); });
}

export function disposeObjectMeshes(root: THREE.Object3D, { remove = false, disposeSkeleton = false } = {}): void {
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => { if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh); });
  for (const mesh of meshes) {
    if (remove) mesh.removeFromParent();
    mesh.geometry?.dispose();
    if (disposeSkeleton && (mesh as THREE.SkinnedMesh).isSkinnedMesh) (mesh as THREE.SkinnedMesh).skeleton.dispose();
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) mat?.dispose();
  }
}

let sharedAurigDraco: DRACOLoader | null = null;
let sharedAurigGltf: GLTFLoader | null = null;
let aurigDracoUsers = 0;
let aurigDracoDisposeTimer: ReturnType<typeof setTimeout> | undefined;

export async function loadAurigGlb(path: string): Promise<GLTF> {
  if (aurigDracoDisposeTimer !== undefined) {
    clearTimeout(aurigDracoDisposeTimer);
    aurigDracoDisposeTimer = undefined;
  }
  if (!sharedAurigDraco) {
    sharedAurigDraco = new DRACOLoader().setDecoderPath('/draco/');
    sharedAurigGltf = new GLTFLoader().setDRACOLoader(sharedAurigDraco);
  }
  aurigDracoUsers++;
  try { return await sharedAurigGltf!.loadAsync(path); }
  finally {
    if (--aurigDracoUsers === 0) {
      aurigDracoDisposeTimer = setTimeout(() => {
        aurigDracoDisposeTimer = undefined;
        if (aurigDracoUsers === 0 && sharedAurigDraco) {
          sharedAurigDraco.dispose();
          sharedAurigDraco = null;
          sharedAurigGltf = null;
        }
      }, 8000);
    }
  }
}

export function loadSims4ReferenceClips(glbPath = SIMS4_GLB_PATH): Promise<THREE.AnimationClip[]> {
  const cached = referenceClipsCache.get(glbPath);
  if (cached) return cached;
  const pending = loadAurigGlb(glbPath).then((gltf) => gltf.animations).catch((err) => { referenceClipsCache.delete(glbPath); throw err; });
  referenceClipsCache.set(glbPath, pending);
  return pending;
}

export async function loadSims4AurigClip(
  clipName: string, resolveClipUrl: (name: string) => string = getSims4CacheAurigUrl, referenceGlbPath = SIMS4_GLB_PATH,
): Promise<THREE.AnimationClip> {
  try {
    const embedded = (await loadSims4ReferenceClips(referenceGlbPath)).find((clip) => clip.name === clipName);
    if (embedded) return embedded;
  } catch { /* Fall through to on-demand .aurig.glb */ }
  const def = getAnimationDef(clipName);
  const url = def?.path.endsWith('.aurig.glb') ? `/${def.path.replace(/^\//, '')}` : resolveClipUrl(clipName);
  return loadAurigAnimationAsset(url);
}

// These packs retarget the neck and head independently from Mixamo or CC3 to auRig.
const RETARGETED_NECK_PACK = /^\/animations\/aurig\/(mixamo(?:-all)?|miley|aloneimation|arrival)\//;

function balanceAurigNeck(clip: THREE.AnimationClip, rig: THREE.Object3D): void {
  const neck = rig.getObjectByName('b__Neck__');
  const head = rig.getObjectByName('b__Head__');
  const neckTrack = clip.tracks.find(track => track.name === 'b__Neck__.quaternion');
  const headTrack = clip.tracks.find(track => track.name === 'b__Head__.quaternion');
  if (!neck || !head || !neckTrack || !headTrack ||
      neckTrack.times.length !== headTrack.times.length ||
      !neckTrack.times.every((time, index) => time === headTrack.times[index])) {
    throw new Error(`Pistes de nuque et de tête auRig incompatibles pour « ${clip.name} »`);
  }

  const inverseRestNeck = neck.quaternion.clone().invert();
  const inverseRestHead = head.quaternion.clone().invert();
  const headFromChest = new THREE.Quaternion();
  const neckMotion = new THREE.Quaternion();
  const balancedNeck = new THREE.Quaternion();
  const headRotation = new THREE.Quaternion();

  // Measure extension along the upper spine in chest space, using the bind pose as its limit.
  const spineAxis = neck.position.clone().normalize();
  const restOffset = head.position.clone().applyQuaternion(neck.quaternion);
  const restHeight = restOffset.dot(spineAxis);
  const restRadial = restOffset.clone().addScaledVector(spineAxis, -restHeight);
  const offset = new THREE.Vector3();
  const limitedOffset = new THREE.Vector3();
  const extensionCorrection = new THREE.Quaternion();

  for (let i = 0; i < neckTrack.values.length; i += 4) {
    headRotation.fromArray(headTrack.values, i);
    headFromChest.fromArray(neckTrack.values, i).multiply(headRotation);
    neckMotion.copy(inverseRestNeck).multiply(headFromChest).multiply(inverseRestHead).normalize();
    // Share the motion relative to bind pose across both joints and preserve the resulting gaze.
    balancedNeck.identity().slerp(neckMotion, 0.5).premultiply(neck.quaternion).normalize();
    offset.copy(head.position).applyQuaternion(balancedNeck);
    const height = offset.dot(spineAxis);
    if (height > restHeight) {
      limitedOffset.copy(offset).addScaledVector(spineAxis, -height);
      if (limitedOffset.lengthSq() <= Number.EPSILON) limitedOffset.copy(restRadial);
      limitedOffset.setLength(restRadial.length()).addScaledVector(spineAxis, restHeight);
      extensionCorrection.setFromUnitVectors(offset.normalize(), limitedOffset.normalize());
      balancedNeck.premultiply(extensionCorrection).normalize();
    }
    balancedNeck.toArray(neckTrack.values, i);
    headRotation.copy(balancedNeck).invert().multiply(headFromChest).normalize().toArray(headTrack.values, i);
  }
}

export function prepareAurigAnimationAsset(url: string, { animations, scene }: Pick<GLTF, 'animations' | 'scene'>): THREE.AnimationClip {
  const clip = animations[0];
  if (!clip) throw new Error(`Aucune piste trouvée dans ${url}`);
  if (!RETARGETED_NECK_PACK.test(url)) return clip;
  const corrected = clip.clone();
  balanceAurigNeck(corrected, scene);
  return corrected;
}

export function loadAurigAnimationAsset(url: string): Promise<THREE.AnimationClip> {
  const cached = onDemandClipCache.get(url);
  if (cached) return cached;
  const pending = loadAurigGlb(url)
    .then(gltf => prepareAurigAnimationAsset(url, gltf))
    .catch((err) => { onDemandClipCache.delete(url); throw err; });
  onDemandClipCache.set(url, pending);
  return pending;
}

export function createBreastPhysicsState(root: THREE.Object3D): BreastPhysicsState {
  const bones: THREE.Bone[] = [];
  root.traverse((obj) => { if ((obj as THREE.Bone).isBone) bones.push(obj as THREE.Bone); });
  const spineBone = bones.find((b) => b.name === 'b__Spine2__') ?? bones.find((b) => b.name === 'b__Spine1__') ?? null;
  const breastBones = bones
    .filter((b) => b.name === 'b__CAS_L_Breast__' || b.name === 'b__CAS_R_Breast__')
    .map((bone) => ({ bone, restPos: bone.position.clone(), restQuat: bone.quaternion.clone(), restScale: bone.scale.clone() }));
  return { spineBone, breastBones, prevSpinePos: null, prevSpineVel: new THREE.Vector3(), disp: new THREE.Vector3(), vel: new THREE.Vector3() };
}

export function stepBreastSpringPhysics(state: BreastPhysicsState, delta: number, enabled: boolean, intensity: number): void {
  const { breastBones, spineBone } = state;
  if (breastBones.length === 0) return;
  if (!spineBone || !enabled || intensity <= 0) {
    for (const st of breastBones) { st.bone.position.copy(st.restPos); st.bone.quaternion.copy(st.restQuat); st.bone.scale.copy(st.restScale); }
    state.prevSpinePos = null; state.prevSpineVel.set(0, 0, 0); state.disp.set(0, 0, 0); state.vel.set(0, 0, 0);
    return;
  }
  spineBone.updateMatrixWorld(true);
  spineBone.getWorldPosition(_spineWorldPos);
  const dt = Math.min(delta, 0.04);
  if (state.prevSpinePos && dt > 1e-4) {
    _spineDeltaVel.subVectors(_spineWorldPos, state.prevSpinePos).divideScalar(dt).clampLength(0, 600);
    _localAccel.subVectors(_spineDeltaVel, state.prevSpineVel).divideScalar(dt * 100);
    state.prevSpineVel.copy(_spineDeltaVel);
    if (spineBone.parent) { spineBone.parent.getWorldQuaternion(_parentWorldQInv).invert(); _localAccel.applyQuaternion(_parentWorldQInv); }
    const stiffness = 68, damping = 9.0;
    state.vel.x += (-_localAccel.x * 0.012 * intensity - stiffness * state.disp.x - damping * state.vel.x) * dt;
    state.vel.y += (-_localAccel.y * 0.012 * intensity - stiffness * state.disp.y - damping * state.vel.y) * dt;
    state.vel.z += (-_localAccel.z * 0.012 * intensity - stiffness * state.disp.z - damping * state.vel.z) * dt;
    state.disp.addScaledVector(state.vel, dt).clampLength(0, 0.035 * intensity);
  } else state.prevSpinePos = _spineWorldPos.clone();
  state.prevSpinePos.copy(_spineWorldPos);

  for (const st of breastBones) {
    _localGrav.set(0, -1, 0);
    if (st.bone.parent) { st.bone.parent.getWorldQuaternion(_parentWorldQInv).invert(); _localGrav.applyQuaternion(_parentWorldQInv); }
    const sagY = Math.max(-0.018, Math.min(0.018, _localGrav.y * 0.010 * intensity + state.disp.y));
    const sagX = Math.max(-0.022, Math.min(0.022, _localGrav.x * 0.012 * intensity + state.disp.x));
    const sagZ = Math.max(-0.015, Math.min(0.015, _localGrav.z * 0.008 * intensity + state.disp.z));
    st.bone.position.set(st.restPos.x + sagX, st.restPos.y + sagY, st.restPos.z + sagZ);
    _breastEuler.set(sagZ * 6.0, sagX * 4.0, sagY * 5.0, 'ZXY');
    st.bone.quaternion.copy(st.restQuat).multiply(_breastQ.setFromEuler(_breastEuler));
    const squash = 1.0 + Math.max(-0.18, Math.min(0.18, state.disp.x * 4.5));
    const volumeInv = 1.0 / Math.sqrt(Math.max(0.5, squash));
    st.bone.scale.set(st.restScale.x * squash, st.restScale.y * volumeInv, st.restScale.z * volumeInv);
  }
}

export interface UseAurigClipPlayerOptions {
  target: THREE.Object3D | null;
  clipName: string | null;
  initialClips?: THREE.AnimationClip[];
  prepareClip: (clip: THREE.AnimationClip) => THREE.AnimationClip;
  resolveClipUrl?: (clipName: string) => string;
  loopRepeat?: boolean;
  resetOnStop?: boolean;
  seekTime?: number | null;
  seekVersion?: number;
  invalidate: () => void;
  onClipLoading?: (loading: boolean) => void;
  onClipActivated?: (name: string, action: THREE.AnimationAction, mixer: THREE.AnimationMixer) => void;
  onStopped?: () => void;
  onError?: (err: Error, clipName: string) => void;
}

/** Shared React hook driving an auRig or retargeted skeleton via THREE.AnimationMixer + breast spring physics. */
export function useAurigClipPlayer({
  target, clipName, initialClips, prepareClip, resolveClipUrl, loopRepeat = true,
  resetOnStop = true, seekTime = null, seekVersion = 0, invalidate,
  onClipLoading, onClipActivated, onStopped, onError,
}: UseAurigClipPlayerOptions) {
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionsRef = useRef<Map<string, THREE.AnimationAction>>(new Map());
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const activeNameRef = useRef<string | null>(null);
  const breastStateRef = useRef<BreastPhysicsState | null>(null);

  const refs = useRef({ resolveClipUrl, onClipLoading, onClipActivated, onStopped, onError });
  refs.current = { resolveClipUrl, onClipLoading, onClipActivated, onStopped, onError };

  useLayoutEffect(() => {
    if (!target) {
      mixerRef.current = null; actionsRef.current = new Map(); activeActionRef.current = null;
      activeNameRef.current = null; breastStateRef.current = null;
      return;
    }
    const mixer = new THREE.AnimationMixer(target);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const clip of initialClips ?? []) {
      const action = mixer.clipAction(prepareClip(clip));
      if (loopRepeat) action.setLoop(THREE.LoopRepeat, Infinity);
      else { action.setLoop(THREE.LoopOnce, 0); action.clampWhenFinished = true; }
      actions.set(clip.name, action);
    }
    mixerRef.current = mixer;
    actionsRef.current = actions;
    activeActionRef.current = null;
    activeNameRef.current = null;
    breastStateRef.current = createBreastPhysicsState(target);
    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(target);
      mixerRef.current = null; actionsRef.current = new Map(); activeActionRef.current = null;
      activeNameRef.current = null; breastStateRef.current = null;
    };
  }, [target, initialClips, loopRepeat, prepareClip]);

  useEffect(() => {
    const mixer = mixerRef.current;
    if (!target || !mixer) return;
    if (clipName === null) {
      activeActionRef.current?.stop();
      activeActionRef.current = null;
      activeNameRef.current = null;
      if (resetOnStop) resetSceneSkeletonToRest(target);
      refs.current.onStopped?.();
      refs.current.onClipLoading?.(false);
      invalidate();
      return;
    }
    let cancelled = false;
    const activate = (action: THREE.AnimationAction) => {
      if (cancelled) return;
      const prev = activeActionRef.current;
      if (prev && prev !== action) prev.stop();
      action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      activeActionRef.current = action;
      activeNameRef.current = clipName;
      refs.current.onClipActivated?.(clipName, action, mixer);
      invalidate();
    };
    const existing = actionsRef.current.get(clipName);
    if (existing) { refs.current.onClipLoading?.(false); activate(existing); return; }

    refs.current.onClipLoading?.(true);
    void loadSims4AurigClip(clipName, refs.current.resolveClipUrl).then(
      (rawClip) => {
        if (cancelled || mixerRef.current !== mixer) return;
        refs.current.onClipLoading?.(false);
        const action = mixer.clipAction(prepareClip(rawClip));
        if (loopRepeat) action.setLoop(THREE.LoopRepeat, Infinity);
        else { action.setLoop(THREE.LoopOnce, 0); action.clampWhenFinished = true; }
        actionsRef.current.set(clipName, action);
        activate(action);
      },
      (err) => {
        if (cancelled) return;
        refs.current.onClipLoading?.(false);
        refs.current.onError?.(err instanceof Error ? err : new Error(String(err)), clipName);
      },
    );
    return () => { cancelled = true; };
  }, [target, initialClips, clipName, loopRepeat, prepareClip, resetOnStop, invalidate]);

  useEffect(() => {
    if (seekTime === null || !mixerRef.current || !activeActionRef.current) return;
    const action = activeActionRef.current;
    const dur = action.getClip().duration || 1;
    action.time = Math.max(0, Math.min(dur, seekTime));
    mixerRef.current.update(0);
    invalidate();
  }, [seekTime, seekVersion, invalidate]);

  const stepPlayer = useCallback((
    delta: number, playing: boolean, speed: number,
    playback: PreviewPlayback | undefined,
    breast?: { enabled: boolean; intensity: number },
    manualTime?: { time: number; looping: boolean },
  ): number | null => {
    const mixer = mixerRef.current;
    const action = activeActionRef.current;
    if (!mixer || !action || (clipName !== null && activeNameRef.current !== clipName)) return null;
    const dur = action.getClip().duration || 0;
    if (playback && playback.ready && dur > 0) {
      action.time = previewPlaybackTime(playback, dur);
      mixer.update(0);
    } else if (manualTime) {
      action.paused = true;
      action.time = dur > 0 ? (manualTime.looping ? manualTime.time % dur : Math.min(manualTime.time, dur)) : 0;
      mixer.update(0);
    } else if (playing) {
      mixer.update(Math.min(delta, 0.1) * speed);
      invalidate();
    }
    if (breast && breastStateRef.current) {
      stepBreastSpringPhysics(breastStateRef.current, playing ? delta : 0, breast.enabled, breast.intensity);
    }
    return dur;
  }, [clipName, invalidate]);

  const getActiveClip = useCallback(() => (
    activeNameRef.current === clipName ? activeActionRef.current?.getClip() ?? null : null
  ), [clipName]);

  return { stepPlayer, getActiveClip };
}
