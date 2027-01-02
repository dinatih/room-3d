import { KALLAX_SE_DRONA_POSITIONS } from './kallaxSeDrona';
import { FURNITURE_WALL_CLEARANCE } from '../wallData';
import { KALLAX_NW_WALL_EXTENTS } from '../furniturePositions';

export const KALLAX_ASSEMBLY_YAW = Math.PI;

// Actual GLB frame is slightly deeper than the nominal 39 cm.
export const KALLAX_NW_POSITION: [number, number, number] = [KALLAX_NW_WALL_EXTENTS.west + FURNITURE_WALL_CLEARANCE, 0, KALLAX_NW_WALL_EXTENTS.north + FURNITURE_WALL_CLEARANCE];
export const KALLAX_NW_ROTATION = -Math.PI / 2;
export const KALLAX_NW_DRONA_POSITIONS: [number, number, number][] = [
  [0, 75.5 / 2 - 17.5, 0], [0, 75.5 / 2 + 17.5, 0],
  [0, 75.5 + 40.5 / 2, 0], [0, 75.5 + 40.5 + 40.5 / 2, 0],
];

export const DRONA_SPECIAL_ITEMS = {
  'drona-se-care': {
    shelf: 'se', index: 0, position: KALLAX_SE_DRONA_POSITIONS[0],
    label: 'Dröna Parfum/Crème', interaction: 'Prendre un parfum ou une crème',
    approach: 50 + 38 * 2 / 3 - 10,
  },
  'drona-se-top': {
    shelf: 'se', index: 3, position: KALLAX_SE_DRONA_POSITIONS[3],
    label: 'Dröna haut SE', interaction: 'Prendre un objet dans le Dröna haut SE',
    approach: 80,
  },
  'drona-nw-upper': {
    shelf: 'nw', index: 3, position: KALLAX_NW_DRONA_POSITIONS[3],
    label: 'Dröna supérieur NW', interaction: 'Prendre un objet dans le Dröna supérieur',
    approach: 80,
  },
  'drona-nw-trousers': {
    shelf: 'nw', index: 2, position: KALLAX_NW_DRONA_POSITIONS[2],
    label: 'Dröna Pantalons', interaction: 'Prendre un pantalon',
    // Box extension clearance, adjusted 10 cm closer for the reach gesture.
    approach: 50 + 38 * 2 / 3 - 10,
  },
  'drona-nw-mid-low': {
    shelf: 'nw', index: 1, position: KALLAX_NW_DRONA_POSITIONS[1],
    label: 'Dröna bas-milieu NW', interaction: 'Prendre un objet dans le Dröna bas-milieu NW',
    approach: 50 + 38 * 2 / 3 - 10,
  },
  'drona-nw-floor': {
    shelf: 'nw', index: 0, position: KALLAX_NW_DRONA_POSITIONS[0],
    label: 'Dröna sol NW', interaction: 'Prendre un objet dans le Dröna sol NW',
    approach: 50 + 38 * 2 / 3 - 10,
  },
  'drona-ne-catchall2': {
    shelf: 'ne', index: 0, position: [-17.5, 41 - 20.5, 0],
    label: 'Dröna Fourre-tout 2', interaction: 'Prendre un objet dans le fourre-tout 2',
    approach: 50 + 38 * 2 / 3 - 10,
  },
  'drona-ne-north-low': {
    shelf: 'ne', index: 1, position: [17.5, 41 - 20.5, 0],
    label: 'Dröna bas Nord NE', interaction: 'Prendre un objet dans le Dröna bas Nord NE',
    approach: 50 + 38 * 2 / 3 - 10,
  },
  'drona-ne-south-mid': {
    shelf: 'ne', index: 3, position: [-17.5, 41 + 76.5 - 56, 0],
    label: 'Dröna milieu Sud NE', interaction: 'Prendre un objet dans le Dröna milieu Sud NE',
    approach: 50 + 38 * 2 / 3 - 10,
  },
  'drona-ne-north-upper': {
    shelf: 'ne', index: 4, position: [17.5, 41 + 76.5 - 20.5, 0],
    label: 'Dröna haut Nord NE', interaction: 'Prendre un objet dans le Dröna haut Nord NE',
    approach: 80,
  },
  'drona-ne-north-mid': {
    shelf: 'ne', index: 5, position: [17.5, 41 + 76.5 - 56, 0],
    label: 'Dröna milieu Nord NE', interaction: 'Prendre un objet dans le Dröna milieu Nord NE',
    approach: 50 + 38 * 2 / 3 - 10,
  },
} satisfies Record<string, {
  shelf: 'se' | 'nw' | 'ne'; index: number; position: [number, number, number];
  label: string; interaction: string; approach: number;
}>;

export const SPECIAL_DRONA_SLIDE_DURATION = 1.2;
