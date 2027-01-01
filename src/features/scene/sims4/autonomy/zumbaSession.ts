import type { SimInstruction } from '../objects/types';
import { isSimDestinationFree } from '../routing/avoidance';
import { eglantineGardenBounds, gardenNorthWallZ } from '../routing/destinations';
import { distance, insideObstacle, type Point } from '../routing/geometry';
import { getWalkableGroundY } from '../routing/groundElevation';
import type { NavigationGraph } from '../routing/pathfindingClient';
import { ZUMBA_DEFINITIONS } from '../../animations/zumbaManifest';
import type { AnimationDefinition } from '../../animations/animationRegistry';
import { YOGA_MAT_LENGTH, YOGA_MAT_WIDTH } from '../objects/YogaMats';
import { drawWithoutReplacement } from './autonomousInteractions';
import type { SimId } from './simInfo';

const ZUMBA_SESSION_WAIT = 'sims-zumba-session';
/** Subtle random lag (seconds) so participants move more or less together. */
const MAX_JOIN_LAG_SECONDS = 1.4;
/** Face South (+Z) toward the studio window wall so the whole class reads clearly. */
const ZUMBA_CLASS_FACING_Y = 0;
const MAX_PARTICIPANTS = 4;
/** Derived from mat geometry (cm) with room for jumping-jacks & floor exercises. */
const ZUMBA_SPOT_STEP_X = YOGA_MAT_WIDTH * 2.5;
const ZUMBA_SPOT_STEP_Z = YOGA_MAT_LENGTH * 1.25;
const ZUMBA_INSET_X = YOGA_MAT_WIDTH;
const ZUMBA_INSET_Z = YOGA_MAT_LENGTH * 0.65;

export type ZumbaSessionMode = 'standard' | 'extended';

type ZumbaParticipant = {
  spot: Point;
  lag: number;
  arrived: boolean;
  withOthers: boolean;
};

type ZumbaSessionState = {
  mode: ZumbaSessionMode;
  clips: AnimationDefinition[];
  totalDuration: number;
  elapsed: number;
  started: boolean;
  participants: Map<SimId, ZumbaParticipant>;
};

export type ZumbaMatSpot = {
  actorId: SimId;
  spot: Point;
  rotY: number;
};

export type ZumbaJoinResult = {
  spot: Point;
  rotY: number;
  initialClipId: string;
  mode: ZumbaSessionMode;
};

export type ZumbaSample =
  | { done: true; withOthers: boolean; mode: ZumbaSessionMode }
  | { done: false; clip: AnimationDefinition; clipTime: number; nextClip?: AnimationDefinition; count: number; mode: ZumbaSessionMode };

function requireByTag(tag: string): AnimationDefinition[] {
  const matches = ZUMBA_DEFINITIONS.filter(def => def.tags.includes(tag));
  if (!matches.length) throw new Error(`Aucun clip Zumba pour le tag : ${tag}`);
  return matches;
}

function requireById(id: string): AnimationDefinition {
  const clip = ZUMBA_DEFINITIONS.find(def => def.id === id);
  if (!clip) throw new Error(`Clip Zumba introuvable : ${id}`);
  return clip;
}

function buildPlaylist(mode: ZumbaSessionMode): AnimationDefinition[] {
  const warmup = [
    requireById('zumba-side-stretch'),
    requireById('zumba-short-jog'),
    requireById('zumba-body-twist'),
  ];
  const cardioPool = requireByTag('zumba-cardio');
  const floorPool = requireByTag('zumba-floor');
  const cooldown = requireById('zumba-side-stretch');
  const cardio = mode === 'extended'
    ? drawWithoutReplacement(cardioPool, cardioPool.length * 2)
    : drawWithoutReplacement(cardioPool, cardioPool.length);
  const floor = mode === 'extended'
    ? [...floorPool, ...floorPool]
    : [...floorPool];
  return [...warmup, ...cardio, ...floor, cooldown];
}

function createFreshSession(
  participants = new Map<SimId, ZumbaParticipant>(),
  mode: ZumbaSessionMode = Math.random() < 0.5 ? 'standard' : 'extended',
): ZumbaSessionState {
  const clips = buildPlaylist(mode);
  const totalDuration = clips.reduce((sum, clip) => sum + clip.duration, 0);
  if (!Number.isFinite(totalDuration) || totalDuration <= 0) {
    throw new Error(`Durée invalide pour la séance de Zumba (${mode})`);
  }
  return { mode, clips, totalDuration, elapsed: 0, started: false, participants };
}

function gardenMatCandidates(): Point[] {
  const bounds = eglantineGardenBounds();
  const minX = bounds.xMin + ZUMBA_INSET_X;
  const maxX = bounds.xMax - ZUMBA_INSET_X;
  const minZ = bounds.zMin + ZUMBA_INSET_Z;
  const maxZ = bounds.zMax - ZUMBA_INSET_Z;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  if (!(width > 0) || !(depth > 0)) {
    throw new Error('Dimensions du jardin d’Églantine insuffisantes pour la Zumba');
  }
  const cols = Math.max(1, Math.floor(width / ZUMBA_SPOT_STEP_X) + 1);
  const rows = Math.max(1, Math.floor(depth / ZUMBA_SPOT_STEP_Z) + 1);
  const stepX = cols > 1 ? width / (cols - 1) : 0;
  const stepZ = rows > 1 ? depth / (rows - 1) : 0;
  const centerX = (minX + maxX) / 2;
  const points: Point[] = [];
  for (let row = 0; row < rows; row++) {
    const z = rows > 1 ? minZ + row * stepZ : (minZ + maxZ) / 2;
    for (let col = 0; col < cols; col++) {
      const x = cols > 1 ? minX + col * stepX : centerX;
      if (z < gardenNorthWallZ(x) + ZUMBA_INSET_Z) continue;
      points.push({ x, z });
    }
  }
  return points;
}

