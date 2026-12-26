import type { SimInstruction } from '../objects/types';
import { getAffordancePool } from './affordancePools';
import { ReservationHandler } from '../reservations/reservationHandler';
import { getSlotAnimation, getSlotDuration } from './slotInteractions';
import { OBJECT_DEFINITIONS, getObjectDefinition } from '../objects/definitionManager';
import { BATHROOM_STORAGE_ITEMS } from '../../items/bathroomStorage';
import { DRONA_SPECIAL_ITEMS } from '../../items/dronaStorage';
import { KITCHEN_DRONA_ITEMS } from '../../items/kallaxCuisineDrona';
import { DRONA_SE_ITEMS } from '../../items/kallaxSeDrona';
import { ROOM_W } from '../../wallData';
import { buildClosetDoorSequence, CLOSET_DOOR_KEYS, isKitchenPreparedObject } from './objectHooks';

export const CLOSET_DOOR_DURATION = 0.8;

/**
 * Convertit une interaction de Smart Object en instruction d'agent prête pour le contrôleur.
 */
export function buildSlotSequence(
  objectId: string,
  slotId?: string,
  characterId?: string
): SimInstruction[] {
  const obj = getObjectDefinition(objectId) || OBJECT_DEFINITIONS[objectId];
  if (!obj || !obj.slots.length || !ReservationHandler.canUseObject(objectId, characterId)) return [];

  // Trouver un slot disponible si un characterId est fourni, ou utiliser le slot demandé
  let chosenSlotId = slotId;
  if (!chosenSlotId && characterId) {
    chosenSlotId = ReservationHandler.getAvailableSlot(objectId, characterId) ?? undefined;
    // MultiActor-only objects still participate in free activities through the multiActor manager.
    chosenSlotId ??= obj.slots.find(slot => slot.isMultiActor && !ReservationHandler.isSlotOccupied(objectId, slot.slotId, characterId))?.slotId;
    if (!chosenSlotId) return [];
  }

  if (chosenSlotId && !obj.slots.some(s => s.slotId === chosenSlotId)) throw new Error(`Unknown slot ${objectId}:${chosenSlotId}`);
  const slot = chosenSlotId
    ? obj.slots.find(s => s.slotId === chosenSlotId)!
    : obj.slots[Math.floor(Math.random() * obj.slots.length)];

  const affordancePool = getAffordancePool(obj.id, slot.slotId);
  const baseInstruction: SimInstruction = {
    type: 'USE_OBJECT',
    objectId: obj.id,
    slotId: slot.slotId,
    animation: affordancePool?.animationsRandom ? undefined : getSlotAnimation(obj.id, slot.slotId),
    duration: getSlotDuration(obj.id, slot.slotId),
    repeatCount: affordancePool?.repeatCount,
    repeatVariation: affordancePool?.repeatVariation,
    rotY: slot.rotY,
  };

  if (objectId.startsWith('clean-floor-')) return [{ ...baseInstruction, targetZoneId: objectId.slice('clean-floor-'.length) }];

  const storageInteraction = BATHROOM_STORAGE_ITEMS[objectId as keyof typeof BATHROOM_STORAGE_ITEMS] ?? KITCHEN_DRONA_ITEMS[objectId as keyof typeof KITCHEN_DRONA_ITEMS];
  if (storageInteraction) {
    const needsPrep = isKitchenPreparedObject(objectId);
    return [
      { type: 'MOVE_TO', objectId: obj.id, slotId: slot.slotId },
      ...(needsPrep ? [
        { type: 'PREPARE_OBJECT' as const, objectId: obj.id, slotId: slot.slotId },
        { type: 'MOVE_TO' as const, objectId: obj.id, slotId: slot.slotId },
      ] : []),
      { ...baseInstruction, repeatCount: 1, waitForAnimation: true },
      // Leave the chair's original footprint before restoring it.
      ...(needsPrep ? [{ type: 'MOVE_TO' as const, objectId: obj.id, slotId: slot.slotId, targetPos: [ROOM_W * 2 / 3, 0, slot.offset![2]] as [number, number, number] }] : []),
    ];
  }

  const storage = DRONA_SPECIAL_ITEMS[objectId as keyof typeof DRONA_SPECIAL_ITEMS];
  if (storage || DRONA_SE_ITEMS[objectId] || objectId === 'drona-ne-catchall') {
    const protectedDoor = storage?.shelf === 'nw' ? undefined
      : DRONA_SE_ITEMS[objectId] || storage?.shelf === 'se' ? 'living' as const : 'glassRight' as const;
    return [
      { type: 'MOVE_TO', objectId: obj.id, slotId: slot.slotId, protectedDoor },
      { ...baseInstruction, repeatCount: 1, waitForAnimation: true, protectedDoor },
    ];
  }

  if (objectId === 'kallax-ne') {
    return [
      { type: 'MOVE_TO', objectId: obj.id, slotId: slot.slotId, doorKey: 'glassRight' },
      { ...baseInstruction, repeatCount: 1, waitForAnimation: true, protectedDoor: 'glassRight' },
      { type: 'MOVE_TO', objectId: obj.id, slotId: slot.slotId, doorKey: 'glassRight', protectedDoor: 'glassRight' },
    ];
  }

  const closetDoorKey = CLOSET_DOOR_KEYS[objectId as keyof typeof CLOSET_DOOR_KEYS];
  if (closetDoorKey) {
    const use = objectId === 'sdb-closet' ? { ...baseInstruction, waitForAnimation: true } : baseInstruction;
    return buildClosetDoorSequence(obj.id, slot.slotId, closetDoorKey, slot.rotY, CLOSET_DOOR_DURATION, use);
  }

  return [baseInstruction];
}
