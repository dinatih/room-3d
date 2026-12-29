import { NEIGHBOR_OFFSETS } from '../environmentData';
import type { Polygon } from '../sims4/routing/geometry';

export const BONFIRE_OBJECT_ID = 'bonfire-damien';
export const BONFIRE_GLB_PATH = '/animations/sims4/studio/obj_bonfire.glb';
/** Echelle du feu de camp Sims 4 (diametre natif ~3 m -> foyer de jardin ~1,95 m). */
export const BONFIRE_SCALE = 0.65;
export const BONFIRE_RADIUS = 150 * BONFIRE_SCALE;
/** Rayon de stationnement autour du foyer (equivalant aux b__subroot__N mis a l'echelle). */
export const BONFIRE_SLOT_RADIUS = 146;

const east = NEIGHBOR_OFFSETS[1];
/** Centre nord de la pelouse de Damien, degage de la terrasse bois (z >= -430) et de la limite Est (x = 700). */
export const BONFIRE_POSITION: [number, number, number] = [east.x + 150, 0, -610];

const SEGMENTS = 12;
export const BONFIRE_FOOTPRINT: Polygon = Array.from({ length: SEGMENTS }, (_, i) => {
  const angle = (i / SEGMENTS) * Math.PI * 2;
  return {
    x: Math.cos(angle) * BONFIRE_RADIUS,
    z: Math.sin(angle) * BONFIRE_RADIUS,
  };
});
