import { SIMS4_ANIMATION_DEFINITIONS } from '@features/scene/animations/sims4Manifest';
import { SIMS4_HOUSEHOLD, SIMS4_TOILET_TRANSITIONS } from '@features/sims4-comparison/sims4HouseholdAnimations';
import { LOUNGE_DRINK_SEQUENCES } from '@features/sims4-comparison/sims4LoungeDrinks';
import { CHAIR_CLIPS } from '@features/scene/character/simsaLife';
import { SIMS_EXERCISE_CLIP } from '@features/scene/character/simsCare';
import { SIMS4_DOG_LIFE_CLIPS } from '@features/scene/items/dogLifeClips';
import { SIMS4_DOG_ESSENTIAL_PRESETS } from '@features/sims4-comparison/sims4DogTypes';
import { getActionDef } from '@features/scene/objectActionRegistry';
import type { AnnotationStatus, ItemAnnotation } from './useItemAnnotations';

export type AnimationActorGroup = 'human' | 'dog' | 'robot';

export interface AppAnimationEntry {
  /** Identifiant unique dans le catalogue (clip Sims 4 ou `<robot>:<motion>`). */
  id: string;
  /** Identifiant technique passé au preview / au lecteur. */
  clipId: string;
  aliases?: string[];
  annotationId: string;
  label: string;
  category: string;
  categoryLabel: string;
  actorGroup: AnimationActorGroup;
  actorLabel: string;
  defaultItemId: string;
  actionKey?: string;
  usage: string;
  duration?: number;
  supportsTimeline: boolean;
  supportsH2?: boolean;
  searchIndex: string;
}

export function normalizeAnimSearch(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae');
}

function buildSearchIndex(parts: Array<string | undefined>): string {
  const raw = parts.filter(Boolean).join(' ');
  return normalizeAnimSearch(`${raw} ${raw.replace(/[-_.]/g, ' ')}`);
}

