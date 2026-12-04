import { type LaraVariant } from './LaraVariants';

export interface CharacterConfig {
  id: string;
  name: string;
  /** Emoji identifiant visuel du NPC, utilisable à la place du nom dans les UI */
  emoji: string;
  /** Couleur CSS du tag dans la console de logs (ex: '#00ff88') */
  color: string;
  path: string;
  pos: [number, number, number];
  rot: number;
  variant?: LaraVariant;
  height: number;
  sittingScenePath?: string;
  isLara?: boolean;
  isRobot?: boolean;
}

export const UNITREE_H2: CharacterConfig = { id: 'unitree-h2', name: 'Unitree H2', emoji: '🤖', color: '#ef4444', path: 'items/unitree-h2/unitree-h2.glb', pos: [120, 0, -520], rot: 0, height: 183.23, isLara: false, isRobot: true };
const astraName = 'lara-GPT-6.2-Astra xhigh';
export const LARA_ASTRA: CharacterConfig = { id: astraName, name: astraName, emoji: '🧍‍♀️', color: '#be8c70', path: `characters/lara/${astraName}.glb`, pos: [0, 0, 0], rot: 0, height: 173.4, isLara: false };
export const LARA_GEMINI_4_NEON_XHIGHT_MKA: CharacterConfig = { id: 'lara-gemini-4-neon-xhight-mka', name: 'lara-gemini-4-neon-xhight-mka', emoji: '🧍‍♀️', color: '#d49a79', path: 'characters/lara/lara-gemini-4-neon-xhight-mka.glb', pos: [0, 0, 0], rot: 0, height: 173.4, isLara: false };

export const SIMS4_STANDARD: CharacterConfig = {
  id: 'sims4-standard', name: 'Sims 4 Standard', emoji: '💎', color: '#22c55e',
  path: 'models/sims4_real_sim.glb', pos: [0, 0, 0], rot: 0, height: 184.3, isLara: false,
};

