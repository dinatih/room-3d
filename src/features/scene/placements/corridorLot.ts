/**
 * corridorLot.ts — Manifeste déclaratif pur TS du couloir (source unique
 * partagée entre CorridorPlacements.tsx et objectTransforms.ts).
 */
import {
  CORRIDOR_NORTH_WALL,
  DOOR_START,
  KITCHEN_EAST_WALL,
  KITCHEN_SOUTH_WALL,
  PARTITION_THICKNESS,
} from '../wallData';
import type { LotPlacementEntry } from './lotManifest';

export const CORRIDOR_LOT = {
  corridorCloset: {
    id: 'corridor-closet',
    itemName: 'Placard Couloir',
    position: [(KITCHEN_EAST_WALL + PARTITION_THICKNESS + DOOR_START) / 2, 0, (CORRIDOR_NORTH_WALL + KITCHEN_SOUTH_WALL) / 2],
    rotationY: 0,
    pieMenuLabel: 'Placard Couloir',
    actionObjectId: 'corridor-closet',
    smartObjectId: 'corridor-closet',
  },
} satisfies Record<string, LotPlacementEntry>;

export function corridorLotTransform(key: keyof typeof CORRIDOR_LOT) {
  const entry = CORRIDOR_LOT[key] as LotPlacementEntry;
  return {
    position: [entry.position[0], entry.simY ?? entry.position[1], entry.position[2]] as [number, number, number],
    rotationY: entry.rotationY ?? 0,
  };
}
