/**
 * UtakerStack.tsx — Lits IKEA Utåker (paire 'utaker-stack' ou lit simple 'utaker-lower' / 'utaker-upper').
 * Actions (sur 'utaker-stack') :
 *   bed-double → true = lit double (collés bord à bord), false = lits simples séparés (avec couloir central)
 */
import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { UtakerFrame } from './UtakerFrame';
import { glbLocalBBox } from '../glbUtils';
import type { SceneItemProps } from '@shared/types';

const BED_WIDTH_Z = 83;
const SEPARATED_GAP = 100; // espace visible entre les lits en mode simple

export function UtakerStack({ item, actionState = {}, onSize }: Partial<SceneItemProps>) {
  const groupRef = useRef<THREE.Group>(null!);
  const itemId = item?.id;
  const isDouble = !!actionState['bed-double'];

  const upperPos: [number, number, number] = isDouble
    ? [0, 0, -BED_WIDTH_Z]
    : [0, 0, -(BED_WIDTH_Z + SEPARATED_GAP)];

  useLayoutEffect(() => {
    onSize?.(glbLocalBBox(groupRef.current).getSize(new THREE.Vector3()));
  }, [itemId, isDouble, onSize]);

  if (itemId === 'utaker-lower') {
    return (
      <group ref={groupRef}>
        <UtakerFrame sleepSurface="BedEastSleepSurface" onSize={onSize} />
      </group>
    );
  }

  if (itemId === 'utaker-upper') {
    return (
      <group ref={groupRef}>
        <UtakerFrame upper sleepSurface="BedWestSleepSurface" onSize={onSize} />
      </group>
    );
  }

  return (
    <group ref={groupRef}>
      <UtakerFrame hasTopper={isDouble} sleepSurface="BedEastSleepSurface" />
      <group position={upperPos}>
        <UtakerFrame upper hasTopper={!isDouble} sleepSurface="BedWestSleepSurface" />
      </group>
    </group>
  );
}
