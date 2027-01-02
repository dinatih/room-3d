import type { SimInstruction } from '../objects/types';
import { isSimDestinationFree } from '../routing/avoidance';
import { studioGardenBounds } from '../routing/destinations';
import { distance, insideObstacle, type Point } from '../routing/geometry';
import { getWalkableGroundY } from '../routing/groundElevation';
import type { NavigationGraph } from '../routing/pathfindingClient';
import { SALSA_PAIRS, type SalsaPairDefinition } from '../../animations/salsaManifest';
import { drawWithoutReplacement } from './autonomousInteractions';
import type { createRelationships } from './relationships';
import type { SimId } from './simInfo';

const SALSA_SESSION_WAIT = 'sims-salsa-session';
const MAX_COUPLES = 2;
/** Couple axis aligns along Z so both couples can stand side by side along X inside the garden. */
const SALSA_CLASS_YAW = 0;
/** Clearances derived from Salsa root-motion extents (X max ±61 cm, Z max ±213 cm). */
const SALSA_COUPLE_STEP_X = 180;
const SALSA_COUPLE_STEP_Z = 360;
const SALSA_INSET_X = 65;
const SALSA_INSET_Z = 100;
const SALSA_GRID_STEP = 60;

export type SalsaSessionMode = 'standard' | 'extended';
export type SalsaRole = 'a' | 'b';

type SalsaCouple = {
  origin: Point;
  yaw: number;
  leader: SimId;
  partner?: SimId;
  leaderArrived: boolean;
  partnerArrived: boolean;
  leaderLeft: boolean;
  partnerLeft: boolean;
  elapsed: number;
  started: boolean;
  aborted: boolean;
  completed: boolean;
  metRecorded: boolean;
  mode: SalsaSessionMode;
  pairs: SalsaPairDefinition[];
  totalDuration: number;
};

export type SalsaJoinResult = {
  spot: Point;
  rotY: number;
  role: SalsaRole;
  initialClipId: string;
  mode: SalsaSessionMode;
  partner?: SimId;
  openedNewCouple: boolean;
};

export type SalsaSample =
  | { done: true; aborted: boolean; mode: SalsaSessionMode; partner?: SimId }
  | {
      done: false;
      waitingForPartner: boolean;
      clipId: string;
      nextClipId?: string;
      label: string;
      clipTime: number;
      spot: { x: number; y: number; z: number };
      rotY: number;
      partner?: SimId;
      coupleCount: number;
      mode: SalsaSessionMode;
    };

function requirePairById(id: string): SalsaPairDefinition {
  const pair = SALSA_PAIRS.find(item => item.id === id);
  if (!pair) throw new Error(`Figure de salsa introuvable : ${id}`);
  return pair;
}

function requirePairsByTag(tag: string): SalsaPairDefinition[] {
  const matches = SALSA_PAIRS.filter(item => item.tags.includes(tag));
  if (!matches.length) throw new Error(`Aucune figure de salsa pour le tag : ${tag}`);
  return matches;
}

function worldMark(origin: Point, yaw: number, offset: [number, number, number]): { x: number; y: number; z: number } {
  const [dx, dy, dz] = offset;
  const x = origin.x + dx * Math.cos(yaw) + dz * Math.sin(yaw);
  const z = origin.z - dx * Math.sin(yaw) + dz * Math.cos(yaw);
  return { x, y: getWalkableGroundY(x, z) + dy, z };
}

function buildPlaylist(mode: SalsaSessionMode): SalsaPairDefinition[] {
  const idle = requirePairById('salsa-idle');
  const warmup = requirePairById('salsa-move-4');
  const figurePool = requirePairsByTag('salsa-figure');
  const climax = requirePairById('salsa-overhead');
  const outro = requirePairById('salsa-get-out');
  const firstPass = drawWithoutReplacement(figurePool, figurePool.length);
  const figures = mode === 'extended'
    ? [...firstPass, idle, ...drawWithoutReplacement(figurePool, figurePool.length)]
    : firstPass;
  return [idle, warmup, ...figures, climax, outro];
}

function createCouple(
  origin: Point,
  leader: SimId,
  mode: SalsaSessionMode,
  pairs: SalsaPairDefinition[],
): SalsaCouple {
  const totalDuration = pairs.reduce((sum, pair) => sum + pair.duration, 0);
  if (!Number.isFinite(totalDuration) || totalDuration <= 0) {
    throw new Error(`Durée invalide pour le cours de salsa (${mode})`);
  }
  return {
    origin,
    yaw: SALSA_CLASS_YAW,
    leader,
    leaderArrived: false,
    partnerArrived: false,
    leaderLeft: false,
    partnerLeft: false,
    elapsed: 0,
    started: false,
    aborted: false,
    completed: false,
    metRecorded: false,
    mode,
    pairs,
    totalDuration,
  };
}

