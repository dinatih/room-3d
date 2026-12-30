import { movingFurniture } from '../../furniturePositions';
import { architectureObstacles, walkableSurfaces, studioRobotObstacle } from './architecture';
import { furnitureObstacles, getObstacleRevision, furnitureClearance, wallClearance, furnitureFootprint, getSimProfile, hasSimProfile, navigationDebug, agentProfileLifecycle, NAVIGATION_RADIUS_CM, type SimProfile } from './obstacles';
import { inflate, rectangle, pointInRing, insideObstacle, segmentFree, distance, BOOLEAN_PRECISION, CLEARANCE_ERROR, type Point, type Polygon } from './geometry';
import { DOOR_CONFIGS, computeDoorAllowedAngle, doorCollisionState, glassShutterState, glassDoorState, getDoorLimitDiagnostics, doorPolygon } from '../../doorObstacles';
import { requestDoor, releaseSimDoors, doorOpeningKey, getAgentDoorProtection, protectDoor, getDoorRequestDiagnostics, type DoorKey, type DoorProtection } from './doorRequests';
import { limitSimMovement, isSimDestinationFree, getSimObstacles, beginActorBlockCheck, endActorBlockCheck, actorBlocksUnchanged, getActorNavigationDiagnostics, clearPassingSides, type ActorBlockers } from './avoidance';
import type { GraphDefinition, ApproachRegion } from './queries';
import { RoutingScope, RoutingPending, routingValue, getRoutingScope } from './routingScope';
import { findPath, prepareNavigationGraph, readObjectApproach, getNavigationJobDiagnostics, type NavigationGraph } from './pathfindingClient';
import { ReservationHandler, isInRoom, LIMITED_ROOMS, ROOM_CAPACITIES, ROOM_FOOTPRINTS } from '../reservations/reservationHandler';
import { devLog, NAV_TRACE_ENABLED } from '@/devLog';
import { SIM_PROFILES, SIMS_LABELS, type SimId } from '../autonomy/simInfo';
import { doorKeys, portalPassing, clearSimsPassing, doorFootprint, doorSwingRadius, releaseClearedDoors, passDoors } from './portals';
import { getInteractionOwner, precomputedRoomPolygons, getCachedLiveFurniture, getCachedOwnedFurniture } from './roomObstacles';
import { createRouteEventRunner, type RouteEvent } from './routeEvents';

