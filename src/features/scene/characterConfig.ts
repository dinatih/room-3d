import { type LaraVariant } from './LaraVariants';
import { SIMS4_EXTRA_PRESETS } from '../sims4-comparison/sims4Characters';
import { SIMS4_LUCIA_GLB_PATH, SIMS4_LUCIA_HEIGHT_CM } from '../sims4-comparison/sims4Lucia';
import { SIMS4_MARISSA_GLB_PATH, SIMS4_MARISSA_HEIGHT_CM } from '../sims4-comparison/sims4Marissa';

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

export const SIMS4_STANDARD: CharacterConfig = {
  id: 'simsa', name: 'Simsa', emoji: '💎', color: '#22c55e',
  path: 'models/sims4_real_sim.glb', pos: [0, 0, 0], rot: 0, height: 184.3, isLara: true,
};

export const CHARACTERS: CharacterConfig[] = [
  SIMS4_STANDARD,
  { id: 'dinatih',      name: 'Dinatih',      emoji: '🍫', color: '#357abd', path: 'models/dinatih_everyday.glb',                                      pos: [0, 0, 0], rot: 0, height: 181.0,                   isLara: true },
  { id: 'marissa-sim',  name: 'Marissa Sim',  emoji: '💇‍♀️', color: '#ff6b9d', path: SIMS4_MARISSA_GLB_PATH.replace(/^\//, ''),                       pos: [0, 0, 0], rot: 0, height: SIMS4_MARISSA_HEIGHT_CM, isLara: true },
  { id: 'rosanna-sim',  name: SIMS4_EXTRA_PRESETS.rosanna.label,  emoji: '🏀', color: '#ff8844', path: SIMS4_EXTRA_PRESETS.rosanna.glbPath.replace(/^\//, ''),  pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.rosanna.height,  isLara: true },
  { id: 'delphina-sim', name: SIMS4_EXTRA_PRESETS.delphina.label, emoji: '🐕️', color: '#00ff88', path: SIMS4_EXTRA_PRESETS.delphina.glbPath.replace(/^\//, ''), pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.delphina.height, isLara: true },
  { id: 'cha-sim',      name: SIMS4_EXTRA_PRESETS.cha.label,      emoji: '🦸', color: '#00ccff', path: SIMS4_EXTRA_PRESETS.cha.glbPath.replace(/^\//, ''),      pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.cha.height,      isLara: true },
  { id: 'sabira-sim',   name: SIMS4_EXTRA_PRESETS.sabira.label,   emoji: '🌸', color: '#ffff44', path: SIMS4_EXTRA_PRESETS.sabira.glbPath.replace(/^\//, ''),   pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.sabira.height,   isLara: true },
  { id: 'sara-sim',     name: SIMS4_EXTRA_PRESETS.sara.label,     emoji: '🧗‍♀️', color: '#ff4444', path: SIMS4_EXTRA_PRESETS.sara.glbPath.replace(/^\//, ''),     pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.sara.height,     isLara: true },
  { id: 'helena-sim',   name: SIMS4_EXTRA_PRESETS.helena.label,   emoji: '🐆', color: '#f39c12', path: SIMS4_EXTRA_PRESETS.helena.glbPath.replace(/^\//, ''),   pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.helena.height,   isLara: true },
  { id: 'lucia-sim',    name: 'Lucia Sim',    emoji: '🌴', color: '#ff7675', path: SIMS4_LUCIA_GLB_PATH.replace(/^\//, ''),                          pos: [0, 0, 0], rot: 0, height: SIMS4_LUCIA_HEIGHT_CM,   isLara: true },
  { id: 'inyeong-sim',  name: SIMS4_EXTRA_PRESETS.inyeong.label,  emoji: '🇰🇷', color: '#e11d48', path: SIMS4_EXTRA_PRESETS.inyeong.glbPath.replace(/^\//, ''),  pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.inyeong.height,  isLara: true },
  { id: 'angelina-sim', name: SIMS4_EXTRA_PRESETS.angelina.label, emoji: '💙', color: '#0088ff', path: SIMS4_EXTRA_PRESETS.angelina.glbPath.replace(/^\//, ''), pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.angelina.height, isLara: true },
  { id: 'sandra-sim',   name: SIMS4_EXTRA_PRESETS.sandra.label,   emoji: '🔥', color: '#dc2626', path: SIMS4_EXTRA_PRESETS.sandra.glbPath.replace(/^\//, ''),   pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.sandra.height,   isLara: true },
  { id: 'safa-sim',     name: SIMS4_EXTRA_PRESETS.safa.label,     emoji: '🏜️', color: '#d6c3a1', path: SIMS4_EXTRA_PRESETS.safa.glbPath.replace(/^\//, ''),     pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.safa.height,     isLara: true },
  { id: 'rajaa-sim',    name: SIMS4_EXTRA_PRESETS.rajaa.label,    emoji: '🪖', color: '#4b5320', path: SIMS4_EXTRA_PRESETS.rajaa.glbPath.replace(/^\//, ''),    pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.rajaa.height,    isLara: true },
  { id: 'lgbta-sim',    name: SIMS4_EXTRA_PRESETS.lgbta.label,    emoji: '🏳️‍🌈', color: '#ff00cc', path: SIMS4_EXTRA_PRESETS.lgbta.glbPath.replace(/^\//, ''),    pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.lgbta.height,    isLara: true },
  { id: 'romana-sim',   name: SIMS4_EXTRA_PRESETS.romana.label,   emoji: '🍷', color: '#800020', path: SIMS4_EXTRA_PRESETS.romana.glbPath.replace(/^\//, ''),   pos: [0, 0, 0], rot: 0, height: SIMS4_EXTRA_PRESETS.romana.height,   isLara: true },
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

/** PNJ en mode exploration autonome (scénarios et vie quotidienne) */
export const AUTONOMOUS_NPC_IDS = new Set(CHARACTERS.map(c => c.id));
