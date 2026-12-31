import { movingFurniture } from '../../furniturePositions';
import { architectureObstacles, walkableSurfaces, studioRobotObstacle } from './architecture';
import {
  furnitureObstacles, getObstacleRevision, furnitureClearance, wallClearance,
  furnitureFootprint, getSimProfile, hasSimProfile, isSolidObstacle,
  navigationDebug, agentProfileLifecycle, NAVIGATION_RADIUS_CM, type SimProfile,
} from './obstacles';
import { inflate, rectangle, pointInRing, insideObstacle, segmentFree, distance, CLEARANCE_ERROR, type Point, type Polygon } from './geometry';
import { DOOR_CONFIGS, computeDoorAllowedAngle, doorCollisionState, glassShutterState, glassDoorState, getDoorLimitDiagnostics, doorPolygon } from '../../doorObstacles';
import { releaseSimDoors, doorOpeningKey, getAgentDoorProtection, protectDoor, getDoorRequestDiagnostics, type DoorKey, type DoorProtection } from './doorRequests';
import { limitSimMovement, isSimDestinationFree, getSimObstacles, actorRadius, beginActorBlockCheck, endActorBlockCheck, actorBlocksUnchanged, getActorNavigationDiagnostics, clearPassingSides, type ActorBlockers } from './avoidance';
import type { GraphDefinition, ApproachRegion } from './queries';
import { RoutingScope, RoutingPending, routingValue, getRoutingScope } from './routingScope';
import { findPath, prepareNavigationGraph, readObjectApproach, getNavigationJobDiagnostics, type NavigationGraph } from './pathfindingClient';
import { ReservationHandler, isInRoom, LIMITED_ROOMS, ROOM_CAPACITIES, ROOM_FOOTPRINTS } from '../reservations/reservationHandler';
import { devLog, NAV_TRACE_ENABLED } from '@/devLog';
import { SIM_PROFILES, SIMS_LABELS, type SimId } from '../autonomy/simInfo';
import { doorKeys, portalPassing, clearSimsPassing, doorFootprint, doorSwingRadius, releaseClearedDoors, passDoors } from './portals';
import { getInteractionOwner, precomputedRoomPolygons, getCachedLiveFurniture, getCachedOwnedFurniture, getStaticBarriersExcluding } from './roomObstacles';
import { createRouteEventRunner, type RouteEvent } from './routeEvents';

export { architectureObstacles, doorKeys, clearSimsPassing, getInteractionOwner };

export class NavigationBlockedError extends Error {
  actorBlockers: ActorBlockers = new Map();
  constructor(message: string, readonly target: Point) { super(message); this.name = 'NavigationBlockedError'; }
}

/** Recover the furniture to exit when a scenario starts from a seated character. */
export function getContainingObjectOwner(agentId: string, position: Point): string | undefined {
  const profile = getSimProfile(agentId);
  for (const obstacle of furnitureObstacles.values()) {
    if (isSolidObstacle(obstacle) && obstacle.yMin < profile.height && obstacle.yMax > 0 && pointInRing(position, furnitureFootprint(obstacle, profile))) {
      return obstacle.owner ? getInteractionOwner(obstacle.owner) : undefined;
    }
  }
  return undefined;
}

const caches = new WeakMap<SimProfile, { revision: number; portalState: string; signature: string; preparation: ReturnType<typeof prepareNavigationGraph>; previous?: ReturnType<typeof prepareNavigationGraph>; graph?: NavigationGraph }>();
const releaseProfile = (profile: SimProfile) => {
  const entry = caches.get(profile);
  if (entry) { entry.preparation.cancel(); entry.previous?.cancel(); }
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
  const graph = getNavigationGraph(getSimProfile(agentId));
  const goal = preferred ?? desired;
  if (start && departureOwner && insideObstacle(start, graph.obstacles)) {
    start = getObjectApproach(departureOwner, goal, agentId, start, true, undefined) ?? start;
  }
  const candidates = [desired, ...graph.vertices].filter(p => inSurface(p) && !insideObstacle(p, graph.obstacles) && distance(p, door.pivot) >= door.length + clearance
    && (p.x - door.pivot.x) * door.openNormal.x + (p.z - door.pivot.z) * door.openNormal.z > 0);
  candidates.sort((a, b) => distance(a, goal) - distance(b, goal));
  if (!preferred && !insideObstacle(desired, graph.obstacles)) candidates.unshift(desired);
  const candidate = start ? graph.findReachable(start, candidates) : candidates[0];
  if (!candidate) throw new NavigationBlockedError(`No safe approach for door ${key}`, goal);
  return candidate;
}

