import type { AgentInstruction } from '../ai/aiTypes';
import { OccupancyManager } from '../ai/occupancyManager';
import { furnitureObstacles } from '../ai/navigation/obstacles';
import { SIMS_TABLE } from '../simsDining';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
import { FRIDGE_PICKUP_TIME, hygieneResource, hygieneRoute, hygieneTarget, type HygieneActivity } from './simsaHygiene';
import { SIM_PROFILES, type StudioSimId } from './simsProfiles';
import type { AnimationAction } from 'three';
import type { MealProps } from './SimsaMealProps';

export const MEAL_STEPS = ['fridge', 'prepare', 'oven', 'eat', 'dishes'] as const;
export type MealStep = typeof MEAL_STEPS[number];
export const SEATED = 'a2o_seated_posture_female_x';
export const CHAIR_CLIPS = ['a2o_chairDining_getIn_seated_x', SEATED, 'a2o_chairDining_getOut_seated_x'];

export type TableSeat = 'south' | 'north';
export const preferredTableSeat = (actor: StudioSimId): TableSeat => SIM_PROFILES[actor].seat === 'Sud' ? 'south' : 'north';
export const tableSide = (seat: TableSeat) => seat === 'south' ? 1 : -1;

export function tableRoute(actor: StudioSimId, activity: 'eat' | 'tableTalk' | 'tableListen',
  slot: TableSeat = preferredTableSeat(actor)): AgentInstruction[] {
  if (![...furnitureObstacles.values()].some(obstacle => obstacle.owner === SIMS_TABLE)
    || OccupancyManager.isSlotOccupied(SIMS_TABLE, slot, actor)) return [];
  return [{ type: 'USE_OBJECT', smartObjectId: SIMS_TABLE, slotId: slot, animation: SIMS4_HOUSEHOLD[activity][0],
    waitForAnimation: true, repeatCount: 1, skipWhenUnavailable: true }];
}

export function mealRoute(step: MealStep, actor: StudioSimId) {
  if (step === 'eat') return tableRoute(actor, step);
  return hygieneRoute(step, actor, false, step === 'oven');
}

export function mealResource(step: MealStep, actor: StudioSimId) {
  return step === 'eat' ? `${SIMS_TABLE}:${preferredTableSeat(actor)}` : hygieneResource(step);
}

export function mealTarget(step: MealStep, actor: StudioSimId) {
  return step === 'eat' ? { id: SIMS_TABLE, slotId: preferredTableSeat(actor), label: 'Table des Sims' } : hygieneTarget(step);
}

export function mealCompletionClip(step: MealStep | 'shower') {
  const clips = SIMS4_HOUSEHOLD[step === 'fridge' ? 'fridgeClose' : step === 'oven' ? 'ovenClose' : step];
  return clips[clips.length - 1];
}

export type MealProgress = { step: number; playing: boolean; completed: boolean; seat?: TableSeat };

export function mealProps(meal: MealProgress | undefined, action: AnimationAction): MealProps {
  const clip = action.getClip().name;
  if (clip === SIMS4_HOUSEHOLD.fridge[0]) return { ingredient: action.time >= FRIDGE_PICKUP_TIME ? 'hand' : 'fridge' };
  if (clip === SIMS4_HOUSEHOLD.fridgeClose[0]) return { ingredient: 'hand' };
  if (!meal) return {};
  switch (MEAL_STEPS[meal.step]) {
    case 'fridge': return meal.completed ? { ingredient: 'hand' } : {};
    case 'prepare': return { ingredient: clip === SIMS4_HOUSEHOLD.prepare[0] ? 'board' : 'hand' };
    case 'oven':
      if (meal.completed || clip === SIMS4_HOUSEHOLD.ovenClose[0]) return { plate: 'hand' };
      return { ingredient: clip === SIMS4_HOUSEHOLD.cookMeal[0] ? 'oven' : 'hand' };
    case 'eat': return { plate: clip === SIMS4_HOUSEHOLD.eat[0] ? 'table' : 'hand', eaten: meal.completed, seat: meal.seat };
    case 'dishes': return meal.completed ? {} : { plate: clip === mealCompletionClip('dishes') ? 'sink' : 'hand', eaten: true };
    default: return {};
  }
}

export const NEEDS = {
  hunger: { period: 150, label: 'Faim' },
  hygiene: { period: 175, label: 'Hygiène' },
  rest: { period: 220, label: 'Fatigue' },
  company: { period: 115, label: 'Compagnie' },
  toilet: { period: 130, label: 'Toilettes' },
} as const;
export type Need = keyof typeof NEEDS;
export type Needs = Record<Need, number>;
export const createNeeds = (): Needs => ({ hunger: 0.6, hygiene: 0.35, rest: 0.2, company: 0.5, toilet: 0.1 });

export function tickNeeds(needs: Needs, delta: number, night: boolean) {
  for (const key of Object.keys(NEEDS) as Need[]) {
    needs[key] = Math.min(1, needs[key] + delta * (night && key === 'rest' ? 2 : 1) / NEEDS[key].period);
  }
}

const HYGIENE_ENDINGS = [SIMS4_HOUSEHOLD.bath, SIMS4_HOUSEHOLD.teeth, SIMS4_HOUSEHOLD.shower]
  .map(clips => clips[clips.length - 1]);
const HANDS = SIMS4_HOUSEHOLD.hands;

export function satisfyNeeds(needs: Needs, clip: string) {
  if (HYGIENE_ENDINGS.some(name => name === clip)) needs.hygiene = 0;
  if (clip === HANDS[HANDS.length - 1]) needs.toilet = 0;
  if (clip === SIMS4_HOUSEHOLD.eat[0]) needs.hunger = 0;
}

const ACTIVITY_NEED: Partial<Record<HygieneActivity | 'sleep' | 'chair' | 'social', Need>> = {
  bath: 'hygiene', shower: 'hygiene', teeth: 'hygiene', toilet: 'toilet', lounge: 'rest',
  sleep: 'rest', chair: 'rest', social: 'company',
};
export function activityNeed(activity: string) {
  return ACTIVITY_NEED[activity as keyof typeof ACTIVITY_NEED];
}
