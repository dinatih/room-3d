import type { StudioSimId } from './simsProfiles';
import { SIMS4_COMPUTER_STAND_STOP, SIMS4_HOUSEHOLD } from '../../../sims4-comparison/sims4HouseholdAnimations';
import { getActorRoutines, resolveRoutineSteps } from './simsRoutines';

// Each resident has a different start time on the household's simulated clock.
const DEFAULT_STARTS: Partial<Record<StudioSimId, string>> = {
  simsa: '08:00',
  'marissa-sim': '09:40',
  'rosanna-sim': '09:50',
  'delphina-sim': '10:00',
  'cha-sim': '10:05',
  'sabira-sim': '10:10',
  'sara-sim': '10:15',
  'helena-sim': '10:20',
  'lucia-sim': '08:40',
  'inyeong-sim': '10:25',
  'angelina-sim': '09:30',
  'sandra-sim': '09:35',
  'safa-sim': '09:45',
  'rajaa-sim': '09:55',
  'lgbta-sim': '10:02',
  'romana-sim': '10:08',
};
const MORNING_BEGIN = '06:00';
const MORNING_END = '10:30';
type MorningClock = { day: number; time: string };
export type MorningTask = 'toilet' | 'shower' | 'bath' | 'teeth' | 'shaveFace' | 'cologne' | 'breakfast' | 'dishes' | 'computer';
export type SimsMorningProgress = { day: number; done: MorningTask[] };
const MORNING_TASK_SET = new Set<string>(['toilet', 'shower', 'bath', 'teeth', 'shaveFace', 'cologne', 'breakfast', 'dishes', 'computer']);
const inMorning = (time: string) => time >= MORNING_BEGIN && time < MORNING_END;

function getWakeRoutine(actor: StudioSimId) {
  return getActorRoutines(actor).find(routine => routine.category === 'wake');
}

function getWakeStart(actor: StudioSimId): string {
  const scheduled = getWakeRoutine(actor)?.scheduleTime ?? DEFAULT_STARTS[actor];
  if (!scheduled) throw new Error(`Heure de réveil introuvable pour ${actor}`);
  return scheduled;
}

function getWakeTasks(actor: StudioSimId, hasShower: boolean): MorningTask[] {
  const routine = getWakeRoutine(actor);
  if (!routine) return [hasShower ? 'shower' : 'bath', 'breakfast'];
  const tasks: MorningTask[] = [];
  for (const step of resolveRoutineSteps(routine)) {
    if (step.availability !== 'ready' || !step.asmState || !MORNING_TASK_SET.has(step.asmState)) continue;
    const task = step.asmState === 'shower' && !hasShower ? 'bath' : step.asmState as MorningTask;
    if (!tasks.includes(task)) tasks.push(task);
  }
  return tasks;
}

export function createSimsMorning(actor: StudioSimId, saved?: SimsMorningProgress) {
  let day = saved?.day ?? 0;
  const done = new Set<MorningTask>(saved?.done);
  const startTime = getWakeStart(actor);
  return {
    snapshot: () => ({ day, done: [...done] }),
    applies(clock: MorningClock) { return inMorning(clock.time); },
    tasks(clock: MorningClock, hasShower: boolean): MorningTask[] {
      if (day !== clock.day) { day = clock.day; done.clear(); }
      if (!inMorning(clock.time) || clock.time < startTime) return [];
      return getWakeTasks(actor, hasShower).filter(task => !done.has(task));
    },
    observe(clip: string, clock: MorningClock) {
      if (!inMorning(clock.time)) return;
      if (day !== clock.day) { day = clock.day; done.clear(); }
      if (clip === SIMS4_HOUSEHOLD.eat[0]) done.add('breakfast');
      if (clip === SIMS4_HOUSEHOLD.flush[0]) done.add('toilet');
      if (clip === SIMS4_COMPUTER_STAND_STOP) done.add('computer');
      for (const task of ['shower', 'bath', 'teeth', 'shaveFace', 'cologne', 'dishes'] as const) {
        const clips = SIMS4_HOUSEHOLD[task];
        if (clip === clips[clips.length - 1]) done.add(task);
      }
    },
  };
}

export function isMorningChore(activity: string, hasShower: boolean) {
  return activity === (hasShower ? 'shower' : 'bath') || activity === 'fridge';
}
