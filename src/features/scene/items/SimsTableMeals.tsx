import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import { cameraState } from '../cameraState';
import { TABLE_SIZE } from '../simsDining';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
import { RedPlate } from './RedPlate';

export function SimsTableMeal({ actorId, side }: { actorId: string; side: number }) {
  const plate = useRef<Group>(null!);
  useFrame(() => { plate.current.visible = cameraState.positions[actorId]?.anim === SIMS4_HOUSEHOLD.eat[0]; });
  return <group ref={plate} visible={false} position={[0, TABLE_SIZE[1], side * (TABLE_SIZE[2] / 2 - 12)]}>
    <RedPlate />
    <mesh position-y={3} scale-y={0.25}>
      <sphereGeometry args={[7, 16, 8]} />
      <meshStandardMaterial color="#b98446" />
    </mesh>
  </group>;
}
