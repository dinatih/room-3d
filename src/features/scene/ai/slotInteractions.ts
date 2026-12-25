/** Interaction duration overrides (seconds) detached from physical object slots. */
export const SLOT_DURATIONS: Record<string, number> = {
  'cuisine-group:cook-stove': 15,
  'mirror-south:admire': 3.5,
};

export function getSlotDuration(objectId?: string, slotId?: string): number | undefined {
  if (!objectId || !slotId) return undefined;
  return SLOT_DURATIONS[`${objectId}:${slotId}`];
}
