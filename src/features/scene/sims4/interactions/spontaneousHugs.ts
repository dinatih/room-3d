import { Vector3 } from 'three';
import type { SeatedHugClip, SpontaneousHugClips, StandingHugClip } from './hugClips';
import { isAgentDestinationFree } from '../routing/avoidance';
import type { createSimController } from '../autonomy/simController';
import type { SimInstruction } from '../objects/types';
import { distance, segmentFree, BOOLEAN_PRECISION, type Point } from '../routing/geometry';
import { getWalkableGroundY } from '../routing/groundElevation';
import { getAgentProfile } from '../routing/obstacles';
import { RoutingPending } from '../routing/routingScope';
import { getNavigationGraph } from '../routing/routeService';
import { HUMAN_BODY_RADIUS } from '../../doorObstacles';
import { relationship, type createSimsRelationships } from '../autonomy/relationships';
import { neighbouringSimsSeats } from '../postures/seating';
import { careDuration } from './care';
import type { StudioSimId } from '../autonomy/simInfo';

type Agent = ReturnType<typeof createSimController>;
type Walk = NonNullable<Agent['crossingWalk']>;
type Pair = [StudioSimId, StudioSimId];
type Seat = { step: SimInstruction; seconds: number };
type Actor = { agent: Agent; available: (seated: boolean) => boolean; seat: () => Seat | undefined };
type Standing = { kind: 'standing'; pair: Pair; time: number | null; duration: number;
  placements: NonNullable<ReturnType<typeof standingPositions>> };
export type SeatedHug = { kind: 'seated'; pair: Pair; time: number; mutual: boolean; clips: readonly string[]; start: number };
type Hug = Standing | SeatedHug;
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

function standingPositions(pair: Pair, walks: [Walk, Walk], center: Point, hug: StandingHugClip) {
  const [first, second] = walks;
  const graphs = pair.map(id => getNavigationGraph(getAgentProfile(id)));
  const approach = Math.atan2(second.from.x - first.from.x, second.from.z - first.from.z);
  const bearing = Math.atan2(hug.offset.x, hug.offset.z);
  const spacing = HUMAN_BODY_RADIUS * 2;
  const centers = [center, ...[1, -1].map(side => ({
    x: center.x + side * spacing * Math.cos(approach),
    z: center.z - side * spacing * Math.sin(approach),
  }))];
  for (const point of centers) for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const yaw = approach + turn - bearing;
    const offset = hug.offset.clone().applyAxisAngle(UP, yaw);
    const x = point.x - offset.x / 2, z = point.z - offset.z / 2;
    const spots = [{ x, z }, { x: x + offset.x, z: z + offset.z }];
    const [a, b] = spots;
    const heights = spots.map(spot => getWalkableGroundY(spot.x, spot.z));
    if (Math.abs(heights[0] - heights[1]) > BOOLEAN_PRECISION) continue;
    const placements = spots.map((spot, index) => {
      const direction = index ? yaw + hug.yaw : yaw;
      const motion = hug.motion?.[index];
      const cos = Math.cos(direction), sin = Math.sin(direction);
      const world = ({ x, z }: Point) => ({ x: spot.x + x * cos + z * sin, z: spot.z - x * sin + z * cos });
      return { target: [spot.x, heights[index] + (index ? offset.y : 0), spot.z] as [number, number, number],
        yaw: direction, clip: hug.clips[index], path: motion?.path.map(world),
        positionAt: motion && ((time: number) => world(motion.at(time))) };
    });
    if (placements.every(({ path }, index) => {
      const spot = spots[index];
      const { from, destination } = walks[index], graph = graphs[index];
      return segmentFree(a, b, graph.obstacles) && segmentFree(from, spot, graph.obstacles) && isAgentDestinationFree(pair[index], spot)
        && graph.canReach(from, spot) && graph.canReach(path?.[path.length - 1] ?? spot, destination)
        && (!path || path.every((point, i) =>
          Math.abs(getWalkableGroundY(point.x, point.z) - heights[index]) <= BOOLEAN_PRECISION
          && (i === 0 || segmentFree(path[i - 1], point, graph.obstacles))));
    })) return placements;
  }
}

