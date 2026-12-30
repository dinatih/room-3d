export interface AffordancePool {
  animationsRandom?: string | string[];
  repeatCount?: number;
  repeatVariation?: boolean;
  multiActorPool?: string[];
  multiActorCount?: number;
}

export const AFFORDANCE_POOLS: Record<string, AffordancePool> = {};

export function getAffordancePool(objectId?: string, slotId?: string): AffordancePool | undefined {
  if (!objectId || !slotId) return undefined;
  return AFFORDANCE_POOLS[`${objectId}:${slotId}`];
}
