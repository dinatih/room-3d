import type { SimInstruction } from '../objects/types';
import { furnitureObstacles } from '../routing/obstacles';
import { isSims4EatAnimation, SIMS4_HOUSEHOLD } from '../../../sims4-comparison/sims4HouseholdAnimations';
import { BATH_MIN_MINUTES, FRIDGE_PICKUP_TIME, interactionResource, interactionRoute, interactionTarget, SHOWER_MIN_MINUTES, type InteractionActivity } from '../interactions/registry';
import { getObjectDefinition } from '../objects/definitionManager';
import { eatSeatRoute } from '../postures/seating';
import { type SimId } from './simInfo';
import type { AnimationAction } from 'three';
import type { MealProps } from '../objects/MealProps';
import { HOUSEHOLD_SIZE, isHouseholdChore, isVacuumRoom, type SimsHousehold } from './household';
import type { createSimsFurnitureQueue } from '../reservations/furnitureQueue';
import type { SimsCommandRequest } from '../interactions/commands';
import { MINUTES_PER_NEED_UNIT, TOILET_NEED_PERIOD, BLADDER_NEED_THRESHOLD, completeToiletVisit, tickToiletSchedule } from '../postures/toilet';
import { simulationMinutes } from '../../simulationTime';
import { clampMotive, MOTIVE_MAX, MOTIVE_MIN, MOTIVE_SPAN, motiveToPercent } from './motives';
import { traitNeedDecayMultiplier } from './traits';

export { BLADDER_NEED_THRESHOLD, clampMotive, MOTIVE_MAX, MOTIVE_MIN, MOTIVE_SPAN, motiveToPercent };
export const HYGIENE_URGENT_MOTIVE = -40;
export const HUNGER_COOK_MOTIVE = 0;
export function recoverMotive(needs: Motives, key: Motive, amount: number) {
  needs[key] = clampMotive(needs[key] + amount);
}

/** Smoothly recovers a motive over a multi-clip activity lasting `fillMinutes` simulation minutes. */
export function tickActivityMotive(needs: Motives, key: Motive, delta: number, fillMinutes: number) {
  if (delta <= 0 || fillMinutes <= 0) return;
  needs[key] = clampMotive(needs[key] + (MOTIVE_SPAN / fillMinutes) * simulationMinutes(delta));
}

export const BATH_HYGIENE_FILL_MINUTES = BATH_MIN_MINUTES;
export const SHOWER_HYGIENE_FILL_MINUTES = SHOWER_MIN_MINUTES;
export const TOILET_BLADDER_FILL_MINUTES = 2;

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

export function reserveMealStep(
  queue: ReturnType<typeof createSimsFurnitureQueue>,
  actor: SimId,
  step: MealStep,
  _meal: MealProgress,
  from?: { x: number; z: number },
  sheltered = false,
): SimInstruction[] {
  if (step === 'eat') {
    const route = eatSeatRoute(actor, from, sheltered, (objectId, slotId) => !queue.isBusy(`${objectId}:${slotId}`, actor));
    const seat = route[0];
    if (!seat?.objectId || !seat.slotId) return [];
    const resource = `${seat.objectId}:${seat.slotId}`;
    const label = getObjectDefinition(seat.objectId)?.name ?? 'Assise';
    return queue.take(actor, resource, () => route, true, { id: seat.objectId, slotId: seat.slotId, label });
  }
  return queue.take(actor, interactionResource(step), () => interactionRoute(step, actor, false, step === 'oven'), true, interactionTarget(step));
}

export function mealCompletionClip(step: MealStep | 'shower' | 'dishes') {
  const clips = SIMS4_HOUSEHOLD[step === 'fridge' ? 'fridgeClose' : step === 'oven' ? 'ovenClose' : step];
  return clips[clips.length - 1];
}

