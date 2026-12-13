import { Suspense, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { Line, useGLTF } from '@react-three/drei';
import { AnimationMixer, FileLoader, Quaternion, Vector3, type AnimationAction, type Group, type Mesh, type Object3D } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { NavigationEnabledContext } from '@features/scene/ai/navigation/NavigationContext';
import { computeRotYStep } from '@features/scene/ai/agent/agentAvoidance';
import { Character } from '@features/scene/character/Character';
import { CharacterRuntimeProvider } from '@features/scene/character/CharacterRuntimeProvider';
import { GroundPoint } from '@features/scene/character/GroundPoint';
import { SimsInteractionProps, type InteractionPose } from '@features/scene/character/SimsInteractionProps';
import type { MealProps } from '@features/scene/character/SimsaMealProps';
import { bindStudioSkinToAurig, createAurigPoseBinder } from '@features/scene/character/bindStudioSkinToAurig';
import { CHAIR_CLIPS } from '@features/scene/character/simsaLife';
import { getStudioCharacterProps } from '@features/scene/character/sims4AurigRuntime';
import { bindSimsPostureActions, createSimsPostureClips, rootTrackPosition, transitionPostureAction } from '@features/scene/character/simsActorPostures';
import { LOUNGE_SUPPORT_Y, LOUNGE_YAW_OFFSET, SOFA_CUSHION_TOP, initialFurnitureContacts, loungeCushionWeight, loungeWeight, smoothstep } from '@features/scene/character/simsFurnitureContacts';
import { bindObjectContacts } from '@features/scene/character/simsaObjectContacts';
import { createInteractionPlayback, INTERACTION_CLIPS } from '@features/scene/character/simsInteractions';
import { createDomesticPlayer, DOMESTIC_MANIFEST, resolveBedSleepSurfaceName, type DomesticManifest } from '@features/scene/character/simsaDomestic';
import { applySeatOffset } from '@features/scene/character/simsSeating';
import { measureWalkCycleSpeed, postureMotionCurve, walkTimeScale } from '@features/scene/character/walkCadence';
import { findCharacter } from '@features/scene/characterConfig';
import { normalizeNonLaraCharacterMaterials } from '@features/scene/characterParts';
import { CHAIR_SEAT_HEIGHT } from '@features/scene/simsDining';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { configureSceneDraco } from '@features/scene/utils/sceneDracoLoader';
import { SIMS4_HOUSEHOLD } from '@features/sims4-comparison/sims4HouseholdAnimations';
import { SIMS4_LARA_GLB_PATH, SIMS4_LARA_SCALE } from '@features/sims4-comparison/sims4Lara';
import { LOUNGE_DRINK_SEQUENCES } from '@features/sims4-comparison/sims4LoungeDrinks';
import { getSims4CacheAurigUrl, SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '@features/sims4-comparison/sims4Types';
import { normalizeAngle, type PreviewSimPlan } from './smartObjectPreviewSim';

export type PreviewSimActorId = 'simsa' | 'lara-sim' | 'sims-native' | 'sims-mannequin';

export const PREVIEW_SIM_ACTORS: ReadonlyArray<{ id: PreviewSimActorId; label: string }> = [
  { id: 'simsa', label: 'Simsa (auRig)' },
  { id: 'lara-sim', label: 'Lara Sim' },
  { id: 'sims-native', label: 'Lara Native' },
  { id: 'sims-mannequin', label: 'Mannequin' },
];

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
  ...LOUNGE_DRINK_SEQUENCES.map(drink => drink.clips[0]),
];

function pickRandomLoungeClip() {
  return LOUNGE_ACTIVITIES[Math.floor(Math.random() * LOUNGE_ACTIVITIES.length)];
}

function ringPoints(poly: readonly { x: number; z: number }[], y: number): [number, number, number][] {
  if (!poly.length) return [];
  return [...poly, poly[0]].map(p => [p.x, y, p.z]);
}

function MannequinPreviewSkin({
  driver,
  modelPath,
  heightMetres,
  onReady,
}: {
  driver: Group;
  modelPath: string;
  heightMetres: number;
  onReady: (update: (() => void) | null) => void;
}) {
  const { scene: mannequinTemplate } = useGLTFClone(modelPath);
  useLayoutEffect(() => {
    const visibleSkin = clone(mannequinTemplate) as Group;
    normalizeNonLaraCharacterMaterials(visibleSkin, 'mannequin');
    const bound = bindStudioSkinToAurig(visibleSkin, driver, false, heightMetres, false);
    bound.update();
    onReady(bound.update);
    return () => {
      onReady(null);
      const studioSkin = driver.getObjectByName('StudioSkin');
      studioSkin?.removeFromParent();
    };
  }, [mannequinTemplate, driver, heightMetres, onReady]);
  return null;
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
  const isLaraSim = actorId === 'lara-sim';
  const usesNativeSkin = actorId === 'sims-native';
  const usesMannequinSkin = actorId === 'sims-mannequin';
  const usesExternalSkin = usesNativeSkin || usesMannequinSkin;
  const sourceModel = useMemo(() => findCharacter(usesMannequinSkin ? 'mannequin' : 'native')!, [usesMannequinSkin]);
  const scale = isLaraSim ? SIMS4_LARA_SCALE : 100;
  const walkClipName = actorId === 'simsa' ? 'walk_female' : 'walk_default';

  const { scene: template } = useGLTFClone(isLaraSim ? SIMS4_LARA_GLB_PATH : SIMS4_REAL_SIM_GLB_PATH);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const chairAssets = useGLTF(CHAIR_CLIPS.map(getSims4CacheAurigUrl));
  const interactionAssets = useGLTF(INTERACTION_CLIPS.map(getSims4CacheAurigUrl));
  const domesticJson = useLoader(FileLoader, DOMESTIC_MANIFEST);
  const domesticData = useMemo(() => JSON.parse(domesticJson as string) as DomesticManifest, [domesticJson]);
  const domesticAssets = useGLTF([...domesticData.cup.clips, ...domesticData.sleep.map(stage => stage.clip)].map(getSims4CacheAurigUrl));

  const bodyRef = useRef<Group>(null!);
  const poseRef = useRef<InteractionPose | undefined>(undefined);
  const emptyMealProps = useRef<MealProps>({});
  const skinPoseRef = useRef<(() => void) | null>(null);
  const world = useThree(state => state.scene);
  const invalidate = useThree(state => state.invalidate);

  const { driver, supportRig, bindPreviewRig } = useMemo(() => {
    const driver = clone(template) as Group;
    let bindPreviewRig: ReturnType<typeof createAurigPoseBinder> | null = null;

    if (usesExternalSkin) {
      const meshes: Mesh[] = [];
      driver.traverse(node => { if ((node as Mesh).isMesh) meshes.push(node as Mesh); });
      for (const mesh of meshes) mesh.removeFromParent();
      if (usesNativeSkin) bindPreviewRig = createAurigPoseBinder(driver);
    }
    driver.scale.setScalar(scale);
    driver.updateMatrixWorld(true);
    const supportRig = clone(template) as Group;
    supportRig.scale.setScalar(scale);
    supportRig.updateMatrixWorld(true);
    return { driver, supportRig, bindPreviewRig };
  }, [template, usesExternalSkin, usesNativeSkin, scale]);

  const registerSkin = useCallback((rig: Object3D | null) => {
    skinPoseRef.current = rig && bindPreviewRig ? bindPreviewRig(rig) : null;
    skinPoseRef.current?.();
    if (bodyRef.current) bodyRef.current.visible = Boolean(skinPoseRef.current);
    invalidate();
  }, [bindPreviewRig, invalidate]);

  const registerStaticSkin = useCallback((update: (() => void) | null) => {
    skinPoseRef.current = update;
    if (bodyRef.current) bodyRef.current.visible = Boolean(update);
    invalidate();
  }, [invalidate]);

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
    const postureClips = createSimsPostureClips(interactions, chairAssets, driver);
    const postureActions = bindSimsPostureActions(mixer, driver, idleClip, postureClips);
    const speed = measureWalkCycleSpeed(walkClip, supportRig);

    const entryClip = plan.slot.isLounge ? postureClips.loungeSitClip : postureClips.sitClip;
    const exitClip = plan.slot.isLounge ? postureClips.loungeRiseClip : postureClips.riseClip;
    const entryAction = plan.slot.isLounge ? postureActions.loungeSit : postureActions.sit;
    const exitAction = plan.slot.isLounge ? postureActions.loungeRise : postureActions.rise;
    const entryCurve = postureMotionCurve(entryClip);
    const exitCurve = postureMotionCurve(exitClip);
    const bedSurfaceName = plan.slot.isBedSleep
      ? resolveBedSleepSurfaceName(plan.smartObject.id, plan.slot.slotId)
      : plan.smartObject.id === 'bed-west' ? 'BedWestSleepSurface'
        : plan.smartObject.id === 'bed-east' ? 'BedEastSleepSurface'
        : plan.smartObject.id === 'bed-double' ? 'BedEastSleepSurface' : undefined;
    const bedSurfaceNode = bedSurfaceName ? world.getObjectByName(bedSurfaceName) : undefined;
    const bedSurfaceY = bedSurfaceNode?.getWorldPosition(new Vector3()).y;
    const seatHeightCm = bedSurfaceY ?? plan.slot.seatHeightCm;
    const uprightRise = seatHeightCm - CHAIR_SEAT_HEIGHT * scale / 100;
    const domestic = plan.slot.isBedSleep
      ? createDomesticPlayer(world, driver, mixer, domesticData, [idleClip, ...domesticAssets.flatMap(asset => asset.animations)], supportRig)
      : null;
    const rootBone = driver.getObjectByName('b__ROOT_bind__');
    const restRootPos = rootBone?.position.clone() ?? new Vector3();
    const restRootQuat = rootBone?.quaternion.clone() ?? new Quaternion();
    let sleepActive = false;
    let lastSleepClip = idleClip.name;
    const resolvedModelId = usesMannequinSkin ? 'mannequin' : usesNativeSkin ? 'native' : actorId;
    const actorHeight = usesExternalSkin ? sourceModel.height : 165;
    const minFootY = Math.max(0, (actorHeight - 165) * 0.52) + (usesNativeSkin ? 3 : 0);
    const objectContacts = bindObjectContacts(world, driver, body, resolvedModelId, minFootY);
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

    body.visible = !usesExternalSkin || Boolean(skinPoseRef.current);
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
        const turnTargetRotY = plan.slot.isLounge ? normalizeAngle(plan.slot.localRotY + Math.PI) : plan.slot.localRotY;
        rotY = computeRotYStep(rotY, turnTargetRotY, TURN_SPEED, dt);
        switchTo(idle);
        mixer.update(dt);
        yaw = rotY;
        if (Math.abs(normalizeAngle(turnTargetRotY - rotY)) <= 0.04) {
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
            switchTo(idle);
            mixer.update(0);
          }
        } else if (plan.slot.isLieDown) {
          const frame = interactions.sample(SIMS4_HOUSEHOLD.nap[0]);
          if (frame) switchTo(frame.action);
          mixer.update(dt);
          y = SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * scale;
          if (phaseTime >= MIN_USE_SECONDS) {
            phase = 'done';
            phaseTime = 0;
            switchTo(idle);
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
      objectContacts.apply(active, furnitureContacts, undefined, seatedWeight);
      skinPoseRef.current?.();
      const clipName = sleepActive ? lastSleepClip : active.getClip().name;
      poseRef.current = {
        x: posX + (seatOffset?.x ?? 0),
        y,
        z: posZ + (seatOffset?.z ?? 0),
        yaw,
        anim: clipName,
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
  }, [animations, chairAssets, interactionAssets, domesticAssets, domesticData, driver, supportRig, usesExternalSkin, usesMannequinSkin, usesNativeSkin, actorId, sourceModel.height, walkClipName, scale, plan, runKey, loop, world, onStatus, onLoopReplay]);

  useFrame((_, delta) => {
    if (paused) return;
    if (usesExternalSkin && !skinPoseRef.current) return;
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
        <primitive object={driver}>
          {usesNativeSkin && (
            <group scale={0.01}>
              <Suspense fallback={null}>
                <NavigationEnabledContext.Provider value={false}>
                  <CharacterRuntimeProvider isPreview>
                    <Character
                      key={sourceModel.id}
                      {...getStudioCharacterProps(sourceModel)}
                      instanceId={`preview-sim-${actorId}`}
                      previewRig={registerSkin}
                    />
                  </CharacterRuntimeProvider>
                </NavigationEnabledContext.Provider>
              </Suspense>
            </group>
          )}
          {usesMannequinSkin && (
            <Suspense fallback={null}>
              <MannequinPreviewSkin
                driver={driver}
                modelPath={`/${sourceModel.path}`}
                heightMetres={sourceModel.height / 100}
                onReady={registerStaticSkin}
              />
            </Suspense>
          )}
        </primitive>
        <GroundPoint color="#0058a3" hipsBone={driver.getObjectByName('b__Pelvis__') ?? null} />
      </group>
    </group>
  );
}
