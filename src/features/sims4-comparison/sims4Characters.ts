export const SIMS4_FIT_FEMALE_HEIGHT_CM = 173.4;
// All 6 fit-morph female Sims share the same bind-pose max_y (187.86 cm).
export const SIMS4_FIT_FEMALE_SCALE = 100 * SIMS4_FIT_FEMALE_HEIGHT_CM / 187.86;

export const SIMS4_EXTRA_PRESETS = {
  rosanna: {
    title: 'Sims 4 · Rosanna Sim',
    label: 'Rosanna Sim',
    glbPath: '/models/sims4_rosanna.glb',
    height: 169.0,
    scale: 100 * 169.0 / 189.79,
    details: 'cheveux bruns bouclés · anneau au nez · haut rouge · short en jean',
    spawnZone: 'living',
  },
  delphina: {
    title: 'Sims 4 · Delphina Sim',
    label: 'Delphina Sim',
    glbPath: '/models/sims4_delphina.glb',
    height: 172.0,
    scale: 100 * 172.0 / 188.84,
    details: 'blonde · yeux bleus · tenue blanche · tatouages floraux',
    spawnZone: 'garden',
  },
  cha: {
    title: 'Sims 4 · Cha Sim',
    label: 'Cha Sim',
    glbPath: '/models/sims4_cha.glb',
    height: 165.0,
    scale: 100 * 165.0 / 189.09,
    details: 'cheveux châtains · yeux vert noisette · tee noir · jean bootcut · tatouage dos',
    spawnZone: 'corridor',
  },
  sabira: {
    title: 'Sims 4 · Sabira Sim',
    label: 'Sabira Sim',
    glbPath: '/models/sims4_sabira.glb',
    height: 165.0,
    scale: 100 * 165.0 / 187.51,
    details: 'cheveux longs et foncés · tatouage fleur avant-bras · tenue sport jaune/noir',
    spawnZone: 'living',
  },
  sara: {
    title: 'Sims 4 · Sara Sim',
    label: 'Sara Sim',
    glbPath: '/models/sims4_sara.glb',
    height: 175.0,
    scale: 100 * 175.0 / 187.51,
    details: 'robe rouge · cheveux noirs · tatouage cou',
    spawnZone: 'bathroom',
  },
  helena: {
    title: 'Sims 4 · Helena Sim',
    label: 'Helena Sim',
    glbPath: '/models/sims4_helena.glb',
    height: 170.0,
    scale: 100 * 170.0 / 197.27,
    details: 'peau mate · mohawk noir · chemise blanche · short noir',
    spawnZone: 'living',
  },
  inyeong: {
    title: 'Sims 4 · Inyeong Sim',
    label: 'Inyeong Sim',
    glbPath: '/models/sims4_inyeong.glb',
    height: 165.0,
    scale: 100 * 165.0 / 187.51,
    details: 'coréenne · fit · legging · tongs · lunettes noires',
    spawnZone: 'living',
  },
} as const;