export type MealProgress = {
  menu: MealMenu; steps: readonly MealStep[];
  step: number; playing: boolean; completed: boolean;
  request?: SimsCommandRequest; guests: SimId[]; stored?: boolean; servings: number; unserved?: number;
  toiletBreakStep?: number; pausedForToilet?: boolean; waitingToWash?: boolean;
};
export function startSimsMeal(actor: SimId, house: SimsHousehold, request?: SimsCommandRequest, guests: SimId[] = [], menu: MealMenu = 'hot'): MealProgress | undefined {
  const servings = request?.command === 'batchMeal' ? HOUSEHOLD_SIZE : guests.length + 1;
  const stored = request?.command !== 'batchMeal' && (menu !== 'breakfast' || house.ingredients < servings) && house.reserve(actor, servings);
  if (request?.command === 'leftover' && !stored) return;
  if (!stored && !house.reserveIngredients(actor, servings)) return;
  return { menu, steps: stored ? MEAL_ROUTES.breakfast : MEAL_ROUTES[menu], step: 0, playing: false, completed: false, request, guests, stored, servings };
}

export function restoreSimsMeal(actor: SimId, saved: MealProgress | undefined, house: SimsHousehold) {
  if (!saved) return;
  const reserved = saved.stored ? house.reserve(actor, saved.servings)
    : saved.step !== 0 || house.reserveIngredients(actor, saved.servings);
  if (!reserved) throw new Error(`Stock incohérent pour le repas de ${actor}`);
  return { ...saved };
}

export function finishMealStep(actor: SimId, meal: MealProgress, house: SimsHousehold) {
  if (meal.playing && meal.completed) {
    const step = meal.steps[meal.step++];
    if (step === 'fridge' && !meal.stored) house.collectIngredients(actor);
    if (step === 'prepare') house.prepared();
    if (!meal.stored && meal.steps[meal.step] === 'eat') {
      if (meal.guests.length) meal.unserved = meal.servings - 1;
      else house.cooked(meal.servings - 1);
    }
    if (step === 'eat') { house.release(actor, true); }
  }
  const retry = meal.playing && !meal.completed;
  meal.playing = meal.completed = false;
  return retry;
}

export function releaseSimsMeal(actor: SimId, meal: MealProgress | undefined, house: SimsHousehold) {
  if (meal?.unserved) { house.cooked(meal.unserved); meal.unserved = 0; }
  house.release(actor);
}

