import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { Line, useGLTF } from '@react-three/drei';
import { AnimationMixer, FileLoader, Quaternion, Vector3, type AnimationAction, type Group } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { computeRotYStep, turnInPlace } from '@features/scene/sims4/routing/avoidance';
import { GroundPoint } from '@features/scene/character/GroundPoint';
import { SimsInteractionProps, type InteractionPose } from '@features/scene/sims4/interactions/InteractionProps';
import type { MealProps } from '@features/scene/sims4/objects/MealProps';
import { CHAIR_CLIPS } from '@features/scene/sims4/autonomy/life';
import { bindSimsPostureActions, createPostureClips, loungeStandingYawOffsets, rootTrackPosition, transitionPostureAction } from '@features/scene/sims4/postures/actorPostures';
import { LOUNGE_SUPPORT_Y, LOUNGE_YAW_OFFSET, SOFA_CUSHION_TOP, initialFurnitureContacts, loungeCushionWeight, loungeWeight, smoothstep } from '@features/scene/sims4/postures/furnitureContacts';
import { bindObjectContacts } from '@features/scene/sims4/interactions/objectContacts';
import { createInteractionPlayback, INTERACTION_CLIPS } from '@features/scene/sims4/interactions/registry';
import { createDomesticPlayer, domesticClipNames, type DomesticManifest } from '@features/scene/sims4/postures/domestic';
import { DOMESTIC_MANIFEST, getAurigClipUrl } from '@features/scene/sims4/assetPaths';
import { applySeatOffset, resolveSeatBones } from '@features/scene/sims4/postures/seating';
import { measureWalkCycleSpeed, postureMotionCurve, walkTimeScale } from '@features/scene/character/walkCadence';
import { CHAIR_SEAT_HEIGHT } from '@features/scene/furniturePositions';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { configureSceneDraco } from '@features/scene/utils/sceneDracoLoader';
import { SIMS4_HOUSEHOLD } from '@features/sims4-comparison/sims4HouseholdAnimations';
import { SIMS4_LOUNGE_VARIATIONS } from '@features/sims4-comparison/sims4HouseholdAnimations';
import { LOUNGE_DRINK_SEQUENCES } from '@features/sims4-comparison/sims4LoungeDrinks';
import { EXTRA_SIMS, SIMSA_ACTOR } from '@features/scene/sims4/autonomy/simInfo';
import { SIMS4_GLB_PATH } from '@features/sims4-comparison/sims4Types';
import type { PreviewSimPlan } from './smartObjectPreviewSim';

export type PreviewSimActorId = 'dinatih' | 'simsa';

export const PREVIEW_SIM_ACTORS: ReadonlyArray<{ id: PreviewSimActorId; label: string }> = [
  { id: 'dinatih', label: 'Dinatih (auRig)' },
  { id: 'simsa', label: 'Simsa (auRig)' },
];

const PREVIEW_ACTOR_MODELS: Record<PreviewSimActorId, { glbPath: string; walkClipName: string }> = {
  dinatih: {
    glbPath: EXTRA_SIMS.find(sim => sim.id === 'dinatih')!.glbPath,
    walkClipName: 'walk_default',
  },
  simsa: {
    glbPath: SIMSA_ACTOR.glbPath,
    walkClipName: SIMSA_ACTOR.walkClip!,
  },
};

export type PreviewSimPhase = 'walking' | 'turning' | 'entering' | 'using' | 'exiting' | 'done';

export interface PreviewSimStatus {
  phase: PreviewSimPhase;
  clip: string;
  spawnDistanceCm: number;
}

const BLEND_SECONDS = 0.15;
const TURN_SPEED = 7;
const MIN_USE_SECONDS = 2.6;
const DONE_LOOP_DELAY = 0.9;
const LOUNGE_ACTIVITIES = [
  SIMS4_HOUSEHOLD.lounge[0],
  SIMS4_HOUSEHOLD.relax[0],
  SIMS4_HOUSEHOLD.nap[0],
  SIMS4_HOUSEHOLD.sunbathe[0],
  SIMS4_HOUSEHOLD.sunbatheLegUp[0],
  ...SIMS4_LOUNGE_VARIATIONS.map(([, clips]) => clips[0]),
  ...LOUNGE_DRINK_SEQUENCES.map(drink => drink.clips[0]),
];

