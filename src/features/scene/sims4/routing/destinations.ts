import { BATH_EAST_WALL, BATH_WEST_WALL, BATH_NORTH_WALL, CORRIDOR_NORTH_WALL, ROOM_EAST_WALL, ROOM_SOUTH_WALL, ROOM_NORTH_WALL, DiagWall, pEast, pNorth, pWest } from '../../wallData';
import { cameraState } from '../../cameraState';
import { NEIGHBOR_OFFSETS, GARDEN_FRONT_WALL } from '../../environmentData';
import { LOT_ZONES_CONFIG } from '../objects/lotZone';
import { DOOR_CONFIGS } from '../../doorObstacles';
import { architectureObstacles, walkableSurfaces } from './architecture';
import { getNavigationGraph, getObjectApproach, NavigationBlockedError } from './routeService';
import { furnitureObstacles, furnitureClearance, getSimProfile, hasSimProfile, isSolidObstacle, wallClearance } from './obstacles';
import { doorKeys, doorSwingRadius } from './portals';
import { isSimDestinationFree, getSimObstacles } from './avoidance';
import { distance, inflate, insideObstacle, pointInRing, projectToSegment, type Point, type Polygon } from './geometry';

const MAX_RANDOM_SPAWN_ATTEMPTS = 512;

function inWalkableSurface(point: Point, margin: number): boolean {
  const inside = walkableSurfaces.some(rings =>
    pointInRing(point, rings[0]) && !rings.slice(1).some(hole => pointInRing(point, hole)));
  if (!inside) return false;
  if (margin <= 0) return true;
  for (const rings of walkableSurfaces) {
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const edge = projectToSegment(point, ring[i], ring[(i + 1) % ring.length]);
        if (distance(point, edge) < margin) return false;
      }
    }
  }
  return true;
}

function getSpawnBlockedPolygons(agentId: string): { wallMargin: number; blocked: Polygon[] } {
  const profile = getSimProfile(agentId);
  const wallMargin = wallClearance(profile);
  const furnMargin = furnitureClearance(profile);
  const blocked: Polygon[] = [];
  for (const o of architectureObstacles) {
    if (o.yMin < profile.height && o.yMax > 0) blocked.push(inflate(o.polygon, wallMargin));
  }
  for (const o of furnitureObstacles.values()) {
    if (isSolidObstacle(o) && o.yMin < profile.height && o.yMax > 0) blocked.push(inflate(o.polygon, furnMargin));
  }
  return { wallMargin, blocked };
}

export function isPointInsideWallOrObstacle(point: Point, agentId: string): boolean {
  const { wallMargin, blocked } = getSpawnBlockedPolygons(agentId);
  return !inWalkableSurface(point, wallMargin) || blocked.some(poly => pointInRing(point, poly));
}

export function getRandomSceneSpawn(agentId: string): Point {
  const { wallMargin, blocked } = getSpawnBlockedPolygons(agentId);
  const { radius, height } = getSimProfile(agentId);
  // A leaf can change angle while the Sim is still descending.
  const doorSwings = doorKeys.filter(key => DOOR_CONFIGS[key].yMin < height && DOOR_CONFIGS[key].yMax > 0)
    .map(key => ({ pivot: DOOR_CONFIGS[key].pivot, radius: doorSwingRadius(key, radius) }));
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const rings of walkableSurfaces) {
    for (const p of rings[0]) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
  }
  if (!Number.isFinite(minX)) {
    throw new NavigationBlockedError('Walkable surface is empty', { x: 0, z: 0 });
  }
  for (let i = 0; i < MAX_RANDOM_SPAWN_ATTEMPTS; i++) {
    const candidate = {
      x: minX + Math.random() * (maxX - minX),
      z: minZ + Math.random() * (maxZ - minZ),
    };
    if (!inWalkableSurface(candidate, wallMargin)) continue;
    if (blocked.some(poly => pointInRing(candidate, poly))) continue;
    if (doorSwings.some(door => distance(candidate, door.pivot) <= door.radius)) continue;
    if (!isSimDestinationFree(agentId, candidate)) continue;
    return candidate;
  }
  throw new NavigationBlockedError(`No free random spawn in scene for ${agentId}`, {
    x: (minX + maxX) / 2,
    z: (minZ + maxZ) / 2,
  });
}

export interface ZoneBounds2D {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}

/** Surface extérieure en face directe du studio (entre les piliers Nord et jusqu'au fond du jardin). */
export function studioGardenBounds(): ZoneBounds2D {
  const garden = LOT_ZONES_CONFIG.find(zone => zone.id === 'garden')!.bounds;
  return {
    xMin: pEast('corner-nw-ext'),
    xMax: pWest('corner-ne-ext'),
    zMin: garden.min[2],
    zMax: pNorth('corner-nw-ext'),
  };
}

