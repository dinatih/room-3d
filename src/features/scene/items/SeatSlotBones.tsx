import { useMemo } from 'react';
import * as THREE from 'three';

export function SeatSlotBones({ name, seatY = 45, approachZ = 45 }: { name: string; seatY?: number; approachZ?: number }) {
  const root = useMemo(() => {
    const base = new THREE.Bone();
    base.name = `${name}Root`;
    const seat = new THREE.Bone();
    seat.name = name;
    seat.position.set(0, seatY, 0);
    const standing = new THREE.Bone();
    standing.name = `${name}Standing`;
    standing.position.set(0, -seatY, approachZ);
    base.add(seat);
    seat.add(standing);
    return base;
  }, [name, seatY, approachZ]);

  return <primitive object={root} />;
}
