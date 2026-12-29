import { ACCAD_SSM_AURIG_DEFINITIONS } from '@features/scene/animations/accadSsmAurigManifest';
import { ALONEIMATION_AURIG_DEFINITIONS } from '@features/scene/animations/aloneimationAurigManifest';
import type { AnimationCategory, AnimationDefinition } from '@features/scene/animations/animationRegistry';
import { CMU_AURIG_DEFINITIONS } from '@features/scene/animations/cmuAurigManifest';
import { DANCEDB_AURIG_DEFINITIONS } from '@features/scene/animations/dancedbAurigManifest';
import { FAB_AURIG_DEFINITIONS } from '@features/scene/animations/fabAurigManifest';
import { MILEY_HUG_DEFINITIONS } from '@features/scene/animations/mileyHugManifest';
import { getMultiActorAnimationForClip, type MultiActorAnimation } from '@features/scene/animations/multiActorAnimations';
import { MIXAMO_ALL_AURIG_DEFINITIONS } from '@features/scene/animations/mixamoAllAurigManifest';
import { MOYO_YOGA_DEFINITIONS } from '@features/scene/animations/moyoYogaManifest';
import { OTHERS_AURIG_DEFINITIONS } from '@features/scene/animations/othersAurigManifest';
import { SIMS4_ANIMATION_DEFINITIONS } from '@features/scene/animations/sims4Manifest';
import {
  SIMS4_BATH_POOL,
  SIMS4_BATH_START,
  SIMS4_BATH_STOP,
  SIMS4_CLEAN_BATHTUB,
  SIMS4_CLEAN_SHOWER,
  SIMS4_CLEAN_SINK_LOOPS,
  SIMS4_CLEAN_SINK_START,
  SIMS4_CLEAN_SINK_STOP,
  SIMS4_HOUSEHOLD,
  SIMS4_SHAVE_ROUTINES,
  SIMS4_SHAVE_VARIANTS,
  SIMS4_SHOWER_POOL,
  SIMS4_SHOWER_START,
  SIMS4_SHOWER_STOP,
  SIMS4_TEETH_LOOPS,
  SIMS4_TEETH_START,
  SIMS4_TEETH_STOP,
  SIMS4_TOILET_TRANSITIONS,
} from '@features/sims4-comparison/sims4HouseholdAnimations';
import { LOUNGE_DRINK_SEQUENCES } from '@features/sims4-comparison/sims4LoungeDrinks';
import domesticClips from '@features/sims4-comparison/sims4DomesticClips.json';
import { SIMS_SEATED_DRINKS } from '@features/scene/sims4/postures/seatedDrinks';
import { CHAIR_CLIPS } from '@features/scene/sims4/autonomy/life';
import { INTERACTION_CLIPS } from '@features/scene/sims4/interactions/registry';
import { SIMS_WALK_STYLE_LABELS } from '@features/scene/character/walkCadence';
import { SEATED_HUG_PAIRS, STANDING_HUG_PAIRS } from '@features/sims4-comparison/sims4Hug';
import type { Sims4MultiActorScene } from '@features/sims4-comparison/sims4MultiActors';
import { sims4CatalogClipKey } from '@features/sims4-comparison/sims4Types';
import { SIMS_EXERCISE_CLIP } from '@features/scene/sims4/interactions/care';
import { SIMS_CHAT_CLIP_LABELS, SIMS_SEATED_IDLE_LABELS, SIMS_SEATED_PHONE_LABELS } from '@features/scene/sims4/postures/seatedAnimations';
import type { AnnotationStatus, ItemAnnotation } from './useItemAnnotations';

