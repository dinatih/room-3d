/**
 * furniturePositions.ts — Définitions centralisées des positions et orientations
 * pour les meubles mobiles/multipositions manipulés via le HoverMenu.
 * Partagé entre le rendu 3D (Placements), les obstacles (furnitureObstacles)
 * et le système de SmartObjects (smartObjectRegistry / agentInstructionCoords).
 */

import { SHOE_HAT_RACK } from './shoeHatRackData';
import { ROOM_D, ROOM_W, FURNITURE_WALL_CLEARANCE } from './wallData';

export interface FurnitureTransform {
  x: number;
  y?: number;
  z: number;
  ry: number;
}

/** Positions réellement affichées, y compris pendant les transitions animées. */
export const movingFurniture = new Set<string>();
export const currentFurnitureTransforms: Record<string, FurnitureTransform> = {};

// Configuration lit double au mur Ouest : plateaux Bollsidan 68 × 36 cm,
// dos au mur Est, avec 3 cm de dégagement pour les plinthes au sol.
// Le bureau 2 touche le congélateur sous le Kallax SE
// (centre à ROOM_D - largeur porte-chaussures - demi-profondeur congélateur - dégagement Sud ; profondeur : 47.37 cm).
// Kallax NW : empreinte au sol mesurée sur le GLB (profondeur 20.051 × 2, largeur 41), collée aux murs Ouest et Nord.
export const KALLAX_NW_WALL_EXTENTS = { west: 20.051, north: 20.5 };
const KALLAX_NW_SOUTH_Z = KALLAX_NW_WALL_EXTENTS.north * 2 + FURNITURE_WALL_CLEARANCE;
const DESK_WIDTH = 68;
const DESK_DEPTH = 36;
const EAST_DESK_X = ROOM_W - FURNITURE_WALL_CLEARANCE - DESK_DEPTH / 2;
const FREEZER_NORTH_Z = ROOM_D - SHOE_HAT_RACK.width - 47.37 - FURNITURE_WALL_CLEARANCE;
const EAST_DESK2_Z = FREEZER_NORTH_Z - DESK_WIDTH / 2;
// DIMPA : centre X=19, profondeur 22 cm ; bureaux accolés côté séjour.
export const DIMPA_X = 19;
const DIMPA_DESK_X = DIMPA_X + 22 / 2 + DESK_DEPTH / 2;

export const DESK1_POSITIONS: readonly FurnitureTransform[] = [
  { x: 73.5, z: 18,   ry: 0           },
  { x: EAST_DESK_X, z: EAST_DESK2_Z - DESK_WIDTH, ry: -Math.PI / 2 },
  { x: 40,   z: 60,   ry: Math.PI     },
  { x: DIMPA_DESK_X, z: 155, ry: Math.PI / 2 },
];

export const DESK2_POSITIONS: readonly FurnitureTransform[] = [
  { x: 136, z: 18, ry: Math.PI     },
  { x: EAST_DESK_X, z: EAST_DESK2_Z, ry: Math.PI / 2 },
  { x: 240, z: 120, ry: Math.PI     },
  { x: 73.5, z: 18, ry: Math.PI     },
  { x: DIMPA_DESK_X, z: 155 + DESK_WIDTH, ry: -Math.PI / 2 },
];

export const BED_FRAME_WIDTH = 83;
export const BED_FRAME_LENGTH = 205;

// Lits Ouest : remontés vers le Nord jusqu'au contact du Kallax NW.
const WEST_BED_Z = KALLAX_NW_SOUTH_Z + BED_FRAME_LENGTH / 2;
const WEST_BED_SOUTH_Z = KALLAX_NW_SOUTH_Z + BED_FRAME_LENGTH;
const SMORKULL_WIDTH = 65;

const DOUBLE_WEST_OFFSET_Z = 16;

