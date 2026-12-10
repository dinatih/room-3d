import type { Box3 } from 'three';
import type { SmartObjectDef } from '@features/scene/ai/aiTypes';
import { getSmartObject } from '@features/scene/ai/smartObjectRegistry';
import { NAVIGATION_COMFORT_CM } from '@features/scene/ai/navigation/comfort';
import { distance, inflate, pointInRing, rectangle, segmentFree, type Point, type Polygon } from '@features/scene/ai/navigation/geometry';
import { NAVIGATION_RADIUS_CM, polygonFrontApproach } from '@features/scene/ai/navigation/obstacles';

/** Inventory items supporting isolated SmartObject character simulation in preview. */
export const PREVIEW_FURNITURE_SMART_OBJECTS: Record<string, string> = {
  'armrest-sofa': 'sofa-garden-east',
};

export const PREVIEW_SOFA_CLEARANCE_RADIUS = NAVIGATION_RADIUS_CM + NAVIGATION_COMFORT_CM;

export interface PreviewSmartObjectSlot {
  slotId: string;
  name: string;
  localOffset: [number, number, number];
  localRotY: number;
  approach: Point;
  hasEntryExit: boolean;
  isLounge: boolean;
  isLieDown: boolean;
}

export interface PreviewSimPlan {
  smartObject: SmartObjectDef;
  slot: PreviewSmartObjectSlot;
  obstaclePoly: Polygon;
  inflatedPoly: Polygon;
  spawn: Point;
  spawnYaw: number;
  path: Point[];
  spawnDistanceCm: number;
}

export function getPreviewSmartObject(itemId: string): SmartObjectDef | undefined {
  const smartObjectId = PREVIEW_FURNITURE_SMART_OBJECTS[itemId];
  return smartObjectId ? getSmartObject(smartObjectId) : undefined;
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Build the centered XZ obstacle polygon from a grounded furniture bounding box. */
export function buildPreviewObstaclePolygon(box: Box3): Polygon {
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  const width = Math.max(1, box.max.x - box.min.x);
  const depth = Math.max(1, box.max.z - box.min.z);
  return rectangle(cx, cz, width, depth, 0);
}

/** Convert a SmartObject slot from Studio world placement into preview-local coordinates. */
export function resolvePreviewSmartObjectSlot(
  smartObject: SmartObjectDef,
  slot: SmartObjectDef['slots'][number],
  obstaclePoly: Polygon,
): PreviewSmartObjectSlot {
  const [objX, objY, objZ] = smartObject.position ?? [0, 0, 0];
  const objRy = smartObject.rotationY ?? 0;
  const [wx, wy, wz] = slot.offset ?? [objX, objY, objZ];
  const dx = wx - objX;
  const dz = wz - objZ;
  const cos = Math.cos(objRy);
  const sin = Math.sin(objRy);
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;
  const localY = wy - objY;
  const localRotY = normalizeAngle((slot.rotY ?? objRy) - objRy);
  const approachRotY = slot.slotId === 'lie-down' ? 0 : localRotY;
  const approach = polygonFrontApproach([obstaclePoly], { x: localX, z: localZ }, approachRotY)
    ?? { x: localX + Math.sin(approachRotY) * 60, z: localZ + Math.cos(approachRotY) * 60 };
  return {
    slotId: slot.slotId,
    name: slot.name,
    localOffset: [localX, localY, localZ],
    localRotY,
    approach,
    hasEntryExit: Boolean(slot.entryAnimation || slot.exitAnimation),
    isLounge: slot.slotId === 'lounge',
    isLieDown: slot.slotId === 'lie-down',
  };
}

/** Pick a random free spawn position and orientation around the inflated furniture footprint. */
export function pickRandomSpawnAround(
  inflatedPoly: Polygon,
  rng: () => number = Math.random,
): { point: Point; yaw: number } {
  const maxRadius = Math.max(...inflatedPoly.map(p => Math.hypot(p.x, p.z)), 40);
  for (let attempt = 0; attempt < 24; attempt++) {
    const theta = rng() * Math.PI * 2;
    const dist = maxRadius + 30 + rng() * 65;
    const candidate = { x: Math.cos(theta) * dist, z: Math.sin(theta) * dist };
    if (!pointInRing(candidate, inflatedPoly)) {
      return { point: candidate, yaw: normalizeAngle((rng() * 2 - 1) * Math.PI) };
    }
  }
  const fallbackDist = maxRadius + 55;
  return { point: { x: 0, z: fallbackDist }, yaw: Math.PI };
}

/** Shortest visibility-graph path from start to goal avoiding a single inflated convex obstacle. */
export function planLocalPathAroundObstacle(start: Point, goal: Point, inflatedPoly: Polygon): Point[] {
  const obstacles = [[inflatedPoly]];
  if (segmentFree(start, goal, obstacles, true)) return [start, goal];
  const nodes: Point[] = [start, ...inflatedPoly, goal];
  const goalIndex = nodes.length - 1;
  const dist = new Array<number>(nodes.length).fill(Infinity);
  const prev = new Array<number>(nodes.length).fill(-1);
  const visited = new Array<boolean>(nodes.length).fill(false);
  dist[0] = 0;

  for (let step = 0; step < nodes.length; step++) {
    let best = -1;
    for (let i = 0; i < nodes.length; i++) {
      if (!visited[i] && (best === -1 || dist[i] < dist[best])) best = i;
    }
    if (best === -1 || dist[best] === Infinity || best === goalIndex) break;
    visited[best] = true;
    for (let next = 0; next < nodes.length; next++) {
      if (visited[next] || next === best) continue;
      if (!segmentFree(nodes[best], nodes[next], obstacles, true)) continue;
      const candidate = dist[best] + distance(nodes[best], nodes[next]);
      if (candidate < dist[next]) {
        dist[next] = candidate;
        prev[next] = best;
      }
    }
  }

  if (prev[goalIndex] === -1) return [start, goal];
  const path: Point[] = [];
  for (let at = goalIndex; at !== -1; at = prev[at]) path.push(nodes[at]);
  return path.reverse();
}

export function buildPreviewSimPlan(
  smartObject: SmartObjectDef,
  slotId: string,
  furnitureBox: Box3,
  rng: () => number = Math.random,
): PreviewSimPlan {
  const slotDef = smartObject.slots.find(item => item.slotId === slotId) ?? smartObject.slots[0];
  if (!slotDef) throw new Error(`Aucun slot disponible sur ${smartObject.id}`);
  const obstaclePoly = buildPreviewObstaclePolygon(furnitureBox);
  const inflatedPoly = inflate(obstaclePoly, PREVIEW_SOFA_CLEARANCE_RADIUS);
  const slot = resolvePreviewSmartObjectSlot(smartObject, slotDef, obstaclePoly);
  const { point: spawn, yaw: spawnYaw } = pickRandomSpawnAround(inflatedPoly, rng);
  const path = planLocalPathAroundObstacle(spawn, slot.approach, inflatedPoly);
  return {
    smartObject,
    slot,
    obstaclePoly,
    inflatedPoly,
    spawn,
    spawnYaw,
    path,
    spawnDistanceCm: Math.round(distance(spawn, slot.approach)),
  };
}
