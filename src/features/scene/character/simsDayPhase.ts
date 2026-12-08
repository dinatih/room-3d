import { lifeClock, lifeNightDay, simulationClock } from '../simulationTime';

export function simsDayPhase() {
  const clock = lifeClock(simulationClock.minutes);
  return { ...clock, night: lifeNightDay(clock) !== null, mealtime: [6, 7, 8, 12, 13, 19, 20].includes(clock.hour) };
}
