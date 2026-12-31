import { inflate, BOOLEAN_PRECISION, type Point, type Polygon } from './geometry';

/** Minimum horizontal clearance floor for tiny actors, doors and previews (cm). */
export const NAVIGATION_RADIUS_CM = 6;
/** Core body radius ratio relative to the measured shoulder radius (profile.radius). */
export const ACTOR_RADIUS_SCALE = 0.6;
/** Furniture edge clearance ratio relative to the measured shoulder radius. */
export const FURNITURE_RADIUS_SCALE = 0.5;

/** Sims 4 FTPT-inspired footprint passability semantics. */
export type FootprintKind = 'solid' | 'soft' | 'passable';

export interface RoutingObstacleDef {
  id: string;
  polygon: Polygon;
  yMin: number;
  yMax: number;
  owner?: string;
  kind?: FootprintKind;
}

export const isSolidObstacle = (obstacle: RoutingObstacleDef): boolean => (obstacle.kind ?? 'solid') === 'solid';
export const furnitureObstacles = new Map<string, RoutingObstacleDef>();
let revision = 0;
export const getObstacleRevision = () => revision;
export function registerObstacle(obstacle: RoutingObstacleDef): void {
  if (obstacle.polygon.length < 3 || !obstacle.polygon.every(p => Number.isFinite(p.x) && Number.isFinite(p.z))) throw new Error(`Invalid obstacle ${obstacle.id}`);
  const old = furnitureObstacles.get(obstacle.id);
  if (old && old.owner === obstacle.owner && (old.kind ?? 'solid') === (obstacle.kind ?? 'solid') && old.polygon.length === obstacle.polygon.length && old.yMin === obstacle.yMin && old.yMax === obstacle.yMax && old.polygon.every((p, i) => p.x === obstacle.polygon[i]?.x && p.z === obstacle.polygon[i]?.z)) return;
  furnitureObstacles.set(obstacle.id, obstacle);
  revision++;
}
export function unregisterObstacle(id: string): void {
  if (furnitureObstacles.delete(id)) revision++;
}
export interface SimProfile {
  radius: number;
  height: number;
  excludeStudio?: boolean;
}
const profiles = new Map<string, SimProfile>();
export const agentProfileLifecycle = { onUsed: (_profile: SimProfile): void => {}, onUnused: (_profile: SimProfile): void => {} };
function releaseUnusedProfile(profile: SimProfile | undefined): void {
  if (profile && ![...profiles.values()].includes(profile)) agentProfileLifecycle.onUnused(profile);
}
export function setAgentProfile(id: string, profile: SimProfile): void {
  if (!Number.isFinite(profile.radius) || !Number.isFinite(profile.height) || !(profile.radius > 0) || !(profile.height > 0)) throw new Error(`Invalid navigation profile ${id}`);
  const scale = Math.round(1 / BOOLEAN_PRECISION);
  const outward = (value: number) => {
    const integer = Math.round(value * scale);
    return (integer + (integer / scale < value ? 1 : 0)) / scale;
  };
  profile = { ...profile, radius: outward(profile.radius), height: outward(profile.height) };
  // Equal bodies share graph caches, while removed/replaced bodies must not
  // keep every historical graph alive in a global string-keyed cache.
  const previous = profiles.get(id);
  const shared = [...profiles.values()].find(p => p.radius === profile.radius && p.height === profile.height && p.excludeStudio === profile.excludeStudio);
  profiles.set(id, shared ?? { ...profile });
  if (profiles.get(id) !== previous) agentProfileLifecycle.onUsed(profiles.get(id)!);
  releaseUnusedProfile(previous);
}
export function removeAgentProfile(id: string): void {
  const previous = profiles.get(id);
  profiles.delete(id);
  releaseUnusedProfile(previous);
}
export function getSimProfile(id: string): SimProfile {
  const profile = profiles.get(id);
  if (!profile) throw new Error(`Missing navigation profile ${id}`);
  return profile;
}
export function hasSimProfile(id: string): boolean { return profiles.has(id); }
export const navigationDebug = new Map<string, { path: Point[]; target: Point; error?: string }>();

