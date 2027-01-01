import { Vector3 } from 'three';
import type { SimInstruction } from '../objects/types';
import { actorClearance, isSimDestinationFree } from '../routing/avoidance';
import { getZoneDestination, sampleBoundsPoints, studioGardenBounds } from '../routing/destinations';
import { CLEARANCE_ERROR, distance, insideObstacle, segmentFree, type Point, type Polygon } from '../routing/geometry';
import { getWalkableGroundY } from '../routing/groundElevation';
import { frontObstacleApproach, furnitureClearance, getSimProfile } from '../routing/obstacles';
import { RoutingPending } from '../routing/routingScope';
import { getNavigationGraph, isPostureTransitionFree } from '../routing/routeService';
import { ReservationHandler } from '../reservations/reservationHandler';
import { HUMAN_BODY_RADIUS } from '../../doorObstacles';
import { hugPartnerTransform, type Sims4Hug } from '../../../sims4-comparison/sims4Hug';
import { SIMS4_HOUSEHOLD } from '../../../sims4-comparison/sims4HouseholdAnimations';
import { isSimsMultiActor, isSimsExercise, isSimsKissNGrind, mealTogetherLabel, SIMS_COMMANDS, simsCommandLabel, type SimsCommandRequest, type SimsKissNGrind, type SimsMultiActorKind, type ObjectSlotTarget, type SimsVenue } from './commands';
import { CARE_POSE, careDuration, isCarePose, poseSimsCare, SIMS_EXERCISE_CLIP, type bindSimsCareRig } from './care';
import { startSimsMeal, type MealMenu, type MealProgress } from '../autonomy/life';
import type { MealProps } from '../objects/MealProps';
import { SIM_PROFILES, SIMS_LABELS, type SimId } from '../autonomy/simInfo';
import type { SimsHousehold } from '../autonomy/household';
import { relationship, type createRelationships } from '../autonomy/relationships';
import { bedSeatObjects, EAST_SOFA, freeSimsSeats, GARDEN_SOFAS, isRestSeat, isSeatSlot, isShelteredSeat, MEAL_EAT_REPEATS, neighbouringSimsSeats, OFFICE_CHAIR, WEST_SOFA } from '../postures/seating';
import { SALON_SEAT_POSITION, SALON_SEAT_YAW, SIMS_SALON_SEAT } from '../postures/salonSeat';
import { SIMS_DANCE_TEMPOS, type SimsSocialDecision, type SimsSocialInteraction } from './social';
import { createSpontaneousHugs, type SeatPose } from './spontaneousHugs';
import { createJigReservationManager } from '../routing/jigs';
import { createSocialBroadcaster } from '../autonomy/broadcasters';
import { autonomousMultiActorClips, autonomousAffordance } from '../autonomy/autonomousInteractions';
import { combatScenarioToMultiActorClips, generateCombatScenario, getCombatPreset } from '../../animations/combatScenarios';
import type { MultiActorAnimationDef } from '../../animations/multiActorAnimations';
import { createKissNGrindHands, kissNGrindOptions, loadKissNGrindCatalog, planKissNGrind, type KissNGrindCatalog, type KissNGrindHandsFrame, type KissNGrindPlan } from './kissNGrind';
import { simsNeedsShelter } from '../autonomy/weatherShelter';
import { loadSpaMassages, type SpaMassagePlan, type SpaMassageStage } from './spaMassage';
import { HAIR_SALON_DEFAULT_STYLIST, loadHairSalonPlans, type HairSalonStage } from './hairSalon';
import { getObjectTransform } from '../../objectTransforms';
import { BED_FRAME_LENGTH, BED_FRAME_WIDTH } from '../../furniturePositions';
import { positionState } from '../../positionState';
import { utakerFreeSide, utakerHasTopper, utakerMattressTop } from '../../items/utakerBedRig';
import type { Sims4BedSupport } from '../../../sims4-comparison/sims4BedContacts';

const SMART_MULTI_ACTOR_WAIT = 'sims-smart-multiActor';
const KISS_N_GRIND_COOLDOWN_MINUTES = 30;
type MultiActorClip = MultiActorAnimationDef & {
  offsetA?: [number, number, number]; rotA?: number; handContacts?: KissNGrindHandsFrame['contacts'];
};
type SmartMultiActor = {
  label?: string;
  origin: [number, number, number];
  yaw: number;
  roleB: SimId;
  clips: MultiActorClip[];
  duration: number;
};

export const kissNGrindAssetPath = (name: string) => `animations/sims4/ww/${name}.aurig.glb`;

export function multiActorClips(scene: SimsMultiActorScene, actor: SimId) {
  const multiActor = scene.smartMultiActor;
  return multiActor ? multiActor.clips.map(clip => actor === multiActor.roleB ? clip.animB : clip.animA) : [];
}

export type ServingDishState = { remaining: number; total: number; menu?: MealMenu };
type Place = { route: SimInstruction[]; arrived: boolean; played: boolean; left: boolean;
  departing?: boolean; replacement?: Place; toiletBreak?: 'leaving' | 'away' | 'returning'; eatTime?: number; grabbed?: boolean };
export type SimsMultiActorScene = {
  host: SimId;
  kind: SimsMultiActorKind | 'smartObject';
  request?: SimsCommandRequest;
  places: Map<SimId, Place>;
  time: number | null;
  aborted: boolean;
  venue?: SimsVenue;
  storedMeal?: boolean;
  mealMenu?: MealMenu;
  servingDish?: ServingDishState;
  social?: SimsSocialInteraction;
  socialDone?: boolean;
  declined?: boolean;
  massageReceivers?: Set<SimId>;
  beatTime?: number;
  smartMultiActor?: SmartMultiActor;
  kissNGrind?: { invitation: 'pending' | 'accepted'; refused: boolean; hasExit: boolean; finishing?: boolean };
  spaMassage?: { support: Sims4BedSupport; stages: SpaMassageStage[]; release: () => void };
  hairSalon?: { stages: HairSalonStage[]; stylist: SimId; client: SimId; release: () => void };
  broadcastId?: string;
};

export const simsSceneLabel = (scene: SimsMultiActorScene) => {
  if (scene.kind === 'smartObject') return scene.smartMultiActor?.label ?? 'Activité à deux';
  if ((scene.kissNGrind || scene.spaMassage || scene.hairSalon) && scene.smartMultiActor?.label) return scene.smartMultiActor.label;
  if (scene.kind === 'mealTogether') return mealTogetherLabel(activeSceneActors(scene).length);
  return SIMS_COMMANDS[scene.kind];
};
export const activeSceneActors = (scene: SimsMultiActorScene) =>
  [...scene.places].filter(([, place]) => !place.left).map(([actor]) => actor);

