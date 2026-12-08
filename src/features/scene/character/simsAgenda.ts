import type { StudioSimId } from './simsProfiles';

const STORAGE_KEY = 'studio-sims-agenda';
const START_HOUR = 8;
const MINUTES_PER_DAY = 24 * 60;
const RETRY_MINUTES = 60;

export type SimsAppointmentInput = { kind: 'dinner' | 'visit'; day: number; time: string; host: StudioSimId; guest: StudioSimId };
export type SimsAppointment = SimsAppointmentInput & {
  id: number;
  status: 'planned' | 'waiting' | 'started' | 'missed' | 'cancelled';
  reason?: string;
};
export const canEditAppointment = ({ status }: SimsAppointment) => status === 'planned' || status === 'waiting';

export function simsAppointmentMinute({ day, time }: SimsAppointmentInput) {
  const [hour, minute] = time.split(':').map(Number);
  return (day - 1) * MINUTES_PER_DAY + (hour - START_HOUR) * 60 + minute;
}

export function createSimsAgenda(storage: Storage, onChange: (events: SimsAppointment[]) => void) {
  let events: SimsAppointment[] = [];
  try { events = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]'); }
  catch (error) { console.warn('Agenda Sims illisible', error); }
  let serial = Math.max(0, ...events.map(event => event.id));
  let temporary = false;
  const persist = (next: SimsAppointment[]) => {
    if (!temporary) storage.setItem(STORAGE_KEY, JSON.stringify(next));
    events = next;
    onChange(events);
  };
  const change = (id: number, patch: Partial<SimsAppointment>) => persist(events.map(event => event.id === id ? { ...event, ...patch } : event));
  return {
    persist: () => { if (!temporary) storage.setItem(STORAGE_KEY, JSON.stringify(events)); },
    setTemporary(value: boolean) { temporary = value; },
    restore(snapshot: SimsAppointment[]) {
      serial = Math.max(0, ...snapshot.map(event => event.id));
      persist(snapshot);
    },
    get events() { return events; },
    get: (id: number) => events.find(event => event.id === id),
    save(input: SimsAppointmentInput, now: number, id?: number) {
      if (!Number.isSafeInteger(input.day) || input.day < 1 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)
        || simsAppointmentMinute(input) < Math.floor(now)) return 'Choisir un jour et une heure à venir';
      if (input.host === input.guest) return 'Choisir deux Sims différents';
      if (id === undefined) persist([...events, { ...input, id: ++serial, status: 'planned' }]);
      else if (events.some(event => event.id === id && canEditAppointment(event))) change(id, { ...input, status: 'planned', reason: undefined });
    },
    cancel(id: number) {
      if (events.some(event => event.id === id && canEditAppointment(event))) change(id, { status: 'cancelled', reason: undefined });
    },
    start(id: number) {
      if (events.some(event => event.id === id && canEditAppointment(event))) change(id, { status: 'started', reason: undefined });
    },
    tick(now: number, dispatch: (event: SimsAppointment) => string | undefined, skippedFrom?: number) {
      for (const event of events.filter(canEditAppointment).sort((a, b) => simsAppointmentMinute(a) - simsAppointmentMinute(b) || a.id - b.id)) {
        const due = simsAppointmentMinute(event);
        if (now < due) continue;
        if (skippedFrom !== undefined && due >= skippedFrom && due < now) {
          change(event.id, { status: 'missed', reason: 'Heure dépassée par un saut d’horloge' });
        } else if (now >= due + RETRY_MINUTES) {
          change(event.id, { status: 'missed', reason: event.reason });
        } else {
          const reason = dispatch(event) ?? 'Attend que l’hôte termine son étape';
          if (reason !== event.reason || event.status !== 'waiting') change(event.id, { status: 'waiting', reason });
        }
      }
    },
  };
}

export type SimsAgenda = ReturnType<typeof createSimsAgenda>;
