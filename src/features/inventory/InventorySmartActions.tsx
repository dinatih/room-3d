import { getAllDefinedObjects } from '@features/scene/sims4/objects/definitionManager';
import { INVENTORY_SMART_OBJECT_IDS } from '@features/scene/objectActions';

export function getInventorySmartObjects(itemId: string) {
  return getAllDefinedObjects().filter(object => (object.itemId ?? object.id) === itemId || INVENTORY_SMART_OBJECT_IDS[itemId]?.includes(object.id));
}
