import type { AgentInstruction } from './aiTypes';
import type { Point } from '../routing/geometry';
import { furnitureObstacles } from '../routing/obstacles';
import type { NavigationGraph } from '../routing/pathfindingClient';
import { OccupancyManager } from '../reservations/occupancyManager';
import { getSmartObject } from './smartObjectRegistry';
import { buildSmartObjectInstructionSequence } from '../interactions/buildSlotSequence';
import { isSimsTable, SIMS_TABLES } from '../../simsDining';
import type { SimsSmartObjectTarget } from '../interactions/simsaCommands';
import type { DomesticPlan } from '../postures/simsaDomestic';
import { interactionActivityForSlot, interactionResource, interactionRoute, interactionTarget } from '../interactions/simsInteractions';
import { tableRoute, type TableSeat } from '../autonomy/simsLife';
import { SIMS_KITCHEN_RESOURCE, type createSimsFurnitureQueue } from '../reservations/simsFurnitureQueue';
import type { StudioSimId } from '../autonomy/simsProfiles';
import { isRestSeat, SIMS_SEAT_IDLE } from '../postures/simsSeating';

export type SmartObjectResolution =
  | { kind: 'wait'; reason: string }
  | { kind: 'route'; route: AgentInstruction[] }
  | { kind: 'domestic'; plan: DomesticPlan; route: AgentInstruction[] };

/** Resolve a hover-triggered SmartObject slot into an executable Sims 4 household route. */
export function resolveSmartObjectCommand(params: {
  actor: StudioSimId;
  target: SimsSmartObjectTarget;
  hasShower: boolean;
  furnitureQueue: ReturnType<typeof createSimsFurnitureQueue>;
  position: Point;
  graph: NavigationGraph;
  cupPlan: (actor: StudioSimId, start: Point, graph: NavigationGraph) => DomesticPlan | undefined;
  sleepPlan: (actor: StudioSimId, start: Point, graph: NavigationGraph, target: { objectId: string; slotId: string }) => DomesticPlan | undefined;
  domesticRoute: (plan: DomesticPlan) => AgentInstruction[];
}): SmartObjectResolution {
  const { actor, target, hasShower, furnitureQueue, position, graph, cupPlan, sleepPlan, domesticRoute } = params;
  const { objectId, slotId } = target;

  const interactionActivity = interactionActivityForSlot(objectId, slotId);
  if (interactionActivity) {
    if (interactionActivity === 'shower' && objectId === 'shower' && !hasShower) {
      return { kind: 'wait', reason: 'La cabine de douche doit être visible' };
    }
    const toiletVisit = interactionActivity === 'toilet'
      ? slotId === 'use-standing' ? 'urinate' : 'defecate'
      : undefined;
    const route = furnitureQueue.take(
      actor,
      interactionResource(interactionActivity, objectId),
      () => interactionRoute(interactionActivity, actor, hasShower, false, toiletVisit, objectId),
      true,
      { ...interactionTarget(interactionActivity, objectId), slotId },
    );
    return route.length ? { kind: 'route', route } : { kind: 'wait', reason: 'Attend une place libre' };
  }

  if (objectId === 'simsa-cabinet' && slotId === 'cup') {
    const plan = cupPlan(actor, position, graph);
    if (!plan) return { kind: 'wait', reason: 'Placard occupé ou inaccessible' };
    const route = furnitureQueue.take(actor, SIMS_KITCHEN_RESOURCE, () => domesticRoute(plan), true,
      { id: objectId, slotId, label: 'Placard cuisine' });
    return route.length ? { kind: 'domestic', plan, route } : { kind: 'wait', reason: 'Attend la cuisine' };
  }

  if ((objectId === 'bed-west' || objectId === 'bed-east' || objectId === 'bed-double') && slotId.startsWith('lie-down')) {
    const plan = sleepPlan(actor, position, graph, { objectId, slotId });
    return plan ? { kind: 'domestic', plan, route: domesticRoute(plan) } : { kind: 'wait', reason: 'Lit occupé ou inaccessible' };
  }

  if (isSimsTable(objectId) && (slotId === 'north' || slotId === 'south')) {
    const route = furnitureQueue.take(
      actor,
      `${objectId}:${slotId}`,
      () => tableRoute(actor, 'tableTalk', slotId as TableSeat, objectId),
      true,
      { id: objectId, slotId, label: SIMS_TABLES[objectId].label },
    );
    return route.length ? { kind: 'route', route } : { kind: 'wait', reason: 'Place à table occupée' };
  }

  const seatStep: AgentInstruction = {
    type: 'USE_OBJECT', smartObjectId: objectId, slotId, animation: SIMS_SEAT_IDLE,
    duration: objectId === 'chair-office' ? 5 : 12, repeatCount: 1, skipWhenUnavailable: true,
  };
  if (isRestSeat(seatStep) || (objectId === 'chair-office' && slotId === 'sit')) {
    const hasObstacle = [...furnitureObstacles.values()].some(obstacle => obstacle.owner === objectId);
    if (!hasObstacle || OccupancyManager.isSlotOccupied(objectId, slotId, actor)) {
      return { kind: 'wait', reason: 'Assise occupée ou inaccessible' };
    }
    return { kind: 'route', route: [seatStep] };
  }

  const slot = getSmartObject(objectId)?.slots.find(item => item.slotId === slotId);
  if (!slot) return { kind: 'wait', reason: 'Emplacement introuvable' };
  if (OccupancyManager.isSlotOccupied(objectId, slotId, actor)) {
    return { kind: 'wait', reason: 'Attend une place libre' };
  }
  const route = buildSmartObjectInstructionSequence(objectId, slotId, actor)
    .map(step => ({ ...step, skipWhenUnavailable: true }));
  return route.length ? { kind: 'route', route } : { kind: 'wait', reason: 'Interaction indisponible' };
}
