import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { resolveAnimationId } from '@features/scene/animations/animationResolver';
import type { PreviewOutfit, PreviewPlayback } from '@features/scene/character/characterTypes';
import { isOnePieceTop } from '@features/scene/character/laraOutfits';
import { isMakeHumanLaraId, type CharacterConfig } from '@features/scene/characterConfig';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import { AurigCharacterSkin } from '@features/sims4-comparison/AurigCharacterSkin';
import { Sims4ReferenceCharacter, type Sims4PlaybackState } from '@features/sims4-comparison/Sims4ReferenceCharacter';
import { useAnimPreviewStore } from './useAnimPreviewStore';

function resolveSims4ClipName(characterAnim?: string): string | null {
  const id = resolveAnimationId(characterAnim || 'idle');
  if (id === 't-pose') return null;
  if (id.startsWith('sims4-')) return id.slice('sims4-'.length).replace(/-/g, '_');
  return id;
}

function OnMount({ callback }: { callback: () => void }) {
  useLayoutEffect(() => {
    callback();
  }, [callback]);
  return null;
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
  const playbackRef = useRef<PreviewPlayback>({ time: 0, duration: 0, ready: false, playing: true });
  const simsPlaybackRef = useRef<Sims4PlaybackState>({ time: 0, duration: 0 });
  const lastAnimRef = useRef<string | null>(animName);

  useEffect(() => {
    if (lastAnimRef.current !== animName) {
      lastAnimRef.current = animName;
      useAnimPreviewStore.getState().setCurrentTime(0);
    }
  }, [animName]);

  useLayoutEffect(() => {
    if (loadedTick > 0) onSize?.(new THREE.Vector3());
  }, [loadedTick, onSize]);

  useFrame((_, delta) => {
    const store = useAnimPreviewStore.getState();
    const playing = !actionState?.isPaused && store.isPlaying && !store.isScrubbing;
    if (animName === null) {
      store.setClipInfo('t-pose', 0.1, true);
      playbackRef.current.ready = false;
      return;
    }
    const duration = simsPlaybackRef.current.duration;
    if (duration > 0) {
      const animId = resolveAnimationId(actionState?.characterAnim || 'idle');
      store.setClipInfo(animId, duration, false);
      const time = playing ? store.tick(delta) : store.currentTime;
      playbackRef.current.playing = playing;
      playbackRef.current.duration = duration;
      playbackRef.current.time = store.isLooping ? time % duration : Math.min(time, duration);
      playbackRef.current.ready = true;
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

  return (
    <Sims4ReferenceCharacter
      glbPath={glbPath}
      studioSkin={studioSkin}
      renderStudioSkin={studioModel ? register => (
        <>
          <AurigCharacterSkin
            model={studioModel}
            instanceId={`inventory-preview-${studioModel.id}`}
            register={register}
            outfit={skinOutfit}
            haircut={actionState?.previewHaircut ?? laraHaircut}
            hairColor={actionState?.previewHairColor ?? laraHairColor}
          />
          <OnMount callback={notifyLoaded} />
        </>
      ) : undefined}
      studioHeightCm={studioHeightCm}
      scale={scale}
      animationName={animName}
      playing={false}
      wireframe={wireframe}
      showSkeleton={false}
      breastPhysics={breastPhysics}
      breastIntensity={breastIntensity * breastIntensityLayer}
      playbackRef={simsPlaybackRef}
      previewPlayback={playbackRef.current}
      onLoaded={notifyLoaded}
    />
  );
}