export interface AppAnimationEntry {
  /** Identifiant de l’entrée du catalogue. */
  id: string;
  clipId: string;
  multiActor?: MultiActorAnimation;
  scene?: Sims4MultiActorScene;
  eaCatalog?: boolean;
  aliases?: string[];
  annotationId: string;
  label: string;
  category: string;
  categoryLabel: string;
  source: string;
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
  [SIMS4_HOUSEHOLD.cookMeal[0]]: { label: 'Cuisiner au four', category: 'kitchen', usage: 'Dinatih / Foyer · Four Ninja' },
  [SIMS4_HOUSEHOLD.prepare[0]]: { label: 'Préparer / couper sur plan de travail', category: 'kitchen', usage: 'Dinatih / Foyer · Plan de travail' },
  [SIMS4_HOUSEHOLD.eat[0]]: { label: 'Manger assis', category: 'kitchen', usage: 'Dinatih / Foyer · Repas sur place assise' },
  [SIMS4_HOUSEHOLD.oven[0]]: { label: 'Nettoyer / inspecter le four', category: 'kitchen', usage: 'Dinatih / Foyer · Four Ninja' },
  [SIMS4_HOUSEHOLD.ovenOpen[0]]: { label: 'Ouvrir le four', category: 'kitchen', usage: 'Dinatih / Foyer · Four Ninja' },
  [SIMS4_HOUSEHOLD.ovenClose[0]]: { label: 'Fermer le four', category: 'kitchen', usage: 'Dinatih / Foyer · Four Ninja' },
  [SIMS4_HOUSEHOLD.fridge[0]]: { label: 'Ouvrir et prendre au frigo', category: 'kitchen', usage: 'Dinatih / Foyer · Réfrigérateur' },
  [SIMS4_HOUSEHOLD.fridgeClose[0]]: { label: 'Fermer le frigo', category: 'kitchen', usage: 'Dinatih / Foyer · Réfrigérateur' },
  [SIMS4_HOUSEHOLD.freezer[0]]: { label: 'Devant le congélateur', category: 'kitchen', usage: 'Dinatih / Foyer · Congélateur' },
  [SIMS4_HOUSEHOLD.freezerOpen[0]]: { label: 'Ouvrir le congélateur', category: 'kitchen', usage: 'Dinatih / Foyer · Congélateur' },
  [SIMS4_HOUSEHOLD.freezerClose[0]]: { label: 'Fermer le congélateur', category: 'kitchen', usage: 'Dinatih / Foyer · Congélateur' },
  [SIMS4_HOUSEHOLD.dishes[0]]: { label: 'Vaisselle — Début', category: 'kitchen', usage: 'Dinatih / Foyer · Évier cuisine' },
  [SIMS4_HOUSEHOLD.dishes[1]]: { label: 'Vaisselle — Boucle', category: 'kitchen', usage: 'Dinatih / Foyer · Évier cuisine' },
  [SIMS4_HOUSEHOLD.dishes[2]]: { label: 'Vaisselle — Fin', category: 'kitchen', usage: 'Dinatih / Foyer · Évier cuisine' },
  [SIMS4_HOUSEHOLD.cleanCounter[0]]: { label: 'Nettoyer plan de travail — Début', category: 'kitchen', usage: 'Dinatih / Foyer · Plan de travail' },
  [SIMS4_HOUSEHOLD.cleanCounter[1]]: { label: 'Nettoyer plan de travail — Frottement', category: 'kitchen', usage: 'Dinatih / Foyer · Plan de travail' },
  [SIMS4_HOUSEHOLD.cleanCounter[2]]: { label: 'Nettoyer plan de travail — Fin', category: 'kitchen', usage: 'Dinatih / Foyer · Plan de travail' },
  [SIMS4_CLEAN_SINK_START]: { label: 'Nettoyer évier / lavabo — Début', category: 'kitchen', usage: 'Dinatih / Foyer · Évier & Lavabo' },
  [SIMS4_CLEAN_SINK_LOOPS[0]]: { label: 'Nettoyer évier / lavabo — Frottement 1', category: 'kitchen', usage: 'Dinatih / Foyer · Évier & Lavabo' },
  [SIMS4_CLEAN_SINK_LOOPS[1]]: { label: 'Nettoyer évier / lavabo — Frottement 2', category: 'kitchen', usage: 'Dinatih / Foyer · Évier & Lavabo' },
  [SIMS4_CLEAN_SINK_STOP]: { label: 'Nettoyer évier / lavabo — Fin', category: 'kitchen', usage: 'Dinatih / Foyer · Évier & Lavabo' },

