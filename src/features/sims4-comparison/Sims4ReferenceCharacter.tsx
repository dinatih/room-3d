import { Sims4SceneContactContext } from './Sims4SceneContacts';
import { Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import { captureAnimationRig } from '../scene/character/animationSerialization';
import { ActorAnimationHeatmap, type AnimationHeatmapDisplay } from '../scene/animations/ActorAnimationHeatmap';
import { bindSims4Physics, DEFAULT_SIMS4_PHYSICS, type Sims4PhysicsSettings } from '../scene/sims4/physics';
import { bindSims4CartoonFace } from '../scene/sims4/cartoonFace';
import { Sims4Pendant, sims4LaraPendantColorForGlb, type Sims4PendantHandle } from '../scene/sims4/Pendant';
import {
  adaptClipToRootScale,
  computeAurigRootPosScale,
  disposeObjectMeshes,
  loadAurigGlb,
  loadSims4ReferenceClips,
  previewPlaybackTime,
  useAurigClipPlayer,
} from '../scene/sims4/aurigRuntime';
import {
  SIMS4_GLB_PATH,
  getSims4ComparisonAurigUrl,
  type Sims4ClipPlacement,
  type Sims4LoadedInfo,
} from './sims4Types';
import {
  applySelfActorIks,
  captureArmPose,
  fitSurfaceTargetSlots,
  type ArmPoseSnapshot,
  type SurfaceSlotFit,
} from './sims4SurfaceSlots';
import { SIMS4_LIMB_CHAINS } from './sims4CuddlePose';
import { fitSectionalBedTravel, sectionalBedTravel } from './sims4SectionalBedRig';

function captureAllLimbPose(rigRoot: THREE.Object3D): ArmPoseSnapshot[] {
  const out: ArmPoseSnapshot[] = [];
  for (let chain = 0; chain < 4; chain++) {
    const [uName, lName, eName] = SIMS4_LIMB_CHAINS[chain];
    const u = rigRoot.getObjectByName(uName);
    const l = rigRoot.getObjectByName(lName);
    const e = rigRoot.getObjectByName(eName);
    if (u && l && e) {
      out.push({
        bones: [u, l, e],
        quats: [u.quaternion.clone(), l.quaternion.clone(), e.quaternion.clone()],
      });
    }
  }
  return out;
}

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
  name?: string;
  glbPath?: string;
  redMannequin?: boolean;
  animationName: string | null;
  playing?: boolean;
  speed?: number;
  seekTime?: number | null;
  seekVersion?: number;
  /** Scale from glTF meters to scene units (100 = 1 unit/cm in room-3d). */
  scale?: number;
  preserveHorizontalRootMotion?: boolean;
  position?: [number, number, number];
  rotationY?: number;
  quaternion?: [number, number, number, number];
  wireframe?: boolean;
  showSkeleton?: boolean;
  breastPhysics?: boolean;
  breastIntensity?: number;
  physicsSettings?: Sims4PhysicsSettings;
  previewPlayback?: PreviewPlayback;
  /** Native Sims 4 actorIks for self-contacts (hands resting on thighs/belly/chest/back). */
  selfIks?: Sims4ClipPlacement['actorIks'];
  /** Actor role matching actorIks[].namespace (e.g. 'x' or 'y'). */
  selfRole?: string;
  /** Optional post-animation limb IK adjustment (e.g. Studio bathtub sled rim/knee fit). */
  postPoseAdjust?: (rigRoot: THREE.Group) => void;
  heatmap?: AnimationHeatmapDisplay;
  sceneActor?: number;
  previewRig?: (rig: THREE.Object3D | null) => void;
  onLoaded?: (info: Sims4LoadedInfo) => void;
  onClipDuration?: (name: string, duration: number) => void;
  onClipLoading?: (loading: boolean) => void;
  onPoseSample?: (sample: Sims4PoseSample) => void;
  onError?: (message: string) => void;
  resolveClipUrl?: (clipName: string) => string;
}

