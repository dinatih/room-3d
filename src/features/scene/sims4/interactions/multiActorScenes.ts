import { Vector3 } from 'three';
import type { SimInstruction } from '../objects/types';
import { actorClearance, isSimDestinationFree } from '../routing/avoidance';
import { getRandomZoneDestination, getZoneDestination } from '../routing/destinations';
import { CLEARANCE_ERROR, segmentFree, type Point } from '../routing/geometry';
import { getWalkableGroundY } from '../routing/groundElevation';
import { getSimProfile } from '../routing/obstacles';
import { RoutingPending } from '../routing/routingScope';
import { getNavigationGraph } from '../routing/routeService';
import { ReservationHandler } from '../reservations/reservationHandler';
import { HUMAN_BODY_RADIUS } from '../../doorObstacles';
import { hugPartnerTransform, type Sims4Hug, type Sims4HugManifest } from '../../../sims4-comparison/sims4Hug';
import { SIMS4_HOUSEHOLD } from '../../../sims4-comparison/sims4HouseholdAnimations';
import { isSimsMultiActor, isSimsExercise, SIMS_COMMANDS, simsCommandLabel, type SimsCommandRequest, type SimsMultiActorKind, type ObjectSlotTarget, type SimsVenue } from './commands';
import { CARE_POSE, careDuration, isCarePose, poseSimsCare, SIMS_EXERCISE_CLIP, type bindSimsCareRig } from './care';
import { startSimsMeal, type MealProgress, type TableSeat } from '../autonomy/life';
import type { MealProps } from '../objects/MealProps';
import { SIM_PROFILES, SIMS_LABELS, type SimId } from '../autonomy/simInfo';
import type { SimsHousehold } from '../autonomy/household';
import { relationship, type createRelationships } from '../autonomy/relationships';
import { bedSeatObjects, EAST_SOFA, freeSimsSeats, GARDEN_SOFAS, isRestSeat, isShelteredSeat, MEAL_EAT_REPEATS, neighbouringSimsSeats, SIMS_SEAT_IDLE, WEST_SOFA } from '../postures/seating';
import { SALON_SEAT_DIAMETER, SALON_SEAT_POSITION, SIMS_SALON_SEAT } from '../postures/salonSeat';
import { SIMS_DANCE_TEMPOS, type SimsSocialDecision, type SimsSocialInteraction } from './social';
import { studioSequenceDuration, studioSequenceFrame } from '../postures/asm';
import { createSpontaneousHugs, pickSeatedHugState, type SeatedHug, type SeatPose } from './spontaneousHugs';
import type { SeatedHugClip } from './hugClips';
import { createJigReservationManager } from '../routing/jigs';
import { createSocialBroadcaster } from '../autonomy/broadcasters';
import { autonomousMultiActorClips, autonomousAffordance } from '../autonomy/autonomousInteractions';
import { combatScenarioToMultiActorClips, generateCombatScenario, getCombatPreset } from '../../animations/combatScenarios';

const SMART_MULTI_ACTOR_WAIT = 'sims-smart-multiActor';
type SmartMultiActor = {
  target: ObjectSlotTarget;
  origin: [number, number, number];
  yaw: number;
  roleB: SimId;
  clips: ReturnType<typeof autonomousMultiActorClips>;
  duration: number;
};

export function multiActorClips(scene: SimsMultiActorScene, actor: SimId) {
  const multiActor = scene.smartMultiActor;
  return multiActor ? multiActor.clips.map(clip => actor === multiActor.roleB ? clip.animB : clip.animA) : [];
}

type Place = { route: SimInstruction[]; seat?: TableSeat; table?: string; arrived: boolean; played: boolean; left: boolean;
  departing?: boolean; replacement?: Place; toiletBreak?: 'leaving' | 'away' | 'returning'; eatTime?: number };
type Group = { venue: SimsVenue; joining: Set<SimId>; breaks: Set<SimId>; talked: Set<SimId>; closing: boolean; settledTime: number };
type VisitStage = 'welcome' | 'table' | 'farewell';
type Visit = { stage: VisitStage; ready: Set<SimId>; meal: boolean; sipping: boolean };
export type SimsGroupSnapshot = {
  seated: SimId[]; arriving: SimId[]; away: SimId[]; departing: SimId[];
  hug?: boolean;
  indoors?: boolean;
};
export type SimsMultiActorScene = {
  host: SimId;
  kind: SimsMultiActorKind | 'smartObject';
  request?: SimsCommandRequest;
  places: Map<SimId, Place>;
  time: number | null;
  aborted: boolean;
  venue?: SimsVenue;
  storedMeal?: boolean;
  group?: Group;
  hugGroup?: { third: SimInstruction[]; joining?: SimId };
  social?: SimsSocialInteraction;
  socialDone?: boolean;
  declined?: boolean;
  massageReceivers?: Set<SimId>;
  beatTime?: number;
  mealChatTime?: number;
  visit?: Visit;
  seatedHug?: SeatedHug;
  smartMultiActor?: SmartMultiActor;
  broadcastId?: string;
};

export const simsSceneLabel = (scene: SimsMultiActorScene) =>
  scene.kind === 'smartObject' ? scene.smartMultiActor?.target.label ?? 'Activité à deux' : SIMS_COMMANDS[scene.kind];
export const activeSceneActors = (scene: SimsMultiActorScene) =>
  [...scene.places].filter(([, place]) => !place.left).map(([actor]) => actor);

const isMealScene = (scene: SimsMultiActorScene) => scene.kind === 'mealTogether' || scene.visit?.meal === true && scene.visit.stage === 'table';
const CHAT_TURN_SECONDS = 5;

export const defaultSimsPartner: Record<SimId, SimId> = {
  simsa: 'dinatih',
  dinatih: 'simsa',
  'marissa-sim': 'dinatih',
  'rosanna-sim': 'delphina-sim',
  'delphina-sim': 'rosanna-sim',
  'cha-sim': 'sabira-sim',
  'sabira-sim': 'cha-sim',
  'sara-sim': 'helena-sim',
  'helena-sim': 'sara-sim',
  'lucia-sim': 'simsa',
  'inyeong-sim': 'dinatih',
  'angelina-sim': 'sandra-sim',
  'sandra-sim': 'angelina-sim',
  'safa-sim': 'rajaa-sim',
  'rajaa-sim': 'safa-sim',
  'lgbta-sim': 'romana-sim',
  'romana-sim': 'lgbta-sim',
};
export const otherSims = (host: SimId) => (Object.keys(SIMS_LABELS) as SimId[]).filter(actor => actor !== host);
export function requestedGuests(host: SimId, request: SimsCommandRequest) {
  if (isSimsExercise(request.command)) return [];
  return request.command === 'groupTable'
    ? [...new Set(request.guests ?? otherSims(host))].filter(actor => actor !== host)
    : [request.partner ?? defaultSimsPartner[host]];
}

export function multiActorMealProps(scene: SimsMultiActorScene | undefined, id: SimId, clip: string, instruction?: SimInstruction): MealProps | undefined {
  const prop = scene?.request?.aperitif ? 'cup' : scene?.request?.prop;
  if (scene && prop && !scene.aborted) {
    const place = scene.places.get(id);
    if (place?.arrived && !place.left && !place.replacement) {
      return { [prop]: prop === 'cup' && clip === SIMS4_HOUSEHOLD.visitDrink[0] ? 'hand' : 'sink' };
    }
  }
  if (scene?.visit) {
    if (scene.aborted || scene.visit.stage === 'welcome') return {};
    const place = scene.places.get(id)!;
    if (scene.visit.stage === 'farewell') {
      if (scene.visit.meal || id !== scene.host) return {};
      return { cup: instruction?.slotId === 'wash-dishes' ? 'hand' : 'sink' };
    }
    if (scene.visit.meal) return { plate: 'hand', eaten: place.played };
    const guest = [...scene.places].find(([actor]) => actor !== scene.host)![1];
    if (scene.visit.sipping && !guest.played) return id === scene.host ? {} : { cup: 'hand' };
    return id !== scene.host ? {} : { cup: 'hand' };
  }
  if (scene?.kind !== 'mealTogether') return;
  const place = scene.places.get(id)!;
  if (place.arrived && !scene.aborted) {
    return { plate: 'hand', eaten: place.played };
  }
  return id === scene.host ? { plate: 'hand' } : {};
}

