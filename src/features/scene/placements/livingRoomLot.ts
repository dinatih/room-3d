/**
 * livingRoomLot.ts — Manifeste déclaratif pur TS du séjour (source unique
 * partagée entre LivingRoomPlacements.tsx et objectTransforms.ts).
 */
import { FURNITURE_WALL_CLEARANCE, ROOM_D, ROOM_W } from '../wallData';
import { KALLAX_NE_POSITION, KALLAX_NE_ROTATION } from '../items/kallaxNeDrona';
import { KALLAX_NW_POSITION, KALLAX_NW_ROTATION } from '../items/dronaStorage';
import { SHOE_HAT_RACK } from '../shoeHatRackData';
import type { LotPlacementEntry } from './lotManifest';

// Closed TILLREDA GLB measures 44.99 cm across the east-wall axis (45 cm nominal),
// wider than the 39 cm-deep Kallax above it.
const FREEZER_WIDTH = 45;

export const LIVING_ROOM_LOT = {
  kallaxNeStack: {
    id: 'kallax-ne',
    itemName: 'Kallax NE',
    position: KALLAX_NE_POSITION,
    rotationY: KALLAX_NE_ROTATION,
    skipMerge: true,
  },
  kallaxNwStack: {
    id: 'kallax-nw',
    itemName: 'Kallax NW',
    position: KALLAX_NW_POSITION,
    rotationY: KALLAX_NW_ROTATION,
    skipMerge: true,
  },
  freezer: {
    id: 'freezer',
    itemName: 'Congélateur CHIQ',
    position: [ROOM_W - FREEZER_WIDTH / 2 - FURNITURE_WALL_CLEARANCE, 0, ROOM_D - SHOE_HAT_RACK.width - 47.37 / 2 - FURNITURE_WALL_CLEARANCE],
    rotationY: Math.PI,
  },
} satisfies Record<string, LotPlacementEntry>;

export function livingRoomLotTransform(key: keyof typeof LIVING_ROOM_LOT) {
  const entry = LIVING_ROOM_LOT[key] as LotPlacementEntry;
  return {
    position: [entry.position[0], entry.simY ?? entry.position[1], entry.position[2]] as [number, number, number],
    rotationY: entry.rotationY ?? 0,
  };
}
