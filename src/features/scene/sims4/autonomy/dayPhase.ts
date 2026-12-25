import { lifeClock, lifeNightDay, simulationClock } from '../../simulationTime';

export function simsDayPhase() {
  const clock = lifeClock(simulationClock.minutes);
  const nightDay = lifeNightDay(clock);
  return { ...clock, nightDay, night: nightDay !== null, mealtime: [6, 7, 8, 12, 13, 19, 20].includes(clock.hour) };
}
