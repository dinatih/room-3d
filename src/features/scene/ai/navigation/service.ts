import { positionState } from '../../positionState';
import { movingFurniture } from '../../furniturePositions';
import { architectureObstacles, walkableSurfaces, studioRobotObstacle } from './architecture';
import { furnitureObstacles, getObstacleRevision, furnitureClearance, wallClearance, furnitureFootprint, getAgentProfile, hasAgentProfile, navigationDebug, agentProfileLifecycle, NAVIGATION_RADIUS_CM, type AgentProfile } from './obstacles';
import { inflate, rectangle, pointInRing, insideObstacle, segmentFree, distance, BOOLEAN_PRECISION, CLEARANCE_ERROR, type Point, type Polygon } from './geometry';
import { DOOR_CONFIGS, computeDoorAllowedAngle, doorCollisionState, glassShutterState, glassDoorState, getDoorLimitDiagnostics, doorPolygon } from '../../doorObstacles';
import { requestDoor, releaseDoor, releaseAgentDoors, doorOpeningKey, getAgentDoorProtection, protectDoor, getDoorRequestDiagnostics, type DoorKey, type DoorProtection } from './doorRequests';
import { limitAgentMovement, isAgentDestinationFree, getAgentObstacles, beginActorBlockCheck, endActorBlockCheck, actorBlocksUnchanged, getActorNavigationDiagnostics, clearPassingSides, type ActorBlockers } from '../agent/agentAvoidance';
import { NAVIGATION_COMFORT_CM } from './comfort';
import type { GraphDefinition, ApproachRegion } from './queries';
import { NavigationScope, NavigationPending, navigationValue, getNavigationScope } from './navigationScope';
import { findPath, prepareNavigationGraph, readObjectApproach, getNavigationJobDiagnostics, type NavigationGraph } from './pathfindingClient';
import { OccupancyManager, isInRoom, LIMITED_ROOMS, ROOM_CAPACITIES, ROOM_FOOTPRINTS } from '../occupancyManager';
import { devLog, NAV_TRACE_ENABLED } from '@/devLog';
import { createSimsPassing } from './simsPassing';
import { SIM_PROFILES, SIMS_LABELS, type StudioSimId } from '../../character/simsProfiles';
import { KITCHEN_EAST_WALL, KITCHEN_WEST_WALL, ROOM_D } from '../../wallData';

