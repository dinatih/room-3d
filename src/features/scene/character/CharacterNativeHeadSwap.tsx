/**
 * CharacterNativeHeadSwap.tsx — Remplace à la volée la tête d'un modèle MakeHuman
 * (lara-mha, lara-gemini-4-neon-xhight-mka) par la tête complète de Lara Native
 * (visage, yeux, cornée, cils, haut du cou / occiput), skinnée sur les os Neck/Head du rig cible.
 */
import { useLayoutEffect } from 'react';
import * as THREE from 'three';
import { LAYER_WALKER } from '@config';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { enableAnimatedFrustumCulling } from '../utils/animatedFrustumCulling';
import { resolveTargetBoneName } from '../retargeting/boneResolver';

const NATIVE_LARA_PATH = 'characters/lara/lara_native.glb';
const NATIVE_HEAD_MESH_NAMES = new Set(['face', 'eyes', 'eye2', 'lashes']);

function isNativeTorsoPart(mesh: THREE.SkinnedMesh): boolean {
  const name = mesh.name.toLowerCase();
  const parentName = (mesh.parent?.name || '').toLowerCase();
  return name.startsWith('body_nude_torso') || parentName.startsWith('body_nude_torso');
}

function isNativeHeadPart(mesh: THREE.SkinnedMesh): boolean {
  return NATIVE_HEAD_MESH_NAMES.has(mesh.name.toLowerCase()) || isNativeTorsoPart(mesh);
}

/**
 * Ratio vertical (en fraction de la hauteur totale) de la couture cou :
 * - On conserve le cou + occiput de Lara Native au-dessus de 84,9 % (~1,472 m), qui rejoint le visage et couvre toute la nuque.
 * - On masque la tête MakeHuman au-dessus de 86,2 % (~1,495 m, juste sous la mâchoire MakeHuman).
 * Le chevauchement de ~2,3 cm au milieu du cou garantit une jonction continue sans fissure en flexion/rotation.
 */
const NATIVE_NECK_KEEP_RATIO = 0.849;
const TARGET_HEAD_CUT_RATIO = 0.862;

/**
 * Position de repos de l'os head_neck_upper de Lara Native (mètres, Y-up, +Z avant).
 * Permet de recaler les perruques attachées à mixamorig:Head sur la tête Lara Native greffée.
 */
export const NATIVE_HEAD_REST_POS: readonly [number, number, number] = [0.0022, 1.5054, -0.0011];

export function getNativeHeadWigOffset(characterId: string): [number, number, number] {
  if (characterId === 'lara-mha') {
    return [NATIVE_HEAD_REST_POS[0] - 0.0003, NATIVE_HEAD_REST_POS[1] - 1.5338, NATIVE_HEAD_REST_POS[2] - (-0.0178)];
  }
  if (characterId === 'lara-gemini-4-neon-xhight-mka') {
    return [NATIVE_HEAD_REST_POS[0], NATIVE_HEAD_REST_POS[1] - 1.5300, NATIVE_HEAD_REST_POS[2] - (-0.0012)];
  }
  return [0, 0, 0];
}

type RestBoneNode = THREE.Object3D & {
  defaultPosition?: THREE.Vector3;
  restLocalQuaternion?: THREE.Quaternion;
};

function computeRestMatrixInRoot(node: THREE.Object3D, root: THREE.Object3D): THREE.Matrix4 {
  const chain: THREE.Object3D[] = [];
  let cur: THREE.Object3D | null = node;
  while (cur && cur !== root) {
    chain.push(cur);
    cur = cur.parent;
  }
  const world = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const unitScale = new THREE.Vector3(1, 1, 1);
  for (let i = chain.length - 1; i >= 0; i--) {
    const item = chain[i] as RestBoneNode;
    const pos = item.defaultPosition ?? item.position;
    const quat = item.restLocalQuaternion ?? item.quaternion;
    const scale = (item.userData?.restScale as THREE.Vector3 | undefined) ?? unitScale;
    local.compose(pos, quat, scale);
    world.multiply(local);
  }
  return world;
}

