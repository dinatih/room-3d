import { DOOR_CONFIGS, doorCollisionState, doorPolygon } from '../../doorObstacles';
import { requestDoor, releaseDoor, doorOpeningKey, type DoorKey } from './doorRequests';
import { inflate, segmentFree, distance, BOOLEAN_PRECISION, CLEARANCE_ERROR, type Point, type Polygon } from './geometry';
import { type SimProfile } from './obstacles';
import { createSimsPassing } from './passing';
import { KITCHEN_EAST_WALL, KITCHEN_WEST_WALL, ROOM_D } from '../../wallData';
import type { RouteWaitCode } from './routeService';

export const doorKeys = Object.keys(DOOR_CONFIGS) as DoorKey[];

export const portalPassing = createSimsPassing([
  ...(['bath', 'living', 'shower'] as const).map(key => {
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

export function passDoors(route: PortalRouteState, agentId: string, profile: SimProfile, start: Point, proposed: Point, y = 0): Point {
  releaseClearedDoors(route, agentId, profile, start, y);
  // Open only the next crossing once the actor reaches its portal approach zone.
  const points = [start, ...route.path.slice(route.index)];
  const crossings = doorKeys.filter(key => DOOR_CONFIGS[key].yMin < y + profile.height && DOOR_CONFIGS[key].yMax > y)
    .map(key => ({ key, index: points.findIndex((point, i) => i > 0 && !segmentFree(points[i - 1], point, doorFootprint(profile, key))) }))
    .filter(crossing => crossing.index > 0);
  const first = Math.min(...crossings.map(crossing => crossing.index));
  for (const { key, index } of crossings) if (index === first && distance(proposed, DOOR_CONFIGS[key].pivot) <= doorApproachRadius(key, profile.radius)) {
    requestDoor(key, agentId);
    route.doors.add(doorOpeningKey(key));
  }
  for (const key of doorKeys) {
    const d = DOOR_CONFIGS[key];
    const opening = doorOpeningKey(key);
    if (d.yMin >= y + profile.height || d.yMax <= y) continue;
    const actual = doorFootprint(profile, key, doorCollisionState[key].angle);
    // Entering too soon on the swing side would stop the leaf again and restart the same escape.
    const across = (start.x - d.pivot.x) * d.openNormal.x + (start.z - d.pivot.z) * d.openNormal.z;
    const onSwingSide = across >= -(profile.radius + d.thickness / 2);
    const swingRadius = doorSwingRadius(key, profile.radius) - BOOLEAN_PRECISION;
    const enteringSwing = onSwingSide && distance(start, d.pivot) > swingRadius && distance(proposed, d.pivot) <= swingRadius;
    const blocked = !segmentFree(start, proposed, actual) || enteringSwing && points.some((point, i) => i > 0 && !segmentFree(points[i - 1], point, actual));
    if (route.doors.has(opening) || blocked) {
      requestDoor(opening, agentId);
      route.doors.add(opening);
    }
    if (blocked) {
      route.waitCode = 'door_opening';
      route.waitReason = `Battant ${key} sur le trajet, attente d'ouverture`;
      return start;
    }
  }
  releaseClearedDoors(route, agentId, profile, proposed, y);
  return proposed;
}
