import type * as THREE from 'three';
import { captureAnimationClip, captureAnimationRig, restoreAnimationClip, type RigNode } from './animationSerialization';
import type { AnimationSource } from './animationSource';
import type { AnimationRequest, AnimationResponse } from './animation.worker';
import { characterRuntimeStats } from './characterRuntime';

const MAX_IDLE_CLIPS = 48;
interface RigLibrary { target: RigNode; users: number; clips: Map<string, { promise: Promise<THREE.AnimationClip>; users: number }> }
const libraries = new Map<string, RigLibrary>();
const jobs = new Map<number, { request: AnimationRequest; resolve: (clip: THREE.AnimationClip) => void; reject: (error: Error) => void }>();
let worker: Worker | undefined, nextId = 0;
let failure: Error | undefined;
export function animationLibraryStats() {
  return { rigs: libraries.size, users: [...libraries.values()].reduce((n, rig) => n + rig.users, 0), clips: [...libraries.values()].reduce((n, rig) => n + rig.clips.size, 0), pending: jobs.size };
}
function stopWorker() {
  worker?.terminate();
  worker = undefined;
}

function fail(error: Error): void {
  stopWorker();
  failure = error;
  for (const job of jobs.values()) job.reject(error);
  jobs.clear();
}

export function acquireAnimationLibrary(scene: THREE.Object3D) {
  const target = captureAnimationRig(scene);
  const key = JSON.stringify(target);
  let library = libraries.get(key);
  if (!library) { library = { target, users: 0, clips: new Map() }; libraries.set(key, library); }
  library.users++;
  const current = library;
  const retained = new Set<string>();
  const evictIdleClips = () => {
    let idleCount = 0;
    for (const entry of current.clips.values()) if (entry.users === 0) idleCount++;
    if (idleCount <= MAX_IDLE_CLIPS) return;
    for (const [k, entry] of current.clips) {
      if (entry.users > 0) continue;
      current.clips.delete(k);
      if (--idleCount <= MAX_IDLE_CLIPS) break;
    }
  };
  const discard = (clipKey: string) => {
    if (!retained.delete(clipKey)) return;
    const entry = current.clips.get(clipKey);
    if (!entry) return;
    entry.users--;
    if (entry.users === 0) {
      // Déplacer en fin de Map (MRU) et n'évincer que si le budget inactif est dépassé.
      current.clips.delete(clipKey);
      current.clips.set(clipKey, entry);
      evictIdleClips();
    }
  };
  return {
    release() {
      for (const clipKey of retained) discard(clipKey);
      if (--current.users === 0) libraries.delete(key);
    },
    discard(path: string, animationId: string, rootMotionSpace?: AnimationRequest['rootMotionSpace']) { discard(`${path}:${animationId}:${rootMotionSpace ?? ''}`); },
    prepare(path: string, animationId: string, source: AnimationSource, rootMotionSpace?: AnimationRequest['rootMotionSpace']): Promise<THREE.AnimationClip> {
      if (failure) return Promise.reject(failure);
      const clipKey = `${path}:${animationId}:${rootMotionSpace ?? ''}`;
      const cached = current.clips.get(clipKey);
      if (cached) {
        if (!retained.has(clipKey)) { retained.add(clipKey); cached.users++; }
        current.clips.delete(clipKey);
        current.clips.set(clipKey, cached);
        return cached.promise;
      }
      const clip = source.animations[0];
      if (!clip) return Promise.reject(new Error(`Animation source has no clip: ${path}`));
      const prepared = new Promise<THREE.AnimationClip>((resolve, reject) => {
        const id = ++nextId;
        const clipData = captureAnimationClip(clip);
        clipData.name = animationId;
        const request: AnimationRequest = { id, target: current.target, source: captureAnimationRig(source.scene), clip: clipData, rootMotionSpace };
        jobs.set(id, { request, resolve: clip => { clip.name = animationId; resolve(clip); }, reject });
        if (worker) send(request);
        else resumeWorker();
      });
      retained.add(clipKey);
      current.clips.set(clipKey, { promise: prepared, users: 1 });
      return prepared;
    },
  };
}

function send(request: AnimationRequest) {
  try {
    worker!.postMessage(request);
  } catch (error) {
    fail(error instanceof Error ? error : new Error(String(error)));
  }
}

function resumeWorker() {
  if (document.hidden || worker || jobs.size === 0 || failure) return;
  try {
    worker = new Worker(new URL('./animation.worker.ts', import.meta.url), { type: 'module', name: 'room-animation' });
  } catch (error) {
    fail(error instanceof Error ? error : new Error(String(error)));
    return;
  }
  worker.onerror = event => fail(new Error(`Animation worker: ${event.message}`));
  worker.onmessageerror = () => fail(new Error('Animation worker response could not be decoded'));
  worker.onmessage = ({ data }: MessageEvent<AnimationResponse>) => {
    const job = jobs.get(data.id);
    if (!job) { fail(new Error('Unknown animation worker response')); return; }
    jobs.delete(data.id);
    const metric = characterRuntimeStats.preparation;
    metric.calls++; metric.totalMs += data.milliseconds; metric.maxMs = Math.max(metric.maxMs, data.milliseconds);
    try {
      if (data.ok) job.resolve(restoreAnimationClip(data.clip));
      else job.reject(new Error(data.error));
    } catch (error) {
      job.reject(error instanceof Error ? error : new Error(String(error)));
    }
    if (jobs.size === 0) stopWorker();
  };
  for (const job of jobs.values()) send(job.request);
}

function syncWorkerVisibility() {
  if (document.hidden) stopWorker();
  else resumeWorker();
}

if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', syncWorkerVisibility);
  window.addEventListener('pagehide', stopWorker);
  window.addEventListener('pageshow', resumeWorker);
}

if (import.meta.hot) import.meta.hot.dispose(() => {
  document.removeEventListener('visibilitychange', syncWorkerVisibility);
  window.removeEventListener('pagehide', stopWorker);
  window.removeEventListener('pageshow', resumeWorker);
  fail(new Error('Animation worker replaced during hot reload'));
});
