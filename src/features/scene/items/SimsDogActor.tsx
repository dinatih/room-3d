import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF, useHelper } from '@react-three/drei';
import { AnimationMixer, Group, SkeletonHelper, Vector3, type AnimationAction, type AnimationClip, type Mesh } from 'three';
import { useGLTFClone } from '../useGLTFClone';
import { glbLocalBBox } from '../glbUtils';
import { BlobShadow } from '../BlobShadow';
import { enableAnimatedFrustumCulling } from '../utils/animatedFrustumCulling';
import { createGroundTrail } from '../snowFootprints';
import { setAgentProfile, removeAgentProfile } from '../sims4/routing/obstacles';
import { useRoutingEnabled } from '../sims4/routing/RoutingContext';
import { useAnimalCamera } from '../camera/useAnimalCamera';
import { cameraState } from '../cameraState';
import { useSceneStore } from '../store/useSceneStore';
import { adaptSims4DogClip, captureDogRigRestProfile, prepareDogTarget } from '../retargeting/adaptSims4DogClip';
import { createDogGroundContact } from '../retargeting/dogGroundContact';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { getObjectActionIds } from '../objectActions';
import { SIMS4_DOG_AL_REFERENCE_GLB_PATH, STUDIO_DOGS, type StudioDogId } from '../../sims4-comparison/sims4DogTypes';
import { getDogClipUrl } from '../sims4/assetPaths';
import { DOG_ONE_SHOTS, SIMS4_DOG_LIFE_CLIPS } from './dogLifeClips';
import { DOG_SIM_INTERACTIONS, dogSimSession, type DogSimInteractionKind } from './dogSimInteractions';
import {
  DOG_ACTIVITY,
  createDogBehavior,
  releaseDogRoute,
  resumeDogBehavior,
  transitionDogAction,
  updateDogBehavior,
  type DogAction,
  type DogContext,
} from './dogBehavior';

const SIMS4_DOG_PAUSES: DogAction[] = ['idle', 'rest', 'sniff', 'shake', 'lie', 'sleep', 'pee', 'bark'];
const CLIP_NAMES = Object.values(SIMS4_DOG_LIFE_CLIPS);
const CLIP_URLS = CLIP_NAMES.map(getDogClipUrl);

