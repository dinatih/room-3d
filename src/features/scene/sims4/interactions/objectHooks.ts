import type { AgentInstruction } from '../objects/aiTypes';
import { cancelCooking, startCooking } from './kitchenCooking';
import { useSceneStore } from '../../store/useSceneStore';
import { setDesk2SmartActionState } from '@features/scene/utils/deskScreenVideo';

export const CLOSET_DOOR_KEYS = {
  'sdb-closet': 'sdbClosetR',
  'corridor-closet': 'corrDoors',
} as const;

export const KITCHEN_PREPARED_OBJECTS = new Set([
  'drona-kitchen-diy',
  'drona-kitchen-electronics',
]);

export function isKitchenPreparedObject(objectId?: string): objectId is string {
  return objectId !== undefined && KITCHEN_PREPARED_OBJECTS.has(objectId);
}

export function isCookingSlot(objectId?: string, slotId?: string): boolean {
  return objectId === 'cuisine-group' && slotId === 'cook-stove';
}

export function onSlotEnter(characterId: string, objectId?: string, slotId?: string): void {
  if (objectId === 'desk-bollsidan-2') {
    setDesk2SmartActionState(characterId, true);
  }
  if (isCookingSlot(objectId, slotId)) {
    startCooking(characterId);
  }
}

export function onSlotExit(characterId: string, objectId?: string): void {
  if (objectId === 'desk-bollsidan-2') {
    setDesk2SmartActionState(characterId, false);
  }
}

export function onSlotRelease(characterId: string, objectId: string, slotId: string): void {
  cancelCooking(characterId);
  if (objectId === 'desk-bollsidan-2') {
    setDesk2SmartActionState(characterId, false);
  }
  const store = useSceneStore.getState();
  if (objectId === 'cuisine-group' && slotId === 'cook-oven') {
    store.triggerAction('ninja', false);
  } else if (objectId === 'fridge' || objectId === 'freezer') {
    store.triggerAction(objectId, false);
  } else if (objectId === 'corridor-closet') {
    store.triggerAction('corrDoors', false);
  } else if (objectId === 'sdb-closet') {
    store.triggerAction('sdbClosetR', false);
    store.triggerAction('sdbClosetL', false);
  }
}

export function buildClosetDoorSequence(
  objectId: string,
  slotId: string,
  doorKey: string,
  rotY: number | undefined,
  doorDuration: number,
  useInstruction: AgentInstruction,
): AgentInstruction[] {
  const hinge: AgentInstruction = {
    type: 'WAIT',
    smartObjectId: objectId,
    slotId,
    animation: 'idle',
    duration: doorDuration,
    rotY,
    triggerEventKey: doorKey,
  };
  return [
    { type: 'MOVE_TO', smartObjectId: objectId, slotId },
    { ...hinge, triggerEventValue: true },
    useInstruction,
    { ...hinge, triggerEventValue: false },
  ];
}
