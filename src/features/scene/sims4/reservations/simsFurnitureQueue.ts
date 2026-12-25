import type { AgentInstruction } from '../objects/aiTypes';
import type { StudioSimId } from '../autonomy/simsProfiles';
import { simsName, type SimsWait } from '../autonomy/simsActivity';

export type SimsFurnitureTarget = { id: string; label: string; slotId?: string };
export const SIMS_KITCHEN_RESOURCE = 'kallax-cuisine';

/** Preserve the order of requested chores while allowing unrelated furniture to be used. */
export function createSimsFurnitureQueue() {
  const waiting = new Map<StudioSimId, { resource: string; target?: SimsFurnitureTarget }>();
  const active = new Map<string, { actor: StudioSimId; target?: SimsFurnitureTarget }>();
  return {
    take(actor: StudioSimId, resource: string, buildRoute: () => AgentInstruction[], wait: boolean, target?: SimsFurnitureTarget) {
      if (wait) {
        if (waiting.get(actor)?.resource !== resource) waiting.delete(actor);
        waiting.set(actor, { resource, target });
      }
      const occupant = active.get(resource)?.actor;
      const first = [...waiting].find(([, requested]) => requested.resource === resource)?.[0];
      if (occupant && occupant !== actor || first && first !== actor) return [];
      const route = buildRoute();
      if (route.length) {
        if (waiting.get(actor)?.resource === resource) waiting.delete(actor);
        active.set(resource, { actor, target });
      }
      return route;
    },
    getWait(actor: StudioSimId): SimsWait | undefined {
      const request = waiting.get(actor);
      if (!request?.target) return;
      const occupant = active.get(request.resource)?.actor;
      const first = [...waiting].find(([, entry]) => entry.resource === request.resource)?.[0];
      const detail = occupant && occupant !== actor ? ` · réservé par ${simsName(occupant)}`
        : first && first !== actor ? ` · ${simsName(first)} passe avant` : '';
      return { reason: `Attend la disponibilité du meuble · ${request.target.label}${detail}`, object: request.target };
    },
    shouldClearKitchen(actor: StudioSimId) {
      const owner = active.get(SIMS_KITCHEN_RESOURCE)?.actor;
      const first = [...waiting].find(([, entry]) => entry.resource === SIMS_KITCHEN_RESOURCE)?.[0];
      if (owner === actor) return Boolean(first && first !== actor);
      return waiting.get(actor)?.resource === SIMS_KITCHEN_RESOURCE && Boolean(owner || (first && first !== actor));
    },
    release(actor: StudioSimId) {
      for (const [resource, occupant] of active) if (occupant.actor === actor) active.delete(resource);
    },
    cancel(actor: StudioSimId) { waiting.delete(actor); },
    isBusy(resource: string, actor: StudioSimId) {
      const occupant = active.get(resource)?.actor;
      const first = [...waiting].find(([, entry]) => entry.resource === resource)?.[0];
      return Boolean((occupant && occupant !== actor) || (first && first !== actor));
    },
    reservations() {
      return [...active.values()].flatMap(({ actor, target }) => target ? [{ actor, target, waiting: false }] : [])
        .concat([...waiting].flatMap(([actor, { target }]) => target ? [{ actor, target, waiting: true }] : []));
    },
  };
}
