import { isLaundryAction, laundrySteps, LAUNDRY_CLOSET, useLaundry, type LaundryStage } from './laundry';
import { startCooking, cancelCooking, advanceCooking, kitchenCooking, COOKING_DURATION } from './kitchenCooking';
import { AgentInstruction } from './aiTypes';
import { SMART_OBJECTS, getSmartObject, buildSmartObjectInstructionSequence, isDuoSlot } from './smartObjectRegistry';
import { getAvailableAutonomousActivities, getLaraLifeCandidates, buildLaraLifeInstructions } from './autonomousActivities';
import { LIFE_EVENT_LABELS, activeLifeDances, getLifeDancePartner, lifeHousehold, waitForLifeMeal, prepareLifeMeals, releaseLifeMeal, recordLifeDay, recordLifeEvent, chooseLifeActivity, chooseLifeLeisure, evolveLife, lifeNeed, lifeEffect, lifeClock, lifeFollowUp, routineActivities, lifeSocialActivity, lifeSpecialtyActivity, canStartLifeActivity, lifeInvitationResponse, activeLifeMeals, getLifeMealPartner, LIFE_LABELS, LIFE_NEED_LABELS, LIFE_PHASE_LABELS, LIFE_SETTINGS, LIFE_CHARACTER_LABELS, LIFE_INITIAL_ACTIVITIES, LIFE_INITIAL_PREFERENCES, isLifeCharacter, isLifeSeat, type LifeCharacterId, type LifeActivity } from './laraLife';
import { evolveHome, homeDirt, roomDirt, getHomeTask, HOME_TASKS, type HomeRoom } from './lifeHousekeeping';
import { characterLives, publishLife, useLaraLifeStore, type LifeSnapshot } from './laraLifeStore';
import { OccupancyManager, LIMITED_ROOMS, isInRoom } from './occupancyManager';
import { duoSessionManager, DuoRole } from './duoSessionManager';
import { getDuoAnimationForClip } from '../animations/duoAnimations';
import { clearSimsPassing, createRouteState, followRoute, resetRoute, recoverDoorContact, getInteractionOwner, getContainingObjectOwner, movePostureTransition, NavigationBlockedError, getNavigationGraph, describeNavigationBlock, prepareInteractionNavigation, navigationDiagnostics } from './navigation/service';
import { getWalkableGroundY } from './navigation/groundElevation';
import { prepareKitchenStorageAccess, releaseKitchenStorageAccess } from './diyChairClearance';
import { hasAgentProfile, getObstacleRevision, furnitureClearance, getAgentProfile, navigationDebug, furnitureObstacles } from './navigation/obstacles';
import { distance, inflate, pointInRing, BOOLEAN_PRECISION } from './navigation/geometry';
import { useSceneStore } from '../store/useSceneStore';
import { appLog } from '@features/ui/AppConsole';
import { getEstimatedClipDuration } from '../animOptions';
import { resolveAnimationId, getAnimationDef, resolveSlotAnimation } from '../animations/animationResolver';

import { AgentState, AgentStatus } from './agent/agentTypes';
import { cameraState } from '../cameraState';
import { NPC_WALK_ANIMATIONS, getLifeWalkAnimation, getRandomNpcWalkAnimation, getWalkSpeedForAnimation } from './agent/agentWalkAnimations';
import { resolveInstructionCoords } from './agent/agentInstructionCoords';
import { createStallRecovery } from './agent/stallRecovery';
import { computeSteeringVector, computeRotYStep, setAgentVelocity, beginActorBlockCheck, endActorBlockCheck, actorBlocksUnchanged, type ActorBlockers } from './agent/agentAvoidance';
import { handleDuoInteraction } from './agent/agentDuoHandler';
import { releaseAgentDoors } from './navigation/doorRequests';
import { setDesk2SmartActionState } from '@features/scene/utils/deskScreenVideo';
import { NavigationScope, NavigationPending, type NavigationJob } from './navigation/navigationScope';
import { devLog, NAV_TRACE_ENABLED } from '@/devLog';
import { isAppIdle } from '../idleState';
import { LIFE_MINUTES_PER_SECOND, LIFE_ROUTINE_LABELS, lifeNightDay, nextLifeRoutineActivity, updateLifeRoutine } from './laraLife';

type LifeActivityInvitation = { targetId: string; fromId: string; objectId: string; slotId: string; activity?: 'dance' | 'combat' | 'meal'; accepted?: boolean; deferred?: boolean };

export type { AgentState };
export { NPC_WALK_ANIMATIONS, getRandomNpcWalkAnimation };

export const NAVIGATION_WAIT_ANIMATION = resolveAnimationId('idle');
const NAVIGATION_BLOCKED_ANIMATION = resolveAnimationId('sad-idle');

interface AgentDeploymentState {
  hasStarted: boolean;
  hasLoggedFalling: boolean;
  hasCompleted: boolean;
  status: AgentStatus;
  y: number;
  timer: number;
  delayTimer: number;
}

const agentDeploymentMap = new Map<string, AgentDeploymentState>();

export function resetAgentDeployment(characterId?: string) {
  if (characterId) {
    agentDeploymentMap.delete(characterId);
    clearSimsPassing(characterId);
  } else {
    agentDeploymentMap.clear();
  }
}

