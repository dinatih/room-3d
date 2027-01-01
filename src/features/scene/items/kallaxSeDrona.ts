export const KALLAX_SE_ASSEMBLY_YAW = Math.PI;
export const LINEN_DRONA_ID = 'drona-se-linen';

export const KALLAX_SE_DRONA_POSITIONS: [number, number, number][] = [
  [3, 50 + 75.5 / 2 - 17.5, 0],
  [3, 50 + 75.5 / 2 + 17.5, 0],
  [3, 50 + 75.5 + 75.5 / 2 - 17.5, 0],
  [3, 50 + 75.5 + 75.5 / 2 + 17.5, 0],
];

export const DRONA_SE_ITEMS: Record<string, { index: number; label: string; duration: number }> = {
  'drona-se-pyjama': {
    index: 2, label: 'Dröna pyjama',
    duration: 1.15,
  },
  [LINEN_DRONA_ID]: {
    index: 1, label: 'Dröna linge de maison',
    duration: 2.4,
  },
};
