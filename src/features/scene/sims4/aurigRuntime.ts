import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getAnimationDef, resolveAnimationId } from '../animations/animationResolver';
import { getSims4CacheAurigUrl, SIMS4_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { retargetAurigShoulders } from '../character/retargetAurigShoulders';
import type { PreviewPlayback } from '../character/characterTypes';

export const SIMS4_AURIG_DEFAULT_ROOT_Y = 1.0122;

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

export function transformAurigRoot(clip: THREE.AnimationClip, position: THREE.Vector3, rotation: THREE.Quaternion): THREE.AnimationClip {
  const transformed = clip.clone();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  for (const track of transformed.tracks) {
    if (track.name === 'b__ROOT_bind__.position') {
      for (let i = 0; i < track.values.length; i += 3) {
        v.fromArray(track.values, i).applyQuaternion(rotation).add(position).toArray(track.values, i);
      }
    } else if (track.name === 'b__ROOT_bind__.quaternion') {
      for (let i = 0; i < track.values.length; i += 4) {
        q.fromArray(track.values, i).premultiply(rotation).toArray(track.values, i);
      }
    }
  }
  return transformed;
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

const RETARGETED_SHOULDER_PACK = /^\/animations\/aurig\/(mixamo|miley|arrival)\//;

export function prepareAurigAnimationAsset(url: string, { animations, scene }: Pick<GLTF, 'animations' | 'scene'>): THREE.AnimationClip {
  const clip = animations[0];
  if (!clip) throw new Error(`Aucune piste trouvée dans ${url}`);
  if (!RETARGETED_SHOULDER_PACK.test(url)) return clip;
  const corrected = clip.clone();
  retargetAurigShoulders(corrected, scene, false);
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

/** Shared React hook driving an auRig or retargeted skeleton via THREE.AnimationMixer. */
export function useAurigClipPlayer({
  target, clipName, initialClips, prepareClip, resolveClipUrl, loopRepeat = true,
  resetOnStop = true, seekTime = null, seekVersion = 0, invalidate,
  onClipLoading, onClipActivated, onStopped, onError,
}: UseAurigClipPlayerOptions) {
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionsRef = useRef<Map<string, THREE.AnimationAction>>(new Map());
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const activeNameRef = useRef<string | null>(null);

  const refs = useRef({ resolveClipUrl, onClipLoading, onClipActivated, onStopped, onError });
  refs.current = { resolveClipUrl, onClipLoading, onClipActivated, onStopped, onError };

  useLayoutEffect(() => {
    if (!target) {
      mixerRef.current = null; actionsRef.current = new Map(); activeActionRef.current = null;
      activeNameRef.current = null;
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
    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(target);
      mixerRef.current = null; actionsRef.current = new Map(); activeActionRef.current = null;
      activeNameRef.current = null;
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
    return dur;
  }, [clipName, invalidate]);

  const getActiveClip = useCallback(() => (
    activeNameRef.current === clipName ? activeActionRef.current?.getClip() ?? null : null
  ), [clipName]);

  return { stepPlayer, getActiveClip };
}
