import { useState } from 'react';
import { lifeClock } from '../scene/simulationTime';
import { SIMS_DAY_MINUTES } from '../scene/sims4/autonomy/dayReport';
import type { DaySessions } from '../scene/sims4/autonomy/useDaySessions';
import { SimsDayComparison, SimsDayReport } from './SimsDayReport';

export function SimsSavedDays({ sessions, disabled }: { sessions: DaySessions; disabled: boolean }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [selection, setSelection] = useState('');
  const selected = sessions.saves.find(save => save.name === selection) ?? sessions.saves[sessions.saves.length - 1];
  const unavailable = disabled || sessions.busy;

  return <>
    <div className="d-flex flex-wrap gap-1">
      <button type="button" className="btn btn-sm btn-outline-secondary" disabled={unavailable}
        onClick={() => setNaming(value => !value)}>Enregistrer sous…</button>
      <button type="button" className="btn btn-sm btn-outline-secondary" disabled={unavailable} onClick={sessions.observe}>
        Observer 24 h à ×10
      </button>
    </div>
    {naming && <form className="d-flex flex-wrap align-items-end gap-1" onKeyDown={event => event.stopPropagation()} onSubmit={event => {
      event.preventDefault();
      if (sessions.save(name)) {
        setSelection(name.trim());
        setName('');
        setNaming(false);
      }
    }}>
      <label className="flex-grow-1">Nom de la sauvegarde
        <input className="form-control form-control-sm" value={name} onChange={event => setName(event.target.value)} required disabled={unavailable} />
      </label>
      <button className="btn btn-sm btn-outline-secondary" disabled={unavailable}>Enregistrer</button>
    </form>}
    <label>Sauvegarde du foyer
      <select className="form-select form-select-sm" value={selected?.name ?? ''} disabled={unavailable || !selected}
        onChange={event => setSelection(event.target.value)}>
        {!selected && <option value="">Aucune sauvegarde</option>}
        {sessions.saves.map(({ name, day }) => {
          const { day: number, time } = lifeClock(day.minutes);
          return <option key={name} value={name}>{name} · J{number} à {time}</option>;
        })}
      </select>
    </label>
    <div className="d-flex flex-wrap gap-1">
      <button type="button" className="btn btn-sm btn-outline-secondary" disabled={unavailable || !selected}
        onClick={() => selected && sessions.load(selected)}>Charger</button>
      <button type="button" className="btn btn-sm btn-outline-secondary" disabled={unavailable || !selected}
        onClick={() => selected && sessions.compare(selected)}>Comparer temps sec et pluie</button>
    </div>
    {sessions.busy && <div>
      <div role="status">{sessions.stage}</div>
      {(sessions.observing || sessions.stage.startsWith('Essai')) && <progress className="w-100"
        aria-label="Minutes simulées" value={sessions.progress} max={SIMS_DAY_MINUTES} />}
      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={sessions.cancel}
        disabled={sessions.stage === 'Chargement du foyer' || sessions.stage === 'Restauration de la session'}>
        {sessions.observing ? 'Arrêter le bilan' : 'Annuler'}
      </button>
    </div>}
    {sessions.message && <div role="status">{sessions.message}</div>}
    {sessions.error && <div className="text-danger" role="alert">{sessions.error}</div>}
    {sessions.report && <SimsDayReport report={sessions.report} />}
    {sessions.comparison && <SimsDayComparison {...sessions.comparison} />}
  </>;
}
