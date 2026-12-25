import { ROOM_EAST_WALL, ROOM_NORTH_WALL, WALL_DEFS, PILLAR_DEFS, WALL_THICKNESS, WALL_H, DiagWall, GARDEN_PANEL_DEFS, BATH_WEST_WALL, SHOWER_SOUTH_WALL, pNorth, pSouth, pX } from '../../wallData';
import { NEIGHBOR_OFFSETS, EXTERIOR_GROUND, EXTERIOR_CORRIDOR } from '../../environmentData';
import { rectangle, union, type Polygon } from './geometry';
import type { NavigationObstacleDef } from './obstacles';

const wallObstacles: (NavigationObstacleDef & { isConcrete: boolean; isGardenBrickWall: boolean })[] = WALL_DEFS
  .filter(w => !w.segKind || w.segKind === 'wall')
  .map((w, i) => ({
    id: `wall-${i}`,
    yMin: w.yBase ?? 0,
    yMax: (w.yBase ?? 0) + (w.h ?? WALL_H),
    isConcrete: w.construction === 'concrete',
    isGardenBrickWall: w.axis === 'z' && w.xc === pX('corner-ne') && w.z1 === pSouth('garden-e') && w.z2 === pNorth('corner-ne'),
    polygon: w.axis === 'x'
      ? rectangle((w.x1 + w.x2) / 2, w.zc, w.x2 - w.x1, w.t ?? WALL_THICKNESS)
      : rectangle(w.xc, (w.z1 + w.z2) / 2, w.t ?? WALL_THICKNESS, w.z2 - w.z1),
  }));
const pillarObstacles: (NavigationObstacleDef & { isConcrete: boolean })[] = PILLAR_DEFS.map(p => {
  const pillar = p as { id: string; x: number; z: number; w?: number; d?: number; rot?: number };
  const w = pillar.w ?? WALL_THICKNESS;
  const d = pillar.d ?? WALL_THICKNESS;
  return {
    id: pillar.id,
    yMin: 0,
    yMax: WALL_H,
    isConcrete: Math.max(w, d) >= WALL_THICKNESS,
    polygon: rectangle(p.x, p.z, w, d, pillar.rot ?? 0),
  };
});
const diagonalObstacles: NavigationObstacleDef[] = [];
for (const [start, end] of [[0, DiagWall.door.start], [DiagWall.door.end, DiagWall.len]]) {
  const p = DiagWall.p((start + end) / 2, DiagWall.depth / 2);
  diagonalObstacles.push({ id: `diagonal-${start}`, yMin: 0, yMax: WALL_H, polygon: rectangle(p.x, p.z, DiagWall.depth, end - start, DiagWall.rotY) });
}
const fenceObstacles: NavigationObstacleDef[] = GARDEN_PANEL_DEFS.map((p, i) => ({
  id: `fence-${i}`,
  polygon: rectangle(p.cx, p.cz, p.w, p.d),
  yMin: p.cy - p.h / 2,
  yMax: p.cy + p.h / 2,
}));
// The fixed shower glass, beside its mobile leaf. The tray remains an interaction surface.
const showerGlassObstacle: NavigationObstacleDef = {
  id: 'shower-fixed-glass',
  polygon: rectangle(BATH_WEST_WALL + 10, SHOWER_SOUTH_WALL - 71, 20, 2),
  yMin: 20,
  yMax: 220,
};

const local: NavigationObstacleDef[] = [...wallObstacles, ...pillarObstacles, ...diagonalObstacles, ...fenceObstacles, showerGlassObstacle];
// Églantine (voisin Ouest, index 1) : sans mur/poteau de séparation jardin (garden-e) ni palissade côté studio.
const eglantineLocal: NavigationObstacleDef[] = [
  ...wallObstacles.filter(o => !o.isGardenBrickWall),
  ...pillarObstacles.filter(o => o.id !== 'garden-e'),
  ...diagonalObstacles,
  showerGlassObstacle,
];
// Damien (voisin Est, index 2) n'a ni cloisons placo ni vitre de douche ni clôtures bois : uniquement les murs/piliers béton.
const damienConcreteLocal: NavigationObstacleDef[] = [
  ...wallObstacles.filter(o => o.isConcrete),
  ...pillarObstacles.filter(o => o.isConcrete),
  ...diagonalObstacles,
];

const allArchitectureObstacles = [{ x: 0, z: 0 }, ...NEIGHBOR_OFFSETS].flatMap((offset, i) => {
  const source = i === 1 ? eglantineLocal : i === 2 ? damienConcreteLocal : local;
  return source.map(o => ({
    ...o, id: `${i}:${o.id}`, polygon: o.polygon.map(p => ({ x: p.x + offset.x, z: p.z + offset.z })),
  }));
});
export let architectureObstacles = local;
export function setNeighborArchitectureVisible(visible: boolean): void {
  architectureObstacles = visible ? allArchitectureObstacles : local;
}
const { width, length } = EXTERIOR_CORRIDOR;
const corridorCenter = DiagWall.p(DiagWall.len / 2, DiagWall.depth / 2 + width / 2);
export const walkableSurfaces: Polygon[][] = union([
  rectangle(EXTERIOR_GROUND.x, EXTERIOR_GROUND.z, EXTERIOR_GROUND.width, EXTERIOR_GROUND.depth),
  rectangle(corridorCenter.x, corridorCenter.z, width, length, DiagWall.rotY),
]);

export const studioRobotObstacle: NavigationObstacleDef = {
  id: 'studio-interdit-robots', yMin: 0, yMax: WALL_H,
  polygon: [
    { x: BATH_WEST_WALL, z: ROOM_NORTH_WALL }, { x: ROOM_EAST_WALL, z: ROOM_NORTH_WALL },
    { x: ROOM_EAST_WALL, z: DiagWall.A.z + (ROOM_EAST_WALL - DiagWall.A.x) * DiagWall.slope },
    { x: BATH_WEST_WALL, z: DiagWall.A.z + (BATH_WEST_WALL - DiagWall.A.x) * DiagWall.slope },
  ],
};
