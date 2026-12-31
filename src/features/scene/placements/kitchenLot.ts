/**
 * kitchenLot.ts — Manifeste déclaratif pur TS de la cuisine (source unique
 * partagée entre KitchenPlacements.tsx et objectTransforms.ts).
 */
import { KITCHEN_WEST_WALL, ROOM_D } from '../wallData';
import { KALLAX_CUISINE_POSITION, KALLAX_CUISINE_ROTATION } from '../items/kallaxCuisineDrona';
import type { LotPlacementEntry } from './lotManifest';

export const KITCHEN_LOT = {
  /** Origine de référence du bloc cuisine (partagée avec objectTransforms et les accessoires). */
  cuisineGroup: {
    id: 'cuisine-group',
    itemName: 'Meubles Cuisine',
    position: [KITCHEN_WEST_WALL, 0, ROOM_D],
    rotationY: 0,
  },
  /** Placement du groupe structurel CuisineGroup (centré sur le meuble, tourné de π). */
  cuisineEquipment: {
    id: 'cuisine-group',
    itemName: 'Meubles Cuisine',
    position: [KITCHEN_WEST_WALL + 50, 0, ROOM_D + 30],
    rotationY: Math.PI,
    skipMerge: true,
  },
  kallaxCuisine: {
    id: 'kallax-cuisine',
    itemName: 'Kallax Cuisine',
    position: KALLAX_CUISINE_POSITION,
    rotationY: KALLAX_CUISINE_ROTATION,
    skipMerge: true,
  },
  kolvatten: {
    id: 'kolvatten00594176',
    itemName: 'KÖLVATTEN éclairage LED avec capteur',
    position: [KITCHEN_WEST_WALL + 1.8, 153, ROOM_D + 41.5],
    rotationY: Math.PI / 2,
    pieMenuLabel: 'Barre · Cuisine',
    actionObjectId: 'kolvatten00594176',
  },
} satisfies Record<string, LotPlacementEntry>;

export function kitchenLotTransform(key: keyof typeof KITCHEN_LOT) {
  const entry = KITCHEN_LOT[key] as LotPlacementEntry;
  return {
    position: [entry.position[0], entry.simY ?? entry.position[1], entry.position[2]] as [number, number, number],
    rotationY: entry.rotationY ?? 0,
  };
}
