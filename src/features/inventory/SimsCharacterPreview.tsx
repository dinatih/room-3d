import { Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getMultiActorAnimationTransformOverride, resolveAnimationId } from '@features/scene/animations/animationResolver';
import type { MultiActorAnimation } from '@features/scene/animations/multiActorAnimations';
import type { AnimationHeatmapDisplay } from '@features/scene/animations/ActorAnimationHeatmap';
import type { PreviewPlayback } from '@features/scene/character/characterTypes';
import { resolveSims4ClipName } from '@features/scene/sims4/aurigRuntime';
import { SIMS_PHONE_GRIP, SIMS_SEATED_PHONE_LABELS } from '@features/scene/sims4/postures/seatedAnimations';
import { heldSeatedDrink, seatedDrinkForClip, SIMS_DRINK_GRIP } from '@features/scene/sims4/postures/seatedDrinks';
import { SimsDrinkVessel } from '@features/scene/sims4/objects/DrinkVessel';
import { getAurigClipUrl, SIMS4_HUG_MANIFEST, SIMS_PHONE_URL } from '@features/scene/sims4/assetPaths';
import { parseHugManifest } from '@features/scene/sims4/interactions/useHugClips';
import { findCharacter } from '@features/scene/characterConfig';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { Sims4ReferenceCharacter } from '@features/sims4-comparison/Sims4ReferenceCharacter';
import type { Sims4MultiActorScene } from '@features/sims4-comparison/sims4MultiActors';
import { hugPartnerTransform, STANDING_HUG_PAIRS } from '@features/sims4-comparison/sims4Hug';
import { sims4CatalogClipKey } from '@features/sims4-comparison/sims4Types';
import { SIMS4_REAL_VARIANTS } from '@features/sims4-comparison/sims4Variants';
import { Sims4MultiActorPreview } from './Sims4MultiActorPreview';
import { useAnimPreviewStore } from './useAnimPreviewStore';

function SeatedPhonePreview({ rig }: { rig: THREE.Object3D }) {
  const { scene: phone } = useGLTFClone(SIMS_PHONE_URL);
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
  scale?: number;
  breastIntensity?: number;
  actionState: Record<string, any>;
  onSize?: (size: THREE.Vector3) => void;
}

/**
 * Renders a Sims 4 or auRig-bound Studio character in InventoryPreview,
 * driven by AnimFrameController and useAnimPreviewStore.
 */
export function SimsCharacterPreview(props: SimsCharacterPreviewProps) {
  const { actionState, glbPath, scale, breastIntensity, onSize } = props;
  const scene = actionState?.multiActorScene as Sims4MultiActorScene | undefined;
  if (!scene) return <SimsSoloOrMultiActorPreview {...props} />;
  return (
    <Sims4MultiActorPreview
      key={sims4CatalogClipKey(scene.x)}
      selection={scene}
      leaderId={actionState.multiActorLeaderId}
      partnerId={actionState.multiActorPartnerId}
      glbPath={glbPath}
      scale={scale}
      breastIntensity={breastIntensity}
      paused={actionState.isPaused}
      heatmap={actionState.animationHeatmap}
      onSize={onSize}
    />
  );
}

