import { ROOM_EAST_WALL, ROOM_NORTH_WALL, WALL_DEFS, PILLAR_DEFS, WALL_THICKNESS, WALL_H, DiagWall, GARDEN_PANEL_DEFS, BATH_WEST_WALL, pNorth, pSouth, pX } from '../../wallData';
import { NEIGHBOR_OFFSETS, EXTERIOR_GROUND, RUNNING_TRACK, SLAB_FOOTPRINT } from '../../environmentData';
import { runningTrackShape } from '../../runningTrackShape';
import { rectangle, mergeObstacles, type Polygon } from './geometry';
import type { RoutingObstacleDef } from './obstacles';

const wallObstacles: (RoutingObstacleDef & { isConcrete: boolean; isGardenBrickWall: boolean })[] = WALL_DEFS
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
const pillarObstacles: (RoutingObstacleDef & { isConcrete: boolean })[] = PILLAR_DEFS.map(p => {
  const pillar = p as { id: string; x: number; z: number; w?: number; d?: number; rot?: number };
  const w = pillar.w ?? WALL_THICKNESS;
  const d = pillar.d ?? WALL_THICKNESS;
  return {
    id: pillar.id,
    yMin: 0,
    yMax: WALL_H,
    isConcrete: p.construction === 'concrete',
    polygon: rectangle(p.x, p.z, w, d, pillar.rot ?? 0),
  };
});
const diagonalObstacles: RoutingObstacleDef[] = [];
for (const [start, end] of [[0, DiagWall.door.start], [DiagWall.door.end, DiagWall.len]]) {
  const p = DiagWall.p((start + end) / 2, DiagWall.depth / 2);
  diagonalObstacles.push({ id: `diagonal-${start}`, yMin: 0, yMax: WALL_H, polygon: rectangle(p.x, p.z, DiagWall.depth, end - start, DiagWall.rotY) });
}
const fenceObstacles: RoutingObstacleDef[] = GARDEN_PANEL_DEFS.map((p, i) => ({
  id: `fence-${i}`,
  polygon: rectangle(p.cx, p.cz, p.w, p.d),
  yMin: p.cy - p.h / 2,
  yMax: p.cy + p.h / 2,
}));
const local: RoutingObstacleDef[] = [...wallObstacles, ...pillarObstacles, ...diagonalObstacles, ...fenceObstacles];
// Églantine (voisin Ouest, index 1) : sans mur/poteau de séparation jardin (garden-e) ni palissade côté studio.
const eglantineLocal: RoutingObstacleDef[] = [
  ...wallObstacles.filter(o => !o.isGardenBrickWall),
  ...pillarObstacles.filter(o => o.id !== 'garden-e'),
  ...diagonalObstacles,
];
// Damien (voisin Est, index 2) n'a ni cloisons placo ni vitre de douche ni clôtures bois : uniquement les murs/piliers béton.
const damienConcreteLocal: RoutingObstacleDef[] = [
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
const terrain = rectangle(EXTERIOR_GROUND.x, EXTERIOR_GROUND.z, EXTERIOR_GROUND.width, EXTERIOR_GROUND.depth);
const [trackInterior] = runningTrackShape.extractPoints(12).holes;
const infield = trackInterior.map(p => ({ x: p.x, z: -p.y }));
const studioOffsets = [NEIGHBOR_OFFSETS[0], { x: 0, z: 0 }, NEIGHBOR_OFFSETS[1]];
const studioWest = Math.min(...SLAB_FOOTPRINT.map(([x]) => x));
const studioEast = Math.max(...SLAB_FOOTPRINT.map(([x]) => x));
const gardenNorth = EXTERIOR_GROUND.z - EXTERIOR_GROUND.depth / 2;
const slabGardenEdge = SLAB_FOOTPRINT[0][1];

const studioSurfaces = studioOffsets.flatMap((offset, index) => {
  const west = offset.x + studioWest;
  const nextStudio = studioOffsets[index + 1];
  const east = nextStudio ? nextStudio.x + studioWest : offset.x + studioEast;
  const gardenSouth = offset.z + slabGardenEdge;
  const garden = rectangle((west + east) / 2, (gardenNorth + gardenSouth) / 2, east - west, gardenSouth - gardenNorth);
  const slab = SLAB_FOOTPRINT.map(([x, z]) => ({ x: x + offset.x, z: z + offset.z }));

  // Keep the doorway connected to the lane through the otherwise excluded grass.
  const approach = DiagWall.p(DiagWall.door.start + DiagWall.door.width / 2, RUNNING_TRACK.facadeTrackOffset / 2);
  const entry = rectangle(
    approach.x + offset.x, approach.z + offset.z,
    RUNNING_TRACK.facadeTrackOffset, DiagWall.door.width, DiagWall.rotY,
  );
  return [[garden], [slab], [entry]];
});

export const walkableSurfaces: Polygon[][] = mergeObstacles([[terrain, infield], ...studioSurfaces]);

export const studioRobotObstacle: RoutingObstacleDef = {
  id: 'studio-interdit-robots', yMin: 0, yMax: WALL_H,
  polygon: [
    { x: BATH_WEST_WALL, z: ROOM_NORTH_WALL }, { x: ROOM_EAST_WALL, z: ROOM_NORTH_WALL },
    { x: ROOM_EAST_WALL, z: DiagWall.A.z + (ROOM_EAST_WALL - DiagWall.A.x) * DiagWall.slope },
    { x: BATH_WEST_WALL, z: DiagWall.A.z + (BATH_WEST_WALL - DiagWall.A.x) * DiagWall.slope },
  ],
};