const isMealScene = (scene: SimsMultiActorScene) => scene.kind === 'mealTogether';
const SERVING_COUNTER_OBJECT = 'cuisine-group';
const SERVING_COUNTER_SLOT = 'clean-counter';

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
  'mariea-sim': 'coralia-sim',
  'coralia-sim': 'mariea-sim',
  'jennya-sim': 'julia-sim',
  'julia-sim': 'jennya-sim',
};
export const otherSims = (host: SimId) => (Object.keys(SIMS_LABELS) as SimId[]).filter(actor => actor !== host);
export function requestedGuests(host: SimId, request: SimsCommandRequest) {
  if (isSimsExercise(request.command)) return [];
  if (request.command === 'mealTogether') {
    return request.guests?.length
      ? [...new Set(request.guests)].filter(actor => actor !== host)
      : [request.partner ?? defaultSimsPartner[host]];
  }
  return [request.partner ?? defaultSimsPartner[host]];
}

export function multiActorMealProps(scene: SimsMultiActorScene | undefined, id: SimId): MealProps | undefined {
  const prop = scene?.request?.prop;
  if (scene && prop && !scene.aborted) {
    const place = scene.places.get(id);
    if (place?.arrived && !place.left && !place.replacement) {
      return { [prop]: 'sink' };
    }
  }
  if (scene?.kind !== 'mealTogether') return;
  const place = scene.places.get(id)!;
  if (scene.aborted || !place.grabbed) return {};
  return { plate: 'hand', eaten: place.played, menu: scene.mealMenu };
}

function standingRoute(point: Point, rotY: number, animation: string, y = getWalkableGroundY(point.x, point.z)): SimInstruction[] {
  const targetPos: [number, number, number] = [point.x, y, point.z];
  return [{ type: 'MOVE_TO', targetPos }, { type: 'WAIT', targetPos, rotY, animation, waitForAnimation: true }];
}

function worldMark(origin: [number, number, number], yaw: number, offset: [number, number, number] = [0, 0, 0]) {
  const [dx, dy, dz] = offset;
  return {
    x: origin[0] + dx * Math.cos(yaw) + dz * Math.sin(yaw),
    y: origin[1] + dy,
    z: origin[2] - dx * Math.sin(yaw) + dz * Math.cos(yaw),
  };
}

function spaMassageBeds(host: SimId) {
  const double = positionState['bed-double']?.idx === 1;
  const freeSide = utakerFreeSide(positionState['bed-position']?.idx === 1 ? 'east' : 'west');
  const sides = double ? [freeSide] : ['west', 'east'] as const;
  return sides.flatMap(side => {
    const id = double ? 'bed-double' : `bed-${side}`;
    const transform = getObjectTransform(`bed-${side}`);
    if (!transform || !ReservationHandler.canReserveObject(id, host)) return [];
    return [{ id, transform, mattressHeight: utakerMattressTop(side, utakerHasTopper(side)) }];
  });
}

function spaMassagePlacement(host: SimId, guest: SimId, start: Point, from: Point, plan: SpaMassagePlan) {
  if (!ReservationHandler.hasRoomCapacity('living', host, guest)) return;
  const ids = [host, guest];
  const origins = [start, from];
  const profiles = ids.map(getSimProfile);
  const graphs = profiles.map(profile => getNavigationGraph(profile));
  const candidates = spaMassageBeds(host).flatMap(({ id, transform, mattressHeight }) => {
    const origin = transform.position;
    return [transform.rotationY, transform.rotationY + Math.PI].flatMap(yaw => {
      const routes = plan.stages[0].marks.map((mark, index) => {
        const inside = worldMark(origin, yaw, [0, 0, mark.pelvis[2]]);
        const facingOut = yaw + Math.sign(mark.pelvis[0]) * Math.PI / 2;
        const approach = frontObstacleApproach(id, inside, facingOut, furnitureClearance(profiles[index]) + CLEARANCE_ERROR);
        const target = worldMark(origin, yaw, mark.pelvis);
        if (!approach || !graphs[index].canReach(origins[index], approach)
          || !isPostureTransitionFree(ids[index], approach, target, id)
          || !isSimDestinationFree(ids[index], approach, ids[1 - index])) return;
        return approach;
      });
      const [a, b] = routes;
      if (!a || !b || distance(a, b) < actorClearance(profiles[0], profiles[1]) + CLEARANCE_ERROR) return [];
      return [{ id, origin, yaw, mattressHeight, routes: [a, b], cost: distance(start, a) + distance(from, b) }];
    });
  });
  return candidates.sort((a, b) => a.cost - b.cost)[0];
}

