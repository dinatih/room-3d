import { useLayoutEffect, useMemo, useRef } from 'react';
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
import { useGLTFClone } from '../useGLTFClone';
import { glbLocalBBox } from '../glbUtils';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { measureWalkCycleSpeed, walkTimeScale } from './walkCadence';
import { getSmartObject } from '../ai/smartObjectRegistry';
import { resolveAnimationId } from '../animations/animationResolver';
import { fitPostureTransition } from '../animations/postureTransition';
import { getNavigationGraph, NavigationBlockedError } from '../ai/navigation/service';
import { NavigationPending } from '../ai/navigation/navigationScope';
import { computeRotYStep, isAgentDestinationFree } from '../ai/agent/agentAvoidance';
import { segmentFree } from '../ai/navigation/geometry';
import { bindHugContacts, hugPartnerTransform, SIMS4_HUG_MANIFEST, type HugControls, type Sims4Hug } from '../../sims4-comparison/sims4Hug';
import { CuddleActorPose } from '../../sims4-comparison/sims4CuddlePose';
import { createDomesticPlayer, domesticRoute, DOMESTIC_MANIFEST, DOMESTIC_WAIT, type DomesticManifest, type DomesticPlan, type DomesticStatus } from './simsaDomestic';
import { OccupancyManager } from '../ai/occupancyManager';
import { createHygienePlayback, HYGIENE_CLIPS, hygieneRoute, type HygieneStatus, type HygieneActivity } from './simsaHygiene';
import { SIMS4_HOUSEHOLD, SIMS4_TOILET_TRANSITIONS } from '../../sims4-comparison/sims4HouseholdAnimations';
import { SimsaHygieneProps } from './SimsaHygieneProps';

import type { SimsActor, SimsCommandPhase, SimsCommandRequest, SimsCommands } from './simsaCommands';

import { bindObjectContacts } from './simsaObjectContacts';

import { activityNeed, createNeeds, mealCompletionClip, mealRoute, MEAL_STEPS, NEEDS, tableRoute, type Need, type Needs } from './simsaLife';
import { SIMS_TABLE, TABLE_SEATS } from '../simsDining';

import { SimsaMealProps, type MealProps } from './SimsaMealProps';

import { EXTRA_SIMS, SIM_PROFILES } from './simsProfiles';
import { simsDayPhase } from './simsDayPhase';

import { LOUNGE_SUPPORT_Y, LOUNGE_YAW_OFFSET, SOFA_CUSHION_TOP, loungeWeight, type FurnitureContacts } from './simsFurnitureContacts';
import { BATHTUB } from '../bathtubData';

const ID = 'simsa';
const PARTNER_ID = 'lara-sim';
const IDLE = 'idle_standing';
const WALK = 'walk_female';
const PARTNER_WALK = 'walk_default';
const CENTIMETRES_PER_METRE = 100;
const PAUSE_SECONDS = 2;
const BLEND_SECONDS = 0.15;
const MAX_FRAME_DELTA = 0.1;
const RENDEZVOUS_TURN_SPEED = 5;
const RENDEZVOUS_FACING_TOLERANCE = Math.PI / 90;
const PARTNER_HOME_ZONE = 'bathroom';
const CHAIR = 'chair-office';
const PARTNER_ROUND = ['living', CHAIR, 'garden', PARTNER_HOME_ZONE];
const SEATED = 'a2o_seated_posture_female_x';
const CHAIR_CLIPS = ['a2o_chairDining_getIn_seated_x', SEATED, 'a2o_chairDining_getOut_seated_x'];
const GARDEN_IDLE = 'simsa-garden-idle';
const START: AgentInstruction[] = [
  { type: 'MOVE_TO', targetZoneId: 'living' },
  { type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS },
];
const GARDEN: AgentInstruction[] = [
  { type: 'MOVE_TO', targetZoneId: 'garden' },
  { type: 'WAIT', animation: GARDEN_IDLE, duration: PAUSE_SECONDS },
];
const ACTIVITY_INTERVALS = {
  bath: 175, cleanSink: 125, cleanBasin: 135, cleanCounter: 145, oven: 155, freezer: 170, fridge: 165,
  cup: 45, mirror: 130, lounge: 60, teeth: 150, toilet: 100, shower: 180, dishes: 120, sleep: 90, chair: 25, social: 50, garden: 30,
};
const ACTIVITIES = Object.keys(ACTIVITY_INTERVALS) as (keyof typeof ACTIVITY_INTERVALS)[];

export type SimsaStatus = 'loading' | 'walking' | 'waiting' | 'blocked' | 'sitting-down' | 'seated' | 'standing-up'
  | 'meeting' | 'meeting-blocked' | 'hugging' | DomesticStatus | HygieneStatus;

function measureSimHeight(rig: Object3D, scale: number) {
  rig.scale.setScalar(1);
  const height = glbLocalBBox(rig, true).getSize(new Vector3()).y * scale;
  rig.scale.setScalar(scale);
  // Apply the world scale to the skin matrices before measuring the navigation profile.
  rig.updateMatrixWorld(true);
  return height;
}

function bindFollowView(id: string, rig: Object3D, body: Group, height: number) {
  const head = rig.getObjectByName('b__Head__');
  const chest = rig.getObjectByName('b__Spine2__');
  if (!head || !chest) throw new Error(`Repères de caméra auRig introuvables pour ${id}`);
  const chestPosition = new Vector3();
  const view = { eyes: new Vector3(), forward: new Vector3(), radius: height / 2 };
  return () => {
    if (!body.visible) return;
    head.getWorldPosition(view.eyes).lerp(chest.getWorldPosition(chestPosition), 0.5);
    view.forward.set(Math.sin(body.rotation.y), 0, Math.cos(body.rotation.y));
    cameraState.animalViews[id] = view;
  };
}

