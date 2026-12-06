import { SIMS_LABELS, type StudioSimId } from './simsProfiles';

export function createSimsMealPortions(onChange: (available: number) => void) {
  let available = 0;
  const held = new Set<StudioSimId>();
  const update = (delta: number) => {
    available += delta;
    onChange(available);
  };
  return {
    cookBatch() { update(Object.keys(SIMS_LABELS).length - 1); },
    reserve(actor: StudioSimId) {
      if (held.has(actor)) return true;
      if (!available) return false;
      held.add(actor);
      update(-1);
      return true;
    },
    release(actor: StudioSimId, eaten = false) {
      if (held.delete(actor) && !eaten) update(1);
    },
    reset() {
      held.clear();
      update(-available);
    },
  };
}
