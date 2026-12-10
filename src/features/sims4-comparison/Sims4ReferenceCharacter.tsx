import { bindStudioSkinToAurig, createAurigPoseBinder } from '../scene/character/bindStudioSkinToAurig';
import { CharacterRuntimeProvider } from '../scene/character/CharacterRuntimeProvider';
import { NavigationEnabledContext } from '../scene/ai/navigation/NavigationContext';
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import { normalizeNonLaraCharacterMaterials } from '../scene/characterParts';
import {
  adaptClipToRootScale,
  computeAurigRootPosScale,
  createBreastPhysicsState,
  loadAurigGlb,
  loadSims4ReferenceClips,
  previewPlaybackTime,
  stepBreastSpringPhysics,
  type BreastPhysicsState,
} from '../scene/character/sims4AurigRuntime';
import {
  SIMS4_GLB_PATH,
  SIMS4_REAL_SIM_GLB_PATH,
  getSims4ComparisonAurigUrl,
  type Sims4LoadedInfo,
} from './sims4Types';

const _poseLArm = new THREE.Vector3();
const _poseRArm = new THREE.Vector3();
const _poseHead = new THREE.Vector3();
const _posePelv = new THREE.Vector3();
const _poseRight = new THREE.Vector3();
const _poseUp = new THREE.Vector3();
const _poseFwd = new THREE.Vector3();

export interface Sims4PoseSample {
  pelvisX: number;
  forwardX: number;
  headZ: number;
  lying: boolean;
}

export interface Sims4ReferenceCharacterProps {
  glbPath?: string;
  studioSkin?: 'native' | 'mannequin';
  renderStudioSkin?: (register: (rig: THREE.Object3D | null) => void) => ReactNode;
  studioHeightCm?: number;
  redMannequin?: boolean;
  animationName: string | null;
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
  breastPhysics?: boolean;
  breastIntensity?: number;
  previewPlayback?: PreviewPlayback;
  previewRig?: (rig: THREE.Object3D | null) => void;
  onLoaded?: (info: Sims4LoadedInfo) => void;
  onClipDuration?: (name: string, duration: number) => void;
  onClipLoading?: (loading: boolean) => void;
  onPoseSample?: (sample: Sims4PoseSample) => void;
  onError?: (message: string) => void;
  resolveClipUrl?: (clipName: string) => string;
}

