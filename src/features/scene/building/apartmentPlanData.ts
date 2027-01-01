import polygonClipping, { type Pair, type Ring } from 'polygon-clipping';
import { DOOR_THRESHOLDS, type Seg } from '../floorData';
import {
  BATH_EAST_WALL, BATH_NORTH_WALL, BATH_SOUTH_WALL, BATH_WEST_WALL,
  CORRIDOR_EAST_WALL, CORRIDOR_NORTH_WALL, CORRIDOR_WEST_WALL,
  DOOR_JAMB_STOP, DOOR_WHITE_WIDTH, GLASS_FRAME_H, GLASS_FRAME_W,
  DiagWall, KITCHEN_EAST_WALL, KITCHEN_SOUTH_WALL, KITCHEN_WEST_WALL,
  PARTITION_THICKNESS, PILLAR_DEFS, WALL_DEFS, WALL_THICKNESS,
  ROOM_EAST_WALL, ROOM_NORTH_WALL, ROOM_SOUTH_WALL, ROOM_WEST_WALL, SHOWER_SOUTH_WALL,
  pEast, pNorth, pSouth, pWest, wallPlanSegments,
} from '../wallData';

const glassCenter = (pEast('glass-west') + pWest('glass-east')) / 2;
export const GLASS_FRAME_SEGMENT: Seg = [
  glassCenter - GLASS_FRAME_W / 2, ROOM_NORTH_WALL,
  glassCenter + GLASS_FRAME_W / 2, ROOM_NORTH_WALL,
];

const interiorDoorPassage = DOOR_WHITE_WIDTH - 2 * DOOR_JAMB_STOP;
export const APARTMENT_OPENINGS = [
  { name: 'Porte d’entrée', segment: DOOR_THRESHOLDS.entry, widthCm: DiagWall.door.width - 2 * DOOR_JAMB_STOP, offsetCm: 12 },
  { name: 'Porte du séjour', segment: DOOR_THRESHOLDS.living, widthCm: interiorDoorPassage, offsetCm: -12 },
  { name: 'Porte de la salle de bains', segment: DOOR_THRESHOLDS.bath, widthCm: interiorDoorPassage, offsetCm: 12 },
  { name: 'Baie vitrée', segment: GLASS_FRAME_SEGMENT, widthCm: GLASS_FRAME_W, heightCm: GLASS_FRAME_H, offsetCm: 14 },
];

function rectangle(west: number, north: number, east: number, south: number): Ring {
  return [[west, north], [east, north], [east, south], [west, south]];
}

const diagonalZ = (x: number) => DiagWall.A.z + (x - DiagWall.A.x) * DiagWall.slope;

// Reconstitue les pans de placo et leurs jonctions entre les ouvertures.
export const PLASTER_FOOTPRINTS: Ring[] = [
  ...WALL_DEFS
    .filter(wall => wall.construction === 'partition' && wall.segKind !== 'door' && (wall.yBase ?? 0) === 0)
    .map(wall => {
      const [[x1, z1], [, , x2, z2]] = wallPlanSegments(wall);
      return rectangle(x1, z1, x2, z2);
    }),
  ...PILLAR_DEFS
    .filter(pillar => 'w' in pillar && 'd' in pillar && pillar.w < WALL_THICKNESS && pillar.d < WALL_THICKNESS)
    .map(({ id }) => rectangle(pWest(id), pNorth(id), pEast(id), pSouth(id))),
];

const nicheNorth = pSouth('niche-beam');
const closetWest = KITCHEN_EAST_WALL + PARTITION_THICKNESS;
const closetEast = pEast('door-living-w');
const closetSouth = pNorth('bath-ne');
const showerOuterEast = pEast('shower-se');
const midpoint = (a: number, b: number) => (a + b) / 2;