  // Salle de bain & Hygiène
  [SIMS4_BATH_START]: { label: 'Bain — Entrer dans la baignoire', category: 'bathroom', usage: 'Dinatih / Foyer · Baignoire jardin' },
  [SIMS4_BATH_STOP]: { label: 'Bain — Sortir de la baignoire', category: 'bathroom', usage: 'Dinatih / Foyer · Baignoire jardin' },
  [SIMS4_SHOWER_START]: { label: 'Douche — Entrer sous la douche', category: 'bathroom', usage: 'Dinatih / Foyer · Douche SDB' },
  [SIMS4_SHOWER_STOP]: { label: 'Douche — Sortir de la douche', category: 'bathroom', usage: 'Dinatih / Foyer · Douche SDB' },
  [SIMS4_TEETH_START]: { label: 'Brosser les dents — Début', category: 'bathroom', usage: 'Dinatih / Foyer · Vasque SDB' },
  [SIMS4_TEETH_LOOPS[0]]: { label: 'Brosser les dents — Boucle (douce)', category: 'bathroom', usage: 'Dinatih / Foyer · Vasque SDB' },
  [SIMS4_TEETH_LOOPS[1]]: { label: 'Brosser les dents — Boucle (vigoureuse)', category: 'bathroom', usage: 'Dinatih / Foyer · Vasque SDB' },
  [SIMS4_TEETH_STOP]: { label: 'Brosser les dents — Fin', category: 'bathroom', usage: 'Dinatih / Foyer · Vasque SDB' },
  [SIMS4_HOUSEHOLD.hands[0]]: { label: 'Laver les mains — Début', category: 'bathroom', usage: 'Dinatih / Foyer · Vasque SDB' },
  [SIMS4_HOUSEHOLD.hands[1]]: { label: 'Laver les mains — Boucle', category: 'bathroom', usage: 'Dinatih / Foyer · Vasque SDB' },
  [SIMS4_HOUSEHOLD.hands[2]]: { label: 'Laver les mains — Fin', category: 'bathroom', usage: 'Dinatih / Foyer · Vasque SDB' },
  [SIMS4_HOUSEHOLD.mirror[0]]: { label: 'Se coiffer devant le miroir', category: 'bathroom', usage: 'Dinatih / Foyer · Miroir SDB' },
  [SIMS4_HOUSEHOLD.cologne[0]]: { label: 'Se mettre du parfum', category: 'bathroom', usage: 'Dinatih / Foyer · Routine du matin' },
  [SIMS4_TOILET_TRANSITIONS[0]]: { label: 'Toilettes — S’asseoir', category: 'bathroom', usage: 'Dinatih / Foyer · Toilettes' },
  [SIMS4_HOUSEHOLD.toilet[0]]: { label: 'Toilettes — Posture assise', category: 'bathroom', usage: 'Dinatih / Foyer · Toilettes' },
  'a2o_talkingToilet_massage_loop1_seated_x': { label: 'Toilettes — Massage assis (boucle 1)', category: 'bathroom', usage: 'Dinatih / Foyer · Toilettes' },
  'a2o_talkingToilet_massage_loop2_seated_x': { label: 'Toilettes — Massage assis (boucle 2)', category: 'bathroom', usage: 'Dinatih / Foyer · Toilettes' },
  [SIMS4_TOILET_TRANSITIONS[1]]: { label: 'Toilettes — Se relever', category: 'bathroom', usage: 'Dinatih / Foyer · Toilettes' },
  [SIMS4_HOUSEHOLD.flush[0]]: { label: 'Toilettes — Tirer la chasse', category: 'bathroom', usage: 'Dinatih / Foyer · Toilettes' },
  [SIMS4_HOUSEHOLD.cleanToilet[0]]: { label: 'Nettoyer toilettes — Début', category: 'bathroom', usage: 'Dinatih / Foyer · Toilettes' },
  [SIMS4_HOUSEHOLD.cleanToilet[1]]: { label: 'Nettoyer toilettes — Frottement', category: 'bathroom', usage: 'Dinatih / Foyer · Toilettes' },
  [SIMS4_HOUSEHOLD.cleanToilet[2]]: { label: 'Nettoyer toilettes — Fin', category: 'bathroom', usage: 'Dinatih / Foyer · Toilettes' },
  [SIMS4_CLEAN_BATHTUB[0]]: { label: 'Nettoyer baignoire — Début', category: 'bathroom', usage: 'Dinatih / Foyer · Baignoire jardin' },
  [SIMS4_CLEAN_BATHTUB[1]]: { label: 'Nettoyer baignoire — Gauche', category: 'bathroom', usage: 'Dinatih / Foyer · Baignoire jardin' },
  [SIMS4_CLEAN_BATHTUB[2]]: { label: 'Nettoyer baignoire — Centre', category: 'bathroom', usage: 'Dinatih / Foyer · Baignoire jardin' },
  [SIMS4_CLEAN_BATHTUB[3]]: { label: 'Nettoyer baignoire — Droite', category: 'bathroom', usage: 'Dinatih / Foyer · Baignoire jardin' },
  [SIMS4_CLEAN_BATHTUB[4]]: { label: 'Nettoyer baignoire — Fin', category: 'bathroom', usage: 'Dinatih / Foyer · Baignoire jardin' },
  [SIMS4_CLEAN_SHOWER[0]]: { label: 'Nettoyer douche — Début', category: 'bathroom', usage: 'Dinatih / Foyer · Douche SDB' },
  [SIMS4_CLEAN_SHOWER[1]]: { label: 'Nettoyer douche — Vaporiser', category: 'bathroom', usage: 'Dinatih / Foyer · Douche SDB' },
  [SIMS4_CLEAN_SHOWER[2]]: { label: 'Nettoyer douche — Frotter', category: 'bathroom', usage: 'Dinatih / Foyer · Douche SDB' },
  [SIMS4_CLEAN_SHOWER[3]]: { label: 'Nettoyer douche — Vaporiser (tache)', category: 'bathroom', usage: 'Dinatih / Foyer · Douche SDB' },
  [SIMS4_CLEAN_SHOWER[4]]: { label: 'Nettoyer douche — Inspecter', category: 'bathroom', usage: 'Dinatih / Foyer · Douche SDB' },
  [SIMS4_CLEAN_SHOWER[5]]: { label: 'Nettoyer douche — Fin', category: 'bathroom', usage: 'Dinatih / Foyer · Douche SDB' },

