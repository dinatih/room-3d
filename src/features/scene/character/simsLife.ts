import type { AgentInstruction } from '../ai/aiTypes';
import { OccupancyManager } from '../ai/occupancyManager';
import { furnitureObstacles } from '../ai/navigation/obstacles';
import { SIMS_TABLE_IDS, SIMS_TABLES, type SimsTableId } from '../simsDining';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
import { FRIDGE_PICKUP_TIME, interactionResource, interactionRoute, interactionTarget, type InteractionActivity } from './simsInteractions';
import { SIM_PROFILES, type StudioSimId } from './simsProfiles';
import type { AnimationAction } from 'three';
import type { MealProps } from './SimsaMealProps';
import { HOUSEHOLD_SIZE, type SimsHousehold } from './simsHousehold';
import type { createSimsFurnitureQueue } from './simsFurnitureQueue';
import type { SimsCommandRequest } from './simsaCommands';
import { MINUTES_PER_NEED_UNIT, TOILET_NEED_PERIOD, TOILET_NEED_THRESHOLD, completeToiletVisit, tickToiletSchedule } from './simsToilet';
import { simulationMinutes } from '../simulationTime';

export { TOILET_NEED_THRESHOLD };

export type MealStep = 'fridge' | 'prepare' | 'oven' | 'eat';
export type MealMenu = 'breakfast' | 'cold' | 'hot';
const MEAL_ROUTES: Record<MealMenu, readonly MealStep[]> = {
  breakfast: ['fridge', 'eat'],
  cold: ['fridge', 'prepare', 'eat'],
  hot: ['fridge', 'prepare', 'oven', 'eat'],
};
export const SEATED = 'a2o_seated_posture_female_x';
export const CHAIR_CLIPS = ['a2o_chairDining_getIn_seated_x', SEATED, 'a2o_chairDining_getOut_seated_x'];
const FLUSH = SIMS4_HOUSEHOLD.flush[0];
const HANDS = SIMS4_HOUSEHOLD.hands;
const WASHED_HANDS = HANDS[HANDS.length - 1];

export type TableSeat = 'south' | 'north';
export const preferredTableSeat = (actor: StudioSimId): TableSeat => SIM_PROFILES[actor].seat === 'Sud' ? 'south' : 'north';
export const tableSide = (seat: TableSeat) => seat === 'south' ? 1 : -1;
/** Shortest yaw delta (radians) to turn from lateral entry/exit axis toward the seated table facing. */
export function tableTurnDelta(entryRotY: number, seat: TableSeat): number {
  const targetYaw = seat === 'south' ? Math.PI : 0;
  return Math.atan2(Math.sin(targetYaw - entryRotY), Math.cos(targetYaw - entryRotY));
}
export const preferredSimsTables = (actor: StudioSimId): SimsTableId[] => {
  const preferred = SIM_PROFILES[actor].table;
  return [preferred, ...SIMS_TABLE_IDS.filter(table => table !== preferred)];
};

export function tableRoute(actor: StudioSimId, activity: 'eat' | 'tableTalk' | 'tableListen',
  slot: TableSeat, table: SimsTableId): AgentInstruction[] {
  if (![...furnitureObstacles.values()].some(obstacle => obstacle.owner === table)
    || OccupancyManager.isSlotOccupied(table, slot, actor)) return [];
  return [{ type: 'USE_OBJECT', smartObjectId: table, slotId: slot, animation: SIMS4_HOUSEHOLD[activity][0],
    waitForAnimation: true, repeatCount: activity === 'eat' ? 4 : 1, skipWhenUnavailable: true }];
}

export function reserveMealStep(queue: ReturnType<typeof createSimsFurnitureQueue>, actor: StudioSimId, step: MealStep, meal: MealProgress) {
  if (step !== 'eat') return queue.take(actor, interactionResource(step), () => interactionRoute(step, actor, false, step === 'oven'), true, interactionTarget(step));
  const preferred = preferredTableSeat(actor);
  const other = preferred === 'south' ? 'north' : 'south';
  const reserve = (table: SimsTableId, seat: TableSeat, wait: boolean) => queue.take(actor, `${table}:${seat}`,
    () => tableRoute(actor, 'eat', seat, table), wait, { id: table, slotId: seat, label: SIMS_TABLES[table].label });
  for (const table of preferredSimsTables(actor)) for (const seat of [preferred, other] as const) {
    const route = reserve(table, seat, false);
    if (route.length) {
      queue.cancel(actor);
      meal.seat = seat;
      meal.table = table;
      return route;
    }
  }
  const table = SIM_PROFILES[actor].table;
  const route = reserve(table, preferred, true);
  if (route.length) { meal.seat = preferred; meal.table = table; }
  return route;
}

