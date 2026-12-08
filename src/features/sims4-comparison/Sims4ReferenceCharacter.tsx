import { bindStudioSkinToAurig, createAurigPoseBinder } from './bindStudioSkinToAurig';
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import { normalizeNonLaraCharacterMaterials } from '../scene/characterParts';
import {
  SIMS4_GLB_PATH,
  SIMS4_REAL_SIM_GLB_PATH,
  getSims4ComparisonAurigUrl,
  type Sims4LoadedInfo,
} from './sims4Types';

const _spineWorldPos = new THREE.Vector3();
const _spineDeltaVel = new THREE.Vector3();
const _parentWorldQInv = new THREE.Quaternion();
const _localAccel = new THREE.Vector3();
const _localGrav = new THREE.Vector3();
const _breastEuler = new THREE.Euler(0, 0, 0, 'ZXY');
const _breastQ = new THREE.Quaternion();
const _poseLArm = new THREE.Vector3();
const _poseRArm = new THREE.Vector3();
const _poseHead = new THREE.Vector3();
const _posePelv = new THREE.Vector3();
const _poseRight = new THREE.Vector3();
const _poseUp = new THREE.Vector3();
const _poseFwd = new THREE.Vector3();
const SIMS4_AURIG_DEFAULT_ROOT_Y = 1.0122;

function adaptClipToRootScale(clip: THREE.AnimationClip, rootScale: number): THREE.AnimationClip {
  if (Math.abs(rootScale - 1) <= 0.005) return clip;
  const scaled = clip.clone();
  for (const track of scaled.tracks) {
    if (track.name === 'b__ROOT_bind__.position') {
      for (let i = 0; i < track.values.length; i++) {
        track.values[i] *= rootScale;
      }
    }
  }
  return scaled;
}

interface BreastBoneState {
  bone: THREE.Bone;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  restScale: THREE.Vector3;
}

