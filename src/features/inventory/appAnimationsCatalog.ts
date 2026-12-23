import { MILEY_HUG_DEFINITIONS } from '@features/scene/animations/mileyHugManifest';
import { getDuoAnimationForClip, type DuoAnimationDef } from '@features/scene/animations/duoAnimations';
import { MOYO_YOGA_DEFINITIONS } from '@features/scene/animations/moyoYogaManifest';
import { SIMS4_ANIMATION_DEFINITIONS } from '@features/scene/animations/sims4Manifest';
import {
  SIMS4_CLEAN_SINK_LOOPS,
  SIMS4_CLEAN_SINK_START,
  SIMS4_CLEAN_SINK_STOP,
  SIMS4_HOUSEHOLD,
  SIMS4_TEETH_LOOPS,
  SIMS4_TEETH_START,
  SIMS4_TEETH_STOP,
  SIMS4_TOILET_TRANSITIONS,
} from '@features/sims4-comparison/sims4HouseholdAnimations';
import { LOUNGE_DRINK_SEQUENCES } from '@features/sims4-comparison/sims4LoungeDrinks';
import domesticClips from '@features/sims4-comparison/sims4DomesticClips.json';
import { SIMS_SEATED_DRINKS } from '@features/scene/character/simsSeatedDrinks';
import { CHAIR_CLIPS } from '@features/scene/character/simsLife';
import { INTERACTION_CLIPS } from '@features/scene/character/simsInteractions';
import { SIMS_WALK_STYLE_LABELS } from '@features/scene/character/walkCadence';
import { SEATED_HUG_PAIRS, STANDING_HUG_PAIRS } from '@features/sims4-comparison/sims4Hug';
import { SIMS_EXERCISE_CLIP } from '@features/scene/character/simsCare';
import { SIMS_CHAT_CLIP_LABELS, SIMS_SEATED_IDLE_LABELS, SIMS_SEATED_PHONE_LABELS } from '@features/scene/character/simsSeatedAnimations';
import type { AnnotationStatus, ItemAnnotation } from './useItemAnnotations';

export interface AppAnimationEntry {
  /** Identifiant de l’entrée du catalogue. */
  id: string;
  clipId: string;
  duo?: DuoAnimationDef;
  aliases?: string[];
  annotationId: string;
  label: string;
  category: string;
  categoryLabel: string;
  usage: string;
  duration?: number;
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
  [SIMS4_CLEAN_SINK_START]: { label: 'Nettoyer évier / lavabo — Début', category: 'kitchen', usage: 'Simsa / Foyer · Évier & Lavabo' },
  [SIMS4_CLEAN_SINK_LOOPS[0]]: { label: 'Nettoyer évier / lavabo — Frottement 1', category: 'kitchen', usage: 'Simsa / Foyer · Évier & Lavabo' },
  [SIMS4_CLEAN_SINK_LOOPS[1]]: { label: 'Nettoyer évier / lavabo — Frottement 2', category: 'kitchen', usage: 'Simsa / Foyer · Évier & Lavabo' },
  [SIMS4_CLEAN_SINK_STOP]: { label: 'Nettoyer évier / lavabo — Fin', category: 'kitchen', usage: 'Simsa / Foyer · Évier & Lavabo' },

