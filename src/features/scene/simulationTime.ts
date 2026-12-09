import { create } from 'zustand';

export const LIFE_SPEEDS = [1, 3, 10] as const;
export const LIFE_MINUTES_PER_SECOND = 2;
export const SLEEP_BLOCK_MINUTES = 2 * 60;
const MINUTES_PER_DAY = 24 * 60;
const START_MINUTE = 8 * 60;
const WAKE_HOUR = 6;
const BEDTIME_HOUR = 22;

export const simulationClock = { minutes: 0, restoreRevision: 0, seekRevision: 0, simsTrial: false };
export const useSimulationTime = create<{ speed: typeof LIFE_SPEEDS[number]; minute: number }>(() => ({ speed: 1, minute: 0 }));

export function lifeClock(simulatedMinutes: number) {
  const minutes = Math.floor(START_MINUTE + simulatedMinutes);
  const hour = Math.floor(minutes / 60) % 24;
  const period = hour < WAKE_HOUR ? 'Nuit' : hour < 10 ? 'Matin' : hour < 18 ? 'Journée' : 'Soirée';
  return { day: Math.floor(minutes / MINUTES_PER_DAY) + 1, hour,
    time: `${String(hour).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`, period };
}

export function lifeNightDay({ day, hour }: ReturnType<typeof lifeClock>) {
  return hour < WAKE_HOUR ? day - 1 : hour >= BEDTIME_HOUR ? day : null;
}

export function lifeWakeDay({ day, hour }: ReturnType<typeof lifeClock>) {
  return hour < WAKE_HOUR ? day - 1 : day;
}

/** Return sleep length in 2-hour virtual blocks (at least 2 h), targeting wake-up at night. */
export function sleepDurationMinutes(simulatedMinutes: number) {
  const clock = lifeClock(simulatedMinutes);
  if (lifeNightDay(clock) === null) return SLEEP_BLOCK_MINUTES;
  const minuteOfDay = Math.floor(START_MINUTE + simulatedMinutes) % MINUTES_PER_DAY;
  const minutesUntilWake = (WAKE_HOUR * 60 - minuteOfDay + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return Math.max(1, Math.round(minutesUntilWake / SLEEP_BLOCK_MINUTES)) * SLEEP_BLOCK_MINUTES;
}

export function simulationSeconds(seconds: number) {
  return seconds * useSimulationTime.getState().speed;
}

export function sleepRestRecovery(seconds: number) {
  return simulationSeconds(seconds) * LIFE_MINUTES_PER_SECOND / SLEEP_BLOCK_MINUTES;
}

/** Called once per scene frame before character and environment simulation. */
export function advanceSimulationClock(seconds: number, limit = Infinity) {
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Invalid simulation duration');
  if (seconds) updateSimulationClock(Math.min(limit, simulationClock.minutes + simulationSeconds(seconds) * LIFE_MINUTES_PER_SECOND));
}

export function advanceToTime(minute: number) {
  if (!Number.isInteger(minute) || minute < 0 || minute > MINUTES_PER_DAY) throw new Error('Invalid target time');
  const current = (START_MINUTE + simulationClock.minutes) % MINUTES_PER_DAY;
  if (minute === Math.floor(current)) return;
  simulationClock.seekRevision++;
  updateSimulationClock(simulationClock.minutes + (minute - current + MINUTES_PER_DAY) % MINUTES_PER_DAY);
}

export function restoreSimulationClock(minutes: number) {
  if (!Number.isFinite(minutes) || minutes < 0) throw new Error('Invalid simulation time');
  simulationClock.restoreRevision++;
  updateSimulationClock(minutes);
}

function updateSimulationClock(minutes: number) {
  simulationClock.minutes = minutes;
  const minute = Math.floor(minutes);
  if (minute !== useSimulationTime.getState().minute) useSimulationTime.setState({ minute });
}
