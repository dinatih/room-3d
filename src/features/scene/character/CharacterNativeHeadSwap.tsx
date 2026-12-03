/**
 * CharacterNativeHeadSwap.tsx — Remplace à la volée la tête d'un modèle MakeHuman
 * (Astra ou Gemini) par la tête complète de Lara Native
 * (visage, yeux, cornée, cils, haut du cou / occiput), skinnée sur les os Neck/Head du rig cible.
 */
import { useLayoutEffect } from 'react';
import * as THREE from 'three';
import { LAYER_WALKER } from '@config';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { enableAnimatedFrustumCulling } from '../utils/animatedFrustumCulling';
import { bodyRigBonesByName } from '../characterParts';
import { clearTargetBoneNameCache, resolveTargetBoneName } from '../retargeting/boneResolver';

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
 * Couture cou/tête sans marche ni dents de scie :
 * - On conforme doucement le cou MakeHuman (83,2 % -> 86,1 %) vers la section exacte du cou Lara Native
 *   et on aplatit proprement son bord supérieur à 86,1 % (~1,493 m), rentré de ~1,4 mm sous le manchon natif.
 * - On conserve le manchon cou + occiput de Lara Native au-dessus de 84,5 % (~1,465 m) avec un fondu
 *   d'opacité (vertex RGBA alpha 0 -> 1 de 1,468 m à 1,491 m) pour une transition continue de teinte et d'ombre.
 */
const NATIVE_NECK_KEEP_RATIO = 0.845;
const TARGET_HEAD_CUT_RATIO = 0.861;
const TARGET_NECK_BLEND_START_RATIO = 0.832;
const NATIVE_NECK_CENTER_X = 0.0020;
const NATIVE_NECK_CENTER_Z = -0.0098;
const NATIVE_NECK_RADIUS_X = 0.0405;
const NATIVE_NECK_RADIUS_Z = 0.0389;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Position de repos de l'os head_neck_upper de Lara Native (mètres, Y-up, +Z avant).
 * Permet de recaler les perruques attachées à mixamorig:Head sur la tête Lara Native greffée.
 */
export const NATIVE_HEAD_REST_POS: readonly [number, number, number] = [0.0022, 1.5054, -0.0011];