export function mealCompletionClip(step: MealStep | 'shower' | 'dishes') {
  const clips = SIMS4_HOUSEHOLD[step === 'fridge' ? 'fridgeClose' : step === 'oven' ? 'ovenClose' : step];
  return clips[clips.length - 1];
}

export type MealProgress = {
  menu: MealMenu; steps: readonly MealStep[];
  step: number; playing: boolean; completed: boolean; seat?: TableSeat; table?: SimsTableId;
  request?: SimsCommandRequest; guests: StudioSimId[]; stored?: boolean; servings: number; unserved?: number;
  toiletBreakStep?: number; pausedForToilet?: boolean; waitingToWash?: boolean;
};
export function startSimsMeal(actor: StudioSimId, house: SimsHousehold, request?: SimsCommandRequest, guests: StudioSimId[] = [], menu: MealMenu = 'hot'): MealProgress | undefined {
  const servings = request?.command === 'batchMeal' ? HOUSEHOLD_SIZE : guests.length + 1;
  const stored = request?.command !== 'batchMeal' && (menu !== 'breakfast' || house.ingredients < servings) && house.reserve(actor, servings);
  if (request?.command === 'leftover' && !stored) return;
  if (!stored && !house.reserveIngredients(actor, servings)) return;
  return { menu, steps: stored ? MEAL_ROUTES.breakfast : MEAL_ROUTES[menu], step: 0, playing: false, completed: false, request, guests, stored, servings };
}

export function restoreSimsMeal(actor: StudioSimId, saved: MealProgress | undefined, house: SimsHousehold) {
  if (!saved) return;
  const reserved = saved.stored ? house.reserve(actor, saved.servings)
    : saved.step !== 0 || house.reserveIngredients(actor, saved.servings);
  if (!reserved) throw new Error(`Stock incohérent pour le repas de ${actor}`);
  return { ...saved };
}

export function finishMealStep(actor: StudioSimId, meal: MealProgress, house: SimsHousehold) {
  if (meal.playing && meal.completed) {
    const step = meal.steps[meal.step++];
    if (step === 'fridge' && !meal.stored) house.collectIngredients(actor);
    if (step === 'prepare') house.prepared();
    if (!meal.stored && meal.steps[meal.step] === 'eat') {
      if (meal.guests.length) meal.unserved = meal.servings - 1;
      else house.cooked(meal.servings - 1);
    }
    if (step === 'eat') { house.ate(); house.release(actor, true); }
  }
  const retry = meal.playing && !meal.completed;
  meal.playing = meal.completed = false;
  return retry;
}

export function releaseSimsMeal(actor: StudioSimId, meal: MealProgress | undefined, house: SimsHousehold) {
  if (meal?.unserved) { house.cooked(meal.unserved); meal.unserved = 0; }
  house.release(actor);
}

export const URGENT_TOILET_NEED = 0.85;
export function tryMealToiletBreak(meal: MealProgress, needs: Needs, route: (task: 'toilet' | 'hands') => AgentInstruction[]) {
  if (meal.waitingToWash && [...furnitureObstacles.values()].some(obstacle => obstacle.owner === 'vasque-sdb' || obstacle.owner === 'eglantine-vasque-sdb')) return route('hands');
  meal.pausedForToilet = meal.waitingToWash = false;
  if (needs.toilet < URGENT_TOILET_NEED || meal.toiletBreakStep === meal.step) return;
  const steps = route('toilet');
  if (!steps.length) return;
  meal.toiletBreakStep = meal.step;
  meal.pausedForToilet = true;
  return steps;
}

export function observeMealToiletBreak(meal: MealProgress | undefined, clip: string) {
  if (!meal?.pausedForToilet) return;
  if (clip === FLUSH) meal.waitingToWash = true;
  if (clip === WASHED_HANDS) meal.waitingToWash = false;
}

export const MEAL_TOILET_REASON = 'Repas en pause · besoin urgent';

