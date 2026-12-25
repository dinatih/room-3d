import { Vector3, type Object3D } from 'three';
import type { AgentInstruction } from '../objects/aiTypes';
import { getSmartObject } from '../objects/smartObjectRegistry';
import { OccupancyManager } from '../reservations/occupancyManager';
import { furnitureObstacles, frontObstacleApproach, getAgentProfile, hasAgentProfile, lateralObstacleApproach } from '../routing/obstacles';
import { getNavigationGraph, isPostureTransitionFree } from '../routing/routeService';
import { CHAIR_SEAT_HEIGHT } from '../../simsDining';
import { GARDEN_SOFA_SEAT_Y } from '../../furniturePositions';
import { UTAKER_FOOT_TARGETS } from '../../items/utakerBedRig';
import { positionState } from '../../positionState';
import { roofHeightAt } from '../../building/roofData';
import { SIM_PROFILES, type StudioSimId } from '../autonomy/simsProfiles';
import { SIMS_SALON_SEAT } from './simsSalonSeat';

export const WEST_SOFA = 'sofa-garden-west';
export const EAST_SOFA = 'sofa-garden-east';
export { GARDEN_SOFA_SEAT_Y };
export const SIMS_SEAT_IDLE = 'a2o_seated_posture_female_x';
const BED_IDS = ['bed-west', 'bed-east', 'bed-double'];
export const GARDEN_SOFAS = [WEST_SOFA, EAST_SOFA];
const REST_SECONDS = 12;

export const bedSeatObjects = () => positionState['bed-double']?.idx === 1 ? ['bed-double'] : ['bed-west', 'bed-east'];
const isBench = (object: string) => object === WEST_SOFA || object === EAST_SOFA || object === SIMS_SALON_SEAT || BED_IDS.includes(object);
export const isRestSeat = (step: AgentInstruction) => step.type === 'USE_OBJECT' && isBench(step.smartObjectId ?? '') && !!step.slotId?.startsWith('seat-');

export function isShelteredSeat(objectId?: string, slotId?: string) {
  const slot = objectId && getSmartObject(objectId)?.slots.find(slot => slot.slotId === slotId);
  if (!slot || !slot.offset) return false;
  const [x, y, z] = slot.offset;
  return (slot.seatY ?? y) < roofHeightAt(x, z);
}

export function neighbouringSimsSeats(first: AgentInstruction, second: AgentInstruction) {
  const object = first.smartObjectId;
  if (!object || object !== second.smartObjectId || ![...GARDEN_SOFAS, ...BED_IDS].includes(object)) return false;
  const slots = getSmartObject(object)?.slots.filter(slot => slot.slotId.startsWith('seat-')) ?? [];
  const a = slots.findIndex(slot => slot.slotId === first.slotId);
  const b = slots.findIndex(slot => slot.slotId === second.slotId);
  return a >= 0 && b >= 0 && Math.abs(a - b) === 1;
}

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

export function restRoute(actor: StudioSimId, location?: 'beds' | 'westSofa' | 'indoors', from?: { x: number; z: number },
  sheltered = false): AgentInstruction[] {
  const beds = bedSeatObjects();
  const objects = location === 'beds' ? beds : location === 'westSofa' ? [WEST_SOFA] : location === 'indoors'
    ? [...beds, SIMS_SALON_SEAT] : [...GARDEN_SOFAS, ...beds, ...(sheltered ? [SIMS_SALON_SEAT] : [])];
  const seats = freeSimsSeats(actor, objects, from).filter(({ id, slot }) => !sheltered || isShelteredSeat(id, slot));
  const rank = ({ id, approach }: typeof seats[number]) => ({
    preference: location === undefined && GARDEN_SOFAS.includes(id) !== (SIM_PROFILES[actor].rest === 'sofa') ? 1 : 0,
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

export function resolveSeatBones(world: Object3D, anchor: string) {
  const pelvis = world.getObjectByName(anchor);
  if (!pelvis) throw new Error(`Os d’assise introuvable · ${anchor}`);
  const feet = UTAKER_FOOT_TARGETS.map(target => {
    const foot = pelvis.getObjectByName(`${anchor}:${target}`);
    if (!foot) throw new Error(`Os cible de pied introuvable · ${anchor}:${target}`);
    return foot;
  });
  return { pelvis, feet };
}

export function uprightSupport(world: Object3D, scenario: AgentInstruction[], scale: number) {
  const step = scenario.find(isRestSeat);
  if (!step?.smartObjectId || !step.slotId) return;
  const travel = slotApproachDistance(step.smartObjectId, step.slotId);
  if (travel === undefined) return;
  const slotDef = getSmartObject(step.smartObjectId)?.slots.find(item => item.slotId === step.slotId);
  const bones = slotDef?.seatAnchor ? resolveSeatBones(world, slotDef.seatAnchor) : undefined;
  const y = bones ? bones.pelvis.getWorldPosition(new Vector3()).y
    : slotDef?.seatY ?? CHAIR_SEAT_HEIGHT;
  return { travel, rise: y - CHAIR_SEAT_HEIGHT * scale / 100, feet: bones?.feet };
}
