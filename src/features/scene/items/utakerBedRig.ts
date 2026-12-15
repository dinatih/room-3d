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
  { x: -BED_FRAME_LENGTH / 2, z: -BED_FRAME_WIDTH / 2 },
  { x:  BED_FRAME_LENGTH / 2, z: -BED_FRAME_WIDTH / 2 },
  { x:  BED_FRAME_LENGTH / 2, z:  BED_FRAME_WIDTH / 2 },
  { x: -BED_FRAME_LENGTH / 2, z:  BED_FRAME_WIDTH / 2 },
];
export const UTAKER_FOOT_TARGETS = ['_IKtarget_L_foot_', '_IKtarget_R_foot_'] as const;
// Stance measured from the adult seat targets of the Sims 4 double bed, in cm.
export const UTAKER_FOOT_HALF_SPACING = 9.9;
export const UTAKER_FOOT_FORWARD = 51.5;

export const utakerFreeSide = (wall: UtakerSide): UtakerSide => wall === 'west' ? 'east' : 'west';
export const utakerHasTopper = (side: UtakerSide, isDouble: boolean) => side === (isDouble ? 'east' : 'west');
export const utakerSleepSurfaceName = (side: UtakerSide) => side === 'west' ? 'BedWestSleepSurface' : 'BedEastSleepSurface';
export const utakerPreviewWestZ = (isDouble: boolean) => -BED_FRAME_WIDTH - (isDouble ? 0 : PREVIEW_AISLE_WIDTH);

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
    const x = doubleWall ? (1 - index) * BED_FRAME_LENGTH / 3 : SINGLE_BED_POSITIONS[side].z - aisleRows[index];
    return {
      slotId,
      label,
      seatAnchor: `${objectId}:${slotId}:_IKtarget_butt_`,
      offset: [x, 0, facing * (BED_FRAME_WIDTH - HUMAN_BODY_RADIUS) / 2] as [number, number, number],
      approachOffset: [x, 0, facing * (BED_FRAME_WIDTH / 2 + HUMAN_BODY_RADIUS)] as [number, number, number],
      rotY: facing === 1 ? 0 : Math.PI,
      seatY,
    };
  });
}
