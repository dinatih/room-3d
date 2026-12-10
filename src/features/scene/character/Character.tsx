import { Suspense, useCallback, useRef, useLayoutEffect, useEffect, useMemo, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGLTFClone } from '../useGLTFClone';
import { enableAnimatedFrustumCulling } from '../utils/animatedFrustumCulling';
import { mergeLaraPairs } from './mergeLaraPairs';
import { useLaraShadowBatching } from './useLaraShadowBatching';
import { useSceneStore } from '../store/useSceneStore';
import { Wig, HAIR_COLORS } from '../items/Wig';
import { CharacterPendant, type CharacterPendantHandle } from './CharacterPendant';
import { CharacterBaseballCap } from './CharacterBaseballCap';
import { CharacterClothing } from './CharacterClothing';
import { CharacterNativeHeadSwap, getNativeHeadWigOffset } from './CharacterNativeHeadSwap';
import { resolveLaraGarmentGlbPath } from './laraOutfits';
import { applyLaraVariantStyles, disposeLaraVariantMaterials, applyLaraRealisticTextures } from '../LaraVariants';
import { LARA_ASTRA, findCharacter } from '../characterConfig';
import { buildHairChain } from '../retargeting';
import { retargetH2FromAurig } from '../retargeting/unitreeH2Retarget';
import { extractCharacterParts, applyClothingAndAccessoriesVisibility, applyRenderProperties, normalizeNonLaraCharacterMaterials } from '../characterParts';
import { SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import type { CharacterProps } from './characterTypes';
import { CharacterShadow } from './CharacterShadow';
import { GroundPoint } from './GroundPoint';
import { useCharacterFrame } from './CharacterRuntimeProvider';
import { useCharacterPhysics } from './useCharacterPhysics';
import { captureAnimationRig, restoreAnimationRig } from './animationSerialization';
import { createAurigPoseBinder } from './bindStudioSkinToAurig';
import {
  adaptClipToRootScale,
  computeAurigRootPosScale,
  createBreastPhysicsState,
  loadAurigGlb,
  loadSims4AurigClip,
  previewPlaybackTime,
  resolveSims4ClipName,
  stepBreastSpringPhysics,
  type BreastPhysicsState,
} from './sims4AurigRuntime';
import { useAnimPreviewStore } from '@features/inventory/useAnimPreviewStore';

function resetSceneSkeletonToRest(scene: THREE.Object3D): void {
  scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      (obj as THREE.SkinnedMesh).skeleton.pose();
    }
  });
}