export const CHARACTERS: CharacterConfig[] = [
  // 12 stylized Laras (positions et animations gérées par l'IA sur leur zone d'action)
  { id: 'native',   name: 'Native',   emoji: '🥇', color: '#aaaaaa',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'native',   height: 173.4 },
  { id: 'rosanna',  name: 'Rosanna',  emoji: '🏀', color: '#ff8844',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'rosanna',  height: 173.4 },
  { id: 'marissa',  name: 'Marissa',  emoji: '💇‍♀️', color: '#ff6b9d',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'marissa',  height: 173.4 },
  { id: 'delphina', name: 'Delphina', emoji: '🐕️', color: '#00ff88',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'delphina', height: 173.4 },
  { id: 'sara',     name: 'Sara',     emoji: '🧗‍♀️', color: '#ff4444',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'sara',     height: 173.4 },
  { id: 'cha',      name: 'Cha',      emoji: '🦸', color: '#00ccff',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'cha',      height: 173.4 },
  { id: 'vivida',      name: 'ViviDa',       emoji: '🫀', color: '#ff4444',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'vivida',        height: 173.4 },
  { id: 'vivida_bisa', name: 'ViviDa-Bisa',  emoji: '💃', color: '#ff2222',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'vivida_bisa',   height: 173.4 },
  { id: 'sabira',   name: 'Sabira',   emoji: '🌸', color: '#ffff44',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'sabira',   height: 173.4 },
  { id: 'safa',     name: 'Safa',     emoji: '⚽️', color: '#88ff44',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'safa',     height: 173.4 },
  { id: 'romana',   name: 'Romana',   emoji: '👶', color: '#ffaacc',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'romana',   height: 173.4 },
  { id: 'angelina', name: 'Angelina', emoji: '🧑‍🏫', color: '#00aaff',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'angelina', height: 173.4 },
  { id: 'lgbta',    name: 'Lgbta',    emoji: '🌈', color: '#cc88ff',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'lgbta',    height: 173.4 },
  { id: 'helena',   name: 'Helena',   emoji: '🐆', color: '#f39c12',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'helena',   height: 173.4 },

  // Exception : Xbot
  { id: 'sandra',   name: 'Sandra',   emoji: '🥊', color: '#ff4444',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'sandra', height: 173.4 },
  { id: 'rajaa',    name: 'Rajaa',    emoji: '🚗', color: '#aacc44',  path: 'characters/lara/lara_native.glb', pos: [0, 0, 0], rot: 0, variant: 'rajaa',  height: 173.4 },
  { id: 'xbot',     name: 'Xbot',     emoji: '🤖', color: '#aaaaaa',  path: 'characters/xbot/Xbot_official.glb', pos: [288, 0, 603], rot: 0, variant: 'native', height: 173.4, isLara: false },
  { id: 'ybot', name: 'Y Bot', emoji: '🤖', color: '#f1c40f', path: 'characters/ybot/ybot.glb', pos: [0, 0, 0], rot: 0, variant: 'native', height: 180.5, isLara: false },
  { id: 'curious_skeleton',  name: 'Skeleton bis',      emoji: '🦴', color: '#dcdde1', path: 'characters/curious_skeleton/curious_skeleton.glb',   pos: [0, 0, 0], rot: 0, variant: 'native', height: 175.0, isLara: false },
  { id: 'skeleton',          name: 'Skeleton',              emoji: '💀', color: '#e0e0e0', path: 'characters/skeleton/skeleton.glb',                   pos: [0, 0, 0], rot: 0, variant: 'native', height: 175.0, isLara: false },
  { id: 'mannequin', name: 'Mannequin',             emoji: '🧍', color: '#888888', path: 'characters/mannequin/mannequin.glb', pos: [0, 0, 0], rot: 0, variant: 'native', height: 176.9, isLara: false },
  SIMS4_STANDARD,
  LARA_ASTRA,
  LARA_GEMINI_4_NEON_XHIGHT_MKA,
  { id: 'alex',      name: 'Alex',                  emoji: '🧢', color: '#4a90e2', path: 'characters/alex/alex.glb',           pos: [0, 0, 0], rot: 0, variant: 'native', height: 177.7, isLara: false },
  { id: 'david',     name: 'David',                 emoji: '👔', color: '#357abd', path: 'characters/david/david.glb',         pos: [0, 0, 0], rot: 0, variant: 'native', height: 176.7, isLara: false },
  { id: 'james',             name: 'James',                 emoji: '🧑', color: '#e74c3c', path: 'characters/james/james.glb',                         pos: [0, 0, 0], rot: 0, variant: 'native', height: 182.0, isLara: false },
  { id: 'lewis',             name: 'Lewis',                 emoji: '🧑🏾‍🦲', color: '#d63031', path: 'characters/lewis/lewis.glb',                         pos: [0, 0, 0], rot: 0, variant: 'native', height: 175.6, isLara: false },
  { id: 'ivy',               name: 'Ivy',                   emoji: '🌿', color: '#2ecc71', path: 'characters/ivy/ivy.glb',                             pos: [0, 0, 0], rot: 0, variant: 'native', height: 170.5, isLara: false },
  { id: 'valby',             name: 'Valby',     emoji: '🫧', color: '#00d2ff', path: 'characters/valby/valby.glb',                         pos: [0, 0, 0], rot: 0, variant: 'native', height: 168.0, isLara: false },
  { id: 'lucia',             name: 'Lucia',     emoji: '🌴', color: '#ff7675', path: 'characters/lucia/lucia.glb',                         pos: [0, 0, 0], rot: 0, variant: 'native', height: 170.0, isLara: false },
  { id: 'lucia_base',        name: 'Lucia Base',emoji: '🌺', color: '#ff9ff3', path: 'characters/lucia_base/lucia_base.glb',               pos: [0, 0, 0], rot: 0, variant: 'native', height: 171.78, isLara: false },
  { id: 'jason_base',        name: 'Jason Base',emoji: '🕶️', color: '#54a0ff', path: 'characters/jason_base/jason_base.glb',               pos: [0, 0, 0], rot: 0, variant: 'native', height: 181.97, isLara: false },
];

/** Retourne le label complet d'un NPC : "emoji nom" (utile dans les UI pour éviter les noms en dur) */
export function npcLabel(char: CharacterConfig): string {
  return `${char.emoji} ${char.name}`;
}

/** Retourne un NPC par son id, ou undefined si introuvable */
export function findCharacter(id: string): CharacterConfig | undefined {
  return id === UNITREE_H2.id ? UNITREE_H2 : CHARACTERS.find(c => c.id === id);
}

