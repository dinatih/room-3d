import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, FileLoader, LoopOnce, Vector3, type Group } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { bindStudioSkinToAurig } from '../../sims4-comparison/bindStudioSkinToAurig';
import { getSims4CacheAurigUrl, SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { CHARACTERS } from '../characterConfig';
import { cameraState } from '../cameraState';
import { useGLTFClone } from '../useGLTFClone';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { createAgentController, resetAgentDeployment } from '../ai/agentController';
import type { AgentInstruction } from '../ai/aiTypes';
import { useNavigationEnabled } from '../ai/navigation/NavigationContext';
import { getZoneDestination } from '../ai/navigation/destinations';
import { removeAgentProfile, setAgentProfile, getAgentProfile } from '../ai/navigation/obstacles';
import { measureHumanProfile } from '../ai/navigation/profiles';
import { getNavigationGraph, NavigationBlockedError } from '../ai/navigation/service';
import { NavigationPending } from '../ai/navigation/navigationScope';
import { measureWalkCycleSpeed, walkTimeScale } from './walkCadence';
import { createHygienePlayback, HYGIENE_CLIPS, hygieneRoute } from './simsaHygiene';
import { SimsaHygieneProps } from './SimsaHygieneProps';
import { SimsaMealProps, type MealProps } from './SimsaMealProps';
import { createDomesticPlayer, domesticRoute, DOMESTIC_MANIFEST, DOMESTIC_WAIT, type DomesticManifest, type DomesticPlan } from './simsaDomestic';
import { SIM_PROFILES, type ExtraSim } from './simsProfiles';
import { simsDayPhase } from './simsDayPhase';

import { getSmartObject } from '../ai/smartObjectRegistry';
import { resolveAnimationId } from '../animations/animationResolver';
import { fitPostureTransition } from '../animations/postureTransition';
import { SIMS4_HOUSEHOLD, SIMS4_TOILET_TRANSITIONS } from '../../sims4-comparison/sims4HouseholdAnimations';
import { LOUNGE_SUPPORT_Y, LOUNGE_YAW_OFFSET, SOFA_CUSHION_TOP, loungeWeight, type FurnitureContacts } from './simsFurnitureContacts';
import { SIMS_TABLE, TABLE_SEATS } from '../simsDining';
import { CHAIR_CLIPS, createNeeds, mealCompletionClip, mealProps, mealRoute, MEAL_STEPS, satisfyNeeds, tableRoute, tickNeeds, type MealProgress, type Needs } from './simsaLife';
import type { SimsCommandPhase, SimsCommandRequest } from './simsaCommands';
import type { createSimsTableInvitations, SimsTableInvitation } from './simsTableInvitation';

import { bindObjectContacts } from './simsaObjectContacts';

const WALK = 'walk_default';
const IDLE = 'idle_standing';
const PAUSE = 3;

export function SimsStudioActor({ actor, furnitureContacts, command, onCommandPhase, onNeeds, invitations }: {
  actor: ExtraSim; furnitureContacts: FurnitureContacts; command?: SimsCommandRequest;
  onCommandPhase: (actor: ExtraSim['id'], request: number, phase: SimsCommandPhase) => void;
  onNeeds: (actor: ExtraSim['id'], needs: Needs) => void;
  invitations: ReturnType<typeof createSimsTableInvitations>;
}) {
  const { id, model, label, zone } = actor;
  const source = CHARACTERS.find(item => item.id === model)!;
  const { scene: template } = useGLTFClone(SIMS4_REAL_SIM_GLB_PATH);
  const { scene: skin } = useGLTFClone(`/${source.path}`);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const hygieneAssets = useGLTF(HYGIENE_CLIPS.map(getSims4CacheAurigUrl));
  const chairAssets = useGLTF(CHAIR_CLIPS.map(getSims4CacheAurigUrl));
  const domesticJson = useLoader(FileLoader, DOMESTIC_MANIFEST);
  const domesticData = useMemo(() => JSON.parse(domesticJson as string) as DomesticManifest, [domesticJson]);
  const domesticAssets = useGLTF([...domesticData.cup.clips, ...domesticData.sleep.map(stage => stage.clip)].map(getSims4CacheAurigUrl));
  const controls = useRef(furnitureContacts);
  controls.current = furnitureContacts;
  const markers = useRef<Group>(null!);
  const bodyRef = useRef<Group>(null!);
  const props = useRef<MealProps>({});
  const requested = useRef(command);
  requested.current = command;
  const tick = useRef<((delta: number) => void) | null>(null);
  const world = useThree(state => state.scene);
  const invalidate = useThree(state => state.invalidate);
  const enabled = useNavigationEnabled();

  const { driver, pose, profile, supportRig } = useMemo(() => {
    const driver = clone(template) as Group;
    driver.scale.setScalar(100);
    driver.updateMatrixWorld(true);
    const profile = measureHumanProfile(driver, source.height);
    driver.scale.setScalar(1);
    driver.updateMatrixWorld(true);
    const visibleSkin = clone(skin) as Group;
    const pose = bindStudioSkinToAurig(visibleSkin, driver, model === 'native', source.height / 100, false);
    driver.scale.setScalar(100);
    driver.updateMatrixWorld(true);
    const supportRig = clone(template) as Group;
    supportRig.scale.setScalar(100);
    return { driver, pose, profile, supportRig };
  }, [template, skin, model, source.height]);

  useLayoutEffect(() => {
    if (!enabled) return;
    const body = bodyRef.current;
    const walkClip = animations.find(clip => clip.name === WALK);
    const idleClip = animations.find(clip => clip.name === IDLE);
    const head = driver.getObjectByName('b__Head__');
    const chest = driver.getObjectByName('b__Spine2__');
    if (!walkClip || !idleClip || !head || !chest) throw new Error(`Rig Studio incomplet pour ${label}`);
    const objectContacts = bindObjectContacts(world, driver);
    const spine = driver.getObjectByName('b__Spine2__')!;
    const extraOffset = new Vector3();
    const show = (point: Vector3, target: Vector3) => {
      markers.current.visible = true;
      markers.current.children[0].position.copy(point);
      markers.current.children[1].position.copy(target);
    };
    const camera = { eyes: new Vector3(), forward: new Vector3(), radius: source.height / 2 };
    const chestPosition = new Vector3();
    const mixer = new AnimationMixer(driver);
    const walk = mixer.clipAction(walkClip);
    const idle = mixer.clipAction(idleClip).play();
    const hygiene = createHygienePlayback(mixer, hygieneAssets.flatMap(asset => asset.animations));
    const sofa = getSmartObject('sofa-garden-east')?.slots.find(slot => slot.slotId === 'lounge');
    const root = driver.getObjectByName('b__ROOT_bind__');
    const loungePose = hygiene.getClip(SIMS4_HOUSEHOLD.lounge[0]);
    const poseTrack = (clip: typeof walkClip) => {
      const track = clip.tracks.find(track => track.name === 'b__ROOT_bind__.position');
      if (!track) throw new Error(`Piste de posture introuvable : ${clip.name}`);
      return new Vector3().fromArray(track.values);
    };
    if (!sofa?.approachOffset || !sofa.offset || !sofa.entryAnimation || !sofa.exitAnimation || !root) throw new Error('Repères du canapé Est incomplets');
    const fit = (clip: typeof walkClip, start: typeof walkClip, end: typeof walkClip) => {
      const action = mixer.clipAction(fitPostureTransition(clip, root, end, poseTrack(start))).setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      return action;
    };
    const sit = fit(hygiene.getClip('a2o_loungeChair_transStand2Relax_x'), idleClip, loungePose);
    const rise = fit(hygiene.getClip('a2o_loungeChair_transRelax2Stand_x'), loungePose, idleClip);
    const [tableIn, tableIdle, tableOut] = chairAssets.map(asset => asset.animations[0]);
    const tableSit = fit(tableIn, idleClip, tableIdle);
    const tableRise = fit(tableOut, tableIdle, idleClip);
    const tableSeated = mixer.clipAction(tableIdle);
    const toiletPose = hygiene.getClip(SIMS4_HOUSEHOLD.toilet[0]);
    const toiletSit = fit(hygiene.getClip(SIMS4_TOILET_TRANSITIONS[0]), idleClip, toiletPose);
    const toiletRise = fit(hygiene.getClip(SIMS4_TOILET_TRANSITIONS[1]), toiletPose, idleClip);
    const toilet = getSmartObject('toilet')?.slots.find(slot => slot.slotId === 'use');
    if (!toilet?.approachOffset || !toilet.offset) throw new Error('Repères du WC incomplets');
    const toiletTravel = Math.hypot(toilet.approachOffset[0] - toilet.offset[0], toilet.approachOffset[2] - toilet.offset[2]);
    const tableTravel = TABLE_SEATS[0].approachOffset[0] - TABLE_SEATS[0].offset[0];
    const entryId = resolveAnimationId(sofa.entryAnimation);
    const exitId = resolveAnimationId(sofa.exitAnimation);
    const sofaTravel = Math.hypot(sofa.approachOffset[0] - sofa.offset[0], sofa.approachOffset[2] - sofa.offset[2]);
    const domestic = createDomesticPlayer(world, driver, mixer, domesticData, [idleClip, ...domesticAssets.flatMap(asset => asset.animations)], supportRig);
    const speed = measureWalkCycleSpeed(walkClip, driver);
    setAgentProfile(id, profile);
    const spawn = getZoneDestination(zone);
    const first: AgentInstruction[] = [{ type: 'MOVE_TO', targetZoneId: zone }, { type: 'WAIT', animation: IDLE, duration: PAUSE }];
    const controller = createAgentController(id, first, false, () => ({
      x: body.visible ? body.position.x : spawn.x, y: body.position.y, z: body.visible ? body.position.z : spawn.z, rotY: body.rotation.y,
    }), undefined, 0, false, undefined, true, { animation: WALK, speed });
    const disconnect = controller.connect();
    let posture: 'table' | 'toilet' | 'sofa' = 'sofa';
    const configure = (scenario: AgentInstruction[]) => {
      posture = scenario.some(step => step.smartObjectId === SIMS_TABLE) ? 'table'
        : scenario.some(step => step.smartObjectId === 'toilet') ? 'toilet' : 'sofa';
      const travel = posture === 'table' ? tableTravel : posture === 'toilet' ? toiletTravel : sofaTravel;
      controller.setPostureDistance(entryId, -travel);
      controller.setPostureDistance(exitId, travel);
      controller.configure({ scenario, loop: false, onComplete: undefined, landingAnim: '' });
    };
    let active = idle;
    const needs = createNeeds();
    let elapsed = 0;
    let needsSecond = -1;
    let sleeping = false;
    let lastSleepDay = 0;
    let plan: DomesticPlan | undefined;
    let step = 0;
    let direct: { request: SimsCommandRequest; clip: string; done: boolean } | undefined;
    let meal: (MealProgress & { request?: SimsCommandRequest }) | undefined;
    let invitation: SimsTableInvitation | undefined;
    const cancel = (request: SimsCommandRequest) => requested.current?.id !== request.id
      || requested.current.phase === 'cancelling' || requested.current.phase === 'cancelled';
    const publish = (request: SimsCommandRequest, phase: SimsCommandPhase) => onCommandPhase(id, request.id, phase);
    const wait = () => configure([{ type: 'WAIT', animation: IDLE, duration: PAUSE }]);
    const unregister = invitations.register(id, () => {
      const request = requested.current;
      return controller.hasResolvedSpawn && !sleeping && !meal && !direct
        && (!request || request.phase === 'done' || request.phase === 'cancelled' || request.phase === 'waiting' && request.command === 'table');
    });
    const settleInvitation = () => {
      if (!invitation) return;
      const session = invitation;
      const place = session.places.get(id)!;
      if (!place.left) invitations.leave(session, id);
      if (invitations.current === session) return;
      invitation = undefined;
      const success = !session.aborted && [...session.places.values()].every(item => item.played);
      if (success) {
        needs.company = 0;
        if (session.meal) {
          needs.hunger = 0;
          meal = { step: MEAL_STEPS.indexOf('dishes'), playing: false, completed: false,
            request: session.host === id ? session.request : undefined };
        }
      }
      if (session.host !== id) {
        const request = requested.current;
        if (success && !session.meal && request?.command === 'table' && request.phase === 'waiting') publish(request, 'done');
        return;
      }
      if (!session.request) return;
      if (cancel(session.request)) {
        meal = undefined;
        publish(session.request, 'cancelled');
      } else if (!success || !session.meal) publish(session.request, success ? 'done' : 'waiting');
    };

    const choose = () => {
      const phase = simsDayPhase();
      settleInvitation();
      if (invitation) return;
      const enterInvitation = () => {
        const session = invitations.current;
        const place = session?.places.get(id);
        if (!session || !place || place.left) return false;
        if (session.aborted) { invitations.leave(session, id); return false; }
        invitation = session;
        configure(place.route);
        return true;
      };
      if (enterInvitation()) return;
      if (direct) {
        publish(direct.request, cancel(direct.request) ? 'cancelled' : direct.done ? 'done' : 'waiting');
        direct = undefined;
        wait();
        return;
      }
      if (meal?.request && cancel(meal.request)) {
        publish(meal.request, 'cancelled');
        meal = undefined;
      }
      const request = requested.current?.phase === 'waiting' ? requested.current : undefined;
      if (request && meal?.request?.id !== request.id) {
        const { command } = request;
        if (command === 'meal' || command === 'mealTogether') {
          meal = { step: 0, playing: false, completed: false, request };
        } else if (command === 'table') {
          if (invitations.invite(id, false, request)) {
            publish(request, 'running');
            enterInvitation();
            return;
          }
        } else {
          const route = hygieneRoute(command, id, Boolean(world.getObjectByName('shower-water')));
          if (route.length) {
            direct = { request, clip: mealCompletionClip(command), done: false };
            publish(request, 'running');
            configure(route);
            return;
          }
        }
      }
      if (!meal && !request && needs.hunger >= (phase.mealtime ? 0.5 : 0.8)
        && mealRoute('fridge', id).length && tableRoute(id, 'eat').length) {
        meal = { step: 0, playing: false, completed: false };
      }
      if (meal) {
        if (meal.playing && !meal.completed) {
          meal.playing = false;
          wait();
          return;
        }
        if (meal.completed) meal.step++;
        meal.playing = meal.completed = false;
        const stage = MEAL_STEPS[meal.step];
        if (!stage) {
          if (meal.request) publish(meal.request, 'done');
          meal = undefined;
        } else if (stage === 'eat' && meal.request?.command === 'mealTogether') {
          if (invitations.invite(id, true, meal.request)) enterInvitation();
          else wait();
          return;
        } else {
          const route = mealRoute(stage, id);
          if (route.length) {
            meal.playing = true;
            if (meal.request) publish(meal.request, 'running');
            configure(route);
          } else wait();
          return;
        }
      }
      if (!request && phase.night && lastSleepDay !== phase.day && needs.rest >= SIM_PROFILES[id].restAt) {
        const bed = domestic.sleepPlan(id, controller.state, getNavigationGraph(getAgentProfile(id)));
        if (bed) {
          plan = bed;
          configure(domesticRoute(bed));
          return;
        }
      }
      if (!request && needs.company >= SIM_PROFILES[id].socialAt && invitations.invite(id, false)) {
        enterInvitation();
        return;
      }
      const hasShower = Boolean(world.getObjectByName('shower-water'));
      const urgent = needs.toilet >= 0.7 ? hygieneRoute('toilet', id, hasShower)
        : needs.hygiene >= 0.7 ? (hasShower ? hygieneRoute('shower', id, hasShower) : hygieneRoute('bath', id, hasShower)) : [];
      if (urgent.length) {
        configure(urgent);
        return;
      }
      const favorite = SIM_PROFILES[id].leisure;
      const cycle = [favorite, 'teeth', 'lounge', 'cleanCounter', 'bath', 'dishes', 'cleanBasin', 'living', zone] as const;
      const activity = cycle[step++ % cycle.length];
      const route = activity === 'living' || activity === 'garden' || activity === 'corridor'
        ? [{ type: 'MOVE_TO' as const, targetZoneId: activity }, { type: 'WAIT' as const, animation: IDLE, duration: PAUSE }]
        : hygieneRoute(activity, id, hasShower);
      if (route.length) configure(route);
      else wait();
    };
    tick.current = delta => {
      if (!cameraState.isSceneLaunched) return;
      const phase = simsDayPhase();
      elapsed += delta;
      tickNeeds(needs, delta, phase.night);
      if (Math.floor(elapsed) !== needsSecond) {
        needsSecond = Math.floor(elapsed);
        onNeeds(id, { ...needs });
      }
      if (sleeping) {
        const frame = domestic.update(delta);
        if (frame) {
          cameraState.positions[id].anim = frame.animation;
          return;
        }
        sleeping = false;
        lastSleepDay = phase.day;
        needs.rest = 0;
        active = idle.reset().play();
      }
      if (controller.hasResolvedSpawn && ['FINISHED', 'BLOCKED'].includes(controller.getStatus())) {
        try { choose(); }
        catch (error) {
          if (error instanceof NavigationPending) return;
          if (!(error instanceof NavigationBlockedError)) throw error;
          configure([{ type: 'WAIT', animation: IDLE, duration: PAUSE }]);
        }
      }
      const { x, z } = controller.state;
      const state = controller.update(delta);
      if (!controller.hasResolvedSpawn) return;
      const distance = Math.hypot(x - state.x, z - state.z);
      if (invitation?.host === id && invitation.request && cancel(invitation.request)) invitation.aborted = true;
      const place = invitation?.places.get(id);
      const atInvitation = place && !place.left && state.animation === place.route[0].animation && controller.getStatus() === 'INTERACTING'
        ? invitation : undefined;
      if (atInvitation && place) place.arrived = true;
      const holdAtTable = atInvitation && (atInvitation.aborted || ![...atInvitation.places.values()].every(item => item.arrived));
      const frame = hygiene.sample(holdAtTable ? '' : state.animation);
      const entry = state.animation === entryId;
      const exit = state.animation === exitId;
      const action = entry ? (posture === 'table' ? tableSit : posture === 'toilet' ? toiletSit : sit)
        : exit ? (posture === 'table' ? tableRise : posture === 'toilet' ? toiletRise : rise)
        : holdAtTable ? tableSeated : frame?.action ?? (state.animation === WALK && distance > 0 ? walk : idle);
      if (active !== action) {
        action.reset().play();
        active.crossFadeTo(action, 0.15, false);
        active = action;
      }
      walk.setEffectiveTimeScale(walkTimeScale(distance, delta, speed));
      action.paused = Boolean(state.animationPaused);
      mixer.update(delta);
      if (frame) hygiene.updateAppliance(action);
      const clip = action.getClip().name;
      const duration = action.getClip().duration;
      const finished = (!frame || frame.final) && action.time >= duration;
      if (atInvitation && place && !holdAtTable && finished) place.played = true;
      if (frame || entry || exit || atInvitation) {
        const complete = atInvitation ? atInvitation.aborted || [...atInvitation.places.values()].every(item => item.played) : finished;
        controller.reportAnimationPlayback(state.animation, Math.min(1, action.time / duration), complete);
      }
      if (finished && !atInvitation) {
        if (direct?.clip === clip) direct.done = true;
        if (meal?.playing && clip === mealCompletionClip(MEAL_STEPS[meal.step])) meal.completed = true;
        satisfyNeeds(needs, clip);
      }
      const sofaWeight = posture === 'sofa' ? loungeWeight(action, entry, exit, Boolean(frame?.status === 'lounge'
        || frame?.status === 'nap' || frame?.status === 'sunbathe' || frame?.status === 'loungeDrink')) : 0;
      const tableTurn = posture === 'table' ? loungeWeight(action, entry, exit, Boolean(frame || atInvitation))
        * (SIM_PROFILES[id].seat === 'Sud' ? Math.PI / 2 : -Math.PI / 2) : 0;
      body.position.set(state.x, state.y + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * 100), state.z);
      body.rotation.y = state.rotY + sofaWeight * LOUNGE_YAW_OFFSET + tableTurn;
      if (action === rise && finished) needs.rest = 0;
      body.visible = true;
      cameraState.positions[id] = { x: state.x, y: state.y, z: state.z, yaw: body.rotation.y, anim: clip };
      props.current = invitation?.meal ? (atInvitation && !holdAtTable ? { plate: 'table', eaten: place?.played }
        : invitation.host === id ? { plate: 'hand' } : {}) : mealProps(meal, active);
      if (state.animation === DOMESTIC_WAIT && plan) {
        body.rotation.y = plan.yaw;
        controller.setRotation(plan.yaw);
        domestic.start(plan);
        plan = undefined;
        sleeping = true;
      }
    };
    const publishCamera = () => {
      if (!body.visible) return;
      head.getWorldPosition(camera.eyes).lerp(chest.getWorldPosition(chestPosition), 0.5);
      camera.forward.set(Math.sin(body.rotation.y), 0, Math.cos(body.rotation.y));
      cameraState.animalViews[id] = camera;
    };
    const advance = tick.current;
    const target = new Vector3();
    const currentPoint = new Vector3();
    tick.current = delta => {
      objectContacts.restore();
      body.position.sub(extraOffset);
      extraOffset.set(0, 0, 0);
      markers.current.visible = false;
      const selected = cameraState.animalTarget === id;
      if (!selected || !controls.current.paused) advance(delta);
      const clip = active.getClip().name;
      if (body.visible && cameraState.positions[id]?.anim === clip) {
        const debug = selected && controls.current.show;
        if (clip.includes('loungeChair_')) {
          const entry = active === sit;
          const exit = active === rise;
          extraOffset.fromArray(controls.current.offsets.sofa).multiplyScalar(loungeWeight(active, entry, exit, !entry && !exit));
          body.position.add(extraOffset);
          if (debug && controls.current.target === 'sofa') show(spine.getWorldPosition(currentPoint), target.set(270, SOFA_CUSHION_TOP + 20, -58));
        }
        objectContacts.apply(active, controls.current.offsets.counter, debug && controls.current.target === 'counter' ? show : undefined);
      }
      pose.update();
      publishCamera();
    };
    invalidate();
    return () => {
      tick.current = null;
      objectContacts.restore();
      body.visible = false;
      unregister();
      domestic.stop(true);
      disconnect();
      resetAgentDeployment(id);
      removeAgentProfile(id);
      delete cameraState.positions[id];
      delete cameraState.animalViews[id];
      mixer.stopAllAction();
      mixer.uncacheRoot(driver);
    };
  }, [animations, chairAssets, domesticAssets, domesticData, driver, enabled, hygieneAssets, id, invitations, invalidate, label, onCommandPhase, onNeeds, pose, profile, source.height, supportRig, world, zone]);

  useFrame((_, delta) => { tick.current?.(Math.min(0.1, delta)); }, -1);
  return <>
    <group ref={markers} name={`${id}-furniture-contact`} visible={false}>
      <mesh renderOrder={1}><sphereGeometry args={[2]} /><meshBasicMaterial color="#22d3ee" depthTest={false} depthWrite={false} /></mesh>
      <mesh renderOrder={1}><octahedronGeometry args={[3]} /><meshBasicMaterial color="#fbbf24" depthTest={false} depthWrite={false} wireframe /></mesh>
    </group>
    <SimsaHygieneProps rig={driver} actorId={id} meal={props} />
    <SimsaMealProps world={world} rig={driver} side={SIM_PROFILES[id].seat === 'Sud' ? 1 : -1} state={props} />
    <group ref={bodyRef} name={label} visible={false} dispose={null}><primitive object={driver} /></group>
  </>;
}