const ZUMBA_GARDEN_CANDIDATES = gardenMatCandidates();

function hasMatClearance(candidate: Point, taken: readonly Point[]): boolean {
  return taken.every(other =>
    Math.abs(candidate.x - other.x) >= ZUMBA_SPOT_STEP_X - 1
    || Math.abs(candidate.z - other.z) >= ZUMBA_SPOT_STEP_Z - 1);
}

function findZumbaSpot(
  actor: SimId,
  start: Point,
  graph: NavigationGraph,
  taken: readonly Point[],
): Point | undefined {
  const bounds = eglantineGardenBounds();
  const centerX = (bounds.xMin + bounds.xMax) / 2;
  const anchor: Point = taken.length
    ? {
        x: taken.reduce((sum, p) => sum + p.x, 0) / taken.length,
        z: taken.reduce((sum, p) => sum + p.z, 0) / taken.length,
      }
    : {
        x: centerX,
        z: (gardenNorthWallZ(centerX) + bounds.zMax) / 2,
      };
  const candidates = [...ZUMBA_GARDEN_CANDIDATES].sort((a, b) => distance(a, anchor) - distance(b, anchor));
  for (const candidate of candidates) {
    if (!hasMatClearance(candidate, taken)) continue;
    if (insideObstacle(candidate, graph.obstacles)) continue;
    if (!isSimDestinationFree(actor, candidate)) continue;
    if (!graph.canReach(start, candidate)) continue;
    return candidate;
  }
  return undefined;
}

function clipAt(session: ZumbaSessionState, classTime: number): { clip: AnimationDefinition; clipTime: number; nextClip?: AnimationDefinition } {
  let remaining = classTime;
  for (let i = 0; i < session.clips.length; i++) {
    const clip = session.clips[i];
    if (remaining < clip.duration || i === session.clips.length - 1) {
      return { clip, clipTime: Math.min(remaining, clip.duration), nextClip: session.clips[i + 1] };
    }
    remaining -= clip.duration;
  }
  throw new Error('Séance de Zumba vide');
}

function markSharedSession(session: ZumbaSessionState) {
  if (session.participants.size >= 2) {
    for (const participant of session.participants.values()) participant.withOthers = true;
  }
}

export function zumbaSessionRoute(spot: Point, rotY: number): SimInstruction[] {
  const targetPos: [number, number, number] = [spot.x, getWalkableGroundY(spot.x, spot.z), spot.z];
  return [
    { type: 'MOVE_TO', targetPos },
    { type: 'WAIT', targetPos, rotY, animation: ZUMBA_SESSION_WAIT, waitForAnimation: true },
  ];
}

export function createSimsZumbaSession() {
  let session: ZumbaSessionState | undefined;
  let snapshot: readonly ZumbaMatSpot[] = [];
  const listeners = new Set<() => void>();

  const notifyParticipants = () => {
    snapshot = session
      ? [...session.participants.entries()].map(([actorId, participant]) => ({
          actorId,
          spot: participant.spot,
          rotY: ZUMBA_CLASS_FACING_Y,
        }))
      : [];
    for (const listener of listeners) listener();
  };

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    getParticipants(): readonly ZumbaMatSpot[] {
      return snapshot;
    },

    isActive(): boolean {
      return Boolean(session && session.participants.size > 0);
    },

    join(actor: SimId, start: Point, graph: NavigationGraph, preferredMode?: ZumbaSessionMode): ZumbaJoinResult | undefined {
      if (session?.participants.has(actor)) return undefined;
      const taken = session ? [...session.participants.values()].map(p => p.spot) : [];
      if (taken.length >= MAX_PARTICIPANTS) return undefined;
      const spot = findZumbaSpot(actor, start, graph, taken);
      if (!spot) return undefined;

      const active = session ??= createFreshSession(undefined, preferredMode);
      const lag = active.participants.size === 0 ? 0 : Math.random() * MAX_JOIN_LAG_SECONDS;
      active.participants.set(actor, { spot, lag, arrived: false, withOthers: active.participants.size > 0 });
      markSharedSession(active);
      notifyParticipants();
      const initial = clipAt(active, Math.max(0, active.elapsed - lag));
      return { spot, rotY: ZUMBA_CLASS_FACING_Y, initialClipId: initial.clip.id, mode: active.mode };
    },

    tick(delta: number) {
      if (!session || !session.started || !session.participants.size) return;
      session.elapsed += delta;
    },

    sample(actor: SimId): ZumbaSample | undefined {
      if (!session) return { done: true, withOthers: false, mode: 'standard' };
      const participant = session.participants.get(actor);
      if (!participant) return { done: true, withOthers: false, mode: session.mode };

      if (!participant.arrived) {
        if (session.elapsed >= session.totalDuration) {
          // Wait for remaining participants to finish before resetting the clock, keeping reserved mats.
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
        return { done: true, withOthers: participant.withOthers, mode: session.mode };
      }

      const { clip, clipTime, nextClip } = clipAt(session, classTime);
      return { done: false, clip, clipTime, nextClip, count: session.participants.size, mode: session.mode };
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

export type SimsZumbaSession = ReturnType<typeof createSimsZumbaSession>;
