import { cameraState } from '../../cameraState';
import { useSceneStore } from '../../store/useSceneStore';
import { getSimProfile, hasSimProfile, ACTOR_RADIUS_SCALE, NAVIGATION_RADIUS_CM } from './obstacles';
import { inflate, CLEARANCE_ERROR, BOOLEAN_PRECISION, pointInRing, projectToSegment, distance, type Point, type Polygon } from './geometry';
import { devLog, NAV_TRACE_ENABLED } from '@/devLog';
import type { JigReservationManager } from './jigs';

export interface SteeringResult { steerX: number; steerZ: number }
let activeJigs: Pick<JigReservationManager, 'isPointInsideOtherJig' | 'active'> | undefined;
export function setActiveJigs(manager?: Pick<JigReservationManager, 'isPointInsideOtherJig' | 'active'>): void {
  activeJigs = manager;
}
const SHARED_STEER: SteeringResult = { steerX: 0, steerZ: 0 };
const TWO_PI = 2 * Math.PI;
// Keep a forward component while sidestepping so steering never reverses into an orbit.
const MAX_STEER_ANGLE = Math.PI * 0.45;
// Core physical body radius derived from the actor's measured shoulder profile (no hardcoded 3 cm dot).
export const actorRadius = (profile: { radius: number }): number =>
  Math.max(NAVIGATION_RADIUS_CM * 0.5, profile.radius * ACTOR_RADIUS_SCALE);
export const actorClearance = (profile: { radius: number }, body: { radius: number }): number =>
  actorRadius(profile) + actorRadius(body);
const destinations = new Map<string, Point>();
const passingSides = new Map<string, Map<string, number>>();
const velocities = new Map<string, Point>();
export function setAgentVelocity(id: string, velocity: Point | null): void {
  if (velocity && (velocity.x !== 0 || velocity.z !== 0)) velocities.set(id, velocity);
  else velocities.delete(id);
}
// Only actors which rejected a candidate invalidate a failed approach. Unrelated
// moving actors must not trigger expensive searches for an impossible geometry.
export type ActorBlockers = Map<string, string>;
const observedBlockers = new Map<string, ActorBlockers>();
function actorState(id: string): string {
  const p = cameraState.positions[id], d = destinations.get(id);
  return JSON.stringify([p?.x, p?.y, p?.z, hasSimProfile(id) ? getSimProfile(id) : null, d]);
}
export function beginActorBlockCheck(id: string): void { observedBlockers.set(id, new Map()); }
export function endActorBlockCheck(id: string): ActorBlockers {
  const blockers = observedBlockers.get(id) ?? new Map();
  observedBlockers.delete(id);
  return blockers;
}
export function actorBlocksUnchanged(blockers: ActorBlockers): boolean {
  if (!blockers.size) return true;
  return useSceneStore.getState().layers.npcCollisions && [...blockers].every(([id, state]) => actorState(id) === state);
}
const actorOverlap = (point: Point, center: Point, radius: number) =>
  distance(point, center) <= radius + CLEARANCE_ERROR + Math.SQRT2 * BOOLEAN_PRECISION
  && pointInRing(point, inflate([{ x:center.x, z:center.z }], radius));

export function clearPassingSides(id: string): void {
  passingSides.delete(id);
  for (const sides of passingSides.values()) sides.delete(id);
}

export function reserveAgentDestination(id: string, target: Point | null): void {
  const previous = destinations.get(id);
  if (NAV_TRACE_ENABLED && (previous?.x !== target?.x || previous?.z !== target?.z)) devLog({ tag: id, category: 'nav', action: 'nav_reservation', data: { previous, target } });
  if (target) destinations.set(id, { ...target });
  else {
    destinations.delete(id);
    velocities.delete(id);
    clearPassingSides(id);
  }
}

/** Stopping places use the same actor footprint as movement and detours. */
export function isSimDestinationFree(id: string, target: Point, partner?: string): boolean {
  if (!useSceneStore.getState().layers.npcCollisions) return true;
  if (activeJigs?.isPointInsideOtherJig(target, id)) return false;
  const profile = getSimProfile(id);
  for (const otherId in cameraState.positions) {
    if (otherId === id || otherId === partner || !hasSimProfile(otherId)) continue;
    const other = cameraState.positions[otherId];
    const body = getSimProfile(otherId);
    const separation = actorClearance(profile, body);
    if (other.y >= profile.height || other.y + body.height <= 0) continue;
    const destination = destinations.get(otherId);
    if (actorOverlap(target, other, separation) || destination && actorOverlap(target, destination, separation)) {
      observedBlockers.get(id)?.set(otherId, actorState(otherId));
      return false;
    }
  }
  return true;
}