const HOUSEHOLD_CLIP_META: Record<string, { label: string; category: string; usage: string }> = {
  // Cuisine & Repas
  [SIMS4_HOUSEHOLD.cookMeal[0]]: { label: 'Cuisiner au four', category: 'kitchen', usage: 'Simsa / Foyer · Four Ninja' },
  [SIMS4_HOUSEHOLD.prepare[0]]: { label: 'Préparer / couper sur plan de travail', category: 'kitchen', usage: 'Simsa / Foyer · Plan de travail' },
  [SIMS4_HOUSEHOLD.eat[0]]: { label: 'Manger à table', category: 'kitchen', usage: 'Simsa / Foyer · Repas à table' },
  [SIMS4_HOUSEHOLD.oven[0]]: { label: 'Nettoyer / inspecter le four', category: 'kitchen', usage: 'Simsa / Foyer · Four Ninja' },
  [SIMS4_HOUSEHOLD.ovenOpen[0]]: { label: 'Ouvrir le four', category: 'kitchen', usage: 'Simsa / Foyer · Four Ninja' },
  [SIMS4_HOUSEHOLD.ovenClose[0]]: { label: 'Fermer le four', category: 'kitchen', usage: 'Simsa / Foyer · Four Ninja' },
  [SIMS4_HOUSEHOLD.fridge[0]]: { label: 'Ouvrir et prendre au frigo', category: 'kitchen', usage: 'Simsa / Foyer · Réfrigérateur' },
  [SIMS4_HOUSEHOLD.fridgeClose[0]]: { label: 'Fermer le frigo', category: 'kitchen', usage: 'Simsa / Foyer · Réfrigérateur' },
  [SIMS4_HOUSEHOLD.freezer[0]]: { label: 'Devant le congélateur', category: 'kitchen', usage: 'Simsa / Foyer · Congélateur' },
  [SIMS4_HOUSEHOLD.freezerOpen[0]]: { label: 'Ouvrir le congélateur', category: 'kitchen', usage: 'Simsa / Foyer · Congélateur' },
  [SIMS4_HOUSEHOLD.freezerClose[0]]: { label: 'Fermer le congélateur', category: 'kitchen', usage: 'Simsa / Foyer · Congélateur' },
  [SIMS4_HOUSEHOLD.dishes[0]]: { label: 'Vaisselle — Début', category: 'kitchen', usage: 'Simsa / Foyer · Évier cuisine' },
  [SIMS4_HOUSEHOLD.dishes[1]]: { label: 'Vaisselle — Boucle', category: 'kitchen', usage: 'Simsa / Foyer · Évier cuisine' },
  [SIMS4_HOUSEHOLD.dishes[2]]: { label: 'Vaisselle — Fin', category: 'kitchen', usage: 'Simsa / Foyer · Évier cuisine' },
  [SIMS4_HOUSEHOLD.cleanCounter[0]]: { label: 'Nettoyer plan de travail — Début', category: 'kitchen', usage: 'Simsa / Foyer · Plan de travail' },
  [SIMS4_HOUSEHOLD.cleanCounter[1]]: { label: 'Nettoyer plan de travail — Frottement', category: 'kitchen', usage: 'Simsa / Foyer · Plan de travail' },
  [SIMS4_HOUSEHOLD.cleanCounter[2]]: { label: 'Nettoyer plan de travail — Fin', category: 'kitchen', usage: 'Simsa / Foyer · Plan de travail' },
  [SIMS4_HOUSEHOLD.cleanSink[0]]: { label: 'Nettoyer évier / lavabo — Début', category: 'kitchen', usage: 'Simsa / Foyer · Évier & Lavabo' },
  [SIMS4_HOUSEHOLD.cleanSink[1]]: { label: 'Nettoyer évier / lavabo — Frottement', category: 'kitchen', usage: 'Simsa / Foyer · Évier & Lavabo' },
  [SIMS4_HOUSEHOLD.cleanSink[2]]: { label: 'Nettoyer évier / lavabo — Fin', category: 'kitchen', usage: 'Simsa / Foyer · Évier & Lavabo' },

  // Salle de bain & Hygiène
  [SIMS4_HOUSEHOLD.bath[0]]: { label: 'Bain — Entrer dans la baignoire', category: 'bathroom', usage: 'Simsa / Foyer · Baignoire jardin' },
  [SIMS4_HOUSEHOLD.bath[1]]: { label: 'Bain — Se détendre dans l’eau', category: 'bathroom', usage: 'Simsa / Foyer · Baignoire jardin' },
  [SIMS4_HOUSEHOLD.bath[2]]: { label: 'Bain — Laver le bras gauche', category: 'bathroom', usage: 'Simsa / Foyer · Baignoire jardin' },
  [SIMS4_HOUSEHOLD.bath[3]]: { label: 'Bain — Laver le bras droit', category: 'bathroom', usage: 'Simsa / Foyer · Baignoire jardin' },
  [SIMS4_HOUSEHOLD.bath[4]]: { label: 'Bain — Sortir de la baignoire', category: 'bathroom', usage: 'Simsa / Foyer · Baignoire jardin' },
  [SIMS4_HOUSEHOLD.shower[0]]: { label: 'Douche — Laver le corps', category: 'bathroom', usage: 'Simsa / Foyer · Douche SDB' },
  [SIMS4_HOUSEHOLD.shower[1]]: { label: 'Douche — Laver les cheveux', category: 'bathroom', usage: 'Simsa / Foyer · Douche SDB' },
  [SIMS4_HOUSEHOLD.teeth[0]]: { label: 'Brosser les dents — Début', category: 'bathroom', usage: 'Simsa / Foyer · Vasque SDB' },
  [SIMS4_HOUSEHOLD.teeth[1]]: { label: 'Brosser les dents — Boucle', category: 'bathroom', usage: 'Simsa / Foyer · Vasque SDB' },
  [SIMS4_HOUSEHOLD.teeth[2]]: { label: 'Brosser les dents — Fin', category: 'bathroom', usage: 'Simsa / Foyer · Vasque SDB' },
  [SIMS4_HOUSEHOLD.hands[0]]: { label: 'Laver les mains — Début', category: 'bathroom', usage: 'Simsa / Foyer · Vasque SDB' },
  [SIMS4_HOUSEHOLD.hands[1]]: { label: 'Laver les mains — Boucle', category: 'bathroom', usage: 'Simsa / Foyer · Vasque SDB' },
  [SIMS4_HOUSEHOLD.hands[2]]: { label: 'Laver les mains — Fin', category: 'bathroom', usage: 'Simsa / Foyer · Vasque SDB' },
  [SIMS4_HOUSEHOLD.mirror[0]]: { label: 'Se coiffer devant le miroir', category: 'bathroom', usage: 'Simsa / Foyer · Miroir SDB' },
  [SIMS4_TOILET_TRANSITIONS[0]]: { label: 'Toilettes — S’asseoir', category: 'bathroom', usage: 'Simsa / Foyer · Toilettes' },
  [SIMS4_HOUSEHOLD.toilet[0]]: { label: 'Toilettes — Posture assise', category: 'bathroom', usage: 'Simsa / Foyer · Toilettes' },
  [SIMS4_TOILET_TRANSITIONS[1]]: { label: 'Toilettes — Se relever', category: 'bathroom', usage: 'Simsa / Foyer · Toilettes' },
  [SIMS4_HOUSEHOLD.flush[0]]: { label: 'Toilettes — Tirer la chasse', category: 'bathroom', usage: 'Simsa / Foyer · Toilettes' },

  // Salon & Jardin
  'a2o_loungeChair_transStand2Relax_x': { label: 'Canapé jardin — S’allonger', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.lounge[0]]: { label: 'Canapé jardin — Posture allongée', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.relax[0]]: { label: 'Canapé jardin — Détente', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  'a2o_loungeChair_transRelax2Stand_x': { label: 'Canapé jardin — Se relever', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.nap[0]]: { label: 'Sieste canapé — Début', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.nap[1]]: { label: 'Sieste canapé — Boucle', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.nap[2]]: { label: 'Sieste canapé — Fin', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbathe[0]]: { label: 'Bronzer — Début', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbathe[1]]: { label: 'Bronzer — Boucle 1', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbathe[2]]: { label: 'Bronzer — Boucle 2', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbathe[3]]: { label: 'Bronzer — Fin', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbatheLegUp[0]]: { label: 'Bronzer jambe levée — Début', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbatheLegUp[1]]: { label: 'Bronzer jambe levée — Boucle 1', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbatheLegUp[2]]: { label: 'Bronzer jambe levée — Boucle 2', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbatheLegUp[3]]: { label: 'Bronzer jambe levée — Fin', category: 'lounge', usage: 'Simsa / Foyer · Canapé jardin' },

  // Assises & Sommeil
  [CHAIR_CLIPS[0]]: { label: 'Chaise — S’asseoir', category: 'seating_sleep', usage: 'Simsa / Foyer · Chaise & Tables' },
  [CHAIR_CLIPS[1]]: { label: 'Chaise — Posture assise', category: 'seating_sleep', usage: 'Simsa / Foyer · Chaise, bureau & tables' },
  [CHAIR_CLIPS[2]]: { label: 'Chaise — Se relever', category: 'seating_sleep', usage: 'Simsa / Foyer · Chaise & Tables' },

  // Social & Exercice
  [SIMS4_HOUSEHOLD.tableTalk[0]]: { label: 'Discuter à table (assis)', category: 'social', usage: 'Simsa / Foyer · Repas & Visites' },
  [SIMS4_HOUSEHOLD.tableListen[0]]: { label: 'Écouter à table (assis)', category: 'social', usage: 'Simsa / Foyer · Repas & Visites' },
  [SIMS4_HOUSEHOLD.visitDrink[0]]: { label: 'Boire un verre à table (visite)', category: 'social', usage: 'Simsa / Foyer · Visites & Apéritif' },
  [SIMS_EXERCISE_CLIP.yoga]: { label: 'Yoga — Posture du guerrier', category: 'exercise', usage: 'Simsa / Foyer · Séance yoga' },
  [SIMS_EXERCISE_CLIP.dance]: { label: 'Danse — Bust a Move', category: 'exercise', usage: 'Simsa / Foyer · Danse solo / duo' },
};

const DRINK_LABELS: Record<string, string> = {
  Bottle: 'Bouteille',
  NectarBottle: 'Bouteille nectar',
  Stemmed: 'Verre à pied',
  StemmedLarge: 'Grand verre à pied',
  Tumbler: 'Grand verre',
  TumblerShort: 'Verre bas',
  TumblerStraw: 'Verre avec paille',
};

const DRINK_PHASE_LABELS: Record<string, string> = {
  start: 'Début',
  idle_breathe: 'Tenir le verre',
  sip_normal: 'Gorgée',
  stop: 'Fin',
};

for (const drink of LOUNGE_DRINK_SEQUENCES) {
  const drinkName = DRINK_LABELS[drink.name] ?? drink.name;
  for (const clip of drink.clips) {
    const phaseKey = Object.keys(DRINK_PHASE_LABELS).find(p => clip.includes(`_${p}_x`)) ?? '';
    const phaseLabel = DRINK_PHASE_LABELS[phaseKey] ?? phaseKey;
    HOUSEHOLD_CLIP_META[clip] = {
      label: `Boire au salon (${drinkName}) — ${phaseLabel}`,
      category: 'lounge',
      usage: 'Simsa / Foyer · Canapé jardin',
    };
  }
}

const DOMESTIC_EXTRA_CLIPS: Array<{ clip: string; label: string; category: string; usage: string }> = [
  { clip: 'a2o_drinkCupTeaHandle_carry_pickUp_low_x', label: 'Tasse — Prendre dans le placard', category: 'kitchen', usage: 'Simsa / Foyer · Pause boisson cuisine' },
  { clip: 'a2o_drinkCupTeaHandle_sip_normal_x', label: 'Tasse — Boire une gorgée', category: 'kitchen', usage: 'Simsa / Foyer · Pause boisson cuisine' },
  { clip: 'a2o_drinkCupTeaHandle_carry_putDown_low_x', label: 'Tasse — Reposer dans le placard', category: 'kitchen', usage: 'Simsa / Foyer · Pause boisson cuisine' },
  { clip: 'a2o_bed_trans_stand_to_sleep_x', label: 'Lit — Se coucher', category: 'seating_sleep', usage: 'Simsa / Foyer · Lit double' },
  { clip: 'a2o_bed_sleep_idle_breathe_x', label: 'Lit — Dormir', category: 'seating_sleep', usage: 'Simsa / Foyer · Lit double' },
  { clip: 'a2o_bed_trans_sleep_to_stand_x', label: 'Lit — Se lever', category: 'seating_sleep', usage: 'Simsa / Foyer · Lit double' },
  { clip: 'a2a_friendly_T_hug_succeed_x', label: 'Câlin amical — Acteur A (X)', category: 'social', usage: 'Simsa / Foyer · Câlin duo' },
  { clip: 'a2a_friendly_T_hug_succeed_y', label: 'Câlin amical — Partenaire B (Y)', category: 'social', usage: 'Simsa / Foyer · Câlin duo' },
];

export const APP_ANIMATION_CATEGORIES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'base', label: 'Base & Locomotion (auRig)' },
  { id: 'kitchen', label: 'Cuisine & Repas' },
  { id: 'bathroom', label: 'Salle de bain & Hygiène' },
  { id: 'lounge', label: 'Salon & Jardin' },
  { id: 'seating_sleep', label: 'Assises & Sommeil' },
  { id: 'social', label: 'Social & Duo' },
  { id: 'exercise', label: 'Exercice & Danse' },
  { id: 'dog', label: 'Chien · Ushiro (alRig)' },
  { id: 'robots', label: 'Robots & Drones' },
];