/**
 * Recherche souple d'un personnage par son ID ou son Nom (insensible à la casse, tolérant aux espaces/tirets)
 */
export function findCharacterByIdOrName(query: string): CharacterConfig | undefined {
  if (!query) return undefined;
  const q = query.trim().toLowerCase();
  if (!q) return undefined;

  // 1. Match direct sur ID exact (insensible à la casse)
  const byId = CHARACTERS.find(c => c.id.toLowerCase() === q);
  if (byId) return byId;

  // 2. Match direct sur Nom exact (insensible à la casse)
  const byName = CHARACTERS.find(c => c.name.toLowerCase() === q);
  if (byName) return byName;

  // 3. Normalisation (suppression des tirets, underscores, espaces, parenthèses)
  const simplify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const simpleQ = simplify(q);
  if (simpleQ) {
    const bySimpleId = CHARACTERS.find(c => simplify(c.id) === simpleQ);
    if (bySimpleId) return bySimpleId;

    const bySimpleName = CHARACTERS.find(c => simplify(c.name) === simpleQ);
    if (bySimpleName) return bySimpleName;

    // Début du nom (ex: "alex" correspond à "Alex", "curious" à "Skeleton bis")
    const byPrefix = CHARACTERS.find(c => simplify(c.name).startsWith(simpleQ) || simplify(c.id).startsWith(simpleQ));
    if (byPrefix) return byPrefix;

    // Inclusion dans le nom (ex: "skeleton" correspond à "Skeleton")
    const byIncludes = CHARACTERS.find(c => simplify(c.name).includes(simpleQ) || simplify(c.id).includes(simpleQ));
    if (byIncludes) return byIncludes;
  }

  return undefined;
}

/**
 * Analyse l'URL pour détecter si un personnage actif spécifique est demandé par son id ou son nom.
 * Supporte : ?character=..., ?char=..., ?perso=..., ?player=..., ?joueur=..., ?npc=..., ?pnj=...
 */
export function parseUrlActiveCharacter(): CharacterConfig | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    let search = window.location.search;
    if (!search && window.location.hash.includes('?')) {
      search = window.location.hash.substring(window.location.hash.indexOf('?'));
    }
    const params = new URLSearchParams(search);
    const raw = params.get('character') ??
                params.get('char') ??
                params.get('perso') ??
                params.get('player') ??
                params.get('joueur') ??
                params.get('npc') ??
                params.get('pnj') ??
                params.get('walker');

    if (raw) {
      const found = findCharacterByIdOrName(raw);
      if (found) return found;
    }
  } catch {}
  return undefined;
}

/**
 * Met à jour le paramètre d'URL pour le personnage actif (canonique: ?character=)
 */
export function updateUrlActiveCharacter(charIdOrName: string) {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const charParams = ['character', 'char', 'perso', 'player', 'joueur', 'npc', 'pnj', 'walker'];
    const hadParam = charParams.some(p => url.searchParams.has(p));

    for (const p of charParams) {
      url.searchParams.delete(p);
    }

    const defaultCharId = CHARACTERS[0]?.id;
    if (charIdOrName !== defaultCharId) {
      url.searchParams.set('character', charIdOrName);
    } else if (!hadParam) {
      return; // Valeur par défaut, rien à nettoyer
    }

    window.history.replaceState(null, '', url.toString());
  } catch {}
}

export const ACCESSORIES_MESH_NAMES = new Set([
  'backpack', 'oxygen',
  'binoculars', 'buckle', 'camera', 'goggles', 'grapple',
  'handgun_left', 'handgun_right', 'mp5', 'mp5_ammo',
  'handgun_left_holster', 'handgun_right_holster', 'mp5_holster', 'holster',
  'headset', 'pda', 'personal_light', 'ribbon', 'purse',
  'grenades', 'accessories', 'handgun_part'
]);

/** Personnages supplémentaires : hors Laras et robots. */
export function isExtraCharacter(c: CharacterConfig | string): boolean {
  const char = typeof c === 'string' ? findCharacter(c) : c;
  if (!char) return false;
  return !char.isRobot && char.isLara === false;
}

/** Liste des personnages extras (hors Laras et robots) */
export const EXTRA_CHARACTERS = CHARACTERS.filter(isExtraCharacter);

