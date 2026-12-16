import { Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { resolveAnimationId } from '@features/scene/animations/animationResolver';
import type { PreviewOutfit, PreviewPlayback } from '@features/scene/character/characterTypes';
import { Character } from '@features/scene/character/Character';
import { getStudioCharacterProps, resolveSims4ClipName } from '@features/scene/character/sims4AurigRuntime';
import { isOnePieceTop } from '@features/scene/character/laraOutfits';
import { SIMS_PHONE_GRIP, SIMS_SEATED_PHONE_LABELS } from '@features/scene/character/simsSeatedAnimations';
import { heldSeatedDrink, seatedDrinkForClip, SIMS_DRINK_GRIP } from '@features/scene/character/simsSeatedDrinks';
import { SimsDrinkVessel } from '@features/scene/character/SimsDrinkVessel';
import { isMakeHumanLaraId, type CharacterConfig } from '@features/scene/characterConfig';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { Sims4ReferenceCharacter } from '@features/sims4-comparison/Sims4ReferenceCharacter';
import { getSims4CacheAurigUrl, getSims4CacheObjectUrl } from '@features/sims4-comparison/sims4Types';
import { useAnimPreviewStore } from './useAnimPreviewStore';

function OnMount({ callback }: { callback: () => void }) {
  useLayoutEffect(() => {
    callback();
  }, [callback]);
  return null;
}

function SeatedPhonePreview({ rig }: { rig: THREE.Object3D }) {
  const { scene: phone } = useGLTFClone(getSims4CacheObjectUrl('phone'));
  const transform = useMemo(() => new THREE.Matrix4(), []);
  const grip = rig.getObjectByName(SIMS_PHONE_GRIP);
  if (!grip) throw new Error('Repère auRig du téléphone introuvable');

  useFrame(() => {
    const parent = phone.parent!;
    parent.updateWorldMatrix(true, false);
    grip.updateWorldMatrix(true, false);
    transform.copy(parent.matrixWorld).invert().multiply(grip.matrixWorld);
    transform.decompose(phone.position, phone.quaternion, phone.scale);
  });

  return <primitive object={phone} />;
}

function SeatedDrinkPreview({ rig, clip, playback }: { rig: THREE.Object3D; clip: string; playback: PreviewPlayback }) {
  const vessel = useRef<THREE.Group>(null!);
  const grip = rig.getObjectByName(SIMS_DRINK_GRIP);
  if (!grip) throw new Error('Repère auRig de la boisson introuvable');
  useFrame(() => { vessel.current.visible = playback.ready && Boolean(heldSeatedDrink(clip, playback.time)); });
  return createPortal(<group ref={vessel} scale={0.01} visible={false}>
    <SimsDrinkVessel prop={seatedDrinkForClip(clip)!.prop} />
  </group>, grip);
}

export interface SimsCharacterPreviewProps {
  glbPath: string;
  studioSkin?: 'native' | 'mannequin';
  studioModel?: CharacterConfig;
  studioHeightCm?: number;
  scale?: number;
  breastIntensity?: number;
  actionState: Record<string, any>;
  onSize?: (size: THREE.Vector3) => void;
}

/**
 * Renders a Sims 4 or auRig-bound Studio character in InventoryPreview,
 * driven by AnimFrameController and useAnimPreviewStore.
 */
export function SimsCharacterPreview({
  glbPath,
  studioSkin,
  studioModel,
  studioHeightCm,
  scale,
  breastIntensity = 1,
  actionState,
  onSize,
}: SimsCharacterPreviewProps) {
  const { invalidate } = useThree();
  const wireframe = useSceneStore(state => Boolean(state.layers.wireframe || state.layers.characterWireframe));
  const breastPhysics = useSceneStore(state => state.layers.breastPhysics ?? true);
  const breastIntensityLayer = useSceneStore(state => state.layers.breastIntensity ?? 1);
  const laraTop = useSceneStore(state => state.layers.laraTop);
  const laraBottom = useSceneStore(state => state.layers.laraBottom);
  const laraHaircut = useSceneStore(state => state.layers.laraHaircut);
  const laraHairColor = useSceneStore(state => state.layers.laraHairColor);
  const [loadedTick, setLoadedTick] = useState(0);
  const animName = resolveSims4ClipName(actionState?.characterAnim);
  const showPhone = animName !== null && Object.prototype.hasOwnProperty.call(SIMS_SEATED_PHONE_LABELS, animName);
  const showDrink = Boolean(animName && seatedDrinkForClip(animName));
  const [propRig, setPropRig] = useState<THREE.Object3D | null>(null);
  const playback = useMemo<PreviewPlayback>(() => ({ time: 0, duration: 0, ready: false, playing: false, loop: false }), [animName]);

  useLayoutEffect(() => {
    useAnimPreviewStore.getState().seekToTime(0);
  }, [animName]);

  useLayoutEffect(() => {
    if (loadedTick > 0) onSize?.(new THREE.Vector3());
  }, [loadedTick, onSize]);

  useFrame((_, delta) => {
    const store = useAnimPreviewStore.getState();
    const playing = !actionState?.isPaused && store.isPlaying && !store.isScrubbing;
    if (animName === null) {
      store.setClipInfo('t-pose', 0.1, true);
      return;
    }
    const { duration } = playback;
    if (duration > 0) {
      const animId = resolveAnimationId(actionState?.characterAnim || 'idle');
      store.setClipInfo(animId, duration, false);
      const time = playing ? store.tick(delta) : store.currentTime;
      playback.playing = playing;
      playback.time = store.isLooping ? time % duration : Math.min(time, duration);
      if (playing) invalidate();
    }
  }, -2);

  const notifyLoaded = useCallback(() => {
    setLoadedTick(tick => tick + 1);
  }, []);

  const skinOutfit = useMemo<PreviewOutfit>(() => {
    if (!studioModel || !isMakeHumanLaraId(studioModel.id)) return { characterWireframe: wireframe };
    return {
      characterWireframe: wireframe,
      laraTop: laraTop === 'native' ? 'tank-rib' : laraTop === 'bikini' ? 'bikini-red' : laraTop,
      laraBottom: laraBottom === 'native' ? (isOnePieceTop(laraTop) ? 'none' : 'legging')
        : laraBottom === 'bikini' ? 'bikini-slip-sol-high' : laraBottom,
    };
  }, [studioModel, wireframe, laraTop, laraBottom]);

  return <>
    <Sims4ReferenceCharacter
      glbPath={glbPath}
      studioSkin={studioSkin}
      renderStudioSkin={studioModel ? register => (
        <>
          <Character
            key={studioModel.id}
            {...getStudioCharacterProps(studioModel)}
            instanceId={`inventory-preview-${studioModel.id}`}
            previewRig={register}
            previewOutfit={skinOutfit}
            previewHaircut={actionState?.previewHaircut ?? laraHaircut}
            previewHairColor={actionState?.previewHairColor ?? laraHairColor ?? getStudioCharacterProps(studioModel).previewHairColor}
          />
          <OnMount callback={notifyLoaded} />
        </>
      ) : undefined}
      studioHeightCm={studioHeightCm}
      scale={scale}
      animationName={animName}
      resolveClipUrl={getSims4CacheAurigUrl}
      playing={false}
      wireframe={wireframe}
      showSkeleton={false}
      breastPhysics={breastPhysics}
      breastIntensity={breastIntensity * breastIntensityLayer}
      previewPlayback={playback}
      previewRig={showPhone || showDrink ? setPropRig : undefined}
      onClipDuration={(name, duration) => {
        if (name !== animName) return;
        playback.duration = duration;
        playback.ready = duration > 0;
      }}
      onLoaded={notifyLoaded}
    />
    {showPhone && propRig && <Suspense fallback={null}><SeatedPhonePreview rig={propRig} /></Suspense>}
    {showDrink && propRig && <SeatedDrinkPreview rig={propRig} clip={animName!} playback={playback} />}
  </>;
}