export function createAgentController(
  _characterId: string,
  scenario: AgentInstruction[] | null,
  loop: boolean = false,
  getRealPosition: () => { x: number; y: number; z: number; rotY: number },
  onComplete?: () => void,
  spawnDelay: number = 0,
  hasSkyDrop: boolean = false,
  landingAnim: string = 'pistol-kneel-to-stand',
  enabled: boolean = true,
  walk?: { animation: string; speed: number; recoverStalls?: boolean },
) {
  const navigationScope = new NavigationScope();
  let landingAnimId = resolveAnimationId(landingAnim);
  const landingDuration = getAnimationDef(landingAnimId)?.duration ?? 1.4;
  // Déduire le fondu croisé (0.2s) pour que l'enchaînement vers l'étape suivante s'opère pile à la fin du clip sans rejeu
  let landingPhaseDuration = Math.max(0.1, landingDuration - 0.2);

  const spawnInstruction = scenario?.[0]?.type === 'USE_OBJECT' ? { ...scenario[0], type: 'MOVE_TO' as const } : scenario?.[0];
  const firstCoords = spawnInstruction && spawnInstruction.type !== 'OBSERVE_OBJECT' ? resolveInstructionCoords(spawnInstruction, null) : null;
  const initialPos = (firstCoords && (firstCoords.tx !== 0 || firstCoords.tz !== 0))
    ? { x: firstCoords.tx, y: firstCoords.ty ?? 0, z: firstCoords.tz, rotY: firstCoords.rotY ?? 0 }
    : getRealPosition();

  let deployment = enabled ? agentDeploymentMap.get(_characterId) : undefined;
  if (!deployment) {
    const isWaiting = hasSkyDrop && spawnDelay > 0;
    const isFallingImmediately = hasSkyDrop && spawnDelay === 0;
    deployment = {
      hasStarted: isFallingImmediately,
      hasLoggedFalling: false,
      hasCompleted: !hasSkyDrop,
      status: isWaiting ? 'WAITING' : (isFallingImmediately ? 'FALLING' : 'IDLE'),
      y: hasSkyDrop ? 2500 : initialPos.y,
      timer: isFallingImmediately ? 6.0 : 0,
      delayTimer: spawnDelay,
    };
    if (enabled) agentDeploymentMap.set(_characterId, deployment);
  }

  const isStillWaiting = deployment.status === 'WAITING';
  const isCurrentlyFalling = deployment.status === 'FALLING';

  let state: AgentState = {
    x: initialPos.x,
    y: deployment.y,
    z: initialPos.z,
    rotY: initialPos.rotY,
    animation: isCurrentlyFalling
      ? (deployment.timer <= 3.0 ? 'falling-idle' : 'falling')
      : (firstCoords?.anim ? resolveAnimationId(firstCoords.anim) : 'idle'),
    isSpawned: !isStillWaiting
  };

  let stepIndex = 0;
  let timer = deployment.timer;
  let agentStatus: AgentStatus = deployment.status;
  let animationPlayback: { animation: string; progress: number; finished: boolean } | null = null;
  let postureTransition: {
    animation: string; targetAnimation: string; y: number;
    nextStatus: 'MOVING' | 'IDLE';
    releaseSlot?: boolean;
    departure: { x: number; z: number }; owner?: string;
    destination?: { x: number; z: number };
  } | null = null;
  let delayTimer = deployment.delayTimer;
  let prevScenario: AgentInstruction[] | null | undefined = undefined;
  let startPos: { x: number; y: number; z: number; rotY: number; owner?: string } = initialPos;
  let claimedSlot: { objectId: string; slotId: string } | null = null;

  // Instructions temporaires (actions demandées, rendez-vous et interactions duo).
  let dynamicNavQueue: AgentInstruction[] = [];
  let dynamicNavIndex = 0;
  let manualOverride = false;
  let interruptedSmartObjectId: string | undefined = undefined;
  const hasLife = isLifeCharacter(_characterId) && enabled;
  const lifeId = _characterId as LifeCharacterId;
  const life = characterLives[lifeId];
  const actorName = LIFE_CHARACTER_LABELS[lifeId];
  const publish = (patch: Partial<LifeSnapshot>) => publishLife(lifeId, patch);
  let lifeConversation: ReturnType<typeof duoSessionManager.getSessionFor> = null;
  let executingRoutine: ReturnType<typeof updateLifeRoutine> = null;
  let lifeActivity: LifeActivity | null = hasLife && loop && life.elapsedSeconds === 0 ? LIFE_INITIAL_ACTIVITIES[lifeId] : null;
  const shouldCheckInvitations = () => loop && !manualOverride && (!hasLife || lifeActivity !== null);
  let lifeSnapshotSeconds = 0;
  let announcedLifeActivity = false;
  let inspiration: { activity: LifeActivity; fromId: string; objectId?: string } | null = null;
  let connected = false, lastLifeRoom: HomeRoom | undefined;
  let deferredInvitation: { fromId: string; objectId: string; slotId: string; activity: 'social' | 'affection' | 'rest' | 'combat' | 'massage' | 'receive-massage' | 'dance' | 'meal'; forcedAnimId?: string; ready: boolean } | null = null;
  let lifeInteraction: { instruction: AgentInstruction; label: string; before: typeof life.needs; seconds: number; partnerId?: string; animation: string } | null = null;
  const logLife = (action: string, message: string, data: Record<string, unknown>, instruction?: AgentInstruction, animation?: string) => {
    if (action in LIFE_EVENT_LABELS) recordLifeEvent(lifeId, life.elapsedSeconds, action);
    appLog(_characterId, message, {
      category: 'life', action, actors: [_characterId], data: { clock: lifeClock(life.elapsedSeconds), ...data },
      animation: animation ? { id: animation, mode: 'solo', actorId: _characterId, label: getAnimationDef(animation)?.label } : undefined,
      object: instruction?.smartObjectId ? { id: instruction.smartObjectId, slotId: instruction.slotId,
        label: SMART_OBJECTS[instruction.smartObjectId]?.name, actorId: _characterId, animationId: animation } : undefined,
    });
  };
  const proposeLifeActivity = (activity: 'dance' | 'combat' | 'meal', objectId: string, slotId: string) => {
    const partners = Object.keys(cameraState.positions).filter(isLifeCharacter).filter(id => id !== lifeId && canStartLifeActivity(id, activity)
      && (activity !== 'meal' || characterLives[id].needs.meal >= LIFE_SETTINGS.priority && !activeLifeMeals.has(id)));
    for (const targetId of partners) {
      const place = getLaraLifeCandidates(targetId, activity === 'meal' ? false : characterLives[targetId].handsDirty)
        .filter(candidate => candidate.activity === activity && candidate.id === objectId && candidate.slotId !== slotId && !isDuoSlot(candidate.id, candidate.slotId))[0];
      if (!place) continue;
      const detail: LifeActivityInvitation = { targetId, fromId: _characterId, objectId: place.id, slotId: place.slotId, activity };
      document.dispatchEvent(new CustomEvent('npc-invite-life-activity', { detail }));
      logLife('life_invitation_proposed', `${actorName} propose ${LIFE_LABELS[activity]} à ${targetId}.`, { ...detail });
      if (detail.accepted || detail.deferred) break;
    }
  };
  const cancelDeferredInvitation = (reason: string) => {
    if (!deferredInvitation) return;
    logLife('life_invitation_cancelled', `Invitation reportée annulée : ${reason}`, { ...deferredInvitation, reason });
    deferredInvitation = null;
  };
  const invitedLifeActivity = (objectId?: string, slotId?: string) => {
    const object = objectId ? getSmartObject(objectId) : undefined;
    const slot = object?.slots.find(slot => slot.slotId === slotId?.split(':')[0]);
    const activity = lifeSpecialtyActivity(objectId, slotId?.split(':')[0]) ?? lifeSocialActivity(objectId, slotId) ?? (object && slot && isLifeSeat(object.category, slot) ? 'rest' : null);
    return activity === 'massage' && !slotId?.endsWith(':roleB') ? 'receive-massage' : activity;
  };
  const startAgentDuoSession = (objectId: string, slotId?: string, forcedAnimId?: string) => {
    const invitation = deferredInvitation?.ready && deferredInvitation.objectId === objectId && deferredInvitation.slotId === slotId ? deferredInvitation : null;
    const result = duoSessionManager.startDuoSession(objectId, slotId, _characterId, invitation?.fromId,
      invitation?.forcedAnimId ?? forcedAnimId, shouldCheckInvitations(), lifeActivity === 'receive-massage' ? 'roleA' : undefined);
    if (invitation) {
      if (result && [result.targetA, result.targetB].includes(_characterId) && [result.targetA, result.targetB].includes(invitation.fromId)) {
        logLife('life_invitation_resumed', `${actorName} reprend l’invitation de ${invitation.fromId} après son activité.`, { ...invitation });
        deferredInvitation = null;
      } else cancelDeferredInvitation('La personne ou la place n’est plus disponible.');
    }
    return result;
  };
  const endLifeInteraction = (reason: string) => {
    if (!lifeInteraction) return;
    const { instruction, label, before, seconds, partnerId, animation } = lifeInteraction;
    const changes = Object.fromEntries(Object.entries(before).map(([key, value]) => [key, life.needs[key as keyof typeof before] - value]));
    const relief = Object.entries(changes).filter(([, delta]) => delta < 0)
      .map(([key, delta]) => `${LIFE_NEED_LABELS[key as keyof typeof before]} ${delta.toFixed(1)} pts`).join(', ');
    logLife('life_result', `${label} — ${reason} après ${seconds.toFixed(1)} s jouées ; ${relief || 'aucun besoin soulagé'}.`,
      { reason, seconds, partnerId, before, after: { ...life.needs }, changes }, instruction, animation);
    lifeInteraction = null;
  };
  const failedLifeTargets = new Map<string, { environment: string; actors?: ActorBlockers; retryAt?: number }>();
  const lifeEnvironment = () => JSON.stringify([getObstacleRevision(), OccupancyManager.getReservations()
    .filter(reservation => reservation.characterId !== _characterId).map(({ slot, characterId }) => [slot, characterId]).sort()]);
  const interruptLife = (reason: string) => {
    if (!hasLife) return;
    cancelDeferredInvitation(reason);
    inspiration = null;
    releaseLifeMeal(lifeId);
    endLifeInteraction('interruption');
    if (lifeActivity) logLife('life_interrupted', `${LIFE_LABELS[lifeActivity]} — ${reason}`, { reason, activity: lifeActivity, needs: { ...life.needs } });
    lifeActivity = null;
    if (life.routine) life.routine.waiting = false;
    executingRoutine = null;
    lifeConversation = null;
    if (loop) stepIndex = scenario?.length ?? 0;
    publish({ activity: 'Commande utilisateur', reason, needs: { ...life.needs } });
  };
  let route = createRouteState();
  let routeInstruction: AgentInstruction | null = null;
  let navigationError: string | null = null;
  let navigationStop: { reason: string; label: string; pending: boolean; objectId?: string; slotId?: string } | undefined;
  let diagnosticStop: { reason: string; startedAt: number } | undefined;
  let lastDiagnosticAt = -Infinity, lastProgressAt = performance.now();
  let lastDiagnosticUpdateAt = performance.now();
  let diagnosticX = state.x, diagnosticZ = state.z;
  let diagnosticInstruction: AgentInstruction | undefined;
  const reportNavigationStop = (reason: string, label: string, target: { x: number; z: number }, actorBlockers?: ActorBlockers, pending = false) => {
    const instruction = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex] ?? routeInstruction;
    const objId = instruction?.smartObjectId ?? claimedSlot?.objectId;
    navigationStop = { reason, label, pending, objectId: objId, slotId: instruction?.slotId ?? claimedSlot?.slotId };
    const key = `${label}:${reason}`;
    if (navigationError === key && (!NAV_TRACE_ENABLED || diagnosticStop)) return;
    navigationError = key;
    if (NAV_TRACE_ENABLED) {
      diagnosticStop ??= { reason, startedAt: performance.now() };
      devLog({ tag: _characterId, category: 'nav', action: 'nav_stop', data: {
        reason, label, target, pending, instruction, state, status: agentStatus, deployment,
        blockers: actorBlockers, stoppedForMs: performance.now() - diagnosticStop.startedAt, route: navigationDiagnostics(route, _characterId, state),
      } });
    }
    appLog(
      _characterId,
      pending
        ? `⏳ Navigation en attente : ${reason} — vers ${label} — position (${state.x.toFixed(1)}, ${state.z.toFixed(1)}), animation ${state.animation}`
        : `🚧 Navigation bloquée : ${reason} — vers ${label} — ${describeNavigationBlock(_characterId, state, target, route, actorBlockers)}`,
      {
        category: 'nav',
        action: pending ? 'nav_waiting' : 'nav_blocked',
        reason,
        actors: [_characterId],
        animation: pending ? { id: state.animation, mode: 'solo', actorId: _characterId } : undefined,
        object: objId ? { id: objId, label, slotId: instruction?.slotId ?? claimedSlot?.slotId } : undefined,
      }
    );
  };
  let initialProfileResolved = false;
  let spawnObstacleRevision = -1;
  let blockedCoords: { instruction: AgentInstruction; graph: ReturnType<typeof getNavigationGraph>; x: number; z: number; owner?: string; status: AgentStatus; actorBlockers: ActorBlockers } | null = null;

  // Animation de marche courante pour les trajets
  const chooseWalkAnimation = () => walk?.animation ?? (hasLife
    ? getLifeWalkAnimation(_characterId, life.needs, lifeActivity)
    : getRandomNpcWalkAnimation(_characterId));
  let currentWalkAnim = chooseWalkAnimation();
  const walkSpeed = () => walk?.speed ?? getWalkSpeedForAnimation(currentWalkAnim);

  // Ref pour éviter les logs dupliqués à chaque frame
  let lastLog: string = '';

  // Gestion spécifique du rôle et attente pour la duo-zone
  let duoRole: DuoRole | null = null;
  let duoWaitTimer: number = 0;
  let duoInvited: boolean = false;

  // Répétitions d'animation et variations pour SmartObjects
  let repeatIndex: number = 0;
  let targetRepeats: number = 1;
  let repeatVariation: boolean = false;

  // Cache de la résolution de l'instruction en cours pour éviter de réallouer / recalculer resolveInstructionCoords à chaque frame
  let cachedCoords: ReturnType<typeof resolveInstructionCoords> | null = null;
  let cachedCoordsInstruction: AgentInstruction | null = null;
  let cachedCoordsRevision = -1;
  let cachedTargetKey: string | undefined;
  const recoverStall = walk?.recoverStalls ? createStallRecovery() : undefined;
  let failedApproach: { instruction: AgentInstruction; point: { x: number; z: number } } | undefined;
  let abandonedMove: AgentInstruction | undefined;
  const postureDistances = new Map<string, number>();

  const getResolvedCoords = (instr: AgentInstruction) => {
    const revision = getObstacleRevision();
    const object = instr.smartObjectId && !instr.targetPos ? getSmartObject(instr.smartObjectId) : undefined;
    const slot = object ? object.slots.find(slot => slot.slotId === instr.slotId) ?? object.slots[0] : undefined;
    const targetKey = object ? JSON.stringify([object.position, object.rotationY, slot?.offset, slot?.approachOffset, slot?.rotY]) : undefined;
    const coords = cachedCoords;
    const obstructedTarget = coords && cachedCoordsRevision !== revision && hasAgentProfile(_characterId) && (coords.entryAnimation || [...furnitureObstacles.values()]
      .some(o => (!coords.owner || !o.owner || getInteractionOwner(o.owner) !== getInteractionOwner(coords.owner)) && o.yMin < getAgentProfile(_characterId).height && o.yMax > 0
        && pointInRing({ x: coords.tx, z: coords.tz }, inflate(o.polygon, furnitureClearance(getAgentProfile(_characterId))))));
    if (obstructedTarget || cachedTargetKey !== targetKey || cachedCoordsInstruction !== instr || !cachedCoords) {
      beginActorBlockCheck(_characterId);
      try {
        const travel = slot?.entryAnimation ? postureDistances.get(resolveAnimationId(slot.entryAnimation)) : undefined;
        const exitTravel = slot?.exitAnimation ? postureDistances.get(resolveAnimationId(slot.exitAnimation)) : undefined;
        cachedCoords = resolveInstructionCoords(instr, startPos, _characterId, state, route.owner, travel, exitTravel,
          failedApproach?.instruction === instr ? failedApproach.point : undefined);
        cachedCoordsInstruction = instr;
        cachedTargetKey = targetKey;
      }
      catch (error) {
        if (error instanceof NavigationBlockedError) error.actorBlockers = endActorBlockCheck(_characterId);
        throw error;
      } finally { endActorBlockCheck(_characterId); }
    }
    cachedCoordsRevision = revision;
    return cachedCoords;
  };


  const beginSlotExit = () => {
    if (agentStatus !== 'INTERACTING' || !cachedCoords?.exitAnimation) return false;
    if (!cachedCoords.approach) throw new Error('An exit animation requires an approachOffset');
    const travel = postureDistances.get(resolveAnimationId(cachedCoords.exitAnimation));
    if (travel === undefined) throw new Error('Exit motion must be prepared before interaction');
    postureTransition = {
      animation: resolveAnimationId(cachedCoords.exitAnimation), targetAnimation: resolveAnimationId('idle'),
      nextStatus: 'IDLE',
      y: state.y, departure: { x: state.x, z: state.z },
      destination: { x: state.x + Math.sin(state.rotY) * travel, z: state.z + Math.cos(state.rotY) * travel }, owner: cachedCoords.owner,
    };
    animationPlayback = null;
    state.animation = postureTransition.animation;
    agentStatus = 'TRANSITIONING';
    return true;
  };

  const releaseClaimedSlot = () => {
    cancelCooking(_characterId);
    activeLifeMeals.delete(_characterId);
    activeLifeDances.delete(_characterId);
    beginSlotExit();
    releaseKitchenStorageAccess(_characterId);
    resetRoute(route, _characterId);
    if (claimedSlot) {
      if (claimedSlot.objectId === 'tv-view') useSceneStore.getState().triggerAction('tv-toggle', false);
      if (claimedSlot.objectId === 'desk-bollsidan-2') {
        setDesk2SmartActionState(_characterId, false);
      }
      if (claimedSlot.objectId === 'cuisine-group' && claimedSlot.slotId === 'cook-oven') {
        useSceneStore.getState().triggerAction('ninja', false);
      }
      if (claimedSlot.objectId === 'fridge' || claimedSlot.objectId === 'freezer') {
        useSceneStore.getState().triggerAction(claimedSlot.objectId, false);
      }
      if (claimedSlot.objectId === 'corridor-closet') {
        useSceneStore.getState().triggerAction('corrDoors', false);
      }
      if (claimedSlot.objectId === 'sdb-closet') {
        useSceneStore.getState().triggerAction('sdbClosetR', false);
        useSceneStore.getState().triggerAction('sdbClosetL', false);
      }
      OccupancyManager.releaseSlot(claimedSlot.objectId, claimedSlot.slotId, _characterId);
      claimedSlot = null;
    }
  };

  let laundryReturn: { stage: LaundryStage; remaining: number } | null = null;
  const cancelLaundry = (reason: string) => {
    if (useLaundry.getState().owner !== _characterId) return;
    useLaundry.setState({ owner: null, bag: 'hook' });
    laundryReturn = null;
    useSceneStore.getState().triggerAction('sdbClosetR', false);
    appLog(_characterId, `Lessive annulée. ${reason}`, { category: 'object', action: 'laundry_cancel' });
  };
  const buildLaundry = (stage: LaundryStage) => laundrySteps(stage,
    buildSmartObjectInstructionSequence(LAUNDRY_CLOSET.smartObjectId, LAUNDRY_CLOSET.slotId, _characterId));

  const reactToLifeEvent = (reason: string, animation: string, partnerId?: string) => {
    const current = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex];
    if (!connected || !hasLife || !loop || !deployment.hasCompleted || manualOverride || postureTransition || lifeActivity !== 'pause'
      || current?.lifePhase === 'reaction' || nextLifeRoutineActivity(life.routine)
      || (agentStatus !== 'IDLE' && !(agentStatus === 'INTERACTING' && current?.type === 'WAIT' && !current.waitForAnimation))
      || life.handsDirty || Object.values(life.needs).some(need => need >= LIFE_SETTINGS.sleepPriority)) return false;
    const definition = getAnimationDef(animation);
    if (!definition) throw new Error(`Animation de réaction introuvable : ${animation}`);
    dynamicNavQueue = [{ type: 'WAIT', animation, lifePhase: 'reaction', duration: definition.duration, targetPos: [state.x, state.y, state.z] }];
    dynamicNavIndex = 0;
    stepIndex = scenario?.length ?? 0;
    resetRoute(route, _characterId);
    routeInstruction = null;
    cachedCoords = null;
    cachedCoordsInstruction = null;
    agentStatus = 'IDLE';
    publish({ activity: 'Réaction', reason });
    logLife('life_reaction', `${actorName} réagit : ${reason}`, { reason, partnerId }, undefined, animation);
    return true;
  };

  // Libérer toutes les réservations au démontage et écouter les invitations de duo
  const connect = () => {
    if (!enabled) return () => {};
    connected = true;
    const onInvite = (e: any) => {
      if (e.detail?.targetId === _characterId && !dynamicNavQueue[dynamicNavIndex]?.laundryStep) {
        const store = useSceneStore.getState();
        const isFromUI = e.detail?.fromId === 'HoverMenu' || e.detail?.fromId === 'ZoneAiDebug' || e.detail?.fromId === 'Toolbar' || e.detail?.fromId === 'SidePanel' || e.detail?.fromId === 'Inventory';
        const confirmedReturn = e.detail?.lifeInvitationConfirmed && hasLife && loop && !manualOverride && lifeActivity !== null;
        if (_characterId === store.activeCharacterId && !isFromUI && !confirmedReturn) {
          return;
        }

        const targetObjId = e.detail?.objectId;
        if (targetObjId && !OccupancyManager.canUseObject(targetObjId, _characterId)) return;
        const invitedActivity = invitedLifeActivity(targetObjId, e.detail?.slotId);
        interruptLife(`${actorName} répond à une invitation.`);
        navigationScope.clear();
        const role = (e.detail?.forceRole as DuoRole) || 'roleB';
        if (role) {
          duoRole = role;
          duoInvited = true;
          const targetSlotId = e.detail?.slotId || role;
          if (claimedSlot && (claimedSlot.objectId !== targetObjId || claimedSlot.slotId !== targetSlotId)) {
            releaseClaimedSlot();
          }
          if (targetObjId) {
            claimedSlot = { objectId: targetObjId, slotId: targetSlotId };
          }

          // Coordonnées précalculées transmises par startDuoOnSmartObject (posA / posB monde)
          const eventTargetPos = e.detail?.targetPos as [number, number, number] | undefined;
          const eventTargetRotY = e.detail?.targetRotY as number | undefined;

          dynamicNavQueue = [
            { type: 'USE_OBJECT', smartObjectId: targetObjId, slotId: targetSlotId, targetPos: eventTargetPos, rotY: eventTargetRotY,
              ...(hasLife && loop && invitedActivity && invitedActivity !== 'rest' ? { lifePhase: invitedActivity } : {}) }
          ];
          dynamicNavIndex = 0;
          if (hasLife && loop && invitedActivity) {
            lifeActivity = invitedActivity;
            publish({ activity: LIFE_LABELS[invitedActivity], reason: `${actorName} rejoint une activité à deux.` });
            logLife('life_invitation_accepted', `${actorName} accepte : ${LIFE_LABELS[invitedActivity]}.`,
              { fromId: e.detail.fromId, activity: invitedActivity }, dynamicNavQueue[0]);
          }
          resetRoute(route, _characterId);
          routeInstruction = null;
          cachedCoordsInstruction = null;
          cachedCoords = null;

          if (!deployment.hasCompleted) {
            appLog(_characterId, `🪂 Invitation duo en attente de l'atterrissage`, {
              category: 'duo',
              action: 'duo_invite_wait_landing',
              actors: [_characterId],
              object: targetObjId ? { id: targetObjId, slotId: targetSlotId } : undefined,
            });
            return;
          }
          if (e.detail?.alreadyThere) {
            agentStatus = 'INTERACTING';
            duoSessionManager.markReady(_characterId);
            const animState = duoSessionManager.getCurrentAnimState(_characterId);
            if (animState) {
              state.animation = role === 'roleA' ? animState.clipA : animState.clipB;
            }
          } else {
            agentStatus = 'IDLE';
            const locName = targetObjId ? (SMART_OBJECTS[targetObjId]?.name || targetObjId) : 'le point duo';
            appLog(_characterId, `🏃‍♂️ Répond à l'appel de ${e.detail.fromId} (${role === 'roleA' ? 'Meneur' : 'Partenaire'}) et rejoint ${locName} !`, {
              category: 'duo',
              action: 'duo_accept_invite',
              actors: [_characterId],
              object: targetObjId ? { id: targetObjId, label: locName, slotId: targetSlotId } : undefined,
            });
          }
        }
      }
    };

    const onForceSmartObject = (e: any) => {
      if (e.detail?.targetId === _characterId && e.detail?.objectId) {
        const { objectId, slotId, animation } = e.detail;
        if (!OccupancyManager.canUseObject(objectId, _characterId)) {
          appLog(_characterId, `⚠️ Accès refusé : ${SMART_OBJECTS[objectId]?.name ?? objectId} est réservé à ${SMART_OBJECTS[objectId]?.ownerCharacterId}`, {
            category: 'object',
            action: 'access_denied',
            actors: [_characterId],
            object: { id: objectId, label: SMART_OBJECTS[objectId]?.name, slotId },
          });
          return;
        }
        const targetSlot = slotId || SMART_OBJECTS[objectId]?.slots[0]?.slotId;
        const startsLaundry = isLaundryAction(objectId, targetSlot);
        if (startsLaundry && (!loop || useLaundry.getState().owner)) {
          appLog(_characterId, 'Lessive indisponible pour le moment.', { category: 'object', action: 'laundry_unavailable' });
          return;
        }
        if (!startsLaundry && targetSlot && OccupancyManager.isSlotOccupied(objectId, targetSlot, _characterId)) {
          const occupant = OccupancyManager.getOccupant(objectId, targetSlot);
          appLog(_characterId, `⚠️ Action impossible : ${SMART_OBJECTS[objectId]?.name || objectId} est déjà occupé${occupant ? ` (${occupant})` : ''}`, {
            category: 'object',
            action: 'slot_occupied',
            actors: [_characterId],
            object: { id: objectId, label: SMART_OBJECTS[objectId]?.name, slotId: targetSlot },
          });
          return;
        }

        cancelLaundry('Nouvel ordre manuel.');
        interruptLife(`${actorName} exécute l’action demandée.`);
        navigationScope.clear();
        releaseClaimedSlot();
        duoSessionManager.leaveDuoZone(_characterId);
        duoRole = null;
        duoInvited = false;

        const seq = startsLaundry ? buildLaundry('load') : buildSmartObjectInstructionSequence(objectId, slotId, _characterId);
        if (startsLaundry) useLaundry.setState({ owner: _characterId, bag: 'hook' });
        if (seq && seq.length > 0) {
          if (animation) {
            const useStep = seq.find((s) => s.type === 'USE_OBJECT');
            if (useStep) {
              useStep.animation = animation;
              const def = getAnimationDef(animation);
              if (def?.duration) {
                useStep.duration = def.duration;
              }
            }
          }
          if (targetSlot && !startsLaundry) {
            OccupancyManager.claimSlot(objectId, targetSlot, _characterId);
            claimedSlot = { objectId, slotId: targetSlot };
          }
          manualOverride = false;
          interruptedSmartObjectId = undefined;
          dynamicNavQueue = seq;
          dynamicNavIndex = 0;
          resetRoute(route, _characterId);
          routeInstruction = null;
          if (deployment.hasCompleted) {
            agentStatus = 'IDLE';
          }
          cachedCoordsInstruction = null;
          cachedCoords = null;
          const resolvedAnimId = animation ? resolveAnimationId(animation) : undefined;
          appLog(_characterId, `⚡ Ordre direct reçu : ${objectId}${slotId ? ` (${slotId})` : ''}${animation ? ` [${animation}]` : ''}`, {
            category: 'object',
            action: 'direct_order',
            actors: [_characterId],
            object: { id: objectId, label: SMART_OBJECTS[objectId]?.name, slotId: targetSlot },
            animation: resolvedAnimId ? { id: resolvedAnimId, mode: 'solo', label: getAnimationDef(resolvedAnimId)?.label, actorId: _characterId } : undefined,
          });
        }
      }
    };

    const onRetrySmartAction = (event: Event) => {
      const { targetId, objectId } = (event as CustomEvent<{ targetId: string; objectId: string }>).detail;
      if (targetId === _characterId) retrySmartAction(objectId);
    };
    const onCheckInvitation = (event: Event) => {
      const { targetId, fromId, objectId, slotId, forcedAnimId, allowDeferral, activity: requestedActivity } = (event as CustomEvent<{
        targetId: string; fromId: string; objectId?: string; slotId?: string; forcedAnimId?: string; allowDeferral?: boolean; activity?: 'dance' | 'combat' | 'meal';
      }>).detail;
      if (targetId === _characterId && dynamicNavQueue[dynamicNavIndex]?.laundryStep) { event.preventDefault(); return; }
      if (!hasLife || targetId !== _characterId) return;
      const activity = requestedActivity ?? invitedLifeActivity(objectId, slotId);
      const refusal = activity === 'meal' && life.needs.meal < LIFE_SETTINGS.priority ? 'N’a pas encore faim.'
        : activity === 'meal' && !lifeHousehold.meals.portions && !lifeHousehold.meals.held[lifeId] ? 'Il ne reste plus de portion disponible.'
        : activity && !canStartLifeActivity(_characterId, activity) ? 'Cette activité ne correspond pas à ses spécialités.'
          : null;
      const response = refusal ? { status: 'declined', reason: refusal } as const
        : loop && !manualOverride && nextLifeRoutineActivity(life.routine)
          ? { status: 'later', reason: 'Termine sa routine.' } as const
          : lifeInvitationResponse(life.needs, lifeActivity, life.handsDirty, loop && !manualOverride && Boolean(lifeActivity), activity ?? undefined);
      if (response.status === 'accepted') return;
      event.preventDefault();
      const defer = response.status === 'later' && allowDeferral !== false && fromId && objectId && slotId && activity;
      if (defer) {
        if (deferredInvitation && (deferredInvitation.fromId !== fromId || deferredInvitation.objectId !== objectId || deferredInvitation.slotId !== slotId.split(':')[0])) {
          cancelDeferredInvitation('Une nouvelle invitation remplace la précédente.');
        }
        deferredInvitation = { fromId, objectId, slotId: slotId.split(':')[0], forcedAnimId, activity, ready: false };
      }
      logLife(`life_invitation_${response.status}`, `${actorName} répond ${response.status === 'later' ? '« pas maintenant »' : '« non »'}${activity ? ` pour ${LIFE_LABELS[activity]}` : ''} : ${response.reason}`,
        { fromId, ...response, requestedActivity: activity, activity: lifeActivity, deferred: Boolean(defer), needs: { ...life.needs } });
    };
    const onActivityInvitation = (event: Event) => {
      const detail = (event as CustomEvent<LifeActivityInvitation>).detail;
      if (!hasLife || detail.targetId !== _characterId || !deployment.hasCompleted) return;
      const choices = getLaraLifeCandidates(lifeId, detail.activity === 'meal' ? false : life.handsDirty)
        .filter(candidate => detail.activity ? candidate.activity === detail.activity : ['dance', 'combat'].includes(candidate.activity));
      const candidate = choices.find(candidate => candidate.id === detail.objectId && candidate.slotId === detail.slotId)
        ?? (detail.activity === 'meal' ? choices.find(candidate => candidate.id === detail.objectId) ?? choices[0] : undefined);
      if (!candidate || isDuoSlot(candidate.id, candidate.slotId)) return;
      const check = new CustomEvent('npc-check-life-invitation', { cancelable: true, detail: { ...detail, activity: candidate.activity, allowDeferral: true } });
      onCheckInvitation(check);
      if (check.defaultPrevented) {
        detail.deferred = deferredInvitation?.fromId === detail.fromId && deferredInvitation.activity === candidate.activity;
        return;
      }
      interruptLife(`${actorName} accepte l’invitation de ${detail.fromId}.`);
      resetDuoState();
      lifeActivity = candidate.activity;
      announcedLifeActivity = true;
      dynamicNavQueue = buildLaraLifeInstructions(lifeId, candidate);
      stepIndex = scenario?.length ?? 0;
      resetRoute(route, _characterId);
      routeInstruction = null;
      cachedCoords = null;
      if (!postureTransition) agentStatus = 'IDLE';
      detail.accepted = true;
      publish({ activity: LIFE_LABELS[candidate.activity], reason: `Invitation de ${LIFE_CHARACTER_LABELS[detail.fromId as LifeCharacterId]}.` });
      logLife('life_invitation_accepted', `${actorName} rejoint ${detail.fromId} pour ${LIFE_LABELS[candidate.activity]}.`, { fromId: detail.fromId, activity: candidate.activity });
    };
    const onLifeEvent = (event: Event) => {
      if (!hasLife) return;
      const { fromId, room, kind, activity, objectId } = (event as CustomEvent<{ fromId: string; room: HomeRoom; kind: 'arrival' | 'clean' | 'activity' | 'meal'; activity?: LifeActivity; objectId?: string }>).detail;
      const ownRoom = LIMITED_ROOMS.find(room => isInRoom(room, state)) ?? 'garden';
      if (fromId === _characterId || room !== ownRoom) return;
      if ((kind === 'activity' || kind === 'meal') && activity && lifeActivity === 'pause' && canStartLifeActivity(_characterId, activity)) {
        if (reactToLifeEvent(kind === 'meal' ? 'Un repas est prêt à partager.' : 'Une coloc commence une activité, cela lui donne une idée.', 'waving', fromId)) inspiration = { activity, fromId, objectId: kind === 'meal' ? undefined : objectId };
      } else if (kind === 'clean') reactToLifeEvent('La pièce vient d’être nettoyée, remercie la personne.', 'thankful', fromId);
      else if (kind === 'arrival') reactToLifeEvent('Salue la personne qui arrive dans la pièce.', 'waving', fromId);
    };
    const onMusic = (event: Event) => {
      const { playing, room } = (event as CustomEvent<{ playing: boolean; room: HomeRoom }>).detail;
      if (!playing) { if (inspiration?.fromId === 'google-nest-mini') inspiration = null; return; }
      if (!hasLife || !canStartLifeActivity(lifeId, 'dance') || (LIMITED_ROOMS.find(room => isInRoom(room, state)) ?? 'garden') !== room) return;
      if (reactToLifeEvent('La musique lui donne envie de danser.', 'listening-to-music')) inspiration = { activity: 'dance', fromId: 'google-nest-mini' };
    };
    document.addEventListener('npc-life-music', onMusic);
    document.addEventListener('npc-invite-life-activity', onActivityInvitation);
    document.addEventListener('npc-life-event', onLifeEvent);
    document.addEventListener('npc-check-life-invitation', onCheckInvitation);
    document.addEventListener('npc-retry-smartaction', onRetrySmartAction);
    document.addEventListener('npc-invite-duo', onInvite);
    document.addEventListener('agent-force-smartobject', onForceSmartObject);
    return () => {
      if (hasLife) cancelDeferredInvitation('La vie autonome est suspendue.');
      cancelLaundry('PNJ retiré de la scène.');
      connected = false;
      navigationScope.clear();
      resetRoute(route, _characterId);
      setAgentVelocity(_characterId, null);
      document.removeEventListener('npc-invite-life-activity', onActivityInvitation);
      document.removeEventListener('npc-life-music', onMusic);
      document.removeEventListener('npc-life-event', onLifeEvent);
      if (hasLife) releaseLifeMeal(lifeId);
      document.removeEventListener('npc-check-life-invitation', onCheckInvitation);
      document.removeEventListener('npc-retry-smartaction', onRetrySmartAction);
      document.removeEventListener('npc-invite-duo', onInvite);
      document.removeEventListener('agent-force-smartobject', onForceSmartObject);
      releaseClaimedSlot();
      OccupancyManager.releaseAllForCharacter(_characterId);
      duoSessionManager.leaveDuoZone(_characterId);
      setDesk2SmartActionState(_characterId, false);
    };
  };

  const syncScenario = () => {
    if (scenario !== prevScenario) {
      cancelLaundry('Changement de scénario.');
      navigationScope.clear();
      releaseKitchenStorageAccess(_characterId);
      const previousAnimation = state.animation;
      const departureOwner = route.owner ?? claimedSlot?.objectId
        ?? (hasAgentProfile(_characterId) ? getContainingObjectOwner(_characterId, getRealPosition()) : undefined);
      if (claimedSlot) {
        releaseClaimedSlot();
        OccupancyManager.releaseAllForCharacter(_characterId);
        duoSessionManager.leaveDuoZone(_characterId);
        setDesk2SmartActionState(_characterId, false);
        claimedSlot = null;
        duoRole = null;
        duoInvited = false;
      }
      // SkyDrop n'est initialisé que si le personnage n'a pas encore démarré son déploiement
      const shouldSkyDrop = hasSkyDrop && !deployment.hasStarted;
      const isWait = shouldSkyDrop && spawnDelay > 0;
      const isFallNow = shouldSkyDrop && spawnDelay === 0;

      stepIndex = 0;
      repeatIndex = 0;
      targetRepeats = 1;

      if (shouldSkyDrop) {
        timer = isFallNow ? 6.0 : 0;
        agentStatus = isWait ? 'WAITING' : (isFallNow ? 'FALLING' : 'IDLE');
        delayTimer = spawnDelay;
        deployment.status = agentStatus;
        deployment.timer = timer;
        deployment.delayTimer = spawnDelay;
        if (isFallNow) {
          deployment.hasStarted = true;
        }
      } else {
        agentStatus = deployment.hasCompleted ? 'IDLE' : deployment.status;
        timer = deployment.hasCompleted ? 0 : deployment.timer;
        delayTimer = deployment.delayTimer;
      }

      const firstScenario = prevScenario === undefined;
      if (hasLife) {
        if (!firstScenario) { cancelDeferredInvitation('Changement de mode ou de scénario.'); inspiration = null; releaseLifeMeal(lifeId); }
        lifeConversation = null;
        if (life.routine) life.routine.waiting = false;
        executingRoutine = null;
        lifeActivity = firstScenario && loop && life.elapsedSeconds === 0 ? LIFE_INITIAL_ACTIVITIES[lifeId] : null;
        if (loop && (!firstScenario || life.elapsedSeconds > 0)) stepIndex = scenario?.length ?? 0;
        publish({ activity: loop ? 'Reprise de la vie autonome' : 'Visite guidée',
          reason: loop ? `${actorName} choisit selon ses besoins.` : `${actorName} suit la visite demandée.` });
      }
      prevScenario = scenario;
      dynamicNavQueue = [];
      dynamicNavIndex = 0;
      resetRoute(route, _characterId);
      route.owner = departureOwner;
      routeInstruction = null;
      cachedCoordsInstruction = null;
      cachedCoords = null;

      if (scenario) {
        const stepCoords = firstScenario && scenario.length > 0 && scenario[0].type !== 'OBSERVE_OBJECT'
          ? resolveInstructionCoords(scenario[0], null) : null;
        const real = (stepCoords && (stepCoords.tx !== 0 || stepCoords.tz !== 0))
          ? { x: stepCoords.tx, y: stepCoords.ty ?? 0, z: stepCoords.tz, rotY: stepCoords.rotY ?? 0 }
          : getRealPosition();

        state.x = real.x;
        state.y = deployment.hasCompleted ? real.y : deployment.y;
        state.z = real.z;
        state.rotY = real.rotY;
        state.isSpawned = deployment.status !== 'WAITING';
        state.animation = deployment.status === 'FALLING'
          ? (deployment.timer <= 3.0 ? 'falling-idle' : 'falling')
          : (deployment.status === 'WAITING' ? 'idle' : (stepCoords?.anim ? resolveAnimationId(stepCoords.anim) : 'idle'));
        startPos = { x: real.x, y: real.y, z: real.z, rotY: real.rotY, owner: departureOwner };
      }
      if (!firstScenario && deployment.hasCompleted) {
        state.animation = previousAnimation;
      }
    }

  };
  const ROT_SPEED = 5;

  const triggerInstructionEvent = (instruction: AgentInstruction) => {
    if (instruction.waitForAnimation) animationPlayback = null;
    if (!instruction.triggerEventKey) return;
    useSceneStore.getState().triggerAction(instruction.triggerEventKey, instruction.triggerEventValue);
  };

  const advanceToNextStep = (hasNavStep: boolean) => {
    const next = hasNavStep ? dynamicNavQueue[dynamicNavIndex + 1] ?? scenario?.[stepIndex] : scenario?.[stepIndex + 1];
    const current = hasNavStep ? dynamicNavQueue[dynamicNavIndex] : scenario?.[stepIndex];
    if (current?.laundryEvent && useLaundry.getState().owner === _characterId) {
      const event = current.laundryEvent;
      if (event === 'carry') useLaundry.setState({ bag: 'hand' });
      if (event === 'drop') {
        // Position the cabas in front of the interaction stance.
        const reach = 40;
        const x = state.x + Math.sin(state.rotY) * reach;
        const z = state.z + Math.cos(state.rotY) * reach;
        useLaundry.setState({ bag: 'floor', floor: [x, getWalkableGroundY(x, z), z] });
      }
      if (event === 'wash' || event === 'dry') {
        laundryReturn = { stage: event === 'wash' ? 'transfer' : 'collect', remaining: 30 };
      }
      if (event === 'finish') useLaundry.setState({ bag: 'hook' });
      appLog(_characterId, `Lessive · ${event}`, { category: 'object', action: `laundry_${event}` });
    }
    if (current?.laundryStep && !next?.laundryStep && !laundryReturn && useLaundry.getState().owner === _characterId) {
      useLaundry.setState({ owner: null });
    }
    if (hasLife && loop && next?.lifePhase === 'eat-meal' && current?.lifePhase === 'prepare-meal') {
      logLife('life_meal_shared', `${actorName} termine un repas : ${lifeHousehold.meals.portions} portion(s) à partager.`, { portions: lifeHousehold.meals.portions }, current);
      if (connected) document.dispatchEvent(new CustomEvent('npc-life-event', { detail: { kind: 'meal', activity: 'meal', fromId: _characterId, room: LIMITED_ROOMS.find(room => isInRoom(room, state)) ?? 'garden' } }));
    }
    if (hasLife && loop && next?.lifePhase === 'eat-meal') {
      const seat = getLaraLifeCandidates(lifeId, life.handsDirty)
        .filter(candidate => candidate.activity === 'meal' && !failedLifeTargets.has(`${candidate.id}:${candidate.slotId}`))
        .sort((a, b) => Number(Boolean(b.mealPartnerId)) - Number(Boolean(a.mealPartnerId)) || (b.companyScore ?? 0) - (a.companyScore ?? 0)
          || Number(b.id === next.smartObjectId && b.slotId === next.slotId) - Number(a.id === next.smartObjectId && a.slotId === next.slotId)
          || Math.hypot(a.x - state.x, a.z - state.z) - Math.hypot(b.x - state.x, b.z - state.z))[0];
      if (seat) {
        if (seat.mealPartnerId || seat.id !== next.smartObjectId || seat.slotId !== next.slotId) {
          logLife(seat.mealPartnerId ? 'life_meal_join' : 'life_meal_seat_changed', seat.mealPartnerId
            ? `${actorName} va manger auprès de ${LIFE_CHARACTER_LABELS[seat.mealPartnerId as LifeCharacterId]}.`
            : `${actorName} choisit une autre assise libre pour son repas.`,
            { partnerId: seat.mealPartnerId, companyScore: seat.companyScore }, { ...next, smartObjectId: seat.id, slotId: seat.slotId });
        }
        next.smartObjectId = seat.id;
        next.slotId = seat.slotId;
      }
    }
    if (connected && hasLife && loop && current?.lifePhase === 'prepare-meal' && next?.lifePhase === 'eat-meal' && lifeHousehold.meals.portions > 0) proposeLifeActivity('meal', next.smartObjectId!, next.slotId!);
    if (hasLife && loop && lifeActivity && next?.lifePhase) publish({ activity: LIFE_PHASE_LABELS[next.lifePhase] });
    resetRoute(route, _characterId, next?.protectedDoor);
    routeInstruction = null;
    cachedCoordsInstruction = null;
    cachedCoords = null;
    if (hasNavStep) {
      dynamicNavIndex++;
      if (dynamicNavIndex >= dynamicNavQueue.length) {
        dynamicNavQueue = [];
        dynamicNavIndex = 0;
        const nextInstr = scenario && stepIndex < scenario.length ? scenario[stepIndex] : null;
        if (claimedSlot && (!nextInstr || nextInstr.smartObjectId !== claimedSlot.objectId || (nextInstr.slotId && nextInstr.slotId !== claimedSlot.slotId))) {
          releaseClaimedSlot();
        }
      } else {
        const nextDynamicInstr = dynamicNavQueue[dynamicNavIndex];
        if (claimedSlot && nextDynamicInstr?.smartObjectId && (nextDynamicInstr.smartObjectId !== claimedSlot.objectId || (nextDynamicInstr.slotId && nextDynamicInstr.slotId !== claimedSlot.slotId))) {
          releaseClaimedSlot();
        }
      }
    } else {
      stepIndex++;
      const nextInstr = scenario && stepIndex < scenario.length ? scenario[stepIndex] : null;
      if (claimedSlot && (!nextInstr || nextInstr.smartObjectId !== claimedSlot.objectId || (nextInstr.slotId && nextInstr.slotId !== claimedSlot.slotId))) {
        if (postureTransition?.nextStatus === 'IDLE') postureTransition.releaseSlot = true;
        else releaseClaimedSlot();
      }
    }
    if (hasLife && loop && lifeActivity && lifeActivity !== 'pause' && !dynamicNavQueue.length && stepIndex >= (scenario?.length ?? 0)) {
      life.lastActivity = lifeActivity;
      if (executingRoutine) {
        executingRoutine.step++;
        if (lifeActivity === 'pajamas' || (executingRoutine.kind === 'morning' && lifeActivity === 'shower')) {
          life.pajamas = lifeActivity === 'pajamas';
          publish({ pajamas: life.pajamas });
        }
        executingRoutine = null;
      }
    }
  };

  const resetDuoState = () => {
    duoSessionManager.leaveDuoZone(_characterId);
    releaseClaimedSlot();
    duoRole = null;
    lifeConversation = null;
    duoInvited = false;
    dynamicNavQueue = [];
    dynamicNavIndex = 0;
    cachedCoordsInstruction = null;
    cachedCoords = null;
    agentStatus = 'IDLE';
  };

  const retrySmartAction = (objectId: string) => {
    const failedInstruction = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex];
    if (failedInstruction?.laundryStep) cancelLaundry('Destination inaccessible.');
    const failedActivity = hasLife && loop ? lifeActivity : null;
    if (hasLife) releaseLifeMeal(lifeId);
    const failedDuo = Boolean(duoRole) || isDuoSlot(objectId, failedInstruction?.slotId);
    const failedActors = blockedCoords?.actorBlockers;
    if (failedActivity) {
      endLifeInteraction('abandon');
      logLife('life_abandoned', `${LIFE_LABELS[failedActivity]} — activité indisponible, nouveau choix.`,
        { activity: failedActivity, reason: navigationError, needs: { ...life.needs } }, failedInstruction);
    }
    if (failedActivity) lifeActivity = null;
    executingRoutine = null;
    const departureOwner = route.owner;
    const session = duoSessionManager.getSessionFor(_characterId);
    const partners = [session?.participantA?.characterId, session?.participantB?.characterId]
      .filter((id): id is string => !!id && id !== _characterId);
    // Leaving as the leader closes the whole session, even before either arrival.
    duoSessionManager.leaveDuoZone(session?.participantA?.characterId ?? _characterId);
    resetDuoState();
    OccupancyManager.releaseAllForCharacter(_characterId);
    route.owner = departureOwner;
    routeInstruction = null;
    blockedCoords = null;
    navigationError = null;
    timer = 0;
    duoWaitTimer = 0;
    repeatIndex = 0;
    targetRepeats = 1;
    state.animation = 'idle';
    // Skip the remaining steps of the failed action, including its exit steps.
    while (scenario?.[stepIndex]?.smartObjectId === objectId) stepIndex++;
    if (hasLife && loop) {
      if (failedActivity) failedLifeTargets.set(`${objectId}:${(failedInstruction?.slotId ?? (failedActivity === 'walk' ? 'breathe' : '')).replace(/:role[AB]$/, '')}`,
        { environment: lifeEnvironment(), actors: failedActors,
          ...(failedDuo || failedActivity === 'social' ? { retryAt: life.elapsedSeconds + LIFE_SETTINGS.socialRetrySeconds } : {}) });
      lifeActivity = 'pause';
      if (!reactToLifeEvent(failedDuo ? 'Le moment à deux est indisponible.' : 'Cette place est indisponible.', 'thoughtful-head-shake')) pickNewAutonomousActivity();
    } else if (!failedInstruction?.skipWhenUnavailable) {
      const candidates = getAvailableAutonomousActivities(_characterId).filter(activity => activity.id !== objectId);
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      dynamicNavQueue = chosen ? buildSmartObjectInstructionSequence(chosen.id, chosen.slotId, _characterId) : [];
    }
    appLog(_characterId, `Action abandonnée (${objectId}) : ${hasLife && loop ? 'nouveau choix selon les besoins' : 'nouveau tirage d’une smartaction'}`, {
      category: 'object',
      action: 'retry_smartaction',
      actors: [_characterId],
      object: { id: objectId, label: SMART_OBJECTS[objectId]?.name },
    });
    for (const targetId of partners) {
      document.dispatchEvent(new CustomEvent('npc-retry-smartaction', { detail: { targetId, objectId } }));
    }
  };

  const pickNewAutonomousActivity = (excludedObjectId?: string) => {
    if (hasLife && loop) {
      const environment = lifeEnvironment();
      for (const [key, failure] of failedLifeTargets) {
        if (failure.environment !== environment || (failure.actors && !actorBlocksUnchanged(failure.actors))
          || (failure.retryAt !== undefined && life.elapsedSeconds >= failure.retryAt)) failedLifeTargets.delete(key);
      }
      const excluded = new Set(failedLifeTargets.keys());
      const candidates = getLaraLifeCandidates(lifeId, life.handsDirty, excluded)
        .filter(candidate => !excluded.has(`${candidate.id}:${candidate.slotId}`));
      announcedLifeActivity = false;
      const clock = lifeClock(life.elapsedSeconds);
      const dailyRoutine = updateLifeRoutine(life, clock);
      const routineActivity = nextLifeRoutineActivity(dailyRoutine);
      if (life.pajamas && !dailyRoutine) {
        life.pajamas = false;
        publish({ pajamas: false });
      }
      const handwashing = routineActivity && life.handsDirty ? candidates.find(entry => entry.activity === 'wash-hands') : undefined;
      let candidate = routineActivity
        ? handwashing ?? candidates.filter(entry => entry.activity === routineActivity)
          .sort((a, b) => distance(a, state) - distance(b, state))[0]
        : chooseLifeActivity(life.needs, candidates, state, life.lastActivity, clock.hour, LIFE_INITIAL_PREFERENCES[lifeId]);
      if (dailyRoutine) dailyRoutine.waiting = Boolean(routineActivity && !candidate);
      executingRoutine = candidate && candidate.activity === routineActivity ? dailyRoutine : null;
      if (!routineActivity && inspiration) {
        const inspired = candidates.find(entry => entry.activity === inspiration!.activity && (!inspiration!.objectId || entry.id === inspiration!.objectId)
          && (entry.activity === 'meal' ? life.needs.meal >= LIFE_SETTINGS.priority : life.needs[lifeNeed(entry.activity, life.needs)] > 0));
        if (inspired && !life.handsDirty && !Object.values(life.needs).some(need => need >= LIFE_SETTINGS.sleepPriority)) {
          candidate = inspired;
          logLife('life_inspired', `${actorName} choisit une activité inspirée par ${inspiration.fromId === 'google-nest-mini' ? 'la musique' : inspiration.fromId}.`, { ...inspiration });
        }
        inspiration = null;
      }
      const invitation = deferredInvitation;
      if (invitation) invitation.ready = false;
      if (!routineActivity && invitation && lifeInvitationResponse(life.needs, null, life.handsDirty, true, invitation.activity).status === 'accepted') {
        const mealSeats = invitation.activity === 'meal' && life.needs.meal >= LIFE_SETTINGS.priority && (lifeHousehold.meals.portions > 0 || lifeHousehold.meals.held[lifeId])
          ? candidates.filter(candidate => candidate.activity === 'meal') : [];
        const invited = invitation.activity === 'meal'
          ? mealSeats.find(candidate => candidate.id === invitation.objectId && candidate.slotId === invitation.slotId) ?? mealSeats.find(candidate => candidate.id === invitation.objectId) ?? mealSeats[0]
          : candidates.find(candidate => candidate.id === invitation.objectId && candidate.slotId === invitation.slotId && candidate.activity === invitation.activity);
        const solo = invited && ['dance', 'combat'].includes(invited.activity) && !isDuoSlot(invited.id, invited.slotId);
        const hostPresent = !solo || OccupancyManager.getReservations().some(reservation => reservation.characterId === invitation.fromId && reservation.slot.startsWith(`${invitation.objectId}:`));
        if (!invited || !hostPresent || (invitation.activity !== 'meal' && duoSessionManager.getSessionFor(invitation.fromId))) cancelDeferredInvitation(invitation.activity === 'meal' ? 'Le repas n’est plus disponible, aucune assise n’est libre ou la faim est déjà satisfaite.' : 'La personne ou la place n’est plus disponible.');
        else if (!candidate || (candidate.urgency ?? life.needs[lifeNeed(candidate.activity, life.needs)]) < LIFE_SETTINGS.sleepPriority
          || lifeNeed(candidate.activity, life.needs) === lifeNeed(invited.activity, life.needs)) {
          invitation.ready = true;
          candidate = invited;
        }
      }
      const spontaneous = !candidate;
      if (!routineActivity) candidate ??= chooseLifeLeisure(candidates.filter(entry => !isDuoSlot(entry.id, entry.slotId)), life.lastActivity);
      lifeActivity = candidate?.activity ?? 'pause';
      const needReason = spontaneous && candidate ? `${actorName} profite de son temps libre : activité choisie au hasard.`
        : candidate?.activity === 'wash-hands' ? `${actorName} se lave les mains après les toilettes.` : candidate
        ? `${candidate.activity === 'clean' ? HOME_TASKS[getHomeTask(candidate.id, candidate.slotId)!].label : LIFE_NEED_LABELS[lifeNeed(candidate.activity, life.needs)]} : ${Math.round(candidate.urgency ?? life.needs[lifeNeed(candidate.activity, life.needs)])} %.`
        : `${actorName} fait une pause ; aucune activité adaptée n’est disponible.`;
      const routine = candidate && routineActivities(clock.hour).includes(candidate.activity);
      const followUp = candidate && lifeFollowUp(life.lastActivity, candidate, life.needs);
      const routineStep = routineActivity === 'meal' ? 'Prendre le petit déjeuner' : routineActivity && LIFE_LABELS[routineActivity];
      const reason = dailyRoutine && routineStep
        ? `${LIFE_ROUTINE_LABELS[dailyRoutine.kind]} · ${candidate ? routineStep : `En attente de l’équipement pour « ${routineStep} »`}.`
        : candidate ? `${needReason} ${candidate.activity === 'wash-hands' ? 'Priorité sanitaire.'
        : (candidate.urgency ?? life.needs[lifeNeed(candidate.activity, life.needs)]) >= LIFE_SETTINGS.sleepPriority ? 'Besoin urgent.'
        : routine ? `Routine de ${clock.period.toLowerCase()}.` : 'Hors routine.'} ${LIFE_INITIAL_PREFERENCES[lifeId].some(activity => activity === candidate.activity) ? 'Goût initial. ' : ''}${followUp ?? ''}${candidate.mealPartnerId ? ` Repas près de ${LIFE_CHARACTER_LABELS[candidate.mealPartnerId as LifeCharacterId]}.` : ''}${deferredInvitation?.ready ? ` Invitation reportée de ${deferredInvitation.fromId}.` : ''}`.trim() : needReason;
      dynamicNavQueue = candidate ? buildLaraLifeInstructions(lifeId, candidate, excluded)
        : [{ type: 'WAIT', targetPos: [state.x, state.y, state.z], animation: 'idle', duration: LIFE_SETTINGS.pauseSeconds }];
      if (deferredInvitation?.ready && deferredInvitation.forcedAnimId) {
        const duo = getDuoAnimationForClip(deferredInvitation.forcedAnimId);
        if (!duo) throw new Error(`Duo reporté introuvable : ${deferredInvitation.forcedAnimId}`);
        for (const instruction of dynamicNavQueue) if (instruction.type === 'USE_OBJECT' && instruction.smartObjectId === deferredInvitation.objectId && instruction.slotId === deferredInvitation.slotId) instruction.animation = duo.animA;
      }
      if (deferredInvitation?.ready && candidate && ['dance', 'combat', 'meal'].includes(candidate.activity) && !isDuoSlot(candidate.id, candidate.slotId)) {
        announcedLifeActivity = true;
        logLife('life_invitation_resumed', `${actorName} reprend l’activité proposée après ses soins.`, { ...deferredInvitation });
        deferredInvitation = null;
      }
      dynamicNavIndex = 0;
      stepIndex = scenario?.length ?? 0;
      cachedCoords = null;
      cachedCoordsInstruction = null;
      routeInstruction = null;
      if (!postureTransition) agentStatus = 'IDLE';
      publish({ activity: LIFE_LABELS[lifeActivity], reason, needs: { ...life.needs } });
      logLife('life_decision', `🧭 ${LIFE_LABELS[lifeActivity]} — ${reason}`, {
        reason, activity: lifeActivity, initialPreferences: LIFE_INITIAL_PREFERENCES[lifeId], needs: { ...life.needs }, lastActivity: life.lastActivity, followUp,
        candidates: candidates.map(entry => ({ ...entry, need: entry.urgency ?? life.needs[lifeNeed(entry.activity, life.needs)],
          routine: routineActivities(clock.hour).includes(entry.activity), followUp: lifeFollowUp(life.lastActivity, entry, life.needs) })),
        excluded: [...failedLifeTargets.keys()],
      }, candidate ? { type: 'USE_OBJECT', smartObjectId: candidate.id, slotId: candidate.slotId } : undefined);
      return true;
    }
    const candidates = getAvailableAutonomousActivities(_characterId);

    const nonCurrent = excludedObjectId ? candidates.filter(c => c.id !== excludedObjectId) : candidates;
    const pool = nonCurrent.length > 0 ? nonCurrent : candidates;

    if (pool.length > 0) {
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      dynamicNavQueue = buildSmartObjectInstructionSequence(chosen.id, chosen.slotId, _characterId);
      dynamicNavIndex = 0;
      appLog(_characterId, `🎲 Sortie de contrôle manuel : tirage d'une nouvelle activité (${chosen.id})`, {
        category: 'object',
        action: 'resume_autonomous_new_activity',
        actors: [_characterId],
        object: { id: chosen.id, label: SMART_OBJECTS[chosen.id]?.name },
      });
      // Synchroniser stepIndex pour continuer logiquement dans le scénario après cette activité
      if (scenario && scenario.length > 0) {
        const chosenIdx = scenario.findIndex(s => s.smartObjectId === chosen.id);
        if (chosenIdx !== -1) {
          let nextIdx = chosenIdx;
          while (nextIdx < scenario.length && scenario[nextIdx].smartObjectId === chosen.id) nextIdx++;
          stepIndex = nextIdx;
        } else if (excludedObjectId) {
          while (stepIndex < scenario.length && scenario[stepIndex].smartObjectId === excludedObjectId) {
            stepIndex++;
          }
        }
      }
      return true;
    }

    // Fallback pour les scénarios non basés sur les smart objects
    if (scenario && scenario.length > 0) {
      const moveSteps = scenario
        .map((s, idx) => ({ s, idx }))
        .filter(({ s }) => s.type === 'MOVE_TO' && (!excludedObjectId || s.smartObjectId !== excludedObjectId));
      if (moveSteps.length > 0) {
        const chosenStep = moveSteps[Math.floor(Math.random() * moveSteps.length)];
        stepIndex = chosenStep.idx;
      } else {
        stepIndex = 0;
      }
      dynamicNavQueue = [];
      dynamicNavIndex = 0;
      return true;
    }

    return false;
  };

  // Process instruction changes on the next frame. Recursive retries can loop
  // forever within one frame when every object in a looping scenario is busy.
  const advance = (dt: number): AgentState => {
    const landingThisFrame = agentStatus === 'FALLING' && timer <= dt && cameraState.isSceneLaunched;
    const changedLanding = !deployment.hasCompleted && (spawnObstacleRevision !== getObstacleRevision() || landingThisFrame);
    if ((!initialProfileResolved || changedLanding) && enabled && hasAgentProfile(_characterId)) {
      cachedCoords = null;
      if (scenario?.length && scenario[0].type !== 'OBSERVE_OBJECT') {
        beginActorBlockCheck(_characterId);
        let first: ReturnType<typeof resolveInstructionCoords>;
        try { first = resolveInstructionCoords(spawnInstruction!, null, _characterId); }
        catch (error) {
          if (error instanceof NavigationBlockedError) error.actorBlockers = endActorBlockCheck(_characterId);
          throw error;
        } finally { endActorBlockCheck(_characterId); }
        if (first.tx !== 0 || first.tz !== 0) {
          state.x = first.tx;
          state.z = first.tz;
          if (_characterId === 'native' && hasSkyDrop && !deployment.hasCompleted && scenario[0].smartObjectId === 'desk-bollsidan-2') {
            const desk = getSmartObject('desk-bollsidan-2')!;
            const away = Math.atan2(first.tx - desk.position[0], first.tz - desk.position[2]);
            // Un pas de 60 cm pour dégager les genoux à l'atterrissage.
            state.x += Math.sin(away) * 60;
            state.z += Math.cos(away) * 60;
          }
          if (agentStatus !== 'WAITING' && agentStatus !== 'FALLING') {
            state.y = first.ty ?? 0;
            deployment.y = state.y;
          }
          startPos = { ...state, y: first.ty ?? 0 };
          const owner = first.owner ?? scenario[0].smartObjectId;
          route.owner = owner ? getInteractionOwner(owner) : undefined;
        }
      }
      initialProfileResolved = true;
      spawnObstacleRevision = getObstacleRevision();
    }
    const hasNavStepInUpdate = dynamicNavIndex < dynamicNavQueue.length;
    if (!scenario && !hasNavStepInUpdate && !postureTransition) {
      state.y = getWalkableGroundY(state.x, state.z);
      state.animation = 'idle';
      return state;
    }

    // ── 1. Gestion SkyDrop (Spawn / Chute / Atterrissage) ──
    if (agentStatus === 'WAITING' || agentStatus === 'FALLING') {
      if (!cameraState.isSceneLaunched) {
        state.animation = agentStatus === 'FALLING' ? 'falling' : 'idle';
        return state;
      }
    }

    if (agentStatus === 'WAITING') {
      delayTimer -= dt;
      deployment.delayTimer = delayTimer;
      if (delayTimer <= 0) {
        agentStatus = 'FALLING';
        timer = 6.0;
        state.isSpawned = true;
        deployment.status = 'FALLING';
        deployment.timer = 6.0;
        deployment.hasStarted = true;
      }
      state.animation = 'idle';
      return state;
    }

    if (agentStatus === 'FALLING') {
      if (LIMITED_ROOMS.some(room => isInRoom(room, startPos ?? state) && !OccupancyManager.hasRoomCapacity(room, _characterId))) {
        state.animation = 'falling-idle';
        return state;
      }
      if (!deployment.hasLoggedFalling) {
        deployment.hasLoggedFalling = true;
        appLog(_characterId, `🪂 Déploiement : Tombée du ciel en parachute`, {
          category: 'nav',
          action: 'deploy_fall',
          actors: [_characterId],
          animation: { id: 'falling', mode: 'solo', actorId: _characterId },
        });
      }
      timer -= dt;
      deployment.timer = timer;
      if (timer <= 0) {
        state.y = startPos?.y ?? 0;
        agentStatus = 'LANDING';
        timer = landingPhaseDuration;
        deployment.status = 'LANDING';
        deployment.timer = landingPhaseDuration;
        deployment.y = state.y;
        state.animation = landingAnimId;
        return state;
      } else {
        const p_inv = timer / 6.0;
        const targetY = startPos?.y ?? 0;
        state.y = targetY + (2500 - targetY) * (p_inv * p_inv * p_inv);
        deployment.y = state.y;
        state.animation = timer <= 3.0 ? 'falling-idle' : 'falling';
        return state;
      }
    }

    if (agentStatus === 'LANDING') {
      timer -= dt;
      deployment.timer = timer;
      if (timer <= 0) {
        agentStatus = 'IDLE';
        deployment.status = 'IDLE';
        deployment.hasCompleted = true;
        appLog(_characterId, `🎯 Déploiement terminé (Atterrissage réussi)`, {
          category: 'nav',
          action: 'deploy_landed',
          actors: [_characterId],
          animation: { id: landingAnimId, mode: 'solo', actorId: _characterId },
        });
      } else {
        state.animation = landingAnimId;
        return state;
      }
    }

    // Finish an explicitly configured transition before handling a replacement order.
    if (postureTransition && agentStatus !== 'TRANSITIONING') {
      agentStatus = 'TRANSITIONING';
      state.animation = postureTransition.animation;
    }
    // ── 1.5 Entrée ou sortie animée déclarée sur le slot ──
    if (agentStatus === 'TRANSITIONING') {
      const transition = postureTransition;
      if (!transition) throw new Error('Missing active posture transition');
      const playback = animationPlayback;
      state.animation = transition.animation;
      state.animationPaused = false;
      if (playback?.animation === transition.animation) {
        if (transition.destination) {
          const target = {
            x: transition.departure.x + (transition.destination.x - transition.departure.x) * playback.progress,
            z: transition.departure.z + (transition.destination.z - transition.departure.z) * playback.progress,
          };
          const previous = { x: state.x, z: state.z };
          const next = movePostureTransition(route, _characterId, previous, target, transition.owner!);
          state.x = next.x;
          state.z = next.z;
          state.animationPaused = distance(next, target) > BOOLEAN_PRECISION;
          if (state.animationPaused && (route.error || route.waitReason)) {
            reportNavigationStop(route.error ?? route.waitReason!, transition.owner ?? 'sortie de posture', transition.destination);
          }
        }
        state.y = transition.y * (1 - playback.progress);
      }
      if (playback?.animation === transition.animation && playback.finished && !state.animationPaused) {
        postureTransition = null;
        if (transition.releaseSlot) releaseClaimedSlot();
        agentStatus = transition.nextStatus;
        state.animation = transition.targetAnimation;
      }
      if (agentStatus !== 'MOVING') return state;
    }

    if (laundryReturn) {
      laundryReturn.remaining -= dt;
      if (laundryReturn.remaining <= 0 && agentStatus === 'IDLE' && !dynamicNavQueue.length && !claimedSlot) {
        interruptLife('Reprise de la lessive.');
        dynamicNavQueue = buildLaundry(laundryReturn.stage);
        dynamicNavIndex = 0;
        laundryReturn = null;
      }
    }
    const scenarioLength = scenario ? scenario.length : 0;

    // ── 2. Fin de scénario / Bouclage ──
    if (stepIndex >= scenarioLength && dynamicNavQueue.length === 0) {
      releaseClaimedSlot();
      if (hasLife && loop) {
        pickNewAutonomousActivity();
        return state;
      }
      if (loop && scenarioLength > 0) {
        stepIndex = 0;
        resetRoute(route, _characterId);
        routeInstruction = null;
        cachedCoordsInstruction = null;
        cachedCoords = null;
        const loopKey = `loop-${_characterId}`;
        if (lastLog !== loopKey) {
          lastLog = loopKey;
          appLog(_characterId, '🔄 Nouveau cycle d\'activité autonome', {
            category: 'nav',
            action: 'cycle_restart',
            actors: [_characterId],
          });
        }
      } else {
        if (agentStatus !== 'FINISHED') {
          agentStatus = 'FINISHED';
          if (onComplete) onComplete();
        }
        state.y = getWalkableGroundY(state.x, state.z);
        state.animation = 'idle';
        return state;
      }
    }

    const hasNavStep = dynamicNavIndex < dynamicNavQueue.length;
    const currentInstruction = hasNavStep
      ? dynamicNavQueue[dynamicNavIndex]
      : (scenario ? scenario[stepIndex] : null);

    if (!currentInstruction) {
      state.y = getWalkableGroundY(state.x, state.z);
      state.animation = 'idle';
      return state;
    }

    // ── 3. État IDLE : Initialisation et réservation de l'instruction ──
    if (agentStatus === 'IDLE') {
      const cleaningTask = getHomeTask(currentInstruction.smartObjectId, currentInstruction.slotId);
      if (loop && (!hasNavStep || lifeActivity === 'clean') && cleaningTask && homeDirt[cleaningTask] < LIFE_SETTINGS.priority) {
        advanceToNextStep(hasNavStep);
        return state;
      }
      if (currentInstruction.smartObjectId && currentInstruction.type !== 'OBSERVE_OBJECT') {
        if (currentInstruction.skipWhenUnavailable) {
          const object = SMART_OBJECTS[currentInstruction.smartObjectId];
          const slot = object?.slots.find(slot => slot.slotId === currentInstruction.slotId);
          const owner = slot?.navigationOwner ?? currentInstruction.smartObjectId;
          // A built-in fixture such as the shower is routed through its door, not a furniture obstacle.
          if (!object?.approachDoor && ![...furnitureObstacles.values()].some(obstacle => obstacle.owner === owner)) {
            advanceToNextStep(hasNavStep);
            return state;
          }
        }
        if (!OccupancyManager.canUseObject(currentInstruction.smartObjectId, _characterId)) {
          appLog(_characterId, `⚠️ Activité devenue indisponible : ${currentInstruction.smartObjectId}`, {
            category: 'object', action: 'access_denied', actors: [_characterId],
            object: { id: currentInstruction.smartObjectId, slotId: currentInstruction.slotId },
          });
          retrySmartAction(currentInstruction.smartObjectId);
          return state;
        }
        const objId = currentInstruction.smartObjectId;
        let reqSlotId = currentInstruction.slotId || SMART_OBJECTS[objId]?.slots[0]?.slotId || 'default';
        if (currentInstruction.laundryStep && OccupancyManager.isSlotOccupied(objId, reqSlotId, _characterId)) {
          state.animation = 'idle';
          return state;
        }
        const isDuo = isDuoSlot(objId, reqSlotId);
        if (hasLife && loop && lifeActivity && OccupancyManager.isSlotOccupied(objId, reqSlotId, _characterId)) {
          retrySmartAction(objId);
          return state;
        }
        if (isDuo) {
          let role = duoRole;
          if (!role) {
            const duoRes = startAgentDuoSession(objId, reqSlotId);
            if (!duoRes && hasLife && loop && lifeActivity) {
              retrySmartAction(objId);
              return state;
            }
            if (duoRes && duoRes.targetA !== _characterId && duoRes.targetB !== _characterId) {
              agentStatus = 'IDLE';
              state.animation = 'idle';
              releaseClaimedSlot();
              advanceToNextStep(hasNavStep);
              return state;
            }
            if (duoRes) {
              if (duoRes.targetB === _characterId) {
                role = 'roleB';
                duoRole = 'roleB';
                currentInstruction.targetPos = duoRes.posB;
                currentInstruction.slotId = `${duoRes.actualSlotId}:roleB`;
                currentInstruction.rotY = duoRes.rotB;
                claimedSlot = { objectId: objId, slotId: `${duoRes.actualSlotId}:roleB` };
              } else if (duoRes.targetA === _characterId) {
                role = 'roleA';
                duoRole = 'roleA';
                currentInstruction.targetPos = duoRes.posA;
                currentInstruction.slotId = `${duoRes.actualSlotId}:roleA`;
                currentInstruction.rotY = duoRes.rotA;
                claimedSlot = { objectId: objId, slotId: `${duoRes.actualSlotId}:${duoRole}` };
              }
              // Invalider le cache de coords pour forcer le recalcul avec targetPos
              cachedCoordsInstruction = null;
              cachedCoords = null;
            }
            if (role) duoRole = role;
          }
          if (role) {
            duoRole = role;
            if (!claimedSlot) {
              // Fallback si le claimedSlot n'a pas été défini ci-dessus (ex: roleA via onInvite)
              currentInstruction.slotId = reqSlotId || role;
              claimedSlot = { objectId: objId, slotId: currentInstruction.slotId };
            }
          } else if (loop && scenario) {
            while (stepIndex < scenario.length && scenario[stepIndex].smartObjectId === objId) {
              stepIndex++;
            }
            dynamicNavQueue = [];
            dynamicNavIndex = 0;
            cachedCoordsInstruction = null;
            cachedCoords = null;
            return state;
          }
        } else if (claimedSlot?.objectId !== objId || (currentInstruction.slotId && claimedSlot?.slotId !== reqSlotId)) {
          if (claimedSlot && (claimedSlot.objectId !== objId || claimedSlot.slotId !== reqSlotId)) {
            releaseClaimedSlot();
          }
          if (OccupancyManager.isSlotOccupied(objId, reqSlotId, _characterId)) {
            if (hasLife && loop && lifeActivity) { retrySmartAction(objId); return state; }
            const altSlotId = OccupancyManager.getAvailableSlot(objId, _characterId, currentInstruction.slotId);
            if (altSlotId) {
              currentInstruction.slotId = altSlotId;
              const newSlot = SMART_OBJECTS[objId]?.slots.find(s => s.slotId === altSlotId);
              if (newSlot) {
                const resolved = resolveSlotAnimation(newSlot);
                currentInstruction.animation = resolved.animation;
                currentInstruction.duration = newSlot.duration;
                currentInstruction.rotY = resolved.rotY;
              }
              OccupancyManager.claimSlot(objId, altSlotId, _characterId);
              claimedSlot = { objectId: objId, slotId: altSlotId };
              cachedCoordsInstruction = null;
              cachedCoords = null;
              if (currentInstruction.type === 'MOVE_TO') {
                // A different action can require a different approach and bed
                // climb. Replace the whole routine, including its exit steps.
                const queue = hasNavStep ? dynamicNavQueue : scenario;
                if (!queue) throw new Error(`Missing instruction queue for ${objId}`);
                const index = hasNavStep ? dynamicNavIndex : stepIndex;
                let end = index;
                while (end < queue.length && queue[end].smartObjectId === objId) end++;
                queue.splice(index, end - index, ...buildSmartObjectInstructionSequence(objId, altSlotId, _characterId));
                resetRoute(route, _characterId);
                return state;
              }
            } else {
              const occupant = OccupancyManager.getOccupant(objId, reqSlotId);
              const objName = SMART_OBJECTS[objId]?.name || objId;

              if (hasNavStep) {
                appLog(_characterId, `⚠️ ${objName} est occupé${occupant ? ` (${occupant})` : ''}, action ignorée`, {
                  category: 'object',
                  action: 'slot_occupied',
                  actors: [_characterId],
                  object: { id: objId, label: objName, slotId: reqSlotId },
                });
                while (dynamicNavIndex < dynamicNavQueue.length &&
                       dynamicNavQueue[dynamicNavIndex].smartObjectId === objId) {
                  dynamicNavIndex++;
                }
                if (dynamicNavIndex >= dynamicNavQueue.length) {
                  dynamicNavQueue = [];
                  dynamicNavIndex = 0;
                }
                resetRoute(route, _characterId);
                cachedCoordsInstruction = null;
                cachedCoords = null;
                return state;
              } else if (scenario) {
                appLog(_characterId, `⚠️ ${objName} est occupé${occupant ? ` (${occupant})` : ''}, recherche d'une autre place...`, {
                  category: 'object',
                  action: 'slot_occupied',
                  actors: [_characterId],
                  object: { id: objId, label: objName, slotId: reqSlotId },
                });
                while (stepIndex < scenario.length && scenario[stepIndex].smartObjectId === objId) {
                  stepIndex++;
                }
                dynamicNavQueue = [];
                dynamicNavIndex = 0;
                resetRoute(route, _characterId);
                cachedCoordsInstruction = null;
                cachedCoords = null;
                return state;
              } else {
                appLog(_characterId, `⚠️ ${objName} est actuellement occupé${occupant ? ` (${occupant})` : ''}`, {
                  category: 'object',
                  action: 'slot_occupied',
                  actors: [_characterId],
                  object: { id: objId, label: objName, slotId: reqSlotId },
                });
                agentStatus = 'FINISHED';
                if (onComplete) onComplete();
                state.animation = 'idle';
                return state;
              }
            }
          } else {
            OccupancyManager.claimSlot(objId, reqSlotId, _characterId);
            claimedSlot = { objectId: objId, slotId: reqSlotId };
            const chosenSlot = SMART_OBJECTS[objId]?.slots.find(s => s.slotId === reqSlotId);
            if (chosenSlot && !currentInstruction.animation) {
              const resolved = resolveSlotAnimation(chosenSlot);
              currentInstruction.animation = resolved.animation;
              if (chosenSlot.duration && !currentInstruction.duration) currentInstruction.duration = chosenSlot.duration;
              if (currentInstruction.rotY === undefined) currentInstruction.rotY = resolved.rotY;
            }
          }
        } else if (!currentInstruction.animation) {
          const targetSlotId = reqSlotId || claimedSlot?.slotId;
          const chosenSlot = SMART_OBJECTS[objId]?.slots.find(s => s.slotId === targetSlotId);
          if (chosenSlot) {
            const resolved = resolveSlotAnimation(chosenSlot);
            currentInstruction.animation = resolved.animation;
            if (chosenSlot.duration && !currentInstruction.duration) currentInstruction.duration = chosenSlot.duration;
            if (currentInstruction.rotY === undefined) currentInstruction.rotY = resolved.rotY;
          }
        }
      }

      if (currentInstruction.type === 'PREPARE_OBJECT') {
        const objectId = currentInstruction.smartObjectId;
        if (objectId !== 'drona-kitchen-diy' && objectId !== 'drona-kitchen-electronics') throw new Error(`Unknown object preparation ${objectId}`);
        state.animation = 'idle';
        const logKey = `prepare-${stepIndex}-${dynamicNavIndex}`;
        if (lastLog !== logKey) {
          lastLog = logKey;
          appLog(_characterId, '🪑 Arrivé devant le rangement : dégagement du mobilier avant utilisation', {
            category: 'object', action: 'object_prepare', actors: [_characterId], object: { id: objectId, slotId: currentInstruction.slotId },
          });
        }
        if (!prepareKitchenStorageAccess(_characterId)) return state;
        advanceToNextStep(hasNavStep);
        return state;
      }
      if (currentInstruction.type === 'MOVE_TO' || currentInstruction.type === 'RETURN_TO_START' || currentInstruction.type === 'USE_OBJECT' || currentInstruction.type === 'OBSERVE_OBJECT') {
        const target = getResolvedCoords(currentInstruction);
        const next = hasNavStep ? dynamicNavQueue[dynamicNavIndex + 1] : scenario?.[stepIndex + 1];
        if (currentInstruction.type === 'MOVE_TO' && next?.smartObjectId && next.smartObjectId === currentInstruction.smartObjectId
          && (next.navigation === 'interaction' || next.type === 'USE_OBJECT') && hasAgentProfile(_characterId)) {
          const object = getSmartObject(next.smartObjectId), slot = object?.slots.find(slot => slot.slotId === next.slotId);
          if (object && slot?.offset) prepareInteractionNavigation(_characterId, slot.navigationOwner ?? object.id, { x: slot.offset[0], z: slot.offset[2] });
        }

        if (hasLife) currentWalkAnim = chooseWalkAnimation();
        agentStatus = 'MOVING';
        state.animation = currentWalkAnim;
        const logKey = `move-${stepIndex}-${dynamicNavIndex}-${target.label}`;
        if (lastLog !== logKey) {
          lastLog = logKey;
          const walkAnimId = resolveAnimationId(currentWalkAnim || 'walk');
          const walkAnimDef = getAnimationDef(walkAnimId);
          const animName = walkAnimDef?.label || (currentWalkAnim || 'walk')
            .split('/').pop()?.replace('.glb', '').replace(/^(anim_|miley_armature_)/, '').replace(/_/g, ' ') || 'walk';
          const objId = currentInstruction.smartObjectId;
          appLog(_characterId, `🚶‍♂️ Marche vers ${target.label} (${target.tx.toFixed(0)}, ${target.tz.toFixed(0)}) [${animName}]`, {
            category: 'nav',
            action: 'walk_to',
            actors: [_characterId],
            animation: { id: walkAnimDef?.id ?? walkAnimId, mode: 'solo', label: animName, actorId: _characterId },
            object: objId ? { id: objId, label: SMART_OBJECTS[objId]?.name || target.label, slotId: currentInstruction.slotId } : undefined,
          });
        }
      } else if (currentInstruction.type === 'INTERACT' || currentInstruction.type === 'WAIT') {
        const target = getResolvedCoords(currentInstruction);
        triggerInstructionEvent(currentInstruction);

        agentStatus = 'INTERACTING';
        if (currentInstruction.smartObjectId === 'desk-bollsidan-2') {
          setDesk2SmartActionState(_characterId, true);
        }
        if (!currentInstruction.animation && target.anim) currentInstruction.animation = target.anim;
        if (currentInstruction.rotY === undefined && target.rotY !== undefined) currentInstruction.rotY = target.rotY;
        if (!currentInstruction.duration && target.duration) currentInstruction.duration = target.duration;
        timer = currentInstruction.duration || target.duration || 1.0;
        if (currentInstruction.waitForAnimation && currentInstruction.rotY !== undefined) state.rotY = currentInstruction.rotY;
        const resolvedAnimId = resolveAnimationId(currentInstruction.animation || target.anim || 'idle');
        state.animation = resolvedAnimId;

        const animation = currentInstruction.animation || target.anim || '';
        const objId = currentInstruction.smartObjectId;
        const objName = objId ? (SMART_OBJECTS[objId]?.name || objId) : '';
        const logKey = `interact-${stepIndex}-${dynamicNavIndex}-${animation}-${objName}`;
        if (lastLog !== logKey) {
          lastLog = logKey;
          const slotInfo = currentInstruction.slotId ? ` (slot ${currentInstruction.slotId})` : '';
          const triggerInfo = currentInstruction.triggerEventKey ? ` ⚡ ${currentInstruction.triggerEventKey}` : '';
          const animDef = getAnimationDef(resolvedAnimId);
          const label = animDef?.label || (animation
            ? animation.replace('animations/', '').replace('.glb', '').replace(/^(anim_|miley_armature_)/, '').replace(/_/g, ' ')
            : currentInstruction.type);
          const objPrefix = objName ? `[${objName}${slotInfo}] ` : '';
          appLog(_characterId, `🎭 Action: ${objPrefix}${label}${triggerInfo} (${timer.toFixed(1)}s) · position monde (${state.x.toFixed(1)}, ${state.y.toFixed(1)}, ${state.z.toFixed(1)})`, {
            category: objId ? 'object' : 'anim',
            action: 'interact',
            actors: [_characterId],
            animation: { id: animDef?.id ?? resolvedAnimId, mode: 'solo', label, actorId: _characterId },
            object: objId ? { id: objId, label: objName, slotId: currentInstruction.slotId } : undefined,
          });
        }
      } else if (currentInstruction.type === 'ROTATE_360') {
        agentStatus = 'INTERACTING';
        const duration = currentInstruction.duration || 5.0;
        timer = duration;
        const resolvedAnimId = resolveAnimationId(currentInstruction.animation || 'idle');
        state.animation = resolvedAnimId;
        const logKey = `rotate360-${stepIndex}-${dynamicNavIndex}`;
        if (lastLog !== logKey) {
          lastLog = logKey;
          appLog(_characterId, `🔄 Inspection 360° en cours (${duration.toFixed(1)}s)`, {
            category: 'anim',
            action: 'rotate_360',
            actors: [_characterId],
            animation: { id: resolvedAnimId, mode: 'solo', actorId: _characterId },
          });
        }
      }
    }

    // ── 4. Déplacement (MOVING) ──
    if (agentStatus === 'MOVING' || agentStatus === 'BLOCKED') {
      const target = getResolvedCoords(currentInstruction);
      const entering = currentInstruction.type === 'USE_OBJECT' && target.entryAnimation && target.approach
        && distance(state, { x: target.tx, z: target.tz }) > BOOLEAN_PRECISION;
      const goal = entering ? target.approach! : { x: target.tx, z: target.tz };
      if ([target.entryAnimation, target.exitAnimation].some(animation => animation && !postureDistances.has(resolveAnimationId(animation)))) {
        state.animation = NAVIGATION_WAIT_ANIMATION;
        return state;
      }

      if (!hasAgentProfile(_characterId)) return state;
      if (routeInstruction !== currentInstruction) {
        resetRoute(route, _characterId, currentInstruction.protectedDoor);
        routeInstruction = currentInstruction;
        if (target.approach) {
          route.approach = target.approach;
          route.interactionTarget = { x: target.tx, z: target.tz };
        }
      }
      const isDuoAction = isDuoSlot(currentInstruction.smartObjectId, currentInstruction.slotId) || !!duoRole;
      const speed = walkSpeed();
      const oldPosition = { x: state.x, z: state.z };
      const position = followRoute(route, _characterId, oldPosition, goal, speed * dt,
        (direction, remaining) => {
          const steering = computeSteeringVector(_characterId, oldPosition.x, oldPosition.z, direction.x, direction.z, remaining);
          return { x: steering.steerX, z: steering.steerZ };
        }, target.owner ?? currentInstruction.smartObjectId, currentInstruction.type === 'USE_OBJECT' || currentInstruction.navigation === 'interaction'
          || (currentInstruction.type === 'RETURN_TO_START' && Boolean(target.owner)), currentInstruction.protectedDoor);
      state.x = position.x;
      state.z = position.z;
      const moved = distance(oldPosition, position);
      if (currentInstruction.navigation === 'interaction' && target.ty !== undefined) {
        if (moved > 0) {
          const remaining = distance(oldPosition, { x: target.tx, z: target.tz });
          state.y += (target.ty - state.y) * Math.min(1, moved / remaining);
        }
      } else {
        state.y = getWalkableGroundY(state.x, state.z);
      }
      if (moved > 0) state.rotY = computeRotYStep(state.rotY, Math.atan2(position.x - oldPosition.x, position.z - oldPosition.z), ROT_SPEED, dt);
      if (route.error) {
        state.animation = NAVIGATION_BLOCKED_ANIMATION;
        agentStatus = 'BLOCKED';
        reportNavigationStop(route.error, target.label, { x: target.tx, z: target.tz });
        if (currentInstruction.smartObjectId || (hasLife && loop && lifeActivity === 'walk')) {
          retrySmartAction(currentInstruction.smartObjectId ?? 'garden-fresh-air');
        }
        return state;
      }
      const recovery = recoverStall?.(currentInstruction, dt, moved > BOOLEAN_PRECISION || distance(position, goal) <= BOOLEAN_PRECISION, route.waitReason);
      if (recovery === 'replan') {
        failedApproach = { instruction: currentInstruction, point: goal };
        blockedCoords = null;
        cachedCoordsInstruction = null;
        routeInstruction = null;
        resetRoute(route, _characterId, currentInstruction.protectedDoor);
        reportNavigationStop('Recherche un autre passage', target.label, goal, undefined, true);
        return state;
      }
      if (recovery === 'abandon') {
        reportNavigationStop('Trajet abandonné après recalcul', target.label, goal);
        if (currentInstruction.smartObjectId) retrySmartAction(currentInstruction.smartObjectId);
        else {
          abandonedMove = currentInstruction;
          resetRoute(route, _characterId);
          agentStatus = 'BLOCKED';
          state.animation = NAVIGATION_BLOCKED_ANIMATION;
        }
        return state;
      }
      if (route.waitReason?.startsWith('Laisse passer ')) {
        reportNavigationStop(route.waitReason, target.label, goal, undefined, true);
      } else if (moved === 0 && dt > 0 && distance(position, { x: target.tx, z: target.tz }) >= 1e-6) {
        reportNavigationStop(route.waitReason ?? 'Aucun déplacement produit par le suivi du trajet (cause non identifiée)', target.label, { x: target.tx, z: target.tz });
      } else if (moved > 0 && navigationError) {
        const objId = currentInstruction.smartObjectId;
        appLog(_characterId, `✅ Navigation reprise vers ${target.label}`, {
          category: 'nav',
          action: 'nav_resumed',
          actors: [_characterId],
          object: objId ? { id: objId, label: target.label, slotId: currentInstruction.slotId } : undefined,
        });
        navigationError = null;
      }
      agentStatus = 'MOVING';
      if (distance(position, goal) < 1e-6) {
        if (entering) {
          postureTransition = {
            animation: resolveAnimationId(target.entryAnimation!),
            nextStatus: 'MOVING',
            targetAnimation: resolveAnimationId(currentInstruction.animation ?? target.anim ?? 'idle'),
            y: state.y, departure: { ...position },
            destination: { x: target.tx, z: target.tz }, owner: target.owner ?? currentInstruction.smartObjectId,
          };
          animationPlayback = null;
          state.rotY = currentInstruction.rotY ?? target.rotY ?? state.rotY;
          state.animation = postureTransition.animation;
          agentStatus = 'TRANSITIONING';
          return state;
        }
        if (currentInstruction.smartObjectId) { state.x = target.tx; state.z = target.tz; }
        state.y = target.ty !== undefined ? target.ty : getWalkableGroundY(state.x, state.z);

        if (currentInstruction.type === 'OBSERVE_OBJECT') {
          agentStatus = 'INTERACTING';
          timer = currentInstruction.duration!;
          const idleAnimId = resolveAnimationId('idle');
          state.animation = idleAnimId;
          const objId = currentInstruction.smartObjectId;
          appLog(_characterId, `👀 Observation : ${target.label}`, {
            category: 'object',
            action: 'observe',
            actors: [_characterId],
            animation: { id: idleAnimId, mode: 'solo', actorId: _characterId },
            object: objId ? { id: objId, label: target.label, slotId: currentInstruction.slotId } : undefined,
          });
        } else if (currentInstruction.type === 'USE_OBJECT') {
          const objId = currentInstruction.smartObjectId;
          if (objId) route.owner = getInteractionOwner(target.owner ?? objId);
          const slotId = currentInstruction.slotId || (objId ? SMART_OBJECTS[objId]?.slots[0]?.slotId : undefined) || 'default';
          if (objId && OccupancyManager.isSlotOccupied(objId, slotId, _characterId)) {
            if (currentInstruction.laundryStep) {
              releaseClaimedSlot();
              agentStatus = 'IDLE';
              state.animation = 'idle';
              return state;
            }
            if (hasLife && loop && lifeActivity) { retrySmartAction(objId); return state; }
            const occupant = OccupancyManager.getOccupant(objId, slotId);
            const objName = SMART_OBJECTS[objId]?.name || objId;
            appLog(_characterId, `⚠️ ${objName} est déjà occupé${occupant ? ` (${occupant})` : ''} à l'arrivée, passage à la suite`, {
              category: 'object',
              action: 'slot_occupied',
              actors: [_characterId],
              object: { id: objId, label: objName, slotId },
            });
            releaseClaimedSlot();
            agentStatus = 'IDLE';
            advanceToNextStep(hasNavStep);
            return state;
          }

          if (objId && (!claimedSlot || claimedSlot.objectId !== objId)) {
            OccupancyManager.claimSlot(objId, slotId, _characterId);
            claimedSlot = { objectId: objId, slotId };
          }

          if (currentInstruction.smartObjectId === 'desk-bollsidan-2') {
            setDesk2SmartActionState(_characterId, true);
          }
          repeatIndex = 0;
          targetRepeats = currentInstruction.repeatCount ?? target.repeatCount ?? 1;
          repeatVariation = currentInstruction.repeatVariation ?? target.repeatVariation ?? false;

          if (isDuoAction) {
            duoSessionManager.markReady(_characterId);
            duoWaitTimer = 0;
            const animState = duoSessionManager.getCurrentAnimState(_characterId);
            if (animState && duoRole) {
              state.animation = duoRole === 'roleA' ? animState.clipA : animState.clipB;
            } else {
              state.animation = duoRole === 'roleA'
                ? 'female-standing-pose'
                : 'female-standing-pose-1';
            }
          }

          if (!currentInstruction.animation && target.anim) currentInstruction.animation = target.anim;
          if (currentInstruction.rotY === undefined && target.rotY !== undefined) currentInstruction.rotY = target.rotY;
          if (!currentInstruction.duration && target.duration) currentInstruction.duration = target.duration;

          if (!isDuoAction) {
            const rawAnim = currentInstruction.animation || target.anim || '';
            const duoDef = currentInstruction.smartObjectId ? getDuoAnimationForClip(rawAnim) : undefined;

            if (duoDef && !duoRole) {
              const duoRes = startAgentDuoSession(currentInstruction.smartObjectId!, currentInstruction.slotId, duoDef.id);
              if (!duoRes || (duoRes.targetA !== _characterId && duoRes.targetB !== _characterId)) {
                agentStatus = 'IDLE';
                state.animation = 'idle';
                releaseClaimedSlot();
                advanceToNextStep(hasNavStep);
                return state;
              }
              if (duoRes) {
                duoRole = duoRes.targetB === _characterId ? 'roleB' : 'roleA';
                duoSessionManager.markReady(_characterId);
                duoWaitTimer = 0;
                claimedSlot = { objectId: currentInstruction.smartObjectId!, slotId: `${duoRes.actualSlotId}:${duoRole}` };
                const isSittingDuo = Boolean(currentInstruction.slotId?.includes('sit') || currentInstruction.smartObjectId?.includes('chair') || currentInstruction.smartObjectId?.includes('sofa'));
                state.animation = isSittingDuo ? 'sitting-idle' : 'female-standing-pose';
              }
            }

            if (!duoRole) {
              const explicitDuration = currentInstruction.duration || target.duration;
              const estimated = getEstimatedClipDuration(currentInstruction.animation || target.anim);
              timer = explicitDuration || (estimated <= 1.0 ? 10.0 : estimated);
              state.animation = resolveAnimationId(currentInstruction.animation || target.anim || 'idle');
            }
          }

          agentStatus = 'INTERACTING';
          if (objId === 'cuisine-group' && slotId === 'cook-stove') startCooking(_characterId);
          state.y = target.ty ?? 0;
          if (currentInstruction.rotY !== undefined) state.rotY = currentInstruction.rotY;

          triggerInstructionEvent(currentInstruction);

          const animation = currentInstruction.animation || target.anim || '';
          const isDuoWaiting = (isDuoAction || !!duoRole) && duoSessionManager.isWaitingPartner(_characterId);
          if (!isDuoWaiting) {
            const objName = currentInstruction.smartObjectId ? (SMART_OBJECTS[currentInstruction.smartObjectId]?.name || currentInstruction.smartObjectId) : '';
            const logKey = `interact-${stepIndex}-${animation}-${objName}`;
            if (lastLog !== logKey) {
              lastLog = logKey;
              const slotInfo = currentInstruction.slotId ? ` (slot ${currentInstruction.slotId})` : '';
              const triggerInfo = currentInstruction.triggerEventKey ? ` ⚡ ${currentInstruction.triggerEventKey}` : '';
              const label = animation
                ? animation.replace('animations/', '').replace('.glb', '').replace(/^(anim_|miley_armature_)/, '').replace(/_/g, ' ')
                : 'USE_OBJECT';
              const objPrefix = objName ? `[${objName}${slotInfo}] ` : '';
              const repeatsInfo = targetRepeats > 1 ? ` x${targetRepeats}` : '';
              const resolvedUseAnimId = resolveAnimationId(animation || 'idle');
              const useAnimDef = getAnimationDef(resolvedUseAnimId);
              appLog(_characterId, `🎭 Action: ${objPrefix}${label}${triggerInfo} (${timer.toFixed(1)}s${repeatsInfo}) · position monde (${state.x.toFixed(1)}, ${state.y.toFixed(1)}, ${state.z.toFixed(1)})`, {
                category: objId ? 'object' : 'anim',
                action: 'use_object',
                actors: [_characterId],
                animation: { id: useAnimDef?.id ?? resolvedUseAnimId, mode: 'solo', label: useAnimDef?.label ?? label, actorId: _characterId },
                object: objId ? { id: objId, label: objName, slotId } : undefined,
              });
            }
          }
        } else {
          agentStatus = 'IDLE';
          if (!hasLife) currentWalkAnim = chooseWalkAnimation();
          advanceToNextStep(hasNavStep);
        }
      } else {
        state.animation = moved > 0 ? currentWalkAnim : NAVIGATION_WAIT_ANIMATION;
      }
    } else if (agentStatus === 'INTERACTING') {
      // Observation never resolves a slot animation or joins a duo session.
      if (currentInstruction.type === 'OBSERVE_OBJECT') {
        const target = getResolvedCoords(currentInstruction);
        if (distance(state, { x: target.tx, z: target.tz }) >= 1e-6) {
          agentStatus = 'MOVING';
          return state;
        }
        state.animation = resolveAnimationId('idle');
        state.rotY = computeRotYStep(state.rotY, target.rotY!, ROT_SPEED, dt);
        timer -= dt;
        if (timer <= 0) {
          agentStatus = 'IDLE';
          advanceToNextStep(hasNavStep);
        }
        return state;
      }
      // ── 5. Interactions (INTERACTING) ──
      const isDuoAction = isDuoSlot(currentInstruction.smartObjectId, currentInstruction.slotId)
        || !!duoRole;
      if (isDuoAction) {
        const conversation = duoSessionManager.getCurrentAnimState(_characterId);
        const conversationClip = duoRole === 'roleB' ? conversation?.clipB : conversation?.clipA;
        const isEnded = handleDuoInteraction({
          characterId: _characterId,
          dt: conversationClip && (state.animationPaused || animationPlayback?.animation !== conversationClip) ? 0 : dt,
          waitDt: hasLife && loop && lifeActivity ? dt / useLaraLifeStore.getState().speed : dt,
          state: state,
          duoRole: duoRole,
          duoWaitTimer: duoWaitTimer,
          duoInvited: duoInvited,
          onSessionEnded: (completed) => {
            if (hasLife && loop && lifeActivity && !completed && !lifeConversation?.isSessionComplete) retrySmartAction(currentInstruction.smartObjectId!);
            else {
              resetDuoState();
              advanceToNextStep(hasNavStep);
            }
          },
          setDuoWaitTimer: (t) => { duoWaitTimer = t; },
          setDuoInvited: (inv) => { duoInvited = inv; }
        });

        if (isEnded) {
          agentStatus = 'IDLE';
          if (!hasLife) currentWalkAnim = chooseWalkAnimation();
          return state;
        }
        return state;
      }

      if (currentInstruction.type === 'ROTATE_360') {
        const totalDuration = currentInstruction.duration || 5.0;
        const turnSpeed = (2 * Math.PI) / totalDuration;
        state.rotY = (state.rotY + turnSpeed * dt) % (2 * Math.PI);
        state.animation = resolveAnimationId(currentInstruction.animation || 'idle');

        timer -= dt;
        if (timer <= 0) {
          agentStatus = 'IDLE';
          advanceToNextStep(hasNavStep);
        }
        return state;
      }

      const target = getResolvedCoords(currentInstruction);
      const cooking = currentInstruction.smartObjectId === 'cuisine-group' && currentInstruction.slotId === 'cook-stove';
      const cookingTime = kitchenCooking.session?.elapsed ?? 0;
      const cookingGesture = cookingTime < 5 || cookingTime >= 13 ? 'take-book-shelf' : 'cooking-stir-pan';
      state.animation = resolveAnimationId(cooking ? cookingGesture : currentInstruction.animation || target.anim || 'idle');
      if (currentInstruction.type === 'USE_OBJECT' || currentInstruction.type === 'INTERACT') {
        if (currentInstruction.smartObjectId) { state.x = target.tx; state.z = target.tz; }
        state.y = target.ty !== undefined ? target.ty : getWalkableGroundY(state.x, state.z);
      }

      const targetRotY = currentInstruction.rotY !== undefined ? currentInstruction.rotY : target.rotY;
      if (targetRotY !== undefined) {
        state.rotY = computeRotYStep(state.rotY, targetRotY, ROT_SPEED, dt);
      }

      if (currentInstruction.waitForAnimation) {
        const playback = animationPlayback;
        if (playback?.animation !== state.animation || !playback.finished) return state;
        timer = 0;
      }
      if (!cooking && hasLife && loop && lifeActivity && animationPlayback?.animation !== state.animation) return state;
      if (cooking) {
        const complete = advanceCooking(_characterId, state.animationPaused ? 0 : dt);
        timer = COOKING_DURATION - kitchenCooking.session!.elapsed;
        if (complete) {
          if (hasLife) {
            const guests = Object.keys(cameraState.positions).filter(isLifeCharacter)
              .filter(id => characterLives[id].needs.meal >= LIFE_SETTINGS.priority && !activeLifeMeals.has(id));
            prepareLifeMeals(lifeId, guests, loop && currentInstruction.lifePhase === 'prepare-meal');
          }
          cancelCooking(_characterId);
        }
      } else timer -= dt;
      const cleaningTask = getHomeTask(currentInstruction.smartObjectId, currentInstruction.slotId);
      const cleaningDone = cleaningTask !== undefined && homeDirt[cleaningTask] === 0;
      if (timer <= 0 || cleaningDone) {
        let continueSleeping = false;
        if (hasLife && loop && currentInstruction.lifePhase === 'sleep') {
          if (executingRoutine?.kind === 'bedtime') {
            const night = lifeNightDay(lifeClock(life.elapsedSeconds));
            const anotherSleeperIsWaiting = life.needs.rest === 0 && Object.keys(cameraState.positions).some(id => {
              if (id === lifeId || !isLifeCharacter(id)) return false;
              const routine = characterLives[id].routine;
              return routine?.day === night && routine.waiting && nextLifeRoutineActivity(routine) === 'sleep';
            });
            continueSleeping = night === executingRoutine.day && !anotherSleeperIsWaiting;
          } else {
            continueSleeping = life.needs.rest > 0
              && !(['meal', 'toilet', 'hygiene'] as const).some(need => life.needs[need] >= LIFE_SETTINGS.sleepPriority);
          }
        }
        if ((repeatIndex + 1 < targetRepeats || continueSleeping) && !cleaningDone) {
          repeatIndex++;
          if (repeatVariation && currentInstruction.smartObjectId && currentInstruction.slotId) {
            const obj = getSmartObject(currentInstruction.smartObjectId);
            const slot = obj?.slots?.find(s => s.slotId === currentInstruction.slotId);
            if (slot) {
              const res = resolveSlotAnimation(slot);
              if (res.animation) {
                currentInstruction.animation = res.animation;
                state.animation = res.animation;

                const duoDef = getDuoAnimationForClip(res.animation);
                if (duoDef && !duoRole) {
                  const duoRes = startAgentDuoSession(currentInstruction.smartObjectId, currentInstruction.slotId, duoDef.id);
                  if (!duoRes || (duoRes.targetA !== _characterId && duoRes.targetB !== _characterId)) {
                    agentStatus = 'IDLE';
                    state.animation = 'idle';
                    releaseClaimedSlot();
                    advanceToNextStep(hasNavStep);
                    return state;
                  }
                  if (duoRes) {
                    duoRole = duoRes.targetB === _characterId ? 'roleB' : 'roleA';
                    duoSessionManager.markReady(_characterId);
                    duoWaitTimer = 0;
                    claimedSlot = { objectId: currentInstruction.smartObjectId, slotId: `${duoRes.actualSlotId}:${duoRole}` };
                    const isSittingDuo = Boolean(currentInstruction.slotId?.includes('sit') || currentInstruction.smartObjectId?.includes('chair') || currentInstruction.smartObjectId?.includes('sofa'));
                    state.animation = isSittingDuo ? 'sitting-idle' : 'female-standing-pose';
                    return state;
                  }
                }
              }
              if (res.rotY !== undefined) {
                currentInstruction.rotY = res.rotY;
                state.rotY = res.rotY;
              }
              cachedCoordsInstruction = null;
              cachedCoords = null;
              const updatedTarget = getResolvedCoords(currentInstruction);
              state.x = updatedTarget.tx;
              state.y = updatedTarget.ty ?? 0;
              state.z = updatedTarget.tz;
            }
          }
          const estimated = getEstimatedClipDuration(currentInstruction.animation || state.animation);
          const cycleDuration = currentInstruction.duration
            || target.duration
            || (estimated <= 1.0 ? 10.0 : estimated);
          timer = cycleDuration;
          return state;
        }

        repeatIndex = 0;
        targetRepeats = 1;

        if (hasLife && loop && lifeActivity && (currentInstruction.lifePhase === 'wash-hands' || currentInstruction.lifePhase === 'shower')) life.handsDirty = false;
        if (!beginSlotExit()) agentStatus = 'IDLE';
        if (currentInstruction.smartObjectId === 'desk-bollsidan-2') {
          setDesk2SmartActionState(_characterId, false);
        }
        advanceToNextStep(hasNavStep);
      }
    }

    deployment.status = agentStatus;
    deployment.y = state.y;
    return state;
  };

  const updateCurrent = (dt: number): AgentState => {
    if (!enabled) return state;
    if (manualOverride) {
      manualOverride = false;
      if (loop) {
        pickNewAutonomousActivity(interruptedSmartObjectId);
      }
      interruptedSmartObjectId = undefined;
    }
    const instruction = dynamicNavIndex < dynamicNavQueue.length
      ? dynamicNavQueue[dynamicNavIndex] : scenario?.[stepIndex];
    if (abandonedMove && abandonedMove === instruction) return state;
    if (deployment.hasCompleted && hasAgentProfile(_characterId) && (agentStatus === 'MOVING' || agentStatus === 'BLOCKED' || agentStatus === 'IDLE')) {
      const escape = recoverDoorContact(route, _characterId, state, walkSpeed() * dt);
      if (escape) {
        state.rotY = computeRotYStep(state.rotY, Math.atan2(escape.x - state.x, escape.z - state.z), ROT_SPEED, dt);
        state.x = escape.x; state.z = escape.z;
        state.animation = currentWalkAnim;
        blockedCoords = null;
        cachedCoords = null; cachedCoordsInstruction = null;
        if (!route.doorEscape) agentStatus = 'IDLE';
        return state;
      }
    }
    const blocked = blockedCoords;
    if (blocked && blocked.instruction === instruction && blocked.x === state.x && blocked.z === state.z
      && blocked.owner === route.owner && blocked.graph === getNavigationGraph(getAgentProfile(_characterId), undefined)
      && actorBlocksUnchanged(blocked.actorBlockers)) return state;
    if (blocked && blocked.instruction === instruction) agentStatus = blocked.status;
    blockedCoords = null;
    const status = agentStatus;
    try { return advance(dt); }
    catch (error) {
      if (!(error instanceof NavigationBlockedError) || !instruction) throw error;
      releaseAgentDoors(_characterId);
      blockedCoords = { instruction, graph: getNavigationGraph(getAgentProfile(_characterId), undefined), x:state.x, z:state.z, owner:route.owner, status, actorBlockers:error.actorBlockers };
      state.animation = NAVIGATION_BLOCKED_ANIMATION;
      agentStatus = 'BLOCKED';
      const label = instruction.smartObjectId ? (SMART_OBJECTS[instruction.smartObjectId]?.name ?? instruction.smartObjectId) : instruction.targetZoneId ?? instruction.type;
      reportNavigationStop(error.message, label, error.target, error.actorBlockers);
      // An unavailable landing point must not cancel the deployment phase.
      if (!deployment.hasCompleted) { agentStatus = status; return state; }
      if (instruction.smartObjectId || (hasLife && loop && lifeActivity === 'walk')) {
        retrySmartAction(instruction.smartObjectId ?? 'garden-fresh-air');
        return state;
      }
      resetRoute(route, _characterId);
      cachedCoords = null;
      cachedCoordsInstruction = null;
      navigationDebug.set(_characterId, { path:[], target:error.target, error:error.message });
      return state;
    }
  };

  const setPosition = (x: number, y: number, z: number) => {
    navigationScope.clear();
    if (hasLife) {
      const room = LIMITED_ROOMS.find(room => isInRoom(room, { x, y, z })) ?? 'garden';
      if (useLaraLifeStore.getState().characters[lifeId].room !== room) publish({ room });
    }
    if (!manualOverride) {
      cancelLaundry('Prise de contrôle manuel.');
      interruptLife(`Vous contrôlez les déplacements de ${actorName}.`);
      manualOverride = true;
      const activeInstruction = dynamicNavIndex < dynamicNavQueue.length
        ? dynamicNavQueue[dynamicNavIndex]
        : (scenario ? scenario[stepIndex] : null);
      const currentObjId = activeInstruction?.smartObjectId ?? claimedSlot?.objectId;
      interruptedSmartObjectId = currentObjId;

      const session = duoSessionManager.getSessionFor(_characterId);
      const partners = [session?.participantA?.characterId, session?.participantB?.characterId]
        .filter((id): id is string => !!id && id !== _characterId);
      duoSessionManager.leaveDuoZone(session?.participantA?.characterId ?? _characterId);
      resetDuoState();

      releaseClaimedSlot();
      OccupancyManager.releaseAllForCharacter(_characterId);

      resetRoute(route, _characterId);
      route.owner = undefined;
      routeInstruction = null;
      cachedCoordsInstruction = null;
      cachedCoords = null;
      blockedCoords = null;
      navigationError = null;
      postureTransition = null;
      animationPlayback = null;
      timer = 0;
      duoWaitTimer = 0;
      repeatIndex = 0;
      targetRepeats = 1;
      dynamicNavQueue = [];
      dynamicNavIndex = 0;
      agentStatus = 'IDLE';
      state.animation = resolveAnimationId('idle');
      state.animationPaused = false;

      if (currentObjId) {
        for (const targetId of partners) {
          document.dispatchEvent(new CustomEvent('npc-retry-smartaction', { detail: { targetId, objectId: currentObjId } }));
        }
      }
    }
    state.animationPaused = false;
    postureTransition = null;
    animationPlayback = null;
    initialProfileResolved = true;
    resetRoute(route, _characterId);
    route.owner = undefined;
    state.x = x;
    state.y = y;
    state.z = z;
    deployment.y = y;
    if (deployment.status === 'FALLING' || deployment.status === 'WAITING') {
      deployment.hasCompleted = true;
      deployment.hasStarted = true;
      agentStatus = 'IDLE';
    }
  };

  const setRotation = (rotY: number) => {
    state.rotY = rotY;
  };

  const update = (dt: number): AgentState => {
    navigationStop = undefined;
    if (hasLife && dt === 0) { activeLifeDances.delete(_characterId); activeLifeMeals.delete(_characterId); setAgentVelocity(_characterId, null); return state; }
    const { x, z } = state;
    const instruction = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex];
    const lifeRunning = hasLife && loop && deployment.hasCompleted && cameraState.isSceneLaunched && !isAppIdle();
    const frameLifeActivity = lifeActivity;
    const room = LIMITED_ROOMS.find(room => isInRoom(room, state)) ?? 'garden';
    if (hasLife) life.needs.environment = roomDirt(homeDirt, room);
    if (lifeActivity && !lifeConversation) lifeConversation = duoSessionManager.getSessionFor(_characterId);
    const wasMoving = agentStatus === 'MOVING';
    const waitingForMeal = lifeRunning && !manualOverride && instruction?.lifePhase === 'eat-meal'
      && waitForLifeMeal(lifeId, agentStatus === 'INTERACTING');
    if (instruction?.lifePhase === 'eat-meal' && agentStatus === 'INTERACTING') state.animationPaused = waitingForMeal;
    const interacting = agentStatus === 'INTERACTING' && !state.animationPaused
      && animationPlayback?.animation === state.animation;
    const playedAnimation = lifeRunning && interacting ? resolveAnimationId(state.animation) : '';
    const socialAnimation = interacting && duoSessionManager.isPlaying(_characterId) ? duoSessionManager.getCurrentAnimState(_characterId) : null;
    const socialClip = duoRole === 'roleB' ? socialAnimation?.clipB : socialAnimation?.clipA;
    const inDuo = Boolean(duoRole) || lifeActivity === 'social' || lifeActivity === 'affection';
    const interactionSeconds = interacting ? inDuo
      ? (socialClip === state.animation ? dt : 0) : Math.min(dt, Math.max(0, timer)) : 0;
    const conversation = lifeRunning && socialAnimation && !socialAnimation.def?.isCombat && interactionSeconds > 0 ? duoSessionManager.getSessionFor(_characterId) : null;
    const object = conversation && instruction?.smartObjectId ? getSmartObject(instruction.smartObjectId) : undefined;
    const slot = object?.slots.find(slot => slot.slotId === instruction?.slotId?.split(':')[0]);
    const previousLifeActivity = socialAnimation?.def?.isCombat ? lifeActivity === 'combat' ? 'combat' : null : conversation && object && slot && isLifeSeat(object.category, slot)
      ? 'rest' : lifeEffect(lifeActivity, instruction?.lifePhase);
    const eating = lifeRunning && !manualOverride && instruction?.lifePhase === 'eat-meal' && interactionSeconds > 0;
    if (eating) activeLifeMeals.set(_characterId, { objectId: instruction.smartObjectId!, slotId: instruction.slotId! });
    else activeLifeMeals.delete(_characterId);
    if (lifeRunning && previousLifeActivity === 'dance' && interactionSeconds > 0 && instruction?.smartObjectId) activeLifeDances.set(_characterId, instruction.smartObjectId);
    else activeLifeDances.delete(_characterId);
    const partnerId = [conversation?.participantA?.characterId, conversation?.participantB?.characterId].find(id => id && id !== _characterId)
      ?? (previousLifeActivity === 'dance' && interactionSeconds > 0 && instruction?.smartObjectId ? getLifeDancePartner(_characterId, instruction.smartObjectId) : undefined)
      ?? (eating ? getLifeMealPartner(_characterId, instruction.smartObjectId!, instruction.slotId!) : undefined);
    let waitingForNavigation = false;
    let pendingReason: string | undefined;
    let pendingJob: NavigationJob<unknown> | undefined;
    try {
      if (waitingForMeal && agentStatus === 'INTERACTING') return state;
      return navigationScope.run(() => updateCurrent(dt));
    }
    catch (error) {
      if (!(error instanceof NavigationPending)) {
        devLog({ tag: _characterId, category: 'nav', action: 'nav_exception', data: { error, state, instruction, status: agentStatus } });
        throw error;
      }
      waitingForNavigation = true;
      pendingReason = error.job.description;
      pendingJob = error.job;
      if (agentStatus !== 'INTERACTING' && state.animation === NAVIGATION_BLOCKED_ANIMATION) state.animation = NAVIGATION_WAIT_ANIMATION;
      if (agentStatus === 'TRANSITIONING') state.animationPaused = true;
      return state;
    } finally {
      if (recoverStall && agentStatus !== 'MOVING' && !waitingForNavigation) clearSimsPassing(_characterId);
      setAgentVelocity(_characterId, dt > 0 ? { x: (state.x - x) / dt, z: (state.z - z) / dt } : null);
      const moving = (wasMoving || agentStatus === 'MOVING') && (state.x !== x || state.z !== z);
      if (deployment.hasCompleted && cameraState.isSceneLaunched && !isAppIdle()) {
        const cleaningTask = getHomeTask(instruction?.smartObjectId, instruction?.slotId);
        const cleaningRoom = cleaningTask && HOME_TASKS[cleaningTask].room;
        const wasDirty = cleaningRoom && roomDirt(homeDirt, cleaningRoom) > 0;
        evolveHome(homeDirt, { activity: cleaningTask ? 'clean' : SMART_OBJECTS[instruction?.smartObjectId ?? '']?.category === 'storage' ? 'storage'
          : previousLifeActivity ?? (instruction?.smartObjectId === 'toilet' && instruction.slotId === 'use' ? 'toilet' : null),
          phase: instruction?.lifePhase ?? (instruction?.smartObjectId === 'cuisine-group' && instruction.slotId?.startsWith('cook-') ? 'prepare-meal' : undefined),
          seconds: interactionSeconds, distance: moving ? Math.hypot(state.x - x, state.z - z) : 0, room,
          objectId: instruction?.smartObjectId, slotId: instruction?.slotId });
        if (connected && cleaningRoom && wasDirty && roomDirt(homeDirt, cleaningRoom) === 0) {
          document.dispatchEvent(new CustomEvent('npc-life-event', { detail: { kind: 'clean', fromId: _characterId, room: cleaningRoom } }));
        }
        if (connected && lastLifeRoom && lastLifeRoom !== room) {
          document.dispatchEvent(new CustomEvent('npc-life-event', { detail: { kind: 'arrival', fromId: _characterId, room } }));
        }
        lastLifeRoom = room;
      }
      if (lifeRunning) {
        if (eating) releaseLifeMeal(lifeId, true);
        if (previousLifeActivity === 'toilet' && interactionSeconds > 0) life.handsDirty = true;
        // Stationary route waits never satisfy the desire to move.
        const before = life.needs;
        if (frameLifeActivity && instruction && interactionSeconds > 0) {
          if (lifeInteraction?.instruction !== instruction || lifeInteraction.animation !== playedAnimation || lifeInteraction.partnerId !== partnerId) {
            endLifeInteraction('changement de phase ou d’animation');
            const label = instruction.lifePhase ? LIFE_PHASE_LABELS[instruction.lifePhase] : LIFE_LABELS[frameLifeActivity];
            lifeInteraction = { instruction, label, before: { ...before }, seconds: 0, partnerId, animation: playedAnimation };
            if (!announcedLifeActivity && instruction.type === 'USE_OBJECT' && ['dance', 'combat', 'social', 'massage', 'receive-massage'].includes(frameLifeActivity)) {
              announcedLifeActivity = true;
              if (connected) document.dispatchEvent(new CustomEvent('npc-life-event', { detail: { kind: 'activity', activity: frameLifeActivity, fromId: _characterId, room, objectId: instruction.smartObjectId } }));
              if (connected && ['dance', 'combat'].includes(frameLifeActivity) && !inDuo) {
                proposeLifeActivity(frameLifeActivity as 'dance' | 'combat', instruction.smartObjectId!, instruction.slotId!);
              }
            }
            logLife('life_started', `${label} — animation réellement jouée${partnerId ? ` avec ${partnerId}` : ''}.`,
              { activity: frameLifeActivity, phase: instruction.lifePhase, partnerId, needs: { ...before } }, instruction, playedAnimation);
          }
          lifeInteraction.seconds += interactionSeconds;
        }
        recordLifeDay(lifeId, life.elapsedSeconds - dt * LIFE_MINUTES_PER_SECOND, interactionSeconds * LIFE_MINUTES_PER_SECOND, instruction?.lifePhase === 'prepare-meal' ? 'meal' : previousLifeActivity, before, partnerId);
        recordLifeDay(lifeId, life.elapsedSeconds - (dt - interactionSeconds) * LIFE_MINUTES_PER_SECOND, (dt - interactionSeconds) * LIFE_MINUTES_PER_SECOND, moving ? 'walk' : null, before);
        life.needs = evolveLife(life.needs, interactionSeconds, previousLifeActivity, false, Boolean(partnerId));
        life.needs = evolveLife(life.needs, dt - interactionSeconds, null, moving);
        life.needs.environment = roomDirt(homeDirt, room);
      }
      if (hasLife) {
        lifeSnapshotSeconds += dt;
        if (lifeSnapshotSeconds >= 1) {
          lifeSnapshotSeconds %= 1;
          const current = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex], phase = current?.lifePhase;
          publish({ current: { status: agentStatus, animation: state.animation, smartObjectId: current?.smartObjectId, slotId: current?.slotId, animationRequest: current?.animation },
            room, needs: { ...life.needs }, elapsedSeconds: life.elapsedSeconds, activity: !lifeRunning ? useLaraLifeStore.getState().characters[lifeId].activity : lifeActivity
            ? `${agentStatus === 'MOVING' ? 'En route : ' : agentStatus === 'TRANSITIONING' ? 'Transition : ' : ''}${waitingForMeal && agentStatus === 'INTERACTING' ? 'Attendre les convives' : phase ? LIFE_PHASE_LABELS[phase] : LIFE_LABELS[lifeActivity]}`
            : 'Commande utilisateur' });
        }
      }
      const next = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex];
      if (hasLife && lifeInteraction && (next !== lifeInteraction.instruction || !lifeActivity || !loop)) endLifeInteraction('fin de phase');
      if (next !== instruction || !lifeRunning || agentStatus !== 'INTERACTING') { activeLifeMeals.delete(_characterId); activeLifeDances.delete(_characterId); }
      const continuingInteraction = instruction?.waitForAnimation && instruction.smartObjectId && next?.smartObjectId === instruction.smartObjectId && next.slotId === instruction.slotId;
      if ((agentStatus === 'MOVING' || (agentStatus === 'IDLE' && !continuingInteraction)) && state.x === x && state.z === z) state.animation = NAVIGATION_WAIT_ANIMATION;
      if (pendingReason) {
        const instruction = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex];
        const objId = instruction?.smartObjectId;
        const label = objId ? SMART_OBJECTS[objId]?.name ?? objId : instruction?.targetZoneId ?? instruction?.type ?? 'navigation';
        reportNavigationStop(pendingReason, label, state, undefined, true);
      }
      if (NAV_TRACE_ENABLED) {
        const now = performance.now();
        if (state.x !== diagnosticX || state.z !== diagnosticZ) { lastProgressAt = now; diagnosticX = state.x; diagnosticZ = state.z; }
        if (next !== diagnosticInstruction) {
          devLog({ tag: _characterId, category: 'nav', action: 'nav_instruction', data: { previous: diagnosticInstruction, instruction: next, stepIndex, dynamicNavIndex, state } });
          diagnosticInstruction = next;
        }
        if (diagnosticStop && (!navigationError || state.x !== x || state.z !== z
          || (!waitingForNavigation && agentStatus !== 'MOVING' && agentStatus !== 'BLOCKED'))) {
          devLog({ tag: _characterId, category: 'nav', action: 'nav_stop_end', data: { ...diagnosticStop, durationMs: now - diagnosticStop.startedAt,
            movedThisFrame: state.x !== x || state.z !== z, state, status: agentStatus, instruction: next } });
          diagnosticStop = undefined;
        }
        if (now - lastDiagnosticAt >= 1000) {
          lastDiagnosticAt = now;
          devLog({ tag: _characterId, category: 'nav', action: 'nav_agent_snapshot', data: {
            state, status: agentStatus, instruction: next, stepIndex, dynamicNavIndex, dynamicNavQueue,
            noProgressMs: now - lastProgressAt, stop: diagnosticStop, navigationError, waitingForNavigation, pendingReason,
            pendingJob: pendingJob && { jobId: pendingJob.id, graphId: pendingJob.graphId, description: pendingJob.description, status: pendingJob.status },
            frameDeltaSeconds: dt, sincePreviousUpdateMs: now - lastDiagnosticUpdateAt,
            deployment, initialProfileResolved, claimedSlot, manualOverride, postureTransition, blockedCoords: blockedCoords && { ...blockedCoords, graph: blockedCoords.graph.id },
            life: hasLife ? { ...life, activity: lifeActivity } : undefined,
            route: navigationDiagnostics(route, _characterId, state), idle: isAppIdle(), layers: useSceneStore.getState().layers,
            activeCharacterId: useSceneStore.getState().activeCharacterId, cameraMode: cameraState.mode,
          } });
        }
        lastDiagnosticUpdateAt = now;
      }
    }
  };

  const hasPendingDynamicTask = () => {
    return dynamicNavQueue.length > 0 && dynamicNavIndex < dynamicNavQueue.length && !lifeActivity;
  };

  const getStatus = () => agentStatus;
  const getInteractionEquipment = () => {
    const instruction = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex];
    if (agentStatus !== 'INTERACTING' && agentStatus !== 'TRANSITIONING') return undefined;
    if (instruction?.smartObjectId === 'shower') return 'shower' as const;
    if (instruction?.lifePhase === 'eat-meal' || instruction?.slotId === 'wash-hands') return 'holstered' as const;
    return undefined;
  };
  const getPostureAnimations = () => {
    const instruction = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex];
    const object = instruction?.smartObjectId ? getSmartObject(instruction.smartObjectId) : undefined;
    const slot = object?.slots.find(slot => slot.slotId === instruction?.slotId) ?? object?.slots[0];
    return [{ animation: slot?.entryAnimation, entering: true }, { animation: slot?.exitAnimation, entering: false }]
      .filter((entry): entry is { animation: string; entering: boolean } => Boolean(entry.animation));
  };
  const setPostureDistance = (animation: string, distance: number) => {
    if (!Number.isFinite(distance) || distance === 0) throw new Error(`Invalid posture travel for ${animation}`);
    const id = resolveAnimationId(animation);
    if (postureDistances.get(id) !== distance) { postureDistances.set(id, distance); cachedCoordsInstruction = null; }
  };

  const reportAnimationPlayback = (animation: string, progress: number, finished: boolean) => {
    animationPlayback ??= { animation, progress, finished };
    animationPlayback.animation = animation; animationPlayback.progress = progress; animationPlayback.finished = finished;
  };

  return {
    playControlAnimation(animation: string) {
      const position = getRealPosition();
      setPosition(position.x, position.y, position.z);
      manualOverride = false;
      dynamicNavQueue = [{ type: 'WAIT', animation, waitForAnimation: true, targetPos: [position.x, position.y, position.z] }];
      dynamicNavIndex = 0;
      agentStatus = 'IDLE';
    },
    update, setPosition, setRotation, hasPendingDynamicTask, getStatus, getInteractionEquipment, getPostureAnimations, setPostureDistance, reportAnimationPlayback, connect,
    get state() { return state; },
    get currentInstruction() { return dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex]; },
    get navigationStop() { return navigationStop; },
    get navigationAbandoned() { return Boolean(abandonedMove && agentStatus === 'BLOCKED'); },
    get currentObject() {
      const instruction = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex];
      const id = instruction?.smartObjectId;
      return id ? { id, label: SMART_OBJECTS[id]?.name ?? id, slotId: instruction.slotId } : undefined;
    },
    get hasResolvedSpawn() { return initialProfileResolved; },
    get initialPos() { return startPos; },
    configure(next: { scenario: AgentInstruction[] | null; loop: boolean; onComplete?: () => void; landingAnim: string }) {
      if (recoverStall) clearSimsPassing(_characterId);
      abandonedMove = undefined;
      failedApproach = undefined;
      scenario = next.scenario; loop = next.loop; onComplete = next.onComplete;
      landingAnimId = resolveAnimationId(next.landingAnim);
      landingPhaseDuration = Math.max(0.1, (getAnimationDef(landingAnimId)?.duration ?? 1.4) - 0.2);
      if (enabled) syncScenario();
    },
  };
}