export { architectureObstacles, doorKeys, clearSimsPassing, getInteractionOwner };
export class NavigationBlockedError extends Error {
  actorBlockers: ActorBlockers = new Map();
  constructor(message: string, readonly target: Point) { super(message); this.name = 'NavigationBlockedError'; }
}
/** Prepare the local entry network while the actor is still walking to its approach. */
export function prepareInteractionNavigation(agentId: string, owner: string, goal: Point): void {
  const profile = getSimProfile(agentId);
  owner = getInteractionOwner(owner);
  if ([...furnitureObstacles.values()].some(o => o.owner === owner && o.yMin < profile.height && o.yMax > 0
    && pointInRing(goal, furnitureFootprint(o, profile)))) getNavigationPreparation(profile, owner);
}
/** Recover the furniture to exit when a scenario starts from a seated character. */
export function getContainingObjectOwner(agentId: string, position: Point): string | undefined {
  const profile = getSimProfile(agentId);
  for (const obstacle of furnitureObstacles.values()) {
    if (obstacle.yMin < profile.height && obstacle.yMax > 0 && pointInRing(position, furnitureFootprint(obstacle, profile))) {
      return obstacle.owner ? getInteractionOwner(obstacle.owner) : undefined;
    }
  }
  return undefined;
}
const caches = new WeakMap<SimProfile, Map<string, { revision: number; portalState: string; signature: string; preparation: ReturnType<typeof prepareNavigationGraph>; previous?: ReturnType<typeof prepareNavigationGraph>; graph?: NavigationGraph }>>();
const releaseProfile = (profile: SimProfile) => {
  for (const entry of caches.get(profile)?.values() ?? []) { entry.preparation.cancel(); entry.previous?.cancel(); }
  caches.delete(profile);
};
agentProfileLifecycle.onUnused = releaseProfile;
agentProfileLifecycle.onUsed = profile => { getNavigationPreparation(profile); };
const inSurface = (p: Point) => walkableSurfaces.some(rings => pointInRing(p, rings[0]) && !rings.slice(1).some(h => pointInRing(p, h)));
export function getDoorApproach(key: DoorKey, agentId?: string, preferred?: Point, start?: Point, departureOwner?: string): Point {
  const door = DOOR_CONFIGS[key];
  const clearance = NAVIGATION_RADIUS_CM + door.thickness / 2;
  const desired = {
    x: door.pivot.x + door.closedDir.x * (door.length + clearance) + door.openNormal.x * clearance,
    z: door.pivot.z + door.closedDir.z * (door.length + clearance) + door.openNormal.z * clearance,
  };
  if (!agentId) return desired;
  const graph = getNavigationGraph(getSimProfile(agentId), undefined);
  const goal = preferred ?? desired;
  if (start && departureOwner && insideObstacle(start, graph.obstacles)) start = getObjectApproach(departureOwner, goal, agentId, start, true, undefined) ?? start;
  const candidates = [desired, ...graph.vertices].filter(p => inSurface(p) && !insideObstacle(p, graph.obstacles) && distance(p, door.pivot) >= door.length + clearance
    && (p.x - door.pivot.x) * door.openNormal.x + (p.z - door.pivot.z) * door.openNormal.z > 0);
  candidates.sort((a, b) => distance(a, goal) - distance(b, goal));
  if (!preferred && !insideObstacle(desired, graph.obstacles)) candidates.unshift(desired);
  const candidate = start ? graph.findReachable(start, candidates) : candidates[0];
  if (!candidate) throw new NavigationBlockedError(`No safe approach for door ${key}`, goal);
  return candidate;
}
function getStaticDoorObstacles(profile: SimProfile) {
  const shutterBlocked = glassShutterState.clearHeight < profile.height;
  // Doors limited by furniture keep their impassable closed or open-stop leaf in the static mesh so routes never walk into them and wait forever.
  const blockedDoors: DoorKey[] = [];
  const partialDoors: { key: DoorKey; angle: number }[] = [];
  for (const doorKey of doorKeys) {
    const door = DOOR_CONFIGS[doorKey];
    if (door.yMin >= profile.height || door.yMax <= 0) continue;
    const limits = getDoorLimitDiagnostics(doorKey);
    if (!limits.contacts.some(contact => contact.obstacle)) {
      // Reserve the fully open resting leaf in the static mesh so routes clear its shoulders instead of waiting past maxAngle.
      if (door.maxAngle > 0) partialDoors.push({ key: doorKey, angle: door.maxAngle });
      continue;
    }
    const openingGap = door.length * (1 - Math.cos(Math.min(limits.angle, Math.PI / 2)));
    if (openingGap < 2 * profile.radius) blockedDoors.push(doorKey);
    else if (limits.angle < door.maxAngle) partialDoors.push({ key: doorKey, angle: limits.angle });
  }
  const obstacles: { key: DoorKey; angle: number; polygon: Polygon; radius: number }[] = [];
  if (shutterBlocked) for (const key of ['glassLeft', 'glassRight'] as const) obstacles.push({ key, angle: 0, polygon: doorPolygon(key, 0), radius: profile.radius });
  // Inflate beyond the runtime door footprint so worker vertex snapping cannot graze a blocked leaf.
  for (const doorKey of blockedDoors) if (!shutterBlocked || (doorKey !== 'glassLeft' && doorKey !== 'glassRight')) obstacles.push({ key: doorKey, angle: 0, polygon: doorPolygon(doorKey, 0), radius: profile.radius + CLEARANCE_ERROR });
  for (const { key: doorKey, angle } of partialDoors) if (!shutterBlocked || (doorKey !== 'glassLeft' && doorKey !== 'glassRight')) obstacles.push({ key: doorKey, angle, polygon: doorPolygon(doorKey, angle), radius: profile.radius + CLEARANCE_ERROR });
  return { shutterBlocked, blockedDoors, partialDoors, obstacles };
}
function getNavigationPreparation(profile: SimProfile, excludeOwner?: string | string[] | Set<string>) {
  const excludeSet = excludeOwner
    ? (excludeOwner instanceof Set ? excludeOwner : new Set((Array.isArray(excludeOwner) ? excludeOwner : excludeOwner.split('+')).map(getInteractionOwner)))
    : null;
  const key = excludeSet ? [...excludeSet].sort().join('+') : '';
  let profileCache = caches.get(profile);
  if (!profileCache) { profileCache = new Map(); caches.set(profile, profileCache); }
  const revision = getObstacleRevision();
  const staticDoors = getStaticDoorObstacles(profile);
  const { shutterBlocked, blockedDoors, partialDoors } = staticDoors;
  const portalState = `${shutterBlocked}:${blockedDoors.join(',')}:${partialDoors.map(d => `${d.key}@${d.angle.toFixed(4)}`).join(',')}:${architectureObstacles.length}`;
  const old = profileCache.get(key);
  if (old && old.portalState === portalState && (movingFurniture.size || old.revision === revision)) return old;
  const walls = architectureObstacles.filter(o => o.yMin < profile.height && o.yMax > 0);
  const furniture = [...furnitureObstacles.values()].filter(o => o.yMin < profile.height && o.yMax > 0 && (!excludeSet || !o.owner || !excludeSet.has(getInteractionOwner(o.owner))));
  const definition: GraphDefinition = { solids: [], surfaces: walkableSurfaces };
  const addObstacle = (polygon: Polygon, radius = NAVIGATION_RADIUS_CM) => {
    definition.solids.push({ polygon, radius });
  };
  walls.forEach(o => addObstacle(o.polygon, wallClearance(profile)));
  furniture.forEach(o => addObstacle(o.polygon, furnitureClearance(profile)));
  if (profile.excludeStudio) addObstacle(studioRobotObstacle.polygon);
  for (const { polygon, radius } of staticDoors.obstacles) addObstacle(polygon, radius);
  // Surface boundaries are barriers, with the same body clearance as walls.
  for (const rings of walkableSurfaces) for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    addObstacle(rectangle((a.x + b.x) / 2, (a.z + b.z) / 2, distance(a, b), 0, Math.atan2(a.z - b.z, b.x - a.x)));
  }
  const signature = JSON.stringify(definition);
  if (old?.signature === signature) {
    old.revision = revision; old.portalState = portalState;
    if (NAV_TRACE_ENABLED) devLog({ tag: 'navigation', category: 'nav', action: 'nav_graph_reused', data: { epoch: old.preparation.epoch, graphId: old.preparation.id, cause: 'unchanged-geometry', revision } });
    return old;
  }
  const preparation = prepareNavigationGraph(definition, signature);
  const previous = old?.previous ?? (old?.graph ? old.preparation : undefined);
  if (old && old.preparation !== previous) old.preparation.cancel();
  if (NAV_TRACE_ENABLED) devLog({ tag: 'navigation', category: 'nav', action: 'nav_graph_geometry', data: {
    epoch: preparation.epoch, graphId: preparation.id, revision, cause: !old ? 'initial' : old.portalState !== portalState ? 'portals' : 'obstacles', excludeOwners: excludeSet, shutterBlocked,
    movingFurniture: [...movingFurniture], definition, sources: [...walls, ...furniture],
  } });
  const entry = { revision, portalState, signature, preparation, previous, graph: old?.graph };
  profileCache.set(key, entry);
  return entry;
}

export function getNavigationGraph(profile: SimProfile, excludeOwner?: string | string[] | Set<string>, continuingRoute = false): NavigationGraph {
  const owners = excludeOwner instanceof Set ? [...excludeOwner] : Array.isArray(excludeOwner) ? excludeOwner : excludeOwner?.split('+') ?? [];
  const scope = getRoutingScope();
  // One asynchronous operation must finish against one immutable snapshot.
  // Other actors may replace the shared cache without cancelling this reader.
  const entry = scope ? scope.value(`graph:${profile.radius}:${profile.height}:${profile.excludeStudio}:${owners.map(getInteractionOwner).sort().join('+')}`, () => {
    const entry = getNavigationPreparation(profile, excludeOwner);
    return { entry, release: entry.preparation.retain() };
  }, snapshot => snapshot.release()).entry : getNavigationPreparation(profile, excludeOwner);
  return readPreparedGraph(entry, continuingRoute);
}

function readPreparedGraph(entry: ReturnType<typeof getNavigationPreparation>, continuingRoute: boolean): NavigationGraph {
  // Polling a replacement must neither interrupt a safe route nor record a wait.
  if (entry.preparation.pending && continuingRoute && entry.graph) return entry.graph;
  const graph = entry.preparation.read();
  entry.previous?.cancel(); entry.previous = undefined;
  return entry.graph = graph;
}