/**
 * Sims 4 portal rule: only physically impassable barriers (lowered roller
 * shutter or doors pinned shut by furniture) are baked into the static NavMesh.
 * Openable doors are passable portals that animate open on traversal.
 */
export function getStaticDoorObstacles(profile: SimProfile) {
  const shutterBlocked = glassShutterState.clearHeight < profile.height;
  const blockedDoors: DoorKey[] = [];
  for (const doorKey of doorKeys) {
    const door = DOOR_CONFIGS[doorKey];
    if (door.yMin >= profile.height || door.yMax <= 0) continue;
    const limits = getDoorLimitDiagnostics(doorKey);
    if (!limits.contacts.some(contact => contact.obstacle)) continue;
    const openingGap = door.length * (1 - Math.cos(Math.min(limits.angle, Math.PI / 2)));
    if (openingGap < 2 * actorRadius(profile)) blockedDoors.push(doorKey);
  }
  const obstacles: { key: DoorKey; angle: number; polygon: Polygon; radius: number }[] = [];
  if (shutterBlocked) {
    for (const key of ['glassLeft', 'glassRight'] as const) {
      obstacles.push({ key, angle: 0, polygon: doorPolygon(key, 0), radius: furnitureClearance(profile) });
    }
  }
  // Inflate beyond the runtime door footprint so worker vertex snapping cannot graze a blocked leaf,
  // using the core routing radius so a blocked leaf never swallows the adjacent open double-door leaf.
  for (const doorKey of blockedDoors) {
    if (!shutterBlocked || (doorKey !== 'glassLeft' && doorKey !== 'glassRight')) {
      obstacles.push({ key: doorKey, angle: 0, polygon: doorPolygon(doorKey, 0), radius: actorRadius(profile) + CLEARANCE_ERROR });
    }
  }
  return { shutterBlocked, blockedDoors, obstacles };
}

/** Single canonical static NavMesh per actor profile: walls + solid furniture + impassable portals. */
function getNavigationPreparation(profile: SimProfile) {
  const revision = getObstacleRevision();
  const staticDoors = getStaticDoorObstacles(profile);
  const { shutterBlocked, blockedDoors } = staticDoors;
  const portalState = `${shutterBlocked}:${blockedDoors.join(',')}:${architectureObstacles.length}`;
  const old = caches.get(profile);
  if (old && old.portalState === portalState && (movingFurniture.size || old.revision === revision)) return old;
  const walls = architectureObstacles.filter(o => o.yMin < profile.height && o.yMax > 0);
  const furniture = [...furnitureObstacles.values()].filter(o => isSolidObstacle(o) && o.yMin < profile.height && o.yMax > 0);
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
    epoch: preparation.epoch, graphId: preparation.id, revision, cause: !old ? 'initial' : old.portalState !== portalState ? 'portals' : 'obstacles', shutterBlocked,
    movingFurniture: [...movingFurniture], definition, sources: [...walls, ...furniture],
  } });
  const entry = { revision, portalState, signature, preparation, previous, graph: old?.graph };
  caches.set(profile, entry);
  return entry;
}

export function getNavigationGraph(profile: SimProfile, continuingRoute = false): NavigationGraph {
  const scope = getRoutingScope();
  // One asynchronous operation must finish against one immutable snapshot.
  const entry = scope ? scope.value(`graph:${profile.radius}:${profile.height}:${profile.excludeStudio}`, () => {
    const entry = getNavigationPreparation(profile);
    return { entry, release: entry.preparation.retain() };
  }, snapshot => snapshot.release()).entry : getNavigationPreparation(profile);
  return readPreparedGraph(entry, continuingRoute);
}

function readPreparedGraph(entry: ReturnType<typeof getNavigationPreparation>, continuingRoute: boolean): NavigationGraph {
  if (entry.preparation.pending && continuingRoute && entry.graph) return entry.graph;
  const graph = entry.preparation.read();
  entry.previous?.cancel(); entry.previous = undefined;
  return entry.graph = graph;
}

