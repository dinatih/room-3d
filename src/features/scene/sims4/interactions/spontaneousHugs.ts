import { AnimationMixer, MathUtils, Object3D, Vector3, type AnimationClip } from 'three';
import { applyAxisContact, type AxisContactSpec } from '../../../sims4-comparison/sims4Hug';
import { sampleSeatedHug, type SeatedHugClip, type SeatedHugSegment, type SpontaneousHugClips, type StandingHugClip } from './hugClips';
import { isSimDestinationFree } from '../routing/avoidance';
import type { createSimController } from '../autonomy/simController';
import type { SimInstruction } from '../objects/types';
import { distance, segmentFree, BOOLEAN_PRECISION, type Point } from '../routing/geometry';
import { getWalkableGroundY } from '../routing/groundElevation';
import { getSimProfile } from '../routing/obstacles';
import { RoutingPending } from '../routing/routingScope';
import { getNavigationGraph } from '../routing/routeService';
import { HUMAN_BODY_RADIUS } from '../../doorObstacles';
import { relationship, type createRelationships } from '../autonomy/relationships';
import { neighbouringSimsSeats } from '../postures/seating';
import type { SimId } from '../autonomy/simInfo';

type Agent = ReturnType<typeof createSimController>;
type Walk = NonNullable<Agent['crossingWalk']>;
type Pair = [SimId, SimId];
type Seat = { step: SimInstruction };
type Actor = {
  agent: Agent;
  available: (seated: boolean) => boolean;
  seat: () => Seat | undefined;
  scale?: () => number;
  rig?: Object3D;
};
type Standing = { kind: 'standing'; pair: Pair; time: number | null; duration: number;
  clip: StandingHugClip;
  placements: NonNullable<ReturnType<typeof standingPositions>> };
export type SeatPose = { x: number; z: number; rotY: number; seatOffset?: { x: number; z: number } };
export type SeatedHug = {
  kind: 'seated';
  pair: Pair;
  time: number;
  duration: number;
  segments: readonly SeatedHugSegment[];
  shift?: readonly [{ x: number; z: number }, { x: number; z: number }];
  axisContact?: AxisContactSpec;
  shiftWeights?: (time: number) => readonly [number, number];
};
type Hug = Standing | SeatedHug;
const COOLDOWN_MS = 60_000;
const ENCOUNTER_DISTANCE = HUMAN_BODY_RADIUS * 4;
const SEAT_SHIFT_BLEND_SECONDS = 0.15;
const RECLINE_SAMPLE_FPS = 30;
const UP = new Vector3(0, 1, 0);

const reclineWeightsCache = new WeakMap<AnimationClip, readonly number[]>();
const _reclineHead = new Vector3();
const _reclinePelvis = new Vector3();

function cloneBoneHierarchy(node: Object3D): Object3D {
  const copy = new Object3D();
  copy.name = node.name;
  copy.position.copy(node.position);
  copy.quaternion.copy(node.quaternion);
  copy.scale.copy(node.scale);
  for (const child of node.children) {
    if ((child as { isMesh?: boolean }).isMesh) continue;
    copy.add(cloneBoneHierarchy(child));
  }
  return copy;
}

