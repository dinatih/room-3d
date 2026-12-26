import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { Vector3 } from 'three';
import type { AnimationHeatmapDisplay } from '@features/scene/animations/ActorAnimationHeatmap';
import { resolveMultiActorPreviewParticipants } from '@features/scene/animations/multiActorAnimations';
import type { PreviewPlayback } from '@features/scene/character/characterTypes';
import { CHARACTERS } from '@features/scene/characterConfig';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import { Sims4ImportedProps, sims4ImportedPropGuid } from '@features/sims4-comparison/Sims4ImportedProps';
import { isSims4WorldObject, Sims4ObjectProp } from '@features/sims4-comparison/Sims4ObjectProp';
import { Sims4OpenShower } from '@features/sims4-comparison/Sims4OpenShower';
import { Sims4ReferenceCharacter } from '@features/sims4-comparison/Sims4ReferenceCharacter';
import { Sims4SceneContacts } from '@features/sims4-comparison/Sims4SceneContacts';
import type { Sims4MultiActorScene } from '@features/sims4-comparison/sims4MultiActors';
import {
  computeSims4ObjectPlacement,
  estimateSims4PartnerPlacement,
  hasSims4ActorsSeparation,
  loadSims4ClipPlacement,
} from '@features/sims4-comparison/sims4ObjectPlacement';
import {
  getSims4ComparisonAurigUrl,
  resolveSims4ObjectCategories,
  SIMS4_OBJECTS_INDEX_PATH,
  sims4CatalogClipKey,
  type Sims4ClipPlacement,
  type Sims4ObjectMeta,
  type Sims4ObjectsIndexJson,
  type Vec3Tuple,
} from '@features/sims4-comparison/sims4Types';
import { loadSims4Catalog } from '@features/sims4-comparison/useSims4Catalog';
import { useAnimPreviewStore } from './useAnimPreviewStore';

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

const ORIGIN: Vec3Tuple = [0, 0, 0];
let objectsIndexPromise: Promise<Sims4ObjectsIndexJson> | undefined;

function loadObjectsIndex() {
  objectsIndexPromise ??= fetch(SIMS4_OBJECTS_INDEX_PATH).then(response => {
    if (!response.ok) throw new Error(`Catalogue des objets Sims 4 indisponible (HTTP ${response.status})`);
    return response.json();
  }).catch(error => {
    objectsIndexPromise = undefined;
    throw error;
  });
  return objectsIndexPromise;
}