  // Salle de bain & Hygiène
  [SIMS4_HOUSEHOLD.bath[0]]: { label: 'Bain — Entrer dans la baignoire', category: 'bathroom', usage: 'Simsa / Foyer · Baignoire jardin' },
  [SIMS4_HOUSEHOLD.bath[1]]: { label: 'Bain — Se détendre dans l’eau', category: 'bathroom', usage: 'Simsa / Foyer · Baignoire jardin' },
  [SIMS4_HOUSEHOLD.bath[2]]: { label: 'Bain — Laver le bras gauche', category: 'bathroom', usage: 'Simsa / Foyer · Baignoire jardin' },
  [SIMS4_HOUSEHOLD.bath[3]]: { label: 'Bain — Laver le bras droit', category: 'bathroom', usage: 'Simsa / Foyer · Baignoire jardin' },
  [SIMS4_HOUSEHOLD.bath[4]]: { label: 'Bain — Sortir de la baignoire', category: 'bathroom', usage: 'Simsa / Foyer · Baignoire jardin' },
  'a2o_shower_takeShower_washBody_x': { label: 'Douche — Laver le corps', category: 'bathroom', usage: 'Simsa / Foyer · Douche SDB' },
  'a2o_shower_takeShower_washHair_x': { label: 'Douche — Laver les cheveux', category: 'bathroom', usage: 'Simsa / Foyer · Douche SDB' },
  [SIMS4_TEETH_START]: { label: 'Brosser les dents — Début', category: 'bathroom', usage: 'Simsa / Foyer · Vasque SDB' },
  [SIMS4_TEETH_LOOPS[0]]: { label: 'Brosser les dents — Boucle (douce)', category: 'bathroom', usage: 'Simsa / Foyer · Vasque SDB' },
  [SIMS4_TEETH_LOOPS[1]]: { label: 'Brosser les dents — Boucle (vigoureuse)', category: 'bathroom', usage: 'Simsa / Foyer · Vasque SDB' },
  [SIMS4_TEETH_STOP]: { label: 'Brosser les dents — Fin', category: 'bathroom', usage: 'Simsa / Foyer · Vasque SDB' },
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

for (const [clip, label] of Object.entries({ ...SIMS_SEATED_IDLE_LABELS, ...SIMS_SEATED_PHONE_LABELS })) {
  HOUSEHOLD_CLIP_META[clip] = { label, category: 'seating_sleep', usage: 'Simsa / Foyer · Attente assise' };
}
for (const [clip, label] of Object.values(SIMS_CHAT_CLIP_LABELS).flatMap(group => Object.entries(group))) {
  HOUSEHOLD_CLIP_META[clip] = { label, category: 'social', usage: 'Simsa / Foyer · Conversations assises' };
}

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

for (const clip of SIMS4_HOUSEHOLD.computer) {
  const short = clip.replace(/^a2o_computerStand_/, '').replace(/_x$/, '').replace(/_/g, ' ');
  HOUSEHOLD_CLIP_META[clip] = {
    label: `Ordinateur debout — ${short}`,
    category: 'computer',
    usage: 'Bureau Bollsidan 2 · Ordinateur debout',
  };
}

const DOMESTIC_EXTRA_CLIPS: Array<{ clip: string; label: string; category: string; usage: string }> = [
  ...Object.entries(domesticClips.cup).map(([clip, label]) => ({
    clip, label: `Tasse — ${label}`, category: 'kitchen', usage: 'Simsa / Foyer · Pause boisson cuisine',
  })),
  { clip: domesticClips.sleep.enter, label: 'Lit — Se coucher', category: 'seating_sleep', usage: 'Simsa / Foyer · Sommeil' },
  ...Object.entries(domesticClips.sleep.idle).map(([clip, label]) => ({
    clip, label: `Lit — ${label}`, category: 'seating_sleep', usage: 'Simsa / Foyer · Sommeil',
  })),
  ...SIMS_SEATED_DRINKS.flatMap(({ name, clips }) => ['Sortir', 'Boire une gorgée', 'Ranger'].map((phase, index) => ({
    clip: clips[index], label: `${name} — ${phase}`, category: 'seating_sleep', usage: 'Simsa / Foyer · Attente assise',
  }))),
  { clip: domesticClips.sleep.exit, label: 'Lit — Se lever', category: 'seating_sleep', usage: 'Simsa / Foyer · Lit double' },
  ...Object.entries(SIMS_WALK_STYLE_LABELS).map(([clip, label]) => ({
    clip, label, category: 'base', usage: 'Simsa / Foyer · Marche',
  })),
  ...[SEATED_HUG_PAIRS, STANDING_HUG_PAIRS].flatMap((pool, index) => pool.flatMap((pair, number) =>
    pair.map((clip, role) => ({ clip,
      label: `Câlin ${index === 0 ? 'assis' : 'debout'} ${number + 1} — Rôle ${role === 0 ? 'X' : 'Y'}`,
      category: 'social', usage: 'Simsa / Foyer · Câlin duo',
    })),
  )),
];

export const APP_ANIMATION_CATEGORIES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'base', label: 'Base & Locomotion' },
  { id: 'kitchen', label: 'Cuisine & Repas' },
  { id: 'bathroom', label: 'Salle de bain & Hygiène' },
  { id: 'lounge', label: 'Salon & Jardin' },
  { id: 'seating_sleep', label: 'Assises & Sommeil' },
  { id: 'computer', label: 'Bureau & Ordinateur' },
  { id: 'social', label: 'Social & Duo' },
  { id: 'exercise', label: 'Exercice & Danse' },
  { id: 'yoga', label: 'Yoga (MOYO Mocap)' },
];

