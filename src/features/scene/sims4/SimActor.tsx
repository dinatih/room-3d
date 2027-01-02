import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { isSims4EatAnimation, SIMS4_VACUUM_START } from '../../sims4-comparison/sims4HouseholdAnimations';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, LoopOnce, Mesh, Quaternion, Vector3, type AnimationAction, type AnimationClip, type Group, type Object3D } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { cameraState } from '../cameraState';
import { readSubjectInput, SubjectDriver } from '../camera/subjectControls';
import { bindSimsCamera } from './camera';
import { useGLTFClone } from '../useGLTFClone';
import { CategoryLayerContext } from '../sceneLayer';
import { glbLocalBBox } from '../glbUtils';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { useSimsSharedAssets } from './sharedAssets';
import { petInteractionManager } from './pets/petInteractionManager';
import { createSimController, resetSimDeployment } from './autonomy/simController';
import { computeRotYStep, computeSteeringVector, setAgentVelocity } from './routing/avoidance';
import type { SimInstruction } from './objects/types';
import { ReservationHandler } from './reservations/reservationHandler';
import { LotZoneManager } from './objects/lotZone';
import { useRoutingEnabled } from './routing/RoutingContext';
import { getRandomSceneSpawn, getZoneDestination, isPointInsideWallOrObstacle } from './routing/destinations';
import { removeAgentProfile, setAgentProfile, getSimProfile } from './routing/obstacles';
import { measureHumanProfile } from './routing/profiles';
import { createRouteState, followRoute, getNavigationGraph, NavigationBlockedError, resetRoute } from './routing/routeService';
import { getWalkableGroundY } from './routing/groundElevation';
import { RoutingPending, RoutingScope } from './routing/routingScope';
import { bindSimsWalkStyles, measureWalkCycleSpeed, SIMS_WALK_STYLE_SHORT_LABELS, walkTimeScale } from '../character/walkCadence';
import { createInteractionPlayback, getAutonomousObjectInteractions, interactionActivityForSlot, interactionObjectId, interactionResource, interactionRoute, interactionTarget, isInteractionActivity, isInteractionStateAllowed, pickInteractionObject, type InteractionActivity } from './interactions/registry';
import { bathroomForObjectId, bathroomQueueReason, bathroomQueueRoute, isBathroomActivity, type SimsBathroomQueue } from './reservations/bathroomQueue';
import { SimsInteractionProps, type HairScissorsPose, type SpaBottlePose } from './interactions/InteractionProps';
import { spaMassageAssetPath } from './interactions/spaMassage';
import { fitHairSalonPose, hairSalonAssetPath } from './interactions/hairSalon';
import { fitSims4MassageBed } from '../../sims4-comparison/sims4MassageBed';
import { getCachedSceneObject } from '../utils/sceneAnchorCache';
import { isAppIdle } from '../idleState';
import { GroundPoint } from '../character/GroundPoint';
import { SimsaMealProps, type MealProps } from './objects/MealProps';
import { applySleepOutcome, createDomesticPlayer, domesticRoute, DOMESTIC_WAIT, type DomesticPlan } from './postures/domestic';
import { lifeClock, simulationClock, sleepRestRecovery } from '../simulationTime';
import { UTAKER_DOUBLE_SLEEP_SLOTS, utakerFreeSide, utakerSleepSurfaceName } from '../items/utakerBedRig';
import { MAX_SIMS_FRAME_DELTA, SIM_OUTFIT_GLBS, SIM_IDS, currentOutfitForActor, simScale, type SimInfoConfig, type SimId } from './autonomy/simInfo';
import type { OutfitCategory } from './tuning';
import { createOutfitSwapper } from './outfitSwap';
import { simsDayPhase } from './autonomy/dayPhase';
import { useWeather } from '../Weather';
import { SIMS_DAMIEN_SHELTER_REASON, SIMS_SHELTER_REASON, SIMS_YOGA_SHELTER_REASON, isOutdoorActivity, simsNeedsShelter, simsSeekShelter, simsShelterRoute } from './autonomy/weatherShelter';

import type { FurnitureContacts } from './postures/furnitureContacts';
import { advanceMealHunger, createMotives, finishMealStep, MEAL_TOILET_REASON, mealCompletionClip, mealProps, MOTIVE_MAX, MOTIVE_MIN, observeMealToiletBreak, observeSimsCleaning, cleaningChoreNeeded, recoverMotive, releaseSimsMeal, reserveMealStep, restoreSimsMeal, satisfyMotives, startSimsMeal, tickMotives, tryMealToiletBreak, URGENT_BLADDER_MOTIVE, type MealProgress, type Motives } from './autonomy/life';
import { simulationMinutes } from '../simulationTime';
import { isMealCommand, isRestCommand, isSimsKissNGrind, isSimsMultiActor, type SimsCommandQueue, type SimsCommandRequest, type SimsMultiActorKind } from './interactions/commands';
import { resolveObjectInteractionCommand } from './objects/objectInteractions';
import { bedLayoutBlock } from './objects/bedLayout';
import { DUST_PASSIVE_PER_MINUTE, DUST_PRESENCE_PER_MINUTE, HOUSEHOLD_CLEANING_LEAD, HOUSEHOLD_SIZE, ROOM_LABELS, STUDIO_VACUUM_RESOURCE, VACUUM_CHORES, VACUUM_ROOMS, VACUUM_ROOM_CHORES, isHouseholdChore, isHouseholdCleaningLead, isVacuumChore, isVacuumRoom, vacuumRoomForChore, type SimsHousehold, type VacuumRoom } from './autonomy/household';
import { scheduledWakeMinute } from './autonomy/routines';
import { createSimsMorning, isMorningChore } from './autonomy/morning';
import { activeSceneActors, bindSimsMultiActor, kissNGrindAssetPath, multiActorMealProps, requestedGuests, multiActorClips, type createSocialScenes, type SimsMultiActorScene } from './interactions/multiActorScenes';
import { autonomousAffordance, autonomousSoloRoute, availableAutonomousInteractions, isAffordanceAvailable } from './autonomy/autonomousInteractions';
import { getAnimationDef } from '../animations/animationResolver';
import { getSims4YogaMatPlacement, SIMS4_YOGA_MAT_MODEL_YAW } from '../animations/sims4YogaManifest';
import { adaptClipToRootScale, loadAurigAnimationAsset, prepareAurigAnimationAsset, transformAurigRoot } from './aurigRuntime';
import { captureAnimationRig } from '../character/animationSerialization';
import { ActorAnimationHeatmap } from '../animations/ActorAnimationHeatmap';
import { appLog } from '@/appLog';
import { bindSimsCareRig, careStatus, completeSimsScene, EXERCISE_ENERGY_COST, isCarePose } from './interactions/care';
import { sampleSeatedHug, sampleStandingHug } from './interactions/hugClips';
import { seatedHugShiftFor } from './interactions/spontaneousHugs';
import { isYogaRoomVisible, yogaSessionRoute, type SimsYogaSession } from './autonomy/yogaSession';
import { zumbaSessionRoute, type SimsZumbaSession } from './autonomy/zumbaSession';
import { salsaSessionRoute, type SimsSalsaSession } from './autonomy/salsaSession';
import { isZumbaAnimation } from '../animations/zumbaManifest';
import { YOGA_MAT_SURFACE_Y } from './objects/YogaMats';
import { SIMS_KITCHEN_RESOURCE, type createSimsFurnitureQueue } from './reservations/furnitureQueue';

import type { BuffManager } from './autonomy/buffs';
import { getSimTraits, traitBuffForBroadcast } from './autonomy/traits';
import { autonomyVarietyTier, choreAdvertisement as getChoreAdvertisement, OBJECT_ADVERTISEMENTS, scoreAutonomyCandidate } from './autonomy/autonomyScorer';
import { getObjectDefinition } from './objects/definitionManager';
import { restoreSimsActor, type SimsDayCheckpoint } from './autonomy/dayCheckpoint';
import { restRoute, SIMS_SEAT_IDLE } from './postures/seating';
import { createSeatedIdlePlayback } from './postures/seatingSocial';
import { bindSimsPostureActions, createPostureClips, createPostureDriver, POSTURE_BLEND_SECONDS, transitionPostureAction } from './postures/actorPostures';
import { createSimsGroupIntermission } from './interactions/groupIntermission';
import { createSimsDishCleanup } from './interactions/dishCleanup';
import { bindObjectContacts } from './interactions/objectContacts';
import { kitchenClearanceRoute, KITCHEN_CLEARANCE_REASON } from './routing/kitchenPassage';
import { SIM_LOADING, SIMS_WAIT_ON_SEAT, simsActivity, simsBetweenActions, simsMultiActorWait, simsName, type SimsActivity, type SimsActivityListener } from './autonomy/activity';
import { nextSimsActivity } from './autonomy/nextActivity';
import { bindSims4Physics } from './physics';
import { bindSims4CartoonFace } from './cartoonFace';
import { useSceneStore } from '../store/useSceneStore';
import { HeartParachute, type HeartParachuteHandle } from '../character/HeartParachute';
import { bindSimsArrival, SIMS_ARRIVAL_CLIP_URLS } from './postures/arrival';
import { hasSims4LaraPendant, Sims4Pendant, sims4LaraPendantCordColor, type Sims4PendantHandle } from './Pendant';

const WALK = 'walk_default';
const IDLE = 'idle_standing';
const PAUSE = 3;
const ARRIVAL_INTERVAL_SECONDS = 1;
const DREAM_MIN_SLEEP_MINUTES = 2;

const scaledSupportRigs = new WeakMap<Group, Group>();
function getScaledSupportRig(template: Group): Group {
  let rig = scaledSupportRigs.get(template);
  if (!rig) {
    rig = clone(template) as Group;
    rig.scale.setScalar(100);
    rig.updateMatrixWorld(true);
    scaledSupportRigs.set(template, rig);
  }
  return rig;
}

