import { startCooking, cancelCooking, advanceCooking, kitchenCooking, COOKING_DURATION } from './kitchenCooking';
import { AgentInstruction } from './aiTypes';
import { SMART_OBJECTS, getSmartObject } from './smartObjectRegistry';
import { OccupancyManager } from './occupancyManager';
import { buildSmartObjectInstructionSequence } from './buildSlotSequence';
import { getSlotDuration } from './slotInteractions';
import { clearSimsPassing, createRouteState, followRoute, resetRoute, recoverDoorContact, getInteractionOwner, getContainingObjectOwner, NavigationBlockedError, getNavigationGraph, describeNavigationBlock, prepareInteractionNavigation, navigationDiagnostics } from './navigation/service';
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
import { resolveInstructionCoords } from './agent/agentInstructionCoords';
import { createStallRecovery } from './agent/stallRecovery';
import { computeSteeringVector, computeRotYStep, turnInPlace, setAgentVelocity, reserveAgentDestination, beginActorBlockCheck, endActorBlockCheck, actorBlocksUnchanged, type ActorBlockers } from './agent/agentAvoidance';
import { releaseAgentDoors } from './navigation/doorRequests';
import { setDesk2SmartActionState } from '@features/scene/utils/deskScreenVideo';
import { NavigationScope, NavigationPending, type NavigationJob } from './navigation/navigationScope';
import { devLog, NAV_TRACE_ENABLED } from '@/devLog';
import { isAppIdle } from '../idleState';


export type { AgentState };

export const NAVIGATION_WAIT_ANIMATION = resolveAnimationId('idle');
const NAVIGATION_BLOCKED_ANIMATION = resolveAnimationId('sad-idle');

export function resetAgentDeployment(characterId?: string) {
  if (characterId) clearSimsPassing(characterId);
}

