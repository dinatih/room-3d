import { Skeleton, SkinnedMesh, type Bone, type Object3D } from 'three';
import { enableAnimatedFrustumCulling } from '../utils/animatedFrustumCulling';
import type { OutfitCategory } from './tuning';

interface OutfitSwapHandle {
  /** Returns true when new swapped meshes were added to `driver`. */
  apply(outfit: OutfitCategory, outfitRoot: Object3D | undefined): boolean;
  dispose(): void;
}

/**
 * Swaps visible SkinnedMeshes onto `driver`'s live Skeleton without rebuilding
 * the AnimationMixer, SimController, motives or scene state.
 */
export function createOutfitSwapper(driver: Object3D, shadows: boolean, layer?: number | null): OutfitSwapHandle {
  const baseMeshes: SkinnedMesh[] = [];
  const liveBones = new Map<string, Bone>();

  driver.traverse(node => {
    if (node instanceof SkinnedMesh && !node.userData.__isOutfitSwapMesh) {
      baseMeshes.push(node);
      if (node.skeleton) {
        for (const bone of node.skeleton.bones) {
          if (bone?.name && !liveBones.has(bone.name)) liveBones.set(bone.name, bone);
        }
      }
    }
  });

  const cachedGroups = new Map<Object3D, SkinnedMesh[]>();
  let activeOutfit: OutfitCategory = 'EVERYDAY';
  let activeRoot: Object3D | undefined;

  const ensureClonedMeshes = (outfitRoot: Object3D): { meshes: SkinnedMesh[]; created: boolean } => {
    const existing = cachedGroups.get(outfitRoot);
    if (existing) return { meshes: existing, created: false };

    const cloned: SkinnedMesh[] = [];
    outfitRoot.traverse(node => {
      if (!(node instanceof SkinnedMesh) || !node.skeleton) return;
      const mappedBones: Bone[] = node.skeleton.bones.map(bone => {
        const target = liveBones.get(bone.name);
        if (!target) {
          throw new Error(`Os auRig manquant pour le swap de tenue : ${bone.name}`);
        }
        return target;
      });
      const mesh = new SkinnedMesh(node.geometry, node.material);
      mesh.name = `outfit-swap-${node.name}`;
      mesh.userData.__isOutfitSwapMesh = true;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      if (layer !== null && layer !== undefined) mesh.layers.set(layer);
      mesh.bind(new Skeleton(mappedBones, node.skeleton.boneInverses.map(m => m.clone())), node.bindMatrix);
      enableAnimatedFrustumCulling(mesh);
      mesh.visible = false;
      driver.add(mesh);
      cloned.push(mesh);
    });
    cachedGroups.set(outfitRoot, cloned);
    return { meshes: cloned, created: cloned.length > 0 };
  };

  const applyShadows = (meshes: readonly SkinnedMesh[]) => {
    for (const mesh of meshes) {
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
    }
  };

  return {
    apply(outfit, outfitRoot) {
      if (outfit === activeOutfit && outfitRoot === activeRoot) return false;
      activeOutfit = outfit;
      activeRoot = outfitRoot;

      for (const meshes of cachedGroups.values()) {
        for (const mesh of meshes) mesh.visible = false;
      }

      if (!outfitRoot || outfit === 'EVERYDAY') {
        for (const mesh of baseMeshes) mesh.visible = true;
        return false;
      }

      const { meshes: swapped, created } = ensureClonedMeshes(outfitRoot);
      applyShadows(swapped);
      for (const mesh of baseMeshes) mesh.visible = false;
      for (const mesh of swapped) mesh.visible = true;
      return created;
    },
    dispose() {
      for (const meshes of cachedGroups.values()) {
        for (const mesh of meshes) {
          mesh.skeleton?.dispose();
          mesh.removeFromParent();
        }
      }
      cachedGroups.clear();
      for (const mesh of baseMeshes) mesh.visible = true;
      activeOutfit = 'EVERYDAY';
      activeRoot = undefined;
    },
  };
}