export function getNativeHeadWigOffset(head: THREE.Object3D, root: THREE.Object3D): [number, number, number] {
  const rest = computeRestMatrixInRoot(head, root);
  return new THREE.Vector3(...NATIVE_HEAD_REST_POS).applyMatrix4(rest.invert()).toArray();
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

function isNativeFacialBone(boneName: string): boolean {
  if (!boneName.startsWith('head_')) return false;
  if (boneName === 'head_neck_upper' || boneName === 'head_neck_lower') return false;
  if (boneName.includes('hair') || boneName.includes('ponytail')) return false;
  return true;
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

function conformTargetNeckToNative(
  geometry: THREE.BufferGeometry,
  bindMatrix: THREE.Matrix4,
  minY: number,
  height: number,
  cutY: number,
) {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const invBind = bindMatrix.clone().invert();
  const v = new THREE.Vector3();
  const startY = minY + height * TARGET_NECK_BLEND_START_RATIO;
  const fullY = minY + height * 0.858;
  const tuckStartY = minY + height * 0.852;
  const scaleFactor = height / 1.734;
  const cx = NATIVE_NECK_CENTER_X * scaleFactor;
  const cz = NATIVE_NECK_CENTER_Z * scaleFactor;
  const rx = NATIVE_NECK_RADIUS_X * scaleFactor;
  const rz = NATIVE_NECK_RADIUS_Z * scaleFactor;
  let modified = false;

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(bindMatrix);
    if (v.y < startY) continue;
    const dx = v.x - cx;
    const dz = v.z - cz;
    if (Math.abs(dx) > 0.085 * scaleFactor || Math.abs(dz) > 0.085 * scaleFactor) continue;

    // Aplatit les sommets au-dessus de cutY (triangles à cheval) sur un anneau horizontal propre
    if (v.y > cutY) {
      v.y = cutY;
    }

    const t = smoothstep(startY, fullY, v.y);
    const rEll = Math.hypot(dx / rx, dz / rz);
    if (rEll > 0.25) {
      const tuck = 1.0 - 0.04 * smoothstep(tuckStartY, cutY, v.y);
      const scale = (1 - t) + t * (tuck / rEll);
      v.x = cx + dx * scale;
      v.z = cz + dz * scale;
    }

    v.applyMatrix4(invBind);
    posAttr.setXYZ(i, v.x, v.y, v.z);
    modified = true;
  }

  if (modified) {
    posAttr.needsUpdate = true;
    geometry.computeVertexNormals();
  }
}

function applyNativeNeckFeatherSleeve(
  geometry: THREE.BufferGeometry,
  bindMatrix: THREE.Matrix4,
) {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const invBind = bindMatrix.clone().invert();
  const v = new THREE.Vector3();
  const colors = new Float32Array(posAttr.count * 4);
  const fadeStartY = 1.468;
  const fadeEndY = 1.491;

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(bindMatrix);
    const alpha = smoothstep(fadeStartY, fadeEndY, v.y);
    colors[i * 4] = 1;
    colors[i * 4 + 1] = 1;
    colors[i * 4 + 2] = 1;
    colors[i * 4 + 3] = alpha;

    // Micro-décalage radial (+0,7 mm dans la bande de fondu) pour éliminer tout z-fighting sur le cou
    if (v.y >= 1.460 && v.y < fadeEndY) {
      const dx = v.x - NATIVE_NECK_CENTER_X;
      const dz = v.z - NATIVE_NECK_CENTER_Z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-4) {
        const lift = 0.0007 * (1 - smoothstep(1.482, fadeEndY, v.y));
        v.x += (dx / len) * lift;
        v.z += (dz / len) * lift;
        v.applyMatrix4(invBind);
        posAttr.setXYZ(i, v.x, v.y, v.z);
      }
    }
  }

  posAttr.needsUpdate = true;
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
}

function normalizeNativeHeadMaterial(meshName: string, mat: THREE.Material, wireframe: boolean, showWallhack: boolean, isFeatheredNeck = false) {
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
    m.color.setHex(0xffffff);
    m.emissive.setHex(0x000000);
    m.metalness = 0;
    m.roughness = 0.05;
    if ('transmission' in m) (m as THREE.MeshPhysicalMaterial).transmission = 0;
  } else if (mName.includes('eye') || matName.includes('eye')) {
    m.visible = true;
    m.transparent = false;
    m.depthWrite = !showWallhack;
    m.alphaTest = 0;
    m.color.setHex(0xffffff);
    m.emissive.setHex(0x000000);
    m.metalness = 0;
    m.roughness = 0.3;
  } else {
    m.transparent = isFeatheredNeck && !wireframe;
    m.vertexColors = isFeatheredNeck && !wireframe;
    m.alphaTest = 0;
    m.depthWrite = isFeatheredNeck && !wireframe ? false : !showWallhack;
    m.side = THREE.FrontSide;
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
  onRigChanged?: () => void;
}

