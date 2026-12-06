import { Vector3 } from 'three';
import type { AgentInstruction } from '../ai/aiTypes';
import { isAgentDestinationFree } from '../ai/agent/agentAvoidance';
import { getZoneDestination } from '../ai/navigation/destinations';
import { segmentFree, type Point } from '../ai/navigation/geometry';
import { getWalkableGroundY } from '../ai/navigation/groundElevation';
import { getAgentProfile } from '../ai/navigation/obstacles';
import { getNavigationGraph } from '../ai/navigation/service';
import { OccupancyManager } from '../ai/occupancyManager';
import { SIMS_TABLE } from '../simsDining';
import { hugPartnerTransform, type Sims4Hug } from '../../sims4-comparison/sims4Hug';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
import { isSimsDuo, type SimsCommandRequest, type SimsDuoKind } from './simsaCommands';
import { preferredTableSeat, tableRoute, type TableSeat } from './simsaLife';
import type { MealProps } from './SimsaMealProps';
import type { StudioSimId } from './simsProfiles';

type Place = { route: AgentInstruction[]; seat?: TableSeat; arrived: boolean; played: boolean; left: boolean };
export type SimsDuoScene = {
  host: StudioSimId;
  kind: SimsDuoKind;
  request?: SimsCommandRequest;
  places: Map<StudioSimId, Place>;
  time: number | null;
  aborted: boolean;
};

export const defaultSimsPartner: Record<StudioSimId, StudioSimId> = {
  simsa: 'lara-sim', 'lara-sim': 'simsa', 'sims-native': 'sims-mannequin', 'sims-mannequin': 'sims-native',
};

export function duoMealProps(scene: SimsDuoScene | undefined, id: StudioSimId, clip: string): MealProps | undefined {
  if (scene?.kind !== 'mealTogether') return;
  const place = scene.places.get(id)!;
  if (place.arrived && scene.time !== null && !scene.aborted) {
    return { plate: clip === SIMS4_HOUSEHOLD.eat[0] ? 'table' : 'hand', eaten: place.played, seat: place.seat };
  }
  return id === scene.host ? { plate: 'hand' } : {};
}

function gardenRoutes(host: StudioSimId, guest: StudioSimId, start: Point, from: Point, hug: Sims4Hug) {
  const anchor = getZoneDestination('garden', host, start);
  const graph = getNavigationGraph(getAgentProfile(guest));
  const relative = hugPartnerTransform(hug);
  const up = new Vector3(0, 1, 0);
  const approach = Math.atan2(anchor.x - start.x, anchor.z - start.z);
  for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const yaw = approach + turn;
    const offset = relative.offset.clone().applyAxisAngle(up, yaw);
    const target = { x: anchor.x + offset.x, z: anchor.z + offset.z };
    if (!segmentFree(anchor, target, graph.obstacles) || !isAgentDestinationFree(guest, target)
      || !graph.canReach(from, target)) continue;
    const height = getWalkableGroundY(anchor.x, anchor.z);
    const route = (targetPos: [number, number, number], rotY: number, animation: string): AgentInstruction[] => [
      { type: 'MOVE_TO', targetPos }, { type: 'WAIT', targetPos, rotY, animation, waitForAnimation: true },
    ];
    return [route([anchor.x, height, anchor.z], yaw, hug.x.clip),
      route([target.x, height + offset.y, target.z], yaw + relative.yaw, hug.y.clip)];
  }
}

