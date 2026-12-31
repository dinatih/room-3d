/**
 * gardenLot.ts — Manifeste déclaratif pur TS du jardin (source unique
 * de placement et d'actions pieMenu pour GardenPlacements.tsx).
 */
import { BATHTUB } from '../bathtubData';
import { SOFA_EAST_TRANSFORM, SOFA_WEST_TRANSFORM } from '../furniturePositions';
import { BONFIRE_FOOTPRINT, BONFIRE_OBJECT_ID, BONFIRE_POSITION } from '../items/bonfireData';
import { ULOTTE_BOWL_POSITION } from '../items/dogBowlData';
import { circleFootprint, stadiumFootprint } from '../sims4/routing/geometry';
import type { LotPlacementEntry } from './lotManifest';

export const GARDEN_LOT = {
  sofaGardenEast: {
    id: 'sofa-garden-east',
    itemName: 'Canapé Jardin Est',
    position: [SOFA_EAST_TRANSFORM.x, 0, SOFA_EAST_TRANSFORM.z],
    rotationY: SOFA_EAST_TRANSFORM.ry,
    pieMenuLabel: 'Canapé Jardin Est',
    actionObjectId: 'armrest-sofa',
    smartObjectId: 'sofa-garden-east',
  },
  sofaGardenWest: {
    id: 'sofa-garden-west',
    itemName: 'Canapé Jardin Ouest',
    position: [SOFA_WEST_TRANSFORM.x, 0, SOFA_WEST_TRANSFORM.z],
    rotationY: SOFA_WEST_TRANSFORM.ry,
    pieMenuLabel: 'Canapé Jardin Ouest',
    actionObjectId: 'armless-sofa',
    smartObjectId: 'sofa-garden-west',
  },
  chestBench: {
    id: 'chest-bench',
    itemName: 'Banc Coffre Jardin',
    position: [40, 0, -94],
    rotationY: Math.PI / 2,
    pieMenuLabel: 'Banc coffre jardin',
    actionObjectId: 'chest-bench',
  },
  bathtubGarden: {
    id: 'bathtub-garden',
    itemName: 'Baignoire Balnéo',
    position: BATHTUB.position,
    rotationY: BATHTUB.rotation[1],
    pieMenuLabel: 'Baignoire Balnéo',
    smartObjectId: 'bathtub-garden',
    routing: { footprint: stadiumFootprint(BATHTUB.width, BATHTUB.length, BATHTUB.cornerRadius) },
  },
  gardenStorage: {
    id: 'garden-storage',
    itemName: 'Boîte de Rangement Vättersö',
    position: [280, 0, -300],
    rotationY: -Math.PI / 2,
    pieMenuLabel: 'Boîte Vättersö',
    actionObjectId: 'vatterso20562909',
  },
  bonfire: {
    id: BONFIRE_OBJECT_ID,
    itemName: 'Feu de bois (Damien)',
    position: BONFIRE_POSITION,
    rotationY: 0,
    pieMenuLabel: 'Feu de bois (Damien)',
    actionObjectId: BONFIRE_OBJECT_ID,
    routing: { footprint: BONFIRE_FOOTPRINT },
  },
  ulotteBowl: {
    id: 'ulotte-bowl',
    itemName: 'Gamelle d’Ulotte — jardin voisin Est',
    position: ULOTTE_BOWL_POSITION,
    rotationY: 0,
    routing: { kind: 'soft', footprint: circleFootprint(15, 8) },
  },
  birdFeeder: {
    id: 'bird-feeder',
    itemName: 'Mangeoire à Oiseaux',
    position: [95, 214, -165],
    rotationY: 0,
  },
  yucca: {
    id: 'yucca',
    itemName: 'Yucca Elephantipes',
    position: [155, 0, -355],
    rotationY: Math.PI,
    routing: { hull: true, maxY: 35 },
  },
  palm: {
    id: 'palm',
    itemName: 'Palmier en Pot',
    position: [100, 0, -145],
    rotationY: 0,
    routing: { solidOnly: true },
  },
} satisfies Record<string, LotPlacementEntry>;
