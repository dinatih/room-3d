/**
 * useGLTFClone — useGLTF + SkeletonUtils.clone() par instance.
 *
 * useGLTF retourne le même Object3D partagé entre tous les consommateurs.
 * Pour les modèles riggés (SkinnedMesh), un .clone() standard ne suffit pas :
 * les os sont clonés mais le mesh reste lié aux os d'origine.
 *
 * SkeletonUtils.clone() s'assure que les SkinnedMesh du clone pointent vers
 * les os clonés correspondants.
 */
import { createContext, useMemo, useContext, useEffect } from 'react';
import { useGLTF } from '@react-three/drei';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import * as THREE from 'three';
import { CategoryLayerContext } from './sceneLayer';
import { LAYER_WALKER_DETAIL } from '@config';
import { enableAnimatedFrustumCulling } from './utils/animatedFrustumCulling';
import { shareSkeletons } from './utils/shareSkeletons';
import { sceneModelPath } from './sceneModelPaths';
import { disposeModelResources } from './utils/disposeModelResources';
import { configureSceneDraco } from './utils/sceneDracoLoader';

export const SceneModelContext = createContext(false);
export function preloadSceneGLTF(path: string): void {
  useGLTF.preload(sceneModelPath(path), false, true, configureSceneDraco);
}

const mountedClones = new Map<string, number>();
const fullPreviewSources = new Map<THREE.Object3D, number>();
const skinnedSceneCache = new WeakMap<THREE.Object3D, boolean>();

function isSkinnedScene(root: THREE.Object3D): boolean {
  const cached = skinnedSceneCache.get(root);
  if (cached !== undefined) return cached;
  let hasSkinned = false;
  root.traverse((child) => {
    if ((child as THREE.SkinnedMesh).isSkinnedMesh) hasSkinned = true;
  });
  skinnedSceneCache.set(root, hasSkinned);
  return hasSkinned;
}

export function hasMountedGLTFClones(path: string): boolean {
  return (mountedClones.get(path) ?? 0) > 0;
}

export function useGLTFClone(path: string, ownMaterials = false, prepareSource?: (scene: THREE.Group) => THREE.Group): { scene: THREE.Group; animations: THREE.AnimationClip[] } {
  const sourcePath = useContext(SceneModelContext) ? sceneModelPath(path) : path;
  const gltf = useGLTF(sourcePath, false, true, configureSceneDraco);
  // Loading is complete; clones need the scenes and clips, not the parser's
  // cached binary buffers, decoded intermediates and extension graph.
  delete (gltf as { parser?: unknown }).parser;
  const categoryLayer = useContext(CategoryLayerContext);

  useEffect(() => {
    mountedClones.set(path, (mountedClones.get(path) ?? 0) + 1);
    const fullPreview = sourcePath === path && sceneModelPath(path) !== path;
    if (fullPreview) fullPreviewSources.set(gltf.scene, (fullPreviewSources.get(gltf.scene) ?? 0) + 1);
    return () => {
      const count = mountedClones.get(path)! - 1;
      if (count) mountedClones.set(path, count);
      else mountedClones.delete(path);
      if (fullPreview) {
        const users = fullPreviewSources.get(gltf.scene)! - 1;
        if (users) fullPreviewSources.set(gltf.scene, users);
        else {
          fullPreviewSources.set(gltf.scene, 0);
          const sourceScene = gltf.scene;
          const cachedPath = path;
          // Defer disposal past the commit so same-commit remounts (e.g. keyed swaps) can reclaim the refcount.
          queueMicrotask(() => {
            if ((fullPreviewSources.get(sourceScene) ?? 0) > 0) return;
            fullPreviewSources.delete(sourceScene);
            useGLTF.clear(cachedPath);
            disposeModelResources(sourceScene);
          });
        }
      }
    };
  }, [path, sourcePath, gltf.scene]);

  const { scene, ownedMaterials, ownedSkeletons } = useMemo(() => {
    // Optional static preparation returns an immutable template, never an
    // instance mounted in React. Its cache must survive Suspense retries.
    const source = prepareSource ? prepareSource(gltf.scene) : gltf.scene;
    const skinned = isSkinnedScene(source);
    const cloned = (skinned ? SkeletonUtils.clone(source) : source.clone(true)) as THREE.Group;
    if (skinned) shareSkeletons(cloned);
    const baseName = path.split('/').pop()?.replace(/\.glb$/i, '') || 'Model3D';
    if (!cloned.name || cloned.name === 'Scene' || cloned.name === 'Group') {
      cloned.name = baseName;
    }
    cloned.userData = { ...cloned.userData, gltfPath: path, loadedGltfPath: sourcePath, itemName: cloned.userData.itemName || baseName };
    const mats: THREE.Material[] = [];
    const skels = new Set<THREE.Skeleton>();
    cloned.traverse((child) => {
      if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = child as THREE.SkinnedMesh;
        enableAnimatedFrustumCulling(sm);
        if (sm.skeleton) skels.add(sm.skeleton);
      }
      if ((child as THREE.Mesh).isMesh) {
        if (ownMaterials) {
          const mesh = child as THREE.Mesh;
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map(material => { const c = material.clone(); mats.push(c); return c; });
          } else if (mesh.material) {
            const c = mesh.material.clone();
            mats.push(c);
            mesh.material = c;
          }
        }
        if (!child.userData.itemName) {
          child.userData.itemName = baseName;
        }
        if (categoryLayer !== null && categoryLayer !== undefined) {
          if ((child.layers.mask & (1 << LAYER_WALKER_DETAIL)) === 0) {
            child.layers.disable(0);
            child.layers.enable(categoryLayer);
          }
        }
      }
    });
    return { scene: cloned, ownedMaterials: mats, ownedSkeletons: [...skels] };
  }, [gltf.scene, path, sourcePath, categoryLayer, ownMaterials, prepareSource]);

  useEffect(() => () => {
    for (const mat of ownedMaterials) mat.dispose();
    for (const skel of ownedSkeletons) skel.dispose();
  }, [ownedMaterials, ownedSkeletons]);

  return { scene, animations: gltf.animations };
}
