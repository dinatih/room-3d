export const SIMS_COMMANDS = { fridge: 'Frigo', dishes: 'Vaisselle' } as const;

export type SimsCommand = keyof typeof SIMS_COMMANDS;
export type SimsActor = 'simsa' | 'lara-sim';
export type SimsCommands = Partial<Record<SimsActor, SimsCommand>>;
