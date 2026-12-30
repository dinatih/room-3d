import { useEffect, useState } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { ReservationHandler } from './reservationHandler';
import { findCharacter } from '../../characterConfig';
import { simsName, type SimsActivities } from '../autonomy/activity';
import { KITCHEN_CLEARANCE_REASON } from '../routing/kitchenPassage';
import type { createSimsFurnitureQueue } from './furnitureQueue';
import type { SimId } from '../autonomy/simInfo';

export type SimsReservations = { queue: ReturnType<typeof createSimsFurnitureQueue>; activitiesStore: StoreApi<SimsActivities> };
const RESERVATION_REFRESH_MS = 500;

export function SimsFurnitureReservations({ actions, queue, activitiesStore }: SimsReservations & { actions: string[] }) {
  const activities = useStore(activitiesStore);
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => refresh(value => value + 1), RESERVATION_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  const targets = actions.map(action => action.split(':::'));
  const matches = (id: string, slotId?: string) =>
    targets.some(([, object, slot]) => object === id && (!slot || slot === slotId?.split(':')[0]));
  const rows = new Map<string, string>();
  const progress = (actor: string, id: string, slotId?: string) => {
    const activity = activities[actor as SimId];
    if (activity?.reason === KITCHEN_CLEARANCE_REASON) return activity.reason;
    if (activity?.object?.id !== id || !matches(id, activity.object.slotId ?? slotId)) return 'Réservé';
    if (activity.navigation) return activity.reason ?? 'En route';
    if (activity.status === 'walking') return 'En route';
    return activity.status === 'waiting' || activity.status === 'loading' ? 'Réservé' : 'En cours d’utilisation';
  };
  for (const { slot, characterId } of ReservationHandler.getReservations()) {
    const [id, ...parts] = slot.split(':');
    const slotId = parts.join(':');
    if (matches(id, slotId)) rows.set(characterId, progress(characterId, id, slotId));
  }
  for (const { actor, target, waiting } of queue.reservations()) {
    if (matches(target.id, target.slotId) && !rows.has(actor)) {
      rows.set(actor, waiting ? 'En attente' : progress(actor, target.id, target.slotId));
    }
  }
  return <section aria-label="Réservations du meuble" className="pie-menu-reservations small text-body px-2 py-1">
    <div className="fw-bold pie-menu-reservations__title">Réservations</div>
    {rows.size ? <ul className="list-unstyled mb-0">
      {[...rows].map(([actor, status]) => <li key={actor}>{findCharacter(actor)?.name ?? simsName(actor)} · {status}</li>)}
    </ul> : <div className="text-muted">Aucune réservation</div>}
  </section>;
}
