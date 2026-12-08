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
import { extractCharacterParts, applyClothingAndAccessoriesVisibility, applyRenderProperties, normalizeNonLaraCharacterMaterials } from '../characterParts';
import { resolveAnimationId } from '../animations/animationResolver';
import type { CharacterProps } from './characterTypes';
import { CharacterShadow } from './CharacterShadow';
import { GroundPoint } from './GroundPoint';
import { useCharacterFrame } from './CharacterRuntimeProvider';
import { useCharacterAnimations } from './useCharacterAnimations';
import { useCharacterPhysics } from './useCharacterPhysics';
import { useAnimPreviewStore } from '@features/inventory/useAnimPreviewStore';

export function Character({
  id, name, modelPath, isLara, targetHeight, variant,
  characterAnim = 't-pose', isPaused = false, previewPlayback,
  previewRig, renderPreviewSkin, previewMorph, previewOutfit: outfit,
  previewHaircut, previewHairColor, useNativeHead = false,
  previewPosition, previewRotationY = 0, instanceId,
  isAnimationMaster = false,
}: CharacterProps) {
  const isMakeHumanLara = id === LARA_ASTRA.id || id === 'lara-gemini-4-neon-xhight-mka';
  const canWearLaraClothing = isLara || isMakeHumanLara;
  const haircut = isMakeHumanLara && (!previewHaircut || previewHaircut === 'original')
    ? 'hair_lara_native' : previewHaircut ?? (variant === 'helena' ? 'hair_111' : 'original');
  const hairColor = previewHairColor ?? (variant === 'helena' ? 'noir' : undefined);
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
  // Os de référence pour la position réelle de la tête (minimap) : Lara expose head_neck_upper, les modèles Mixamo leur os Head
  const headRefBone = useMemo(
    () => (scene ? ((scene.getObjectByName('head_neck_upper') as THREE.Bone | null) ?? headBone) : null),
    [scene, headBone],
  );
  const { invalidate } = useThree();
  const [rigVersion, setRigVersion] = useState(0);
  const handleRigChanged = useCallback(() => setRigVersion(version => version + 1), []);
  const { mixerRef, actionsRef, activeActionName, loadAndPlayClip, retireAction, collectActions } = useCharacterAnimations({
    id: renderId, scene, rigVersion, invalidate,
  });
  const { hairChainRef, customHairChainRef, initPhysicsBones, updatePhysics } = useCharacterPhysics();
  const setWigBones = useCallback((bones: THREE.Bone[]) => {
    customHairChainRef.current = buildHairChain(bones);
  }, [customHairChainRef]);
  const equipment = { holster: true, pistols: true, backpack: true };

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
      equipment
    });
    invalidate();
  }, [parts, scene, equipment, laraTop, laraBottom, laraShoes, laraSneakers, laraGlasses, showAccessories, laraPistols, invalidate, isLara]);

  // Propriétés de rendu : ombres, wallhack, fil de fer
  useEffect(() => {
    if (!scene) return;
    applyRenderProperties(parts, {
      characterShadows,
      showWallhack,
      characterWireframe
    });
    invalidate();
  }, [parts, scene, characterShadows, showWallhack, characterWireframe, invalidate]);

  // Dynamic Haircut Swap system
  useEffect(() => {
    if (!scene) return;

    // 1. Visibilité et coloration de la chevelure d'origine
    const showNativeHair = haircut === 'original';
    const targetColor = hairColor && HAIR_COLORS[hairColor] ? HAIR_COLORS[hairColor] : null;

    for (const item of parts.nativeHairMeshes) {
      const meshName = (item.mesh.name || '').toLowerCase();
      const isBraid = meshName.includes('braid') || meshName.includes('pony');
      
      const visible = showNativeHair ? !(variant === 'angelina' && isBraid) : false;
      item.mesh.visible = visible;
      const mat = item.mesh.material;
      if (mat) {
        const mats = Array.isArray(mat) ? mat : [mat];
        mats.forEach(m => {
          if (!m) return;
          m.visible = visible;
          if (targetColor && 'color' in m) {
            (m as any).map = null;
            (m as any).color.copy(targetColor);
            if (hairColor === 'rouge') {
              (m as any).color.setHex(0xcc0000);
              (m as any).roughness = 0.85;
            }
            if ('emissive' in m) {
              (m as any).emissive.copy(targetColor);
              (m as any).emissiveIntensity = hairColor === 'rouge' ? 0 : 0.15;
            }
            m.needsUpdate = true;
          }
        });
      }
    }

    invalidate();
  }, [scene, parts, haircut, hairColor, variant, invalidate]);

  // Register after the appearance effects have set the scale and the rest pose.
  useEffect(() => {
    if (!previewRig) return;
    previewRig(scene);
    return () => previewRig(null);
  }, [previewRig, scene]);

  useCharacterFrame(renderId, { simulate: () => {}, animate: (_state, delta) => {
    const mixer = mixerRef.current;
    if (!mixer) return;
    const target = resolveAnimationId(characterAnim);
    const previous = actionsRef.current[activeActionName.current];
    if (target === 't-pose') {
      if (previous) {
        previous.stop();
        retireAction(previous, 0);
        activeActionName.current = '';
        collectActions();
      }
      return;
    }
    const action = actionsRef.current[target];
    if (!action) {
      loadAndPlayClip(target);
      return;
    }
    if (previous !== action) {
      if (previous) {
        previous.stop();
        retireAction(previous, 0);
      }
      action.reset().play();
      activeActionName.current = target;
    }

    const duration = action.getClip().duration;
    const store = useAnimPreviewStore.getState();
    const playing = !isPaused && (previewPlayback?.playing ?? (store.isPlaying && !store.isScrubbing));
    const time = previewPlayback?.time ?? (isAnimationMaster && playing ? store.tick(delta) : store.currentTime);
    action.setLoop(THREE.LoopOnce, 0);
    action.clampWhenFinished = true;
    action.paused = true;
    action.time = previewPlayback || !store.isLooping ? Math.min(time, duration) : time % duration;
    mixer.update(0);
    collectActions();

    if (previewPlayback) {
      previewPlayback.ready = true;
      previewPlayback.duration = previewPlayback.sceneDuration ?? duration;
    } else if (isAnimationMaster) {
      store.setClipInfo(target, duration, false);
    }

    const physicsDelta = playing ? delta : 0;
    updatePhysics(physicsDelta, { haircut, targetAnim: target, characterAnim, clockElapsedTime: time }, scene);
    pendantRef.current?.update(physicsDelta, store.isScrubbing);
  } });

  return (
    <group position={previewPosition} rotation-y={previewRotationY} name={charLabel}>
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