export function SimActor({ actor, arrivals, playArrival, furnitureContacts, commands, onNeeds, onActivity, multiActorScenes, yogaSession, zumbaSession, salsaSession, bathroomQueue, furnitureQueue, household, checkpoint, moods }: {
  actor: SimInfoConfig; arrivals: Map<SimId, number>; playArrival: boolean; furnitureContacts: FurnitureContacts; commands: SimsCommandQueue;
  onActivity: SimsActivityListener;
  onNeeds: (actor: SimId, needs: Motives) => void;
  multiActorScenes: ReturnType<typeof createSocialScenes>;
  yogaSession: SimsYogaSession;
  zumbaSession: SimsZumbaSession;
  salsaSession: SimsSalsaSession;
  bathroomQueue: SimsBathroomQueue;
  furnitureQueue: ReturnType<typeof createSimsFurnitureQueue>;
  household: SimsHousehold;
  checkpoint: SimsDayCheckpoint;
  moods: BuffManager;
}) {
  const { id, label, height: configuredHeight, glbPath, walkClip: walkClipName = WALK } = actor;
  const { scene: driver } = useGLTFClone(glbPath);
  const { scene: supportTemplate } = useGLTF(SIMS4_REAL_SIM_GLB_PATH, false, true, configureSceneDraco);
  const arrivalAssets = useGLTF(SIMS_ARRIVAL_CLIP_URLS, false, true, configureSceneDraco);
  const arrivalClips = useMemo(() => arrivalAssets.map((asset, index) =>
    prepareAurigAnimationAsset(SIMS_ARRIVAL_CLIP_URLS[index], asset)), [arrivalAssets]);
  const {
    animations, walkAssets, chairAssets, interactionAssets, phone,
    hugClips: { hugData, standingActions, seatedActions },
    exerciseAssets, domesticData, domesticAssets,
  } = useSimsSharedAssets();
  const controls = useRef(furnitureContacts);
  controls.current = furnitureContacts;
  const markers = useRef<Group>(null!);
  const bodyRef = useRef<Group>(null!);
  const groundPoint = useRef<Group>(null!);
  const parachute = useRef<HeartParachuteHandle>(null!);
  const props = useRef<MealProps>({});
  const spaBottle = useRef<SpaBottlePose | undefined>(undefined);
  const hairScissors = useRef<HairScissorsPose | undefined>(undefined);
  const tick = useRef<((delta: number) => void) | null>(null);
  const heatmapClip = useRef<(() => AnimationClip | null) | null>(null);
  const physics = useRef<ReturnType<typeof bindSims4Physics>>(null);
  const cartoonFace = useRef<ReturnType<typeof bindSims4CartoonFace>>(null);
  const pendantRef = useRef<Sims4PendantHandle>(null);
  const outfitRef = useRef<OutfitCategory>('EVERYDAY');
  const cameraRef = useRef<ReturnType<typeof bindSimsCamera> | null>(null);
  const activeSlotRef = useRef<{ objectId?: string; slotId?: string } | undefined>(undefined);
  const showPendant = hasSims4LaraPendant(id);
  const world = useThree(state => state.scene);
  const invalidate = useThree(state => state.invalidate);
  const enabled = useRoutingEnabled();
  const heatmapGround = useSceneStore(state => state.layers.debugAnimationHeatmap);
  const heatmapVolume = useSceneStore(state => state.layers.debugAnimationHeatmap3D);
  const useRealHeight = useSceneStore(state => state.layers.characterRealHeight ?? true);
  const cartoonFaces = useSceneStore(state => state.layers.cartoonFaces);
  const cartoonFaceIntensity = useSceneStore(state => state.layers.cartoonFaceIntensity);
  const showAccessories = useSceneStore(state => state.layers.accessories ?? true);
  const characterShadows = useSceneStore(state => state.layers.characterShadows ?? true);
  const driverScale = simScale(actor, useRealHeight);

  const { profile, actorHeight } = useMemo(() => {
    driver.scale.setScalar(1);
    const height = configuredHeight ?? glbLocalBBox(driver, true).getSize(new Vector3()).y * 100;
    driver.scale.setScalar(100);
    driver.updateMatrixWorld(true);
    return { profile: measureHumanProfile(driver, height), actorHeight: height };
  }, [driver, configuredHeight]);
  useLayoutEffect(() => {
    driver.scale.setScalar(driverScale);
    driver.updateMatrixWorld(true);
    invalidate();
  }, [driver, driverScale, invalidate]);
  useLayoutEffect(() => {
    driver.traverse(node => {
      if (!(node instanceof Mesh)) return;
      node.castShadow = characterShadows;
      node.receiveShadow = characterShadows;
    });
    invalidate();
  }, [driver, characterShadows, invalidate]);
  // The navigation updates the rig offset as the actor moves into and out of a seat.
  const heatmapRig = useMemo(() => ({ ...captureAnimationRig(driver), position: [0, 0, 0] }), [driver, actorHeight]);
  const supportRig = useMemo(() => getScaledSupportRig(supportTemplate), [supportTemplate]);

  useLayoutEffect(() => {
    const binding = bindSims4Physics(driver, id !== 'dinatih');
    const faceBinding = bindSims4CartoonFace(driver);
    physics.current = binding;
    cartoonFace.current = faceBinding;
    const { cartoonFaces, cartoonFaceIntensity } = useSceneStore.getState().layers;
    faceBinding?.apply({ cartoonFaces, cartoonFaceIntensity });
    return () => {
      faceBinding?.dispose();
      cartoonFace.current = null;
      binding.dispose();
      physics.current = null;
    };
  }, [driver, id]);
  useLayoutEffect(() => {
    cartoonFace.current?.apply({ cartoonFaces, cartoonFaceIntensity });
    invalidate();
  }, [cartoonFaces, cartoonFaceIntensity, invalidate]);

  useLayoutEffect(() => {
    if (!enabled) return;
    const body = bodyRef.current;
    const walkClip = animations.find(clip => clip.name === walkClipName);
    const idleClip = animations.find(clip => clip.name === IDLE);
    if (!walkClip || !idleClip) throw new Error(`Clips de locomotion manquants pour ${label}`);
    const objectContacts = bindObjectContacts(world, driver, body, id, 0);
    const show = (point: Vector3 | null, target: Vector3) => {
      markers.current.visible = true;
      markers.current.children[0].visible = point !== null;
      if (point) markers.current.children[0].position.copy(point);
      markers.current.children[1].position.copy(target);
    };
    const camera = bindSimsCamera(id, driver, body, actorHeight, driver);
    cameraRef.current = camera;
    const mixer = new AnimationMixer(driver);
    const walk = mixer.clipAction(walkClip);
    const walkingStyle = bindSimsWalkStyles(mixer, supportRig, walkAssets.flatMap(asset => asset.animations), walk);
    const sharedActions = new Map([...standingActions, ...exerciseAssets.flatMap(asset => asset.animations)].map(clip => [clip.name, mixer.clipAction(clip)]));
    const petScope = new RoutingScope();
    const petRoute = createRouteState();
    let petLastSessionId: number | null = null;
    let petLastStepKey = '';
    let petAction: AnimationAction | null = null;
    const unregisterPetSim = petInteractionManager.registerSim({
      id,
      getPose: () => ({ x: body.position.x, y: body.position.y, z: body.position.z, yaw: body.rotation.y }),
      getBoneWorldPose: (boneName: string) => {
        const bone = driver.getObjectByName(boneName);
        if (!bone) return null;
        bone.updateWorldMatrix(true, false);
        return {
          position: bone.getWorldPosition(new Vector3()),
          quaternion: bone.getWorldQuaternion(new Quaternion()),
        };
      },
    });
    const idle = mixer.clipAction(idleClip).play();
    const interactions = createInteractionPlayback(mixer, interactionAssets.flatMap(asset => asset.animations));
    const seatedIdle = createSeatedIdlePlayback(mixer, interactions.getClip, driver, phone, id === 'dinatih');
    const postureClips = createPostureClips(interactions, chairAssets, driver);
    const postureActions = bindSimsPostureActions(mixer, driver, idleClip, postureClips);
    for (const clip of seatedActions) {
      sharedActions.set(clip.name, mixer.clipAction(clip));
    }
    const domestic = createDomesticPlayer(world, driver, mixer, domesticData, [idleClip, ...domesticAssets.flatMap(asset => asset.animations)], supportRig);
    // Measure the animated auRig feet before the display skin's joints can take precedence.
    const speed = measureWalkCycleSpeed(walkClip, supportRig);
    setAgentProfile(id, profile);
    const spawn = getRandomSceneSpawn(id);
    const first: SimInstruction[] = [{ type: 'WAIT', animation: IDLE, duration: 0.5 }];
    body.position.set(spawn.x, 0, spawn.z);
    const controller = createSimController(id, first, false, () => ({
      x: body.position.x, y: body.position.y, z: body.position.z, rotY: body.rotation.y,
    }), undefined, true, { animation: walkClipName, speed, recoverStalls: true });
    const disconnect = controller.connect();
    const manual = new SubjectDriver(id);
    const finishManual = () => {
      const { x, y, z } = body.position;
      controller.setPosition(x, y, z);
      controller.setRotation(body.rotation.y);
      setAgentVelocity(id, null);
    };
    const postures = createPostureDriver({
      actorId: id, world, rig: driver, agent: controller,
      clips: postureClips, actions: postureActions, idle, walk, seatedIdle,
    });
    const interactionActions = new Map<string, { action?: AnimationAction; error?: string }>();
    let disposed = false;
    const loadInteractionAction = (name: string, path = getAnimationDef(name)?.path, preserveWorldTravel = false) => {
      const cached = interactionActions.get(name);
      if (cached) return cached;
      const load: NonNullable<ReturnType<typeof interactionActions.get>> = {};
      if (!path?.endsWith('.aurig.glb')) throw new Error(`Animation auRig introuvable : ${name}`);
      interactionActions.set(name, load);
      void loadAurigAnimationAsset(`/${path}`).then(source => {
        if (disposed) return;
        const matPlacement = getSims4YogaMatPlacement(name);
        let clip = source;
        if (matPlacement) {
          const nativeToStudio = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -SIMS4_YOGA_MAT_MODEL_YAW);
          const position = new Vector3(...matPlacement.pos).applyQuaternion(nativeToStudio);
          position.y += YOGA_MAT_SURFACE_Y / driver.scale.x;
          const rotation = nativeToStudio.multiply(new Quaternion(...matPlacement.rot)).normalize();
          clip = transformAurigRoot(source, position, rotation);
        } else if (isZumbaAnimation(name)) {
          clip = transformAurigRoot(source, new Vector3(0, YOGA_MAT_SURFACE_Y / driver.scale.x, 0), new Quaternion());
        } else if (preserveWorldTravel) {
          clip = adaptClipToRootScale(source, 100 / driver.scale.x);
        }
        const action = mixer.clipAction(clip);
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
        load.action = action;
        invalidate();
      }).catch(error => {
        if (disposed) return;
        load.error = `Échec du chargement de ${name} · ${error instanceof Error ? error.message : String(error)}`;
        invalidate();
      });
      return load;
    };
    const loadStandingHugAction = (name: string, url: string) => {
      const existing = sharedActions.get(name);
      if (existing) return existing;
      const cached = interactionActions.get(name);
      if (cached) return cached.action;
      const load: NonNullable<ReturnType<typeof interactionActions.get>> = {};
      interactionActions.set(name, load);
      void loadAurigAnimationAsset(url).then(clip => {
        if (disposed) return;
        const action = mixer.clipAction(clip);
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
        sharedActions.set(name, action);
        load.action = action;
        invalidate();
      }, error => {
        if (disposed) return;
        load.error = `Échec du chargement de ${name} · ${error instanceof Error ? error.message : String(error)}`;
        invalidate();
      });
      return undefined;
    };
    const configure = (scenario: SimInstruction[]) => postures.configureRoute(scenario);
    let active = idle;
    let activeCycle = 0;
    const seatedHugActions = new Set<AnimationAction>();
    let lastSeatedHugShift: { x: number; z: number } | undefined;
    let activeSoloStep: SimInstruction | undefined;
    let preparedMultiActor: SimsMultiActorScene | undefined;
    let multiActorLoads: ReturnType<typeof loadInteractionAction>[] = [];
    const spaRestores = new Map<Object3D, () => void>();
    let activity: SimsActivity = SIM_LOADING;
    let invitedWait: ReturnType<typeof simsMultiActorWait> | undefined;
    configure(first);
    const needs = { ...(checkpoint.actor(id)?.needs ?? createMotives(id)) };
    const intermission = createSimsGroupIntermission(id, multiActorScenes, needs);
    const mealWork = createSimsDishCleanup(() => household.ate());
    const morning = createSimsMorning(id, checkpoint.actor(id)?.morning);
    restoreSimsActor(checkpoint, id, controller, body, configure, IDLE);
    const dreamWakeSpawn = id === 'dinatih' && !checkpoint.actor(id) && !checkpoint.restoring && !arrivals.has(id);
    let dreamSleepPlan: ReturnType<typeof domestic.sleepTargetPlan> | undefined;
    let dreamSleepPending = dreamWakeSpawn;
    let dreamSleepSlot: { objectId: string; slotId: string } | undefined;
    const ensureDreamSleepPlan = () => {
      if (dreamSleepPlan) return dreamSleepPlan;
      const { furniture, extraStates } = useSceneStore.getState();
      const double = furniture.bedDouble;
      const wall = extraStates['bed-position'] ? 'east' : 'west';
      const side = double ? utakerFreeSide(wall) : 'east';
      const surface = world.getObjectByName(utakerSleepSurfaceName(side));
      if (!surface) return undefined;
      const objectId = double ? 'bed-double' : `bed-${side}`;
      const slotId = double ? UTAKER_DOUBLE_SLEEP_SLOTS[wall].slotId : 'lie-down';
      const wakePlan = domestic.sleepTargetPlan(surface, objectId, slotId);
      dreamSleepPlan = wakePlan;
      ReservationHandler.claimSlot(wakePlan.objectId, wakePlan.slotId, id);
      dreamSleepSlot = { objectId: wakePlan.objectId, slotId: wakePlan.slotId };
      return dreamSleepPlan;
    };
    const beginDreamSleep = (targetPlan: NonNullable<typeof dreamSleepPlan>) => {
      outfitRef.current = 'SLEEP';
      inPyjamas = true;
      plan = targetPlan;
      configure(domesticRoute(targetPlan));
      dreamSleepPending = false;
    };
    const arrival = playArrival && !checkpoint.restoring && !arrivals.has(id)
      ? bindSimsArrival(mixer, idle, driver, body, arrivalClips)
      : undefined;
    let arrivalStarted = false;
    let arrivalPlaying = Boolean(arrival);
    if (arrival) {
      body.visible = false;
      if (dreamWakeSpawn) outfitRef.current = 'SLEEP';
    } else if (!arrivals.has(id)) {
      arrivals.set(id, -Infinity);
    }
    const hasShower = () => Boolean(getCachedSceneObject(world, 'shower-water'));
    let elapsed = 0;
    let needsSecond = -1;
    let lastDustMinutes = simulationClock.minutes;
    let routinePreview: string | undefined;
    let sleeping = false;
    let inPyjamas = false;
    let scheduledSleep = false;
    let lastSleepDay = checkpoint.actor(id)?.sleepDay ?? 0;
    let plan: DomesticPlan | undefined;
    let socialRetryAt = 0;
    let previousAutonomousActivity: string | undefined;
    const recordAutonomousActivity = (activity: string) => {
      previousAutonomousActivity = activity;
    };
    let soloAutonomous = false;
    let yogaActive = false;
    const leaveYoga = () => {
      if (!yogaActive) return;
      yogaActive = false;
      yogaSession.leave(id);
    };
    const joinYoga = () => {
      const joined = yogaSession.join(id, controller.state, getNavigationGraph(getSimProfile(id)));
      if (!joined) return false;
      loadInteractionAction(joined.initialPoseId);
      yogaActive = true;
      configure(yogaSessionRoute(joined.spot, joined.rotY));
      return true;
    };
    let zumbaActive = false;
    const leaveZumba = () => {
      if (!zumbaActive) return;
      zumbaActive = false;
      zumbaSession.leave(id);
    };
    const joinZumba = () => {
      const joined = zumbaSession.join(id, controller.state, getNavigationGraph(getSimProfile(id)));
      if (!joined) return false;
      loadInteractionAction(joined.initialClipId);
      zumbaActive = true;
      configure(zumbaSessionRoute(joined.spot, joined.rotY));
      return true;
    };
    let salsaActive = false;
    const leaveSalsa = () => {
      if (!salsaActive) return;
      salsaActive = false;
      salsaSession.leave(id);
    };
    const joinSalsa = (preferredPartner?: SimId) => {
      const joined = salsaSession.join(id, controller.state, getNavigationGraph(getSimProfile(id)), preferredPartner);
      if (!joined) return undefined;
      loadInteractionAction(joined.initialClipId, undefined, true);
      salsaActive = true;
      configure(salsaSessionRoute(joined.spot, joined.rotY));
      return joined;
    };
    const startSoloAutonomous = (route: SimInstruction[]) => {
      route.forEach(step => loadInteractionAction(step.animation!));
      configure(route);
      soloAutonomous = true;
    };
    const CORE_AUTONOMY_ACTIVITIES = [
      'meal', 'social', 'sleep', 'rest', 'autonomousInteraction', 'yoga', 'zumba', 'salsa', 'garden', 'dance',
      'kissNGrindDance', 'kissNGrindKiss', 'kissNGrindTease', 'spaMassage', 'hairStyling',
      ...VACUUM_CHORES,
    ] as const;
    const heardBroadcasts = new Set<string>();
    const isLeadSleeping = () => multiActorScenes.isActorSleeping(HOUSEHOLD_CLEANING_LEAD);
    const canWashAfterMeal = () => isHouseholdCleaningLead(id) || cleaningChoreNeeded(household, 'dishes', id, isLeadSleeping());
    const isNeighborRoomVisible = (room: VacuumRoom) =>
      (room !== 'west_neighbor' && room !== 'east_neighbor') || useSceneStore.getState().layers.neighbors;
    const isChoreAvailable = (activity: string, sheltered: boolean) => {
      if (activity === 'sleep') return simsDayPhase().nightDay !== null && lastSleepDay !== simsDayPhase().nightDay;
      if (activity === 'social') return elapsed >= socialRetryAt;
      if (isSimsKissNGrind(activity)) return elapsed >= socialRetryAt && multiActorScenes.canInitiateKissNGrind(id, activity);
      if (activity === 'spaMassage') return elapsed >= socialRetryAt && multiActorScenes.canInitiateSpaMassage(id);
      if (activity === 'hairStyling') return elapsed >= socialRetryAt && multiActorScenes.canInitiateHairSalon(id);
      if (activity === 'meal') return !multiActorScenes.preparingMeal && interactionRoute('fridge', id, false).length > 0;
      if (activity === 'shower') return hasShower() || isYogaRoomVisible();
      if (isInteractionActivity(activity) && !isInteractionStateAllowed(activity)) return false;
      if (!isHouseholdChore(activity)) return true;
      if (!cleaningChoreNeeded(household, activity, id, isLeadSleeping())) return false;
      if (sheltered && isOutdoorActivity(activity)) return false;
      if (isVacuumChore(activity)) {
        const room = vacuumRoomForChore(activity);
        return isNeighborRoomVisible(room) && !furnitureQueue.isBusy(STUDIO_VACUUM_RESOURCE, id);
      }
      if (multiActorScenes.preparingMeal && interactionResource(activity as InteractionActivity) === SIMS_KITCHEN_RESOURCE) return false;
      return true;
    };
    const choreAdvertisement = (activity: string) => {
      const baseAd = OBJECT_ADVERTISEMENTS[activity] ?? getObjectDefinition(interactionObjectId(activity))?.advertisement;
      if (!isHouseholdChore(activity)) return baseAd;
      return getChoreAdvertisement(activity, id, household.dirtLevel(activity), isLeadSleeping());
    };
    const autonomyCandidates = (sheltered: boolean) => {
      const autonomyActivities = [...CORE_AUTONOMY_ACTIVITIES, ...getAutonomousObjectInteractions()];
      const eligible = autonomyActivities.filter(activity =>
        !(sheltered && isOutdoorActivity(activity))
        && !(activity === 'garden' && LotZoneManager.getZone('garden')?.contains(controller.state))
        && isChoreAvailable(activity, sheltered));
      const emotion = moods.emotion(id).emotion;
      const from = { x: controller.state.x, z: controller.state.z };
      const toPosition = (activity: string) => {
        const pos = getObjectDefinition(interactionObjectId(activity))?.position;
        return pos ? { x: pos[0], z: pos[2] } : undefined;
      };
      return eligible
        .map(activity => {
          const tier = autonomyVarietyTier(activity, previousAutonomousActivity);
          return {
            activity,
            tier,
            score: scoreAutonomyCandidate({ id: activity, position: toPosition(activity), advertisement: choreAdvertisement(activity) }, needs, emotion, from, id).score,
            jitter: Math.random(),
          };
        })
        .sort((a, b) => a.tier - b.tier || b.score - a.score || b.jitter - a.jitter)
        .map(({ activity }) => activity);
    };
    let rested = false;
    let direct: { request: SimsCommandRequest; clip?: string; done: boolean; completeOnRouteEnd?: boolean } | undefined;
    let meal: MealProgress | undefined = restoreSimsMeal(id, checkpoint.actor(id)?.meal, household);
    if (meal && !meal.request) multiActorScenes.resumeCook(id);
    const detachCheckpoint = checkpoint.attach(id);
    const cancel = (request: SimsCommandRequest) => {
      const current = commands.head(id);
      return current?.id !== request.id || current.phase === 'cancelling' || current.phase === 'cancelled';
    };
    const queueForBathroom = (label: string, preferredBathroom?: 'main' | 'eglantine') => {
      const slot = bathroomQueue.enqueue(id, preferredBathroom);
      if (!slot) { wait(`Attend ${label}`); return; }
      const route = bathroomQueueRoute(id, slot, controller.state, getNavigationGraph(getSimProfile(id)), IDLE, PAUSE);
      invitedWait = { reason: bathroomQueueReason(slot, label) };
      if (route) configure(route);
      else wait();
    };
    const chores = (activity: InteractionActivity, actor: SimId, wait = false) => {
      const objectId = pickInteractionObject(activity, actor, hasShower(), resource => furnitureQueue.isBusy(resource, actor));
      const route = furnitureQueue.take(actor, interactionResource(activity, objectId, actor),
        () => interactionRoute(activity, actor, hasShower(), false, undefined, objectId),
        wait, interactionTarget(activity, objectId));
      if (route.length && isBathroomActivity(activity)) bathroomQueue.leave(actor);
      return route;
    };
    const wait = (reason?: string) => {
      if (reason) invitedWait = { reason };
      configure([{ type: 'WAIT', animation: IDLE, duration: PAUSE }]);
    };
    const unregister = multiActorScenes.register(id, () => {
      const request = commands.head(id);
      return !arrivalPlaying && !manual.active && controller.hasResolvedSpawn && !sleeping && !plan && !meal && !direct && !mealWork.active && !soloAutonomous && !yogaActive && !zumbaActive && !salsaActive
        && !controller.passingHug && needs.bladder > URGENT_BLADDER_MOTIVE
        && (!request || request.phase === 'done' || request.phase === 'cancelled' || request.phase === 'waiting' && isSimsMultiActor(request.command));
    }, () => controller.state, () => commands.head(id), () => needs.hunger, () => simsBetweenActions(controller),
    () => sleeping && (scheduledSleep || simsDayPhase().night));
    const unregisterCare = multiActorScenes.registerCareRig(id, bindSimsCareRig(driver, () => {
    }));
    const multiActor = bindSimsMultiActor(id, multiActorScenes, configure, cancel, (session, success) => {
      if (success && session.kind !== 'smartObject' && !session.kissNGrind?.refused) {
        completeSimsScene(session.host === id, session.kind, id, needs, moods, session.massageReceivers?.has(id));
      }
      if (session.kind === 'mealTogether' && session.places.get(id)?.played) {
        needs.hunger = MOTIVE_MAX;
        morning.observe(mealCompletionClip('eat'), simsDayPhase());
        mealWork.queuePlate();
      }
      if (session.kind === 'mealTogether' && session.host === id) {
        releaseSimsMeal(id, meal, household);
        multiActorScenes.releaseCook(id);
        meal = undefined;
      }
      if (session.host !== id || !session.request) {
        if (!success && !session.request) socialRetryAt = elapsed + PAUSE;
        return;
      }
      commands.phase(id, session.request.id, cancel(session.request) ? 'cancelled'
        : success || session.declined ? 'done' : 'waiting');
    }, () => moods.set(id, 'satisfied'));
    const invite = (kind: SimsMultiActorKind, request?: SimsCommandRequest) => {
      if (!multiActorScenes.invite(id, kind, hugData, request)) {
        if (request) {
          const reason = multiActorScenes.waitForMultiActor(id, kind, requestedGuests(id, request), request);
          invitedWait = reason ? { reason } : simsMultiActorWait(id);
        }
        return false;
      }
      if (request) commands.phase(id, request.id, 'running');
      return multiActor.boundary();
    };

    let clearingKitchen = false;
    let lastEatProgress = 0;
    const unregisterHugs = multiActorScenes.spontaneous.register(id, {
      agent: controller,
      available(seated) {
        const request = commands.head(id);
        const conversation = seated && request?.phase === 'running' && request.id === multiActor.scene?.request?.id;
        return enabled && !manual.active && !checkpoint.reviewing && !checkpoint.isHeld(id)
          && !(cameraState.subjectTarget === id && controls.current.paused)
          && !sleeping && !plan && (!meal || seated) && !mealWork.active && !direct && !clearingKitchen && (!soloAutonomous || seated) && !yogaActive && !zumbaActive && !salsaActive
          && needs.bladder > URGENT_BLADDER_MOTIVE && !multiActorScenes.hasIncomingRequest(id, seated ? multiActor.scene?.request?.id : undefined)
          && (!multiActorScenes.sceneFor(id) || seated)
          && (!request || request.phase === 'done' || request.phase === 'cancelled' || conversation);
      },
      seat: () => controller.getStatus() === 'INTERACTING'
        ? multiActorScenes.spontaneousSeat(id, controller.currentInstruction) : undefined,
      scale: () => driver.scale.x / 100,
      rig: driver,
    });
    let clearanceFailed = false;
    const clearKitchen = () => {
      if (clearanceFailed) return false;
      const route = kitchenClearanceRoute(furnitureQueue, id, controller.state);
      if (!route) return false;
      configure(route);
      clearingKitchen = true;
      return true;
    };
    const trySleep = (wakeMinute?: number) => {
      const { furniture, triggerAction } = useSceneStore.getState();
      if (!furniture.bedDouble && !bedLayoutBlock(true)) {
        triggerAction('bed-double', true);
        wait('Attend la mise en place du lit double');
        return true;
      }
      if (furniture.bedDouble && !ReservationHandler.canUseObject('bed-double', id)) {
        wait('Attend la mise en place du lit double');
        return true;
      }
      const bed = domestic.sleepPlan(id, controller.state, getNavigationGraph(getSimProfile(id)));
      if (!bed) return false;
      plan = { ...bed, wakeMinute };
      configure(domesticRoute(plan));
      return true;
    };

    const choose = () => {
      plan = undefined;
      soloAutonomous = false;
      leaveYoga();
      leaveZumba();
      leaveSalsa();
      if (checkpoint.reviewing) { wait('Simulation en pause pendant la revue de journée'); return; }
      clearanceFailed = clearingKitchen && controller.getStatus() === 'BLOCKED';
      clearingKitchen = false;
      if (!checkpoint.stabilizing && clearKitchen()) return;
      const phase = simsDayPhase();
      furnitureQueue.release(id);
      invitedWait = undefined;
      if (multiActor.boundary(controller.getStatus() === 'FINISHED')) return;
      if (intermission.boundary(() => chores('toilet', id, true), configure, multiActor.boundary, wait)) return;
      if (mealWork.boundary(controller.getStatus() === 'FINISHED',
        () => chores('dishes', id, false), configure, !checkpoint.stabilizing, canWashAfterMeal)) return;
      if (direct) {
        const done = direct.done || Boolean(direct.completeOnRouteEnd && controller.getStatus() === 'FINISHED');
        commands.phase(id, direct.request.id, cancel(direct.request) ? 'cancelled' : done ? 'done' : 'waiting');
        direct = undefined;
      }
      if (meal?.request && cancel(meal.request)) {
        const prevStep = meal.steps[meal.step];
        finishMealStep(id, meal, household);
        if (prevStep === 'eat' && !meal.steps[meal.step]) mealWork.queuePlate();
        releaseSimsMeal(id, meal, household);
        multiActorScenes.releaseCook(id);
        commands.phase(id, meal.request.id, 'cancelled');
        meal = undefined;
      }
      if (checkpoint.stabilizing) {
        if (meal) {
          const prevStep = meal.steps[meal.step];
          finishMealStep(id, meal, household);
          if (meal.step === meal.steps.length) {
            if (prevStep === 'eat') household.ate();
            releaseSimsMeal(id, meal, household);
            multiActorScenes.releaseCook(id);
            if (meal.request) commands.phase(id, meal.request.id, 'done');
            meal = undefined;
          }
        }
        mealWork.reset();
        furnitureQueue.cancel(id);
        bathroomQueue.leave(id);
        checkpoint.hold(id, needs, controller, morning.snapshot(), lastSleepDay, meal);
        activity = { status: 'waiting', reason: 'Prêt pour la sauvegarde du foyer' };
        return;
      }
      const wakeMinute = scheduledWakeMinute(id, phase.time, simulationClock.minutes);
      if (wakeMinute !== undefined) {
        if (meal) {
          const prevStep = meal.steps[meal.step];
          finishMealStep(id, meal, household);
          if (prevStep === 'eat' && !meal.steps[meal.step]) household.ate();
        }
        mealWork.reset();
        if (!trySleep(wakeMinute)) wait('Attend un lit libre et accessible');
        else if (meal) {
          releaseSimsMeal(id, meal, household);
          multiActorScenes.releaseCook(id);
          if (meal.request) commands.phase(id, meal.request.id, 'cancelled');
          meal = undefined;
        }
        return;
      }
      const head = commands.head(id);
      if (!meal && head) {
        if (head.phase === 'cancelling') commands.phase(id, head.id, 'cancelled');
        else if (needs.bladder <= URGENT_BLADDER_MOTIVE) {
          commands.phase(id, head.id, 'paused');
          const route = chores('toilet', id);
          if (route.length) configure(route);
          else queueForBathroom('les toilettes');
          return;
        } else if (head.phase === 'paused') commands.phase(id, head.id, 'waiting');
      }
      const request = commands.head(id)?.phase === 'waiting' ? commands.head(id) : undefined;
      if (request && !meal) {
        const { command } = request;
        if (isMealCommand(command)) {
          if (command !== 'mealTogether' || multiActorScenes.hasPriority(id, request)) {
            const ordered = startSimsMeal(id, household, request, command === 'mealTogether' ? requestedGuests(id, request) : []);
            if (ordered) {
              meal = ordered;
              commands.phase(id, request.id, 'running');
            }
          }
        } else if (command === 'yoga') {
          if (!isYogaRoomVisible()) { wait('Le studio d’Églantine (Voisins) doit être visible'); return; }
          if (!joinYoga()) { wait('Salle de yoga complète ou inaccessible'); return; }
          direct = { request, done: false, completeOnRouteEnd: true };
          commands.phase(id, request.id, 'running');
          return;
        } else if (command === 'zumba') {
          if (!joinZumba()) { wait('Cours de Zumba complet ou jardin d’Églantine inaccessible'); return; }
          direct = { request, done: false, completeOnRouteEnd: true };
          commands.phase(id, request.id, 'running');
          return;
        } else if (command === 'salsa') {
          const joined = joinSalsa(request.partner);
          if (!joined) { wait('Cours de salsa complet ou jardin inaccessible'); return; }
          if (joined.openedNewCouple && request.partner && request.partner !== id && !salsaSession.hasParticipant(request.partner)) {
            commands.enqueue(request.partner, { command: 'salsa', partner: id }, 'social', true);
          }
          direct = { request, done: false, completeOnRouteEnd: true };
          commands.phase(id, request.id, 'running');
          return;
        } else if (isSimsMultiActor(command)) {
          if (invite(command, request)) return;
        } else if (command === 'smartObject') {
          if (!request.smartObject) throw new Error('SmartObject manquant');
          const affordance = autonomousAffordance(request.smartObject);
          if (affordance) {
            if (affordance.slot.isMultiActor) {
              if (!multiActorScenes.inviteSmartObject(id, request.smartObject, request)) { wait('Attend un partenaire et une place libre'); return; }
              commands.phase(id, request.id, 'running');
              multiActor.boundary();
              return;
            }
            if (!isAffordanceAvailable(id, request.smartObject)) { wait('Attend que la place se libère'); return; }
            const route = autonomousSoloRoute(request.smartObject, affordance.slot);
            direct = { request, done: false, completeOnRouteEnd: true };
            commands.phase(id, request.id, 'running');
            startSoloAutonomous(route);
            return;
          }
          const resolved = resolveObjectInteractionCommand({
            actor: id,
            target: request.smartObject,
            hasShower: hasShower(),
            furnitureQueue,
            position: controller.state,
            graph: getNavigationGraph(getSimProfile(id)),
            cupPlan: domestic.cupPlan,
            sleepPlan: domestic.sleepPlan,
            domesticRoute,
          });
          if (resolved.kind !== 'wait') {
            if (resolved.kind === 'domestic') plan = resolved.plan;
            bathroomQueue.leave(id);
            direct = { request, done: false, completeOnRouteEnd: true };
            commands.phase(id, request.id, 'running');
            configure(resolved.route);
            return;
          }
          if (clearKitchen()) return;
          const bathActivity = interactionActivityForSlot(request.smartObject.objectId, request.smartObject.slotId);
          if (bathActivity && isBathroomActivity(bathActivity)) {
            queueForBathroom(request.smartObject.label ?? 'la salle de bains', bathroomForObjectId(request.smartObject.objectId));
            return;
          }
          invitedWait = { reason: resolved.reason };
        } else {
          if (command === 'shower' && !hasShower() && !isYogaRoomVisible()) { wait('La cabine de douche doit être visible'); return; }
          if (isInteractionActivity(command) && !isInteractionStateAllowed(command)) {
            commands.phase(id, request.id, 'done');
            return;
          }
          const route = isRestCommand(command) ? restRoute(id, command === 'bedRest' ? 'beds' : 'westSofa') : chores(command, id, true);
          if (route.length) {
            const usesMealClip = command === 'fridge' || command === 'oven' || command === 'shower' || command === 'dishes';
            direct = isRestCommand(command)
              ? { request, clip: SIMS_SEAT_IDLE, done: false }
              : usesMealClip
                ? { request, clip: mealCompletionClip(command), done: false }
                : { request, done: false, completeOnRouteEnd: true };
            commands.phase(id, request.id, 'running');
            configure(route);
            return;
          }
          if (clearKitchen()) return;
          if (!isRestCommand(command) && isBathroomActivity(command)) {
            queueForBathroom(command === 'shower' ? 'la douche' : 'la salle de bains');
            return;
          }
          invitedWait = { reason: command === 'westRest' ? 'Canapé Ouest occupé ou inaccessible' : 'Attend une place libre' };
        }
        if (!meal) { wait(); return; }
      }
      if (!meal && !request && !multiActorScenes.hasIncomingRequest(id) && morning.applies(phase)) {
        for (const task of morning.tasks(phase, hasShower())) {
          if (task === 'breakfast') {
            if (interactionRoute('fridge', id, false).length) meal = multiActorScenes.startMeal(id, 'breakfast');
            break;
          }
          if (simsSeekShelter() && isOutdoorActivity(task)) continue;
          const route = chores(task, id);
          if (route.length) { configure(route); return; }
        }
      }
      if (meal) {
        const prevStep = meal.steps[meal.step];
        const retry = finishMealStep(id, meal, household);
        const stage = meal.steps[meal.step];
        if (!stage) {
          if (prevStep === 'eat') mealWork.queuePlate();
          releaseSimsMeal(id, meal, household);
          multiActorScenes.releaseCook(id);
          if (meal.request) commands.phase(id, meal.request.id, 'done');
          meal = undefined;
          if (mealWork.boundary(true, () => chores('dishes', id, false), configure, !checkpoint.stabilizing, canWashAfterMeal)) return;
        } else {
          const relief = tryMealToiletBreak(meal, needs, task => chores(task, id, task === 'hands'));
          if (relief) {
            if (meal.request) commands.phase(id, meal.request.id, 'paused');
            if (relief.length) {
              furnitureQueue.cancel(id);
              configure(relief);
            } else wait();
            return;
          }
          if (retry) { wait('Réessaie la dernière étape du repas'); return; }
          if (stage === 'eat' && meal.guests.length) {
            const shared = multiActorScenes.serveMeal(id, meal);
            if (shared) {
              if (meal.request) commands.phase(id, meal.request.id, 'running');
              multiActor.boundary();
              return;
            }
            if (shared === false) {
              invitedWait = simsMultiActorWait(id);
              wait();
              return;
            }
          }
          const route = reserveMealStep(furnitureQueue, id, stage, meal, controller.state, simsSeekShelter());
          if (route.length) {
            meal.playing = true;
            if (meal.request) commands.phase(id, meal.request.id, 'running');
            configure(route);
          } else if (!clearKitchen()) wait(stage === 'eat' ? 'Attend une place assise libre' : 'Attend de pouvoir poursuivre le repas');
          return;
        }
      }
      const sheltered = simsSeekShelter();
      if (!request && simsNeedsShelter(controller.state)) {
        let canEnterLiving = ReservationHandler.hasRoomCapacity('living', id);
        if (canEnterLiving) {
          try {
            getZoneDestination('living', id, controller.state);
          } catch (error) {
            if (error instanceof NavigationBlockedError) canEnterLiving = false;
            else throw error;
          }
        }
        if (canEnterLiving) {
          const refuge = simsShelterRoute(controller.state);
          if (refuge.length) { configure(refuge); return; }
        } else if (isYogaRoomVisible() && joinYoga()) {
          return;
        } else if (useSceneStore.getState().layers.neighbors) {
          try {
            getZoneDestination('east_neighbor', id, controller.state);
            const refuge = simsShelterRoute(controller.state, 'east_neighbor');
            if (refuge.length) { configure(refuge); return; }
          } catch (error) {
            if (!(error instanceof NavigationBlockedError)) throw error;
          }
        }
      }
      for (const activity of autonomyCandidates(sheltered)) {
        if (activity === 'sleep') {
          if (trySleep()) {
            recordAutonomousActivity(activity);
            return;
          }
          continue;
        }
        if (activity === 'meal') {
          if (!meal && interactionRoute('fridge', id, false).length) {
            meal = multiActorScenes.startMeal(id, phase.mealtime ? 'mealtime' : 'betweenMeals');
            if (meal) {
              recordAutonomousActivity(activity);
              return;
            }
          }
          continue;
        }
        if (activity === 'social') {
          if (elapsed >= socialRetryAt && invite('table')) {
            recordAutonomousActivity(activity);
            return;
          }
          continue;
        }
        if (isSimsKissNGrind(activity) || activity === 'spaMassage' || activity === 'hairStyling') {
          if (invite(activity)) {
            recordAutonomousActivity(activity);
            return;
          }
          continue;
        }
        if (activity === 'toilet' || activity === 'shower' || activity === 'bath') {
          const route = chores(activity, id);
          if (route.length) {
            configure(route);
            recordAutonomousActivity(activity);
            return;
          }
          if (!request && isBathroomActivity(activity)) {
            queueForBathroom(activity === 'toilet' ? 'les toilettes' : 'la douche');
            return;
          }
          continue;
        }
        if (activity === 'rest') {
          const rest = restRoute(id, undefined, controller.state, sheltered);
          if (rest.length) {
            configure(rest);
            recordAutonomousActivity(activity);
            return;
          }
          continue;
        }
        if (activity === 'autonomousInteraction') {
          if (multiActorScenes.hasIncomingRequest(id)) continue;
          for (const target of availableAutonomousInteractions(id)) {
            const affordance = autonomousAffordance(target)!;
            if (affordance.slot.isMultiActor) {
              if (!multiActorScenes.inviteSmartObject(id, target)) continue;
              multiActor.boundary();
            } else startSoloAutonomous(autonomousSoloRoute(target, affordance.slot));
            recordAutonomousActivity(activity);
            return;
          }
          continue;
        }
        if (activity === 'yoga') {
          if (!isYogaRoomVisible() || multiActorScenes.hasIncomingRequest(id)) continue;
          try {
            if (joinYoga()) {
              recordAutonomousActivity(activity);
              return;
            }
          } catch (error) {
            if (!(error instanceof NavigationBlockedError)) throw error;
          }
          continue;
        }
        if (activity === 'zumba') {
          if (multiActorScenes.hasIncomingRequest(id)) continue;
          try {
            if (joinZumba()) {
              recordAutonomousActivity(activity);
              return;
            }
          } catch (error) {
            if (!(error instanceof NavigationBlockedError)) throw error;
          }
          continue;
        }
        if (activity === 'salsa') {
          if (multiActorScenes.hasIncomingRequest(id)) continue;
          try {
            if (joinSalsa()) {
              recordAutonomousActivity(activity);
              return;
            }
          } catch (error) {
            if (!(error instanceof NavigationBlockedError)) throw error;
          }
          continue;
        }
        if (activity === 'dance') {
          try {
            if (invite(activity)) {
              recordAutonomousActivity(activity);
              return;
            }
          } catch (error) {
            if (!(error instanceof NavigationBlockedError)) throw error;
          }
          continue;
        }
        if (activity === 'garden') {
          try {
            getZoneDestination(activity, id, controller.state);
          } catch (error) {
            if (error instanceof NavigationBlockedError) continue;
            throw error;
          }
          configure([{ type: 'MOVE_TO', targetZoneId: activity }]);
          recordAutonomousActivity(activity);
          return;
        }
        if (isVacuumChore(activity)) {
          const room = vacuumRoomForChore(activity);
          if (!isNeighborRoomVisible(room) || !cleaningChoreNeeded(household, activity, id, isLeadSleeping()) || furnitureQueue.isBusy(STUDIO_VACUUM_RESOURCE, id)) continue;
          try {
            getZoneDestination(room, id, controller.state);
          } catch (error) {
            if (error instanceof NavigationBlockedError) continue;
            throw error;
          }
          const label = `Aspirateur · ${ROOM_LABELS[room]}`;
          const route = furnitureQueue.take(id, STUDIO_VACUUM_RESOURCE, () => [
            { type: 'MOVE_TO', targetZoneId: room },
            { type: 'WAIT', targetZoneId: room, animation: SIMS4_VACUUM_START, waitForAnimation: true },
          ], false, { id: STUDIO_VACUUM_RESOURCE, label });
          if (route.length) {
            configure(route);
            recordAutonomousActivity(activity);
            return;
          }
          continue;
        }
        if (!isInteractionActivity(activity)) continue;
        if ((morning.applies(phase) && isMorningChore(activity, hasShower())) || !cleaningChoreNeeded(household, activity, id, isLeadSleeping())
          || (multiActorScenes.preparingMeal && interactionResource(activity) === SIMS_KITCHEN_RESOURCE)) continue;
        const route = chores(activity, id);
        if (route.length) {
          configure(route);
          recordAutonomousActivity(activity);
          return;
        }
      }
      const seat = restRoute(id, 'indoors', controller.state);
      if (seat.length) {
        invitedWait = SIMS_WAIT_ON_SEAT;
        configure(seat);
        return;
      }
      wait('Aucune activité ni assise intérieure disponible');
    };
    let knownCommand = commands.head(id)?.id;
    tick.current = delta => {
      if (!cameraState.isSceneLaunched || checkpoint.isHeld(id)) return;
      for (const restore of spaRestores.values()) restore();
      spaRestores.clear();
      spaBottle.current = undefined;
      hairScissors.current = undefined;
      const phase = simsDayPhase();
      elapsed += delta;
      const request = commands.head(id);
      const currentPair = multiActor.scene;
      const livePair = currentPair?.kissNGrind || currentPair?.spaMassage || currentPair?.hairSalon ? currentPair : undefined;
      if (livePair && !livePair.aborted && (needs.bladder <= URGENT_BLADDER_MOTIVE
        || !livePair.request && request?.phase === 'waiting' || controller.getStatus() === 'BLOCKED')) {
        livePair.aborted = true;
      }
      if (livePair?.aborted && controller.getStatus() !== 'INTERACTING' && !livePair.places.get(id)?.left) {
        multiActor.boundary(false);
        wait();
      }
      const urgentApproach = request?.phase === 'running' && direct && needs.bladder <= URGENT_BLADDER_MOTIVE;
      const seatedIdle = controller.currentInstruction?.animation === SIMS_SEAT_IDLE
        && controller.getStatus() !== 'TRANSITIONING';
      const restingOnSeat = !direct && seatedIdle;
      const invited = multiActorScenes.sceneFor(id) !== undefined || multiActorScenes.hasIncomingRequest(id);
      const zumbaShelterAbort = zumbaActive && !direct && simsNeedsShelter(controller.state);
      const salsaShelterAbort = salsaActive && !direct && simsNeedsShelter(controller.state);
      const interruptAutonomous = (soloAutonomous || yogaActive || zumbaActive || salsaActive || restingOnSeat) && (checkpoint.stabilizing || needs.bladder <= URGENT_BLADDER_MOTIVE
        || zumbaShelterAbort || salsaShelterAbort
        || !direct && (request?.phase === 'waiting' || invited));
      if (!multiActor.scene && ((request?.phase === 'cancelling' || urgentApproach) && (soloAutonomous || yogaActive || zumbaActive || salsaActive || seatedIdle || controller.getStatus() === 'MOVING') || interruptAutonomous)) {
        if (urgentApproach) {
          direct = undefined;
          commands.phase(id, request.id, 'paused');
        }
        soloAutonomous = false;
        leaveYoga();
        leaveZumba();
        leaveSalsa();
        if (seatedIdle) {
          invitedWait = undefined;
          if (!(!direct && multiActorScenes.sceneFor(id) && multiActor.boundary())) {
            configure([{ type: 'WAIT', animation: IDLE, duration: 0 }]);
          }
        } else {
          wait();
        }
      }
      if (knownCommand !== request?.id || request?.phase === 'cancelling' || request?.phase === 'cancelled') {
        furnitureQueue.cancel(id);
        bathroomQueue.leave(id);
        invitedWait = undefined;
      }
      knownCommand = request?.id;
      tickMotives(needs, delta, phase.night, sleeping ? sleepRestRecovery(delta) : undefined, id);
      moods.syncNeedBuffs(id, needs);
      if (Math.floor(elapsed) !== needsSecond) {
        needsSecond = Math.floor(elapsed);
        const nowMinutes = simulationClock.minutes;
        const dustDt = Math.max(0, nowMinutes - lastDustMinutes);
        lastDustMinutes = nowMinutes;
        if (dustDt > 0 && !checkpoint.reviewing) {
          const currentRoom = LotZoneManager.getZoneAt(controller.state)?.id;
          if (isVacuumRoom(currentRoom) && isNeighborRoomVisible(currentRoom)) {
            household.addDust(currentRoom, DUST_PRESENCE_PER_MINUTE * dustDt);
          }
          for (const room of VACUUM_ROOMS) {
            if (isNeighborRoomVisible(room)) {
              household.addDust(room, (DUST_PASSIVE_PER_MINUTE / HOUSEHOLD_SIZE) * dustDt);
            }
          }
        }
        const activeBroadcastIds = new Set(multiActorScenes.broadcaster.active().map(item => item.id));
        for (const seenId of heardBroadcasts) {
          if (!activeBroadcastIds.has(seenId)) heardBroadcasts.delete(seenId);
        }
        const activeObjectId = controller.currentInstruction?.objectId;
        if (activeObjectId === 'cuisine-group' && controller.currentInstruction?.slotId === 'cook-oven') {
          multiActorScenes.broadcaster.emit({
            id: `cooking:${id}`, source: id, kind: 'cooking',
            position: { x: controller.state.x, z: controller.state.z }, radiusCm: 350, ttlMinutes: 2,
          });
        } else if (zumbaActive && controller.getStatus() === 'INTERACTING') {
          multiActorScenes.broadcaster.emit({
            id: `fitness:${id}`, source: id, kind: 'fitness',
            position: { x: controller.state.x, z: controller.state.z }, radiusCm: 450, ttlMinutes: 2,
          });
        } else if (salsaActive && controller.getStatus() === 'INTERACTING') {
          multiActorScenes.broadcaster.emit({
            id: `salsa:${id}`, source: id, kind: 'dancing',
            position: { x: controller.state.x, z: controller.state.z }, radiusCm: 450, ttlMinutes: 2,
          });
        } else if (soloAutonomous && (activity.status === 'dance' || activity.status === 'yoga')) {
          multiActorScenes.broadcaster.emit({
            id: `music:${id}`, source: id, kind: 'music',
            position: { x: controller.state.x, z: controller.state.z }, radiusCm: 350, ttlMinutes: 2,
          });
        }
        for (const { broadcast } of multiActorScenes.broadcaster.sampleForListener(id, controller.state)) {
          if (heardBroadcasts.has(broadcast.id)) continue;
          heardBroadcasts.add(broadcast.id);
          if (broadcast.kind === 'dancing' || broadcast.kind === 'music') recoverMotive(needs, 'fun', 15);
          else if (broadcast.kind === 'fitness') recoverMotive(needs, 'fun', 10);
          else if (broadcast.kind === 'hugging') recoverMotive(needs, 'social', 10);
          else if (broadcast.kind === 'upset') recoverMotive(needs, 'social', -5);
          const buff = traitBuffForBroadcast(id, broadcast.kind);
          if (buff) moods.set(id, buff);
        }
        if (!manual.active) checkpoint.record(id, needs, controller, morning.snapshot());
        const activeZone = controller.currentInstruction?.targetZoneId;
        const activeCandidate = activity.status === 'vacuum' && isVacuumRoom(activeZone)
          ? VACUUM_ROOM_CHORES[activeZone]
          : activity.status;
        const sheltered = simsSeekShelter();
        const available = (candidate: string) =>
          candidate !== activeCandidate
          && (!sheltered || !isOutdoorActivity(candidate)) && isChoreAvailable(candidate, sheltered);
        routinePreview = morning.tasks(phase, hasShower()).find(available) ?? autonomyCandidates(sheltered).find(available);
        onNeeds(id, { ...needs });
      }
      if (manual.active || readSubjectInput(id)?.keys.size) {
        const status = controller.getStatus();
        const canWalk = body.visible && controller.hasResolvedSpawn && !checkpoint.stabilizing
          && !sleeping && !plan && !multiActor.scene && !controller.passingHug && !mealWork.active
          && (status === 'MOVING' || simsBetweenActions(controller))
          && !controller.currentInstruction?.protectedDoor;
        if (canWalk) {
          const { x, z } = body.position;
          manual.step(body, delta, speed);
          if (manual.active) {
            const pose = cameraState.positions[id];
            const dx = body.position.x - x;
            const dz = body.position.z - z;
            const action = manual.moving ? walk : idle;
            if (manual.moving) {
              const distance = dx * Math.sin(pose.yaw) + dz * Math.cos(pose.yaw);
              walk.setEffectiveTimeScale(walkTimeScale(distance, delta, speed));
            }
            if (active !== action) active = transitionPostureAction(active, action, 0.15);
            active.paused = false;
            mixer.update(delta);
            const currentClip = active.getClip();
            Object.assign(pose, { anim: currentClip.name, animTime: active.time, animDuration: currentClip.duration });
            setAgentVelocity(id, delta > 0 ? { x: dx / delta, z: dz / delta } : null);
            activity = { status: manual.moving ? 'walking' : 'waiting', reason: 'Contrôle manuel' };
            invalidate();
            return;
          }
          if (manual.resumed) finishManual();
        } else if (manual.active) {
          manual.dispose();
          finishManual();
        }
      }
      if (dreamSleepPending && !arrivalPlaying) {
        const planReady = ensureDreamSleepPlan();
        if (!planReady) return;
        if (!controller.hasResolvedSpawn) controller.update(0);
        if (!controller.hasResolvedSpawn) return;
        beginDreamSleep(planReady);
      }
      if (sleeping) {
        const wakeEarly = checkpoint.stabilizing
          || (!scheduledSleep && (commands.head(id)?.phase === 'waiting' || multiActorScenes.hasIncomingRequest(id)));
        const isActuallySleeping = domestic.isSleeping();
        const frame = domestic.update(delta, wakeEarly);
        if (frame) {
          if (frame.status === 'drinking' && frame.time !== undefined && frame.duration !== undefined && frame.time >= frame.duration) {
            satisfyMotives(needs, frame.animation, id, household);
          }
          if (isActuallySleeping) {
            outfitRef.current = 'SLEEP';
            inPyjamas = false;
          }
          Object.assign(cameraState.positions[id], {
            anim: frame.animation,
            animTime: frame.time,
            animDuration: frame.duration,
            outfit: isActuallySleeping ? 'SLEEP' : outfitRef.current,
          });
          activity = { status: frame.status, reason: frame.reason };
          return;
        }
        sleeping = false;
        scheduledSleep = false;
        if (dreamSleepSlot) {
          ReservationHandler.releaseSlot(dreamSleepSlot.objectId, dreamSleepSlot.slotId, id);
          dreamSleepSlot = undefined;
        }
        const sleepOutcome = domestic.takeSleepOutcome();
        if (sleepOutcome) {
          inPyjamas = true;
          outfitRef.current = 'SLEEP';
          if (cameraState.positions[id]) cameraState.positions[id].outfit = 'SLEEP';
        }
        lastSleepDay = applySleepOutcome(sleepOutcome, needs, lastSleepDay, () => moods.set(id, 'relaxed'));
        active = idle.reset().play();
        mixer.update(0);
      }
      if (controller.hasResolvedSpawn && !controller.passingHug && ['FINISHED', 'BLOCKED'].includes(controller.getStatus())) {
        if (controller.getStatus() === 'BLOCKED' && !clearingKitchen) {
          wait(controller.navigationStop?.reason ?? 'Trajet bloqué');
        } else {
          try { choose(); }
          catch (error) {
            if (error instanceof RoutingPending) { activity = { status: 'waiting', reason: error.job.description }; return; }
            if (!(error instanceof NavigationBlockedError)) throw error;
            wait(error.message);
          }
        }
      }
      if (checkpoint.isHeld(id)) return;
      const { x, z } = controller.state;
      const state = controller.update(delta);
      if (!controller.hasResolvedSpawn) { activity = simsActivity('loading', controller); return; }
      const distance = Math.hypot(x - state.x, z - state.z);
      const interacting = controller.getStatus() === 'INTERACTING';
      if (preparedMultiActor !== multiActor.scene) {
        preparedMultiActor = multiActor.scene;
        multiActorLoads = preparedMultiActor?.smartMultiActor && !preparedMultiActor.aborted
          ? multiActorClips(preparedMultiActor, id).map(name => preparedMultiActor?.spaMassage
            ? loadInteractionAction(name, spaMassageAssetPath(name), true)
            : preparedMultiActor?.hairSalon
            ? loadInteractionAction(name, hairSalonAssetPath(name), true)
            : loadInteractionAction(name, preparedMultiActor?.kissNGrind ? kissNGrindAssetPath(name) : undefined))
          : [];
      }
      if (yogaActive && !isYogaRoomVisible()) {
        if (direct) {
          commands.phase(id, direct.request.id, 'cancelled');
          direct = undefined;
        }
        leaveYoga();
        wait('Le studio d’Églantine (Voisins) est masqué');
        return;
      }
      const yogaSample = yogaActive && interacting ? yogaSession.sample(id) : undefined;
      if (yogaSample?.done) {
        needs.energy = Math.max(MOTIVE_MIN, needs.energy - EXERCISE_ENERGY_COST);
        recoverMotive(needs, 'fun', 45);
        if (yogaSample.withOthers) recoverMotive(needs, 'social', 35);
        moods.set(id, 'exercised');
        if (direct) direct.done = true;
        leaveYoga();
        controller.reportAnimationPlayback(state.animation, 1, true);
        return;
      }
      const yogaLoad = yogaSample && !yogaSample.done ? loadInteractionAction(yogaSample.pose.id) : undefined;
      if (yogaSample && !yogaSample.done && yogaSample.nextPose) loadInteractionAction(yogaSample.nextPose.id);
      const zumbaSample = zumbaActive && interacting ? zumbaSession.sample(id) : undefined;
      if (zumbaSample?.done) {
        needs.energy = Math.max(MOTIVE_MIN, needs.energy - EXERCISE_ENERGY_COST);
        recoverMotive(needs, 'fun', zumbaSample.mode === 'extended' ? 60 : 50);
        if (zumbaSample.withOthers) recoverMotive(needs, 'social', 35);
        moods.set(id, 'exercised');
        if (direct) direct.done = true;
        leaveZumba();
        controller.reportAnimationPlayback(state.animation, 1, true);
        return;
      }
      const zumbaLoad = zumbaSample && !zumbaSample.done ? loadInteractionAction(zumbaSample.clip.id) : undefined;
      if (zumbaSample && !zumbaSample.done && zumbaSample.nextClip) loadInteractionAction(zumbaSample.nextClip.id);
      const salsaSample = salsaActive && interacting ? salsaSession.sample(id) : undefined;
      if (salsaSample?.done) {
        if (salsaSample.aborted) {
          if (direct) {
            commands.phase(id, direct.request.id, 'cancelled', 'target_unavailable');
            direct = undefined;
          }
        } else {
          needs.energy = Math.max(MOTIVE_MIN, needs.energy - EXERCISE_ENERGY_COST);
          recoverMotive(needs, 'fun', salsaSample.mode === 'extended' ? 60 : 50);
          recoverMotive(needs, 'social', 40);
          moods.set(id, 'exercised');
          if (direct) direct.done = true;
        }
        leaveSalsa();
        controller.reportAnimationPlayback(state.animation, 1, true);
        return;
      }
      const salsaLoad = salsaSample && !salsaSample.done ? loadInteractionAction(salsaSample.clipId, undefined, true) : undefined;
      if (salsaSample && !salsaSample.done && salsaSample.nextClipId) loadInteractionAction(salsaSample.nextClipId, undefined, true);
      const soloLoad = soloAutonomous && interacting ? interactionActions.get(state.animation) : undefined;
      const loadError = yogaLoad?.error ?? zumbaLoad?.error ?? salsaLoad?.error ?? soloLoad?.error ?? (!preparedMultiActor?.aborted ? multiActorLoads.find(load => load.error)?.error : undefined);
      if (loadError) {
        appLog(id, loadError, { category: 'anim', action: 'clip_load_error', actors: [id] });
        if (multiActor.scene?.smartMultiActor) multiActor.scene.aborted = true;
        if (direct) {
          commands.phase(id, direct.request.id, 'cancelled');
          direct = undefined;
        }
        soloAutonomous = false;
        leaveYoga();
        leaveZumba();
        leaveSalsa();
        wait(loadError);
        return;
      }
      const sceneFrame = multiActor.frame(
        state.animation,
        interacting && (preparedMultiActor?.aborted || multiActorLoads.every(load => load.action)),
        controller.currentInstruction,
      );
      const standingHug = multiActorScenes.spontaneous.standingFrame(id);
      const standingHugRole = standingHug ? standingHug.pair.indexOf(id) : -1;
      const standingHugSample = standingHug && standingHugRole >= 0
        ? sampleStandingHug(standingHug.clip, standingHug.time ?? 0)
        : undefined;
      const standingHugClipName = standingHugSample && standingHugRole >= 0
        ? standingHugSample.clips[standingHugRole]
        : undefined;
      const standingHugUrl = standingHugSample?.urls && standingHugRole >= 0
        ? standingHugSample.urls[standingHugRole]
        : undefined;
      const standingHugAction = standingHugClipName && standingHugUrl
        ? loadStandingHugAction(standingHugClipName, standingHugUrl)
        : standingHugClipName
          ? sharedActions.get(standingHugClipName)
          : undefined;
      if (standingHug?.clip.segments && standingHugRole >= 0) {
        for (const seg of standingHug.clip.segments) {
          loadStandingHugAction(seg.clips[standingHugRole], seg.urls[standingHugRole]);
        }
      }
      const embrace = controller.getStatus() === 'INTERACTING'
        ? multiActorScenes.spontaneous.seatedFor(id)
        : undefined;
      const seatedHugSample = embrace ? sampleSeatedHug(embrace, embrace.time) : undefined;
      const seatedHugRole = embrace ? embrace.pair.indexOf(id) : -1;
      const seatedHugClip = seatedHugRole >= 0 ? seatedHugSample?.clips[seatedHugRole] : undefined;
      const seatedHug = Boolean(seatedHugClip);
      const held = sceneFrame?.time === null;
      if (sceneFrame && !held) intermission.duringConversation();
      const frame = interactions.sample(held ? '' : sceneFrame?.animation ?? state.animation, sceneFrame?.conversationTurn, {
        hungry: moods.has(id, 'hungry'),
        traits: getSimTraits(id),
        emotion: moods.emotion(id).emotion,
        menu: meal?.menu,
        stored: meal?.stored,
        sceneSynced: Boolean(sceneFrame),
        isMale: id === 'dinatih',
        lonely: moods.has(id, 'lonely'),
        bored: moods.has(id, 'bored'),
        upset: moods.has(id, 'upset'),
        friendship: sceneFrame?.friendship,
        needs,
        simMinutes: state.animationPaused ? 0 : simulationMinutes(delta),
        dirtyShower: household.needsCleaning('cleanShower'),
      });
      let { action, entry, exit } = postures.resolveAction(
        state.animation, state.animation === walkClipName && distance > 0, standingHug ?? sceneFrame, frame, sharedActions, seatedHugClip, needs,
      );
      const local = sceneFrame?.local;
      const localAction = local ? interactionActions.get(local.animation)!.action! : yogaLoad?.action ?? zumbaLoad?.action ?? salsaLoad?.action ?? soloLoad?.action;
      const soloStep = soloLoad?.action ? controller.currentInstruction : undefined;
      if (standingHugAction) action = standingHugAction;
      else if (standingHug && standingHugClipName) action = idle;
      if (localAction) action = localAction;
      const stride = walkingStyle(
        {
          actorId: id,
          step: controller.currentInstruction,
          emotion: moods.emotion(id).emotion,
          energy: needs.energy,
          urgentBladder: needs.bladder <= URGENT_BLADDER_MOTIVE,
          exhausted: moods.has(id, 'exhausted'),
          angry: moods.has(id, 'upset'),
          sad: moods.has(id, 'lonely'),
          seekingShelter: simsNeedsShelter(state),
          snowing: useWeather.getState().snow > 0,
          yogaActive,
          traits: getSimTraits(id),
        },
        state.animation === walkClipName ? distance : 0,
        delta,
      );
      if (action === walk) action = stride;
      if (active !== action) {
        active = transitionPostureAction(active, action, POSTURE_BLEND_SECONDS);
        activeCycle = state.animationCycle ?? 0;
      } else if (activeCycle !== (state.animationCycle ?? 0) || soloStep && activeSoloStep !== soloStep) {
        action.reset().play();
        activeCycle = state.animationCycle ?? 0;
      }
      activeSoloStep = soloStep;
      const syncTime = yogaSample && !yogaSample.done && yogaLoad?.action ? yogaSample.poseTime
        : zumbaSample && !zumbaSample.done && zumbaLoad?.action ? zumbaSample.clipTime
        : salsaSample && !salsaSample.done && salsaLoad?.action ? salsaSample.clipTime
        : local?.time ?? (seatedHug ? seatedHugSample!.time : standingHug && standingHugAction ? standingHugSample!.time : sceneFrame?.pose || seatedHug ? undefined : sceneFrame?.time);
      action.paused = syncTime != null || Boolean(state.animationPaused);
      if (syncTime != null) action.time = sceneFrame && !seatedHug && !standingHug && !local && !yogaSample && !zumbaSample && !salsaSample
        ? sceneFrame.clipTime(action.getClip().duration) : Math.min(syncTime, action.getClip().duration);
      mixer.update(delta);
      if (seatedHug) {
        seatedHugActions.add(action);
        lastSeatedHugShift = seatedHugShiftFor(embrace!, id);
      }
      let seatedHugWeight = 0;
      for (const hugAction of seatedHugActions) {
        const w = hugAction.getEffectiveWeight();
        if (w > 0) seatedHugWeight += w;
        else if (hugAction !== action) seatedHugActions.delete(hugAction);
      }
      if (seatedHugWeight <= 0 && !seatedHug) lastSeatedHugShift = undefined;
      const seatedHugShift = lastSeatedHugShift && seatedHugWeight > 0
        ? {
            x: lastSeatedHugShift.x * Math.min(1, seatedHugWeight),
            z: lastSeatedHugShift.z * Math.min(1, seatedHugWeight),
          }
        : undefined;
      if (frame) interactions.updateAppliance(action);
      const clip = action.getClip().name;
      const duration = action.getClip().duration;
      if (isSims4EatAnimation(clip) && !held) {
        const eatProgress = sceneFrame
          ? sceneFrame.eatProgress(duration)
          : Math.min(1, action.time / Math.max(0.01, duration));
        advanceMealHunger(needs, lastEatProgress, eatProgress);
        lastEatProgress = eatProgress;
      } else if (!isSims4EatAnimation(clip)) {
        lastEatProgress = 0;
      }
      const finished = frame?.exitNow ? true : (!frame || frame.final) && action.time >= duration;
      if (sceneFrame && !held && !seatedHug && finished) sceneFrame.played();
      if (frame || entry || exit || sceneFrame || (localAction && !yogaActive && !zumbaActive && !salsaActive)) {
        controller.reportAnimationPlayback(state.animation, Math.min(1, action.time / duration), sceneFrame?.complete ?? finished);
      }
      activeSlotRef.current = controller.currentObject
        ? { objectId: controller.currentObject.id, slotId: controller.currentObject.slotId }
        : controller.currentInstruction
          ? { objectId: controller.currentInstruction.objectId, slotId: controller.currentInstruction.slotId }
          : undefined;
      const activeObj = activeSlotRef.current?.objectId;
      const bathingNow = activeObj === 'shower' || activeObj === 'eglantine-shower' || activeObj === 'bathtub-garden';
      const underwearNow = activeObj === 'towel-rack-sdb' || activeObj === 'mixa-bebe'
        || (activeObj === 'vasque-sdb' && (outfitRef.current === 'BATHING' || outfitRef.current === 'UNDERWEAR'));
      const staysInPyjamas = !activeObj
        || activeObj === 'bed-east' || activeObj === 'bed-west' || activeObj === 'bed-double'
        || activeObj === 'toilet' || activeObj === 'eglantine-toilet'
        || activeObj === 'vasque-sdb' || activeObj === 'eglantine-vasque-sdb';
      if (inPyjamas && (bathingNow || underwearNow || !staysInPyjamas)) {
        inPyjamas = false;
      }
      const currentOutfit = currentOutfitForActor({ sleeping: sleeping || inPyjamas, bathing: bathingNow, underwear: underwearNow });
      outfitRef.current = currentOutfit;
      if (cameraState.positions[id]) cameraState.positions[id].outfit = currentOutfit;
      if (finished && !sceneFrame) {
        morning.observe(clip, phase, controller.currentObject?.slotId ?? controller.currentInstruction?.slotId);
        const cleanedChore = observeSimsCleaning(household, clip, controller.currentObject?.slotId, controller.currentInstruction?.targetZoneId);
        if (cleanedChore) appLog(id, `Ménage terminé : ${cleanedChore}`, { category: 'life', action: 'sims_chore_cleaned', actors: [id] });
        observeMealToiletBreak(meal, clip);
        if (direct?.clip === clip || (direct?.clip && isSims4EatAnimation(direct.clip) && isSims4EatAnimation(clip))) direct.done = true;
        if (meal?.playing && (meal.steps[meal.step] === 'eat' ? isSims4EatAnimation(clip) : clip === mealCompletionClip(meal.steps[meal.step])) && controller.isFinalRepeat()) {
          if (!meal.completed && meal.steps[meal.step] === 'eat') {
            moods.set(id, 'satisfied');
          }
          meal.completed = true;
        }
        if (direct?.request.smartObject?.slotId !== 'flush') satisfyMotives(needs, clip, id, household);
      }
      const transformState = seatedHugShift
        ? {
            ...state,
            seatOffset: {
              x: (state.seatOffset?.x ?? 0) + seatedHugShift.x,
              z: (state.seatOffset?.z ?? 0) + seatedHugShift.z,
            },
          }
        : state;
      const salsaPlacement = salsaSample && !salsaSample.done && salsaLoad?.action
        ? { x: salsaSample.spot.x, y: salsaSample.spot.y, z: salsaSample.spot.z, rotY: salsaSample.rotY }
        : undefined;
      const { sitting } = postures.applyTransform({
        body, state: local ? { ...state, ...local } : salsaPlacement ? { ...state, ...salsaPlacement } : transformState, action, entry, exit, followsRoot: Boolean(localAction),
        interactionActive: Boolean(frame),
        sceneSeated: sceneFrame?.seated,
      });
      if (local && sceneFrame?.hands) {
        multiActorScenes.kissNGrindHands.sample(multiActor.scene!, sceneFrame.hands, driver, action.time, action.getEffectiveWeight());
      }
      if (sceneFrame?.spa) {
        fitSims4MassageBed(driver, sceneFrame.spa.support, joint => {
          if (spaRestores.has(joint)) return;
          const position = joint.position.clone(), rotation = joint.quaternion.clone();
          spaRestores.set(joint, () => {
            joint.position.copy(position);
            joint.quaternion.copy(rotation);
          });
        });
        if (sceneFrame.spa.attachment) spaBottle.current = { attachment: sceneFrame.spa.attachment, time: action.time };
      }
      if (sceneFrame?.hairSalon) {
        fitHairSalonPose(driver, sceneFrame.hairSalon.role, joint => {
          if (spaRestores.has(joint)) return;
          const position = joint.position.clone(), rotation = joint.quaternion.clone();
          spaRestores.set(joint, () => {
            joint.position.copy(position);
            joint.quaternion.copy(rotation);
          });
        });
        if (sceneFrame.hairSalon.scissors) hairScissors.current = sceneFrame.hairSalon.scissors;
      }
      if (sitting && direct?.clip === SIMS_SEAT_IDLE) direct.done = true;
      const eating = meal?.steps[meal.step] === 'eat' || multiActor.scene?.kind === 'mealTogether';
      if (postures.upright && exit && !isCarePose(multiActor.scene?.kind) && !eating) recoverMotive(needs, 'energy', 20);
      const finishedRest = exit && finished && controller.currentInstruction?.animation === SIMS_SEAT_IDLE;
      if (finishedRest && !rested) {
        recoverMotive(needs, 'energy', 30);
        moods.set(id, 'relaxed');
      }
      rested = finishedRest;
      const status = seatedHug ? 'seatedHug' : standingHug?.time != null ? 'hugging'
        : local ? (sceneFrame?.hairSalon ? 'hairStyling' : sceneFrame?.spa ? 'spaMassage' : 'working')
        : frame?.status ?? (entry ? 'sitting-down' : exit ? 'standing-up' : sceneFrame && !held ? careStatus(multiActor.scene!.kind)
        : sitting || held && sceneFrame?.seated ? 'seated'
        : distance > 0 ? 'walking' : controller.getStatus() === 'BLOCKED' ? 'blocked'
          : 'waiting');
      activity = simsActivity(status, controller, seatedHug ? undefined
        : sceneFrame && held && !sceneFrame.complete ? simsMultiActorWait(id, multiActor.scene)
        : status === 'waiting' ? furnitureQueue.getWait(id) ?? invitedWait : status === 'seated' ? invitedWait : undefined);
      const multiActors = seatedHug ? embrace!.pair
        : standingHug?.time != null ? standingHug.pair
        : sceneFrame && !held && multiActor.scene ? activeSceneActors(multiActor.scene)
        : undefined;
      const multiPartners = multiActors?.filter(actor => actor !== id).map(simsName) ?? [];
      if (local) {
        const smartMultiActor = multiActor.scene?.smartMultiActor;
        const label = smartMultiActor?.label;
        activity.reason = multiPartners.length
          ? (label ? `${label} avec ${multiPartners.join(', ')}` : `avec ${multiPartners.join(', ')}`)
          : label;
        const currentClip = smartMultiActor?.clips.find(clip => clip.animA === local.animation || clip.animB === local.animation);
        if (currentClip) {
          activity.animation = {
            id: currentClip.id,
            mode: 'multi-actor',
            label: currentClip.label,
            actorId: id,
            partnerId: multiActors?.find(actor => actor !== id),
          };
        }
      } else if (multiPartners.length && !activity.reason && !activity.navigation) {
        activity.reason = `avec ${multiPartners.join(', ')}`;
      }
      const pair = multiActor.scene;
      if (pair?.kind === 'kissNGrindDance' && pair.kissNGrind && !pair.aborted
        && [...pair.places.values()].every(place => place.arrived && !place.left)) {
        activity.kissNGrindDance = {
          host: pair.host, guest: pair.smartMultiActor!.roleB,
          phase: pair.kissNGrind.invitation === 'pending' ? 'invited' : pair.kissNGrind.finishing ? 'finishing' : 'dancing',
        };
      }
      if (yogaActive && !interacting && activity.status === 'walking') {
        activity.reason = simsNeedsShelter(state) ? SIMS_YOGA_SHELTER_REASON : 'Va à la salle de yoga (Églantine)';
      }
      if (yogaActive && interacting && !yogaSample) {
        activity.reason = 'Attend la prochaine séance de yoga';
      } else if (yogaSample && !yogaSample.done) {
        const groupSuffix = yogaSample.count > 1 ? ` · à ${yogaSample.count}` : '';
        activity = {
          ...activity,
          status: yogaLoad?.action ? 'yoga' : 'waiting',
          reason: yogaLoad?.action
            ? `${yogaSample.pose.label} · Salle de yoga (Églantine)${groupSuffix}`
            : 'Charge la posture de yoga',
          animation: yogaLoad?.action
            ? { id: yogaSample.pose.id, mode: 'solo', label: yogaSample.pose.label, actorId: id }
            : undefined,
        };
      }
      if (zumbaActive && !interacting && activity.status === 'walking') {
        activity.reason = 'Va faire de la Zumba (jardin d’Églantine)';
      }
      if (zumbaActive && interacting && !zumbaSample) {
        activity.reason = 'Attend la prochaine séance de Zumba';
      } else if (zumbaSample && !zumbaSample.done) {
        const groupSuffix = zumbaSample.count > 1 ? ` · à ${zumbaSample.count}` : '';
        const modeSuffix = zumbaSample.mode === 'extended' ? ' · séance longue' : '';
        activity = {
          ...activity,
          status: zumbaLoad?.action ? 'zumba' : 'waiting',
          reason: zumbaLoad?.action
            ? `${zumbaSample.clip.label} · Jardin d’Églantine${groupSuffix}${modeSuffix}`
            : 'Charge le mouvement de Zumba',
          animation: zumbaLoad?.action
            ? { id: zumbaSample.clip.id, mode: 'solo', label: zumbaSample.clip.label, actorId: id }
            : undefined,
        };
      }
      if (salsaActive && !interacting && activity.status === 'walking') {
        activity.reason = 'Va au cours de salsa au jardin';
      }
      if (salsaSample && !salsaSample.done) {
        const partnerLabel = salsaSample.partner ? ` avec ${simsName(salsaSample.partner)}` : '';
        const coupleSuffix = salsaSample.coupleCount > 1 ? ` · ${salsaSample.coupleCount} couples` : '';
        const modeSuffix = salsaSample.mode === 'extended' ? ' · séance longue' : '';
        activity = {
          ...activity,
          status: salsaSample.waitingForPartner ? 'waiting' : salsaLoad?.action ? 'salsa' : 'waiting',
          reason: salsaSample.waitingForPartner
            ? (salsaSample.partner ? `Attend ${simsName(salsaSample.partner)} pour danser la salsa` : 'Attend un partenaire de salsa au jardin')
            : salsaLoad?.action
              ? `${salsaSample.label}${partnerLabel}${coupleSuffix}${modeSuffix}`
              : 'Charge la figure de salsa',
          animation: salsaLoad?.action && !salsaSample.waitingForPartner
            ? { id: salsaSample.clipId, mode: 'multi-actor', label: salsaSample.label, actorId: id, partnerId: salsaSample.partner }
            : undefined,
        };
      }
      if (soloLoad) {
        const def = getAnimationDef(state.animation)!;
        activity = { ...activity, status: !localAction ? 'waiting' : def.category === 'yoga' ? 'yoga' : def.category === 'dances' ? 'dance' : 'working',
          reason: localAction ? def.label : 'Charge l’animation',
          animation: localAction ? { id: def.id, mode: 'solo', label: def.label, actorId: id } : undefined };
      }
      if (clearingKitchen && activity.status === 'walking') activity.reason = KITCHEN_CLEARANCE_REASON;
      if (activity.status === 'walking' && simsNeedsShelter(state)) {
        if (controller.currentInstruction?.targetZoneId === 'living') activity.reason = SIMS_SHELTER_REASON;
        else if (controller.currentInstruction?.targetZoneId === 'east_neighbor') activity.reason = SIMS_DAMIEN_SHELTER_REASON;
      }
      if (activity.status === 'walking') {
        const walkName = stride.getClip().name;
        activity.walkStyle = SIMS_WALK_STYLE_SHORT_LABELS[walkName] ?? 'Classique';
      }
      props.current = multiActorMealProps(multiActor.scene, id) ?? (mealWork.carriesPlate(controller.currentInstruction)
        ? { plate: 'hand', eaten: true, menu: meal?.menu } : mealProps(meal, active));
      if (state.animation === DOMESTIC_WAIT && plan) {
        if (plan === dreamSleepPlan && plan.kind === 'sleep') {
          const clock = lifeClock(simulationClock.minutes);
          const scheduled = scheduledWakeMinute(id, clock.time, simulationClock.minutes);
          plan.wakeMinute = Math.max(scheduled ?? 0, simulationClock.minutes + DREAM_MIN_SLEEP_MINUTES);
        }
        const wakeMinute = plan.kind === 'sleep' ? plan.wakeMinute : undefined;
        if (wakeMinute !== undefined && simulationClock.minutes >= wakeMinute) {
          plan = undefined;
          wait();
          return;
        }
        scheduledSleep = wakeMinute !== undefined;
        body.rotation.y = plan.yaw;
        controller.setRotation(plan.yaw);
        domestic.start(plan);
        plan = undefined;
        sleeping = true;
      }
    };
    const advance = tick.current;
    heatmapClip.current = () => {
      if (!body.visible) return null;
      if (arrivalPlaying) return arrival!.clip;
      if (sleeping) return domestic.clip;
      return active.getClip();
    };
    tick.current = delta => {
      objectContacts.restore();
      markers.current.visible = false;
      const selected = cameraState.subjectTarget === id;
      const frozen = selected && controls.current.paused;
      if (arrival?.active && cameraState.isSceneLaunched && !frozen) {
        if (!arrivalStarted) {
          // Les rigs se chargent séparément sous Suspense. Attendre le départ réel du précédent.
          const previous = SIM_IDS[SIM_IDS.indexOf(id) - 1];
          const now = performance.now() / 1000;
          if (previous && now - (arrivals.get(previous) ?? Infinity) < ARRIVAL_INTERVAL_SECONDS) return;
          if (!controller.hasResolvedSpawn) controller.update(0);
          if (!controller.hasResolvedSpawn) return;
          if (dreamWakeSpawn) {
            const wakePlan = ensureDreamSleepPlan();
            if (!wakePlan) return;
            let livingSpawn: { x: number; z: number };
            try {
              livingSpawn = getZoneDestination('living', id);
            } catch (error) {
              if (error instanceof RoutingPending) return;
              throw error;
            }
            const spawnYaw = Math.atan2(wakePlan.position[0] - livingSpawn.x, wakePlan.position[2] - livingSpawn.z);
            body.position.set(livingSpawn.x, 0, livingSpawn.z);
            body.rotation.y = spawnYaw;
            controller.setPosition(livingSpawn.x, 0, livingSpawn.z);
            controller.setRotation(spawnYaw);
            configure(first);
          } else if (!checkpoint.actor(id) && isPointInsideWallOrObstacle(controller.state, id)) {
            const safeSpawn = getRandomSceneSpawn(id);
            body.position.set(safeSpawn.x, 0, safeSpawn.z);
            controller.setPosition(safeSpawn.x, 0, safeSpawn.z);
            configure(first);
          }
          arrivals.set(id, now);
          arrival.start();
          arrivalStarted = true;
        }
        arrivalPlaying = arrival.update(delta, controller.state, parachute.current);
        groundPoint.current.visible = !arrivalPlaying;
        if (arrivalPlaying) {
          const { x, y, z } = body.position;
          cameraState.positions[id] = {
            x, y, z, yaw: body.rotation.y, ...arrival.frame,
            ...(dreamWakeSpawn ? { outfit: 'SLEEP' as const } : {}),
          };
          onActivity(id, {
            status: 'loading',
            reason: arrival.landed ? 'Atterrissage' : 'Descente en parachute',
          });
          camera.update();
          return;
        }
        if (dreamSleepPending && dreamSleepPlan) {
          beginDreamSleep(dreamSleepPlan);
          camera.update();
          return;
        }
      } else if (arrivalPlaying) return;
      const petSession = petInteractionManager.getSessionForSim(id);
      if (petSession && !frozen) {
        if (manual.active) {
          manual.dispose();
          finishManual();
        }
        if (petLastSessionId !== petSession.id) {
          petLastSessionId = petSession.id;
          petLastStepKey = '';
          petAction = null;
          petScope.clear();
          resetRoute(petRoute, id);
        }
        if (petSession.phase === 'loading') {
          if (active !== idle) {
            active.stop();
            active = idle;
            active.reset().setEffectiveWeight(1).play();
          }
          body.visible = true;
          mixer.update(delta);
        } else if (petSession.phase === 'approaching') {
          const target = { x: petSession.partnerX, z: petSession.partnerZ };
          const before = { x: body.position.x, z: body.position.z };
          const dist = Math.hypot(target.x - before.x, target.z - before.z);
          if (dist <= Math.max(10, speed * delta)) {
            body.position.set(target.x, getWalkableGroundY(target.x, target.z), target.z);
            body.rotation.y = petSession.partnerYaw;
            controller.setRotation(petSession.partnerYaw);
            petScope.clear();
            resetRoute(petRoute, id);
            petInteractionManager.markArrived(petSession, 'sim');
          } else {
            petScope.poll(() => {
              const next = followRoute(petRoute, id, before, target, speed * delta, (direction, remaining) => {
                const steer = computeSteeringVector(id, before.x, before.z, direction.x, direction.z, remaining);
                return { x: steer.steerX, z: steer.steerZ };
              });
              body.position.set(next.x, getWalkableGroundY(next.x, next.z), next.z);
              if (next.x !== before.x || next.z !== before.z) {
                const targetYaw = Math.atan2(next.x - before.x, next.z - before.z);
                body.rotation.y = computeRotYStep(body.rotation.y, targetYaw, Math.PI * 2, delta);
                controller.setRotation(body.rotation.y);
                if (active !== walk) {
                  active.stop();
                  active = walk;
                  active.reset().setEffectiveWeight(1).play();
                }
              }
            });
          }
          body.visible = true;
          mixer.update(delta);
        } else {
          const myRole = petSession.simRole ?? 'x';
          const stepKey = `${petSession.id}:${petSession.stepIndex}:${myRole}`;
          const rawClip = petInteractionManager.getActiveRawClip(petSession, myRole);
          if (rawClip && petLastStepKey !== stepKey) {
            petLastStepKey = stepKey;
            active.stop();
            petAction = mixer.clipAction(rawClip);
            petAction.reset().stopFading().setEffectiveWeight(1).setEffectiveTimeScale(1);
            petAction.setLoop(LoopOnce, 1);
            petAction.clampWhenFinished = true;
            petAction.play();
            active = petAction;
            petSession.startedStepFor.add(id);
          }
          body.visible = true;
          if (petSession.mode !== 'sim_solo') {
            const py = (petSession.context === 'bathtub' || petSession.context === 'sofa')
              ? petSession.partnerY
              : getWalkableGroundY(petSession.partnerX, petSession.partnerZ);
            body.position.set(petSession.partnerX, py, petSession.partnerZ);
            body.rotation.y = petSession.partnerYaw;
            controller.setRotation(petSession.partnerYaw);
          }
          if (petSession.mode === 'sim_solo') {
            const done = petInteractionManager.advance(petSession, delta);
            if (done) {
              petLastSessionId = null;
              petLastStepKey = '';
              petAction = null;
            }
          }
          if (petAction) {
            petAction.time = Math.min(petSession.stepTime, petAction.getClip().duration);
            mixer.update(0);
          }
        }
        const currentClip = active.getClip();
        cameraState.positions[id] = { x: body.position.x, y: body.position.y, z: body.position.z, yaw: body.rotation.y, anim: currentClip.name, animTime: active.time, animDuration: currentClip.duration };
        onActivity(id, { ...activity, status: 'meeting', reason: petSession.label, navigation: petSession.phase === 'approaching' });
        camera.update();
        return;
      } else if (petLastSessionId !== null) {
        petLastSessionId = null;
        petLastStepKey = '';
        petAction = null;
        petScope.clear();
        resetRoute(petRoute, id);
      }
      if (!frozen) {
        advance(delta);
        if (!manual.active) checkpoint.captureBlock(id, controller);
      }
      const next = nextSimsActivity(id, commands.head(id), meal, multiActorScenes.sceneFor(id), () => routinePreview);
      const reason = frozen ? 'Pose figée' : mealWork.reason && !activity.navigation ? mealWork.reason
        : activity.reason ?? (meal?.pausedForToilet ? MEAL_TOILET_REASON : undefined);
      onActivity(id, { ...activity, next, reason, navigation: !frozen && activity.navigation });
      if (!manual.active && body.visible && cameraState.positions[id]?.anim === active.getClip().name) {
        objectContacts.apply(active, controls.current, selected && controls.current.show ? show : undefined,
          postures.seatedWeight, activity.status === 'seatedHug' ? undefined : postures.upright?.feet, postures.seatFloorContact);
      }
      camera.update();
    };
    invalidate();
    return () => {
      disposed = true;
      tick.current = null;
      heatmapClip.current = null;
      seatedIdle.stop();
      onActivity(id, SIM_LOADING);
      objectContacts.restore();
      body.visible = false;
      groundPoint.current.visible = true;
      parachute.current?.hide();
      furnitureQueue.cancel(id);
      furnitureQueue.release(id);
      bathroomQueue.leave(id);
      leaveYoga();
      leaveZumba();
      leaveSalsa();
      unregisterCare();
      unregisterHugs();
      unregister();
      releaseSimsMeal(id, meal, household);
      if (dreamSleepSlot) {
        ReservationHandler.releaseSlot(dreamSleepSlot.objectId, dreamSleepSlot.slotId, id);
        dreamSleepSlot = undefined;
      }
      domestic.stop(true);
      unregisterPetSim();
      petScope.clear();
      resetRoute(petRoute, id);
      petInteractionManager.cancelForActor(id);
      manual.dispose();
      disconnect();
      commands.resetActor(id);
      resetSimDeployment(id);
      removeAgentProfile(id);
      delete cameraState.positions[id];
      camera.dispose();
      cameraRef.current = null;
      detachCheckpoint();
      mealWork.reset();
      mixer.stopAllAction();
      mixer.uncacheRoot(driver);
    };
  }, [animations, arrivalClips, arrivals, playArrival, chairAssets, walkAssets, domesticAssets, domesticData, driver, multiActorScenes, yogaSession, zumbaSession, salsaSession, bathroomQueue, enabled, furnitureQueue, household, checkpoint, moods, standingActions, seatedActions, exerciseAssets, hugData, interactionAssets, phone, id, invalidate, label, commands, onNeeds, onActivity, profile, actorHeight, supportRig, walkClipName, world]);

  const hipsBone = useMemo(() => driver.getObjectByName('b__Pelvis__') ?? null, [driver]);
  const hoverUserData = useMemo(() => ({
    sceneItemRoot: true,
    skipMerge: true,
    pieMenu: { label, actions: [`select-character-${id}`] },
  }), [id, label]);

  useFrame((_, delta) => {
    if (isAppIdle() || checkpoint.restoring) return;
    physics.current?.restore();
    tick.current?.(Math.min(MAX_SIMS_FRAME_DELTA, delta));
  }, -1);
  // Sample the final pose after furniture and multiActor contacts.
  useFrame((_, delta) => {
    if (isAppIdle() || checkpoint.restoring || !bodyRef.current.visible) return;
    const paused = cameraState.subjectTarget === id && controls.current.paused;
    physics.current?.step(paused || checkpoint.isHeld(id) ? 0 : delta, useSceneStore.getState().layers);
    if (showPendant && showAccessories) {
      pendantRef.current?.update(paused || checkpoint.isHeld(id) ? 0 : delta);
    }
  }, -0.25);
  return <>
    <group ref={markers} name={`${id}-furniture-contact`} visible={false}>
      <mesh renderOrder={1}><sphereGeometry args={[2]} /><meshBasicMaterial color="#22d3ee" depthTest={false} depthWrite={false} /></mesh>
      <mesh renderOrder={1}><octahedronGeometry args={[3]} /><meshBasicMaterial color="#fbbf24" depthTest={false} depthWrite={false} wireframe /></mesh>
    </group>
    <SimsInteractionProps rig={driver} actorId={id} meal={props} spaBottle={spaBottle} hairScissors={hairScissors} getActiveSlot={() => activeSlotRef.current} />
    <SimsaMealProps world={world} rig={driver} actorId={id} state={props} />
    <HeartParachute ref={parachute} />
    <group ref={bodyRef} name={label} visible={false} dispose={null} userData={hoverUserData}>
      <primitive object={driver} />
      {SIM_OUTFIT_GLBS[id] && (
        <SimOutfitSwapper
          driver={driver}
          actorId={id}
          getOutfit={() => outfitRef.current}
          shadows={characterShadows}
          onMeshesChanged={() => cameraRef.current?.setSkin(driver)}
        />
      )}
      {showPendant && (
        <Sims4Pendant
          ref={pendantRef}
          rig={driver}
          visible={showAccessories}
          shadows={characterShadows}
          cordColor={sims4LaraPendantCordColor(id)}
        />
      )}
      {(heatmapGround || heatmapVolume) && (
        <ActorAnimationHeatmap rig={heatmapRig} scale={1} height={actorHeight} getClip={() => heatmapClip.current?.() ?? null}
          ground={heatmapGround} volume={heatmapVolume} rigOffset={driver.position} checkObstacles />
      )}
      <group ref={groundPoint}>
        <GroundPoint color="#0058a3" hipsBone={hipsBone} />
      </group>
    </group>
  </>;
}

