import { MathUtils, Quaternion, Vector3, type Group } from 'three';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import { DRONA_PULL_BAND_GRIP, DRONA_SLIDE_TRAVEL } from '../scene/items/Drona';
import { DRONA_SPECIAL_ITEMS, KALLAX_ASSEMBLY_YAW } from '../scene/items/dronaStorage';
import { KITCHEN_DRONA_ITEMS, KALLAX_CUISINE_DRONA_POSITIONS } from '../scene/items/kallaxCuisineDrona';
import { DRONA_CATCHALL_POSITION } from '../scene/items/kallaxNeDrona';
import { DRONA_SE_ITEMS, KALLAX_SE_DRONA_POSITIONS, LINEN_DRONA_ID } from '../scene/items/kallaxSeDrona';
import type { DronaSlidePreview } from '../scene/items/SlidingDrona';
import { previewPlaybackTime } from '../scene/sims4/aurigRuntime';
import { sample, SIMS4_LIMB_CHAINS, solveLimb } from './sims4CuddlePose';
import type { Sims4DronaPlacement, Vec3Tuple } from './sims4Types';

export const DRONA_CLIPS = { open: 'a2o_storageLockers_open_x', close: 'a2o_storageLockers_close_x' };
export const DRONA_SHELF_LABELS = { se: 'Sud-est', ne: 'Nord-est', nw: 'Nord-ouest', kitchen: 'Cuisine' };

type Shelf = keyof typeof DRONA_SHELF_LABELS;
type Posture = 'stand' | keyof Sims4DronaPlacement['profiles'];
export type DronaHand = 'L' | 'R';
export interface DronaTarget {
  id: string;
  label: string;
  shelf: Shelf;
  position: Vec3Tuple;
  posture: Posture;
  hand: DronaHand;
}

export type KallaxDronaSlidePreview = DronaSlidePreview & { shelf: Shelf };

export const DRONA_TARGETS: DronaTarget[] = [
  { id: 'drona-se-top', ...DRONA_SPECIAL_ITEMS['drona-se-top'], posture: 'high', hand: 'R' },
  ...Object.entries(DRONA_SE_ITEMS).map(([id, item]): DronaTarget => ({
    id, ...item, shelf: 'se', position: KALLAX_SE_DRONA_POSITIONS[item.index], posture: 'stand', hand: 'L',
  })),
  { id: 'drona-se-care', ...DRONA_SPECIAL_ITEMS['drona-se-care'], posture: 'squat', hand: 'R' },
  { id: 'drona-ne-north-upper', ...DRONA_SPECIAL_ITEMS['drona-ne-north-upper'], posture: 'stand', hand: 'R' },
  { id: 'drona-ne-catchall', label: 'Dröna Fourre-tout', shelf: 'ne', position: DRONA_CATCHALL_POSITION, posture: 'stand', hand: 'L' },
  { id: 'drona-ne-north-mid', ...DRONA_SPECIAL_ITEMS['drona-ne-north-mid'], posture: 'squat', hand: 'R' },
  { id: 'drona-ne-south-mid', ...DRONA_SPECIAL_ITEMS['drona-ne-south-mid'], posture: 'squat', hand: 'R' },
  { id: 'drona-ne-north-low', ...DRONA_SPECIAL_ITEMS['drona-ne-north-low'], posture: 'bend', hand: 'R' },
  { id: 'drona-ne-catchall2', ...DRONA_SPECIAL_ITEMS['drona-ne-catchall2'], posture: 'bend', hand: 'L' },
  { id: 'drona-nw-upper', ...DRONA_SPECIAL_ITEMS['drona-nw-upper'], posture: 'stand', hand: 'R' },
  { id: 'drona-nw-trousers', ...DRONA_SPECIAL_ITEMS['drona-nw-trousers'], posture: 'stand', hand: 'R' },
  { id: 'drona-nw-mid-low', ...DRONA_SPECIAL_ITEMS['drona-nw-mid-low'], posture: 'squat', hand: 'R' },
  { id: 'drona-nw-floor', ...DRONA_SPECIAL_ITEMS['drona-nw-floor'], posture: 'bend', hand: 'R' },
  ...Object.entries(KITCHEN_DRONA_ITEMS).map(([id, item]): DronaTarget => ({
    id, ...item, shelf: 'kitchen', position: KALLAX_CUISINE_DRONA_POSITIONS[item.index],
    posture: id === 'drona-kitchen-diy' || id === 'drona-kitchen-old-it' ? 'bend' : 'squat',
    hand: id === 'drona-kitchen-diy' ? 'L' : 'R',
  })),
];
const targetsById = new Map(DRONA_TARGETS.map(target => [target.id, target]));

