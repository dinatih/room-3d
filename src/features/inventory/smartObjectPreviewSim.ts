import type { Box3 } from 'three';
import type { ObjectDefinition } from '@features/scene/sims4/objects/types';
import { getDefinedObject, getObjectDefinition, objectSlotLocalTransform } from '@features/scene/sims4/objects/definitionManager';
import { distance, inflate, pointInRing, rectangle, segmentFree, type Point, type Polygon } from '@features/scene/sims4/routing/geometry';
import { NAVIGATION_RADIUS_CM, polygonFrontApproach } from '@features/scene/sims4/routing/obstacles';
import { BED_FRAME_WIDTH } from '@features/scene/furniturePositions';
import { utakerDoubleSleepOffsets, utakerHasTopper, utakerPreviewEastX, utakerPreviewWestX, utakerSleepSurfaceName } from '@features/scene/items/utakerBedRig';

/** Inventory items supporting isolated SmartObject character simulation in preview. */
const PREVIEW_FURNITURE_SMART_OBJECTS: Record<string, string> = {
  'armrest-sofa': 'sofa-garden-east',
  'armless-sofa': 'sofa-garden-west',
  'smorkull-chair': 'chair-office',
  'bathtub': 'bathtub-garden',
};

export const PREVIEW_SOFA_CLEARANCE_RADIUS = NAVIGATION_RADIUS_CM;

export interface PreviewSmartObjectSlot {
  slotId: string;
  name: string;
  localOffset: [number, number, number];
  localRotY: number;
  approach: Point;
  hasEntryExit: boolean;
  isLounge: boolean;
  isBedSleep: boolean;
  bedSurfaceName?: ReturnType<typeof utakerSleepSurfaceName>;
  isBath: boolean;
  seatHeightCm: number;
  seatAnchor?: string;
}

export interface PreviewSimPlan {
  smartObject: ObjectDefinition;
  slot: PreviewSmartObjectSlot;
  obstaclePolys: Polygon[];
  inflatedPolys: Polygon[];
  spawn: Point;
  spawnYaw: number;
  path: Point[];
  spawnDistanceCm: number;
}