function sampleReclineWeight(clip: AnimationClip, rig: Object3D, time: number): number {
  let weights = reclineWeightsCache.get(clip);
  if (!weights) {
    const sampleRig = cloneBoneHierarchy(rig);
    const head = sampleRig.getObjectByName('b__Head__');
    const pelvis = sampleRig.getObjectByName('b__Pelvis__');
    if (!head || !pelvis) throw new Error(`Repère de bascule introuvable pour ${clip.name}`);
    const mixer = new AnimationMixer(sampleRig);
    const action = mixer.clipAction(clip).play();
    action.paused = true;
    const frames = Math.max(1, Math.round(clip.duration * RECLINE_SAMPLE_FPS));
    const heights: number[] = [];
    for (let i = 0; i <= frames; i++) {
      action.time = Math.min(clip.duration, i / RECLINE_SAMPLE_FPS);
      mixer.update(0);
      sampleRig.updateMatrixWorld(true);
      heights.push(head.getWorldPosition(_reclineHead).y - pelvis.getWorldPosition(_reclinePelvis).y);
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(sampleRig);
    const startHeight = heights[0];
    const descent = startHeight - heights[heights.length - 1];
    if (descent <= 0) throw new Error(`${clip.name} : la pose d’entrée ne s’incline pas`);
    weights = heights.map(height => MathUtils.clamp((startHeight - height) / descent, 0, 1));
    reclineWeightsCache.set(clip, weights);
  }
  const index = MathUtils.clamp(time * RECLINE_SAMPLE_FPS, 0, weights.length - 1);
  const low = Math.floor(index);
  const high = Math.min(weights.length - 1, low + 1);
  return MathUtils.lerp(weights[low], weights[high], index - low);
}

export function seatedHugShiftFor(hug: SeatedHug, actor: SimId): { x: number; z: number } | undefined {
  if (!hug.shift) return undefined;
  const index = hug.pair.indexOf(actor);
  if (index < 0) return undefined;
  const blend = Math.min(SEAT_SHIFT_BLEND_SECONDS, hug.duration / 4);
  const weight = hug.shiftWeights
    ? MathUtils.clamp(hug.shiftWeights(hug.time)[index], 0, 1)
    : MathUtils.smoothstep(Math.min(hug.time, hug.duration - hug.time), 0, blend);
  if (weight <= 0) return undefined;
  const { x, z } = hug.shift[index];
  return { x: x * weight, z: z * weight };
}

export function pickSeatedHugState(
  pair: Pair,
  poses: readonly [SeatPose, SeatPose],
  clips: readonly SeatedHugClip[],
  options: { friendship: number; allowFail: boolean; previous?: SeatedHugClip; scales?: readonly [number, number] },
): { hug: SeatedHug; clip: SeatedHugClip } | undefined {
  const eligible = clips.filter(clip => {
    if (clip.allowFail && (!options.allowFail || options.friendship > 0)) return false;
    return true;
  });
  const alternatives = eligible.filter(clip => clip !== options.previous);
  const choices = alternatives.length ? alternatives : eligible;
  if (!choices.length) return undefined;
  const selected = choices[Math.floor(Math.random() * choices.length)];
  const [first, second] = poses;
  const dx = second.x + (second.seatOffset?.x ?? 0) - first.x - (first.seatOffset?.x ?? 0);
  const dz = second.z + (second.seatOffset?.z ?? 0) - first.z - (first.seatOffset?.z ?? 0);
  const left = dx * Math.cos(first.rotY) - dz * Math.sin(first.rotY);
  const swapped = selected.partnerOnLeft && left < 0;
  const roles: Pair = swapped ? [pair[1], pair[0]] : pair;
  const [leadPose, partnerPose] = swapped ? [second, first] : [first, second];
  const lx = leadPose.x + (leadPose.seatOffset?.x ?? 0);
  const lz = leadPose.z + (leadPose.seatOffset?.z ?? 0);
  const px = partnerPose.x + (partnerPose.seatOffset?.x ?? 0);
  const pz = partnerPose.z + (partnerPose.seatOffset?.z ?? 0);
  const dist = Math.hypot(px - lx, pz - lz);
  const pairScale = options.scales ? (options.scales[0] + options.scales[1]) / 2 : 1;
  const shift: SeatedHug['shift'] = selected.spacingCm && dist > 1e-4
    ? (() => {
        const half = (selected.spacingCm * pairScale - dist) / 2;
        const ux = (px - lx) / dist;
        const uz = (pz - lz) / dist;
        return [{ x: -ux * half, z: -uz * half }, { x: ux * half, z: uz * half }];
      })()
    : undefined;
  return {
    clip: selected,
    hug: {
      kind: 'seated',
      pair: roles,
      time: 0,
      duration: selected.duration,
      segments: selected.segments,
      shift,
      axisContact: selected.axisContact,
      shiftWeights: selected.shiftWeights,
    },
  };
}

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

function standingPositions(pair: Pair, walks: [Walk, Walk], center: Point, hug: StandingHugClip, scales?: readonly [number, number]) {
  const [first, second] = walks;
  const pairScale = scales ? (scales[0] + scales[1]) / 2 : 1;
  const graphs = pair.map(id => getNavigationGraph(getSimProfile(id)));
  const approach = Math.atan2(second.from.x - first.from.x, second.from.z - first.from.z);
  const bearing = Math.atan2(hug.offset.x, hug.offset.z);
  const spacing = HUMAN_BODY_RADIUS * 2;
  const centers = [center, ...[1, -1].map(side => ({
    x: center.x + side * spacing * Math.cos(approach),
    z: center.z - side * spacing * Math.sin(approach),
  }))];
  for (const point of centers) for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const yaw = approach + turn - bearing;
    const offset = hug.offset.clone().multiplyScalar(pairScale).applyAxisAngle(UP, yaw);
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
      return segmentFree(a, b, graph.obstacles) && segmentFree(from, spot, graph.obstacles) && isSimDestinationFree(pair[index], spot)
        && graph.canReach(from, spot) && graph.canReach(path?.[path.length - 1] ?? spot, destination)
        && (!path || path.every((point, i) =>
          Math.abs(getWalkableGroundY(point.x, point.z) - heights[index]) <= BOOLEAN_PRECISION
          && (i === 0 || segmentFree(path[i - 1], point, graph.obstacles))));
    })) return placements;
  }
}

