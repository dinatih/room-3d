import { SIMS4_PACK_NAMES } from './sims4PackNames';
import excludedDuplicates from './sims4ExcludedDuplicates.json';
import { useEffect, useState } from 'react';
import {
  SIMS4_CATALOG_PATH,
  type Sims4ActorPrefix,
  type Sims4CatalogClip,
  type Sims4CatalogJson,
} from './sims4Types';

export interface Sims4CatalogState {
  clips: Sims4CatalogClip[];
  clipNames: Set<string>;
  multiActorPairs: Record<string, string>;
  clipObjects: Record<string, string[]>;
  categories: Array<{ name: string; count: number }>;
  prefixCounts: Record<Sims4ActorPrefix | 'all', number>;
  loading: boolean;
  error: string | null;
}

function getPackageSource(path: string): string {
  const code = /(?:^|\/)((?:EP|GP|SP|FP)\d+)(?:\/|$)/i.exec(path)?.[1]?.toUpperCase();
  if (code) {
    const name = SIMS4_PACK_NAMES[code];
    return name ? `EA · ${name} (${code})` : `EA · ${code}`;
  }
  return path.startsWith('Data/') ? 'EA · Jeu de base' : 'EA · Autres archives';
}

let cachedCatalogPromise: Promise<Omit<Sims4CatalogState, 'loading' | 'error'>> | null = null;

const EXCLUDED_CLIP_NAMES = new Set<string>(excludedDuplicates);

const EXCLUDED_CATEGORIES = new Set<string>([
  // Bébés / enfants
  'blockconstructiontable',
  'cradleobjectthin',
  'crib',
  'dollhouse',
  'drinksippycup',
  'jointummytime',
  'junglegymboat',
  'kiddiepool',
  'kidsbicycle',
  'kidstent',
  'nestingblocks',
  'playmat',
  'toybox',
  // Vétérinaire (hors interactions chien/chat du quotidien)
  'coneofshame',
  'petexam',
  'petscan',
  'vetpodium',
  'vetvendingemachine',
  // Star Wars / Batuu
  'batuu',
  'datapad',
  'droids',
  'firstorder',
  'lightsabers',
  'sabacc',
  'starship',
  'stormtrooper',
  'supplycrate',
  'trooperblaster',
  // StrangerVille
  'infectedplant',
  'infectioncure',
  'infectionscanner',
  'labdoor',
  'listeningdevice',
  'motherplant',
  'possessed',
  'reactspores',
  'secretlabchemicalanalyzer',
  // Magie / Occulte / Sci-Fi (hors skeletonnpc et humanoidrobot)
  'cauldron',
  'cloningmachine',
  'coffin',
  'crystalhelmet',
  'curses',
  'cursesandblessings',
  'emeticpotion',
  'futurecube',
  'holotables',
  'inventionconstructor',
  'mysticalrelics',
  'potion',
  'potions',
  'rocketship',
  'satellitedish',
  'scrooge',
  'scythe',
  'seancetable',
  'simray',
  'specters',
  'tragicclown',
  'voodoodoll',
  'weathercontroller',
  'witchenergy',
  'witchperks',
  // Mort
  'death',
  'deathbypoison',
  'momentofdeath',
  'teendeath',
  // Industrie / Éco / Déchetterie
  'atmosphericcondenser',
  'civicpolicies',
  'civildesigner',
  'conservationistcareer',
  'dewcollector',
  'dumpster',
  'ecoinspector',
  'fabricationskill',
  'fabricator',
  'junkpile',
  'petitiontorepeal',
  'powergenerator',
  'recycler',
  'repoperson',
  'salvage',
  'salvageelectronic',
  'salvagejunk',
  'salvagekitchen',
  'salvageplumbing',
  'scrappile',
  'solarpanel',
  'trashchute',
  'windturbine',
]);

const EXCLUDED_CLIP_PATTERNS: readonly RegExp[] = [
  /^a2o_bathtub_takeBath_(?:getIn|getOut)_(?:bubbles|jets|mirrored)/i,
  /^a2o_(?:bathtub|showerTub)_soakBath_(?:citrusSoak|frenchLavenderFoamBath|milkHoneyBath|muscleReleaseSoak|rosePetalSoak)_/i,
  /^a2o_bathtub_mudBath_(?:fallSleep|idle_(?:breath|deepBreath|neckRoll|shoulderRoll)|playingWith0[1-3])_x$/i,
  /^a2o_gardening_weedVacuum_/i,
  /^a2a_soc_T_askToHoldInfant_/i,
  /^a2[ao]_massageChair_(?:manicure|pedicure)_/i,
];

function isExcludedCatalogClip(name: string, category: string): boolean {
  return (
    EXCLUDED_CATEGORIES.has(category) ||
    EXCLUDED_CLIP_NAMES.has(name) ||
    EXCLUDED_CLIP_PATTERNS.some((pattern) => pattern.test(name))
  );
}

export function loadSims4Catalog(): Promise<Omit<Sims4CatalogState, 'loading' | 'error'>> {
  if (cachedCatalogPromise) return cachedCatalogPromise;
  cachedCatalogPromise = fetch(SIMS4_CATALOG_PATH)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(
          `Catalogue introuvable (${res.status}). Générez-le via : python3 scripts/sims4_pipeline/build_sims4_catalog.py`
        );
      }
      const raw = (await res.json()) as Sims4CatalogJson;
      const prefixCounts: Record<Sims4ActorPrefix | 'all', number> = {
        all: 0,
        a: 0,
        a2a: 0,
        a2o: 0,
      };
      const categoryCounts = new Map<string, number>();
      const sources = raw.packages.map(getPackageSource);
      const clips: Sims4CatalogClip[] = [];
      for (const row of raw.clips) {
        const category = raw.categories[row[2]] ?? 'other';
        if (isExcludedCatalogClip(row[0], category)) continue;
        const prefix = raw.prefixes[row[1]] ?? 'a';
        prefixCounts.all += 1;
        prefixCounts[prefix] = (prefixCounts[prefix] ?? 0) + 1;
        categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
        clips.push({
          name: row[0],
          source: sources[row[5]] ?? 'Source inconnue',
          prefix,
          category,
          ticks: row[3],
          duration: row[4],
        });
      }
      const categories = raw.categories
        .map((name) => ({
          name,
          count: categoryCounts.get(name) ?? 0,
        }))
        .filter((entry) => entry.count > 0);
      const clipNames = new Set(clips.map((c) => c.name));
      return {
        clips,
        clipNames,
        multiActorPairs: raw.multiActorPairs ?? {},
        clipObjects: raw.clipObjects ?? {},
        categories,
        prefixCounts,
      };
    })
    .catch((err) => {
      cachedCatalogPromise = null;
      throw err;
    });
  return cachedCatalogPromise;
}

export function useSims4Catalog(enabled = true): Sims4CatalogState {
  const [state, setState] = useState<Sims4CatalogState>({
    clips: [],
    clipNames: new Set(),
    multiActorPairs: {},
    clipObjects: {},
    categories: [],
    prefixCounts: { all: 0, a: 0, a2a: 0, a2o: 0 },
    loading: enabled,
    error: null,
  });

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setState((prev) => ({ ...prev, loading: true, error: null }));
    loadSims4Catalog()
      .then((data) => {
        if (!alive) return;
        setState({ ...data, loading: false, error: null });
      })
      .catch((err) => {
        if (!alive) return;
        setState((prev) => ({
          ...prev,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        }));
      });
    return () => {
      alive = false;
    };
  }, [enabled]);

  return state;
}
