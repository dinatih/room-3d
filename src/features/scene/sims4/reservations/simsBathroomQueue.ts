import type { AgentInstruction } from '../objects/aiTypes';
import { isAgentDestinationFree } from '../routing/avoidance';
import { distance, insideObstacle, type Point } from '../routing/geometry';
import { getWalkableGroundY } from '../routing/groundElevation';
import { getAgentProfile } from '../routing/obstacles';
import type { NavigationGraph } from '../routing/pathfindingClient';
import { ROOM_CAPACITIES } from './occupancyManager';
import { NEIGHBOR_OFFSETS } from '../../environmentData';
import { useSceneStore } from '../../store/useSceneStore';
import { CORRIDOR_EAST_WALL, CORRIDOR_NORTH_WALL, DiagWall } from '../../wallData';
import type { InteractionActivity } from '../interactions/simsInteractions';
import type { StudioSimId } from '../autonomy/simsProfiles';

export type BathroomId = 'main' | 'eglantine';

const QUEUE_CAPACITY = ROOM_CAPACITIES.corridor;
const QUEUE_WALL_OFFSET = 30;
const QUEUE_NORTH_MARGIN = 20;
const QUEUE_SOUTH_MARGIN = 25;
const QUEUE_FACING_Y = -Math.PI / 2;

const BATHROOM_ACTIVITIES = new Set<InteractionActivity>([
  'toilet',
  'shower',
  'hands',
  'teeth',
  'mirror',
  'shaveFace',
  'cleanToilet',
  'cleanBasin',
  'cleanShower',
]);

export function isBathroomActivity(activity: InteractionActivity): boolean {
  return BATHROOM_ACTIVITIES.has(activity);
}

export function bathroomForObjectId(objectId?: string): BathroomId | undefined {
  if (objectId === 'toilet' || objectId === 'vasque-sdb' || objectId === 'shower') return 'main';
  if (objectId === 'eglantine-toilet' || objectId === 'eglantine-vasque-sdb' || objectId === 'eglantine-shower') return 'eglantine';
  return undefined;
}

function buildCorridorSpots(offsetX: number, offsetZ: number): Point[] {
  const localX = CORRIDOR_EAST_WALL - QUEUE_WALL_OFFSET;
  const diagZ = DiagWall.A.z + (localX - DiagWall.A.x) * DiagWall.slope;
  const startZ = diagZ - QUEUE_SOUTH_MARGIN;
  const endZ = CORRIDOR_NORTH_WALL + QUEUE_NORTH_MARGIN;
  const spots: Point[] = [];
  for (let i = 0; i < QUEUE_CAPACITY; i++) {
    const t = QUEUE_CAPACITY > 1 ? i / (QUEUE_CAPACITY - 1) : 0;
    spots.push({
      x: localX + offsetX,
      z: startZ + (endZ - startZ) * t + offsetZ,
    });
  }
  return spots;
}

const CORRIDOR_SPOTS: Record<BathroomId, Point[]> = {
  main: buildCorridorSpots(0, 0),
  eglantine: buildCorridorSpots(NEIGHBOR_OFFSETS[0].x, NEIGHBOR_OFFSETS[0].z),
};

export interface BathroomQueueSlot {
  bathroom: BathroomId;
  index: number;
  size: number;
  spot: Point;
  rotY: number;
}

export function bathroomQueueReason(slot: BathroomQueueSlot, label: string): string {
  const where = slot.bathroom === 'eglantine' ? ' · Églantine' : '';
  return `File d’attente SDB${where} (${slot.index + 1}/${slot.size}) · ${label}`;
}

export function bathroomQueueRoute(
  actor: StudioSimId,
  slot: BathroomQueueSlot,
  start: Point,
  graph: NavigationGraph,
  idleClip: string,
  waitSeconds: number,
): AgentInstruction[] | undefined {
  const arriveRadius = getAgentProfile(actor).radius * 2;
  if (distance(start, slot.spot) <= arriveRadius) {
    return [{
      type: 'WAIT',
      targetPos: [slot.spot.x, getWalkableGroundY(slot.spot.x, slot.spot.z), slot.spot.z],
      rotY: slot.rotY,
      animation: idleClip,
      duration: waitSeconds,
    }];
  }
  if (insideObstacle(slot.spot, graph.obstacles) || !isAgentDestinationFree(actor, slot.spot)) return undefined;
  if (!graph.canReach(start, slot.spot)) return undefined;
  const targetPos: [number, number, number] = [slot.spot.x, getWalkableGroundY(slot.spot.x, slot.spot.z), slot.spot.z];
  return [
    { type: 'MOVE_TO', targetPos },
    { type: 'WAIT', targetPos, rotY: slot.rotY, animation: idleClip, duration: waitSeconds },
  ];
}

export function createSimsBathroomQueue() {
  const queues: Record<BathroomId, StudioSimId[]> = {
    main: [],
    eglantine: [],
  };

  const locate = (actor: StudioSimId): { bathroom: BathroomId; index: number } | undefined => {
    for (const bathroom of ['main', 'eglantine'] as const) {
      const index = queues[bathroom].indexOf(actor);
      if (index >= 0) return { bathroom, index };
    }
    return undefined;
  };

  const toSlot = (bathroom: BathroomId, index: number): BathroomQueueSlot => ({
    bathroom,
    index,
    size: QUEUE_CAPACITY,
    spot: CORRIDOR_SPOTS[bathroom][index],
    rotY: QUEUE_FACING_Y,
  });

  return {
    enqueue(actor: StudioSimId, preferred?: BathroomId): BathroomQueueSlot | undefined {
      const existing = locate(actor);
      if (existing) {
        if (!preferred || existing.bathroom === preferred) return toSlot(existing.bathroom, existing.index);
        queues[existing.bathroom].splice(existing.index, 1);
      }

      const available: BathroomId[] = useSceneStore.getState().layers.neighbors
        ? ['main', 'eglantine']
        : ['main'];
      const candidates = preferred && available.includes(preferred)
        ? [preferred, ...available.filter(id => id !== preferred)]
        : [...available].sort((a, b) => queues[a].length - queues[b].length);

      for (const bathroom of candidates) {
        if (queues[bathroom].length < QUEUE_CAPACITY) {
          queues[bathroom].push(actor);
          return toSlot(bathroom, queues[bathroom].length - 1);
        }
      }
      return undefined;
    },

    leave(actor: StudioSimId) {
      for (const bathroom of ['main', 'eglantine'] as const) {
        const index = queues[bathroom].indexOf(actor);
        if (index >= 0) queues[bathroom].splice(index, 1);
      }
    },

    slotOf(actor: StudioSimId): BathroomQueueSlot | undefined {
      const existing = locate(actor);
      return existing ? toSlot(existing.bathroom, existing.index) : undefined;
    },
  };
}

export type SimsBathroomQueue = ReturnType<typeof createSimsBathroomQueue>;