const circlePolygonCache = new Map<number, Polygon>();
function getCirclePolygonTemplate(radius: number): Polygon {
  let cached = circlePolygonCache.get(radius);
  if (!cached) {
    cached = inflate([{ x: 0, z: 0 }], radius);
    circlePolygonCache.set(radius, cached);
  }
  return cached;
}

function pointInTranslatedRing(px: number, pz: number, ox: number, oz: number, ring: Polygon): boolean {
  const rx = px - ox, rz = pz - oz;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x, zi = ring[i].z;
    const xj = ring[j].x, zj = ring[j].z;
    if (((zi > rz) !== (zj > rz)) && (rx < ((xj - xi) * (rz - zi)) / (zj - zi) + xi)) inside = !inside;
  }
  return inside;
}

/** Anticipate contact using avoidance radii; keep the passing side for the encounter. */
export function computeSteeringVector(characterId: string, currentX: number, currentZ: number, dirX: number, dirZ: number, distToTarget: number): SteeringResult {
  let steerX = dirX, steerZ = dirZ;
  let turn = 0;
  let soonest = Infinity;
  const ownVelocity = velocities.get(characterId);
  const speed = ownVelocity ? Math.hypot(ownVelocity.x, ownVelocity.z) : 1;
  if (useSceneStore.getState().layers.npcCollisions) {
    const profile = getSimProfile(characterId);
    const y = cameraState.positions[characterId]?.y ?? 0;
    const targetX = currentX + dirX * distToTarget;
    const targetZ = currentZ + dirZ * distToTarget;
    // Soft sidestep radius matches the actor's real shoulder profile (personal space).
    const clearance = Math.max(actorRadius(profile) * 2, profile.radius * 1.1);
    const template = getCirclePolygonTemplate(clearance);
    let sides = passingSides.get(characterId);
    if (!sides) { sides = new Map(); passingSides.set(characterId, sides); }
    for (const otherId in cameraState.positions) {
      if (otherId === characterId || !hasSimProfile(otherId)) continue;
      const other = cameraState.positions[otherId], body = getSimProfile(otherId);
      if (other.y >= y + profile.height || other.y + body.height <= y) continue;
      const peerVelocity = velocities.get(otherId);
      // Do not orbit around a stationary neighbour standing within the target's soft zone.
      if (!peerVelocity && Math.hypot(other.x - targetX, other.z - targetZ) <= clearance) {
        sides.delete(otherId);
        continue;
      }
      const dx = other.x - currentX, dz = other.z - currentZ;
      const insideSoftZone = pointInTranslatedRing(currentX, currentZ, other.x, other.z, template);
      let encountered = false;
      let peerTurn = 0;
      let peerSoonest = Infinity;
      // Respect both the current footprint and the predicted moving footprint.
      for (const otherVelocity of [undefined, ...(ownVelocity && peerVelocity ? [peerVelocity] : [])]) {
        const vx = dirX * speed - (otherVelocity?.x ?? 0), vz = dirZ * speed - (otherVelocity?.z ?? 0);
        const relativeSpeed = Math.hypot(vx, vz);
        if (relativeSpeed === 0) continue;
        const ux = vx / relativeSpeed, uz = vz / relativeSpeed;
        const forward = dx * ux + dz * uz;
        const cross = ux * dz - uz * dx;
        if (forward <= 0 || forward > relativeSpeed * distToTarget / speed) continue;
        if (Math.abs(cross) > clearance + CLEARANCE_ERROR) continue;
        encountered = true;
        let side = sides.get(otherId);
        if (side === undefined || (insideSoftZone && side * cross > 0)) {
          side = cross > 0 ? -1 : 1;
          sides.set(otherId, side);
        }
        let angle: number;
        if (insideSoftZone) {
          // Already inside the soft zone: slide laterally away instead of walking straight into contact.
          const escape = Math.atan2(clearance - Math.abs(cross) + CLEARANCE_ERROR, Math.max(forward, 1));
          angle = side * Math.min(MAX_STEER_ANGLE, escape);
        } else {
          let low = Infinity, high = -Infinity;
          for (let i = 0; i < template.length; i++) {
            const px = template[i].x + other.x - currentX;
            const pz = template[i].z + other.z - currentZ;
            const a = Math.atan2(ux * pz - uz * px, ux * px + uz * pz);
            if (a < low) low = a;
            if (a > high) high = a;
          }
          if (low >= 0 || high <= 0) continue;
          // Aim at the footprint's tangent before contact, using the planner's geometry.
          const tangent = side < 0 ? low : high;
          const c = Math.cos(tangent), s = Math.sin(tangent);
          const correctedX = dirX * speed + vx * (c - 1) - vz * s;
          const correctedZ = dirZ * speed + vx * s + vz * (c - 1);
          const rawAngle = Math.atan2(dirX * correctedZ - dirZ * correctedX, dirX * correctedX + dirZ * correctedZ);
          angle = Math.max(-MAX_STEER_ANGLE, Math.min(MAX_STEER_ANGLE, rawAngle));
        }
        const ttc = forward / relativeSpeed;
        if (ttc < peerSoonest || (ttc === peerSoonest && Math.abs(angle) > Math.abs(peerTurn))) {
          peerSoonest = ttc;
          peerTurn = angle;
        }
      }
      if (!encountered) {
        sides.delete(otherId);
        continue;
      }
      if (peerTurn !== 0 && peerSoonest < soonest) {
        soonest = peerSoonest;
        turn = peerTurn;
      }
    }
    if (activeJigs) {
      for (const jig of activeJigs.active()) {
        if (jig.participants.includes(characterId)) continue;
        const jigRadius = Math.hypot(jig.width, jig.depth) * 0.5;
        const dx = jig.center.x - currentX, dz = jig.center.z - currentZ;
        const forward = dx * dirX + dz * dirZ;
        const cross = dirX * dz - dirZ * dx;
        if (forward <= 0 || forward > Math.min(distToTarget, jigRadius + 80)) continue;
        if (Math.abs(cross) > jigRadius) continue;
        const ttc = forward / Math.max(speed, 1);
        const side = cross > 0 ? -1 : 1;
        const escape = side * Math.min(MAX_STEER_ANGLE, Math.atan2(jigRadius - Math.abs(cross) + CLEARANCE_ERROR, Math.max(forward, 1)));
        if (ttc < soonest) { soonest = ttc; turn = escape; }
      }
    }
    steerX = dirX * Math.cos(turn) - dirZ * Math.sin(turn);
    steerZ = dirX * Math.sin(turn) + dirZ * Math.cos(turn);
  }
  const length = Math.hypot(steerX, steerZ);
  SHARED_STEER.steerX = length > 0 ? steerX / length : dirX;
  SHARED_STEER.steerZ = length > 0 ? steerZ / length : dirZ;
  return SHARED_STEER;
}

