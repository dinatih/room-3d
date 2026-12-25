import { useCallback, useEffect, useRef, useState } from 'react';
import { restoreSimulationClock, simulationClock, useSimulationTime } from '../simulationTime';
import { cameraState } from '../cameraState';
import { resetAppIdle } from '../idleState';
import { setSimsTrialWeather } from '../Weather';
import type { AppLogEntry } from '../../ui/AppConsole';
import { collectSimsDayReport, SIMS_REPORT_SPEED, type SimsDayReportData } from '../sims4/autonomy/simsDayReport';
import { captureSimsDay, readSimsNamedSaves, restoreSimsDay, storeSimsNamedSaves,
  type SimsDayServices, type SimsNamedSave, type SimsSavedDay } from '../sims4/autonomy/simsNamedSaves';

type Speed = ReturnType<typeof useSimulationTime.getState>['speed'];
type Run = ReturnType<typeof collectSimsDayReport>;
type Job =
  | { kind: 'save'; name: string }
  | { kind: 'load'; save: SimsNamedSave }
  | { kind: 'observe'; speed: Speed; run: Run }
  | { kind: 'compare'; save: SimsNamedSave; speed: Speed; live?: SimsSavedDay; dry?: SimsDayReportData; run?: Run };
type Swap = { day: SimsSavedDay; weather?: 'dry' | 'rain'; ready: () => void };
type Comparison = { name: string; dry: SimsDayReportData; rain: SimsDayReportData };