/** Geometry preparation and candidate reachability execute entirely in the worker. */
export function getObjectApproach(owner: string, goal: Point, agentId: string, start?: Point, exiting = false, departureOwner?: string, flexible = false, region?: ApproachRegion, avoid?: Point): Point | null {
  owner = getInteractionOwner(owner);
  const profile = getSimProfile(agentId);
  let graph = getNavigationGraph(profile);
  // A pending operation may retain an older leaf pose. Refresh before rejecting
  // every activity merely because its start now lies inside that obsolete pose.
  if (start && !graph.canReach(start, start)) graph = readPreparedGraph(getNavigationPreparation(profile), false);
  if (start && departureOwner && !exiting && insideObstacle(start, graph.obstacles)) {
    const destination = getObjectApproach(owner, goal, agentId, undefined, false, undefined, flexible, region);
    if (!destination) return null;
    start = getObjectApproach(departureOwner, destination, agentId, start, true) ?? start;
  }
  const owned = [...furnitureObstacles.values()].filter(o => o.owner === owner && o.yMin < profile.height && o.yMax > 0);
  const needsExit = exiting || !!start && owned.some(o => pointInRing(start!, furnitureFootprint(o, profile)));
  const containingOwners = needsExit && start ? new Set([...furnitureObstacles.values()]
    .filter(o => o.owner && o.yMin < profile.height && o.yMax > 0 && pointInRing(start!, furnitureFootprint(o, profile)))
    .map(o => getInteractionOwner(o.owner!))) : new Set<string>();
  containingOwners.add(owner);
  const escape = (needsExit ? getNavigationGraph(profile, containingOwners) : graph).obstacles;
  const candidates = readObjectApproach(graph, {
    owner,
    goal: { x: goal.x, z: goal.z }, start: start ? { x: start.x, z: start.z } : undefined, owned: owned.map(o => ({ polygon: o.polygon, radius: furnitureClearance(profile) })),
    surfaces: walkableSurfaces, actors: getSimObstacles(agentId), exiting, flexible, region, escape,
  });
  const alternative = avoid && flexible && candidates.find(p => distance(p, avoid) >= profile.radius && isSimDestinationFree(agentId, p));
  const free = alternative || candidates.find(p => isSimDestinationFree(agentId, p)) || candidates[0];
  if (NAV_TRACE_ENABLED) devLog({ tag: agentId, category: 'nav', action: 'nav_approach_selected', data: { owner, goal, start, exiting, flexible, region, epoch: graph.epoch, graphId: graph.id, candidates, selected: free ?? null, containingOwners } });
  return free ?? null;
}

export type RouteWaitCode =
  | 'planning'
  | 'door_opening'
  | 'door_clearing'
  | 'yielding'
  | 'room_full'
  | 'crowd_detour'
  | 'posture_blocked'
  | 'step_rejected'
  | 'geometry_blocked';

export interface RouteState {
  path: Point[];
  index: number;
  target: Point | null;
  destination?: Point;
  doorEscape?: { key: DoorKey; target: Point; path?: Point[] };
  doorRecovery?: ReturnType<typeof prepareNavigationGraph>;
  graph: NavigationGraph | null;
  crowd?: { base: NavigationGraph; graph: NavigationGraph | null; planning?: NavigationGraph; preparation?: ReturnType<typeof prepareNavigationGraph>; preparing?: boolean; signature: string; resume: { start: Point; next: Point } };
  error: string | null;
  waitCode?: RouteWaitCode;
  waitReason?: string;
  doors: Set<DoorKey>;
  protectedDoor?: DoorKey;
  owner?: string;
  approach?: Point;
  interactionTarget?: Point;
  exit?: { owner: string; graph: NavigationGraph; point: Point };
  failure?: { graph: NavigationGraph; start: Point; target: Point; owner?: string; interaction: boolean; protectedDoor?: DoorKey; doorProtection?: DoorProtection; actorBlockers: ActorBlockers };
  eventRunner?: ReturnType<typeof createRouteEventRunner>;
  totalDistance?: number;
}

let lastWorldDiagnosticAt = -Infinity;
/** Called at stop transitions and once per second, never for every collision check. */
export function navigationDiagnostics(route: RouteState, agentId: string, start: Point) {
  const next = route.path[route.index];
  const profile = hasSimProfile(agentId) ? getSimProfile(agentId) : undefined;
  let limited: Point | undefined, blockers: ActorBlockers | undefined;
  if (next && profile) {
    beginActorBlockCheck(agentId);
    try { limited = limitSimMovement(agentId, start, next); }
    finally { blockers = endActorBlockCheck(agentId); }
  }
  if (NAV_TRACE_ENABLED && performance.now() - lastWorldDiagnosticAt >= 1000) {
    lastWorldDiagnosticAt = performance.now();
    if (NAV_TRACE_ENABLED) devLog({ tag: 'navigation', category: 'nav', action: 'nav_world', data: {
      revision: getObstacleRevision(), navigationRadius: NAVIGATION_RADIUS_CM, actors: getActorNavigationDiagnostics(), furniture: [...furnitureObstacles.values()], movingFurniture: [...movingFurniture],
      doors: doorKeys.map(key => ({ key, actualAngle: doorCollisionState[key].angle, allowedAngle: computeDoorAllowedAngle(DOOR_CONFIGS[key]), limits: getDoorLimitDiagnostics(key), config: DOOR_CONFIGS[key] })),
      glassDoor: glassDoorState,
      doorRequests: getDoorRequestDiagnostics(), shutter: glassShutterState,
      slots: ReservationHandler.getReservations(), rooms: LIMITED_ROOMS.map(room => ({ room, capacity: ROOM_CAPACITIES[room], occupants: [...ReservationHandler.getRoomOccupants(room)] })),
      jobs: getNavigationJobDiagnostics(),
    } });
  }
  return { navigationRadius: NAVIGATION_RADIUS_CM, wallClearance: profile && wallClearance(profile), path: route.path, index: route.index, next, limited, blockers, target: route.target, destination: route.destination,
    epoch: route.graph?.epoch, graphId: route.graph?.id, owner: route.owner, approach: route.approach, exit: route.exit && { ...route.exit, graph: route.exit.graph.id },
    doors: [...route.doors], protectedDoor: route.protectedDoor, waitReason: route.waitReason, error: route.error,
    glassDoor: { ...glassDoorState, leaves: (['glassRight', 'glassLeft'] as const).map(key => ({ key, actualAngle: doorCollisionState[key].angle,
      limits: getDoorLimitDiagnostics(key), blockedNextSegment: !!next && !!profile && !segmentFree(start, next, doorFootprint(profile, key, doorCollisionState[key].angle)) })),
      shutter: glassShutterState, requests: getDoorRequestDiagnostics() },
    failure: route.failure && { ...route.failure, graph: route.failure.graph.id },
    crowd: route.crowd && { baseId: route.crowd.base.id, graphId: route.crowd.graph?.id, planningId: route.crowd.planning?.id,
      preparationId: route.crowd.preparation?.id, preparing: route.crowd.preparing, resume: route.crowd.resume, signature: route.crowd.signature },
  };
}
function clearCrowd(route: RouteState): void {
  route.crowd?.preparation?.cancel();
  route.crowd = undefined;
}
export const createRouteState = (): RouteState => ({ path: [], index: 0, target: null, graph: null, error: null, doors: new Set() });

