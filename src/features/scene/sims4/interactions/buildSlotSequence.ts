import type { AgentInstruction } from '../objects/aiTypes';
import { getLeisureSlotPool } from './leisureSlotPools';
import { OccupancyManager } from '../reservations/occupancyManager';
import { getSlotAnimation, getSlotDuration } from './slotInteractions';
import { SMART_OBJECTS, getSmartObject } from '../objects/smartObjectRegistry';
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
export function buildSmartObjectInstructionSequence(
  objectId: string,
  slotId?: string,
  characterId?: string
): AgentInstruction[] {
  const obj = getSmartObject(objectId) || SMART_OBJECTS[objectId];
  if (!obj || !obj.slots.length || !OccupancyManager.canUseObject(objectId, characterId)) return [];

  // Trouver un slot disponible si un characterId est fourni, ou utiliser le slot demandé
  let chosenSlotId = slotId;
  if (!chosenSlotId && characterId) {
    chosenSlotId = OccupancyManager.getAvailableSlot(objectId, characterId) ?? undefined;
    // Duo-only objects still participate in free activities through the duo manager.
    chosenSlotId ??= obj.slots.find(slot => slot.isDuo && !OccupancyManager.isSlotOccupied(objectId, slot.slotId, characterId))?.slotId;
    if (!chosenSlotId) return [];
  }

  if (chosenSlotId && !obj.slots.some(s => s.slotId === chosenSlotId)) throw new Error(`Unknown slot ${objectId}:${chosenSlotId}`);
  const slot = chosenSlotId
    ? obj.slots.find(s => s.slotId === chosenSlotId)!
    : obj.slots[Math.floor(Math.random() * obj.slots.length)];

  const leisurePool = getLeisureSlotPool(obj.id, slot.slotId);
  const baseInstruction: AgentInstruction = {
    type: 'USE_OBJECT',
    smartObjectId: obj.id,
    slotId: slot.slotId,
    animation: leisurePool?.animationsRandom ? undefined : getSlotAnimation(obj.id, slot.slotId),
    duration: getSlotDuration(obj.id, slot.slotId),
    repeatCount: leisurePool?.repeatCount,
    repeatVariation: leisurePool?.repeatVariation,
    rotY: slot.rotY,
  };

  if (objectId.startsWith('clean-floor-')) return [{ ...baseInstruction, targetZoneId: objectId.slice('clean-floor-'.length) }];

  const storageInteraction = BATHROOM_STORAGE_ITEMS[objectId as keyof typeof BATHROOM_STORAGE_ITEMS] ?? KITCHEN_DRONA_ITEMS[objectId as keyof typeof KITCHEN_DRONA_ITEMS];
  if (storageInteraction) {
    const needsPrep = isKitchenPreparedObject(objectId);
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId },
      ...(needsPrep ? [
        { type: 'PREPARE_OBJECT' as const, smartObjectId: obj.id, slotId: slot.slotId },
        { type: 'MOVE_TO' as const, smartObjectId: obj.id, slotId: slot.slotId },
      ] : []),
      { ...baseInstruction, repeatCount: 1, waitForAnimation: true },
      // Leave the chair's original footprint before restoring it.
      ...(needsPrep ? [{ type: 'MOVE_TO' as const, smartObjectId: obj.id, slotId: slot.slotId, targetPos: [ROOM_W * 2 / 3, 0, slot.offset![2]] as [number, number, number] }] : []),
    ];
  }

  const storage = DRONA_SPECIAL_ITEMS[objectId as keyof typeof DRONA_SPECIAL_ITEMS];
  if (storage || DRONA_SE_ITEMS[objectId] || objectId === 'drona-ne-catchall') {
    const protectedDoor = storage?.shelf === 'nw' ? undefined
      : DRONA_SE_ITEMS[objectId] || storage?.shelf === 'se' ? 'living' as const : 'glassRight' as const;
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId, protectedDoor },
      { ...baseInstruction, repeatCount: 1, waitForAnimation: true, protectedDoor },
    ];
  }

  if (objectId === 'kallax-ne') {
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId, doorKey: 'glassRight' },
      { ...baseInstruction, repeatCount: 1, waitForAnimation: true, protectedDoor: 'glassRight' },
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId, doorKey: 'glassRight', protectedDoor: 'glassRight' },
    ];
  }

  const closetDoorKey = CLOSET_DOOR_KEYS[objectId as keyof typeof CLOSET_DOOR_KEYS];
  if (closetDoorKey) {
    const use = objectId === 'sdb-closet' ? { ...baseInstruction, waitForAnimation: true } : baseInstruction;
    return buildClosetDoorSequence(obj.id, slot.slotId, closetDoorKey, slot.rotY, CLOSET_DOOR_DURATION, use);
  }

  return [baseInstruction];
}
