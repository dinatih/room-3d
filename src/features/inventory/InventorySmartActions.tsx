import { OBJECT_DEFINITIONS } from '@features/scene/sims4/objects/definitionManager';
import { INVENTORY_SMART_OBJECT_IDS } from '@features/scene/objectActions';

export function getInventorySmartObjects(itemId: string) {
  return Object.values(OBJECT_DEFINITIONS).filter(object => (object.itemId ?? object.id) === itemId || INVENTORY_SMART_OBJECT_IDS[itemId]?.includes(object.id));
}
