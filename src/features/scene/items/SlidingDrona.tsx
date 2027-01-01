import { useEffect, useRef, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { DroneCell, DRONA_PULL_BAND_GRIP, DRONA_SLIDE_TRAVEL } from './Drona';
import { useDoorOpen } from './useDoorOpen';
import { getObjectActionIds } from '../objectActions';
import { getDefinedObject } from '../sims4/objects/definitionManager';

export interface DronaSlidePreview {
  objectId: string;
  progress: () => number;
}

/** One independently controlled box, sliding along the Kallax's local front. */
export function SlidingDrona({ objectId, duration, isPreview = false, actionState = {}, children, slidePreview }: {
  objectId: string; duration: number;
  isPreview?: boolean; actionState?: Record<string, any>;
  children?: ReactNode;
  slidePreview?: DronaSlidePreview;
}) {
  const ref = useRef<THREE.Group>(null!);
  const progress = useRef(0);
  const actions = getObjectActionIds(objectId);
  const [actionId] = actions;
  if (!actionId) throw new Error('DRONA: missing opening action for ' + objectId);
  const storage = getDefinedObject(objectId)!;
  const open = useDoorOpen(actionId, isPreview, actionState);
  const slideProgress = isPreview && slidePreview?.objectId === objectId ? slidePreview.progress : undefined;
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
      {slideProgress && <object3D name={`${objectId}-grip`} position={DRONA_PULL_BAND_GRIP} />}
      {children}
    </group>
  );
}
