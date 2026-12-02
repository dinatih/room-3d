/**
 * animOptions.ts — Options d'animations dérivées dynamiquement de ANIMATION_DEFINITIONS.
 * Élimine la duplication de données et synchronise automatiquement les options UI
 * avec le registre centralisé des animations.
 */
import { ANIMATION_DEFINITIONS } from './animations/animationRegistry';
import { getAnimationDef } from './animations/animationResolver';

export interface AnimOption {
  /** Clé/identifiant d'animation en kebab-case strict (jamais de snake_case) */
  value: string;
  label: string;
}

const REFERENCE_POSES = ['t-pose', 'a-pose'];

export const WALKER_ANIM_OPTIONS: AnimOption[] = [
  { value: 'idle', label: 'Idle / Return to Default' },
  ...REFERENCE_POSES.map(value => ({ value, label: getAnimationDef(value)!.label! })),
  ...ANIMATION_DEFINITIONS
    .filter(d => d.id !== 'idle' && !REFERENCE_POSES.includes(d.id) && d.id !== 'miley-armature-idle01-f')
    .map(d => ({
      value: d.id,
      label: d.label || d.id,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr', { sensitivity: 'base' }))
];

/**
 * Retourne la durée estimée en secondes d'un clip GLB ou d'un ID d'animation (avec fallback).
 */
export function getEstimatedClipDuration(animKeyOrPath?: string, fallback: number = 3.5): number {
  if (!animKeyOrPath) return fallback;
  const def = getAnimationDef(animKeyOrPath);
  return def?.duration ?? fallback;
}
