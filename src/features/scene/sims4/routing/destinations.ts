import { BATH_EAST_WALL, BATH_WEST_WALL, BATH_NORTH_WALL, CORRIDOR_NORTH_WALL, ROOM_EAST_WALL, ROOM_SOUTH_WALL, ROOM_NORTH_WALL, DiagWall } from '../../wallData';
import { NEIGHBOR_OFFSETS } from '../../environmentData';
import { LOT_ZONES_CONFIG } from '../objects/lotZone';
import { DOOR_CONFIGS } from '../../doorObstacles';
import { architectureObstacles, walkableSurfaces } from './architecture';
import { getNavigationGraph, getObjectApproach, NavigationBlockedError } from './routeService';
import { furnitureObstacles, furnitureClearance, getSimProfile, hasSimProfile, wallClearance } from './obstacles';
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
    if (o.yMin < profile.height && o.yMax > 0) blocked.push(inflate(o.polygon, furnMargin));
  }
  return { wallMargin, blocked };
}

export function isPointInsideWallOrObstacle(point: Point, agentId: string): boolean {
  const { wallMargin, blocked } = getSpawnBlockedPolygons(agentId);
  return !inWalkableSurface(point, wallMargin) || blocked.some(poly => pointInRing(point, poly));
}

function getDoorSwings(height: number, radius: number) {
  // A leaf can change angle while the Sim is still descending.
  return doorKeys.filter(key => DOOR_CONFIGS[key].yMin < height && DOOR_CONFIGS[key].yMax > 0)
    .map(key => ({ pivot: DOOR_CONFIGS[key].pivot, radius: doorSwingRadius(key, radius) }));
}

export function getRandomSceneSpawn(agentId: string): Point {
  const { wallMargin, blocked } = getSpawnBlockedPolygons(agentId);
  const { radius, height } = getSimProfile(agentId);
  const doorSwings = getDoorSwings(height, radius);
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

/** Pick a random free, reachable destination inside a zone (e.g. to spread dancers). */
export function getRandomZoneDestination(
  id: 'garden' | 'living',
  agentId: string,
  start?: Point,
  canAccept?: (point: Point) => boolean,
): Point | undefined {
  const garden = LOT_ZONES_CONFIG.find(zone => zone.id === 'garden')!.bounds;
  const bounds = id === 'garden'
    ? { minX: garden.min[0], maxX: garden.max[0], minZ: garden.min[2], maxZ: garden.max[2] }
    : id === 'living'
      ? { minX: BATH_WEST_WALL, maxX: ROOM_EAST_WALL, minZ: ROOM_NORTH_WALL, maxZ: ROOM_SOUTH_WALL }
      : undefined;
  if (!bounds) throw new Error(`Unknown random navigation destination ${id}`);
  const profile = getSimProfile(agentId);
  const { wallMargin, blocked } = getSpawnBlockedPolygons(agentId);
  const doorSwings = getDoorSwings(profile.height, profile.radius);
  const graph = getNavigationGraph(profile);
  for (let i = 0; i < MAX_RANDOM_SPAWN_ATTEMPTS; i++) {
    const candidate = {
      x: bounds.minX + Math.random() * (bounds.maxX - bounds.minX),
      z: bounds.minZ + Math.random() * (bounds.maxZ - bounds.minZ),
    };
    if (!inWalkableSurface(candidate, wallMargin)) continue;
    if (blocked.some(poly => pointInRing(candidate, poly))) continue;
    if (doorSwings.some(door => distance(candidate, door.pivot) <= door.radius)) continue;
    if (insideObstacle(candidate, graph.obstacles)) continue;
    if (canAccept && !canAccept(candidate)) continue;
    if (!isSimDestinationFree(agentId, candidate)) continue;
    if (start && !graph.canReach(start, candidate)) continue;
    return candidate;
  }
  return undefined;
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
  const centers: Record<string, Point> = {
    garden: { x: (garden.min[0] + garden.max[0]) / 2, z: (garden.min[2] + garden.max[2]) / 2 },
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
  if (!start && !insideObstacle(center, graph.obstacles) && isSimDestinationFree(agentId, center)) return center;
  const belongs = (p: Point) => id === 'living' ? p.x >= BATH_WEST_WALL && p.x <= ROOM_EAST_WALL && p.z >= ROOM_NORTH_WALL && p.z <= ROOM_SOUTH_WALL
    : id === 'west_neighbor' ? p.x - eglantine.x >= BATH_WEST_WALL && p.x - eglantine.x <= ROOM_EAST_WALL
      && p.z - eglantine.z >= ROOM_NORTH_WALL && p.z - eglantine.z <= diagonal(p.x - eglantine.x)
    : id === 'east_neighbor' ? p.x - damien.x >= BATH_WEST_WALL && p.x - damien.x <= ROOM_EAST_WALL
      && p.z - damien.z >= ROOM_NORTH_WALL && p.z - damien.z <= diagonal(p.x - damien.x)
    : id === 'bathroom' ? p.x >= BATH_WEST_WALL && p.x < BATH_EAST_WALL && p.z >= BATH_NORTH_WALL && p.z <= diagonal(p.x)
    : id === 'corridor' ? p.x >= BATH_EAST_WALL && p.x <= ROOM_EAST_WALL && p.z >= CORRIDOR_NORTH_WALL && p.z <= diagonal(p.x) && distance(p, entry.pivot) > entryClearance
      : id === 'garden' ? p.x >= garden.min[0] && p.x <= garden.max[0] && p.z >= garden.min[2] && p.z <= garden.max[2]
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
