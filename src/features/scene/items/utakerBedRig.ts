import { HUMAN_BODY_RADIUS } from '../doorObstacles';
import { BED_FRAME_LENGTH, BED_FRAME_WIDTH, SINGLE_BED_POSITIONS } from '../furniturePositions';

export type UtakerSide = 'west' | 'east';
const PREVIEW_AISLE_WIDTH = 100;

const SEAT_ROWS = [
  { slotId: 'seat-north', label: 'Nord' },
  { slotId: 'seat-middle', label: 'Milieu' },
  { slotId: 'seat-south', label: 'Sud' },
] as const;

export const UTAKER_SEAT_IDS = SEAT_ROWS.map(row => row.slotId);
export const UTAKER_FOOTPRINT = [
  { x: -BED_FRAME_WIDTH / 2,  z: -BED_FRAME_LENGTH / 2 },
  { x:  BED_FRAME_WIDTH / 2,  z: -BED_FRAME_LENGTH / 2 },
  { x:  BED_FRAME_WIDTH / 2,  z:  BED_FRAME_LENGTH / 2 },
  { x: -BED_FRAME_WIDTH / 2,  z:  BED_FRAME_LENGTH / 2 },
];
export const UTAKER_FOOT_TARGETS = ['_IKtarget_L_foot_', '_IKtarget_R_foot_'] as const;
// Stance measured from the adult seat targets of the Sims 4 double bed, in cm.
export const UTAKER_FOOT_HALF_SPACING = 9.9;
export const UTAKER_FOOT_FORWARD = 51.5;

// Universal transition slots matching the Sims 4 sofa rig layout (indices 3..12),
// scaled horizontally to the UTÅKER seat spacing and seated on topY.
const TRANSITION_SLOT_SPECS = [
  { index: 3,  x: -30.2, z:  6.2 },
  { index: 4,  x:  30.2, z:  6.2 },
  { index: 5,  x: -75.0, z: 10.5 },
  { index: 6,  x:   0.0, z: 10.5 },
  { index: 7,  x:   0.0, z: 10.5 },
  { index: 8,  x:  75.0, z: 10.5 },
  { index: 9,  x: -64.0, z:  8.9 },
  { index: 10, x: -11.0, z:  8.9 },
  { index: 11, x:  11.0, z:  8.9 },
  { index: 12, x:  64.0, z:  8.9 },
] as const;
const SOFA_OUTER_SEAT_X = 75.0;

export function utakerTransitionSlots(side: UtakerSide, doubleWall?: UtakerSide) {
  if (doubleWall && side !== utakerFreeSide(doubleWall)) return [];
  const facing = (doubleWall ? side === 'east' : side === 'west') ? 1 : -1;
  const objectId = doubleWall ? 'bed-double' : `bed-${side}`;
  const seatY = utakerMattressTop(side, utakerHasTopper(side, Boolean(doubleWall)));
  const xScale = (BED_FRAME_LENGTH / 3) / SOFA_OUTER_SEAT_X;
  return TRANSITION_SLOT_SPECS.map(({ index, x, z }) => ({
    index,
    subrootName: `${objectId}:b__subroot__${index}`,
    slotName: `${objectId}:_universalTransition_slot_${index}`,
    position: [facing * z, seatY, x * xScale] as [number, number, number],
  }));
}

export const utakerFreeSide = (wall: UtakerSide): UtakerSide => wall === 'west' ? 'east' : 'west';
export const utakerHasTopper = (side: UtakerSide, isDouble: boolean) => side === (isDouble ? 'east' : 'west');
export const utakerSleepSurfaceName = (side: UtakerSide) => side === 'west' ? 'BedWestSleepSurface' : 'BedEastSleepSurface';
export const utakerPreviewEastX = (isDouble: boolean) => isDouble ? BED_FRAME_WIDTH / 2 : (BED_FRAME_WIDTH + PREVIEW_AISLE_WIDTH) / 2;
export const utakerPreviewWestX = (isDouble: boolean) => -utakerPreviewEastX(isDouble);

export const UTAKER_DOUBLE_SLEEP_SLOTS = {
  west: { slotId: 'lie-down-length-1', label: 'Gauche', x: -2 * BED_FRAME_WIDTH / 3 },
  middle: { slotId: 'lie-down-length-2', label: 'Milieu', x: 0 },
  east: { slotId: 'lie-down-length-3', label: 'Droite', x: 2 * BED_FRAME_WIDTH / 3 },
} as const;

export function utakerDoubleSleepOffsets(slotId: string, freeSide: UtakerSide) {
  const slot = Object.values(UTAKER_DOUBLE_SLEEP_SLOTS).find(slot => slot.slotId === slotId);
  if (!slot) throw new Error(`Place de couchage UTÅKER inconnue : ${slotId}`);
  const freeFrameX = freeSide === 'west' ? -BED_FRAME_WIDTH / 2 : BED_FRAME_WIDTH / 2;
  const approachSpacing = BED_FRAME_LENGTH / 3;
  return {
    bedX: slot.x - freeFrameX,
    // In the sleep animation's frame, the foot of the bed is toward negative Z.
    approachZ: slot === UTAKER_DOUBLE_SLEEP_SLOTS.middle ? -approachSpacing
      : slot === UTAKER_DOUBLE_SLEEP_SLOTS[freeSide] ? 0 : approachSpacing,
  };
}

export function utakerMattressTop(side: UtakerSide, hasTopper: boolean) {
  const base = side === 'west' ? 35 : 29;
  return base + (hasTopper ? 4 : 0);
}

/** Furniture-local pelvis, footing and entry frames shared by the rig and the SmartObject. */
export function utakerSeatAnchors(side: UtakerSide, doubleWall?: UtakerSide) {
  if (doubleWall && side !== utakerFreeSide(doubleWall)) return [];
  const facing = (doubleWall ? side === 'east' : side === 'west') ? 1 : -1;
  const { west, east } = SINGLE_BED_POSITIONS;
  const aisleRows = [
    Math.max(west.z, east.z) - BED_FRAME_LENGTH / 2 + HUMAN_BODY_RADIUS,
    (west.z + east.z) / 2,
    Math.min(west.z, east.z) + BED_FRAME_LENGTH / 2 - HUMAN_BODY_RADIUS,
  ];
  const objectId = doubleWall ? 'bed-double' : `bed-${side}`;
  const seatY = utakerMattressTop(side, utakerHasTopper(side, Boolean(doubleWall)));
  return SEAT_ROWS.map(({ slotId, label }, index) => {
    const z = doubleWall ? (index - 1) * BED_FRAME_LENGTH / 3 : aisleRows[index] - SINGLE_BED_POSITIONS[side].z;
    return {
      slotId,
      label,
      seatAnchor: `${objectId}:${slotId}:_IKtarget_butt_`,
      offset: [facing * (BED_FRAME_WIDTH - HUMAN_BODY_RADIUS) / 2, 0, z] as [number, number, number],
      approachOffset: [facing * (BED_FRAME_WIDTH / 2 + HUMAN_BODY_RADIUS), 0, z] as [number, number, number],
      rotY: facing === 1 ? Math.PI / 2 : -Math.PI / 2,
      seatY,
    };
  });
}