const KITCHEN_CLEANING = ['dishes', 'cleanCounter', 'cleanSink'] as const;
const BASIN_USE_CLIPS = new Map<string, string>([
  ['wash-hands', SIMS4_HOUSEHOLD.hands[SIMS4_HOUSEHOLD.hands.length - 1]],
  ['brush-teeth', SIMS4_HOUSEHOLD.teeth[SIMS4_HOUSEHOLD.teeth.length - 1]],
]);
export function observeSimsCleaning(house: SimsHousehold, clip: string, slot?: string) {
  // The bathroom basin reuses the sink clip; distinguish them by slot.
  const sinkStop = SIMS4_HOUSEHOLD.cleanSink[SIMS4_HOUSEHOLD.cleanSink.length - 1];
  if (clip === sinkStop && slot === 'clean-basin') {
    house.cleaned('cleanBasin');
    return;
  }
  const toiletStop = SIMS4_HOUSEHOLD.cleanToilet[SIMS4_HOUSEHOLD.cleanToilet.length - 1];
  if (clip === toiletStop && slot === 'clean-toilet') {
    house.cleaned('cleanToilet');
    return;
  }
  const bathtubStop = SIMS4_HOUSEHOLD.cleanBathtub[SIMS4_HOUSEHOLD.cleanBathtub.length - 1];
  if (clip === bathtubStop && slot === 'clean-bathtub') {
    house.cleaned('cleanBathtub');
    return;
  }
  const showerCleanStop = SIMS4_HOUSEHOLD.cleanShower[SIMS4_HOUSEHOLD.cleanShower.length - 1];
  if (clip === showerCleanStop && slot === 'clean-shower') {
    house.cleaned('cleanShower');
    return;
  }
  if (slot && BASIN_USE_CLIPS.get(slot) === clip) {
    house.usedBasin();
    return;
  }
  const task = KITCHEN_CLEANING.find(task => {
    const clips = SIMS4_HOUSEHOLD[task];
    return clip === clips[clips.length - 1] && (task !== 'cleanSink' || slot === 'clean-sink');
  });
  if (task) house.cleaned(task);
}

export function cleaningChoreNeeded(house: SimsHousehold, task: string) {
  return task !== 'dishes' && task !== 'cleanCounter' && task !== 'cleanSink' && task !== 'cleanBasin' && task !== 'cleanToilet'
    && task !== 'cleanBathtub' && task !== 'cleanShower' || house.needsCleaning(task);
}

export function mealProps(meal: MealProgress | undefined, action: AnimationAction): MealProps {
  const clip = action.getClip().name;
  if (meal?.pausedForToilet) return {};
  const step = meal?.steps[meal.step];
  if (step === 'fridge' && (meal?.stored || meal?.menu === 'breakfast')) {
    return { plate: clip === SIMS4_HOUSEHOLD.fridge[0] && action.time < FRIDGE_PICKUP_TIME ? 'fridge' : meal.playing ? 'hand' : undefined };
  }
  if (clip === SIMS4_HOUSEHOLD.fridge[0]) return { ingredient: action.time >= FRIDGE_PICKUP_TIME ? 'hand' : 'fridge' };
  if (clip === SIMS4_HOUSEHOLD.fridgeClose[0]) return { ingredient: 'hand' };
  if (!meal) return clip === mealCompletionClip('dishes') ? { plate: 'sink', eaten: true } : {};
  switch (step) {
    case 'fridge': return meal.completed ? { ingredient: 'hand' } : {};
    case 'prepare': return meal.menu === 'cold' && meal.completed
      ? { plate: 'hand' }
      : { ingredient: clip === SIMS4_HOUSEHOLD.prepare[0] ? 'board' : 'hand' };
    case 'oven':
      if (meal.completed || clip === SIMS4_HOUSEHOLD.ovenClose[0]) return { plate: 'hand' };
      return { ingredient: clip === SIMS4_HOUSEHOLD.cookMeal[0] ? 'oven' : 'hand' };
    case 'eat': return { plate: clip === SIMS4_HOUSEHOLD.eat[0] ? 'table' : 'hand', eaten: meal.completed, seat: meal.seat, table: meal.table };
    default: return {};
  }
}