export { architectureObstacles };
export const doorKeys = Object.keys(DOOR_CONFIGS) as DoorKey[];
const passing = createSimsPassing([
  ...(['bath', 'living', 'shower'] as const).map(key => {
    const door = DOOR_CONFIGS[key];
    return { label: key === 'living' ? 'dans le passage du séjour' : 'à la salle de bains',
      center: { x: door.pivot.x + door.closedDir.x * door.length / 2, z: door.pivot.z + door.closedDir.z * door.length / 2 },
      across: door.closedDir, width: door.length };
  }),
  { label: 'dans le passage de la cuisine', center: { x: (KITCHEN_EAST_WALL + KITCHEN_WEST_WALL) / 2,
    z: ROOM_D - (KITCHEN_EAST_WALL - KITCHEN_WEST_WALL) / 2 }, across: { x: 1, z: 0 }, width: KITCHEN_EAST_WALL - KITCHEN_WEST_WALL },
]);
export const clearSimsPassing = (agentId: string) => passing.forget(agentId);
export class NavigationBlockedError extends Error {
  actorBlockers: ActorBlockers = new Map();
  constructor(message: string, readonly target: Point) { super(message); this.name = 'NavigationBlockedError'; }
}
// Keep only the closed pose and the latest moving pose, never every angle
// visited during an animation. Equal agent profiles share these footprints.
const doorFootprints = new WeakMap<AgentProfile, Map<DoorKey, { closed: Polygon[][]; angle: number; actual: Polygon[][] }>>();
function doorFootprint(profile: AgentProfile, key: DoorKey, angle = 0): Polygon[][] {
  let footprints = doorFootprints.get(profile);
  if (!footprints) { footprints = new Map(); doorFootprints.set(profile, footprints); }
  let footprint = footprints.get(key);
  if (!footprint) {
    const closed = [[inflate(doorPolygon(key, 0), NAVIGATION_RADIUS_CM)]];
    footprint = { closed, angle: 0, actual: closed };
    footprints.set(key, footprint);
  }
  if (angle === 0) return footprint.closed;
  if (footprint.angle !== angle) {
    footprint.actual = [[inflate(doorPolygon(key, angle), NAVIGATION_RADIUS_CM)]];
    footprint.angle = angle;
  }
  return footprint.actual;
}
export const getInteractionOwner = (owner: string) => (owner === 'bed-west' || owner === 'bed-east') && positionState['bed-double']?.idx === 1 ? 'bed-double' : owner;
/** Prepare the local entry network while the actor is still walking to its approach. */
export function prepareInteractionNavigation(agentId: string, owner: string, goal: Point): void {
  const profile = getAgentProfile(agentId);
  owner = getInteractionOwner(owner);
  if ([...furnitureObstacles.values()].some(o => o.owner === owner && o.yMin < profile.height && o.yMax > 0
    && pointInRing(goal, furnitureFootprint(o, profile)))) getNavigationPreparation(profile, owner);
}
/** Recover the furniture to exit when a scenario starts from a seated character. */
export function getContainingObjectOwner(agentId: string, position: Point): string | undefined {
  const profile = getAgentProfile(agentId);
  for (const obstacle of furnitureObstacles.values()) {
    if (obstacle.yMin < profile.height && obstacle.yMax > 0 && pointInRing(position, furnitureFootprint(obstacle, profile))) {
      return obstacle.owner ? getInteractionOwner(obstacle.owner) : undefined;
    }
  }
  return undefined;
}
const caches = new WeakMap<AgentProfile, Map<string, { revision: number; portalState: string; signature: string; preparation: ReturnType<typeof prepareNavigationGraph>; previous?: ReturnType<typeof prepareNavigationGraph>; graph?: NavigationGraph }>>();
const releaseProfile = (profile: AgentProfile) => {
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
  const graph = getNavigationGraph(getAgentProfile(agentId), undefined);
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
const precomputedRoomPolygons = Object.fromEntries(LIMITED_ROOMS.map(room => {
  const polygon = ROOM_FOOTPRINTS[room];
  const polygons = [polygon, ...polygon.map((point, i) => inflate([point, polygon[(i + 1) % polygon.length]], BOOLEAN_PRECISION, BOOLEAN_PRECISION))];
  return [room, { polygons, obstacles: polygons.map(p => [p]) }];
})) as Record<typeof LIMITED_ROOMS[number], { polygons: Polygon[]; obstacles: Polygon[][] }>;

let cachedFurnitureRev = -1;
const liveFurnitureCache = new Map<string, Polygon[][]>();
const ownedFurnitureCache = new Map<string, Polygon[]>();

function getCachedLiveFurniture(profile: AgentProfile, owner?: string): Polygon[][] {
  const rev = getObstacleRevision();
  if (rev !== cachedFurnitureRev) {
    cachedFurnitureRev = rev;
    liveFurnitureCache.clear();
    ownedFurnitureCache.clear();
  }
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

function getCachedOwnedFurniture(profile: AgentProfile, ownerId: string): Polygon[] {
  const rev = getObstacleRevision();
  if (rev !== cachedFurnitureRev) {
    cachedFurnitureRev = rev;
    liveFurnitureCache.clear();
    ownedFurnitureCache.clear();
  }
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

function getNavigationPreparation(profile: AgentProfile, excludeOwner?: string | string[] | Set<string>) {
  const excludeSet = excludeOwner
    ? (excludeOwner instanceof Set ? excludeOwner : new Set((Array.isArray(excludeOwner) ? excludeOwner : excludeOwner.split('+')).map(getInteractionOwner)))
    : null;
  const key = excludeSet ? [...excludeSet].sort().join('+') : '';
  let profileCache = caches.get(profile);
  if (!profileCache) { profileCache = new Map(); caches.set(profile, profileCache); }
  const revision = getObstacleRevision();
  const shutterBlocked = glassShutterState.clearHeight < profile.height;
  // Doors are dynamic portals checked by passDoors(); only the rolling shutter closes the static mesh.
  const portalState = `${shutterBlocked}:${architectureObstacles.length}`;
  const old = profileCache.get(key);
  if (old && old.portalState === portalState && (movingFurniture.size || old.revision === revision)) return old;
  const walls = architectureObstacles.filter(o => o.yMin < profile.height && o.yMax > 0);
  const furniture = [...furnitureObstacles.values()].filter(o => o.yMin < profile.height && o.yMax > 0 && (!excludeSet || !o.owner || !excludeSet.has(getInteractionOwner(o.owner))));
  const definition: GraphDefinition = { solids: [], surfaces: walkableSurfaces, comfortDistance: excludeSet?.size ? undefined : NAVIGATION_COMFORT_CM };
  const addObstacle = (polygon: Polygon, radius = NAVIGATION_RADIUS_CM) => {
    definition.solids.push({ polygon, radius, comfort: !excludeSet?.size });
  };
  walls.forEach(o => addObstacle(o.polygon, wallClearance(profile)));
  furniture.forEach(o => addObstacle(o.polygon, furnitureClearance(profile)));
  if (profile.excludeStudio) addObstacle(studioRobotObstacle.polygon);
  if (shutterBlocked) for (const key of ['glassLeft', 'glassRight'] as const) addObstacle(doorPolygon(key, 0));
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

export function getNavigationGraph(profile: AgentProfile, excludeOwner?: string | string[] | Set<string>, continuingRoute = false): NavigationGraph {
  const owners = excludeOwner instanceof Set ? [...excludeOwner] : Array.isArray(excludeOwner) ? excludeOwner : excludeOwner?.split('+') ?? [];
  const scope = getNavigationScope();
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
  const profile = getAgentProfile(agentId);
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
    surfaces: walkableSurfaces, actors: getAgentObstacles(agentId), exiting, flexible, region, escape,
  });
  const alternative = avoid && flexible && candidates.find(p => distance(p, avoid) >= profile.radius && isAgentDestinationFree(agentId, p));
  const free = alternative || candidates.find(p => isAgentDestinationFree(agentId, p)) || candidates[0];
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
}

let lastWorldDiagnosticAt = -Infinity;
/** Called at stop transitions and once per second, never for every collision check. */
export function navigationDiagnostics(route: RouteState, agentId: string, start: Point) {
  const next = route.path[route.index];
  const profile = hasAgentProfile(agentId) ? getAgentProfile(agentId) : undefined;
  let limited: Point | undefined, blockers: ActorBlockers | undefined;
  if (next && profile) {
    beginActorBlockCheck(agentId);
    try { limited = limitAgentMovement(agentId, start, next); }
    finally { blockers = endActorBlockCheck(agentId); }
  }
  if (NAV_TRACE_ENABLED && performance.now() - lastWorldDiagnosticAt >= 1000) {
    lastWorldDiagnosticAt = performance.now();
    if (NAV_TRACE_ENABLED) devLog({ tag: 'navigation', category: 'nav', action: 'nav_world', data: {
      revision: getObstacleRevision(), navigationRadius: NAVIGATION_RADIUS_CM, actors: getActorNavigationDiagnostics(), furniture: [...furnitureObstacles.values()], movingFurniture: [...movingFurniture],
      doors: doorKeys.map(key => ({ key, actualAngle: doorCollisionState[key].angle, allowedAngle: computeDoorAllowedAngle(DOOR_CONFIGS[key]), limits: getDoorLimitDiagnostics(key), config: DOOR_CONFIGS[key] })),
      glassDoor: glassDoorState,
      doorRequests: getDoorRequestDiagnostics(), shutter: glassShutterState,
      slots: OccupancyManager.getReservations(), rooms: LIMITED_ROOMS.map(room => ({ room, capacity: ROOM_CAPACITIES[room], occupants: [...OccupancyManager.getRoomOccupants(room)] })),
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

function doorSwingRadius(key: DoorKey): number {
  const d = DOOR_CONFIGS[key];
  return NAVIGATION_RADIUS_CM + Math.max(Math.hypot(d.length, d.thickness / 2) + CLEARANCE_ERROR, d.length + d.thickness / 2) + BOOLEAN_PRECISION;
}

/** Leave a leaf's swing before asking it to open; never cross static geometry. */
export function recoverDoorContact(route: RouteState, agentId: string, start: Point, travel: number, manual?: { requester: string; retreat: Point }): Point | undefined {
  const profile = getAgentProfile(agentId);
  const leaves = doorKeys.filter(key => DOOR_CONFIGS[key].yMin < profile.height && DOOR_CONFIGS[key].yMax > 0);
  const actual = leaves.map(key => doorFootprint(profile, key, doorCollisionState[key].angle));
  const blocking = route.doorEscape?.key ?? leaves.find((key, i) => insideObstacle(start, actual[i])
    || insideObstacle(start, doorFootprint(profile, key, computeDoorAllowedAngle(DOOR_CONFIGS[key])))
    || route.waitCode === 'door_opening' && route.waitReason === `Battant ${key} sur le trajet, attente d'ouverture` && distance(start, DOOR_CONFIGS[key].pivot) < doorSwingRadius(key) - BOOLEAN_PRECISION);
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
  // An existing penetration may leave its convex leaf, but cannot enter another leaf.
  const barriers = [...solids, ...actual.flatMap(rings => insideObstacle(start, rings) ? [] : rings),
    ...LIMITED_ROOMS.filter(room => !isInRoom(room, start) && !OccupancyManager.hasRoomCapacity(room, agentId)).map(room => [ROOM_FOOTPRINTS[room]])];
  if (!route.doorEscape) {
    const key = blocking!, d = DOOR_CONFIGS[key];
    const radius = doorSwingRadius(key);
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
  return segmentFree(start, target, getNavigationGraph(getAgentProfile(agentId), owner).obstacles);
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
  releaseAgentDoors(agentId, keepProtectedDoor);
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
  if (keepProtectedDoor) route.doors.add(doorOpeningKey(keepProtectedDoor));
  navigationDebug.delete(agentId);
}

export function planRoute(route: RouteState, agentId: string, start: Point, target: Point): boolean {
  const base = getNavigationGraph(getAgentProfile(agentId), undefined);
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

function releaseClearedDoors(route: RouteState, agentId: string, profile: AgentProfile, position: Point): void {
  for (const opening of route.doors) {
    if (route.protectedDoor && opening === doorOpeningKey(route.protectedDoor)) continue;
    const leaves = doorKeys.filter(k => doorOpeningKey(k) === opening);
    const points = [position, ...route.path.slice(route.index)];
    const crossingAhead = leaves.some(k => {
      const closed = doorFootprint(profile, k);
      return points.some((p, i) => i > 0 && !segmentFree(points[i - 1], p, closed));
    });
    const clear = leaves.every(k => {
      const d = DOOR_CONFIGS[k], clearance = NAVIGATION_RADIUS_CM + d.thickness / 2;
      const across = (position.x - d.pivot.x) * d.openNormal.x + (position.z - d.pivot.z) * d.openNormal.z;
      return across < -clearance || distance(position, d.pivot) > d.length + clearance;
    });
    if (!crossingAhead && clear) {
      releaseDoor(opening, agentId);
      route.doors.delete(opening);
    }
  }
}

function passDoors(route: RouteState, agentId: string, profile: AgentProfile, start: Point, proposed: Point, y = 0): Point {
  releaseClearedDoors(route, agentId, profile, start);
  // Open the next crossing before approaching the leaf's swing area.
  const points = [start, ...route.path.slice(route.index)];
  const crossings = doorKeys.filter(key => DOOR_CONFIGS[key].yMin < y + profile.height && DOOR_CONFIGS[key].yMax > y)
    .map(key => ({ key, index: points.findIndex((point, i) => i > 0 && !segmentFree(points[i - 1], point, doorFootprint(profile, key))) }))
    .filter(crossing => crossing.index > 0);
  const first = Math.min(...crossings.map(crossing => crossing.index));
  for (const { key, index } of crossings) if (index === first) {
    requestDoor(key, agentId);
    route.doors.add(doorOpeningKey(key));
  }
  for (const key of doorKeys) {
    const d = DOOR_CONFIGS[key];
    const opening = doorOpeningKey(key);
    if (d.yMin >= y + profile.height || d.yMax <= y) continue;
    const actual = doorFootprint(profile, key, doorCollisionState[key].angle);
    // Entering too soon would stop the leaf again and restart the same escape.
    const swingRadius = doorSwingRadius(key) - BOOLEAN_PRECISION;
    const enteringSwing = distance(start, d.pivot) > swingRadius && distance(proposed, d.pivot) <= swingRadius;
    const blocked = !segmentFree(start, proposed, actual) || enteringSwing && points.some((point, i) => i > 0 && !segmentFree(points[i - 1], point, actual));
    if (route.doors.has(opening) || blocked) {
      requestDoor(opening, agentId);
      route.doors.add(opening);
    }
    if (blocked) { route.waitCode = 'door_opening'; route.waitReason = `Battant ${key} sur le trajet, attente d'ouverture`; return start; }
  }
  releaseClearedDoors(route, agentId, profile, proposed);
  return proposed;
}

/** Reuse the same leaf requests for a straight step under manual control. */
export function moveManualStep(route: RouteState, agentId: string, requester: string, start: Point & { y: number }, goal: Point): Point {
  const profile = getAgentProfile(agentId);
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
  const lookAhead = Math.max(travel, 2 * Math.max(...doorKeys.map(doorSwingRadius)));
  const direction = { x: (goal.x - start.x) / travel, z: (goal.z - start.z) / travel };
  const ahead = { x: start.x + direction.x * lookAhead, z: start.z + direction.z * lookAhead };
  route.path = [ahead];
  const recover = () => {
    const escape = recoverDoorContact(route, agentId, start, travel, { requester, retreat: { x: -direction.x, z: -direction.z } });
    return escape && limitAgentMovement(agentId, start, escape);
  };
  if (route.doorEscape && !segmentFree(start, ahead, doorFootprint(profile, route.doorEscape.key))) {
    const retreat = recover();
    if (retreat) return retreat;
  }
  const previousWait = route.waitReason;
  route.waitCode = undefined;
  route.waitReason = undefined;
  const graph = getNavigationGraph(profile);
  const proposed = segmentFree(start, goal, graph.obstacles) ? limitAgentMovement(agentId, start, goal) : start;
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
    const profile = getAgentProfile(agentId);
    const toward = route.path[route.index] ?? target;
    const yieldStep = passing.step({ id: agentId, from: start, toward, radius: profile.radius }, point => {
      const graph = getNavigationGraph(profile);
      return inSurface(point) && graph.canReach(start, point) && segmentFree(start, point, graph.obstacles)
        && isAgentDestinationFree(agentId, point)
        && LIMITED_ROOMS.every(room => isInRoom(room, start) || !isInRoom(room, point) || OccupancyManager.hasRoomCapacity(room, agentId));
    }, travel);
    if (yieldStep) {
      route.waitCode = 'yielding';
      route.waitReason = `Laisse passer ${SIMS_LABELS[yieldStep.to as StudioSimId]} ${yieldStep.label}`;
      return passDoors(route, agentId, profile, start, limitAgentMovement(agentId, start, yieldStep.position));
    }
  }
  const crowd = route.crowd;
  const segments = [[start, route.path[route.index] ?? target], ...(crowd ? [[crowd.resume.start, crowd.resume.next]] : [])];
  const fullTransitRooms = LIMITED_ROOMS.filter(room => !isInRoom(room, start) && !isInRoom(room, target)
    && !OccupancyManager.hasRoomCapacity(room, agentId) && segments.some(([a, b]) => !segmentFree(a, b, [[ROOM_FOOTPRINTS[room]]])));
  const roomPolygons = fullTransitRooms.flatMap(room => precomputedRoomPolygons[room].polygons);
  const roomObstacles = fullTransitRooms.flatMap(room => precomputedRoomPolygons[room].obstacles);
  if (crowd?.graph || crowd?.planning || crowd?.preparing) {
    const reachable = limitAgentMovement(agentId, crowd.resume.start, crowd.resume.next);
    if (reachable.x === crowd.resume.next.x && reachable.z === crowd.resume.next.z && segmentFree(crowd.resume.start, crowd.resume.next, roomObstacles)) {
      // The obstruction has cleared: recover the shorter static route without
      // rebuilding a crowd graph every time a distant actor moves.
      clearCrowd(route);
      route.graph = null;
    }
  }
  const failed = route.failure;
  if (failed) {
    if (failed.graph === getNavigationGraph(getAgentProfile(agentId), undefined)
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
    releaseAgentDoors(agentId);
    route.doors.clear();
    // Releasing the interaction footprint changes the graph too. Cache the
    // released geometry, and restore the footprint only when retrying the route.
    route.failure = { graph: readPreparedGraph(getNavigationPreparation(getAgentProfile(agentId)), false), start: { ...start }, target: { ...target }, owner, interaction, protectedDoor, doorProtection, actorBlockers };
  }
  const profile = getAgentProfile(agentId);
  const liveFurniture = getCachedLiveFurniture(profile, route.owner);
  if (!segmentFree(start, position, liveFurniture)
    || (glassShutterState.clearHeight < profile.height && (['glassLeft', 'glassRight'] as const).some(key => !segmentFree(start, position, doorFootprint(profile, key))))) {
    route.waitCode = 'geometry_blocked';
    route.waitReason = 'Trajet coupé par la géométrie actuelle';
    return start;
  }
  beginActorBlockCheck(agentId);
  let limited: Point;
  try { limited = fullTransitRooms.length ? position : limitAgentMovement(agentId, start, position); }
  finally { endActorBlockCheck(agentId); }
  for (const room of LIMITED_ROOMS) {
    if (!isInRoom(room, start) && isInRoom(room, position) && !OccupancyManager.hasRoomCapacity(room, agentId)) {
      route.waitCode = 'room_full';
      route.waitReason = `${{ living: 'Séjour complet', bathroom: 'Salle de bains complète', corridor: 'Couloir complet' }[room]} (${ROOM_CAPACITIES[room]} ${room === 'living' ? 'PNJ' : 'personnages'})`;
      if (isInRoom(room, target) || !fullTransitRooms.includes(room)) return start;
      limited = start;
    }
  }
  // Plan before contact along the next segment, including free comfort bands.
  const nextWaypoint = route.path[route.index];
  const ahead = nextWaypoint ? limitAgentMovement(agentId, start, nextWaypoint) : position;
  const blockedAhead = !!nextWaypoint && (ahead.x !== nextWaypoint.x || ahead.z !== nextWaypoint.z || !segmentFree(start, nextWaypoint, roomObstacles));
  if (limited.x !== position.x || limited.z !== position.z || blockedAhead) {
    const progressing = limited.x !== start.x || limited.z !== start.z;
    route.waitCode ??= 'crowd_detour';
    route.waitReason ??= 'Déplacement limité par le corps d’un autre PNJ';
    // A stop at contact is insufficient: keep a real path around the other bodies.
    const base = route.crowd && (route.crowd.graph === route.graph || route.crowd.planning) ? route.crowd.base
      : route.graph ?? getNavigationGraph(getAgentProfile(agentId), undefined);
    const obstacles = fullTransitRooms.length ? roomPolygons : getAgentObstacles(agentId, start);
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

const routeScopes = new WeakMap<RouteState, NavigationScope>();
export function followRoute(...args: Parameters<typeof advanceWithNavigation>): Point {
  const route = args[0];
  let scope = routeScopes.get(route);
  if (!scope) { scope = new NavigationScope(); routeScopes.set(route, scope); }
  try { return scope.run(() => advanceWithNavigation(...args)); }
  catch (error) {
    if (!(error instanceof NavigationPending)) throw error;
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
  const profile = getAgentProfile(agentId);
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
  const profile = getAgentProfile(agentId);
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
  isAgentDestinationFree(agentId, start);
  isAgentDestinationFree(agentId, target);
  const actors = new Set([...(actorBlockers?.keys() ?? []), ...(route.failure?.actorBlockers.keys() ?? []), ...endActorBlockCheck(agentId).keys()]);
  if (actors.size) details.push(`PNJ en collision au départ / à la cible ou ayant refusé une approche : ${[...actors].join(', ')}`);
  return details.join(' ; ');
}

/** Pick free destinations by area, rather than sampling arbitrary room rectangles. */
export function randomReachableTarget(agentId: string, start: Point): Point | null {
  const graph = getNavigationGraph(getAgentProfile(agentId));
  const rings = walkableSurfaces.flat();
  const xs = rings.flat().map(p => p.x), zs = rings.flat().map(p => p.z);
  const xMin = Math.min(...xs), xMax = Math.max(...xs), zMin = Math.min(...zs), zMax = Math.max(...zs);
  const candidate = navigationValue('random-navigation-target', () => ({ x: xMin + Math.random() * (xMax - xMin), z: zMin + Math.random() * (zMax - zMin) }));
  return inSurface(candidate) && graph.canReach(start, candidate) ? candidate : null;
}
