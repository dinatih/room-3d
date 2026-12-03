import { useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import {
  SIMS4_GLB_PATH,
  getSims4CacheAurigUrl,
  type Sims4LoadedInfo,
} from './sims4Types';

export interface Sims4PlaybackState {
  time: number;
  duration: number;
}

export interface Sims4ReferenceCharacterProps {
  glbPath?: string;
  animationName: string;
  playing?: boolean;
  speed?: number;
  seekTime?: number | null;
  seekVersion?: number;
  /** Scale from glTF meters to scene units (100 = 1 unit/cm in room-3d). */
  scale?: number;
  position?: [number, number, number];
  rotationY?: number;
  wireframe?: boolean;
  showSkeleton?: boolean;
  playbackRef?: React.MutableRefObject<Sims4PlaybackState>;
  previewPlayback?: PreviewPlayback;
  onLoaded?: (info: Sims4LoadedInfo) => void;
  onClipLoading?: (loading: boolean) => void;
  onError?: (message: string) => void;
}

export function Sims4ReferenceCharacter({
  glbPath = SIMS4_GLB_PATH,
  animationName,
  playing = true,
  speed = 1,
  seekTime = null,
  seekVersion = 0,
  scale = 100,
  position = [0, 0, 0],
  rotationY = 0,
  wireframe = false,
  showSkeleton = false,
  playbackRef,
  previewPlayback,
  onLoaded,
  onClipLoading,
  onError,
}: Sims4ReferenceCharacterProps) {
  const { invalidate } = useThree();
  const [rootGroup, setRootGroup] = useState<THREE.Group | null>(null);
  const [skeletonHelper, setSkeletonHelper] = useState<THREE.SkeletonHelper | null>(null);

  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionsRef = useRef<Map<string, THREE.AnimationAction>>(new Map());
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const onLoadedRef = useRef(onLoaded);
  const onClipLoadingRef = useRef(onClipLoading);
  const onErrorRef = useRef(onError);
  onLoadedRef.current = onLoaded;
  onClipLoadingRef.current = onClipLoading;
  onErrorRef.current = onError;

  // Load GLB via GLTFLoader + configure THREE.AnimationMixer
  useEffect(() => {
    let cancelled = false;
    const loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath('/draco/');
    loader.setDRACOLoader(draco);

    let loadedScene: THREE.Group | null = null;
    let localMixer: THREE.AnimationMixer | null = null;
    let helper: THREE.SkeletonHelper | null = null;

    loader.load(
      glbPath,
      async (gltf) => {
        if (cancelled) {
          draco.dispose();
          return;
        }
        loadedScene = gltf.scene;
        const bones: THREE.Bone[] = [];
        loadedScene.traverse((obj) => {
          if ((obj as THREE.Bone).isBone) {
            bones.push(obj as THREE.Bone);
          }
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
          }
        });

        loadedScene.updateMatrixWorld(true);
        // Measure body mannequin height excluding the floating plumbob marker
        const bodyMesh = loadedScene.getObjectByName('Sims4_ReferenceMannequin') ?? loadedScene;
        const box = new THREE.Box3().setFromObject(bodyMesh);
        const rawHeightMeters = Number.isFinite(box.max.y - box.min.y) ? box.max.y - box.min.y : 1.843;

        let sourceClips = gltf.animations;
        if (sourceClips.length === 0 && glbPath !== SIMS4_GLB_PATH) {
          try {
            const refGltf = await loader.loadAsync(SIMS4_GLB_PATH);
            if (cancelled) return;
            sourceClips = refGltf.animations;
          } catch {
            // Leave sourceClips empty; on-demand .aurig.glb clips still load cleanly
          }
        }

        localMixer = new THREE.AnimationMixer(loadedScene);
        const actionMap = new Map<string, THREE.AnimationAction>();
        const clipDurations: Record<string, number> = {};
        const clipNames: string[] = [];

        for (const clip of sourceClips) {
          const action = localMixer.clipAction(clip);
          action.setLoop(THREE.LoopRepeat, Infinity);
          actionMap.set(clip.name, action);
          clipNames.push(clip.name);
          clipDurations[clip.name] = clip.duration;
        }

        mixerRef.current = localMixer;
        actionsRef.current = actionMap;
        activeActionRef.current = null;

        helper = new THREE.SkeletonHelper(loadedScene);
        const mat = helper.material as THREE.LineBasicMaterial;
        mat.color.set('#22d3ee');
        mat.depthTest = false;
        mat.transparent = true;
        mat.opacity = 0.9;
        helper.renderOrder = 999;
        setSkeletonHelper(helper);

        setRootGroup(loadedScene);
        onLoadedRef.current?.({
          clipNames,
          clipDurations,
          boneCount: bones.length,
          rawHeightMeters,
          measuredHeightCm: Math.round(rawHeightMeters * 1000) / 10,
        });
        invalidate();
      },
      undefined,
      (err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        onErrorRef.current?.(
          `Impossible de charger ${glbPath} (${msg}). Lancez : python3 scripts/sims4_pipeline/run_sims4_pipeline.py`
        );
      }
    );

    return () => {
      cancelled = true;
      draco.dispose();
      if (localMixer) {
        localMixer.stopAllAction();
        if (loadedScene) localMixer.uncacheRoot(loadedScene);
      }
      mixerRef.current = null;
      actionsRef.current = new Map();
      activeActionRef.current = null;
      if (helper) {
        helper.geometry.dispose();
        (helper.material as THREE.Material).dispose();
      }
      if (loadedScene) {
        loadedScene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.geometry?.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) m?.dispose();
          }
        });
      }
      setSkeletonHelper(null);
      setRootGroup(null);
    };
  }, [glbPath, invalidate]);

  // Switch active animation with smooth crossfade (supports on-demand .aurig.glb for full catalog)
  useEffect(() => {
    const actions = actionsRef.current;
    const mixer = mixerRef.current;
    if (!rootGroup || !mixer || !animationName) return;

    let cancelled = false;

    const activateAction = (target: THREE.AnimationAction) => {
      if (cancelled) return;
      const prev = activeActionRef.current;
      if (prev && prev !== target) {
        if (playingRef.current) {
          target.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          prev.crossFadeTo(target, 0.22, false);
        } else {
          prev.stop();
          target.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          mixer.update(0);
        }
      } else if (!prev) {
        target.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
        mixer.update(0);
      }
      activeActionRef.current = target;

      if (playbackRef) {
        playbackRef.current.time = target.time;
        playbackRef.current.duration = target.getClip().duration;
      }
      invalidate();
    };

    const existing = actions.get(animationName);
    if (existing) {
      onClipLoadingRef.current?.(false);
      activateAction(existing);
      return;
    }

    onClipLoadingRef.current?.(true);
    const loader = new GLTFLoader();
    loader.load(
      getSims4CacheAurigUrl(animationName),
      (gltf) => {
        if (cancelled || mixerRef.current !== mixer) return;
        onClipLoadingRef.current?.(false);
        const clip = gltf.animations[0];
        if (!clip) {
          onErrorRef.current?.(`Aucune piste trouvée dans ${animationName}.aurig.glb`);
          return;
        }
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        actions.set(animationName, action);
        activateAction(action);
      },
      undefined,
      (err) => {
        if (cancelled) return;
        onClipLoadingRef.current?.(false);
        const msg = err instanceof Error ? err.message : String(err);
        onErrorRef.current?.(`Échec chargement animation Sims 4 "${animationName}" : ${msg}`);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [rootGroup, animationName, playbackRef, invalidate]);

  // Manual timeline scrubbing
  useEffect(() => {
    if (seekTime === null || !mixerRef.current || !activeActionRef.current) return;
    const action = activeActionRef.current;
    const dur = action.getClip().duration || 1;
    const clamped = Math.max(0, Math.min(dur, seekTime));
    action.time = clamped;
    mixerRef.current.update(0);
    if (playbackRef) {
      playbackRef.current.time = clamped;
      playbackRef.current.duration = dur;
    }
    invalidate();
  }, [seekTime, seekVersion, playbackRef, invalidate]);

  // Toggle wireframe on mannequin materials
  useEffect(() => {
    if (!rootGroup) return;
    rootGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mats = Array.isArray((obj as THREE.Mesh).material)
          ? ((obj as THREE.Mesh).material as THREE.Material[])
          : [(obj as THREE.Mesh).material as THREE.Material];
        for (const m of mats) {
          if (m && 'wireframe' in m) {
            (m as THREE.MeshStandardMaterial).wireframe = wireframe;
          }
        }
      }
    });
    invalidate();
  }, [rootGroup, wireframe, invalidate]);

  // Advance AnimationMixer each frame (locked to shared previewPlayback clock when provided)
  useFrame((_, delta) => {
    const mixer = mixerRef.current;
    const action = activeActionRef.current;
    if (!mixer || !action) return;
    const dur = action.getClip().duration || 0;
    if (previewPlayback && previewPlayback.ready && dur > 0) {
      action.time = previewPlayback.time % dur;
      mixer.update(0);
    } else if (playing) {
      const clampedDelta = Math.min(delta, 0.1);
      mixer.update(clampedDelta * speed);
      invalidate();
    }
    if (playbackRef) {
      playbackRef.current.duration = dur;
      playbackRef.current.time = dur > 0 ? action.time % dur : 0;
    }
  });

  if (!rootGroup) return null;

  return (
    <group position={position} rotation={[0, rotationY, 0]} scale={[scale, scale, scale]}>
      <primitive object={rootGroup} />
      {showSkeleton && skeletonHelper && <primitive object={skeletonHelper} />}
    </group>
  );
}
