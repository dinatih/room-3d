import type { StudioSimId } from './simsProfiles';

export const SIMS_COMMANDS = {
  fridge: 'Frigo', oven: 'Four', shower: 'Douche', dishes: 'Vaisselle', meal: 'Repas', batchMeal: 'Cuisiner pour quatre',
  leftover: 'Prendre une portion', mealTogether: 'Repas à deux', table: 'Conversation à table',
  hug: 'Câlin au jardin', groupTable: 'Discussion de groupe',
} as const;

export type SimsCommand = keyof typeof SIMS_COMMANDS;
export type SimsDuoKind = Extract<SimsCommand, 'table' | 'mealTogether' | 'hug' | 'groupTable'>;
export const isSimsDuo = (command: SimsCommand): command is SimsDuoKind =>
  command === 'table' || command === 'mealTogether' || command === 'hug' || command === 'groupTable';
export const isMealCommand = (command: SimsCommand): command is 'meal' | 'batchMeal' | 'leftover' | 'mealTogether' =>
  command === 'meal' || command === 'batchMeal' || command === 'leftover' || command === 'mealTogether';
export type SimsActor = 'simsa' | 'lara-sim';
export type SimsCommandPhase = 'waiting' | 'running' | 'cancelling' | 'cancelled' | 'done';
export type SimsCommandRequest = { command: SimsCommand; id: number; phase: SimsCommandPhase; partner?: StudioSimId; guests?: StudioSimId[] };
export type SimsCommands = Partial<Record<StudioSimId, SimsCommandRequest>>;