export function Sims4ReferenceCharacter({
  glbPath = SIMS4_GLB_PATH,
  studioSkin,
  renderStudioSkin,
  studioHeightCm,
  redMannequin = false,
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
  breastPhysics = true,
  breastIntensity = 1,
  previewPlayback,
  previewRig,
  onLoaded,
  onClipDuration,
  onClipLoading,
  onPoseSample,
  onError,
  resolveClipUrl = getSims4ComparisonAurigUrl,
}: Sims4ReferenceCharacterProps) {
  const { invalidate } = useThree();
  const [rootGroup, setRootGroup] = useState<THREE.Group | null>(null);
  useEffect(() => {
    if (!previewRig || !rootGroup) return;
    previewRig(rootGroup);
    return () => previewRig(null);
  }, [previewRig, rootGroup]);
  const [skeletonHelper, setSkeletonHelper] = useState<THREE.SkeletonHelper | null>(null);

  const hasStudioPreview = Boolean(renderStudioSkin);
  const bindPreviewRig = useRef<ReturnType<typeof createAurigPoseBinder> | null>(null);
  const previewPose = useRef<(() => void) | null>(null);
  const registerStudioSkin = useCallback((rig: THREE.Object3D | null) => {
    previewPose.current = rig && bindPreviewRig.current ? bindPreviewRig.current(rig) : null;
    previewPose.current?.();
    invalidate();
  }, [invalidate]);
  const studioPoseRef = useRef<ReturnType<typeof bindStudioSkinToAurig> | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionsRef = useRef<Map<string, THREE.AnimationAction>>(new Map());
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const rootPosScaleRef = useRef<number>(1);
  const breastStateRef = useRef<BreastPhysicsState | null>(null);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const previewPlaybackRef = useRef(previewPlayback);
  previewPlaybackRef.current = previewPlayback;
  const onLoadedRef = useRef(onLoaded);
  const onClipDurationRef = useRef(onClipDuration);
  const onClipLoadingRef = useRef(onClipLoading);
  const onPoseSampleRef = useRef(onPoseSample);
  const onErrorRef = useRef(onError);
  const resolveClipUrlRef = useRef(resolveClipUrl);
  onLoadedRef.current = onLoaded;
  onClipDurationRef.current = onClipDuration;
  onClipLoadingRef.current = onClipLoading;
  onPoseSampleRef.current = onPoseSample;
  onErrorRef.current = onError;
  resolveClipUrlRef.current = resolveClipUrl;

  // Load GLB via GLTFLoader + configure THREE.AnimationMixer
  useEffect(() => {
    let cancelled = false;
    let loadedScene: THREE.Group | null = null;
    let localMixer: THREE.AnimationMixer | null = null;
    let helper: THREE.SkeletonHelper | null = null;

    void loadAurigGlb(glbPath).then(
      async (gltf) => {
        if (cancelled) return;
        loadedScene = gltf.scene;
        if (studioSkin) {
          const template = await loadAurigGlb(SIMS4_REAL_SIM_GLB_PATH);
          if (cancelled) return;
          if (!studioHeightCm) throw new Error('Taille de référence du modèle Studio manquante');
          if (studioSkin === 'mannequin') normalizeNonLaraCharacterMaterials(gltf.scene, 'mannequin');
          studioPoseRef.current = bindStudioSkinToAurig(gltf.scene, template.scene, studioSkin === 'native', studioHeightCm / 100);
          loadedScene = template.scene;
          studioPoseRef.current.update();
        }
        if (hasStudioPreview) bindPreviewRig.current = createAurigPoseBinder(loadedScene);
        const bones: THREE.Bone[] = [];
        const tinted = new Set<THREE.Material>();
        const red = new THREE.Color('#ff414b');
        loadedScene.traverse((obj) => {
          if ((obj as THREE.Bone).isBone && (!studioSkin || obj.name.startsWith('b__'))) {
            bones.push(obj as THREE.Bone);
          }
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            if (hasStudioPreview) mesh.visible = false;
            if (redMannequin) {
              for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
                if (material instanceof THREE.MeshStandardMaterial && !tinted.has(material)) {
                  const brightness = Math.max(material.color.r, material.color.g, material.color.b);
                  material.color.copy(red).multiplyScalar(brightness);
                  tinted.add(material);
                }
              }
            }
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
          }
        });

        loadedScene.updateMatrixWorld(true);
        // Measure body mannequin height excluding the floating plumbob marker
        const bodyMesh = loadedScene.getObjectByName('Sims4_ReferenceMannequin') ?? loadedScene;
        const box = new THREE.Box3().setFromObject(bodyMesh);
        const rawHeightMeters = studioPoseRef.current?.heightMetres ?? (Number.isFinite(box.max.y - box.min.y) ? box.max.y - box.min.y : 1.843);

        let sourceClips = studioSkin ? [] : gltf.animations;
        if (sourceClips.length === 0 && glbPath !== SIMS4_GLB_PATH) {
          try {
            const refClips = await loadSims4ReferenceClips(SIMS4_GLB_PATH);
            if (cancelled) return;
            sourceClips = refClips;
          } catch {
            // Leave sourceClips empty; on-demand .aurig.glb clips still load cleanly
          }
        }

        const rootPosScale = computeAurigRootPosScale(bones);
        rootPosScaleRef.current = rootPosScale;

        localMixer = new THREE.AnimationMixer(loadedScene);
        const actionMap = new Map<string, THREE.AnimationAction>();
        const clipDurations: Record<string, number> = {};
        const clipNames: string[] = [];

        for (const clip of sourceClips) {
          const action = localMixer.clipAction(adaptClipToRootScale(clip, rootPosScale));
          action.setLoop(THREE.LoopRepeat, Infinity);
          actionMap.set(clip.name, action);
          clipNames.push(clip.name);
          clipDurations[clip.name] = clip.duration;
        }

        mixerRef.current = localMixer;
        actionsRef.current = actionMap;
        activeActionRef.current = null;

        breastStateRef.current = createBreastPhysicsState(loadedScene);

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
    ).catch((err) => {
      if (cancelled) return;
      const msg = err instanceof Error ? err.message : String(err);
      onErrorRef.current?.(
        `Impossible de charger ${glbPath} (${msg}). Lancez : python3 scripts/sims4_pipeline/run_sims4_pipeline.py`
      );
    });

    return () => {
      cancelled = true;
      studioPoseRef.current = null;
      bindPreviewRig.current = null;
      previewPose.current = null;
      if (localMixer) {
        localMixer.stopAllAction();
        if (loadedScene) localMixer.uncacheRoot(loadedScene);
      }
      mixerRef.current = null;
      actionsRef.current = new Map();
      activeActionRef.current = null;
      breastStateRef.current = null;
      if (helper) {
        helper.geometry.dispose();
        (helper.material as THREE.Material).dispose();
      }
      if (loadedScene) {
        loadedScene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.geometry?.dispose();
            if (studioSkin && (mesh as THREE.SkinnedMesh).isSkinnedMesh) (mesh as THREE.SkinnedMesh).skeleton.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) m?.dispose();
          }
        });
      }
      setSkeletonHelper(null);
      setRootGroup(null);
    };
  }, [glbPath, hasStudioPreview, invalidate, redMannequin, studioHeightCm, studioSkin]);

  // Switch active animation with smooth crossfade (supports on-demand .aurig.glb for full catalog)
  useEffect(() => {
    const actions = actionsRef.current;
    const mixer = mixerRef.current;
    if (!rootGroup || !mixer) return;
    if (animationName === null) {
      activeActionRef.current?.stop();
      activeActionRef.current = null;
      if (!previewRig) {
        rootGroup.traverse((obj) => {
          if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
            (obj as THREE.SkinnedMesh).skeleton.pose();
          }
        });
      }
      onClipLoadingRef.current?.(false);
      invalidate();
      return;
    }

    let cancelled = false;

    const activateAction = (target: THREE.AnimationAction) => {
      if (cancelled) return;
      const prev = activeActionRef.current;
      if (prev && prev !== target) {
        prev.stop();
      }
      target.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      const dur = target.getClip().duration;

      if (onPoseSampleRef.current && rootGroup) {
        // Measure the authored pose in bed space, independently of the card's placement and scale.
        target.time = dur > 0 ? Math.min(0.6, dur * 0.4) : 0;
        mixer.update(0);
        rootGroup.updateMatrixWorld(true);
        const lArm = rootGroup.getObjectByName('b__L_UpperArm__');
        const rArm = rootGroup.getObjectByName('b__R_UpperArm__');
        const head = rootGroup.getObjectByName('b__Head__');
        const pelv = rootGroup.getObjectByName('b__Pelvis__');
        if (lArm && rArm && head && pelv) {
          rootGroup.worldToLocal(lArm.getWorldPosition(_poseLArm));
          rootGroup.worldToLocal(rArm.getWorldPosition(_poseRArm));
          rootGroup.worldToLocal(head.getWorldPosition(_poseHead));
          rootGroup.worldToLocal(pelv.getWorldPosition(_posePelv));
          _poseRight.subVectors(_poseLArm, _poseRArm).normalize();
          _poseUp.subVectors(_poseHead, _posePelv).normalize();
          _poseFwd.crossVectors(_poseRight, _poseUp).normalize();
          onPoseSampleRef.current({
            pelvisX: _posePelv.x,
            forwardX: _poseFwd.x,
            headZ: _poseHead.z,
            lying: Math.abs(_poseUp.y) < Math.SQRT1_2,
          });
        }
      }

      const pb = previewPlaybackRef.current;
      if (pb?.sceneDuration !== undefined) {
        target.setLoop(THREE.LoopOnce, 1);
        target.clampWhenFinished = true;
      }
      target.time = pb?.ready && dur > 0 ? previewPlaybackTime(pb, dur) : 0;
      mixer.update(0);
      activeActionRef.current = target;
      onClipDurationRef.current?.(animationName, dur);
      invalidate();
    };

    const existing = actions.get(animationName);
    if (existing) {
      onClipLoadingRef.current?.(false);
      activateAction(existing);
      return;
    }

    onClipLoadingRef.current?.(true);
    void loadAurigGlb(resolveClipUrlRef.current(animationName)).then(
      (gltf) => {
        if (cancelled || mixerRef.current !== mixer) return;
        onClipLoadingRef.current?.(false);
        const clip = gltf.animations[0];
        if (!clip) {
          onErrorRef.current?.(`Aucune piste trouvée dans ${animationName}.aurig.glb`);
          return;
        }
        const action = mixer.clipAction(adaptClipToRootScale(clip, rootPosScaleRef.current));
        action.setLoop(THREE.LoopRepeat, Infinity);
        actions.set(animationName, action);
        activateAction(action);
      },
      (err) => {
        if (cancelled) return;
        onClipLoadingRef.current?.(false);
        const msg = err instanceof Error ? err.message : String(err);
        onErrorRef.current?.(`Échec chargement animation Sims 4 "${animationName}" : ${msg}`);
      },
    );

    return () => {
      cancelled = true;
    };
  }, [rootGroup, animationName, invalidate]);

  // Manual timeline scrubbing
  useEffect(() => {
    if (seekTime === null || !mixerRef.current || !activeActionRef.current) return;
    const action = activeActionRef.current;
    const dur = action.getClip().duration || 1;
    const clamped = Math.max(0, Math.min(dur, seekTime));
    action.time = clamped;
    mixerRef.current.update(0);
    invalidate();
  }, [seekTime, seekVersion, invalidate]);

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

  // Advance AnimationMixer + breast spring physics each frame (locked to shared previewPlayback clock when provided)
  useFrame((_, delta) => {
    const mixer = mixerRef.current;
    const action = activeActionRef.current;
    if (!mixer || !action) return;
    const dur = action.getClip().duration || 0;
    const pb = previewPlaybackRef.current;
    if (pb && pb.ready && dur > 0) {
      action.time = previewPlaybackTime(pb, dur);
      mixer.update(0);
    } else if (playing) {
      const clampedDelta = Math.min(delta, 0.1);
      mixer.update(clampedDelta * speed);
      invalidate();
    }

    if (breastStateRef.current) {
      stepBreastSpringPhysics(breastStateRef.current, delta, breastPhysics, breastIntensity);
    }
  }, -1);

  useFrame(() => {
    studioPoseRef.current?.update();
    previewPose.current?.();
  });

  if (!rootGroup) return null;

  return (
    <group position={position} rotation={[0, rotationY, 0]} scale={[scale, scale, scale]}>
      <primitive object={rootGroup}>
        {renderStudioSkin && <group scale={1 / scale}>
          <NavigationEnabledContext.Provider value={false}>
            <CharacterRuntimeProvider isPreview>
              <Suspense fallback={null}>{renderStudioSkin(registerStudioSkin)}</Suspense>
            </CharacterRuntimeProvider>
          </NavigationEnabledContext.Provider>
        </group>}
      </primitive>
      {showSkeleton && skeletonHelper && <primitive object={skeletonHelper} />}
    </group>
  );
}