/** Leave a leaf's swing before asking it to open; never cross static geometry. */
export function recoverDoorContact(route: RouteState, agentId: string, start: Point, travel: number, manual?: { requester: string; retreat: Point }): Point | undefined {
  const profile = getSimProfile(agentId);
  const leaves = doorKeys.filter(key => DOOR_CONFIGS[key].yMin < profile.height && DOOR_CONFIGS[key].yMax > 0);
  const actual = leaves.map(key => doorFootprint(profile, key, doorCollisionState[key].angle));
  const blocking = route.doorEscape?.key ?? leaves.find((key, i) => {
    const d = DOOR_CONFIGS[key];
    const across = (start.x - d.pivot.x) * d.openNormal.x + (start.z - d.pivot.z) * d.openNormal.z;
    const onSwingSide = across >= -(profile.radius + d.thickness / 2);
    return insideObstacle(start, actual[i])
      || insideObstacle(start, doorFootprint(profile, key, computeDoorAllowedAngle(d)))
      || onSwingSide && route.waitCode === 'door_opening' && route.waitReason === `Battant ${key} sur le trajet, attente d'ouverture` && distance(start, d.pivot) < doorSwingRadius(key, profile.radius) - BOOLEAN_PRECISION;
  });
  if (!route.doorEscape && !blocking) return undefined;
  const solids = [
    ...architectureObstacles.filter(o => o.yMin < profile.height && o.yMax > 0).map(o => [inflate(o.polygon, wallClearance(profile))]),
    ...[...furnitureObstacles.values()].filter(o => o.yMin < profile.height && o.yMax > 0).map(o => [furnitureFootprint(o, profile)]),
  ];
  if (manual && profile.excludeStudio) solids.push([inflate(studioRobotObstacle.polygon, NAVIGATION_RADIUS_CM)]);
  if (manual && glassShutterState.clearHeight < profile.height) {
    solids.push(...doorFootprint(profile, 'glassLeft'), ...doorFootprint(profile, 'glassRight'));
  }
  for (const rings of walkableSurfaces) for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    solids.push([inflate([ring[i], ring[(i + 1) % ring.length]], NAVIGATION_RADIUS_CM)]);
  }
  // Keep escape targets outside static door halos (blockedDoors/partialDoors + CLEARANCE_ERROR) so actors never get stranded inside the nav graph.
  const staticDoorRings: Polygon[][] = getStaticDoorObstacles(profile).obstacles
    .map(({ polygon, radius }) => [inflate(polygon, radius)])
    .filter(rings => !insideObstacle(start, [rings]));
  // An existing penetration may leave its convex leaf, but cannot enter another leaf.
  const barriers = [...solids, ...actual.flatMap(rings => insideObstacle(start, rings) ? [] : rings),
    ...staticDoorRings,
    ...LIMITED_ROOMS.filter(room => !isInRoom(room, start) && !ReservationHandler.hasRoomCapacity(room, agentId)).map(room => [ROOM_FOOTPRINTS[room]])];
  if (!route.doorEscape) {
    const key = blocking!, d = DOOR_CONFIGS[key];
    const radius = doorSwingRadius(key, profile.radius);
    const length = distance(start, d.pivot);
    const directions = [length ? { x: (start.x - d.pivot.x) / length, z: (start.z - d.pivot.z) / length } : d.closedDir,
      d.closedDir, d.openNormal, { x: -d.closedDir.x, z: -d.closedDir.z }, { x: -d.openNormal.x, z: -d.openNormal.z }];
    const accessible = (p: Point) => distance(start, p) > BOOLEAN_PRECISION && inSurface(p) && !insideObstacle(p, barriers);
    const candidates = directions.map(v => ({ x: d.pivot.x + v.x * radius, z: d.pivot.z + v.z * radius }))
      .filter(accessible)
      .sort((a, b) => distance(start, a) - distance(start, b));
    if (manual && length < radius) {
      // Stay aligned with the doorway when backing out of its swing.
      const { x, z } = manual.retreat;
      const along = (start.x - d.pivot.x) * x + (start.z - d.pivot.z) * z;
      const exit = Math.sqrt(along * along + radius * radius - length * length) - along;
      const aligned = { x: start.x + x * exit, z: start.z + z * exit };
      if (accessible(aligned)) candidates.unshift(aligned);
    }
    let target = candidates.find(p => segmentFree(start, p, barriers));
    let path: Point[] | undefined;
    if (!target) {
      const preparation = route.doorRecovery ??= prepareNavigationGraph({ obstacles: barriers, surfaces: walkableSurfaces });
      const graph = preparation.read();
      const exits = [...candidates, ...graph.vertices.filter(p => inSurface(p) && distance(p, d.pivot) >= radius)];
      exits.sort((a, b) => distance(start, a) - distance(start, b));
      target = graph.findReachable(start, exits) ?? undefined;
      if (target) path = findPath(graph, start, target) ?? undefined;
      preparation.cancel(); route.doorRecovery = undefined;
      if (!path) return undefined;
    }
    if (!target) return undefined;
    route.doorEscape = { key, target, path };
    if (NAV_TRACE_ENABLED) devLog({ tag: agentId, category: 'nav', action: 'nav_door_escape', data: { key, start, target, reason: route.waitReason } });
  }
  const { key, target } = route.doorEscape;
  const path = route.doorEscape.path;
  while (path?.length && distance(start, path[0]) === 0) path.shift();
  const waypoint = path?.[0] ?? target;
  const remaining = distance(start, waypoint), step = Math.min(travel, remaining);
  const proposed = remaining <= travel ? waypoint : { x: start.x + (waypoint.x - start.x) * step / remaining, z: start.z + (waypoint.z - start.z) * step / remaining };
  if (!segmentFree(start, proposed, barriers)) { route.doorEscape = undefined; return undefined; }
  const next = proposed;
  route.waitCode = 'door_clearing';
  route.waitReason = `Dégagement du battant ${key}`;
  if (distance(next, target) === 0) resetRoute(route, manual?.requester ?? agentId, route.protectedDoor);
  requestDoor(key, manual?.requester ?? agentId);
  route.doors.add(doorOpeningKey(key));
  return next;
}