function getContainingOwners(profile: SimProfile, point: Point, owner: string): Set<string> {
  const owners = new Set([...furnitureObstacles.values()]
    .filter(o => isSolidObstacle(o) && o.owner && o.yMin < profile.height && o.yMax > 0 && pointInRing(point, furnitureFootprint(o, profile)))
    .map(o => getInteractionOwner(o.owner!)));
  owners.add(owner);
  return owners;
}

/** Select the best external approach slot on the single static NavMesh. */
export function getObjectApproach(owner: string, goal: Point, agentId: string, start?: Point, exiting = false, departureOwner?: string, flexible = false, region?: ApproachRegion, avoid?: Point): Point | null {
  owner = getInteractionOwner(owner);
  const profile = getSimProfile(agentId);
  let graph = getNavigationGraph(profile);
  if (start && !graph.canReach(start, start)) graph = readPreparedGraph(getNavigationPreparation(profile), false);
  if (start && departureOwner && !exiting && insideObstacle(start, graph.obstacles)) {
    const destination = getObjectApproach(owner, goal, agentId, undefined, false, undefined, flexible, region);
    if (!destination) return null;
    start = getObjectApproach(departureOwner, destination, agentId, start, true) ?? start;
  }
  const owned = [...furnitureObstacles.values()].filter(o => isSolidObstacle(o) && o.owner === owner && o.yMin < profile.height && o.yMax > 0);
  const needsExit = exiting || !!start && owned.some(o => pointInRing(start!, furnitureFootprint(o, profile)));
  const containingOwners = needsExit && start ? getContainingOwners(profile, start, owner) : new Set([owner]);
  const escape = needsExit ? getStaticBarriersExcluding(profile, containingOwners) : graph.obstacles;
  const candidates = readObjectApproach(graph, {
    owner,
    goal: { x: goal.x, z: goal.z }, start: start ? { x: start.x, z: start.z } : undefined,
    owned: owned.map(o => ({ polygon: o.polygon, radius: furnitureClearance(profile) })),
    surfaces: walkableSurfaces, actors: getSimObstacles(agentId), exiting, flexible, region, escape,
  });
  const alternative = avoid && flexible && candidates.find(p => distance(p, avoid) >= profile.radius && isSimDestinationFree(agentId, p));
  const free = alternative || candidates.find(p => isSimDestinationFree(agentId, p)) || candidates[0];
  if (NAV_TRACE_ENABLED) devLog({ tag: agentId, category: 'nav', action: 'nav_approach_selected', data: { owner, goal, start, exiting, flexible, region, epoch: graph.epoch, graphId: graph.id, candidates, selected: free ?? null, containingOwners } });
  return free ?? null;
}

export type RouteWaitCode =
  | 'planning'
  | 'yielding'
  | 'room_full'
  | 'posture_blocked'
  | 'step_rejected'
  | 'geometry_blocked';

export interface RouteState {
  path: Point[];
  index: number;
  target: Point | null;
  destination?: Point;
  graph: NavigationGraph | null;
  roomDetour?: { base: NavigationGraph; graph: NavigationGraph | null; planning?: NavigationGraph; preparation?: ReturnType<typeof prepareNavigationGraph>; preparing?: boolean; signature: string; resume: { start: Point; next: Point } };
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
    devLog({ tag: 'navigation', category: 'nav', action: 'nav_world', data: {
      revision: getObstacleRevision(), navigationRadius: NAVIGATION_RADIUS_CM, actors: getActorNavigationDiagnostics(), furniture: [...furnitureObstacles.values()], movingFurniture: [...movingFurniture],
      doors: doorKeys.map(key => ({ key, actualAngle: doorCollisionState[key].angle, allowedAngle: computeDoorAllowedAngle(DOOR_CONFIGS[key]), limits: getDoorLimitDiagnostics(key), config: DOOR_CONFIGS[key] })),
      glassDoor: glassDoorState,
      doorRequests: getDoorRequestDiagnostics(), shutter: glassShutterState,
      slots: ReservationHandler.getReservations(), rooms: LIMITED_ROOMS.map(room => ({ room, capacity: ROOM_CAPACITIES[room], occupants: [...ReservationHandler.getRoomOccupants(room)] })),
      jobs: getNavigationJobDiagnostics(),
    } });
  }
  return {
    navigationRadius: NAVIGATION_RADIUS_CM,
    wallClearance: profile && wallClearance(profile),
    actorRadius: profile && actorRadius(profile),
    path: route.path, index: route.index, next, limited, blockers, target: route.target, destination: route.destination,
    epoch: route.graph?.epoch, graphId: route.graph?.id, owner: route.owner, approach: route.approach, exit: route.exit && { ...route.exit, graph: route.exit.graph.id },
    doors: [...route.doors], protectedDoor: route.protectedDoor, waitReason: route.waitReason, error: route.error,
    glassDoor: {
      ...glassDoorState,
      leaves: (['glassRight', 'glassLeft'] as const).map(key => ({
        key, actualAngle: doorCollisionState[key].angle,
        limits: getDoorLimitDiagnostics(key),
      })),
      shutter: glassShutterState, requests: getDoorRequestDiagnostics(),
    },
    failure: route.failure && { ...route.failure, graph: route.failure.graph.id },
    roomDetour: route.roomDetour && {
      baseId: route.roomDetour.base.id, graphId: route.roomDetour.graph?.id, planningId: route.roomDetour.planning?.id,
      preparationId: route.roomDetour.preparation?.id, preparing: route.roomDetour.preparing, resume: route.roomDetour.resume, signature: route.roomDetour.signature,
    },
  };
}

