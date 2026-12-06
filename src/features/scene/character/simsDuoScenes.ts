import { Vector3 } from 'three';
import type { AgentInstruction } from '../ai/aiTypes';
import { isAgentDestinationFree } from '../ai/agent/agentAvoidance';
import { getZoneDestination } from '../ai/navigation/destinations';
import { segmentFree, type Point } from '../ai/navigation/geometry';
import { getWalkableGroundY } from '../ai/navigation/groundElevation';
import { getAgentProfile } from '../ai/navigation/obstacles';
import { getNavigationGraph } from '../ai/navigation/service';
import { OccupancyManager } from '../ai/occupancyManager';
import { SIMS_TABLE_IDS, type SimsTableId } from '../simsDining';
import { hugPartnerTransform, type Sims4Hug } from '../../sims4-comparison/sims4Hug';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
import { isSimsDuo, type SimsCommandRequest, type SimsDuoKind, type SimsVenue } from './simsaCommands';
import { preferredTableSeat, startSimsMeal, tableRoute, type MealProgress, type TableSeat } from './simsaLife';
import type { MealProps } from './SimsaMealProps';
import { SIMS_LABELS, type StudioSimId } from './simsProfiles';
import type { SimsHousehold } from './simsHousehold';
import type { createSimsRelationships } from './simsRelationships';
import { bedSeatObjects, EAST_SOFA, freeSimsSeats, WEST_SOFA } from './simsSeating';
import type { ServicePlace, SimsMealService } from './simsMealService';

type Place = { route: AgentInstruction[]; seat?: TableSeat; table?: SimsTableId; arrived: boolean; played: boolean; left: boolean; departing?: boolean };
type Group = { joining: Set<StudioSimId>; breaks: Set<StudioSimId>; talked: Set<StudioSimId>; closing: boolean; settledTime: number };
export type SimsGroupSnapshot = {
  seated: StudioSimId[]; arriving: StudioSimId[]; away: StudioSimId[]; departing: StudioSimId[];
};
export type SimsDuoScene = {
  host: StudioSimId;
  kind: SimsDuoKind;
  request?: SimsCommandRequest;
  places: Map<StudioSimId, Place>;
  time: number | null;
  aborted: boolean;
  storedMeal?: boolean;
  group?: Group;
};

export const defaultSimsPartner: Record<StudioSimId, StudioSimId> = {
  simsa: 'sims-native', 'lara-sim': 'simsa', 'sims-native': 'sims-mannequin', 'sims-mannequin': 'sims-native',
};
export const otherSims = (host: StudioSimId) => (Object.keys(SIMS_LABELS) as StudioSimId[]).filter(actor => actor !== host);
export function requestedGuests(host: StudioSimId, request: SimsCommandRequest) {
  return request.command === 'groupTable'
    ? [...new Set(request.guests ?? otherSims(host))].filter(actor => actor !== host)
    : [request.partner ?? defaultSimsPartner[host]];
}