export function SimsDogActor({
  agentId,
  startPosition,
  startYaw,
  isPreview = false,
  previewAnim = '',
  showSkeletonPreview = false,
  onSize,
}: {
  agentId: StudioDogId;
  startPosition?: [number, number, number];
  startYaw?: number;
  isPreview?: boolean;
  previewAnim?: string;
  showSkeletonPreview?: boolean;
  onSize?: (size: Vector3) => void;
}) {
  const { itemId, label, path, height } = STUDIO_DOGS[agentId];
  const { invalidate } = useThree();
  const { scene } = useGLTFClone(path);
  const { scene: refScene } = useGLTFClone(SIMS4_DOG_AL_REFERENCE_GLB_PATH);
  const clipAssets = useGLTF(CLIP_URLS, false, true, configureSceneDraco);
  const mixer = useMemo(() => new AnimationMixer(scene), [scene]);
  const root = useRef<Group>(null);
  const restOffset = useRef(0);
  const groundContact = useMemo(() => agentId === 'ulotte' ? createDogGroundContact(scene) : null, [agentId, scene]);
  const active = useRef<AnimationAction | null>(null);
  const life = useMemo(createDogBehavior, []);
  const snowTrail = useMemo(() => createGroundTrail('paw', height / 2), [height]);
  const [shadowSize, setShadowSize] = useState<[number, number] | null>(null);
  const showSkeletonGlobal = useSceneStore((s) => s.layers.skeleton);
  const showSkeleton = isPreview ? showSkeletonPreview : showSkeletonGlobal;
  const navigationEnabled = useRoutingEnabled();
  const muzzleRef = useRef<Vector3 | undefined>(undefined);
  const hasSimSession = useRef(false);
  const manualOneShot = useRef(false);
  useHelper(showSkeleton ? (root as any) : null, SkeletonHelper);
  useAnimalCamera(agentId, root, scene, isPreview, 'b__Head__', 'b__NoseTip__', ['b__L_Eye__', 'b__R_Eye__']);

  const adaptedClips = useMemo(() => {
    const refProfile = captureDogRigRestProfile(refScene);
    const targetAnalysis = prepareDogTarget(scene);
    const map = new Map<string, AnimationClip>();
    for (let i = 0; i < CLIP_NAMES.length; i++) {
      const clip = clipAssets[i]?.animations?.[0];
      if (!clip) throw new Error(`Missing Sims 4 dog clip ${CLIP_NAMES[i]}`);
      map.set(CLIP_NAMES[i], adaptSims4DogClip(clip, scene, refProfile, targetAnalysis, path));
    }
    return map;
  }, [clipAssets, refScene, scene, path]);

  const context = (): DogContext => ({
    id: agentId,
    root: root.current!,
    walkSpeed: 50,
    canWalk: true,
    lieTransitions: false,
    pauses: SIMS4_DOG_PAUSES,
    eatingMuzzle: muzzleRef.current,
    play(action, once = false) {
      const name = SIMS4_DOG_LIFE_CLIPS[action as keyof typeof SIMS4_DOG_LIFE_CLIPS];
      if (!name) throw new Error(`Missing Sims 4 dog action ${action}`);
      const clip = adaptedClips.get(name)!;
      active.current = transitionDogAction(mixer, clip, active.current, once);
      return clip.duration;
    },
  });

  useLayoutEffect(() => {
    mixer.stopAllAction();
    scene.scale.set(1, 1, 1);
    scene.position.set(0, 0, 0);
    scene.rotation.set(0, 0, 0);
    scene.traverse((node) => {
      if ((node as Mesh).isMesh) enableAnimatedFrustumCulling(node as Mesh);
    });
    scene.updateMatrixWorld(true);
    const bounds = glbLocalBBox(scene, true);
    const size = bounds.getSize(new Vector3());
    if (size.y <= 0) throw new Error(`Invalid Sims 4 dog bounds: ${path}`);
    const scale = height / size.y;
    scene.scale.setScalar(scale);
    scene.position.set(
      (-(bounds.min.x + bounds.max.x) / 2) * scale,
      -bounds.min.y * scale,
      (-(bounds.min.z + bounds.max.z) / 2) * scale,
    );
    restOffset.current = scene.position.y;
    size.multiplyScalar(scale);
    setShadowSize([size.x, size.z]);

    // Sample muzzle offset at mid-eat pose for bowl alignment
    const eatClip = adaptedClips.get(SIMS4_DOG_LIFE_CLIPS.eat)!;
    const eatAction = mixer.clipAction(eatClip).reset().play();
    mixer.setTime(eatClip.duration * 0.5);
    if (root.current) groundContact?.(root.current, restOffset.current);
    scene.updateMatrixWorld(true);
    const nose = scene.getObjectByName('b__NoseTip__');
    if (nose && root.current) {
      muzzleRef.current = root.current.worldToLocal(nose.getWorldPosition(new Vector3()));
    }
    eatAction.stop();
    mixer.stopAllAction();
    scene.position.y = restOffset.current;

    if (!isPreview && root.current) {
      if (startPosition) root.current.position.set(...startPosition);
      if (startYaw !== undefined) root.current.rotation.y = startYaw;
    }

    if (!isPreview && navigationEnabled && root.current) {
      setAgentProfile(agentId, { radius: Math.min(size.x, size.z) / 2, height });
      root.current.updateWorldMatrix(true, false);
      root.current.getWorldPosition(life.position);
      resumeDogBehavior(life, context());
    } else {
      const initialClip = (isPreview && previewAnim && adaptedClips.get(previewAnim)) || adaptedClips.get(SIMS4_DOG_LIFE_CLIPS.idle)!;
      active.current = mixer.clipAction(initialClip).reset().play();
    }
    onSize?.(size);
    invalidate();

    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
      if (!isPreview && navigationEnabled) {
        life.driver?.dispose();
        removeAgentProfile(agentId);
        releaseDogRoute(life, agentId);
        delete cameraState.positions[agentId];
      }
    };
  }, [scene, path, height, adaptedClips, mixer, navigationEnabled, agentId, life, startPosition, startYaw, isPreview, onSize, invalidate, groundContact]);

  useEffect(() => {
    if (!isPreview) return;
    const clip = (previewAnim && adaptedClips.get(previewAnim)) || adaptedClips.get(SIMS4_DOG_LIFE_CLIPS.idle)!;
    active.current = transitionDogAction(mixer, clip, active.current);
    invalidate();
  }, [isPreview, previewAnim, adaptedClips, mixer, invalidate]);

  useEffect(() => {
    if (isPreview) return;
    const playManualAction = (action: DogAction) => {
      if (!root.current) return;
      releaseDogRoute(life, agentId);
      life.autonomous = false;
      life.mode = 'rest';
      life.action = action;
      const once = DOG_ONE_SHOTS.includes(action);
      const duration = context().play(action, once);
      manualOneShot.current = once;
      life.remaining = once ? duration : 0;
      invalidate();
    };
    const onToggle = (e: Event) => {
      const { key, value } = (e as CustomEvent<{ key?: string; value?: string }>).detail ?? {};
      if (key === `${agentId}-action`) {
        if (value === 'auto') {
          dogSimSession.cancel(agentId);
          hasSimSession.current = false;
          manualOneShot.current = false;
          if (navigationEnabled && root.current) resumeDogBehavior(life, context());
          invalidate();
        } else if (value?.startsWith('sim:')) {
          const kind = value.slice(4) as DogSimInteractionKind;
          if (kind in DOG_SIM_INTERACTIONS && root.current) {
            const simId = useSceneStore.getState().activeSimId ?? 'dinatih';
            root.current.updateWorldMatrix(true, false);
            const pos = root.current.getWorldPosition(new Vector3());
            root.current.getWorldQuaternion(life.rotation);
            const yaw = life.euler.setFromQuaternion(life.rotation).y;
            dogSimSession.start(kind, agentId, simId, pos, yaw);
            hasSimSession.current = true;
            life.driver?.dispose();
            releaseDogRoute(life, agentId);
            life.autonomous = false;
            life.mode = 'rest';
            life.action = 'idle';
            manualOneShot.current = false;
            context().play('idle');
            invalidate();
          }
        } else if (value && value in SIMS4_DOG_LIFE_CLIPS) {
          dogSimSession.cancel(agentId);
          hasSimSession.current = false;
          const action = value as DogAction;
          playManualAction(action);
        }
      }
    };
    document.addEventListener('furniture-toggle', onToggle);
    return () => {
      document.removeEventListener('furniture-toggle', onToggle);
      dogSimSession.cancel(agentId);
    };
  }, [isPreview, navigationEnabled, agentId, life, adaptedClips, mixer, invalidate]);

  useFrame((_, delta) => {
    if (!isPreview && root.current) {
      const session = dogSimSession.current;
      if (session?.dogId === agentId) {
        if (session.phase === 'playing') {
          if (!session.dogStarted) {
            session.dogStarted = true;
            const dogAction = DOG_SIM_INTERACTIONS[session.kind].dogAction;
            life.action = dogAction;
            context().play(dogAction, true);
          }
          session.time += delta;
          if (session.time >= session.duration) {
            dogSimSession.cancel(agentId);
          }
        }
        invalidate();
      } else {
        if (hasSimSession.current) {
          hasSimSession.current = false;
          if (navigationEnabled) resumeDogBehavior(life, context());
        }
        if (manualOneShot.current) {
          life.remaining -= delta;
          if (life.remaining <= 0) {
            manualOneShot.current = false;
            if (navigationEnabled) resumeDogBehavior(life, context());
          }
        }
        if (navigationEnabled) {
          updateDogBehavior(life, context(), delta);
          snowTrail(root.current, DOG_ACTIVITY.runSpeed * delta, height / 7);
          root.current.getWorldQuaternion(life.rotation);
          cameraState.positions[agentId] = {
            x: life.position.x,
            y: life.position.y,
            z: life.position.z,
            yaw: life.euler.setFromQuaternion(life.rotation).y,
          };
        }
      }
    }
    mixer.update(delta);
    if (root.current) groundContact?.(root.current, restOffset.current);
  });

  return (
    <group
      ref={root}
      name={isPreview ? undefined : agentId === 'shiba' ? 'shiba-inu' : itemId}
      userData={isPreview ? {} : { dogBehavior: life, pieMenu: { label, actions: getObjectActionIds(itemId) } }}
    >
      {shadowSize && <BlobShadow size={shadowSize} />}
      <primitive object={scene} />
    </group>
  );
}
