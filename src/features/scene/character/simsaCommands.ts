import type { StudioSimId } from './simsProfiles';
import type { StudioSceneProp, StudioSceneSequence } from './simsStudioAsm';

export const SIMS_COMMANDS = {
  fridge: 'Frigo', oven: 'Four', shower: 'Douche', dishes: 'Vaisselle', meal: 'Repas', batchMeal: 'Cuisiner pour quatre',
  leftover: 'Prendre une portion', mealTogether: 'Repas à deux', table: 'Conversation à table',
  hug: 'Câlin au jardin', groupTable: 'Discussion de groupe', westRest: 'Repos canapé Ouest', bedRest: 'Repos sur un lit',
  visit: 'Inviter à la maison',
} as const;

export type SimsCommand = keyof typeof SIMS_COMMANDS;
export type SimsDuoKind = Extract<SimsCommand, 'table' | 'mealTogether' | 'hug' | 'groupTable' | 'visit'>;
export const isSimsDuo = (command: SimsCommand): command is SimsDuoKind =>
  command === 'table' || command === 'mealTogether' || command === 'hug' || command === 'groupTable' || command === 'visit';
export const isMealCommand = (command: SimsCommand): command is 'meal' | 'batchMeal' | 'leftover' | 'mealTogether' =>
  command === 'meal' || command === 'batchMeal' || command === 'leftover' || command === 'mealTogether';
export type SimsActor = 'simsa' | 'lara-sim';
export type SimsCommandPhase = 'waiting' | 'running' | 'cancelling' | 'cancelled' | 'done';
export type SimsVenue = 'tables' | 'sofas' | 'beds';
export const isRestCommand = (command: SimsCommand): command is 'westRest' | 'bedRest' => command === 'westRest' || command === 'bedRest';
export type SimsSceneOptions = { sequence?: StudioSceneSequence; aperitif?: boolean; prop?: StudioSceneProp };
export type SimsCommandRequest = SimsSceneOptions & { command: SimsCommand; id: number; phase: SimsCommandPhase; partner?: StudioSimId; guests?: StudioSimId[]; venue?: SimsVenue };
export type SimsCommands = Partial<Record<StudioSimId, SimsCommandRequest>>;
