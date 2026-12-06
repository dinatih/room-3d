import type { AgentInstruction } from '../ai/aiTypes';
import type { StudioSimId } from './simsProfiles';

/** Preserve the order of requested chores while allowing unrelated furniture to be used. */
export function createSimsFurnitureQueue() {
  const waiting = new Map<StudioSimId, string>();
  const active = new Map<string, StudioSimId>();
  return {
    take(actor: StudioSimId, resource: string, buildRoute: () => AgentInstruction[], wait: boolean) {
      if (wait && waiting.get(actor) !== resource) {
        waiting.delete(actor);
        waiting.set(actor, resource);
      }
      const occupant = active.get(resource);
      const first = [...waiting].find(([, requested]) => requested === resource)?.[0];
      if (occupant && occupant !== actor || first && first !== actor) return [];
      const route = buildRoute();
      if (route.length) {
        if (waiting.get(actor) === resource) waiting.delete(actor);
        active.set(resource, actor);
      }
      return route;
    },
    release(actor: StudioSimId) {
      for (const [resource, occupant] of active) if (occupant === actor) active.delete(resource);
    },
    cancel(actor: StudioSimId) { waiting.delete(actor); },
  };
}