const roomFootprints = [
  {
    name: 'Séjour',
    color: '#e1ede7',
    label: [midpoint(ROOM_WEST_WALL, ROOM_EAST_WALL), midpoint(ROOM_NORTH_WALL, ROOM_SOUTH_WALL)] as Pair,
    dimensionsCm: [ROOM_EAST_WALL - ROOM_WEST_WALL, ROOM_SOUTH_WALL - ROOM_NORTH_WALL],
    floor: [
      [ROOM_WEST_WALL, ROOM_NORTH_WALL], [ROOM_EAST_WALL, ROOM_NORTH_WALL],
      [ROOM_EAST_WALL, ROOM_SOUTH_WALL], [BATH_WEST_WALL, ROOM_SOUTH_WALL],
      [BATH_WEST_WALL, nicheNorth], [ROOM_WEST_WALL, nicheNorth],
    ] as Ring,
  },
  {
    name: 'Cuisine',
    color: '#f5e6ca',
    label: [midpoint(KITCHEN_WEST_WALL, KITCHEN_EAST_WALL), midpoint(ROOM_SOUTH_WALL, KITCHEN_SOUTH_WALL)] as Pair,
    dimensionsCm: [KITCHEN_EAST_WALL - KITCHEN_WEST_WALL, KITCHEN_SOUTH_WALL - ROOM_SOUTH_WALL],
    compact: true,
    floor: rectangle(KITCHEN_WEST_WALL, ROOM_SOUTH_WALL, KITCHEN_EAST_WALL, KITCHEN_SOUTH_WALL),
  },
  {
    name: 'Salle de bains',
    color: '#dcebf4',
    label: [midpoint(BATH_WEST_WALL, BATH_EAST_WALL), midpoint(BATH_NORTH_WALL, BATH_SOUTH_WALL)] as Pair,
    dimensionsCm: [BATH_EAST_WALL - BATH_WEST_WALL],
    // Le volume fermé entre le fond de la douche et le mur diagonal reste hors surface.
    floor: [
      [BATH_WEST_WALL, BATH_NORTH_WALL], [BATH_EAST_WALL, BATH_NORTH_WALL],
      [BATH_EAST_WALL, diagonalZ(BATH_EAST_WALL)], [showerOuterEast, diagonalZ(showerOuterEast)],
      [showerOuterEast, SHOWER_SOUTH_WALL], [BATH_WEST_WALL, SHOWER_SOUTH_WALL],
    ] as Ring,
  },
  {
    name: 'Entrée / Couloir',
    color: '#ece5f1',
    label: [midpoint(CORRIDOR_WEST_WALL, CORRIDOR_EAST_WALL), midpoint(CORRIDOR_NORTH_WALL, DiagWall.A.z)] as Pair,
    dimensionsCm: [CORRIDOR_EAST_WALL - CORRIDOR_WEST_WALL],
    floor: [
      [CORRIDOR_WEST_WALL, CORRIDOR_NORTH_WALL], [CORRIDOR_EAST_WALL, CORRIDOR_NORTH_WALL],
      [CORRIDOR_EAST_WALL, DiagWall.A.z], [CORRIDOR_WEST_WALL, diagonalZ(CORRIDOR_WEST_WALL)],
    ] as Ring,
  },
  {
    name: 'Placard',
    color: '#eee1d5',
    label: [midpoint(closetWest, closetEast), midpoint(CORRIDOR_NORTH_WALL, closetSouth)] as Pair,
    compact: true,
    floor: rectangle(closetWest, CORRIDOR_NORTH_WALL, closetEast, closetSouth),
  },
];

function ringArea(ring: Ring): number {
  return Math.abs(ring.reduce((sum, [x, z], i) => {
    const [nextX, nextZ] = ring[(i + 1) % ring.length];
    return sum + x * nextZ - z * nextX;
  }, 0)) / 2;
}

export const APARTMENT_ROOMS = roomFootprints.map(({ floor, ...room }) => {
  // Les seuils restent hors des pièces. La douche fait partie de la salle de bains,
  // après déduction de l'emprise de ses cloisons.
  const polygons = polygonClipping.difference([floor], ...PLASTER_FOOTPRINTS.map(footprint => [footprint]));
  const areaCm2 = polygons.reduce((sum, [outer, ...holes]) =>
    sum + ringArea(outer) - holes.reduce((total, hole) => total + ringArea(hole), 0), 0);
  return { ...room, polygons, areaM2: areaCm2 / 10_000 };
});

export const APARTMENT_AREA_M2 = APARTMENT_ROOMS.reduce((total, room) => total + room.areaM2, 0);