function visitRoute(scene: SimsMultiActorScene, id: SimId): SimInstruction[] {
  const { stage, meal } = scene.visit!;
  const host = id === scene.host;
  const door: SimInstruction = { type: 'MOVE_TO', targetZoneId: host ? 'entrance-host' : 'entrance-outside' };
  if (stage === 'welcome') return [door];
  if (stage === 'farewell') return host && !meal
    ? [{ type: 'MOVE_TO', objectId: 'cuisine-group', slotId: 'wash-dishes' }, door] : [door];
  const seats = scene.places.get(id)!.route;
  return host ? seats : [{ type: 'MOVE_TO', targetZoneId: 'entrance-inside' }, ...seats];
}

function standingRoute(point: Point, rotY: number, animation: string, y = getWalkableGroundY(point.x, point.z)): SimInstruction[] {
  const targetPos: [number, number, number] = [point.x, y, point.z];
  return [{ type: 'MOVE_TO', targetPos }, { type: 'WAIT', targetPos, rotY, animation, waitForAnimation: true }];
}

function groupHugRoutes(host: SimId, start: Point) {
  const center = getZoneDestination('garden', host, start);
  const graph = getNavigationGraph(getSimProfile(host));
  const spacing = HUMAN_BODY_RADIUS * 2;
  const radius = spacing / Math.sqrt(3);
  for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const formation = [0, 1, 2].map(index => {
      const angle = turn + index * 2 * Math.PI / 3;
      return { x: center.x + radius * Math.sin(angle), z: center.z + radius * Math.cos(angle), angle };
    });
    if (formation.some(point => !segmentFree(center, point, graph.obstacles) || !isSimDestinationFree(host, point))
      || !graph.canReach(start, formation[0])) continue;
    return formation.map(point => standingRoute(point, point.angle + Math.PI, CARE_POSE));
  }
}

function gardenRoutes(host: SimId, guest: SimId, start: Point, from: Point, hug: Sims4Hug) {
  const anchor = getZoneDestination('garden', host, start);
  const graph = getNavigationGraph(getSimProfile(guest));
  const relative = hugPartnerTransform(hug);
  const up = new Vector3(0, 1, 0);
  const approach = Math.atan2(anchor.x - start.x, anchor.z - start.z);
  for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const yaw = approach + turn;
    const offset = relative.offset.clone().applyAxisAngle(up, yaw);
    const target = { x: anchor.x + offset.x, z: anchor.z + offset.z };
    if (!segmentFree(anchor, target, graph.obstacles) || !isSimDestinationFree(guest, target)
      || !graph.canReach(from, target)) continue;
    const height = getWalkableGroundY(anchor.x, anchor.z);
    return [standingRoute(anchor, yaw, hug.x.clip, height), standingRoute(target, yaw + relative.yaw, hug.y.clip, height + offset.y)];
  }
}

function danceRoutes(host: SimId, guest: SimId, start: Point) {
  const anchor = getZoneDestination('living', host, start);
  const graph = getNavigationGraph(getSimProfile(guest));
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const target = { x: anchor.x + Math.sin(yaw) * HUMAN_BODY_RADIUS * 2, z: anchor.z + Math.cos(yaw) * HUMAN_BODY_RADIUS * 2 };
    if (segmentFree(anchor, target, graph.obstacles) && isSimDestinationFree(guest, target)) {
      return [standingRoute(anchor, yaw, CARE_POSE), standingRoute(target, yaw + Math.PI, CARE_POSE)].map(route => ({ route }));
    }
  }
}

function salonRoutes(host: SimId, guest: SimId) {
  const seat = freeSimsSeats(host, [SIMS_SALON_SEAT])[0];
  if (!seat) return;
  const [x, , z] = SALON_SEAT_POSITION;
  const graph = getNavigationGraph(getSimProfile(guest));
  const clearance = SALON_SEAT_DIAMETER / 2 + HUMAN_BODY_RADIUS;
  for (const bearing of [Math.PI, Math.PI * 3 / 4, -Math.PI * 3 / 4]) {
    const target = { x: x + Math.sin(bearing) * clearance, z: z + Math.cos(bearing) * clearance };
    if (!isSimDestinationFree(guest, target) || !graph.canReach({ x: seat.approach[0], z: seat.approach[2] }, target)) continue;
    return [{ route: [{ type: 'USE_OBJECT', objectId: seat.id, slotId: seat.slot, animation: CARE_POSE,
      waitForAnimation: true, repeatCount: 1, skipWhenUnavailable: true } satisfies SimInstruction] },
    { route: standingRoute(target, bearing + Math.PI, CARE_POSE) }];
  }
}

const READY_TO_SHARE_HUNGER = 0;
const URGENT_HUNGER = -60;
const GROUP_SECONDS = 28;
const GROUP_RETURN_DEADLINE = GROUP_SECONDS * 3;
const DANCE_SECONDS = 12;
const isConversation = (kind: SimsMultiActorScene['kind']) =>
  kind === 'table' || kind === 'groupTable' || kind === 'disagreement' || kind === 'reconciliation';

