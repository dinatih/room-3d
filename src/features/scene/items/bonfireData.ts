import { NEIGHBOR_OFFSETS } from '../environmentData';
import type { Polygon } from '../sims4/routing/geometry';

export const BONFIRE_OBJECT_ID = 'bonfire-damien';
export const BONFIRE_GLB_PATH = '/animations/sims4/studio/obj_bonfire.glb';
/** Echelle du feu de camp Sims 4 (diametre natif ~3 m -> foyer de jardin ~1,95 m). */
export const BONFIRE_SCALE = 0.65;
export const BONFIRE_RADIUS = 150 * BONFIRE_SCALE;

/** Positions natives b__subroot__0..15 de obj_bonfire.glb mises a l'echelle (0.65 -> 65 cm/m). */
export const BONFIRE_SUBROOTS: ReadonlyArray<{
  slotId: string;
  offset: [number, number, number];
  rotY: number;
}> = [
  { slotId: 'b__subroot__0', offset: [-146.25, 0, 0], rotY: 1.22173 },
  { slotId: 'b__subroot__1', offset: [-146.25, 0, 45.5], rotY: 1.91986 },
  { slotId: 'b__subroot__2', offset: [-103.41, 0, 103.41], rotY: 2.00713 },
  { slotId: 'b__subroot__3', offset: [-71.24, 0, 135.59], rotY: 2.70526 },
  { slotId: 'b__subroot__4', offset: [0, 0, 146.25], rotY: 2.79253 },
  { slotId: 'b__subroot__5', offset: [45.5, 0, 146.25], rotY: -2.79253 },
  { slotId: 'b__subroot__6', offset: [103.41, 0, 103.41], rotY: -2.70526 },
  { slotId: 'b__subroot__7', offset: [135.59, 0, 71.24], rotY: -2.00713 },
  { slotId: 'b__subroot__8', offset: [146.25, 0, 0], rotY: -1.91986 },
  { slotId: 'b__subroot__9', offset: [146.25, 0, -45.5], rotY: -1.22173 },
  { slotId: 'b__subroot__10', offset: [103.41, 0, -103.41], rotY: -1.13446 },
  { slotId: 'b__subroot__11', offset: [71.24, 0, -135.59], rotY: -0.43633 },
  { slotId: 'b__subroot__12', offset: [0, 0, -146.25], rotY: -0.34907 },
  { slotId: 'b__subroot__13', offset: [-45.5, 0, -146.25], rotY: 0.34907 },
  { slotId: 'b__subroot__14', offset: [-103.41, 0, -103.41], rotY: 0.43633 },
  { slotId: 'b__subroot__15', offset: [-135.59, 0, -71.24], rotY: 1.13446 },
];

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