/** Z du mur nord diagonal du jardin à une abscisse donnée. */
export function gardenNorthWallZ(x: number): number {
  return GARDEN_FRONT_WALL.z + (x - GARDEN_FRONT_WALL.x) * DiagWall.slope;
}

/** Surface extérieure en face du studio d'Églantine (voisin Ouest), jusqu'au mur nord du jardin. */
export function eglantineGardenBounds(): ZoneBounds2D {
  const eglantine = NEIGHBOR_OFFSETS[0];
  const xMin = eglantine.x + pEast('corner-nw-ext');
  const xMax = eglantine.x + pWest('corner-ne-ext');
  return {
    xMin,
    xMax,
    zMin: Math.min(gardenNorthWallZ(xMin), gardenNorthWallZ(xMax)),
    zMax: eglantine.z + pNorth('corner-nw-ext'),
  };
}

/** Échantillonne une grille régulière couvrant toute la zone rectangulaire avec un pas maximal donné. */
export function sampleBoundsPoints(bounds: ZoneBounds2D, maxStep: number): Point[] {
  const width = bounds.xMax - bounds.xMin;
  const depth = bounds.zMax - bounds.zMin;
  if (!(width > 0) || !(depth > 0) || !(maxStep > 0)) return [];
  const cols = Math.max(1, Math.floor(width / maxStep));
  const rows = Math.max(1, Math.floor(depth / maxStep));
  const stepX = width / cols;
  const stepZ = depth / rows;
  const points: Point[] = [];
  for (let row = 0; row < rows; row++) {
    const z = bounds.zMin + (row + 0.5) * stepZ;
    for (let col = 0; col < cols; col++) {
      points.push({ x: bounds.xMin + (col + 0.5) * stepX, z });
    }
  }
  return points;
}