  // Salon & Jardin
  'a2o_loungeChair_transStand2Relax_x': { label: 'Canapé jardin — S’allonger', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.lounge[0]]: { label: 'Canapé jardin — Posture allongée', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.relax[0]]: { label: 'Canapé jardin — Détente', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  'a2o_loungeChair_transRelax2Stand_x': { label: 'Canapé jardin — Se relever', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.nap[0]]: { label: 'Sieste canapé — Début', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.nap[1]]: { label: 'Sieste canapé — Boucle', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.nap[2]]: { label: 'Sieste canapé — Fin', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbathe[0]]: { label: 'Bronzer — Début', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbathe[1]]: { label: 'Bronzer — Boucle 1', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbathe[2]]: { label: 'Bronzer — Boucle 2', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbathe[3]]: { label: 'Bronzer — Fin', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbatheLegUp[0]]: { label: 'Bronzer jambe levée — Début', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbatheLegUp[1]]: { label: 'Bronzer jambe levée — Boucle 1', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbatheLegUp[2]]: { label: 'Bronzer jambe levée — Boucle 2', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },
  [SIMS4_HOUSEHOLD.sunbatheLegUp[3]]: { label: 'Bronzer jambe levée — Fin', category: 'lounge', usage: 'Dinatih / Foyer · Canapé jardin' },

  // Assises & Sommeil
  [CHAIR_CLIPS[0]]: { label: 'Chaise — S’asseoir', category: 'seating_sleep', usage: 'Dinatih / Foyer · Chaise & Tables' },
  [CHAIR_CLIPS[1]]: { label: 'Chaise — Posture assise', category: 'seating_sleep', usage: 'Dinatih / Foyer · Chaise, bureau & tables' },
  [CHAIR_CLIPS[2]]: { label: 'Chaise — Se relever', category: 'seating_sleep', usage: 'Dinatih / Foyer · Chaise & Tables' },

  // Social & Exercice
  [SIMS4_HOUSEHOLD.tableTalk[0]]: { label: 'Discuter à table (assis)', category: 'social', usage: 'Dinatih / Foyer · Repas & Visites' },
  [SIMS4_HOUSEHOLD.tableListen[0]]: { label: 'Écouter à table (assis)', category: 'social', usage: 'Dinatih / Foyer · Repas & Visites' },
  [SIMS4_HOUSEHOLD.visitDrink[0]]: { label: 'Boire un verre à table (visite)', category: 'social', usage: 'Dinatih / Foyer · Visites & Apéritif' },
  [SIMS_EXERCISE_CLIP.dance]: { label: 'Danse — Bust a Move', category: 'exercise', usage: 'Dinatih / Foyer · Danse solo / multiActor' },
};

for (const [clip, label] of Object.entries({ ...SIMS_SEATED_IDLE_LABELS, ...SIMS_SEATED_PHONE_LABELS })) {
  HOUSEHOLD_CLIP_META[clip] = { label, category: 'seating_sleep', usage: 'Dinatih / Foyer · Attente assise' };
}
for (const [clip, label] of Object.values(SIMS_CHAT_CLIP_LABELS).flatMap(group => Object.entries(group))) {
  HOUSEHOLD_CLIP_META[clip] = { label, category: 'social', usage: 'Dinatih / Foyer · Conversations assises' };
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
      usage: 'Dinatih / Foyer · Canapé jardin',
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

const BATH_POOL_LABELS: Record<(typeof SIMS4_BATH_POOL)[number], string> = {
  a2o_bathtub_react_cold_shake_x: 'Frissonner de froid',
  a2o_bathtub_react_coldFreeze_x: 'Glacé par l’eau froide',
  a2o_bathtub_soakBath_fallSleep_x: 'S’endormir dans le bain',
  a2o_bathtub_soakBath_idle_breath_x: 'Détente — respiration',
  a2o_bathtub_soakBath_idle_deepBreath_x: 'Détente — grande inspiration',
  a2o_bathtub_soakBath_idle_neckRoll_x: 'Détente — rotation de nuque',
  a2o_bathtub_soakBath_idle_shoulderRoll_x: 'Détente — rotation d’épaules',
  a2o_bathtub_soakBath_playingWith01_x: 'Jouer avec la mousse 1',
  a2o_bathtub_soakBath_playingWith02_x: 'Jouer avec la mousse 2',
  a2o_bathtub_soakBath_playingWith03_x: 'Jouer avec la mousse 3',
  a2o_bathtub_takeBath_bigSplash_playful_x: 'Grosse éclaboussure (enjoué)',
  a2o_bathtub_takeBath_blowBubbles_bored_x: 'Souffler des bulles (ennuyé)',
  a2o_bathtub_takeBath_dumpWater_bored_x: 'Verser de l’eau (ennuyé)',
  a2o_bathtub_takeBath_hide_embarassed_x: 'Se cacher (gêné)',
  a2o_bathtub_takebath_posture_x: 'Posture assise dans le bain',
  a2o_bathTub_takeBath_relaxNeckRub_stressed_x: 'Se masser la nuque (stressé)',
  a2o_bathTub_takeBath_relaxShoulderRoll_stressed_x: 'Détendre les épaules (stressé)',
  a2o_bathtub_takeBath_soak_x: 'Se détendre dans l’eau',
  a2o_bathtub_takeBath_soakBreath_x: 'Se détendre — respiration',
  a2o_bathtub_takeBath_splash_playful_x: 'Éclabousser (enjoué)',
  a2o_bathtub_takeBath_washLeftArm_x: 'Laver le bras gauche',
  a2o_bathtub_takeBath_washLegs_x: 'Laver les jambes',
  a2o_bathtub_takeBath_washRightArm_x: 'Laver le bras droit',
};

for (const clip of SIMS4_BATH_POOL) {
  HOUSEHOLD_CLIP_META[clip] = {
    label: `Bain — ${BATH_POOL_LABELS[clip]}`,
    category: 'bathroom',
    usage: 'Dinatih / Foyer · Baignoire jardin',
  };
}

const SHOWER_POOL_LABELS: Record<(typeof SIMS4_SHOWER_POOL)[number], string> = {
  a2o_shower_takeShower_washBody_x: 'Laver le corps',
  a2o_shower_takeShower_washFace_x: 'Laver le visage',
  a2o_shower_takeShower_washHair_x: 'Laver les cheveux',
  a2o_shower_takeShower_washBody_sing_x: 'Laver le corps (chanter)',
  a2o_shower_takeShower_washFace_sing_x: 'Laver le visage (chanter)',
  a2o_shower_takeShower_washHair_sing_x: 'Laver les cheveux (chanter)',
  a2o_shower_takeShower_washBody_whistle_x: 'Laver le corps (siffler)',
  a2o_shower_takeShower_washFace_whistle_x: 'Laver le visage (siffler)',
  a2o_shower_takeShower_washHair_whistle_x: 'Laver les cheveux (siffler)',
  a2o_shower_react_cold_shake_x: 'Frissonner de froid',
  a2o_shower_react_coldFreeze_x: 'Glacé par l’eau froide',
  a2o_shower_react_coldFreeze_blowInHands_x: 'Souffler dans ses mains (froid)',
};

for (const clip of SIMS4_SHOWER_POOL) {
  HOUSEHOLD_CLIP_META[clip] = {
    label: `Douche — ${SHOWER_POOL_LABELS[clip]}`,
    category: 'bathroom',
    usage: 'Dinatih / Foyer · Douche SDB',
  };
}

const SHAVE_ROUTINE_LABELS: Record<keyof typeof SIMS4_SHAVE_ROUTINES, { area: string; usage: string }> = {
  arm: { area: 'Bras (douche)', usage: 'Dinatih / Foyer · Douche SDB (rasage)' },
  back: { area: 'Dos (douche)', usage: 'Dinatih / Foyer · Douche SDB (rasage)' },
  chest: { area: 'Torse (douche)', usage: 'Dinatih / Foyer · Douche SDB (rasage)' },
  chestF: { area: 'Torse / poitrine (douche, F)', usage: 'Dinatih / Foyer · Douche SDB (rasage)' },
  faceMirror: { area: 'Visage (miroir)', usage: 'Dinatih / Foyer · Miroir / Vasque SDB' },
  faceShower: { area: 'Visage (douche)', usage: 'Dinatih / Foyer · Douche SDB (rasage)' },
  leg: { area: 'Jambes (douche)', usage: 'Dinatih / Foyer · Douche SDB (rasage)' },
};

const SHAVE_PHASE_LABELS: Record<string, string> = {
  start: 'Début',
  loop: 'Boucle',
  loop1: 'Boucle 1',
  loop2: 'Boucle 2',
  loop3: 'Boucle 3',
  loop4: 'Boucle 4',
  stop: 'Fin',
};

for (const [key, clips] of Object.entries(SIMS4_SHAVE_ROUTINES) as Array<[keyof typeof SIMS4_SHAVE_ROUTINES, readonly string[]]>) {
  const { area, usage } = SHAVE_ROUTINE_LABELS[key];
  for (const clip of clips) {
    const phaseKey = clip.replace(/_x$/, '').split('_').pop() ?? '';
    const phaseLabel = SHAVE_PHASE_LABELS[phaseKey] ?? phaseKey;
    HOUSEHOLD_CLIP_META[clip] = {
      label: `Rasage ${area} — ${phaseLabel}`,
      category: 'bathroom',
      usage,
    };
  }
}

HOUSEHOLD_CLIP_META[SIMS4_SHAVE_VARIANTS.faceMirrorNick] = {
  label: 'Rasage Visage (miroir) — Coupure',
  category: 'bathroom',
  usage: 'Dinatih / Foyer · Miroir / Vasque SDB',
};
HOUSEHOLD_CLIP_META[SIMS4_SHAVE_VARIANTS.faceShowerNick] = {
  label: 'Rasage Visage (douche) — Coupure',
  category: 'bathroom',
  usage: 'Dinatih / Foyer · Douche SDB (rasage)',
};
HOUSEHOLD_CLIP_META[SIMS4_SHAVE_VARIANTS.legNick] = {
  label: 'Rasage Jambes (douche) — Coupure',
  category: 'bathroom',
  usage: 'Dinatih / Foyer · Douche SDB (rasage)',
};

const DOMESTIC_EXTRA_CLIPS: Array<{ clip: string; label: string; category: string; usage: string }> = [
  ...Object.entries(domesticClips.cup).map(([clip, label]) => ({
    clip, label: `Tasse — ${label}`, category: 'kitchen', usage: 'Dinatih / Foyer · Pause boisson cuisine',
  })),
  { clip: domesticClips.sleep.enter, label: 'Lit — Se coucher', category: 'seating_sleep', usage: 'Dinatih / Foyer · Sommeil' },
  ...Object.entries(domesticClips.sleep.idle).map(([clip, label]) => ({
    clip, label: `Lit — ${label}`, category: 'seating_sleep', usage: 'Dinatih / Foyer · Sommeil',
  })),
  ...SIMS_SEATED_DRINKS.flatMap(({ name, clips }) => ['Sortir', 'Boire une gorgée', 'Ranger'].map((phase, index) => ({
    clip: clips[index], label: `${name} — ${phase}`, category: 'seating_sleep', usage: 'Dinatih / Foyer · Attente assise',
  }))),
  { clip: domesticClips.sleep.exit, label: 'Lit — Se lever', category: 'seating_sleep', usage: 'Dinatih / Foyer · Lit double' },
  ...Object.entries(SIMS_WALK_STYLE_LABELS).map(([clip, label]) => ({
    clip, label, category: 'sims_walk', usage: 'Dinatih / Foyer · Marche',
  })),
];

export const APP_ANIMATION_CATEGORIES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'base', label: 'Base & Locomotion' },
  { id: 'sims_walk', label: 'Marches Sims' },
  { id: 'kitchen', label: 'Cuisine & Repas' },
  { id: 'bathroom', label: 'Salle de bain & Hygiène' },
  { id: 'lounge', label: 'Salon & Jardin' },
  { id: 'seating_sleep', label: 'Assises & Sommeil' },
  { id: 'computer', label: 'Bureau & Ordinateur' },
  { id: 'social', label: 'Social' },
  { id: 'exercise', label: 'Exercice & Danse' },
  { id: 'combat', label: 'Combat & Arts martiaux' },
  { id: 'yoga', label: 'Yoga (MOYO Mocap)' },
];

