/**
 * CharacterClothing.tsx — Charge un vêtement GLB sur mesure pour Lara
 * et lie chaque SkinnedMesh aux os vivants de son squelette Three.js.
 */
import { useLayoutEffect } from 'react';
import * as THREE from 'three';
import { LAYER_WALKER } from '@config';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { enableAnimatedFrustumCulling } from '../utils/animatedFrustumCulling';
import { fitAstraGarment } from './fitAstraGarment';
import { bodyRigBonesByName } from '../characterParts';
import { resolveTargetBoneName } from '../retargeting/boneResolver';
import {
  type LaraClothing,
  type LaraExtraClothingId,
  type LaraHoodieZip,
  resolveLaraGarmentGlbPath,
} from './laraOutfits';

export type CustomLaraClothingId = LaraClothing | LaraExtraClothingId;

const NATIVE_TO_MIXAMO_GARMENT_BONE: Record<string, string> = {
  root_ground: 'Hips',
  root_hips: 'Hips',
  pelvis: 'Hips',
  spine_lower: 'Spine',
  spine_upper: 'Spine2',
  breast_left_base: 'Spine2',
  breast_right_base: 'Spine2',
  head_neck_lower: 'Neck',
  head_neck_upper: 'Head',
  glasses: 'Head',
  leg_left_thigh: 'LeftUpLeg',
  leg_left_knee: 'LeftLeg',
  leg_left_ankle: 'LeftFoot',
  leg_left_toes: 'LeftToeBase',
  leg_right_thigh: 'RightUpLeg',
  leg_right_knee: 'RightLeg',
  leg_right_ankle: 'RightFoot',
  leg_right_toes: 'RightToeBase',
  arm_left_shoulder_2: 'LeftArm',
  arm_left_elbow: 'LeftForeArm',
  arm_left_wrist: 'LeftHand',
  weapon_left: 'LeftHand',
  arm_right_shoulder_2: 'RightArm',
  arm_right_elbow: 'RightForeArm',
  arm_right_wrist: 'RightHand',
  weapon_right: 'RightHand',
};

const FINGER_TYPE_BY_INDEX = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;
const FINGER_SEG_BY_LETTER: Record<string, string> = { a: '1', b: '2', c: '3' };

