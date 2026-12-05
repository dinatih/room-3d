export const LOUNGE_DRINKS = {
  Bottle: { shape: 'bottle', radius: 3, height: 19, gripHeight: 8, color: '#80bdd0' },
  NectarBottle: { shape: 'bottle', radius: 3.5, height: 23, gripHeight: 9, color: '#547031' },
  Stemmed: { shape: 'stemmed', radius: 3.7, height: 13, gripHeight: 5, color: '#cfb183' },
  StemmedLarge: { shape: 'stemmed', radius: 4.5, height: 15, gripHeight: 6, color: '#9e5266' },
  Tumbler: { shape: 'glass', radius: 3.5, height: 11, gripHeight: 5, color: '#80bdd0' },
  TumblerShort: { shape: 'glass', radius: 3.8, height: 8, gripHeight: 4, color: '#c99355' },
  TumblerStraw: { shape: 'straw', radius: 3.5, height: 11, gripHeight: 5, color: '#e5ad68' },
} as const;

export const LOUNGE_DRINK_SEQUENCES = Object.entries(LOUNGE_DRINKS).map(([name, prop]) => {
  const prefix = `a2o_loungeChair_drink${name}_`;
  return { name, prop, clips: ['start', 'idle_breathe', 'sip_normal', 'stop'].map(phase => `${prefix}${phase}_x`) };
});
