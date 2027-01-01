export const SIMS_SALON_SEAT = 'sims-salon-seat';
export const SALON_SEAT_DIAMETER = 44.3;
export const SALON_SEAT_WIDTH = 44.3;
export const SALON_SEAT_DEPTH = 47.2;
/**
 * Grass triangle outside the running track (parallelogram) at the north-west corner
 * of `EXTERIOR_GROUND` (`[-556, -1100]`), facing south-east toward the track (`+30 deg`).
 * Full clearance for both the seated client (+Z local) and the standing stylist behind (~63 cm at -Z local).
 */
export const SALON_SEAT_POSITION: [number, number, number] = [-160, 0, -860];
export const SALON_SEAT_YAW = Math.PI / 6;
