import { positionState } from '../../positionState';
import { furnitureObstacles, getObstacleRevision, furnitureFootprint, type AgentProfile } from './obstacles';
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
const liveFurnitureCache = new Map<string, Polygon[][]>();
const ownedFurnitureCache = new Map<string, Polygon[]>();

function syncCacheRevision(): void {
  const rev = getObstacleRevision();
  if (rev !== cachedFurnitureRev) {
    cachedFurnitureRev = rev;
    liveFurnitureCache.clear();
    ownedFurnitureCache.clear();
  }
}

export function getCachedLiveFurniture(profile: AgentProfile, owner?: string): Polygon[][] {
  syncCacheRevision();
  const key = `${profile.height}:${profile.radius}:${owner ?? ''}`;
  let cached = liveFurnitureCache.get(key);
  if (!cached) {
    cached = [];
    for (const o of furnitureObstacles.values()) {
      if (o.yMin < profile.height && o.yMax > 0 && (!owner || !o.owner || getInteractionOwner(o.owner) !== owner)) {
        cached.push([furnitureFootprint(o, profile)]);
      }
    }
    liveFurnitureCache.set(key, cached);
  }
  return cached;
}

export function getCachedOwnedFurniture(profile: AgentProfile, ownerId: string): Polygon[] {
  syncCacheRevision();
  const key = `${profile.height}:${profile.radius}:${ownerId}`;
  let cached = ownedFurnitureCache.get(key);
  if (!cached) {
    cached = [];
    for (const o of furnitureObstacles.values()) {
      if (o.owner === ownerId && o.yMin < profile.height && o.yMax > 0) {
        cached.push(furnitureFootprint(o, profile));
      }
    }
    ownedFurnitureCache.set(key, cached);
  }
  return cached;
}
