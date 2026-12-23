import type { StudioSimId } from './simsProfiles';
import { SIMS4_HOUSEHOLD, SIMS4_SHAVE_ROUTINES } from '../../sims4-comparison/sims4HouseholdAnimations';
import { DINATIH_WAKE_TIME } from './simsRoutines';

// Each resident has a different start time on the household's simulated clock.
const STARTS: Record<StudioSimId, string> = {
  simsa: '08:00',
  dinatih: DINATIH_WAKE_TIME,
  'marissa-sim': '09:40',
  'rosanna-sim': '09:50',
  'delphina-sim': '10:00',
  'cha-sim': '10:05',
  'sabira-sim': '10:10',
  'sara-sim': '10:15',
  'helena-sim': '10:20',
  'lucia-sim': '08:40',
  'inyeong-sim': '10:25',
};
const MORNING_BEGIN = '06:00';
const MORNING_END = '10:30';
type MorningClock = { day: number; time: string };
export type MorningTask = 'shower' | 'bath' | 'shaveFace' | 'cologne' | 'breakfast';
export type SimsMorningProgress = { day: number; done: MorningTask[] };
const inMorning = (time: string) => time >= MORNING_BEGIN && time < MORNING_END;

export function createSimsMorning(actor: StudioSimId, saved?: SimsMorningProgress) {
  let day = saved?.day ?? 0;
  const done = new Set<MorningTask>(saved?.done);
  return {
    snapshot: () => ({ day, done: [...done] }),
    applies(clock: MorningClock) { return inMorning(clock.time); },
    tasks(clock: MorningClock, hasShower: boolean): MorningTask[] {
      if (day !== clock.day) { day = clock.day; done.clear(); }
      if (!inMorning(clock.time) || clock.time < STARTS[actor]) return [];
      const tasks: MorningTask[] = actor === 'dinatih'
        ? [hasShower ? 'shower' : 'bath', 'shaveFace', 'cologne', 'breakfast']
        : [hasShower ? 'shower' : 'bath', 'breakfast'];
      return tasks.filter(task => !done.has(task));
    },
    observe(clip: string, clock: MorningClock) {
      if (!inMorning(clock.time)) return;
      if (day !== clock.day) { day = clock.day; done.clear(); }
      if (clip === SIMS4_HOUSEHOLD.eat[0]) done.add('breakfast');
      if (clip === SIMS4_HOUSEHOLD.cologne[0]) done.add('cologne');
      if (clip === SIMS4_SHAVE_ROUTINES.faceMirror[SIMS4_SHAVE_ROUTINES.faceMirror.length - 1]) done.add('shaveFace');
      for (const task of ['shower', 'bath'] as const) {
        const clips = SIMS4_HOUSEHOLD[task];
        if (clip === clips[clips.length - 1]) done.add(task);
      }
    },
  };
}

export function isMorningChore(activity: string, hasShower: boolean) {
  return activity === (hasShower ? 'shower' : 'bath') || activity === 'fridge';
}