export function getDronaTarget(id: string | null): DronaTarget {
  return targetsById.get(id ?? LINEN_DRONA_ID) ?? targetsById.get(LINEN_DRONA_ID)!;
}

export function isDronaKallaxClip(clip: string): boolean {
  return clip === DRONA_CLIPS.open || clip === DRONA_CLIPS.close;
}

export function resolveDronaActorClip(target: DronaTarget, clip: string, hand: DronaHand): string {
  const phase = clip === DRONA_CLIPS.open ? 'open' : 'close';
  switch (target.posture) {
    case 'stand': return hand === 'R' ? `drona-stand-${phase}-r` : clip;
    case 'squat':
    case 'high': return hand === 'L' ? `drona-${target.posture}-${phase}-l` : `drona-${target.posture}-${phase}`;
    case 'bend': return hand === 'R' ? `drona-bend-${phase}-r` : `drona-bend-${phase}`;
  }
}

const up = new Vector3(0, 1, 0);

export function createDronaPreview(
  placement: Sims4DronaPlacement,
  target: DronaTarget,
  hand: DronaHand,
  lockerToActor: Quaternion,
  actorPosition: Vec3Tuple,
  actorRotation: Quaternion,
  playback: PreviewPlayback,
) {
  const profile = target.posture === 'stand' ? undefined : placement.profiles[target.posture];
  const frames = profile?.frames ?? placement.frames;
  const rotation = actorRotation.clone().multiply(lockerToActor).normalize();
  const assemblyRotation = rotation.clone().multiply(new Quaternion().setFromAxisAngle(up, KALLAX_ASSEMBLY_YAW));
  const outward = new Vector3(0, 0, -1).applyQuaternion(assemblyRotation);
  const gripOffset = new Vector3(...target.position).add(new Vector3(...DRONA_PULL_BAND_GRIP)).applyQuaternion(assemblyRotation);
  const grip = new Vector3(...placement.gripCenter);
  // Center the character in front of the Dröna pull-band (matching studio smart-object slots).
  grip.x = 0;
  if (profile?.closedDepth !== undefined) grip.z = profile.closedDepth;
  grip.multiplyScalar(100).applyQuaternion(actorRotation).add(new Vector3(...actorPosition));
  grip.y = gripOffset.y;
  const objectPosition = grip.clone().sub(gripOffset).toArray();
  const authoredWrist = hand === 'R' ? placement.wristRotationR : placement.wristRotation;
  const wristRotation = actorRotation.clone().multiply(new Quaternion(...authoredWrist)).normalize();
  const frame = () => sample(frames, playback.ready ? previewPlaybackTime(playback, playback.duration) : 0,
    ([p0, w0], [p1, w1], t) => [MathUtils.lerp(p0, p1, t), MathUtils.lerp(w0, w1, t)]);

  function adjustPose(rig: Group) {
    const [progress, weight] = frame();
    if (weight <= 0) return;
    const [upper, lower, wristBone] = SIMS4_LIMB_CHAINS[hand === 'R' ? 1 : 0].map(name => rig.getObjectByName(name));
    const thumb = rig.getObjectByName(`b__${hand}_Thumb1__`);
    const fingers = rig.getObjectByName(`b__${hand}_Mid0__`);
    if (!upper || !lower || !wristBone || !thumb || !fingers) throw new Error('Repères de prise du Dröna absents du rig Sims 4');
    const fingerCenter = thumb.getWorldPosition(new Vector3()).lerp(fingers.getWorldPosition(new Vector3()), 0.5);
    const wrist = wristBone.getWorldPosition(new Vector3());
    const offset = wrist.sub(fingerCenter).applyQuaternion(wristBone.getWorldQuaternion(new Quaternion()).invert());
    // At full contact the fingers stay on the moving pull-band while the elbow follows the authored pose.
    const position = grip.clone().addScaledVector(outward, DRONA_SLIDE_TRAVEL * progress)
      .add(offset.applyQuaternion(wristRotation));
    solveLimb([upper, lower, wristBone], { position, rotation: wristRotation, weight });
  }

  return {
    objectPosition,
    objectQuaternion: rotation.toArray(),
    slide: { shelf: target.shelf, objectId: target.id, progress: () => frame()[0] } satisfies KallaxDronaSlidePreview,
    adjustPose,
  };
}