const AURIG_SOLO_MANIFESTS: ReadonlyArray<{
  definitions: readonly AnimationDefinition[];
  usage: string | ((def: AnimationDefinition) => string);
}> = [
  { definitions: FAB_AURIG_DEFINITIONS, usage: 'Fab / ActorCore' },
  { definitions: DANCEDB_AURIG_DEFINITIONS, usage: 'DanceDB · Mocap' },
  { definitions: CMU_AURIG_DEFINITIONS, usage: 'CMU · Mocap' },
  { definitions: ALONEIMATION_AURIG_DEFINITIONS, usage: 'Aloneimation · Free Fire' },
  { definitions: MIXAMO_ALL_AURIG_DEFINITIONS, usage: 'Mixamo' },
  { definitions: OTHERS_AURIG_DEFINITIONS, usage: 'Autres · Signatures' },
  { definitions: ACCAD_SSM_AURIG_DEFINITIONS, usage: def => (def.id === 'soccer-dribble-kick' ? 'SSM · Mocap' : 'ACCAD · Mocap') },
];

function appCategoryForDefinition(category: AnimationCategory): string {
  switch (category) {
    case 'dances':
    case 'sports_fitness':
      return 'exercise';
    case 'combat':
      return 'combat';
    case 'yoga':
      return 'yoga';
    case 'emotes_gestures':
    case 'interactions':
      return 'social';
    case 'locomotion':
    case 'poses_idles':
      return 'base';
  }
}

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
        entry.source,
        entry.usage,
      ]),
    });
  };

  for (const def of SIMS4_ANIMATION_DEFINITIONS) {
    const clipId = def.id.startsWith('sims4-') ? def.id.slice('sims4-'.length).replace(/-/g, '_') : def.id;
    const category = def.id === 'sims4-walk-default' ? 'sims_walk'
      : def.category === 'dances' ? 'exercise'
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
      source: 'Sims 4 · Foyer',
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
      source: 'MOYO · Yoga mocap',
      usage: 'MOYO Mocap · Séance yoga',
      duration: def.duration,
    });
  }

  for (const def of MILEY_HUG_DEFINITIONS) {
    const multiActor = getMultiActorAnimationForClip(def.id);
    if (multiActor && multiActor.animA !== def.id) continue;
    const category = def.category === 'dances' || def.category === 'sports_fitness' ? 'exercise' : 'social';
    const label = multiActor?.label ?? (def.label ?? def.id)
      .replace(/^\[MILEY\]\s*/i, '')
      .replace(/\s*\(\d+f\s*\/[^)]+\)$/, '');
    const isMixamo = multiActor
      ? (multiActor.tags?.includes('mixamo') || (!multiActor.animA.startsWith('miley-armature-') && !multiActor.animB.startsWith('miley-armature-')))
      : !def.id.startsWith('miley-armature-');
    const source = isMixamo ? 'Mixamo' : 'Miley';
    const usage = multiActor
      ? `${source} · MultiActor`
      : def.category === 'combat'
        ? `${source} · Combat`
        : category === 'exercise'
          ? `${source} · Danse & cardio`
          : def.category === 'locomotion'
            ? `${source} · Locomotion`
            : def.category === 'poses_idles'
              ? `${source} · Pose`
              : `${source} · Câlin & baiser`;
    pushEntry({
      id: def.id,
      clipId: def.id,
      multiActor,
      aliases: multiActor ? [multiActor.id, multiActor.animB, ...(def.aliases ?? [])] : def.aliases,
      annotationId: `anim:${def.id}`,
      label,
      category,
      categoryLabel: CATEGORY_LABEL_MAP[category],
      source,
      usage,
      duration: multiActor?.duration ?? def.duration,
    });
  }

  for (const pack of AURIG_SOLO_MANIFESTS) {
    for (const def of pack.definitions) {
      const category = appCategoryForDefinition(def.category);
      const usage = typeof pack.usage === 'function' ? pack.usage(def) : pack.usage;
      pushEntry({
        id: def.id,
        clipId: def.id,
        aliases: def.aliases,
        annotationId: `anim:${def.id}`,
        label: def.label ?? def.id,
        category,
        categoryLabel: CATEGORY_LABEL_MAP[category],
        source: usage,
        usage,
        duration: def.duration,
      });
    }
  }

  for (const [clip, meta] of Object.entries(HOUSEHOLD_CLIP_META)) {
    pushEntry({
      id: clip,
      clipId: clip,
      annotationId: `anim:${clip}`,
      label: meta.label,
      category: meta.category,
      categoryLabel: CATEGORY_LABEL_MAP[meta.category] ?? meta.category,
      source: 'Sims 4 · Foyer',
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
      source: 'Sims 4 · Foyer',
      usage: item.usage,
    });
  }

  for (const [posture, pairs] of [['assis', SEATED_HUG_PAIRS], ['debout', STANDING_HUG_PAIRS]] as const) {
    for (const [index, [animA, animB]] of pairs.entries()) {
      const id = animA.replace(/_x$/, '');
      const label = `Câlin ${posture} ${index + 1}`;
      pushEntry({
        id,
        clipId: animA,
        multiActor: { id, label, icon: '🤗', animA, animB },
        aliases: [animB],
        annotationId: `anim:${animA}`,
        label,
        category: 'social',
        categoryLabel: CATEGORY_LABEL_MAP.social,
        source: 'Sims 4 · Foyer',
        usage: 'Dinatih / Foyer · Câlin multi-acteurs',
      });
    }
  }

  for (const clip of INTERACTION_CLIPS) {
    const category = clip.startsWith('a2o_loungeChair_') ? 'lounge' : 'base';
    const label = clip.replace(/^(?:a2o|a2a|a)_/, '').replace(/_x$/, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
    pushEntry({ id: clip, clipId: clip, annotationId: `anim:${clip}`, label,
      category, categoryLabel: CATEGORY_LABEL_MAP[category], source: 'Sims 4 · Foyer', usage: 'Dinatih / Foyer' });
  }

  return entries;
}