function minDistanceToActorsInBounds(point: Point, agentId: string, bounds: ZoneBounds2D): number {
  const profile = getSimProfile(agentId);
  let minDist = Infinity;
  for (const otherId in cameraState.positions) {
    if (otherId === agentId || !hasSimProfile(otherId)) continue;
    const other = cameraState.positions[otherId];
    if (other.x < bounds.xMin || other.x > bounds.xMax || other.z < bounds.zMin || other.z > bounds.zMax) continue;
    const body = getSimProfile(otherId);
    if (other.y >= profile.height || other.y + body.height <= 0) continue;
    const d = distance(point, other);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

function shufflePoints(points: Point[]): Point[] {
  for (let i = points.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [points[i], points[j]] = [points[j], points[i]];
  }
  return points;
}

/** Intentional destinations are derived from room geometry, not mandatory transit nodes. */
export function getZoneDestination(id: string, agentId?: string, start?: Point, departureOwner?: string): Point {
  const radius = agentId && hasSimProfile(agentId) ? getSimProfile(agentId).radius : 0;
  const diagonal = (x: number) => DiagWall.A.z + (x - DiagWall.A.x) * DiagWall.slope;
  const entry = DOOR_CONFIGS.entry;
  const entryClearance = entry.length + radius + entry.thickness / 2 + entry.margin;
  const roomX = ROOM_EAST_WALL / 2, bathX = (BATH_WEST_WALL + BATH_EAST_WALL) / 2, corridorX = (BATH_EAST_WALL + ROOM_EAST_WALL) / 2;
  const eglantine = NEIGHBOR_OFFSETS[0];
  const damien = NEIGHBOR_OFFSETS[1];
  const garden = LOT_ZONES_CONFIG.find(zone => zone.id === 'garden')!.bounds;
  const frontGarden = studioGardenBounds();
  const centers: Record<string, Point> = {
    garden: { x: (frontGarden.xMin + frontGarden.xMax) / 2, z: (frontGarden.zMin + frontGarden.zMax) / 2 },
    living: { x: roomX, z: (ROOM_NORTH_WALL + ROOM_SOUTH_WALL) / 2 },
    west_neighbor: { x: eglantine.x + roomX, z: eglantine.z + (ROOM_NORTH_WALL + ROOM_SOUTH_WALL) / 2 },
    east_neighbor: { x: damien.x + roomX, z: damien.z + (ROOM_NORTH_WALL + ROOM_SOUTH_WALL) / 2 },
    bathroom: { x: bathX, z: (BATH_NORTH_WALL + diagonal(bathX)) / 2 },
    corridor: { x: corridorX, z: (CORRIDOR_NORTH_WALL + diagonal(corridorX)) / 2 },
    'entrance-outside': DiagWall.p(DiagWall.door.start + DiagWall.door.width / 2, DiagWall.depth + radius + DOOR_CONFIGS.entry.margin),
    'entrance-inside': DiagWall.p(DiagWall.door.start + DiagWall.door.width / 2, -(radius + DOOR_CONFIGS.entry.margin)),
    'entrance-host': DiagWall.p(DiagWall.door.start + DiagWall.door.width / 2, -entryClearance),
  };
  const center = centers[id];
  if (!center) throw new Error(`Unknown navigation destination ${id}`);
  if (!agentId || !hasSimProfile(agentId)) return center;
  const graph = getNavigationGraph(getSimProfile(agentId));
  if (start && departureOwner && insideObstacle(start, graph.obstacles)) start = getObjectApproach(departureOwner, center, agentId, start, true) ?? start;
  if (id === 'garden') {
    const spread = (points: Point[]) => {
      const shuffled = shufflePoints(points);
      const ranked = shuffled.map(p => ({ p, free: isSimDestinationFree(agentId, p), spread: minDistanceToActorsInBounds(p, agentId, frontGarden) }));
      ranked.sort((a, b) => Number(b.free) - Number(a.free) || b.spread - a.spread);
      return ranked.map(item => item.p);
    };
    const gridCandidates = sampleBoundsPoints(frontGarden, Math.max(radius * 2, 1))
      .filter(p => !insideObstacle(p, graph.obstacles));
    const orderedGrid = spread(gridCandidates);
    const target = start ? graph.findReachable(start, orderedGrid) : orderedGrid[0];
    if (target) return target;
    const fallback = spread([...graph.vertices, ...getSimObstacles(agentId).flat()].filter(p =>
      p.x >= garden.min[0] && p.x <= garden.max[0] && p.z >= garden.min[2] && p.z <= garden.max[2]
      && !insideObstacle(p, graph.obstacles)));
    const fallbackTarget = start ? graph.findReachable(start, fallback) : fallback[0];
    if (fallbackTarget) return fallbackTarget;
    throw new NavigationBlockedError(`No free destination inside ${id}`, center);
  }
  if (!start && !insideObstacle(center, graph.obstacles) && isSimDestinationFree(agentId, center)) return center;
  const belongs = (p: Point) => id === 'living' ? p.x >= BATH_WEST_WALL && p.x <= ROOM_EAST_WALL && p.z >= ROOM_NORTH_WALL && p.z <= ROOM_SOUTH_WALL
    : id === 'west_neighbor' ? p.x - eglantine.x >= BATH_WEST_WALL && p.x - eglantine.x <= ROOM_EAST_WALL
      && p.z - eglantine.z >= ROOM_NORTH_WALL && p.z - eglantine.z <= diagonal(p.x - eglantine.x)
    : id === 'east_neighbor' ? p.x - damien.x >= BATH_WEST_WALL && p.x - damien.x <= ROOM_EAST_WALL
      && p.z - damien.z >= ROOM_NORTH_WALL && p.z - damien.z <= diagonal(p.x - damien.x)
    : id === 'bathroom' ? p.x >= BATH_WEST_WALL && p.x < BATH_EAST_WALL && p.z >= BATH_NORTH_WALL && p.z <= diagonal(p.x)
    : id === 'corridor' ? p.x >= BATH_EAST_WALL && p.x <= ROOM_EAST_WALL && p.z >= CORRIDOR_NORTH_WALL && p.z <= diagonal(p.x) && distance(p, entry.pivot) > entryClearance
      : id === 'entrance-host' ? p.x >= BATH_EAST_WALL && p.x <= ROOM_EAST_WALL
          && p.z >= CORRIDOR_NORTH_WALL && p.z <= diagonal(p.x) && distance(p, entry.pivot) > entryClearance
          : id === 'entrance-inside' ? p.z <= diagonal(p.x) : id === 'entrance-outside' ? p.z >= diagonal(p.x) : true;
  let candidates = [...graph.vertices, ...getSimObstacles(agentId).flat()].filter(p => belongs(p) && !insideObstacle(p, graph.obstacles));
  candidates.sort((a, b) => distance(a, center) - distance(b, center));
  if (belongs(center) && !insideObstacle(center, graph.obstacles)) candidates.unshift(center);
  const free = new Set(candidates.filter(p => isSimDestinationFree(agentId, p)));
  candidates = [...free, ...candidates.filter(p => !free.has(p))];
  const target = start ? graph.findReachable(start, candidates) : candidates[0];
  if (target) return target;
  throw new NavigationBlockedError(`No free destination inside ${id}`, center);
}