/** Animation-driven furniture transition: keep its trajectory, wait if it becomes blocked. */
export function isPostureTransitionFree(agentId: string, start: Point, target: Point, owner: string): boolean {
  return segmentFree(start, target, getNavigationGraph(getSimProfile(agentId), owner).obstacles);
}
export function movePostureTransition(route: RouteState, agentId: string, start: Point, target: Point, owner: string): Point {
  route.waitCode = undefined;
  route.waitReason = undefined;
  if (!isPostureTransitionFree(agentId, start, target, owner)) {
    route.waitCode = 'posture_blocked';
    route.waitReason = `Sortie de posture bloquée par un obstacle (${owner})`;
    return start;
  }
  return target;
}
export function resetRoute(route: RouteState, agentId: string, keepProtectedDoor?: DoorKey): void {
  routeScopes.get(route)?.clear();
  releaseSimDoors(agentId, keepProtectedDoor);
  clearPassingSides(agentId);
  route.path = []; route.index = 0; route.target = null; route.graph = null; route.error = null; route.doors.clear();
  route.destination = undefined;
  route.doorEscape = undefined;
  route.doorRecovery?.cancel(); route.doorRecovery = undefined;
  route.approach = undefined; route.interactionTarget = undefined;
  route.exit = undefined;
  route.failure = undefined;
  clearCrowd(route);
  route.waitCode = undefined;
  route.waitReason = undefined;
  route.protectedDoor = keepProtectedDoor;
  route.eventRunner = undefined;
  route.totalDistance = undefined;
  if (keepProtectedDoor) route.doors.add(doorOpeningKey(keepProtectedDoor));
  navigationDebug.delete(agentId);
}

export function planRoute(route: RouteState, agentId: string, start: Point, target: Point): boolean {
  const base = getNavigationGraph(getSimProfile(agentId), undefined);
  let graph = route.crowd?.base === base && route.crowd.graph?.canReach(start, target) ? route.crowd.graph : base;
  if (!inSurface(start) || !inSurface(target)) {
    route.error = 'Destination ou départ hors du sol praticable';
  } else {
    let path = findPath(graph, start, target);
    if (!path && graph !== base) {
      clearCrowd(route);
      graph = base;
      path = findPath(graph, start, target);
    }
    if (path) {
      route.path = path; route.index = 0; route.target = { ...target }; route.graph = graph; route.error = null;
      navigationDebug.set(agentId, { path: [start, ...path], target });
      return true;
    }
    route.error = 'Aucun chemin praticable vers la destination';
  }
  route.path = []; route.target = { ...target }; route.graph = graph;
  navigationDebug.set(agentId, { path: [], target, error: route.error });
  return false;
}

/** Reuse the same leaf requests for a straight step under manual control. */
export function moveManualStep(route: RouteState, agentId: string, requester: string, start: Point & { y: number }, goal: Point): Point {
  const profile = getSimProfile(agentId);
  const travel = distance(start, goal);
  if (!travel) {
    route.path = [];
    releaseClearedDoors(route, requester, profile, start);
    route.waitCode = undefined;
    route.waitReason = undefined;
    route.doorEscape = undefined;
    route.doorRecovery?.cancel(); route.doorRecovery = undefined;
    return start;
  }

  // Look across the entire swing so a leaf can open before the body enters it.
  const lookAhead = Math.max(travel, 2 * Math.max(...doorKeys.map(key => doorSwingRadius(key, profile.radius))));
  const direction = { x: (goal.x - start.x) / travel, z: (goal.z - start.z) / travel };
  const ahead = { x: start.x + direction.x * lookAhead, z: start.z + direction.z * lookAhead };
  route.path = [ahead];
  const recover = () => {
    const escape = recoverDoorContact(route, agentId, start, travel, { requester, retreat: { x: -direction.x, z: -direction.z } });
    return escape && limitSimMovement(agentId, start, escape);
  };
  if (route.doorEscape && !segmentFree(start, ahead, doorFootprint(profile, route.doorEscape.key))) {
    const retreat = recover();
    if (retreat) return retreat;
  }
  const previousWait = route.waitReason;
  route.waitCode = undefined;
  route.waitReason = undefined;
  const graph = getNavigationGraph(profile);
  const proposed = segmentFree(start, goal, graph.obstacles) ? limitSimMovement(agentId, start, goal) : start;
  const next = passDoors(route, requester, profile, start, proposed, start.y);
  if (route.waitReason && route.waitReason === previousWait) {
    const retreat = recover();
    if (retreat) return retreat;
  }
  if (!route.waitReason) {
    route.doorEscape = undefined;
    route.doorRecovery?.cancel(); route.doorRecovery = undefined;
  }
  return next;
}

