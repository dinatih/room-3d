import { positionState } from '../../positionState';
import { architectureObstacles } from './architecture';
import { furnitureObstacles, getObstacleRevision, furnitureFootprint, isSolidObstacle, wallClearance, type SimProfile } from './obstacles';
import { inflate, BOOLEAN_PRECISION, type Polygon } from './geometry';
import { LIMITED_ROOMS, ROOM_FOOTPRINTS } from '../reservations/reservationHandler';

export const getInteractionOwner = (owner: string) =>
  (owner === 'bed-west' || owner === 'bed-east') && positionState['bed-double']?.idx === 1 ? 'bed-double' : owner;

export const precomputedRoomPolygons = Object.fromEntries(LIMITED_ROOMS.map(room => {
  const polygon = ROOM_FOOTPRINTS[room];
  const polygons = [polygon, ...polygon.map((point, i) => inflate([point, polygon[(i + 1) % polygon.length]], BOOLEAN_PRECISION, BOOLEAN_PRECISION))];
  return [room, { polygons, obstacles: polygons.map(p => [p]) }];
})) as Record<typeof LIMITED_ROOMS[number], { polygons: Polygon[]; obstacles: Polygon[][] }>;

let cachedFurnitureRev = -1;
let cachedArchLen = -1;
const liveFurnitureCache = new Map<string, Polygon[][]>();
const ownedFurnitureCache = new Map<string, Polygon[]>();
const staticBarriersCache = new Map<string, Polygon[][]>();

function syncCacheRevision(): void {
  const rev = getObstacleRevision();
  const archLen = architectureObstacles.length;
  if (rev !== cachedFurnitureRev || archLen !== cachedArchLen) {
    cachedFurnitureRev = rev;
    cachedArchLen = archLen;
    liveFurnitureCache.clear();
    ownedFurnitureCache.clear();
    staticBarriersCache.clear();
  }
}

export function getCachedLiveFurniture(profile: SimProfile, excludeOwner?: string | Set<string>): Polygon[][] {
  syncCacheRevision();
  const owners = excludeOwner instanceof Set
    ? [...excludeOwner].map(getInteractionOwner).sort()
    : excludeOwner ? [getInteractionOwner(excludeOwner)] : [];
  const key = `${profile.height}:${profile.radius}:${owners.join('+')}`;
  let cached = liveFurnitureCache.get(key);
  if (!cached) {
    const excludeSet = owners.length ? new Set(owners) : null;
    cached = [];
    for (const o of furnitureObstacles.values()) {
      if (isSolidObstacle(o) && o.yMin < profile.height && o.yMax > 0 && (!excludeSet || !o.owner || !excludeSet.has(getInteractionOwner(o.owner)))) {
        cached.push([furnitureFootprint(o, profile)]);
      }
    }
    liveFurnitureCache.set(key, cached);
  }
  return cached;
}

export function getCachedOwnedFurniture(profile: SimProfile, ownerId: string): Polygon[] {
  syncCacheRevision();
  const key = `${profile.height}:${profile.radius}:${ownerId}`;
  let cached = ownedFurnitureCache.get(key);
  if (!cached) {
    cached = [];
    for (const o of furnitureObstacles.values()) {
      if (isSolidObstacle(o) && o.owner === ownerId && o.yMin < profile.height && o.yMax > 0) {
        cached.push(furnitureFootprint(o, profile));
      }
    }
    ownedFurnitureCache.set(key, cached);
  }
  return cached;
}

/** Synchronous local barriers (walls + solid furniture excluding owner(s)) for posture transitions & object entry/exit without cloning the global NavMesh. */
export function getStaticBarriersExcluding(profile: SimProfile, excludeOwner?: string | Set<string>): Polygon[][] {
  syncCacheRevision();
  const owners = excludeOwner instanceof Set
    ? [...excludeOwner].map(getInteractionOwner).sort()
    : excludeOwner ? [getInteractionOwner(excludeOwner)] : [];
  const key = `${profile.height}:${profile.radius}:${owners.join('+')}`;
  let cached = staticBarriersCache.get(key);
  if (!cached) {
    const excludeSet = owners.length ? new Set(owners) : null;
    cached = [];
    for (const o of architectureObstacles) {
      if (o.yMin < profile.height && o.yMax > 0) cached.push([inflate(o.polygon, wallClearance(profile))]);
    }
    for (const o of furnitureObstacles.values()) {
      if (isSolidObstacle(o) && o.yMin < profile.height && o.yMax > 0 && (!excludeSet || !o.owner || !excludeSet.has(getInteractionOwner(o.owner)))) {
        cached.push([furnitureFootprint(o, profile)]);
      }
    }
    staticBarriersCache.set(key, cached);
  }
  return cached;
}
