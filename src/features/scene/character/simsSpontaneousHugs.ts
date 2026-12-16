import { Vector3 } from 'three';
import { hugPartnerTransform, SEATED_HUG_PAIRS, type Sims4Hug } from '../../sims4-comparison/sims4Hug';
import { isAgentDestinationFree } from '../ai/agent/agentAvoidance';
import type { createAgentController } from '../ai/agentController';
import type { AgentInstruction } from '../ai/aiTypes';
import { distance, segmentFree, BOOLEAN_PRECISION, type Point } from '../ai/navigation/geometry';
import { getWalkableGroundY } from '../ai/navigation/groundElevation';
import { getAgentProfile } from '../ai/navigation/obstacles';
import { NavigationPending } from '../ai/navigation/navigationScope';
import { getNavigationGraph } from '../ai/navigation/service';
import { HUMAN_BODY_RADIUS } from '../doorObstacles';
import { relationship, type createSimsRelationships } from './simsRelationships';
import { neighbouringSimsSeats } from './simsSeating';
import { careDuration } from './simsCare';
import type { StudioSimId } from './simsProfiles';

type Agent = ReturnType<typeof createAgentController>;
type Walk = NonNullable<Agent['crossingWalk']>;
type Pair = [StudioSimId, StudioSimId];
type Seat = { step: AgentInstruction; seconds: number };
type Actor = { agent: Agent; available: (seated: boolean) => boolean; seat: () => Seat | undefined };
type Standing = { kind: 'standing'; pair: Pair; time: number | null; duration: number };
export type SeatedHug = { kind: 'seated'; pair: Pair; time: number; mutual: boolean; clips: string[] };
type Hug = Standing | SeatedHug;
type FriendlyClips = { hug: Sims4Hug; duration: number };
const COOLDOWN_MS = 60_000;
const ENCOUNTER_DISTANCE = HUMAN_BODY_RADIUS * 4;
const SEATED_SECONDS = careDuration('comfortHug');
const UP = new Vector3(0, 1, 0);

function encounterPoint(first: Walk, second: Walk): Point | undefined {
  const a = distance(first.from, first.toward), b = distance(second.from, second.toward);
  if (!a || !b) return;
  const ax = (first.toward.x - first.from.x) * first.speed / a;
  const az = (first.toward.z - first.from.z) * first.speed / a;
  const bx = (second.toward.x - second.from.x) * second.speed / b;
  const bz = (second.toward.z - second.from.z) * second.speed / b;
  const dx = first.from.x - second.from.x, dz = first.from.z - second.from.z;
  const vx = ax - bx, vz = az - bz;
  const closing = -(dx * vx + dz * vz);
  if (closing <= 0) return;
  const time = Math.min(closing / (vx * vx + vz * vz), a / first.speed, b / second.speed);
  if (Math.hypot(dx + vx * time, dz + vz * time) > HUMAN_BODY_RADIUS * 2) return;
  return { x: (first.from.x + second.from.x + (ax + bx) * time) / 2,
    z: (first.from.z + second.from.z + (az + bz) * time) / 2 };
}

function standingPositions(pair: Pair, walks: [Walk, Walk], center: Point, hug: Sims4Hug) {
  const [first, second] = walks;
  const graphs = pair.map(id => getNavigationGraph(getAgentProfile(id)));
  const relative = hugPartnerTransform(hug);
  const approach = Math.atan2(second.from.x - first.from.x, second.from.z - first.from.z);
  const spacing = HUMAN_BODY_RADIUS * 2;
  const centers = [center, ...[1, -1].map(side => ({
    x: center.x + side * spacing * Math.cos(approach),
    z: center.z - side * spacing * Math.sin(approach),
  }))];
  for (const point of centers) for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const yaw = approach + turn;
    const offset = relative.offset.clone().applyAxisAngle(UP, yaw);
    const x = point.x - offset.x / 2, z = point.z - offset.z / 2;
    const spots = [{ x, z }, { x: x + offset.x, z: z + offset.z }];
    const [a, b] = spots;
    const heights = spots.map(spot => getWalkableGroundY(spot.x, spot.z));
    if (Math.abs(heights[0] - heights[1]) > BOOLEAN_PRECISION) continue;
    if (spots.every((spot, index) => {
      const { from, destination } = walks[index], graph = graphs[index];
      return segmentFree(a, b, graph.obstacles) && segmentFree(from, spot, graph.obstacles) && isAgentDestinationFree(pair[index], spot)
        && graph.canReach(from, spot) && graph.canReach(spot, destination);
    })) {
      return [
        { target: [a.x, heights[0], a.z] as [number, number, number], yaw, clip: hug.x.clip },
        { target: [b.x, heights[1] + offset.y, b.z] as [number, number, number], yaw: yaw + relative.yaw, clip: hug.y.clip },
      ];
    }
  }
}