function clearRoomDetour(route: RouteState): void {
  route.roomDetour?.preparation?.cancel();
  route.roomDetour = undefined;
}

export const createRouteState = (): RouteState => ({ path: [], index: 0, target: null, graph: null, error: null, doors: new Set() });

/** Local posture transition check using synchronous barriers (no cloned NavMesh). */
export function isPostureTransitionFree(agentId: string, start: Point, target: Point, owner: string): boolean {
  const profile = getSimProfile(agentId);
  const barriers = getStaticBarriersExcluding(profile, owner);
  if (glassShutterState.clearHeight < profile.height) {
    return segmentFree(start, target, [...barriers, ...doorFootprint(profile, 'glassLeft'), ...doorFootprint(profile, 'glassRight')]);
  }
  return segmentFree(start, target, barriers);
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
  route.approach = undefined; route.interactionTarget = undefined;
  route.exit = undefined;
  route.failure = undefined;
  clearRoomDetour(route);
  route.waitCode = undefined;
  route.waitReason = undefined;
  route.protectedDoor = keepProtectedDoor;
  route.eventRunner = undefined;
  route.totalDistance = undefined;
  if (keepProtectedDoor) route.doors.add(doorOpeningKey(keepProtectedDoor));
  navigationDebug.delete(agentId);
}

