import * as THREE from 'three';
import { captureAnimationRig, restoreAnimationRig } from './animationSerialization';
import { resolveTargetBoneName } from '../retargeting/boneResolver';
import walkStyles from '../../sims4-comparison/sims4WalkStyles.json';
import { ANIMATION_WALK_SPEEDS } from '../sims4/routing/walkAnimations';
import type { SimInstruction } from '../sims4/objects/types';
import { isToiletObject, interactionActivityForSlot } from '../sims4/interactions/registry';
import type { Emotion } from '../sims4/autonomy/buffs';
import type { SimId } from '../sims4/autonomy/simInfo';
import type { SimTraitId } from '../sims4/autonomy/traits';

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

export const SIMS_WALK_STYLE_SHORT_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(walkStyles).map(([clip, { label }]) => [clip, label]),
);
export const SIMS_WALK_STYLE_LABELS = Object.fromEntries(Object.entries(walkStyles)
  .map(([clip, { label }]) => [clip, `Marche — ${label}`]));
export const SIMS_WALK_STYLES = Object.keys(SIMS_WALK_STYLE_LABELS);
export const SIMS_PEE_WALK = 'walk-cycle-pee';
const SIMS_FOCUSED_WALK = 'walk-cycle-focused';
const SIMS_SHORT_WALK = 'a_loco_default_walk_fullCycle_short_x';
const SIMS_TRUDGE_WALK = 'walk-cycle-trudge';
const SIMS_SLEEPY_WALK = 'a_CAS_loco_walk_sleepy_medium_x';
const SIMS_ANGRY_WALK = 'walk-cycle-angry';
const SIMS_SAD_WALK = 'walk-cycle-sad';
const SIMS_DRAMATIC_WALK = 'walk-cycle-dramatic';
const SIMS_BLIZZARD_WALK = 'a_loco_blizzard_default_walk_medium_x';
const SIMS_ENERGETIC_WALK = 'a_CAS_loco_walk_energetic_medium_x';
const SIMS_POWER_WALK = 'walk-cycle-power';
const SIMS_POWER_WALK_ALT = 'walk-cycle-power-2';
const SIMS_CONFIDENT_WALK = 'a_CAS_loco_walk_confident_medium_x';
const SIMS_PERKY_WALK = 'a_CAS_loco_walk_perky_medium_x';

const FOCUSED_ACTIVITIES = new Set<string>([
  'cleanBathtub',
  'cleanShower',
  'cleanSink',
  'cleanBasin',
  'cleanToilet',
  'cleanCounter',
  'dishes',
  'computer',
  'prepare',
  'oven',
]);

/** Démarche personnelle de base par personnage (cohérente avec son identité et ses traits). */
export const SIM_SIGNATURE_WALKS: Readonly<Record<SimId, string>> = {
  dinatih: 'a_CAS_loco_walk_masculine_medium_x',
  simsa: 'a_CAS_loco_female_walk_x',
  'marissa-sim': 'a_CAS_loco_walk_perky_medium_x',
  'rosanna-sim': 'walk-cycle-patient',
  'delphina-sim': 'a_CAS_loco_walk_confident_medium_x',
  'cha-sim': 'walk-cycle-focused',
  'sabira-sim': 'a_CAS_loco_walk_feminine_medium_x',
  'sara-sim': 'walk-cycle-celebrity',
  'helena-sim': 'a_CAS_loco_walk_swagger_medium_x',
  'lucia-sim': 'a_CAS_loco_walk_energetic_medium_x',
  'inyeong-sim': 'walk-cycle-focused',
  'angelina-sim': 'a_CAS_loco_walk_feminine_medium_x',
  'sandra-sim': 'a_CAS_loco_walk_energetic_medium_x',
  'safa-sim': 'a_CAS_loco_walk_confident_medium_x',
  'rajaa-sim': 'a_CAS_loco_walk_snooty_medium_x',
  'lgbta-sim': 'a_CAS_loco_walk_goofy_medium_x',
  'romana-sim': 'walk-cycle-butler',
  'mariea-sim': 'walk-cycle-focused',
  'jennya-sim': 'a_CAS_loco_walk_feminine_medium_x',
  'coralia-sim': 'a_CAS_loco_walk_perky_medium_x',
  'julia-sim': 'a_CAS_loco_walk_energetic_medium_x',
};

