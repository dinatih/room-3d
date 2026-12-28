import { BATH_WEST_WALL, BATH_EAST_WALL, BATH_NORTH_WALL } from '../wallData';

export const BATHROOM_BOX_APPROACH = 45;
// Encombrement mesuré du modèle, roulettes comprises.
const CART_HALF_DEPTH = 35.25 / 2;
export const BATHROOM_CART_FRONT_OFFSET = 47.16 / 2;
export const BATHROOM_CART_ROTATION = Math.PI / 2;
// Les DRÖNA reposent sur le rebord du panier supérieur.
const CART_TOP_RIM = 76.8;
const CART_MIDDLE_TRAY = 40.46;
export const BATHROOM_CART_BOTTOM_TRAY = 12.8;
const DRONA_HEIGHT = 33;
export const TOWEL_RACK_BASE_Y = 111;
export const TOWEL_RACK_Z = BATH_NORTH_WALL + 64 + 20.1;
export const TOWEL_RACK_TRANSFORM = {
  position: [BATH_WEST_WALL + 11, TOWEL_RACK_BASE_Y, TOWEL_RACK_Z] as [number, number, number],
  rotationY: -Math.PI / 2,
};
export const BATHROOM_CART_POSITIONS = {
  'bathroom-cart-west': [BATH_WEST_WALL + CART_HALF_DEPTH, 0, BATH_NORTH_WALL + BATHROOM_CART_FRONT_OFFSET],
  'bathroom-cart-east': [BATH_EAST_WALL - CART_HALF_DEPTH, 0, BATH_NORTH_WALL + BATHROOM_CART_FRONT_OFFSET],
} satisfies Record<string, [number, number, number]>;

const [westX, , cartZ] = BATHROOM_CART_POSITIONS['bathroom-cart-west'];
const [eastX] = BATHROOM_CART_POSITIONS['bathroom-cart-east'];

export const MIXA_BEBE_TRANSFORM = {
  position: [eastX, CART_MIDDLE_TRAY, cartZ] as [number, number, number],
  rotationY: BATHROOM_CART_ROTATION,
};
export const BATHROOM_STORAGE_ITEMS = {
  'drona-bathroom-west': {
    label: 'Dröna SDB Ouest',
    position: [westX, CART_TOP_RIM + DRONA_HEIGHT / 2, cartZ] as [number, number, number],
    rotationY: Math.PI, cartId: 'bathroom-cart-west',
  },
  'drona-bathroom-east': {
    label: 'Dröna SDB Est',
    position: [eastX, CART_TOP_RIM + DRONA_HEIGHT / 2, cartZ] as [number, number, number],
    rotationY: Math.PI, cartId: 'bathroom-cart-east',
  },
};
