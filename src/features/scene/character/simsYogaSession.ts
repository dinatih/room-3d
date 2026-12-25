import type { AgentInstruction } from '../ai/aiTypes';
import { isAgentDestinationFree } from '../ai/agent/agentAvoidance';
import { distance, insideObstacle, type Point } from '../ai/navigation/geometry';
import { getWalkableGroundY } from '../ai/navigation/groundElevation';
import type { NavigationGraph } from '../ai/navigation/pathfindingClient';
import { getAnimationsByTags } from '../animations/animationResolver';
import type { AnimationDefinition } from '../animations/animationRegistry';
import { NEIGHBOR_OFFSETS } from '../environmentData';
import { useSceneStore } from '../store/useSceneStore';
import { ROOM_NORTH_WALL, ROOM_SOUTH_WALL, ROOM_W, WALL_THICKNESS } from '../wallData';
import { drawWithoutReplacement } from './simsSmartLeisure';
import type { StudioSimId } from './simsProfiles';

const YOGA_SESSION_WAIT = 'sims-yoga-session';
const POSES_PER_SESSION = 6;
const MAX_YOGA_PARTICIPANTS = 3;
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

let cachedYogaPool: TimedPose[] | undefined;

function getYogaPool(): TimedPose[] {
  if (cachedYogaPool) return cachedYogaPool;
  const pool = getAnimationsByTags('yoga').filter((def): def is TimedPose => {
    if (!def.path.endsWith('.aurig.glb')) return false;
    if (typeof def.duration !== 'number' || !Number.isFinite(def.duration) || def.duration <= 0) {
      throw new Error(`Durée invalide pour la posture de yoga : ${def.id}`);
    }
    return true;
  });
  if (!pool.length) throw new Error('Aucune animation de yoga auRig disponible');
  cachedYogaPool = pool;
  return pool;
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
const YOGA_MIN_MAT_DISTANCE = Math.min(
  distance(YOGA_ROOM_CANDIDATES[0], YOGA_ROOM_CANDIDATES[1]),
  distance(YOGA_ROOM_CANDIDATES[0], YOGA_ROOM_CANDIDATES[2]),
  distance(YOGA_ROOM_CANDIDATES[1], YOGA_ROOM_CANDIDATES[2]),
) - 1;

export const isYogaRoomVisible = () => useSceneStore.getState().layers.neighbors;

export type YogaJoinResult = {
  spot: Point;
  rotY: number;
  initialPoseId: string;
};

export type YogaSample =
  | { done: true; withOthers: boolean }
  | { done: false; pose: TimedPose; poseTime: number; nextPose?: TimedPose; count: number };

type YogaParticipant = {
  spot: Point;
  rotY: number;
  lag: number;
  arrived: boolean;
  withOthers: boolean;
};

type YogaSessionState = {
  poses: TimedPose[];
  totalDuration: number;
  elapsed: number;
  started: boolean;
  participants: Map<StudioSimId, YogaParticipant>;
};

export function yogaSessionRoute(spot: Point, rotY: number): AgentInstruction[] {
  const targetPos: [number, number, number] = [spot.x, getWalkableGroundY(spot.x, spot.z), spot.z];
  return [
    { type: 'MOVE_TO', targetPos },
    { type: 'WAIT', targetPos, rotY, animation: YOGA_SESSION_WAIT, waitForAnimation: true },
  ];
}

function createFreshSession(): YogaSessionState {
  const poses = drawWithoutReplacement(getYogaPool(), POSES_PER_SESSION);
  const totalDuration = poses.reduce((sum, pose) => sum + pose.duration, 0);
  return { poses, totalDuration, elapsed: 0, started: false, participants: new Map() };
}

function findYogaSpot(
  actor: StudioSimId,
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
    if (taken.some(other => distance(candidate, other) < YOGA_MIN_MAT_DISTANCE)) continue;
    if (insideObstacle(candidate, graph.obstacles)) continue;
    if (!isAgentDestinationFree(actor, candidate)) continue;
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

  const ensureSession = () => {
    if (!session) session = createFreshSession();
    return session;
  };

  return {
    join(actor: StudioSimId, start: Point, graph: NavigationGraph): YogaJoinResult | undefined {
      if (!isYogaRoomVisible()) return undefined;
      // Leave any stale reservation for this actor before picking a fresh spot.
      session?.participants.delete(actor);
      if (session && !session.participants.size) session = undefined;
      // Start a fresh class when the current one is already on its final pose.
      const joinExisting = session && (!session.started || session.elapsed < session.totalDuration - session.poses[session.poses.length - 1].duration);
      const current = joinExisting ? session! : undefined;
      if (current && current.participants.size >= MAX_YOGA_PARTICIPANTS) return undefined;
      const taken = current ? [...current.participants.values()].map(p => p.spot) : [];
      const spot = findYogaSpot(actor, start, graph, taken);
      if (!spot) return undefined;

      const active = current ?? ensureSession();
      const lag = active.participants.size === 0 ? 0 : Math.random() * MAX_JOIN_LAG_SECONDS;
      const rotY = YOGA_CLASS_FACING_Y;
      active.participants.set(actor, { spot, rotY, lag, arrived: false, withOthers: active.participants.size > 0 });
      markSharedSession(active);
      const initial = poseAt(active, Math.max(0, active.elapsed - lag));
      return { spot, rotY, initialPoseId: initial.pose.id };
    },

    tick(delta: number) {
      if (!session || !session.started || !session.participants.size) return;
      session.elapsed += delta;
    },

    sample(actor: StudioSimId): YogaSample {
      if (!session) return { done: true, withOthers: false };
      let participant = session.participants.get(actor);
      if (!participant) return { done: true, withOthers: false };

      if (!participant.arrived) {
        // If the previous class ended while walking in, start a fresh class on the same spot.
        if (session.started && session.elapsed >= session.totalDuration) {
          const { spot, rotY } = participant;
          const walking = [...session.participants].filter(([id, p]) => id !== actor && !p.arrived);
          session = createFreshSession();
          participant = { spot, rotY, lag: 0, arrived: true, withOthers: walking.length > 0 };
          session.participants.set(actor, participant);
          for (const [id, other] of walking) {
            session.participants.set(id, { ...other, lag: Math.random() * MAX_JOIN_LAG_SECONDS, withOthers: true });
          }
          session.started = true;
        } else {
          participant.arrived = true;
          if (!session.started) session.started = true;
        }
        markSharedSession(session);
      }

      const classTime = Math.max(0, session.elapsed - participant.lag);
      if (classTime >= session.totalDuration) {
        return { done: true, withOthers: participant.withOthers };
      }

      const { pose, poseTime, nextPose } = poseAt(session, classTime);
      return { done: false, pose, poseTime, nextPose, count: session.participants.size };
    },

    leave(actor: StudioSimId) {
      if (!session) return;
      session.participants.delete(actor);
      if (!session.participants.size) session = undefined;
    },

    participantCount(): number {
      return session?.participants.size ?? 0;
    },
  };
}

export type SimsYogaSession = ReturnType<typeof createSimsYogaSession>;