function kissNGrindPlacement(
  host: SimId, guest: SimId, start: Point, from: Point, plan: KissNGrindPlan,
  jigs: ReturnType<typeof createJigReservationManager>, sheltered: boolean, staticObstacles?: Polygon[][],
) {
  const profiles = [getSimProfile(host), getSimProfile(guest)];
  const [hostGraph, guestGraph] = profiles.map(profile => getNavigationGraph(profile));
  const obstacles = staticObstacles ?? (hostGraph === guestGraph
    ? hostGraph.obstacles : [...hostGraph.obstacles, ...guestGraph.obstacles]);
  const spacing = actorClearance(profiles[0], profiles[1]) + CLEARANCE_ERROR;
  // Pose Player clips share a playback origin. Route to their first-frame footprints.
  const [a, b] = plan.clips[0].actors.map(actor => actor.approach ?? actor);
  const dx = b.position[0] - a.position[0], dz = b.position[2] - a.position[2];
  const markSpacing = Math.hypot(dx, dz);
  const spacingFactor = Math.max(0, spacing - markSpacing) / (2 * markSpacing);
  const offsets: [[number, number, number], [number, number, number]] = [
    [a.position[0] - dx * spacingFactor, a.position[1], a.position[2] - dz * spacingFactor],
    [b.position[0] + dx * spacingFactor, b.position[1], b.position[2] + dz * spacingFactor],
  ];
  const marks = [...plan.clips.flatMap(clip => clip.actors.map(actor => (actor.approach ?? actor).position)), ...offsets];
  const size = 2 * (Math.max(...marks.map(([x, , z]) => Math.hypot(x, z))) + HUMAN_BODY_RADIUS);
  const midpoint = { x: (start.x + from.x) / 2, z: (start.z + from.z) / 2 };
  const candidates = [midpoint, ...hostGraph.vertices, ...(!sheltered ? sampleBoundsPoints(studioGardenBounds(), size / 2) : [])];
  const cost = (point: Point) => distance(start, point) + distance(from, point);
  candidates.sort((first, second) => cost(first) - cost(second));
  const bearing = Math.atan2(from.x - start.x, from.z - start.z) - Math.atan2(dx, dz);
  for (const center of candidates) {
    const height = getWalkableGroundY(center.x, center.z);
    if (sheltered && simsNeedsShelter({ ...center, y: height })) continue;
    const spec = { center, width: size, depth: size };
    if (!jigs.canPlace(spec, { staticObstacles: obstacles })) continue;
    const origin: [number, number, number] = [center.x, height, center.z];
    for (const yaw of [bearing, bearing + Math.PI / 2, bearing - Math.PI / 2, bearing + Math.PI]) {
      const [first, second] = offsets.map(offset => worldMark(origin, yaw, offset));
      const [firstMark, secondMark] = [a, b].map(actor => worldMark(origin, yaw, actor.position));
      if (sheltered && (simsNeedsShelter(first) || simsNeedsShelter(second))) continue;
      if ([first, second, firstMark, secondMark].some(mark => getWalkableGroundY(mark.x, mark.z) !== height)) continue;
      if (!segmentFree(first, firstMark, hostGraph.obstacles) || !segmentFree(second, secondMark, guestGraph.obstacles)
        || !hostGraph.canReach(start, first) || !guestGraph.canReach(from, second)
        || !isSimDestinationFree(host, first, guest) || !isSimDestinationFree(guest, second, host)) continue;
      return {
        origin, yaw, spec, obstacles,
        routes: [standingRoute(first, yaw + a.yaw, SMART_MULTI_ACTOR_WAIT, first.y),
          standingRoute(second, yaw + b.yaw, SMART_MULTI_ACTOR_WAIT, second.y)],
      };
    }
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

const DANCE_JIG_SIZE = 110;

function pickDanceAnchor(
  host: SimId,
  start: Point,
  jigs: ReturnType<typeof createJigReservationManager>,
  seekShelter: () => boolean,
  staticObstacles?: Polygon[][],
  extraCheck?: (point: Point) => boolean,
): Point | undefined {
  const graph = getNavigationGraph(getSimProfile(host));
  const activeJigs = jigs.active();
  const spreadScore = (point: Point) => {
    let minDist = Infinity;
    for (const jig of activeJigs) {
      const d = distance(point, jig.center);
      if (d < minDist) minDist = d;
    }
    return minDist;
  };
  const valid = (point: Point) =>
    !insideObstacle(point, graph.obstacles)
    && jigs.canPlace({ center: point, width: DANCE_JIG_SIZE, depth: DANCE_JIG_SIZE }, { ignoreId: `scene:${host}`, staticObstacles })
    && isSimDestinationFree(host, point)
    && graph.canReach(start, point)
    && (!extraCheck || extraCheck(point));

  if (seekShelter()) {
    const fallback = getZoneDestination('living', host, start);
    if (valid(fallback)) return fallback;
    return graph.vertices.find(valid);
  }

  const candidates = sampleBoundsPoints(studioGardenBounds(), DANCE_JIG_SIZE / 2);
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const usable = candidates.filter(valid);
  if (!usable.length) return undefined;
  usable.sort((a, b) => spreadScore(b) - spreadScore(a));
  return usable[0];
}

function soloDanceRoutes(
  host: SimId,
  start: Point,
  jigs: ReturnType<typeof createJigReservationManager>,
  seekShelter: () => boolean,
  staticObstacles?: Polygon[][],
): { placement: Pick<Place, 'route'>[]; jigCenter: Point } | undefined {
  const anchor = pickDanceAnchor(host, start, jigs, seekShelter, staticObstacles);
  if (!anchor) return undefined;
  const yaw = Math.random() * Math.PI * 2;
  return { placement: [{ route: standingRoute(anchor, yaw, SIMS_EXERCISE_CLIP.dance) }], jigCenter: anchor };
}

function danceRoutes(
  host: SimId,
  guest: SimId,
  start: Point,
  jigs: ReturnType<typeof createJigReservationManager>,
  seekShelter: () => boolean,
  staticObstacles?: Polygon[][],
): { placement: Pick<Place, 'route'>[]; jigCenter: Point } | undefined {
  const graph = getNavigationGraph(getSimProfile(guest));
  let chosen: { yaw: number; target: Point } | undefined;
  const anchor = pickDanceAnchor(host, start, jigs, seekShelter, staticObstacles, point => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const target = { x: point.x + Math.sin(yaw) * HUMAN_BODY_RADIUS * 2, z: point.z + Math.cos(yaw) * HUMAN_BODY_RADIUS * 2 };
      if (segmentFree(point, target, graph.obstacles) && isSimDestinationFree(guest, target)) {
        chosen = { yaw, target };
        return true;
      }
    }
    return false;
  });
  if (!anchor || !chosen) return undefined;
  return {
    placement: [standingRoute(anchor, chosen.yaw, CARE_POSE), standingRoute(chosen.target, chosen.yaw + Math.PI, CARE_POSE)].map(route => ({ route })),
    jigCenter: anchor,
  };
}

function hairSalonPlacement(client: SimId, stylist: SimId, clientFrom: Point, stylistFrom: Point, firstStage: HairSalonStage) {
  if (!ReservationHandler.canUseObject(SIMS_SALON_SEAT, client) || !ReservationHandler.canUseObject(SIMS_SALON_SEAT, stylist)) return;
  const origin: [number, number, number] = [...SALON_SEAT_POSITION];
  const yaw = SALON_SEAT_YAW;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const toWorld = (dx: number, dz: number): Point => ({
    x: origin[0] + dx * cos + dz * sin,
    z: origin[2] - dx * sin + dz * cos,
  });
  // Client waits slightly in front of the red chair (+Z), stylist behind at native partner offset (-Z).
  const clientPoint = toWorld(0, 62);
  const stylistPoint = toWorld(firstStage.marks[1].position[0], firstStage.marks[1].position[2]);
  const clientGraph = getNavigationGraph(getSimProfile(client));
  const stylistGraph = getNavigationGraph(getSimProfile(stylist));
  if (!clientGraph.canReach(clientFrom, clientPoint) || !stylistGraph.canReach(stylistFrom, stylistPoint)) return;
  if (!isSimDestinationFree(client, clientPoint, stylist) || !isSimDestinationFree(stylist, stylistPoint, client)) return;
  return { origin, yaw, clientPoint, stylistPoint };
}

const READY_TO_SHARE_HUNGER = 0;
const URGENT_HUNGER = -60;
const DANCE_SECONDS = 12;
const isConversation = (kind: SimsMultiActorScene['kind']) =>
  kind === 'table' || kind === 'disagreement' || kind === 'reconciliation';

