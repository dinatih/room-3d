import { Vector3, type Object3D } from 'three';
import type { SimInstruction } from '../objects/types';
import { getObjectDefinition } from '../objects/definitionManager';
import { ReservationHandler } from '../reservations/reservationHandler';
import { furnitureObstacles, frontObstacleApproach, getSimProfile, hasSimProfile, lateralObstacleApproach } from '../routing/obstacles';
import { getNavigationGraph, isPostureTransitionFree } from '../routing/routeService';
import { CHAIR_SEAT_HEIGHT, GARDEN_SOFA_SEAT_Y } from '../../furniturePositions';
import { UTAKER_FOOT_TARGETS } from '../../items/utakerBedRig';
import { positionState } from '../../positionState';
import { roofHeightAt } from '../../building/roofData';
import { SIM_PROFILES, type SimId } from '../autonomy/simInfo';
import { SIMS_SALON_SEAT } from './salonSeat';
import { SIMS4_HOUSEHOLD } from '../../../sims4-comparison/sims4HouseholdAnimations';

export const WEST_SOFA = 'sofa-garden-west';
export const EAST_SOFA = 'sofa-garden-east';
export const OFFICE_CHAIR = 'chair-office';
export { GARDEN_SOFA_SEAT_Y };
export const SIMS_SEAT_IDLE = 'a2o_seated_posture_female_x';
export const MEAL_EAT_REPEATS = 4;
const BED_IDS = ['bed-west', 'bed-east', 'bed-double'];
export const GARDEN_SOFAS = [WEST_SOFA, EAST_SOFA];
const REST_SECONDS = 60;

export const bedSeatObjects = () => positionState['bed-double']?.idx === 1 ? ['bed-double'] : ['bed-west', 'bed-east'];
export const isSeatSlot = (objectId?: string, slotId?: string) =>
  !!slotId && (slotId.startsWith('seat-') || (objectId === OFFICE_CHAIR && slotId === 'sit'));
const isBench = (object: string) =>
  object === WEST_SOFA || object === EAST_SOFA || object === SIMS_SALON_SEAT || object === OFFICE_CHAIR || BED_IDS.includes(object);
export const isRestSeat = (step: SimInstruction) =>
  step.type === 'USE_OBJECT' && isBench(step.objectId ?? '') && isSeatSlot(step.objectId, step.slotId);

export function isShelteredSeat(objectId?: string, slotId?: string) {
  const slot = objectId && getObjectDefinition(objectId)?.slots.find(slot => slot.slotId === slotId);
  if (!slot || !slot.offset) return false;
  const [x, y, z] = slot.offset;
  return (slot.seatY ?? y) < roofHeightAt(x, z);
}

export function neighbouringSimsSeats(first: SimInstruction, second: SimInstruction) {
  const object = first.objectId;
  if (!object || object !== second.objectId || ![...GARDEN_SOFAS, ...BED_IDS].includes(object)) return false;
  const slots = getObjectDefinition(object)?.slots.filter(slot => slot.slotId.startsWith('seat-')) ?? [];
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

export function freeSimsSeats(
  actor: SimId,
  objects: string[],
  from?: { x: number; z: number },
  isSlotAvailable?: (objectId: string, slotId: string) => boolean,
) {
  const profile = hasSimProfile(actor) ? getSimProfile(actor) : undefined;
  const graph = profile && from ? getNavigationGraph(profile) : undefined;
  return objects.flatMap(id => {
    const object = getObjectDefinition(id);
    if (!object || !ReservationHandler.canUseObject(id, actor)
      || ![...furnitureObstacles.values()].some(obstacle => obstacle.owner === id)) return [];
    return object.slots.flatMap(slot => {
      const approach = resolveSeatApproach(id, slot);
      if (!isSeatSlot(id, slot.slotId) || !slot.offset || !approach
        || ReservationHandler.isSlotOccupied(id, slot.slotId, actor)
        || (isSlotAvailable && !isSlotAvailable(id, slot.slotId))) return [];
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

function pickSeat(
  actor: SimId,
  objects: string[],
  from?: { x: number; z: number },
  sheltered = false,
  preferProfile = false,
  isSlotAvailable?: (objectId: string, slotId: string) => boolean,
) {
  const seats = freeSimsSeats(actor, objects, from, isSlotAvailable)
    .filter(({ id, slot }) => !sheltered || isShelteredSeat(id, slot));
  if (!seats.length) return undefined;
  const preference = (id: string) =>
    preferProfile && GARDEN_SOFAS.includes(id) !== (SIM_PROFILES[actor].rest === 'sofa') ? 1 : 0;
  const bestPreference = Math.min(...seats.map(({ id }) => preference(id)));
  const candidates = seats.filter(({ id }) => preference(id) === bestPreference);
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function restRoute(actor: SimId, location?: 'beds' | 'westSofa' | 'indoors', from?: { x: number; z: number },
  sheltered = false): SimInstruction[] {
  const beds = bedSeatObjects();
  const objects = location === 'beds' ? beds : location === 'westSofa' ? [WEST_SOFA] : location === 'indoors'
    ? [...beds, SIMS_SALON_SEAT, OFFICE_CHAIR] : [...GARDEN_SOFAS, ...beds, OFFICE_CHAIR, ...(sheltered ? [SIMS_SALON_SEAT] : [])];
  const place = pickSeat(actor, objects, from, sheltered, location === undefined);
  if (!place) return [];
  return [{ type: 'USE_OBJECT', objectId: place.id, slotId: place.slot, animation: SIMS_SEAT_IDLE,
    duration: REST_SECONDS, repeatCount: 1, skipWhenUnavailable: true }];
}

export function eatSeatRoute(
  actor: SimId,
  from?: { x: number; z: number },
  sheltered = false,
  isSlotAvailable?: (objectId: string, slotId: string) => boolean,
): SimInstruction[] {
  const objects = [...GARDEN_SOFAS, ...bedSeatObjects(), SIMS_SALON_SEAT, OFFICE_CHAIR];
  const place = pickSeat(actor, objects, from, sheltered, true, isSlotAvailable);
  if (!place) return [];
  return [{ type: 'USE_OBJECT', objectId: place.id, slotId: place.slot, animation: SIMS4_HOUSEHOLD.eat[0],
    waitForAnimation: true, repeatCount: 1, repeatVariation: false, skipWhenUnavailable: true }];
}

export function slotApproachDistance(objectId: string, slotId: string, from?: { x: number; z: number }): number | undefined {
  const slot = getObjectDefinition(objectId)?.slots.find(item => item.slotId === slotId);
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

export function uprightSupport(world: Object3D, scenario: SimInstruction[], scale: number) {
  const step = scenario.find(isRestSeat);
  if (!step?.objectId || !step.slotId) return;
  const travel = slotApproachDistance(step.objectId, step.slotId);
  if (travel === undefined) return;
  const slotDef = getObjectDefinition(step.objectId)?.slots.find(item => item.slotId === step.slotId);
  const bones = slotDef?.seatAnchor ? resolveSeatBones(world, slotDef.seatAnchor) : undefined;
  const y = bones ? bones.pelvis.getWorldPosition(new Vector3()).y
    : slotDef?.seatY ?? CHAIR_SEAT_HEIGHT;
  return { travel, rise: y - CHAIR_SEAT_HEIGHT * scale / 100, feet: bones?.feet };
}
