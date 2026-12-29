import { useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { SceneItemProps } from '@shared/types';
import { useGLTFClone } from '../useGLTFClone';
import { glbLocalBBox } from '../glbUtils';
import { Sims4BonfireFx } from '../../sims4-comparison/Sims4BonfireFx';
import { BONFIRE_GLB_PATH, BONFIRE_SCALE } from './bonfireData';

const METERS_TO_CM = 100;

export function Bonfire({ actionState, isPreview, onSize }: Partial<SceneItemProps>) {
  const { scene } = useGLTFClone(BONFIRE_GLB_PATH);
  const lit = actionState?.['bonfire-toggle'] ?? true;

  const fxPos = useMemo<[number, number, number]>(() => {
    const node = scene.getObjectByName('_FX_');
    return node ? [node.position.x, node.position.y, node.position.z] : [0, 0, 0];
  }, [scene]);

  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    scene.traverse((obj: THREE.Object3D) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    const box = glbLocalBBox(scene);
    const factor = BONFIRE_SCALE * METERS_TO_CM;
    onSize?.(new THREE.Vector3(
      (box.max.x - box.min.x) * factor,
      (box.max.y - box.min.y) * factor,
      (box.max.z - box.min.z) * factor,
    ));
  }, [scene, onSize]);

  const factor = BONFIRE_SCALE * METERS_TO_CM;
  const isLit = isPreview ? true : Boolean(lit);

  return (
    <group scale={factor} name="garden-bonfire">
      <primitive object={scene} />
      {isLit && <Sims4BonfireFx position={fxPos} />}
    </group>
  );
}
