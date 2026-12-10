import { Suspense, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, FileLoader, LoopOnce, Vector3, type Group, type Mesh, type Object3D } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Character } from './Character';
import { CharacterRuntimeProvider } from './CharacterRuntimeProvider';
import { getStudioCharacterProps } from './sims4AurigRuntime';
import { bindStudioSkinToAurig, createAurigPoseBinder } from './bindStudioSkinToAurig';
import { getSims4CacheAurigUrl, SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { CHARACTERS, findCharacter, isMakeHumanLaraId } from '../characterConfig';
import { normalizeNonLaraCharacterMaterials } from '../characterParts';
import { isOnePieceTop } from './laraOutfits';
import type { PreviewOutfit } from './characterTypes';
import { useSceneStore } from '../store/useSceneStore';
import { cameraState } from '../cameraState';
import { bindSimsCamera } from './simsCamera';
import { useGLTFClone } from '../useGLTFClone';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { createAgentController, resetAgentDeployment } from '../ai/agentController';
import type { AgentInstruction } from '../ai/aiTypes';
import { SpatialZoneManager } from '../ai/SpatialZone';
import { NavigationEnabledContext, useNavigationEnabled } from '../ai/navigation/NavigationContext';
import { getZoneDestination } from '../ai/navigation/destinations';
import { removeAgentProfile, setAgentProfile, getAgentProfile } from '../ai/navigation/obstacles';
import { measureHumanProfile } from '../ai/navigation/profiles';
import { getNavigationGraph, NavigationBlockedError } from '../ai/navigation/service';
import { NavigationPending } from '../ai/navigation/navigationScope';
import { measureWalkCycleSpeed, postureMotionCurve, walkTimeScale } from './walkCadence';
import { createHygienePlayback, HYGIENE_CLIPS, hygieneResource, hygieneRoute, hygieneTarget, type HygieneActivity } from './simsaHygiene';
import { SimsaHygieneProps } from './SimsaHygieneProps';
import { GroundPoint } from './GroundPoint';
import { SimsaMealProps, type MealProps } from './SimsaMealProps';
import { applySleepOutcome, createDomesticPlayer, domesticRoute, DOMESTIC_MANIFEST, DOMESTIC_WAIT, type DomesticManifest, type DomesticPlan } from './simsaDomestic';
import { sleepRestRecovery } from '../simulationTime';
import { MAX_SIMS_FRAME_DELTA, SIM_PROFILES, type ExtraSim, type StudioSimId } from './simsProfiles';
import { simsDayPhase } from './simsDayPhase';
import { SIMS_SHELTER_REASON, simsNeedsShelter, simsOutdoorLeisure, simsSeekShelter, simsShelterRoute } from './simsComfort';

import { getSmartObject } from '../ai/smartObjectRegistry';
import { resolveAnimationId } from '../animations/animationResolver';
import { fitPostureTransition } from '../animations/postureTransition';
import { SIMS4_HOUSEHOLD, SIMS4_TOILET_TRANSITIONS } from '../../sims4-comparison/sims4HouseholdAnimations';
import { LOUNGE_SUPPORT_Y, LOUNGE_YAW_OFFSET, SOFA_CUSHION_TOP, loungeWeight, type FurnitureContacts } from './simsFurnitureContacts';
import { isSimsTable, TABLE_SEATS } from '../simsDining';
import { CHAIR_CLIPS, createNeeds, finishMealStep, MEAL_TOILET_REASON, mealCompletionClip, mealProps, observeMealToiletBreak, observeSimsCleaning, kitchenChoreNeeded, releaseSimsMeal, reserveMealStep, restoreSimsMeal, satisfyNeeds, preferredTableSeat, startSimsMeal, tableSide, tickNeeds, TOILET_NEED_THRESHOLD, tryMealToiletBreak, URGENT_TOILET_NEED, type MealProgress, type Needs } from './simsaLife';
import { resetToiletSchedule } from './simsToilet';
import { isMealCommand, isRestCommand, isSimsDuo, type SimsCommandQueue, type SimsCommandRequest, type SimsDuoKind } from './simsaCommands';
import { resolveSmartObjectCommand } from './simsSmartObject';
import type { SimsHousehold } from './simsHousehold';
import { createSimsMorning, isMorningChore } from './simsMorning';
import { bindSimsDuoActor, duoMealProps, requestedGuests, type createSimsDuoScenes } from './simsDuoScenes';
import { bindSimsCareRig, careStatus, completeSimsScene, isCarePose, SIMS_EXERCISE_CLIP } from './simsCare';
import { SIMS_KITCHEN_RESOURCE, type createSimsFurnitureQueue } from './simsFurnitureQueue';
import { SIMS4_HUG_MANIFEST, type Sims4Hug } from '../../sims4-comparison/sims4Hug';

import type { SimsMoodState } from './simsMoods';
import { restoreSimsActor, type SimsDayCheckpoint } from './simsDayCheckpoint';
import { restRoute, SIMS_SEAT_IDLE, uprightSupport } from './simsSeating';
import { bindSimsMealWork, type SimsMealService } from './simsMealService';
import { createSimsGroupIntermission } from './simsGroupIntermission';
import { bindObjectContacts } from './simsaObjectContacts';
import { kitchenClearanceRoute, KITCHEN_CLEARANCE_REASON } from './simsKitchenPassage';
import { SIM_LOADING, SIMS_WAIT_ON_SEAT, simsActivity, simsBetweenActions, simsDuoWait, type SimsActivity, type SimsActivityListener } from './simsActivity';
import { nextSimsActivity } from './simsNextActivity';

const WALK = 'walk_default';
const IDLE = 'idle_standing';
const PAUSE = 3;

export function SimsStudioActor({ actor, modelId, furnitureContacts, commands, scheduledWait, onNeeds, onActivity, duoScenes, furnitureQueue, household, checkpoint, moods, mealService }: {
  actor: ExtraSim; modelId?: string; furnitureContacts: FurnitureContacts; commands: SimsCommandQueue;
  scheduledWait: (request: SimsCommandRequest) => string | undefined;
  onActivity: SimsActivityListener;
  onNeeds: (actor: ExtraSim['id'], needs: Needs) => void;
  duoScenes: ReturnType<typeof createSimsDuoScenes>;
  furnitureQueue: ReturnType<typeof createSimsFurnitureQueue>;
  household: SimsHousehold;
  checkpoint: SimsDayCheckpoint;
  moods: SimsMoodState;
  mealService: SimsMealService;
}) {
  const { id, model, label, spawnZone } = actor;
  const resolvedModelId = modelId ?? model;
  const source = findCharacter(resolvedModelId) ?? CHARACTERS.find(item => item.id === model)!;
  const usesCharacterSkin = resolvedModelId !== 'mannequin';
  const { scene: template } = useGLTFClone(SIMS4_REAL_SIM_GLB_PATH);
  const { scene: skin } = useGLTFClone(usesCharacterSkin ? SIMS4_REAL_SIM_GLB_PATH : `/${source.path}`, !usesCharacterSkin);
  const layers = useSceneStore(state => state.layers);
  const laraOutfit = useMemo<PreviewOutfit>(() => {
    const base: PreviewOutfit = {
      laraTop: layers.laraTop,
      laraBottom: layers.laraBottom,
      laraHoodieZip: layers.laraHoodieZip,
      laraShoes: layers.laraShoes ?? true,
      laraSocks: layers.laraSocks ?? false,
      laraSneakers: layers.laraSneakers ?? false,
      laraGlasses: layers.laraGlasses ?? true,
      laraNeckBandana: layers.laraNeckBandana ?? false,
      laraWristBandana: layers.laraWristBandana ?? false,
      accessories: layers.accessories ?? true,
      laraPistols: layers.laraPistols,
      characterWireframe: layers.characterWireframe ?? false,
    };
    if (!isMakeHumanLaraId(source.id)) return base;
    return {
      ...base,
      laraTop: layers.laraTop === 'native' ? 'tank-rib' : layers.laraTop === 'bikini' ? 'bikini-red' : layers.laraTop,
      laraBottom: layers.laraBottom === 'native' ? (isOnePieceTop(layers.laraTop) ? 'none' : 'legging')
        : layers.laraBottom === 'bikini' ? 'bikini-slip-sol-high' : layers.laraBottom,
    };
  }, [layers.accessories, layers.characterWireframe, layers.laraBottom, layers.laraGlasses, layers.laraHoodieZip, layers.laraNeckBandana, layers.laraPistols, layers.laraShoes, layers.laraSneakers, layers.laraSocks, layers.laraTop, layers.laraWristBandana, source.id]);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const hygieneAssets = useGLTF(HYGIENE_CLIPS.map(getSims4CacheAurigUrl));
  const chairAssets = useGLTF(CHAIR_CLIPS.map(getSims4CacheAurigUrl));
  const hugJson = useLoader(FileLoader, SIMS4_HUG_MANIFEST);
  const hugData = useMemo(() => JSON.parse(hugJson as string) as Sims4Hug, [hugJson]);
  const hugAssets = useGLTF([hugData.x.clip, hugData.y.clip].map(getSims4CacheAurigUrl));
  const exerciseAssets = useGLTF(Object.values(SIMS_EXERCISE_CLIP).map(getSims4CacheAurigUrl));
  const domesticJson = useLoader(FileLoader, DOMESTIC_MANIFEST);
  const domesticData = useMemo(() => JSON.parse(domesticJson as string) as DomesticManifest, [domesticJson]);
  const domesticAssets = useGLTF([...domesticData.cup.clips, ...domesticData.sleep.map(stage => stage.clip)].map(getSims4CacheAurigUrl));
  const controls = useRef(furnitureContacts);
  controls.current = furnitureContacts;
  const markers = useRef<Group>(null!);
  const bodyRef = useRef<Group>(null!);
  const props = useRef<MealProps>({});
  const tick = useRef<((delta: number) => void) | null>(null);
  const world = useThree(state => state.scene);
  const invalidate = useThree(state => state.invalidate);
  const enabled = useNavigationEnabled();

  const skinRef = useRef<Object3D | null>(null);
  const characterPoseRef = useRef<(() => void) | null>(null);
  const cameraRef = useRef<ReturnType<typeof bindSimsCamera> | null>(null);

  const { driver, staticPose, bindPreviewRig, profile, supportRig, visibleSkin } = useMemo(() => {
    const driver = clone(template) as Group;
    driver.scale.setScalar(100);
    driver.updateMatrixWorld(true);
    const profile = measureHumanProfile(driver, source.height);
    driver.scale.setScalar(1);
    driver.updateMatrixWorld(true);
    let staticPose: ReturnType<typeof bindStudioSkinToAurig> | null = null;
    let bindPreviewRig: ReturnType<typeof createAurigPoseBinder> | null = null;
    let visibleSkin: Group | null = null;
    if (usesCharacterSkin) {
      const meshes: Mesh[] = [];
      driver.traverse(node => { if ((node as Mesh).isMesh) meshes.push(node as Mesh); });
      for (const mesh of meshes) mesh.removeFromParent();
      bindPreviewRig = createAurigPoseBinder(driver);
    } else {
      visibleSkin = clone(skin) as Group;
      normalizeNonLaraCharacterMaterials(visibleSkin, resolvedModelId);
      staticPose = bindStudioSkinToAurig(visibleSkin, driver, false, source.height / 100, false);
    }
    driver.scale.setScalar(100);
    driver.updateMatrixWorld(true);
    const supportRig = clone(template) as Group;
    supportRig.scale.setScalar(100);
    return { driver, staticPose, bindPreviewRig, profile, supportRig, visibleSkin };
  }, [template, skin, usesCharacterSkin, source.height]);

  const registerSkin = useCallback((rig: Object3D | null) => {
    skinRef.current = rig;
    characterPoseRef.current = rig && bindPreviewRig ? bindPreviewRig(rig) : null;
    cameraRef.current?.setSkin(rig);
    characterPoseRef.current?.();
    invalidate();
  }, [bindPreviewRig, invalidate]);

  useLayoutEffect(() => {
    if (!enabled) return;
    const body = bodyRef.current;
    const walkClip = animations.find(clip => clip.name === WALK);
    const idleClip = animations.find(clip => clip.name === IDLE);
    if (!walkClip || !idleClip) throw new Error(`Clips de locomotion manquants pour ${label}`);
    const objectContacts = bindObjectContacts(world, driver, body, resolvedModelId);
    const show = (point: Vector3 | null, target: Vector3) => {
      markers.current.visible = true;
      markers.current.children[0].visible = point !== null;
      if (point) markers.current.children[0].position.copy(point);
      markers.current.children[1].position.copy(target);
    };
    const camera = bindSimsCamera(id, driver, body, source.height, usesCharacterSkin ? skinRef.current : visibleSkin);
    cameraRef.current = camera;
    const mixer = new AnimationMixer(driver);
    const walk = mixer.clipAction(walkClip);
    const sharedActions = new Map([...hugAssets, ...exerciseAssets].map(({ animations: [clip] }) => [clip.name, mixer.clipAction(clip)]));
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
    const loungeSitClip = hygiene.getClip('a2o_loungeChair_transStand2Relax_x');
    const loungeRiseClip = hygiene.getClip('a2o_loungeChair_transRelax2Stand_x');
    const sit = fit(loungeSitClip, idleClip, loungePose);
    const rise = fit(loungeRiseClip, loungePose, idleClip);
    const [tableIn, tableIdle, tableOut] = chairAssets.map(asset => asset.animations[0]);
    const tableSit = fit(tableIn, idleClip, tableIdle);
    const tableRise = fit(tableOut, tableIdle, idleClip);
    const tableSeated = mixer.clipAction(tableIdle);
    const toiletPose = hygiene.getClip(SIMS4_HOUSEHOLD.toilet[0]);
    const toiletIn = hygiene.getClip(SIMS4_TOILET_TRANSITIONS[0]);
    const toiletOut = hygiene.getClip(SIMS4_TOILET_TRANSITIONS[1]);
    const toiletSit = fit(toiletIn, idleClip, toiletPose);
    const toiletRise = fit(toiletOut, toiletPose, idleClip);
    const toilet = getSmartObject('toilet')?.slots.find(slot => slot.slotId === 'use');
    const chair = getSmartObject('chair-office')?.slots.find(slot => slot.slotId === 'sit');
    if (!toilet?.approachOffset || !toilet.offset || !chair?.approachOffset || !chair.offset) throw new Error('Repères du WC ou de la chaise incomplets');
    const toiletTravel = Math.hypot(toilet.approachOffset[0] - toilet.offset[0], toilet.approachOffset[2] - toilet.offset[2]);
    const chairTravel = Math.hypot(chair.approachOffset[0] - chair.offset[0], chair.approachOffset[2] - chair.offset[2]);
    const tableTravel = TABLE_SEATS[0].approachOffset[0] - TABLE_SEATS[0].offset[0];
    const entryId = resolveAnimationId(sofa.entryAnimation);
    const exitId = resolveAnimationId(sofa.exitAnimation);
    const sofaTravel = Math.hypot(sofa.approachOffset[0] - sofa.offset[0], sofa.approachOffset[2] - sofa.offset[2]);
    const domestic = createDomesticPlayer(world, driver, mixer, domesticData, [idleClip, ...domesticAssets.flatMap(asset => asset.animations)], supportRig);
    // Measure the animated auRig feet before the display skin's joints can take precedence.
    const speed = measureWalkCycleSpeed(walkClip, supportRig);
    setAgentProfile(id, profile);
    const spawn = getZoneDestination(spawnZone);
    const first: AgentInstruction[] = [{ type: 'MOVE_TO', targetZoneId: spawnZone }];
    const controller = createAgentController(id, first, false, () => ({
      x: body.visible ? body.position.x : spawn.x, y: body.position.y, z: body.visible ? body.position.z : spawn.z, rotY: body.rotation.y,
    }), undefined, true, { animation: WALK, speed, recoverStalls: true });
    const disconnect = controller.connect();
    let posture: 'table' | 'chair' | 'toilet' | 'sofa' | 'upright' = 'sofa';
    let upright: ReturnType<typeof uprightSupport>;
    let seatedWeight = 0;
    const configure = (scenario: AgentInstruction[]) => {
      upright = uprightSupport(world, scenario, 100);
      posture = upright ? 'upright' : scenario.some(step => isSimsTable(step.smartObjectId)) ? 'table'
        : scenario.some(step => step.smartObjectId === 'chair-office') ? 'chair'
        : scenario.some(step => step.smartObjectId === 'toilet') ? 'toilet'
        : scenario.some(step => step.smartObjectId === 'sofa-garden-east' && step.slotId === 'lounge') ? 'sofa' : 'upright';
      const travel = upright?.travel ?? (posture === 'table' ? tableTravel : posture === 'chair' ? chairTravel
        : posture === 'toilet' ? toiletTravel : sofaTravel);
      const entryClip = posture === 'toilet' ? toiletIn : posture === 'sofa' ? loungeSitClip : tableIn;
      const exitClip = posture === 'toilet' ? toiletOut : posture === 'sofa' ? loungeRiseClip : tableOut;
      controller.setPostureDistance(entryId, -travel, postureMotionCurve(entryClip));
      controller.setPostureDistance(exitId, travel, postureMotionCurve(exitClip));
      controller.configure({ scenario, loop: false, onComplete: undefined });
    };
    let active = idle;
    let activeCycle = 0;
    let activity: SimsActivity = SIM_LOADING;
    let invitedWait: ReturnType<typeof simsDuoWait> | undefined;
    configure(first);
    const needs = { ...(checkpoint.actor(id)?.needs ?? createNeeds(id)) };
    const intermission = createSimsGroupIntermission(id, duoScenes, needs);
    const mealWork = bindSimsMealWork(id, mealService, IDLE);
    const morning = createSimsMorning(id, checkpoint.actor(id)?.morning);
    restoreSimsActor(checkpoint, id, controller, body, configure, IDLE);
    const hasShower = () => Boolean(world.getObjectByName('shower-water'));
    let elapsed = 0;
    let needsSecond = -1;
    let routinePreview: string | undefined;
    let sleeping = false;
    let lastSleepDay = checkpoint.actor(id)?.sleepDay ?? 0;
    let plan: DomesticPlan | undefined;
    let socialRetryAt = 0;
    let step = 0;
    const cycle = [...new Set([SIM_PROFILES[id].leisure, 'teeth', 'lounge', 'cleanCounter', 'bath', 'dishes', 'cleanSink', 'cleanBasin', 'garden'] as const)];
    const leisureCycle = (sheltered: boolean) => moods.leisureOrder(id,
      [...cycle.slice(step), ...cycle.slice(0, step)].filter(activity =>
        !(sheltered && simsOutdoorLeisure(activity))
        && !(activity === 'garden' && SpatialZoneManager.getZone('garden')?.contains(controller.state))));
    let rested = false;
    const urgentActivity = () => needs.toilet >= TOILET_NEED_THRESHOLD ? 'toilet'
      : needs.hygiene >= 0.7 ? (hasShower() ? 'shower' : 'bath') : undefined;
    let direct: { request: SimsCommandRequest; clip?: string; done: boolean; completeOnRouteEnd?: boolean } | undefined;
    let meal: MealProgress | undefined = restoreSimsMeal(id, checkpoint.actor(id)?.meal, household);
    if (meal && !meal.request) duoScenes.resumeCook(id);
    const detachCheckpoint = checkpoint.attach(id);
    const cancel = (request: SimsCommandRequest) => {
      const current = commands.head(id);
      return current?.id !== request.id || current.phase === 'cancelling' || current.phase === 'cancelled';
    };
    const chores = (activity: HygieneActivity, actor: StudioSimId, wait = false) => furnitureQueue.take(actor,
      hygieneResource(activity), () => hygieneRoute(activity, actor, hasShower()), wait, hygieneTarget(activity));
    const wait = (reason?: string) => {
      if (reason) invitedWait = { reason };
      configure([{ type: 'WAIT', animation: IDLE, duration: PAUSE }]);
    };
    const unregister = duoScenes.register(id, () => {
      const request = commands.head(id);
      return controller.hasResolvedSpawn && !sleeping && !plan && !meal && !direct && !mealWork.active
        && (!request || request.phase === 'done' || request.phase === 'cancelled' || request.phase === 'waiting' && isSimsDuo(request.command));
    }, () => controller.state, () => commands.head(id), () => needs.hunger, () => simsBetweenActions(controller));
    const unregisterCare = duoScenes.registerCareRig(id, bindSimsCareRig(driver, () => {
      staticPose?.update();
      characterPoseRef.current?.();
    }));
    const duo = bindSimsDuoActor(id, duoScenes, configure, cancel, (session, success) => {
      if (success) completeSimsScene(session.host === id, session.kind, id, needs, moods, session.massageReceivers?.has(id));
      if ((session.kind === 'mealTogether' || session.visit?.meal) && session.places.get(id)?.played) {
        needs.hunger = 0;
        morning.observe(mealCompletionClip('eat'), simsDayPhase());
      }
      if (session.kind === 'mealTogether' && session.host === id) {
        releaseSimsMeal(id, meal, household);
        duoScenes.releaseCook(id);
        meal = undefined;
      }
      if (session.host !== id || !session.request) {
        if (!success && !session.request) socialRetryAt = elapsed + PAUSE;
        return;
      }
      commands.phase(id, session.request.id, cancel(session.request) ? 'cancelled'
        : success || session.declined || session.request.eventId !== undefined ? 'done' : 'waiting');
    }, () => moods.set(id, 'satisfied'));
    const invite = (kind: SimsDuoKind, request?: SimsCommandRequest) => {
      if (!duoScenes.invite(id, kind, hugData, request)) {
        if (request) {
          const reason = duoScenes.waitForDuo(id, kind, requestedGuests(id, request), request);
          invitedWait = reason ? { reason } : simsDuoWait(id);
        }
        return false;
      }
      if (request) commands.phase(id, request.id, 'running');
      return duo.boundary();
    };

    let clearingKitchen = false;
    let clearanceFailed = false;
    const clearKitchen = () => {
      if (clearanceFailed) return false;
      const route = kitchenClearanceRoute(furnitureQueue, id, controller.state);
      if (!route) return false;
      configure(route);
      clearingKitchen = true;
      return true;
    };
    const choose = () => {
      if (checkpoint.reviewing) { wait('Simulation en pause pendant la revue de journée'); return; }
      clearanceFailed = clearingKitchen && controller.getStatus() === 'BLOCKED';
      clearingKitchen = false;
      if (!checkpoint.stabilizing && clearKitchen()) return;
      const phase = simsDayPhase();
      furnitureQueue.release(id);
      invitedWait = undefined;
      if (duo.boundary(controller.getStatus() === 'FINISHED')) return;
      if (intermission.boundary(() => chores('toilet', id, true), configure, duo.boundary, wait)) return;
      if (mealWork.boundary(controller.getStatus() === 'FINISHED', household.snapshot().dishes === 0,
        () => chores('dishes', id, true), configure, !checkpoint.stabilizing)) return;
      if (direct) {
        const done = direct.done || Boolean(direct.completeOnRouteEnd && controller.getStatus() === 'FINISHED');
        commands.phase(id, direct.request.id, cancel(direct.request) ? 'cancelled' : done ? 'done' : 'waiting');
        direct = undefined;
      }
      if (meal?.request && cancel(meal.request)) {
        finishMealStep(id, meal, household);
        releaseSimsMeal(id, meal, household);
        duoScenes.releaseCook(id);
        commands.phase(id, meal.request.id, 'cancelled');
        meal = undefined;
      }
      if (checkpoint.stabilizing) {
        if (meal) {
          finishMealStep(id, meal, household);
          if (meal.step === meal.steps.length) {
            releaseSimsMeal(id, meal, household);
            duoScenes.releaseCook(id);
            if (meal.request) commands.phase(id, meal.request.id, 'done');
            meal = undefined;
          }
        }
        furnitureQueue.cancel(id);
        checkpoint.hold(id, needs, controller, morning.snapshot(), lastSleepDay, meal);
        activity = { status: 'waiting', reason: 'Prêt pour la sauvegarde du foyer' };
        return;
      }
      const head = commands.head(id);
      if (!meal && head) {
        if (head.phase === 'cancelling') commands.phase(id, head.id, 'cancelled');
        else if (needs.toilet >= URGENT_TOILET_NEED) {
          if (head.eventId === undefined) commands.phase(id, head.id, 'paused');
          const route = chores('toilet', id);
          if (route.length) configure(route);
          else wait('Attend les toilettes');
          return;
        } else if (head.phase === 'paused') commands.phase(id, head.id, 'waiting');
      }
      const request = commands.head(id)?.phase === 'waiting' ? commands.head(id) : undefined;
      if (request && !meal) {
        const reason = scheduledWait(request);
        if (reason) { wait(reason); return; }
        const { command } = request;
        if (isMealCommand(command)) {
          if (command !== 'mealTogether' || duoScenes.hasPriority(id, request)) {
            const ordered = startSimsMeal(id, household, request, command === 'mealTogether' ? requestedGuests(id, request) : []);
            if (ordered) {
              meal = ordered;
              commands.phase(id, request.id, 'running');
            }
          }
        } else if (isSimsDuo(command)) {
          if (invite(command, request)) return;
        } else if (command === 'smartObject') {
          if (!request.smartObject) throw new Error('SmartObject manquant');
          const resolved = resolveSmartObjectCommand({
            actor: id,
            target: request.smartObject,
            hasShower: hasShower(),
            furnitureQueue,
            position: controller.state,
            graph: getNavigationGraph(getAgentProfile(id)),
            cupPlan: domestic.cupPlan,
            sleepPlan: domestic.sleepPlan,
            domesticRoute,
          });
          if (resolved.kind !== 'wait') {
            if (resolved.kind === 'domestic') plan = resolved.plan;
            direct = { request, done: false, completeOnRouteEnd: true };
            commands.phase(id, request.id, 'running');
            configure(resolved.route);
            return;
          }
          if (clearKitchen()) return;
          invitedWait = { reason: resolved.reason };
        } else {
          if (command === 'shower' && !hasShower()) { wait('La cabine de douche doit être visible'); return; }
          const route = isRestCommand(command) ? restRoute(id, command === 'bedRest' ? 'beds' : 'westSofa') : chores(command, id, true);
          if (route.length) {
            direct = { request, clip: isRestCommand(command) ? SIMS_SEAT_IDLE : mealCompletionClip(command), done: false };
            commands.phase(id, request.id, 'running');
            configure(route);
            return;
          }
          if (clearKitchen()) return;
          invitedWait = { reason: command === 'westRest' ? 'Canapé Ouest occupé ou inaccessible' : 'Attend une place libre' };
        }
        if (!meal) { wait(); return; }
      }
      if (!meal && !request && !duoScenes.hasIncomingRequest(id)) {
        if (morning.applies(phase)) {
          for (const task of morning.tasks(phase, hasShower())) {
            if (task === 'breakfast') {
              if (hygieneRoute('fridge', id, false).length) meal = duoScenes.startMeal(id, 'breakfast');
              break;
            }
            if (simsSeekShelter() && simsOutdoorLeisure(task)) continue;
            const route = chores(task, id);
            if (route.length) { configure(route); return; }
          }
        } else if (!phase.night && needs.hunger >= 0.5 && hygieneRoute('fridge', id, false).length) {
          meal = duoScenes.startMeal(id, phase.mealtime ? 'mealtime' : 'betweenMeals');
        }
      }
      if (meal) {
        const retry = finishMealStep(id, meal, household);
        const stage = meal.steps[meal.step];
        if (stage === 'fridge' || stage === 'prepare' || stage === 'oven') duoScenes.prepareMeal(id, meal);
        if (!stage) {
          releaseSimsMeal(id, meal, household);
          duoScenes.releaseCook(id);
          if (meal.request) commands.phase(id, meal.request.id, 'done');
          meal = undefined;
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
            const shared = duoScenes.serveMeal(id, meal, hugData);
            if (shared) {
              if (meal.request) commands.phase(id, meal.request.id, 'running');
              duo.boundary();
              return;
            }
            if (shared === false) {
              invitedWait = mealService.isSetting(id) ? { reason: 'Attend que la table soit mise' } : simsDuoWait(id);
              wait();
              return;
            }
          }
          const route = reserveMealStep(furnitureQueue, id, stage, meal);
          if (route.length) {
            meal.playing = true;
            if (meal.request) commands.phase(id, meal.request.id, 'running');
            configure(route);
          } else if (!clearKitchen()) wait('Attend de pouvoir poursuivre le repas');
          return;
        }
      }
      if (!request && phase.nightDay !== null && lastSleepDay !== phase.nightDay && needs.rest >= SIM_PROFILES[id].restAt) {
        const bed = domestic.sleepPlan(id, controller.state, getNavigationGraph(getAgentProfile(id)));
        if (bed) {
          plan = bed;
          configure(domesticRoute(bed));
          return;
        }
      }
      const sheltered = simsSeekShelter();
      if (!request) {
        const refuge = simsShelterRoute(controller.state);
        if (refuge.length) { configure(refuge); return; }
      }
      if (!request && elapsed >= socialRetryAt && needs.company >= SIM_PROFILES[id].socialAt && invite('table')) return;
      if (!request && needs.rest >= SIM_PROFILES[id].restAt) {
        const rest = restRoute(id, sheltered ? 'indoors' : undefined, controller.state);
        if (rest.length) { configure(rest); return; }
      }
      const urgentTask = urgentActivity();
      const urgent = urgentTask && !(sheltered && simsOutdoorLeisure(urgentTask)) ? chores(urgentTask, id) : [];
      if (urgent.length) {
        configure(urgent);
        return;
      }
      for (const activity of leisureCycle(sheltered)) {
        step = (cycle.indexOf(activity) + 1) % cycle.length;
        if (activity === 'garden') {
          try {
            getZoneDestination(activity, id, controller.state);
          } catch (error) {
            if (error instanceof NavigationBlockedError) continue;
            throw error;
          }
          configure([{ type: 'MOVE_TO', targetZoneId: activity }]);
          return;
        }
        if ((morning.applies(phase) && isMorningChore(activity, hasShower())) || !kitchenChoreNeeded(household, activity)
          || (duoScenes.preparingMeal && hygieneResource(activity) === SIMS_KITCHEN_RESOURCE)
          || (activity === 'dishes' && mealService.handlesDishes())) continue;
        const route = chores(activity, id);
        if (route.length) { configure(route); return; }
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
      const phase = simsDayPhase();
      elapsed += delta;
      const request = commands.head(id);
      const urgentApproach = request?.phase === 'running' && direct && needs.toilet >= URGENT_TOILET_NEED;
      if ((request?.phase === 'cancelling' || urgentApproach) && !duo.scene && controller.getStatus() === 'MOVING') {
        if (urgentApproach) {
          direct = undefined;
          commands.phase(id, request.id, 'paused');
        }
        wait();
      }
      if (knownCommand !== request?.id || request?.phase === 'cancelling' || request?.phase === 'cancelled') {
        furnitureQueue.cancel(id);
        invitedWait = undefined;
      }
      knownCommand = request?.id;
      tickNeeds(needs, delta, phase.night, sleeping ? sleepRestRecovery(delta) : undefined, id);
      if (Math.floor(elapsed) !== needsSecond) {
        needsSecond = Math.floor(elapsed);
        checkpoint.record(id, needs, controller, morning.snapshot());
        const urgent = urgentActivity();
        const sheltered = simsSeekShelter();
        const available = (candidate: string) => !sheltered || !simsOutdoorLeisure(candidate);
        routinePreview = (urgent && available(urgent) ? urgent : undefined)
          ?? morning.tasks(phase, hasShower()).find(available) ?? leisureCycle(sheltered)[0];
        onNeeds(id, { ...needs });
      }
      if (sleeping) {
        const wakeEarly = checkpoint.stabilizing || commands.head(id)?.phase === 'waiting' || duoScenes.hasIncomingRequest(id);
        const frame = domestic.update(delta, wakeEarly);
        if (frame) {
          cameraState.positions[id].anim = frame.animation;
          activity = { status: frame.status, reason: frame.reason };
          return;
        }
        sleeping = false;
        lastSleepDay = applySleepOutcome(domestic.takeSleepOutcome(), needs, lastSleepDay, () => moods.set(id, 'relaxed'));
        active = idle.reset().play();
        mixer.update(0);
      }
      if (controller.hasResolvedSpawn && ['FINISHED', 'BLOCKED'].includes(controller.getStatus())) {
        try { choose(); }
        catch (error) {
          if (error instanceof NavigationPending) { activity = { status: 'waiting', reason: error.job.description }; return; }
          if (!(error instanceof NavigationBlockedError)) throw error;
          wait(error.message);
        }
      }
      if (checkpoint.isHeld(id)) return;
      const { x, z } = controller.state;
      const state = controller.update(delta);
      if (!controller.hasResolvedSpawn) { activity = simsActivity('loading', controller); return; }
      const distance = Math.hypot(x - state.x, z - state.z);
      const sceneFrame = duo.frame(state.animation, controller.getStatus() === 'INTERACTING');
      const held = sceneFrame?.time === null;
      if (sceneFrame && !held) intermission.duringConversation();
      const frame = hygiene.sample(held ? '' : sceneFrame?.animation ?? state.animation);
      const entry = state.animation === entryId;
      const exit = state.animation === exitId;
      const action = entry ? (posture === 'table' || posture === 'chair' || posture === 'upright' ? tableSit : posture === 'toilet' ? toiletSit : sit)
        : exit ? (posture === 'table' || posture === 'chair' || posture === 'upright' ? tableRise : posture === 'toilet' ? toiletRise : rise)
        : held || sceneFrame?.pose ? sceneFrame.seated ? tableSeated : idle
          : frame?.action ?? sharedActions.get(sceneFrame?.animation ?? state.animation) ?? (state.animation === SIMS_SEAT_IDLE ? tableSeated : state.animation === WALK && distance > 0 ? walk : idle);
      if (active !== action) {
        action.reset().play();
        active.crossFadeTo(action, 0.15, false);
        active = action;
        activeCycle = state.animationCycle ?? 0;
      } else if (activeCycle !== (state.animationCycle ?? 0)) {
        action.reset().play();
        activeCycle = state.animationCycle ?? 0;
      }
      walk.setEffectiveTimeScale(walkTimeScale(distance, delta, speed));
      const syncTime = sceneFrame?.pose ? undefined : sceneFrame?.time;
      action.paused = syncTime != null || Boolean(state.animationPaused);
      if (sceneFrame && syncTime != null) action.time = sceneFrame.clipTime(action.getClip().duration);
      mixer.update(delta);
      if (frame) hygiene.updateAppliance(action);
      const clip = action.getClip().name;
      const duration = action.getClip().duration;
      const finished = (!frame || frame.final) && action.time >= duration;
      if (sceneFrame && !held && finished) sceneFrame.played();
      if (frame || entry || exit || sceneFrame) {
        controller.reportAnimationPlayback(state.animation, Math.min(1, action.time / duration), sceneFrame?.complete ?? finished);
      }
      if (finished && !sceneFrame) {
        morning.observe(clip, phase);
        observeSimsCleaning(household, clip, controller.currentObject?.slotId);
        observeMealToiletBreak(meal, clip);
        if (direct?.clip === clip) direct.done = true;
        if (meal?.playing && clip === mealCompletionClip(meal.steps[meal.step]) && controller.isFinalRepeat()) {
          if (!meal.completed && meal.steps[meal.step] === 'eat') moods.set(id, 'satisfied');
          meal.completed = true;
        }
        satisfyNeeds(needs, clip, id);
      }
      const sofaWeight = posture === 'sofa' ? loungeWeight(action, entry, exit, Boolean(frame?.status === 'lounge'
        || frame?.status === 'nap' || frame?.status === 'sunbathe' || frame?.status === 'loungeDrink')) : 0;
      const tableTurn = posture === 'table' ? loungeWeight(action, entry, exit, Boolean(frame || sceneFrame))
        * tableSide(duo.seat ?? meal?.seat ?? preferredTableSeat(id)) * Math.PI / 2 : 0;
      const sitting = state.animation === SIMS_SEAT_IDLE && controller.getStatus() === 'INTERACTING';
      if (sitting && direct?.clip === SIMS_SEAT_IDLE) direct.done = true;
      if (upright && exit && !isCarePose(duo.scene?.kind)) needs.rest = 0;
      seatedWeight = upright ? loungeWeight(action, entry, exit, sitting || Boolean(frame || sceneFrame?.seated)) : 0;
      const uplift = (upright?.rise ?? 0) * seatedWeight;
      body.position.set(state.x, state.y + uplift + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * 100), state.z);
      body.rotation.y = state.rotY + sofaWeight * LOUNGE_YAW_OFFSET + tableTurn;
      const finishedRest = exit && finished && (posture === 'sofa' || controller.currentInstruction?.animation === SIMS_SEAT_IDLE);
      if (finishedRest && !rested) {
        needs.rest = 0;
        moods.set(id, 'relaxed');
      }
      rested = finishedRest;
      body.visible = true;
      cameraState.positions[id] = { x: state.x, y: state.y, z: state.z, yaw: body.rotation.y, anim: clip };
      const status = frame?.status ?? (entry ? 'sitting-down' : exit ? 'standing-up' : sceneFrame && !held ? careStatus(duo.scene!.kind)
        : action === tableSeated ? 'seated'
        : distance > 0 ? 'walking' : controller.getStatus() === 'BLOCKED' ? 'blocked'
          : 'waiting');
      activity = simsActivity(status, controller, sceneFrame && (held || sceneFrame.waitingForDiners) && !sceneFrame.complete ? simsDuoWait(id, duo.scene)
        : status === 'waiting' ? furnitureQueue.getWait(id) ?? invitedWait : status === 'seated' ? invitedWait : undefined);
      if (clearingKitchen && activity.status === 'walking') activity.reason = KITCHEN_CLEARANCE_REASON;
      if (activity.status === 'walking' && controller.currentInstruction?.targetZoneId === 'living' && simsNeedsShelter(state)) activity.reason = SIMS_SHELTER_REASON;
      props.current = duoMealProps(duo.scene, id, clip, controller.currentInstruction) ?? (mealWork.carriesPlate(controller.currentInstruction)
        ? { plate: 'hand', eaten: true } : mealProps(meal, active));
      if (state.animation === DOMESTIC_WAIT && plan) {
        body.rotation.y = plan.yaw;
        controller.setRotation(plan.yaw);
        domestic.start(plan);
        plan = undefined;
        sleeping = true;
      }
    };
    const advance = tick.current;
    tick.current = delta => {
      objectContacts.restore();
      markers.current.visible = false;
      const selected = cameraState.animalTarget === id;
      const frozen = selected && controls.current.paused;
      if (!frozen) {
        advance(delta);
        checkpoint.captureBlock(id, controller);
      }
      const next = nextSimsActivity(id, commands.head(id), meal, duoScenes.current, () => routinePreview);
      const reason = frozen ? 'Pose figée' : mealWork.reason && !activity.navigation ? mealWork.reason
        : activity.reason ?? (meal?.pausedForToilet ? MEAL_TOILET_REASON : undefined);
      onActivity(id, { ...activity, next, reason, navigation: !frozen && activity.navigation });
      if (body.visible && cameraState.positions[id]?.anim === active.getClip().name) {
        objectContacts.apply(active, controls.current, selected && controls.current.show ? show : undefined, seatedWeight);
      }
      staticPose?.update();
      characterPoseRef.current?.();
      camera.update();
    };
    invalidate();
    return () => {
      tick.current = null;
      onActivity(id, SIM_LOADING);
      objectContacts.restore();
      body.visible = false;
      furnitureQueue.cancel(id);
      furnitureQueue.release(id);
      unregisterCare();
      unregister();
      releaseSimsMeal(id, meal, household);
      resetToiletSchedule(id);
      domestic.stop(true);
      disconnect();
      commands.resetActor(id);
      resetAgentDeployment(id);
      removeAgentProfile(id);
      delete cameraState.positions[id];
      cameraRef.current = null;
      camera.dispose();
      detachCheckpoint();
      mixer.stopAllAction();
      mixer.uncacheRoot(driver);
    };
  }, [animations, chairAssets, domesticAssets, domesticData, driver, duoScenes, enabled, furnitureQueue, household, checkpoint, moods, mealService, hugAssets, exerciseAssets, hugData, hygieneAssets, id, invalidate, label, commands, scheduledWait, onNeeds, onActivity, profile, resolvedModelId, source.height, spawnZone, staticPose, supportRig, usesCharacterSkin, visibleSkin, world]);

  useFrame((_, delta) => { if (!checkpoint.restoring) tick.current?.(Math.min(MAX_SIMS_FRAME_DELTA, delta)); }, -1);
  return <>
    <group ref={markers} name={`${id}-furniture-contact`} visible={false}>
      <mesh renderOrder={1}><sphereGeometry args={[2]} /><meshBasicMaterial color="#22d3ee" depthTest={false} depthWrite={false} /></mesh>
      <mesh renderOrder={1}><octahedronGeometry args={[3]} /><meshBasicMaterial color="#fbbf24" depthTest={false} depthWrite={false} wireframe /></mesh>
    </group>
    <SimsaHygieneProps rig={driver} actorId={id} meal={props} />
    <SimsaMealProps world={world} rig={driver} actorId={id} state={props} />
    <group ref={bodyRef} name={label} visible={false} dispose={null}>
      <primitive object={driver}>
        {usesCharacterSkin && (
          <group scale={0.01}>
            <Suspense fallback={null}>
              <NavigationEnabledContext.Provider value={false}>
                <CharacterRuntimeProvider isPreview>
                  <Character
                    key={source.id}
                    {...getStudioCharacterProps(source)}
                    instanceId={`${id}-${source.id}`}
                    previewRig={registerSkin}
                    previewOutfit={laraOutfit}
                    previewHaircut={layers.laraHaircut}
                    previewHairColor={layers.laraHairColor ?? getStudioCharacterProps(source).previewHairColor}
                  />
                </CharacterRuntimeProvider>
              </NavigationEnabledContext.Provider>
            </Suspense>
          </group>
        )}
      </primitive>
      <GroundPoint color="#0058a3" hipsBone={driver.getObjectByName('b__Pelvis__') ?? null} />
    </group>
  </>;
}
