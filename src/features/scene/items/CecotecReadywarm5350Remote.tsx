import { useLayoutEffect } from 'react';
import * as THREE from 'three';
import { useGLTFClone } from '../useGLTFClone';
import { glbLocalBBox } from '../glbUtils';
import { getObjectActionIds } from '../objectActions';
import type { SceneModelProps } from '@shared/types';

const GLB = '/items/cecotec-readywarm-5350/cecotec-readywarm-5350-remote.glb';

export function CecotecReadywarm5350Remote({ onSize }: SceneModelProps) {
  const { scene } = useGLTFClone(GLB);

  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    scene.scale.setScalar(100);
    const box = glbLocalBBox(scene);
    scene.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    onSize?.(box.getSize(new THREE.Vector3()));
  }, [scene, onSize]);

  return (
    <group
      userData={{
        sceneItemRoot: true,
        skipMerge: true,
        itemName: 'Télécommande Cecotec ReadyWarm 5350',
        pieMenu: {
          label: 'Télécommande ReadyWarm 5350',
          actions: getObjectActionIds('cecotec-readywarm-5350-remote'),
        },
      }}
    >
      <primitive object={scene} />
    </group>
  );
}
