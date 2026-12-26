import { useMemo } from 'react';
import { OBJECT_DEFINITIONS, objectSlotLocalTransform } from '@features/scene/sims4/objects/definitionManager';
import { SeatSlotBones } from './SeatSlotBones';

export interface ObjectSlotBonesProps {
  objectId: string;
  slotIds?: readonly string[];
  seatY?: number | ((slotId: string) => number);
  approachZ?: number | ((slotId: string) => number);
}

/** Render SeatSlotBones for a SmartObject's slots from smartObjectRegistry (shared by Studio and Preview3D). */
export function ObjectSlotBones({ objectId, slotIds, seatY, approachZ }: ObjectSlotBonesProps) {
  const slots = useMemo(() => {
    const def = OBJECT_DEFINITIONS[objectId];
    if (!def) return [];
    const allowed = slotIds ? new Set(slotIds) : null;
    return def.slots
      .filter(slot => !allowed || allowed.has(slot.slotId))
      .map(slot => ({
        slotId: slot.slotId,
        seatY: slot.seatY,
        approachZ: slot.approachZ,
        ...objectSlotLocalTransform(def, slot),
      }));
  }, [objectId, slotIds]);

  return (
    <>
      {slots.map(({ slotId, localOffset, localRotY, seatY: slotSeatY, approachZ: slotApproachZ }) => (
        <group key={slotId} position={localOffset} rotation-y={localRotY}>
          <SeatSlotBones
            name={`${objectId}-${slotId}`}
            seatY={typeof seatY === 'function' ? seatY(slotId) : (seatY ?? slotSeatY ?? 45)}
            approachZ={typeof approachZ === 'function' ? approachZ(slotId) : (approachZ ?? slotApproachZ ?? 45)}
          />
        </group>
      ))}
    </>
  );
}