function SimOutfitSwapper({ driver, actorId, getOutfit, shadows, onMeshesChanged }: {
  driver: Group;
  actorId: SimId;
  getOutfit: () => OutfitCategory;
  shadows: boolean;
  onMeshesChanged?: () => void;
}) {
  const categoryLayer = useContext(CategoryLayerContext);
  const onMeshesChangedRef = useRef(onMeshesChanged);
  onMeshesChangedRef.current = onMeshesChanged;
  const outfits = SIM_OUTFIT_GLBS[actorId]!;
  const swapEntries = useMemo(
    () => (Object.entries(outfits) as [OutfitCategory, string][]).filter(([cat]) => cat !== 'EVERYDAY'),
    [outfits],
  );
  const urls = useMemo(() => swapEntries.map(([, url]) => url), [swapEntries]);
  const gltfs = useGLTF(urls, false, true, configureSceneDraco);
  const outfitRoots = useMemo(() => {
    const map = new Map<OutfitCategory, Group>();
    swapEntries.forEach(([category], index) => {
      map.set(category, gltfs[index].scene);
    });
    return map;
  }, [gltfs, swapEntries]);
  const swapperRef = useRef<ReturnType<typeof createOutfitSwapper> | null>(null);
  useEffect(() => {
    const swapper = createOutfitSwapper(driver, shadows, categoryLayer);
    swapperRef.current = swapper;
    return () => {
      swapper.dispose();
      swapperRef.current = null;
      onMeshesChangedRef.current?.();
    };
  }, [driver, shadows, categoryLayer]);
  useFrame(() => {
    const swapper = swapperRef.current;
    if (!swapper) return;
    const outfit = getOutfit();
    if (swapper.apply(outfit, outfitRoots.get(outfit))) {
      onMeshesChangedRef.current?.();
    }
  }, -0.9);
  return null;
}
