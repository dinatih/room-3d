import { DOOR_START, KITCHEN_EAST_WALL, ROOM_D } from '../../wallData';
import { HUMAN_BODY_RADIUS } from '../../doorObstacles';

export const SIMS_SALON_SEAT = 'sims-salon-seat';
export const SALON_SEAT_DIAMETER = 36;
// Space to approach from the mirror side, then stand behind the seated Sim.
export const SALON_SEAT_POSITION: [number, number, number] = [
  (KITCHEN_EAST_WALL + DOOR_START) / 2, 0, ROOM_D - 2 * SALON_SEAT_DIAMETER - HUMAN_BODY_RADIUS,
];
