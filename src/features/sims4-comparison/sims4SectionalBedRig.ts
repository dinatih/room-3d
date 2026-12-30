import { Quaternion, Vector3, type AnimationClip } from 'three';
import { BED_FRAME_LENGTH, BED_FRAME_WIDTH } from '../scene/furniturePositions';
import { utakerSeatAnchors } from '../scene/items/utakerBedRig';
import type { Sims4BedSupport } from './sims4BedContacts';
import { isSectionalSofaSeatedClip, SECTIONAL_SOFA_TRANSITION_RE, type Sims4ClipPlacement, type Sims4RigAnchor } from './sims4Types';

const CM_PER_METER = 100;
const [westSeat] = utakerSeatAnchors('west');
export const WEST_BED_SEAT_INVERSE = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -westSeat.rotY);
const seatDepth = new Vector3(westSeat.offset[0], 0, 0).applyQuaternion(WEST_BED_SEAT_INVERSE).z / CM_PER_METER;

// Straight sectional module RIG d7fa065aab7df9d0 (SimulationPreload.package).
// Subroots 2–3 and 4–5 supply the outer and inner spacing. Seat 0 supplies the forward frame and feet.
const SOURCE_SEAT_Y = 0.485;
const SOURCE_SEAT_Z = 0.06;
const SOURCE_FOOT_Z = 0.49;
const SOURCE_FOOT_Y = 0.111;
const SOURCE_FOOT_X = 0.099;
const SOURCE_FOOT_ROT_Y = 0.087156;
const SOURCE_FOOT_W = 0.996195;

export const SECTIONAL_BED_SEATS = [
  { index: 2, namespace: 'sitTemplate', pair: 'outer', x: -0.375 },
  { index: 3, namespace: 'sitTemplate1', pair: 'outer', x: 0.375 },
  { index: 4, namespace: 'sitTemplate', pair: 'inner', x: -0.265 },
  { index: 5, namespace: 'sitTemplate1', pair: 'inner', x: 0.265484 },
].map(({ index, namespace, pair, x }) => {
  const pelvis: Sims4RigAnchor = { pos: [0, westSeat.seatY / CM_PER_METER, seatDepth], rot: [0, 0, 0, 1] };
  const footZ = seatDepth + SOURCE_FOOT_Z - SOURCE_SEAT_Z;
  const targets: Record<string, Sims4RigAnchor> = {
    [`_IKtarget_butt_${index}`]: pelvis,
    [`_IKtarget_L_foot_${index}`]: { pos: [SOURCE_FOOT_X, SOURCE_FOOT_Y, footZ], rot: [0, SOURCE_FOOT_ROT_Y, 0, SOURCE_FOOT_W] },
    [`_IKtarget_R_foot_${index}`]: { pos: [-SOURCE_FOOT_X, SOURCE_FOOT_Y, footZ], rot: [0, -SOURCE_FOOT_ROT_Y, 0, SOURCE_FOOT_W] },
  };
  return {
    namespace,
    pair,
    name: `b__subroot__${index}`,
    x,
    targets,
    anchor: { ...pelvis, pos: [x, pelvis.pos[1], pelvis.pos[2]] } satisfies Sims4RigAnchor,
  };
});

export function sectionalBedAnchor(clip: Sims4ClipPlacement): Sims4RigAnchor | undefined {
  const ik = clip.rootIk;
  if (!isSectionalSofaSeatedClip(clip.clip) || ik?.bone !== '_IKtarget_butt_' || ik.weight <= 0.5) return;
  const startsOuter = SECTIONAL_SOFA_TRANSITION_RE.exec(clip.clip)?.[1].toLowerCase() === 'sit_to_intimate';
  const pair = startsOuter ? 'outer' : 'inner';
  return SECTIONAL_BED_SEATS.find(seat => seat.namespace === ik.namespace && seat.pair === pair)?.anchor;
}

export function sectionalBedTravel(clipName: string): number | undefined {
  const transition = SECTIONAL_SOFA_TRANSITION_RE.exec(clipName);
  if (!transition) return;
  const namespace = transition[2].toLowerCase() === 'x' ? 'sitTemplate' : 'sitTemplate1';
  const seats = SECTIONAL_BED_SEATS.filter(seat => seat.namespace === namespace);
  const outer = seats.find(seat => seat.pair === 'outer')!;
  const inner = seats.find(seat => seat.pair === 'inner')!;
  return transition[1].toLowerCase() === 'sit_to_intimate' ? inner.x - outer.x : outer.x - inner.x;
}

export function fitSectionalBedTravel(clip: AnimationClip, travel: number): AnimationClip {
  const fitted = clip.clone();
  const track = fitted.tracks.find(track => track.name === 'b__ROOT_bind__.position');
  const values = track?.values;
  if (!values || values.length < 6) throw new Error(`Piste de déplacement du bassin introuvable pour ${clip.name}.`);
  const start = values[0];
  const displacement = values[values.length - 3] - start;
  if (!displacement) throw new Error(`La transition ${clip.name} ne contient aucun déplacement latéral.`);
  // Keep the sampled timing and overshoot, and fit the two endpoints to the bed's bones.
  const scale = travel / displacement;
  for (let i = 0; i < values.length; i += 3) values[i] = start + (values[i] - start) * scale;
  return fitted;
}

export function sectionalBedSupport(position: Sims4BedSupport['position'], quaternion: Sims4BedSupport['quaternion']): Sims4BedSupport {
  const halfWidth = BED_FRAME_LENGTH / 2;
  const halfLength = BED_FRAME_WIDTH / 2;
  return {
    position, quaternion,
    sourceBounds: {
      min: [-halfWidth / CM_PER_METER, 0, -halfLength / CM_PER_METER],
      max: [halfWidth / CM_PER_METER, SOURCE_SEAT_Y, halfLength / CM_PER_METER],
    },
    sourceHeight: SOURCE_SEAT_Y * CM_PER_METER,
    mattressHeight: westSeat.seatY,
    halfWidth, halfLength,
  };
}
