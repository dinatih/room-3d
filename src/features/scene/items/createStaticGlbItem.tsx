import { useLayoutEffect } from 'react';
import * as THREE from 'three';
import { glbLocalBBox, mergeGlbByMaterial, removeGlbLines } from '../glbUtils';
import { preloadSceneGLTF, useGLTFClone } from '../useGLTFClone';
import { useSceneGlass } from '../utils/useSceneGlass';
import type { SceneModelProps } from '@shared/types';

export interface StaticGlbOptions {
  origin?: 'bottom' | 'top';
  rotationY?: number;
  rotation?: [number, number, number];
  scale?: number;
  fit?: (rawSize: THREE.Vector3) => number;
  merge?: boolean;
  skipMerge?: boolean;
}

/** Static GLB items, converted to scene centimetres (source metres by default). */
export function createStaticGlbItem(
  path: string,
  { origin = 'bottom', rotationY, rotation, scale = 100, fit, merge = true, skipMerge = false }: StaticGlbOptions = {},
) {
  const applyTransform = (root: THREE.Group) => {
    root.scale.set(1, 1, 1);
    removeGlbLines(root);
    const resolvedScale = fit ? fit(glbLocalBBox(root).getSize(new THREE.Vector3())) : scale;
    root.scale.setScalar(resolvedScale);
    if (rotation) root.rotation.set(rotation[0], rotation[1], rotation[2]);
    else if (rotationY !== undefined) root.rotation.y = rotationY;
    if (merge) mergeGlbByMaterial(root);
  };

  const preparedTemplates = new WeakMap<THREE.Group, THREE.Group>();
  const prepareSource = (source: THREE.Group): THREE.Group => {
    const cached = preparedTemplates.get(source);
    if (cached) return cached;
    const template = source.clone(true);
    applyTransform(template);
    preparedTemplates.set(source, template);
    return template;
  };

  function StaticGlbItem({ onSize }: SceneModelProps) {
    const { scene } = useGLTFClone(path, false, prepareSource);
    useLayoutEffect(() => {
      if (!merge || !scene.userData.merged) {
        applyTransform(scene);
      } else {
        scene.scale.set(1, 1, 1);
      }
      const box = glbLocalBBox(scene);
      scene.position.set(-(box.min.x + box.max.x) / 2, origin === 'top' ? -box.max.y : -box.min.y, -(box.min.z + box.max.z) / 2);
      onSize?.(box.getSize(new THREE.Vector3()));
    }, [scene, onSize]);
    useSceneGlass(scene);
    return <group userData={skipMerge ? { skipMerge: true } : undefined}><primitive object={scene} /></group>;
  }
  StaticGlbItem.preload = () => preloadSceneGLTF(path);
  return StaticGlbItem;
}
