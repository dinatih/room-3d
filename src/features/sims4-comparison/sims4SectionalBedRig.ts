import { Quaternion, Vector3, type AnimationClip } from 'three';
import { BED_FRAME_LENGTH, BED_FRAME_WIDTH } from '../scene/furniturePositions';
import { UTAKER_SOFA_SOURCE_SEAT_Y, utakerSeatAnchors } from '../scene/items/utakerBedRig';
import type { Sims4BedSupport } from './sims4BedContacts';
import { isSectionalSofaSeatedClip, SECTIONAL_SOFA_TRANSITION_RE, type Sims4ClipPlacement, type Sims4RigAnchor } from './sims4Types';

const CM_PER_METER = 100;
const westSeats = utakerSeatAnchors('west');
const [westSeat] = westSeats;
export const WEST_BED_SEAT_INVERSE = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -westSeat.rotY);

export const SECTIONAL_BED_SEATS = westSeats.map(({ namespace, pair, sofaIndex, offset, seatY }) => {
  const pos = new Vector3(offset[0], seatY, offset[2]).applyQuaternion(WEST_BED_SEAT_INVERSE).divideScalar(CM_PER_METER);
  return {
    namespace,
    pair,
    name: `b__subroot__${sofaIndex}`,
    x: pos.x,
    anchor: {
      pos: [pos.x, pos.y, pos.z],
      rot: [0, 0, 0, 1],
    } satisfies Sims4RigAnchor,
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
      max: [halfWidth / CM_PER_METER, UTAKER_SOFA_SOURCE_SEAT_Y, halfLength / CM_PER_METER],
    },
    sourceHeight: UTAKER_SOFA_SOURCE_SEAT_Y * CM_PER_METER,
    mattressHeight: westSeat.seatY,
    halfWidth, halfLength,
  };
}
