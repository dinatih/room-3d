import { useEffect, useRef, useState } from 'react';
import { simulationClock, useLaraLifeStore } from '../scene/ai/laraLifeStore';
import { LIFE_SPEEDS } from '../scene/ai/laraLife';
import { SIMS_LABELS } from '../scene/character/simsProfiles';
import type { SimsActivities } from '../scene/character/simsActivity';
import type { AppLogEntry } from '../ui/AppConsole';

const DAY_MINUTES = 24 * 60;
const FAST_SPEED = LIFE_SPEEDS[2];

export function SimsDayReport({ disabled, activities }: { disabled: boolean; activities: SimsActivities }) {
  const snapshot = useRef(activities);
  snapshot.current = activities;
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<{ minutes: number; meals: number; abandoned: number; waits: Record<string, number>; furniture: Record<string, number> }>();
  useEffect(() => {
    if (!running) return;
    if (disabled) { setRunning(false); return; }
    const previousSpeed = useLaraLifeStore.getState().speed;
    const start = simulationClock.minutes;
    const revision = simulationClock.restoreRevision;
    const seek = simulationClock.seekRevision;
    let last = start, meals = 0, abandoned = 0;
    const waits: Record<string, number> = {};
    const furniture: Record<string, number> = {};
    useLaraLifeStore.setState({ speed: FAST_SPEED });
    const onLog = (event: Event) => {
      const entry = (event as CustomEvent<AppLogEntry>).detail;
      if (entry.action === 'sims_shared_meal') meals++;
      if (entry.reason === 'Trajet abandonné après recalcul' && entry.actors.some(id => Object.prototype.hasOwnProperty.call(SIMS_LABELS, id))) abandoned++;
    };
    document.addEventListener('app-log', onLog);
    const timer = window.setInterval(() => {
      const now = simulationClock.minutes;
      if (simulationClock.restoreRevision !== revision || simulationClock.seekRevision !== seek
        || useLaraLifeStore.getState().speed !== FAST_SPEED) { setRunning(false); return; }
      const elapsed = Math.min(now, start + DAY_MINUTES) - last;
      const occupied = new Set<string>();
      for (const [id, activity] of Object.entries(snapshot.current)) {
        if (activity.status !== 'waiting' && activity.status !== 'blocked') continue;
        waits[id] = (waits[id] ?? 0) + elapsed;
        if (activity.object && activity.reason?.startsWith('Attend la disponibilité du meuble')) occupied.add(activity.object.label ?? activity.object.id);
      }
      for (const label of occupied) furniture[label] = (furniture[label] ?? 0) + elapsed;
      last = now;
      setReport({ minutes: Math.min(now - start, DAY_MINUTES), meals, abandoned, waits: { ...waits }, furniture: { ...furniture } });
      if (now - start >= DAY_MINUTES) setRunning(false);
    }, 250);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('app-log', onLog);
      if (useLaraLifeStore.getState().speed === FAST_SPEED) useLaraLifeStore.setState({ speed: previousSpeed });
    };
  }, [running, disabled]);

  return <>
    <button type="button" className="btn btn-sm btn-outline-light" disabled={disabled}
      onClick={() => { if (!running) setReport(undefined); setRunning(!running); }}>
      {running ? 'Arrêter le bilan' : 'Observer 24 h à ×10'}
    </button>
    {report && <div className="small" aria-label="Bilan de simulation">
      <div>{Math.floor(report.minutes)} / {DAY_MINUTES} min simulées · {report.meals} repas partagés · {report.abandoned} trajets abandonnés</div>
      {Object.entries(SIMS_LABELS).map(([id, label]) => <div key={id}>{label} · {Math.round(report.waits[id] ?? 0)} min d’attente</div>)}
      {Object.entries(report.furniture).sort((a, b) => b[1] - a[1]).map(([label, minutes]) =>
        <div key={label}>{label} · {Math.round(minutes)} min de saturation</div>)}
    </div>}
  </>;
}
