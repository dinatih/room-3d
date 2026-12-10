import { Suspense, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, FileLoader, LoopOnce, Vector3, type AnimationAction, type Group, type Object3D } from 'three';
import { getSims4CacheAurigUrl, SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { SIMS4_LARA_SCALE } from '../../sims4-comparison/sims4Lara';
import { createAgentController, resetAgentDeployment } from '../ai/agentController';
import type { AgentInstruction } from '../ai/aiTypes';
import { measureHumanProfile } from '../ai/navigation/profiles';
import { furnitureObstacles, getAgentProfile, removeAgentProfile, setAgentProfile } from '../ai/navigation/obstacles';
import { useNavigationEnabled } from '../ai/navigation/NavigationContext';
import { getZoneDestination } from '../ai/navigation/destinations';
import { cameraState } from '../cameraState';
import { bindSimsCamera } from './simsCamera';
import { useGLTFClone } from '../useGLTFClone';
import { glbLocalBBox } from '../glbUtils';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { measureWalkCycleSpeed, postureMotionCurve, walkTimeScale } from './walkCadence';
import { getSmartObject } from '../ai/smartObjectRegistry';
import { resolveAnimationId } from '../animations/animationResolver';
import { fitPostureTransition, measureSims4ClipRootTravel, mirrorSims4ClipX } from '../animations/postureTransition';
import { getNavigationGraph, NavigationBlockedError } from '../ai/navigation/service';
import { NavigationPending } from '../ai/navigation/navigationScope';
import { computeRotYStep, isAgentDestinationFree } from '../ai/agent/agentAvoidance';
import { segmentFree } from '../ai/navigation/geometry';
import { bindHugContacts, hugPartnerTransform, SIMS4_HUG_MANIFEST, type HugControls, type Sims4Hug } from '../../sims4-comparison/sims4Hug';
import { CuddleActorPose } from '../../sims4-comparison/sims4CuddlePose';
import { applySleepOutcome, canSleepDuringRound, createDomesticPlayer, domesticRoute, DOMESTIC_MANIFEST, DOMESTIC_WAIT, type DomesticManifest, type DomesticPlan } from './simsaDomestic';
import { sleepRestRecovery } from '../simulationTime';
import { OccupancyManager } from '../ai/occupancyManager';
import { createHygienePlayback, HYGIENE_CLIPS, hygieneResource, hygieneRoute, hygieneTarget, type HygieneActivity } from './simsaHygiene';
import { SIMS4_HOUSEHOLD, SIMS4_TOILET_TRANSITIONS } from '../../sims4-comparison/sims4HouseholdAnimations';
import { SimsaHygieneProps } from './SimsaHygieneProps';
import { GroundPoint } from './GroundPoint';

import { isMealCommand, isRestCommand, isSimsDuo, type SimsActor, type SimsCommandQueue, type SimsCommandRequest, type SimsDuoKind } from './simsaCommands';
import { resolveSmartObjectCommand } from './simsSmartObject';

import type { SimsMoodState } from './simsMoods';
import { restoreSimsActor, type SimsDayCheckpoint } from './simsDayCheckpoint';
import { applySeatOffset, restRoute, SIMS_SEAT_IDLE, slotApproachDistance, uprightSupport } from './simsSeating';
import { bindSimsMealWork, type SimsMealService } from './simsMealService';
import { createSimsGroupIntermission } from './simsGroupIntermission';
import { bindObjectContacts } from './simsaObjectContacts';
import { kitchenClearanceRoute, KITCHEN_CLEARANCE_REASON } from './simsKitchenPassage';
import { SIM_LOADING, SIMS_WAIT_ON_SEAT, simsActivity, simsBetweenActions, simsDuoWait, type SimsActivity, type SimsActivityListener, type SimsActivityStatus } from './simsActivity';
import { nextSimsActivity } from './simsNextActivity';

import { activityNeed, CHAIR_CLIPS, createNeeds, finishMealStep, MEAL_TOILET_REASON, mealCompletionClip, mealProps, observeMealToiletBreak, observeSimsCleaning, kitchenChoreNeeded, releaseSimsMeal, reserveMealStep, restoreSimsMeal, satisfyNeeds, SEATED, preferredTableSeat, startSimsMeal, tableTurnDelta, tickNeeds, TOILET_NEED_THRESHOLD, tryMealToiletBreak, URGENT_TOILET_NEED, type MealProgress, type Need, type Needs } from './simsaLife';
import { resetToiletSchedule } from './simsToilet';
import type { SimsHousehold } from './simsHousehold';
import { createSimsMorning, isMorningChore } from './simsMorning';
import { isSimsTable } from '../simsDining';

import { SimsaMealProps, type MealProps } from './SimsaMealProps';

import { EXTRA_SIMS, MAX_SIMS_FRAME_DELTA, SIM_PROFILES, type StudioSimId } from './simsProfiles';
import { simsDayPhase } from './simsDayPhase';
import { SIMS_SHELTER_REASON, simsNeedsShelter, simsOutdoorLeisure, simsSeekShelter, simsShelterRoute } from './simsComfort';
import { bindSimsDuoActor, duoMealProps, requestedGuests, type createSimsDuoScenes } from './simsDuoScenes';
import { bindSimsCareRig, careStatus, completeSimsScene, isCarePose, SIMS_EXERCISE_CLIP } from './simsCare';
import { Sims4SalonHair } from '../../sims4-comparison/Sims4SalonHair';
import { SIMS_KITCHEN_RESOURCE, type createSimsFurnitureQueue } from './simsFurnitureQueue';

import { LOUNGE_SUPPORT_Y, LOUNGE_YAW_OFFSET, SOFA_CUSHION_TOP, loungeWeight, type FurnitureContacts } from './simsFurnitureContacts';

const ID = 'simsa';
const PARTNER_ID = 'lara-sim';
const IDLE = 'idle_standing';
const WALK = 'walk_female';
const PARTNER_WALK = 'walk_default';
const CENTIMETRES_PER_METRE = 100;
const PAUSE_SECONDS = 2;
const BLEND_SECONDS = 0.15;
const RENDEZVOUS_TURN_SPEED = 5;
const RENDEZVOUS_FACING_TOLERANCE = Math.PI / 90;
const PARTNER_HOME_ZONE = 'bathroom';
const CHAIR = 'chair-office';
const PARTNER_ROUND = ['living', CHAIR, 'garden', PARTNER_HOME_ZONE];
const GARDEN_IDLE = 'simsa-garden-idle';
const START: AgentInstruction[] = [{ type: 'MOVE_TO', targetZoneId: 'living' }];
const GARDEN: AgentInstruction = { type: 'MOVE_TO', targetZoneId: 'garden' };
const GARDEN_MEETING: AgentInstruction[] = [
  GARDEN,
  { type: 'WAIT', animation: GARDEN_IDLE, duration: PAUSE_SECONDS },
];
const ACTIVITY_INTERVALS = {
  bath: 175, cleanSink: 125, cleanBasin: 135, cleanCounter: 145, oven: 155, freezer: 170, fridge: 165,
  cup: 45, mirror: 130, lounge: 60, teeth: 150, toilet: 0, shower: 180, dishes: 120, sleep: 90, chair: 25, social: 50, garden: 30,
};
const ACTIVITIES = Object.keys(ACTIVITY_INTERVALS) as (keyof typeof ACTIVITY_INTERVALS)[];

export type SimsaStatus = SimsActivityStatus;

function measureSimHeight(rig: Object3D, scale: number) {
  rig.scale.setScalar(1);
  const height = glbLocalBBox(rig, true).getSize(new Vector3()).y * scale;
  rig.scale.setScalar(scale);
  // Apply the world scale to the skin matrices before measuring the navigation profile.
  rig.updateMatrixWorld(true);
  return height;
}

export function Simsa({ onStatus, hugControls, laraPath, laraMorph, laraHairPath, commands, onNeeds, onActivity, furnitureContacts, duoScenes, furnitureQueue, household, checkpoint, moods, mealService, scheduledWait }: {
  onStatus: (status: SimsaStatus) => void;
  hugControls: HugControls;
  commands: SimsCommandQueue;
  scheduledWait: (request: SimsCommandRequest) => string | undefined;
  duoScenes: ReturnType<typeof createSimsDuoScenes>;
  furnitureQueue: ReturnType<typeof createSimsFurnitureQueue>;
  household: SimsHousehold;
  checkpoint: SimsDayCheckpoint;
  moods: SimsMoodState;
  mealService: SimsMealService;
  furnitureContacts: FurnitureContacts;
  onActivity: SimsActivityListener;
  onNeeds: (values: Record<SimsActor, Needs>) => void;
  laraPath: string;
  laraMorph: string;
  laraHairPath?: string;
}) {
  const { scene } = useGLTFClone(SIMS4_REAL_SIM_GLB_PATH);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const { scene: lara } = useGLTFClone(laraPath);
  const chairAssets = useGLTF(CHAIR_CLIPS.map(getSims4CacheAurigUrl));
  const hygieneAssets = useGLTF(HYGIENE_CLIPS.map(getSims4CacheAurigUrl));
  const hugJson = useLoader(FileLoader, SIMS4_HUG_MANIFEST);
  const hugData = useMemo(() => JSON.parse(hugJson as string) as Sims4Hug, [hugJson]);
  const hugAssets = useGLTF([hugData.x.clip, hugData.y.clip].map(getSims4CacheAurigUrl));
  const exerciseAssets = useGLTF(Object.values(SIMS_EXERCISE_CLIP).map(getSims4CacheAurigUrl));
  const domesticJson = useLoader(FileLoader, DOMESTIC_MANIFEST);
  const domesticData = useMemo(() => JSON.parse(domesticJson as string) as DomesticManifest, [domesticJson]);
  const domesticAssets = useGLTF([...domesticData.cup.clips, ...domesticData.sleep.map(state => state.clip)].map(getSims4CacheAurigUrl));
  const group = useRef<Group>(null);
  const partner = useRef<Group>(null);
  const contacts = useRef<Group>(null);
  const furnitureMarkers = useRef<Group>(null!);
  const furniture = useRef(furnitureContacts);
  furniture.current = furnitureContacts;
  const simsaMealProps = useRef<MealProps>({});
  const laraMealProps = useRef<MealProps>({});
  const controls = useRef(hugControls);
  controls.current = hugControls;
  const invalidate = useThree(state => state.invalidate);
  const world = useThree(state => state.scene);
  const navigationEnabled = useNavigationEnabled();
  const tick = useRef<((delta: number) => void) | null>(null);
  const laraCameraRef = useRef<ReturnType<typeof bindSimsCamera>>(null);
  const refreshLaraSkin = useCallback(() => laraCameraRef.current?.setSkin(lara), [lara]);

  useLayoutEffect(() => {
    const body = group.current!;
    const partnerBody = partner.current!;
    if (!navigationEnabled) return;
    const walkClip = animations.find(clip => clip.name === WALK);
    const partnerWalkClip = animations.find(clip => clip.name === PARTNER_WALK);
    const idleClip = animations.find(clip => clip.name === IDLE);
    if (!walkClip || !partnerWalkClip || !idleClip) throw new Error('Clips de locomotion auRig introuvables');

    const height = measureSimHeight(scene, CENTIMETRES_PER_METRE);
    const cycleSpeed = measureWalkCycleSpeed(walkClip, scene);
    setAgentProfile(ID, measureHumanProfile(scene, height));
    const partnerHeight = measureSimHeight(lara, SIMS4_LARA_SCALE);
    setAgentProfile(PARTNER_ID, measureHumanProfile(lara, partnerHeight));
    const mixer = new AnimationMixer(scene);
    const partnerMixer = new AnimationMixer(lara);
    const [hugClip, partnerHugClip] = hugAssets.map(asset => asset.animations[0]);
    if (!hugClip || !partnerHugClip) throw new Error('Pistes du duo de Simsa introuvables');
    const sharedClips = [hugClip, partnerHugClip, ...exerciseAssets.map(asset => asset.animations[0])];
    const duoActions = new Map(sharedClips.map(clip => [clip.name, mixer.clipAction(clip)]));
    const partnerDuoActions = new Map(sharedClips.map(clip => [clip.name, partnerMixer.clipAction(clip)]));
    const hugPose = new CuddleActorPose(scene, { [hugClip.name]: hugClip }, true);
    const partnerHugPose = new CuddleActorPose(lara, { [partnerHugClip.name]: partnerHugClip }, true);
    const hugDuration = Math.max(hugClip.duration, partnerHugClip.duration);
    const applyContacts = bindHugContacts(hugData, { x: scene, y: lara });
    const markers = contacts.current!;
    const inspectContact = (index: number, wrist: Vector3, target: Vector3) => {
      const marker = markers.children[index];
      marker.visible = true;
      marker.children[0].position.copy(wrist);
      marker.children[1].position.copy(target);
    };
    const sampleHug = (time: number) => {
      hugPose.sampleClip(hugClip.name, time);
      partnerHugPose.sampleClip(partnerHugClip.name, time);
      markers.visible = controls.current.showContacts;
      if (markers.visible) markers.children.forEach(marker => { marker.visible = false; });
      applyContacts(time, controls.current.ik, markers.visible ? inspectContact : undefined);
    };
    const objectContacts = bindObjectContacts(world, scene, body, ID);
    const partnerObjectContacts = bindObjectContacts(world, lara, partnerBody, `lara-sim:${laraMorph}`);
    const simsaCamera = bindSimsCamera(ID, scene, body, height);
    const laraCamera = bindSimsCamera(PARTNER_ID, lara, partnerBody, partnerHeight);
    laraCameraRef.current = laraCamera;
    const partnerTransform = hugPartnerTransform(hugData);
    const up = new Vector3(0, 1, 0);
    let hugTime: number | null = null;
    let meeting: { yaw: number; x: number; y: number; z: number } | null = null;
    const walk = mixer.clipAction(walkClip);
    const idle = mixer.clipAction(idleClip);
    const domestic = createDomesticPlayer(world, scene, mixer, domesticData, [idleClip, ...domesticAssets.flatMap(asset => asset.animations)]);
    const hygiene = createHygienePlayback(mixer, hygieneAssets.flatMap(asset => asset.animations));
    const partnerDomestic = createDomesticPlayer(world, lara, partnerMixer, domesticData,
      [idleClip, ...domesticAssets.flatMap(asset => asset.animations)]);
    idle.play();
    const partnerWalk = partnerMixer.clipAction(partnerWalkClip);
    const partnerIdle = partnerMixer.clipAction(idleClip).play();
    const partnerSpeed = measureWalkCycleSpeed(partnerWalkClip, lara);
    let partnerActive = partnerIdle;
    let partnerActiveCycle = 0;
    const [sitClip, seatedClip, riseClip] = chairAssets.map(asset => asset.animations[0]);
    const chair = getSmartObject(CHAIR)?.slots.find(slot => slot.slotId === 'sit');
    const root = scene.getObjectByName('b__ROOT_bind__');
    const standingTrack = idleClip.tracks.find(track => track.name === 'b__ROOT_bind__.position');
    const seatedTrack = seatedClip?.tracks.find(track => track.name === 'b__ROOT_bind__.position');
    if (!sitClip || !riseClip || !root || !standingTrack || !seatedTrack || !chair?.entryAnimation || !chair.exitAnimation) {
      throw new Error('Données de l’assise auRig de Simsa incomplètes');
    }
    const fit = (actorMixer: AnimationMixer, actorRoot: Object3D, clip: typeof walkClip, target: typeof walkClip, start: typeof standingTrack) => {
      const action = actorMixer.clipAction(fitPostureTransition(clip, actorRoot, target, new Vector3().fromArray(start.values)));
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      return action;
    };
    const sit = fit(mixer, root, sitClip, seatedClip, standingTrack);
    const seated = mixer.clipAction(seatedClip);
    const rise = fit(mixer, root, riseClip, idleClip, seatedTrack);
    const partnerRoot = lara.getObjectByName('b__ROOT_bind__');
    if (!partnerRoot) throw new Error('Racine auRig de Lara Sim introuvable');
    const partnerSit = fit(partnerMixer, partnerRoot, sitClip, seatedClip, standingTrack);
    const partnerSeated = partnerMixer.clipAction(seatedClip);
    const partnerRise = fit(partnerMixer, partnerRoot, riseClip, idleClip, seatedTrack);
    const partnerHygiene = createHygienePlayback(partnerMixer, hygieneAssets.flatMap(asset => asset.animations));
    const entryId = resolveAnimationId(chair.entryAnimation);
    const exitId = resolveAnimationId(chair.exitAnimation);
    const toilet = getSmartObject('toilet')?.slots.find(slot => slot.slotId === 'use');
    const toiletSeated = hygiene.getClip(SIMS4_HOUSEHOLD.toilet[0]);
    const toiletTrack = toiletSeated.tracks.find(track => track.name === standingTrack.name);
    if (!toiletTrack || resolveAnimationId(toilet?.entryAnimation ?? '') !== entryId || resolveAnimationId(toilet?.exitAnimation ?? '') !== exitId) {
      throw new Error('Données de posture du WC auRig incomplètes');
    }
    const toiletSitClip = hygiene.getClip(SIMS4_TOILET_TRANSITIONS[0]);
    const toiletRiseClip = hygiene.getClip(SIMS4_TOILET_TRANSITIONS[1]);
    const toiletSit = fit(mixer, root, toiletSitClip, toiletSeated, standingTrack);
    const toiletRise = fit(mixer, root, toiletRiseClip, idleClip, toiletTrack);
    const partnerToiletSit = fit(partnerMixer, partnerRoot, toiletSitClip, toiletSeated, standingTrack);
    const partnerToiletRise = fit(partnerMixer, partnerRoot, toiletRiseClip, idleClip, toiletTrack);
    const loungePose = hygiene.getClip(SIMS4_HOUSEHOLD.lounge[0]);
    const loungeTrack = loungePose.tracks.find(track => track.name === standingTrack.name);
    if (!loungeTrack) throw new Error('Piste de posture du canapé Est introuvable');
    const loungeSitClip = mirrorSims4ClipX(hygiene.getClip('a2o_loungeChair_transStand2Relax_x'), root);
    const loungeRiseClip = mirrorSims4ClipX(hygiene.getClip('a2o_loungeChair_transRelax2Stand_x'), root);
    const sofaTravel = measureSims4ClipRootTravel(loungeSitClip) * CENTIMETRES_PER_METRE;
    const loungeSit = fit(mixer, root, loungeSitClip, loungePose, standingTrack);
    const loungeRise = fit(mixer, root, loungeRiseClip, idleClip, loungeTrack);
    const partnerLoungeSit = fit(partnerMixer, partnerRoot, loungeSitClip, loungePose, standingTrack);
    const partnerLoungeRise = fit(partnerMixer, partnerRoot, loungeRiseClip, idleClip, loungeTrack);
    let active: AnimationAction = idle;
    let activeCycle = 0;
    let lastStatus: SimsaStatus = 'loading';
    const activity: Record<SimsActor, SimsActivity> = { [ID]: SIM_LOADING, [PARTNER_ID]: SIM_LOADING };
    const invitedWait: Partial<Record<SimsActor, ReturnType<typeof simsDuoWait>>> = {};
    const spawn = getZoneDestination('living');
    const first = START.map(step => ({ ...step }));
    const agent = createAgentController(ID, first, false, () => ({
      x: body.visible ? body.position.x : spawn.x,
      y: cameraState.positions[ID]?.y ?? 0,
      z: body.visible ? body.position.z : spawn.z,
      rotY: body.rotation.y,
    }),
      undefined, true, { animation: WALK, speed: cycleSpeed, recoverStalls: true });
    let usingTable = false;
    let usingToilet = false;
    let usingSofa = false;
    let upright: ReturnType<typeof uprightSupport>;
    let seatedWeight = 0;
    const seatTravel = (scenario: AgentInstruction[], useToilet: boolean, useSofa: boolean, from: { x: number; z: number }, uprightDist?: number) => {
      if (uprightDist !== undefined) return uprightDist;
      if (useToilet) return slotApproachDistance('toilet', 'use');
      if (useSofa) return sofaTravel;
      const tableStep = scenario.find(step => isSimsTable(step.smartObjectId));
      if (tableStep?.smartObjectId) return slotApproachDistance(tableStep.smartObjectId, tableStep.slotId ?? 'south', from);
      return scenario.some(s => s.smartObjectId === CHAIR) ? slotApproachDistance(CHAIR, 'sit') : undefined;
    };
    const setRoute = (scenario: AgentInstruction[], toiletRoute = false) => {
      usingTable = scenario.some(step => isSimsTable(step.smartObjectId));
      usingToilet = toiletRoute || scenario.some(step => step.smartObjectId === 'toilet');
      usingSofa = scenario.some(step => step.smartObjectId === 'sofa-garden-east' && step.slotId === 'lounge');
      upright = uprightSupport(world, scenario, CENTIMETRES_PER_METRE);
      const distance = seatTravel(scenario, usingToilet, usingSofa, agent.state, upright?.travel);
      if (distance !== undefined) {
        agent.setPostureDistance(entryId, -distance, postureMotionCurve(usingToilet ? toiletSitClip : usingSofa ? loungeSitClip : sitClip));
        agent.setPostureDistance(exitId, distance, postureMotionCurve(usingToilet ? toiletRiseClip : usingSofa ? loungeRiseClip : riseClip));
      }
      agent.configure({ scenario, loop: false, onComplete: undefined });
    };
    setRoute(first);
    const disconnect = agent.connect();
    const home = getZoneDestination(PARTNER_HOME_ZONE);
    const homeRoute: AgentInstruction[] = [{ type: 'MOVE_TO', targetZoneId: PARTNER_HOME_ZONE }];
    const partnerAgent = createAgentController(PARTNER_ID, homeRoute, false, () => ({
      x: partnerBody.visible ? partnerBody.position.x : home.x,
      y: cameraState.positions[PARTNER_ID]?.y ?? 0,
      z: partnerBody.visible ? partnerBody.position.z : home.z,
      rotY: cameraState.positions[PARTNER_ID]?.yaw ?? 0,
    }), undefined, true, { animation: PARTNER_WALK, speed: partnerSpeed, recoverStalls: true });
    let partnerUsingTable = false;
    let partnerUsingToilet = false;
    let partnerUsingSofa = false;
    let partnerUpright: ReturnType<typeof uprightSupport>;
    let partnerSeatedWeight = 0;
    const setPartnerRoute = (scenario: AgentInstruction[]) => {
      partnerUsingTable = scenario.some(step => isSimsTable(step.smartObjectId));
      partnerUsingToilet = scenario.some(step => step.smartObjectId === 'toilet');
      partnerUsingSofa = scenario.some(step => step.smartObjectId === 'sofa-garden-east' && step.slotId === 'lounge');
      partnerUpright = uprightSupport(world, scenario, SIMS4_LARA_SCALE);
      const distance = seatTravel(scenario, partnerUsingToilet, partnerUsingSofa, partnerAgent.state, partnerUpright?.travel);
      if (distance !== undefined) {
        partnerAgent.setPostureDistance(entryId, -distance, postureMotionCurve(partnerUsingToilet ? toiletSitClip : partnerUsingSofa ? loungeSitClip : sitClip));
        partnerAgent.setPostureDistance(exitId, distance, postureMotionCurve(partnerUsingToilet ? toiletRiseClip : partnerUsingSofa ? loungeRiseClip : riseClip));
      }
      partnerAgent.configure({ scenario: scenario.map(step => ({ ...step })), loop: false, onComplete: undefined });
    };
    setPartnerRoute(homeRoute);
    const disconnectPartner = partnerAgent.connect();
    onStatus(lastStatus);

    let elapsed = 0;
    const due = { bath: 0, cleanSink: 0, cleanBasin: 0, cleanCounter: 0, oven: 0, freezer: 0, fridge: 0, cup: 0, mirror: 0, lounge: 0, teeth: 0, toilet: 0, shower: 0, dishes: 0, sleep: 0, chair: 0, social: ACTIVITY_INTERVALS.social, garden: 0 };
    let domesticPlan: DomesticPlan | undefined;
    let playingDomestic = false;
    let partnerSleeping = false;
    let partnerSleepPlan: DomesticPlan | undefined;
    let lastSleepDay = 0;
    let partnerSleepDay = 0;
    let wantsCompany = false;
    let roundIndex = 0;
    let partnerRetryAt = 0;
    let partnerRoutine = homeRoute;

    const canUseChair = (id: string) => [...furnitureObstacles.values()].some(obstacle => obstacle.owner === CHAIR)
      && OccupancyManager.canUseObject(CHAIR, id) && !OccupancyManager.isSlotOccupied(CHAIR, 'sit', id);
    const chairRoute = (): AgentInstruction[] => [{ type: 'USE_OBJECT', smartObjectId: CHAIR, slotId: 'sit', animation: SEATED,
      duration: 5, skipWhenUnavailable: true }];
    const partnerDue: Record<Exclude<HygieneActivity, 'prepare' | 'hands'>, number> = { bath: 0, cleanSink: 0, cleanBasin: 0, cleanCounter: 0, oven: 0, freezer: 0, fridge: 0, teeth: 0, toilet: 0, shower: 0, dishes: 0, mirror: 0, lounge: 0 };
    const lives = { [ID]: { ...(checkpoint.actor(ID)?.needs ?? createNeeds(ID)) },
      [PARTNER_ID]: { ...(checkpoint.actor(PARTNER_ID)?.needs ?? createNeeds(PARTNER_ID)) } };
    let lastNeedsSecond = -1;
    type Meal = MealProgress & { retryAt?: number };
    const meals: Partial<Record<SimsActor, Meal>> = {};
    const detachCheckpoint = ([ID, PARTNER_ID] as const).map(actor => {
      const meal = restoreSimsMeal(actor, checkpoint.actor(actor)?.meal, household);
      if (meal) {
        meals[actor] = meal;
        if (!meal.request) duoScenes.resumeCook(actor);
      }
      return checkpoint.attach(actor);
    });
    lastSleepDay = checkpoint.actor(ID)?.sleepDay ?? 0;
    partnerSleepDay = checkpoint.actor(PARTNER_ID)?.sleepDay ?? 0;
    const mornings = { [ID]: createSimsMorning(ID, checkpoint.actor(ID)?.morning),
      [PARTNER_ID]: createSimsMorning(PARTNER_ID, checkpoint.actor(PARTNER_ID)?.morning) };
    restoreSimsActor(checkpoint, ID, agent, body, setRoute, IDLE);
    restoreSimsActor(checkpoint, PARTNER_ID, partnerAgent, partnerBody, setPartnerRoute, IDLE);
    const intermissions = { [ID]: createSimsGroupIntermission(ID, duoScenes, lives[ID]),
      [PARTNER_ID]: createSimsGroupIntermission(PARTNER_ID, duoScenes, lives[PARTNER_ID]) };
    const mealWork = { [ID]: bindSimsMealWork(ID, mealService, IDLE), [PARTNER_ID]: bindSimsMealWork(PARTNER_ID, mealService, IDLE) };
    const direct: Partial<Record<SimsActor, { request: SimsCommandRequest; completed: boolean; completeOnRouteEnd?: boolean }>> = {};
    const retryAt: Record<SimsActor, number> = { [ID]: 0, [PARTNER_ID]: 0 };
    const socialRetryAt: Record<SimsActor, number> = { [ID]: 0, [PARTNER_ID]: 0 };
    const compareActivities = (actor: SimsActor, a: string, b: string) => {
      const first = activityNeed(a), second = activityNeed(b);
      const score = (activity: string, need: Need | undefined) =>
        (need ? lives[actor][need] : 0) + (SIM_PROFILES[actor].leisure === activity ? 0.1 : 0);
      return score(b, second) - score(a, first);
    };
    const simsaActivities = () => moods.leisureOrder(ID, ACTIVITIES
      .filter(activity => due[activity] <= elapsed && (activity !== 'toilet' || lives[ID].toilet >= TOILET_NEED_THRESHOLD))
      .sort((a, b) => compareActivities(ID, a, b) || due[a] - due[b]));
    const laraActivities = () => moods.leisureOrder(PARTNER_ID, (Object.keys(partnerDue) as (keyof typeof partnerDue)[])
      .filter(activity => partnerDue[activity] <= elapsed && (activity !== 'toilet' || lives[PARTNER_ID].toilet >= TOILET_NEED_THRESHOLD))
      .sort((a, b) => compareActivities(PARTNER_ID, a, b) || partnerDue[a] - partnerDue[b]));
    const pending = (actor: SimsActor) => {
      const request = commands.head(actor);
      return request?.phase === 'waiting' ? request : undefined;
    };
    const commandCancelled = (actor: SimsActor, request: SimsCommandRequest) => {
      const current = commands.head(actor);
      return !current || current.id !== request.id || current.phase === 'cancelling' || current.phase === 'cancelled';
    };
    const finishDirect = (actor: SimsActor) => {
      const task = direct[actor];
      if (!task) return;
      const actorAgent = actor === ID ? agent : partnerAgent;
      const completed = task.completed || Boolean(task.completeOnRouteEnd && actorAgent.getStatus() === 'FINISHED');
      const cancelled = commandCancelled(actor, task.request);
      commands.phase(actor, task.request.id, cancelled ? 'cancelled' : completed ? 'done' : 'waiting');
      if (!completed) retryAt[actor] = elapsed + PAUSE_SECONDS;
      delete direct[actor];
    };
    const commandToilet = (actor: SimsActor, setScenario: (route: AgentInstruction[]) => void) => {
      const request = commands.head(actor);
      if (!request || meals[actor] || direct[actor]) return false;
      if (request.phase === 'cancelling') {
        commands.phase(actor, request.id, 'cancelled');
        return false;
      }
      if (lives[actor].toilet < URGENT_TOILET_NEED) {
        if (request.phase === 'paused') commands.phase(actor, request.id, 'waiting');
        return false;
      }
      if (request.eventId === undefined) commands.phase(actor, request.id, 'paused');
      const route = chores('toilet', actor);
      setScenario(route.length ? route : [{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]);
      return true;
    };
    const hasShower = () => Boolean(world.getObjectByName('shower-water'));
    const chores = (activity: HygieneActivity, actor: StudioSimId, wait = false) => furnitureQueue.take(actor,
      hygieneResource(activity), () => hygieneRoute(activity, actor, hasShower()), wait, hygieneTarget(activity));
    const clearingKitchen = { [ID]: false, [PARTNER_ID]: false };
    const clearanceFailed = { [ID]: false, [PARTNER_ID]: false };
    const clearKitchen = (actor: SimsActor, setScenario: (route: AgentInstruction[]) => void) => {
      if (clearanceFailed[actor]) return false;
      const route = kitchenClearanceRoute(furnitureQueue, actor, (actor === ID ? agent : partnerAgent).state);
      if (!route) return false;
      setScenario(route);
      clearingKitchen[actor] = true;
      return true;
    };
    const duoListeners = ([ID, PARTNER_ID] as const).map(actor => duoScenes.register(actor, () => {
      const actorAgent = actor === ID ? agent : partnerAgent;
      const request = commands.head(actor);
      return actorAgent.hasResolvedSpawn && !meeting && hugTime === null
        && !(actor === ID ? playingDomestic || Boolean(domesticPlan) : partnerSleeping || Boolean(partnerSleepPlan))
        && !meals[actor] && !direct[actor] && !mealWork[actor].active
        && (!request || request.phase === 'done' || request.phase === 'cancelled' || request.phase === 'waiting' && isSimsDuo(request.command));
    }, () => (actor === ID ? agent : partnerAgent).state, () => commands.head(actor), () => lives[actor].hunger,
    () => simsBetweenActions(actor === ID ? agent : partnerAgent)));
    const careListeners = [duoScenes.registerCareRig(ID, bindSimsCareRig(scene)),
      duoScenes.registerCareRig(PARTNER_ID, bindSimsCareRig(lara))];
    const bindDuo = (actor: SimsActor, route: (steps: AgentInstruction[]) => void) => bindSimsDuoActor(actor, duoScenes, route,
      request => commandCancelled(actor, request), (session, success) => {
        if (success) completeSimsScene(session.host === actor, session.kind, actor, lives[actor], moods, session.massageReceivers?.has(actor));
        if ((session.kind === 'mealTogether' || session.visit?.meal) && session.places.get(actor)?.played) {
          lives[actor].hunger = 0;
          mornings[actor].observe(mealCompletionClip('eat'), simsDayPhase());
        }
        if (session.kind === 'mealTogether' && session.host === actor) {
          releaseSimsMeal(actor, meals[actor], household);
          duoScenes.releaseCook(actor);
          delete meals[actor];
        }
        if (session.host !== actor || !session.request) {
          if (!success && !session.request) socialRetryAt[actor] = elapsed + PAUSE_SECONDS;
          return;
        }
        commands.phase(actor, session.request.id, commandCancelled(actor, session.request) ? 'cancelled'
          : success || session.declined || session.request.eventId !== undefined ? 'done' : 'waiting');
      }, () => moods.set(actor, 'satisfied'));
    const duos = { [ID]: bindDuo(ID, setRoute), [PARTNER_ID]: bindDuo(PARTNER_ID, route => {
      partnerRoutine = route;
      setPartnerRoute(route);
    }) };
    const invite = (actor: SimsActor, kind: SimsDuoKind, request?: SimsCommandRequest) => {
      if (meeting || hugTime !== null || !duoScenes.invite(actor, kind, hugData, request)) {
        if (request) {
          const reason = duoScenes.waitForDuo(actor, kind, requestedGuests(actor, request), request);
          invitedWait[actor] = reason ? { reason } : simsDuoWait(actor);
        }
        return false;
      }
      if (request) commands.phase(actor, request.id, 'running');
      return duos[actor].boundary();
    };
    const settleMeal = (actor: SimsActor) => {
      const meal = meals[actor];
      if (!meal) return;
      if (finishMealStep(actor, meal, household)) meal.retryAt = elapsed + PAUSE_SECONDS;
      if (meal.request && commandCancelled(actor, meal.request)) {
        releaseSimsMeal(actor, meal, household);
        duoScenes.releaseCook(actor);
        delete meals[actor];
        commands.phase(actor, meal.request.id, 'cancelled');
        return;
      }
      if (meal.step === meal.steps.length) {
        releaseSimsMeal(actor, meal, household);
        duoScenes.releaseCook(actor);
        delete meals[actor];
        if (meal.request) commands.phase(actor, meal.request.id, 'done');
        return;
      }
      return meal;
    };
    const getMeal = (actor: SimsActor, setScenario: (route: AgentInstruction[]) => void) => {
      const phase = simsDayPhase();
      if (!meals[actor] && !pending(actor) && !duoScenes.hasIncomingRequest(actor)) {
        const morning = mornings[actor];
        if (morning.applies(phase)) {
          for (const task of morning.tasks(phase, hasShower())) {
            if (task === 'breakfast') {
              if (hygieneRoute('fridge', actor, false).length) meals[actor] = duoScenes.startMeal(actor, 'breakfast');
              break;
            }
            if (simsSeekShelter() && simsOutdoorLeisure(task)) continue;
            const route = chores(task, actor);
            if (route.length) { setScenario(route); return true; }
          }
        } else if (!phase.night && lives[actor].hunger >= 0.5 && hygieneRoute('fridge', actor, false).length) {
          meals[actor] = duoScenes.startMeal(actor, phase.mealtime ? 'mealtime' : 'betweenMeals');
        }
      }
      const meal = settleMeal(actor);
      if (!meal) return false;
      const wait = (reason?: string) => {
        if (reason) invitedWait[actor] = { reason };
        setScenario([{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]);
      };
      const relief = tryMealToiletBreak(meal, lives[actor], task => chores(task, actor, task === 'hands'));
      if (relief) {
        if (meal.request) commands.phase(actor, meal.request.id, 'paused');
        if (relief.length) {
          furnitureQueue.cancel(actor);
          setScenario(relief);
        } else wait();
        return true;
      }
      if (elapsed < (meal.retryAt ?? 0)) { wait('Réessaie la dernière étape du repas'); return true; }
      const stage = meal.steps[meal.step];
      if (stage === 'fridge' || stage === 'prepare' || stage === 'oven') duoScenes.prepareMeal(actor, meal);
      if (stage === 'eat' && meal.guests.length) {
        const shared = duoScenes.serveMeal(actor, meal, hugData);
        if (shared) {
          if (meal.request) commands.phase(actor, meal.request.id, 'running');
          return duos[actor].boundary();
        }
        if (shared === false) {
          invitedWait[actor] = mealService.isSetting(actor) ? { reason: 'Attend que la table soit mise' } : simsDuoWait(actor);
          wait();
          return true;
        }
      }
      const route = reserveMealStep(furnitureQueue, actor, stage, meal);
      if (!route.length) {
        if (!clearKitchen(actor, setScenario)) wait('Attend de pouvoir poursuivre le repas');
        return true;
      }
      meal.playing = true;
      if (meal.request) commands.phase(actor, meal.request.id, 'running');
      setScenario(route);
      return true;
    };
    const observePlayback = (actor: SimsActor, action: AnimationAction) => {
      if (action.time < action.getClip().duration) return;
      const clip = action.getClip().name;
      mornings[actor].observe(clip, simsDayPhase());
      observeSimsCleaning(household, clip, (actor === ID ? agent : partnerAgent).currentObject?.slotId);
      const task = direct[actor];
      const command = task?.request.command;
      if (task && (command === 'fridge' || command === 'dishes' || command === 'oven' || command === 'shower')
        && clip === mealCompletionClip(command)) task.completed = true;
      const meal = meals[actor];
      observeMealToiletBreak(meal, clip);
      if (meal?.playing && clip === mealCompletionClip(meal.steps[meal.step])
        && (actor === ID ? agent : partnerAgent).isFinalRepeat()) {
        if (!meal.completed && meal.steps[meal.step] === 'eat') moods.set(actor, 'satisfied');
        meal.completed = true;
      }
      satisfyNeeds(lives[actor], clip, actor);
      if (clip === loungeRiseClip.name || clip === riseClip.name) lives[actor].rest = 0;
    };
    const takeCommand = (actor: SimsActor, setScenario: (route: AgentInstruction[]) => void) => {
      finishDirect(actor);
      const request = pending(actor);
      if (!request || elapsed < retryAt[actor]) return false;
      const reason = scheduledWait(request);
      if (reason) { invitedWait[actor] = { reason }; return false; }
      if (meals[actor] && meals[actor]?.request?.id !== request.id) return false;
      if (isSimsDuo(request.command) && !isMealCommand(request.command)) return !meals[actor] && invite(actor, request.command, request);
      if (isMealCommand(request.command)) {
        if (meals[actor]?.request?.id !== request.id) {
          if (request.command === 'mealTogether' && !duoScenes.hasPriority(actor, request)) return false;
          const meal = startSimsMeal(actor, household, request, request.command === 'mealTogether' ? requestedGuests(actor, request) : []);
          if (meal) {
            meals[actor] = meal;
            commands.phase(actor, request.id, 'running');
          }
        }
        return false;
      }
      if (request.command === 'smartObject') {
        if (!request.smartObject) throw new Error('SmartObject manquant');
        const actorAgent = actor === ID ? agent : partnerAgent;
        const actorDomestic = actor === ID ? domestic : partnerDomestic;
        const resolved = resolveSmartObjectCommand({
          actor,
          target: request.smartObject,
          hasShower: hasShower(),
          furnitureQueue,
          position: actorAgent.state,
          graph: getNavigationGraph(getAgentProfile(actor)),
          cupPlan: actorDomestic.cupPlan,
          sleepPlan: actorDomestic.sleepPlan,
          domesticRoute,
        });
        if (resolved.kind === 'wait') {
          invitedWait[actor] = { reason: resolved.reason };
          return clearKitchen(actor, setScenario);
        }
        if (resolved.kind === 'domestic') {
          if (actor === ID) domesticPlan = resolved.plan;
          else partnerSleepPlan = resolved.plan;
        }
        setScenario(resolved.route);
        direct[actor] = { request, completed: false, completeOnRouteEnd: true };
        commands.phase(actor, request.id, 'running');
        return true;
      }
      if (request.command === 'shower' && !hasShower()) {
        invitedWait[actor] = { reason: 'La cabine de douche doit être visible' };
        return false;
      }
      const route = isRestCommand(request.command) ? restRoute(actor, request.command === 'bedRest' ? 'beds' : 'westSofa') : chores(request.command, actor, true);
      if (!route.length) {
        invitedWait[actor] = { reason: request.command === 'westRest' ? 'Canapé Ouest occupé ou inaccessible'
          : 'Attend une place libre' };
        return clearKitchen(actor, setScenario);
      }
      setScenario(route);
      direct[actor] = { request, completed: false };
      commands.phase(actor, request.id, 'running');
      return true;
    };
    const parkForSave = (actor: SimsActor) => {
      if (!checkpoint.stabilizing) return false;
      const actorAgent = actor === ID ? agent : partnerAgent;
      finishDirect(actor);
      settleMeal(actor);
      furnitureQueue.cancel(actor);
      checkpoint.hold(actor, lives[actor], actorAgent, mornings[actor].snapshot(),
        actor === ID ? lastSleepDay : partnerSleepDay, meals[actor]);
      activity[actor] = { status: 'waiting', reason: 'Prêt pour la sauvegarde du foyer' };
      return true;
    };
    const partnerRound = () => moods.leisureOrder(PARTNER_ID,
      [...PARTNER_ROUND.slice(roundIndex), ...PARTNER_ROUND.slice(0, roundIndex)], CHAIR);
    const choosePartnerActivity = () => {
      if (checkpoint.reviewing) {
        setPartnerRoute([{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]);
        return;
      }
      clearanceFailed[PARTNER_ID] = clearingKitchen[PARTNER_ID] && partnerAgent.getStatus() === 'BLOCKED';
      clearingKitchen[PARTNER_ID] = false;
      if (!checkpoint.stabilizing && clearKitchen(PARTNER_ID, route => { partnerRoutine = route; setPartnerRoute(route); })) return;
      furnitureQueue.release(PARTNER_ID);
      delete invitedWait[PARTNER_ID];
      if (duos[PARTNER_ID].boundary(partnerAgent.getStatus() === 'FINISHED')) return;
      if (intermissions[PARTNER_ID].boundary(() => chores('toilet', PARTNER_ID, true), setPartnerRoute,
        duos[PARTNER_ID].boundary, () => setPartnerRoute([{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]))) return;
      if (mealWork[PARTNER_ID].boundary(partnerAgent.getStatus() === 'FINISHED', household.snapshot().dishes === 0,
        () => chores('dishes', PARTNER_ID, true), setPartnerRoute, !checkpoint.stabilizing, partnerAgent.state)) return;
      if (parkForSave(PARTNER_ID)) return;
      if (commandToilet(PARTNER_ID, setPartnerRoute)) return;
      if (!pending(PARTNER_ID) && !direct[PARTNER_ID] && !meals[PARTNER_ID]) {
        const day = simsDayPhase();
        if (day.nightDay !== null && partnerSleepDay !== day.nightDay && lives[PARTNER_ID].rest >= SIM_PROFILES[PARTNER_ID].restAt) {
          const bed = partnerDomestic.sleepPlan(PARTNER_ID, partnerAgent.state, getNavigationGraph(getAgentProfile(PARTNER_ID)));
          if (bed) {
            partnerSleepPlan = bed;
            partnerRoutine = domesticRoute(bed);
            setPartnerRoute(partnerRoutine);
            return;
          }
        }
      }
      if (takeCommand(PARTNER_ID, route => {
        partnerRoutine = route;
        setPartnerRoute(route);
      })) return;
      if (getMeal(PARTNER_ID, route => {
        partnerRoutine = route;
        setPartnerRoute(route);
      })) return;
      if (pending(PARTNER_ID)) {
        setPartnerRoute([{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]);
        return;
      }
      const phase = simsDayPhase();
      const sheltered = simsSeekShelter();
      if (!pending(PARTNER_ID)) {
        const refuge = simsShelterRoute(partnerAgent.state);
        if (refuge.length) { partnerRoutine = refuge; setPartnerRoute(refuge); return; }
      }
      if (!pending(PARTNER_ID) && elapsed >= socialRetryAt[PARTNER_ID] && lives[PARTNER_ID].company >= SIM_PROFILES[PARTNER_ID].socialAt && invite(PARTNER_ID, 'table')) return;
      if (!pending(PARTNER_ID) && lives[PARTNER_ID].rest >= SIM_PROFILES[PARTNER_ID].restAt) {
        const rest = restRoute(PARTNER_ID, sheltered ? 'indoors' : undefined, partnerAgent.state);
        if (rest.length) { partnerRoutine = rest; setPartnerRoute(rest); return; }
      }
      for (const activity of laraActivities()) {
        if (sheltered && simsOutdoorLeisure(activity)) continue;
        if (duoScenes.preparingMeal && hygieneResource(activity) === SIMS_KITCHEN_RESOURCE) continue;
        if (!kitchenChoreNeeded(household, activity) || activity === 'dishes' && mealService.handlesDishes()) continue;
        if (mornings[PARTNER_ID].applies(phase) && isMorningChore(activity, hasShower())) continue;
        const route = chores(activity, PARTNER_ID);
        if (!route.length) continue;
        partnerDue[activity] = elapsed + ACTIVITY_INTERVALS[activity];
        partnerRoutine = route;
        setPartnerRoute(route);
        return;
      }
      for (const destination of partnerRound()) {
        roundIndex = (PARTNER_ROUND.indexOf(destination) + 1) % PARTNER_ROUND.length;
        if (sheltered && destination === 'garden') continue;
        if (destination === CHAIR) {
          if (!canUseChair(PARTNER_ID)) continue;
          partnerRoutine = chairRoute();
        } else {
          try {
            getZoneDestination(destination, PARTNER_ID, partnerAgent.state);
          } catch (error) {
            if (error instanceof NavigationBlockedError) continue;
            if (error instanceof NavigationPending) return;
            throw error;
          }
          partnerRoutine = [{ type: 'MOVE_TO', targetZoneId: destination }];
        }
        setPartnerRoute(partnerRoutine);
        return;
      }
      const seat = restRoute(PARTNER_ID, 'indoors', partnerAgent.state);
      if (seat.length) {
        invitedWait[PARTNER_ID] = SIMS_WAIT_ON_SEAT;
        partnerRoutine = seat;
        setPartnerRoute(seat);
        return;
      }
      invitedWait[PARTNER_ID] = { reason: 'Aucune activité ni assise intérieure disponible' };
      partnerRetryAt = elapsed + PAUSE_SECONDS;
    };
    const partnerCanFinishRoute = () => partnerAgent.getStatus() === 'FINISHED' || partnerAgent.getStatus() === 'BLOCKED';
    const partnerAvailable = () => !partnerSleeping && !duoScenes.current && !meals[PARTNER_ID]?.playing && partnerAgent.hasResolvedSpawn
      && partnerAgent.getStatus() !== 'TRANSITIONING' && partnerAgent.state.animation !== SEATED
      && !(partnerUsingSofa && partnerAgent.getStatus() === 'INTERACTING') && !Object.values(SIMS4_HOUSEHOLD).some(clips => clips.some(clip => clip === partnerAgent.state.animation))
      && (partnerCanFinishRoute() || (!partnerUsingToilet && !partnerRoutine.some(step =>
        step.smartObjectId === 'bathtub-garden' || step.slotId === 'cook-oven'
        || step.smartObjectId === 'freezer' || step.smartObjectId === 'fridge')));

    const chooseActivity = () => {
      if (checkpoint.reviewing) {
        setRoute([{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]);
        return;
      }
      clearanceFailed[ID] = clearingKitchen[ID] && agent.getStatus() === 'BLOCKED';
      clearingKitchen[ID] = false;
      if (!checkpoint.stabilizing && clearKitchen(ID, setRoute)) return;
      furnitureQueue.release(ID);
      delete invitedWait[ID];
      if (duos[ID].boundary(agent.getStatus() === 'FINISHED')) return;
      if (intermissions[ID].boundary(() => chores('toilet', ID, true), route => setRoute(route, true),
        duos[ID].boundary, () => setRoute([{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]))) return;
      if (mealWork[ID].boundary(agent.getStatus() === 'FINISHED', household.snapshot().dishes === 0,
        () => chores('dishes', ID, true), setRoute, !checkpoint.stabilizing, agent.state)) return;
      if (parkForSave(ID)) return;
      if (commandToilet(ID, route => setRoute(route, route.some(step => step.smartObjectId === 'toilet')))) return;
      const phase = simsDayPhase();
      if (!pending(ID) && !direct[ID] && !meals[ID] && phase.nightDay !== null && lastSleepDay !== phase.nightDay
        && lives[ID].rest >= SIM_PROFILES[ID].restAt) {
        const bed = domestic.sleepPlan(ID, agent.state, getNavigationGraph(getAgentProfile(ID)));
        if (bed) {
          domesticPlan = bed;
          setRoute(domesticRoute(bed));
          return;
        }
      }
      if (takeCommand(ID, setRoute) || getMeal(ID, route => setRoute(route, route.some(step => step.smartObjectId === 'toilet')))) return;
      if (pending(ID)) {
        setRoute([{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]);
        return;
      }
      const sheltered = simsSeekShelter();
      if (!pending(ID)) {
        const refuge = simsShelterRoute(agent.state);
        if (refuge.length) { setRoute(refuge); return; }
      }
      if (!pending(ID) && elapsed >= socialRetryAt[ID] && lives[ID].company >= SIM_PROFILES[ID].socialAt && invite(ID, 'table')) return;
      if (!pending(ID) && lives[ID].rest >= SIM_PROFILES[ID].restAt) {
        const rest = restRoute(ID, sheltered ? 'indoors' : undefined, agent.state);
        if (rest.length) { setRoute(rest); return; }
      }
      const graph = getNavigationGraph(getAgentProfile(ID));
      const start = agent.state;
      const actions = simsaActivities();
      wantsCompany = false;
      for (const activity of actions) {
        if (sheltered && simsOutdoorLeisure(activity)) continue;
        if (!kitchenChoreNeeded(household, activity) || activity === 'dishes' && mealService.handlesDishes()) continue;
        if (mornings[ID].applies(phase) && isMorningChore(activity, hasShower())) continue;
        if (activity === 'cup' || activity === 'sleep') {
          if (activity === 'cup' && duoScenes.preparingMeal) continue;
          if (activity === 'sleep' && !canSleepDuringRound(phase.nightDay, lives[ID].rest, SIM_PROFILES[ID].restAt, lastSleepDay)) continue;
          const plan = activity === 'cup' ? domestic.cupPlan(ID, start, graph) : domestic.sleepPlan(ID, start, graph);
          if (!plan) continue;
          const route = plan.kind === 'cup' ? furnitureQueue.take(ID, SIMS_KITCHEN_RESOURCE, () => domesticRoute(plan), false) : domesticRoute(plan);
          if (!route.length) continue;
          domesticPlan = plan;
          setRoute(route);
        } else if (activity === 'chair') {
          if (!canUseChair(ID)) continue;
          setRoute(chairRoute());
        } else if (activity === 'social' || activity === 'garden') {
          if (activity === 'social' && !partnerAvailable()) continue;
          wantsCompany = activity === 'social';
          setRoute(wantsCompany ? GARDEN_MEETING.map(step => ({ ...step })) : [{ ...GARDEN }]);
        } else {
          if (duoScenes.preparingMeal && hygieneResource(activity) === SIMS_KITCHEN_RESOURCE) continue;
          const route = chores(activity, ID);
          if (!route.length) continue;
          setRoute(route, activity === 'toilet');
        }
        due[activity] = elapsed + ACTIVITY_INTERVALS[activity];
        return;
      }
      const seat = restRoute(ID, 'indoors', agent.state);
      if (seat.length) {
        invitedWait[ID] = SIMS_WAIT_ON_SEAT;
        setRoute(seat);
        return;
      }
      invitedWait[ID] ??= { reason: 'Aucune activité ni assise intérieure disponible' };
      setRoute([{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]);
    };

    const rested: Record<SimsActor, boolean> = { [ID]: false, [PARTNER_ID]: false };
    const observeRest = (actor: SimsActor, completed: boolean) => {
      if (completed && !rested[actor]) moods.set(actor, 'relaxed');
      rested[actor] = completed;
    };
    const wakeEarly = (actor: SimsActor) => checkpoint.stabilizing || commands.head(actor)?.phase === 'waiting' || duoScenes.hasIncomingRequest(actor);
    const updatePartner = (delta: number) => {
      if (checkpoint.isHeld(PARTNER_ID)) return;
      if (partnerSleeping) {
        const frame = partnerDomestic.update(delta, wakeEarly(PARTNER_ID));
        if (frame) {
          cameraState.positions[PARTNER_ID].anim = frame.animation;
          activity[PARTNER_ID] = { status: frame.status, reason: frame.reason };
          return;
        }
        partnerSleeping = false;
        partnerSleepDay = applySleepOutcome(partnerDomestic.takeSleepOutcome(), lives[PARTNER_ID], partnerSleepDay, () => moods.set(PARTNER_ID, 'relaxed'));
        partnerActive = partnerIdle.reset().play();
        partnerRoutine = homeRoute;
      }
      const status = partnerAgent.getStatus();
      if (!meeting && partnerAgent.hasResolvedSpawn && (status === 'FINISHED' || status === 'BLOCKED') && (checkpoint.stabilizing || elapsed >= partnerRetryAt)) {
        try { choosePartnerActivity(); }
        catch (error) {
          if (!(error instanceof NavigationPending)) throw error;
          activity[PARTNER_ID] = { status: 'waiting', reason: error.job.description };
          return;
        }
      }
      if (checkpoint.isHeld(PARTNER_ID)) return;
      const { x, z } = partnerAgent.state;
      const state = partnerAgent.update(delta);
      if (!partnerAgent.hasResolvedSpawn) { activity[PARTNER_ID] = simsActivity('loading', partnerAgent); return; }
      const travel = state.animation === PARTNER_WALK ? Math.hypot(state.x - x, state.z - z) : 0;
      const sceneFrame = duos[PARTNER_ID].frame(state.animation, partnerAgent.getStatus() === 'INTERACTING');
      const held = sceneFrame?.time === null;
      if (sceneFrame && !held) intermissions[PARTNER_ID].duringConversation();
      const frame = partnerHygiene.sample(held ? '' : sceneFrame?.animation ?? state.animation);
      const entry = state.animation === entryId;
      const exit = state.animation === exitId;
      const action = entry ? (partnerUsingToilet ? partnerToiletSit : partnerUsingSofa ? partnerLoungeSit : partnerSit)
        : exit ? (partnerUsingToilet ? partnerToiletRise : partnerUsingSofa ? partnerLoungeRise : partnerRise)
        : held || sceneFrame?.pose ? sceneFrame.seated ? partnerSeated : partnerIdle
          : frame?.action ?? partnerDuoActions.get(sceneFrame?.animation ?? state.animation) ?? (state.animation === SEATED ? partnerSeated : travel > 0 ? partnerWalk : partnerIdle);
      if (action !== partnerActive) {
        action.reset().play();
        partnerActive.crossFadeTo(action, BLEND_SECONDS, false);
        partnerActive = action;
        partnerActiveCycle = state.animationCycle ?? 0;
      } else if (partnerActiveCycle !== (state.animationCycle ?? 0)) {
        action.reset().play();
        partnerActiveCycle = state.animationCycle ?? 0;
      }
      partnerWalk.setEffectiveTimeScale(walkTimeScale(travel, delta, partnerSpeed));
      const syncTime = sceneFrame?.pose ? undefined : sceneFrame?.time;
      action.paused = syncTime != null || Boolean(state.animationPaused);
      if (sceneFrame && syncTime != null) action.time = sceneFrame.clipTime(action.getClip().duration);
      partnerMixer.update(delta);
      if (frame) partnerHygiene.updateAppliance(action);
      if (entry || exit || frame || sceneFrame) {
        const duration = action.getClip().duration;
        const finished = action.time >= duration && (!frame || frame.final);
        if (sceneFrame && !held && finished) sceneFrame.played();
        partnerAgent.reportAnimationPlayback(state.animation, duration > 0 ? Math.min(1, action.time / duration) : 1,
          sceneFrame?.complete ?? finished);
        if (!sceneFrame && (!frame || frame.final)) observePlayback(PARTNER_ID, action);
      }
      const sofaWeight = partnerUsingSofa ? loungeWeight(action, entry, exit, Boolean(frame)) : 0;
      const sitting = state.animation === SIMS_SEAT_IDLE && partnerAgent.getStatus() === 'INTERACTING';
      if (sitting && direct[PARTNER_ID] && isRestCommand(direct[PARTNER_ID].request.command)) direct[PARTNER_ID].completed = true;
      observeRest(PARTNER_ID, exit && (partnerUsingSofa || partnerAgent.currentInstruction?.animation === SIMS_SEAT_IDLE)
        && action.time >= action.getClip().duration);
      if (partnerUpright && exit && !isCarePose(duos[PARTNER_ID].scene?.kind)) lives[PARTNER_ID].rest = 0;
      partnerSeatedWeight = partnerUpright ? loungeWeight(action, entry, exit, sitting || Boolean(frame || sceneFrame?.seated)) : 0;
      const uplift = (partnerUpright?.rise ?? 0) * partnerSeatedWeight;
      partnerBody.position.set(state.x, state.y + uplift + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * SIMS4_LARA_SCALE), state.z);
      const tableTurn = partnerUsingTable ? loungeWeight(action, entry, exit, Boolean(frame || sceneFrame))
        * tableTurnDelta(state.rotY, duos[PARTNER_ID].seat ?? meals[PARTNER_ID]?.seat ?? preferredTableSeat(PARTNER_ID)) : 0;
      const yaw = state.rotY + sofaWeight * LOUNGE_YAW_OFFSET + tableTurn;
      partnerBody.rotation.set(0, yaw, 0);
      applySeatOffset(lara, state.seatOffset, yaw);
      partnerBody.visible = true;
      cameraState.positions[PARTNER_ID] = { x: state.x + (state.seatOffset?.x ?? 0), y: state.y, z: state.z + (state.seatOffset?.z ?? 0), yaw, anim: action.getClip().name };
      const partnerStatus = frame?.status ?? (entry ? 'sitting-down' : exit ? 'standing-up' : sceneFrame && !held ? careStatus(duos[PARTNER_ID].scene!.kind)
        : action === partnerSeated ? 'seated'
        : travel > 0 ? 'walking' : partnerAgent.getStatus() === 'BLOCKED' ? 'blocked'
          : 'waiting');
      activity[PARTNER_ID] = simsActivity(partnerStatus, partnerAgent, sceneFrame && (held || sceneFrame.waitingForDiners) && !sceneFrame.complete ? simsDuoWait(PARTNER_ID, duos[PARTNER_ID].scene)
        : partnerStatus === 'waiting' ? furnitureQueue.getWait(PARTNER_ID) ?? invitedWait[PARTNER_ID]
          : partnerStatus === 'seated' ? invitedWait[PARTNER_ID] : undefined);
      if (clearingKitchen[PARTNER_ID] && activity[PARTNER_ID].status === 'walking') activity[PARTNER_ID].reason = KITCHEN_CLEARANCE_REASON;
      if (activity[PARTNER_ID].status === 'walking' && partnerAgent.currentInstruction?.targetZoneId === 'living' && simsNeedsShelter(state)) {
        activity[PARTNER_ID].reason = SIMS_SHELTER_REASON;
      }
      if (state.animation === DOMESTIC_WAIT && partnerSleepPlan) {
        partnerBody.rotation.y = partnerSleepPlan.yaw;
        partnerAgent.setRotation(partnerSleepPlan.yaw);
        partnerDomestic.start(partnerSleepPlan);
        partnerSleepPlan = undefined;
        partnerSleeping = true;
      }
    };

    const knownCommands = { [ID]: commands.head(ID)?.id, [PARTNER_ID]: commands.head(PARTNER_ID)?.id };
    const advance = (delta: number) => {
      if (!cameraState.isSceneLaunched) return;
      elapsed += delta;
      for (const actor of [ID, PARTNER_ID] as const) {
        const request = commands.head(actor);
        const actorAgent = actor === ID ? agent : partnerAgent;
        const urgentApproach = request?.phase === 'running' && direct[actor] && lives[actor].toilet >= URGENT_TOILET_NEED;
        if ((request?.phase === 'cancelling' || urgentApproach) && !duos[actor].scene && actorAgent.getStatus() === 'MOVING') {
          if (urgentApproach) {
            delete direct[actor];
            commands.phase(actor, request.id, 'paused');
          }
          (actor === ID ? setRoute : setPartnerRoute)([{ type: 'WAIT', animation: IDLE, duration: 0 }]);
        }
        if (knownCommands[actor] !== request?.id || request?.phase === 'cancelling' || request?.phase === 'cancelled') {
          furnitureQueue.cancel(actor);
          delete invitedWait[actor];
        }
        knownCommands[actor] = request?.id;
      }
      const night = simsDayPhase().night;
      const recovery = sleepRestRecovery(delta);
      const sleepingActors = { [ID]: domestic.isSleeping(), [PARTNER_ID]: partnerSleeping };
      for (const actor of [ID, PARTNER_ID] as const) {
        if (!checkpoint.isHeld(actor)) tickNeeds(lives[actor], delta, night, sleepingActors[actor] ? recovery : undefined, actor);
      }
      const second = Math.floor(elapsed);
      if (second !== lastNeedsSecond) {
        lastNeedsSecond = second;
        checkpoint.record(ID, lives[ID], agent, mornings[ID].snapshot());
        checkpoint.record(PARTNER_ID, lives[PARTNER_ID], partnerAgent, mornings[PARTNER_ID].snapshot());
        onNeeds({ [ID]: { ...lives[ID] }, [PARTNER_ID]: { ...lives[PARTNER_ID] } });
      }
      if (hugTime !== null) {
        activity[ID] = activity[PARTNER_ID] = { status: 'hugging', reason: controls.current.paused ? 'Câlin en pause' : undefined };
        if (!controls.current.paused) hugTime = Math.min(hugTime + delta, hugDuration);
        sampleHug(hugTime);
        if (hugTime < hugDuration) return;
        hugTime = null;
        lives[ID].company = lives[PARTNER_ID].company = 0;
        duoScenes.recordHug(ID, PARTNER_ID);
        markers.visible = false;
        hugPose.resetPose();
        partnerHugPose.resetPose();
        partnerActive = partnerIdle.reset().play();
        setPartnerRoute(partnerRoutine);
        meeting = null;
        active = idle.reset().play();
      }

      updatePartner(delta);
      if (meeting && (partnerAgent.navigationAbandoned || checkpoint.stabilizing && partnerAgent.getStatus() === 'BLOCKED')) {
        meeting = null;
        setPartnerRoute(partnerRoutine);
      }
      if (meeting) {
        mixer.update(delta);
        const yaw = meeting.yaw;
        const partnerYaw = yaw + partnerTransform.yaw;
        agent.setRotation(computeRotYStep(agent.state.rotY, yaw, RENDEZVOUS_TURN_SPEED, delta));
        body.rotation.y = agent.state.rotY;
        cameraState.positions[ID].yaw = agent.state.rotY;
        const arrived = partnerAgent.getStatus() === 'FINISHED';
        if (arrived) {
          activity[PARTNER_ID] = { status: 'meeting', reason: 'Se place pour le câlin' };
          partnerAgent.setRotation(computeRotYStep(partnerAgent.state.rotY, partnerYaw, RENDEZVOUS_TURN_SPEED, delta));
          partnerBody.rotation.y = partnerAgent.state.rotY;
          cameraState.positions[PARTNER_ID].yaw = partnerAgent.state.rotY;
        }
        const facing = (actual: number, target: number) =>
          Math.cos(actual - target) >= Math.cos(RENDEZVOUS_FACING_TOLERANCE);
        if (arrived && facing(agent.state.rotY, yaw) && facing(partnerAgent.state.rotY, partnerYaw)) {
          hugTime = 0;
          agent.setRotation(yaw);
          partnerAgent.setRotation(partnerYaw);
          body.rotation.y = yaw;
          partnerBody.quaternion.setFromAxisAngle(up, yaw).multiply(partnerTransform.rotation);
          cameraState.positions[ID].yaw = yaw;
          cameraState.positions[ID].anim = hugClip.name;
          cameraState.positions[PARTNER_ID].yaw = partnerYaw;
          cameraState.positions[PARTNER_ID].anim = partnerHugClip.name;
          mixer.stopAllAction();
          partnerMixer.stopAllAction();
          sampleHug(0);
          activity[ID] = activity[PARTNER_ID] = { status: 'hugging' };
          onStatus(lastStatus = 'hugging');
        } else {
          const status = partnerAgent.getStatus() === 'BLOCKED' ? 'meeting-blocked' : 'meeting';
          activity[ID] = { status, reason: 'Attend Lara Sim au jardin' };
          if (lastStatus !== status) onStatus(lastStatus = status);
        }
        return;
      }
      if (playingDomestic) {
        const frame = domestic.update(delta, wakeEarly(ID));
        if (frame) {
          cameraState.positions[ID].anim = frame.animation;
          activity[ID] = { status: frame.status, reason: frame.reason };
          if (lastStatus !== frame.status) onStatus(lastStatus = frame.status);
          return;
        }
        lastSleepDay = applySleepOutcome(domestic.takeSleepOutcome(), lives[ID], lastSleepDay, () => moods.set(ID, 'relaxed'));
        playingDomestic = false;
        active = idle.reset().play();
        mixer.update(0);
      }
      if (checkpoint.isHeld(ID)) return;
      if (agent.getStatus() === 'FINISHED' || (agent.getStatus() === 'BLOCKED' && (checkpoint.stabilizing || agent.navigationAbandoned || mealWork[ID].active || clearingKitchen[ID] || duos[ID].scene || commands.head(ID)))) {
        domesticPlan = undefined;
        try {
          chooseActivity();
        } catch (error) {
          if (!(error instanceof NavigationPending)) throw error;
          activity[ID] = { status: 'waiting', reason: error.job.description };
          mixer.update(delta);
          return;
        }
      }
      const { x, z } = agent.state;
      if (checkpoint.isHeld(ID)) return;
      const state = agent.update(delta);
      if (!agent.hasResolvedSpawn) {
        activity[ID] = simsActivity('loading', agent);
        if (agent.getStatus() === 'BLOCKED' && lastStatus !== 'blocked') onStatus(lastStatus = 'blocked');
        return;
      }

      if (state.animation === GARDEN_IDLE && wantsCompany && !checkpoint.stabilizing && partnerAvailable()) {
        try {
          const profile = getAgentProfile(PARTNER_ID);
          const graph = getNavigationGraph(profile);
          const heading = [state.rotY, state.rotY + Math.PI / 2, state.rotY - Math.PI / 2, state.rotY + Math.PI]
            .map(yaw => {
              const offset = partnerTransform.offset.clone().applyAxisAngle(up, yaw);
              return { yaw, x: x + offset.x, y: state.y + offset.y, z: z + offset.z };
            })
            .find(point => segmentFree({ x, z }, point, graph.obstacles)
              && isAgentDestinationFree(PARTNER_ID, point) && graph.canReach(partnerAgent.state, point));
          if (heading) {
            meeting = heading;
            wantsCompany = false;
            setPartnerRoute([{ type: 'MOVE_TO', targetPos: [heading.x, heading.y, heading.z] }]);
          }
        } catch (error) {
          if (!(error instanceof NavigationPending)) throw error;
        }
      }
      const distance = state.animation === WALK ? Math.hypot(state.x - x, state.z - z) : 0;
      const sceneFrame = duos[ID].frame(state.animation, agent.getStatus() === 'INTERACTING');
      const held = sceneFrame?.time === null;
      if (sceneFrame && !held) intermissions[ID].duringConversation();
      const hygieneFrame = hygiene.sample(held ? '' : sceneFrame?.animation ?? state.animation);
      const isEntry = state.animation === entryId;
      const isExit = state.animation === exitId;
      const action = isEntry ? (usingToilet ? toiletSit : usingSofa ? loungeSit : sit) : isExit ? (usingToilet ? toiletRise : usingSofa ? loungeRise : rise)
        : held || sceneFrame?.pose ? sceneFrame.seated ? seated : idle
          : hygieneFrame?.action ?? duoActions.get(sceneFrame?.animation ?? state.animation) ?? (state.animation === SEATED ? seated : distance > 0 ? walk : idle);
      if (action !== active) {
        action.reset().play();
        active.crossFadeTo(action, BLEND_SECONDS, false);
        active = action;
        activeCycle = state.animationCycle ?? 0;
      } else if (activeCycle !== (state.animationCycle ?? 0)) {
        action.reset().play();
        activeCycle = state.animationCycle ?? 0;
      }
      walk.setEffectiveTimeScale(walkTimeScale(distance, delta, cycleSpeed));
      const syncTime = sceneFrame?.pose ? undefined : sceneFrame?.time;
      action.paused = syncTime != null || Boolean(state.animationPaused);
      if (sceneFrame && syncTime != null) action.time = sceneFrame.clipTime(action.getClip().duration);
      mixer.update(delta);
      if (hygieneFrame) hygiene.updateAppliance(action);
      if (isEntry || isExit || hygieneFrame || sceneFrame) {
        const duration = action.getClip().duration;
        const progress = duration > 0 ? Math.min(1, action.time / duration) : 1;
        const finished = progress === 1 && (!hygieneFrame || hygieneFrame.final);
        if (sceneFrame && !held && finished) sceneFrame.played();
        agent.reportAnimationPlayback(state.animation, progress, sceneFrame?.complete ?? finished);
        if (!sceneFrame && (!hygieneFrame || hygieneFrame.final)) observePlayback(ID, action);
      }
      const sofaWeight = usingSofa ? loungeWeight(action, isEntry, isExit, Boolean(hygieneFrame)) : 0;
      const sitting = state.animation === SIMS_SEAT_IDLE && agent.getStatus() === 'INTERACTING';
      if (sitting && direct[ID] && isRestCommand(direct[ID].request.command)) direct[ID].completed = true;
      observeRest(ID, isExit && (usingSofa || agent.currentInstruction?.animation === SIMS_SEAT_IDLE)
        && action.time >= action.getClip().duration);
      if (upright && isExit && !isCarePose(duos[ID].scene?.kind)) lives[ID].rest = 0;
      seatedWeight = upright ? loungeWeight(action, isEntry, isExit, sitting || Boolean(hygieneFrame || sceneFrame?.seated)) : 0;
      const uplift = (upright?.rise ?? 0) * seatedWeight;
      body.position.set(state.x, state.y + uplift + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * CENTIMETRES_PER_METRE), state.z);
      const tableTurn = usingTable ? loungeWeight(action, isEntry, isExit, Boolean(hygieneFrame || sceneFrame))
        * tableTurnDelta(state.rotY, duos[ID].seat ?? meals[ID]?.seat ?? preferredTableSeat(ID)) : 0;
      const yaw = state.rotY + sofaWeight * LOUNGE_YAW_OFFSET + tableTurn;
      body.rotation.y = yaw;
      applySeatOffset(scene, state.seatOffset, yaw);
      body.visible = true;
      cameraState.positions[ID] = { x: state.x + (state.seatOffset?.x ?? 0), y: state.y, z: state.z + (state.seatOffset?.z ?? 0), yaw, anim: action.getClip().name };
      if (state.animation === DOMESTIC_WAIT && domesticPlan) {
        const plan = domesticPlan;
        domesticPlan = undefined;
        body.rotation.y = plan.yaw;
        agent.setRotation(plan.yaw);
        domestic.start(plan);
        playingDomestic = true;
      }
      const status = meeting ? 'meeting' : agent.getStatus() === 'BLOCKED' ? 'blocked' : hygieneFrame?.status
        ?? (isEntry ? 'sitting-down' : isExit ? 'standing-up' : sceneFrame && !held ? careStatus(duos[ID].scene!.kind)
          : action === seated ? 'seated' : distance > 0 ? 'walking' : 'waiting');
      activity[ID] = simsActivity(status, agent, sceneFrame && (held || sceneFrame.waitingForDiners) && !sceneFrame.complete ? simsDuoWait(ID, duos[ID].scene)
        : state.animation === GARDEN_IDLE && wantsCompany ? { reason: 'Attend Lara Sim au jardin' }
          : status === 'waiting' ? furnitureQueue.getWait(ID) ?? invitedWait[ID] : status === 'seated' ? invitedWait[ID] : undefined);
      if (clearingKitchen[ID] && activity[ID].status === 'walking') activity[ID].reason = KITCHEN_CLEARANCE_REASON;
      if (activity[ID].status === 'walking' && agent.currentInstruction?.targetZoneId === 'living' && simsNeedsShelter(state)) activity[ID].reason = SIMS_SHELTER_REASON;
      const legacyStatus = sceneFrame && status === 'hugging' ? 'meeting' : status;
      if (legacyStatus !== lastStatus) onStatus(lastStatus = legacyStatus);
    };
    const getMealProps = (actor: SimsActor, action: AnimationAction): MealProps =>
      duoMealProps(duos[actor].scene, actor, action.getClip().name, (actor === ID ? agent : partnerAgent).currentInstruction) ?? (mealWork[actor].carriesPlate((actor === ID ? agent : partnerAgent).currentInstruction)
        ? { plate: 'hand', eaten: true } : mealProps(meals[actor], action));
    const showFurnitureContact = (point: Vector3 | null, target: Vector3) => {
      const group = furnitureMarkers.current;
      group.visible = true;
      group.children[0].visible = point !== null;
      if (point) group.children[0].position.copy(point);
      group.children[1].position.copy(target);
    };

    let previewSecond = -1;
    let simsaPreview: string | undefined;
    let laraPreview: string | undefined;
    tick.current = delta => {
      furnitureMarkers.current.visible = false;
      objectContacts.restore();
      partnerObjectContacts.restore();
      const extraFollowed = EXTRA_SIMS.some(actor => actor.id === cameraState.animalTarget);
      const frozen = furniture.current.paused && !extraFollowed;
      if (!frozen) {
        advance(delta);
        checkpoint.captureBlock(ID, agent);
        checkpoint.captureBlock(PARTNER_ID, partnerAgent);
      }
      if (previewSecond !== Math.floor(elapsed)) {
        previewSecond = Math.floor(elapsed);
        const phase = simsDayPhase();
        const shower = hasShower();
        const sheltered = simsSeekShelter();
        const available = (candidate: string) => !sheltered || !simsOutdoorLeisure(candidate);
        simsaPreview = mornings[ID].tasks(phase, shower).find(available) ?? simsaActivities().find(candidate =>
          available(candidate) && (!mornings[ID].applies(phase) || !isMorningChore(candidate, shower))
          && (candidate !== 'sleep' || canSleepDuringRound(phase.nightDay, lives[ID].rest, SIM_PROFILES[ID].restAt, lastSleepDay))
          && (candidate !== 'social' || partnerAvailable()) && (candidate !== 'chair' || canUseChair(ID)));
        const nextZone = partnerRound()[0];
        laraPreview = mornings[PARTNER_ID].tasks(phase, shower).find(available)
          ?? laraActivities().find(candidate => available(candidate) && (!mornings[PARTNER_ID].applies(phase) || !isMorningChore(candidate, shower)))
          ?? (nextZone === CHAIR ? 'chair' : available(nextZone) ? nextZone : 'living');
      }
      for (const id of [ID, PARTNER_ID] as const) {
        const next = nextSimsActivity(id, commands.head(id), meals[id], duoScenes.current,
          () => id === ID ? simsaPreview : laraPreview);
        const reason = frozen ? 'Pose figée' : mealWork[id].reason && !activity[id].navigation ? mealWork[id].reason
          : activity[id].reason ?? (meals[id]?.pausedForToilet ? MEAL_TOILET_REASON : undefined);
        onActivity(id, { ...activity[id], next, reason, navigation: !frozen && activity[id].navigation });
      }
      const debugActor = cameraState.animalTarget === PARTNER_ID ? PARTNER_ID : ID;
      const debug = furniture.current.show && !extraFollowed;
      if (active.getClip().name === cameraState.positions[ID]?.anim) objectContacts.apply(active, furniture.current,
        debug && debugActor === ID ? showFurnitureContact : undefined, seatedWeight);
      if (partnerActive.getClip().name === cameraState.positions[PARTNER_ID]?.anim) partnerObjectContacts.apply(partnerActive, furniture.current,
        debug && debugActor === PARTNER_ID ? showFurnitureContact : undefined, partnerSeatedWeight);
      simsaMealProps.current = getMealProps(ID, active);
      laraMealProps.current = getMealProps(PARTNER_ID, partnerActive);
      simsaCamera.update();
      laraCamera.update();
    };
    invalidate();

    return () => {
      tick.current = null;
      onActivity(ID, SIM_LOADING);
      onActivity(PARTNER_ID, SIM_LOADING);
      objectContacts.restore();
      partnerObjectContacts.restore();
      markers.visible = false;
      if (hugTime !== null) {
        hugPose.resetPose();
        partnerHugPose.resetPose();
      }
      body.visible = false;
      careListeners.forEach(unregister => unregister());
      duoListeners.forEach(unregister => unregister());
      for (const actor of [ID, PARTNER_ID] as const) {
        furnitureQueue.cancel(actor);
        furnitureQueue.release(actor);
        releaseSimsMeal(actor, meals[actor], household);
        resetToiletSchedule(actor);
      }
      domestic.stop(true);
      partnerDomestic.stop(true);
      disconnect();
      disconnectPartner();
      commands.resetActor(ID);
      commands.resetActor(PARTNER_ID);
      resetAgentDeployment(ID);
      resetAgentDeployment(PARTNER_ID);
      removeAgentProfile(ID);
      delete cameraState.positions[ID];
      removeAgentProfile(PARTNER_ID);
      delete cameraState.positions[PARTNER_ID];
      simsaCamera.dispose();
      laraCameraRef.current = null;
      laraCamera.dispose();
      detachCheckpoint.forEach(detach => detach());
      partnerBody.visible = false;
      partnerMixer.stopAllAction();
      partnerMixer.uncacheRoot(lara);
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
    };
  }, [scene, animations, lara, laraMorph, chairAssets, hygieneAssets, hugAssets, exerciseAssets, hugData, domesticAssets, domesticData, duoScenes, furnitureQueue, household, checkpoint, moods, mealService, commands, scheduledWait, world, invalidate, navigationEnabled, onStatus, onNeeds, onActivity]);

  useFrame(() => duoScenes.restoreCarePose(), -2);
  useFrame(() => { if (!checkpoint.restoring) duoScenes.applyCarePose(); }, -0.5);
  useFrame((_, delta) => {
    const elapsed = Math.min(delta, MAX_SIMS_FRAME_DELTA);
    if (checkpoint.restoring) { invalidate(); return; }
    if (cameraState.isSceneLaunched) duoScenes.tick(elapsed, controls.current.paused, checkpoint.stabilizing);
    tick.current?.(elapsed);
    if (tick.current) invalidate();
  }, -1);

  return <>
    {laraHairPath && <Suspense fallback={null}><Sims4SalonHair rig={lara} path={laraHairPath} onSkinChanged={refreshLaraSkin} /></Suspense>}
    <SimsaHygieneProps rig={scene} actorId={ID} meal={simsaMealProps} />
    <SimsaMealProps rig={scene} actorId={ID} world={world} state={simsaMealProps} />
    <SimsaHygieneProps rig={lara} actorId={PARTNER_ID} meal={laraMealProps} />
    <SimsaMealProps rig={lara} actorId={PARTNER_ID} world={world} state={laraMealProps} />
    <group ref={group} name="Simsa" visible={false} dispose={null}>
      <primitive object={scene} />
      <GroundPoint color="#0058a3" hipsBone={scene.getObjectByName('b__Pelvis__') ?? null} />
    </group>
    <group ref={partner} name="Lara Sim" visible={false} dispose={null}>
      <primitive object={lara} />
      <GroundPoint color="#0058a3" hipsBone={lara.getObjectByName('b__Pelvis__') ?? null} />
    </group>
    <group ref={furnitureMarkers} name="SimsFurnitureContactMarkers" visible={false}>
      <mesh renderOrder={1}><sphereGeometry args={[2]} /><meshBasicMaterial color="#22d3ee" depthTest={false} depthWrite={false} /></mesh>
      <mesh renderOrder={1}><octahedronGeometry args={[3]} /><meshBasicMaterial color="#fbbf24" depthTest={false} depthWrite={false} wireframe /></mesh>
    </group>
    <group ref={contacts} name="SimsHugContacts" visible={false}>
      {['Simsa gauche', 'Simsa droite', 'Lara Sim gauche', 'Lara Sim droite'].map(name => (
        <group key={name} name={name}>
          <mesh renderOrder={1}><sphereGeometry args={[2]} /><meshBasicMaterial color="#22d3ee" depthTest={false} depthWrite={false} /></mesh>
          <mesh renderOrder={1}><octahedronGeometry args={[3]} /><meshBasicMaterial color="#fbbf24" depthTest={false} depthWrite={false} wireframe /></mesh>
        </group>
      ))}
    </group>
  </>;
}