export interface WalkStyleContext {
  actorId: SimId;
  step?: SimInstruction;
  emotion: Emotion;
  energy: number;
  urgentBladder: boolean;
  exhausted: boolean;
  angry: boolean;
  sad: boolean;
  seekingShelter: boolean;
  snowing: boolean;
  yogaActive: boolean;
  traits: readonly SimTraitId[];
}

export function selectSimsWalkStyleName(context: WalkStyleContext): string {
  const { actorId, step, emotion, energy, urgentBladder, exhausted, angry, sad, seekingShelter, snowing, yogaActive, traits } = context;
  const isMale = actorId === 'dinatih';
  const goingToToilet = isToiletObject(step?.objectId) && (step?.slotId === 'use' || step?.slotId === 'use-standing');
  if (goingToToilet && urgentBladder) return SIMS_PEE_WALK;
  if (exhausted) return SIMS_SLEEPY_WALK;
  if (angry) return SIMS_ANGRY_WALK;
  if (sad) return SIMS_SAD_WALK;
  if (seekingShelter) return snowing ? SIMS_BLIZZARD_WALK : SIMS_ENERGETIC_WALK;
  const activity = step?.objectId && step.slotId ? interactionActivityForSlot(step.objectId, step.slotId) : undefined;
  if (yogaActive || (activity !== undefined && FOCUSED_ACTIVITIES.has(activity))) return SIMS_FOCUSED_WALK;
  if (emotion === 'uncomfortable') return energy < 0 ? SIMS_TRUDGE_WALK : SIMS_SHORT_WALK;
  if (emotion === 'energized') {
    if (isMale || !traits.includes('active')) return SIMS_ENERGETIC_WALK;
    return actorId === 'sandra-sim' ? SIMS_POWER_WALK_ALT : SIMS_POWER_WALK;
  }
  if (emotion === 'tense') {
    return actorId === 'sara-sim' || actorId === 'helena-sim' ? SIMS_DRAMATIC_WALK : SIMS_FOCUSED_WALK;
  }
  if (emotion === 'happy') {
    if (isMale) return SIMS_CONFIDENT_WALK;
    if (traits.includes('outgoing') && actorId !== 'lgbta-sim') return SIMS_PERKY_WALK;
  }
  return SIM_SIGNATURE_WALKS[actorId];
}

export function bindSimsWalkStyles(
  mixer: THREE.AnimationMixer, rig: THREE.Object3D, clips: THREE.AnimationClip[], defaultWalk: THREE.AnimationAction,
) {
  const actionsByName = new Map<string, THREE.AnimationAction>([
    [defaultWalk.getClip().name, defaultWalk],
    ...clips.map(clip => [clip.name, mixer.clipAction(clip)] as const),
  ]);
  const root = rig.getObjectByName('b__ROOT_bind__');
  if (!root) throw new Error('Repère de locomotion auRig introuvable');
  let action = defaultWalk;
  let wasMoving = false;
  let previousStep: SimInstruction | undefined;
  return (context: WalkStyleContext, distance: number, delta: number) => {
    const moving = distance > 0;
    const stepChanged = context.step !== previousStep;
    const urgentToilet = isToiletObject(context.step?.objectId)
      && (context.step?.slotId === 'use' || context.step?.slotId === 'use-standing')
      && context.urgentBladder;
    if (moving && (!wasMoving || stepChanged || urgentToilet || context.seekingShelter)) {
      const styleName = selectSimsWalkStyleName(context);
      const selected = actionsByName.get(styleName);
      if (!selected) throw new Error(`Style de marche introuvable : ${styleName}`);
      action = selected;
      previousStep = context.step;
    } else if (!moving) {
      previousStep = context.step;
    }
    wasMoving = moving;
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
