import { Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getDuoAnimationTransformOverride, resolveAnimationId } from '@features/scene/animations/animationResolver';
import type { DuoAnimationDef } from '@features/scene/animations/duoAnimations';
import type { PreviewOutfit, PreviewPlayback } from '@features/scene/character/characterTypes';
import { Character } from '@features/scene/character/Character';
import { getStudioCharacterProps, resolveSims4ClipName } from '@features/scene/character/sims4AurigRuntime';
import { isOnePieceTop } from '@features/scene/character/laraOutfits';
import { SIMS_PHONE_GRIP, SIMS_SEATED_PHONE_LABELS } from '@features/scene/character/simsSeatedAnimations';
import { heldSeatedDrink, seatedDrinkForClip, SIMS_DRINK_GRIP } from '@features/scene/character/simsSeatedDrinks';
import { SimsDrinkVessel } from '@features/scene/character/SimsDrinkVessel';
import { findCharacter, isMakeHumanLaraId, type CharacterConfig } from '@features/scene/characterConfig';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { Sims4ReferenceCharacter } from '@features/sims4-comparison/Sims4ReferenceCharacter';
import { getSims4CacheAurigUrl, getSims4CacheObjectUrl } from '@features/sims4-comparison/sims4Types';
import { SIMS4_REAL_VARIANTS } from '@features/sims4-comparison/sims4Variants';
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
  const duoDef = actionState?.duoAnimDef as DuoAnimationDef | undefined;
  const duoPartnerId = actionState?.duoPartnerId as string | undefined;
  const animName = duoDef ? resolveSims4ClipName(duoDef.animA) : resolveSims4ClipName(actionState?.characterAnim);
  const partnerAnimName = duoDef ? resolveSims4ClipName(duoDef.animB) : null;
  const showPhone = !duoDef && animName !== null && Object.prototype.hasOwnProperty.call(SIMS_SEATED_PHONE_LABELS, animName);
  const showDrink = !duoDef && Boolean(animName && seatedDrinkForClip(animName));
  const [propRig, setPropRig] = useState<THREE.Object3D | null>(null);
  const playback = useMemo<PreviewPlayback>(() => ({ time: 0, duration: 0, ready: false, playing: false, loop: false }), [animName, duoDef?.id]);
  const playbackB = useMemo<PreviewPlayback>(() => ({ time: 0, duration: 0, ready: false, playing: false, loop: false }), [partnerAnimName, duoDef?.id]);

  useLayoutEffect(() => {
    useAnimPreviewStore.getState().seekToTime(0);
  }, [animName, duoDef?.id]);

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
    const duration = duoDef ? Math.max(playback.duration, playbackB.duration) : playback.duration;
    if (duration > 0) {
      const animId = duoDef ? duoDef.id : resolveAnimationId(actionState?.characterAnim || 'idle');
      store.setClipInfo(animId, duration, false);
      const rawTime = playing ? store.tick(delta) : store.currentTime;
      const looped = (d: number) => (d > 0 ? (store.isLooping ? rawTime % d : Math.min(rawTime, d)) : 0);
      playback.playing = playing;
      playback.time = looped(playback.duration);
      playbackB.playing = playing;
      playbackB.time = looped(playbackB.duration);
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

  const partnerOverride = duoDef ? getDuoAnimationTransformOverride(duoDef.id) : undefined;
  const partnerOffset = partnerOverride?.offsetB ?? duoDef?.offsetB ?? [0, 0, 0];
  const partnerRotY = partnerOverride?.rotB ?? duoDef?.rotB ?? 0;
  const partnerChar = duoPartnerId ? findCharacter(duoPartnerId) : undefined;
  const partnerGlbPath = partnerChar ? `/${partnerChar.path.replace(/^\//, '')}` : SIMS4_REAL_VARIANTS[0].glbPath;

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
      preserveHorizontalRootMotion={Boolean(duoDef)}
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
    {duoDef && partnerAnimName && (
      <group position={partnerOffset} rotation={[0, partnerRotY, 0]}>
        <Sims4ReferenceCharacter
          glbPath={partnerGlbPath}
          studioHeightCm={partnerChar?.height}
          preserveHorizontalRootMotion
          animationName={partnerAnimName}
          resolveClipUrl={getSims4CacheAurigUrl}
          playing={false}
          wireframe={wireframe}
          showSkeleton={false}
          breastPhysics={breastPhysics}
          breastIntensity={(partnerChar?.id === 'dinatih' ? 0 : SIMS4_REAL_VARIANTS[0].breastIntensity) * breastIntensityLayer}
          previewPlayback={playbackB}
          onClipDuration={(name, duration) => {
            if (name !== partnerAnimName) return;
            playbackB.duration = duration;
            playbackB.ready = duration > 0;
          }}
        />
      </group>
    )}
    {showPhone && propRig && <Suspense fallback={null}><SeatedPhonePreview rig={propRig} /></Suspense>}
    {showDrink && propRig && <SeatedDrinkPreview rig={propRig} clip={animName!} playback={playback} />}
  </>;
}