const storage = () => window.localStorage;
const clockSpeed = () => useSimulationTime.getState().speed;
const setSpeed = (speed: Speed) => useSimulationTime.setState({ speed });
const startRun = () => collectSimsDayReport(simulationClock.minutes, simulationClock.seekRevision);
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export function useSimsDaySessions(services: SimsDayServices, unfreeze: () => void) {
  const { checkpoint, household, agenda } = services;
  const job = useRef<Job | undefined>(undefined);
  const currentJob = useCallback(() => job.current?.kind, []);
  const swap = useRef<Swap | undefined>(undefined);
  const mounting = useRef(false);
  const refreshAt = useRef(0);
  const [mounted, setMounted] = useState(true);
  const [stage, setStage] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [report, setReport] = useState<SimsDayReportData>();
  const [comparison, setComparison] = useState<Comparison>();
  const [stored, setStored] = useState(() => {
    try { return { saves: readSimsNamedSaves(storage()), error: '' }; }
    catch (error) { return { saves: [], error: errorMessage(error) }; }
  });

  useEffect(() => {
    const onLog = (event: Event) => {
      const current = job.current;
      if (current?.kind === 'observe' || current?.kind === 'compare') current.run?.log((event as CustomEvent<AppLogEntry>).detail);
    };
    document.addEventListener('app-log', onLog);
    return () => document.removeEventListener('app-log', onLog);
  }, []);

  const setTemporary = (value: boolean) => {
    checkpoint.setTemporary(value);
    household.setTemporary(value);
    agenda.setTemporary(value);
  };
  const finish = (text = '') => {
    job.current = undefined;
    checkpoint.resumeActors();
    setStage('');
    setMessage(text);
  };
  const fail = (error: unknown) => {
    finish();
    setError(errorMessage(error));
  };
  const begin = (next: Job, label: string) => {
    if (job.current || checkpoint.reviewing || !checkpoint.allReady) return false;
    job.current = next;
    setError('');
    setMessage('');
    setStage(label);
    setProgress(0);
    resetAppIdle();
    cameraState.invalidate?.();
    if (next.kind === 'observe') {
      setReport(undefined);
      setSpeed(SIMS_REPORT_SPEED);
    } else {
      checkpoint.beginStabilizing();
      unfreeze();
    }
    return true;
  };
  const replace = (next: Swap) => {
    swap.current = next;
    mounting.current = false;
    setTemporary(true);
    setMounted(false);
    cameraState.invalidate?.();
  };
  const restoreLive = (current: Extract<Job, { kind: 'compare' }>, text: string, result?: SimsDayReportData) => {
    current.run = undefined;
    setStage('Restauration de la session');
    replace({ day: current.live!, ready: () => {
      setSpeed(current.speed);
      if (result && current.dry) setComparison({ name: current.save.name, dry: current.dry, rain: result });
      finish(text);
    } });
  };
  const cancel = () => {
    const current = job.current;
    if (!current) return;
    if (current.kind === 'observe') {
      setSpeed(current.speed);
      finish();
    } else if (current.kind === 'compare' && current.live) {
      restoreLive(current, 'Comparaison annulée · session restaurée');
    } else if (!swap.current) {
      finish(current.kind === 'compare' ? 'Comparaison annulée' : 'Opération annulée');
    }
  };

  const startTrial = (current: Extract<Job, { kind: 'compare' }>, weather: 'dry' | 'rain') => {
    current.run = undefined;
    simulationClock.simsTrial = true;
    setProgress(0);
    setStage(weather === 'dry' ? 'Essai 1/2 · Temps sec' : 'Essai 2/2 · Pluie');
    replace({ day: current.save.day, weather, ready: () => {
      current.run = startRun();
      setSpeed(SIMS_REPORT_SPEED);
    } });
  };

  const frame = (): false | number | void => {
    const current = job.current;
    if (!current) return;
    resetAppIdle();
    cameraState.invalidate?.();
    const pending = swap.current;
    if (pending) {
      if (!mounting.current) {
        if (mounted || !checkpoint.detached) return false;
        restoreSimsDay(services, pending.day);
        restoreSimulationClock(pending.day.minutes);
        setSimsTrialWeather(pending.weather);
        checkpoint.resumeActors();
        mounting.current = true;
        setMounted(true);
        cameraState.invalidate?.();
        return false;
      }
      if (!checkpoint.allReady) return false;
      swap.current = undefined;
      mounting.current = false;
      simulationClock.simsTrial = Boolean(pending.weather);
      setTemporary(Boolean(pending.weather));
      checkpoint.completeRestore();
      pending.ready();
      return false;
    }
    if (current.kind === 'observe' || current.kind === 'compare' && current.run) {
      const run = current.run!;
      if (run.seek !== simulationClock.seekRevision || clockSpeed() !== SIMS_REPORT_SPEED) {
        if (current.kind === 'observe') finish('Bilan interrompu par un changement d’horloge');
        else restoreLive(current, 'Comparaison interrompue par un changement d’horloge · session restaurée');
        return false;
      }
      const result = run.sample(simulationClock.minutes, services.activities());
      const now = performance.now();
      if (now >= refreshAt.current || simulationClock.minutes >= run.end) {
        refreshAt.current = now + 250;
        setProgress(result.minutes);
        if (current.kind === 'observe') setReport(result);
      }
      if (simulationClock.minutes < run.end) return run.end;
      if (current.kind === 'observe') {
        setSpeed(current.speed);
        finish();
      } else if (!current.dry) {
        current.dry = result;
        startTrial(current, 'rain');
      } else restoreLive(current, 'Comparaison terminée · session restaurée', result);
      return false;
    }
    const actors = checkpoint.stableActors();
    if (!actors) return;
    try {
      if (current.kind === 'load') {
        setStage('Chargement du foyer');
        replace({ day: current.save.day, ready: () => {
          try { household.persist(); agenda.persist(); }
          catch (error) { fail(error); return; }
          finish(`Foyer « ${current.save.name} » chargé`);
        } });
      } else {
        const day = captureSimsDay(services, simulationClock.minutes, actors);
        if (current.kind === 'save') {
          const existing = readSimsNamedSaves(storage());
          if (existing.some(save => save.name === current.name)) throw new Error('Ce nom est déjà utilisé.');
          const saves = [...existing, { name: current.name, day }];
          storeSimsNamedSaves(storage(), saves);
          setStored({ saves, error: '' });
          finish(`Foyer « ${current.name} » enregistré`);
        } else {
          current.live = day;
          current.speed = clockSpeed();
          startTrial(current, 'dry');
        }
      }
    } catch (error) { fail(error); }
    return false;
  };

  return {
    mounted, stage, message, error: error || stored.error, progress, report, comparison,
    saves: stored.saves, busy: Boolean(stage), observing: job.current?.kind === 'observe',
    currentJob,
    frame, cancel,
    observe: () => begin({ kind: 'observe', speed: clockSpeed(), run: startRun() }, 'Observation à ×10'),
    save(name: string) {
      const trimmed = name.trim();
      if (!trimmed) { setError('Saisir un nom pour la sauvegarde.'); return false; }
      if (stored.error) return false;
      if (stored.saves.some(save => save.name === trimmed)) { setError('Ce nom est déjà utilisé.'); return false; }
      return begin({ kind: 'save', name: trimmed }, 'Les Sims terminent leur étape');
    },
    load: (save: SimsNamedSave) => begin({ kind: 'load', save }, 'Les Sims terminent leur étape'),
    compare(save: SimsNamedSave) {
      if (begin({ kind: 'compare', save, speed: clockSpeed() }, 'Les Sims terminent leur étape')) setComparison(undefined);
    },
  };
}

export type SimsDaySessions = ReturnType<typeof useSimsDaySessions>;
