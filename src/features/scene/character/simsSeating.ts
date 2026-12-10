import { Vector3, type Object3D } from 'three';
import type { AgentInstruction } from '../ai/aiTypes';
import { getSmartObject } from '../ai/smartObjectRegistry';
import { OccupancyManager } from '../ai/occupancyManager';
import { furnitureObstacles, frontObstacleApproach, getAgentProfile, hasAgentProfile, lateralObstacleApproach } from '../ai/navigation/obstacles';
import { getNavigationGraph, isPostureTransitionFree } from '../ai/navigation/service';
import { CHAIR_SEAT_HEIGHT } from '../simsDining';
import { positionState } from '../positionState';
import { SOFA_CUSHION_TOP } from './simsFurnitureContacts';
import { SIM_PROFILES, type StudioSimId } from './simsProfiles';
import { SIMS_SALON_SEAT } from './simsSalonSeat';

export const WEST_SOFA = 'sofa-garden-west';
export const EAST_SOFA = 'sofa-garden-east';
export const GARDEN_SOFA_SEAT_Y = 40;
export const SIMS_SEAT_IDLE = 'a2o_seated_posture_female_x';
const BED_IDS = ['bed-west', 'bed-east', 'bed-double'];
const REST_SECONDS = 12;

export const bedSeatObjects = () => positionState['bed-double']?.idx === 1 ? ['bed-double'] : ['bed-west', 'bed-east'];
const isBench = (object: string) => object === WEST_SOFA || object === EAST_SOFA || object === SIMS_SALON_SEAT || BED_IDS.includes(object);
export const isRestSeat = (step: AgentInstruction) => step.type === 'USE_OBJECT' && isBench(step.smartObjectId ?? '') && !!step.slotId?.startsWith('seat-');

function resolveSeatApproach(
  objectId: string,
  slot: { offset?: [number, number, number]; approachOffset?: [number, number, number]; approachSide?: 'front' | 'lateral'; rotY?: number; navigationOwner?: string },
  from?: { x: number; z: number },
) {
  if (!slot.offset) return undefined;
  if (slot.approachOffset) return slot.approachOffset;
  const owner = slot.navigationOwner ?? objectId;
  const origin = { x: slot.offset[0], z: slot.offset[2] };
  if (slot.approachSide === 'lateral') {
    const lateral = lateralObstacleApproach(owner, origin, slot.rotY ?? 0, undefined, from);
    return lateral ? [lateral.point.x, 0, lateral.point.z] as [number, number, number] : undefined;
  }
  const front = frontObstacleApproach(owner, origin, slot.rotY ?? 0);
  return front ? [front.x, 0, front.z] as [number, number, number] : undefined;
}

export function freeSimsSeats(actor: StudioSimId, objects: string[], from?: { x: number; z: number }) {
  const profile = hasAgentProfile(actor) ? getAgentProfile(actor) : undefined;
  const graph = profile && from ? getNavigationGraph(profile) : undefined;
  return objects.flatMap(id => {
    const object = getSmartObject(id);
    if (!object || !OccupancyManager.canUseObject(id, actor)
      || ![...furnitureObstacles.values()].some(obstacle => obstacle.owner === id)) return [];
    return object.slots.flatMap(slot => {
      const approach = resolveSeatApproach(id, slot);
      if (!slot.slotId.startsWith('seat-') || !slot.offset || !approach || OccupancyManager.isSlotOccupied(id, slot.slotId, actor)) return [];
      const entry = { x: approach[0], z: approach[2] };
      if (graph && from && graph.canReach(from, from) && !graph.canReach(from, entry)) return [];
      if (profile && !isPostureTransitionFree(actor, entry, { x: slot.offset[0], z: slot.offset[2] }, id)) return [];
      return [{ id, slot: slot.slotId, approach }];
    });
  });
}

export function applySeatOffset(rig: { position: { set: (x: number, y: number, z: number) => void } },
  offset: { x: number; z: number } | undefined, yaw: number) {
  if (!offset) { rig.position.set(0, 0, 0); return; }
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  rig.position.set(offset.x * cos - offset.z * sin, 0, offset.x * sin + offset.z * cos);
}

export function restRoute(actor: StudioSimId, location?: 'beds' | 'westSofa' | 'indoors', from?: { x: number; z: number }): AgentInstruction[] {
  const beds = bedSeatObjects();
  const objects = location === 'beds' ? beds : location === 'westSofa' ? [WEST_SOFA] : location === 'indoors'
    ? [...beds, SIMS_SALON_SEAT] : [WEST_SOFA, ...beds];
  const seats = freeSimsSeats(actor, objects, from);
  const rank = ({ id, approach }: typeof seats[number]) => ({
    preference: location === undefined && (id === WEST_SOFA) !== (SIM_PROFILES[actor].rest === 'sofa') ? 1 : 0,
    distance: from ? Math.hypot(approach[0] - from.x, approach[2] - from.z) : 0,
  });
  const place = seats.sort((a, b) => {
    const first = rank(a), second = rank(b);
    return first.preference - second.preference || first.distance - second.distance;
  })[0];
  if (!place) return [];
  return [{ type: 'USE_OBJECT', smartObjectId: place.id, slotId: place.slot, animation: SIMS_SEAT_IDLE,
    duration: REST_SECONDS, repeatCount: 1, skipWhenUnavailable: true }];
}

export function slotApproachDistance(objectId: string, slotId: string, from?: { x: number; z: number }): number | undefined {
  const slot = getSmartObject(objectId)?.slots.find(item => item.slotId === slotId);
  if (!slot?.offset) throw new Error(`Repère d’assise manquant · ${objectId}/${slotId}`);
  const approach = resolveSeatApproach(objectId, slot, from);
  return approach ? Math.hypot(approach[0] - slot.offset[0], approach[2] - slot.offset[2]) : undefined;
}

export function uprightSupport(world: Object3D, scenario: AgentInstruction[], scale: number) {
  const step = scenario.find(isRestSeat);
  if (!step?.smartObjectId || !step.slotId) return;
  const travel = slotApproachDistance(step.smartObjectId, step.slotId);
  if (travel === undefined) return;
  const bed = step.smartObjectId === 'bed-double'
    ? (positionState['bed-position']?.idx === 1 ? 'bed-west' : 'bed-east')
    : step.smartObjectId;
  const surface = bed === 'bed-west' ? 'BedWestSleepSurface' : bed === 'bed-east' ? 'BedEastSleepSurface' : undefined;
  const y = surface ? world.getObjectByName(surface)?.getWorldPosition(new Vector3()).y
    : step.smartObjectId === SIMS_SALON_SEAT ? CHAIR_SEAT_HEIGHT
      : step.smartObjectId === WEST_SOFA ? GARDEN_SOFA_SEAT_Y : SOFA_CUSHION_TOP;
  if (y === undefined) throw new Error(`Surface d’assise manquante · ${surface}`);
  return { travel, rise: y - CHAIR_SEAT_HEIGHT * scale / 100 };
}