/** Sweep every actor body, without teleporting or tunnelling. */
export function limitSimMovement(id: string, start: Point, proposed: Point): Point {
  if (!useSceneStore.getState().layers.npcCollisions) return proposed;
  const profile = getSimProfile(id);
  let vx = proposed.x - start.x, vz = proposed.z - start.z;
  const lengthSquared = vx * vx + vz * vz;
  if (lengthSquared === 0) return proposed;
  const y = cameraState.positions[id]?.y ?? 0;
  let fraction = 1;
  for (const otherId in cameraState.positions) {
    if (otherId === id || !hasSimProfile(otherId)) continue;
    const other = cameraState.positions[otherId], body = getSimProfile(otherId);
    if (other.y >= y + profile.height || other.y + body.height <= y) continue;
    const dx = start.x - other.x, dz = start.z - other.z;
    // Most actors are nowhere near this swept step; avoid constructing their polygons.
    const radius = actorClearance(profile, body);
    if (distance(other, projectToSegment(other, start, proposed)) > radius + CLEARANCE_ERROR + Math.SQRT2 * BOOLEAN_PRECISION) continue;
    const template = getCirclePolygonTemplate(radius);
    // Clip the step against the very same convex footprint as the planner.
    // Boundary tangents are permitted; a transverse entry stops at contact.
    let enter = 0, leave = 1, overlapping = true;
    const relStartX = start.x - other.x, relStartZ = start.z - other.z;
    for (let i = 0; i < template.length; i++) {
      const a = template[i], b = template[(i + 1) % template.length];
      const ex = b.x - a.x, ez = b.z - a.z;
      const side = ex * (relStartZ - a.z) - ez * (relStartX - a.x);
      const slope = ex * vz - ez * vx;
      // The worker snaps detour vertices: use its positional error bound here too.
      const tolerance = Math.hypot(ex, ez) * Math.SQRT2 * BOOLEAN_PRECISION;
      overlapping &&= side > tolerance;
      if (Math.abs(slope) <= tolerance) {
        if (side <= tolerance) { leave = 0; break; }
      } else {
        // Contact within the worker's rounding bound is a boundary point.
        const contact = Math.abs(side) <= tolerance ? 0 : -side / slope;
        if (slope > 0) enter = Math.max(enter, contact);
        else leave = Math.min(leave, contact);
      }
    }
    if (overlapping) {
      // Genuine overlaps may separate; project off the inward axis instead of freezing to zero.
      const dist = Math.hypot(dx, dz);
      if (dist > BOOLEAN_PRECISION && dx * vx + dz * vz < -dist * Math.SQRT2 * BOOLEAN_PRECISION) {
        const nx = dx / dist, nz = dz / dist;
        const inward = vx * nx + vz * nz;
        const slideX = vx - inward * nx, slideZ = vz - inward * nz;
        observedBlockers.get(id)?.set(otherId, actorState(otherId));
        if (Math.hypot(slideX, slideZ) > BOOLEAN_PRECISION) {
          vx = slideX;
          vz = slideZ;
        } else {
          fraction = 0;
        }
      }
      continue;
    }
    if (enter < leave && leave > 0 && enter < fraction) {
      fraction = Math.max(0, enter);
      observedBlockers.get(id)?.set(otherId, actorState(otherId));
    }
  }
  if (fraction === 1 && vx === proposed.x - start.x && vz === proposed.z - start.z) return proposed;
  return { x: start.x + vx * fraction, z: start.z + vz * fraction };
}