export function createSocialScenes(_tableReserved: (table: string) => boolean, house: SimsHousehold, relationships: ReturnType<typeof createRelationships>,
  onGroup: (state: SimsGroupSnapshot | undefined) => void = () => {}, _mealService?: unknown, seekShelter: () => boolean = () => false,
  onSharedMeal?: (diners: SimId[]) => void, onSocial: (state: SimsSocialInteraction | undefined) => void = () => {},
  clock: () => number = () => 0, getStaticObstacles?: () => import('../routing/geometry').Polygon[][]) {
  const jigs = createJigReservationManager();
  const broadcaster = createSocialBroadcaster(clock);
  let broadcastSerial = 0;
  const actors = new Map<SimId, {
    canAccept: () => boolean;
    position: () => SeatPose;
    request: () => SimsCommandRequest | undefined;
    hunger: () => number;
    betweenActions: () => boolean;
    isSleepingAtNight: () => boolean;
  }>();
  const careRigs = new Map<SimId, ReturnType<typeof bindSimsCareRig>>();
  const spontaneous = createSpontaneousHugs(relationships);
  let previousComfortHug: SeatedHugClip | undefined;
  const activeScenes: SimsMultiActorScene[] = [];
  let cook: SimId | undefined;
  const sceneFor = (id: SimId): SimsMultiActorScene | undefined =>
    activeScenes.find(scene => {
      const place = scene.places.get(id);
      return place !== undefined && !place.left;
    });
  const busySceneFor = (participants: readonly SimId[]): SimsMultiActorScene | undefined =>
    activeScenes.find(scene => participants.some(id => {
      const place = scene.places.get(id);
      return place !== undefined && !place.left;
    }));
  const groupScene = () => activeScenes.find(scene => (scene.group && !scene.group.closing) || (scene.hugGroup && !scene.aborted));
  const updateSocial = (scene: SimsMultiActorScene, social: SimsSocialInteraction) => {
    scene.social = social;
    onSocial(social);
  };
  const endSocial = (scene: SimsMultiActorScene, success: boolean) => {
    scene.socialDone = true;
    scene.declined = !success;
    if (success) for (const place of scene.places.values()) place.played = true;
    onSocial(undefined);
  };
  const recordMassage = (scene: SimsMultiActorScene, receiver: SimId) => {
    if (scene.time && !scene.aborted) (scene.massageReceivers ??= new Set()).add(receiver);
  };
  const publishGroup = () => {
    const scene = groupScene();
    const group = scene?.group;
    if (scene?.hugGroup && !scene.aborted) {
      const active = [...scene.places].filter(([, place]) => !place.left);
      onGroup({ hug: true, seated: active.filter(([, place]) => place.arrived).map(([id]) => id),
        arriving: [...active.filter(([, place]) => !place.arrived).map(([id]) => id),
          ...(scene.hugGroup.joining ? [scene.hugGroup.joining] : [])], away: [], departing: [] });
      return;
    }
    if (!scene || !group || group.closing) { onGroup(undefined); return; }
    const active = [...scene.places].filter(([, place]) => !place.left);
    onGroup({
      seated: active.filter(([, place]) => place.arrived && !place.departing && !place.replacement).map(([id]) => id),
      arriving: [...active.filter(([, place]) => (!place.arrived || place.replacement) && !place.departing).map(([id]) => id), ...group.joining],
      away: [...group.breaks],
      departing: active.filter(([id, place]) => place.departing && !group.breaks.has(id)).map(([id]) => id),
      indoors: group.venue === 'beds',
    });
  };
  const rank = (host: SimId, choices: SimId[]) => relationships.rank(host, choices, defaultSimsPartner[host]);
  const blockingPriorRequest = (host: SimId, request?: SimsCommandRequest, guests?: SimId[]) => {
    const participants = [host, ...(guests ?? (request ? requestedGuests(host, request) : [defaultSimsPartner[host]]))];
    for (const [actor, member] of actors) {
      const prior = member.request();
      if (!prior || !isSimsMultiActor(prior.command) || prior.phase === 'done' || prior.phase === 'cancelled'
        || prior.id >= (request?.id ?? Infinity)) continue;
      if (participants.includes(actor) || requestedGuests(actor, prior).some(id => participants.includes(id))) {
        return { actor, request: prior };
      }
    }
  };
  const hasPriority = (host: SimId, request?: SimsCommandRequest, guests?: SimId[]) =>
    !blockingPriorRequest(host, request, guests);
  const release = (id: SimId, place: Place) => {
    const step = place.route[0];
    if (step.objectId && step.slotId) ReservationHandler.releaseSlot(step.objectId, step.slotId, id);
    if (place.replacement) release(id, place.replacement);
  };
  const sitOnFurniture = (venue: SimsVenue, participants: SimId[], used = new Set<string>()) => {
    const objects = venue === 'beds' ? bedSeatObjects() : GARDEN_SOFAS;
    const candidates = participants.map(actor => freeSimsSeats(actor, objects, actors.get(actor)?.position())
      .filter(({ id, slot }) => !seekShelter() || isShelteredSeat(id, slot)));
    const facingBeds = venue === 'beds' && objects.length === 2;
    const perBed = Math.ceil((participants.length + used.size) / objects.length);
    const taken = new Set(used);
    const assign = (index: number): Pick<Place, 'route'>[] | undefined => {
      if (index === participants.length) return [];
      const count = (id: string) => [...taken].filter(key => key.startsWith(`${id}:`)).length;
      const facing = ({ id, slot }: typeof candidates[number][number]) => {
        if (objects.some(other => other !== id && taken.has(`${other}:${slot}`))) return 2;
        return Number(candidates.slice(index + 1).some(seats =>
          seats.some(other => other.id !== id && other.slot === slot && !taken.has(`${other.id}:${slot}`))));
      };
      const seats = candidates[index].filter(({ id, slot }) =>
        !taken.has(`${id}:${slot}`) && (!facingBeds || count(id) < perBed));
      if (facingBeds) seats.sort((a, b) => count(a.id) - count(b.id) || facing(b) - facing(a));
      for (const { id, slot } of seats) {
        const key = `${id}:${slot}`;
        taken.add(key);
        const remaining = assign(index + 1);
        if (remaining) return [{ route: [{ type: 'USE_OBJECT', objectId: id, slotId: slot, waitForAnimation: true,
          animation: SIMS4_HOUSEHOLD[index === 0 ? 'tableTalk' : 'tableListen'][0], skipWhenUnavailable: true, repeatCount: 1 }] }, ...remaining];
        taken.delete(key);
      }
    };
    return assign(0);
  };
  const shuffled = <T,>(items: readonly T[]): T[] => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  const seatCarePair = (host: SimId, guest: SimId) => {
    const objects = shuffled([...bedSeatObjects(), EAST_SOFA, WEST_SOFA]);
    for (const object of objects) {
      const usable = ({ id, slot }: ReturnType<typeof freeSimsSeats>[number]) => !seekShelter() || isShelteredSeat(id, slot);
      const receiver = freeSimsSeats(host, [object], actors.get(host)?.position()).filter(usable);
      const helper = freeSimsSeats(guest, [object], actors.get(guest)?.position()).filter(usable);
      const pairs = receiver.flatMap(seat => helper
        .filter(other => other.slot !== seat.slot && neighbouringSimsSeats(
          { type: 'USE_OBJECT', objectId: object, slotId: seat.slot },
          { type: 'USE_OBJECT', objectId: object, slotId: other.slot },
        ))
        .map(beside => [seat, beside] as const));
      if (pairs.length) {
        const picked = pairs[Math.floor(Math.random() * pairs.length)];
        return picked.map(({ id, slot }): Pick<Place, 'route'> => ({ route: [{
          type: 'USE_OBJECT', objectId: id, slotId: slot, animation: CARE_POSE,
          waitForAnimation: true, skipWhenUnavailable: true, repeatCount: 1,
        }] }));
      }
    }
  };
  const hasIncomingRequest = (id: SimId, except?: number) => [...actors].some(([actor, member]) => {
    const request = member.request();
    return request && request.id !== except && isSimsMultiActor(request.command) && (request.phase === 'waiting' || request.phase === 'running')
      && requestedGuests(actor, request).includes(id);
  });
  const availableGuests = (host: SimId) => rank(host, [...actors.keys()].filter(id => id !== host
    && !sceneFor(id) && actors.get(id)?.canAccept() && !hasIncomingRequest(id)));
  const sit = (kind: SimsMultiActorKind, participants: SimId[]): Pick<Place, 'table' | 'seat' | 'route'>[] | undefined => {
    const objects = [...GARDEN_SOFAS, ...bedSeatObjects(), SIMS_SALON_SEAT];
    const candidates = participants.map(actor => freeSimsSeats(actor, objects, actors.get(actor)?.position())
      .filter(({ id, slot }) => !seekShelter() || isShelteredSeat(id, slot)));
    if (candidates.some(seats => !seats.length)) return;
    const meal = kind === 'mealTogether';
    const taken = new Set<string>();
    const assign = (index: number, preferredObject?: string): Pick<Place, 'route'>[] | undefined => {
      if (index === participants.length) return [];
      const seats = candidates[index].filter(({ id, slot }) => !taken.has(`${id}:${slot}`));
      if (preferredObject) {
        seats.sort((a, b) => Number(a.id !== preferredObject) - Number(b.id !== preferredObject));
      }
      for (const { id, slot } of seats) {
        const key = `${id}:${slot}`;
        taken.add(key);
        const remaining = assign(index + 1, preferredObject ?? id);
        if (remaining) {
          const animation = meal ? SIMS4_HOUSEHOLD.eat[0] : SIMS4_HOUSEHOLD[index === 0 ? 'tableTalk' : 'tableListen'][0];
          return [{ route: [{ type: 'USE_OBJECT', objectId: id, slotId: slot, animation,
            waitForAnimation: true, skipWhenUnavailable: true, repeatCount: 1 }] }, ...remaining];
        }
        taken.delete(key);
      }
    };
    return assign(0);
  };
  const coveredVenues = ['sofas', 'beds'] as const;
  const conversationPlacement = (kind: SimsMultiActorKind, participants: SimId[], request?: SimsCommandRequest) => {
    const preferred = SIM_PROFILES[participants[0]].rest === 'bed' ? 'beds' : 'sofas';
    const requested = request?.venue ?? preferred;
    const venues = request?.venue
      ? (seekShelter() && requested !== 'beds' ? coveredVenues : [requested])
      : [requested, requested === 'beds' ? 'sofas' : 'beds'] as const;
    for (const venue of venues) {
      const placement = venue === 'tables' ? sit(kind, participants) : sitOnFurniture(venue, participants);
      if (placement) return { venue, placement };
    }
  };
  const waitForMultiActor = (host: SimId, kind: SimsMultiActorKind, guests: SimId[], request?: SimsCommandRequest, scheduled = false) => {
    if (request?.aperitif && seekShelter()) return 'Météo défavorable à l’apéro';
    const conflict = busySceneFor([host, ...guests]);
    if (conflict) {
      const names = activeSceneActors(conflict).map(id => SIMS_LABELS[id]).join(', ');
      return `Attend la fin de « ${simsSceneLabel(conflict)} » pour ${names}`;
    }
    const blocker = blockingPriorRequest(host, request, guests);
    if (blocker) {
      const names = [...new Set([blocker.actor, ...requestedGuests(blocker.actor, blocker.request)])]
        .map(id => SIMS_LABELS[id]).join(', ');
      return `Attend la fin de « ${simsCommandLabel(blocker.request)} » pour ${names} (prioritaire)`;
    }
    const unavailable = (scheduled ? [host, ...guests] : guests).find(id => {
      const actor = actors.get(id);
      return !actor?.canAccept() || scheduled && !actor.betweenActions();
    });
    if (unavailable) return `${SIMS_LABELS[unavailable]} termine son activité`;
    if (kind === 'hug') return;
    if (kind === 'groupHug' || kind === 'danceTogether' || isSimsExercise(kind)) return 'Attend un espace libre';
    if (kind === 'hairStyling') return 'Attend que le tabouret devant le miroir se libère';
    if (kind === 'comfortHug' || isCarePose(kind)) return 'Attend deux places côte à côte';
    const participants = [host, ...guests];
    if (isConversation(kind)) {
      if (!conversationPlacement(kind, participants, request)) return 'Attend des assises libres';
    } else if (!sit(kind, participants)) return 'Attend des assises libres pour manger';
  };
  const reservePlaces = (participants: SimId[], placement: Pick<Place, 'table' | 'seat' | 'route'>[]) => {
    const places = new Map<SimId, Place>();
    for (const [index, actor] of participants.entries()) {
      const place = placement[index];
      const step = place.route[0];
      if (step.objectId && step.slotId && !ReservationHandler.claimSlot(step.objectId, step.slotId, actor)) {
        for (const [id, reserved] of places) release(id, reserved);
        return;
      }
      places.set(actor, { ...place, arrived: false, played: false, left: false });
    }
    return places;
  };
  const inviteSmartObject = (host: SimId, target: ObjectSlotTarget, request?: SimsCommandRequest) => {
    if (sceneFor(host) || cook && !request || spontaneous.standingFrame(host)) return false;
    const resolved = autonomousAffordance(target);
    if (!resolved?.slot.isMultiActor || !ReservationHandler.canUseObject(target.objectId, host)
      || ReservationHandler.isSlotOccupied(target.objectId, target.slotId, host)) return false;
    const { slot } = resolved;
    const origin = slot.offset!;
    const [x, , z] = origin;
    const yaw = slot.rotY!;
    const leader = actors.get(host);
    if (!leader) return false;
    const hostProfile = getSimProfile(host);
    const hostGraph = getNavigationGraph(hostProfile);
    const eligible = target.objectId === 'inyeong-cha-hugs-point' ? ['inyeong-sim', 'cha-sim'] : undefined;
    if (eligible && !eligible.includes(host)) return false;
    for (const guest of availableGuests(host)) {
      if (eligible && !eligible.includes(guest) || !hasPriority(host, request, [guest])) continue;
      const partner = actors.get(guest)!;
      const guestProfile = getSimProfile(guest);
      const guestGraph = getNavigationGraph(guestProfile);
      const padding = (actorClearance(hostProfile, guestProfile) + CLEARANCE_ERROR) / 2;
      // The actors approach on separate sides and take their authored marks when playback starts.
      for (const turn of [yaw, yaw + Math.PI / 2, yaw - Math.PI / 2, yaw + Math.PI]) {
        const [a, b] = [-1, 1].map(side => ({ x: x + side * padding * Math.cos(turn), z: z - side * padding * Math.sin(turn) }));
        const center = { x, z };
        if (!segmentFree(a, center, hostGraph.obstacles) || !segmentFree(b, center, guestGraph.obstacles)
          || !hostGraph.canReach(leader.position(), a) || !guestGraph.canReach(partner.position(), b)
          || !isSimDestinationFree(host, a, guest) || !isSimDestinationFree(guest, b, host)) continue;
        const clips = autonomousMultiActorClips(slot, target.objectId);
        const routes = [standingRoute(a, yaw, SMART_MULTI_ACTOR_WAIT), standingRoute(b, yaw, SMART_MULTI_ACTOR_WAIT)];
        for (const step of routes[0]) {
          step.objectId = target.objectId;
          step.slotId = target.slotId;
        }
        const places = reservePlaces([host, guest], routes.map(route => ({ route })));
        if (!places) return false;
        activeScenes.push({ host, kind: 'smartObject', request, places, aborted: false, time: null,
          smartMultiActor: { target, origin, yaw, roleB: slot.multiActorRole === 'roleB' ? host : guest,
            clips, duration: clips.reduce((total, clip) => total + clip.duration, 0) } });
        return true;
      }
    }
    return false;
  };
  const invite = (host: SimId, kind: SimsMultiActorKind, hug: Sims4Hug | Sims4HugManifest, request?: SimsCommandRequest,
    guests = request ? requestedGuests(host, request) : isSimsExercise(kind) ? [] : availableGuests(host).slice(0, 1), stored = false) => {
    if (cook && !request && kind !== 'mealTogether') return false;
    if (request?.aperitif && seekShelter()) return false;
    if (busySceneFor([host, ...guests]) || guests.length < (kind === 'groupTable' ? 2 : isSimsExercise(kind) ? 0 : 1)
      || !hasPriority(host, request, guests)) return false;
    const leader = actors.get(host);
    if (!leader || guests.includes(host) || guests.some(actor => !actors.get(actor)?.canAccept())) return false;
    const participants = [host, ...guests];
    const conversation = isConversation(kind) ? conversationPlacement(kind, participants, request) : undefined;
    const venue = conversation?.venue ?? 'tables';
    const visitMeal = kind === 'visit' && house.portions >= participants.length && participants.every(id => actors.get(id)!.hunger() <= READY_TO_SHARE_HUNGER);
    const hugRoutes = kind === 'groupHug' ? groupHugRoutes(host, leader.position()) : undefined;
    const guest = guests[0];
    const standingHug = () => {
      const options = 'variants' in hug ? [hug, ...hug.variants] : [hug];
      const first = Math.floor(Math.random() * options.length);
      for (const pair of [...options.slice(first), ...options.slice(0, first)]) {
        const routes = gardenRoutes(host, guest, leader.position(), actors.get(guest)!.position(), pair);
        if (routes) return routes.map(route => ({ route, seat: undefined, table: undefined }));
      }
    };
    if (kind === 'combat') {
      const partner = actors.get(guest)!;
      const scenario = getCombatPreset(request?.combatPreset) ?? generateCombatScenario();
      const clips = combatScenarioToMultiActorClips(scenario);
      const center = getZoneDestination(seekShelter() ? 'living' : 'garden', host, leader.position());
      const origin: [number, number, number] = [center.x, 0, center.z];
      const yaw = Math.PI / 2;
      const hostProfile = getSimProfile(host);
      const guestProfile = getSimProfile(guest);
      const hostGraph = getNavigationGraph(hostProfile);
      const guestGraph = getNavigationGraph(guestProfile);
      const padding = (actorClearance(hostProfile, guestProfile) + CLEARANCE_ERROR) / 2;
      for (const turn of [yaw, yaw + Math.PI / 2, yaw - Math.PI / 2, yaw + Math.PI]) {
        const [a, b] = [-1, 1].map(side => ({ x: center.x + side * padding * Math.cos(turn), z: center.z - side * padding * Math.sin(turn) }));
        if (!segmentFree(a, center, hostGraph.obstacles) || !segmentFree(b, center, guestGraph.obstacles)
          || !hostGraph.canReach(leader.position(), a) || !guestGraph.canReach(partner.position(), b)
          || !isSimDestinationFree(host, a, guest) || !isSimDestinationFree(guest, b, host)) continue;
        const routes = [standingRoute(a, yaw, SMART_MULTI_ACTOR_WAIT), standingRoute(b, yaw, SMART_MULTI_ACTOR_WAIT)];
        const places = reservePlaces([host, guest], routes.map(route => ({ route })));
        if (!places) return false;
        activeScenes.push({
          host,
          kind: 'combat',
          request,
          places,
          aborted: false,
          time: null,
          smartMultiActor: {
            target: { objectId: 'combat-arena', slotId: scenario.id, label: scenario.label },
            origin,
            yaw,
            roleB: guest,
            clips,
            duration: clips.reduce((total, clip) => total + clip.duration, 0),
          },
        });
        return true;
      }
      return false;
    }
    if (kind === 'hairStyling' && !request?.hair) throw new Error('Une coiffure doit être sélectionnée.');
    const jigSize = kind === 'groupHug' ? 140 : 110;
    const exerciseTarget = isSimsExercise(kind)
      ? getRandomZoneDestination(
        seekShelter() ? 'living' : 'garden',
        host,
        leader.position(),
        point => jigs.canPlace({
          center: point,
          width: jigSize,
          depth: jigSize,
        }, { ignoreId: `scene:${host}`, staticObstacles: getStaticObstacles?.() }),
      )
      : undefined;
    if (isSimsExercise(kind) && !exerciseTarget) return false;
    const placement = kind === 'hug'
      ? standingHug()
      : kind === 'groupHug' ? hugRoutes?.slice(0, 2).map(route => ({ route }))
      : kind === 'danceTogether' ? danceRoutes(host, guest, leader.position())
      : kind === 'hairStyling' ? salonRoutes(host, guest)
      : kind === 'comfortHug' || isCarePose(kind) ? seatCarePair(host, guest)
      : isSimsExercise(kind) ? [{ route: standingRoute(exerciseTarget!, 0, SIMS_EXERCISE_CLIP[kind]) }]
      : isConversation(kind) ? conversation?.placement
      : sit(visitMeal ? 'mealTogether' : kind, participants);
    if (!placement) return false;
    const places = reservePlaces(participants, placement);
    if (!places) return false;
    if (stored && !house.share(host, guests)) {
      for (const [id, place] of places) release(id, place);
      return false;
    }
    if (visitMeal) {
      const reserved = participants.filter(id => house.reserve(id));
      if (reserved.length !== participants.length) {
        reserved.forEach(id => house.release(id));
        for (const [id, place] of places) release(id, place);
        return false;
      }
    }
    const hostPos = leader.position();
    const jigCenter = exerciseTarget ?? hostPos;
    const usesJig = kind === 'hug' || kind === 'groupHug' || kind === 'danceTogether' || isSimsExercise(kind);
    const hasCoords = Number.isFinite(jigCenter?.x) && Number.isFinite(jigCenter?.z);
    if (usesJig && hasCoords && !jigs.reserve({
      id: `scene:${host}`,
      center: jigCenter,
      width: jigSize,
      depth: jigSize,
      participants,
    }, getStaticObstacles?.())) {
      if (stored) house.release(host);
      for (const [id, place] of places) release(id, place);
      return false;
    }
    let broadcastId: string | undefined;
    if (hasCoords && (kind === 'hug' || kind === 'groupHug' || kind === 'danceTogether' || kind === 'disagreement')) {
      broadcastId = `scene:${host}:${++broadcastSerial}`;
      broadcaster.emit({
        id: broadcastId,
        source: host,
        kind: kind === 'danceTogether' ? 'dancing' : kind === 'disagreement' ? 'upset' : 'hugging',
        position: hostPos,
        radiusCm: 350,
        ttlMinutes: 10,
      });
    }
    const created: SimsMultiActorScene = { host, kind, request, places, aborted: false, time: null, storedMeal: stored, venue, broadcastId,
      hugGroup: hugRoutes ? { third: hugRoutes[2] } : undefined,
      visit: kind === 'visit' ? { stage: 'welcome', ready: new Set(), meal: visitMeal, sipping: false } : undefined,
      group: kind === 'groupTable' ? { venue, joining: new Set(), breaks: new Set(), talked: new Set(), closing: false, settledTime: 0 } : undefined };
    if (kind === 'mutualMassage') created.social = { kind, host, guest, receiver: host };
    if (kind === 'hairStyling') created.social = { kind, host, guest, hair: request!.hair!, reviewing: false };
    if (kind === 'danceTogether') created.social = { kind, host, guest, accepted: false, tempo: 'normal' };
    activeScenes.push(created);
    if (created.group || created.hugGroup) publishGroup();
    return true;
  };
  const endGroup = (scene: SimsMultiActorScene) => {
    const group = scene.group!;
    if (group.closing) return;
    group.closing = true;
    group.joining.clear();
    group.breaks.clear();
    publishGroup();
  };
  const leave = (scene: SimsMultiActorScene, id: SimId) => {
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
    if (scene.visit?.meal) {
      if (place.played) house.ate();
      house.release(id, place.played);
    }
    if (!activeScenes.includes(scene)) return;
    if (scene.group && !scene.group.closing) {
      if ([...scene.places.values()].filter(item => !item.left && !item.departing).length < 2
        && !scene.group.breaks.size && !scene.group.joining.size) endGroup(scene);
      else publishGroup();
    }
    if ([...scene.places.values()].every(item => item.left)) {
      if ((scene.kind === 'mealTogether' || scene.visit?.meal) && !scene.aborted) {
        const diners = [...scene.places].filter(([, place]) => place.played);
        if (diners.length > 1) onSharedMeal?.(diners.map(([id]) => id));
      }
      const members = scene.group ? [...scene.group.talked] : [...scene.places.keys()];
      if (!scene.aborted && members.length > 1) {
        const kind = scene.kind;
        const track = kind === 'hug' || kind === 'comfortHug' || kind === 'groupHug'
          ? { friendship: 10, sentiment: 'close' as const }
          : kind === 'danceTogether' ? { friendship: 8, romance: 6, sentiment: 'inspired' as const }
          : kind === 'reconciliation' ? { friendship: 12, sentiment: 'close' as const }
          : kind === 'disagreement' ? { friendship: -12, sentiment: 'hurt' as const }
          : kind === 'mealTogether' || kind === 'visit' ? { friendship: 6 }
          : { friendship: 5 };
        relationships.met(members, track,
          kind === 'visit' ? scene.visit?.meal ? ['visit', 'meal'] : ['visit']
            : kind === 'mealTogether' ? ['meal']
            : kind === 'groupHug' ? [members.length === 3 ? 'groupHug' : 'hug']
            : kind === 'hug' || kind === 'comfortHug' || kind === 'disagreement' || kind === 'reconciliation' || kind === 'danceTogether' ? [kind] : []);
      }
      jigs.release(`scene:${scene.host}`);
      if (scene.broadcastId) broadcaster.clear(scene.broadcastId);
      const index = activeScenes.indexOf(scene);
      if (index >= 0) activeScenes.splice(index, 1);
      if (scene.group || scene.hugGroup) publishGroup();
      if (scene.social && !scene.socialDone) onSocial(undefined);
    }
  };
  const requestJoin = (id: SimId) => {
    const scene = groupScene(), group = scene?.group;
    if (scene?.hugGroup && !scene.aborted && scene.places.size === 2 && !scene.hugGroup.joining
      && !scene.places.has(id) && actors.get(id)?.canAccept() && (scene.time ?? 0) < careDuration(scene.kind)) {
      scene.hugGroup.joining = id;
      publishGroup();
      return true;
    }
    if (!scene || !group || group.closing || !actors.has(id)) return false;
    if ((!scene.places.get(id)?.left && scene.places.has(id)) || group.joining.has(id) || group.breaks.has(id)) return false;
    group.joining.add(id);
    publishGroup();
    return true;
  };
  const admit = (id: SimId) => {
    const scene = activeScenes.find(item => item.hugGroup?.joining === id || item.group?.joining.has(id));
    const group = scene?.group;
    if (scene?.hugGroup?.joining === id && !scene.aborted && actors.get(id)?.canAccept()) {
      scene.places.set(id, { route: scene.hugGroup.third, arrived: false, played: false, left: false });
      scene.hugGroup.joining = undefined;
      publishGroup();
      return;
    }
    if (!scene || !group || group.closing || !group.joining.has(id) || !actors.get(id)?.canAccept()) return;
    const venue = group.venue;
    const held = new Set([...scene.places.values()].filter(place => !place.left)
      .map(place => (place.replacement ?? place).route[0]).map(step => `${step.objectId}:${step.slotId}`));
    const best = venue === 'tables' ? undefined : sitOnFurniture(venue, [id], held)?.[0];
    if (!best) return;
    const step = best.route[0];
    if (!ReservationHandler.claimSlot(step.objectId!, step.slotId!, id)) return;
    scene.places.set(id, { ...best, arrived: false, played: false, left: false });
    group.joining.delete(id);
    publishGroup();
  };
  return {
    get current() { return activeScenes[0]; },
    get scenes(): readonly SimsMultiActorScene[] { return activeScenes; },
    sceneFor,
    get preparingMeal() { return cook !== undefined; },
    spontaneous,
    spontaneousSeat(id: SimId, step: SimInstruction | undefined, remaining: number) {
      if (!step || !isRestSeat(step) || seekShelter() && !isShelteredSeat(step.objectId, step.slotId)) return;
      const scene = sceneFor(id);
      const place = scene?.places.get(id);
      if (!place) return step.animation === SIMS_SEAT_IDLE ? { step, seconds: remaining } : undefined;
      if ((scene?.kind === 'table' || scene?.kind === 'groupTable') && !scene.aborted && !scene.group?.closing
        && !scene.request?.sequence && place.arrived && !place.left && !place.departing && !place.replacement && !place.toiletBreak) {
        return { step, seconds: Infinity };
      }
    },
    hasPriority, hasIncomingRequest, invite, inviteSmartObject, leave, waitForMultiActor,
    decide(decision: SimsSocialDecision) {
      const scene = activeScenes.find(item => item.social && !item.aborted && !item.socialDone && item.time !== null);
      const social = scene?.social;
      if (!scene || !social || scene.aborted || scene.socialDone || scene.time === null) return false;
      if (decision.type === 'massage' && social.kind === 'mutualMassage') {
        recordMassage(scene, social.receiver);
        if (decision.action === 'finish') endSocial(scene, Boolean(scene.massageReceivers?.size));
        else {
          scene.time = 0;
          if (decision.action === 'swap') updateSocial(scene, { ...social, receiver: social.receiver === social.host ? social.guest : social.host });
        }
        return true;
      }
      if (decision.type === 'hair' && social.kind === 'hairStyling' && social.reviewing) {
        if (decision.action === 'retouch') {
          scene.time = 0;
          updateSocial(scene, { ...social, hair: decision.hair, reviewing: false });
        } else endSocial(scene, decision.action === 'keep');
        return true;
      }
      if (decision.type === 'dance' && social.kind === 'danceTogether') {
        if (decision.action === 'tempo') {
          if (!social.accepted) return false;
          updateSocial(scene, { ...social, tempo: decision.tempo });
        } else {
          if (social.accepted) return false;
          if (decision.action === 'decline') endSocial(scene, false);
          else {
            scene.time = scene.beatTime = 0;
            updateSocial(scene, { ...social, accepted: true });
          }
        }
        return true;
      }
      return false;
    },
    registerCareRig(id: SimId, rig: ReturnType<typeof bindSimsCareRig>) {
      careRigs.set(id, rig);
      return () => { rig.restore(); careRigs.delete(id); };
    },
    restoreCarePose() { for (const rig of careRigs.values()) rig.restore(); },
    applyCarePose() {
      for (const scene of activeScenes) {
        if (scene.aborted || scene.socialDone || scene.time === null
          || (!isCarePose(scene.kind) && scene.kind !== 'danceTogether')) continue;
        const social = scene.social;
        if (social?.kind === 'danceTogether' && social.accepted || social?.kind === 'hairStyling' && social.reviewing) continue;
        const members = [...scene.places].filter(([, place]) => place.arrived && !place.left);
        if (social?.kind === 'mutualMassage' && social.receiver !== scene.host) members.reverse();
        const rigs = members.flatMap(([id]) => careRigs.get(id) ?? []);
        if (rigs.length >= 2) poseSimsCare(scene.kind, rigs, scene.time);
      }
    },
    releaseForBreak(id: SimId, place: Place) {
      release(id, place);
      place.arrived = false;
      place.toiletBreak = 'away';
    },
    admit, requestJoin,
    moveUnderCover(scene: SimsMultiActorScene, id: SimId) {
      const place = scene.places.get(id)!;
      const replacement = place.replacement;
      if (scene.aborted || scene.group?.closing || place.departing || !replacement) return;
      place.replacement = undefined;
      release(id, place);
      if (place.played) scene.group?.talked.add(id);
      scene.places.set(id, replacement);
      publishGroup();
      return replacement.route;
    },
    arrived(scene: SimsMultiActorScene, place: Place) {
      if (place.arrived) return;
      place.arrived = true;
      if (place.toiletBreak === 'returning') place.toiletBreak = undefined;
      if (scene.hugGroup && scene.places.size === 3 && [...scene.places.values()].every(item => item.arrived)) scene.time = 0;
      if (scene.group || scene.hugGroup) publishGroup();
    },
    isOnBreak(id: SimId) {
      const scene = sceneFor(id);
      return Boolean(scene && !scene.aborted && (scene.group?.breaks.has(id) === true || scene.places.get(id)?.toiletBreak === 'away'));
    },
    requestBreak(id: SimId) {
      const scene = sceneFor(id), group = scene?.group, place = scene?.places.get(id);
      if (!scene || scene.aborted || scene.time === null || !place?.arrived || place.left || place.departing || place.toiletBreak) return false;
      if (!group) {
        if (scene.kind === 'hug' || scene.kind === 'comfortHug' || scene.kind === 'danceTogether' || scene.smartMultiActor || isCarePose(scene.kind) || isSimsExercise(scene.kind) || scene.visit && scene.visit.stage !== 'table'
          || [...scene.places.values()].every(item => item.played)) return false;
        place.toiletBreak = 'leaving';
        return true;
      }
      if (group.closing) return false;
      place.departing = true;
      group.breaks.add(id);
      publishGroup();
      return true;
    },
    returnFromBreak(id: SimId) {
      const scene = sceneFor(id);
      if (scene?.group?.breaks.delete(id)) requestJoin(id);
      const place = scene?.places.get(id);
      if (place?.toiletBreak === 'away') place.toiletBreak = 'returning';
    },
    isJoining(id: SimId) {
      return activeScenes.some(scene => !scene.aborted
        && (scene.group?.joining.has(id) === true || scene.places.get(id)?.toiletBreak === 'returning'));
    },
    requestLeave(id: SimId) {
      const scene = sceneFor(id), group = scene?.group;
      if (!scene || !group) return;
      group.joining.delete(id);
      group.breaks.delete(id);
      const place = scene.places.get(id);
      if (place && !place.left) place.departing = true;
      publishGroup();
    },
    startMeal(host: SimId, period: 'breakfast' | 'mealtime' | 'betweenMeals') {
      if (cook || sceneFor(host) || hasIncomingRequest(host)) return;
      const maximum = Math.max(house.portions, house.ingredients);
      if (!maximum) return;
      const hunger = actors.get(host)?.hunger() ?? 100;
      if (hunger > (period === 'betweenMeals' ? URGENT_HUNGER : READY_TO_SHARE_HUNGER)) return;
      const guests = availableGuests(host).filter(id => actors.get(id)!.hunger() <= READY_TO_SHARE_HUNGER).slice(0, maximum - 1);
      if (!guests.length && hunger > URGENT_HUNGER) return;
      const menu = period === 'breakfast' ? 'breakfast' : hunger <= URGENT_HUNGER ? 'cold' : SIM_PROFILES[host].meal;
      const meal = startSimsMeal(host, house, undefined, guests, menu);
      if (meal) cook = host;
      return meal;
    },
    serveMeal(host: SimId, meal: MealProgress, hug: Sims4Hug) {
      if (!meal.guests.length) return null;
      if (!meal.guests.length) return false;
      const planned = meal.request ? meal.guests : meal.guests.filter(id => {
        const actor = actors.get(id);
        return actor && actor.canAccept() && actor.hunger() <= READY_TO_SHARE_HUNGER && !hasIncomingRequest(id);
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
    prepareMeal(_host: SimId, _meal: MealProgress) {},
    resumeCook(id: SimId) { cook = id; },
    releaseCook(id: SimId) {
      if (cook === id) cook = undefined;
    },
    get jigs() { return jigs; },
    get broadcaster() { return broadcaster; },
    friendship(first: SimId, second: SimId) { return relationship(relationships.snapshot(), first, second).friendship; },
    recordHug(first: SimId, second: SimId) { relationships.met([first, second], { friendship: 10, sentiment: 'close' }, ['hug']); },
    tick(delta: number, hugPaused = false, stabilizing = false, friendlyClips?: Parameters<typeof spontaneous.tick>[3]) {
      spontaneous.tick(delta, hugPaused, stabilizing, friendlyClips);
      const tickScene = (scene: SimsMultiActorScene) => {
      const group = scene.group;
      const request = actors.get(scene.host)?.request();
      if (scene.request && request?.id === scene.request.id && request.phase === 'cancelling') scene.aborted = true;
      if (scene.smartMultiActor) {
        if (stabilizing) scene.aborted = true;
        if (!scene.aborted && [...scene.places.values()].every(place => place.arrived)) {
          scene.time = scene.time === null ? 0 : Math.min(scene.time + delta, scene.smartMultiActor.duration);
          if (scene.time === scene.smartMultiActor.duration) for (const place of scene.places.values()) place.played = true;
        }
        return;
      }
      if (scene.social && !scene.aborted && !scene.socialDone) {
        const social = scene.social;
        if (stabilizing && (social.kind === 'hairStyling' || social.kind === 'danceTogether' && !social.accepted)) {
          endSocial(scene, false);
          return;
        }
        if (scene.time === null) {
          if ([...scene.places.values()].every(place => place.arrived)) {
            scene.time = 0;
            onSocial(social);
          }
          return;
        }
        if (social.kind === 'hairStyling' && social.reviewing) return;
        scene.time += delta;
        if (social.kind === 'hairStyling' && scene.time >= careDuration(scene.kind)) {
          updateSocial(scene, { ...social, reviewing: true });
        }
        if (social.kind === 'mutualMassage' && scene.time >= careDuration(scene.kind)) {
          recordMassage(scene, social.receiver);
          endSocial(scene, true);
        }
        if (social.kind === 'danceTogether' && social.accepted) {
          scene.beatTime = (scene.beatTime ?? 0) + delta * SIMS_DANCE_TEMPOS[social.tempo];
          if (scene.time >= DANCE_SECONDS) endSocial(scene, true);
        }
        return;
      }
      if (scene.socialDone) return;
      if (!scene.aborted && ((scene.kind === 'hug' || scene.kind === 'groupHug' || scene.kind === 'comfortHug') && hugPaused
        || !isMealScene(scene) && [...scene.places.values()].some(place => place.toiletBreak))) return;
      if (!scene.aborted && scene.kind === 'comfortHug') {
        if (stabilizing) return;
        if (scene.time === null) {
          if ([...scene.places.values()].every(place => place.arrived && !place.replacement)) {
            const pair = [...scene.places.keys()] as [SimId, SimId];
            if (pair.length === 2 && friendlyClips?.seated.length) {
              const friendship = relationship(relationships.snapshot(), pair[0], pair[1]).friendship;
              const picked = pickSeatedHugState(
                pair,
                [actors.get(pair[0])!.position(), actors.get(pair[1])!.position()],
                friendlyClips.seated,
                { friendship, allowFail: false, previous: previousComfortHug },
              );
              if (picked) {
                previousComfortHug = picked.clip;
                scene.seatedHug = picked.hug;
                scene.time = 0;
              }
            }
          }
        } else if (scene.seatedHug) {
          scene.time += delta;
          scene.seatedHug.time = Math.min(scene.time, scene.seatedHug.duration);
        }
        return;
      }
      if (scene.hugGroup && !scene.aborted) {
        if (scene.hugGroup.joining || [...scene.places.values()].some(place => !place.arrived)) return;
      }
      if (!scene.aborted && scene.time === null && isMealScene(scene)) {
        const seated = [...scene.places.values()].filter(place => place.arrived).length;
        if (seated > 1 && seated < scene.places.size) scene.mealChatTime = (scene.mealChatTime ?? 0) + delta;
      }
      if (scene.visit && !scene.aborted) {
        const visit = scene.visit;
        if (visit.stage === 'farewell') return;
        if (visit.ready.size === scene.places.size) {
          if (visit.stage === 'table') for (const [id, place] of scene.places) release(id, place);
          visit.stage = visit.stage === 'welcome' ? 'table' : 'farewell';
          visit.ready.clear();
          scene.time = null;
        } else if (visit.stage === 'table' && [...scene.places.values()].every(place => place.arrived)) {
          if (!visit.meal && !visit.sipping && [...scene.places.values()].every(place => place.played)) {
            visit.sipping = true;
            for (const place of scene.places.values()) place.played = false;
            scene.time = 0;
          } else scene.time = scene.time === null ? 0 : scene.time + delta;
        }
        return;
      }
      if (!scene.aborted && !group?.closing && isConversation(scene.kind) && seekShelter()) {
        const participants = [...scene.places].filter(([, place]) => !place.left && !place.departing);
        const exposed = participants.some(([, place]) => {
          const step = (place.replacement ?? place).route[0];
          return !isShelteredSeat(step.objectId, step.slotId);
        });
        if (exposed && participants.length > 1) {
          if (!scene.request?.aperitif) {
            const ids = participants.map(([id]) => id);
            try {
              for (const venue of coveredVenues) {
                const seats = sitOnFurniture(venue, ids);
                const reserved = seats && reservePlaces(ids, seats);
                if (!reserved) continue;
                scene.venue = venue;
                if (group) group.venue = venue;
                scene.time = null;
                for (const [id, place] of participants) place.replacement = reserved.get(id);
                publishGroup();
                return;
              }
            } catch (error) {
              if (error instanceof RoutingPending) return;
              throw error;
            }
          }
          if (group) endGroup(scene);
          else scene.aborted = true;
          return;
        }
      }
      if (!scene.aborted && [...scene.places].some(([id, place]) => place.arrived && spontaneous.seatedFor(id))) return;
      if (group) {
        if (scene.aborted) { endGroup(scene); return; }
        const participants = [...scene.places].filter(([, place]) => !place.left && !place.departing);
        const present = participants.map(([, place]) => place);
        if (scene.time === null) {
          if (present.length > 1 && present.every(place => place.arrived && !place.replacement)) scene.time = 0;
        } else {
          scene.time += delta;
          if (!group.breaks.size && !group.joining.size && present.every(place => place.arrived)) group.settledTime += delta;
          const duration = scene.request?.sequence ? studioSequenceDuration(scene.request.sequence) : GROUP_SECONDS;
          if (scene.time >= Math.max(GROUP_RETURN_DEADLINE, duration) ||
            (scene.request?.sequence ? scene.time : group.settledTime) >= duration) endGroup(scene);
        }
        return;
      }
      if (!scene.aborted && (scene.time !== null && scene.kind === 'mealTogether'
        || [...scene.places.values()].every(place => place.arrived && !place.replacement))) {
        if (scene.time === null) scene.time = 0;
        scene.time = scene.time === null ? 0 : scene.time + delta;
        if (scene.kind === 'mealTogether') {
          for (const place of scene.places.values()) {
            if (place.arrived && !place.toiletBreak) place.eatTime = (place.eatTime ?? 0) + delta;
          }
        }
      }
      };
      for (const scene of [...activeScenes]) tickScene(scene);
    },
    register(id: SimId, canAccept: () => boolean, position: () => SeatPose, request: () => SimsCommandRequest | undefined,
      hunger: () => number, betweenActions: () => boolean, isSleepingAtNight: () => boolean = () => false) {
      actors.set(id, { canAccept, position, request, hunger, betweenActions, isSleepingAtNight });
      return () => {
        actors.delete(id);
        if (cook === id) cook = undefined;
        const scene = sceneFor(id);
        if (scene) {
          scene.aborted = true;
          for (const actor of scene.places.keys()) leave(scene, actor);
        }
      };
    },
  };
}

export function bindSimsMultiActor(id: SimId, scenes: ReturnType<typeof createSocialScenes>,
  configure: (route: SimInstruction[]) => void, cancelled: (request: SimsCommandRequest) => boolean,
  settled: (scene: SimsMultiActorScene, success: boolean) => void, ate?: () => void) {
  let scene: SimsMultiActorScene | undefined;
  let suspended: SimsMultiActorScene | undefined;
  let visitStage: VisitStage | undefined;
  return {
    get scene() { return scene; },
    get seat() { return scene?.places.get(id)?.seat; },
    boundary(reached = true) {
      if (suspended?.aborted) { scene = suspended; suspended = undefined; }
      if (scene) {
        const seat = scene.places.get(id)!;
        if (seat.toiletBreak === 'leaving' && !scene.aborted) {
          scenes.releaseForBreak(id, seat);
          suspended = scene;
          scene = undefined;
          return false;
        }
        const underCover = scenes.moveUnderCover(scene, id);
        if (underCover) {
          configure(underCover.map(step => ({ ...step })));
          return true;
        }
        const visit = scene.visit;
        if (visit && !scene.aborted) {
          const place = scene.places.get(id)!;
          if (visitStage !== visit.stage) {
            visitStage = visit.stage;
            configure(visitRoute(scene, id).map(step => ({ ...step })));
            return true;
          }
          if (!reached || visit.stage === 'table' && !place.played) scene.aborted = true;
          else if (visit.stage !== 'farewell') { visit.ready.add(id); return true; }
        }
        if (!scene.places.get(id)!.left) scenes.leave(scene, id);
        if (scenes.sceneFor(id) === scene && (!scene.group && scene.kind !== 'mealTogether' || scene.aborted)) return true;
        const place = scene.places.get(id)!;
        settled(scene, !scene.aborted
          && (scene.group || scene.kind === 'mealTogether' ? place.played : [...scene.places.values()].every(place => place.played)));
        scene = undefined;
      }
      scenes.admit(id);
      const next = scenes.sceneFor(id);
      const place = next?.places.get(id);
      if (!next || !place || place.left) return false;
      if (next.aborted || next.socialDone || next.group?.closing || place.departing) { scenes.leave(next, id); return false; }
      if (place.toiletBreak === 'away') return false;
      if (place.toiletBreak === 'returning') {
        const step = place.route[0];
        if (step.objectId && step.slotId && !ReservationHandler.claimSlot(step.objectId, step.slotId, id)) return false;
      }
      scene = next;
      suspended = undefined;
      visitStage = next.visit?.stage;
      const route = next.visit ? visitRoute(next, id) : place.route;
      configure(route.map(instruction => ({ ...instruction })));
      const first = place.route[0];
      if (first?.objectId && first.slotId && (!next.visit || next.visit.stage === 'table')) {
        ReservationHandler.claimSlot(first.objectId, first.slotId, id);
      }
      return true;
    },
    frame(animation: string, interacting: boolean) {
      if (!scene) return;
      if (scene.host === id && scene.request && cancelled(scene.request)) scene.aborted = true;
      if (scene.visit && scene.visit.stage !== 'table') return;
      const place = scene.places.get(id)!;
      if (place.left || !interacting || animation !== place.route[place.route.length - 1].animation) return;
      scenes.arrived(scene, place);
      const group = scene.group;
      const meal = isMealScene(scene);
      const waitingForDiners = meal && scene.time === null && !scene.aborted;
      const active = group || waitingForDiners
        ? [...scene.places].filter(([, person]) => person.arrived && !person.departing && !person.left && !person.replacement
          && (!person.toiletBreak || person.toiletBreak === 'returning')) : [];
      const chatting = waitingForDiners && active.length > 1;
      const groupChatTime = group && !scene.request?.sequence ? scene.time ?? undefined : undefined;
      const chatTime = chatting ? scene.mealChatTime ?? 0 : groupChatTime;
      const turn = chatTime === undefined ? undefined : Math.floor(chatTime / CHAT_TURN_SECONDS);
      const speaker = turn !== undefined && active.length ? active[turn % active.length]
        : active.find(([actor]) => actor === scene!.host) ?? active[0];
      const authored = group && scene.request?.sequence && scene.time !== null
        ? studioSequenceFrame(scene.request.sequence, scene.time, speaker?.[0] === id ? 'host' : 'guest') : undefined;
      if (group && (scene.time ?? 0) > 0) place.played = true;
      const dancing = scene.social?.kind === 'danceTogether' && scene.social.accepted && !scene.socialDone;
      const pose = isCarePose(scene.kind) || scene.kind === 'danceTogether' && !dancing;
      if (pose && !scene.social && !scene.aborted && (scene.time ?? 0) >= careDuration(scene.kind)) place.played = true;
      if (scene.kind === 'comfortHug' && scene.seatedHug && !scene.aborted && (scene.time ?? 0) >= scene.seatedHug.duration) {
        place.played = true;
      }
      const time = scene.aborted ? null : dancing ? scene.beatTime! : chatting ? chatTime! % CHAT_TURN_SECONDS
        : authored?.time ?? scene.time;
      let local: { animation: string; time: number; x: number; y: number; z: number; rotY: number } | undefined;
      if (scene.smartMultiActor && time !== null) {
        const { clips, origin, yaw, roleB } = scene.smartMultiActor;
        let clipTime = time;
        let index = 0;
        while (index < clips.length - 1 && clipTime >= clips[index].duration) clipTime -= clips[index++].duration;
        const clip = clips[index];
        const second = roleB === id;
        const [dx, dy, dz] = second ? clip.offsetB ?? [0, 0, 0] : [0, 0, 0];
        local = {
          animation: second ? clip.animB : clip.animA, time: Math.min(clipTime, clip.duration),
          x: origin[0] + dx * Math.cos(yaw) + dz * Math.sin(yaw), y: origin[1] + dy,
          z: origin[2] - dx * Math.sin(yaw) + dz * Math.cos(yaw), rotY: yaw + (second ? clip.rotB ?? 0 : 0),
        };
      }
      const animationTime = time !== null && groupChatTime !== undefined ? groupChatTime % CHAT_TURN_SECONDS : time ?? 0;
      const loop = authored?.loop ?? dancing;
      const mealBites = scene.kind === 'mealTogether' && !authored && !chatting && !group ? MEAL_EAT_REPEATS : 1;
      const eatTime = mealBites > 1 ? (place.eatTime ?? time) : time;
      const conversation = chatting || isConversation(scene.kind) || scene.kind === 'visit' && !meal && !scene.visit?.sipping;
      const partner = speaker && speaker[0] !== id ? speaker[0] : [...scene.places.keys()].find(actor => actor !== id);
      const friendship = conversation && partner ? scenes.friendship(id, partner) : undefined;
      return { time, waitingForDiners,
        waitingAtSeat: time === null && !scene.aborted && !place.departing && !place.replacement
          && (meal || isConversation(scene.kind) || scene.kind === 'visit'),
        conversationTurn: time !== null && !authored && conversation ? turn ?? 0 : undefined,
        friendship,
        seated: scene.kind === 'hairStyling' ? scene.host === id
          : scene.smartMultiActor ? false
          : scene.kind !== 'hug' && scene.kind !== 'groupHug' && scene.kind !== 'danceTogether' && !isSimsExercise(scene.kind), pose,
        local,
        animation: dancing ? SIMS_EXERCISE_CLIP.dance
          : authored?.animation ?? (scene.visit?.sipping && scene.host !== id ? SIMS4_HOUSEHOLD.visitDrink[0]
          : group || chatting ? SIMS4_HOUSEHOLD[speaker?.[0] === id ? 'tableTalk' : 'tableListen'][0] : undefined),
        clipTime(duration: number) {
          if (mealBites > 1) return (eatTime ?? 0) >= duration * mealBites ? duration : (eatTime ?? 0) % duration;
          return loop ? animationTime % duration : Math.min(animationTime, duration);
        },
        played() {
          if (pose || scene!.kind === 'comfortHug' || waitingForDiners || scene!.smartMultiActor) return;
          if (!place.played && meal) ate?.();
          place.played = true;
        },
        get complete() { return scene!.aborted || scene!.socialDone || place.toiletBreak === 'leaving' || !!place.replacement || (group ? group.closing || !!place.departing
          : scene!.kind === 'mealTogether' ? place.played
          : (!scene!.visit || scene!.visit.meal || scene!.visit.sipping)
            && [...scene!.places.values()].every(item => item.played && !item.toiletBreak)); },
      };
    },
  };
}