/** Liste des personnages principaux / non-extras */
export const NON_EXTRA_CHARACTERS = CHARACTERS.filter(c => !isExtraCharacter(c));

/** Nombre total de Laras / personnages principaux */
export const ALL_LARA_COUNT = NON_EXTRA_CHARACTERS.length;

export type LaraCountMode = number;

/** Nombre de personnages par défaut */
export const DEFAULT_LARA_COUNT: LaraCountMode = 9;

/** Nombres de personnages proposés dans le sélecteur d'options. */
export const LARA_COUNT_MODES: LaraCountMode[] = [1, 2, 4, 9, 10, ALL_LARA_COUNT];

/** Sélection par défaut (9 ou 10 personnages). */
export const TEN_PLAYERS_LARA_IDS = new Set([
  'native', 'lucia', 'rosanna', 'marissa', 'delphina',
  'sara', 'sabira', 'cha', 'helena', 'safa',
]);

/** Sélection numérique exacte, avec le personnage actif inclus dans le total. */
export function getDefaultSceneCharacterIds(count: number, activeCharacterId?: string): string[] {
  if (!Number.isInteger(count) || count < 0 || count > CHARACTERS.length) {
    throw new RangeError(`Nombre de personnages invalide : ${count}`);
  }
  const orderedIds = [
    ...TEN_PLAYERS_LARA_IDS,
    ...NON_EXTRA_CHARACTERS.filter(c => !TEN_PLAYERS_LARA_IDS.has(c.id)).map(c => c.id),
    ...EXTRA_CHARACTERS.map(c => c.id),
  ];
  const ids = orderedIds.slice(0, count);
  if (count > 0 && activeCharacterId && !ids.includes(activeCharacterId)) {
    if (!findCharacter(activeCharacterId)) throw new Error(`Personnage inconnu : ${activeCharacterId}`);
    ids[ids.length - 1] = activeCharacterId;
  }
  return ids;
}

/** Sélection des personnages principaux pour les contrôles du panneau latéral. */
export function getDefaultNonExtraIds(mode: LaraCountMode = ALL_LARA_COUNT, activeCharacterId?: string): string[] {
  return getDefaultSceneCharacterIds(mode, activeCharacterId).filter(id => !isExtraCharacter(id));
}

/** Groupe des 4 personnages Redmans */
export const REDMAN_EXTRA_IDS = ['alex', 'david', 'james', 'lewis'] as const;

/** Groupe des personnages Anatomiques (modèles anatomiques, mannequins et squelettes) */
export const ANATOMICAL_EXTRA_IDS = [
  'mannequin',
  LARA_ASTRA.id,
  'lara-gemini-4-neon-xhight-mka',
  'skeleton',
  'curious_skeleton'
] as const;

export function isCharacterVisibleInMode(
  id: string,
  mode: LaraCountMode = ALL_LARA_COUNT,
  activeCharacterId?: string,
  extraCharacters: boolean = false,
  activeExtraIds?: string[] | Set<string>,
  activeMainIds?: string[] | Set<string>
): boolean {
  if (isExtraCharacter(id)) {
    if (activeCharacterId === id) return true;
    if (!extraCharacters) return false;
    if (activeExtraIds) {
      return activeExtraIds instanceof Set ? activeExtraIds.has(id) : activeExtraIds.includes(id);
    }
    return true;
  }

  // Personnages réguliers (Laras)
  if (activeCharacterId === id) return true;

  if (activeMainIds) {
    return activeMainIds instanceof Set ? activeMainIds.has(id) : activeMainIds.includes(id);
  }

  return getDefaultNonExtraIds(mode, activeCharacterId).includes(id);
}

/** PNJ en mode exploration autonome (scénarios et vie quotidienne) */
export const AUTONOMOUS_NPC_IDS = new Set([
  'ybot', 'xbot', 'native', 'rosanna', 'marissa', 'delphina', 'sara', 'sabira', 'cha', 'vivida', 'vivida_bisa', 'safa', 'romana', 'angelina', 'lgbta', 'helena', 'sandra', 'rajaa', 'valby', 'lucia', 'lucia_base', 'jason_base',
  'alex', 'david', 'mannequin', 'skeleton', 'curious_skeleton', 'james', 'ivy', 'lewis'
]);