export function planRoute(route: RouteState, agentId: string, start: Point, target: Point): boolean {
  const base = getNavigationGraph(getSimProfile(agentId));
  let graph = route.roomDetour?.base === base && route.roomDetour.graph?.canReach(start, target) ? route.roomDetour.graph : base;
  if (!inSurface(start) || !inSurface(target)) {
    route.error = 'Destination ou départ hors du sol praticable';
  } else {
    let path = findPath(graph, start, target);
    if (!path && graph !== base) {
      clearRoomDetour(route);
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

/** Straight collision-checked step under manual control, opening portals smoothly on approach. */
export function moveManualStep(route: RouteState, agentId: string, requester: string, start: Point & { y: number }, goal: Point): Point {
  const profile = getSimProfile(agentId);
  const travel = distance(start, goal);
  if (!travel) {
    route.path = [];
    releaseClearedDoors(route, requester, profile, start);
    route.waitCode = undefined;
    route.waitReason = undefined;
    return start;
  }
  const lookAhead = Math.max(travel, 2 * Math.max(...doorKeys.map(key => doorSwingRadius(key, profile.radius))));
  const direction = { x: (goal.x - start.x) / travel, z: (goal.z - start.z) / travel };
  const ahead = { x: start.x + direction.x * lookAhead, z: start.z + direction.z * lookAhead };
  route.path = [ahead];
  route.waitCode = undefined;
  route.waitReason = undefined;
  const graph = getNavigationGraph(profile);
  const proposed = segmentFree(start, goal, graph.obstacles) ? limitSimMovement(agentId, start, goal) : start;
  return passDoors(route, requester, profile, start, proposed, start.y);
}

/** Static NavMesh + local steering/passing + room admission; no worker NavMesh rebuilds for moving NPCs. */
function advanceWithNavigation(route: RouteState, agentId: string, start: Point, target: Point, travel: number, steer?: (direction: Point, remaining: number) => Point, owner?: string, interaction = false, protectedDoor?: DoorKey): Point {
  route.waitCode = undefined;
  route.waitReason = undefined;
  owner = owner ? getInteractionOwner(owner) : undefined;
  const profile = getSimProfile(agentId);
  if (Object.prototype.hasOwnProperty.call(SIM_PROFILES, agentId) && !route.error && travel > 0) {
    const toward = route.path[route.index] ?? target;
    const yieldStep = portalPassing.step({ id: agentId, from: start, toward, radius: actorRadius(profile) }, point => {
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
  const detour = route.roomDetour;
  const segments = [[start, route.path[route.index] ?? target], ...(detour ? [[detour.resume.start, detour.resume.next]] : [])];
  const fullTransitRooms = LIMITED_ROOMS.filter(room => !isInRoom(room, start) && !isInRoom(room, target)
    && !(room === 'corridor' && isInRoom('bathroom', start))
    && !ReservationHandler.hasRoomCapacity(room, agentId) && segments.some(([a, b]) => !segmentFree(a, b, [[ROOM_FOOTPRINTS[room]]])));
  const roomPolygons = fullTransitRooms.flatMap(room => precomputedRoomPolygons[room].polygons);
  const roomObstacles = fullTransitRooms.flatMap(room => precomputedRoomPolygons[room].obstacles);
  if (detour?.graph || detour?.planning || detour?.preparing) {
    if (segmentFree(detour.resume.start, detour.resume.next, roomObstacles)) {
      clearRoomDetour(route);
      route.graph = null;
    }
  }
  const failed = route.failure;
  if (failed) {
    if (failed.graph === getNavigationGraph(profile)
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
    releaseSimDoors(agentId);
    route.doors.clear();
    route.failure = { graph: readPreparedGraph(getNavigationPreparation(profile), false), start: { ...start }, target: { ...target }, owner, interaction, protectedDoor, doorProtection, actorBlockers };
  }
  const liveFurniture = getCachedLiveFurniture(profile, route.owner ? getContainingOwners(profile, start, route.owner) : undefined);
  if (!segmentFree(start, position, liveFurniture)
    || (glassShutterState.clearHeight < profile.height && (['glassLeft', 'glassRight'] as const).some(key => !segmentFree(start, position, doorFootprint(profile, key))))) {
    route.waitCode = 'geometry_blocked';
    route.waitReason = 'Trajet coupé par la géométrie actuelle';
    return start;
  }
  for (const room of LIMITED_ROOMS) {
    if (room === 'corridor' && isInRoom('bathroom', start) && !isInRoom('corridor', target)) continue;
    if (!isInRoom(room, start) && isInRoom(room, position) && !ReservationHandler.hasRoomCapacity(room, agentId)) {
      route.waitCode = 'room_full';
      route.waitReason = `${{ living: 'Séjour complet', bathroom: 'Salle de bains complète', corridor: 'Couloir complet' }[room]} (${ROOM_CAPACITIES[room]} ${room === 'living' ? 'PNJ' : 'personnages'})`;
      if (isInRoom(room, target) || !fullTransitRooms.includes(room)) return start;
      position = start;
    }
  }
  // Plan a detour around a full limited-capacity transit room (never for moving actors).
  if (fullTransitRooms.length) {
    const base = route.roomDetour && (route.roomDetour.graph === route.graph || route.roomDetour.planning) ? route.roomDetour.base
      : route.graph ?? getNavigationGraph(profile);
    const signature = JSON.stringify(roomPolygons);
    let roomDetour = route.roomDetour;
    if (!roomDetour || roomDetour.base !== base || !roomDetour.planning && !roomDetour.preparing && roomDetour.signature !== signature) {
      roomDetour?.preparation?.cancel();
      const preparation = prepareNavigationGraph({ obstacles: [...base.obstacles, ...roomPolygons.map(polygon => [polygon])], surfaces: walkableSurfaces });
      roomDetour = { base, graph: null, preparation, preparing: true, signature,
        resume: roomDetour?.resume ?? { start: { ...start }, next: route.path[route.index] ?? target } };
      route.roomDetour = roomDetour;
    }
    if (roomDetour.preparation?.pending) return start;
    const graph = roomDetour.planning ??= roomDetour.preparation!.read();
    roomDetour.preparing = false;
    const goal = route.target ?? target;
    const path = graph.canReach(start, start) && graph.canReach(goal, goal) ? findPath(graph, start, goal) : null;
    roomDetour.planning = undefined;
    roomDetour.graph = path ? graph : null;
    if (path) {
      route.path = path; route.index = 0; route.graph = graph; route.target = { ...goal };
      navigationDebug.set(agentId, { path: [start, ...path], target: goal });
      while (route.index < route.path.length && distance(start, route.path[route.index]) === 0) route.index++;
      const first = route.path[route.index];
      if (first && segmentFree(start, first, [...graph.obstacles, ...roomObstacles])) {
        const len = distance(start, first), step = Math.min(travel, len);
        const proposed = step === len ? { ...first } : { x: start.x + (first.x - start.x) * step / len, z: start.z + (first.z - start.z) * step / len };
        route.waitCode = undefined;
        route.waitReason = undefined;
        return passDoors(route, agentId, profile, start, proposed);
      }
      route.waitCode = 'room_full';
      route.waitReason = 'Contournement d’une pièce complète calculé';
      return start;
    }
  }
  return position;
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
  const base = getNavigationGraph(profile, continuing);
  let graph = route.roomDetour?.base === base && route.roomDetour.graph?.canReach(start, target) ? route.roomDetour.graph : base;
  const contained = (id: string, p: Point) => getCachedOwnedFurniture(profile, id).some(polygon => pointInRing(p, polygon));
  /** Sims 4 posture transition: direct kinematic move between external approach slot and seat/anchor without cloning the NavMesh. */
  const localMove = (goal: Point, id: string): Point => {
    const barriers = getStaticBarriersExcluding(profile, getContainingOwners(profile, start, id));
    if (!segmentFree(start, goal, barriers)) {
      route.error = `Transition d'interaction bloquée (${id})`;
      navigationDebug.set(agentId, { path: [], target: goal, error: route.error });
      return start;
    }
    route.error = null;
    route.path = [goal];
    route.index = 0;
    route.target = { ...goal };
    navigationDebug.set(agentId, { path: [start, goal], target: goal });
    const length = distance(start, goal);
    if (length === 0) return goal;
    const step = Math.min(travel, length);
    const proposed = step === length ? { ...goal } : { x: start.x + (goal.x - start.x) * step / length, z: start.z + (goal.z - start.z) * step / length };
    return passDoors(route, agentId, profile, start, proposed);
  };
  const approachFor = (id: string, goal: Point, exiting: boolean) => getObjectApproach(id, goal, agentId, start, exiting, undefined);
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
  const steered = step === remaining ? direction : steer?.(direction, remaining) ?? direction;
  let proposed = { x: start.x + steered.x * step, z: start.z + steered.z * step };
  let straight = steered.x === direction.x && steered.z === direction.z;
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
  const details = [
    `position ${at(start)} → cible ${at(target)}`,
    `marge aux murs ${wallClearance(profile)} cm`,
    `marge meubles ${furnitureClearance(profile)} cm`,
    `rayon corps ${actorRadius(profile).toFixed(1)} cm`,
  ];
  if (route.owner) details.push(`sortie de ${route.owner}`);
  const next = route.path[route.index];
  if (next) details.push(`prochain point ${at(next)}`);
  const doors = new Set([...route.doors, ...(route.protectedDoor ? [route.protectedDoor] : [])]);
  if (doors.has('glassRight') || doors.has('glassLeft')) { doors.add('glassRight'); doors.add('glassLeft'); }
  if (doors.size) details.push(`portes : ${[...doors].map(key => `${key} (angle ${doorCollisionState[key].angle.toFixed(2)} rad, ouverture autorisée ${computeDoorAllowedAngle(DOOR_CONFIGS[key]).toFixed(2)} rad)`).join(', ')}`);
  for (const [label, point] of [['départ', start], ['cible', target]] as const) {
    const walls = architectureObstacles.filter(o => o.yMin < profile.height && o.yMax > 0 && pointInRing(point, inflate(o.polygon, wallClearance(profile))));
    const furniture = [...furnitureObstacles.values()].filter(o => isSolidObstacle(o) && o.yMin < profile.height && o.yMax > 0 && pointInRing(point, furnitureFootprint(o, profile)));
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
