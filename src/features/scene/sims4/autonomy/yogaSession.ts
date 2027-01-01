import type { SimInstruction } from '../objects/types';
import { isSimDestinationFree } from '../routing/avoidance';
import { distance, insideObstacle, type Point } from '../routing/geometry';
import { getWalkableGroundY } from '../routing/groundElevation';
import type { NavigationGraph } from '../routing/pathfindingClient';
import { getAnimationsByTags } from '../../animations/animationResolver';
import type { AnimationDefinition } from '../../animations/animationRegistry';
import { NEIGHBOR_OFFSETS } from '../../environmentData';
import { useSceneStore } from '../../store/useSceneStore';
import { ROOM_NORTH_WALL, ROOM_SOUTH_WALL, ROOM_W, WALL_THICKNESS } from '../../wallData';
import { drawWithoutReplacement } from './autonomousInteractions';
import type { SimId } from './simInfo';

const YOGA_SESSION_WAIT = 'sims-yoga-session';
const POSES_PER_SESSION = 6;
/** Wall insets (cm) inside Églantine's 296 × 385 cm clear room for a spacious 3-mat triangle. */
const YOGA_WALL_INSET_X = 55;
const YOGA_WALL_INSET_Z = 95;
/** Subtle random lag (seconds) so participants move more or less together. */
const MAX_JOIN_LAG_SECONDS = 1.4;
const YOGA_CLASS_FACING_Y = 0;

const EGLANTINE = NEIGHBOR_OFFSETS[0];
const YOGA_ROOM_BOUNDS = {
  minX: EGLANTINE.x + WALL_THICKNESS,
  maxX: EGLANTINE.x + ROOM_W - WALL_THICKNESS,
  minZ: EGLANTINE.z + ROOM_NORTH_WALL + WALL_THICKNESS,
  maxZ: EGLANTINE.z + ROOM_SOUTH_WALL - WALL_THICKNESS,
};

type TimedPose = AnimationDefinition & { duration: number };

const POSE_TAG_PREFIX = 'yoga-pose-';
const CORPSE_LOOP_REPEATS = { awake: 4, sleep: 6 } as const;

let cachedYogaGroups: TimedPose[][] | undefined;

function timedClips(tags: string[]): TimedPose[] {
  return getAnimationsByTags(tags).filter((def): def is TimedPose => {
    if (!def.path.endsWith('.aurig.glb')) return false;
    if (typeof def.duration !== 'number' || !Number.isFinite(def.duration) || def.duration <= 0) {
      throw new Error(`Durée invalide pour la posture de yoga : ${def.id}`);
    }
    return true;
  });
}

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function corpseRoutine(): TimedPose[] {
  const mode = Math.random() < 0.5 ? 'sleep' : 'awake';
  const step = (phase: string) => {
    const clips = timedClips([`yoga-corpse-${phase}`, `yoga-${mode}`]);
    if (clips.length !== 1) throw new Error(`Savasana : une animation attendue pour ${phase} (${mode}), trouvé ${clips.length}`);
    return clips[0];
  };
  const loop = step('loop');
  return [step('start'), ...Array.from({ length: CORPSE_LOOP_REPEATS[mode] }, () => loop), step('stop')];
}

function getYogaGroups(): TimedPose[][] {
  if (cachedYogaGroups) return cachedYogaGroups;
  const groups = new Map<string, TimedPose[]>();
  for (const clip of timedClips(['yoga'])) {
    const tag = clip.tags.find(t => t.startsWith(POSE_TAG_PREFIX));
    const key = tag ?? clip.id;
    const variants = groups.get(key);
    if (variants) variants.push(clip);
    else groups.set(key, [clip]);
  }
  if (groups.size < POSES_PER_SESSION - 1) throw new Error('Nombre de postures de yoga insuffisant');
  return cachedYogaGroups = [...groups.values()];
}

function yogaRoomCandidates(): Point[] {
  const left = YOGA_ROOM_BOUNDS.minX + YOGA_WALL_INSET_X;
  const right = YOGA_ROOM_BOUNDS.maxX - YOGA_WALL_INSET_X;
  const north = YOGA_ROOM_BOUNDS.minZ + YOGA_WALL_INSET_Z;
  const south = YOGA_ROOM_BOUNDS.maxZ - YOGA_WALL_INSET_Z;
  const centerX = (left + right) / 2;
  // Balanced triangle filling the room: 186 cm side-to-side, ~216 cm front-to-corners, ~65/105 cm wall clearance.
  return [
    { x: centerX, z: south },
    { x: left, z: north },
    { x: right, z: north },
  ];
}

const YOGA_ROOM_CANDIDATES = yogaRoomCandidates();

export const isYogaRoomVisible = () => useSceneStore.getState().layers.neighbors;

export type YogaJoinResult = {
  spot: Point;
  rotY: number;
  initialPoseId: string;
};

export type YogaMatSpot = {
  actorId: SimId;
  spot: Point;
  rotY: number;
};

export type YogaSample =
  | { done: true; withOthers: boolean }
  | { done: false; pose: TimedPose; poseTime: number; nextPose?: TimedPose; count: number };

type YogaParticipant = {
  spot: Point;
  lag: number;
  arrived: boolean;
  withOthers: boolean;
};

type YogaSessionState = {
  poses: TimedPose[];
  totalDuration: number;
  elapsed: number;
  started: boolean;
  participants: Map<SimId, YogaParticipant>;
};

