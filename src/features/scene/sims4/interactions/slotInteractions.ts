import { BATHROOM_STORAGE_ITEMS } from '../../items/bathroomStorage';
import { DRONA_SPECIAL_ITEMS } from '../../items/dronaStorage';
import { KITCHEN_DRONA_ITEMS } from '../../items/kallaxCuisineDrona';
import { DRONA_SE_ITEMS } from '../../items/kallaxSeDrona';

/** Interaction duration overrides (seconds) detached from physical object slots. */
export const SLOT_DURATIONS: Record<string, number> = {
  'cuisine-group:cook-stove': 15,
  'mirror-south:admire': 3.5,
};

/** Default interaction animations detached from physical object slots. */
export const SLOT_ANIMATIONS: Record<string, string> = {
  'sdb-closet:pick-laundry': 'kit-1229-take-book-from-shelf-right-arm-01-poses',
  'cuisine-group:cook-stove': 'cooking-stir-pan',
  'simsa-cabinet:cup': 'idle',
  'drona-ne-catchall:pick-item': 'searching-files-high',
  'kallax-ne:inspect': 'take-book-shelf',
  'corridor-closet:open-tidy': 'entering-code',
  'mirror-south:admire': 'groom-hair-mirror',
  'building-b-corridor-end:visit': 'texting-while-standing',
  'building-b-corridor:visit': 'texting-while-standing',
  ...Object.fromEntries([
    ...Object.keys(KITCHEN_DRONA_ITEMS),
    ...Object.keys(BATHROOM_STORAGE_ITEMS),
    ...Object.keys(DRONA_SE_ITEMS),
    ...Object.keys(DRONA_SPECIAL_ITEMS),
  ].map(id => [`${id}:pick-item`, 'take-book-shelf'])),
};

export function getSlotDuration(objectId?: string, slotId?: string): number | undefined {
  if (!objectId || !slotId) return undefined;
  return SLOT_DURATIONS[`${objectId}:${slotId}`];
}

export function getSlotAnimation(objectId?: string, slotId?: string): string | undefined {
  if (!objectId || !slotId) return undefined;
  return SLOT_ANIMATIONS[`${objectId}:${slotId}`];
}