export const APP_ANIMATIONS_CATALOG: AppAnimationEntry[] = buildCatalog();

export const MULTI_ACTOR_CATEGORY = 'multi-actors';
export const EA_OTHER_CATEGORY = 'ea-other';

export function appAnimationActorCount(entry: AppAnimationEntry): number {
  return entry.scene?.scene?.actors.length ?? (entry.multiActor || entry.scene ? 2 : 1);
}

function eaCategoryForCatalogClip(clip: Sims4MultiActorScene['x']): string {
  const cat = clip.category.toLowerCase();
  const name = clip.name.toLowerCase();
  if (cat === 'loco' || cat === 'idle' || cat === 'cas' || name.includes('loco')) return 'base';
  if (cat === 'yoga') return 'yoga';
  if (/workout|dance|treadmill|cheerleading|exercise|pingpong|swimming|basketball|soccer/.test(cat)) return 'exercise';
  if (/fight|boxing|sparring|martial|duel|brawl/.test(cat)) return 'combat';
  if (/computer|laptop|tablet|motiongaming|videogame|^tv$/.test(cat)) return 'computer';
  if (/^bed$|chair|sofa|couch|bench|rockingchair/.test(cat)) return 'seating_sleep';
  if (/loungechair|floatlounger|campfire|hottub/.test(cat)) return 'lounge';
  if (/bathtub|shower|toilet|mirror|teeth|shave/.test(cat)) return 'bathroom';
  if (/cook|plate|bowl|cuttingboard|mixingbowl|fridge|oven|stove|microwave|coffee|^tea$|^bar$|food|trash|cleanup/.test(cat)) return 'kitchen';
  if (/react|talk|greet|hug|kiss|flirt|joke|chat|microphone|podium|phone/.test(cat)) return 'social';
  return EA_OTHER_CATEGORY;
}

