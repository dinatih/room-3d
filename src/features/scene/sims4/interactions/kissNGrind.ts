import type { LocalMultiActorScene } from '../../../sims4-comparison/wickedWhimsScenes';
import type { SimId } from '../autonomy/simInfo';
import { SIMS_COMMANDS, type SimsKissNGrind } from './commands';
import { isKissNGrindHandContact, type KissNGrindHandContact } from './kissNGrindHands';
export { createKissNGrindHands, type KissNGrindHandsFrame } from './kissNGrindHands';

const WAVE_N_GRIND_OPTIONS = [
  ['Friendly_Dance_1', 'Wave-n-Grind · Danse 1'],
  ['Friendly_Dance_2', 'Wave-n-Grind · Danse 2'],
  ['Friendly_Dance_3', 'Wave-n-Grind · Danse 3'],
  ['Friendly_SlowDance_4', 'Wave-n-Grind · Slow 4'],
  ['B_Friendly_Dance_2', 'Wave-n-Grind · Danse 2 (B)'],
  ['B_Friendly_Dance_3', 'Wave-n-Grind · Danse 3 (B)'],
  ['B_Friendly_SlowDance_4', 'Wave-n-Grind · Slow 4 (B)'],
] as const;
const WAVE_N_GRIND_NAMES = new Set<string>(WAVE_N_GRIND_OPTIONS.map(([id]) => id));

const DANCE_OPTIONS = [
  ['intimate', 'Danse rapprochée'],
  ['Slowdance', 'Slow'],
  ['clubdance', 'Danse de club'],
  ['grinding', 'Danse serrée'],
  ['drunken kiss', 'Danse et baiser'],
  ['Make out Grinding', 'Danse passionnée'],
  ['Dance 6 F', 'Danse ondulée'],
  ...WAVE_N_GRIND_OPTIONS,
] as const;
const KISS_OPTIONS = [
  ['Fore Head Kiss', 'Baiser sur le front'],
  ['Cheek Kiss', 'Baiser sur la joue'],
  ['Deep Gaze Kiss', 'Baiser les yeux dans les yeux'],
  ['Hungry Kiss', 'Baiser passionné'],
  ['Exited Kiss 1', 'Baiser enthousiaste'],
  ['More Kiss 1', 'Utopya · More Kiss 1'],
  ['More Kiss 2', 'Utopya · More Kiss 2'],
  ['More Kiss 3', 'Utopya · More Kiss 3'],
  ['More Kiss 4', 'Utopya · More Kiss 4'],
  ['More Kiss 5', 'Utopya · More Kiss 5'],
  ['More Kiss 6', 'Utopya · More Kiss 6'],
] as const;
const TEASE_OPTIONS = [
  ['friendly', 'Taquinerie'],
  ['Provocative Grind 1', 'Danse provocante'],
] as const;

export const KISS_N_GRIND_OPTIONS = {
  kissNGrindDance: DANCE_OPTIONS,
  kissNGrindKiss: KISS_OPTIONS,
  kissNGrindTease: TEASE_OPTIONS,
} as const;

const ENTRY = 'Get In';
const EXIT = 'Get Out';
const FIGURES = ['Intimate Dance 1 1', 'Intimate Dance 1 2', 'Intimate Dance 1 3', 'Intimate Dance 1 4', 'Intimate Dance 1 5'];
const TEASING = 'Provocative Grind(Friendly Teasing)';
const TEASING_OUTCOMES = ['Success 1', 'Success 2', 'Fails 1', 'Fails 2'].map(outcome => `${TEASING} ${outcome}`);
const SCENES = [
  ENTRY, EXIT, ...FIGURES, ...DANCE_OPTIONS.slice(1).map(([id]) => id), ...KISS_OPTIONS.map(([id]) => id),
  TEASE_OPTIONS[1][0], ...TEASING_OUTCOMES,
];
const PREFIX = 'Kiss-n-Grind · ';
const UTOPYA_PACKS = new Set(['[UTOPYA] Wave-n-Grind Mod a0.1', '[Utopya] More Kiss Animation Pack']);
type Approach = { position: [number, number, number]; yaw: number };
type Actor = LocalMultiActorScene['actors'][number] & { approach?: Approach };
type CatalogScene = Omit<LocalMultiActorScene, 'actors'> & { actors: Actor[] };
export type KissNGrindClip = {
  id: string; label: string; duration: number; actors: [Actor, Actor]; handContacts?: KissNGrindHandContact[];
};
export type KissNGrindCatalog = Map<string, KissNGrindClip>;
export type KissNGrindPlan = { label: string; clips: KissNGrindClip[]; refused: boolean; hasExit: boolean };