export function CharacterNativeHeadSwap({
  laraScene,
  shadows,
  showWallhack,
  wireframe,
  onRigChanged,
}: CharacterNativeHeadSwapProps) {
  const { scene: nativeScene } = useGLTFClone(NATIVE_LARA_PATH, true);
  const containerName = 'lara_native_head_swap';

  useLayoutEffect(() => {
    if (!nativeScene || !laraScene) return;

    // 1. Collect target skeleton bones on the MakeHuman character
    const targetBonesByName = bodyRigBonesByName(laraScene);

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

    // 1b. Clone Lara Native's rigged facial bone subtree (eyes, eyelids, eyebrows, jaw, cheeks, lips)
    // and mount it under target mixamorig:Head so Sims 4 facial expressions animate the swapped face.
    nativeScene.updateMatrixWorld(true);
    laraScene.updateMatrixWorld(true);
    const targetHead = resolveTargetBone('Head') as THREE.Bone & {
      restWorldQuaternion?: THREE.Quaternion;
    };
    const nativeHeadBone = nativeScene.getObjectByName('head_neck_upper');
    const nativeRootInv = nativeScene.matrixWorld.clone().invert();
    const clonedFacialBones = new Map<string, THREE.Bone>();
    const mountedTopFacialBones: THREE.Bone[] = [];

    if (nativeHeadBone) {
      const targetHeadRestMat = computeRestMatrixInRoot(targetHead, laraScene);
      const targetHeadRestWorldQ = targetHead.restWorldQuaternion
        ? targetHead.restWorldQuaternion.clone()
        : targetHead.getWorldQuaternion(new THREE.Quaternion());

      const mountFacialSubtree = (
        srcNode: THREE.Object3D,
        targetParentBone: THREE.Bone,
        parentRestMatInRoot: THREE.Matrix4,
        parentRestWorldQ: THREE.Quaternion,
      ) => {
        for (const child of srcNode.children) {
          if (!(child as THREE.Bone).isBone || !isNativeFacialBone(child.name)) continue;
          const srcRestMatInRoot = nativeRootInv.clone().multiply(child.matrixWorld);
          const localMat = parentRestMatInRoot.clone().invert().multiply(srcRestMatInRoot);
          const pos = new THREE.Vector3();
          const quat = new THREE.Quaternion();
          const scale = new THREE.Vector3();
          localMat.decompose(pos, quat, scale);

          const cloned = new THREE.Bone() as THREE.Bone & {
            defaultPosition?: THREE.Vector3;
            restLocalQuaternion?: THREE.Quaternion;
            restWorldQuaternion?: THREE.Quaternion;
            restWorldPosition?: THREE.Vector3;
          };
          cloned.name = child.name;
          cloned.position.copy(pos);
          cloned.quaternion.copy(quat);
          cloned.scale.copy(scale);
          cloned.defaultPosition = pos.clone();
          cloned.restLocalQuaternion = quat.clone();
          cloned.restWorldQuaternion = parentRestWorldQ.clone().multiply(quat).normalize();
          cloned.restWorldPosition = new THREE.Vector3()
            .setFromMatrixPosition(srcRestMatInRoot)
            .applyMatrix4(laraScene.matrixWorld);
          cloned.userData.restPos = pos.clone();
          cloned.userData.restQuat = quat.clone();
          cloned.userData.restScale = scale.clone();

          targetParentBone.add(cloned);
          if (targetParentBone === targetHead) {
            mountedTopFacialBones.push(cloned);
          }
          clonedFacialBones.set(cloned.name, cloned);
          restInverseCache.set(cloned, srcRestMatInRoot.clone().invert());

          mountFacialSubtree(child, cloned, srcRestMatInRoot, cloned.restWorldQuaternion);
        }
      };

      mountFacialSubtree(nativeHeadBone, targetHead, targetHeadRestMat, targetHeadRestWorldQ);
    }

    // 2. Mask MakeHuman head triangles above mid-neck cut plane (non-destructive index swap)
    const maskedTargets: Array<{ mesh: THREE.SkinnedMesh; original: THREE.BufferGeometry }> = [];

    laraScene.traverse((obj) => {
      const skinned = obj as THREE.SkinnedMesh;
      if (!skinned.isSkinnedMesh) return;
      if (skinned.userData?.isCustomClothing || skinned.userData?.isNativeHeadSwap || skinned.userData?.isCustomHair) return;
      const geom = skinned.geometry;
      const { minY, maxY } = computeBindYBounds(geom, skinned.bindMatrix);
      const height = maxY - minY;
      if (height < 0.5) return;

      const cutY = minY + height * TARGET_HEAD_CUT_RATIO;
      const filtered = buildFilteredIndex(geom, skinned.bindMatrix, (cy) => cy < cutY);
      const masked = geom.clone();
      masked.setIndex(filtered.index);
      masked.clearGroups();
      for (const g of filtered.groups) masked.addGroup(g.start, g.count, g.materialIndex);
      conformTargetNeckToNative(masked, skinned.bindMatrix, minY, height, cutY);
      maskedTargets.push({ mesh: skinned, original: geom });
      skinned.geometry = masked;
    });

    // 3. Extract and rebind Lara Native head meshes (face, eyes, eye2, lashes + upper neck/occiput of body_nude_torso)
    const targetParent = laraScene.children.find(child => child.name === 'Armature') ?? laraScene;
    const container = new THREE.Group();
    container.name = containerName;
    container.userData.isNativeHeadSwapRoot = true;

    const nativeMeshes: Array<{ mesh: THREE.SkinnedMesh; origParent: THREE.Object3D | null; originalRig: THREE.Skeleton }> = [];
    nativeScene.traverse((obj) => {
      const skinned = obj as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh && isNativeHeadPart(skinned)) {
        nativeMeshes.push({ mesh: skinned, origParent: skinned.parent, originalRig: skinned.skeleton });
      }
    });

    const createdSkeletons: THREE.Skeleton[] = [];
    const replacedGeometries: Array<{ mesh: THREE.SkinnedMesh; orig: THREE.BufferGeometry; clone: THREE.BufferGeometry }> = [];
    const boundSkeletons = new Map<THREE.Skeleton, THREE.Skeleton>();

    // Determine Lara Native full height from standard 1.734m reference
    const nativeNeckKeepY = 1.734 * NATIVE_NECK_KEEP_RATIO;

    for (const { mesh } of nativeMeshes) {
      const featheredNeck = isNativeTorsoPart(mesh);
      if (featheredNeck) {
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
        applyNativeNeckFeatherSleeve(clonedGeom, mesh.bindMatrix);
        mesh.geometry = clonedGeom;
        replacedGeometries.push({ mesh, orig: origGeom, clone: clonedGeom });
      }

      const oldSkeleton = mesh.skeleton;
      let bound = boundSkeletons.get(oldSkeleton);
      if (!bound) {
        const mappedBones: THREE.Bone[] = [];
        const mappedInverses: THREE.Matrix4[] = [];
        oldSkeleton.bones.forEach((bone) => {
          const facialBone = clonedFacialBones.get(bone.name);
          if (facialBone) {
            mappedBones.push(facialBone);
            mappedInverses.push(getRestInverse(facialBone));
            return;
          }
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

      mesh.userData.isFeatheredNeckSleeve = featheredNeck;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat) normalizeNativeHeadMaterial(mesh.name, mat, wireframe, showWallhack, featheredNeck);
      }

      container.add(mesh);
    }

    targetParent.add(container);
    if (mountedTopFacialBones.length > 0) {
      clearTargetBoneNameCache(laraScene);
      onRigChanged?.();
    }

    return () => {
      targetParent.remove(container);
      for (const bone of mountedTopFacialBones) {
        bone.parent?.remove(bone);
      }
      if (mountedTopFacialBones.length > 0) {
        clearTargetBoneNameCache(laraScene);
        onRigChanged?.();
      }
      for (const { mesh, origParent, originalRig } of nativeMeshes) {
        if (mesh.parent === container) {
          mesh.skeleton = originalRig;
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
      for (const { mesh, original } of maskedTargets) {
        mesh.geometry.dispose();
        mesh.geometry = original;
      }
    };
  }, [nativeScene, laraScene, containerName, onRigChanged]);

  // Update shadows / wallhack / wireframe live without rebinding skeleton
  useLayoutEffect(() => {
    const container = laraScene.getObjectByName(containerName);
    if (!container) return;
    container.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      const featheredNeck = Boolean(mesh.userData?.isFeatheredNeckSleeve);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat) normalizeNativeHeadMaterial(mesh.name, mat, wireframe, showWallhack, featheredNeck);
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
