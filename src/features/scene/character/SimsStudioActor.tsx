import { Suspense, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, FileLoader, Vector3, type Group, type Mesh, type Object3D } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Character } from './Character';
import { CharacterRuntimeProvider } from './CharacterRuntimeProvider';
import { getStudioCharacterProps } from './sims4AurigRuntime';
import { bindStudioSkinToAurig, createAurigPoseBinder } from './bindStudioSkinToAurig';
import { getSims4CacheAurigUrl, getSims4CacheObjectUrl, SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { CHARACTERS, findCharacter, isMakeHumanLaraId } from '../characterConfig';
import { normalizeNonLaraCharacterMaterials } from '../characterParts';
import { isOnePieceTop } from './laraOutfits';
import type { PreviewOutfit } from './characterTypes';
import { useSceneStore } from '../store/useSceneStore';
import { cameraState } from '../cameraState';
import { bindSimsCamera } from './simsCamera';
import { useGLTFClone } from '../useGLTFClone';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { enableAnimatedFrustumCulling } from '../utils/animatedFrustumCulling';
import { createAgentController, resetAgentDeployment } from '../ai/agentController';
import type { AgentInstruction } from '../ai/aiTypes';
import { SpatialZoneManager } from '../ai/SpatialZone';
import { NavigationEnabledContext, useNavigationEnabled } from '../ai/navigation/NavigationContext';
import { getWalkableGroundY } from '../ai/navigation/groundElevation';
import { getZoneDestination } from '../ai/navigation/destinations';
import { removeAgentProfile, setAgentProfile, getAgentProfile } from '../ai/navigation/obstacles';
import { measureHumanProfile } from '../ai/navigation/profiles';
import { getNavigationGraph, NavigationBlockedError } from '../ai/navigation/service';
import { NavigationPending } from '../ai/navigation/navigationScope';
import { bindSimsStairs, bindSimsWalkStyles, measureWalkCycleSpeed, SIMS_STAIR_CLIPS, SIMS_WALK_STYLES } from './walkCadence';
import { createInteractionPlayback, INTERACTION_CLIPS, interactionResource, interactionRoute, interactionTarget, type InteractionActivity } from './simsInteractions';
import { SimsInteractionProps } from './SimsInteractionProps';
import { GroundPoint } from './GroundPoint';
import { SimsaMealProps, type MealProps } from './SimsaMealProps';
import { applySleepOutcome, createDomesticPlayer, domesticClipNames, domesticRoute, DOMESTIC_MANIFEST, DOMESTIC_WAIT, type DomesticManifest, type DomesticPlan } from './simsaDomestic';
import { sleepRestRecovery } from '../simulationTime';
import { MAX_SIMS_FRAME_DELTA, SIM_PROFILES, type ExtraSim, type StudioSimId } from './simsProfiles';
import { simsDayPhase } from './simsDayPhase';
import { SIMS_SHELTER_REASON, simsNeedsShelter, simsOutdoorLeisure, simsSeekShelter, simsShelterRoute } from './simsComfort';

import type { FurnitureContacts } from './simsFurnitureContacts';
import { CHAIR_CLIPS, createNeeds, finishMealStep, MEAL_TOILET_REASON, mealCompletionClip, mealProps, observeMealToiletBreak, observeSimsCleaning, kitchenChoreNeeded, releaseSimsMeal, reserveMealStep, restoreSimsMeal, satisfyNeeds, startSimsMeal, tickNeeds, TOILET_NEED_THRESHOLD, tryMealToiletBreak, URGENT_TOILET_NEED, type MealProgress, type Needs } from './simsaLife';
import { resetToiletSchedule } from './simsToilet';
import { isMealCommand, isRestCommand, isSimsDuo, type SimsCommandQueue, type SimsCommandRequest, type SimsDuoKind } from './simsaCommands';
import { resolveSmartObjectCommand } from './simsSmartObject';
import type { SimsHousehold } from './simsHousehold';
import { createSimsMorning, isMorningChore } from './simsMorning';
import { bindSimsDuoActor, duoMealProps, requestedGuests, type createSimsDuoScenes } from './simsDuoScenes';
import { bindSimsCareRig, careStatus, completeSimsScene, isCarePose, SIMS_EXERCISE_CLIP } from './simsCare';
import { SIMS_KITCHEN_RESOURCE, type createSimsFurnitureQueue } from './simsFurnitureQueue';
import { SIMS4_HUG_MANIFEST, hugClipNames, SEATED_HUG_PAIRS, type Sims4HugManifest } from '../../sims4-comparison/sims4Hug';

import type { SimsMoodState } from './simsMoods';
import { restoreSimsActor, type SimsDayCheckpoint } from './simsDayCheckpoint';
import { restRoute, SIMS_SEAT_IDLE } from './simsSeating';
import { createSeatedIdlePlayback } from './simsSeatedAnimations';
import { bindSeatedHugAction, bindSimsPostureActions, createSimsPostureClips, createSimsPostureDriver, transitionPostureAction } from './simsActorPostures';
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
  const { id, label, spawnZone } = actor;
  const nativeGlbPath = 'glbPath' in actor ? actor.glbPath : undefined;
  const nativeHeight = 'height' in actor ? actor.height : undefined;
  const resolvedModelId = modelId ?? ('model' in actor ? actor.model : id);
  const source = nativeGlbPath ? undefined : (findCharacter(resolvedModelId) ?? CHARACTERS.find(item => item.id === resolvedModelId)!);
  const actorHeight = nativeHeight ?? source!.height;
  const usesCharacterSkin = !nativeGlbPath && resolvedModelId !== 'mannequin';
  const { scene: template } = useGLTFClone(nativeGlbPath ?? SIMS4_REAL_SIM_GLB_PATH);
  const { scene: supportTemplate } = useGLTFClone(SIMS4_REAL_SIM_GLB_PATH);
  const { scene: skin } = useGLTFClone(nativeGlbPath || usesCharacterSkin ? SIMS4_REAL_SIM_GLB_PATH : `/${source!.path}`, !nativeGlbPath && !usesCharacterSkin);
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
    if (!source || !isMakeHumanLaraId(source.id)) return base;
    return {
      ...base,
      laraTop: layers.laraTop === 'native' ? 'tank-rib' : layers.laraTop === 'bikini' ? 'bikini-red' : layers.laraTop,
      laraBottom: layers.laraBottom === 'native' ? (isOnePieceTop(layers.laraTop) ? 'none' : 'legging')
        : layers.laraBottom === 'bikini' ? 'bikini-slip-sol-high' : layers.laraBottom,
    };
  }, [layers.accessories, layers.characterWireframe, layers.laraBottom, layers.laraGlasses, layers.laraHoodieZip, layers.laraNeckBandana, layers.laraPistols, layers.laraShoes, layers.laraSneakers, layers.laraSocks, layers.laraTop, layers.laraWristBandana, source]);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const interactionAssets = useGLTF(INTERACTION_CLIPS.map(getSims4CacheAurigUrl));
  const { scene: phone } = useGLTFClone(getSims4CacheObjectUrl('phone'));
  const stairAssets = useGLTF(Object.keys(SIMS_STAIR_CLIPS).map(getSims4CacheAurigUrl));
  const walkAssets = useGLTF(SIMS_WALK_STYLES.map(getSims4CacheAurigUrl));
  const chairAssets = useGLTF(CHAIR_CLIPS.map(getSims4CacheAurigUrl));
  const hugJson = useLoader(FileLoader, SIMS4_HUG_MANIFEST);
  const hugData = useMemo(() => JSON.parse(hugJson as string) as Sims4HugManifest, [hugJson]);
  const seatedHugAssets = useGLTF(SEATED_HUG_PAIRS.flat().map(getSims4CacheAurigUrl));
  const hugAssets = useGLTF(hugClipNames(hugData).map(getSims4CacheAurigUrl));
  const exerciseAssets = useGLTF(Object.values(SIMS_EXERCISE_CLIP).map(getSims4CacheAurigUrl));
  const domesticJson = useLoader(FileLoader, DOMESTIC_MANIFEST);
  const domesticData = useMemo(() => JSON.parse(domesticJson as string) as DomesticManifest, [domesticJson]);
  const domesticAssets = useGLTF(domesticClipNames(domesticData).map(getSims4CacheAurigUrl));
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
    const profile = measureHumanProfile(driver, actorHeight);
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
    } else if (!nativeGlbPath) {
      visibleSkin = clone(skin) as Group;
      normalizeNonLaraCharacterMaterials(visibleSkin, resolvedModelId);
      staticPose = bindStudioSkinToAurig(visibleSkin, driver, false, actorHeight / 100, false);
    }
    driver.scale.setScalar(100);
    driver.updateMatrixWorld(true);
    // SkeletonUtils.clone copies the cached sphere, but drops the live bounds getter.
    (visibleSkin ?? driver).traverse(node => {
      if ((node as Mesh).isMesh) enableAnimatedFrustumCulling(node as Mesh);
    });
    const supportRig = clone(supportTemplate) as Group;
    supportRig.scale.setScalar(100);
    return { driver, staticPose, bindPreviewRig, profile, supportRig, visibleSkin };
  }, [template, supportTemplate, skin, nativeGlbPath, usesCharacterSkin, actorHeight, resolvedModelId]);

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
    const minFootY = nativeGlbPath ? 0 : Math.max(0, (actorHeight - 165) * 0.52) + (usesCharacterSkin ? 3 : 0);
    const objectContacts = bindObjectContacts(world, driver, body, resolvedModelId, minFootY);
    const show = (point: Vector3 | null, target: Vector3) => {
      markers.current.visible = true;
      markers.current.children[0].visible = point !== null;
      if (point) markers.current.children[0].position.copy(point);
      markers.current.children[1].position.copy(target);
    };
    const camera = bindSimsCamera(id, driver, body, actorHeight, nativeGlbPath ? driver : usesCharacterSkin ? skinRef.current : visibleSkin);
    cameraRef.current = camera;
    const mixer = new AnimationMixer(driver);
    const walk = mixer.clipAction(walkClip);
    const walkingStyle = bindSimsWalkStyles(mixer, supportRig, walkAssets.flatMap(asset => asset.animations), walk);
    const stairs = bindSimsStairs(mixer, stairAssets.flatMap(asset => asset.animations));
    let lastWalk = walk;
    const sharedActions = new Map([...hugAssets, ...exerciseAssets].map(({ animations: [clip] }) => [clip.name, mixer.clipAction(clip)]));
    const idle = mixer.clipAction(idleClip).play();
    const interactions = createInteractionPlayback(mixer, interactionAssets.flatMap(asset => asset.animations));
    const seatedIdle = createSeatedIdlePlayback(mixer, interactions.getClip, driver, phone);
    const postureClips = createSimsPostureClips(interactions, chairAssets, driver);
    const postureActions = bindSimsPostureActions(mixer, driver, idleClip, postureClips);
    for (const { animations: [clip] } of seatedHugAssets) {
      sharedActions.set(clip.name, bindSeatedHugAction(mixer, clip, postureClips.seatedClip));
    }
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
    const postures = createSimsPostureDriver({
      actorId: id, world, rig: driver, agent: controller, scale: 100,
      clips: postureClips, actions: postureActions, idle, walk, seatedIdle,
    });
    const configure = (scenario: AgentInstruction[]) => postures.configureRoute(scenario);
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
    const cycle = [...new Set([SIM_PROFILES[id].leisure, 'computer', 'teeth', 'lounge', 'cleanCounter', 'bath', 'dishes', 'cleanSink', 'cleanBasin', 'garden'] as const)];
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
    const chores = (activity: InteractionActivity, actor: StudioSimId, wait = false) => furnitureQueue.take(actor,
      interactionResource(activity), () => interactionRoute(activity, actor, hasShower()), wait, interactionTarget(activity));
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
    const unregisterHugs = duoScenes.spontaneous.register(id, {
      agent: controller,
      available(seated) {
        const request = commands.head(id);
        const conversation = seated && request?.phase === 'running' && request.id === duo.scene?.request?.id;
        return enabled && !checkpoint.reviewing && !checkpoint.isHeld(id)
          && !(cameraState.animalTarget === id && controls.current.paused)
          && !sleeping && !plan && !meal && !mealWork.active && !direct && !clearingKitchen
          && needs.toilet < URGENT_TOILET_NEED && !duoScenes.hasIncomingRequest(id, seated ? duo.scene?.request?.id : undefined)
          && (!duoScenes.current?.places.has(id) || seated)
          && (!request || request.phase === 'done' || request.phase === 'cancelled' || conversation);
      },
      seat: () => controller.getStatus() === 'INTERACTING'
        ? duoScenes.spontaneousSeat(id, controller.currentInstruction, controller.interactionSecondsRemaining) : undefined,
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
        () => chores('dishes', id, true), configure, !checkpoint.stabilizing, controller.state)) return;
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
              if (interactionRoute('fridge', id, false).length) meal = duoScenes.startMeal(id, 'breakfast');
              break;
            }
            if (simsSeekShelter() && simsOutdoorLeisure(task)) continue;
            const route = chores(task, id);
            if (route.length) { configure(route); return; }
          }
        } else if (!phase.night && needs.hunger >= 0.5 && interactionRoute('fridge', id, false).length) {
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
        const rest = restRoute(id, undefined, controller.state, sheltered);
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
          || (duoScenes.preparingMeal && interactionResource(activity) === SIMS_KITCHEN_RESOURCE)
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
      if (controller.hasResolvedSpawn && !controller.passingHug && ['FINISHED', 'BLOCKED'].includes(controller.getStatus())) {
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
      const standingHug = duoScenes.spontaneous.standingFrame(id);
      const embrace = controller.getStatus() === 'INTERACTING' ? duoScenes.spontaneous.seated : undefined;
      const seatedHugClip = embrace?.clips[embrace.pair.indexOf(id)];
      const seatedHug = Boolean(seatedHugClip);
      const held = sceneFrame?.time === null;
      if (sceneFrame && !held) intermission.duringConversation();
      const frame = interactions.sample(held ? '' : sceneFrame?.animation ?? state.animation, sceneFrame?.conversationTurn);
      let { action, entry, exit } = postures.resolveAction(
        state.animation, state.animation === WALK && distance > 0, standingHug ?? sceneFrame, frame, sharedActions, seatedHugClip,
      );
      const stride = walkingStyle(controller.currentInstruction, state.animation === WALK ? distance : 0, delta);
      const stair = stairs.sample(action === walk, getWalkableGroundY(state.x, state.z) - getWalkableGroundY(x, z));
      if (action === walk) action = stair ?? stride;
      if (active !== action) {
        active = transitionPostureAction(active, action, 0.15, postureActions, idle, action === (stair ?? stride) ? action : lastWalk);
        activeCycle = state.animationCycle ?? 0;
      } else if (activeCycle !== (state.animationCycle ?? 0)) {
        action.reset().play();
        activeCycle = state.animationCycle ?? 0;
      }
      lastWalk = stair ?? stride;
      const syncTime = seatedHug ? embrace!.time : standingHug ? standingHug.time : sceneFrame?.pose || seatedHug ? undefined : sceneFrame?.time;
      action.paused = syncTime != null || Boolean(state.animationPaused);
      if (syncTime != null) action.time = sceneFrame && !seatedHug
        ? sceneFrame.clipTime(action.getClip().duration) : Math.min(syncTime, action.getClip().duration);
      mixer.update(delta);
      if (frame) interactions.updateAppliance(action);
      const clip = action.getClip().name;
      const duration = action.getClip().duration;
      const finished = (!frame || frame.final) && action.time >= duration;
      if (sceneFrame && !held && !seatedHug && finished) sceneFrame.played();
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
      const { sitting } = postures.applyTransform({
        body, state, action, entry, exit, elevationOffset: stairs.heightOffset(action),
        interactionActive: Boolean(frame),
        inScene: Boolean(sceneFrame),
        sceneSeated: sceneFrame?.seated,
        seat: duo.seat ?? meal?.seat,
      });
      if (sitting && direct?.clip === SIMS_SEAT_IDLE) direct.done = true;
      if (postures.upright && exit && !isCarePose(duo.scene?.kind)) needs.rest = 0;
      const finishedRest = exit && finished && (postures.isUsingSofa || controller.currentInstruction?.animation === SIMS_SEAT_IDLE);
      if (finishedRest && !rested) {
        needs.rest = 0;
        moods.set(id, 'relaxed');
      }
      rested = finishedRest;
      const status = seatedHug ? 'comfortHug' : standingHug?.time != null ? 'hugging'
        : frame?.status ?? (entry ? 'sitting-down' : exit ? 'standing-up' : sceneFrame && !held ? careStatus(duo.scene!.kind)
        : sitting || held && sceneFrame?.seated ? 'seated'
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
        objectContacts.apply(active, controls.current, selected && controls.current.show ? show : undefined,
          postures.seatedWeight, postures.upright?.feet, postures.seatFloorContact);
      }
      staticPose?.update();
      characterPoseRef.current?.();
      camera.update();
    };
    invalidate();
    return () => {
      tick.current = null;
      seatedIdle.stop();
      onActivity(id, SIM_LOADING);
      objectContacts.restore();
      body.visible = false;
      furnitureQueue.cancel(id);
      furnitureQueue.release(id);
      unregisterCare();
      unregisterHugs();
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
  }, [animations, chairAssets, walkAssets, stairAssets, domesticAssets, domesticData, driver, duoScenes, enabled, furnitureQueue, household, checkpoint, moods, mealService, hugAssets, seatedHugAssets, exerciseAssets, hugData, interactionAssets, phone, id, invalidate, label, commands, scheduledWait, onNeeds, onActivity, profile, resolvedModelId, actorHeight, nativeGlbPath, spawnZone, staticPose, supportRig, usesCharacterSkin, visibleSkin, world]);

  useFrame((_, delta) => { if (!checkpoint.restoring) tick.current?.(Math.min(MAX_SIMS_FRAME_DELTA, delta)); }, -1);
  return <>
    <group ref={markers} name={`${id}-furniture-contact`} visible={false}>
      <mesh renderOrder={1}><sphereGeometry args={[2]} /><meshBasicMaterial color="#22d3ee" depthTest={false} depthWrite={false} /></mesh>
      <mesh renderOrder={1}><octahedronGeometry args={[3]} /><meshBasicMaterial color="#fbbf24" depthTest={false} depthWrite={false} wireframe /></mesh>
    </group>
    <SimsInteractionProps rig={driver} actorId={id} meal={props} />
    <SimsaMealProps world={world} rig={driver} actorId={id} state={props} />
    <group ref={bodyRef} name={label} visible={false} dispose={null}>
      <primitive object={driver}>
        {usesCharacterSkin && source && (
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