export interface Sims4PlaybackState {
  time: number;
  duration: number;
}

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
  playbackRef?: React.MutableRefObject<Sims4PlaybackState>;
  previewPlayback?: PreviewPlayback;
  previewRig?: (rig: THREE.Object3D | null) => void;
  onLoaded?: (info: Sims4LoadedInfo) => void;
  onClipLoading?: (loading: boolean) => void;
  onPoseSample?: (sample: Sims4PoseSample) => void;
  onError?: (message: string) => void;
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
  playbackRef,
  previewPlayback,
  previewRig,
  onLoaded,
  onClipLoading,
  onPoseSample,
  onError,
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
  const spineBoneRef = useRef<THREE.Bone | null>(null);
  const breastBonesRef = useRef<BreastBoneState[]>([]);
  const prevSpinePosRef = useRef<THREE.Vector3 | null>(null);
  const prevSpineVelRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const breastDispRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const breastVelRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const previewPlaybackRef = useRef(previewPlayback);
  previewPlaybackRef.current = previewPlayback;
  const onLoadedRef = useRef(onLoaded);
  const onClipLoadingRef = useRef(onClipLoading);
  const onPoseSampleRef = useRef(onPoseSample);
  const onErrorRef = useRef(onError);
  onLoadedRef.current = onLoaded;
  onClipLoadingRef.current = onClipLoading;
  onPoseSampleRef.current = onPoseSample;
  onErrorRef.current = onError;

  // Load GLB via GLTFLoader + configure THREE.AnimationMixer
  useEffect(() => {
    let cancelled = false;
    const loadGLTF = async (path: string) => {
      const draco = new DRACOLoader().setDecoderPath('/draco/');
      const loader = new GLTFLoader().setDRACOLoader(draco);
      try {
        return await loader.loadAsync(path);
      } finally {
        draco.dispose();
      }
    };

    let loadedScene: THREE.Group | null = null;
    let localMixer: THREE.AnimationMixer | null = null;
    let helper: THREE.SkeletonHelper | null = null;

    void loadGLTF(glbPath).then(
      async (gltf) => {
        if (cancelled) return;
        loadedScene = gltf.scene;
        if (studioSkin) {
          const template = await loadGLTF(SIMS4_REAL_SIM_GLB_PATH);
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
            const refGltf = await loadGLTF(SIMS4_GLB_PATH);
            if (cancelled) return;
            sourceClips = refGltf.animations;
          } catch {
            // Leave sourceClips empty; on-demand .aurig.glb clips still load cleanly
          }
        }

        const rootBindBone = bones.find((b) => b.name === 'b__ROOT_bind__');
        const rootPosScale =
          rootBindBone && rootBindBone.position.y > 0.1
            ? rootBindBone.position.y / SIMS4_AURIG_DEFAULT_ROOT_Y
            : 1;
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

        const spineBone =
          bones.find((b) => b.name === 'b__Spine2__') ??
          bones.find((b) => b.name === 'b__Spine1__') ??
          null;
        spineBoneRef.current = spineBone;
        breastBonesRef.current = bones
          .filter((b) => b.name === 'b__CAS_L_Breast__' || b.name === 'b__CAS_R_Breast__')
          .map((bone) => ({
            bone,
            restPos: bone.position.clone(),
            restQuat: bone.quaternion.clone(),
            restScale: bone.scale.clone(),
          }));
        prevSpinePosRef.current = null;
        prevSpineVelRef.current.set(0, 0, 0);
        breastDispRef.current.set(0, 0, 0);
        breastVelRef.current.set(0, 0, 0);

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
      spineBoneRef.current = null;
      breastBonesRef.current = [];
      prevSpinePosRef.current = null;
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
      target.time = pb?.ready && dur > 0
        ? (pb.sceneDuration === undefined ? pb.time % dur : Math.min(pb.time, dur))
        : 0;
      mixer.update(0);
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
      getSims4ComparisonAurigUrl(animationName),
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

  // Advance AnimationMixer + breast spring physics each frame (locked to shared previewPlayback clock when provided)
  useFrame((_, delta) => {
    const mixer = mixerRef.current;
    const action = activeActionRef.current;
    if (!mixer || !action) return;
    const dur = action.getClip().duration || 0;
    const pb = previewPlaybackRef.current;
    if (pb && pb.ready && dur > 0) {
      action.time = pb.sceneDuration === undefined ? pb.time % dur : Math.min(pb.time, dur);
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

    // Damped spring physics + gravity response on Sims 4 CAS breast bones (b__CAS_L/R_Breast__)
    const breastStates = breastBonesRef.current;
    const spineBone = spineBoneRef.current;
    if (breastStates.length > 0 && spineBone && breastPhysics && breastIntensity > 0) {
      spineBone.updateMatrixWorld(true);
      spineBone.getWorldPosition(_spineWorldPos);
      const dt = Math.min(delta, 0.04);
      if (prevSpinePosRef.current && dt > 1e-4) {
        _spineDeltaVel
          .subVectors(_spineWorldPos, prevSpinePosRef.current)
          .divideScalar(dt)
          .clampLength(0, 600);
        // Acceleration in cm/s^2 converted to m/s^2
        _localAccel.subVectors(_spineDeltaVel, prevSpineVelRef.current).divideScalar(dt * 100);
        prevSpineVelRef.current.copy(_spineDeltaVel);
        if (spineBone.parent) {
          spineBone.parent.getWorldQuaternion(_parentWorldQInv).invert();
          _localAccel.applyQuaternion(_parentWorldQInv);
        }
        // Damped spring integration against local torso acceleration
        const stiffness = 68;
        const damping = 9.0;
        const accelX = -_localAccel.x * 0.012 * breastIntensity - stiffness * breastDispRef.current.x - damping * breastVelRef.current.x;
        const accelY = -_localAccel.y * 0.012 * breastIntensity - stiffness * breastDispRef.current.y - damping * breastVelRef.current.y;
        const accelZ = -_localAccel.z * 0.012 * breastIntensity - stiffness * breastDispRef.current.z - damping * breastVelRef.current.z;
        breastVelRef.current.x += accelX * dt;
        breastVelRef.current.y += accelY * dt;
        breastVelRef.current.z += accelZ * dt;
        breastDispRef.current.addScaledVector(breastVelRef.current, dt).clampLength(0, 0.035 * breastIntensity);
      } else {
        prevSpinePosRef.current = _spineWorldPos.clone();
      }
      prevSpinePosRef.current.copy(_spineWorldPos);

      for (let i = 0; i < breastStates.length; i++) {
        const st = breastStates[i];
        const parent = st.bone.parent;
        _localGrav.set(0, -1, 0);
        if (parent) {
          parent.getWorldQuaternion(_parentWorldQInv).invert();
          _localGrav.applyQuaternion(_parentWorldQInv);
        }
        // In auRig Spine1 space: +X is spine up, +Y is anterior (+Z world), +-Z is left/right
        const sagY = Math.max(-0.018, Math.min(0.018, _localGrav.y * 0.010 * breastIntensity + breastDispRef.current.y));
        const sagX = Math.max(-0.022, Math.min(0.022, _localGrav.x * 0.012 * breastIntensity + breastDispRef.current.x));
        const sagZ = Math.max(-0.015, Math.min(0.015, _localGrav.z * 0.008 * breastIntensity + breastDispRef.current.z));

        st.bone.position.set(st.restPos.x + sagX, st.restPos.y + sagY, st.restPos.z + sagZ);
        _breastEuler.set(sagZ * 6.0, sagX * 4.0, sagY * 5.0, 'ZXY');
        _breastQ.setFromEuler(_breastEuler);
        st.bone.quaternion.copy(st.restQuat).multiply(_breastQ);

        const squash = 1.0 + Math.max(-0.18, Math.min(0.18, breastDispRef.current.x * 4.5));
        const volumeInv = 1.0 / Math.sqrt(Math.max(0.5, squash));
        st.bone.scale.set(st.restScale.x * squash, st.restScale.y * volumeInv, st.restScale.z * volumeInv);
      }
    } else if (breastStates.length > 0) {
      for (let i = 0; i < breastStates.length; i++) {
        const st = breastStates[i];
        st.bone.position.copy(st.restPos);
        st.bone.quaternion.copy(st.restQuat);
        st.bone.scale.copy(st.restScale);
      }
      prevSpinePosRef.current = null;
      breastDispRef.current.set(0, 0, 0);
      breastVelRef.current.set(0, 0, 0);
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
          <Suspense fallback={null}>{renderStudioSkin(registerStudioSkin)}</Suspense>
        </group>}
      </primitive>
      {showSkeleton && skeletonHelper && <primitive object={skeletonHelper} />}
    </group>
  );
}