const CATEGORY_LABEL_MAP = Object.fromEntries(APP_ANIMATION_CATEGORIES.map(c => [c.id, c.label]));

const DOG_ACTION_LABELS: Record<string, string> = {
  idle: 'Attente debout',
  rest: 'Assis au sol',
  walk: 'Marche',
  run: 'Course / Galop',
  sniff: 'Renifler au sol',
  shake: 'Se secouer',
  lie: 'Sommeil détendu',
  sleep: 'Sommeil en boule',
  pee: 'Uriner',
  bark: 'Aboyer',
  eat: 'Manger à la gamelle',
};

const ROBOT_ANIMATION_SOURCES: ReadonlyArray<{
  itemId: string;
  actorLabel: string;
  actionKey: string;
  usage: string;
}> = [
  { itemId: 'unitree-g1', actorLabel: 'Unitree G1', actionKey: 'unitree-g1-motion', usage: 'Robot humanoïde · G1' },
  { itemId: 'unitree-go2', actorLabel: 'Unitree Go2', actionKey: 'unitree-go2-motion', usage: 'Robot quadrupède · Go2' },
  { itemId: 'unitree-as2w', actorLabel: 'Unitree As2-W', actionKey: 'unitree-as2w-motion', usage: 'Quadrupède à roues · As2-W' },
  { itemId: 'jumper-robot', actorLabel: 'Jumper', actionKey: 'jumper-motion', usage: 'Robot crabe · Jumper' },
  { itemId: 'microduck', actorLabel: 'Microduck', actionKey: 'microduck-motion', usage: 'Robot canard · Jardin' },
  { itemId: 'raph-rover', actorLabel: 'Raph Rover', actionKey: 'raph-rover-motion', usage: 'Robot mobile · Jardin' },
];

