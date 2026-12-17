import * as THREE from 'three';
import { captureAnimationRig, restoreAnimationRig } from './animationSerialization';
import { resolveTargetBoneName } from '../retargeting/boneResolver';
import walkStyles from '../../sims4-comparison/sims4WalkStyles.json';
import { ANIMATION_WALK_SPEEDS } from '../ai/agent/agentWalkAnimations';

const speeds = new WeakMap<THREE.AnimationClip, number>();

/** Measure the retargeted, scaled rig, rather than assuming every actor has the same stride. */
export function getWalkCycleSpeed(clip: THREE.AnimationClip, scene: THREE.Object3D): number | null {
  if (!Object.prototype.hasOwnProperty.call(ANIMATION_WALK_SPEEDS, clip.name) && !SIMS_WALK_STYLES.includes(clip.name)) return null;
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

export const SIMS_WALK_STYLE_LABELS = Object.fromEntries(Object.entries(walkStyles)
  .map(([clip, { label }]) => [clip, `Marche — ${label}`]));
export const SIMS_WALK_STYLES = Object.keys(SIMS_WALK_STYLE_LABELS);
export const SIMS_STAIR_CLIPS = {
  a_loco_stairs_startUp_walk_x: 'Marche — Monter le seuil',
  a_loco_stairs_startDown_walk_x: 'Marche — Descendre du seuil',
};

export function bindSimsStairs(mixer: THREE.AnimationMixer, clips: THREE.AnimationClip[]) {
  const [up, down] = clips.map(source => {
    const clip = source.clone();
    const root = clip.tracks.find(track => track.name === 'b__ROOT_bind__.position');
    if (!root || root.times.length < 2) throw new Error(`Trajectoire d’escalier introuvable : ${clip.name}`);
    const first = root.values.slice(0, 3), last = root.values.slice(-3);
    const start = root.times[0], end = root.times[root.times.length - 1];
    // The controller drives travel and the 25 cm rise. Keep only the pose's motion around that trajectory.
    for (let i = 0; i < root.times.length; i++) {
      const t = (root.times[i] - start) / (end - start);
      for (let axis = 0; axis < 3; axis++) {
        const baseline = axis === 1 ? first[axis] : 0;
        root.values[i * 3 + axis] += baseline - THREE.MathUtils.lerp(first[axis], last[axis], t);
      }
    }
    const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    return action;
  });
  let active: THREE.AnimationAction | undefined;
  let heightDelta = 0;
  return {
    sample(moving: boolean, elevationChange: number) {
      if (!moving) active = undefined;
      else if (elevationChange) {
        heightDelta = elevationChange;
        active = (elevationChange > 0 ? up : down).reset();
      } else if (active && active.time >= active.getClip().duration) active = undefined;
      return active;
    },
    heightOffset(action: THREE.AnimationAction) {
      return action === active ? -heightDelta * (1 - action.time / action.getClip().duration) : 0;
    },
  };
}

export function bindSimsWalkStyles(
  mixer: THREE.AnimationMixer, rig: THREE.Object3D, clips: THREE.AnimationClip[], defaultWalk: THREE.AnimationAction,
) {
  const actions = [defaultWalk, ...clips.map(clip => mixer.clipAction(clip))];
  const root = rig.getObjectByName('b__ROOT_bind__');
  if (!root) throw new Error('Repère de locomotion auRig introuvable');
  let action = defaultWalk;
  let previousStep: object | undefined;
  return (step: object | undefined, distance: number, delta: number) => {
    if (distance > 0 && step !== previousStep) {
      previousStep = step;
      const choices = actions.filter(candidate => candidate !== action);
      action = choices[Math.floor(Math.random() * choices.length)];
    }
    action.setEffectiveTimeScale(walkTimeScale(distance, delta, measureWalkCycleSpeed(action.getClip(), rig)));
    return action;
  };
}

export function walkTimeScale(distance: number, delta: number, cycleSpeed: number): number {
  return delta > 0 ? distance / (delta * cycleSpeed) : 0;
}

/** Normalized 0..1 horizontal root/pelvis displacement curve for sit/stand transitions. */
export function postureMotionCurve(clip: THREE.AnimationClip): ((progress: number) => number) | undefined {
  const track = clip.tracks.find(t => t.name.endsWith('.position') && /pelvis|hips|root/i.test(t.name))
    ?? clip.tracks.find(t => t.name.endsWith('.position'));
  if (!track || clip.duration <= 0 || track.times.length < 2) return undefined;
  const { times, values } = track;
  const n = times.length;
  const hipHeight = Math.max(Math.abs(values[1]), Math.abs(values[(n - 1) * 3 + 1]), 0.1);
  // Sims 4 sit/stand clips switch between approach and seat coordinates in one frame;
  // unwrap that origin jump so body motion follows the continuous hip trajectory.
  const xs = new Float64Array(n);
  const zs = new Float64Array(n);
  xs[0] = values[0];
  zs[0] = values[2];
  for (let i = 1; i < n; i++) {
    const dt = times[i] - times[i - 1];
    let stepX = values[i * 3] - values[(i - 1) * 3];
    let stepZ = values[i * 3 + 2] - values[(i - 1) * 3 + 2];
    if (dt > 0 && Math.hypot(stepX, stepZ) / dt > 6 * hipHeight) {
      const neighbors = [
        i >= 2 && times[i - 1] > times[i - 2]
          ? { dt: times[i - 1] - times[i - 2], dx: xs[i - 1] - xs[i - 2], dz: zs[i - 1] - zs[i - 2] } : null,
        i + 1 < n && times[i + 1] > times[i]
          ? { dt: times[i + 1] - times[i], dx: values[(i + 1) * 3] - values[i * 3], dz: values[(i + 1) * 3 + 2] - values[i * 3 + 2] } : null,
      ].filter((sample): sample is NonNullable<typeof sample> => sample !== null);
      const vx = neighbors.length ? neighbors.reduce((sum, s) => sum + s.dx / s.dt, 0) / neighbors.length : 0;
      const vz = neighbors.length ? neighbors.reduce((sum, s) => sum + s.dz / s.dt, 0) / neighbors.length : 0;
      stepX = vx * dt;
      stepZ = vz * dt;
    }
    xs[i] = xs[i - 1] + stepX;
    zs[i] = zs[i - 1] + stepZ;
  }
  const dx = xs[n - 1] - xs[0];
  const dz = zs[n - 1] - zs[0];
  const totalSq = dx * dx + dz * dz;
  if (totalSq < 1e-8) return undefined;
  return (progress: number) => {
    const t = Math.max(0, Math.min(1, progress)) * clip.duration;
    let i = 0;
    while (i < n - 2 && times[i + 1] < t) i++;
    const f = times[i + 1] > times[i] ? (t - times[i]) / (times[i + 1] - times[i]) : 0;
    const x = xs[i] + (xs[i + 1] - xs[i]) * f;
    const z = zs[i] + (zs[i + 1] - zs[i]) * f;
    return Math.max(0, Math.min(1, ((x - xs[0]) * dx + (z - zs[0]) * dz) / totalSq));
  };
}