function mapNativeHeadBoneToMixamo(boneName: string): string {
  if (boneName === 'head_neck_lower') return 'Neck';
  if (boneName === 'spine_upper') return 'Spine2';
  if (boneName === 'spine_lower') return 'Spine';
  if (boneName.startsWith('head_')) return 'Head';
  return 'Head';
}

interface FilteredIndexData {
  index: THREE.BufferAttribute;
  groups: Array<{ start: number; count: number; materialIndex: number }>;
}

function buildFilteredIndex(
  geometry: THREE.BufferGeometry,
  bindMatrix: THREE.Matrix4,
  keepTriangle: (centroidY: number) => boolean,
): FilteredIndexData {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const srcIndex = geometry.getIndex();
  const srcGroups = geometry.groups.length > 0
    ? geometry.groups
    : [{ start: 0, count: srcIndex ? srcIndex.count : posAttr.count, materialIndex: 0 }];

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const outIndices: number[] = [];
  const outGroups: Array<{ start: number; count: number; materialIndex: number }> = [];

  for (const group of srcGroups) {
    const groupStart = outIndices.length;
    const end = group.start + group.count;
    for (let i = group.start; i + 2 < end; i += 3) {
      const i0 = srcIndex ? srcIndex.getX(i) : i;
      const i1 = srcIndex ? srcIndex.getX(i + 1) : i + 1;
      const i2 = srcIndex ? srcIndex.getX(i + 2) : i + 2;
      vA.fromBufferAttribute(posAttr, i0).applyMatrix4(bindMatrix);
      vB.fromBufferAttribute(posAttr, i1).applyMatrix4(bindMatrix);
      vC.fromBufferAttribute(posAttr, i2).applyMatrix4(bindMatrix);
      const cy = (vA.y + vB.y + vC.y) / 3;
      if (keepTriangle(cy)) {
        outIndices.push(i0, i1, i2);
      }
    }
    const groupCount = outIndices.length - groupStart;
    if (groupCount > 0) {
      outGroups.push({ start: groupStart, count: groupCount, materialIndex: group.materialIndex ?? 0 });
    }
  }

  const useUint32 = posAttr.count > 65535;
  const typed = useUint32 ? new Uint32Array(outIndices) : new Uint16Array(outIndices);
  return {
    index: new THREE.BufferAttribute(typed, 1),
    groups: outGroups,
  };
}

function computeBindYBounds(geometry: THREE.BufferGeometry, bindMatrix: THREE.Matrix4): { minY: number; maxY: number } {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(bindMatrix);
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  return { minY, maxY };
}

function normalizeNativeHeadMaterial(meshName: string, mat: THREE.Material, wireframe: boolean, showWallhack: boolean) {
  const m = mat as THREE.MeshStandardMaterial;
  const matName = (m.name || '').toLowerCase();
  const mName = meshName.toLowerCase();

  if (mName.includes('lash') || matName.includes('lash')) {
    m.transparent = false;
    m.alphaTest = 0.35;
    m.depthWrite = !showWallhack;
    m.side = THREE.DoubleSide;
    m.metalness = 0;
    m.roughness = 0.85;
  } else if (mName.includes('eye2') || matName.includes('eye2')) {
    m.visible = true;
    m.transparent = true;
    m.depthWrite = false;
    m.alphaTest = 0;
    m.metalness = 0;
    m.roughness = 0.05;
  } else if (mName.includes('eye') || matName.includes('eye')) {
    m.visible = true;
    m.transparent = false;
    m.depthWrite = !showWallhack;
    m.alphaTest = 0;
    m.metalness = 0;
    m.roughness = 0.3;
  } else {
    m.transparent = false;
    m.alphaTest = 0;
    m.depthWrite = !showWallhack;
    m.metalness = 0;
    m.metalnessMap = null;
    m.roughness = 0.65;
    m.roughnessMap = null;
  }

  m.depthTest = !showWallhack;
  if ('wireframe' in m) {
    m.wireframe = wireframe;
  }
  m.needsUpdate = true;
}