export function Sims4ReferenceCharacter({
  name,
  glbPath = SIMS4_GLB_PATH,
  redMannequin = false,
  animationName,
  playing = true,
  speed = 1,
  seekTime = null,
  seekVersion = 0,
  scale = 100,
  preserveHorizontalRootMotion = false,
  position = [0, 0, 0],
  rotationY = 0,
  quaternion,
  wireframe = false,
  showSkeleton = false,
  breastPhysics = true,
  breastIntensity = 1,
  physicsSettings = DEFAULT_SIMS4_PHYSICS,
  previewPlayback,
  selfIks,
  selfRole,
  postPoseAdjust,
  heatmap,
  sceneActor,
  previewRig,
  onLoaded,
  onClipDuration,
  onClipLoading,
  onPoseSample,
  onError,
  resolveClipUrl = getSims4ComparisonAurigUrl,
}: Sims4ReferenceCharacterProps) {
  const sceneContacts = useContext(Sims4SceneContactContext);
  const { invalidate } = useThree();
  const [rootGroup, setRootGroup] = useState<THREE.Group | null>(null);
  const pendantRef = useRef<Sims4PendantHandle>(null);
  const pendantCordColor = sims4LaraPendantColorForGlb(glbPath);
  const heatmapRig = useMemo(() => rootGroup && captureAnimationRig(rootGroup), [rootGroup]);
  const rawHeight = useRef(0);
  useEffect(() => {
    if (!previewRig || !rootGroup) return;
    previewRig(rootGroup);
    return () => previewRig(null);
  }, [previewRig, rootGroup]);
  const [skeletonHelper, setSkeletonHelper] = useState<THREE.SkeletonHelper | null>(null);

  const [initialClips, setInitialClips] = useState<THREE.AnimationClip[]>([]);
  const rootPosScaleRef = useRef<number>(1);
  const previewPlaybackRef = useRef(previewPlayback);
  previewPlaybackRef.current = previewPlayback;
  const physicsSettingsRef = useRef(physicsSettings);
  physicsSettingsRef.current = physicsSettings;
  const physics = useRef<ReturnType<typeof bindSims4Physics>>(null);
  const cartoonFace = useRef<ReturnType<typeof bindSims4CartoonFace>>(null);
  const surfaceSlotsRef = useRef<Map<string, SurfaceSlotFit>>(new Map());
  const savedArmsRef = useRef<ArmPoseSnapshot[] | null>(null);
  const previousTime = useRef<number | null>(null);
  const onLoadedRef = useRef(onLoaded);
  const onClipDurationRef = useRef(onClipDuration);
  const onPoseSampleRef = useRef(onPoseSample);
  const onErrorRef = useRef(onError);
  onLoadedRef.current = onLoaded;
  onClipDurationRef.current = onClipDuration;
  onPoseSampleRef.current = onPoseSample;
  onErrorRef.current = onError;

  // Load GLB skeleton / mannequin and extract embedded clips once
  useEffect(() => {
    let cancelled = false;
    let loadedScene: THREE.Group | null = null;
    let loadedPhysics: ReturnType<typeof bindSims4Physics> | null = null;
    let loadedCartoonFace: ReturnType<typeof bindSims4CartoonFace> | null = null;
    let helper: THREE.SkeletonHelper | null = null;

    void loadAurigGlb(glbPath).then(
      async (gltf) => {
        if (cancelled) return;
        loadedScene = gltf.scene;
        const bones: THREE.Bone[] = [];
        const tinted = new Set<THREE.Material>();
        const red = new THREE.Color('#ff414b');
        loadedScene.traverse((obj) => {
          if ((obj as THREE.Bone).isBone) bones.push(obj as THREE.Bone);
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            if (redMannequin) {
              for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
                if (material instanceof THREE.MeshStandardMaterial && !tinted.has(material)) {
                  const brightness = Math.max(material.color.r, material.color.g, material.color.b);
                  material.color.copy(red).multiplyScalar(brightness);
                  tinted.add(material);
                }
              }
            }
            mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
          }
        });

        loadedScene.updateMatrixWorld(true);
        const bodyMesh = loadedScene.getObjectByName('Sims4_ReferenceMannequin') ?? loadedScene;
        const box = new THREE.Box3().setFromObject(bodyMesh);
        const rawHeightMeters = Number.isFinite(box.max.y - box.min.y) ? box.max.y - box.min.y : 1.843;
        rawHeight.current = rawHeightMeters;

        let sourceClips = gltf.animations;
        if (sourceClips.length === 0 && glbPath !== SIMS4_GLB_PATH) {
          try {
            const refClips = await loadSims4ReferenceClips(SIMS4_GLB_PATH);
            if (cancelled) return;
            sourceClips = refClips;
          } catch { /* Leave empty; on-demand .aurig.glb clips still load */ }
        }
        rootPosScaleRef.current = computeAurigRootPosScale(bones);

        helper = new THREE.SkeletonHelper(loadedScene);
        const mat = helper.material as THREE.LineBasicMaterial;
        mat.color.set('#22d3ee'); mat.depthTest = false; mat.transparent = true; mat.opacity = 0.9;
        helper.renderOrder = 999;
        loadedPhysics = bindSims4Physics(loadedScene);
        physics.current = loadedPhysics;
        loadedCartoonFace = bindSims4CartoonFace(loadedScene);
        cartoonFace.current = loadedCartoonFace;
        loadedCartoonFace?.apply(physicsSettingsRef.current);
        surfaceSlotsRef.current = fitSurfaceTargetSlots(loadedScene);
        savedArmsRef.current = null;
        setSkeletonHelper(helper);
        setInitialClips(sourceClips);
        setRootGroup(loadedScene);

        const clipDurations: Record<string, number> = {};
        const clipNames = sourceClips.map((c) => { clipDurations[c.name] = c.duration; return c.name; });
        onLoadedRef.current?.({
          clipNames, clipDurations, boneCount: bones.length,
          rawHeightMeters, measuredHeightCm: Math.round(rawHeightMeters * 1000) / 10,
        });
        invalidate();
      },
    ).catch((err) => {
      if (cancelled) return;
      const msg = err instanceof Error ? err.message : String(err);
      onErrorRef.current?.(`Impossible de charger ${glbPath} (${msg}). Lancez : python3 scripts/sims4_pipeline/run_sims4_pipeline.py`);
    });

    return () => {
      cancelled = true;
      loadedCartoonFace?.dispose();
      cartoonFace.current = null;
      loadedPhysics?.dispose();
      physics.current = null;
      surfaceSlotsRef.current = new Map();
      savedArmsRef.current = null;
      if (helper) { helper.geometry.dispose(); (helper.material as THREE.Material).dispose(); }
      if (loadedScene) disposeObjectMeshes(loadedScene);
      setSkeletonHelper(null); setInitialClips([]); setRootGroup(null);
    };
  }, [glbPath, invalidate, redMannequin]);

  const restoreAdjustedPose = useCallback(() => {
    for (const snap of savedArmsRef.current ?? []) {
      snap.bones[0].quaternion.copy(snap.quats[0]);
      snap.bones[1].quaternion.copy(snap.quats[1]);
      snap.bones[2].quaternion.copy(snap.quats[2]);
    }
    savedArmsRef.current = null;
  }, []);

  useLayoutEffect(() => {
    // Restore before the player's seek effect samples the new frame.
    restoreAdjustedPose();
    physics.current?.reset();
    previousTime.current = null;
    invalidate();
  }, [animationName, seekVersion, scale, invalidate, restoreAdjustedPose]);

  useLayoutEffect(() => {
    cartoonFace.current?.apply(physicsSettings);
    invalidate();
  }, [physicsSettings, breastPhysics, breastIntensity, selfIks, selfRole, invalidate]);

  // Paired clips share a floor-space trajectory even when the Sims have different heights.
  const prepareClip = useCallback((clip: THREE.AnimationClip) => {
    const sectionalTravel = sectionalBedTravel(clip.name);
    const horizontalRootScale = preserveHorizontalRootMotion || sectionalTravel !== undefined ? 100 / scale : undefined;
    const scaled = adaptClipToRootScale(clip, rootPosScaleRef.current, horizontalRootScale);
    return sectionalTravel === undefined ? scaled : fitSectionalBedTravel(scaled, sectionalTravel * 100 / scale);
  }, [preserveHorizontalRootMotion, scale]);
  const { stepPlayer, getActiveClip } = useAurigClipPlayer({
    target: rootGroup,
    clipName: animationName,
    initialClips,
    prepareClip,
    resolveClipUrl,
    resetOnStop: !previewRig,
    seekTime,
    seekVersion,
    invalidate,
    onClipLoading,
    onError: (err, clip) => onErrorRef.current?.(`Échec chargement animation Sims 4 "${clip}" : ${err.message}`),
    onClipActivated: (clip, target, mixer) => {
      physics.current?.reset();
      previousTime.current = null;
      const dur = target.getClip().duration;
      if (onPoseSampleRef.current && rootGroup) {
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
          onPoseSampleRef.current({ pelvisX: _posePelv.x, forwardX: _poseFwd.x, headZ: _poseHead.z, lying: Math.abs(_poseUp.y) < Math.SQRT1_2 });
        }
      }
      const pb = previewPlaybackRef.current;
      if (pb?.sceneDuration !== undefined) { target.setLoop(THREE.LoopOnce, 1); target.clampWhenFinished = true; }
      target.time = pb?.ready && dur > 0 ? previewPlaybackTime(pb, dur) : 0;
      mixer.update(0);
      onClipDurationRef.current?.(clip, dur);
    },
  });

  // Toggle wireframe on mannequin materials
  useEffect(() => {
    if (!rootGroup) return;
    rootGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mats = (obj as THREE.Mesh).material;
        for (const m of Array.isArray(mats) ? mats : [mats]) {
          if (m && 'wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = wireframe;
        }
      }
    });
    invalidate();
  }, [rootGroup, wireframe, invalidate]);

  useFrame((_, delta) => {
    restoreAdjustedPose();
    if (sceneActor !== undefined) sceneContacts?.restore(sceneActor);
    physics.current?.restore();
    const playback = previewPlaybackRef.current;
    const duration = stepPlayer(delta, playing, speed, playback);
    if (playback?.ready && duration) {
      const time = previewPlaybackTime(playback, duration);
      if (previousTime.current !== null &&
          (time < previousTime.current || (!playback.playing && time !== previousTime.current))) {
        physics.current?.reset();
      }
      previousTime.current = time;
      if (sceneContacts && sceneActor !== undefined && rootGroup) sceneContacts.sampled(sceneActor, rootGroup, time);
    }
    const hasSelfIk = Boolean(rootGroup && selfIks?.length && selfRole && surfaceSlotsRef.current.size > 0);
    if (rootGroup && (hasSelfIk || postPoseAdjust)) {
      savedArmsRef.current = postPoseAdjust ? captureAllLimbPose(rootGroup) : captureArmPose(rootGroup);
      if (hasSelfIk) applySelfActorIks(rootGroup, surfaceSlotsRef.current, selfIks, selfRole);
      postPoseAdjust?.(rootGroup);
    }
  }, -1);

  useFrame((_, delta) => {
    const playingPose = animationName === null ? Boolean(previewRig && playing) : previewPlayback?.playing ?? playing;
    physics.current?.step(playingPose ? delta : 0, physicsSettings, breastPhysics ? breastIntensity : 0);
    if (pendantCordColor) pendantRef.current?.update(playingPose ? delta : 0);
  }, -0.25);

  const groupQuaternion = useMemo(
    () => quaternion
      ? new THREE.Quaternion(quaternion[0], quaternion[1], quaternion[2], quaternion[3]).normalize()
      : new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotationY),
    [quaternion, rotationY],
  );

  if (!rootGroup) return null;

  return (
    <group name={name} position={position} quaternion={groupQuaternion}>
      <group scale={scale}>
        <primitive object={rootGroup} />
        {pendantCordColor && (
          <Suspense fallback={null}>
            <Sims4Pendant
              ref={pendantRef}
              rig={rootGroup}
              visible
              shadows={false}
              cordColor={pendantCordColor}
            />
          </Suspense>
        )}
        {showSkeleton && skeletonHelper && <primitive object={skeletonHelper} />}
      </group>
      {heatmapRig && heatmap && (heatmap.ground || heatmap.volume) && (
        <ActorAnimationHeatmap {...heatmap} rig={heatmapRig} scale={scale} height={rawHeight.current * scale} getClip={getActiveClip} />
      )}
    </group>
  );
}