export function createAgentController(
  _characterId: string,
  scenario: AgentInstruction[] | null,
  loop: boolean = false,
  getRealPosition: () => { x: number; y: number; z: number; rotY: number },
  onComplete?: () => void,
  enabled: boolean = true,
  walk?: { animation: string; speed: number; recoverStalls?: boolean },
) {
  const navigationScope = new NavigationScope();

  const spawnInstruction = scenario?.[0]?.type === 'USE_OBJECT' ? { ...scenario[0], type: 'MOVE_TO' as const } : scenario?.[0];
  const firstCoords = spawnInstruction && spawnInstruction.type !== 'OBSERVE_OBJECT' ? resolveInstructionCoords(spawnInstruction, null) : null;
  const initialPos = (firstCoords && (firstCoords.tx !== 0 || firstCoords.tz !== 0))
    ? { x: firstCoords.tx, y: firstCoords.ty ?? 0, z: firstCoords.tz, rotY: firstCoords.rotY ?? 0 }
    : getRealPosition();

  let state: AgentState = {
    x: initialPos.x,
    y: initialPos.y,
    z: initialPos.z,
    rotY: initialPos.rotY,
    animation: firstCoords?.anim ? resolveAnimationId(firstCoords.anim) : 'idle',
    isSpawned: true,
  };

  let stepIndex = 0;
  let timer = 0;
  let agentStatus: AgentStatus = 'IDLE';
  let animationPlayback: { animation: string; progress: number; finished: boolean } | null = null;
  let postureTransition: {
    animation: string; targetAnimation: string; y: number;
    nextStatus: 'MOVING' | 'IDLE';
    releaseSlot?: boolean;
    departure: { x: number; z: number }; owner?: string;
    destination?: { x: number; z: number };
    standingYaw?: number;
  } | null = null;
  let prevScenario: AgentInstruction[] | null | undefined = undefined;
  let startPos: { x: number; y: number; z: number; rotY: number; owner?: string } = initialPos;
  let claimedSlot: { objectId: string; slotId: string } | null = null;

  // Instructions temporaires (actions demandées, rendez-vous et interactions duo).
  let dynamicNavQueue: AgentInstruction[] = [];
  let dynamicNavIndex = 0;
  let hugApproach: { steps: AgentInstruction[]; restoreTarget: () => void } | undefined;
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
        reason, label, target, pending, instruction, state, status: agentStatus,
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
  let blockedCoords: { instruction: AgentInstruction; graph: ReturnType<typeof getNavigationGraph>; x: number; z: number; owner?: string; status: AgentStatus; actorBlockers: ActorBlockers } | null = null;

  // Animation de marche courante pour les trajets
  const chooseWalkAnimation = () => walk?.animation ?? 'walk_default';
  let currentWalkAnim = chooseWalkAnimation();
  const walkSpeed = () => walk?.speed ?? 120;

  // Ref pour éviter les logs dupliqués à chaque frame
  let lastLog: string = '';

  // Gestion spécifique du rôle et attente pour la duo-zone

  // Répétitions d'animation et variations pour SmartObjects
  let repeatIndex: number = 0;
  let targetRepeats: number = 1;
  let repeatVariation: boolean = false;

  // Cache de la résolution de l'instruction en cours pour éviter de réallouer / recalculer resolveInstructionCoords à chaque frame
  let cachedCoords: ReturnType<typeof resolveInstructionCoords> | null = null;
  let cachedCoordsInstruction: AgentInstruction | null = null;
  let cachedCoordsRevision = -1;
  let cachedTargetObject: ReturnType<typeof getSmartObject> | undefined;
  let cachedTargetSlot: NonNullable<ReturnType<typeof getSmartObject>>['slots'][number] | undefined;
  const recoverStall = walk?.recoverStalls ? createStallRecovery() : undefined;
  let failedApproach: { instruction: AgentInstruction; point: { x: number; z: number } } | undefined;
  let abandonedMove: AgentInstruction | undefined;
  const postureDistances = new Map<string, number>();
  const postureYawOffsets = new Map<string, number>();
  const postureCurves = new Map<string, (progress: number) => number>();

  const getResolvedCoords = (instr: AgentInstruction) => {
    const revision = getObstacleRevision();
    const object = instr.smartObjectId && !instr.targetPos ? getSmartObject(instr.smartObjectId) : undefined;
    const slot = object ? object.slots.find(slot => slot.slotId === instr.slotId) ?? object.slots[0] : undefined;
    const targetChanged = cachedTargetObject !== object || cachedTargetSlot !== slot;
    const coords = cachedCoords;
    const obstructedTarget = coords && cachedCoordsRevision !== revision && hasAgentProfile(_characterId) && (coords.entryAnimation || [...furnitureObstacles.values()]
      .some(o => (!coords.owner || !o.owner || getInteractionOwner(o.owner) !== getInteractionOwner(coords.owner)) && o.yMin < getAgentProfile(_characterId).height && o.yMax > 0
        && pointInRing({ x: coords.tx, z: coords.tz }, inflate(o.polygon, furnitureClearance(getAgentProfile(_characterId))))));
    if (obstructedTarget || targetChanged || cachedCoordsInstruction !== instr || !cachedCoords) {
      beginActorBlockCheck(_characterId);
      try {
        const travel = slot?.entryAnimation ? postureDistances.get(resolveAnimationId(slot.entryAnimation)) : undefined;
        const exitTravel = slot?.exitAnimation ? postureDistances.get(resolveAnimationId(slot.exitAnimation)) : undefined;
        cachedCoords = resolveInstructionCoords(instr, startPos, _characterId, state, route.owner, travel, exitTravel,
          failedApproach?.instruction === instr ? failedApproach.point : undefined);
        cachedCoordsInstruction = instr;
        cachedTargetObject = object;
        cachedTargetSlot = slot;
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
    const animation = resolveAnimationId(cachedCoords.exitAnimation);
    const travel = postureDistances.get(animation);
    if (travel === undefined) throw new Error('Exit motion must be prepared before interaction');
    const departure = state.seatOffset
      ? { x: state.x + state.seatOffset.x, z: state.z + state.seatOffset.z }
      : { x: state.x, z: state.z };
    const destination = state.seatOffset
      ? { x: state.x, z: state.z }
      : { x: state.x + Math.sin(state.rotY) * travel, z: state.z + Math.cos(state.rotY) * travel };
    postureTransition = {
      animation, targetAnimation: resolveAnimationId('idle'),
      nextStatus: 'IDLE',
      y: state.y, departure, destination, owner: cachedCoords.owner,
      standingYaw: state.rotY + (postureYawOffsets.get(animation) ?? 0),
    };
    animationPlayback = null;
    state.animation = postureTransition.animation;
    agentStatus = 'TRANSITIONING';
    return true;
  };

  const releaseClaimedSlot = () => {
    cancelCooking(_characterId);
    beginSlotExit();
    releaseKitchenStorageAccess(_characterId);
    resetRoute(route, _characterId);
    if (claimedSlot) {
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

  let reservedGoal: { x: number; z: number } | null = null;
  const updateGoalReservation = (goal: { x: number; z: number } | null) => {
    if (reservedGoal?.x === goal?.x && reservedGoal?.z === goal?.z) return;
    reservedGoal = goal ? { x: goal.x, z: goal.z } : null;
    reserveAgentDestination(_characterId, reservedGoal);
  };

  const connect = () => () => {
    navigationScope.clear();
    resetRoute(route, _characterId);
    updateGoalReservation(null);
    setAgentVelocity(_characterId, null);
    releaseClaimedSlot();
    OccupancyManager.releaseAllForCharacter(_characterId);
    setDesk2SmartActionState(_characterId, false);
  };

  const syncScenario = () => {
    if (scenario !== prevScenario) {
      navigationScope.clear();
      releaseKitchenStorageAccess(_characterId);
      const previousAnimation = state.animation;
      const departureOwner = route.owner ?? claimedSlot?.objectId
        ?? (hasAgentProfile(_characterId) ? getContainingObjectOwner(_characterId, getRealPosition()) : undefined);
      if (claimedSlot) {
        releaseClaimedSlot();
        OccupancyManager.releaseAllForCharacter(_characterId);
        setDesk2SmartActionState(_characterId, false);
        claimedSlot = null;
      }
      stepIndex = 0;
      repeatIndex = 0;
      targetRepeats = 1;
      agentStatus = 'IDLE';
      timer = 0;

      const firstScenario = prevScenario === undefined;

      prevScenario = scenario;
      dynamicNavQueue = [];
      dynamicNavIndex = 0;
      hugApproach = undefined;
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
        state.y = real.y;
        state.z = real.z;
        state.rotY = real.rotY;
        state.isSpawned = true;
        state.animation = stepCoords?.anim ? resolveAnimationId(stepCoords.anim) : 'idle';
        startPos = { x: real.x, y: real.y, z: real.z, rotY: real.rotY, owner: departureOwner };
      }
      if (!firstScenario) {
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

  };

  const retrySmartAction = (objectId: string) => {
    const departureOwner = route.owner;
    OccupancyManager.releaseAllForCharacter(_characterId);
    route.owner = departureOwner;
    routeInstruction = null;
    blockedCoords = null;
    navigationError = null;
    timer = 0;
    repeatIndex = 0;
    targetRepeats = 1;
    state.animation = 'idle';
    // Skip the remaining steps of the failed action, including its exit steps.
    while (scenario?.[stepIndex]?.smartObjectId === objectId) stepIndex++;
    appLog(_characterId, `Action abandonnée (${objectId})`, {
      category: 'object',
      action: 'retry_smartaction',
      actors: [_characterId],
      object: { id: objectId, label: SMART_OBJECTS[objectId]?.name },
    });
  };

  // Process instruction changes on the next frame. Recursive retries can loop
  // forever within one frame when every object in a looping scenario is busy.
  const advance = (dt: number): AgentState => {
    if (!initialProfileResolved && enabled && hasAgentProfile(_characterId)) {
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
          state.y = first.ty ?? 0;
          startPos = { ...state, y: first.ty ?? 0 };
          const owner = first.owner ?? scenario[0].smartObjectId;
          route.owner = owner ? getInteractionOwner(owner) : undefined;
        }
      }
      initialProfileResolved = true;
    }
    const hasNavStepInUpdate = dynamicNavIndex < dynamicNavQueue.length;
    if (!scenario && !hasNavStepInUpdate && !postureTransition) {
      state.y = getWalkableGroundY(state.x, state.z);
      state.animation = 'idle';
      return state;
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
          const curve = postureCurves.get(transition.animation);
          const alpha = curve ? curve(playback.progress) : playback.progress;
          const target = {
            x: transition.departure.x + (transition.destination.x - transition.departure.x) * alpha,
            z: transition.departure.z + (transition.destination.z - transition.departure.z) * alpha,
          };
          state.seatOffset = { x: target.x - state.x, z: target.z - state.z };
        }
        state.y = transition.y * (1 - playback.progress);
      }
      if (playback?.animation === transition.animation && playback.finished && !state.animationPaused) {
        postureTransition = null;
        if (transition.releaseSlot) releaseClaimedSlot();
        if (transition.nextStatus === 'IDLE') {
          state.seatOffset = undefined;
          if (transition.standingYaw !== undefined) state.rotY = transition.standingYaw;
        }
        agentStatus = transition.nextStatus;
        state.animation = transition.targetAnimation;
      }
      if (agentStatus !== 'MOVING') return state;
    }

    const scenarioLength = scenario ? scenario.length : 0;

    // ── 2. Fin de scénario / Bouclage ──
    if (stepIndex >= scenarioLength && dynamicNavQueue.length === 0) {
      releaseClaimedSlot();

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
      if (currentInstruction.smartObjectId && currentInstruction.type !== 'OBSERVE_OBJECT') {
        if (currentInstruction.skipWhenUnavailable) {
          const object = SMART_OBJECTS[currentInstruction.smartObjectId];
          const slot = object?.slots.find(slot => slot.slotId === currentInstruction.slotId);
          const owner = slot?.navigationOwner ?? currentInstruction.smartObjectId;
          // A built-in fixture such as a shower is not registered as a furniture obstacle.
          if (!object?.approachDoor && !object?.builtInFixture && ![...furnitureObstacles.values()].some(obstacle => obstacle.owner === owner)) {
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
        if (claimedSlot?.objectId !== objId || (currentInstruction.slotId && claimedSlot?.slotId !== reqSlotId)) {
          if (claimedSlot && (claimedSlot.objectId !== objId || claimedSlot.slotId !== reqSlotId)) {
            releaseClaimedSlot();
          }
          if (OccupancyManager.isSlotOccupied(objId, reqSlotId, _characterId)) {

            const altSlotId = currentInstruction.skipWhenUnavailable ? null
              : OccupancyManager.getAvailableSlot(objId, _characterId, currentInstruction.slotId);
            if (altSlotId) {
              currentInstruction.slotId = altSlotId;
              const newSlot = SMART_OBJECTS[objId]?.slots.find(s => s.slotId === altSlotId);
              if (newSlot) {
                const resolved = resolveSlotAnimation(newSlot, objId);
                currentInstruction.animation = resolved.animation;
                currentInstruction.duration = getSlotDuration(objId, altSlotId);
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
              const resolved = resolveSlotAnimation(chosenSlot, objId);
              currentInstruction.animation = resolved.animation;
              const chosenDuration = getSlotDuration(objId, reqSlotId || claimedSlot?.slotId);
              if (chosenDuration && !currentInstruction.duration) currentInstruction.duration = chosenDuration;
              if (currentInstruction.rotY === undefined) currentInstruction.rotY = resolved.rotY;
            }
          }
        } else if (!currentInstruction.animation) {
          const targetSlotId = reqSlotId || claimedSlot?.slotId;
          const chosenSlot = SMART_OBJECTS[objId]?.slots.find(s => s.slotId === targetSlotId);
          if (chosenSlot) {
            const resolved = resolveSlotAnimation(chosenSlot, objId);
            currentInstruction.animation = resolved.animation;
            const chosenDuration = getSlotDuration(objId, targetSlotId);
            if (chosenDuration && !currentInstruction.duration) currentInstruction.duration = chosenDuration;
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
      const seatedPos = { x: state.x + (state.seatOffset?.x ?? 0), z: state.z + (state.seatOffset?.z ?? 0) };
      const entering = currentInstruction.type === 'USE_OBJECT' && target.entryAnimation && target.approach
        && distance(seatedPos, { x: target.tx, z: target.tz }) > BOOLEAN_PRECISION;
      const goal = target.entryAnimation && target.approach ? target.approach : { x: target.tx, z: target.tz };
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
      const speed = walkSpeed();
      const oldPosition = { x: state.x, z: state.z };
      updateGoalReservation(goal);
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
        if (currentInstruction.smartObjectId) {
          retrySmartAction(currentInstruction.smartObjectId ?? 'garden-fresh-air');
        }
        return state;
      }
      const arrivedAtGoal = distance(position, goal) < 1e-6;
      const recovery = recoverStall?.(currentInstruction, dt, moved > BOOLEAN_PRECISION || arrivedAtGoal, route.waitCode);
      if (recovery === 'replan') {
        failedApproach = { instruction: currentInstruction, point: goal };
        blockedCoords = null;
        cachedCoordsInstruction = null;
        routeInstruction = null;
        updateGoalReservation(null);
        resetRoute(route, _characterId, currentInstruction.protectedDoor);
        reportNavigationStop('Recherche un autre passage', target.label, goal, undefined, true);
        return state;
      }
      if (recovery === 'abandon') {
        updateGoalReservation(null);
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
      if (route.waitCode === 'yielding' || route.waitCode === 'planning' || route.waitCode === 'door_clearing') {
        reportNavigationStop(route.waitReason!, target.label, goal, undefined, true);
      } else if (!arrivedAtGoal && moved === 0 && dt > 0) {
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
      if (arrivedAtGoal) {
        updateGoalReservation(null);
        if (navigationError) navigationError = null;
        const targetYaw = currentInstruction.rotY ?? target.rotY;
        if (currentInstruction.type === 'USE_OBJECT' && targetYaw !== undefined && (entering || !target.entryAnimation || !target.approach)) {
          const entry = entering ? resolveAnimationId(target.entryAnimation!) : undefined;
          const standingYaw = targetYaw + (entry ? postureYawOffsets.get(entry) ?? 0 : 0);
          state.rotY = turnInPlace(state.rotY, standingYaw, ROT_SPEED, moved > 0 ? 0 : dt);
          if (state.rotY !== standingYaw) {
            state.animation = NAVIGATION_WAIT_ANIMATION;
            return state;
          }
        }
        if (entering) {
          const animation = resolveAnimationId(target.entryAnimation!);
          postureTransition = {
            animation,
            nextStatus: 'MOVING',
            targetAnimation: resolveAnimationId(currentInstruction.animation ?? target.anim ?? 'idle'),
            y: state.y, departure: { ...position },
            destination: { x: target.tx, z: target.tz }, owner: target.owner ?? currentInstruction.smartObjectId,
          };
          // The lounge clip expects the seat anchor before its first frame is rendered.
          const alpha = postureCurves.get(animation)?.(0) ?? 0;
          state.seatOffset = { x: (target.tx - position.x) * alpha, z: (target.tz - position.z) * alpha };
          animationPlayback = null;
          // From here the clip supplies the difference between the standing and slot headings.
          state.rotY = targetYaw ?? state.rotY;
          state.animation = animation;
          agentStatus = 'TRANSITIONING';
          return state;
        }
        if (target.entryAnimation && target.approach) {
          state.x = target.approach.x;
          state.z = target.approach.z;
          state.seatOffset = { x: target.tx - target.approach.x, z: target.tz - target.approach.z };
        } else {
          if (currentInstruction.smartObjectId) { state.x = target.tx; state.z = target.tz; }
          state.seatOffset = undefined;
        }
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

          if (!currentInstruction.animation && target.anim) currentInstruction.animation = target.anim;
          if (currentInstruction.rotY === undefined && target.rotY !== undefined) currentInstruction.rotY = target.rotY;
          if (!currentInstruction.duration && target.duration) currentInstruction.duration = target.duration;

          const explicitDuration = currentInstruction.duration || target.duration;
          const estimated = getEstimatedClipDuration(currentInstruction.animation || target.anim);
          timer = explicitDuration || (estimated <= 1.0 ? 10.0 : estimated);
          state.animation = resolveAnimationId(currentInstruction.animation || target.anim || 'idle');

          agentStatus = 'INTERACTING';
          if (objId === 'cuisine-group' && slotId === 'cook-stove') startCooking(_characterId);
          state.y = target.ty ?? 0;
          if (currentInstruction.rotY !== undefined) state.rotY = currentInstruction.rotY;

          triggerInstructionEvent(currentInstruction);

          const animation = currentInstruction.animation || target.anim || '';
          {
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
          currentWalkAnim = chooseWalkAnimation();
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
        if (target.entryAnimation && target.approach) {
          state.x = target.approach.x;
          state.z = target.approach.z;
          state.seatOffset = { x: target.tx - target.approach.x, z: target.tz - target.approach.z };
        } else {
          if (currentInstruction.smartObjectId) { state.x = target.tx; state.z = target.tz; }
          state.seatOffset = undefined;
        }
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

      if (cooking) {
        const complete = advanceCooking(_characterId, state.animationPaused ? 0 : dt);
        timer = COOKING_DURATION - kitchenCooking.session!.elapsed;
        if (complete) {

          cancelCooking(_characterId);
        }
      } else timer -= dt;
      if (timer <= 0) {
        if (repeatIndex + 1 < targetRepeats) {
          repeatIndex++;
          state.animationCycle = (state.animationCycle ?? 0) + 1;
          animationPlayback = null;
          if (repeatVariation && currentInstruction.smartObjectId && currentInstruction.slotId) {
            const obj = getSmartObject(currentInstruction.smartObjectId);
            const slot = obj?.slots?.find(s => s.slotId === currentInstruction.slotId);
            if (slot) {
              const res = resolveSlotAnimation(slot, currentInstruction.smartObjectId);
              if (res.animation) {
                currentInstruction.animation = res.animation;
                state.animation = res.animation;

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

        if (!beginSlotExit()) agentStatus = 'IDLE';
        if (currentInstruction.smartObjectId === 'desk-bollsidan-2') {
          setDesk2SmartActionState(_characterId, false);
        }
        advanceToNextStep(hasNavStep);
      }
    }

    return state;
  };

  const updateCurrent = (dt: number): AgentState => {
    if (!enabled) return state;
    const instruction = dynamicNavIndex < dynamicNavQueue.length
      ? dynamicNavQueue[dynamicNavIndex] : scenario?.[stepIndex];
    if (abandonedMove && abandonedMove === instruction) return state;
    if (hasAgentProfile(_characterId) && (agentStatus === 'MOVING' || agentStatus === 'BLOCKED' || agentStatus === 'IDLE')) {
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
      if (instruction.smartObjectId) {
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
    updateGoalReservation(null);
    releaseClaimedSlot();
    OccupancyManager.releaseAllForCharacter(_characterId);
    resetRoute(route, _characterId);
    route.owner = undefined;
    routeInstruction = cachedCoordsInstruction = null;
    cachedCoords = blockedCoords = null;
    navigationError = null;
    postureTransition = animationPlayback = null;
    dynamicNavQueue = [];
    dynamicNavIndex = timer = repeatIndex = 0;
    targetRepeats = 1;
    initialProfileResolved = true;
    Object.assign(state, { x, y, z, animation: 'idle', animationPaused: false });
    agentStatus = 'IDLE';
  };

  const setRotation = (rotY: number) => { state.rotY = rotY; };

  const update = (dt: number): AgentState => {
    navigationStop = undefined;
    const { x, z } = state;
    const instruction = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex];
    let waitingForNavigation = false;
    let pendingReason: string | undefined;
    let pendingJob: NavigationJob<unknown> | undefined;
    try {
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
      if (agentStatus !== 'MOVING' && !waitingForNavigation) {
        updateGoalReservation(null);
        if (recoverStall) clearSimsPassing(_characterId);
      }
      setAgentVelocity(_characterId, dt > 0 ? { x: (state.x - x) / dt, z: (state.z - z) / dt } : null);
      const next = dynamicNavQueue[dynamicNavIndex] ?? scenario?.[stepIndex];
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
            initialProfileResolved, claimedSlot, postureTransition, blockedCoords: blockedCoords && { ...blockedCoords, graph: blockedCoords.graph.id },

            route: navigationDiagnostics(route, _characterId, state), idle: isAppIdle(), layers: useSceneStore.getState().layers,
            activeCharacterId: useSceneStore.getState().activeCharacterId, cameraMode: cameraState.mode,
          } });
        }
        lastDiagnosticUpdateAt = now;
      }
    }
  };

  const getStatus = () => agentStatus;
  const setPostureDistance = (animation: string, distance: number, curve?: (progress: number) => number, standingYawOffset = 0) => {
    if (!Number.isFinite(distance) || distance === 0) throw new Error(`Invalid posture travel for ${animation}`);
    const id = resolveAnimationId(animation);
    postureYawOffsets.set(id, standingYawOffset);
    if (curve) postureCurves.set(id, curve);
    else postureCurves.delete(id);
    if (postureDistances.get(id) !== distance) { postureDistances.set(id, distance); cachedCoordsInstruction = null; }
  };

  const reportAnimationPlayback = (animation: string, progress: number, finished: boolean) => {
    animationPlayback ??= { animation, progress, finished };
    animationPlayback.animation = animation; animationPlayback.progress = progress; animationPlayback.finished = finished;
  };

  const isFinalRepeat = () => repeatIndex + 1 >= targetRepeats;

  return {
    update, setPosition, setRotation, getStatus, setPostureDistance, reportAnimationPlayback, connect, isFinalRepeat,
    get state() { return state; },
    get interactionSecondsRemaining() { return timer; },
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
    get crossingWalk() {
      const step = scenario?.[stepIndex];
      const toward = route.path[route.index], destination = route.destination;
      if (agentStatus !== 'MOVING' || !step || step.doorKey || step.protectedDoor || step.navigation
        || dynamicNavQueue.length || !toward || !destination || route.waitReason || navigationStop || route.exit) return;
      return { from: { x: state.x, z: state.z }, toward, destination, speed: walkSpeed() };
    },
    startPassingHug(targetPos: [number, number, number], rotY: number, animation: string) {
      const steps: AgentInstruction[] = [{ type: 'MOVE_TO', targetPos },
        { type: 'WAIT', targetPos, rotY, animation, waitForAnimation: true }];
      const { coords, instruction, revision, targetObject, targetSlot } = {
        coords: cachedCoords, instruction: cachedCoordsInstruction, revision: cachedCoordsRevision,
        targetObject: cachedTargetObject, targetSlot: cachedTargetSlot,
      };
      hugApproach = { steps, restoreTarget() {
        cachedCoords = coords;
        cachedCoordsInstruction = instruction;
        cachedCoordsRevision = revision;
        cachedTargetObject = targetObject;
        cachedTargetSlot = targetSlot;
      } };
      dynamicNavQueue = steps;
      dynamicNavIndex = 0;
      agentStatus = 'IDLE';
      resetRoute(route, _characterId);
      clearSimsPassing(_characterId);
    },
    get passingHug() {
      if (!hugApproach || dynamicNavQueue !== hugApproach.steps) return;
      if (agentStatus === 'BLOCKED' || navigationStop && !navigationStop.pending) return 'blocked';
      return agentStatus === 'INTERACTING' && dynamicNavQueue[dynamicNavIndex]?.type === 'WAIT' ? 'arrived' : 'approaching';
    },
    positionPassingHug(position: { x: number; z: number }) {
      state.x = position.x;
      state.z = position.z;
      state.y = getWalkableGroundY(position.x, position.z);
    },
    resumeAfterHug() {
      if (!hugApproach || dynamicNavQueue !== hugApproach.steps) return;
      hugApproach.restoreTarget();
      hugApproach = undefined;
      dynamicNavQueue = [];
      dynamicNavIndex = 0;
      agentStatus = 'IDLE';
      animationPlayback = null;
      abandonedMove = undefined;
      failedApproach = undefined;
      blockedCoords = null;
      routeInstruction = null;
      navigationStop = undefined;
      navigationError = null;
      resetRoute(route, _characterId);
      clearSimsPassing(_characterId);
    },
    configure(next: { scenario: AgentInstruction[] | null; loop: boolean; onComplete?: () => void }) {
      if (recoverStall) clearSimsPassing(_characterId);
      abandonedMove = undefined;
      failedApproach = undefined;
      scenario = next.scenario; loop = next.loop; onComplete = next.onComplete;
      if (enabled) syncScenario();
    },
  };
}
