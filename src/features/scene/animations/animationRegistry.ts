import { ACCAD_SSM_AURIG_DEFINITIONS } from './accadSsmAurigManifest';
import { ALONEIMATION_AURIG_DEFINITIONS } from './aloneimationAurigManifest';
import { CMU_AURIG_DEFINITIONS } from './cmuAurigManifest';
import { DANCEDB_AURIG_DEFINITIONS } from './dancedbAurigManifest';
import { FAB_AURIG_DEFINITIONS } from './fabAurigManifest';
import { INTERX_AURIG_DEFINITIONS } from './interxAurigManifest';
import { MILEY_HUG_DEFINITIONS } from './mileyHugManifest';
import { MIXAMO_ALL_AURIG_DEFINITIONS } from './mixamoAllAurigManifest';
import { MOYO_YOGA_DEFINITIONS } from './moyoYogaManifest';
import { OTHERS_AURIG_DEFINITIONS } from './othersAurigManifest';
import { SIMS4_ANIMATION_DEFINITIONS } from './sims4Manifest';

export type AnimationCategory = 'combat' | 'dances' | 'emotes_gestures' | 'interactions' | 'locomotion' | 'poses_idles' | 'sports_fitness' | 'yoga';


export interface AnimationDefinition {
  /**
   * Identifiant canonique unique de l'animation.
   * STRICTEMENT en kebab-case only (ex: 'standing-disarm-over-shoulder', 'standing-using-touchscreen-tablet').
   * Aucun snake_case n'est autorisé.
   */
  id: string;
  /** Catégorie thématique indépendante du dossier de provenance. */
  category: AnimationCategory;
  path: string;                // Chemin réel GLB relatif à public/
  label?: string;              // Nom lisible pour l'UI
  /**
   * Noms contextuels ou alias alternatifs.
   * STRICTEMENT en kebab-case only (ex: ['texting', 'inspect-mid-height', 'hold-phone']).
   * Aucun snake_case n'est autorisé.
   */
  aliases?: string[];
  /**
   * Tags sémantiques pour le filtrage et les catégories.
   * STRICTEMENT en kebab-case only (ex: ['standing', 'phone', 'mid-height', 'idle']).
   * Aucun snake_case n'est autorisé.
   */
  tags: string[];
  defaultRotYOffset?: number;  // Décalage natif de rotation (radians) si l'animation n'est pas alignée sur 0
  defaultOffset?: [number, number, number]; // Décalage natif de position [x, y, z] (cm) pour corriger les animations hors norme
  duration: number;            // Durée en secondes (obligatoire)
  /** Explicit one-shot playback for imported transitions. */
  loop?: 'once';
  /** Natural forward speed measured from the source motion, in cm/s. */
  walkSpeed?: number;
  /** Metric displacement from the first frame (multiActors) or standing rest pose (solo motions). */
  rootMotionSpace?: 'world-meters' | 'rest-meters';
  /**
   * Segments de lecture utiles [startSeconds, endSeconds][].
   * Permet de couper le début, la fin et/ou des sections au milieu de l'animation.
   */
  segments?: Array<[number, number]>;
  variantFrom?: { id: string; segments?: Array<[number, number]> };
  cutFrom?: { id: string; segments: Array<[number, number]> };
}

export const ANIMATION_DEFINITIONS: AnimationDefinition[] = [
  ...SIMS4_ANIMATION_DEFINITIONS,
  ...MOYO_YOGA_DEFINITIONS,
  ...MILEY_HUG_DEFINITIONS,
  ...INTERX_AURIG_DEFINITIONS,
  ...FAB_AURIG_DEFINITIONS,
  ...DANCEDB_AURIG_DEFINITIONS,
  ...CMU_AURIG_DEFINITIONS,
  ...ALONEIMATION_AURIG_DEFINITIONS,
  ...MIXAMO_ALL_AURIG_DEFINITIONS,
  ...OTHERS_AURIG_DEFINITIONS,
  ...ACCAD_SSM_AURIG_DEFINITIONS,
];
