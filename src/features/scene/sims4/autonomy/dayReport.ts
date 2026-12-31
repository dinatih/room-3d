import type { AppLogEntry } from '@/appLog';
import { LIFE_SPEEDS } from '../../simulationTime';
import type { SimsActivities } from './activity';
import { SIMS_LABELS } from './simInfo';

export const SIMS_DAY_MINUTES = 24 * 60;
export const SIMS_REPORT_SPEED = LIFE_SPEEDS[2];

export type SimsDayReportData = {
  minutes: number;
  meals: number;
  abandoned: number;
  waits: Record<string, number>;
  furniture: Record<string, number>;
  cleanings: Record<string, number>;
};

export function collectSimsDayReport(start: number, seek: number) {
  const end = start + SIMS_DAY_MINUTES;
  const report: SimsDayReportData = { minutes: 0, meals: 0, abandoned: 0, waits: {}, furniture: {}, cleanings: {} };
  return {
    end, seek,
    log(entry: AppLogEntry) {
      if (entry.category === 'life' && entry.action === 'shared_meal') report.meals++;
      if (entry.category === 'life' && entry.action === 'sims_chore_cleaned') {
        for (const actor of entry.actors) {
          report.cleanings[actor] = (report.cleanings[actor] ?? 0) + 1;
        }
      }
      if (entry.reason === 'Trajet abandonné après recalcul'
        && entry.actors.some(id => Object.prototype.hasOwnProperty.call(SIMS_LABELS, id))) report.abandoned++;
    },
    sample(now: number, activities: SimsActivities) {
      const elapsed = Math.min(now, end) - start - report.minutes;
      const occupied = new Set<string>();
      for (const [id, activity] of Object.entries(activities)) {
        if (activity.status !== 'waiting' && activity.status !== 'blocked') continue;
        report.waits[id] = (report.waits[id] ?? 0) + elapsed;
        if (activity.object && activity.reason?.startsWith('Attend la disponibilité du meuble')) {
          occupied.add(activity.object.label ?? activity.object.id);
        }
      }
      for (const label of occupied) report.furniture[label] = (report.furniture[label] ?? 0) + elapsed;
      report.minutes += elapsed;
      return { ...report, waits: { ...report.waits }, furniture: { ...report.furniture }, cleanings: { ...report.cleanings } };
    },
  };
}