export const SMORKULL_POSITIONS: readonly FurnitureTransform[] = [
  { x: 96,  z: WEST_BED_SOUTH_Z + DOUBLE_WEST_OFFSET_Z + SMORKULL_WIDTH / 2, ry: Math.PI / 2 + (20 * Math.PI) / 180 }, // collée au sud du lit Ouest, tournée de 20° vers le centre du séjour
  { x: 150, z: 100, ry: Math.PI      },
  { x: 150, z: 300, ry: Math.PI      },
  { x: 240, z: 38,  ry: -Math.PI / 2 }, // devant KallaxNE
  { x: DIMPA_DESK_X + DESK_DEPTH / 2 + 66 / 2, z: 155, ry: -Math.PI / 2 }, // devant bureau 1 / DIMPA
];

export const AIRPERFORMER_POSITIONS: readonly FurnitureTransform[] = [
  { x: 257, z: 76, ry: 0 },
  { x: 200, z: 100,  ry: 0 },
];

export const AIRPERFORMER_REMOTE_POSITIONS: readonly FurnitureTransform[] = [
  { x: 0, y: 105.5, z: 0, ry: 0 },
  { x: 120, y: 72.5, z: 20, ry: 0.1 },
  { x: 280, y: 77.5, z: 40, ry: -Math.PI / 4 },
];

export interface DoubleBedConfig {
  label: string;
  west: { x: number; z: number };
  east: { x: number; z: number };
}

export const SINGLE_BED_POSITIONS = {
  west: { x: 77, z: WEST_BED_Z, ry: Math.PI / 2 },
  east: { x: ROOM_W - 45.5, z: 190, ry: Math.PI / 2 },
} as const;

export const DOUBLE_BED_POSITIONS: readonly DoubleBedConfig[] = [
  { label: 'Mur Ouest', west: { x: DIMPA_X + 22 / 2 + BED_FRAME_WIDTH / 2, z: WEST_BED_Z + DOUBLE_WEST_OFFSET_Z }, east: { x: DIMPA_X + 22 / 2 + BED_FRAME_WIDTH * 1.5, z: WEST_BED_Z + DOUBLE_WEST_OFFSET_Z } },
  { label: 'Mur Est',   west: { x: ROOM_W - 128.5, z: 190 },     east: { x: ROOM_W - 45.5, z: 190 } },
];

// Positions du lit Ouest (Utåker frame Ouest / 'bed-west')
export const BED_WEST_POSITIONS: readonly FurnitureTransform[] = DOUBLE_BED_POSITIONS.map(p => ({
  x: p.west.x,
  z: p.west.z,
  ry: Math.PI / 2,
}));

// Positions du lit Est (Utåker frame Est / 'bed-east')
export const BED_EAST_POSITIONS: readonly FurnitureTransform[] = DOUBLE_BED_POSITIONS.map(p => ({
  x: p.east.x,
  z: p.east.z,
  ry: Math.PI / 2,
}));

// Centre global du lit double (Utåker double / 'bed-double')
export const BED_DOUBLE_CENTER_POSITIONS: readonly FurnitureTransform[] = DOUBLE_BED_POSITIONS.map(p => ({
  x: (p.west.x + p.east.x) / 2,
  z: (p.west.z + p.east.z) / 2,
  ry: Math.PI / 2,
}));

export const SOFA_EAST_TRANSFORM: FurnitureTransform = { x: 270, z: -110, ry: -Math.PI / 2 };
export const SOFA_WEST_TRANSFORM: FurnitureTransform = { x: 100, z: -80, ry: Math.PI / 2 };
export const GARDEN_SOFA_SEAT_Y = 40;

export const DYNAMIC_FURNITURE_ANCHORS: Record<string, readonly FurnitureTransform[]> = {
  'desk1-position': DESK1_POSITIONS,
  'desk2-position': DESK2_POSITIONS,
  'smorkull-position': SMORKULL_POSITIONS,
  'airperformer-position': AIRPERFORMER_POSITIONS,
  'airperformer-remote-position': AIRPERFORMER_REMOTE_POSITIONS,
  'bed-position': BED_DOUBLE_CENTER_POSITIONS,
  'bed-west-position': BED_WEST_POSITIONS,
  'bed-east-position': BED_EAST_POSITIONS,
};
