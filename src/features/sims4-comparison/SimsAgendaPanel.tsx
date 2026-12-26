import { useState } from 'react';
import { simulationClock, lifeClock } from '../scene/simulationTime';
import { canEditAppointment, simsAppointmentMinute, type SimsAppointment, type SimsAppointmentInput } from '../scene/sims4/autonomy/agenda';
import { SIMS_LABELS, type SimId } from '../scene/sims4/autonomy/simInfo';

const LABELS = { dinner: 'Dîner', visit: 'Visite' };
const STATUSES = { planned: 'Prévu', waiting: 'En attente', started: 'Lancé', missed: 'Manqué', cancelled: 'Annulé' };
const RESIDENTS = Object.entries(SIMS_LABELS);
const emptyForm = (): SimsAppointmentInput => ({
  kind: 'dinner', day: lifeClock(simulationClock.minutes).day, time: '19:00', host: 'dinatih', guest: 'simsa',
});

export function SimsAgendaPanel({ events, disabled, save, cancel }: {
  events: SimsAppointment[];
  disabled: boolean;
  save: (input: SimsAppointmentInput, id?: number) => string | undefined;
  cancel: (id: number) => void;
}) {
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<number>();
  const [error, setError] = useState<string>();
  const openEvent = events.find(event => event.id === editing && canEditAppointment(event));
  const reset = () => { setEditing(undefined); setForm(emptyForm()); setError(undefined); };

  return <details className="border-top border-secondary-subtle pt-2" onToggle={event => {
    if (event.currentTarget.open && editing === undefined) setForm(emptyForm());
  }}>
    <summary className="text-dark user-select-none">Agenda</summary>
    <form className="d-grid gap-2 mt-2" onSubmit={event => {
      event.preventDefault();
      if (editing !== undefined && !openEvent) { reset(); return; }
      const reason = save(form, editing);
      if (reason) setError(reason);
      else reset();
    }}>
      <fieldset className="row g-1" disabled={disabled}>
        <label className="col-4">Événement
          <select className="form-select form-select-sm" value={form.kind}
            onChange={event => setForm({ ...form, kind: event.target.value as SimsAppointmentInput['kind'] })}>
            <option value="dinner">Dîner</option><option value="visit">Visite</option>
          </select>
        </label>
        <label className="col-3">Jour
          <input required type="number" min="1" className="form-control form-control-sm" value={Number.isNaN(form.day) ? '' : form.day}
            onChange={event => setForm({ ...form, day: event.target.valueAsNumber })} />
        </label>
        <label className="col-5">Heure
          <input required type="time" className="form-control form-control-sm" value={form.time}
            onChange={event => setForm({ ...form, time: event.target.value })} />
        </label>
        {(['host', 'guest'] as const).map(role => <label key={role} className="col-6">{role === 'host' ? 'Hôte' : 'Invité'}
          <select className="form-select form-select-sm" value={form[role]}
            onChange={event => setForm({ ...form, [role]: event.target.value as SimId })}>
            {RESIDENTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>)}
      </fieldset>
      <div className="d-flex gap-1">
        <button type="submit" className="btn btn-sm btn-outline-secondary" disabled={disabled || (editing !== undefined && !openEvent)}>
          {editing === undefined ? 'Planifier' : 'Enregistrer la modification'}
        </button>
        {editing !== undefined && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={reset}>Fermer la modification</button>}
      </div>
      {error && <small role="alert" className="text-danger">{error}</small>}
    </form>
    <ul className="list-unstyled d-grid gap-1 mt-2 mb-0" aria-label="Rendez-vous">
      {[...events].sort((a, b) => simsAppointmentMinute(a) - simsAppointmentMinute(b)).map(event => (
        <li key={event.id} className="border border-secondary-subtle bg-white bg-opacity-25 rounded p-2">
          <div className="fw-semibold">{LABELS[event.kind]} · J{event.day} · {event.time}</div>
          <div>{SIMS_LABELS[event.host]} invite {SIMS_LABELS[event.guest]}</div>
          <div className="text-primary" role="status">{STATUSES[event.status]}{event.reason && ` · ${event.reason}`}</div>
          {canEditAppointment(event) && <div className="d-flex gap-1 mt-1">
            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={disabled} onClick={() => {
              const { kind, day, time, host, guest } = event;
              setEditing(event.id); setForm({ kind, day, time, host, guest }); setError(undefined);
            }}>Modifier</button>
            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={disabled} onClick={() => {
              cancel(event.id);
              if (editing === event.id) reset();
            }}>Annuler le rendez-vous</button>
          </div>}
        </li>
      ))}
    </ul>
  </details>;
}
