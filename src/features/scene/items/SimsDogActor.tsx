import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF, useHelper } from '@react-three/drei';
import { AnimationMixer, Group, LoopOnce, SkeletonHelper, Vector3, type AnimationAction, type AnimationClip, type Mesh } from 'three';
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
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { getObjectActionIds } from '../objectActions';
import { SIMS4_DOG_AL_REFERENCE_GLB_PATH } from '../../sims4-comparison/sims4DogTypes';
import { getDogClipUrl } from '../sims4/assetPaths';
import { followRoute, resetRoute, createRouteState } from '../sims4/routing/routeService';
import { computeSteeringVector, computeRotYStep } from '../sims4/routing/avoidance';
import { getWalkableGroundY } from '../sims4/routing/groundElevation';
import { RoutingScope } from '../sims4/routing/routingScope';
import { DOG_ONE_SHOTS, SIMS4_DOG_LIFE_CLIPS } from './dogLifeClips';
import { adaptCachedDogClip, setDogRefSceneForCache } from '../sims4/pets/petClipCache';
import { loadPetInteractionsCatalog } from '../sims4/pets/petInteractionsCatalog';
import { petInteractionManager, type PetActorId } from '../sims4/pets/petInteractionManager';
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
  displayName,
  path,
  height,
  startPosition,
  startYaw,
  isPreview = false,
  previewAnim = '',
  showSkeletonPreview = false,
  onSize,
}: {
  agentId: PetActorId;
  displayName?: string;
  path: string;
  height: number;
  startPosition?: [number, number, number];
  startYaw?: number;
  isPreview?: boolean;
  previewAnim?: string;
  showSkeletonPreview?: boolean;
  onSize?: (size: Vector3) => void;
}) {
  const label = displayName ?? (agentId === 'ulotte' ? 'Ulotte' : 'Ushiro');
  const { invalidate } = useThree();
  const { scene } = useGLTFClone(path);
  const { scene: refScene } = useGLTFClone(SIMS4_DOG_AL_REFERENCE_GLB_PATH);
  const clipAssets = useGLTF(CLIP_URLS, false, true, configureSceneDraco);
  const mixer = useMemo(() => new AnimationMixer(scene), [scene]);
  const root = useRef<Group>(null);
  const active = useRef<AnimationAction | null>(null);
  const life = useMemo(createDogBehavior, []);
  const snowTrail = useMemo(() => createGroundTrail('paw', height / 2), [height]);
  const [shadowSize, setShadowSize] = useState<[number, number] | null>(null);
  const showSkeletonGlobal = useSceneStore((s) => s.layers.skeleton);
  const showSkeleton = isPreview ? showSkeletonPreview : showSkeletonGlobal;
  const navigationEnabled = useRoutingEnabled();
  const muzzleRef = useRef<Vector3 | undefined>(undefined);
  const manualOneShot = useRef(false);
  const partnerScope = useMemo(() => new RoutingScope(), []);
  const partnerRoute = useMemo(createRouteState, []);
  const partnerLocal = useMemo(() => new Vector3(), []);
  const sessionAction = useRef<AnimationAction | null>(null);
  const lastSessionId = useRef<number | null>(null);
  const lastStepKey = useRef<string>('');
  useHelper(showSkeleton ? (root as any) : null, SkeletonHelper);

  const adaptedClips = useMemo(() => {
    setDogRefSceneForCache(refScene);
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
    size.multiplyScalar(scale);
    setShadowSize([size.x, size.z]);

    // Sample muzzle offset at mid-eat pose for bowl alignment
    const eatClip = adaptedClips.get(SIMS4_DOG_LIFE_CLIPS.eat)!;
    const eatAction = mixer.clipAction(eatClip).reset().play();
    mixer.setTime(eatClip.duration * 0.5);
    scene.updateMatrixWorld(true);
    const nose = scene.getObjectByName('b__NoseTip__');
    if (nose && root.current) {
      muzzleRef.current = root.current.worldToLocal(nose.getWorldPosition(new Vector3()));
    }
    eatAction.stop();
    mixer.stopAllAction();

    if (!isPreview && root.current) {
      if (startPosition) root.current.position.set(...startPosition);
      if (startYaw !== undefined) root.current.rotation.y = startYaw;
    }

    let unregister: (() => void) | undefined;
    if (!isPreview && navigationEnabled && root.current) {
      setAgentProfile(agentId, { radius: Math.max(size.x, size.z) / 2, height });
      root.current.updateWorldMatrix(true, false);
      root.current.getWorldPosition(life.position);
      resumeDogBehavior(life, context());
      unregister = petInteractionManager.registerPet({
        id: agentId,
        label,
        modelPath: path,
        getPose: () => {
          if (!root.current) return null;
          root.current.updateWorldMatrix(true, false);
          const pos = root.current.getWorldPosition(new Vector3());
          root.current.getWorldQuaternion(life.rotation);
          const yaw = life.euler.setFromQuaternion(life.rotation).y;
          return { x: pos.x, y: pos.y, z: pos.z, yaw };
        },
      });
    } else {
      const initialClip = (isPreview && previewAnim && adaptedClips.get(previewAnim)) || adaptedClips.get(SIMS4_DOG_LIFE_CLIPS.idle)!;
      active.current = mixer.clipAction(initialClip).reset().play();
    }
    onSize?.(size);
    invalidate();

    return () => {
      unregister?.();
      partnerScope.clear();
      resetRoute(partnerRoute, agentId);
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
      if (!isPreview && navigationEnabled) {
        life.driver?.dispose();
        removeAgentProfile(agentId);
        releaseDogRoute(life, agentId);
        delete cameraState.positions[agentId];
      }
    };
  }, [scene, path, height, adaptedClips, mixer, navigationEnabled, agentId, label, life, startPosition, startYaw, isPreview, onSize, invalidate, partnerScope, partnerRoute]);

  // Measure the camera mount after the model has been scaled to centimetres.
  useAnimalCamera(agentId, root, scene, isPreview, 'b__Head__', 'b__NoseTip__', ['b__L_Eye__', 'b__R_Eye__']);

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
      petInteractionManager.cancelForActor(agentId);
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
      if (key !== `${agentId}-action`) return;
      if (value === 'auto') {
        petInteractionManager.cancelForActor(agentId);
        manualOneShot.current = false;
        if (navigationEnabled && root.current) resumeDogBehavior(life, context());
        invalidate();
        return;
      }
      if (value?.startsWith('pet:')) {
        const interactionId = value.slice(4);
        const simId = useSceneStore.getState().activeSimId ?? 'dinatih';
        manualOneShot.current = false;
        releaseDogRoute(life, agentId);
        life.driver?.dispose();
        life.autonomous = false;
        life.mode = 'rest';
        life.action = 'idle';
        context().play('idle');
        void petInteractionManager.startPairOrSequence({ interactionId, petAId: agentId, simId });
        invalidate();
        return;
      }
      if (value?.startsWith('solo:')) {
        const clipId = value.slice(5);
        manualOneShot.current = false;
        releaseDogRoute(life, agentId);
        life.driver?.dispose();
        life.autonomous = false;
        life.mode = 'rest';
        void loadPetInteractionsCatalog().then(catalog => {
          const found = catalog.dogReactSolo.find(c => c.id === clipId)
            ?? catalog.dogObjectClips.find(c => c.id === clipId);
          if (found) void petInteractionManager.startDogSoloClip(agentId, found);
        });
        invalidate();
        return;
      }
      if (value && value in SIMS4_DOG_LIFE_CLIPS) {
        playManualAction(value as DogAction);
      }
    };
    document.addEventListener('furniture-toggle', onToggle);
    return () => {
      document.removeEventListener('furniture-toggle', onToggle);
      petInteractionManager.cancelForActor(agentId);
    };
  }, [isPreview, navigationEnabled, agentId, life, adaptedClips, mixer, invalidate]);

  useFrame((_, delta) => {
    if (!isPreview && root.current) {
      const session = petInteractionManager.getSessionForPet(agentId);
      if (session) {
        const isPetA = session.petAId === agentId;
        const myRole = isPetA ? (session.petARole ?? 'y') : (session.petBRole ?? 'x');
        if (lastSessionId.current !== session.id) {
          lastSessionId.current = session.id;
          lastStepKey.current = '';
          sessionAction.current = null;
          releaseDogRoute(life, agentId);
          partnerScope.clear();
          resetRoute(partnerRoute, agentId);
          life.driver?.dispose();
          life.autonomous = false;
          life.mode = 'rest';
          manualOneShot.current = false;
        }
        if (session.phase === 'loading') {
          if (life.action !== 'idle') {
            life.action = 'idle';
            context().play('idle');
          }
        } else if (session.phase === 'approaching') {
          if (isPetA) {
            // Anchor dog holds its pose and faces the interaction origin.
            life.position.set(session.anchorX, session.anchorY, session.anchorZ);
            if (root.current.parent) root.current.position.copy(root.current.parent.worldToLocal(partnerLocal.copy(life.position)));
            else root.current.position.copy(life.position);
            root.current.rotation.y = session.anchorYaw;
            if (life.action !== 'idle') {
              life.action = 'idle';
              context().play('idle');
            }
          } else {
            // Partner dog (al2al) routes cleanly with obstacle avoidance to native slot.
            partnerScope.poll(() => {
              const before = { x: life.position.x, z: life.position.z };
              const target = { x: session.partnerX, z: session.partnerZ };
              const dist = Math.hypot(target.x - before.x, target.z - before.z);
              if (dist <= 8) {
                life.position.set(target.x, getWalkableGroundY(target.x, target.z), target.z);
                if (root.current!.parent) root.current!.position.copy(root.current!.parent.worldToLocal(partnerLocal.copy(life.position)));
                else root.current!.position.copy(life.position);
                root.current!.rotation.y = session.partnerYaw;
                partnerScope.clear();
                resetRoute(partnerRoute, agentId);
                petInteractionManager.markArrived(session, 'petB');
                return;
              }
              const next = followRoute(partnerRoute, agentId, before, target, 55 * delta, (direction, remaining) => {
                const steer = computeSteeringVector(agentId, before.x, before.z, direction.x, direction.z, remaining);
                return { x: steer.steerX, z: steer.steerZ };
              });
              life.position.set(next.x, getWalkableGroundY(next.x, next.z), next.z);
              if (root.current!.parent) root.current!.position.copy(root.current!.parent.worldToLocal(partnerLocal.copy(life.position)));
              else root.current!.position.copy(life.position);
              if (next.x !== before.x || next.z !== before.z) {
                const yaw = Math.atan2(next.x - before.x, next.z - before.z);
                root.current!.getWorldQuaternion(life.rotation);
                const curYaw = life.euler.setFromQuaternion(life.rotation).y;
                root.current!.rotation.y += computeRotYStep(curYaw, yaw, DOG_ACTIVITY.turnSpeed, delta) - curYaw;
                if (life.action !== 'walk') {
                  life.action = 'walk';
                  context().play('walk');
                }
              }
            });
          }
        } else if (session.phase === 'playing') {
          const carryPose = isPetA ? petInteractionManager.getCarryBonePose(session) : null;
          if (carryPose) {
            // Native Sims 4 parent_event carry attachment (e.g. b__R_Stigmata).
            life.position.copy(carryPose.position);
            if (root.current.parent) root.current.position.copy(root.current.parent.worldToLocal(partnerLocal.copy(life.position)));
            else root.current.position.copy(life.position);
            root.current.rotation.y = session.partnerYaw;
          } else {
            // Lock exact native anchor / partner transform during playback.
            const tx = isPetA ? session.anchorX : session.partnerX;
            const tz = isPetA ? session.anchorZ : session.partnerZ;
            const ty = isPetA && (session.context === 'bathtub' || session.context === 'sofa')
              ? session.anchorY
              : getWalkableGroundY(tx, tz);
            const tyaw = isPetA ? session.anchorYaw : session.partnerYaw;
            life.position.set(tx, ty, tz);
            if (root.current.parent) root.current.position.copy(root.current.parent.worldToLocal(partnerLocal.copy(life.position)));
            else root.current.position.copy(life.position);
            root.current.rotation.y = tyaw;
          }

          const stepKey = `${session.id}:${session.stepIndex}:${myRole}`;
          const rawClip = petInteractionManager.getActiveRawClip(session, myRole);
          if (rawClip && lastStepKey.current !== stepKey) {
            lastStepKey.current = stepKey;
            const clipName = session.mode === 'pet_solo'
              ? (session.soloClip?.clip ?? rawClip.name)
              : (myRole === 'x' ? session.steps[session.stepIndex].clipX : session.steps[session.stepIndex].clipY);
            const adapted = adaptCachedDogClip(clipName, rawClip, scene, path);
            if (active.current) active.current.stop();
            const nextAction = mixer.clipAction(adapted);
            nextAction.reset().stopFading().setEffectiveWeight(1).setEffectiveTimeScale(1);
            nextAction.setLoop(LoopOnce, 1);
            nextAction.clampWhenFinished = true;
            nextAction.play();
            active.current = nextAction;
            sessionAction.current = nextAction;
            session.startedStepFor.add(agentId);
          }
          if (isPetA) {
            const done = petInteractionManager.advance(session, delta);
            if (done) {
              lastSessionId.current = null;
              lastStepKey.current = '';
              sessionAction.current = null;
              if (navigationEnabled) resumeDogBehavior(life, context());
            } else if (sessionAction.current) {
              sessionAction.current.time = Math.min(session.stepTime, sessionAction.current.getClip().duration);
            }
          } else if (sessionAction.current) {
            sessionAction.current.time = Math.min(session.stepTime, sessionAction.current.getClip().duration);
          }
          mixer.update(0);
          root.current.getWorldQuaternion(life.rotation);
          cameraState.positions[agentId] = {
            x: life.position.x,
            y: life.position.y,
            z: life.position.z,
            yaw: life.euler.setFromQuaternion(life.rotation).y,
          };
          invalidate();
          return;
        }
        root.current.getWorldQuaternion(life.rotation);
        cameraState.positions[agentId] = {
          x: life.position.x,
          y: life.position.y,
          z: life.position.z,
          yaw: life.euler.setFromQuaternion(life.rotation).y,
        };
        invalidate();
      } else {
        if (lastSessionId.current !== null) {
          lastSessionId.current = null;
          lastStepKey.current = '';
          sessionAction.current = null;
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
  });

  return (
    <group
      ref={root}
      name={isPreview ? undefined : agentId}
      userData={isPreview ? {} : { dogBehavior: life, pieMenu: { label, actions: getObjectActionIds(agentId) } }}
    >
      {shadowSize && <BlobShadow size={shadowSize} />}
      <primitive object={scene} />
    </group>
  );
}