export const URGENT_BLADDER_MOTIVE = -70;
export function tryMealToiletBreak(meal: MealProgress, needs: Motives, route: (task: 'toilet' | 'hands') => SimInstruction[]) {
  if (meal.waitingToWash && [...furnitureObstacles.values()].some(obstacle => obstacle.owner === 'vasque-sdb' || obstacle.owner === 'eglantine-vasque-sdb')) return route('hands');
  meal.pausedForToilet = meal.waitingToWash = false;
  if (needs.bladder > URGENT_BLADDER_MOTIVE || meal.toiletBreakStep === meal.step) return;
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
export function observeSimsCleaning(house: SimsHousehold, clip: string, slot?: string, targetZoneId?: string) {
  const vacuumStop = SIMS4_HOUSEHOLD.vacuum[SIMS4_HOUSEHOLD.vacuum.length - 1];
  const sweepStop = SIMS4_HOUSEHOLD.sweep[SIMS4_HOUSEHOLD.sweep.length - 1];
  if ((clip === vacuumStop || clip === sweepStop) && isVacuumRoom(targetZoneId)) {
    house.vacuumed(targetZoneId);
    return;
  }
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
  return !isHouseholdChore(task) || house.needsCleaning(task);
}

export function mealProps(meal: MealProgress | undefined, action: AnimationAction): MealProps {
  const clip = action.getClip().name;
  if (meal?.pausedForToilet) return {};
  const step = meal?.steps[meal.step];
  if (step === 'fridge' && (meal?.stored || meal?.menu === 'breakfast')) {
    return { plate: clip === SIMS4_HOUSEHOLD.fridge[0] && action.time < FRIDGE_PICKUP_TIME ? 'fridge' : meal.playing ? 'hand' : undefined, menu: meal.menu };
  }
  if (clip === SIMS4_HOUSEHOLD.fridge[0]) return { ingredient: action.time >= FRIDGE_PICKUP_TIME ? 'hand' : 'fridge', menu: meal?.menu };
  if (clip === SIMS4_HOUSEHOLD.fridgeClose[0]) return { ingredient: 'hand', menu: meal?.menu };
  if (!meal) return clip === mealCompletionClip('dishes') ? { plate: 'sink', eaten: true } : {};
  switch (step) {
    case 'fridge': return meal.completed ? { ingredient: 'hand', menu: meal.menu } : {};
    case 'prepare': return meal.menu === 'cold' && meal.completed
      ? { plate: 'hand', menu: meal.menu }
      : { ingredient: clip === SIMS4_HOUSEHOLD.prepare[0] ? 'board' : 'hand', menu: meal.menu };
    case 'oven':
      if (meal.completed || clip === SIMS4_HOUSEHOLD.ovenClose[0]) return { plate: 'hand', menu: meal.menu };
      return { ingredient: clip === SIMS4_HOUSEHOLD.cookMeal[0] ? 'oven' : 'hand', menu: meal.menu };
    case 'eat': return { plate: 'hand', eaten: meal.completed, menu: meal.menu };
    default: return {};
  }
}

export const MOTIVES = {
  bladder: { period: TOILET_NEED_PERIOD, label: 'Vessie' },
  hunger: { period: 150, label: 'Faim' },
  energy: { period: 220, label: 'Énergie' },
  fun: { period: 140, label: 'Divertissement' },
  social: { period: 115, label: 'Social' },
  hygiene: { period: 175, label: 'Hygiène' },
} as const;
export type Motive = keyof typeof MOTIVES;
export type Motives = Record<Motive, number>;
// Official Sims 4 motive scale: -100 (critical/red) to +100 (full/green).
const INITIAL_NEEDS: Record<SimId, Motives> = {
  simsa: { bladder: 50, hunger: -30, energy: 28, fun: 40, social: -10, hygiene: 10 },
  dinatih: { bladder: 80, hunger: 10, energy: 60, fun: 55, social: 30, hygiene: 52 },
  'marissa-sim': { bladder: 64, hunger: 40, energy: 56, fun: 45, social: 4, hygiene: 72 },
  'rosanna-sim': { bladder: 56, hunger: 16, energy: 68, fun: 50, social: 36, hygiene: 44 },
  'delphina-sim': { bladder: 76, hunger: 60, energy: 40, fun: 35, social: 52, hygiene: 24 },
  'cha-sim': { bladder: 44, hunger: -10, energy: 48, fun: 60, social: 20, hygiene: 76 },
  'sabira-sim': { bladder: 84, hunger: 32, energy: 64, fun: 48, social: -4, hygiene: 56 },
  'sara-sim': { bladder: 40, hunger: 4, energy: 72, fun: 52, social: 60, hygiene: 32 },
  'helena-sim': { bladder: 72, hunger: 48, energy: 36, fun: 42, social: 24, hygiene: 68 },
  'lucia-sim': { bladder: 68, hunger: 0, energy: 48, fun: 58, social: 20, hygiene: 40 },
  'inyeong-sim': { bladder: 68, hunger: 28, energy: 52, fun: 46, social: 12, hygiene: 60 },
  'angelina-sim': { bladder: 72, hunger: 20, energy: 56, fun: 54, social: 28, hygiene: 50 },
  'sandra-sim': { bladder: 64, hunger: 36, energy: 44, fun: 38, social: 16, hygiene: 64 },
  'safa-sim': { bladder: 76, hunger: 12, energy: 60, fun: 44, social: 40, hygiene: 36 },
  'rajaa-sim': { bladder: 60, hunger: 44, energy: 48, fun: 50, social: 8, hygiene: 56 },
  'lgbta-sim': { bladder: 70, hunger: 24, energy: 52, fun: 36, social: 0, hygiene: 68 },
  'romana-sim': { bladder: 56, hunger: 8, energy: 64, fun: 48, social: 32, hygiene: 44 },
};
export const createMotives = (actor: SimId = 'dinatih'): Motives => ({ ...INITIAL_NEEDS[actor] });

export function tickMotives(needs: Motives, delta: number, night: boolean, restRecovery?: number, actor?: string) {
  const elapsed = simulationMinutes(delta) / MINUTES_PER_NEED_UNIT;
  const sleeping = restRecovery !== undefined;
  for (const key of Object.keys(MOTIVES) as Motive[]) {
    if (key === 'energy' && sleeping) {
      needs.energy = clampMotive(needs.energy + restRecovery * MOTIVE_SPAN);
      continue;
    }
    const rate = (key === 'energy' && night ? 2 : key === 'bladder' && sleeping ? 0.5 : 1) * traitNeedDecayMultiplier(actor, key);
    needs[key] = clampMotive(needs[key] - (elapsed * rate * MOTIVE_SPAN) / MOTIVES[key].period);
  }
  if (actor && tickToiletSchedule(actor, elapsed * (sleeping ? 0.5 : 1))) {
    needs.bladder = Math.min(needs.bladder, BLADDER_NEED_THRESHOLD);
  }
}

/** Linearly recovers hunger from its current value to MOTIVE_MAX over normalized meal progress [0..1]. */
export function advanceMealHunger(needs: Motives, previousProgress: number, nextProgress: number) {
  const deltaProgress = nextProgress - previousProgress;
  const remainingProgress = 1 - previousProgress;
  if (deltaProgress <= 0 || remainingProgress <= 0) return;
  const fraction = Math.min(1, deltaProgress / remainingProgress);
  needs.hunger = clampMotive(needs.hunger + (MOTIVE_MAX - needs.hunger) * fraction);
}

export const isBathClip = (clip: string) => SIMS4_HOUSEHOLD.bath.some(name => name === clip);
export const isShowerClip = (clip: string) => SIMS4_HOUSEHOLD.shower.some(name => name === clip);
export const isToiletClip = (clip: string) => clip === FLUSH || SIMS4_HOUSEHOLD.toilet.some(name => name === clip);
const BATH_STOP = SIMS4_HOUSEHOLD.bath[SIMS4_HOUSEHOLD.bath.length - 1];
const SHOWER_STOP = SIMS4_HOUSEHOLD.shower[SIMS4_HOUSEHOLD.shower.length - 1];
const TEETH_STOP = SIMS4_HOUSEHOLD.teeth[SIMS4_HOUSEHOLD.teeth.length - 1];
const TEETH_HYGIENE_GAIN = 25;

export function satisfyMotives(needs: Motives, clip: string, actor?: string, house?: SimsHousehold) {
  if (clip === BATH_STOP || clip === SHOWER_STOP) needs.hygiene = MOTIVE_MAX;
  if (clip === TEETH_STOP) recoverMotive(needs, 'hygiene', TEETH_HYGIENE_GAIN);
  if (clip === BATH_STOP) {
    recoverMotive(needs, 'fun', 35);
    house?.usedBathtub();
  }
  if (clip === SHOWER_STOP) house?.usedShower();
  if (clip === FLUSH || clip === WASHED_HANDS) {
    needs.bladder = MOTIVE_MAX;
    if (actor && completeToiletVisit(actor) === 'defecate') house?.usedToiletForBowel();
  }
  if (isSims4EatAnimation(clip)) needs.hunger = MOTIVE_MAX;
}

const ACTIVITY_NEED: Partial<Record<InteractionActivity | 'sleep' | 'chair' | 'social' | 'dance', Motive>> = {
  bath: 'hygiene', shower: 'hygiene', teeth: 'hygiene', toilet: 'bladder',
  sleep: 'energy', chair: 'energy', social: 'social', dance: 'fun',
};
export function activityNeed(activity: string) {
  return ACTIVITY_NEED[activity as keyof typeof ACTIVITY_NEED];
}