const DRONE_ANIMATION_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'Drone_Hover', label: 'Vol stationnaire' },
  { value: 'Drone_Fly', label: 'Vol' },
  { value: 'Drone_Scan', label: 'Observation' },
  { value: 'Drone_Landed', label: 'Au sol' },
];

function buildCatalog(): AppAnimationEntry[] {
  const entries: AppAnimationEntry[] = [];
  const seenIds = new Set<string>();

  const pushEntry = (entry: Omit<AppAnimationEntry, 'searchIndex'>) => {
    if (seenIds.has(entry.id)) return;
    seenIds.add(entry.id);
    entries.push({
      ...entry,
      searchIndex: buildSearchIndex([
        entry.id,
        entry.clipId,
        ...(entry.aliases ?? []),
        entry.label,
        entry.categoryLabel,
        entry.actorLabel,
        entry.usage,
      ]),
    });
  };

  // 1. Base Sims 4 animations (sims4_reference_animations.glb + Unitree H2)
  for (const def of SIMS4_ANIMATION_DEFINITIONS) {
    const clipId = def.id.startsWith('sims4-') ? def.id.slice('sims4-'.length).replace(/-/g, '_') : def.id;
    const category = def.category === 'dances' ? 'exercise'
      : def.category === 'emotes_gestures' ? 'social'
      : 'base';
    pushEntry({
      id: clipId,
      clipId,
      aliases: [def.id, ...(def.aliases ?? [])],
      annotationId: `anim:${clipId}`,
      label: (def.label ?? def.id).replace(/^Sims 4 · /, ''),
      category,
      categoryLabel: CATEGORY_LABEL_MAP[category],
      actorGroup: 'human',
      actorLabel: 'Sims 4 auRig (+ Unitree H2)',
      defaultItemId: 'sims-native',
      usage: 'Studio · Locomotion, attente, danse, salut & Unitree H2',
      duration: def.duration,
      supportsTimeline: true,
      supportsH2: true,
    });
  }

  // 2. Sims 4 household & smart object animations
  for (const [clip, meta] of Object.entries(HOUSEHOLD_CLIP_META)) {
    pushEntry({
      id: clip,
      clipId: clip,
      annotationId: `anim:${clip}`,
      label: meta.label,
      category: meta.category,
      categoryLabel: CATEGORY_LABEL_MAP[meta.category] ?? meta.category,
      actorGroup: 'human',
      actorLabel: 'Sims 4 auRig',
      defaultItemId: 'sims-native',
      usage: meta.usage,
      supportsTimeline: true,
    });
  }

  for (const item of DOMESTIC_EXTRA_CLIPS) {
    pushEntry({
      id: item.clip,
      clipId: item.clip,
      annotationId: `anim:${item.clip}`,
      label: item.label,
      category: item.category,
      categoryLabel: CATEGORY_LABEL_MAP[item.category] ?? item.category,
      actorGroup: 'human',
      actorLabel: 'Sims 4 auRig',
      defaultItemId: 'sims-native',
      usage: item.usage,
      supportsTimeline: true,
    });
  }

  // 3. Dog (Ushiro) Sims 4 alRig animations
  for (const [action, clip] of Object.entries(SIMS4_DOG_LIFE_CLIPS)) {
    const preset = SIMS4_DOG_ESSENTIAL_PRESETS.find(p => p.value === clip);
    const label = preset?.label ?? DOG_ACTION_LABELS[action] ?? action;
    pushEntry({
      id: clip,
      clipId: clip,
      aliases: [action],
      annotationId: `anim:${clip}`,
      label: `Ushiro · ${label}`,
      category: 'dog',
      categoryLabel: CATEGORY_LABEL_MAP.dog,
      actorGroup: 'dog',
      actorLabel: 'Ushiro (alRig)',
      defaultItemId: 'ushiro',
      usage: `Jardin · Vie autonome d’Ushiro (${action})`,
      supportsTimeline: false,
    });
  }

  // 4. Robots & Drones
  for (const source of ROBOT_ANIMATION_SOURCES) {
    const def = getActionDef(source.actionKey);
    for (const opt of def?.options ?? []) {
      const id = `${source.itemId}:${opt.value}`;
      pushEntry({
        id,
        clipId: opt.value,
        aliases: [opt.value],
        annotationId: `anim:${id}`,
        label: `${source.actorLabel} · ${opt.label}`,
        category: 'robots',
        categoryLabel: CATEGORY_LABEL_MAP.robots,
        actorGroup: 'robot',
        actorLabel: source.actorLabel,
        defaultItemId: source.itemId,
        actionKey: source.actionKey,
        usage: source.usage,
        supportsTimeline: false,
      });
    }
  }

  for (const drone of [
    { itemId: 'black-hornet-drone', actorLabel: 'Black Hornet', usage: 'Nano-drone · Patrouille studio & jardin' },
    { itemId: 'ring-drone-cam', actorLabel: 'Ring Drone Cam', usage: 'Drone caméra · Patrouille studio & jardin' },
  ]) {
    for (const opt of DRONE_ANIMATION_OPTIONS) {
      const id = `${drone.itemId}:${opt.value}`;
      pushEntry({
        id,
        clipId: opt.value,
        aliases: [opt.value],
        annotationId: `anim:${id}`,
        label: `${drone.actorLabel} · ${opt.label}`,
        category: 'robots',
        categoryLabel: CATEGORY_LABEL_MAP.robots,
        actorGroup: 'robot',
        actorLabel: drone.actorLabel,
        defaultItemId: drone.itemId,
        usage: drone.usage,
        supportsTimeline: false,
      });
    }
  }

  return entries;
}