export function kissNGrindCatalog(scenes: CatalogScene[]): KissNGrindCatalog | undefined {
  if (!scenes.some(scene => scene.label.startsWith(PREFIX))) return;
  const catalog: KissNGrindCatalog = new Map();
  for (const scene of scenes) {
    const prefix = scene.sourcePackage && UTOPYA_PACKS.has(scene.sourcePackage) ? 'Utopya · ' : PREFIX;
    if (!scene.label.startsWith(prefix)) continue;
    const name = scene.label.slice(prefix.length);
    const [a, b] = scene.actors;
    if (catalog.has(name) || scene.actors.length !== 2 || !Number.isFinite(scene.duration) || scene.duration <= 0
      || a.ticks !== b.ticks || a.duration !== b.duration || scene.duration !== a.duration
      || !scene.actors.every(actor => /^ww-[a-f0-9]{24}$/.test(actor.asset)
        && validApproach(actor) && (!actor.approach || validApproach(actor.approach)))
      || sameGroundPosition(a.approach ?? a, b.approach ?? b)) {
      throw new Error(`Données de scène Kiss-n-Grind invalides · ${scene.label}`);
    }
    const handContacts = scene.contacts?.filter(isKissNGrindHandContact);
    catalog.set(name, { id: scene.id, label: name, duration: scene.duration, actors: [a, b], handContacts });
  }
  for (const name of SCENES) {
    if (!catalog.has(name)) throw new Error(`Scène Kiss-n-Grind manquante · ${name}`);
  }
  return catalog;
}

function validApproach({ position, yaw }: Approach) {
  return position.length === 3 && position.every(Number.isFinite) && Number.isFinite(yaw);
}

function sameGroundPosition(a: Approach, b: Approach) {
  return a.position[0] === b.position[0] && a.position[2] === b.position[2];
}

let loading: Promise<KissNGrindCatalog | undefined> | undefined;
export function loadKissNGrindCatalog() {
  return loading ??= (async () => {
    const packs = await Promise.all(['romance', 'wave-n-grind', 'more-kiss'].map(async name => {
      const response = await fetch(`/animations/sims4/ww/${name}.json`);
      if (name === 'romance' && (response.status === 404 || response.headers.get('content-type')?.includes('text/html'))) return [];
      if (!response.ok) throw new Error(`Catalogue ${name} · HTTP ${response.status}`);
      return await response.json() as CatalogScene[];
    }));
    return kissNGrindCatalog(packs.flat());
  })();
}

type Affinity = { friendship: number; romance: number; disagreement: boolean };
const draw = <T>(pool: readonly T[], random: () => number) => pool[Math.floor(random() * pool.length)];

export function kissNGrindOptions(kind: SimsKissNGrind, affinity: Affinity, manual: boolean): readonly (readonly [string, string])[] {
  const { friendship, romance, disagreement } = affinity;
  const friends = friendship > 0 && !disagreement;
  const romantic = friends && romance > 0;
  if (manual) return KISS_N_GRIND_OPTIONS[kind];
  if (!friends) return [];
  if (kind === 'kissNGrindDance') {
    return romantic ? DANCE_OPTIONS : DANCE_OPTIONS.filter(([id]) =>
      id === 'clubdance' || id === 'Dance 6 F' || id === 'Slowdance' || WAVE_N_GRIND_NAMES.has(id));
  }
  if (kind === 'kissNGrindKiss') {
    return romantic ? KISS_OPTIONS : KISS_OPTIONS.slice(0, 2);
  }
  return romantic ? TEASE_OPTIONS : TEASE_OPTIONS.slice(0, 1);
}

export function planKissNGrind(
  catalog: KissNGrindCatalog, kind: SimsKissNGrind, host: SimId, guest: SimId,
  affinity: Affinity, manual: boolean, variant?: string, random = Math.random,
): KissNGrindPlan | undefined {
  const options = kissNGrindOptions(kind, affinity, manual);
  if (!options.length) return;
  const choice = variant ? options.find(([id]) => id === variant) : draw(options, random);
  if (!choice) throw new Error(`Variante Kiss-n-Grind inconnue · ${variant}`);
  const [id, label] = choice;
  const { friendship, romance, disagreement } = affinity;
  const refused = id === 'friendly' && (disagreement || friendship + romance <= 0);
  const femaleHost = host !== 'dinatih';
  const maleGuest = guest === 'dinatih';
  const names = id === 'intimate' ? [ENTRY, draw(FIGURES, random), EXIT]
    : id === 'friendly' ? [`${TEASING} ${refused ? 'Fails' : 'Success'} ${femaleHost ? 1 : 2}`]
    : [id];
  const clips = names.map(name => {
    const clip = catalog.get(name)!;
    // Keep the authored partner roles when the host and guest reverse them.
    const swap = (id === 'intimate' || id === 'Deep Gaze Kiss' || id === 'Hungry Kiss'
      || WAVE_N_GRIND_NAMES.has(id)
      || ['Slowdance', 'clubdance', 'grinding', 'drunken kiss', 'Make out Grinding'].includes(id))
      ? femaleHost && maleGuest : id === 'Dance 6 F' && !femaleHost;
    if (!swap) return clip;
    return {
      ...clip, actors: [clip.actors[1], clip.actors[0]] satisfies [Actor, Actor],
      handContacts: clip.handContacts?.map(({ actor, targetActor, ...contact }) => ({
        ...contact, actor: targetActor, targetActor: actor,
      })),
    };
  });
  return { label: `${SIMS_COMMANDS[kind]} · ${label}`, clips, refused, hasExit: id === 'intimate' };
}