/** Actor detours are optional; doors, furniture and room admission remain barriers. */
function advanceWithNavigation(route: RouteState, agentId: string, start: Point, target: Point, travel: number, steer?: (direction: Point, remaining: number) => Point, owner?: string, interaction = false, protectedDoor?: DoorKey): Point {
  const escape = recoverDoorContact(route, agentId, start, travel);
  if (escape) return escape;
  route.waitCode = undefined;
  route.waitReason = undefined;
  owner = owner ? getInteractionOwner(owner) : undefined;
  if (Object.prototype.hasOwnProperty.call(SIM_PROFILES, agentId) && !route.error && travel > 0) {
    const profile = getSimProfile(agentId);
    const toward = route.path[route.index] ?? target;
    const yieldStep = portalPassing.step({ id: agentId, from: start, toward, radius: profile.radius }, point => {
      const graph = getNavigationGraph(profile);
      return inSurface(point) && graph.canReach(start, point) && segmentFree(start, point, graph.obstacles)
        && isSimDestinationFree(agentId, point)
        && LIMITED_ROOMS.every(room => isInRoom(room, start) || !isInRoom(room, point) || ReservationHandler.hasRoomCapacity(room, agentId));
    }, travel);
    if (yieldStep) {
      route.waitCode = 'yielding';
      route.waitReason = `Laisse passer ${SIMS_LABELS[yieldStep.to as SimId]} ${yieldStep.label}`;
      return passDoors(route, agentId, profile, start, limitSimMovement(agentId, start, yieldStep.position));
    }
  }
  const crowd = route.crowd;
  const segments = [[start, route.path[route.index] ?? target], ...(crowd ? [[crowd.resume.start, crowd.resume.next]] : [])];
  const fullTransitRooms = LIMITED_ROOMS.filter(room => !isInRoom(room, start) && !isInRoom(room, target)
    && !(room === 'corridor' && isInRoom('bathroom', start))
    && !ReservationHandler.hasRoomCapacity(room, agentId) && segments.some(([a, b]) => !segmentFree(a, b, [[ROOM_FOOTPRINTS[room]]])));
  const roomPolygons = fullTransitRooms.flatMap(room => precomputedRoomPolygons[room].polygons);
  const roomObstacles = fullTransitRooms.flatMap(room => precomputedRoomPolygons[room].obstacles);
  if (crowd?.graph || crowd?.planning || crowd?.preparing) {
    const reachable = limitSimMovement(agentId, crowd.resume.start, crowd.resume.next);
    if (reachable.x === crowd.resume.next.x && reachable.z === crowd.resume.next.z && segmentFree(crowd.resume.start, crowd.resume.next, roomObstacles)) {
      // The obstruction has cleared: recover the shorter static route without
      // rebuilding a crowd graph every time a distant actor moves.
      clearCrowd(route);
      route.graph = null;
    }
  }
  const failed = route.failure;
  if (failed) {
    if (failed.graph === getNavigationGraph(getSimProfile(agentId), undefined)
      && failed.start.x === start.x && failed.start.z === start.z
      && failed.target.x === target.x && failed.target.z === target.z
      && failed.owner === owner && failed.interaction === interaction && failed.protectedDoor === protectedDoor
      && actorBlocksUnchanged(failed.actorBlockers)) return start;
    if (protectedDoor && failed.protectedDoor === protectedDoor && failed.doorProtection) protectDoor(protectedDoor, agentId, failed.doorProtection);
    route.failure = undefined;
    route.error = null;
    route.graph = null;
    route.approach = undefined;
    route.exit = undefined;
  }
  beginActorBlockCheck(agentId);
  let position: Point;
  let actorBlockers: ActorBlockers;
  try { position = advanceRoute(route, agentId, start, target, travel, steer, owner, interaction, protectedDoor); }
  finally { actorBlockers = endActorBlockCheck(agentId); }
  if (route.error) {
    const doorProtection = protectedDoor ? getAgentDoorProtection(protectedDoor, agentId) : undefined;
    // An impossible route must not retain a passage needed by other agents.
    releaseSimDoors(agentId);
    route.doors.clear();
    // Releasing the interaction footprint changes the graph too. Cache the
    // released geometry, and restore the footprint only when retrying the route.
    route.failure = { graph: readPreparedGraph(getNavigationPreparation(getSimProfile(agentId)), false), start: { ...start }, target: { ...target }, owner, interaction, protectedDoor, doorProtection, actorBlockers };
  }
  const profile = getSimProfile(agentId);
  const liveFurniture = getCachedLiveFurniture(profile, route.owner);
  if (!segmentFree(start, position, liveFurniture)
    || (glassShutterState.clearHeight < profile.height && (['glassLeft', 'glassRight'] as const).some(key => !segmentFree(start, position, doorFootprint(profile, key))))) {
    route.waitCode = 'geometry_blocked';
    route.waitReason = 'Trajet coupé par la géométrie actuelle';
    return start;
  }
  beginActorBlockCheck(agentId);
  let limited: Point;
  try { limited = fullTransitRooms.length ? position : limitSimMovement(agentId, start, position); }
  finally { endActorBlockCheck(agentId); }
  for (const room of LIMITED_ROOMS) {
    // The bathroom only exits through the corridor: never trap departing Sims inside a full corridor queue.
    if (room === 'corridor' && isInRoom('bathroom', start) && !isInRoom('corridor', target)) continue;
    if (!isInRoom(room, start) && isInRoom(room, position) && !ReservationHandler.hasRoomCapacity(room, agentId)) {
      route.waitCode = 'room_full';
      route.waitReason = `${{ living: 'Séjour complet', bathroom: 'Salle de bains complète', corridor: 'Couloir complet' }[room]} (${ROOM_CAPACITIES[room]} ${room === 'living' ? 'PNJ' : 'personnages'})`;
      if (isInRoom(room, target) || !fullTransitRooms.includes(room)) return start;
      limited = start;
    }
  }
  // Plan before contact along the next segment.
  const stoppedByRoute = position.x === start.x && position.z === start.z;
  const nextWaypoint = route.path[route.index];
  const ahead = nextWaypoint ? limitSimMovement(agentId, start, nextWaypoint) : position;
  const blockedAhead = !!nextWaypoint && (ahead.x !== nextWaypoint.x || ahead.z !== nextWaypoint.z || !segmentFree(start, nextWaypoint, roomObstacles));
  if (limited.x !== position.x || limited.z !== position.z || (blockedAhead && !stoppedByRoute)) {
    const progressing = limited.x !== start.x || limited.z !== start.z;
    route.waitCode ??= 'crowd_detour';
    route.waitReason ??= 'Déplacement limité par le corps d’un autre PNJ';
    // A stop at contact is insufficient: keep a real path around the other bodies.
    const base = route.crowd && (route.crowd.graph === route.graph || route.crowd.planning) ? route.crowd.base
      : route.graph ?? getNavigationGraph(getSimProfile(agentId), undefined);
    const obstacles = fullTransitRooms.length ? roomPolygons : getSimObstacles(agentId, start);
    const signature = JSON.stringify(obstacles);
    if (route.crowd?.graph && route.crowd.base === base && route.crowd.signature !== signature) {
      const remaining = [start, ...route.path.slice(route.index)];
      const barriers = [...base.obstacles, ...obstacles.map(polygon => [polygon])];
      if (remaining.every((point, i) => !i || segmentFree(remaining[i - 1], point, barriers))) {
        route.crowd.signature = signature;
        if (NAV_TRACE_ENABLED) devLog({ tag: agentId, category: 'nav', action: 'nav_detour_reused', data: { graphId: route.crowd.preparation?.id, cause: 'remaining-segments-free' } });
      }
    }
    if (obstacles.length && (route.crowd?.planning || route.crowd?.preparing || route.crowd?.base !== base || route.crowd.signature !== signature || !progressing && !route.crowd.graph)) {
      // Finish the current crowd snapshot instead of restarting for every actor.
      let crowd = route.crowd;
      if (!crowd || crowd.base !== base || !crowd.planning && !crowd.preparing && crowd.signature !== signature) {
        crowd?.preparation?.cancel();
        const preparation = prepareNavigationGraph({ obstacles: [...base.obstacles, ...obstacles.map(polygon => [polygon])], surfaces: walkableSurfaces });
        if (NAV_TRACE_ENABLED) devLog({ tag: agentId, category: 'nav', action: 'nav_detour_geometry', data: { epoch: preparation.epoch, graphId: preparation.id, cause: !crowd ? 'blocked-segment' : 'remaining-segment-obstructed', baseId: base.id } });
        crowd = { base, graph: null, preparation, preparing: true, signature,
          resume: crowd?.resume ?? { start: { ...start }, next: route.path[route.index] ?? target } };
        route.crowd = crowd;
      }
      // Never wait for optional actor avoidance; keep room admission mandatory.
      if (crowd.preparation?.pending && !fullTransitRooms.length) { route.waitCode = undefined; route.waitReason = undefined; return position; }
      if (crowd.preparation?.pending && progressing) { route.waitCode = undefined; route.waitReason = undefined; return limited; }
      const graph = crowd.planning ??= crowd.preparation!.read();
      crowd.preparing = false;
      const goal = route.target ?? target;
      const path = graph.canReach(start, start) && graph.canReach(goal, goal) ? findPath(graph, start, goal) : null;
      crowd.planning = undefined;
      crowd.graph = path ? graph : null;
      if (path) {
        route.path = path; route.index = 0; route.graph = graph; route.target = { ...goal };
        navigationDebug.set(agentId, { path: [start, ...path], target: goal });
        // Keep the safe step already checked above; follow the new corridor next frame.
        if (progressing) { route.waitCode = undefined; route.waitReason = undefined; return limited; }
        route.waitCode = 'crowd_detour';
        route.waitReason = fullTransitRooms.length ? 'Contournement d’une pièce complète calculé' : 'Contournement d’un autre PNJ calculé';
        return start;
      }
    }
    // Actor footprints are advisory: an unavailable detour must never stop a
    // step already validated against walls, furniture and doors.
    if (!fullTransitRooms.length) { route.waitCode = undefined; route.waitReason = undefined; return position; }
  }
  return limited;
}

