import { useEffect, useRef, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { DroneCell, DRONA_SLIDE_TRAVEL } from './Drona';
import { useDoorOpen } from './useDoorOpen';
import { getObjectActionIds } from '../objectActions';
import { getDefinedObject } from '../sims4/objects/definitionManager';

/** One independently controlled box, sliding along the Kallax's local front. */
export function SlidingDrona({ objectId, duration, isPreview = false, actionState = {}, children, slideProgress }: {
  objectId: string; duration: number;
  isPreview?: boolean; actionState?: Record<string, any>;
  children?: ReactNode;
  slideProgress?: () => number;
}) {
  const ref = useRef<THREE.Group>(null!);
  const progress = useRef(0);
  const actions = getObjectActionIds(objectId);
  const [actionId] = actions;
  if (!actionId) throw new Error('DRONA: missing opening action for ' + objectId);
  const storage = getDefinedObject(objectId)!;
  const open = useDoorOpen(actionId, isPreview, actionState);
  const { invalidate } = useThree();
  useEffect(() => { invalidate(); }, [open, slideProgress, invalidate]);
  useFrame((_, delta) => {
    if (slideProgress) {
      ref.current.position.z = -DRONA_SLIDE_TRAVEL * slideProgress();
      return;
    }
    const target = open ? 1 : 0;
    progress.current = (open ? Math.min(target, progress.current + delta / duration) : Math.max(target, progress.current - delta / duration));
    ref.current.position.z = -DRONA_SLIDE_TRAVEL * progress.current;
    if (progress.current !== target) invalidate();
  });
  return (
    <group ref={ref} name={objectId} userData={{ sceneItemRoot: true, skipMerge: true, pieMenu: {
      label: storage.name,
      actions: [
        ...actions,
        ...(!isPreview ? storage.slots.map(slot => `smart-object:::${objectId}:::${slot.slotId}`) : []),
      ],
    } }}>
      <DroneCell />
      {children}
    </group>
  );
}
