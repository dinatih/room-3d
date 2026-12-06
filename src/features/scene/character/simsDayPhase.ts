import { lifeClock, lifeNightDay, routineActivities } from '../ai/laraLife';
import { simulationClock } from '../ai/laraLifeStore';

export function simsDayPhase() {
  const clock = lifeClock(simulationClock.minutes);
  return { ...clock, night: lifeNightDay(clock) !== null, mealtime: routineActivities(clock.hour).includes('meal') };
}
