import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, FileLoader, Vector3, type AnimationAction, type Group, type Object3D } from 'three';
import { getSims4CacheAurigUrl, getSims4CacheObjectUrl, SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { createAgentController, resetAgentDeployment } from '../ai/agentController';
import type { AgentInstruction } from '../ai/aiTypes';
import { measureHumanProfile } from '../ai/navigation/profiles';
import { furnitureObstacles, getAgentProfile, removeAgentProfile, setAgentProfile } from '../ai/navigation/obstacles';
import { useNavigationEnabled } from '../ai/navigation/NavigationContext';
import { getWalkableGroundY } from '../ai/navigation/groundElevation';
import { getZoneDestination } from '../ai/navigation/destinations';
import { cameraState } from '../cameraState';
import { bindSimsCamera } from './simsCamera';
import { useGLTFClone } from '../useGLTFClone';
import { glbLocalBBox } from '../glbUtils';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { bindSimsStairs, bindSimsWalkStyles, measureWalkCycleSpeed, SIMS_STAIR_CLIPS, SIMS_WALK_STYLES } from './walkCadence';
import { getNavigationGraph } from '../ai/navigation/service';
import { NavigationPending } from '../ai/navigation/navigationScope';
import { SIMS4_HUG_MANIFEST, hugClipNames, SEATED_HUG_PAIRS, type HugControls, type Sims4HugManifest } from '../../sims4-comparison/sims4Hug';
import { applySleepOutcome, canSleepDuringRound, createDomesticPlayer, domesticClipNames, domesticRoute, DOMESTIC_MANIFEST, DOMESTIC_WAIT, type DomesticManifest, type DomesticPlan } from './simsaDomestic';
import { sleepRestRecovery } from '../simulationTime';
import { OccupancyManager } from '../ai/occupancyManager';
import { createInteractionPlayback, INTERACTION_CLIPS, interactionResource, interactionRoute, interactionTarget, type InteractionActivity } from './simsInteractions';
import { SimsInteractionProps } from './SimsInteractionProps';
import { GroundPoint } from './GroundPoint';

import { isMealCommand, isRestCommand, isSimsDuo, type SimsActor, type SimsCommandQueue, type SimsCommandRequest, type SimsDuoKind } from './simsaCommands';
import { resolveSmartObjectCommand } from './simsSmartObject';

import type { SimsMoodState } from './simsMoods';
import { restoreSimsActor, type SimsDayCheckpoint } from './simsDayCheckpoint';
import { restRoute, SIMS_SEAT_IDLE } from './simsSeating';
import { createSeatedIdlePlayback } from './simsSeatedAnimations';
import { bindSeatedHugAction, bindSimsPostureActions, createSimsPostureClips, createSimsPostureDriver, transitionPostureAction } from './simsActorPostures';
import { bindSimsMealWork, type SimsMealService } from './simsMealService';
import { createSimsGroupIntermission } from './simsGroupIntermission';
import { bindObjectContacts } from './simsaObjectContacts';
import { kitchenClearanceRoute, KITCHEN_CLEARANCE_REASON } from './simsKitchenPassage';
import { SIM_LOADING, SIMS_WAIT_ON_SEAT, simsActivity, simsBetweenActions, simsDuoWait, type SimsActivity, type SimsActivityListener, type SimsActivityStatus } from './simsActivity';
import { nextSimsActivity } from './simsNextActivity';

import { activityNeed, CHAIR_CLIPS, createNeeds, finishMealStep, MEAL_TOILET_REASON, mealCompletionClip, mealProps, observeMealToiletBreak, observeSimsCleaning, kitchenChoreNeeded, releaseSimsMeal, reserveMealStep, restoreSimsMeal, satisfyNeeds, startSimsMeal, tickNeeds, TOILET_NEED_THRESHOLD, tryMealToiletBreak, URGENT_TOILET_NEED, type MealProgress, type Need, type Needs } from './simsaLife';
import { resetToiletSchedule } from './simsToilet';
import type { SimsHousehold } from './simsHousehold';
import { createSimsMorning, isMorningChore } from './simsMorning';

import { SimsaMealProps, type MealProps } from './SimsaMealProps';

import { EXTRA_SIMS, MAX_SIMS_FRAME_DELTA, SIM_PROFILES, type StudioSimId } from './simsProfiles';
import { simsDayPhase } from './simsDayPhase';
import { SIMS_SHELTER_REASON, simsNeedsShelter, simsOutdoorLeisure, simsSeekShelter, simsShelterRoute } from './simsComfort';
import { bindSimsDuoActor, duoMealProps, requestedGuests, type createSimsDuoScenes } from './simsDuoScenes';
import { bindSimsCareRig, careStatus, completeSimsScene, isCarePose, SIMS_EXERCISE_CLIP } from './simsCare';
import { SIMS_KITCHEN_RESOURCE, type createSimsFurnitureQueue } from './simsFurnitureQueue';

import type { FurnitureContacts } from './simsFurnitureContacts';

const ID = 'simsa';
const IDLE = 'idle_standing';
const WALK = 'walk_female';
const CENTIMETRES_PER_METRE = 100;
const PAUSE_SECONDS = 2;
const BLEND_SECONDS = 0.15;
const CHAIR = 'chair-office';
const START: AgentInstruction[] = [{ type: 'MOVE_TO', targetZoneId: 'living' }];
const GARDEN: AgentInstruction = { type: 'MOVE_TO', targetZoneId: 'garden' };
const ACTIVITY_INTERVALS = {
  bath: 175, cleanSink: 125, cleanBasin: 135, cleanCounter: 145, oven: 155, freezer: 170, fridge: 165,
  cup: 45, mirror: 130, computer: 60, lounge: 60, teeth: 150, toilet: 0, shower: 180, dishes: 120, sleep: 90, chair: 25, garden: 30,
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

export function Simsa({ onStatus, hugControls, commands, onNeeds, onActivity, furnitureContacts, duoScenes, furnitureQueue, household, checkpoint, moods, mealService, scheduledWait }: {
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
}) {
  const { scene } = useGLTFClone(SIMS4_REAL_SIM_GLB_PATH);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const stairAssets = useGLTF(Object.keys(SIMS_STAIR_CLIPS).map(getSims4CacheAurigUrl));
  const walkAssets = useGLTF(SIMS_WALK_STYLES.map(getSims4CacheAurigUrl));
  const chairAssets = useGLTF(CHAIR_CLIPS.map(getSims4CacheAurigUrl));
  const interactionAssets = useGLTF(INTERACTION_CLIPS.map(getSims4CacheAurigUrl));
  const { scene: phone } = useGLTFClone(getSims4CacheObjectUrl('phone'));
  const hugJson = useLoader(FileLoader, SIMS4_HUG_MANIFEST);
  const hugData = useMemo(() => JSON.parse(hugJson as string) as Sims4HugManifest, [hugJson]);
  const seatedHugAssets = useGLTF(SEATED_HUG_PAIRS.flat().map(getSims4CacheAurigUrl));
  const hugAssets = useGLTF(hugClipNames(hugData).map(getSims4CacheAurigUrl));
  const friendlyClips = useMemo(() => ({
    hug: hugData, duration: Math.max(...hugAssets.slice(0, 2).map(asset => asset.animations[0].duration)),
    variants: hugData.variants.map((hug, index) => ({ hug,
      duration: Math.max(...hugAssets.slice(2 + index * 2, 4 + index * 2).map(asset => asset.animations[0].duration)),
    })),
  }), [hugData, hugAssets]);
  const exerciseAssets = useGLTF(Object.values(SIMS_EXERCISE_CLIP).map(getSims4CacheAurigUrl));
  const domesticJson = useLoader(FileLoader, DOMESTIC_MANIFEST);
  const domesticData = useMemo(() => JSON.parse(domesticJson as string) as DomesticManifest, [domesticJson]);
  const domesticAssets = useGLTF(domesticClipNames(domesticData).map(getSims4CacheAurigUrl));
  const group = useRef<Group>(null);
  const furnitureMarkers = useRef<Group>(null!);
  const furniture = useRef(furnitureContacts);
  furniture.current = furnitureContacts;
  const simsaMealProps = useRef<MealProps>({});
  const controls = useRef(hugControls);
  controls.current = hugControls;
  const invalidate = useThree(state => state.invalidate);
  const world = useThree(state => state.scene);
  const navigationEnabled = useNavigationEnabled();
  const tick = useRef<((delta: number) => void) | null>(null);

  useLayoutEffect(() => {
    const body = group.current!;
    if (!navigationEnabled) return;
    const walkClip = animations.find(clip => clip.name === WALK);
    const idleClip = animations.find(clip => clip.name === IDLE);
    if (!walkClip || !idleClip) throw new Error('Clips de locomotion auRig introuvables');

    const height = measureSimHeight(scene, CENTIMETRES_PER_METRE);
    const cycleSpeed = measureWalkCycleSpeed(walkClip, scene);
    setAgentProfile(ID, measureHumanProfile(scene, height));
    const mixer = new AnimationMixer(scene);
    const sharedClips = [...hugAssets, ...exerciseAssets].map(asset => asset.animations[0]);
    const duoActions = new Map(sharedClips.map(clip => [clip.name, mixer.clipAction(clip)]));
    const objectContacts = bindObjectContacts(world, scene, body, ID);
    const simsaCamera = bindSimsCamera(ID, scene, body, height);
    const walk = mixer.clipAction(walkClip);
    const walkingStyle = bindSimsWalkStyles(mixer, scene, walkAssets.flatMap(asset => asset.animations), walk);
    const stairs = bindSimsStairs(mixer, stairAssets.flatMap(asset => asset.animations));
    let lastWalk = walk;
    const idle = mixer.clipAction(idleClip);
    const domestic = createDomesticPlayer(world, scene, mixer, domesticData, [idleClip, ...domesticAssets.flatMap(asset => asset.animations)]);
    const interactions = createInteractionPlayback(mixer, interactionAssets.flatMap(asset => asset.animations));
    const seatedIdle = createSeatedIdlePlayback(mixer, interactions.getClip, scene, phone);
    idle.play();
    const postureClips = createSimsPostureClips(interactions, chairAssets, scene);
    const postureActions = bindSimsPostureActions(mixer, scene, idleClip, postureClips);
    for (const { animations: [clip] } of seatedHugAssets) {
      duoActions.set(clip.name, bindSeatedHugAction(mixer, clip, postureClips.seatedClip));
    }
    let active: AnimationAction = idle;
    let activeCycle = 0;
    let lastStatus: SimsaStatus = 'loading';
    const activity: Record<SimsActor, SimsActivity> = { [ID]: SIM_LOADING };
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
    const postures = createSimsPostureDriver({
      actorId: ID, world, rig: scene, agent, scale: CENTIMETRES_PER_METRE,
      clips: postureClips, actions: postureActions, idle, walk, seatedIdle,
    });
    const setRoute = (scenario: AgentInstruction[], toiletRoute = false) => postures.configureRoute(scenario, toiletRoute);
    setRoute(first);
    const disconnect = agent.connect();
    onStatus(lastStatus);

    let elapsed = 0;
    const due = { bath: 0, cleanSink: 0, cleanBasin: 0, cleanCounter: 0, oven: 0, freezer: 0, fridge: 0, cup: 0, mirror: 0, computer: 0, lounge: 0, teeth: 0, toilet: 0, shower: 0, dishes: 0, sleep: 0, chair: 0, garden: 0 };
    let domesticPlan: DomesticPlan | undefined;
    let playingDomestic = false;
    let lastSleepDay = 0;

    const canUseChair = (id: string) => [...furnitureObstacles.values()].some(obstacle => obstacle.owner === CHAIR)
      && OccupancyManager.canUseObject(CHAIR, id) && !OccupancyManager.isSlotOccupied(CHAIR, 'sit', id);
    const chairRoute = (): AgentInstruction[] => [{ type: 'USE_OBJECT', smartObjectId: CHAIR, slotId: 'sit', animation: SIMS_SEAT_IDLE,
      duration: 5, skipWhenUnavailable: true }];
    const lives = { [ID]: { ...(checkpoint.actor(ID)?.needs ?? createNeeds(ID)) } };
    let lastNeedsSecond = -1;
    type Meal = MealProgress & { retryAt?: number };
    const meals: Partial<Record<SimsActor, Meal>> = {};
    const detachCheckpoint = ([ID] as const).map(actor => {
      const meal = restoreSimsMeal(actor, checkpoint.actor(actor)?.meal, household);
      if (meal) {
        meals[actor] = meal;
        if (!meal.request) duoScenes.resumeCook(actor);
      }
      return checkpoint.attach(actor);
    });
    lastSleepDay = checkpoint.actor(ID)?.sleepDay ?? 0;
    const mornings = { [ID]: createSimsMorning(ID, checkpoint.actor(ID)?.morning) };
    restoreSimsActor(checkpoint, ID, agent, body, setRoute, IDLE);
    const intermissions = { [ID]: createSimsGroupIntermission(ID, duoScenes, lives[ID]) };
    const mealWork = { [ID]: bindSimsMealWork(ID, mealService, IDLE) };
    const direct: Partial<Record<SimsActor, { request: SimsCommandRequest; completed: boolean; completeOnRouteEnd?: boolean }>> = {};
    const retryAt: Record<SimsActor, number> = { [ID]: 0 };
    const socialRetryAt: Record<SimsActor, number> = { [ID]: 0 };
    const compareActivities = (actor: SimsActor, a: string, b: string) => {
      const first = activityNeed(a), second = activityNeed(b);
      const score = (activity: string, need: Need | undefined) =>
        (need ? lives[actor][need] : 0) + (SIM_PROFILES[actor].leisure === activity ? 0.1 : 0);
      return score(b, second) - score(a, first);
    };
    const simsaActivities = () => moods.leisureOrder(ID, ACTIVITIES
      .filter(activity => due[activity] <= elapsed && (activity !== 'toilet' || lives[ID].toilet >= TOILET_NEED_THRESHOLD))
      .sort((a, b) => compareActivities(ID, a, b) || due[a] - due[b]));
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
      const completed = task.completed || Boolean(task.completeOnRouteEnd && agent.getStatus() === 'FINISHED');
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
    const chores = (activity: InteractionActivity, actor: StudioSimId, wait = false) => furnitureQueue.take(actor,
      interactionResource(activity), () => interactionRoute(activity, actor, hasShower()), wait, interactionTarget(activity));
    const clearingKitchen = { [ID]: false };
    const clearanceFailed = { [ID]: false };
    const clearKitchen = (actor: SimsActor, setScenario: (route: AgentInstruction[]) => void) => {
      if (clearanceFailed[actor]) return false;
      const route = kitchenClearanceRoute(furnitureQueue, actor, agent.state);
      if (!route) return false;
      setScenario(route);
      clearingKitchen[actor] = true;
      return true;
    };
    const duoListeners = ([ID] as const).map(actor => duoScenes.register(actor, () => {
      const request = commands.head(actor);
      return agent.hasResolvedSpawn
        && !(playingDomestic || Boolean(domesticPlan))
        && !meals[actor] && !direct[actor] && !mealWork[actor].active
        && (!request || request.phase === 'done' || request.phase === 'cancelled' || request.phase === 'waiting' && isSimsDuo(request.command));
    }, () => agent.state, () => commands.head(actor), () => lives[actor].hunger,
    () => simsBetweenActions(agent)));
    const careListeners = [duoScenes.registerCareRig(ID, bindSimsCareRig(scene))];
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
    const duos = { [ID]: bindDuo(ID, setRoute) };
    const unregisterHugs = duoScenes.spontaneous.register(ID, {
      agent,
      available(seated) {
        const request = commands.head(ID);
        const conversation = seated && request?.phase === 'running' && request.id === duos[ID].scene?.request?.id;
        return navigationEnabled && !furniture.current.paused && !checkpoint.reviewing && !checkpoint.isHeld(ID)
          && !playingDomestic && !domesticPlan && !meals[ID] && !mealWork[ID].active && !direct[ID] && !clearingKitchen[ID]
          && lives[ID].toilet < URGENT_TOILET_NEED && !duoScenes.hasIncomingRequest(ID, seated ? duos[ID].scene?.request?.id : undefined)
          && (!duoScenes.current?.places.has(ID) || seated)
          && (!request || request.phase === 'done' || request.phase === 'cancelled' || conversation);
      },
      seat: () => agent.getStatus() === 'INTERACTING'
        ? duoScenes.spontaneousSeat(ID, agent.currentInstruction, agent.interactionSecondsRemaining) : undefined,
    });
    const invite = (actor: SimsActor, kind: SimsDuoKind, request?: SimsCommandRequest) => {
      if (!duoScenes.invite(actor, kind, hugData, request)) {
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
              if (interactionRoute('fridge', actor, false).length) meals[actor] = duoScenes.startMeal(actor, 'breakfast');
              break;
            }
            if (simsSeekShelter() && simsOutdoorLeisure(task)) continue;
            const route = chores(task, actor);
            if (route.length) { setScenario(route); return true; }
          }
        } else if (!phase.night && lives[actor].hunger >= 0.5 && interactionRoute('fridge', actor, false).length) {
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
      observeSimsCleaning(household, clip, agent.currentObject?.slotId);
      const task = direct[actor];
      const command = task?.request.command;
      if (task && (command === 'fridge' || command === 'dishes' || command === 'oven' || command === 'shower')
        && clip === mealCompletionClip(command)) task.completed = true;
      const meal = meals[actor];
      observeMealToiletBreak(meal, clip);
      if (meal?.playing && clip === mealCompletionClip(meal.steps[meal.step])
        && agent.isFinalRepeat()) {
        if (!meal.completed && meal.steps[meal.step] === 'eat') moods.set(actor, 'satisfied');
        meal.completed = true;
      }
      satisfyNeeds(lives[actor], clip, actor);
      if (clip === postureClips.loungeRiseClip.name || clip === postureClips.riseClip.name) lives[actor].rest = 0;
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
        const resolved = resolveSmartObjectCommand({
          actor,
          target: request.smartObject,
          hasShower: hasShower(),
          furnitureQueue,
          position: agent.state,
          graph: getNavigationGraph(getAgentProfile(actor)),
          cupPlan: domestic.cupPlan,
          sleepPlan: domestic.sleepPlan,
          domesticRoute,
        });
        if (resolved.kind === 'wait') {
          invitedWait[actor] = { reason: resolved.reason };
          return clearKitchen(actor, setScenario);
        }
        if (resolved.kind === 'domestic') {
          domesticPlan = resolved.plan;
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
      finishDirect(actor);
      settleMeal(actor);
      furnitureQueue.cancel(actor);
      checkpoint.hold(actor, lives[actor], agent, mornings[actor].snapshot(), lastSleepDay, meals[actor]);
      activity[actor] = { status: 'waiting', reason: 'Prêt pour la sauvegarde du foyer' };
      return true;
    };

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
        const rest = restRoute(ID, undefined, agent.state, sheltered);
        if (rest.length) { setRoute(rest); return; }
      }
      const graph = getNavigationGraph(getAgentProfile(ID));
      const start = agent.state;
      const actions = simsaActivities();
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
        } else if (activity === 'garden') {
          setRoute([{ ...GARDEN }]);
        } else {
          if (duoScenes.preparingMeal && interactionResource(activity) === SIMS_KITCHEN_RESOURCE) continue;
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

    const rested: Record<SimsActor, boolean> = { [ID]: false };
    const observeRest = (actor: SimsActor, completed: boolean) => {
      if (completed && !rested[actor]) moods.set(actor, 'relaxed');
      rested[actor] = completed;
    };
    const wakeEarly = (actor: SimsActor) => checkpoint.stabilizing || commands.head(actor)?.phase === 'waiting' || duoScenes.hasIncomingRequest(actor);

    const knownCommands = { [ID]: commands.head(ID)?.id };
    const advance = (delta: number) => {
      if (!cameraState.isSceneLaunched) return;
      elapsed += delta;
      for (const actor of [ID] as const) {
        const request = commands.head(actor);
        const urgentApproach = request?.phase === 'running' && direct[actor] && lives[actor].toilet >= URGENT_TOILET_NEED;
        if ((request?.phase === 'cancelling' || urgentApproach) && !duos[actor].scene && agent.getStatus() === 'MOVING') {
          if (urgentApproach) {
            delete direct[actor];
            commands.phase(actor, request.id, 'paused');
          }
          setRoute([{ type: 'WAIT', animation: IDLE, duration: 0 }]);
        }
        if (knownCommands[actor] !== request?.id || request?.phase === 'cancelling' || request?.phase === 'cancelled') {
          furnitureQueue.cancel(actor);
          delete invitedWait[actor];
        }
        knownCommands[actor] = request?.id;
      }
      const night = simsDayPhase().night;
      const recovery = sleepRestRecovery(delta);
      const sleepingActors = { [ID]: domestic.isSleeping() };
      for (const actor of [ID] as const) {
        if (!checkpoint.isHeld(actor)) tickNeeds(lives[actor], delta, night, sleepingActors[actor] ? recovery : undefined, actor);
      }
      const second = Math.floor(elapsed);
      if (second !== lastNeedsSecond) {
        lastNeedsSecond = second;
        checkpoint.record(ID, lives[ID], agent, mornings[ID].snapshot());
        onNeeds({ [ID]: { ...lives[ID] } });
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
      if (!agent.passingHug && (agent.getStatus() === 'FINISHED' || (agent.getStatus() === 'BLOCKED' && (checkpoint.stabilizing || agent.navigationAbandoned || mealWork[ID].active || clearingKitchen[ID] || duos[ID].scene || commands.head(ID))))) {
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

      const distance = state.animation === WALK ? Math.hypot(state.x - x, state.z - z) : 0;
      const sceneFrame = duos[ID].frame(state.animation, agent.getStatus() === 'INTERACTING');
      const standingHug = duoScenes.spontaneous.standingFrame(ID);
      const embrace = agent.getStatus() === 'INTERACTING' ? duoScenes.spontaneous.seated : undefined;
      const seatedHugClip = embrace?.clips[embrace.pair.indexOf(ID)];
      const seatedHug = Boolean(seatedHugClip);
      const held = sceneFrame?.time === null;
      if (sceneFrame && !held) intermissions[ID].duringConversation();
      const interactionFrame = interactions.sample(held ? '' : sceneFrame?.animation ?? state.animation, sceneFrame?.conversationTurn);
      let { action, entry: isEntry, exit: isExit } = postures.resolveAction(
        state.animation, distance > 0, standingHug ?? sceneFrame, interactionFrame, duoActions, seatedHugClip,
      );
      const stride = walkingStyle(agent.currentInstruction, state.animation === WALK ? distance : 0, delta);
      const stair = stairs.sample(action === walk, getWalkableGroundY(state.x, state.z) - getWalkableGroundY(x, z));
      if (action === walk) action = stair ?? stride;
      if (action !== active) {
        active = transitionPostureAction(active, action, BLEND_SECONDS, postureActions, idle, action === (stair ?? stride) ? action : lastWalk);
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
      if (interactionFrame) interactions.updateAppliance(action);
      if (isEntry || isExit || interactionFrame || sceneFrame) {
        const duration = action.getClip().duration;
        const progress = duration > 0 ? Math.min(1, action.time / duration) : 1;
        const finished = progress === 1 && (!interactionFrame || interactionFrame.final);
        if (sceneFrame && !held && !seatedHug && finished) sceneFrame.played();
        agent.reportAnimationPlayback(state.animation, progress, sceneFrame?.complete ?? finished);
        if (!sceneFrame && (!interactionFrame || interactionFrame.final)) observePlayback(ID, action);
      }
      const { sitting } = postures.applyTransform({
        body, state, action, entry: isEntry, exit: isExit, elevationOffset: stairs.heightOffset(action),
        interactionActive: Boolean(interactionFrame),
        inScene: Boolean(sceneFrame),
        sceneSeated: sceneFrame?.seated,
        seat: duos[ID].seat ?? meals[ID]?.seat,
      });
      if (sitting && direct[ID] && isRestCommand(direct[ID].request.command)) direct[ID].completed = true;
      observeRest(ID, isExit && (postures.isUsingSofa || agent.currentInstruction?.animation === SIMS_SEAT_IDLE)
        && action.time >= action.getClip().duration);
      if (postures.upright && isExit && !isCarePose(duos[ID].scene?.kind)) lives[ID].rest = 0;
      if (state.animation === DOMESTIC_WAIT && domesticPlan) {
        const plan = domesticPlan;
        domesticPlan = undefined;
        body.rotation.y = plan.yaw;
        agent.setRotation(plan.yaw);
        domestic.start(plan);
        playingDomestic = true;
      }
      const status = agent.getStatus() === 'BLOCKED' ? 'blocked' : seatedHug ? 'comfortHug'
        : standingHug?.time != null ? 'hugging' : interactionFrame?.status
        ?? (isEntry ? 'sitting-down' : isExit ? 'standing-up' : sceneFrame && !held ? careStatus(duos[ID].scene!.kind)
          : sitting || held && sceneFrame?.seated ? 'seated' : distance > 0 ? 'walking' : 'waiting');
      activity[ID] = simsActivity(status, agent, sceneFrame && (held || sceneFrame.waitingForDiners) && !sceneFrame.complete ? simsDuoWait(ID, duos[ID].scene)
        : status === 'waiting' ? furnitureQueue.getWait(ID) ?? invitedWait[ID] : status === 'seated' ? invitedWait[ID] : undefined);
      if (clearingKitchen[ID] && activity[ID].status === 'walking') activity[ID].reason = KITCHEN_CLEARANCE_REASON;
      if (activity[ID].status === 'walking' && agent.currentInstruction?.targetZoneId === 'living' && simsNeedsShelter(state)) activity[ID].reason = SIMS_SHELTER_REASON;
      const legacyStatus = sceneFrame && status === 'hugging' ? 'meeting' : status;
      if (legacyStatus !== lastStatus) onStatus(lastStatus = legacyStatus);
    };
    const getMealProps = (actor: SimsActor, action: AnimationAction): MealProps =>
      duoMealProps(duos[actor].scene, actor, action.getClip().name, agent.currentInstruction) ?? (mealWork[actor].carriesPlate(agent.currentInstruction)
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
    tick.current = delta => {
      furnitureMarkers.current.visible = false;
      objectContacts.restore();
      const extraFollowed = EXTRA_SIMS.some(actor => actor.id === cameraState.animalTarget);
      const frozen = furniture.current.paused && !extraFollowed;
      if (!frozen) {
        advance(delta);
        checkpoint.captureBlock(ID, agent);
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
          && (candidate !== 'chair' || canUseChair(ID)));
      }
      for (const id of [ID] as const) {
        const next = nextSimsActivity(id, commands.head(id), meals[id], duoScenes.current, () => simsaPreview);
        const reason = frozen ? 'Pose figée' : mealWork[id].reason && !activity[id].navigation ? mealWork[id].reason
          : activity[id].reason ?? (meals[id]?.pausedForToilet ? MEAL_TOILET_REASON : undefined);
        onActivity(id, { ...activity[id], next, reason, navigation: !frozen && activity[id].navigation });
      }
      const debug = furniture.current.show && !extraFollowed;
      if (active.getClip().name === cameraState.positions[ID]?.anim) objectContacts.apply(active, furniture.current,
        debug ? showFurnitureContact : undefined, postures.seatedWeight, postures.upright?.feet, postures.seatFloorContact);
      simsaMealProps.current = getMealProps(ID, active);
      simsaCamera.update();
    };
    invalidate();

    return () => {
      tick.current = null;
      seatedIdle.stop();
      onActivity(ID, SIM_LOADING);
      objectContacts.restore();
      body.visible = false;
      careListeners.forEach(unregister => unregister());
      unregisterHugs();
      duoListeners.forEach(unregister => unregister());
      for (const actor of [ID] as const) {
        furnitureQueue.cancel(actor);
        furnitureQueue.release(actor);
        releaseSimsMeal(actor, meals[actor], household);
        resetToiletSchedule(actor);
      }
      domestic.stop(true);
      disconnect();
      commands.resetActor(ID);
      resetAgentDeployment(ID);
      removeAgentProfile(ID);
      delete cameraState.positions[ID];
      simsaCamera.dispose();
      detachCheckpoint.forEach(detach => detach());
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
    };
  }, [scene, animations, chairAssets, walkAssets, stairAssets, interactionAssets, phone, hugAssets, seatedHugAssets, exerciseAssets, hugData, domesticAssets, domesticData, duoScenes, furnitureQueue, household, checkpoint, moods, mealService, commands, scheduledWait, world, invalidate, navigationEnabled, onStatus, onNeeds, onActivity]);

  useFrame(() => duoScenes.restoreCarePose(), -2);
  useFrame(() => { if (!checkpoint.restoring) duoScenes.applyCarePose(); }, -0.5);
  useFrame((_, delta) => {
    const elapsed = Math.min(delta, MAX_SIMS_FRAME_DELTA);
    if (checkpoint.restoring) { invalidate(); return; }
    if (cameraState.isSceneLaunched) duoScenes.tick(elapsed, controls.current.paused, checkpoint.stabilizing, friendlyClips);
    tick.current?.(elapsed);
    if (tick.current) invalidate();
  }, -1);

  return <>
    <SimsInteractionProps rig={scene} actorId={ID} meal={simsaMealProps} />
    <SimsaMealProps rig={scene} actorId={ID} world={world} state={simsaMealProps} />
    <group ref={group} name="Simsa" visible={false} dispose={null}>
      <primitive object={scene} />
      <GroundPoint color="#0058a3" hipsBone={scene.getObjectByName('b__Pelvis__') ?? null} />
    </group>
    <group ref={furnitureMarkers} name="SimsFurnitureContactMarkers" visible={false}>
      <mesh renderOrder={1}><sphereGeometry args={[2]} /><meshBasicMaterial color="#22d3ee" depthTest={false} depthWrite={false} /></mesh>
      <mesh renderOrder={1}><octahedronGeometry args={[3]} /><meshBasicMaterial color="#fbbf24" depthTest={false} depthWrite={false} wireframe /></mesh>
    </group>
  </>;
}
