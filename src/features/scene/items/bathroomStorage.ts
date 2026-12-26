import { BATH_WEST_WALL, BATH_EAST_WALL, BATH_NORTH_WALL } from '../wallData';

export const BATHROOM_BOX_APPROACH = 45;
const CABINET_HEIGHT = 60;
const DRONA_HEIGHT = 33;
export const TOWEL_RACK_BASE_Y = 111;
export const TOWEL_RACK_Z = BATH_NORTH_WALL + 64 + 20.1;
export const TOWEL_RACK_TRANSFORM = {
  position: [BATH_WEST_WALL + 11, TOWEL_RACK_BASE_Y, TOWEL_RACK_Z] as [number, number, number],
  rotationY: -Math.PI / 2,
};
export const MIXA_BEBE_TRANSFORM = {
  position: [BATH_EAST_WALL - 23, CABINET_HEIGHT, BATH_NORTH_WALL + 35.8] as [number, number, number],
  rotationY: 0,
};
export const BATHROOM_STORAGE_ITEMS = {
  'bathroom-cabinet-west': {
    label: 'Armoire SDB Ouest',
    position: [BATH_WEST_WALL + 20, 0, BATH_NORTH_WALL + 19.5] as [number, number, number],
    rotationY: 0, cabinetId: 'bathroom-cabinet-west', kind: 'cabinet',
  },
  'bathroom-cabinet-east': {
    label: 'Armoire SDB Est',
    position: [BATH_EAST_WALL - 23, 0, BATH_NORTH_WALL + 19.5] as [number, number, number],
    rotationY: 0, cabinetId: 'bathroom-cabinet-east', kind: 'cabinet',
  },
  'drona-bathroom-west': {
    label: 'Dröna SDB Ouest',
    position: [BATH_WEST_WALL + 20, CABINET_HEIGHT + DRONA_HEIGHT / 2 + 0.2, BATH_NORTH_WALL + 1 + DRONA_HEIGHT / 2] as [number, number, number],
    rotationY: Math.PI, cabinetId: 'bathroom-cabinet-west', kind: 'box',
  },
  'drona-bathroom-east': {
    label: 'Dröna SDB Est',
    // Recul de 1 cm pour dégager le lait Mixa sur le bord avant du meuble.
    position: [BATH_EAST_WALL - 23, CABINET_HEIGHT + DRONA_HEIGHT / 2 + 0.2, BATH_NORTH_WALL + DRONA_HEIGHT / 2] as [number, number, number],
    rotationY: Math.PI, cabinetId: 'bathroom-cabinet-east', kind: 'box',
  },
};
