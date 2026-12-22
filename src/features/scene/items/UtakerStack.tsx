/**
 * UtakerStack.tsx — Lits IKEA Utåker (paire 'utaker-stack' ou lit simple 'utaker-lower' / 'utaker-upper').
 * Actions (sur 'utaker-stack') :
 *   bed-double → true = lit double (collés bord à bord), false = lits simples séparés (avec couloir central)
 */
import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { UtakerFrame } from './UtakerFrame';
import { glbLocalBBox } from '../glbUtils';
import { utakerPreviewEastX, utakerPreviewWestX } from './utakerBedRig';
import type { SceneItemProps } from '@shared/types';

export function UtakerStack({ item, actionState = {}, onSize }: Partial<SceneItemProps>) {
  const groupRef = useRef<THREE.Group>(null!);
  const itemId = item?.id;
  const isDouble = !!actionState['bed-double'];
  const doubleWall = isDouble ? 'west' : undefined;

  useLayoutEffect(() => {
    onSize?.(glbLocalBBox(groupRef.current).getSize(new THREE.Vector3()));
  }, [itemId, isDouble, onSize]);

  if (itemId === 'utaker-lower') {
    return (
      <group ref={groupRef}>
        <UtakerFrame side="east" onSize={onSize} />
      </group>
    );
  }

  if (itemId === 'utaker-upper') {
    return (
      <group ref={groupRef}>
        <UtakerFrame side="west" onSize={onSize} />
      </group>
    );
  }

  return (
    <group ref={groupRef}>
      <group position-x={utakerPreviewEastX(isDouble)}>
        <UtakerFrame side="east" doubleWall={doubleWall} />
      </group>
      <group position-x={utakerPreviewWestX(isDouble)}>
        <UtakerFrame side="west" doubleWall={doubleWall} />
      </group>
    </group>
  );
}
