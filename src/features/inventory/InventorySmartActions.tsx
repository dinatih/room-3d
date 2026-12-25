import { SMART_OBJECTS } from '@features/scene/sims4/objects/smartObjectRegistry';
import { INVENTORY_SMART_OBJECT_IDS } from '@features/scene/objectActions';

export function getInventorySmartObjects(itemId: string) {
  return Object.values(SMART_OBJECTS).filter(object => (object.itemId ?? object.id) === itemId || INVENTORY_SMART_OBJECT_IDS[itemId]?.includes(object.id));
}