export function createSimsSpontaneousHugs(relations: ReturnType<typeof createSimsRelationships>, now = () => performance.now()) {
  const actors = new Map<StudioSimId, Actor>();
  const keyFor = ([a, b]: Pair) => [a, b].sort().join(':');
  const seen = new Map<string, Hug['kind']>();
  const cooldown = new Map<string, number>();
  let active: Hug | undefined;
  let mutualNext = false;
  let previousSeated: string[] | undefined;
  let previousHug: Sims4Hug | undefined;
  const finish = (completed: boolean) => {
    if (!active) return;
    if (active.kind === 'standing') for (const id of active.pair) actors.get(id)?.agent.resumeAfterHug();
    if (active.time !== null) cooldown.set(keyFor(active.pair), now() + COOLDOWN_MS);
    const pair = active.pair;
    active = undefined;
    if (completed) relations.met(pair, 2, ['hug']);
  };
  return {
    register(id: StudioSimId, actor: Actor) {
      actors.set(id, actor);
      return () => {
        if (active?.pair.includes(id)) finish(false);
        actors.delete(id);
      };
    },
    get seated() { return active?.kind === 'seated' ? active : undefined; },
    standingFrame(id: StudioSimId) {
      if (active?.kind === 'standing' && active.pair.includes(id) && actors.get(id)?.agent.passingHug === 'arrived') {
        return { time: active.time, seated: false };
      }
    },
    tick(delta: number, paused: boolean, stabilizing: boolean, clips?: FriendlyClips & { variants?: FriendlyClips[] }) {
      const seat = (id: StudioSimId) => actors.get(id)?.seat();
      const stillSeated = ([a, b]: Pair) => {
        const first = seat(a), second = seat(b);
        return first && second && neighbouringSimsSeats(first.step, second.step) ? [first, second] : undefined;
      };
      const current = active;
      if (current) {
        const { pair, kind } = current;
        if (stabilizing || pair.some(id => !actors.get(id)?.available(kind === 'seated'))) {
          finish(false);
        } else if (kind === 'seated') {
          if (!stillSeated(pair)) finish(false);
          else if (!paused && (current.time += delta) >= SEATED_SECONDS) finish(true);
        } else {
          const progress = pair.map(id => actors.get(id)?.agent.passingHug);
          if (!clips || progress.some(status => !status || status === 'blocked')) finish(false);
          else if (!paused && progress.every(status => status === 'arrived')) {
            current.time = current.time === null ? 0 : current.time + delta;
            if (current.time >= current.duration) finish(true);
          }
        }
      }

      const nearby = new Set<string>();
      const candidates: { pair: Pair; key: string; affinity: number; seated: boolean; walks?: [Walk, Walk]; center?: Point }[] = [];
      const ids = [...actors.keys()];
      const seats = new Map(ids.map(id => [id, seat(id)]));
      const walks = new Map(ids.map(id => [id, actors.get(id)!.agent.crossingWalk]));
      const snapshot = relations.snapshot();
      const tickTime = now();
      for (const [index, a] of ids.entries()) for (const b of ids.slice(index + 1)) {
        const pair: Pair = [a, b], key = keyFor(pair);
        const left = seats.get(a), right = seats.get(b);
        const seated = Boolean(left && right && neighbouringSimsSeats(left.step, right.step));
        const first = walks.get(a), second = walks.get(b);
        const near = first && second && distance(first.from, second.from) <= ENCOUNTER_DISTANCE;
        if (seated || near || seen.get(key) === 'standing'
          && distance(actors.get(a)!.agent.state, actors.get(b)!.agent.state) <= ENCOUNTER_DISTANCE) nearby.add(key);
        if (!seated && !near) continue;
        if (stabilizing || paused || active || seen.has(key) || (cooldown.get(key) ?? 0) > tickTime
          || pair.some(id => !actors.get(id)!.available(seated))) continue;
        const relation = relationship(snapshot, a, b);
        if (relation.disagreement || relation.affinity < 0) continue;
        if (seated && Math.min(left!.seconds, right!.seconds) >= SEATED_SECONDS) {
          candidates.push({ pair, key, affinity: relation.affinity, seated });
        } else if (near && clips) {
          const center = encounterPoint(first, second);
          if (center) candidates.push({ pair, key, affinity: relation.affinity, seated, walks: [first, second], center });
        }
      }
      for (const key of seen.keys()) if (!nearby.has(key) && (!active || keyFor(active.pair) !== key)) seen.delete(key);
      for (const candidate of candidates.sort((a, b) => b.affinity - a.affinity)) {
        const { pair, key, affinity, seated } = candidate;
        let placement: ReturnType<typeof standingPositions>;
        let selectedClip: FriendlyClips | undefined;
        if (!seated) {
          try {
            const options = [clips!, ...(clips!.variants ?? [])];
            const other = options.filter(option => option.hug !== previousHug);
            const choices = other.length ? other : options;
            const start = choices.length === 1 ? 0 : Math.floor(Math.random() * choices.length);
            for (const option of [...choices.slice(start), ...choices.slice(0, start), ...options.filter(item => !choices.includes(item))]) {
              placement = standingPositions(pair, candidate.walks!, candidate.center!, option.hug);
              if (placement) { selectedClip = option; break; }
            }
          }
          catch (error) {
            if (error instanceof NavigationPending) continue;
            throw error;
          }
          if (!placement) continue;
        }
        seen.set(key, seated ? 'seated' : 'standing');
        if (Math.random() >= (affinity > 0 ? 0.5 : 0.1)) continue;
        if (seated) {
          const poses = SEATED_HUG_PAIRS.filter(clips => clips !== previousSeated);
          previousSeated = poses[Math.floor(Math.random() * poses.length)];
          active = { kind: 'seated', pair, time: 0, mutual: mutualNext, clips: previousSeated };
          mutualNext = !mutualNext;
        } else {
          previousHug = selectedClip!.hug;
          active = { kind: 'standing', pair, time: null, duration: selectedClip!.duration };
          pair.forEach((id, index) => {
            const { target, yaw, clip } = placement![index];
            actors.get(id)!.agent.startPassingHug(target, yaw, clip);
          });
        }
        break;
      }
    },
  };
}
