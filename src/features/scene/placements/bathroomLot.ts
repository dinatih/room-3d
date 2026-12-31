/**
 * bathroomLot.ts — Manifeste déclaratif pur TS de la salle de bains (source unique
 * partagée entre BathroomPlacements.tsx et objectTransforms.ts).
 */
import {
  BATH_EAST_WALL,
  BATH_NORTH_WALL,
  BATH_WEST_WALL,
  SHOWER_SOUTH_WALL,
  pEast,
  pNorth,
  pWest,
} from '../wallData';
import { BATHROOM_STORAGE_ITEMS, MIXA_BEBE_TRANSFORM, TOWEL_RACK_TRANSFORM } from '../items/bathroomStorage';
import { rectangle } from '../sims4/routing/geometry';
import type { LotPlacementEntry } from './lotManifest';

// Encombrements SDB partagés (purs, sans import React/Three pour éviter tout cycle).
export const TOILET_W = 40;
export const TOILET_D = 70;
const TOILET_OBSTACLE_INSET = 5;
const TOILET_FOOTPRINT = rectangle(0, 0, TOILET_W - 2 * TOILET_OBSTACLE_INSET, TOILET_D - 2 * TOILET_OBSTACLE_INSET);
export const HAVBACK_D = 49;
export const SHOWER_W = 71;
export const SHOWER_D = 71;
export const SDB_CLOSET_W = pWest('bath-se') - pEast('shower-ne');
export const SDB_CLOSET_D = 7;
export const SDB_CLOSET_X = (pEast('shower-ne') + pWest('bath-se')) / 2;
export const SDB_CLOSET_Z = pNorth('shower-ne') + SDB_CLOSET_D / 2;
// Rail + double porte coulissante uniquement (exclut l'étagère triangulaire suspendue à 170 cm et le Grejig intérieur).
const SDB_CLOSET_FOOTPRINT = rectangle(0, 0, SDB_CLOSET_W, SDB_CLOSET_D);

/** Ancrage local du rouleau WC sur le couvercle du réservoir (repère local du WC, slot _deco_sml_*). */
export const TOILET_PAPER_ON_TANK_LOCAL: [number, number, number] = [-10, 83.82, -25.8];

/** Repère local commun aux accessoires posés autour du meuble vasque. */
export const BATHROOM_VANITY_ACCESSORIES_ORIGIN: [number, number, number] = [
  BATH_EAST_WALL - 76,
  0,
  BATH_NORTH_WALL,
];

/** Manifeste unique des équipements & rangements SDB (clés camelCase pour accès par point). */
export const BATHROOM_LOT = {
  vasqueSdb: {
    id: 'vasque-sdb',
    itemName: 'Meuble Vasque SDB',
    position: [BATH_EAST_WALL - 76, 14, BATH_NORTH_WALL + HAVBACK_D / 2],
    simY: 0,
    rotationY: 0,
    pieMenuLabel: 'Lavabo Salle de bain',
    smartObjectId: 'vasque-sdb',
  },
  toilet: {
    id: 'toilet',
    itemName: 'WC President',
    position: [BATH_WEST_WALL + 60, 1, BATH_NORTH_WALL + TOILET_D / 2 + 1.5],
    simY: 0,
    rotationY: 0,
    pieMenuLabel: 'WC President',
    actionObjectId: 'toilet',
    skipMerge: true,
    routing: { footprint: TOILET_FOOTPRINT },
  },
  shower: {
    id: 'shower',
    itemName: 'Cabine de Douche',
    position: [BATH_WEST_WALL + SHOWER_W / 2, 0, SHOWER_SOUTH_WALL - SHOWER_D / 2],
    rotationY: 0,
    skipMerge: true,
  },
  sdbCloset: {
    id: 'sdb-closet',
    itemName: 'Placard SDB',
    position: [SDB_CLOSET_X, 0, SDB_CLOSET_Z],
    rotationY: 0,
    pieMenuLabel: 'Placard SDB',
    actionObjectId: 'sdb-closet',
    smartObjectId: 'sdb-closet',
    routing: { footprint: SDB_CLOSET_FOOTPRINT },
  },
  vathultSink: {
    id: 'vathult-sink',
    itemName: 'Bandeau LED Våthult',
    position: [BATH_EAST_WALL - 76, 176, BATH_NORTH_WALL - 2],
    rotationY: 0,
    pieMenuLabel: 'Lumière Lavabo',
    actionObjectId: 'vathult40467548',
  },
  towelRackSdb: {
    id: 'towel-rack-sdb',
    itemName: 'Porte-serviettes WY008-3',
    position: TOWEL_RACK_TRANSFORM.position,
    rotationY: TOWEL_RACK_TRANSFORM.rotationY,
  },
  mixaBebe: {
    id: 'mixa-bebe',
    itemName: 'Mixa Bébé 750 ml',
    position: MIXA_BEBE_TRANSFORM.position,
    rotationY: MIXA_BEBE_TRANSFORM.rotationY,
  },
  fishToiletBrushRed: {
    id: 'fish-toilet-brush-red',
    itemName: 'Brosse WC poisson',
    position: [(BATH_WEST_WALL + 60 + TOILET_W / 2 + BATH_EAST_WALL - 76 - 62 / 2) / 2, 15, BATH_NORTH_WALL + 7.95 / 2],
    rotationY: 0,
    pieMenuLabel: 'Brosse WC poisson',
    actionObjectId: 'fish-toilet-brush-red',
  },
  sprayCleanerBath: {
    id: 'spray-cleaner-bath',
    itemName: 'Spray nettoyant transparent SDB',
    position: [(BATH_WEST_WALL + 60 + TOILET_W / 2 + BATH_EAST_WALL - 76 - 62 / 2) / 2, 0, BATH_NORTH_WALL + HAVBACK_D / 2],
    rotationY: 0,
  },
  dronaBathroomWest: {
    id: 'drona-bathroom-west',
    itemName: BATHROOM_STORAGE_ITEMS['drona-bathroom-west'].label,
    position: BATHROOM_STORAGE_ITEMS['drona-bathroom-west'].position,
    rotationY: BATHROOM_STORAGE_ITEMS['drona-bathroom-west'].rotationY,
    pieMenuLabel: BATHROOM_STORAGE_ITEMS['drona-bathroom-west'].label,
    smartObjectId: 'drona-bathroom-west',
  },
  dronaBathroomEast: {
    id: 'drona-bathroom-east',
    itemName: BATHROOM_STORAGE_ITEMS['drona-bathroom-east'].label,
    position: BATHROOM_STORAGE_ITEMS['drona-bathroom-east'].position,
    rotationY: BATHROOM_STORAGE_ITEMS['drona-bathroom-east'].rotationY,
    pieMenuLabel: BATHROOM_STORAGE_ITEMS['drona-bathroom-east'].label,
    smartObjectId: 'drona-bathroom-east',
  },
} satisfies Record<string, LotPlacementEntry>;

export function bathroomLotTransform(key: keyof typeof BATHROOM_LOT) {
  const entry = BATHROOM_LOT[key] as LotPlacementEntry;
  return {
    position: [entry.position[0], entry.simY ?? entry.position[1], entry.position[2]] as [number, number, number],
    rotationY: entry.rotationY ?? 0,
  };
}