function gardenOriginCandidates(): Point[] {
  const bounds = studioGardenBounds();
  const minX = bounds.xMin + SALSA_INSET_X;
  const maxX = bounds.xMax - SALSA_INSET_X;
  const minZ = bounds.zMin + SALSA_INSET_Z;
  const maxZ = bounds.zMax - SALSA_INSET_Z;
  if (!(maxX >= minX) || !(maxZ >= minZ)) {
    throw new Error('Dimensions du jardin insuffisantes pour le cours de salsa');
  }
  const cols = Math.max(1, Math.floor((maxX - minX) / SALSA_GRID_STEP) + 1);
  const rows = Math.max(1, Math.floor((maxZ - minZ) / SALSA_GRID_STEP) + 1);
  const stepX = cols > 1 ? (maxX - minX) / (cols - 1) : 0;
  const stepZ = rows > 1 ? (maxZ - minZ) / (rows - 1) : 0;
  const points: Point[] = [];
  for (let row = 0; row < rows; row++) {
    const z = rows > 1 ? minZ + row * stepZ : (minZ + maxZ) / 2;
    for (let col = 0; col < cols; col++) {
      const x = cols > 1 ? minX + col * stepX : (minX + maxX) / 2;
      points.push({ x, z });
    }
  }
  return points;
}

const SALSA_GARDEN_CANDIDATES = gardenOriginCandidates();

function hasCoupleClearance(candidate: Point, taken: readonly Point[]): boolean {
  return taken.every(other =>
    Math.abs(candidate.x - other.x) >= SALSA_COUPLE_STEP_X - 1
    || Math.abs(candidate.z - other.z) >= SALSA_COUPLE_STEP_Z - 1);
}

function findSalsaOrigin(
  actor: SimId,
  start: Point,
  graph: NavigationGraph,
  taken: readonly Point[],
): Point | undefined {
  const idle = requirePairById('salsa-idle');
  const bounds = studioGardenBounds();
  const anchor: Point = taken.length
    ? {
        x: taken.reduce((sum, p) => sum + p.x, 0) / taken.length,
        z: taken.reduce((sum, p) => sum + p.z, 0) / taken.length,
      }
    : {
        x: (bounds.xMin + bounds.xMax) / 2,
        z: (bounds.zMin + bounds.zMax) / 2,
      };
  const candidates = [...SALSA_GARDEN_CANDIDATES].sort((a, b) => distance(a, anchor) - distance(b, anchor));
  for (const candidate of candidates) {
    if (!hasCoupleClearance(candidate, taken)) continue;
    if (insideObstacle(candidate, graph.obstacles)) continue;
    const markA = worldMark(candidate, SALSA_CLASS_YAW, idle.offsetA);
    const markB = worldMark(candidate, SALSA_CLASS_YAW, idle.offsetB);
    if (insideObstacle(markA, graph.obstacles) || insideObstacle(markB, graph.obstacles)) continue;
    if (!isSimDestinationFree(actor, markA) || !isSimDestinationFree(actor, markB)) continue;
    if (!graph.canReach(start, markA)) continue;
    return candidate;
  }
  return undefined;
}

function pairAt(couple: SalsaCouple, time: number): { pair: SalsaPairDefinition; clipTime: number; nextPair?: SalsaPairDefinition } {
  let remaining = time;
  for (let i = 0; i < couple.pairs.length; i++) {
    const pair = couple.pairs[i];
    if (remaining < pair.duration || i === couple.pairs.length - 1) {
      return { pair, clipTime: Math.min(remaining, pair.duration), nextPair: couple.pairs[i + 1] };
    }
    remaining -= pair.duration;
  }
  throw new Error('Chorégraphie de salsa vide');
}

function roleMark(origin: Point, yaw: number, pair: SalsaPairDefinition, role: SalsaRole) {
  const offset = role === 'a' ? pair.offsetA : pair.offsetB;
  const rot = role === 'a' ? pair.rotA : pair.rotB;
  return {
    spot: worldMark(origin, yaw, offset),
    rotY: yaw + rot,
  };
}

export function salsaSessionRoute(spot: Point, rotY: number): SimInstruction[] {
  const targetPos: [number, number, number] = [spot.x, getWalkableGroundY(spot.x, spot.z), spot.z];
  return [
    { type: 'MOVE_TO', targetPos },
    { type: 'WAIT', targetPos, rotY, animation: SALSA_SESSION_WAIT, waitForAnimation: true },
  ];
}