export function extendAppAnimationCatalog(
  scenes: readonly Sims4MultiActorScene[],
  eaClips: readonly Sims4MultiActorScene['x'][] = [],
): AppAnimationEntry[] {
  const knownPairs = new Set(APP_ANIMATIONS_CATALOG.flatMap(({ multiActor }) =>
    multiActor ? [`${multiActor.animA}/${multiActor.animB}`, `${multiActor.animB}/${multiActor.animA}`] : []
  ));
  const nativeRoles = new Set<string>();
  const added = new Map<string, AppAnimationEntry>();
  for (const scene of scenes) {
    const { x, y, label } = scene;
    if ((scene.scene?.actors.length ?? 2) === 2 && knownPairs.has(`${x.name}/${y.name}`)) continue;
    const id = sims4CatalogClipKey(x);
    if (added.has(id)) continue;
    const aliases = [...new Set([x.name, y.name, ...(x.actorClipNames ?? []), ...(scene.scene?.actors.map(actor => actor.asset) ?? [])])];
    if (!scene.scene) {
      nativeRoles.add(x.name);
      nativeRoles.add(y.name);
    }
    added.set(id, {
      id,
      clipId: x.name,
      scene,
      aliases,
      annotationId: `anim:${id}`,
      label,
      category: MULTI_ACTOR_CATEGORY,
      categoryLabel: x.category,
      source: x.source,
      usage: x.source,
      duration: scene.scene?.duration ?? Math.max(x.duration, y.duration),
      searchIndex: buildSearchIndex([id, label, x.category, x.source, ...aliases]),
    });
  }
  const baseEntries = APP_ANIMATIONS_CATALOG.filter(entry => entry.multiActor || !nativeRoles.has(entry.clipId));
  const knownClipIds = new Set(baseEntries.map(entry => entry.clipId));
  for (const clip of eaClips) {
    if (clip.prefix === 'a2a' || nativeRoles.has(clip.name) || knownClipIds.has(clip.name)) continue;
    const id = sims4CatalogClipKey(clip);
    if (added.has(id)) continue;
    const label = clip.displayName ?? clip.name.replace(/^(?:a2o|a)_/, '').replace(/_x$/, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
    const category = eaCategoryForCatalogClip(clip);
    added.set(id, {
      id,
      clipId: clip.name,
      eaCatalog: true,
      annotationId: `anim:${id}`,
      label,
      category,
      categoryLabel: clip.category,
      source: clip.source,
      usage: `${clip.source} · ${clip.category}`,
      duration: clip.duration,
      searchIndex: buildSearchIndex([id, clip.name, label, clip.category, clip.source]),
    });
  }
  return [...baseEntries, ...added.values()];
}

export interface AppAnimationFilters {
  search: string;
  category: string;
  source: string;
  status: '' | AnnotationStatus | 'unannotated';
  sort: 'catalog' | 'name' | 'id';
}

export const EMPTY_APP_ANIMATION_FILTERS: AppAnimationFilters = {
  search: '',
  category: '',
  source: '',
  status: '',
  sort: 'catalog',
};

export function findAppAnimation(idOrAlias?: string, catalog = APP_ANIMATIONS_CATALOG): AppAnimationEntry | undefined {
  if (!idOrAlias) return undefined;
  const clean = idOrAlias.trim().toLowerCase();
  return catalog.find(a => a.id.toLowerCase() === clean) ?? catalog.find(
    a => a.clipId.toLowerCase() === clean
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
    if (filters.category === MULTI_ACTOR_CATEGORY) {
      if (appAnimationActorCount(a) < 2) return false;
    } else if (filters.category && a.category !== filters.category) {
      return false;
    }
    if (filters.source && a.source !== filters.source) return false;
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