export function Sims4MultiActorPreview({
  selection,
  leaderId,
  partnerId,
  glbPath,
  scale,
  breastIntensity,
  paused,
  heatmap,
  onSize,
}: {
  selection: Sims4MultiActorScene;
  leaderId: string;
  partnerId?: string;
  glbPath: string;
  scale?: number;
  breastIntensity?: number;
  paused?: boolean;
  heatmap?: AnimationHeatmapDisplay;
  onSize?: (size: Vector3) => void;
}) {
  const { x, y, scene } = selection;
  const id = sims4CatalogClipKey(x);
  const invalidate = useThree(state => state.invalidate);
  const wireframe = useSceneStore(state => Boolean(state.layers.wireframe || state.layers.characterWireframe));
  const physicsSettings = useSceneStore(state => state.layers);
  const [placements, setPlacements] = useState<[Sims4ClipPlacement, Sims4ClipPlacement]>();
  const [placementError, setPlacementError] = useState('');
  const [objectKey, setObjectKey] = useState<string>();
  const [objectMeta, setObjectMeta] = useState<Sims4ObjectMeta>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedVersion, setLoadedVersion] = useState(0);
  const [loadedDurations] = useState(() => new Map<number, number>());
  const [playback] = useState<PreviewPlayback>(() => ({
    time: 0, duration: 0, sceneDuration: scene?.duration ?? Math.max(x.duration, y.duration),
    ready: false, playing: false, loop: false,
  }));

  const onLoaded = () => setLoadedVersion(version => version + 1);
  const reportError = (key: string, message: string | null) => {
    setErrors(previous => {
      if ((previous[key] ?? '') === (message ?? '')) return previous;
      const next = { ...previous };
      if (message) next[key] = message;
      else delete next[key];
      return next;
    });
  };

  useEffect(() => {
    const controller = new AbortController();
    if (!scene) {
      Promise.all([loadSims4ClipPlacement(x.name, controller.signal), loadSims4ClipPlacement(y.name, controller.signal)])
        .then(result => { if (!controller.signal.aborted) setPlacements(result); })
        .catch(error => { if (!controller.signal.aborted) setPlacementError(errorMessage(error)); });
    }
    if (!scene || scene.locations.length > 0) {
      Promise.all([loadObjectsIndex(), loadSims4Catalog()]).then(([index, catalog]) => {
        if (controller.signal.aborted) return;
        const keys = resolveSims4ObjectCategories(x.name, x, index, catalog.clipObjects);
        setObjectKey(keys.find(key => isSims4WorldObject(key, null)) ?? keys[0]);
      }).catch(error => { if (!controller.signal.aborted) reportError('index', errorMessage(error)); });
    }
    return () => controller.abort();
  }, [scene, x, y]);

  const solved = useMemo(() => placements
    ? computeSims4ObjectPlacement(placements[0], objectMeta ?? null, objectKey ?? null, [placements[1]])
    : null, [placements, objectKey, objectMeta]);
  const needsEstimate = Boolean(placementError || (solved && placements && solved.actorReferenceIssue !== 'frameChange'
    && !hasSims4ActorsSeparation(placements[0], [placements[1]], solved)));
  const partner = needsEstimate
    ? estimateSims4PartnerPlacement(solved, objectMeta, placements?.[1], placements?.[0])
    : solved?.partners[0];
  const actors = scene?.actors ?? [
    { id: 0, asset: x.name, position: solved?.leadPosition ?? ORIGIN, yaw: solved?.leadYaw ?? 0 },
    { id: 1, asset: y.name, position: partner?.position ?? ORIGIN, yaw: partner?.yaw ?? 0 },
  ];

  useLayoutEffect(() => {
    useAnimPreviewStore.getState().setClipInfo(id, 0);
    useAnimPreviewStore.getState().seekToTime(0);
  }, [id]);

  useLayoutEffect(() => {
    if (loadedVersion > 0) onSize?.(new Vector3());
  }, [loadedVersion, solved, onSize]);

  useFrame((_, delta) => {
    if (loadedDurations.size !== actors.length) return;
    const store = useAnimPreviewStore.getState();
    const duration = scene?.duration ?? Math.max(...loadedDurations.values());
    store.setClipInfo(id, duration);
    const playing = duration > 0 && !paused && store.isPlaying && !store.isScrubbing;
    playback.duration = playback.sceneDuration = duration;
    playback.ready = true;
    playback.playing = playing;
    playback.time = playing ? store.tick(delta) : store.currentTime;
    if (playing) invalidate();
  }, -2);

  if (!scene && !solved && !placementError) {
    return <Html center><span className="badge text-bg-light" role="status">Chargement du placement…</span></Html>;
  }

  const resolvedPartnerId = resolveMultiActorPreviewParticipants(leaderId, partnerId).partnerId;
  const firstPartner = CHARACTERS.find(actor => actor.id === resolvedPartnerId);
  const others = CHARACTERS.filter(actor => actor.id !== leaderId && actor.id !== resolvedPartnerId);
  const openShower = scene?.locations.some(loc => loc.toUpperCase() === 'OPEN_SHOWER') && !objectKey;
  const propAttachment = placements?.[0].propAttachment;
  const warning = placementError || (needsEstimate || scene?.placementEstimated ? 'Placement des acteurs estimé' : '');
  const invalidProps = scene?.props?.some(prop => !sims4ImportedPropGuid(prop));
  const issues = [warning, ...Object.values(errors), invalidProps && 'Accessoire Sims 4 sans identifiant'].filter(Boolean);

  return (
    <Sims4SceneContacts contacts={scene?.contacts}>
      {actors.map((actor, index) => {
        const character = index === 0 ? undefined : index === 1 ? firstPartner : others[(index - 2) % others.length];
        return (
          <Sims4ReferenceCharacter
            key={`${actor.id}-${index === 0 ? leaderId : character?.id ?? ''}`}
            name={`animation-studio-actor-${index + 1}`}
            glbPath={index === 0 ? glbPath : character && `/${character.path}`}
            scale={index === 0 ? scale : undefined}
            breastIntensity={index === 0 ? breastIntensity : character?.id === 'dinatih' ? 0 : undefined}
            preserveHorizontalRootMotion
            animationName={actor.asset}
            position={actor.position}
            rotationY={actor.yaw}
            resolveClipUrl={getSims4ComparisonAurigUrl}
            sceneActor={index}
            playing={false}
            wireframe={wireframe}
            physicsSettings={physicsSettings}
            previewPlayback={playback}
            heatmap={heatmap && { ...heatmap, partner: index !== 0 }}
            onClipDuration={(_, duration) => loadedDurations.set(index, duration)}
            onLoaded={onLoaded}
            onError={message => reportError(`actor-${index}`, message)}
          />
        );
      })}
      {objectKey && (
        <Sims4ObjectProp
          objectKey={objectKey}
          objectClip={placements?.[0].objectClip}
          simClipName={x.name}
          propAttachment={propAttachment}
          worldPosition={solved?.objectPosition}
          worldQuaternion={solved?.objectQuaternion}
          previewPlayback={playback}
          wireframe={wireframe}
          onLoaded={group => { setObjectMeta(group.userData); onLoaded(); }}
          onStatus={status => reportError('object', status.error)}
        />
      )}
      {openShower && <Sims4OpenShower wireframe={wireframe} />}
      {scene?.props && (
        <Sims4ImportedProps
          props={scene.props}
          playback={playback}
          wireframe={wireframe}
          onLoaded={onLoaded}
          onStatus={(key, status) => reportError(key, status.error)}
        />
      )}
      {issues.length > 0 && (
        <Html center position={[0, 0, 0]}>
          <div className="alert alert-warning small p-2 mb-0" role="status">{issues.join(' · ')}</div>
        </Html>
      )}
    </Sims4SceneContacts>
  );
}