export function createSimsSalsaSession(relationships: ReturnType<typeof createRelationships>) {
  const couples: SalsaCouple[] = [];

  const coupleFor = (actor: SimId) => couples.find(c =>
    (c.leader === actor && !c.leaderLeft) || (c.partner === actor && !c.partnerLeft));
  const roleFor = (couple: SalsaCouple, actor: SimId): SalsaRole => (couple.leader === actor ? 'a' : 'b');

  const pruneCouple = (couple: SalsaCouple) => {
    const noActivePartner = !couple.partner || couple.partnerLeft;
    if (couple.leaderLeft && noActivePartner) {
      const idx = couples.indexOf(couple);
      if (idx !== -1) couples.splice(idx, 1);
    }
  };

  return {
    isActive(): boolean {
      return couples.length > 0;
    },

    hasOpenCouple(): boolean {
      return couples.some(c => !c.partner && !c.aborted);
    },

    hasParticipant(actor: SimId): boolean {
      return Boolean(coupleFor(actor));
    },

    join(
      actor: SimId,
      start: Point,
      graph: NavigationGraph,
      preferredPartner?: SimId,
      preferredMode?: SalsaSessionMode,
    ): SalsaJoinResult | undefined {
      if (coupleFor(actor)) return undefined;

      // Prefer joining an open couple waiting for a partner (especially if the preferred partner opened it).
      const open = couples.find(c => !c.partner && !c.aborted && (!preferredPartner || c.leader === preferredPartner))
        ?? couples.find(c => !c.partner && !c.aborted);
      if (open) {
        const idle = requirePairById('salsa-idle');
        const mark = roleMark(open.origin, open.yaw, idle, 'b');
        if (insideObstacle(mark.spot, graph.obstacles) || !graph.canReach(start, mark.spot)) return undefined;
        open.partner = actor;
        open.partnerArrived = false;
        return {
          spot: { x: mark.spot.x, z: mark.spot.z },
          rotY: mark.rotY,
          role: 'b',
          initialClipId: idle.animB,
          mode: open.mode,
          partner: open.leader,
          openedNewCouple: false,
        };
      }

      if (couples.length >= MAX_COUPLES) return undefined;
      const taken = couples.map(c => c.origin);
      const origin = findSalsaOrigin(actor, start, graph, taken);
      if (!origin) return undefined;

      const template = couples[0];
      const mode = template?.mode ?? preferredMode ?? (Math.random() < 0.5 ? 'standard' : 'extended');
      const pairs = template ? [...template.pairs] : buildPlaylist(mode);
      const couple = createCouple(origin, actor, mode, pairs);
      couples.push(couple);

      const idle = requirePairById('salsa-idle');
      const mark = roleMark(origin, couple.yaw, idle, 'a');
      return {
        spot: { x: mark.spot.x, z: mark.spot.z },
        rotY: mark.rotY,
        role: 'a',
        initialClipId: idle.animA,
        mode,
        openedNewCouple: true,
      };
    },

    tick(delta: number) {
      for (const couple of couples) {
        if (!couple.started || couple.aborted) continue;
        couple.elapsed += delta;
      }
    },

    sample(actor: SimId): SalsaSample | undefined {
      const couple = coupleFor(actor);
      if (!couple) return { done: true, aborted: true, mode: 'standard' };
      const role = roleFor(couple, actor);
      const partner = role === 'a' ? couple.partner : couple.leader;

      if (couple.aborted) {
        return { done: true, aborted: true, mode: couple.mode, partner };
      }

      if (role === 'a') couple.leaderArrived = true;
      else couple.partnerArrived = true;

      if (!couple.partner || !couple.leaderArrived || !couple.partnerArrived) {
        const idle = requirePairById('salsa-idle');
        const mark = roleMark(couple.origin, couple.yaw, idle, role);
        return {
          done: false,
          waitingForPartner: true,
          clipId: role === 'a' ? idle.animA : idle.animB,
          label: 'Attend son partenaire de salsa',
          clipTime: 0,
          spot: mark.spot,
          rotY: mark.rotY,
          partner,
          coupleCount: couples.length,
          mode: couple.mode,
        };
      }

      if (!couple.started) {
        couple.started = true;
        couple.elapsed = 0;
      }

      if (couple.completed || couple.elapsed >= couple.totalDuration) {
        couple.completed = true;
        if (!couple.metRecorded && couple.partner) {
          couple.metRecorded = true;
          relationships.met(
            [couple.leader, couple.partner],
            { friendship: 8, romance: 6, sentiment: 'inspired' },
            ['danceTogether'],
          );
        }
        return { done: true, aborted: false, mode: couple.mode, partner };
      }

      const { pair, clipTime, nextPair } = pairAt(couple, couple.elapsed);
      const mark = roleMark(couple.origin, couple.yaw, pair, role);
      return {
        done: false,
        waitingForPartner: false,
        clipId: role === 'a' ? pair.animA : pair.animB,
        nextClipId: nextPair ? (role === 'a' ? nextPair.animA : nextPair.animB) : undefined,
        label: pair.label,
        clipTime,
        spot: mark.spot,
        rotY: mark.rotY,
        partner,
        coupleCount: couples.length,
        mode: couple.mode,
      };
    },

    leave(actor: SimId) {
      const couple = coupleFor(actor);
      if (!couple) return;
      const role = roleFor(couple, actor);
      if (role === 'a') {
        couple.leaderLeft = true;
        if (!couple.completed && couple.partner && !couple.partnerLeft) {
          couple.aborted = true;
        }
      } else {
        if (!couple.completed && !couple.started) {
          // Partner cancelled before starting: reopen the slot for another dancer.
          couple.partner = undefined;
          couple.partnerArrived = false;
          couple.partnerLeft = false;
        } else {
          couple.partnerLeft = true;
          if (!couple.completed && couple.started) couple.aborted = true;
        }
      }
      pruneCouple(couple);
    },

    activeCoupleCount(): number {
      return couples.length;
    },
  };
}

export type SimsSalsaSession = ReturnType<typeof createSimsSalsaSession>;