export function getPreviewSmartObject(itemId: string, actionState?: Record<string, unknown>): ObjectDefinition | undefined {
  if (itemId === 'utaker-stack') {
    const isDouble = Boolean(actionState?.['bed-double']);
    const bed = getDefinedObject(isDouble ? 'bed-double' : 'bed-west')!;
    const frameX = isDouble ? utakerPreviewEastX(true) : utakerPreviewWestX(false);
    const toStack = ([x, y, z]: [number, number, number]): [number, number, number] =>
      [x + frameX, y, z];
    return {
      ...bed,
      slots: bed.slots.map(slot => slot.seatAnchor
        ? { ...slot, offset: toStack(slot.offset!), approachOffset: toStack(slot.approachOffset!) }
        : slot),
    };
  }
  if (itemId === 'utaker-upper') return getDefinedObject('bed-west');
  if (itemId === 'utaker-lower') return getDefinedObject('bed-east');
  const objectId = PREVIEW_FURNITURE_SMART_OBJECTS[itemId];
  return objectId ? getObjectDefinition(objectId) : undefined;
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Build obstacle polygons in furniture-local XZ (splits separated Utåker beds across their gap). */
export function buildPreviewObstaclePolygons(objectId: string, box: Box3): Polygon[] {
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  const width = Math.max(1, box.max.x - box.min.x);
  const depth = Math.max(1, box.max.z - box.min.z);
  if (objectId === 'bed-west' && width > 2 * BED_FRAME_WIDTH) {
    return [
      rectangle(box.min.x + BED_FRAME_WIDTH / 2, cz, BED_FRAME_WIDTH, depth, 0),
      rectangle(box.max.x - BED_FRAME_WIDTH / 2, cz, BED_FRAME_WIDTH, depth, 0),
    ];
  }
  return [rectangle(cx, cz, width, depth, 0)];
}

/** Convert a SmartObject slot from Studio world placement into preview-local coordinates. */
export function resolvePreviewSmartObjectSlot(
  smartObject: ObjectDefinition,
  slot: ObjectDefinition['slots'][number],
  obstaclePolys: Polygon[],
  furnitureBox?: Box3,
  inflatedPolys?: Polygon[],
): PreviewSmartObjectSlot {
  let { localOffset: [localX, localY, localZ], localRotY } = objectSlotLocalTransform(smartObject, slot);
  localRotY = normalizeAngle(localRotY);

  const isBedSleep = smartObject.category === 'bed' && (slot.slotId === 'lie-down' || slot.slotId.startsWith('lie-down-'));
  const isBath = smartObject.id === 'bathtub-garden' && slot.slotId === 'native-bath';
  let approach: Point;
  let bedSurfaceName: PreviewSmartObjectSlot['bedSurfaceName'];

  if (isBedSleep) {
    // The double-bed preview exposes the east frame as its free side.
    const isDouble = smartObject.id === 'bed-double';
    const side = smartObject.id === 'bed-west' ? 'west' : 'east';
    const separatedStack = side === 'west' && furnitureBox && furnitureBox.max.x - furnitureBox.min.x > 2 * BED_FRAME_WIDTH;
    const bedCenterX = isDouble ? utakerPreviewEastX(true) : separatedStack ? utakerPreviewWestX(false) : 0;
    const surfaceX = bedCenterX + (isDouble ? 0 : (side === 'east' ? 1 : -1) * BED_FRAME_WIDTH / 6);
    const hasTopper = utakerHasTopper(side, isDouble);
    const surfaceZ = hasTopper ? -22 : 22;
    const bedYaw = hasTopper ? Math.PI : 0;
    const cos = Math.cos(bedYaw);
    const sin = Math.sin(bedYaw);
    const standingZ = -35 + (isDouble ? utakerDoubleSleepOffsets(slot.slotId, side).approachZ : 0);
    approach = {
      x: surfaceX + (-80.58) * cos + standingZ * sin,
      z: surfaceZ - (-80.58) * sin + standingZ * cos,
    };
    if (separatedStack) localX += bedCenterX;
    localRotY = normalizeAngle(bedYaw + Math.PI / 2);
    bedSurfaceName = utakerSleepSurfaceName(side);
  } else if (isBath) {
    approach = { x: localX, z: localZ };
  } else if (slot.seatAnchor) {
    if (!slot.approachOffset) throw new Error(`Repère d’approche introuvable · ${slot.seatAnchor}`);
    approach = { x: slot.approachOffset[0], z: slot.approachOffset[2] };
  } else {
    const rawApproach = polygonFrontApproach([obstaclePolys[0]], { x: localX, z: localZ }, localRotY)
      ?? { x: localX + Math.sin(localRotY) * 60, z: localZ + Math.cos(localRotY) * 60 };
    approach = inflatedPolys?.some(poly => pointInRing(rawApproach, poly))
      ? (polygonFrontApproach(inflatedPolys, { x: localX, z: localZ }, localRotY, 2) ?? rawApproach)
      : rawApproach;
  }

  return {
    slotId: slot.slotId,
    name: slot.name,
    localOffset: [localX, localY, localZ],
    localRotY,
    approach,
    hasEntryExit: Boolean(slot.entryAnimation || slot.exitAnimation),
    isLounge: slot.slotId === 'lounge',
    isBedSleep,
    bedSurfaceName,
    isBath,
    seatHeightCm: isBath ? 0 : (slot.seatY ?? 45),
    seatAnchor: slot.seatAnchor,
  };
}

/** Pick a random free spawn position and orientation around the inflated furniture footprints. */
export function pickRandomSpawnAround(
  inflatedPolys: Polygon[],
  rng: () => number = Math.random,
): { point: Point; yaw: number } {
  const maxRadius = Math.max(...inflatedPolys.flat().map(p => Math.hypot(p.x, p.z)), 40);
  for (let attempt = 0; attempt < 24; attempt++) {
    const theta = rng() * Math.PI * 2;
    const dist = maxRadius + 30 + rng() * 65;
    const candidate = { x: Math.cos(theta) * dist, z: Math.sin(theta) * dist };
    if (!inflatedPolys.some(poly => pointInRing(candidate, poly))) {
      return { point: candidate, yaw: normalizeAngle((rng() * 2 - 1) * Math.PI) };
    }
  }
  const fallbackDist = maxRadius + 55;
  return { point: { x: 0, z: fallbackDist }, yaw: Math.PI };
}

/** Shortest visibility-graph path from start to goal avoiding inflated convex obstacles. */
export function planLocalPathAroundObstacle(start: Point, goal: Point, inflatedPolys: Polygon[]): Point[] {
  const obstacles = inflatedPolys.map(poly => [poly]);
  if (segmentFree(start, goal, obstacles, true)) return [start, goal];
  const nodes: Point[] = [start, ...inflatedPolys.flat(), goal];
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
  smartObject: ObjectDefinition,
  slotId: string,
  furnitureBox: Box3,
  rng: () => number = Math.random,
): PreviewSimPlan {
  const slotDef = smartObject.slots.find(item => item.slotId === slotId) ?? smartObject.slots[0];
  if (!slotDef) throw new Error(`Aucun slot disponible sur ${smartObject.id}`);
  const obstaclePolys = buildPreviewObstaclePolygons(smartObject.id, furnitureBox);
  const comfortPolys = obstaclePolys.map(poly => inflate(poly, PREVIEW_SOFA_CLEARANCE_RADIUS));
  const slot = resolvePreviewSmartObjectSlot(smartObject, slotDef, obstaclePolys, furnitureBox, comfortPolys);
  // An authored sleep mark can fit in the aisle with body clearance while
  // falling inside the preferred clearance around the mattress.
  const inflatedPolys = slot.isBedSleep && comfortPolys.some(poly => pointInRing(slot.approach, poly))
    ? obstaclePolys.map(poly => inflate(poly, NAVIGATION_RADIUS_CM))
    : comfortPolys;
  const { point: spawn, yaw: spawnYaw } = pickRandomSpawnAround(inflatedPolys, rng);
  const path = planLocalPathAroundObstacle(spawn, slot.approach, inflatedPolys);
  return {
    smartObject,
    slot,
    obstaclePolys,
    inflatedPolys,
    spawn,
    spawnYaw,
    path,
    spawnDistanceCm: Math.round(distance(spawn, slot.approach)),
  };
}