export function createSimsDuoScenes(tableReserved: () => boolean) {
  const actors = new Map<StudioSimId, { canAccept: () => boolean; position: () => Point; request: () => SimsCommandRequest | undefined }>();
  let current: SimsDuoScene | undefined;
  const hasPriority = (host: StudioSimId, request?: SimsCommandRequest) => {
    const participants = [host, request?.partner ?? defaultSimsPartner[host]];
    for (const [actor, member] of actors) {
      const prior = member.request();
      if (!prior || !isSimsDuo(prior.command) || prior.phase === 'done' || prior.phase === 'cancelled'
        || prior.id >= (request?.id ?? Infinity)) continue;
      if (participants.includes(actor) || participants.includes(prior.partner ?? defaultSimsPartner[actor])) return false;
    }
    return true;
  };
  const release = (id: StudioSimId, place: Place) => {
    if (place.seat) OccupancyManager.releaseSlot(SIMS_TABLE, place.seat, id);
  };
  return {
    get current() { return current; },
    hasPriority,
    hasIncomingRequest(id: StudioSimId) {
      for (const [actor, member] of actors) {
        const request = member.request();
        if (request && isSimsDuo(request.command) && (request.phase === 'waiting' || request.phase === 'running')
          && (request.partner ?? defaultSimsPartner[actor]) === id) return true;
      }
      return false;
    },
    tick(delta: number) {
      if (current && !current.aborted && [...current.places.values()].every(place => place.arrived)) {
        current.time = current.time === null ? 0 : current.time + delta;
      }
    },
    register(id: StudioSimId, canAccept: () => boolean, position: () => Point, request: () => SimsCommandRequest | undefined) {
      actors.set(id, { canAccept, position, request });
      return () => {
        actors.delete(id);
        if (current?.places.has(id)) {
          current.aborted = true;
          for (const [actor, place] of current.places) release(actor, place);
          current = undefined;
        }
      };
    },
    invite(host: StudioSimId, kind: SimsDuoKind, hug: Sims4Hug, request?: SimsCommandRequest) {
      if (current || kind !== 'hug' && tableReserved() || !hasPriority(host, request)) return false;
      const guest = request?.partner ?? defaultSimsPartner[host];
      const leader = actors.get(host), follower = actors.get(guest);
      if (host === guest || !leader || !follower?.canAccept()) return false;
      const seats = [preferredTableSeat(host), preferredTableSeat(host) === 'south' ? 'north' : 'south'] as const;
      const routes = kind === 'hug' ? gardenRoutes(host, guest, leader.position(), follower.position(), hug)
        : [tableRoute(host, kind === 'mealTogether' ? 'eat' : 'tableTalk', seats[0]),
          tableRoute(guest, kind === 'mealTogether' ? 'eat' : 'tableListen', seats[1])];
      if (!routes?.every(route => route.length)) return false;
      const places = new Map<StudioSimId, Place>();
      for (const [index, actor] of [host, guest].entries()) {
        const seat = kind === 'hug' ? undefined : seats[index];
        if (seat && !OccupancyManager.claimSlot(SIMS_TABLE, seat, actor)) {
          for (const [id, place] of places) release(id, place);
          return false;
        }
        places.set(actor, { route: routes[index], seat, arrived: false, played: false, left: false });
      }
      current = { host, kind, request, places, aborted: false, time: null };
      return true;
    },
    leave(scene: SimsDuoScene, id: StudioSimId) {
      const place = scene.places.get(id)!;
      if (!place.played) scene.aborted = true;
      place.left = true;
      release(id, place);
      if (current === scene && [...scene.places.values()].every(item => item.left)) current = undefined;
    },
  };
}

export function bindSimsDuoActor(id: StudioSimId, scenes: ReturnType<typeof createSimsDuoScenes>,
  configure: (route: AgentInstruction[]) => void, cancelled: (request: SimsCommandRequest) => boolean,
  settled: (scene: SimsDuoScene, success: boolean) => void) {
  let scene: SimsDuoScene | undefined;
  return {
    get scene() { return scene; },
    get seat() { return scene?.places.get(id)?.seat; },
    boundary() {
      if (scene) {
        if (!scene.places.get(id)!.left) scenes.leave(scene, id);
        if (scenes.current === scene) return true;
        settled(scene, !scene.aborted && [...scene.places.values()].every(place => place.played));
        scene = undefined;
      }
      const next = scenes.current;
      const place = next?.places.get(id);
      if (!next || !place || place.left) return false;
      if (next.aborted) { scenes.leave(next, id); return false; }
      configure(place.route.map(instruction => ({ ...instruction })));
      scene = next;
      return true;
    },
    frame(animation: string, interacting: boolean) {
      if (!scene) return;
      if (scene.host === id && scene.request && cancelled(scene.request)) scene.aborted = true;
      const place = scene.places.get(id)!;
      if (place.left || !interacting || animation !== place.route[place.route.length - 1].animation) return;
      place.arrived = true;
      return { time: scene.aborted ? null : scene.time, seat: place.seat,
        played() { place.played = true; },
        get complete() { return scene!.aborted || [...scene!.places.values()].every(item => item.played); },
      };
    },
  };
}