interface CharacterNativeHeadSwapProps {
  laraScene: THREE.Object3D;
  shadows: boolean;
  showWallhack: boolean;
  wireframe: boolean;
}

export function CharacterNativeHeadSwap({
  laraScene,
  shadows,
  showWallhack,
  wireframe,
}: CharacterNativeHeadSwapProps) {
  const { scene: nativeScene } = useGLTFClone(NATIVE_LARA_PATH, true);
  const containerName = 'lara_native_head_swap';

  useLayoutEffect(() => {
    if (!nativeScene || !laraScene) return;

    // 1. Collect target skeleton bones on the MakeHuman character
    const targetBonesByName = new Map<string, THREE.Bone>();
    laraScene.traverse((obj) => {
      if ((obj as THREE.Bone).isBone && obj.name) {
        targetBonesByName.set(obj.name, obj as THREE.Bone);
        const orig = obj.userData?.originalBoneName;
        if (typeof orig === 'string' && orig) {
          targetBonesByName.set(orig, obj as THREE.Bone);
        }
      }
    });

    const resolveTargetBone = (mixamoBase: string): THREE.Bone => {
      const resolved = resolveTargetBoneName(laraScene, mixamoBase);
      const bone = resolved ? targetBonesByName.get(resolved) : undefined;
      if (!bone) {
        throw new Error(`Missing target bone "${mixamoBase}" for Lara Native head swap`);
      }
      return bone;
    };

    const restInverseCache = new Map<THREE.Bone, THREE.Matrix4>();
    const getRestInverse = (bone: THREE.Bone): THREE.Matrix4 => {
      let inv = restInverseCache.get(bone);
      if (!inv) {
        inv = computeRestMatrixInRoot(bone, laraScene).invert();
        restInverseCache.set(bone, inv);
      }
      return inv.clone();
    };

    // 2. Mask MakeHuman head triangles above mid-neck cut plane (non-destructive index swap)
    const maskedTargets: Array<{
      geometry: THREE.BufferGeometry;
      origIndex: THREE.BufferAttribute | null;
      origGroups: Array<{ start: number; count: number; materialIndex?: number }>;
    }> = [];

    laraScene.traverse((obj) => {
      const skinned = obj as THREE.SkinnedMesh;
      if (!skinned.isSkinnedMesh) return;
      if (skinned.userData?.isCustomClothing || skinned.userData?.isNativeHeadSwap || skinned.userData?.isWigRoot) return;
      const geom = skinned.geometry;
      const { minY, maxY } = computeBindYBounds(geom, skinned.bindMatrix);
      const height = maxY - minY;
      if (height < 0.5) return;

      const cutY = minY + height * TARGET_HEAD_CUT_RATIO;
      const origIndex = geom.getIndex();
      const origGroups = geom.groups.map(g => ({ ...g }));
      const filtered = buildFilteredIndex(geom, skinned.bindMatrix, (cy) => cy < cutY);
      geom.setIndex(filtered.index);
      geom.clearGroups();
      for (const g of filtered.groups) {
        geom.addGroup(g.start, g.count, g.materialIndex);
      }
      maskedTargets.push({ geometry: geom, origIndex, origGroups });
    });

    // 3. Extract and rebind Lara Native head meshes (face, eyes, eye2, lashes + upper neck/occiput of body_nude_torso)
    const targetParent = laraScene.getObjectByName('Armature') ?? laraScene;
    const container = new THREE.Group();
    container.name = containerName;
    container.userData.isNativeHeadSwapRoot = true;

    const nativeMeshes: Array<{ mesh: THREE.SkinnedMesh; origParent: THREE.Object3D | null }> = [];
    nativeScene.traverse((obj) => {
      const skinned = obj as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh && isNativeHeadPart(skinned)) {
        nativeMeshes.push({ mesh: skinned, origParent: skinned.parent });
      }
    });

    const createdSkeletons: THREE.Skeleton[] = [];
    const replacedGeometries: Array<{ mesh: THREE.SkinnedMesh; orig: THREE.BufferGeometry; clone: THREE.BufferGeometry }> = [];
    const boundSkeletons = new Map<THREE.Skeleton, THREE.Skeleton>();

    // Determine Lara Native full height from standard 1.734m reference
    const nativeNeckKeepY = 1.734 * NATIVE_NECK_KEEP_RATIO;

    for (const { mesh } of nativeMeshes) {
      if (isNativeTorsoPart(mesh)) {
        const origGeom = mesh.geometry;
        const clonedGeom = origGeom.clone();
        const filtered = buildFilteredIndex(clonedGeom, mesh.bindMatrix, (cy) => cy >= nativeNeckKeepY);
        if (filtered.index.count === 0) {
          clonedGeom.dispose();
          continue;
        }
        clonedGeom.setIndex(filtered.index);
        clonedGeom.clearGroups();
        for (const g of filtered.groups) {
          clonedGeom.addGroup(g.start, g.count, g.materialIndex);
        }
        mesh.geometry = clonedGeom;
        replacedGeometries.push({ mesh, orig: origGeom, clone: clonedGeom });
      }

      const oldSkeleton = mesh.skeleton;
      let bound = boundSkeletons.get(oldSkeleton);
      if (!bound) {
        const mappedBones: THREE.Bone[] = [];
        const mappedInverses: THREE.Matrix4[] = [];
        oldSkeleton.bones.forEach((bone) => {
          const mixamoBase = mapNativeHeadBoneToMixamo(bone.name);
          const targetBone = resolveTargetBone(mixamoBase);
          mappedBones.push(targetBone);
          mappedInverses.push(getRestInverse(targetBone));
        });
        bound = new THREE.Skeleton(mappedBones, mappedInverses);
        boundSkeletons.set(oldSkeleton, bound);
        createdSkeletons.push(bound);
      }

      mesh.bind(bound, mesh.bindMatrix.clone());
      mesh.userData.isNativeHeadSwap = true;
      mesh.userData.isHeadPart = true;
      mesh.layers.set(LAYER_WALKER);
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      mesh.frustumCulled = true;
      enableAnimatedFrustumCulling(mesh);

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat) normalizeNativeHeadMaterial(mesh.name, mat, wireframe, showWallhack);
      }

      container.add(mesh);
    }

    targetParent.add(container);

    return () => {
      targetParent.remove(container);
      for (const { mesh, origParent } of nativeMeshes) {
        if (mesh.parent === container) {
          container.remove(mesh);
          origParent?.add(mesh);
        }
      }
      for (const entry of replacedGeometries) {
        entry.mesh.geometry = entry.orig;
        entry.clone.dispose();
      }
      for (const skel of createdSkeletons) {
        skel.dispose();
      }
      for (const target of maskedTargets) {
        target.geometry.setIndex(target.origIndex);
        target.geometry.clearGroups();
        for (const g of target.origGroups) {
          target.geometry.addGroup(g.start, g.count, g.materialIndex);
        }
      }
    };
  }, [nativeScene, laraScene, containerName]);

  // Update shadows / wallhack / wireframe live without rebinding skeleton
  useLayoutEffect(() => {
    const container = laraScene.getObjectByName(containerName);
    if (!container) return;
    container.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat) normalizeNativeHeadMaterial(mesh.name, mat, wireframe, showWallhack);
      }
    });
  }, [laraScene, containerName, shadows, showWallhack, wireframe]);

  // Dispose cloned materials on unmount
  useLayoutEffect(() => {
    return () => {
      if (!nativeScene) return;
      nativeScene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) mat?.dispose();
      });
    };
  }, [nativeScene]);

  return null;
}
