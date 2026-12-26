import type { FurnitureState } from '../../sidepanel/types';
import type { SimsActivities } from './activity';
import type { SimsAgenda } from './agenda';
import type { SimsDayCheckpoint, StableSimsActors } from './dayCheckpoint';
import type { SimsHousehold } from './household';
import type { BuffManager, BuffStates } from './buffs';
import type { createRelationships, SimsRelations } from './relationships';
import type { SimsCommandQueue, SimsCommandQueues } from '../interactions/commands';
import { SIMS_LABELS } from './simInfo';

const KEY = 'studio-sims-named-days';

export type SimsHome = {
  furniture: FurnitureState;
  extraStates: Record<string, boolean>;
  positions: Record<string, number>;
};

export type SimsSavedDay = {
  minutes: number;
  actors: StableSimsActors;
  home: SimsHome;
  stock: ReturnType<SimsHousehold['inventory']>;
  agenda: SimsAgenda['events'];
  moods: BuffStates;
  relations: SimsRelations;
  commands: SimsCommandQueues;
};
export type SimsNamedSave = { name: string; day: SimsSavedDay };

export function readSimsNamedSaves(storage: Storage): SimsNamedSave[] {
  const saves = JSON.parse(storage.getItem(KEY) ?? '[]') as SimsNamedSave[];
  if (!Array.isArray(saves) || saves.some(({ name, day }) => !name || !day || !Number.isFinite(day.minutes) || day.minutes < 0
    || !day.home?.furniture || !day.home.extraStates || !day.home.positions || !day.stock
    || !Array.isArray(day.agenda) || !day.moods || !day.relations || !day.commands
    || Object.keys(SIMS_LABELS).some(id => !day.actors?.[id as keyof StableSimsActors]?.position))) {
    throw new Error('Une sauvegarde nommée est illisible.');
  }
  return saves;
}

export function storeSimsNamedSaves(storage: Storage, saves: SimsNamedSave[]) {
  storage.setItem(KEY, JSON.stringify(saves));
}

export type SimsDayServices = {
  checkpoint: SimsDayCheckpoint;
  household: SimsHousehold;
  agenda: SimsAgenda;
  moods: BuffManager;
  relationships: ReturnType<typeof createRelationships>;
  commands: SimsCommandQueue;
  activities: () => SimsActivities;
  readHome: () => SimsHome;
  restoreHome: (home: SimsHome) => void;
};

export function captureSimsDay(services: SimsDayServices, minutes: number, actors: StableSimsActors): SimsSavedDay {
  return structuredClone({
    minutes, actors, home: services.readHome(), stock: services.household.inventory(),
    agenda: services.agenda.events, moods: services.moods.snapshot(), relations: services.relationships.snapshot(),
    commands: services.commands.snapshot(),
  });
}

export function restoreSimsDay(services: SimsDayServices, saved: SimsSavedDay) {
  const day = structuredClone(saved);
  services.checkpoint.restoreActors(day.actors);
  services.household.restore(day.stock);
  services.agenda.restore(day.agenda);
  services.moods.restore(day.moods);
  services.relationships.restore(day.relations);
  services.commands.restore(day.commands);
  services.restoreHome(day.home);
}