export function duoMealProps(scene: SimsDuoScene | undefined, id: StudioSimId, clip: string): MealProps | undefined {
  if (scene?.kind !== 'mealTogether') return;
  const place = scene.places.get(id)!;
  if (place.arrived && scene.time !== null && !scene.aborted) {
    return { plate: clip === SIMS4_HOUSEHOLD.eat[0] ? 'table' : 'hand', eaten: place.played, seat: place.seat, table: place.table };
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

const READY_TO_SHARE_HUNGER = 0.5;
const URGENT_HUNGER = 0.8;
const GROUP_SECONDS = 28;
const GROUP_RETURN_DEADLINE = GROUP_SECONDS * 3;
export function createSimsDuoScenes(tableReserved: (table: SimsTableId) => boolean, house: SimsHousehold, relationships: ReturnType<typeof createSimsRelationships>,
  onGroup: (state: SimsGroupSnapshot | undefined) => void = () => {}, mealService?: SimsMealService) {
  const actors = new Map<StudioSimId, { canAccept: () => boolean; position: () => Point; request: () => SimsCommandRequest | undefined; hunger: () => number }>();
  let current: SimsDuoScene | undefined;
  let cook: StudioSimId | undefined;
  const publishGroup = () => {
    const scene = current;
    const group = scene?.group;
    if (!scene || !group || group.closing) { onGroup(undefined); return; }
    const active = [...scene.places].filter(([, place]) => !place.left);
    onGroup({
      seated: active.filter(([, place]) => place.arrived && !place.departing).map(([id]) => id),
      arriving: [...active.filter(([, place]) => !place.arrived && !place.departing).map(([id]) => id), ...group.joining],
      away: [...group.breaks],
      departing: active.filter(([id, place]) => place.departing && !group.breaks.has(id)).map(([id]) => id),
    });
  };
  const rank = (host: StudioSimId, choices: StudioSimId[]) => relationships.rank(host, choices, defaultSimsPartner[host]);
  const hasPriority = (host: StudioSimId, request?: SimsCommandRequest, guests?: StudioSimId[]) => {
    const participants = [host, ...(guests ?? (request ? requestedGuests(host, request) : [defaultSimsPartner[host]]))];
    for (const [actor, member] of actors) {
      const prior = member.request();
      if (!prior || !isSimsDuo(prior.command) || prior.phase === 'done' || prior.phase === 'cancelled'
        || prior.id >= (request?.id ?? Infinity)) continue;
      if (participants.includes(actor) || requestedGuests(actor, prior).some(id => participants.includes(id))) return false;
    }
    return true;
  };
  const release = (id: StudioSimId, place: Place) => {
    const step = place.route[0];
    if (step.smartObjectId && step.slotId) OccupancyManager.releaseSlot(step.smartObjectId, step.slotId, id);
  };
  const sitOnFurniture = (venue: SimsVenue, participants: StudioSimId[], used = new Set<string>()) => {
    const objects = venue === 'beds' ? bedSeatObjects() : [WEST_SOFA, EAST_SOFA];
    const places: Pick<Place, 'route'>[] = [];
    for (const [index, actor] of participants.entries()) {
      const place = freeSimsSeats(actor, objects).find(place => !used.has(`${place.id}:${place.slot}`));
      if (!place) return;
      used.add(`${place.id}:${place.slot}`);
      places.push({ route: [{ type: 'USE_OBJECT', smartObjectId: place.id, slotId: place.slot, waitForAnimation: true,
        animation: SIMS4_HOUSEHOLD[index === 0 ? 'tableTalk' : 'tableListen'][0], skipWhenUnavailable: true, repeatCount: 1 }] });
    }
    return places;
  };
  const hasIncomingRequest = (id: StudioSimId) => [...actors].some(([actor, member]) => {
    const request = member.request();
    return request && isSimsDuo(request.command) && (request.phase === 'waiting' || request.phase === 'running')
      && requestedGuests(actor, request).includes(id);
  });
  const availableGuests = (host: StudioSimId) => rank(host, [...actors.keys()].filter(id => id !== host
    && actors.get(id)?.canAccept() && !hasIncomingRequest(id)));
  const sit = (kind: SimsDuoKind, participants: StudioSimId[]): Pick<Place, 'table' | 'seat' | 'route'>[] | undefined => {
    const preferred = preferredTableSeat(participants[0]);
    const opposite = preferred === 'south' ? 'north' : 'south';
    const tables = SIMS_TABLE_IDS.filter(table => !tableReserved(table));
    const layouts: SimsTableId[][] = participants.length > 2 ? [tables] : tables.map(table => [table]);
    for (const layout of layouts) {
      const slots = layout.flatMap<{ table: SimsTableId; seat: TableSeat }>(table => [{ table, seat: preferred }, { table, seat: opposite }]);
      if (slots.length < participants.length) continue;
      const places = participants.map<Pick<Place, 'table' | 'seat' | 'route'>>((actor, index) => {
        const { seat, table } = slots[index];
        const animation = kind === 'mealTogether' ? 'eat' : index === 0 ? 'tableTalk' : 'tableListen';
        return { table, seat, route: tableRoute(actor, animation, seat, table) };
      });
      if (places.every(place => place.route.length)) return places;
    }
  };
  const invite = (host: StudioSimId, kind: SimsDuoKind, hug: Sims4Hug, request?: SimsCommandRequest,
    guests = request ? requestedGuests(host, request) : availableGuests(host).slice(0, 1), stored = false) => {
    if (cook && !request && kind !== 'mealTogether') return false;
    if (current || guests.length < (kind === 'groupTable' ? 2 : 1) || !hasPriority(host, request, guests)) return false;
    const leader = actors.get(host);
    if (!leader || guests.includes(host) || guests.some(actor => !actors.get(actor)?.canAccept())) return false;
    const participants = [host, ...guests];
    const placement = kind === 'hug'
      ? gardenRoutes(host, guests[0], leader.position(), actors.get(guests[0])!.position(), hug)?.map(route => ({ route, seat: undefined, table: undefined }))
      : kind === 'groupTable' && request?.venue && request.venue !== 'tables' ? sitOnFurniture(request.venue, participants)
      : sit(kind, participants);
    if (!placement) return false;
    const places = new Map<StudioSimId, Place>();
    for (const [index, actor] of participants.entries()) {
      const place = placement[index];
      const step = place.route[0];
      if (step.smartObjectId && step.slotId && !OccupancyManager.claimSlot(step.smartObjectId, step.slotId, actor)) {
        for (const [id, reserved] of places) release(id, reserved);
        return false;
      }
      places.set(actor, { ...place, arrived: false, played: false, left: false });
    }
    if (stored && !house.share(host, guests)) {
      for (const [id, place] of places) release(id, place);
      return false;
    }
    current = { host, kind, request, places, aborted: false, time: null, storedMeal: stored,
      group: kind === 'groupTable' ? { joining: new Set(), breaks: new Set(), talked: new Set(), closing: false, settledTime: 0 } : undefined };
    if (current.group) publishGroup();
    return true;
  };
  const endGroup = (scene: SimsDuoScene) => {
    const group = scene.group!;
    if (group.closing) return;
    group.closing = true;
    group.joining.clear();
    group.breaks.clear();
    publishGroup();
  };
  const leave = (scene: SimsDuoScene, id: StudioSimId) => {
    const place = scene.places.get(id)!;
    if (place.left) return;
    if (!place.played && !scene.group) scene.aborted = true;
    place.left = true;
    release(id, place);
    if (scene.group && place.played) scene.group.talked.add(id);
    if (scene.kind === 'mealTogether') {
      if (place.played) house.ate();
      if (scene.storedMeal) house.release(id, place.played);
      else if (!place.played) house.cooked(1);
    }
    if (current !== scene) return;
    if (scene.group && !scene.group.closing) {
      if ([...scene.places.values()].filter(item => !item.left && !item.departing).length < 2
        && !scene.group.breaks.size && !scene.group.joining.size) endGroup(scene);
      else publishGroup();
    }
    if ([...scene.places.values()].every(item => item.left)) {
      if (scene.kind === 'mealTogether' && !scene.aborted) {
        const diners = [...scene.places].filter(([, place]) => place.played && place.table && place.seat);
        if (diners.length > 1) {
          const [host, guest, secondGuest] = diners;
          mealService?.afterMeal(diners.map(([, place]) => ({ table: place.table!, seat: place.seat! })),
            guest[0], secondGuest?.[0] ?? host[0]);
        }
      }
      const members = scene.group ? [...scene.group.talked] : [...scene.places.keys()];
      if (!scene.aborted && members.length > 1) relationships.met(members, scene.kind === 'hug' ? 2 : 1);
      current = undefined;
      if (scene.group) publishGroup();
    }
  };
  const requestJoin = (id: StudioSimId) => {
    const scene = current, group = scene?.group;
    if (!scene || !group || group.closing || !actors.has(id)) return false;
    if ((!scene.places.get(id)?.left && scene.places.has(id)) || group.joining.has(id) || group.breaks.has(id)) return false;
    group.joining.add(id);
    publishGroup();
    return true;
  };
  const admit = (id: StudioSimId) => {
    const scene = current, group = scene?.group;
    if (!scene || !group || group.closing || !group.joining.has(id) || !actors.get(id)?.canAccept()) return;
    const venue = scene.request?.venue ?? 'tables';
    const held = new Set([...scene.places.values()].filter(place => !place.left).map(({ route: [step] }) => `${step.smartObjectId}:${step.slotId}`));
    const best = venue === 'tables' ? SIMS_TABLE_IDS.flatMap(table => {
      if (tableReserved(table)) return [];
      return (['south', 'north'] as const).filter(seat => !held.has(`${table}:${seat}`))
        .map(seat => ({ seat, table, route: tableRoute(id, 'tableListen', seat, table) }));
    }).find(place => place.route.length) : sitOnFurniture(venue, [id], held)?.[0];
    if (!best) return;
    const step = best.route[0];
    if (!OccupancyManager.claimSlot(step.smartObjectId!, step.slotId!, id)) return;
    scene.places.set(id, { ...best, arrived: false, played: false, left: false });
    group.joining.delete(id);
    publishGroup();
  };
  return {
    get current() { return current; },
    get preparingMeal() { return cook !== undefined; },
    hasPriority, hasIncomingRequest, invite, leave,
    admit, requestJoin,
    arrived(scene: SimsDuoScene, place: Place) {
      if (place.arrived) return;
      place.arrived = true;
      if (scene.group) publishGroup();
    },
    isOnBreak(id: StudioSimId) { return current?.group?.breaks.has(id) === true; },
    requestBreak(id: StudioSimId) {
      const scene = current, group = scene?.group, place = scene?.places.get(id);
      if (!group || group.closing || !place?.arrived || place.left || place.departing || scene?.time == null) return false;
      place.departing = true;
      group.breaks.add(id);
      publishGroup();
      return true;
    },
    returnFromBreak(id: StudioSimId) {
      if (current?.group?.breaks.delete(id)) requestJoin(id);
    },
    isJoining(id: StudioSimId) { return current?.group?.joining.has(id) === true; },
    requestLeave(id: StudioSimId) {
      const scene = current, group = scene?.group;
      if (!scene || !group) return;
      group.joining.delete(id);
      group.breaks.delete(id);
      const place = scene.places.get(id);
      if (place && !place.left) place.departing = true;
      publishGroup();
    },
    startMeal(host: StudioSimId, period: 'breakfast' | 'mealtime' | 'betweenMeals') {
      if (cook || current || hasIncomingRequest(host)) return;
      const maximum = Math.max(house.portions, house.ingredients);
      if (!maximum) return;
      const hunger = actors.get(host)?.hunger() ?? 0;
      if (hunger < (period === 'betweenMeals' ? URGENT_HUNGER : READY_TO_SHARE_HUNGER)) return;
      const guests = availableGuests(host).filter(id => actors.get(id)!.hunger() >= READY_TO_SHARE_HUNGER).slice(0, maximum - 1);
      if (!guests.length && hunger < URGENT_HUNGER) return;
      const menu = period === 'breakfast' ? 'breakfast' : hunger >= URGENT_HUNGER ? 'cold' : 'hot';
      const meal = startSimsMeal(host, house, undefined, guests, menu);
      if (meal) cook = host;
      return meal;
    },
    serveMeal(host: StudioSimId, meal: MealProgress, hug: Sims4Hug) {
      if (!meal.guests.length) return null;
      if (mealService?.isSetting(host)) return false;
      const planned = meal.request ? meal.guests : meal.guests.filter(id => {
        const actor = actors.get(id);
        return actor && actor.canAccept() && actor.hunger() >= READY_TO_SHARE_HUNGER && !hasIncomingRequest(id);
      });
      const count = meal.stored ? meal.servings - 1 : meal.unserved ?? 0;
      for (let size = Math.min(count, planned.length); size > 0; size--) {
        if (meal.request && size !== planned.length) return false;
        if (invite(host, 'mealTogether', hug, meal.request, planned.slice(0, size), meal.stored)) {
          if (!meal.stored) {
            house.cooked(count - size);
            meal.unserved = 0;
          }
          return true;
        }
      }
      return meal.request ? false : null;
    },
    prepareMeal(host: StudioSimId, meal: MealProgress) {
      if (!mealService || current || !meal.guests.length || mealService.hasPreparation(host)) return;
      const helper = meal.guests.find(id => actors.get(id)?.canAccept());
      const placement = helper && sit('mealTogether', [host, ...meal.guests]);
      if (helper && placement) {
        const seats: ServicePlace[] = placement.flatMap(place => place.table && place.seat ? [{ table: place.table, seat: place.seat }] : []);
        mealService.prepare(host, helper, seats);
      }
    },
    releaseCook(id: StudioSimId) {
      if (cook === id) cook = undefined;
      mealService?.cancelPreparation(id);
    },
    recordHug(first: StudioSimId, second: StudioSimId) { relationships.met([first, second], 2); },
    tick(delta: number) {
      const scene = current, group = scene?.group;
      if (scene && group) {
        if (scene.aborted) { endGroup(scene); return; }
        const present = [...scene.places.values()].filter(place => !place.left && !place.departing);
        if (scene.time === null) {
          if (present.length > 1 && present.every(place => place.arrived)) scene.time = 0;
        } else {
          scene.time += delta;
          if (!group.breaks.size && !group.joining.size && present.every(place => place.arrived)) group.settledTime += delta;
          if (scene.time >= GROUP_RETURN_DEADLINE || group.settledTime >= GROUP_SECONDS) endGroup(scene);
        }
        return;
      }
      if (current && !current.aborted && [...current.places.values()].every(place => place.arrived)) {
        if (current.time === null && current.kind === 'mealTogether') mealService?.dining();
        current.time = current.time === null ? 0 : current.time + delta;
      }
    },
    register(id: StudioSimId, canAccept: () => boolean, position: () => Point, request: () => SimsCommandRequest | undefined, hunger: () => number) {
      actors.set(id, { canAccept, position, request, hunger });
      return () => {
        actors.delete(id);
        mealService?.leave(id);
        if (cook === id) cook = undefined;
        if (current?.places.has(id)) {
          const scene = current;
          scene.aborted = true;
          for (const actor of scene.places.keys()) leave(scene, actor);
        }
      };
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
        if (scenes.current === scene && !scene.group) return true;
        const place = scene.places.get(id)!;
        settled(scene, !scene.aborted
          && (scene.group ? place.played : [...scene.places.values()].every(place => place.played)));
        scene = undefined;
      }
      scenes.admit(id);
      const next = scenes.current;
      const place = next?.places.get(id);
      if (!next || !place || place.left) return false;
      if (next.aborted || next.group?.closing || place.departing) { scenes.leave(next, id); return false; }
      configure(place.route.map(instruction => ({ ...instruction })));
      scene = next;
      return true;
    },
    frame(animation: string, interacting: boolean) {
      if (!scene) return;
      if (scene.host === id && scene.request && cancelled(scene.request)) scene.aborted = true;
      const place = scene.places.get(id)!;
      if (place.left || !interacting || animation !== place.route[place.route.length - 1].animation) return;
      scenes.arrived(scene, place);
      const group = scene.group;
      const active = group ? [...scene.places].filter(([, person]) => person.arrived && !person.departing && !person.left) : [];
      const speaker = active.find(([actor]) => actor === scene!.host) ?? active[0];
      if (group && (scene.time ?? 0) > 0) place.played = true;
      return { time: scene.aborted ? null : scene.time, seated: scene.kind !== 'hug', loop: Boolean(group),
        animation: group ? SIMS4_HOUSEHOLD[speaker?.[0] === id ? 'tableTalk' : 'tableListen'][0] : undefined,
        played() { place.played = true; },
        get complete() { return scene!.aborted || (group ? group.closing || !!place.departing : [...scene!.places.values()].every(item => item.played)); },
      };
    },
  };
}