function mapGarmentBoneToMixamoBase(boneName: string): string | null {
  if (NATIVE_TO_MIXAMO_GARMENT_BONE[boneName]) return NATIVE_TO_MIXAMO_GARMENT_BONE[boneName];
  if (boneName.startsWith('head_')) return 'Head';
  const fingerMatch = boneName.match(/^arm_(left|right)_finger_([1-5])([abc])$/);
  if (fingerMatch) {
    const side = fingerMatch[1] === 'left' ? 'Left' : 'Right';
    const finger = FINGER_TYPE_BY_INDEX[Number(fingerMatch[2]) - 1];
    const seg = FINGER_SEG_BY_LETTER[fingerMatch[3]];
    return `${side}Hand${finger}${seg}`;
  }
  return null;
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

interface CharacterClothingProps {
  clothingId: CustomLaraClothingId;
  hoodieZip?: LaraHoodieZip;
  laraScene: THREE.Object3D;
  shadows: boolean;
  showWallhack: boolean;
  wireframe: boolean;
  visible?: boolean;
  bottomId?: LaraClothing;
  fitBody?: THREE.SkinnedMesh;
  classic?: number;
}

export function CharacterClothing({
  clothingId,
  hoodieZip = 'closed',
  laraScene,
  shadows,
  showWallhack,
  wireframe,
  visible = true,
  bottomId,
  fitBody,
  classic = 0,
}: CharacterClothingProps) {
  const modelPath = resolveLaraGarmentGlbPath(clothingId, hoodieZip);
  if (!modelPath) {
    throw new Error(`No GLB path registered for Lara clothing "${clothingId}"`);
  }
  const { scene: garmentScene } = useGLTFClone(modelPath, true);
  const containerName = `lara_custom_clothing_${clothingId}`;

  useLayoutEffect(() => {
    if (!garmentScene || !laraScene) return;

    const laraBonesByName = bodyRigBonesByName(laraScene);

    const targetParent = laraScene.children.find(child => child.name === 'Armature') ?? laraScene;
    const container = new THREE.Group();
    container.name = containerName;
    container.userData.isCustomClothingRoot = true;
    container.visible = visible;

    const garmentArmature = garmentScene.getObjectByName('Armature') ?? garmentScene;
    const attachments = garmentArmature.children.filter(
      (child) => !(child as THREE.Bone).isBone,
    );

    const boundSkeletons = new Map<THREE.Skeleton, THREE.Skeleton>();
    const originals = new Map<THREE.SkinnedMesh, { geometry: THREE.BufferGeometry; skeleton: THREE.Skeleton }>();
    const createdSkeletons: THREE.Skeleton[] = [];
    const restInverseCache = new Map<THREE.Bone, THREE.Matrix4>();

    const getRestInverse = (targetBone: THREE.Bone): THREE.Matrix4 => {
      let inv = restInverseCache.get(targetBone);
      if (!inv) {
        inv = computeRestMatrixInRoot(targetBone, laraScene).invert();
        restInverseCache.set(targetBone, inv);
      }
      return inv.clone();
    };

    for (const attachment of attachments) {
      attachment.traverse((node) => {
        if ((node as THREE.SkinnedMesh).isSkinnedMesh) {
          const skinned = node as THREE.SkinnedMesh;
          const oldSkeleton = skinned.skeleton;
          originals.set(skinned, { geometry: skinned.geometry, skeleton: oldSkeleton });
          if (fitBody) {
            skinned.geometry = fitAstraGarment(skinned, fitBody);
            skinned.updateMorphTargets();
          }
          let bound = fitBody?.skeleton ?? boundSkeletons.get(oldSkeleton);
          if (!bound) {
            const mappedBones: THREE.Bone[] = [];
            const mappedInverses: THREE.Matrix4[] = [];
            oldSkeleton.bones.forEach((bone, index) => {
              const direct = laraBonesByName.get(bone.name);
              if (direct) {
                mappedBones.push(direct);
                mappedInverses.push(oldSkeleton.boneInverses[index].clone());
                return;
              }
              const mixamoBase = mapGarmentBoneToMixamoBase(bone.name);
              const resolvedName = mixamoBase ? resolveTargetBoneName(laraScene, mixamoBase) : null;
              const target = resolvedName ? laraBonesByName.get(resolvedName) : undefined;
              if (!target) {
                throw new Error(`Missing bone "${bone.name}" on Lara armature for clothing "${clothingId}"`);
              }
              mappedBones.push(target);
              mappedInverses.push(getRestInverse(target));
            });
            bound = new THREE.Skeleton(mappedBones, mappedInverses);
            boundSkeletons.set(oldSkeleton, bound);
            createdSkeletons.push(bound);
          }
          skinned.bind(bound, skinned.bindMatrix.clone());
          skinned.frustumCulled = true;
          enableAnimatedFrustumCulling(skinned);
        }

        if ((node as THREE.Mesh).isMesh) {
          const mesh = node as THREE.Mesh;
          mesh.userData.isCustomClothing = true;
          mesh.layers.set(LAYER_WALKER);
          mesh.castShadow = shadows;
          mesh.receiveShadow = shadows;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            if (!mat) continue;
            mat.depthTest = !showWallhack;
            mat.depthWrite = showWallhack ? false : !mat.transparent;
            if ('wireframe' in mat) {
              (mat as THREE.MeshStandardMaterial).wireframe = wireframe;
            }
          }
        }
      });

      container.add(attachment);
    }

    targetParent.add(container);

    return () => {
      targetParent.remove(container);
      for (const attachment of attachments) {
        container.remove(attachment);
        garmentArmature.add(attachment);
      }
      for (const [mesh, source] of originals) {
        mesh.skeleton = source.skeleton;
        if (mesh.geometry !== source.geometry) {
          mesh.geometry.dispose();
          mesh.geometry = source.geometry;
          mesh.updateMorphTargets();
        }
      }
      for (const skel of createdSkeletons) {
        skel.dispose();
      }
    };
  }, [garmentScene, laraScene, clothingId, containerName, visible, fitBody]);

  useLayoutEffect(() => {
    if (!fitBody) return;
    laraScene.getObjectByName(containerName)?.traverse(node => {
      const mesh = node as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh && mesh.morphTargetInfluences) mesh.morphTargetInfluences[0] = classic;
    });
  }, [fitBody, laraScene, containerName, garmentScene, classic, visible]);

  // Mettre à jour les propriétés de rendu (ombres, wallhack, wireframe) sans ré-attacher le squelette
  useLayoutEffect(() => {
    const container = laraScene.getObjectByName(containerName);
    if (!container) return;
    container.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) {
        const mesh = node as THREE.Mesh;
        mesh.castShadow = shadows;
        mesh.receiveShadow = shadows;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (!mat) continue;
          mat.depthTest = !showWallhack;
          mat.depthWrite = showWallhack ? false : !mat.transparent;
          if ('wireframe' in mat) {
            (mat as THREE.MeshStandardMaterial).wireframe = wireframe;
          }
        }
      }
    });
  }, [laraScene, containerName, shadows, showWallhack, wireframe]);

  // Covered fabric is omitted under the native short, whose source surface
  // intersects the reconstructed body underneath the waistband.
  useLayoutEffect(() => {
    if (clothingId !== 'body-native-red') return;
    const gusset = laraScene.getObjectByName(containerName)?.getObjectByName('native_body_gusset');
    if (!gusset) throw new Error('Native red body is missing its gusset section');
    gusset.visible = bottomId !== 'native';
  }, [laraScene, garmentScene, containerName, clothingId, bottomId, visible]);

  // Libérer uniquement les matériaux clonés par ownMaterials=true au démontage
  useLayoutEffect(() => {
    return () => {
      if (!garmentScene) return;
      garmentScene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) mat?.dispose();
      });
    };
  }, [garmentScene]);

  return null;
}
