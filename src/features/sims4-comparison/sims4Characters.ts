export const SIMS4_FIT_FEMALE_HEIGHT_CM = 173.4;
// All 6 fit-morph female Sims share the same bind-pose max_y (187.86 cm).
export const SIMS4_FIT_FEMALE_SCALE = 100 * SIMS4_FIT_FEMALE_HEIGHT_CM / 187.86;

export const SIMS4_EXTRA_PRESETS = {
  rosanna: {
    title: 'Sims 4 · Rosanna Sim',
    label: 'Rosanna Sim',
    glbPath: '/models/sims4_rosanna.glb',
    height: SIMS4_FIT_FEMALE_HEIGHT_CM,
    scale: SIMS4_FIT_FEMALE_SCALE,
    details: 'haut rouge · short jean · lunettes',
    spawnZone: 'living',
  },
  delphina: {
    title: 'Sims 4 · Delphina Sim',
    label: 'Delphina Sim',
    glbPath: '/models/sims4_delphina.glb',
    height: SIMS4_FIT_FEMALE_HEIGHT_CM,
    scale: SIMS4_FIT_FEMALE_SCALE,
    details: 'blonde · yeux bleus · tenue blanche · tatouages floraux',
    spawnZone: 'garden',
  },
  cha: {
    title: 'Sims 4 · Cha Sim',
    label: 'Cha Sim',
    glbPath: '/models/sims4_cha.glb',
    height: SIMS4_FIT_FEMALE_HEIGHT_CM,
    scale: SIMS4_FIT_FEMALE_SCALE,
    details: 'châtain-blond · yeux verts · haut bleu · tatouage dos',
    spawnZone: 'corridor',
  },
  sabira: {
    title: 'Sims 4 · Sabira Sim',
    label: 'Sabira Sim',
    glbPath: '/models/sims4_sabira.glb',
    height: SIMS4_FIT_FEMALE_HEIGHT_CM,
    scale: SIMS4_FIT_FEMALE_SCALE,
    details: 'haut jaune · short jean · bottes noires',
    spawnZone: 'kitchen',
  },
  sara: {
    title: 'Sims 4 · Sara Sim',
    label: 'Sara Sim',
    glbPath: '/models/sims4_sara.glb',
    height: SIMS4_FIT_FEMALE_HEIGHT_CM,
    scale: SIMS4_FIT_FEMALE_SCALE,
    details: 'cheveux rouges · tenue gris foncé · tatouage nuque',
    spawnZone: 'bathroom',
  },
  helena: {
    title: 'Sims 4 · Helena Sim',
    label: 'Helena Sim',
    glbPath: '/models/sims4_helena.glb',
    height: SIMS4_FIT_FEMALE_HEIGHT_CM,
    scale: SIMS4_FIT_FEMALE_SCALE,
    details: 'peau mate · lunettes noires · haut blanc · short noir',
    spawnZone: 'bedroom',
  },
} as const;
