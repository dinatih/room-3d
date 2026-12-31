import { DOOR_CONFIGS, doorPolygon, glassShutterState } from '../../doorObstacles';
import { requestDoor, releaseDoor, doorOpeningKey, type DoorKey } from './doorRequests';
import { inflate, segmentFree, distance, BOOLEAN_PRECISION, CLEARANCE_ERROR, type Point, type Polygon } from './geometry';
import { type SimProfile } from './obstacles';
import { createSimsPassing } from './passing';
import { KITCHEN_EAST_WALL, KITCHEN_WEST_WALL, ROOM_D } from '../../wallData';
import type { RouteWaitCode } from './routeService';

export const doorKeys = Object.keys(DOOR_CONFIGS) as DoorKey[];

export const portalPassing = createSimsPassing([
  ...(['bath', 'living', 'shower', 'eglantineShower'] as const).map(key => {
    const door = DOOR_CONFIGS[key];
    return {
      label: key === 'living' ? 'dans le passage du séjour' : 'à la salle de bains',
      center: { x: door.pivot.x + door.closedDir.x * door.length / 2, z: door.pivot.z + door.closedDir.z * door.length / 2 },
      across: door.closedDir,
      width: door.length,
    };
  }),
  {
    label: 'dans le passage de la cuisine',
    center: { x: (KITCHEN_EAST_WALL + KITCHEN_WEST_WALL) / 2, z: ROOM_D - (KITCHEN_EAST_WALL - KITCHEN_WEST_WALL) / 2 },
    across: { x: 1, z: 0 },
    width: KITCHEN_EAST_WALL - KITCHEN_WEST_WALL,
  },
]);

export const clearSimsPassing = (agentId: string) => portalPassing.forget(agentId);

// Keep only the closed pose and the latest moving pose, never every angle
// visited during an animation. Equal agent profiles share these footprints.
const doorFootprints = new WeakMap<SimProfile, Map<DoorKey, { closed: Polygon[][]; angle: number; actual: Polygon[][] }>>();

export function doorFootprint(profile: SimProfile, key: DoorKey, angle = 0): Polygon[][] {
  let footprints = doorFootprints.get(profile);
  if (!footprints) { footprints = new Map(); doorFootprints.set(profile, footprints); }
  let footprint = footprints.get(key);
  if (!footprint) {
    const closed = [[inflate(doorPolygon(key, 0), profile.radius)]];
    footprint = { closed, angle: 0, actual: closed };
    footprints.set(key, footprint);
  }
  if (angle === 0) return footprint.closed;
  if (footprint.angle !== angle) {
    footprint.actual = [[inflate(doorPolygon(key, angle), profile.radius)]];
    footprint.angle = angle;
  }
  return footprint.actual;
}

export function doorSwingRadius(key: DoorKey, radius: number): number {
  const d = DOOR_CONFIGS[key];
  return radius + Math.max(Math.hypot(d.length, d.thickness / 2) + CLEARANCE_ERROR, d.length + d.thickness / 2) + BOOLEAN_PRECISION;
}

export function doorApproachRadius(key: DoorKey, radius: number): number {
  return doorSwingRadius(key, radius) + DOOR_CONFIGS[key].margin;
}

export function isDoorPhysicallyBlocked(key: DoorKey, profile: SimProfile, y = 0): boolean {
  if (key !== 'glassLeft' && key !== 'glassRight') return false;
  return y + glassShutterState.clearHeight < y + profile.height;
}

export interface PortalRouteState {
  path: Point[];
  index: number;
  doors: Set<DoorKey>;
  protectedDoor?: DoorKey;
  waitCode?: RouteWaitCode;
  waitReason?: string;
}

export function releaseClearedDoors(route: PortalRouteState, agentId: string, profile: SimProfile, position: Point, y = 0): void {
  for (const opening of route.doors) {
    if (route.protectedDoor && opening === doorOpeningKey(route.protectedDoor)) continue;
    const leaves = doorKeys.filter(k => doorOpeningKey(k) === opening);
    const points = [position, ...route.path.slice(route.index)];
    const crossingAhead = leaves.some(k => {
      const d = DOOR_CONFIGS[k];
      if (d.yMin >= y + profile.height || d.yMax <= y) return false;
      const closed = doorFootprint(profile, k);
      return points.some((p, i) => i > 0 && !segmentFree(points[i - 1], p, closed));
    });
    const clear = leaves.every(k => {
      const d = DOOR_CONFIGS[k], clearance = profile.radius + d.thickness / 2 + CLEARANCE_ERROR;
      if (d.yMin >= y + profile.height || d.yMax <= y) return true;
      const across = (position.x - d.pivot.x) * d.openNormal.x + (position.z - d.pivot.z) * d.openNormal.z;
      return across < -clearance || distance(position, d.pivot) > d.length + clearance;
    });
    const distant = leaves.every(k => {
      const d = DOOR_CONFIGS[k];
      return d.yMin >= y + profile.height || d.yMax <= y || distance(position, d.pivot) > doorApproachRadius(k, profile.radius);
    });
    if ((!crossingAhead || distant) && clear) {
      releaseDoor(opening, agentId);
      route.doors.delete(opening);
    }
  }
}

/**
 * Sims 4 portal traversal: openable doors animate open on approach and never
 * freeze the Sim in a door_opening deadlock. Only physically barred portals
 * (e.g. a lowered roller shutter) block passage.
 */
export function passDoors(route: PortalRouteState, agentId: string, profile: SimProfile, start: Point, proposed: Point, y = 0): Point {
  releaseClearedDoors(route, agentId, profile, start, y);
  const points = [start, ...route.path.slice(route.index)];
  const crossings = doorKeys
    .filter(key => DOOR_CONFIGS[key].yMin < y + profile.height && DOOR_CONFIGS[key].yMax > y)
    .map(key => ({ key, index: points.findIndex((point, i) => i > 0 && !segmentFree(points[i - 1], point, doorFootprint(profile, key))) }))
    .filter(crossing => crossing.index > 0);
  if (crossings.length) {
    const first = Math.min(...crossings.map(crossing => crossing.index));
    for (const { key, index } of crossings) {
      if (index !== first) continue;
      if (isDoorPhysicallyBlocked(key, profile, y) && !segmentFree(start, proposed, doorFootprint(profile, key))) {
        route.waitCode = 'geometry_blocked';
        route.waitReason = `Portail ${key} fermé`;
        return start;
      }
      if (distance(proposed, DOOR_CONFIGS[key].pivot) <= doorApproachRadius(key, profile.radius)) {
        const opening = doorOpeningKey(key);
        requestDoor(opening, agentId);
        route.doors.add(opening);
      }
    }
  }
  // Keep doors held open while the actor is physically crossing the portal threshold.
  for (const key of doorKeys) {
    const d = DOOR_CONFIGS[key];
    if (d.yMin >= y + profile.height || d.yMax <= y) continue;
    if (!segmentFree(start, proposed, doorFootprint(profile, key))) {
      if (isDoorPhysicallyBlocked(key, profile, y)) {
        route.waitCode = 'geometry_blocked';
        route.waitReason = `Portail ${key} fermé`;
        return start;
      }
      const opening = doorOpeningKey(key);
      requestDoor(opening, agentId);
      route.doors.add(opening);
    }
  }
  releaseClearedDoors(route, agentId, profile, proposed, y);
  return proposed;
}
