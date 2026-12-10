import * as THREE from 'three';
import { captureAnimationRig, restoreAnimationRig } from './animationSerialization';
import { resolveTargetBoneName } from '../retargeting/boneResolver';
import { ANIMATION_WALK_SPEEDS } from '../ai/agent/agentWalkAnimations';

const speeds = new WeakMap<THREE.AnimationClip, number>();

/** Measure the retargeted, scaled rig, rather than assuming every actor has the same stride. */
export function getWalkCycleSpeed(clip: THREE.AnimationClip, scene: THREE.Object3D): number | null {
  if (!Object.prototype.hasOwnProperty.call(ANIMATION_WALK_SPEEDS, clip.name)) return null;
  return measureWalkCycleSpeed(clip, scene);
}

export function measureWalkCycleSpeed(clip: THREE.AnimationClip, scene: THREE.Object3D): number {
  const cached = speeds.get(clip);
  if (cached !== undefined) return cached;
  const rig = restoreAnimationRig(captureAnimationRig(scene));
  const feet = ['Left', 'Right'].map(side => {
    const name = resolveTargetBoneName(rig, `${side}ToeBase`) ?? resolveTargetBoneName(rig, `${side}Foot`);
    const foot = name ? rig.getObjectByName(name) : undefined;
    if (!foot) throw new Error(`Pied manquant pour calibrer ${clip.name} : ${side}`);
    return foot;
  });
  const times = [...new Set(clip.tracks.flatMap(track => [...track.times]))].sort((a, b) => a - b);
  if (times.length < 2) throw new Error(`Échantillons insuffisants pour calibrer ${clip.name}`);
  const mixer = new THREE.AnimationMixer(rig);
  mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true;
  let previous: THREE.Vector3[] | undefined;
  let previousTime = times[0], distance = 0, supportDuration = 0;
  for (const time of times) {
    mixer.setTime(time);
    // getWorldPosition updates each foot's ancestors; unrelated joints need no matrices.
    const points = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
    if (previous) {
      // Measure longitudinal travel of the lower forefoot, excluding its forward swing.
      const support = points[0].y + previous[0].y <= points[1].y + previous[1].y ? 0 : 1;
      const travel = (previous[support].z - points[support].z) * (clip.name === 'walking-backward' ? -1 : 1);
      if (travel > 0) {
        distance += travel;
        supportDuration += time - previousTime;
      }
    }
    previous = points;
    previousTime = time;
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(rig);
  const speed = distance / supportDuration;
  if (!Number.isFinite(speed) || speed <= 0) throw new Error(`Foulée invalide : ${clip.name}`);
  speeds.set(clip, speed);
  return speed;
}

export function walkTimeScale(distance: number, delta: number, cycleSpeed: number): number {
  return delta > 0 ? distance / (delta * cycleSpeed) : 0;
}

const postureCurves = new WeakMap<THREE.AnimationClip, ((progress: number) => number) | null>();

/** Normalized 0..1 horizontal root/pelvis displacement curve for sit/stand transitions. */
export function postureMotionCurve(clip: THREE.AnimationClip): ((progress: number) => number) | undefined {
  const cached = postureCurves.get(clip);
  if (cached !== undefined) return cached ?? undefined;
  const track = clip.tracks.find(t => t.name.endsWith('.position') && /pelvis|hips|root/i.test(t.name))
    ?? clip.tracks.find(t => t.name.endsWith('.position'));
  if (!track || clip.duration <= 0 || track.times.length < 2) { postureCurves.set(clip, null); return undefined; }
  const times = track.times;
  const vals = track.values;
  const last = times.length - 1;
  const dx = vals[last * 3] - vals[0];
  const dz = vals[last * 3 + 2] - vals[2];
  const totalSq = dx * dx + dz * dz;
  if (totalSq < 1e-8) { postureCurves.set(clip, null); return undefined; }
  const evalXZ = (t: number): [number, number] => {
    if (t <= times[0]) return [vals[0], vals[2]];
    if (t >= times[last]) return [vals[last * 3], vals[last * 3 + 2]];
    let i = 0;
    while (i < last - 1 && times[i + 1] < t) i++;
    const span = times[i + 1] - times[i];
    const f = span > 0 ? (t - times[i]) / span : 0;
    return [vals[i * 3] + (vals[(i + 1) * 3] - vals[i * 3]) * f, vals[i * 3 + 2] + (vals[(i + 1) * 3 + 2] - vals[i * 3 + 2]) * f];
  };
  const samples = 32;
  const values = new Float32Array(samples + 1);
  for (let i = 0; i <= samples; i++) {
    const [x, z] = evalXZ((i / samples) * clip.duration);
    const proj = ((x - vals[0]) * dx + (z - vals[2]) * dz) / totalSq;
    values[i] = Math.max(0, Math.min(1, proj));
  }
  const curve = (progress: number) => {
    const clamped = Math.max(0, Math.min(1, progress)) * samples;
    const i = Math.min(samples - 1, Math.floor(clamped));
    const f = clamped - i;
    return values[i] + (values[i + 1] - values[i]) * f;
  };
  postureCurves.set(clip, curve);
  return curve;
}
