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

import type { SimsActor, SimsCommand, SimsCommands } from './simsaCommands';

import { bindObjectContacts } from './simsaObjectContacts';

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

// Navigation enters from the front. The lounge pose turns so the head rests toward
// the raised armrest at the +Z end of the east sofa.
const LOUNGE_YAW_OFFSET = -Math.PI / 2;

// Upholstery top in cm. The calibrated auRig posture rests at 0.332 m
// above the floor on the source rig, before either avatar is scaled.
const SOFA_CUSHION_TOP = 48.4;
const LOUNGE_SUPPORT_Y = 0.332;

function loungeWeight(action: AnimationAction, entry: boolean, exit: boolean, seated: boolean) {
  if (seated) return 1;
  if (!entry && !exit) return 0;
  const progress = Math.min(1, action.time / action.getClip().duration);
  return entry ? progress : 1 - progress;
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

export function Simsa({ onStatus, hugRequest, hugControls, laraPath, commands, onCommandStarted }: {
  onStatus: (status: SimsaStatus) => void;
  hugRequest: number | null;
  hugControls: HugControls;
  commands: SimsCommands;
  onCommandStarted: (actor: SimsActor, command: SimsCommand) => void;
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
    let usingToilet = false;
    let usingSofa = false;
    const setRoute = (scenario: AgentInstruction[], toiletRoute = false) => {
      usingToilet = toiletRoute;
      usingSofa = scenario.some(step => step.smartObjectId === 'sofa-garden-east');
      const distance = toiletRoute ? toiletTravel : usingSofa ? sofaTravel : travel;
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
    let partnerUsingToilet = false;
    let partnerUsingSofa = false;
    const setPartnerRoute = (scenario: AgentInstruction[]) => {
      partnerUsingToilet = scenario.some(step => step.smartObjectId === 'toilet');
      partnerUsingSofa = scenario.some(step => step.smartObjectId === 'sofa-garden-east');
      const distance = partnerUsingToilet ? toiletTravel : partnerUsingSofa ? sofaTravel : travel;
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
    let wantsCompany = false;
    let roundIndex = 0;
    let partnerRetryAt = 0;
    let partnerRoutine = homeRoute;

    const canUseChair = (id: string) => [...furnitureObstacles.values()].some(obstacle => obstacle.owner === CHAIR)
      && OccupancyManager.canUseObject(CHAIR, id) && !OccupancyManager.isSlotOccupied(CHAIR, 'sit', id);
    const chairRoute = (): AgentInstruction[] => [{ type: 'USE_OBJECT', smartObjectId: CHAIR, slotId: 'sit', animation: SEATED,
      duration: 5, skipWhenUnavailable: true }];
    const partnerDue: Record<HygieneActivity, number> = { bath: 0, cleanSink: 0, cleanBasin: 0, cleanCounter: 0, oven: 0, freezer: 0, fridge: 0, teeth: 0, toilet: 0, shower: 0, dishes: 0, mirror: 0, lounge: 0 };
    const takeCommand = (actor: SimsActor, setScenario: (route: AgentInstruction[]) => void) => {
      const command = pendingCommands.current[actor];
      if (!command) return false;
      const route = hygieneRoute(command, actor, false);
      if (route.length) {
        setScenario(route);
        pendingCommands.current = { ...pendingCommands.current, [actor]: undefined };
        onCommandStarted(actor, command);
      } else {
        setScenario([{ type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS }]);
      }
      return true;
    };
    const choosePartnerActivity = () => {
      if (takeCommand(PARTNER_ID, route => {
        partnerRoutine = route;
        setPartnerRoute(route);
      })) return;
      const activities = (Object.keys(partnerDue) as HygieneActivity[])
        .filter(activity => partnerDue[activity] <= elapsed).sort((a, b) => partnerDue[a] - partnerDue[b]);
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
    const partnerAvailable = () => partnerAgent.hasResolvedSpawn
      && partnerAgent.getStatus() !== 'TRANSITIONING' && partnerAgent.state.animation !== SEATED
      && !(partnerUsingSofa && partnerAgent.getStatus() === 'INTERACTING') && !Object.values(SIMS4_HOUSEHOLD).some(clips => clips.some(clip => clip === partnerAgent.state.animation))
      && (partnerCanFinishRoute() || (!partnerUsingToilet && !partnerRoutine.some(step =>
        step.smartObjectId === 'bathtub-garden' || step.triggerEventKey === 'ninja'
        || step.triggerEventKey === 'freezer' || step.triggerEventKey === 'fridge')));

    const chooseActivity = () => {
      const manual = pendingRequest.current !== null && pendingRequest.current !== servedRequest;
      if (!manual && takeCommand(ID, setRoute)) return;
      const graph = getNavigationGraph(getAgentProfile(ID));
      const start = agent.state;
      const actions = ACTIVITIES
        .filter(activity => due[activity] <= elapsed).sort((a, b) => due[a] - due[b]);
      wantsCompany = false;
      if (!manual) {
        for (const activity of actions) {
          if (activity === 'cup' || activity === 'sleep') {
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
      const status = partnerAgent.getStatus();
      if (!meeting && partnerAgent.hasResolvedSpawn && (status === 'FINISHED' || status === 'BLOCKED') && elapsed >= partnerRetryAt) {
        choosePartnerActivity();
      }
      const { x, z } = partnerAgent.state;
      const state = partnerAgent.update(delta);
      if (!partnerAgent.hasResolvedSpawn) return;
      const travel = state.animation === PARTNER_WALK ? Math.hypot(state.x - x, state.z - z) : 0;
      const frame = partnerHygiene.sample(state.animation);
      const entry = state.animation === entryId;
      const exit = state.animation === exitId;
      const action = entry ? (partnerUsingToilet ? partnerToiletSit : partnerUsingSofa ? partnerLoungeSit : partnerSit)
        : exit ? (partnerUsingToilet ? partnerToiletRise : partnerUsingSofa ? partnerLoungeRise : partnerRise)
        : frame?.action ?? (state.animation === SEATED ? partnerSeated : travel > 0 ? partnerWalk : partnerIdle);
      if (action !== partnerActive) {
        action.reset().play();
        partnerActive.crossFadeTo(action, BLEND_SECONDS, false);
        partnerActive = action;
      }
      partnerWalk.setEffectiveTimeScale(walkTimeScale(travel, delta, partnerSpeed));
      action.paused = Boolean(state.animationPaused);
      partnerMixer.update(delta);
      if (entry || exit || frame) {
        const duration = action.getClip().duration;
        partnerAgent.reportAnimationPlayback(state.animation, duration > 0 ? Math.min(1, action.time / duration) : 1,
          action.time >= duration && (!frame || frame.final));
      }
      const sofaWeight = partnerUsingSofa ? loungeWeight(action, entry, exit, Boolean(frame)) : 0;
      partnerBody.position.set(state.x, state.y + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * SIMS4_LARA_SCALE), state.z);
      const yaw = state.rotY + sofaWeight * LOUNGE_YAW_OFFSET;
      partnerBody.rotation.set(0, yaw, 0);
      partnerBody.visible = true;
      cameraState.positions[PARTNER_ID] = { x: state.x, y: state.y, z: state.z, yaw, anim: action.getClip().name };
    };

    const advance = (delta: number) => {
      if (!cameraState.isSceneLaunched) return;
      elapsed += delta;
      if (hugTime !== null) {
        if (!controls.current.paused) hugTime = Math.min(hugTime + delta, hugDuration);
        sampleHug(hugTime);
        if (hugTime < hugDuration) return;
        hugTime = null;
        markers.visible = false;
        hugPose.resetPose();
        partnerHugPose.resetPose();
        partnerActive = partnerIdle.reset().play();
        setPartnerRoute(partnerRoutine);
        meeting = null;
        active = idle.reset().play();
      }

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
        playingDomestic = false;
        active = idle.reset().play();
      }
      if (agent.getStatus() === 'FINISHED' || (agent.getStatus() === 'BLOCKED' && pendingCommands.current[ID])) {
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
      const hygieneFrame = hygiene.sample(state.animation);
      const isEntry = state.animation === entryId;
      const isExit = state.animation === exitId;
      const action = isEntry ? (usingToilet ? toiletSit : usingSofa ? loungeSit : sit) : isExit ? (usingToilet ? toiletRise : usingSofa ? loungeRise : rise)
        : hygieneFrame?.action ?? (state.animation === SEATED ? seated : distance > 0 ? walk : idle);
      if (action !== active) {
        action.reset().play();
        active.crossFadeTo(action, BLEND_SECONDS, false);
        active = action;
      }
      walk.setEffectiveTimeScale(walkTimeScale(distance, delta, cycleSpeed));
      action.paused = Boolean(state.animationPaused);
      mixer.update(delta);
      if (isEntry || isExit || hygieneFrame) {
        const duration = action.getClip().duration;
        const progress = duration > 0 ? Math.min(1, action.time / duration) : 1;
        agent.reportAnimationPlayback(state.animation, progress, progress === 1 && (!hygieneFrame || hygieneFrame.final));
      }
      const sofaWeight = usingSofa ? loungeWeight(action, isEntry, isExit, Boolean(hygieneFrame)) : 0;
      body.position.set(state.x, state.y + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * CENTIMETRES_PER_METRE), state.z);
      const yaw = state.rotY + sofaWeight * LOUNGE_YAW_OFFSET;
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
    tick.current = delta => {
      objectContacts.restore();
      partnerObjectContacts.restore();
      advance(delta);
      if (active.getClip().name === cameraState.positions[ID]?.anim) objectContacts.apply(active);
      if (partnerActive.getClip().name === cameraState.positions[PARTNER_ID]?.anim) partnerObjectContacts.apply(partnerActive);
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
  }, [scene, animations, lara, chairAssets, hygieneAssets, hugAssets, hugData, domesticAssets, domesticData, world, invalidate, navigationEnabled, onStatus, onCommandStarted]);

  useFrame((_, delta) => {
    tick.current?.(Math.min(delta, MAX_FRAME_DELTA));
    if (tick.current) invalidate();
  }, -1);

  return <>
    <SimsaHygieneProps rig={scene} actorId={ID} />
    <SimsaHygieneProps rig={lara} actorId={PARTNER_ID} />
    <group ref={group} name="Simsa" visible={false} dispose={null}><primitive object={scene} /></group>
    <group ref={partner} name="Lara Sim" visible={false} dispose={null}>
      <primitive object={lara} />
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
