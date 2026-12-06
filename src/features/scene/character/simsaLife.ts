import type { AgentInstruction } from '../ai/aiTypes';
import { OccupancyManager } from '../ai/occupancyManager';
import { furnitureObstacles } from '../ai/navigation/obstacles';
import { SIMS_TABLE } from '../simsDining';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
import { hygieneRoute, type HygieneActivity } from './simsaHygiene';
import type { SimsActor } from './simsaCommands';

export const MEAL_STEPS = ['fridge', 'prepare', 'oven', 'eat', 'dishes'] as const;
export type MealStep = typeof MEAL_STEPS[number];

export function tableRoute(actor: SimsActor, activity: 'eat' | 'tableTalk' | 'tableListen'): AgentInstruction[] {
  const slot = actor === 'simsa' ? 'south' : 'north';
  if (![...furnitureObstacles.values()].some(obstacle => obstacle.owner === SIMS_TABLE)
    || OccupancyManager.isSlotOccupied(SIMS_TABLE, slot, actor)) return [];
  return [{ type: 'USE_OBJECT', smartObjectId: SIMS_TABLE, slotId: slot, animation: SIMS4_HOUSEHOLD[activity][0],
    waitForAnimation: true, repeatCount: 1, skipWhenUnavailable: true }];
}

export function mealRoute(step: MealStep, actor: SimsActor) {
  if (step === 'eat') return tableRoute(actor, step);
  const route = hygieneRoute(step, actor, false);
  if (step !== 'oven') return route;
  return route.map(instruction => instruction.type === 'USE_OBJECT'
    ? { ...instruction, animation: SIMS4_HOUSEHOLD.cookMeal[0] } : instruction);
}

export function mealCompletionClip(step: MealStep) {
  const clips = SIMS4_HOUSEHOLD[step === 'fridge' ? 'fridgeClose' : step === 'oven' ? 'ovenClose' : step];
  return clips[clips.length - 1];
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

const ACTIVITY_NEED: Partial<Record<HygieneActivity | 'sleep' | 'chair' | 'social', Need>> = {
  bath: 'hygiene', shower: 'hygiene', teeth: 'hygiene', toilet: 'toilet', lounge: 'rest',
  sleep: 'rest', chair: 'rest', social: 'company',
};
export function activityNeed(activity: string) {
  return ACTIVITY_NEED[activity as keyof typeof ACTIVITY_NEED];
}
