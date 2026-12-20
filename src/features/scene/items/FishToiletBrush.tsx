import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import type { SceneItemProps } from '@shared/types';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
import { cameraState } from '../cameraState';
import { createAnimatedGlbItem } from './createAnimatedGlbItem';

export const FISH_TOILET_BRUSH_GLB = '/items/cleaning-accessories/fish-toilet-brush.glb';

const FishToiletBrushModel = createAnimatedGlbItem(FISH_TOILET_BRUSH_GLB, 'fish-toilet-brush-red', 'Brosse WC poisson', { clipNames: ['brush_lift'] });

function isToiletBrushInUse() {
  return Object.values(cameraState.positions).some(
    (pose) => pose?.anim !== undefined && SIMS4_HOUSEHOLD.cleanToilet.some((clip) => clip === pose.anim),
  );
}

export function FishToiletBrush(props: Partial<Omit<SceneItemProps, 'item'>>) {
  const rootRef = useRef<Group>(null!);
  useFrame(() => {
    const brush = rootRef.current?.getObjectByName('BrushLift');
    if (brush) brush.visible = !isToiletBrushInUse();
  });
  return (
    <group ref={rootRef}>
      <FishToiletBrushModel {...props} />
    </group>
  );
}
