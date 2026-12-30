import type { SimId } from './simInfo';
import { isSims4EatAnimation, SIMS4_COMPUTER_STAND_STOP, SIMS4_HOUSEHOLD } from '../../../sims4-comparison/sims4HouseholdAnimations';
import { getActorRoutines, getScheduledRoutines, resolveRoutineSteps } from './routines';

type MorningClock = { day: number; time: string };
export type MorningTask = 'toilet' | 'shower' | 'bath' | 'dryWithTowel' | 'teeth' | 'applyLotion' | 'shaveFace' | 'breakfast' | 'dishes' | 'computer';
export type SimsMorningProgress = { day: number; done: MorningTask[] };
const MORNING_TASK_SET = new Set<string>(['toilet', 'shower', 'bath', 'dryWithTowel', 'teeth', 'applyLotion', 'shaveFace', 'breakfast', 'dishes', 'computer']);

function getWakeRoutine(actor: SimId) {
  return getActorRoutines(actor).find(routine => routine.category === 'wake');
}

function getWakeTasks(actor: SimId, hasShower: boolean): MorningTask[] {
  const routine = getWakeRoutine(actor);
  if (!routine) return [];
  const tasks: MorningTask[] = [];
  for (const step of resolveRoutineSteps(routine)) {
    if (step.availability !== 'ready' || !step.asmState || !MORNING_TASK_SET.has(step.asmState)) continue;
    const task = step.asmState === 'shower' && !hasShower ? 'bath' : step.asmState as MorningTask;
    if (!tasks.includes(task)) tasks.push(task);
  }
  return tasks;
}

export function createSimsMorning(actor: SimId, saved?: SimsMorningProgress) {
  let day = saved?.day ?? 0;
  const done = new Set<MorningTask>(saved?.done);
  return {
    snapshot: () => ({ day, done: [...done] }),
    applies(clock: MorningClock) {
      return getScheduledRoutines(actor, clock.time, 'wake').some(routine => routine.scheduleTime !== undefined);
    },
    tasks(clock: MorningClock, hasShower: boolean): MorningTask[] {
      if (day !== clock.day) { day = clock.day; done.clear(); }
      if (!getScheduledRoutines(actor, clock.time, 'wake').some(routine => routine.scheduleTime !== undefined)) return [];
      return getWakeTasks(actor, hasShower).filter(task => !done.has(task));
    },
    observe(clip: string, clock: MorningClock, slotId?: string) {
      if (!getScheduledRoutines(actor, clock.time, 'wake').some(routine => routine.scheduleTime !== undefined)) return;
      if (day !== clock.day) { day = clock.day; done.clear(); }
      if (isSims4EatAnimation(clip)) done.add('breakfast');
      if (clip === SIMS4_HOUSEHOLD.flush[0]) done.add('toilet');
      if (clip === SIMS4_COMPUTER_STAND_STOP) done.add('computer');
      if (slotId === 'dry-with-towel' && clip === SIMS4_HOUSEHOLD.dryWithTowel[SIMS4_HOUSEHOLD.dryWithTowel.length - 1]) done.add('dryWithTowel');
      if (slotId === 'apply-lotion' && clip === SIMS4_HOUSEHOLD.applyLotion[SIMS4_HOUSEHOLD.applyLotion.length - 1]) done.add('applyLotion');
      for (const task of ['shower', 'bath', 'teeth', 'shaveFace', 'dishes'] as const) {
        const clips = SIMS4_HOUSEHOLD[task];
        if (clip === clips[clips.length - 1]) done.add(task);
      }
    },
  };
}

export function isMorningChore(activity: string, hasShower: boolean) {
  return activity === (hasShower ? 'shower' : 'bath') || activity === 'fridge';
}
