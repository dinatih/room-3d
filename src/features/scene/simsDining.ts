export const SIMS_TABLE = 'sims-table';
export const TABLE_POSITION = [225, 0, -485] as const;
export const TABLE_SIZE = [72, 74, 66] as const;
export const CHAIR_SEAT_HEIGHT = 45;
const CHAIR_DISTANCE = TABLE_SIZE[2] / 2 + 23;
const CHAIR_APPROACH = 55;

export const TABLE_SEATS = ([1, -1] as const).map((side, index) => ({
  slotId: index === 0 ? 'south' : 'north',
  name: index === 0 ? 'Place sud' : 'Place nord',
  offset: [0, 0, side * CHAIR_DISTANCE] as [number, number, number],
  approachOffset: [CHAIR_APPROACH, 0, side * CHAIR_DISTANCE] as [number, number, number],
  relative: true,
  rotY: side === 1 ? Math.PI : 0,
  entryAnimation: 'stand-to-sit',
  exitAnimation: 'sit-to-stand',
  animation: 'sit-idle',
  duration: 5,
}));