export function createSimsSpontaneousHugs(relations: ReturnType<typeof createSimsRelationships>, now = () => performance.now()) {
  const actors = new Map<StudioSimId, Actor>();
  const keyFor = ([a, b]: Pair) => [a, b].sort().join(':');
  const seen = new Map<string, Hug['kind']>();
  const cooldown = new Map<string, number>();
  let active: Hug | undefined;
  let mutualNext = false;
  let previousSeated: SeatedHugClip | undefined;
  let previousHug: StandingHugClip | undefined;
  let lastEncounterScanAt: number | undefined;
  const finish = (completed: boolean) => {
    if (!active) return;
    if (active.kind === 'standing') for (const id of active.pair) actors.get(id)?.agent.resumeAfterHug();
    if (active.time !== null) cooldown.set(keyFor(active.pair), now() + COOLDOWN_MS);
    const pair = active.pair;
    active = undefined;
    if (completed) relations.met(pair, { friendship: 10, sentiment: 'close' }, ['hug']);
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
    tick(delta: number, paused: boolean, stabilizing: boolean, clips?: SpontaneousHugClips) {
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
            const time = Math.min(current.time, current.duration);
            const positions = current.placements.map(place => place.positionAt?.(time));
            if (positions.some((point, i) => point && !isAgentDestinationFree(pair[i], point, pair[1 - i]))) finish(false);
            else {
              positions.forEach((point, i) => { if (point) actors.get(pair[i])!.agent.positionPassingHug(point); });
              if (current.time >= current.duration) finish(true);
            }
          }
        }
      }

      const tickTime = now();
      if (lastEncounterScanAt !== undefined && tickTime >= lastEncounterScanAt && tickTime - lastEncounterScanAt < 200) return;
      lastEncounterScanAt = tickTime;
      const nearby = new Set<string>();
      const candidates: { pair: Pair; key: string; friendship: number; seated: boolean; walks?: [Walk, Walk]; center?: Point }[] = [];
      const ids = [...actors.keys()];
      const seats = new Map(ids.map(id => [id, seat(id)]));
      const walks = new Map(ids.map(id => [id, actors.get(id)!.agent.crossingWalk]));
      const snapshot = relations.snapshot();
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
        if (relation.disagreement || relation.friendship < 0) continue;
        if (seated && clips?.seated.length && Math.min(left!.seconds, right!.seconds) >= SEATED_SECONDS) {
          candidates.push({ pair, key, friendship: relation.friendship, seated });
        } else if (near && clips) {
          const center = encounterPoint(first, second);
          if (center) candidates.push({ pair, key, friendship: relation.friendship, seated, walks: [first, second], center });
        }
      }
      for (const key of seen.keys()) if (!nearby.has(key) && (!active || keyFor(active.pair) !== key)) seen.delete(key);
      for (const candidate of candidates.sort((a, b) => b.friendship - a.friendship)) {
        const { pair, key, friendship, seated } = candidate;
        let placement: ReturnType<typeof standingPositions>;
        let selectedClip: StandingHugClip | undefined;
        if (!seated) {
          try {
            const options = clips!.standing.filter(option => friendship > 0 || !option.positiveAffinity);
            const other = options.filter(option => option !== previousHug);
            const choices = other.length ? other : options;
            const start = choices.length === 1 ? 0 : Math.floor(Math.random() * choices.length);
            for (const option of [...choices.slice(start), ...choices.slice(0, start), ...options.filter(item => !choices.includes(item))]) {
              placement = standingPositions(pair, candidate.walks!, candidate.center!, option);
              if (placement) { selectedClip = option; break; }
            }
          }
          catch (error) {
            if (error instanceof RoutingPending) continue;
            throw error;
          }
          if (!placement) continue;
        }
        seen.set(key, seated ? 'seated' : 'standing');
        if (Math.random() >= (friendship > 0 ? 0.5 : 0.1)) continue;
        if (seated) {
          const eligible = clips!.seated.filter(clip => friendship > 0 || !clip.positiveAffinity);
          const alternatives = eligible.filter(clip => clip !== previousSeated);
          const poses = alternatives.length ? alternatives : eligible;
          if (!poses.length) continue;
          previousSeated = poses[Math.floor(Math.random() * poses.length)];
          const [first, second] = pair.map(id => actors.get(id)!.agent.state);
          const dx = second.x + (second.seatOffset?.x ?? 0) - first.x - (first.seatOffset?.x ?? 0);
          const dz = second.z + (second.seatOffset?.z ?? 0) - first.z - (first.seatOffset?.z ?? 0);
          const left = dx * Math.cos(first.rotY) - dz * Math.sin(first.rotY);
          const roles: Pair = previousSeated.partnerOnLeft && left < 0 ? [pair[1], pair[0]] : pair;
          active = { kind: 'seated', pair: roles, time: 0, mutual: mutualNext,
            clips: previousSeated.clips, start: previousSeated.start ?? 0 };
          mutualNext = !mutualNext;
        } else {
          previousHug = selectedClip!;
          active = { kind: 'standing', pair, time: null, duration: selectedClip!.duration, placements: placement! };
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