export function Character({
  id, name, modelPath, isLara, targetHeight, variant,
  characterAnim = 't-pose', isPaused = false, previewPlayback,
  previewRig, renderPreviewSkin, previewMorph, previewOutfit: outfit,
  previewHaircut, previewHairColor, useNativeHead = false,
  previewPosition, previewRotationY = 0, instanceId,
  isAnimationMaster = false, externallyPosed = false,
  isRobot = false, resolveClipUrl,
  breastPhysics: breastPhysicsProp, breastIntensity: breastIntensityProp,
}: CharacterProps) {
  const isMakeHumanLara = id === LARA_ASTRA.id;
  const canWearLaraClothing = isLara || isMakeHumanLara;
  const haircut = isMakeHumanLara && (!previewHaircut || previewHaircut === 'original')
    ? 'hair_lara_native' : previewHaircut ?? (variant === 'helena' ? 'hair_111' : 'original');
  const hairColor = previewHairColor ?? (variant === 'helena' && haircut !== 'original' ? 'noir' : undefined);
  const rainbowHair = useRef<THREE.MeshStandardMaterial[]>([]);
  const showWallhack = useSceneStore(state => state.layers.wallhack);
  const showAccessories = useSceneStore(state => outfit?.accessories ?? state.layers.accessories ?? true);
  const laraPistols = useSceneStore(state => outfit?.laraPistols ?? state.layers.laraPistols ?? true);
  const laraTop = useSceneStore(state => outfit?.laraTop ?? state.layers.laraTop);
  const laraBottom = useSceneStore(state => outfit?.laraBottom ?? state.layers.laraBottom);
  const laraHoodieZip = useSceneStore(state => outfit?.laraHoodieZip ?? state.layers.laraHoodieZip);
  const laraShoes = useSceneStore(state => outfit?.laraShoes ?? state.layers.laraShoes ?? true);
  const laraSocks = useSceneStore(state => outfit?.laraSocks ?? state.layers.laraSocks ?? false);
  const laraSneakers = useSceneStore(state => outfit?.laraSneakers ?? state.layers.laraSneakers ?? false);
  const laraNeckBandana = useSceneStore(state => outfit?.laraNeckBandana ?? state.layers.laraNeckBandana ?? false);
  const laraWristBandana = useSceneStore(state => outfit?.laraWristBandana ?? state.layers.laraWristBandana ?? false);
  const laraGlasses = useSceneStore(state => outfit?.laraGlasses ?? state.layers.laraGlasses ?? true);
  const laraRealisticTextures = useSceneStore(state => state.layers.laraRealisticTextures ?? false);
  const characterShadows = useSceneStore(state => state.layers.characterShadows ?? true);
  const characterWireframe = useSceneStore(state => outfit?.characterWireframe ?? state.layers.characterWireframe ?? false);
  const storeBreastPhysics = useSceneStore(state => state.layers.breastPhysics ?? true);
  const storeBreastIntensity = useSceneStore(state => state.layers.breastIntensity ?? 1);
  const breastPhysicsEnabled = breastPhysicsProp ?? storeBreastPhysics;
  const breastIntensityValue = breastIntensityProp ?? storeBreastIntensity;
  const renderId = instanceId ?? `${id}:preview`;
  const { scene } = useGLTFClone(modelPath, true);
  const charLabel = name;
  useLayoutEffect(() => {
    if (!scene) return;
    scene.name = charLabel;
    scene.userData = {
      ...scene.userData,
      name: charLabel,
      itemName: charLabel,
      matchSourceFingerPose: isMakeHumanLara,
    };
    scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.userData = {
          ...child.userData,
          itemName: charLabel,
        };
        enableAnimatedFrustumCulling(child as THREE.Mesh);
        // Désactiver le raycast triangle par triangle sur les maillages haute résolution
        child.raycast = () => {};
      }
    });
  }, [scene, charLabel, isMakeHumanLara]);

  useEffect(() => () => {
    disposeLaraVariantMaterials(scene);
    scene.traverse(child => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach(material => material.dispose());
    });
  }, [scene]);

  // Extraction structurée des maillages et des os
  const parts = useMemo(() => {
    if (isLara) mergeLaraPairs(scene);
    return extractCharacterParts(scene);
  }, [scene, isLara]);
  const astraBody = useMemo(() => {
    if (id !== LARA_ASTRA.id) return;
    const body = parts.allRenderMeshes.find(({ mesh }) => mesh.morphTargetDictionary?.['Galbe Classic 2'] !== undefined)?.mesh;
    if (!(body instanceof THREE.SkinnedMesh)) throw new Error('Corps skinné Astra introuvable');
    return body;
  }, [id, parts]);
  const pendantTorso = useMemo(
    () => [...parts.torsoClothed, ...parts.torsoNude].map(part => part.mesh),
    [parts],
  );
  useLaraShadowBatching(scene, isLara);
  const pendantRef = useRef<CharacterPendantHandle>(null);
  const headBone = parts.bones.head;
  // Os de référence pour la position réelle de la tête (minimap) : Lara expose head_neck_upper
  const headRefBone = useMemo(
    () => (scene ? ((scene.getObjectByName('head_neck_upper') as THREE.Bone | null) ?? headBone) : null),
    [scene, headBone],
  );
  const { invalidate } = useThree();
  const [rigVersion, setRigVersion] = useState(0);
  const handleRigChanged = useCallback(() => setRigVersion(version => version + 1), []);
  const { hairChainRef, customHairChainRef, initPhysicsBones, updatePhysics } = useCharacterPhysics();
  const setWigBones = useCallback((bones: THREE.Bone[]) => {
    customHairChainRef.current = buildHairChain(bones);
  }, [customHairChainRef]);

  // Setup échelle, offsets hanches, physiques et matériaux
  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    scene.position.set(0, 0, 0);
    scene.rotation.set(0, 0, 0);
    scene.updateMatrixWorld(true);

    const baseHeight = isLara
      ? 173.4
      : (id === 'valby'
        ? 168.0
        : (findCharacter(id)?.height || 181.0));

    const scaleFactor = (targetHeight / baseHeight) * 100.0;
    scene.scale.set(scaleFactor, scaleFactor, scaleFactor);

    scene.updateMatrixWorld(true);

    initPhysicsBones(parts);

    scene.traverse((c: any) => {
      if (c.isBone && c.userData.restScale) {
        c.scale.copy(c.userData.restScale);
      }
    });

    if (parts.bones.hips) {
      const parent = scene.parent || scene;
      const hipsWorld = new THREE.Vector3();
      parts.bones.hips.getWorldPosition(hipsWorld);
      const hipsLocal = parent.worldToLocal(hipsWorld);
      scene.position.x -= hipsLocal.x;
      scene.position.z -= hipsLocal.z;
    }

    if (isLara) {
      if (variant) {
        applyLaraVariantStyles(scene, variant, false);
      }
      if (laraRealisticTextures) {
        applyLaraRealisticTextures(scene, true);
      }
    } else {
      normalizeNonLaraCharacterMaterials(scene, id);
    }

    hairChainRef.current = isLara ? buildHairChain(parts.bones.nativeHairBones) : [];
  }, [scene, parts, isLara, targetHeight, variant, id, laraRealisticTextures, initPhysicsBones, hairChainRef]);

  // Sims 4 auRig self-playback driver (used when not externally posed by a duo controller or Sims4ReferenceCharacter)
  const selfDriven = !externallyPosed && !previewRig;
  const targetClipName = resolveSims4ClipName(characterAnim);
  const [aurigDriver, setAurigDriver] = useState<THREE.Group | null>(null);
  const [aurigError, setAurigError] = useState<Error | null>(null);
  const aurigMixerRef = useRef<THREE.AnimationMixer | null>(null);
  const aurigActionsRef = useRef<Map<string, THREE.AnimationAction>>(new Map());
  const activeAurigActionRef = useRef<THREE.AnimationAction | null>(null);
  const activeClipNameRef = useRef<string | null>(null);
  const aurigRootPosScaleRef = useRef(1);
  const poseUpdaterRef = useRef<(() => void) | null>(null);
  const breastStateRef = useRef<BreastPhysicsState | null>(null);
  const robotRestTemplateRef = useRef<THREE.Object3D | null>(null);
  const resolveClipUrlRef = useRef(resolveClipUrl);
  resolveClipUrlRef.current = resolveClipUrl;
  const previewPlaybackRef = useRef(previewPlayback);
  previewPlaybackRef.current = previewPlayback;

  useLayoutEffect(() => {
    if (!selfDriven || !isRobot) {
      robotRestTemplateRef.current = null;
      return;
    }
    scene.updateMatrixWorld(true);
    robotRestTemplateRef.current = restoreAnimationRig(captureAnimationRig(scene));
  }, [selfDriven, isRobot, scene]);

  useEffect(() => {
    if (!selfDriven) {
      setAurigDriver(null);
      return;
    }
    let cancelled = false;
    void loadAurigGlb(SIMS4_REAL_SIM_GLB_PATH)
      .then((gltf) => {
        if (cancelled) return;
        const driver = gltf.scene;
        const removeMeshes: THREE.Mesh[] = [];
        driver.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) removeMeshes.push(obj as THREE.Mesh);
        });
        for (const mesh of removeMeshes) {
          mesh.removeFromParent();
          mesh.geometry?.dispose();
          if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) (mesh as THREE.SkinnedMesh).skeleton.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) mat?.dispose();
        }
        setAurigDriver(driver);
      })
      .catch((err) => {
        if (cancelled) return;
        setAurigError(err instanceof Error ? err : new Error(String(err)));
      });
    return () => {
      cancelled = true;
      setAurigDriver(null);
    };
  }, [selfDriven]);

  useLayoutEffect(() => {
    if (!selfDriven || !aurigDriver) {
      aurigMixerRef.current = null;
      aurigActionsRef.current = new Map();
      activeAurigActionRef.current = null;
      activeClipNameRef.current = null;
      poseUpdaterRef.current = null;
      breastStateRef.current = null;
      return;
    }

    const mixerTarget = isRobot ? scene : aurigDriver;
    if (!isRobot) {
      aurigDriver.scale.copy(scene.scale);
      aurigDriver.position.copy(scene.position);
      aurigDriver.quaternion.copy(scene.quaternion);
      aurigDriver.updateMatrixWorld(true);
      poseUpdaterRef.current = createAurigPoseBinder(aurigDriver)(scene);
      const bones: THREE.Bone[] = [];
      aurigDriver.traverse((obj) => {
        if ((obj as THREE.Bone).isBone) bones.push(obj as THREE.Bone);
      });
      aurigRootPosScaleRef.current = computeAurigRootPosScale(bones);
      breastStateRef.current = createBreastPhysicsState(aurigDriver);
    } else {
      poseUpdaterRef.current = null;
      aurigRootPosScaleRef.current = 1;
      breastStateRef.current = null;
    }

    const mixer = new THREE.AnimationMixer(mixerTarget);
    aurigMixerRef.current = mixer;
    aurigActionsRef.current = new Map();
    activeAurigActionRef.current = null;
    activeClipNameRef.current = null;

    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(mixerTarget);
      aurigMixerRef.current = null;
      aurigActionsRef.current = new Map();
      activeAurigActionRef.current = null;
      activeClipNameRef.current = null;
      poseUpdaterRef.current = null;
      breastStateRef.current = null;
    };
  }, [selfDriven, aurigDriver, isRobot, scene, rigVersion, targetHeight, variant, id]);

  useEffect(() => {
    if (!selfDriven || !aurigDriver) return;
    const mixer = aurigMixerRef.current;
    if (!mixer) return;

    if (targetClipName === null) {
      activeAurigActionRef.current?.stop();
      activeAurigActionRef.current = null;
      activeClipNameRef.current = null;
      if (isRobot) resetSceneSkeletonToRest(scene);
      else {
        resetSceneSkeletonToRest(aurigDriver);
        resetSceneSkeletonToRest(scene);
      }
      const pb = previewPlaybackRef.current;
      if (!pb && isAnimationMaster) {
        useAnimPreviewStore.getState().setClipInfo('t-pose', 0.1, true);
      }
      invalidate();
      return;
    }

    let cancelled = false;
    const activate = (action: THREE.AnimationAction) => {
      if (cancelled) return;
      const prev = activeAurigActionRef.current;
      if (prev && prev !== action) prev.stop();
      action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      activeAurigActionRef.current = action;
      activeClipNameRef.current = targetClipName;
      const duration = action.getClip().duration || 0;
      const pb = previewPlaybackRef.current;
      if (pb && !pb.externalDuration && duration > 0) {
        pb.duration = pb.sceneDuration ?? duration;
        pb.ready = true;
      } else if (!pb && isAnimationMaster && duration > 0) {
        useAnimPreviewStore.getState().setClipInfo(characterAnim, duration, false);
      }
      invalidate();
    };

    const existing = aurigActionsRef.current.get(targetClipName);
    if (existing) {
      activate(existing);
      return;
    }

    void loadSims4AurigClip(targetClipName, resolveClipUrlRef.current)
      .then((rawClip) => {
        if (cancelled || aurigMixerRef.current !== mixer) return;
        const preparedClip = isRobot
          ? retargetH2FromAurig(rawClip, robotRestTemplateRef.current ?? scene, aurigDriver)
          : adaptClipToRootScale(rawClip, aurigRootPosScaleRef.current);
        const action = mixer.clipAction(preparedClip);
        action.setLoop(THREE.LoopOnce, 0);
        action.clampWhenFinished = true;
        aurigActionsRef.current.set(targetClipName, action);
        activate(action);
      })
      .catch((err) => {
        if (cancelled) return;
        setAurigError(err instanceof Error ? err : new Error(String(err)));
      });

    return () => {
      cancelled = true;
    };
  }, [selfDriven, aurigDriver, targetClipName, isRobot, scene, characterAnim, isAnimationMaster, invalidate]);

  useLayoutEffect(() => {
    if (!previewMorph) return;
    let applied = false;
    for (const { mesh } of parts.allRenderMeshes) {
      const index = mesh.morphTargetDictionary?.[previewMorph.name];
      if (index === undefined || !mesh.morphTargetInfluences) continue;
      mesh.morphTargetInfluences[index] = previewMorph.value;
      applied = true;
    }
    if (!applied) throw new Error(`Cible de forme introuvable pour ${id} : ${previewMorph.name}`);
    invalidate();
  }, [id, invalidate, parts, previewMorph]);

  // Textures réalistes (peau et tissus mats) pour les Lara
  useEffect(() => {
    if (!scene || !isLara) return;
    applyLaraRealisticTextures(scene, laraRealisticTextures);
    invalidate();
  }, [scene, isLara, laraRealisticTextures, invalidate]);

  // Synchroniser les vêtements avant le premier rendu, même après chargement différé du GLB.
  useLayoutEffect(() => {
    if (!scene || !isLara) return;
    applyClothingAndAccessoriesVisibility(parts, {
      laraTop,
      laraBottom,
      laraShoes,
      laraSneakers,
      laraGlasses,
      showAccessories,
      laraPistols,
      equipment: { holster: true, pistols: true, backpack: true },
    });
    invalidate();
  }, [parts, scene, laraTop, laraBottom, laraShoes, laraSneakers, laraGlasses, showAccessories, laraPistols, invalidate, isLara]);

  // Propriétés de rendu : ombres, wallhack, fil de fer
  useEffect(() => {
    if (!scene) return;
    applyRenderProperties(parts, {
      characterShadows,
      showWallhack,
      characterWireframe,
    });
    invalidate();
  }, [parts, scene, characterShadows, showWallhack, characterWireframe, invalidate]);

  useLayoutEffect(() => {
    const originalHair = haircut === 'original';
    const rainbow = originalHair && hairColor === 'arc-en-ciel';
    const tint = originalHair && hairColor ? HAIR_COLORS[hairColor] : undefined;
    const restore: Array<() => void> = [];
    const tintedMaterials = new Set<THREE.MeshStandardMaterial>();
    for (const { mesh } of parts.nativeHairMeshes) {
      const isBraid = /braid|pony/i.test(mesh.name);
      const visible = originalHair && !(variant === 'angelina' && isBraid);
      mesh.visible = visible;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        material.visible = visible;
        if ((!tint && !rainbow) || !('color' in material) || !('map' in material)) continue;
        const hair = material as THREE.MeshStandardMaterial;
        if (tintedMaterials.has(hair)) continue;
        tintedMaterials.add(hair);
        const { map } = hair;
        const color = hair.color.clone();
        restore.push(() => {
          hair.map = map;
          hair.color.copy(color);
          hair.needsUpdate = true;
        });
        hair.map = null;
        if (tint) hair.color.copy(tint);
        if (rainbow) rainbowHair.current.push(hair);
        hair.needsUpdate = true;
      }
    }
    invalidate();
    return () => {
      for (const reset of restore) reset();
      rainbowHair.current = [];
    };
  }, [parts, haircut, hairColor, variant, laraRealisticTextures, invalidate]);

  // Release the pose binding in the same commit that detaches the skin.
  useLayoutEffect(() => {
    if (!previewRig) return;
    previewRig(scene);
    return () => previewRig(null);
  }, [previewRig, scene]);

  useCharacterFrame(renderId, { simulate: () => {}, animate: (state, delta) => {
    const elapsedTime = state.clock.elapsedTime;
    for (const material of rainbowHair.current) material.color.setHSL((elapsedTime * 0.2) % 1, 0.8, 0.5);

    if (externallyPosed || previewRig) {
      const physicsDelta = isPaused ? 0 : delta;
      updatePhysics(physicsDelta, { haircut, targetAnim: '', clockElapsedTime: elapsedTime }, scene);
      pendantRef.current?.update(physicsDelta, false);
      return;
    }

    const mixer = aurigMixerRef.current;
    const action = activeAurigActionRef.current;
    if (!mixer || !action || targetClipName === null || activeClipNameRef.current !== targetClipName) return;

    const duration = action.getClip().duration;
    const store = useAnimPreviewStore.getState();
    const playing = !isPaused && (previewPlayback?.playing ?? (store.isPlaying && !store.isScrubbing));
    const time = previewPlayback?.time ?? (isAnimationMaster && playing ? store.tick(delta) : store.currentTime);
    action.setLoop(THREE.LoopOnce, 0);
    action.clampWhenFinished = true;
    action.paused = true;
    action.time = duration > 0
      ? (previewPlayback
          ? previewPlaybackTime(previewPlayback, duration)
          : (store.isLooping ? time % duration : Math.min(time, duration)))
      : 0;
    mixer.update(0);

    if (previewPlayback && !previewPlayback.externalDuration && duration > 0) {
      previewPlayback.ready = true;
      previewPlayback.duration = previewPlayback.sceneDuration ?? duration;
    } else if (!previewPlayback && isAnimationMaster && duration > 0) {
      store.setClipInfo(characterAnim, duration, false);
    }

    const physicsDelta = playing ? delta : 0;
    if (!isRobot && breastStateRef.current) {
      stepBreastSpringPhysics(breastStateRef.current, physicsDelta, breastPhysicsEnabled, breastIntensityValue);
    }
    poseUpdaterRef.current?.();
    if (!isRobot) {
      updatePhysics(physicsDelta, { haircut, targetAnim: targetClipName, characterAnim, clockElapsedTime: time }, scene);
      pendantRef.current?.update(physicsDelta, store.isScrubbing);
    }
  } });

  if (aurigError) throw aurigError;

  return (
    <group position={previewPosition} rotation-y={previewRotationY} name={charLabel}>
      {selfDriven && !isRobot && aurigDriver && <primitive object={aurigDriver} />}
      <primitive object={scene}>
        {renderPreviewSkin?.(scene)}
      </primitive>

      {isLara && id !== 'romana' && variant !== 'romana' && <CharacterPendant
        ref={pendantRef}
        variant={variant}
        neck={parts.bones.neck}
        scene={scene}
        torso={pendantTorso}
        visible={showAccessories}
        resetKey={modelPath}
        shadows={characterShadows}
      />}

      {canWearLaraClothing && resolveLaraGarmentGlbPath(laraTop, laraHoodieZip) && (
        <Suspense fallback={null}>
          <CharacterClothing
            fitBody={astraBody}
            classic={previewMorph?.value}
            clothingId={laraTop}
            bottomId={laraBottom}
            hoodieZip={laraHoodieZip}
            laraScene={scene}
            shadows={characterShadows}
            showWallhack={showWallhack}
            wireframe={characterWireframe}
          />
        </Suspense>
      )}
      {canWearLaraClothing && resolveLaraGarmentGlbPath(laraBottom) && (
        <Suspense fallback={null}>
          <CharacterClothing
            fitBody={astraBody}
            classic={previewMorph?.value}
            clothingId={laraBottom}
            laraScene={scene}
            shadows={characterShadows}
            showWallhack={showWallhack}
            wireframe={characterWireframe}
          />
        </Suspense>
      )}
      {canWearLaraClothing && ([
        ['socks-red', laraSocks],
        ['sneakers-red', laraSneakers],
        ['bandana-neck', laraNeckBandana],
        ['bandana-wrist', laraWristBandana],
      ] as const).map(([extraId, active]) => (
        active ? (
          <Suspense key={extraId} fallback={null}>
            <CharacterClothing
              fitBody={astraBody}
              classic={previewMorph?.value}
              clothingId={extraId}
              laraScene={scene}
              shadows={characterShadows}
              showWallhack={showWallhack}
              wireframe={characterWireframe}
              />
          </Suspense>
        ) : null
      ))}

      {isMakeHumanLara && useNativeHead && (
        <Suspense fallback={null}>
          <CharacterNativeHeadSwap
            laraScene={scene}
            shadows={characterShadows}
            showWallhack={showWallhack}
            wireframe={characterWireframe}
            onRigChanged={handleRigChanged}
          />
        </Suspense>
      )}

      {headBone && (variant === 'vivida' || id === 'vivida') && (
        <CharacterBaseballCap attachTo={headBone} />
      )}

      {!renderPreviewSkin && headRefBone && haircut !== 'original' && (
        <Suspense fallback={null}>
          <Wig
            id={haircut.replace('hair_', '')}
            color={hairColor}
            offset={
              isMakeHumanLara
                ? (useNativeHead
                    ? getNativeHeadWigOffset(headRefBone, scene)
                    : (haircut === 'hair_lara_native' ? [0, -0.012, 0.014] : undefined))
                : undefined
            }
            scale={
              isMakeHumanLara && !useNativeHead && haircut === 'hair_lara_native'
                ? 1.03
                : 1
            }
            onBonesExtracted={setWigBones}
            attachTo={headRefBone}
            fitToLara
          />
        </Suspense>
      )}
      <CharacterShadow hipsBone={parts.bones.hips} visible={characterShadows} />
      <GroundPoint color="#0058a3" hipsBone={parts.bones.hips} />
    </group>
  );
}