export const NEEDS = {
  hunger: { period: 150, label: 'Faim' },
  hygiene: { period: 175, label: 'Hygiène' },
  rest: { period: 220, label: 'Fatigue' },
  company: { period: 115, label: 'Compagnie' },
  toilet: { period: TOILET_NEED_PERIOD, label: 'Toilettes' },
} as const;
export type Need = keyof typeof NEEDS;
export type Needs = Record<Need, number>;
// Stagger starting needs across the 4 residents so two beds aren't claimed simultaneously.
const INITIAL_NEEDS: Record<StudioSimId, Needs> = {
  simsa: { hunger: 0.65, hygiene: 0.45, rest: 0.36, company: 0.55, toilet: 0.25 },
  dinatih: { hunger: 0.45, hygiene: 0.24, rest: 0.20, company: 0.35, toilet: 0.10 },
  'marissa-sim': { hunger: 0.30, hygiene: 0.14, rest: 0.22, company: 0.48, toilet: 0.18 },
  'rosanna-sim': { hunger: 0.42, hygiene: 0.28, rest: 0.16, company: 0.32, toilet: 0.22 },
  'delphina-sim': { hunger: 0.20, hygiene: 0.38, rest: 0.30, company: 0.24, toilet: 0.12 },
  'cha-sim': { hunger: 0.55, hygiene: 0.12, rest: 0.26, company: 0.40, toilet: 0.28 },
  'sabira-sim': { hunger: 0.34, hygiene: 0.22, rest: 0.18, company: 0.52, toilet: 0.08 },
  'sara-sim': { hunger: 0.48, hygiene: 0.34, rest: 0.14, company: 0.20, toilet: 0.30 },
  'helena-sim': { hunger: 0.26, hygiene: 0.16, rest: 0.32, company: 0.38, toilet: 0.14 },
  'lucia-sim': { hunger: 0.50, hygiene: 0.30, rest: 0.26, company: 0.40, toilet: 0.16 },
  'inyeong-sim': { hunger: 0.36, hygiene: 0.20, rest: 0.24, company: 0.44, toilet: 0.16 },
  'angelina-sim': { hunger: 0.40, hygiene: 0.25, rest: 0.22, company: 0.36, toilet: 0.14 },
  'sandra-sim': { hunger: 0.32, hygiene: 0.18, rest: 0.28, company: 0.42, toilet: 0.18 },
  'safa-sim': { hunger: 0.44, hygiene: 0.32, rest: 0.20, company: 0.30, toilet: 0.12 },
  'rajaa-sim': { hunger: 0.28, hygiene: 0.22, rest: 0.26, company: 0.46, toilet: 0.20 },
  'lgbta-sim': { hunger: 0.38, hygiene: 0.16, rest: 0.24, company: 0.50, toilet: 0.15 },
  'romana-sim': { hunger: 0.46, hygiene: 0.28, rest: 0.18, company: 0.34, toilet: 0.22 },
};
export const createNeeds = (actor: StudioSimId = 'simsa'): Needs => ({ ...INITIAL_NEEDS[actor] });

export function tickNeeds(needs: Needs, delta: number, night: boolean, restRecovery?: number, actor?: string) {
  const elapsed = simulationMinutes(delta) / MINUTES_PER_NEED_UNIT;
  const sleeping = restRecovery !== undefined;
  for (const key of Object.keys(NEEDS) as Need[]) {
    if (key === 'rest' && sleeping) {
      needs.rest = Math.max(0, needs.rest - restRecovery);
      continue;
    }
    const rate = key === 'rest' && night ? 2 : key === 'toilet' && sleeping ? 0.5 : 1;
    needs[key] = Math.min(1, needs[key] + elapsed * rate / NEEDS[key].period);
  }
  if (actor && tickToiletSchedule(actor, elapsed * (sleeping ? 0.5 : 1))) {
    needs.toilet = Math.max(needs.toilet, TOILET_NEED_THRESHOLD);
  }
}

const BATH_STOP = SIMS4_HOUSEHOLD.bath[SIMS4_HOUSEHOLD.bath.length - 1];
const SHOWER_STOP = SIMS4_HOUSEHOLD.shower[SIMS4_HOUSEHOLD.shower.length - 1];
const HYGIENE_ENDINGS = [BATH_STOP, SIMS4_HOUSEHOLD.teeth[SIMS4_HOUSEHOLD.teeth.length - 1], SHOWER_STOP];

export function satisfyNeeds(needs: Needs, clip: string, actor?: string, house?: SimsHousehold) {
  if (HYGIENE_ENDINGS.some(name => name === clip)) needs.hygiene = 0;
  if (clip === BATH_STOP) house?.usedBathtub();
  if (clip === SHOWER_STOP) house?.usedShower();
  if (clip === FLUSH || clip === WASHED_HANDS) {
    needs.toilet = 0;
    if (actor && completeToiletVisit(actor) === 'defecate') house?.usedToiletForBowel();
  }
  if (clip === SIMS4_HOUSEHOLD.eat[0]) needs.hunger = 0;
}

const ACTIVITY_NEED: Partial<Record<InteractionActivity | 'sleep' | 'chair' | 'social', Need>> = {
  bath: 'hygiene', shower: 'hygiene', teeth: 'hygiene', toilet: 'toilet', lounge: 'rest',
  sleep: 'rest', chair: 'rest', social: 'company',
};
export function activityNeed(activity: string) {
  return ACTIVITY_NEED[activity as keyof typeof ACTIVITY_NEED];
}