export function wallClearance(profile: SimProfile): number { return Math.max(NAVIGATION_RADIUS_CM, profile.radius); }
export function furnitureClearance(profile: SimProfile): number { return Math.max(NAVIGATION_RADIUS_CM, profile.radius * FURNITURE_RADIUS_SCALE); }

/** Cast forward along +local Z (rotY) from origin to exit the given polygons plus clearance. */
export function polygonFrontApproach(
  polygons: Iterable<Polygon>,
  origin: { x: number; z: number },
  rotY: number,
  clearance = 28,
): { x: number; z: number } | undefined {
  const dx = Math.sin(rotY);
  const dz = Math.cos(rotY);
  let maxT = -1;
  for (const poly of polygons) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const sx = b.x - a.x;
      const sz = b.z - a.z;
      const denom = dx * sz - dz * sx;
      if (Math.abs(denom) <= 1e-9) continue;
      const rx = a.x - origin.x;
      const rz = a.z - origin.z;
      const t = (rx * sz - rz * sx) / denom;
      const u = (rx * dz - rz * dx) / denom;
      if (t >= 0 && u >= -1e-6 && u <= 1 + 1e-6 && t > maxT) maxT = t;
    }
  }
  if (maxT < 0) return undefined;
  return { x: origin.x + dx * (maxT + clearance), z: origin.z + dz * (maxT + clearance) };
}

/** Cast forward along +local Z (rotY) from origin to exit the owner's registered obstacle footprint plus clearance. */
export function frontObstacleApproach(
  owner: string,
  origin: { x: number; z: number },
  rotY: number,
  clearance = 28,
): { x: number; z: number } | undefined {
  const polygons: Polygon[] = [];
  for (const obstacle of furnitureObstacles.values()) {
    if (obstacle.owner === owner) polygons.push(obstacle.polygon);
  }
  return polygonFrontApproach(polygons, origin, rotY, clearance);
}

/** Pick the closest clear lateral entry (±90° from facingRotY) exiting the owner's obstacle polygon. */
export function lateralObstacleApproach(
  owner: string,
  origin: { x: number; z: number },
  facingRotY: number,
  isFree: (point: { x: number; z: number }) => boolean = () => true,
  from?: { x: number; z: number },
  clearance = 28,
): { point: { x: number; z: number }; rotY: number } | undefined {
  const candidates = [-Math.PI / 2, Math.PI / 2]
    .map(offset => {
      const rotY = facingRotY + offset;
      const point = frontObstacleApproach(owner, origin, rotY, clearance);
      return point && isFree(point) ? { point, rotY } : undefined;
    })
    .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== undefined);
  if (!candidates.length) return undefined;
  if (from) {
    candidates.sort((a, b) => Math.hypot(a.point.x - from.x, a.point.z - from.z) - Math.hypot(b.point.x - from.x, b.point.z - from.z));
  }
  return candidates[0];
}

const footprintCaches = new WeakMap<SimProfile, { revision: number; polygons: WeakMap<RoutingObstacleDef, Polygon> }>();
/** Reuse exact furniture footprints until registered geometry changes. */
export function furnitureFootprint(obstacle: RoutingObstacleDef, profile: SimProfile): Polygon {
  let cache = footprintCaches.get(profile);
  if (!cache || cache.revision !== revision) {
    cache = { revision, polygons: new WeakMap() };
    footprintCaches.set(profile, cache);
  }
  let polygon = cache.polygons.get(obstacle);
  if (!polygon) {
    polygon = inflate(obstacle.polygon, furnitureClearance(profile));
    cache.polygons.set(obstacle, polygon);
  }
  return polygon;
}