export function yogaSessionRoute(spot: Point, rotY: number): SimInstruction[] {
  const targetPos: [number, number, number] = [spot.x, getWalkableGroundY(spot.x, spot.z), spot.z];
  return [
    { type: 'MOVE_TO', targetPos },
    { type: 'WAIT', targetPos, rotY, animation: YOGA_SESSION_WAIT, waitForAnimation: true },
  ];
}

function createFreshSession(participants = new Map<SimId, YogaParticipant>()): YogaSessionState {
  const poses = drawWithoutReplacement(getYogaGroups(), POSES_PER_SESSION - 1).map(pickRandom);
  poses.push(...corpseRoutine());
  const totalDuration = poses.reduce((sum, pose) => sum + pose.duration, 0);
  return { poses, totalDuration, elapsed: 0, started: false, participants };
}

function findYogaSpot(
  actor: SimId,
  start: Point,
  graph: NavigationGraph,
  taken: readonly Point[],
): Point | undefined {
  const anchor: Point = taken.length
    ? {
        x: taken.reduce((sum, p) => sum + p.x, 0) / taken.length,
        z: taken.reduce((sum, p) => sum + p.z, 0) / taken.length,
      }
    : {
        x: (YOGA_ROOM_BOUNDS.minX + YOGA_ROOM_BOUNDS.maxX) / 2,
        z: (YOGA_ROOM_BOUNDS.minZ + YOGA_ROOM_BOUNDS.maxZ) / 2,
      };
  const candidates = [...YOGA_ROOM_CANDIDATES].sort((a, b) => distance(a, anchor) - distance(b, anchor));
  for (const candidate of candidates) {
    if (taken.includes(candidate)) continue;
    if (insideObstacle(candidate, graph.obstacles)) continue;
    if (!isSimDestinationFree(actor, candidate)) continue;
    if (!graph.canReach(start, candidate)) continue;
    return candidate;
  }
  return undefined;
}

function poseAt(session: YogaSessionState, classTime: number): { pose: TimedPose; poseTime: number; nextPose?: TimedPose } {
  let remaining = classTime;
  for (let i = 0; i < session.poses.length; i++) {
    const pose = session.poses[i];
    if (remaining < pose.duration || i === session.poses.length - 1) {
      return { pose, poseTime: Math.min(remaining, pose.duration), nextPose: session.poses[i + 1] };
    }
    remaining -= pose.duration;
  }
  throw new Error('Séance de yoga vide');
}

function markSharedSession(session: YogaSessionState) {
  if (session.participants.size >= 2) {
    for (const participant of session.participants.values()) participant.withOthers = true;
  }
}

export function createSimsYogaSession() {
  let session: YogaSessionState | undefined;
  let snapshot: readonly YogaMatSpot[] = [];
  const listeners = new Set<() => void>();

  const notifyParticipants = () => {
    snapshot = session
      ? [...session.participants.entries()].map(([actorId, participant]) => ({
          actorId,
          spot: participant.spot,
          rotY: YOGA_CLASS_FACING_Y,
        }))
      : [];
    for (const listener of listeners) listener();
  };

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    getParticipants(): readonly YogaMatSpot[] {
      return snapshot;
    },

    join(actor: SimId, start: Point, graph: NavigationGraph): YogaJoinResult | undefined {
      if (!isYogaRoomVisible() || session?.participants.has(actor)) return undefined;
      const taken = session ? [...session.participants.values()].map(p => p.spot) : [];
      if (taken.length === YOGA_ROOM_CANDIDATES.length) return undefined;
      const spot = findYogaSpot(actor, start, graph, taken);
      if (!spot) return undefined;

      const active = session ??= createFreshSession();
      const lag = active.participants.size === 0 ? 0 : Math.random() * MAX_JOIN_LAG_SECONDS;
      active.participants.set(actor, { spot, lag, arrived: false, withOthers: active.participants.size > 0 });
      markSharedSession(active);
      notifyParticipants();
      const initial = poseAt(active, Math.max(0, active.elapsed - lag));
      return { spot, rotY: YOGA_CLASS_FACING_Y, initialPoseId: initial.pose.id };
    },

    tick(delta: number) {
      if (!session || !session.started || !session.participants.size) return;
      session.elapsed += delta;
    },

    sample(actor: SimId): YogaSample | undefined {
      if (!session) return { done: true, withOthers: false };
      const participant = session.participants.get(actor);
      if (!participant) return { done: true, withOthers: false };

      if (!participant.arrived) {
        if (session.elapsed >= session.totalDuration) {
          // Wait for the last poses to finish before resetting the clock, keeping every reserved spot.
          if ([...session.participants.values()].some(p => p.arrived)) return undefined;
          session = createFreshSession(session.participants);
          for (const [id, other] of session.participants) {
            other.lag = id === actor ? 0 : Math.random() * MAX_JOIN_LAG_SECONDS;
            other.withOthers = false;
          }
        }
        participant.arrived = true;
        session.started = true;
        markSharedSession(session);
      }

      const classTime = Math.max(0, session.elapsed - participant.lag);
      if (classTime >= session.totalDuration) {
        return { done: true, withOthers: participant.withOthers };
      }

      const { pose, poseTime, nextPose } = poseAt(session, classTime);
      return { done: false, pose, poseTime, nextPose, count: session.participants.size };
    },

    leave(actor: SimId) {
      if (!session || !session.participants.delete(actor)) return;
      if (!session.participants.size) session = undefined;
      notifyParticipants();
    },

    participantCount(): number {
      return session?.participants.size ?? 0;
    },
  };
}

export type SimsYogaSession = ReturnType<typeof createSimsYogaSession>;