function pickRandomLoungeClip() {
  return LOUNGE_ACTIVITIES[Math.floor(Math.random() * LOUNGE_ACTIVITIES.length)];
}

function ringPoints(poly: readonly { x: number; z: number }[], y: number): [number, number, number][] {
  if (!poly.length) return [];
  return [...poly, poly[0]].map(p => [p.x, y, p.z]);
}

export function SmartObjectPreviewActor({
  actorId,
  plan,
  runKey,
  paused,
  loop,
  showDebug,
  onStatus,
  onLoopReplay,
}: {
  actorId: PreviewSimActorId;
  plan: PreviewSimPlan;
  runKey: number;
  paused: boolean;
  loop: boolean;
  showDebug: boolean;
  onStatus?: (status: PreviewSimStatus) => void;
  onLoopReplay?: () => void;
}) {
  const scale = 100;
  const { glbPath, walkClipName } = PREVIEW_ACTOR_MODELS[actorId];

  const { scene: template } = useGLTFClone(glbPath);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const chairAssets = useGLTF(CHAIR_CLIPS.map(getAurigClipUrl));
  const interactionAssets = useGLTF(INTERACTION_CLIPS.map(getAurigClipUrl));
  const domesticJson = useLoader(FileLoader, DOMESTIC_MANIFEST);
  const domesticData = useMemo(() => JSON.parse(domesticJson as string) as DomesticManifest, [domesticJson]);
  const domesticAssets = useGLTF(domesticClipNames(domesticData).map(getAurigClipUrl));

  const bodyRef = useRef<Group>(null!);
  const poseRef = useRef<InteractionPose | undefined>(undefined);
  const emptyMealProps = useRef<MealProps>({});
  const world = useThree(state => state.scene);

  const { driver, supportRig } = useMemo(() => {
    const driver = clone(template) as Group;
    driver.scale.setScalar(scale);
    driver.updateMatrixWorld(true);
    const supportRig = clone(template) as Group;
    supportRig.scale.setScalar(scale);
    supportRig.updateMatrixWorld(true);
    return { driver, supportRig };
  }, [template, scale]);

  const tickRef = useRef<((delta: number) => void) | null>(null);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    const walkClip = animations.find(clip => clip.name === walkClipName);
    const idleClip = animations.find(clip => clip.name === 'idle_standing');
    if (!walkClip || !idleClip) throw new Error(`Clips de locomotion auRig introuvables (${walkClipName})`);

    const mixer = new AnimationMixer(driver);
    const walk = mixer.clipAction(walkClip);
    const idle = mixer.clipAction(idleClip).play();
    const interactions = createInteractionPlayback(mixer, interactionAssets.flatMap(asset => asset.animations));
    const postureClips = createPostureClips(interactions, chairAssets, driver);
    const postureActions = bindSimsPostureActions(mixer, driver, idleClip, postureClips);
    const speed = measureWalkCycleSpeed(walkClip, supportRig);

    const entryClip = plan.slot.isLounge ? postureClips.loungeSitClip : postureClips.sitClip;
    const exitClip = plan.slot.isLounge ? postureClips.loungeRiseClip : postureClips.riseClip;
    const entryAction = plan.slot.isLounge ? postureActions.loungeSit : postureActions.sit;
    const exitAction = plan.slot.isLounge ? postureActions.loungeRise : postureActions.rise;
    const standingYaw = plan.slot.isLounge ? loungeStandingYawOffsets(idleClip, entryAction.getClip(), exitAction.getClip()) : undefined;
    const entryCurve = postureMotionCurve(entryClip);
    const exitCurve = postureMotionCurve(exitClip);
    const bedSurfaceName = plan.slot.bedSurfaceName;
    const bedSurfaceNode = bedSurfaceName ? world.getObjectByName(bedSurfaceName) : undefined;
    const seatBones = plan.slot.seatAnchor ? resolveSeatBones(world, plan.slot.seatAnchor) : undefined;
    const seatHeightCm = seatBones
      ? body.parent!.worldToLocal(seatBones.pelvis.getWorldPosition(new Vector3())).y
      : plan.slot.seatHeightCm;
    const uprightRise = seatHeightCm - CHAIR_SEAT_HEIGHT * scale / 100;
    const domestic = plan.slot.isBedSleep
      ? createDomesticPlayer(world, driver, mixer, domesticData, [idleClip, ...domesticAssets.flatMap(asset => asset.animations)], supportRig)
      : null;
    const rootBone = driver.getObjectByName('b__ROOT_bind__');
    const restRootPos = rootBone?.position.clone() ?? new Vector3();
    const restRootQuat = rootBone?.quaternion.clone() ?? new Quaternion();
    let sleepActive = false;
    let lastSleepClip = idleClip.name;
    const objectContacts = bindObjectContacts(world, driver, body, actorId, 0);
    const furnitureContacts = initialFurnitureContacts();
    const loungeYaw = plan.slot.localRotY + LOUNGE_YAW_OFFSET;
    const rotateXz = (pos: { x: number; z: number }) => {
      const cos = Math.cos(loungeYaw);
      const sin = Math.sin(loungeYaw);
      return { x: (pos.x * cos + pos.z * sin) * scale, z: (-pos.x * sin + pos.z * cos) * scale };
    };
    const loungeStartOffset = rotateXz(rootTrackPosition(postureClips.loungeSitClip));
    const loungeEndOffset = rotateXz(rootTrackPosition(postureClips.loungeRiseClip, true));

    let active: AnimationAction = idle;
    const switchTo = (next: AnimationAction) => {
      if (active === next) return;
      active = transitionPostureAction(active, next, BLEND_SECONDS, postureActions, idle, walk);
    };

    let phase: PreviewSimPhase = 'walking';
    let waypointIndex = Math.min(1, plan.path.length - 1);
    let posX = plan.spawn.x;
    let posZ = plan.spawn.z;
    let rotY = plan.spawnYaw;
    let phaseTime = 0;
    let loungeClip = pickRandomLoungeClip();
    let reportedKey = '';

    const report = (clipName: string) => {
      const key = `${phase}:${clipName}`;
      if (key === reportedKey) return;
      reportedKey = key;
      onStatus?.({ phase, clip: clipName, spawnDistanceCm: plan.spawnDistanceCm });
    };

    body.position.set(posX, 0, posZ);
    body.rotation.set(0, rotY, 0);
    applySeatOffset(driver, undefined, rotY);
    report(idleClip.name);

    tickRef.current = (delta) => {
      objectContacts.restore();
      const dt = Math.min(delta, 0.05);
      let seatOffset: { x: number; z: number } | undefined;
      let y = 0;
      let yaw = rotY;
      let moved = 0;

      if (phase === 'walking') {
        const target = plan.path[waypointIndex] ?? plan.slot.approach;
        const dx = target.x - posX;
        const dz = target.z - posZ;
        const rem = Math.hypot(dx, dz);
        if (rem <= 0.5) {
          if (waypointIndex + 1 < plan.path.length) {
            waypointIndex++;
          } else {
            posX = plan.slot.approach.x;
            posZ = plan.slot.approach.z;
            phase = 'turning';
            switchTo(idle);
          }
        } else {
          const heading = Math.atan2(dx, dz);
          rotY = computeRotYStep(rotY, heading, TURN_SPEED, dt);
          const step = Math.min(rem, speed * dt);
          posX += (dx / rem) * step;
          posZ += (dz / rem) * step;
          moved = step;
          switchTo(walk);
        }
        walk.setEffectiveTimeScale(walkTimeScale(moved, dt, speed));
        mixer.update(dt);
        yaw = rotY;
      } else if (phase === 'turning') {
        const turnTargetRotY = plan.slot.localRotY + (standingYaw?.entry ?? 0);
        rotY = turnInPlace(rotY, turnTargetRotY, TURN_SPEED, dt);
        switchTo(idle);
        mixer.update(dt);
        yaw = rotY;
        if (rotY === turnTargetRotY) {
          rotY = plan.slot.localRotY;
          yaw = rotY;
          if (plan.slot.hasEntryExit) {
            phase = 'entering';
            switchTo(entryAction);
            mixer.update(0);
            if (plan.slot.isLounge) {
              yaw = loungeYaw;
              seatOffset = { x: -loungeStartOffset.x, z: -loungeStartOffset.z };
            }
          } else if (plan.slot.isBedSleep && domestic && bedSurfaceNode) {
            phase = 'using';
            phaseTime = 0;
            sleepActive = true;
            const sleepPlan = domestic.sleepTargetPlan(bedSurfaceNode, plan.smartObject.id, plan.slot.slotId, 0);
            domestic.start(sleepPlan);
            yaw = rotY;
          } else if (plan.slot.isBath) {
            phase = 'using';
            phaseTime = 0;
            const frame = interactions.sample(SIMS4_HOUSEHOLD.bath[0]);
            if (frame) switchTo(frame.action);
          } else {
            phase = 'using';
            phaseTime = 0;
            loungeClip = SIMS4_HOUSEHOLD.relax[0];
            switchTo(postureActions.seated);
          }
        }
      } else if (phase === 'entering') {
        switchTo(entryAction);
        mixer.update(dt);
        const duration = Math.max(1e-4, entryAction.getClip().duration);
        const progress = Math.min(1, entryAction.time / duration);
        const [sx, , sz] = plan.slot.localOffset;
        if (plan.slot.isLounge) {
          const blend = smoothstep(0, 0.52, progress);
          seatOffset = {
            x: (sx - posX) * blend - loungeStartOffset.x * (1 - blend),
            z: (sz - posZ) * blend - loungeStartOffset.z * (1 - blend),
          };
          y = loungeCushionWeight(entryAction, true, false, false) * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * scale);
          yaw = loungeYaw;
        } else {
          const alpha = entryCurve ? entryCurve(progress) : progress;
          seatOffset = { x: (sx - posX) * alpha, z: (sz - posZ) * alpha };
          const w = loungeWeight(entryAction, true, false, false);
          y = uprightRise * w;
        }
        if (entryAction.time >= duration) {
          phase = 'using';
          phaseTime = 0;
          loungeClip = pickRandomLoungeClip();
        }
      } else if (phase === 'using') {
        phaseTime += dt;
        const [sx, , sz] = plan.slot.localOffset;
        seatOffset = { x: sx - posX, z: sz - posZ };
        if (plan.slot.isLounge) {
          const frame = interactions.sample(loungeClip);
          if (frame) switchTo(frame.action);
          mixer.update(dt);
          y = SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * scale;
          yaw = rotY + LOUNGE_YAW_OFFSET;
          const clipDuration = active.getClip().duration;
          if (frame?.final && active.time >= clipDuration && phaseTime >= MIN_USE_SECONDS) {
            phase = 'exiting';
            switchTo(exitAction);
          }
        } else if (plan.slot.isBath) {
          const frame = interactions.sample(SIMS4_HOUSEHOLD.bath[0]);
          if (frame) switchTo(frame.action);
          mixer.update(dt);
          y = 0;
          const clipDuration = active.getClip().duration;
          if (frame?.final && active.time >= clipDuration) {
            phase = 'done';
            phaseTime = 0;
            seatOffset = undefined;
            switchTo(idle);
          }
        } else if (plan.slot.isBedSleep && domestic) {
          seatOffset = undefined;
          y = 0;
          const frame = domestic.update(dt, phaseTime >= MIN_USE_SECONDS);
          if (frame) {
            lastSleepClip = frame.animation;
          } else {
            sleepActive = false;
            rootBone?.position.copy(restRootPos);
            rootBone?.quaternion.copy(restRootQuat);
            phase = 'done';
            phaseTime = 0;
            active = idle.reset().setEffectiveWeight(1).play();
            mixer.update(0);
          }
        } else {
          switchTo(postureActions.seated);
          mixer.update(dt);
          y = uprightRise;
          if (phaseTime >= MIN_USE_SECONDS) {
            phase = 'exiting';
            switchTo(exitAction);
          }
        }
      } else if (phase === 'exiting') {
        switchTo(exitAction);
        mixer.update(dt);
        const duration = Math.max(1e-4, exitAction.getClip().duration);
        const progress = Math.min(1, exitAction.time / duration);
        const [sx, , sz] = plan.slot.localOffset;
        if (plan.slot.isLounge) {
          const blend = smoothstep(0.45, 1, progress);
          seatOffset = {
            x: (sx - posX) * (1 - blend) - loungeEndOffset.x * blend,
            z: (sz - posZ) * (1 - blend) - loungeEndOffset.z * blend,
          };
          y = loungeCushionWeight(exitAction, false, true, false) * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * scale);
          yaw = loungeYaw;
        } else {
          const alpha = 1 - (exitCurve ? exitCurve(progress) : progress);
          seatOffset = { x: (sx - posX) * alpha, z: (sz - posZ) * alpha };
          const w = loungeWeight(exitAction, false, true, false);
          y = uprightRise * w;
        }
        if (exitAction.time >= duration) {
          phase = 'done';
          phaseTime = 0;
          seatOffset = undefined;
          y = 0;
          rotY = plan.slot.localRotY + (standingYaw?.exit ?? 0);
          yaw = rotY;
          switchTo(idle);
          mixer.update(0);
        }
      } else {
        phaseTime += dt;
        switchTo(idle);
        mixer.update(dt);
        if (loop && phaseTime >= DONE_LOOP_DELAY) {
          onLoopReplay?.();
        }
      }

      body.position.set(posX, y, posZ);
      body.rotation.set(0, yaw, 0);
      applySeatOffset(driver, seatOffset, yaw);
      const seatedWeight = !plan.slot.isLounge && !plan.slot.isBath
        ? (phase === 'entering' || phase === 'exiting'
          ? loungeWeight(active, phase === 'entering', phase === 'exiting', false)
          : phase === 'using' ? 1 : 0)
        : 0;
      objectContacts.apply(active, furnitureContacts, undefined, seatedWeight, seatBones?.feet);
      const clipName = sleepActive ? lastSleepClip : active.getClip().name;
      poseRef.current = {
        x: posX + (seatOffset?.x ?? 0),
        y,
        z: posZ + (seatOffset?.z ?? 0),
        yaw,
        anim: clipName,
        animTime: active.time,
      };
      report(clipName);
    };

    return () => {
      domestic?.stop(true);
      rootBone?.position.copy(restRootPos);
      rootBone?.quaternion.copy(restRootQuat);
      objectContacts.restore();
      tickRef.current = null;
      poseRef.current = undefined;
      mixer.stopAllAction();
      mixer.uncacheRoot(driver);
    };
  }, [animations, chairAssets, interactionAssets, domesticAssets, domesticData, driver, supportRig, actorId, walkClipName, scale, plan, runKey, loop, world, onStatus, onLoopReplay]);

  useFrame((_, delta) => {
    if (paused) return;
    tickRef.current?.(delta);
  });

  const obstacleLines = useMemo(() => plan.obstaclePolys.map(poly => ringPoints(poly, 0.4)), [plan.obstaclePolys]);
  const inflatedLines = useMemo(() => plan.inflatedPolys.map(poly => ringPoints(poly, 0.4)), [plan.inflatedPolys]);
  const pathPoints = useMemo(() => plan.path.map(p => [p.x, 0.8, p.z] as [number, number, number]), [plan.path]);

  return (
    <group>
      {showDebug && (
        <group>
          {obstacleLines.map((pts, i) => pts.length > 1 && <Line key={`obs-${i}`} points={pts} color="#f59e0b" lineWidth={1.5} />)}
          {inflatedLines.map((pts, i) => pts.length > 1 && <Line key={`inf-${i}`} points={pts} color="#06b6d4" lineWidth={1.5} dashed dashSize={6} gapSize={4} />)}
          {pathPoints.length > 1 && <Line points={pathPoints} color="#10b981" lineWidth={2} />}
          <mesh position={[plan.spawn.x, 0.6, plan.spawn.z]} rotation-x={-Math.PI / 2}>
            <ringGeometry args={[4, 6, 20]} />
            <meshBasicMaterial color="#8b5cf6" />
          </mesh>
          <mesh position={[plan.slot.approach.x, 0.6, plan.slot.approach.z]} rotation-x={-Math.PI / 2}>
            <ringGeometry args={[4, 6, 20]} />
            <meshBasicMaterial color="#22c55e" />
          </mesh>
          <mesh position={[plan.slot.localOffset[0], 0.8, plan.slot.localOffset[2]]} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[4, 20]} />
            <meshBasicMaterial color="#ef4444" />
          </mesh>
        </group>
      )}
      <SimsInteractionProps rig={driver} actorId="preview-sim" meal={emptyMealProps} poseRef={poseRef} />
      <group ref={bodyRef} dispose={null}>
        <primitive object={driver} />
        <GroundPoint color="#0058a3" hipsBone={driver.getObjectByName('b__Pelvis__') ?? null} />
      </group>
    </group>
  );
}