export function Simsa({ onStatus, hugRequest, hugControls, laraPath, commands, onCommandPhase, onNeeds, furnitureContacts }: {
  onStatus: (status: SimsaStatus) => void;
  hugRequest: number | null;
  hugControls: HugControls;
  commands: SimsCommands;
  furnitureContacts: FurnitureContacts;
  onNeeds: (values: Record<SimsActor, Needs>) => void;
  onCommandPhase: (actor: SimsActor, id: number, phase: SimsCommandPhase) => void;
  laraPath: string;
}) {
  const { scene } = useGLTFClone(SIMS4_REAL_SIM_GLB_PATH);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const { scene: lara } = useGLTFClone(laraPath);
  const chairAssets = useGLTF(CHAIR_CLIPS.map(getSims4CacheAurigUrl));
  const hygieneAssets = useGLTF(HYGIENE_CLIPS.map(getSims4CacheAurigUrl));
  const hugJson = useLoader(FileLoader, SIMS4_HUG_MANIFEST);
  const hugData = useMemo(() => JSON.parse(hugJson as string) as Sims4Hug, [hugJson]);
  const hugAssets = useGLTF([hugData.x.clip, hugData.y.clip].map(getSims4CacheAurigUrl));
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
  const pendingCommands = useRef(commands);
  pendingCommands.current = commands;
  const pendingRequest = useRef(hugRequest);
  pendingRequest.current = hugRequest;
  const controls = useRef(hugControls);
  controls.current = hugControls;
  const invalidate = useThree(state => state.invalidate);
  const world = useThree(state => state.scene);
  const navigationEnabled = useNavigationEnabled();
  const tick = useRef<((delta: number) => void) | null>(null);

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
    const objectContacts = bindObjectContacts(world, scene);
    const partnerObjectContacts = bindObjectContacts(world, lara);
    const updateFollow = bindFollowView(ID, scene, body, height);
    const updatePartnerFollow = bindFollowView(PARTNER_ID, lara, partnerBody, partnerHeight);
    const partnerTransform = hugPartnerTransform(hugData);
    const up = new Vector3(0, 1, 0);
    let hugTime: number | null = null;
    let meeting: { yaw: number; x: number; y: number; z: number; manual: boolean } | null = null;
    let servedRequest = pendingRequest.current;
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
    const [sitClip, seatedClip, riseClip] = chairAssets.map(asset => asset.animations[0]);
    const chair = getSmartObject(CHAIR)?.slots.find(slot => slot.slotId === 'sit');
    const root = scene.getObjectByName('b__ROOT_bind__');
    const standingTrack = idleClip.tracks.find(track => track.name === 'b__ROOT_bind__.position');
    const seatedTrack = seatedClip?.tracks.find(track => track.name === 'b__ROOT_bind__.position');
    if (!sitClip || !riseClip || !root || !standingTrack || !seatedTrack || !chair?.entryAnimation || !chair.exitAnimation || !chair.offset || !chair.approachOffset) {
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
    const travel = Math.hypot(chair.approachOffset[0] - chair.offset[0], chair.approachOffset[2] - chair.offset[2]);
    const toilet = getSmartObject('toilet')?.slots.find(slot => slot.slotId === 'use');
    const toiletSeated = hygiene.getClip(SIMS4_HOUSEHOLD.toilet[0]);
    const toiletTrack = toiletSeated.tracks.find(track => track.name === standingTrack.name);
    if (!toilet?.approachOffset || !toilet.offset || !toiletTrack ||
      resolveAnimationId(toilet.entryAnimation ?? '') !== entryId || resolveAnimationId(toilet.exitAnimation ?? '') !== exitId) {
      throw new Error('Données de posture du WC auRig incomplètes');
    }
    const toiletTravel = Math.hypot(toilet.approachOffset[0] - toilet.offset[0], toilet.approachOffset[2] - toilet.offset[2]);
    const toiletSit = fit(mixer, root, hygiene.getClip(SIMS4_TOILET_TRANSITIONS[0]), toiletSeated, standingTrack);
    const toiletRise = fit(mixer, root, hygiene.getClip(SIMS4_TOILET_TRANSITIONS[1]), idleClip, toiletTrack);
    const partnerToiletSit = fit(partnerMixer, partnerRoot, hygiene.getClip(SIMS4_TOILET_TRANSITIONS[0]), toiletSeated, standingTrack);
    const partnerToiletRise = fit(partnerMixer, partnerRoot, hygiene.getClip(SIMS4_TOILET_TRANSITIONS[1]), idleClip, toiletTrack);
    const sofa = getSmartObject('sofa-garden-east')?.slots.find(slot => slot.slotId === 'lounge');
    if (!sofa?.approachOffset || !sofa.offset) throw new Error('Repères du canapé Est introuvables');
    const sofaTravel = Math.hypot(sofa.approachOffset[0] - sofa.offset[0], sofa.approachOffset[2] - sofa.offset[2]);
    const loungePose = hygiene.getClip(SIMS4_HOUSEHOLD.lounge[0]);
    const loungeTrack = loungePose.tracks.find(track => track.name === standingTrack.name);
    if (!loungeTrack) throw new Error('Piste de posture du canapé Est introuvable');
    const loungeSitClip = hygiene.getClip('a2o_loungeChair_transStand2Relax_x');
    const loungeRiseClip = hygiene.getClip('a2o_loungeChair_transRelax2Stand_x');
    const loungeSit = fit(mixer, root, loungeSitClip, loungePose, standingTrack);
    const loungeRise = fit(mixer, root, loungeRiseClip, idleClip, loungeTrack);
    const partnerLoungeSit = fit(partnerMixer, partnerRoot, loungeSitClip, loungePose, standingTrack);
    const partnerLoungeRise = fit(partnerMixer, partnerRoot, loungeRiseClip, idleClip, loungeTrack);
    const tableTravel = TABLE_SEATS[0].approachOffset[0] - TABLE_SEATS[0].offset[0];
    let active: AnimationAction = idle;
    let lastStatus: SimsaStatus = 'loading';
    const spawn = getZoneDestination('living');
    const first = START.map(step => ({ ...step }));
    const agent = createAgentController(ID, first, false, () => ({
      x: body.visible ? body.position.x : spawn.x,
      y: cameraState.positions[ID]?.y ?? 0,
      z: body.visible ? body.position.z : spawn.z,
      rotY: body.rotation.y,
    }),
      undefined, 0, false, undefined, true, { animation: WALK, speed: cycleSpeed });
    let usingTable = false;
    let usingToilet = false;
    let usingSofa = false;
    const setRoute = (scenario: AgentInstruction[], toiletRoute = false) => {
      usingTable = scenario.some(step => step.smartObjectId === SIMS_TABLE);
      usingToilet = toiletRoute;
      usingSofa = scenario.some(step => step.smartObjectId === 'sofa-garden-east');
      const distance = toiletRoute ? toiletTravel : usingSofa ? sofaTravel : usingTable ? tableTravel : travel;
      agent.setPostureDistance(entryId, -distance);
      agent.setPostureDistance(exitId, distance);
      agent.configure({ scenario, loop: false, onComplete: undefined, landingAnim: '' });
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
    }), undefined, 0, false, undefined, true, { animation: PARTNER_WALK, speed: partnerSpeed });
    let partnerUsingTable = false;
    let partnerUsingToilet = false;
    let partnerUsingSofa = false;
    const setPartnerRoute = (scenario: AgentInstruction[]) => {
      partnerUsingTable = scenario.some(step => step.smartObjectId === SIMS_TABLE);
      partnerUsingToilet = scenario.some(step => step.smartObjectId === 'toilet');
      partnerUsingSofa = scenario.some(step => step.smartObjectId === 'sofa-garden-east');
      const distance = partnerUsingToilet ? toiletTravel : partnerUsingSofa ? sofaTravel : partnerUsingTable ? tableTravel : travel;
      partnerAgent.setPostureDistance(entryId, -distance);
      partnerAgent.setPostureDistance(exitId, distance);
      partnerAgent.configure({ scenario: scenario.map(step => ({ ...step })), loop: false, onComplete: undefined, landingAnim: '' });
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
    const partnerDue: Record<Exclude<HygieneActivity, 'prepare'>, number> = { bath: 0, cleanSink: 0, cleanBasin: 0, cleanCounter: 0, oven: 0, freezer: 0, fridge: 0, teeth: 0, toilet: 0, shower: 0, dishes: 0, mirror: 0, lounge: 0 };
    const lives = { [ID]: createNeeds(), [PARTNER_ID]: createNeeds() };
    let lastNeedsSecond = -1;
    type Meal = { step: number; playing: boolean; completed: boolean; shared?: boolean; request?: SimsCommandRequest; retryAt?: number };
    const meals: Partial<Record<SimsActor, Meal>> = {};
    const direct: Partial<Record<SimsActor, { request: SimsCommandRequest; completed: boolean }>> = {};
    const retryAt: Record<SimsActor, number> = { [ID]: 0, [PARTNER_ID]: 0 };
    let tableSession: { ready: boolean; ended: boolean; time: number; host?: SimsActor;
      completed: boolean; requests: Partial<Record<SimsActor, SimsCommandRequest>> } | null = null;
    const talkClip = SIMS4_HOUSEHOLD.tableTalk[0];
    const listenClip = SIMS4_HOUSEHOLD.tableListen[0];
    const tableDuration = Math.max(hygiene.getClip(talkClip).duration, hygiene.getClip(listenClip).duration);
    const eatClip = SIMS4_HOUSEHOLD.eat[0];
    const eatDuration = hygiene.getClip(eatClip).duration;
    const isTalking = (animation: string) => animation === talkClip || animation === listenClip;
    const waitsAtTable = (animation: string) => isTalking(animation) || Boolean(tableSession?.host && animation === eatClip);
    const tableAnimation = (actor: SimsActor, animation: string) => {
      if (!waitsAtTable(animation)) return animation;
      if (!tableSession?.ready || tableSession.ended) return SEATED;
      if (!tableSession.host || tableSession.time < eatDuration || tableSession.time >= eatDuration + tableDuration) return animation;
      return tableSession.host === actor ? talkClip : listenClip;
    };
    const compareActivities = (actor: SimsActor, a: string, b: string) => {
      const first = activityNeed(a), second = activityNeed(b);
      const score = (activity: string, need: Need | undefined) =>
        (need ? lives[actor][need] : 0) + (SIM_PROFILES[actor].leisure === activity ? 0.1 : 0);
      return score(b, second) - score(a, first);
    };
    const pending = (actor: SimsActor) => {
      const request = pendingCommands.current[actor];
      return request?.phase === 'waiting' && elapsed >= retryAt[actor] ? request : undefined;
    };
    const commandCancelled = (actor: SimsActor, request: SimsCommandRequest) => {
      const current = pendingCommands.current[actor];
      return !current || current.id !== request.id || current.phase === 'cancelling' || current.phase === 'cancelled';
    };
    const publishCommand = (actor: SimsActor, request: SimsCommandRequest, phase: SimsCommandPhase) => {
      if (pendingCommands.current[actor]?.id !== request.id) return;
      pendingCommands.current = { ...pendingCommands.current, [actor]: { ...request, phase } };
      onCommandPhase(actor, request.id, phase);
    };
    const finishDirect = (actor: SimsActor) => {
      const task = direct[actor];
      if (!task) return;
      const cancelled = commandCancelled(actor, task.request);
      publishCommand(actor, task.request, cancelled ? 'cancelled' : task.completed ? 'done' : 'waiting');
      if (!task.completed) retryAt[actor] = elapsed + PAUSE_SECONDS;
      delete direct[actor];
    };
    const getMeal = (actor: SimsActor, setScenario: (route: AgentInstruction[]) => void) => {
      const other = actor === ID ? PARTNER_ID : ID;
      const phase = simsDayPhase();
      if (!meals[actor] && !meals[other]?.shared && lives[actor].hunger >= (phase.mealtime ? 0.5 : 0.8)) {
        const shared = phase.mealtime && !meals[other]
          && lives[actor].company >= SIM_PROFILES[actor].socialAt && lives[other].hunger >= 0.5;
        meals[actor] = { step: 0, playing: false, completed: false, shared };
      }
      const meal = meals[actor];
      if (!meal) return false;
      if (meal.request && commandCancelled(actor, meal.request)) {
        publishCommand(actor, meal.request, 'cancelled');
        delete meals[actor];
        return false;
      }
      if (meal.playing && meal.completed) meal.step++;
      else if (meal.playing) meal.retryAt = elapsed + PAUSE_SECONDS;
      meal.playing = meal.completed = false;
      if (meal.step === MEAL_STEPS.length) {
        if (meal.shared && meals[other]?.step === MEAL_STEPS.indexOf('dishes')) return false;
        if (meal.request) publishCommand(actor, meal.request, 'done');
        delete meals[actor];
        return false;
      }
      if (elapsed < (meal.retryAt ?? 0)) return false;
      if (meal.shared && MEAL_STEPS[meal.step] === 'eat') return false;
      const route = meal.step === 0 && !tableRoute(actor, 'eat').length ? [] : mealRoute(MEAL_STEPS[meal.step], actor);
      if (!route.length) {
        if (meal.request) publishCommand(actor, meal.request, 'waiting');
        return false;
      }
      meal.playing = true;
      if (meal.request) publishCommand(actor, meal.request, 'running');
      setScenario(route);
      return true;
    };
    const hygieneEndings = [SIMS4_HOUSEHOLD.bath, SIMS4_HOUSEHOLD.teeth, SIMS4_HOUSEHOLD.shower]
      .map(clips => clips[clips.length - 1]);
    const hands = SIMS4_HOUSEHOLD.hands;
    const observePlayback = (actor: SimsActor, action: AnimationAction) => {
      if (action.time < action.getClip().duration) return;
      const clip = action.getClip().name;
      const task = direct[actor];
      if (task && (task.request.command === 'fridge' || task.request.command === 'dishes')
        && clip === mealCompletionClip(task.request.command)) task.completed = true;
      const meal = meals[actor];
      if (meal?.playing && clip === mealCompletionClip(MEAL_STEPS[meal.step])) {
        meal.completed = true;
        if (MEAL_STEPS[meal.step] === 'eat') lives[actor].hunger = 0;
      }
      if (hygieneEndings.some(name => name === clip)) lives[actor].hygiene = 0;
      if (clip === hands[hands.length - 1]) lives[actor].toilet = 0;
      if (clip === loungeRiseClip.name || clip === riseClip.name) lives[actor].rest = 0;
    };
    const takeCommand = (actor: SimsActor, setScenario: (route: AgentInstruction[]) => void) => {
      finishDirect(actor);
      const request = pending(actor);
      if (!request || request.command === 'table') return false;
      if (request.command === 'meal' || request.command === 'mealTogether') {
        if (meals[actor]?.request?.id !== request.id) {
          const other = actor === ID ? PARTNER_ID : ID;
          if (request.command === 'mealTogether' && meals[other]?.shared) return false;
          meals[actor] = { step: 0, playing: false, completed: false, shared: request.command === 'mealTogether', request };
        }
        return false;
      }
      const route = hygieneRoute(request.command, actor, false);
      if (!route.length) return false;
      setScenario(route);
      direct[actor] = { request, completed: false };
      publishCommand(actor, request, 'running');
      return true;
    };
    const choosePartnerActivity = () => {
      if (!pending(PARTNER_ID) && !direct[PARTNER_ID] && !meals[PARTNER_ID]) {
        const day = simsDayPhase();
        if (day.night && partnerSleepDay !== day.day && lives[PARTNER_ID].rest >= SIM_PROFILES[PARTNER_ID].restAt) {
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
      const activities = (Object.keys(partnerDue) as (keyof typeof partnerDue)[])
        .filter(activity => partnerDue[activity] <= elapsed).sort((a, b) => compareActivities(PARTNER_ID, a, b) || partnerDue[a] - partnerDue[b]);
      for (const activity of activities) {
        const route = hygieneRoute(activity, PARTNER_ID, Boolean(world.getObjectByName('shower-water')));
        if (!route.length) continue;
        partnerDue[activity] = elapsed + ACTIVITY_INTERVALS[activity];
        partnerRoutine = route;
        setPartnerRoute(route);
        partnerRetryAt = elapsed + PAUSE_SECONDS;
        return;
      }
      for (let choice = 0; choice < PARTNER_ROUND.length; choice++) {
        const destination = PARTNER_ROUND[roundIndex];
        roundIndex = (roundIndex + 1) % PARTNER_ROUND.length;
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
          partnerRoutine = [{ type: 'MOVE_TO', targetZoneId: destination },
            { type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }];
        }
        setPartnerRoute(partnerRoutine);
        partnerRetryAt = elapsed + PAUSE_SECONDS;
        return;
      }
      partnerRetryAt = elapsed + PAUSE_SECONDS;
    };
    const partnerCanFinishRoute = () => partnerAgent.getStatus() === 'FINISHED' || partnerAgent.getStatus() === 'BLOCKED';
    const partnerAvailable = () => !partnerSleeping && !tableSession && !meals[PARTNER_ID]?.playing && partnerAgent.hasResolvedSpawn
      && partnerAgent.getStatus() !== 'TRANSITIONING' && partnerAgent.state.animation !== SEATED
      && !(partnerUsingSofa && partnerAgent.getStatus() === 'INTERACTING') && !Object.values(SIMS4_HOUSEHOLD).some(clips => clips.some(clip => clip === partnerAgent.state.animation))
      && (partnerCanFinishRoute() || (!partnerUsingToilet && !partnerRoutine.some(step =>
        step.smartObjectId === 'bathtub-garden' || step.triggerEventKey === 'ninja'
        || step.triggerEventKey === 'freezer' || step.triggerEventKey === 'fridge')));

    const chooseActivity = () => {
      const manual = pendingRequest.current !== null && pendingRequest.current !== servedRequest;
      if (manual) finishDirect(ID);
      const phase = simsDayPhase();
      if (!manual && !pending(ID) && !direct[ID] && !meals[ID] && phase.night && lastSleepDay !== phase.day
        && lives[ID].rest >= SIM_PROFILES[ID].restAt) {
        const bed = domestic.sleepPlan(ID, agent.state, getNavigationGraph(getAgentProfile(ID)));
        if (bed) {
          domesticPlan = bed;
          setRoute(domesticRoute(bed));
          return;
        }
      }
      if (!manual && (takeCommand(ID, setRoute) || getMeal(ID, setRoute))) return;
      const graph = getNavigationGraph(getAgentProfile(ID));
      const start = agent.state;
      const actions = ACTIVITIES
        .filter(activity => due[activity] <= elapsed).sort((a, b) => compareActivities(ID, a, b) || due[a] - due[b]);
      wantsCompany = false;
      if (!manual) {
        for (const activity of actions) {
          if (activity === 'cup' || activity === 'sleep') {
            if (activity === 'sleep' && !phase.night && lives[ID].rest < 0.8) continue;
            const plan = activity === 'cup' ? domestic.cupPlan(ID, start, graph) : domestic.sleepPlan(ID, start, graph);
            if (!plan) continue;
            domesticPlan = plan;
            setRoute(domesticRoute(plan));
          } else if (activity === 'chair') {
            if (!canUseChair(ID)) continue;
            setRoute(chairRoute());
          } else if (activity === 'social' || activity === 'garden') {
            if (activity === 'social' && !partnerAvailable()) continue;
            wantsCompany = activity === 'social';
            setRoute(GARDEN.map(step => ({ ...step })));
          } else {
            const route = hygieneRoute(activity, ID, Boolean(world.getObjectByName('shower-water')));
            if (!route.length) continue;
            setRoute(route, activity === 'toilet');
          }
          due[activity] = elapsed + ACTIVITY_INTERVALS[activity];
          return;
        }
      }
      setRoute(manual ? GARDEN.map(step => ({ ...step })) : [{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]);
    };

    const updatePartner = (delta: number) => {
      if (partnerSleeping) {
        const frame = partnerDomestic.update(delta);
        if (frame) { cameraState.positions[PARTNER_ID].anim = frame.animation; return; }
        partnerSleeping = false;
        partnerSleepDay = simsDayPhase().day;
        lives[PARTNER_ID].rest = 0;
        partnerActive = partnerIdle.reset().play();
        partnerRoutine = homeRoute;
      }
      const status = partnerAgent.getStatus();
      if (!meeting && !tableSession && !waitingForTable() && partnerAgent.hasResolvedSpawn && (status === 'FINISHED' || status === 'BLOCKED') && elapsed >= partnerRetryAt) {
        try { choosePartnerActivity(); }
        catch (error) {
          if (!(error instanceof NavigationPending)) throw error;
          return;
        }
      }
      const { x, z } = partnerAgent.state;
      const state = partnerAgent.update(delta);
      if (!partnerAgent.hasResolvedSpawn) return;
      const travel = state.animation === PARTNER_WALK ? Math.hypot(state.x - x, state.z - z) : 0;
      const tablePose = waitsAtTable(state.animation);
      const frame = partnerHygiene.sample(tableAnimation(PARTNER_ID, state.animation));
      const entry = state.animation === entryId;
      const exit = state.animation === exitId;
      const action = entry ? (partnerUsingToilet ? partnerToiletSit : partnerUsingSofa ? partnerLoungeSit : partnerSit)
        : exit ? (partnerUsingToilet ? partnerToiletRise : partnerUsingSofa ? partnerLoungeRise : partnerRise)
        : frame?.action ?? (state.animation === SEATED || tablePose ? partnerSeated : travel > 0 ? partnerWalk : partnerIdle);
      if (action !== partnerActive) {
        action.reset().play();
        partnerActive.crossFadeTo(action, BLEND_SECONDS, false);
        partnerActive = action;
      }
      partnerWalk.setEffectiveTimeScale(walkTimeScale(travel, delta, partnerSpeed));
      action.paused = Boolean(state.animationPaused);
      partnerMixer.update(delta);
      if (entry || exit || frame || tablePose) {
        const duration = action.getClip().duration;
        partnerAgent.reportAnimationPlayback(state.animation, duration > 0 ? Math.min(1, action.time / duration) : 1,
          tablePose ? Boolean(tableSession?.ended) : action.time >= duration && (!frame || frame.final));
        if (!tablePose && (!frame || frame.final)) observePlayback(PARTNER_ID, action);
      }
      const sofaWeight = partnerUsingSofa ? loungeWeight(action, entry, exit, Boolean(frame)) : 0;
      partnerBody.position.set(state.x, state.y + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * SIMS4_LARA_SCALE), state.z);
      const tableTurn = partnerUsingTable ? loungeWeight(action, entry, exit, Boolean(frame) || tablePose) * -Math.PI / 2 : 0;
      const yaw = state.rotY + sofaWeight * LOUNGE_YAW_OFFSET + tableTurn;
      partnerBody.rotation.set(0, yaw, 0);
      partnerBody.visible = true;
      cameraState.positions[PARTNER_ID] = { x: state.x, y: state.y, z: state.z, yaw, anim: action.getClip().name };
      if (state.animation === DOMESTIC_WAIT && partnerSleepPlan) {
        partnerBody.rotation.y = partnerSleepPlan.yaw;
        partnerAgent.setRotation(partnerSleepPlan.yaw);
        partnerDomestic.start(partnerSleepPlan);
        partnerSleepPlan = undefined;
        partnerSleeping = true;
      }
    };

    const sharedHost = () => ([ID, PARTNER_ID] as const).find(actor => {
      const meal = meals[actor];
      return meal?.shared && elapsed >= (meal.retryAt ?? 0) && (!meal.request || !commandCancelled(actor, meal.request))
        && (MEAL_STEPS[meal.step] === 'eat' || (MEAL_STEPS[meal.step] === 'oven' && meal.completed));
    });
    const wantsTable = () => sharedHost() || pending(ID)?.command === 'table' || pending(PARTNER_ID)?.command === 'table'
      || (pendingRequest.current === null && lives[ID].company >= SIM_PROFILES[ID].socialAt && lives[PARTNER_ID].company >= SIM_PROFILES[PARTNER_ID].socialAt);
    const waitingForTable = () => wantsTable() && tableRoute(ID, 'tableTalk').length > 0 && tableRoute(PARTNER_ID, 'tableListen').length > 0;
    const finished = (controller: typeof agent) => controller.getStatus() === 'FINISHED' || controller.getStatus() === 'BLOCKED';
    const advanceTable = (delta: number) => {
      if (!tableSession) {
        if (!waitingForTable() || !agent.hasResolvedSpawn || !partnerAgent.hasResolvedSpawn || !finished(agent) || !finished(partnerAgent)) return;
        finishDirect(ID);
        finishDirect(PARTNER_ID);
        const host = sharedHost();
        const simsaSpeaks = Math.random() < 0.5;
        setRoute(tableRoute(ID, host ? 'eat' : simsaSpeaks ? 'tableTalk' : 'tableListen'));
        partnerRoutine = tableRoute(PARTNER_ID, host ? 'eat' : simsaSpeaks ? 'tableListen' : 'tableTalk');
        setPartnerRoute(partnerRoutine);
        tableSession = { ready: false, ended: false, time: 0, host, completed: false, requests: {} };
        if (host) {
          const meal = meals[host]!;
          meal.step = MEAL_STEPS.indexOf('eat');
          meal.playing = meal.completed = false;
          if (meal.request) publishCommand(host, meal.request, 'running');
        } else {
          for (const actor of [ID, PARTNER_ID] as const) {
            const request = pending(actor);
            if (request?.command !== 'table') continue;
            tableSession.requests[actor] = request;
            publishCommand(actor, request, 'running');
          }
        }
        return;
      }
      if (finished(agent) && finished(partnerAgent)) {
        const { host, completed, requests } = tableSession;
        for (const actor of [ID, PARTNER_ID] as const) {
          const request = requests[actor];
          if (request) {
            publishCommand(actor, request, commandCancelled(actor, request) ? 'cancelled' : completed ? 'done' : 'waiting');
            if (!completed) retryAt[actor] = elapsed + PAUSE_SECONDS;
          }
        }
        if (host && completed) {
          const step = MEAL_STEPS.indexOf('dishes');
          const guest = host === ID ? PARTNER_ID : ID;
          meals[host]!.step = step;
          // The guest returns their own serving to the sink.
          meals[guest] = { step, playing: false, completed: false };
        } else if (host) {
          const meal = meals[host]!;
          meal.retryAt = elapsed + PAUSE_SECONDS;
          if (meal.request && commandCancelled(host, meal.request)) {
            publishCommand(host, meal.request, 'cancelled');
            delete meals[host];
          }
        }
        tableSession = null;
        partnerRoutine = homeRoute;
        return;
      }
      const hostRequest = tableSession.host && meals[tableSession.host]?.request;
      if (hostRequest && commandCancelled(tableSession.host!, hostRequest)
        || ([ID, PARTNER_ID] as const).some(actor => {
          const request = tableSession?.requests[actor];
          return request && commandCancelled(actor, request);
        })) tableSession.ended = true;
      if (!tableSession.ready && !tableSession.ended) {
        tableSession.ready = agent.getStatus() === 'INTERACTING' && partnerAgent.getStatus() === 'INTERACTING'
          && waitsAtTable(agent.state.animation) && waitsAtTable(partnerAgent.state.animation);
        if (finished(agent) || finished(partnerAgent)) tableSession.ended = true;
      }
      if (tableSession.ready && !tableSession.ended) {
        tableSession.time += delta;
        const duration = tableDuration + (tableSession.host ? 2 * eatDuration : 0);
        if (tableSession.time >= duration) {
          tableSession.ended = tableSession.completed = true;
          lives[ID].company = lives[PARTNER_ID].company = 0;
          if (tableSession.host) lives[ID].hunger = lives[PARTNER_ID].hunger = 0;
        }
      }
    };

    const advance = (delta: number) => {
      if (!cameraState.isSceneLaunched) return;
      elapsed += delta;
      const night = simsDayPhase().night;
      for (const needs of Object.values(lives)) {
        for (const key of Object.keys(NEEDS) as Need[]) needs[key] = Math.min(1, needs[key] + delta * (night && key === 'rest' ? 2 : 1) / NEEDS[key].period);
      }
      const second = Math.floor(elapsed);
      if (second !== lastNeedsSecond) {
        lastNeedsSecond = second;
        onNeeds({ [ID]: { ...lives[ID] }, [PARTNER_ID]: { ...lives[PARTNER_ID] } });
      }
      if (hugTime !== null) {
        if (!controls.current.paused) hugTime = Math.min(hugTime + delta, hugDuration);
        sampleHug(hugTime);
        if (hugTime < hugDuration) return;
        hugTime = null;
        lives[ID].company = lives[PARTNER_ID].company = 0;
        markers.visible = false;
        hugPose.resetPose();
        partnerHugPose.resetPose();
        partnerActive = partnerIdle.reset().play();
        setPartnerRoute(partnerRoutine);
        meeting = null;
        active = idle.reset().play();
      }

      if (!meeting && !playingDomestic && !partnerSleeping) advanceTable(delta);
      updatePartner(delta);
      if (meeting?.manual && pendingRequest.current === null) {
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
          partnerAgent.setRotation(computeRotYStep(partnerAgent.state.rotY, partnerYaw, RENDEZVOUS_TURN_SPEED, delta));
          partnerBody.rotation.y = partnerAgent.state.rotY;
          cameraState.positions[PARTNER_ID].yaw = partnerAgent.state.rotY;
        }
        const facing = (actual: number, target: number) =>
          Math.cos(actual - target) >= Math.cos(RENDEZVOUS_FACING_TOLERANCE);
        if (arrived && facing(agent.state.rotY, yaw) && facing(partnerAgent.state.rotY, partnerYaw)) {
          if (meeting.manual) servedRequest = pendingRequest.current;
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
          onStatus(lastStatus = 'hugging');
        } else {
          const status = partnerAgent.getStatus() === 'BLOCKED' ? 'meeting-blocked' : 'meeting';
          if (lastStatus !== status) onStatus(lastStatus = status);
        }
        return;
      }
      if (playingDomestic) {
        const frame = domestic.update(delta);
        if (frame) {
          cameraState.positions[ID].anim = frame.animation;
          if (lastStatus !== frame.status) onStatus(lastStatus = frame.status);
          return;
        }
        if (lastStatus === 'waking-up') {
          lives[ID].rest = 0;
          lastSleepDay = simsDayPhase().day;
        }
        playingDomestic = false;
        active = idle.reset().play();
      }
      if (!tableSession && !waitingForTable() && (agent.getStatus() === 'FINISHED' || (agent.getStatus() === 'BLOCKED' && pendingCommands.current[ID]))) {
        domesticPlan = undefined;
        try {
          chooseActivity();
        } catch (error) {
          if (!(error instanceof NavigationPending)) throw error;
          mixer.update(delta);
          return;
        }
      }
      const { x, z } = agent.state;
      const state = agent.update(delta);
      if (!agent.hasResolvedSpawn) {
        if (agent.getStatus() === 'BLOCKED' && lastStatus !== 'blocked') onStatus(lastStatus = 'blocked');
        return;
      }

      const manual = pendingRequest.current !== null && pendingRequest.current !== servedRequest;
      if (state.animation === GARDEN_IDLE && (manual || wantsCompany) && partnerAvailable()) {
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
            meeting = { ...heading, manual };
            wantsCompany = false;
            setPartnerRoute([{ type: 'MOVE_TO', targetPos: [heading.x, heading.y, heading.z] }]);
          }
        } catch (error) {
          if (!(error instanceof NavigationPending)) throw error;
        }
      }
      const distance = state.animation === WALK ? Math.hypot(state.x - x, state.z - z) : 0;
      const tablePose = waitsAtTable(state.animation);
      const hygieneFrame = hygiene.sample(tableAnimation(ID, state.animation));
      const isEntry = state.animation === entryId;
      const isExit = state.animation === exitId;
      const action = isEntry ? (usingToilet ? toiletSit : usingSofa ? loungeSit : sit) : isExit ? (usingToilet ? toiletRise : usingSofa ? loungeRise : rise)
        : hygieneFrame?.action ?? (state.animation === SEATED || tablePose ? seated : distance > 0 ? walk : idle);
      if (action !== active) {
        action.reset().play();
        active.crossFadeTo(action, BLEND_SECONDS, false);
        active = action;
      }
      walk.setEffectiveTimeScale(walkTimeScale(distance, delta, cycleSpeed));
      action.paused = Boolean(state.animationPaused);
      mixer.update(delta);
      if (isEntry || isExit || hygieneFrame || tablePose) {
        const duration = action.getClip().duration;
        const progress = duration > 0 ? Math.min(1, action.time / duration) : 1;
        agent.reportAnimationPlayback(state.animation, progress, tablePose ? Boolean(tableSession?.ended) : progress === 1 && (!hygieneFrame || hygieneFrame.final));
        if (!tablePose && (!hygieneFrame || hygieneFrame.final)) observePlayback(ID, action);
      }
      const sofaWeight = usingSofa ? loungeWeight(action, isEntry, isExit, Boolean(hygieneFrame)) : 0;
      body.position.set(state.x, state.y + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * CENTIMETRES_PER_METRE), state.z);
      const tableTurn = usingTable ? loungeWeight(action, isEntry, isExit, Boolean(hygieneFrame) || tablePose) * Math.PI / 2 : 0;
      const yaw = state.rotY + sofaWeight * LOUNGE_YAW_OFFSET + tableTurn;
      body.rotation.y = yaw;
      body.visible = true;
      cameraState.positions[ID] = { x: state.x, y: state.y, z: state.z, yaw, anim: action.getClip().name };
      if (state.animation === DOMESTIC_WAIT && domesticPlan) {
        const plan = domesticPlan;
        domesticPlan = undefined;
        body.rotation.y = plan.yaw;
        agent.setRotation(plan.yaw);
        domestic.start(plan);
        playingDomestic = true;
      }
      const status = meeting ? 'meeting' : agent.getStatus() === 'BLOCKED' ? 'blocked' : hygieneFrame?.status
        ?? (isEntry ? 'sitting-down' : action === seated ? 'seated' : isExit ? 'standing-up' : distance > 0 ? 'walking' : 'waiting');
      if (status !== lastStatus) onStatus(lastStatus = status);
    };
    const getMealProps = (actor: SimsActor, action: AnimationAction): MealProps => {
      const meal = meals[actor];
      const clip = action.getClip().name;
      if (tableSession?.host) {
        if (tableSession.ready) return { plate: 'table', eaten: tableSession.completed };
        if (actor === tableSession.host) return { plate: 'hand' };
        return {};
      }
      if (!meal) return {};
      const stage = MEAL_STEPS[meal.step];
      if (stage === 'fridge') {
        if (clip === SIMS4_HOUSEHOLD.fridge[0]) return { ingredient: action.time >= 0.6 ? 'hand' : 'fridge' };
        if (clip === SIMS4_HOUSEHOLD.fridgeClose[0] || meal.completed) return { ingredient: 'hand' };
      }
      if (stage === 'prepare') return { ingredient: clip === SIMS4_HOUSEHOLD.prepare[0] ? 'board' : 'hand' };
      if (stage === 'oven') {
        if (meal.completed) return { plate: 'oven' };
        return { ingredient: clip === SIMS4_HOUSEHOLD.cookMeal[0] || clip === SIMS4_HOUSEHOLD.ovenClose[0] ? 'oven' : 'hand' };
      }
      if (stage === 'eat') return { plate: clip === eatClip ? 'table' : 'hand', eaten: meal.completed };
      if (stage === 'dishes' && !meal.completed) return { plate: meal.playing ? 'hand' : 'table', eaten: true };
      return {};
    };
    const applied = { [ID]: new Vector3(), [PARTNER_ID]: new Vector3() };
    const contactPoint = new Vector3();
    const contactTarget = new Vector3();
    const showFurnitureContact = (point: Vector3, target: Vector3) => {
      const group = furnitureMarkers.current;
      group.visible = true;
      group.children[0].position.copy(point);
      group.children[1].position.copy(target);
    };
    const applyFurnitureOffset = (id: SimsActor, body: Group, rig: Group, action: AnimationAction, onSofa: boolean,
      debug: boolean) => {
      if (!body.visible) return;
      const clip = action.getClip().name;
      const onBath = SIMS4_HOUSEHOLD.bath.some(name => name === clip);
      const inLounge = onSofa && clip.includes('loungeChair_');
      if (!inLounge && !onBath) return;
      const type = inLounge ? 'sofa' : 'bath';
      let weight = 1;
      if (clip === 'a2o_loungeChair_transStand2Relax_x' || clip === SIMS4_HOUSEHOLD.bath[0]) weight = action.time / action.getClip().duration;
      if (clip === 'a2o_loungeChair_transRelax2Stand_x' || clip === SIMS4_HOUSEHOLD.bath[SIMS4_HOUSEHOLD.bath.length - 1]) weight = 1 - action.time / action.getClip().duration;
      applied[id].fromArray(furniture.current.offsets[type]).multiplyScalar(Math.min(1, Math.max(0, weight)));
      body.position.add(applied[id]);
      if (!debug || furniture.current.target !== type) return;
      const bone = rig.getObjectByName(inLounge ? 'b__Spine2__' : 'b__L_Foot__')!;
      if (inLounge) contactTarget.set(270, SOFA_CUSHION_TOP + 20, -58);
      else contactTarget.set(...BATHTUB.position).add(new Vector3(0, 27, BATHTUB.length / 2 - BATHTUB.wallThickness).applyAxisAngle(up, BATHTUB.rotation[1]));
      showFurnitureContact(bone.getWorldPosition(contactPoint), contactTarget);
    };

    tick.current = delta => {
      body.position.sub(applied[ID]);
      partnerBody.position.sub(applied[PARTNER_ID]);
      applied[ID].set(0, 0, 0);
      applied[PARTNER_ID].set(0, 0, 0);
      furnitureMarkers.current.visible = false;
      objectContacts.restore();
      partnerObjectContacts.restore();
      const extraFollowed = EXTRA_SIMS.some(actor => actor.id === cameraState.animalTarget);
      if (!furniture.current.paused || extraFollowed) advance(delta);
      const debugActor = cameraState.animalTarget === PARTNER_ID ? PARTNER_ID : ID;
      const debug = furniture.current.show && !extraFollowed;
      if (cameraState.positions[ID]?.anim === active.getClip().name) applyFurnitureOffset(ID, body, scene, active, usingSofa, debug && debugActor === ID);
      if (cameraState.positions[PARTNER_ID]?.anim === partnerActive.getClip().name) applyFurnitureOffset(PARTNER_ID, partnerBody, lara, partnerActive, partnerUsingSofa, debug && debugActor === PARTNER_ID);
      simsaMealProps.current = getMealProps(ID, active);
      laraMealProps.current = getMealProps(PARTNER_ID, partnerActive);
      if (active.getClip().name === cameraState.positions[ID]?.anim) objectContacts.apply(active, furniture.current.offsets.counter,
        debug && debugActor === ID && furniture.current.target === 'counter' ? showFurnitureContact : undefined);
      if (partnerActive.getClip().name === cameraState.positions[PARTNER_ID]?.anim) partnerObjectContacts.apply(partnerActive, furniture.current.offsets.counter,
        debug && debugActor === PARTNER_ID && furniture.current.target === 'counter' ? showFurnitureContact : undefined);
      updateFollow();
      updatePartnerFollow();
    };
    invalidate();

    return () => {
      tick.current = null;
      objectContacts.restore();
      partnerObjectContacts.restore();
      markers.visible = false;
      if (hugTime !== null) {
        hugPose.resetPose();
        partnerHugPose.resetPose();
      }
      body.visible = false;
      domestic.stop(true);
      partnerDomestic.stop(true);
      disconnect();
      disconnectPartner();
      resetAgentDeployment(ID);
      resetAgentDeployment(PARTNER_ID);
      removeAgentProfile(ID);
      delete cameraState.positions[ID];
      removeAgentProfile(PARTNER_ID);
      delete cameraState.positions[PARTNER_ID];
      delete cameraState.animalViews[ID];
      delete cameraState.animalViews[PARTNER_ID];
      partnerBody.visible = false;
      partnerMixer.stopAllAction();
      partnerMixer.uncacheRoot(lara);
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
    };
  }, [scene, animations, lara, chairAssets, hygieneAssets, hugAssets, hugData, domesticAssets, domesticData, world, invalidate, navigationEnabled, onStatus, onCommandPhase, onNeeds]);

  useFrame((_, delta) => {
    tick.current?.(Math.min(delta, MAX_FRAME_DELTA));
    if (tick.current) invalidate();
  }, -1);

  return <>
    <SimsaHygieneProps rig={scene} actorId={ID} meal={simsaMealProps} />
    <SimsaMealProps rig={scene} side={1} world={world} state={simsaMealProps} />
    <SimsaHygieneProps rig={lara} actorId={PARTNER_ID} meal={laraMealProps} />
    <SimsaMealProps rig={lara} side={-1} world={world} state={laraMealProps} />
    <group ref={group} name="Simsa" visible={false} dispose={null}><primitive object={scene} /></group>
    <group ref={partner} name="Lara Sim" visible={false} dispose={null}>
      <primitive object={lara} />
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