export function createSpontaneousHugs(relations: ReturnType<typeof createRelationships>, now = () => performance.now()) {
  const actors = new Map<SimId, Actor>();
  const keyFor = ([a, b]: Pair) => [a, b].sort().join(':');
  const seen = new Map<string, Hug['kind']>();
  const cooldown = new Map<string, number>();
  const actives: Hug[] = [];
  let previousSeated: SeatedHugClip | undefined;
  let previousHug: StandingHugClip | undefined;
  let lastEncounterScanAt: number | undefined;
  const isBusy = (id: SimId) => actives.some(hug => hug.pair.includes(id));
  const finish = (hug: Hug, completed: boolean) => {
    const index = actives.indexOf(hug);
    if (index < 0) return;
    actives.splice(index, 1);
    if (hug.kind === 'standing') for (const id of hug.pair) actors.get(id)?.agent.resumeAfterHug();
    if (hug.time !== null) cooldown.set(keyFor(hug.pair), now() + COOLDOWN_MS);
    if (completed) relations.met(hug.pair, { friendship: 10, sentiment: 'close' }, ['hug']);
  };
  return {
    register(id: SimId, actor: Actor) {
      actors.set(id, actor);
      return () => {
        for (const hug of actives.filter(item => item.pair.includes(id))) finish(hug, false);
        actors.delete(id);
      };
    },
    seatedFor(id: SimId): SeatedHug | undefined {
      const hug = actives.find(item => item.kind === 'seated' && item.pair.includes(id));
      return hug?.kind === 'seated' ? hug : undefined;
    },
    standingFrame(id: SimId) {
      const hug = actives.find(item => item.kind === 'standing' && item.pair.includes(id));
      if (hug?.kind === 'standing' && actors.get(id)?.agent.passingHug === 'arrived') {
        return { time: hug.time, seated: false, pair: hug.pair, clip: hug.clip };
      }
    },
    applySeatedContacts(clips?: readonly AnimationClip[]) {
      for (const hug of actives) {
        if (hug.kind !== 'seated' || !hug.axisContact) continue;
        const lead = actors.get(hug.pair[0]);
        const partner = actors.get(hug.pair[1]);
        if (!lead?.rig || !partner?.rig) continue;
        const blend = Math.min(SEAT_SHIFT_BLEND_SECONDS, hug.duration / 4);
        const fade = hug.axisContact.reclineEntry
          ? MathUtils.smoothstep(hug.duration - hug.time, 0, blend)
          : MathUtils.smoothstep(Math.min(hug.time, hug.duration - hug.time), 0, blend);
        let weight = fade;
        if (hug.axisContact.reclineEntry) {
          const sample = sampleSeatedHug(hug, hug.time);
          const clip = clips?.find(item => item.name === sample.clips[1]);
          if (!clip) throw new Error(`Piste de bascule introuvable : ${sample.clips[1]}`);
          weight *= sampleReclineWeight(clip, partner.rig, sample.time);
        }
        if (weight <= 0) continue;
        lead.rig.updateMatrixWorld(true);
        partner.rig.updateMatrixWorld(true);
        applyAxisContact(partner.rig, lead.rig, hug.axisContact, weight);
        partner.rig.updateMatrixWorld(true);
      }
    },
    tick(delta: number, paused: boolean, stabilizing: boolean, clips?: SpontaneousHugClips) {
      const seat = (id: SimId) => actors.get(id)?.seat();
      const stillSeated = ([a, b]: Pair) => {
        const first = seat(a), second = seat(b);
        return first && second && neighbouringSimsSeats(first.step, second.step) ? [first, second] : undefined;
      };
      for (const current of [...actives]) {
        const { pair, kind } = current;
        if (stabilizing || pair.some(id => !actors.get(id)?.available(kind === 'seated'))) {
          finish(current, false);
        } else if (kind === 'seated') {
          if (!stillSeated(pair)) finish(current, false);
          else if (!paused && (current.time += delta) >= current.duration) finish(current, true);
        } else {
          const progress = pair.map(id => actors.get(id)?.agent.passingHug);
          if (!clips || progress.some(status => !status || status === 'blocked')) finish(current, false);
          else if (!paused && progress.every(status => status === 'arrived')) {
            current.time = current.time === null ? 0 : current.time + delta;
            const time = Math.min(current.time, current.duration);
            const positions = current.placements.map(place => place.positionAt?.(time));
            if (positions.some((point, i) => point && !isSimDestinationFree(pair[i], point, pair[1 - i]))) finish(current, false);
            else {
              positions.forEach((point, i) => { if (point) actors.get(pair[i])!.agent.positionPassingHug(point); });
              if (current.time >= current.duration) finish(current, true);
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
        if (stabilizing || paused || pair.some(isBusy) || (!seated && seen.has(key)) || (cooldown.get(key) ?? 0) > tickTime
          || pair.some(id => !actors.get(id)!.available(seated))) continue;
        const relation = relationship(snapshot, a, b);
        if (relation.disagreement || relation.friendship < 0) continue;
        if (seated && clips?.seated.length) {
          candidates.push({ pair, key, friendship: relation.friendship, seated });
        } else if (near && clips) {
          const center = encounterPoint(first, second);
          if (center) candidates.push({ pair, key, friendship: relation.friendship, seated, walks: [first, second], center });
        }
      }
      for (const key of seen.keys()) if (!nearby.has(key) && !actives.some(hug => keyFor(hug.pair) === key)) seen.delete(key);
      for (const candidate of candidates.sort((a, b) => b.friendship - a.friendship)) {
        const { pair, key, friendship, seated } = candidate;
        if (pair.some(isBusy)) continue;
        let placement: ReturnType<typeof standingPositions>;
        let selectedClip: StandingHugClip | undefined;
        const scales: readonly [number, number] = [actors.get(pair[0])!.scale?.() ?? 1, actors.get(pair[1])!.scale?.() ?? 1];
        if (!seated) {
          try {
            const options = clips!.standing.filter(option =>
              (friendship > 0 || !option.positiveAffinity) && (!option.allowFail || friendship <= 0));
            const other = options.filter(option => option !== previousHug);
            const choices = other.length ? other : options;
            const start = choices.length === 1 ? 0 : Math.floor(Math.random() * choices.length);
            for (const option of [...choices.slice(start), ...choices.slice(0, start), ...options.filter(item => !choices.includes(item))]) {
              placement = standingPositions(pair, candidate.walks!, candidate.center!, option, scales);
              if (placement) { selectedClip = option; break; }
            }
          }
          catch (error) {
            if (error instanceof RoutingPending) continue;
            throw error;
          }
          if (!placement) continue;
        }
        if (!seated) seen.set(key, 'standing');
        if (Math.random() >= (friendship > 0 ? 0.5 : 0.1)) continue;
        if (seated) {
          const picked = pickSeatedHugState(
            pair,
            [actors.get(pair[0])!.agent.state, actors.get(pair[1])!.agent.state],
            clips!.seated,
            { friendship, allowFail: true, previous: previousSeated, scales },
          );
          if (!picked) continue;
          previousSeated = picked.clip;
          actives.push(picked.hug);
        } else {
          previousHug = selectedClip!;
          actives.push({ kind: 'standing', pair, time: null, duration: selectedClip!.duration, clip: selectedClip!, placements: placement! });
          pair.forEach((id, index) => {
            const { target, yaw, clip } = placement![index];
            actors.get(id)!.agent.startPassingHug(target, yaw, clip);
          });
        }
      }
    },
  };
}
