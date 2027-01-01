import type { LocalMultiActorScene } from '../../../sims4-comparison/wickedWhimsScenes';
import type { SimId } from '../autonomy/simInfo';
import { SIMS_COMMANDS, type SimsKissNGrind } from './commands';
import { isKissNGrindHandContact, type KissNGrindHandContact } from './kissNGrindHands';
export { createKissNGrindHands, type KissNGrindHandsFrame } from './kissNGrindHands';

const DANCE_OPTIONS = [
  ['intimate', 'Danse rapprochée'],
  ['Slowdance', 'Slow'],
  ['clubdance', 'Danse de club'],
  ['grinding', 'Danse serrée'],
  ['drunken kiss', 'Danse et baiser'],
  ['Make out Grinding', 'Danse passionnée'],
  ['Dance 6 F', 'Danse ondulée'],
] as const;
const KISS_OPTIONS = [
  ['Fore Head Kiss', 'Baiser sur le front'],
  ['Cheek Kiss', 'Baiser sur la joue'],
  ['Deep Gaze Kiss', 'Baiser les yeux dans les yeux'],
  ['Hungry Kiss', 'Baiser passionné'],
  ['Exited Kiss 1', 'Baiser enthousiaste'],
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
type Actor = LocalMultiActorScene['actors'][number];
export type KissNGrindClip = {
  id: string; label: string; duration: number; actors: [Actor, Actor]; handContacts?: KissNGrindHandContact[];
};
export type KissNGrindCatalog = Map<string, KissNGrindClip>;
export type KissNGrindPlan = { label: string; clips: KissNGrindClip[]; refused: boolean; hasExit: boolean };

export function kissNGrindCatalog(scenes: LocalMultiActorScene[]): KissNGrindCatalog | undefined {
  const pack = scenes.filter(scene => scene.label.startsWith(PREFIX));
  if (!pack.length) return;
  const catalog: KissNGrindCatalog = new Map();
  for (const scene of pack) {
    const name = scene.label.slice(PREFIX.length);
    const [a, b] = scene.actors;
    if (catalog.has(name) || scene.actors.length !== 2 || !Number.isFinite(scene.duration) || scene.duration <= 0
      || a.ticks !== b.ticks || a.duration !== b.duration || scene.duration !== a.duration
      || !scene.actors.every(actor => /^ww-[a-f0-9]{24}$/.test(actor.asset) && actor.position.length === 3
        && actor.position.every(Number.isFinite) && Number.isFinite(actor.yaw))
      || a.position[0] === b.position[0] && a.position[2] === b.position[2]) {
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

let loading: Promise<KissNGrindCatalog | undefined> | undefined;
export function loadKissNGrindCatalog() {
  return loading ??= (async () => {
    const response = await fetch('/animations/sims4/cache/ww/romance.json');
    if (response.status === 404 || response.headers.get('content-type')?.includes('text/html')) return;
    if (!response.ok) throw new Error(`Catalogue Kiss-n-Grind · HTTP ${response.status}`);
    return kissNGrindCatalog(await response.json());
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
    return romantic ? DANCE_OPTIONS : DANCE_OPTIONS.filter(([id]) => id === 'clubdance' || id === 'Dance 6 F' || id === 'Slowdance');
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
    // These ASM states reuse a pair with the actor roles reversed.
    const swap = (id === 'intimate' || id === 'Deep Gaze Kiss' || id === 'Hungry Kiss'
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