const CATEGORY_LABEL_MAP = Object.fromEntries(APP_ANIMATION_CATEGORIES.map(c => [c.id, c.label]));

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
        entry.usage,
      ]),
    });
  };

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
      usage: 'Foyer Sims 4 · Locomotion, attente, danse & salut',
      duration: def.duration,
    });
  }

  for (const def of MOYO_YOGA_DEFINITIONS) {
    pushEntry({
      id: def.id,
      clipId: def.id,
      aliases: def.aliases,
      annotationId: `anim:${def.id}`,
      label: (def.label ?? def.id).replace(/^Yoga · /, ''),
      category: 'yoga',
      categoryLabel: CATEGORY_LABEL_MAP.yoga,
      usage: 'MOYO Mocap · Séance yoga',
      duration: def.duration,
    });
  }

  for (const def of MILEY_HUG_DEFINITIONS) {
    const duo = getDuoAnimationForClip(def.id);
    if (duo && duo.animB === def.id) continue;
    const category = def.category === 'dances' || def.category === 'sports_fitness' ? 'exercise' : 'social';
    const label = duo?.label ?? (def.label ?? def.id)
      .replace(/^\[MILEY\]\s*/i, '')
      .replace(/\s*\(\d+f\s*\/[^)]+\)$/, '');
    pushEntry({
      id: def.id,
      clipId: def.id,
      duo,
      aliases: duo ? [duo.id, duo.animB, ...(def.aliases ?? [])] : def.aliases,
      annotationId: `anim:${def.id}`,
      label,
      category,
      categoryLabel: CATEGORY_LABEL_MAP[category],
      usage: duo ? 'Miley & Mixamo · Duo' : category === 'exercise' ? 'Miley Mocap · Danse & cardio' : 'Miley & Mixamo · Câlin & baiser',
      duration: duo?.duration ?? def.duration,
    });
  }

  for (const [clip, meta] of Object.entries(HOUSEHOLD_CLIP_META)) {
    pushEntry({
      id: clip,
      clipId: clip,
      annotationId: `anim:${clip}`,
      label: meta.label,
      category: meta.category,
      categoryLabel: CATEGORY_LABEL_MAP[meta.category] ?? meta.category,
      usage: meta.usage,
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
      usage: item.usage,
    });
  }

  for (const clip of INTERACTION_CLIPS) {
    const category = clip.startsWith('a2o_loungeChair_') ? 'lounge' : 'base';
    const label = clip.replace(/^(?:a2o|a2a|a)_/, '').replace(/_x$/, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
    pushEntry({ id: clip, clipId: clip, annotationId: `anim:${clip}`, label,
      category, categoryLabel: CATEGORY_LABEL_MAP[category], usage: 'Simsa / Foyer' });
  }

  return entries;
}

export const APP_ANIMATIONS_CATALOG: AppAnimationEntry[] = buildCatalog();

export interface AppAnimationFilters {
  search: string;
  category: string;
  status: '' | AnnotationStatus | 'unannotated';
  sort: 'catalog' | 'name' | 'id';
}

export const EMPTY_APP_ANIMATION_FILTERS: AppAnimationFilters = {
  search: '',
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
