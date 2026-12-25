import { appLog } from '@features/ui/AppConsole';
import { devLog, NAV_TRACE_ENABLED } from '@/devLog';
import { describeNavigationBlock, navigationDiagnostics, type RouteState } from '../navigation/service';
import type { ActorBlockers } from './agentAvoidance';
import type { AgentInstruction } from '../aiTypes';
import type { AgentState, AgentStatus } from './agentTypes';
import type { NavigationJob } from '../navigation/navigationScope';
import { cameraState } from '../../cameraState';
import { useSceneStore } from '../../store/useSceneStore';
import { isAppIdle } from '../../idleState';

export interface NavigationStopInfo {
  reason: string;
  label: string;
  pending: boolean;
  objectId?: string;
  slotId?: string;
}

export function createAgentDiagnostics(characterId: string) {
  let navigationError: string | null = null;
  let navigationStop: NavigationStopInfo | undefined;
  let diagnosticStop: { reason: string; startedAt: number } | undefined;
  let lastDiagnosticAt = -Infinity;
  let lastProgressAt = performance.now();
  let lastDiagnosticUpdateAt = performance.now();
  let diagnosticX = NaN;
  let diagnosticZ = NaN;
  let diagnosticInstruction: AgentInstruction | undefined;

  return {
    get stop() { return navigationStop; },
    get hasError() { return navigationError !== null; },
    beginFrame() { navigationStop = undefined; },
    clearError() { navigationError = null; },
    reportStop(params: {
      reason: string;
      label: string;
      target: { x: number; z: number };
      instruction: AgentInstruction | null | undefined;
      claimedSlot: { objectId: string; slotId: string } | null;
      state: AgentState;
      status: AgentStatus;
      route: RouteState;
      actorBlockers?: ActorBlockers;
      pending?: boolean;
    }) {
      const { reason, label, target, instruction, claimedSlot, state, status, route, actorBlockers, pending = false } = params;
      const objId = instruction?.smartObjectId ?? claimedSlot?.objectId;
      navigationStop = { reason, label, pending, objectId: objId, slotId: instruction?.slotId ?? claimedSlot?.slotId };
      const key = `${label}:${reason}`;
      if (navigationError === key && (!NAV_TRACE_ENABLED || diagnosticStop)) return;
      navigationError = key;
      if (NAV_TRACE_ENABLED) {
        diagnosticStop ??= { reason, startedAt: performance.now() };
        devLog({
          tag: characterId, category: 'nav', action: 'nav_stop', data: {
            reason, label, target, pending, instruction, state, status,
            blockers: actorBlockers, stoppedForMs: performance.now() - diagnosticStop.startedAt,
            route: navigationDiagnostics(route, characterId, state),
          },
        });
      }
      appLog(
        characterId,
        pending
          ? `⏳ Navigation en attente : ${reason} — vers ${label} — position (${state.x.toFixed(1)}, ${state.z.toFixed(1)}), animation ${state.animation}`
          : `🚧 Navigation bloquée : ${reason} — vers ${label} — ${describeNavigationBlock(characterId, state, target, route, actorBlockers)}`,
        {
          category: 'nav',
          action: pending ? 'nav_waiting' : 'nav_blocked',
          reason,
          actors: [characterId],
          animation: pending ? { id: state.animation, mode: 'solo', actorId: characterId } : undefined,
          object: objId ? { id: objId, label, slotId: instruction?.slotId ?? claimedSlot?.slotId } : undefined,
        },
      );
    },
    reportResumed(label: string, instruction: AgentInstruction) {
      const objId = instruction.smartObjectId;
      appLog(characterId, `✅ Navigation reprise vers ${label}`, {
        category: 'nav',
        action: 'nav_resumed',
        actors: [characterId],
        object: objId ? { id: objId, label, slotId: instruction.slotId } : undefined,
      });
      navigationError = null;
    },
    traceFrame(params: {
      dt: number;
      prevX: number;
      prevZ: number;
      state: AgentState;
      status: AgentStatus;
      next: AgentInstruction | undefined;
      stepIndex: number;
      dynamicNavIndex: number;
      dynamicNavQueue: AgentInstruction[];
      waitingForNavigation: boolean;
      pendingReason: string | undefined;
      pendingJob: NavigationJob<unknown> | undefined;
      initialProfileResolved: boolean;
      claimedSlot: { objectId: string; slotId: string } | null;
      postureTransition: unknown;
      blockedCoords: unknown;
      route: RouteState;
    }) {
      if (!NAV_TRACE_ENABLED) return;
      const { dt, prevX, prevZ, state, status, next, stepIndex, dynamicNavIndex, dynamicNavQueue, waitingForNavigation, pendingReason, pendingJob, initialProfileResolved, claimedSlot, postureTransition, blockedCoords, route } = params;
      const now = performance.now();
      if (state.x !== diagnosticX || state.z !== diagnosticZ) { lastProgressAt = now; diagnosticX = state.x; diagnosticZ = state.z; }
      if (next !== diagnosticInstruction) {
        devLog({ tag: characterId, category: 'nav', action: 'nav_instruction', data: { previous: diagnosticInstruction, instruction: next, stepIndex, dynamicNavIndex, state } });
        diagnosticInstruction = next;
      }
      if (diagnosticStop && (!navigationError || state.x !== prevX || state.z !== prevZ
        || (!waitingForNavigation && status !== 'MOVING' && status !== 'BLOCKED'))) {
        devLog({ tag: characterId, category: 'nav', action: 'nav_stop_end', data: {
          ...diagnosticStop, durationMs: now - diagnosticStop.startedAt,
          movedThisFrame: state.x !== prevX || state.z !== prevZ, state, status, instruction: next,
        } });
        diagnosticStop = undefined;
      }
      if (now - lastDiagnosticAt >= 1000) {
        lastDiagnosticAt = now;
        devLog({ tag: characterId, category: 'nav', action: 'nav_agent_snapshot', data: {
          state, status, instruction: next, stepIndex, dynamicNavIndex, dynamicNavQueue,
          noProgressMs: now - lastProgressAt, stop: diagnosticStop, navigationError, waitingForNavigation, pendingReason,
          pendingJob: pendingJob && { jobId: pendingJob.id, graphId: pendingJob.graphId, description: pendingJob.description, status: pendingJob.status },
          frameDeltaSeconds: dt, sincePreviousUpdateMs: now - lastDiagnosticUpdateAt,
          initialProfileResolved, claimedSlot, postureTransition, blockedCoords,
          route: navigationDiagnostics(route, characterId, state), idle: isAppIdle(), layers: useSceneStore.getState().layers,
          activeCharacterId: useSceneStore.getState().activeCharacterId, cameraMode: cameraState.mode,
        } });
      }
      lastDiagnosticUpdateAt = now;
    },
  };
}