export function setRouteEvents(route: RouteState, events: readonly RouteEvent[]): void {
  route.eventRunner = events.length ? createRouteEventRunner(events) : undefined;
  route.totalDistance = undefined;
}

const routeScopes = new WeakMap<RouteState, RoutingScope>();
export function followRoute(...args: Parameters<typeof advanceWithNavigation>): Point {
  const route = args[0];
  let scope = routeScopes.get(route);
  if (!scope) { scope = new RoutingScope(); routeScopes.set(route, scope); }
  try {
    const next = scope.run(() => advanceWithNavigation(...args));
    if (route.eventRunner && route.path.length > 0) {
      let remaining = 0;
      let cursor = next;
      for (let i = route.index; i < route.path.length; i++) {
        remaining += distance(cursor, route.path[i]);
        cursor = route.path[i];
      }
      if (route.totalDistance === undefined || remaining > route.totalDistance) route.totalDistance = remaining;
      route.eventRunner.evaluate(next, remaining, route.totalDistance);
    }
    return next;
  }
  catch (error) {
    if (!(error instanceof RoutingPending)) throw error;
    route.waitCode = 'planning';
    route.waitReason = 'Calcul de navigation en cours';
    return args[2];
  }
}

/** Geometry revisions elsewhere must not stop a route whose remaining segments are still safe. */
function retainValidRoute(route: RouteState, graph: NavigationGraph, start: Point, target: Point): void {
  if (route.graph === graph || route.error || route.target?.x !== target.x || route.target?.z !== target.z || route.index >= route.path.length) return;
  const remaining = [start, ...route.path.slice(route.index)];
  if (remaining.every((point, index) => index === 0 || segmentFree(remaining[index - 1], point, graph.obstacles))) {
    route.graph = graph;
  }
}

