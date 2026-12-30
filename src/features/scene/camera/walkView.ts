import { Vector3 } from 'three';
import { cameraState } from '../cameraState';
import { getWalkableGroundY } from '../sims4/routing/groundElevation';
import { useSceneStore } from '../store/useSceneStore';
import { activeFollowH, CX, CZ, WALK_SPEED } from './cameraConstants';

export const WALK_VIEW_NEAR_CM = 5;

export function placeWalkView(position: Vector3): number {
  const { activeSimId } = useSceneStore.getState();
  const view = cameraState.subjectViews[activeSimId];
  if (!view) {
    position.set(CX, getWalkableGroundY(CX, CZ) + activeFollowH(), CZ);
    return 0;
  }
  const { eyes } = view.fpv ?? view;
  position.set(eyes.x, eyes.y, eyes.z);
  return Math.atan2(-view.forward.x, -view.forward.z);
}

export function advanceWalkView(position: Vector3, direction: Vector3, delta: number): void {
  direction.y = 0;
  direction.normalize();
  const eyeHeight = position.y - getWalkableGroundY(position.x, position.z);
  position.addScaledVector(direction, WALK_SPEED * Math.min(delta, 0.1) * 60);
  position.y = getWalkableGroundY(position.x, position.z) + eyeHeight;
}
