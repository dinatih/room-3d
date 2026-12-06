import type { AgentInstruction } from '../ai/aiTypes';
import type { StudioSimId } from './simsProfiles';
import { simsName, type SimsWait } from './simsActivity';

export type SimsFurnitureTarget = { id: string; label: string; slotId?: string };

/** Preserve the order of requested chores while allowing unrelated furniture to be used. */
export function createSimsFurnitureQueue() {
  const waiting = new Map<StudioSimId, { resource: string; target?: SimsFurnitureTarget }>();
  const active = new Map<string, StudioSimId>();
  return {
    take(actor: StudioSimId, resource: string, buildRoute: () => AgentInstruction[], wait: boolean, target?: SimsFurnitureTarget) {
      if (wait) {
        if (waiting.get(actor)?.resource !== resource) waiting.delete(actor);
        waiting.set(actor, { resource, target });
      }
      const occupant = active.get(resource);
      const first = [...waiting].find(([, requested]) => requested.resource === resource)?.[0];
      if (occupant && occupant !== actor || first && first !== actor) return [];
      const route = buildRoute();
      if (route.length) {
        if (waiting.get(actor)?.resource === resource) waiting.delete(actor);
        active.set(resource, actor);
      }
      return route;
    },
    getWait(actor: StudioSimId): SimsWait | undefined {
      const request = waiting.get(actor);
      if (!request?.target) return;
      const occupant = active.get(request.resource);
      const first = [...waiting].find(([, entry]) => entry.resource === request.resource)?.[0];
      const detail = occupant && occupant !== actor ? ` · réservé par ${simsName(occupant)}`
        : first && first !== actor ? ` · ${simsName(first)} passe avant` : '';
      return { reason: `Attend la disponibilité du meuble · ${request.target.label}${detail}`, object: request.target };
    },
    release(actor: StudioSimId) {
      for (const [resource, occupant] of active) if (occupant === actor) active.delete(resource);
    },
    cancel(actor: StudioSimId) { waiting.delete(actor); },
  };
}