export const APP_ANIMATIONS_CATALOG: AppAnimationEntry[] = buildCatalog();

export interface AppAnimationFilters {
  search: string;
  actorGroup: '' | AnimationActorGroup;
  category: string;
  status: '' | AnnotationStatus | 'unannotated';
  sort: 'catalog' | 'name' | 'id';
}

export const EMPTY_APP_ANIMATION_FILTERS: AppAnimationFilters = {
  search: '',
  actorGroup: '',
  category: '',
  status: '',
  sort: 'catalog',
};

export function findAppAnimation(idOrAlias?: string): AppAnimationEntry | undefined {
  if (!idOrAlias) return undefined;
  const clean = idOrAlias.trim().toLowerCase();
  return APP_ANIMATIONS_CATALOG.find(
    a => a.id.toLowerCase() === clean
      || a.clipId.toLowerCase() === clean
      || a.aliases?.some(alias => alias.toLowerCase() === clean)
  );
}

export function filterAppAnimations(
  catalog: AppAnimationEntry[],
  filters: AppAnimationFilters,
  annotations: Record<string, ItemAnnotation>
): AppAnimationEntry[] {
  const tokens = normalizeAnimSearch(filters.search).trim().split(/\s+/).filter(Boolean);
  const result = catalog.filter(a => {
    if (filters.actorGroup && a.actorGroup !== filters.actorGroup) return false;
    if (filters.category && a.category !== filters.category) return false;
    const annotation = annotations[a.annotationId];
    if (filters.status === 'unannotated' ? Boolean(annotation) : filters.status && annotation?.status !== filters.status) return false;
    if (tokens.length > 0) {
      const annotHay = annotation ? normalizeAnimSearch([annotation.notes, ...annotation.tags].join(' ')) : '';
      const combined = annotHay ? `${a.searchIndex} ${annotHay}` : a.searchIndex;
      if (!tokens.every(token => combined.includes(token))) return false;
    }
    return true;
  });

  if (filters.sort === 'name') {
    result.sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  } else if (filters.sort === 'id') {
    result.sort((a, b) => a.clipId.localeCompare(b.clipId, 'en'));
  }
  return result;
}

export function adjacentAppAnimation(
  results: AppAnimationEntry[],
  currentId: string | undefined,
  direction: 1 | -1
): AppAnimationEntry | undefined {
  if (!results.length) return undefined;
  const index = results.findIndex(a => a.id === currentId);
  return results[index < 0 ? (direction === 1 ? 0 : results.length - 1) : (index + direction + results.length) % results.length];
}
