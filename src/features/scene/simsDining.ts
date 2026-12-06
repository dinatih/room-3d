export const SIMS_TABLE = 'sims-table';
export const SIMS_TABLES = {
  [SIMS_TABLE]: { label: 'Table Est', position: [225, 0, -485] },
  'sims-table-west': { label: 'Table Ouest', position: [95, 0, -485] },
} as const;
export type SimsTableId = keyof typeof SIMS_TABLES;
export const SIMS_TABLE_IDS = Object.keys(SIMS_TABLES) as SimsTableId[];
export const isSimsTable = (id?: string): id is SimsTableId => id !== undefined && Object.prototype.hasOwnProperty.call(SIMS_TABLES, id);
export const TABLE_SIZE = [72, 74, 66] as const;
export const CHAIR_SEAT_HEIGHT = 45;
const CHAIR_DISTANCE = TABLE_SIZE[2] / 2 + 23;
export const TABLE_APPROACH_X = 55;

export const TABLE_SEATS = ([1, -1] as const).map((side, index) => ({
  slotId: index === 0 ? 'south' : 'north',
  name: index === 0 ? 'Place sud' : 'Place nord',
  offset: [0, 0, side * CHAIR_DISTANCE] as [number, number, number],
  approachOffset: [TABLE_APPROACH_X, 0, side * CHAIR_DISTANCE] as [number, number, number],
  relative: true,
  rotY: side === 1 ? Math.PI : 0,
  entryAnimation: 'stand-to-sit',
  exitAnimation: 'sit-to-stand',
  animation: 'sit-idle',
  duration: 5,
}));