export function createSocialScenes(house: SimsHousehold, relationships: ReturnType<typeof createRelationships>,
  onServingDish: (state: ServingDishState | undefined) => void = () => {}, seekShelter: () => boolean = () => false,
  onSharedMeal?: (diners: SimId[]) => void, onSocial: (state: SimsSocialInteraction | undefined) => void = () => {},
  clock: () => number = () => 0, getStaticObstacles?: () => import('../routing/geometry').Polygon[][]) {
  const jigs = createJigReservationManager();
  const kissNGrindHands = createKissNGrindHands();
  let kissNGrind: KissNGrindCatalog | undefined;
  let spaMassages: Awaited<ReturnType<typeof loadSpaMassages>> | undefined;
  let hairSalons: Awaited<ReturnType<typeof loadHairSalonPlans>> | undefined;
  const setSalonChairFolded = (folded: boolean) => {
    void import('../../store/useSceneStore').then(({ useSceneStore }) => {
      if (useSceneStore.getState().extraStates['vihals-toggle'] !== folded) {
        useSceneStore.getState().triggerAction('vihals-toggle', folded);
      }
    });
  };
  const kissNGrindCooldown = new Map<SimId, number>();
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
  const publishServingDish = () => {
    let remaining = 0;
    let total = 0;
    let menu: MealMenu | undefined;
    for (const scene of activeScenes) {
      if (scene.aborted || !scene.servingDish || scene.servingDish.remaining <= 0) continue;
      remaining += scene.servingDish.remaining;
      total += scene.servingDish.total;
      menu ??= scene.servingDish.menu;
    }
    onServingDish(remaining > 0 ? { remaining, total, menu } : undefined);
  };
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
  const kissNGrindGuests = (host: SimId, kind: SimsKissNGrind) => {
    if (!kissNGrind || cook || (kissNGrindCooldown.get(host) ?? -Infinity) > clock() || hasIncomingRequest(host)) return [];
    return availableGuests(host).filter(guest =>
      (kissNGrindCooldown.get(guest) ?? -Infinity) <= clock()
      && !spontaneous.standingFrame(guest)
      && kissNGrindOptions(kind, relationship(relationships.snapshot(), host, guest), false).length > 0);
  };
  const sit = (kind: SimsMultiActorKind, participants: SimId[]): Pick<Place, 'route'>[] | undefined => {
    const objects = [...GARDEN_SOFAS, ...bedSeatObjects(), SIMS_SALON_SEAT, OFFICE_CHAIR];
    const candidates = participants.map(actor => freeSimsSeats(actor, objects, actors.get(actor)?.position())
      .filter(({ id, slot }) => !seekShelter() || isShelteredSeat(id, slot)));
    if (candidates.some(seats => !seats.length)) return;
    const meal = kind === 'mealTogether';
    // Rank furniture clusters by how many participants can share them, then by mean distance.
    const stats = objects.flatMap(object => {
      let capacity = 0;
      let distanceSum = 0;
      for (const [idx, actorSeats] of candidates.entries()) {
        const matching = actorSeats.filter(seat => seat.id === object);
        if (!matching.length) continue;
        capacity++;
        const pos = actors.get(participants[idx])?.position();
        if (pos) {
          distanceSum += Math.min(...matching.map(seat => Math.hypot(seat.approach[0] - pos.x, seat.approach[2] - pos.z)));
        }
      }
      return capacity ? [{ id: object, capacity, avgDist: distanceSum / capacity }] : [];
    });
    const orderedObjects = stats
      .sort((a, b) => b.capacity - a.capacity || a.avgDist - b.avgDist)
      .map(item => item.id);
    const taken = new Set<string>();
    const assign = (index: number, preferredObject?: string): Pick<Place, 'route'>[] | undefined => {
      if (index === participants.length) return [];
      const seats = candidates[index].filter(({ id, slot }) => !taken.has(`${id}:${slot}`));
      const primary = preferredObject ?? orderedObjects[0];
      const pos = actors.get(participants[index])?.position();
      seats.sort((a, b) => {
        const clusterDiff = Number(a.id !== primary) - Number(b.id !== primary);
        if (clusterDiff) return clusterDiff;
        const orderDiff = orderedObjects.indexOf(a.id) - orderedObjects.indexOf(b.id);
        if (orderDiff) return orderDiff;
        if (!pos) return 0;
        return Math.hypot(a.approach[0] - pos.x, a.approach[2] - pos.z)
          - Math.hypot(b.approach[0] - pos.x, b.approach[2] - pos.z);
      });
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
  const conversationPlacement = (_kind: SimsMultiActorKind, participants: SimId[], request?: SimsCommandRequest) => {
    const preferred: SimsVenue = SIM_PROFILES[participants[0]].rest === 'bed' ? 'beds' : 'sofas';
    const requested: SimsVenue = request?.venue ?? preferred;
    const venues: readonly SimsVenue[] = request?.venue
      ? (seekShelter() && requested !== 'beds' ? coveredVenues : [requested])
      : [requested, requested === 'beds' ? 'sofas' : 'beds'];
    for (const venue of venues) {
      const placement = sitOnFurniture(venue, participants);
      if (placement) return { venue, placement };
    }
  };
  const waitForMultiActor = (host: SimId, kind: SimsMultiActorKind, guests: SimId[], request?: SimsCommandRequest) => {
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
    const unavailable = guests.find(id => !actors.get(id)?.canAccept());
    if (unavailable) return `${SIMS_LABELS[unavailable]} termine son activité`;
    if (kind === 'hug') return;
    if (kind === 'spaMassage') return spaMassages ? 'Attend un lit UTÅKER libre et accessible' : 'Animations du Spa indisponibles';
    if (isSimsKissNGrind(kind)) return kissNGrind ? 'Attend un espace libre' : 'Catalogue local Kiss-n-Grind indisponible';
    if (kind === 'danceTogether') return 'Attend un espace libre';
    if (kind === 'hairStyling') return hairSalons ? 'Attend que la chaise pliante au jardin soit libre' : 'Animations de coiffure indisponibles';
    if (isCarePose(kind)) return 'Attend deux places côte à côte';
    const participants = [host, ...guests];
    if (isConversation(kind)) {
      if (!conversationPlacement(kind, participants, request)) return 'Attend des assises libres';
    } else if (!sit(kind, participants)) return 'Attend des assises libres pour manger';
  };
  const reservePlaces = (participants: SimId[], placement: Pick<Place, 'route'>[]) => {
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
    for (const guest of availableGuests(host)) {
      if (!hasPriority(host, request, [guest])) continue;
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
          smartMultiActor: { label: target.label, origin, yaw, roleB: slot.multiActorRole === 'roleB' ? host : guest,
            clips, duration: clips.reduce((total, clip) => total + clip.duration, 0) } });
        return true;
      }
    }
    return false;
  };
  const inviteKissNGrind = (host: SimId, kind: SimsKissNGrind, request?: SimsCommandRequest) => {
    const leader = actors.get(host);
    const catalog = kissNGrind;
    if (!catalog || !leader || sceneFor(host) || spontaneous.standingFrame(host)) return false;
    const guests = request ? requestedGuests(host, request) : kissNGrindGuests(host, kind);
    const staticObstacles = getStaticObstacles?.();
    for (const guest of guests) {
      const partner = actors.get(guest);
      if (guest === host || !partner?.canAccept() || sceneFor(guest) || spontaneous.standingFrame(guest)
        || !hasPriority(host, request, [guest])) continue;
      const affinity = relationship(relationships.snapshot(), host, guest);
      const plan = planKissNGrind(catalog, kind, host, guest, affinity, Boolean(request), request?.kissNGrindVariant);
      if (!plan) continue;
      const placement = kissNGrindPlacement(host, guest, leader.position(), partner.position(), plan, jigs, seekShelter(), staticObstacles);
      if (!placement) continue;
      const participants = [host, guest];
      if (!jigs.reserve({ ...placement.spec, id: `scene:${host}`, participants }, placement.obstacles)) continue;
      const places = reservePlaces(participants, placement.routes.map(route => ({ route })))!;
      const clips: MultiActorClip[] = plan.clips.map(({ id, label, duration, handContacts, actors: [a, b] }) => ({
        id, label, duration, icon: '♥', isCombat: false, animA: a.asset, animB: b.asset,
        offsetA: a.position, rotA: a.yaw, offsetB: b.position, rotB: b.yaw, handContacts,
      }));
      activeScenes.push({
        host, kind, request, places, aborted: false, time: null,
        kissNGrind: { invitation: request && kind === 'kissNGrindDance' ? 'pending' : 'accepted',
          refused: plan.refused, hasExit: plan.hasExit },
        smartMultiActor: { label: plan.label, origin: placement.origin, yaw: placement.yaw, roleB: guest, clips,
          duration: clips.reduce((total, clip) => total + clip.duration, 0) },
      });
      return true;
    }
    return false;
  };
  const invite = (host: SimId, kind: SimsMultiActorKind, hugs: readonly Sims4Hug[], request?: SimsCommandRequest,
    guests = request ? requestedGuests(host, request) : isSimsExercise(kind) ? [] : availableGuests(host).slice(0, 1), stored = false, menu?: MealMenu) => {
    if (isSimsKissNGrind(kind)) return inviteKissNGrind(host, kind, request);
    if (cook && !request && kind !== 'mealTogether') return false;
    if (busySceneFor([host, ...guests]) || guests.length < (isSimsExercise(kind) ? 0 : 1)
      || !hasPriority(host, request, guests)) return false;
    const leader = actors.get(host);
    if (!leader || guests.includes(host) || guests.some(actor => !actors.get(actor)?.canAccept())) return false;
    const participants = [host, ...guests];
    const conversation = isConversation(kind) ? conversationPlacement(kind, participants, request) : undefined;
    const venue = conversation?.venue ?? 'sofas';
    const guest = guests[0];
    if (kind === 'spaMassage') {
      if (!spaMassages || spontaneous.standingFrame(host) || spontaneous.standingFrame(guest)) return false;
      const plans = [...spaMassages.values()];
      const plan = request?.spaMassageStyle ? spaMassages.get(request.spaMassageStyle) : plans[Math.floor(Math.random() * plans.length)];
      if (!plan) return false;
      const placed = spaMassagePlacement(host, guest, leader.position(), actors.get(guest)!.position(), plan);
      if (!placed) return false;
      const release = ReservationHandler.reserveObject(placed.id, host);
      if (!release) return false;
      const places = reservePlaces(participants, placed.routes.map((point, index) => ({
        route: standingRoute(point, placed.yaw + plan.stages[0].marks[index].yaw, SMART_MULTI_ACTOR_WAIT),
      })))!;
      const clips = plan.stages.map(({ customer, therapist, duration, marks: [a, b] }, index): MultiActorClip => ({
        id: `spa-massage-${index}`, label: plan.label, icon: '♥', isCombat: false, duration,
        animA: customer, animB: therapist, offsetA: a.position, offsetB: b.position, rotA: a.yaw, rotB: b.yaw,
      }));
      activeScenes.push({
        host, kind, request, places, aborted: false, time: null, massageReceivers: new Set([host]),
        spaMassage: {
          release, stages: plan.stages,
          support: { position: placed.origin, quaternion: [0, Math.sin(placed.yaw / 2), 0, Math.cos(placed.yaw / 2)],
            sourceHeight: plan.sourceHeight, sourceBounds: plan.sourceBounds, mattressHeight: placed.mattressHeight,
            halfWidth: BED_FRAME_WIDTH / 2, halfLength: BED_FRAME_LENGTH / 2 },
        },
        smartMultiActor: { label: plan.label, origin: placed.origin, yaw: placed.yaw, roleB: guest, clips,
          duration: clips.reduce((total, clip) => total + clip.duration, 0) },
      });
      return true;
    }
    const standingHug = () => {
      const first = Math.floor(Math.random() * hugs.length);
      for (const pair of [...hugs.slice(first), ...hugs.slice(0, first)]) {
        const routes = gardenRoutes(host, guest, leader.position(), actors.get(guest)!.position(), pair);
        if (routes) return routes.map(route => ({ route }));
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
      // Place host on animA's (+X) side when step 0 is not swapped, or animB's (-X) side when swapped.
      const approachSides = scenario.steps[0]?.swapRoles ? [-1, 1] : [1, -1];
      for (const turn of [yaw, yaw + Math.PI / 2, yaw - Math.PI / 2, yaw + Math.PI]) {
        const [a, b] = approachSides.map(side => ({ x: center.x + side * padding * Math.cos(turn), z: center.z - side * padding * Math.sin(turn) }));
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
            label: scenario.label,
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
    if (kind === 'hairStyling') {
      if (!hairSalons || spontaneous.standingFrame(host) || spontaneous.standingFrame(guest)) return false;
      const plans = [...hairSalons.values()];
      const plan = request?.hairSalonStyle ? hairSalons.get(request.hairSalonStyle) : plans[Math.floor(Math.random() * plans.length)];
      if (!plan) return false;
      const stylist = host === HAIR_SALON_DEFAULT_STYLIST ? host : guest;
      const client = stylist === host ? guest : host;
      const placed = hairSalonPlacement(client, stylist, actors.get(client)!.position(), actors.get(stylist)!.position(), plan.stages[0]);
      if (!placed) return false;
      const releaseChair = ReservationHandler.reserveObject(SIMS_SALON_SEAT, host);
      if (!releaseChair) return false;
      const ordered: SimId[] = [client, stylist];
      const routes: Pick<Place, 'route'>[] = [
        { route: standingRoute(placed.clientPoint, placed.yaw, SMART_MULTI_ACTOR_WAIT) },
        { route: standingRoute(placed.stylistPoint, placed.yaw + plan.stages[0].marks[1].yaw, SMART_MULTI_ACTOR_WAIT) },
      ];
      const places = reservePlaces(ordered, routes);
      if (!places) {
        releaseChair();
        return false;
      }
      const clips = plan.stages.map(({ client: animA, stylist: animB, duration, marks: [a, b] }, index): MultiActorClip => ({
        id: `hair-salon-${plan.style}-${index}`, label: plan.label, icon: '💇‍♀️', isCombat: false, duration,
        animA, animB, offsetA: a.position, offsetB: b.position, rotA: a.yaw, rotB: b.yaw,
      }));
      setSalonChairFolded(false);
      activeScenes.push({
        host, kind, request, places, aborted: false, time: null,
        hairSalon: {
          stages: plan.stages, stylist, client,
          release: () => {
            releaseChair();
            if (!activeScenes.some(scene => scene.hairSalon)) setSalonChairFolded(true);
          },
        },
        smartMultiActor: { label: plan.label, origin: placed.origin, yaw: placed.yaw, roleB: stylist, clips,
          duration: clips.reduce((total, clip) => total + clip.duration, 0) },
      });
      return true;
    }
    const staticObstacles = getStaticObstacles?.();
    const duoDance = kind === 'danceTogether'
      ? danceRoutes(host, guest, leader.position(), jigs, seekShelter, staticObstacles)
      : undefined;
    const soloDance = isSimsExercise(kind)
      ? soloDanceRoutes(host, leader.position(), jigs, seekShelter, staticObstacles)
      : undefined;
    const placement = kind === 'hug'
      ? standingHug()
      : kind === 'danceTogether' ? duoDance?.placement
      : isCarePose(kind) ? seatCarePair(host, guest)
      : isSimsExercise(kind) ? soloDance?.placement
      : isConversation(kind) ? conversation?.placement
      : sit(kind, participants);
    if (!placement) return false;
    const places = reservePlaces(participants, placement);
    if (!places) return false;
    if (kind === 'mealTogether') {
      // Call to Meal: host already holds their own serving; each guest walks to the serving platter first.
      const grabStep: SimInstruction = {
        type: 'MOVE_TO',
        objectId: SERVING_COUNTER_OBJECT,
        slotId: SERVING_COUNTER_SLOT,
      };
      for (const [actor, place] of places) {
        if (actor === host) {
          place.grabbed = true;
        } else {
          place.grabbed = false;
          place.route = [grabStep, ...place.route];
        }
      }
    }
    if (stored && !house.share(host, guests)) {
      for (const [id, place] of places) release(id, place);
      return false;
    }
    const hostPos = leader.position();
    const jigCenter = duoDance?.jigCenter ?? soloDance?.jigCenter ?? hostPos;
    const usesJig = kind === 'hug' || kind === 'danceTogether' || isSimsExercise(kind);
    const hasCoords = Number.isFinite(jigCenter?.x) && Number.isFinite(jigCenter?.z);
    if (usesJig && hasCoords && !jigs.reserve({
      id: `scene:${host}`,
      center: jigCenter,
      width: DANCE_JIG_SIZE,
      depth: DANCE_JIG_SIZE,
      participants,
    }, staticObstacles)) {
      if (stored) house.release(host);
      for (const [id, place] of places) release(id, place);
      return false;
    }
    let broadcastId: string | undefined;
    if (hasCoords && (kind === 'hug' || kind === 'danceTogether' || kind === 'disagreement' || kind === 'mealTogether')) {
      broadcastId = `scene:${host}:${++broadcastSerial}`;
      broadcaster.emit({
        id: broadcastId,
        source: host,
        kind: kind === 'danceTogether' ? 'dancing'
          : kind === 'disagreement' ? 'upset'
          : kind === 'mealTogether' ? 'call_to_meal'
          : 'hugging',
        position: jigCenter,
        radiusCm: kind === 'mealTogether' ? 1200 : 350,
        ttlMinutes: 10,
      });
    }
    const created: SimsMultiActorScene = { host, kind, request, places, aborted: false, time: null, storedMeal: stored, mealMenu: menu, venue, broadcastId,
      servingDish: kind === 'mealTogether' ? { remaining: guests.length, total: participants.length, menu } : undefined };
    if (kind === 'mutualMassage') created.social = { kind, host, guest, receiver: host };
    if (kind === 'danceTogether') created.social = { kind, host, guest, accepted: false, tempo: 'normal' };
    activeScenes.push(created);
    if (created.servingDish) publishServingDish();
    return true;
  };
  const takeServing = (scene: SimsMultiActorScene, place: Place) => {
    if (place.grabbed) return;
    place.grabbed = true;
    if (scene.servingDish && scene.servingDish.remaining > 0) {
      scene.servingDish.remaining--;
      publishServingDish();
    }
  };
  const leave = (scene: SimsMultiActorScene, id: SimId) => {
    const place = scene.places.get(id)!;
    if (place.left) return;
    // In Call to Meal, one Sim cancelling or failing does not abort the meal for everyone else.
    if (!place.played && scene.kind !== 'mealTogether') scene.aborted = true;
    place.left = true;
    release(id, place);
    if (scene.kind === 'mealTogether') {
      if (scene.storedMeal) house.release(id, place.played);
      else if (!place.played && !place.grabbed) house.cooked(1);
      else if (!place.played && place.grabbed) house.ate();
      if (!place.grabbed && id !== scene.host && scene.servingDish && scene.servingDish.remaining > 0) {
        scene.servingDish.remaining--;
        publishServingDish();
      }
    }
    if (!activeScenes.includes(scene)) return;
    if ([...scene.places.values()].every(item => item.left)) {
      if (scene.kind === 'mealTogether') {
        const diners = [...scene.places].filter(([, item]) => item.played);
        if (diners.length > 1) onSharedMeal?.(diners.map(([actor]) => actor));
      }
      const members = scene.kind === 'mealTogether'
        ? [...scene.places].filter(([, item]) => item.played).map(([actor]) => actor)
        : [...scene.places.keys()];
      if ((!scene.aborted || scene.kind === 'mealTogether') && !scene.kissNGrind?.refused && members.length > 1) {
        const kind = scene.kind;
        const track = kind === 'hug'
          ? { friendship: 10, sentiment: 'close' as const }
          : kind === 'danceTogether' ? { friendship: 8, romance: 6, sentiment: 'inspired' as const }
          : kind === 'kissNGrindDance' ? { friendship: 8, romance: 6, sentiment: 'inspired' as const }
          : kind === 'kissNGrindKiss' ? { friendship: 5, romance: 8, sentiment: 'close' as const }
          : kind === 'reconciliation' ? { friendship: 12, sentiment: 'close' as const }
          : kind === 'disagreement' ? { friendship: -12, sentiment: 'hurt' as const }
          : kind === 'mealTogether' ? { friendship: 6 }
          : { friendship: 5 };
        relationships.met(members, track,
          kind === 'mealTogether' ? ['meal']
            : kind === 'hug' || kind === 'disagreement' || kind === 'reconciliation' || kind === 'danceTogether'
              || isSimsKissNGrind(kind) ? [kind] : []);
      }
      if (scene.kissNGrind && (scene.time !== null || scene.declined)) {
        for (const actor of members) kissNGrindCooldown.set(actor, clock() + KISS_N_GRIND_COOLDOWN_MINUTES);
      }
      jigs.release(`scene:${scene.host}`);
      scene.spaMassage?.release();
      scene.hairSalon?.release();
      if (scene.broadcastId) broadcaster.clear(scene.broadcastId);
      const index = activeScenes.indexOf(scene);
      if (index >= 0) activeScenes.splice(index, 1);
      if (scene.servingDish) publishServingDish();
      if (scene.social && !scene.socialDone) onSocial(undefined);
    }
  };
  return {
    get current() { return activeScenes[0]; },
    get scenes(): readonly SimsMultiActorScene[] { return activeScenes; },
    sceneFor,
    kissNGrindHands,
    get preparingMeal() { return cook !== undefined; },
    async prepareKissNGrind() { kissNGrind = await loadKissNGrindCatalog(); },
    async prepareSpaMassages() { spaMassages = await loadSpaMassages(); },
    async prepareHairSalon() { hairSalons = await loadHairSalonPlans(); },
    canInitiateSpaMassage(host: SimId) {
      return Boolean(spaMassages?.size && !cook && !hasIncomingRequest(host) && availableGuests(host).length && spaMassageBeds(host).length);
    },
    canInitiateHairSalon(host: SimId) {
      return Boolean(hairSalons?.size && !cook && !hasIncomingRequest(host) && availableGuests(host).length
        && ReservationHandler.canUseObject(SIMS_SALON_SEAT, host));
    },
    canInitiateKissNGrind(host: SimId, kind: SimsKissNGrind) { return kissNGrindGuests(host, kind).length > 0; },
    spontaneous,
    spontaneousSeat(id: SimId, step: SimInstruction | undefined) {
      if (!step || !isRestSeat(step) || seekShelter() && !isShelteredSeat(step.objectId, step.slotId)) return;
      const scene = sceneFor(id);
      const place = scene?.places.get(id);
      if (place && (scene?.aborted || !place.arrived || place.left || place.departing || place.replacement || place.toiletBreak)) return;
      return { step };
    },
    hasPriority, hasIncomingRequest, invite, inviteSmartObject, leave, waitForMultiActor,
    decide(decision: SimsSocialDecision) {
      if (decision.type === 'kissNGrind') {
        const scene = sceneFor(decision.host);
        const dance = scene?.kissNGrind;
        if (!scene || !dance || scene.host !== decision.host || scene.kind !== 'kissNGrindDance'
          || scene.aborted || ![...scene.places.values()].every(place => place.arrived)) return false;
        if (decision.action === 'finish') {
          if (scene.time === null || dance.finishing) return false;
          dance.finishing = true;
        } else {
          if (dance.invitation !== 'pending') return false;
          if (decision.action === 'accept') dance.invitation = 'accepted';
          else scene.declined = scene.aborted = true;
        }
        return true;
      }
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
    takeServing,
    moveUnderCover(scene: SimsMultiActorScene, id: SimId) {
      const place = scene.places.get(id)!;
      const replacement = place.replacement;
      if (scene.aborted || place.departing || !replacement) return;
      place.replacement = undefined;
      release(id, place);
      scene.places.set(id, replacement);
      return replacement.route;
    },
    arrived(_scene: SimsMultiActorScene, place: Place) {
      if (place.arrived) return;
      place.arrived = true;
      if (place.toiletBreak === 'returning') place.toiletBreak = undefined;
    },
    isOnBreak(id: SimId) {
      const scene = sceneFor(id);
      return Boolean(scene && !scene.aborted && scene.places.get(id)?.toiletBreak === 'away');
    },
    requestBreak(id: SimId) {
      const scene = sceneFor(id), place = scene?.places.get(id);
      if (!scene || scene.aborted || scene.time === null || !place?.arrived || place.left || place.departing || place.toiletBreak) return false;
      if (scene.kind === 'hug' || scene.kind === 'danceTogether' || scene.smartMultiActor || isCarePose(scene.kind) || isSimsExercise(scene.kind)
        || [...scene.places.values()].every(item => item.played)) return false;
      place.toiletBreak = 'leaving';
      return true;
    },
    returnFromBreak(id: SimId) {
      const scene = sceneFor(id);
      const place = scene?.places.get(id);
      if (place?.toiletBreak === 'away') place.toiletBreak = 'returning';
    },
    isJoining(id: SimId) {
      return activeScenes.some(scene => !scene.aborted && scene.places.get(id)?.toiletBreak === 'returning');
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
    serveMeal(host: SimId, meal: MealProgress) {
      if (!meal.guests.length) return null;
      const planned = meal.guests.filter(id => {
        const actor = actors.get(id);
        return actor && actor.canAccept() && (meal.request || actor.hunger() <= READY_TO_SHARE_HUNGER) && !hasIncomingRequest(id);
      });
      const count = meal.stored ? meal.servings - 1 : meal.unserved ?? 0;
      for (let size = Math.min(count, planned.length); size > 0; size--) {
        if (invite(host, 'mealTogether', [], meal.request, planned.slice(0, size), meal.stored, meal.menu)) {
          if (!meal.stored) {
            house.cooked(count - size);
            meal.unserved = 0;
          }
          return true;
        }
      }
      return meal.request ? false : null;
    },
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
      const request = actors.get(scene.host)?.request();
      if (scene.request && request?.id === scene.request.id && request.phase === 'cancelling') scene.aborted = true;
      if (scene.smartMultiActor) {
        if (stabilizing) scene.aborted = true;
        if (!scene.aborted && [...scene.places.values()].every(place => place.arrived)) {
          const dance = scene.kissNGrind;
          if (dance?.invitation === 'pending') return;
          const { duration, clips } = scene.smartMultiActor;
          if (dance?.finishing && !dance.hasExit) {
            for (const place of scene.places.values()) place.played = true;
            return;
          }
          scene.time = scene.time === null ? 0 : Math.min(scene.time + delta, duration);
          if (dance?.finishing && dance.hasExit && scene.time >= clips[0].duration) {
            const exitStart = clips.slice(0, -1).reduce((total, clip) => total + clip.duration, 0);
            scene.time = Math.max(scene.time, exitStart);
          }
          if (scene.time === duration) for (const place of scene.places.values()) place.played = true;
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
      if (!scene.aborted && (scene.kind === 'hug' && hugPaused
        || !isMealScene(scene) && [...scene.places.values()].some(place => place.toiletBreak))) return;
      if (!scene.aborted && isConversation(scene.kind) && seekShelter()) {
        const participants = [...scene.places].filter(([, place]) => !place.left && !place.departing);
        const exposed = participants.some(([, place]) => {
          const step = (place.replacement ?? place).route[0];
          return !isShelteredSeat(step.objectId, step.slotId);
        });
        if (exposed && participants.length > 1) {
          const ids = participants.map(([id]) => id);
          try {
            for (const venue of coveredVenues) {
              const seats = sitOnFurniture(venue, ids);
              const reserved = seats && reservePlaces(ids, seats);
              if (!reserved) continue;
              scene.venue = venue;
              scene.time = null;
              for (const [id, place] of participants) place.replacement = reserved.get(id);
              return;
            }
          } catch (error) {
            if (error instanceof RoutingPending) return;
            throw error;
          }
          scene.aborted = true;
          return;
        }
      }
      if (!scene.aborted && scene.kind === 'mealTogether') {
        let anyEating = false;
        for (const place of scene.places.values()) {
          if (place.arrived && !place.toiletBreak && !place.played && !place.left) {
            place.eatTime = (place.eatTime ?? 0) + delta;
            anyEating = true;
          }
        }
        if (anyEating) scene.time = (scene.time ?? 0) + delta;
        return;
      }
      if (!scene.aborted && [...scene.places.values()].every(place => place.arrived && !place.replacement)) {
        scene.time = scene.time === null ? 0 : scene.time + delta;
      }
      };
      for (const scene of [...activeScenes]) tickScene(scene);
    },
    isActorSleeping(id: SimId) {
      return actors.get(id)?.isSleepingAtNight() ?? false;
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
  return {
    get scene() { return scene; },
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
        if (!reached && scene.kind !== 'mealTogether') scene.aborted = true;
        if (!scene.places.get(id)!.left) scenes.leave(scene, id);
        if (scenes.sceneFor(id) === scene && (scene.kind !== 'mealTogether' || scene.aborted)) return true;
        const place = scene.places.get(id)!;
        settled(scene, scene.kind === 'mealTogether' ? place.played : !scene.aborted && [...scene.places.values()].every(item => item.played));
        scene = undefined;
      }
      const next = scenes.sceneFor(id);
      const place = next?.places.get(id);
      if (!next || !place || place.left) return false;
      if (next.aborted || next.socialDone || place.departing) { scenes.leave(next, id); return false; }
      if (place.toiletBreak === 'away') return false;
      if (place.toiletBreak === 'returning') {
        const step = place.route[place.route.length - 1];
        if (step.objectId && step.slotId && !ReservationHandler.claimSlot(step.objectId, step.slotId, id)) return false;
      }
      scene = next;
      suspended = undefined;
      configure(place.route.map(instruction => ({ ...instruction })));
      const seatStep = place.route[place.route.length - 1];
      if (seatStep?.objectId && seatStep.slotId) {
        ReservationHandler.claimSlot(seatStep.objectId, seatStep.slotId, id);
      }
      return true;
    },
    frame(animation: string, interacting: boolean, instruction?: SimInstruction) {
      if (!scene) return;
      if (scene.host === id && scene.request && cancelled(scene.request)) scene.aborted = true;
      const place = scene.places.get(id)!;
      if (place.left) return;
      if (scene.kind === 'mealTogether' && !place.grabbed && isSeatSlot(instruction?.objectId, instruction?.slotId)) {
        scenes.takeServing(scene, place);
      }
      const seatStep = place.route[place.route.length - 1];
      if (!interacting || animation !== seatStep.animation) return;
      scenes.arrived(scene, place);
      const meal = isMealScene(scene);
      const isCallToMeal = scene.kind === 'mealTogether';
      const dancing = scene.social?.kind === 'danceTogether' && scene.social.accepted && !scene.socialDone;
      const pose = isCarePose(scene.kind) || scene.kind === 'danceTogether' && !dancing;
      if (pose && !scene.social && !scene.aborted && (scene.time ?? 0) >= careDuration(scene.kind)) place.played = true;
      const time = scene.aborted ? null : dancing ? scene.beatTime! : isCallToMeal ? (place.eatTime ?? 0) : scene.time;
      let local: { animation: string; time: number; x: number; y: number; z: number; rotY: number } | undefined;
      let hands: KissNGrindHandsFrame | undefined;
      let spa: { support: Sims4BedSupport; attachment?: SpaMassageStage['attachment'] } | undefined;
      let hairSalon: { role: 'client' | 'stylist'; scissors?: { time: number; duration: number } } | undefined;
      if (scene.smartMultiActor && time !== null) {
        const { clips, origin, yaw, roleB } = scene.smartMultiActor;
        let clipStart = 0;
        let index = 0;
        while (index < clips.length - 1 && time >= clipStart + clips[index].duration) clipStart += clips[index++].duration;
        const clip = clips[index];
        const second = roleB === id;
        local = {
          animation: second ? clip.animB : clip.animA, time: Math.min(time - clipStart, clip.duration),
          ...worldMark(origin, yaw, second ? clip.offsetB : clip.offsetA),
          rotY: yaw + ((second ? clip.rotB : clip.rotA) ?? 0),
        };
        if (clip.handContacts?.length) hands = { clip: clip.id, role: second ? 1 : 0, contacts: clip.handContacts };
        if (scene.spaMassage) {
          const stage = scene.spaMassage.stages[index];
          spa = {
            support: { ...scene.spaMassage.support, massage: { customerTransition: stage.customerTransition && !second } },
            attachment: second ? stage.attachment : undefined,
          };
        }
        if (scene.hairSalon) {
          const stage = scene.hairSalon.stages[index];
          hairSalon = {
            role: second ? 'stylist' : 'client',
            scissors: second && stage.hasScissors ? { time: local.time, duration: clip.duration } : undefined,
          };
        }
      }
      const loop = dancing;
      const mealBites = isCallToMeal ? MEAL_EAT_REPEATS : 1;
      const eatTime = mealBites > 1 ? (place.eatTime ?? 0) : time;
      const conversation = isConversation(scene.kind);
      const partner = [...scene.places.keys()].find(actor => actor !== id);
      const friendship = conversation && partner ? scenes.friendship(id, partner) : undefined;
      return { time,
        waitingAtSeat: time === null && !scene.aborted && !place.departing && !place.replacement
          && (meal || isConversation(scene.kind)),
        conversationTurn: time !== null && conversation ? 0 : undefined,
        friendship,
        seated: scene.smartMultiActor ? false
          : scene.kind !== 'hug' && scene.kind !== 'danceTogether' && !isSimsExercise(scene.kind), pose,
        local, hands, spa, hairSalon,
        animation: dancing ? SIMS_EXERCISE_CLIP.dance : undefined,
        clipTime(duration: number) {
          if (mealBites > 1) return (eatTime ?? 0) >= duration * mealBites ? duration : (eatTime ?? 0) % duration;
          return loop ? (time ?? 0) % duration : Math.min(time ?? 0, duration);
        },
        played() {
          if (pose || scene!.smartMultiActor) return;
          if (!place.played && meal) ate?.();
          place.played = true;
        },
        eatProgress(duration: number) {
          if (!isCallToMeal || duration <= 0) return 0;
          return Math.min(1, (place.eatTime ?? 0) / (duration * mealBites));
        },
        get complete() { return scene!.aborted || scene!.socialDone || place.toiletBreak === 'leaving' || !!place.replacement || (scene!.kind === 'mealTogether' ? place.played
          : [...scene!.places.values()].every(item => item.played && !item.toiletBreak)); },
      };
    },
  };
}
