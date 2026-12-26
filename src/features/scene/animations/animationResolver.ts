/**
 * animationResolver.ts — Fonctions de résolution et requêtes d'animations par alias, id et tags.
 */

import { ANIMATION_DEFINITIONS, AnimationDefinition } from './animationRegistry';
import { getMultiActorAnimationDef, MultiActorAnimationDef } from './multiActorAnimations';

// Index de recherche rapide par clé (id canonique, alias ou path direct)
const keyToDefMap = new Map<string, AnimationDefinition>();
// Index de recherche par tag
const tagToDefsMap = new Map<string, AnimationDefinition[]>();

function buildIndexes() {
  keyToDefMap.clear();
  tagToDefsMap.clear();

  for (const def of ANIMATION_DEFINITIONS) {
    // Clé ID
    keyToDefMap.set(def.id.toLowerCase(), def);
    // Clé Path
    keyToDefMap.set(def.path.toLowerCase(), def);
    keyToDefMap.set(def.path.replace(/^\//, '').toLowerCase(), def);

    // Clés Alias
    if (def.aliases) {
      for (const alias of def.aliases) {
        keyToDefMap.set(alias.toLowerCase(), def);
      }
    }

    // Indexation par tags
    for (const tag of def.tags) {
      const normalizedTag = tag.toLowerCase();
      let list = tagToDefsMap.get(normalizedTag);
      if (!list) {
        list = [];
        tagToDefsMap.set(normalizedTag, list);
      }
      list.push(def);
    }
  }
}

// Initialisation au chargement du module
buildIndexes();

/**
 * Retrouve une définition d'animation par son id, un de ses alias ou son chemin direct.
 */
export function getAnimationDef(key: string): AnimationDefinition | undefined {
  if (!key) return undefined;
  if (keyToDefMap.size === 0) {
    buildIndexes();
  }
  return keyToDefMap.get(key.trim().toLowerCase());
}

/**
 * Résout une clé (id, alias ou chemin direct) vers le chemin GLB réel.
 * Si la clé n'est pas trouvée dans le registre mais est déjà un chemin, elle est renvoyée directement.
 */
export function resolveAnimationPath(keyOrPath: string): string {
  if (!keyOrPath) return '';
  const def = getAnimationDef(keyOrPath);
  if (def) {
    return def.path;
  }
  return keyOrPath;
}

/**
 * Résout une clé (alias, nom de slot ou chemin) vers l'ID canonique de l'animation dans le registre.
 * Si l'animation n'est pas trouvée, renvoie la clé nettoyée.
 */
export function resolveAnimationId(keyOrPath: string): string {
  if (!keyOrPath) return '';
  const def = getAnimationDef(keyOrPath);
  if (def) {
    return def.id;
  }
  return keyOrPath;
}

/**
 * Retourne toutes les définitions d'animations correspondant à un ou plusieurs tags.
 * @param tags Tag unique ou tableau de tags
 * @param matchMode 'all' = doit posséder tous les tags, 'any' = doit posséder au moins un tag
 */
export function getAnimationsByTags(
  tags: string | string[],
  matchMode: 'all' | 'any' = 'all'
): AnimationDefinition[] {
  const tagList = (Array.isArray(tags) ? tags : [tags]).map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (tagList.length === 0) return [];

  if (matchMode === 'any') {
    const resultSet = new Set<AnimationDefinition>();
    for (const tag of tagList) {
      const defs = tagToDefsMap.get(tag) || [];
      for (const d of defs) resultSet.add(d);
    }
    return Array.from(resultSet);
  }

  // matchMode === 'all'
  return ANIMATION_DEFINITIONS.filter((def) => {
    const defTags = new Set(def.tags.map((t) => t.toLowerCase()));
    return tagList.every((tag) => defTags.has(tag));
  });
}

/**
 * Tire aléatoirement une animation correspondant soit :
 * - à une requête de tags préfixée par "tag:" (ex: "tag:dance", "tag:sitting,social")
 * - à un tag direct ou tableau de tags
 * - ou résout un alias/id unique
 */
export function getRandomAnimationByQuery(
  query: string | string[],
  matchMode: 'all' | 'any' = 'all'
): { animation: string; rotYOffset?: number; defaultOffset?: [number, number, number]; id?: string } | null {
  // Cas 1 : tags passés sous forme de tableau
  if (Array.isArray(query)) {
    const matches = getAnimationsByTags(query, matchMode);
    if (matches.length === 0) return null;
    const picked = matches[Math.floor(Math.random() * matches.length)];
    return { animation: picked.path, rotYOffset: picked.defaultRotYOffset, defaultOffset: picked.defaultOffset, id: picked.id };
  }

  // Cas 2 : query sous forme de chaîne préfixée par "tag:" (ex: "tag:sitting" ou "tag:sitting,happy")
  if (query.startsWith('tag:')) {
    const tagString = query.substring(4);
    const tags = tagString.split(',').map((s) => s.trim()).filter(Boolean);
    const matches = getAnimationsByTags(tags, matchMode);
    if (matches.length === 0) return null;
    const picked = matches[Math.floor(Math.random() * matches.length)];
    return { animation: picked.path, rotYOffset: picked.defaultRotYOffset, defaultOffset: picked.defaultOffset, id: picked.id };
  }

  // Cas 3 : si la chaîne correspond exactement à un tag connu
  if (tagToDefsMap.has(query.toLowerCase())) {
    const matches = tagToDefsMap.get(query.toLowerCase())!;
    if (matches.length > 0) {
      const picked = matches[Math.floor(Math.random() * matches.length)];
      return { animation: picked.path, rotYOffset: picked.defaultRotYOffset, defaultOffset: picked.defaultOffset, id: picked.id };
    }
  }

  // Cas 4 : Résolution d'un alias ou ID unique
  const def = getAnimationDef(query);
  if (def) {
    return { animation: def.path, rotYOffset: def.defaultRotYOffset, defaultOffset: def.defaultOffset, id: def.id };
  }

  return null;
}

export interface SlotAnimationMeta {
  canonicalId: string;
  aliasUsed?: string;
  allAliases?: string[];
  tags: string[];
  clipName: string;
  duration?: number;
  label?: string;
  defaultRotYOffset?: number;
  defaultOffset?: [number, number, number];
  variants?: Array<{
    canonicalId: string;
    aliasUsed?: string;
    clipName: string;
    duration?: number;
    label?: string;
    defaultRotYOffset?: number;
  }>;
}

function clipNameOf(path: string): string {
  return path.split('/').pop()?.replace('.glb', '') ?? path;
}

function buildAnimVariants(defs: AnimationDefinition[]) {
  return defs.map((d) => ({
    canonicalId: d.id,
    aliasUsed: d.aliases?.[0],
    clipName: clipNameOf(d.path),
    duration: d.duration,
    label: d.label || d.id,
    defaultRotYOffset: d.defaultRotYOffset,
    defaultOffset: d.defaultOffset,
  }));
}

function resolveAlias(raw: string, def?: AnimationDefinition): string | undefined {
  if (def?.aliases?.length) {
    const match = def.aliases.find((a) => a.toLowerCase() === raw.toLowerCase());
    return match ?? def.aliases[0];
  }
  if (!raw.includes('/') && !raw.endsWith('.glb')) return raw;
  return undefined;
}

function buildMeta(def: AnimationDefinition | undefined, raw: string, aliasUsed?: string, tagsFallback?: string[]): SlotAnimationMeta {
  const clip = clipNameOf(raw);
  return {
    canonicalId: def?.id ?? clip.replace(/^anim_/, ''),
    aliasUsed,
    allAliases: def?.aliases,
    tags: def?.tags ?? tagsFallback ?? [],
    clipName: def?.path ? clipNameOf(def.path) : clip,
    duration: def?.duration,
    label: def?.label || def?.id,
    defaultRotYOffset: def?.defaultRotYOffset,
    defaultOffset: def?.defaultOffset,
  };
}

function parseSlotTags(input: string | string[]): string[] {
  if (Array.isArray(input)) return input;
  if (input.startsWith('tag:')) return input.substring(4).split(',').map((s) => s.trim()).filter(Boolean);
  return [input];
}

import { getAffordancePool } from '../sims4/interactions/affordancePools';
import { getSlotAnimation, getSlotDuration } from '../sims4/interactions/slotInteractions';

/**
 * Analyse un slot de Smart Object pour extraire les métadonnées d'animation
 * (ID canonique, durée, alias, tags, variantes).
 */
export function resolveSlotAnimationInfo(slot: {
  isMultiActor?: boolean;
  slotId?: string;
}, objectId?: string): SlotAnimationMeta {
  const affordancePool = getAffordancePool(objectId, slot.slotId);
  const slotDuration = getSlotDuration(objectId, slot.slotId);
  const slotAnimation = getSlotAnimation(objectId, slot.slotId);
  // ── MultiActor ──────────────────────────────────────────────────────────────────
  if (slot.isMultiActor) {
    if (affordancePool?.multiActorPool?.length) {
      const multiActorDefs = affordancePool.multiActorPool
        .map((id) => getMultiActorAnimationDef(id))
        .filter((d): d is MultiActorAnimationDef => d !== undefined);
      const first = multiActorDefs[0];
      const id = first?.id ?? affordancePool.multiActorPool[0];
      return {
        canonicalId: id,
        tags: ['multi-actor'],
        clipName: first ? `${first.animA} / ${first.animB}` : 'multi-actor',
        duration: slotDuration ?? first?.duration,
        label: first?.label ?? first?.id ?? id,
        variants: multiActorDefs.length > 0
          ? multiActorDefs.map((d) => ({ canonicalId: d.id, clipName: `${d.animA} / ${d.animB}`, duration: d.duration, label: d.label }))
          : undefined,
      };
    }

    const multiActorId = slot.slotId ?? 'multi-actor';
    const multiActorDef = getMultiActorAnimationDef(multiActorId);
    if (multiActorDef) {
      return {
        canonicalId: multiActorDef.id,
        tags: ['multi-actor'],
        clipName: `${multiActorDef.animA} / ${multiActorDef.animB}`,
        duration: slotDuration ?? multiActorDef.duration,
        label: multiActorDef.label,
      };
    }
    const def = getAnimationDef(multiActorId);
    return { ...buildMeta(def, multiActorId), canonicalId: def?.id ?? 'multiActor-action', tags: def?.tags ?? ['multi-actor'] };
  }

  // ── Animation directe ────────────────────────────────────────────────────
  if (slotAnimation) {
    const def = getAnimationDef(slotAnimation);
    return buildMeta(def, slotAnimation, resolveAlias(slotAnimation, def));
  }

  // ── animationsRandom (tag pool ou liste d'animations) ─────────────────────
  if (affordancePool?.animationsRandom) {
    const rawList = Array.isArray(affordancePool.animationsRandom) ? affordancePool.animationsRandom : parseSlotTags(affordancePool.animationsRandom);
    const defSet = new Set<AnimationDefinition>();
    for (const item of rawList) {
      const byDef = getAnimationDef(item);
      if (byDef) {
        defSet.add(byDef);
      } else {
        for (const d of getAnimationsByTags(item, 'any')) {
          defSet.add(d);
        }
      }
    }
    const matchingDefs = Array.from(defSet);
    const first = matchingDefs[0];
    const fallbackLabel = Array.isArray(affordancePool.animationsRandom) ? affordancePool.animationsRandom.join(', ') : affordancePool.animationsRandom;

    const pool = matchingDefs.slice(0, 16);

    return {
      ...buildMeta(first, fallbackLabel, first?.aliases?.[0], rawList),
      canonicalId: first?.id ?? fallbackLabel,
      duration: slotDuration ?? first?.duration,
      variants: pool.length > 0 ? buildAnimVariants(pool) : undefined,
    };
  }

  return { canonicalId: 'default', tags: [], clipName: 'défaut' };
}

/**
 * Résout une animation aléatoire ou définie et son orientation finale (avec rotY offset si nécessaire)
 * pour un slot d'interaction donné.
 */
export function resolveSlotAnimation(slot: {
  slotId?: string;
  rotY?: number;
}, objectId?: string): { animation: string; rotY: number; offset?: [number, number, number] } {
  const baseRotY = slot.rotY ?? 0;
  const animRandom = getAffordancePool(objectId, slot.slotId)?.animationsRandom;
  const slotAnimation = getSlotAnimation(objectId, slot.slotId);

  // 1. Requête par tags ou alias via animationsRandom (ex: 'seated-front', 'dance', 'tag:sitting', etc.)
  if (typeof animRandom === 'string') {
    const queryResult = getRandomAnimationByQuery(animRandom);
    if (queryResult) {
      return {
        animation: queryResult.animation,
        rotY: baseRotY,
        offset: queryResult.defaultOffset,
      };
    }
  }

  // 2. Tableau direct de tags/alias dans animationsRandom
  const animList = Array.isArray(animRandom) ? animRandom : null;

  if (animList && animList.length > 0) {
    const chosen = animList[Math.floor(Math.random() * animList.length)];
    const queryResult = getRandomAnimationByQuery(chosen);
    if (queryResult) {
      return {
        animation: queryResult.animation,
        rotY: baseRotY,
        offset: queryResult.defaultOffset,
      };
    }
    const def = getAnimationDef(chosen);
    return {
      animation: resolveAnimationPath(chosen),
      rotY: baseRotY,
      offset: def?.defaultOffset,
    };
  }

  // 3. Animation unique spécifiée par alias, id ou chemin direct
  if (slotAnimation) {
    const def = getAnimationDef(slotAnimation);
    return {
      animation: def ? def.path : resolveAnimationPath(slotAnimation),
      rotY: baseRotY,
      offset: def?.defaultOffset,
    };
  }

  const fallbackDef = getAnimationDef('sitting-idle');
  return {
    animation: resolveAnimationPath('sitting-idle'),
    rotY: baseRotY,
    offset: fallbackDef?.defaultOffset,
  };
}

export interface AnimationOriginTransform {
  offset: [number, number, number];
  rotY: number;
}

// Overrides d'offset et de rotation en session/debug en direct
const animOffsetOverrides = new Map<string, { offset?: [number, number, number]; rotY?: number }>();
const multiActorOffsetOverrides = new Map<string, { offsetB?: [number, number, number]; rotB?: number }>();
const listeners = new Set<() => void>();

function notifyOverrideChange() {
  listeners.forEach(fn => fn());
}

export function subscribeAnimationOverrides(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setAnimationTransformOverride(
  keyOrId: string,
  transform: { offset?: [number, number, number]; rotY?: number } | null
) {
  const normKey = keyOrId.trim().toLowerCase();
  const def = getAnimationDef(normKey);
  const targetKey = def?.id ? def.id.toLowerCase() : normKey;
  if (!transform) {
    animOffsetOverrides.delete(targetKey);
  } else {
    const existing = animOffsetOverrides.get(targetKey) || {};
    animOffsetOverrides.set(targetKey, {
      ...existing,
      ...transform,
    });
  }
  notifyOverrideChange();
}

export function getAnimationTransformOverride(keyOrId: string): { offset?: [number, number, number]; rotY?: number } | undefined {
  const normKey = keyOrId.trim().toLowerCase();
  const def = getAnimationDef(normKey);
  const targetKey = def?.id ? def.id.toLowerCase() : normKey;
  return animOffsetOverrides.get(targetKey);
}

export function setMultiActorAnimationTransformOverride(
  multiActorId: string,
  transform: { offsetB?: [number, number, number]; rotB?: number } | null
) {
  const targetKey = multiActorId.trim().toLowerCase();
  if (!transform) {
    multiActorOffsetOverrides.delete(targetKey);
  } else {
    const existing = multiActorOffsetOverrides.get(targetKey) || {};
    multiActorOffsetOverrides.set(targetKey, {
      ...existing,
      ...transform,
    });
  }
  notifyOverrideChange();
}

export function getMultiActorAnimationTransformOverride(multiActorId: string): { offsetB?: [number, number, number]; rotB?: number } | undefined {
  return multiActorOffsetOverrides.get(multiActorId.trim().toLowerCase());
}

// Overrides de découpe/segments [start, end][] en session/debug en direct
const animSegmentsOverrides = new Map<string, Array<[number, number]>>();

export function setAnimationSegmentsOverride(
  keyOrId: string,
  segments: Array<[number, number]> | null
) {
  const normKey = keyOrId.trim().toLowerCase();
  const def = getAnimationDef(normKey);
  const targetKey = def?.id ? def.id.toLowerCase() : normKey;
  if (!segments || segments.length === 0) {
    animSegmentsOverrides.delete(targetKey);
  } else {
    animSegmentsOverrides.set(targetKey, segments);
  }
  notifyOverrideChange();
}

export function getAnimationSegmentsOverride(keyOrId: string): Array<[number, number]> | undefined {
  const normKey = keyOrId.trim().toLowerCase();
  const def = getAnimationDef(normKey);
  const targetKey = def?.id ? def.id.toLowerCase() : normKey;
  return animSegmentsOverrides.get(targetKey);
}

/**
 * Retourne le décalage spatial (offset [x, y, z]) et l'orientation (rotY en radians)
 * natifs d'une animation tels que déclarés dans le registre d'animations ou surchargés en direct.
 */
export function getAnimationOriginTransform(keyOrId?: string): AnimationOriginTransform {
  if (!keyOrId) return { offset: [0, 0, 0], rotY: 0 };
  const def = getAnimationDef(keyOrId);
  const override = getAnimationTransformOverride(def?.id || keyOrId);

  const defaultOffset: [number, number, number] = def?.defaultOffset ? [def.defaultOffset[0], def.defaultOffset[1], def.defaultOffset[2]] : [0, 0, 0];
  const defaultRotY = def?.defaultRotYOffset !== undefined ? def.defaultRotYOffset : 0;

  return {
    offset: override?.offset ? [override.offset[0], override.offset[1], override.offset[2]] : defaultOffset,
    rotY: override?.rotY !== undefined ? override.rotY : defaultRotY,
  };
}