function advanceRoute(route: RouteState, agentId: string, start: Point, target: Point, travel: number, steer?: (direction: Point, remaining: number) => Point, owner?: string, interaction = false, protectedDoor?: DoorKey): Point {
  const profile = getSimProfile(agentId);
  route.protectedDoor = protectedDoor;
  if (protectedDoor) route.doors.add(doorOpeningKey(protectedDoor));
  if (distance(start, target) === 0) return target;
  const continuing = !route.error && route.index < route.path.length && route.destination?.x === target.x && route.destination?.z === target.z;
  route.destination = { ...target };
  const base = getNavigationGraph(profile, undefined, continuing);
  let graph = route.crowd?.base === base && route.crowd.graph?.canReach(start, target) ? route.crowd.graph : base;
  const contained = (id: string, p: Point) => getCachedOwnedFurniture(profile, id).some(polygon => pointInRing(p, polygon));
  const localMove = (goal: Point, id: string): Point => {
    const baseLocal = getNavigationGraph(profile, id, continuing);
    const localGraph = route.crowd?.base === baseLocal && route.crowd.graph?.canReach(start, goal) ? route.crowd.graph : baseLocal;
    retainValidRoute(route, localGraph, start, goal);
    if (route.graph !== localGraph || route.target?.x !== goal.x || route.target?.z !== goal.z) {
      const path = findPath(localGraph, start, goal);
      if (!path) {
        route.error = `Transition d'interaction bloquée (${id})`;
        navigationDebug.set(agentId, { path: [], target: goal, error: route.error });
        return start;
      }
      route.path = path; route.index = 0; route.target = { ...goal }; route.graph = localGraph;
      navigationDebug.set(agentId, { path: [start, ...path], target: goal });
    }
    route.error = null;
    while (route.index < route.path.length && distance(start, route.path[route.index]) === 0) route.index++;
    const next = route.path[route.index];
    if (!next) return goal;
    const length = distance(start, next);
    const step = Math.min(travel, length);
    const proposed = step === length ? { ...next } : { x: start.x + (next.x - start.x) * step / length, z: start.z + (next.z - start.z) * step / length };
    return passDoors(route, agentId, profile, start, proposed);
  };
  const approachFor = (id: string, goal: Point, exiting: boolean) => getObjectApproach(id, goal, agentId, start, exiting, undefined);
  // A previous interaction may leave us inside a different object's clearance.
  // Keep an ongoing local entry from its explicit approach; otherwise detect the actual owner.
  if (route.owner && !contained(route.owner, start) && !(interaction && owner === route.owner && continuing)) route.owner = undefined;
  if (!route.owner && owner && contained(owner, start)) route.owner = owner;
  if (!route.owner && insideObstacle(start, base.obstacles)) {
    route.owner = getContainingObjectOwner(agentId, start);
  }
  if (route.owner && contained(route.owner, start) && !(interaction && owner === route.owner)) {
    if (route.exit?.owner !== route.owner || route.exit.graph !== base) {
      const point = approachFor(route.owner, target, true);
      route.exit = point ? { owner: route.owner, graph: base, point } : undefined;
    }
    const exit = route.exit?.point;
    if (!exit) { route.error = `Aucune sortie praticable de ${route.owner}`; navigationDebug.set(agentId, { path: [], target, error: route.error }); return start; }
    return localMove(exit, route.owner);
  }
  if (interaction && owner && contained(owner, target)) {
    if (route.owner === owner) return localMove(target, owner);
    if (!route.approach || route.interactionTarget?.x !== target.x || route.interactionTarget?.z !== target.z) {
      route.approach = approachFor(owner, target, false) ?? undefined;
      route.interactionTarget = { ...target };
    }
    if (!route.approach) { route.error = `Aucune approche praticable de ${owner}`; navigationDebug.set(agentId, { path: [], target, error: route.error }); return start; }
    if (distance(start, route.approach) < 1e-6) {
      route.owner = owner;
      return localMove(target, owner);
    }
    target = route.approach;
  }
  retainValidRoute(route, graph, start, target);
  if (!route.target || route.target.x !== target.x || route.target.z !== target.z || route.graph !== graph) {
    if (!planRoute(route, agentId, start, target)) return start;
    graph = route.graph!;
  }
  if (route.error) return start;
  while (route.index < route.path.length && distance(start, route.path[route.index]) === 0) route.index++;
  let next = route.path[route.index];
  if (!next) { resetRoute(route, agentId, protectedDoor); return target; }
  // A displaced agent must regain a valid route before continuing toward an old vertex.
  if (!segmentFree(start, next, graph.obstacles)) {
    if (!planRoute(route, agentId, start, target)) return start;
    graph = route.graph!;
    while (route.index < route.path.length && distance(start, route.path[route.index]) === 0) route.index++;
    next = route.path[route.index];
    if (!next || !segmentFree(start, next, graph.obstacles)) {
      route.error = 'Le chemin calculé contient un segment impraticable';
      navigationDebug.set(agentId, { path: [start, ...route.path], target, error: route.error });
      return start;
    }
  }
  const remaining = distance(start, next);
  const direction = { x: (next.x - start.x) / remaining, z: (next.z - start.z) / remaining };
  const step = Math.min(travel, remaining);
  // Finish the waypoint on the last step. A lateral offset here would miss it
  // indefinitely, making the actor circle and preventing the next instruction.
  // Crowd paths already avoid actor footprints. Steering away from their tangent
  // vertices can keep an actor circling instead of ever reaching the waypoint.
  const steered = step === remaining || graph === route.crowd?.graph ? direction : steer?.(direction, remaining) ?? direction;
  let proposed = { x: start.x + steered.x * step, z: start.z + steered.z * step };
  let straight = steered.x === direction.x && steered.z === direction.z;
  // Steering may enter free space that cannot see the next corner. Preserve visibility
  // so avoiding a neighbour cannot strand the actor behind that corner.
  if (!segmentFree(start, proposed, graph.obstacles) || !segmentFree(proposed, next, graph.obstacles)) {
    proposed = { x: start.x + direction.x * step, z: start.z + direction.z * step };
    straight = true;
  }
  if (step === remaining && straight) proposed = { ...next };
  if (!segmentFree(start, proposed, graph.obstacles)) { route.waitCode = 'step_rejected'; route.waitReason = 'Pas refusé par la géométrie de navigation'; return start; }
  return passDoors(route, agentId, profile, start, proposed);
}

/** Computed only when reporting a stop, never on every walking frame. */
export function describeNavigationBlock(agentId: string, start: Point, target: Point, route: RouteState, actorBlockers?: ActorBlockers): string {
  const profile = getSimProfile(agentId);
  const at = (point: Point) => `(${point.x.toFixed(1)}, ${point.z.toFixed(1)})`;
  const details = [`position ${at(start)} → cible ${at(target)}`, `marge aux murs ${wallClearance(profile)} cm`, `rayon de navigation ${NAVIGATION_RADIUS_CM} cm`];
  if (route.owner) details.push(`sortie de ${route.owner}`);
  const next = route.path[route.index];
  if (next) details.push(`prochain point ${at(next)}`);
  const doors = new Set([...route.doors, ...(route.protectedDoor ? [route.protectedDoor] : [])]);
  if (doors.has('glassRight') || doors.has('glassLeft')) { doors.add('glassRight'); doors.add('glassLeft'); }
  if (doors.size) details.push(`portes : ${[...doors].map(key => `${key} (angle ${doorCollisionState[key].angle.toFixed(2)} rad, ouverture autorisée ${computeDoorAllowedAngle(DOOR_CONFIGS[key]).toFixed(2)} rad)`).join(', ')}`);
  for (const [label, point] of [['départ', start], ['cible', target]] as const) {
    const walls = architectureObstacles.filter(o => o.yMin < profile.height && o.yMax > 0 && pointInRing(point, inflate(o.polygon, wallClearance(profile))));
    const furniture = [...furnitureObstacles.values()].filter(o => o.yMin < profile.height && o.yMax > 0 && pointInRing(point, furnitureFootprint(o, profile)));
    const obstacles = [...walls, ...furniture].map(o => o.owner ?? o.id);
    if (obstacles.length) details.push(`${label} dans : ${[...new Set(obstacles)].join(', ')}`);
  }
  beginActorBlockCheck(agentId);
  isSimDestinationFree(agentId, start);
  isSimDestinationFree(agentId, target);
  const actors = new Set([...(actorBlockers?.keys() ?? []), ...(route.failure?.actorBlockers.keys() ?? []), ...endActorBlockCheck(agentId).keys()]);
  if (actors.size) details.push(`PNJ en collision au départ / à la cible ou ayant refusé une approche : ${[...actors].join(', ')}`);
  return details.join(' ; ');
}

/** Pick free destinations by area, rather than sampling arbitrary room rectangles. */
export function randomReachableTarget(agentId: string, start: Point): Point | null {
  const graph = getNavigationGraph(getSimProfile(agentId));
  const rings = walkableSurfaces.flat();
  const xs = rings.flat().map(p => p.x), zs = rings.flat().map(p => p.z);
  const xMin = Math.min(...xs), xMax = Math.max(...xs), zMin = Math.min(...zs), zMax = Math.max(...zs);
  const candidate = routingValue('random-navigation-target', () => ({ x: xMin + Math.random() * (xMax - xMin), z: zMin + Math.random() * (zMax - zMin) }));
  return inSurface(candidate) && graph.canReach(start, candidate) ? candidate : null;
}