function SimsSoloOrMultiActorPreview({
  glbPath,
  scale,
  breastIntensity = 1,
  actionState,
  onSize,
}: SimsCharacterPreviewProps) {
  const { invalidate } = useThree();
  const wireframe = useSceneStore(state => Boolean(state.layers.wireframe || state.layers.characterWireframe));
  const physicsSettings = useSceneStore(state => state.layers);
  const [loadedTick, setLoadedTick] = useState(0);
  const multiActorDef = actionState?.multiActorAnimDef as MultiActorAnimation | undefined;
  const heatmap = actionState?.animationHeatmap as AnimationHeatmapDisplay | undefined;
  const multiActorPartnerId = actionState?.multiActorPartnerId as string | undefined;
  const animName = multiActorDef ? resolveSims4ClipName(multiActorDef.animA) : resolveSims4ClipName(actionState?.characterAnim);
  const partnerAnimName = multiActorDef ? resolveSims4ClipName(multiActorDef.animB) : null;
  const standingHug = STANDING_HUG_PAIRS.some(([lead, partner]) => lead === animName && partner === partnerAnimName);
  const [hugJson] = useLoader(THREE.FileLoader, standingHug ? [SIMS4_HUG_MANIFEST] : []);
  const hugPlacement = useMemo(() => {
    if (!standingHug) return undefined;
    const { hugData } = parseHugManifest(hugJson as string);
    const hug = [hugData, ...hugData.variants].find(({ x, y }) => x.clip === animName && y.clip === partnerAnimName);
    if (!hug) throw new Error(`Placement du câlin introuvable : ${animName} / ${partnerAnimName}`);
    return hugPartnerTransform(hug);
  }, [standingHug, hugJson, animName, partnerAnimName]);
  const showPhone = !multiActorDef && animName !== null && Object.prototype.hasOwnProperty.call(SIMS_SEATED_PHONE_LABELS, animName);
  const showDrink = !multiActorDef && Boolean(animName && seatedDrinkForClip(animName));
  const [propRig, setPropRig] = useState<THREE.Object3D | null>(null);
  const playback = useMemo<PreviewPlayback>(() => ({ time: 0, duration: 0, ready: false, playing: false, loop: false }), [animName, multiActorDef?.id]);
  const playbackB = useMemo<PreviewPlayback>(() => ({ time: 0, duration: 0, ready: false, playing: false, loop: false }), [partnerAnimName, multiActorDef?.id]);

  useLayoutEffect(() => {
    useAnimPreviewStore.getState().seekToTime(0);
  }, [animName, multiActorDef?.id]);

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
    if (!playback.ready || (multiActorDef && !playbackB.ready)) return;
    const duration = multiActorDef ? Math.max(playback.duration, playbackB.duration) : playback.duration;
    const animId = multiActorDef ? multiActorDef.id : resolveAnimationId(actionState?.characterAnim || 'idle');
    store.setClipInfo(animId, duration, false);
    const time = playing ? store.tick(delta) : store.currentTime;
    playback.playing = playing;
    playback.time = time;
    playbackB.playing = playing;
    playbackB.time = time;
    if (playing) invalidate();
  }, -2);

  const partnerOverride = multiActorDef ? getMultiActorAnimationTransformOverride(multiActorDef.id) : undefined;
  const partnerOffset = partnerOverride?.offsetB ?? multiActorDef?.offsetB ?? hugPlacement?.offset.toArray() ?? [0, 0, 0];
  const partnerRotY = partnerOverride?.rotB ?? multiActorDef?.rotB ?? hugPlacement?.yaw ?? 0;
  const partnerChar = multiActorPartnerId ? findCharacter(multiActorPartnerId) : undefined;
  const partnerGlbPath = partnerChar ? `/${partnerChar.path.replace(/^\//, '')}` : SIMS4_REAL_VARIANTS[0].glbPath;

  return <>
    <Sims4ReferenceCharacter
      glbPath={glbPath}
      scale={scale}
      preserveHorizontalRootMotion={Boolean(multiActorDef)}
      animationName={animName}
      resolveClipUrl={actionState?.resolveClipUrl ?? getAurigClipUrl}
      playing={false}
      wireframe={wireframe}
      showSkeleton={false}
      breastIntensity={breastIntensity}
      physicsSettings={physicsSettings}
      previewPlayback={playback}
      heatmap={heatmap}
      previewRig={showPhone || showDrink ? setPropRig : undefined}
      onClipDuration={(name, duration) => {
        if (name !== animName) return;
        playback.duration = duration;
        playback.ready = duration > 0;
      }}
      onLoaded={() => setLoadedTick(tick => tick + 1)}
    />
    {multiActorDef && partnerAnimName && (
      <group position={partnerOffset} rotation={[0, partnerRotY, 0]}>
        <Sims4ReferenceCharacter
          glbPath={partnerGlbPath}
          preserveHorizontalRootMotion
          animationName={partnerAnimName}
          resolveClipUrl={getAurigClipUrl}
          playing={false}
          wireframe={wireframe}
          showSkeleton={false}
          breastIntensity={partnerChar?.id === 'dinatih' ? 0 : SIMS4_REAL_VARIANTS[0].breastIntensity}
          physicsSettings={physicsSettings}
          previewPlayback={playbackB}
          heatmap={heatmap && { ...heatmap, partner: true }}
          onClipDuration={(name, duration) => {
            if (name !== partnerAnimName) return;
            playbackB.duration = duration;
            playbackB.ready = duration > 0;
          }}
          onLoaded={() => setLoadedTick(tick => tick + 1)}
        />
      </group>
    )}
    {showPhone && propRig && <Suspense fallback={null}><SeatedPhonePreview rig={propRig} /></Suspense>}
    {showDrink && propRig && <SeatedDrinkPreview rig={propRig} clip={animName!} playback={playback} />}
  </>;
}