/** With a start, plan movement; without one, find a ground destination including reservations. */
export function getSimObstacles(id: string, start?: Point): Polygon[] {
  if (!useSceneStore.getState().layers.npcCollisions) return [];
  const profile = getSimProfile(id);
  const y = start ? cameraState.positions[id]?.y ?? 0 : 0;
  const obstacles: Polygon[] = [];
  for (const otherId in cameraState.positions) {
    if (otherId === id || !hasSimProfile(otherId)) continue;
    const other = cameraState.positions[otherId], body = getSimProfile(otherId);
    if (other.y >= y + profile.height || other.y + body.height <= y) continue;
    const radius = actorClearance(profile, body);
    let polygon = inflate([{ x: other.x, z: other.z }], radius);
    if (start && pointInRing(start, polygon)) {
      // Keep the occupied half-plane blocked, while allowing a tangential exit.
      // Dropping this obstacle plans straight through a body that movement rejects.
      const dx = other.x - start.x, dz = other.z - start.z;
      const nx = dx || dz ? dx : id < otherId ? 1 : -1;
      // Leave the start outside even after the worker rounds intersection vertices.
      const rounding = Math.hypot(nx, dz) * Math.SQRT2 * BOOLEAN_PRECISION;
      const side = (p: Point) => (p.x - start.x) * nx + (p.z - start.z) * dz - rounding;
      polygon = polygon.flatMap((a, i) => {
        const b = polygon[(i + 1) % polygon.length], sa = side(a), sb = side(b);
        const points = sa >= 0 ? [a] : [];
        if ((sa > 0 && sb < 0) || (sa < 0 && sb > 0)) points.push({ x: a.x + (b.x - a.x) * sa / (sa - sb), z: a.z + (b.z - a.z) * sa / (sa - sb) });
        return points;
      });
    }
    obstacles.push(polygon);
    const destination = !start && destinations.get(otherId);
    if (destination) obstacles.push(inflate([destination], radius));
  }
  return obstacles;
}

function shortestYawDelta(currentRotY: number, targetRotY: number): number {
  let diff = (targetRotY - currentRotY) % TWO_PI;
  if (diff > Math.PI) diff -= TWO_PI;
  else if (diff < -Math.PI) diff += TWO_PI;
  return diff;
}

/** Smooth the shortest angular arc, bounded by the actor's turn speed in radians/s. */
export function computeRotYStep(currentRotY: number, targetRotY: number, rotSpeed: number, dt: number): number {
  const diff = shortestYawDelta(currentRotY, targetRotY);
  const eased = diff * (1 - Math.exp(-rotSpeed * dt));
  const limit = rotSpeed * dt;
  return currentRotY + Math.max(-limit, Math.min(limit, eased));
}

/** Reach the exact heading before starting an animation that needs it. */
export function turnInPlace(currentRotY: number, targetRotY: number, rotSpeed: number, dt: number): number {
  const diff = shortestYawDelta(currentRotY, targetRotY);
  const step = rotSpeed * dt;
  return Math.abs(diff) <= step ? targetRotY : currentRotY + Math.sign(diff) * step;
}

export function getActorNavigationDiagnostics() {
  return Object.entries(cameraState.positions).map(([id, position]) => ({
    id, position, destination: destinations.get(id), velocity: velocities.get(id),
    profile: hasSimProfile(id) ? getSimProfile(id) : undefined,
    avoidanceRadius: hasSimProfile(id) ? actorRadius(getSimProfile(id)) : undefined,
    passingSides: [...(passingSides.get(id) ?? [])],
  }));
}
