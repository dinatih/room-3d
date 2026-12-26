import { useEffect, useState } from 'react';
import {
  COMBAT_PRESETS,
  generateCombatScenario,
  type CombatPhase,
  type CombatScenario,
} from '../scene/animations/combatScenarios';
import type { Sims4MultiActorLoop } from './sims4MultiActors';

const PHASE_LABELS: Record<CombatPhase | 'recovery', string> = {
  standoff: 'Face-à-face',
  sparring: 'Sparring',
  exchange: 'Échange',
  throw: 'Projection',
  recovery: 'Relevé',
  ko: 'KO',
};

const PHASE_BADGE: Record<CombatPhase | 'recovery', string> = {
  standoff: 'bg-secondary',
  sparring: 'bg-info text-dark',
  exchange: 'bg-warning text-dark',
  throw: 'bg-primary',
  recovery: 'bg-success',
  ko: 'bg-danger',
};

export function Sims4CombatSimulator({
  loops,
  onSelectLoop,
}: {
  loops: readonly Sims4MultiActorLoop[];
  onSelectLoop: (loop: Sims4MultiActorLoop) => void;
}) {
  const [scenario, setScenario] = useState<CombatScenario>(COMBAT_PRESETS[0]);
  const [stepIndex, setStepIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  const step = scenario.steps[stepIndex];
  const prevHp: [number, number] = stepIndex > 0 ? scenario.steps[stepIndex - 1].hpAfter : [100, 100];
  const hp = step ? step.hpAfter : prevHp;

  const findLoopForMultiActor = (multiActorId?: string) => {
    if (!multiActorId) return undefined;
    const sceneId = `multiActor-${multiActorId}`;
    return loops.find(loop => loop.scene?.id === sceneId);
  };

  const selectStep = (target: CombatScenario, index: number) => {
    const clamped = Math.max(0, Math.min(index, target.steps.length - 1));
    setStepIndex(clamped);
    const loop = findLoopForMultiActor(target.steps[clamped]?.multiActorId);
    if (loop) onSelectLoop(loop);
  };

  useEffect(() => {
    if (!playing || !step) return;
    const timer = window.setTimeout(() => {
      if (stepIndex < scenario.steps.length - 1) {
        selectStep(scenario, stepIndex + 1);
      } else {
        setPlaying(false);
      }
    }, Math.max(800, Math.round(step.duration * 1000)));
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, stepIndex, scenario]);

  const startScenario = (next: CombatScenario, autoPlay: boolean) => {
    setScenario(next);
    setPlaying(autoPlay);
    selectStep(next, 0);
  };

  const handlePresetChange = (id: string) => {
    const preset = COMBAT_PRESETS.find(item => item.id === id);
    if (preset) startScenario(preset, false);
  };

  const handleGenerate = () => {
    startScenario(generateCombatScenario(), true);
  };

  const winnerLabel = scenario.winner === 'draw'
    ? 'Égalité'
    : `Vainqueur : ${scenario.winner === 0 ? 'Combattant A' : 'Combattant B'}`;

  return (
    <details className="border rounded p-2 d-flex flex-column gap-2" open>
      <summary className="fw-semibold small user-select-none">
        Simulateur de combat semi-scénarisé (Miley)
      </summary>
      <div className="d-flex flex-column gap-2 mt-2">
        <div className="d-flex gap-1 align-items-center">
          <select
            className="form-select form-select-sm"
            aria-label="Scénario de combat"
            value={COMBAT_PRESETS.some(item => item.id === scenario.id) ? scenario.id : ''}
            onChange={event => handlePresetChange(event.target.value)}
          >
            {!COMBAT_PRESETS.some(item => item.id === scenario.id) && (
              <option value="">{scenario.label}</option>
            )}
            {COMBAT_PRESETS.map(preset => (
              <option key={preset.id} value={preset.id}>
                {preset.label} ({Math.round(preset.totalDuration)}s)
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-sm btn-outline-danger text-nowrap" onClick={handleGenerate}>
            Générer
          </button>
        </div>

        <div className="small text-muted">{scenario.description}</div>

        <div className="row g-2 small">
          <div className="col-6">
            <div className="d-flex justify-content-between">
              <span>Combattant A</span>
              <span>{hp[0]} PV</span>
            </div>
            <div className="progress" role="progressbar" aria-valuenow={hp[0]} aria-valuemin={0} aria-valuemax={100}>
              <div className="progress-bar bg-primary" style={{ width: `${hp[0]}%` }} />
            </div>
          </div>
          <div className="col-6">
            <div className="d-flex justify-content-between">
              <span>Combattant B</span>
              <span>{hp[1]} PV</span>
            </div>
            <div className="progress" role="progressbar" aria-valuenow={hp[1]} aria-valuemin={0} aria-valuemax={100}>
              <div className="progress-bar bg-danger" style={{ width: `${hp[1]}%` }} />
            </div>
          </div>
        </div>

        <div className="d-flex flex-wrap gap-1 align-items-center">
          <button
            type="button"
            className={`btn btn-sm ${playing ? 'btn-warning' : 'btn-primary'}`}
            onClick={() => {
              if (!playing && stepIndex === 0) selectStep(scenario, 0);
              setPlaying(current => !current);
            }}
          >
            {playing ? 'Pause' : 'Lecture'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={stepIndex <= 0}
            onClick={() => {
              setPlaying(false);
              selectStep(scenario, stepIndex - 1);
            }}
          >
            Préc.
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={stepIndex >= scenario.steps.length - 1}
            onClick={() => {
              setPlaying(false);
              selectStep(scenario, stepIndex + 1);
            }}
          >
            Suiv.
          </button>
          <span className="small text-muted ms-auto">
            {stepIndex + 1}/{scenario.steps.length} · {winnerLabel}
          </span>
        </div>

        <div className="list-group list-group-flush border rounded overflow-auto" style={{ maxHeight: '180px' }}>
          {scenario.steps.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              className={`list-group-item list-group-item-action py-1 px-2 d-flex align-items-center gap-2 small ${idx === stepIndex ? 'active' : ''}`}
              onClick={() => {
                setPlaying(false);
                selectStep(scenario, idx);
              }}
            >
              <span className={`badge ${PHASE_BADGE[item.phase]}`}>{PHASE_LABELS[item.phase]}</span>
              <span className="text-truncate">{item.label}</span>
              <span className="ms-auto text-nowrap opacity-75">
                {item.swapRoles ? '⇄ ' : ''}{item.duration.toFixed(1)}s
              </span>
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}
