import { getZoneDestination } from './destinations';
import { getAgentProfile } from './obstacles';
import { NavigationBlockedError } from './routeService';
import type { Point } from './geometry';
import type { AgentInstruction } from '../objects/aiTypes';
import { isAgentDestinationFree } from './avoidance';
import { getSmartObject } from '../objects/smartObjectRegistry';
import { KITCHEN_EAST_WALL, KITCHEN_WEST_WALL, ROOM_D } from '../../wallData';
import type { StudioSimId } from '../autonomy/simsProfiles';
import type { createSimsFurnitureQueue } from '../reservations/simsFurnitureQueue';

export const KITCHEN_CLEARANCE_REASON = 'Libère le passage de la cuisine';

export function kitchenClearanceRoute(queue: ReturnType<typeof createSimsFurnitureQueue>, actor: StudioSimId, start: Point) {
  if (!queue.shouldClearKitchen(actor)) return;
  const radius = getAgentProfile(actor).radius;
  const fridge = getSmartObject('fridge')?.slots.find(slot => slot.slotId === 'open-pick');
  if (!fridge?.offset) throw new Error('Repère d’approche du réfrigérateur introuvable');
  // The fridge stance reaches farthest into the living room. Count the actor's footprint at each edge.
  const front = fridge.offset[2];
  const inPassage = ({ x, z }: Point) => x + radius > KITCHEN_WEST_WALL && x - radius < KITCHEN_EAST_WALL
    && z + radius > front && z - radius < ROOM_D;
  if (!inPassage(start)) return;
  try {
    // Let the agent's normal routing leave the previous interaction's footprint.
    const point = getZoneDestination('living', actor);
    if (inPassage(point) || !isAgentDestinationFree(actor, point)) return;
    return [{ type: 'MOVE_TO', targetPos: [point.x, 0, point.z] }] satisfies AgentInstruction[];
  } catch (error) {
    if (!(error instanceof NavigationBlockedError)) throw error;
  }
}
