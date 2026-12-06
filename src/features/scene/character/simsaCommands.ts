import type { StudioSimId } from './simsProfiles';

export const SIMS_COMMANDS = {
  fridge: 'Frigo', oven: 'Four', shower: 'Douche', dishes: 'Vaisselle', meal: 'Repas', mealTogether: 'Repas à deux', table: 'Conversation à table',
} as const;

export type SimsCommand = keyof typeof SIMS_COMMANDS;
export type SimsActor = 'simsa' | 'lara-sim';
export type SimsCommandPhase = 'waiting' | 'running' | 'cancelling' | 'cancelled' | 'done';
export type SimsCommandRequest = { command: SimsCommand; id: number; phase: SimsCommandPhase };
export type SimsCommands = Partial<Record<StudioSimId, SimsCommandRequest>>;
