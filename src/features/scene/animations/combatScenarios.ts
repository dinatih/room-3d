import { MULTI_ACTOR_ANIMATIONS, getMultiActorAnimationDef, type MultiActorAnimationDef } from './multiActorAnimations';
import { MILEY_HUG_DEFINITIONS } from './mileyHugManifest';

export type CombatPhase = 'standoff' | 'sparring' | 'exchange' | 'throw' | 'ko';
export type CombatStyle = 'sparring' | 'duel' | 'brawl' | 'generated';

export interface CombatMultiActorMeta {
  multiActorId: string;
  phase: CombatPhase;
  /** Role holding advantage / standing at the end of the authored clip. */
  winner: 'A' | 'B' | 'neutral';
  endsOnGround: boolean;
  /** Relative HP impact (0..3). */
  damage: 0 | 1 | 2 | 3;
  intensity: 1 | 2 | 3;
  label: string;
}

export interface CombatStep {
  id: string;
  kind: 'multi-actor' | 'recovery';
  phase: CombatPhase | 'recovery';
  label: string;
  multiActorId?: string;
  animA: string;
  animB: string;
  offsetB: [number, number, number];
  rotB: number;
  swapRoles: boolean;
  duration: number;
  hpAfter: [number, number];
  damageTo: 0 | 1 | null;
  damage: number;
}

export interface CombatScenario {
  id: string;
  label: string;
  description: string;
  style: CombatStyle;
  steps: CombatStep[];
  totalDuration: number;
  winner: 0 | 1 | 'draw';
}

export interface CombatBeatSpec {
  multiActorId: string;
  swapRoles?: boolean;
  /** Optional explicit damage override (0..100). */
  damage?: number;
}

export interface GenerateCombatOptions {
  seed?: number;
  maxHp?: number;
  minExchanges?: number;
  maxExchanges?: number;
  allowThrows?: boolean;
  allowKo?: boolean;
  preferredWinner?: 0 | 1;
}

export const COMBAT_GETUP_CLIPS = [
  'miley-armature-g1-getup-kip-up',
  'miley-armature-g2-getup-handstand-kip-up',
] as const;

export const COMBAT_TAUNT_CLIPS = [
  'miley-armature-taunt-chest-pound',
  'miley-armature-16-taunt-beside-opponent',
  'miley-armature-invite-fight',
] as const;

export const COMBAT_DEFEAT_CLIP = 'miley-armature-lose-shout';

const MILEY_DURATIONS = new Map(MILEY_HUG_DEFINITIONS.map(def => [def.id, def.duration]));

function clipDuration(id: string): number {
  const duration = MILEY_DURATIONS.get(id);
  if (duration === undefined) {
    throw new Error(`Clip de combat introuvable dans MILEY_HUG_DEFINITIONS : ${id}`);
  }
  return duration;
}

export const MILEY_COMBAT_MULTI_ACTORS: readonly CombatMultiActorMeta[] = [
  { multiActorId: 'p2', phase: 'standoff', winner: 'neutral', endsOnGround: false, damage: 0, intensity: 1, label: 'Face-à-face & provocation' },
  { multiActorId: 's1', phase: 'sparring', winner: 'neutral', endsOnGround: false, damage: 1, intensity: 1, label: 'Sparring poings' },
  { multiActorId: 's2', phase: 'sparring', winner: 'neutral', endsOnGround: false, damage: 1, intensity: 1, label: 'Kicks & esquive' },
  { multiActorId: 's3', phase: 'sparring', winner: 'neutral', endsOnGround: false, damage: 1, intensity: 1, label: 'Kicks retournés & esquive' },
  { multiActorId: 's4', phase: 'sparring', winner: 'neutral', endsOnGround: false, damage: 1, intensity: 1, label: 'Doubles kicks' },
  { multiActorId: 's5', phase: 'sparring', winner: 'neutral', endsOnGround: false, damage: 1, intensity: 1, label: 'Kick bloqué' },
  { multiActorId: 'd1', phase: 'sparring', winner: 'neutral', endsOnGround: false, damage: 1, intensity: 1, label: 'Blocage & esquive latérale' },
  { multiActorId: 'd4', phase: 'sparring', winner: 'neutral', endsOnGround: false, damage: 1, intensity: 1, label: 'Snap kick & roulade arrière' },
  { multiActorId: 'h1', phase: 'exchange', winner: 'B', endsOnGround: false, damage: 2, intensity: 2, label: 'Enchaînement de poings' },
  { multiActorId: 'h2', phase: 'exchange', winner: 'A', endsOnGround: false, damage: 1, intensity: 2, label: 'Side kicks & esquive' },
  { multiActorId: 'h4', phase: 'exchange', winner: 'A', endsOnGround: false, damage: 2, intensity: 2, label: 'Rising kick & chancellement' },
  { multiActorId: 't1', phase: 'throw', winner: 'B', endsOnGround: true, damage: 2, intensity: 3, label: 'Suplex' },
  { multiActorId: 't3', phase: 'throw', winner: 'B', endsOnGround: true, damage: 2, intensity: 3, label: 'Projection d’épaule' },
  { multiActorId: 't4', phase: 'throw', winner: 'B', endsOnGround: true, damage: 2, intensity: 3, label: 'Coup de genou & slam' },
  { multiActorId: 't5', phase: 'throw', winner: 'A', endsOnGround: true, damage: 2, intensity: 3, label: 'Clé de tête & amenée au sol' },
  { multiActorId: 'p1', phase: 'ko', winner: 'B', endsOnGround: true, damage: 3, intensity: 3, label: 'Poussée & KO' },
  { multiActorId: 'b1', phase: 'ko', winner: 'B', endsOnGround: true, damage: 3, intensity: 3, label: 'Flip arrière & KO' },
  { multiActorId: 'f2', phase: 'ko', winner: 'A', endsOnGround: true, damage: 3, intensity: 3, label: 'Direct & KO au sol' },
  { multiActorId: 'ko1', phase: 'ko', winner: 'B', endsOnGround: true, damage: 3, intensity: 3, label: 'Uppercut KO' },
  { multiActorId: 'ko2', phase: 'ko', winner: 'A', endsOnGround: true, damage: 3, intensity: 3, label: 'Hood kicks KO' },
  { multiActorId: 'ko3', phase: 'ko', winner: 'A', endsOnGround: true, damage: 3, intensity: 3, label: 'Hammer fist KO' },
];

const COMBAT_META_BY_ID = new Map(MILEY_COMBAT_MULTI_ACTORS.map(meta => [meta.multiActorId, meta]));

const DAMAGE_POINTS: Record<CombatMultiActorMeta['damage'], number> = {
  0: 0,
  1: 12,
  2: 24,
  3: 40,
};

function requireCombatMultiActor(multiActorId: string): { meta: CombatMultiActorMeta; def: MultiActorAnimationDef } {
  const meta = COMBAT_META_BY_ID.get(multiActorId);
  const def = getMultiActorAnimationDef(multiActorId);
  if (!meta || !def || !def.isCombat) {
    throw new Error(`MultiActor de combat Miley inconnu ou invalide : ${multiActorId}`);
  }
  return { meta, def };
}

/** Verify all declared combat metas map to real combat entries in MULTI_ACTOR_ANIMATIONS. */
export function getCombatMultiActorMeta(multiActorId: string): CombatMultiActorMeta | undefined {
  return COMBAT_META_BY_ID.get(multiActorId);
}

export function getAllCombatMultiActorMetas(phase?: CombatPhase): readonly CombatMultiActorMeta[] {
  return phase ? MILEY_COMBAT_MULTI_ACTORS.filter(meta => meta.phase === phase) : MILEY_COMBAT_MULTI_ACTORS;
}

export function getAvailableCombatMultiActorIds(): string[] {
  return MULTI_ACTOR_ANIMATIONS.filter(def => def.isCombat && COMBAT_META_BY_ID.has(def.id)).map(def => def.id);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length)];
}

/** Build a combat step list with consistent HP tracking and automatic kip-up recoveries. */
export function buildCombatScenario(
  id: string,
  label: string,
  description: string,
  style: CombatStyle,
  beats: readonly CombatBeatSpec[],
  maxHp = 100,
): CombatScenario {
  if (!beats.length) {
    throw new Error(`Scénario de combat vide : ${id}`);
  }
  const hp: [number, number] = [maxHp, maxHp];
  const steps: CombatStep[] = [];
  let winner: 0 | 1 | 'draw' = 'draw';

  beats.forEach((beat, index) => {
    const { meta, def } = requireCombatMultiActor(beat.multiActorId);
    const swapRoles = Boolean(beat.swapRoles);
    const animA = swapRoles ? def.animB : def.animA;
    const animB = swapRoles ? def.animA : def.animB;
    const rawDamage = beat.damage ?? DAMAGE_POINTS[meta.damage];

    let damageTo: 0 | 1 | null = null;
    if (meta.winner === 'A') {
      damageTo = swapRoles ? 0 : 1;
    } else if (meta.winner === 'B') {
      damageTo = swapRoles ? 1 : 0;
    } else if (rawDamage > 0) {
      damageTo = index % 2 === 0 ? 1 : 0;
    }

    if (damageTo !== null && rawDamage > 0) {
      hp[damageTo] = meta.phase === 'ko'
        ? 0
        : Math.max(0, hp[damageTo] - rawDamage);
    }

    const isLast = index === beats.length - 1;
    steps.push({
      id: `${id}-step-${index}-${meta.multiActorId}`,
      kind: 'multi-actor',
      phase: meta.phase,
      label: meta.label,
      multiActorId: meta.multiActorId,
      animA,
      animB,
      offsetB: def.offsetB ? [...def.offsetB] : [0, 0, 0],
      rotB: def.rotB ?? 0,
      swapRoles,
      duration: def.duration,
      hpAfter: [hp[0], hp[1]],
      damageTo,
      damage: damageTo !== null ? rawDamage : 0,
    });

    if (meta.phase === 'ko' && damageTo !== null) {
      winner = damageTo === 0 ? 1 : 0;
    }

    // Insert a solo kip-up + taunt transition when a fighter is grounded mid-fight.
    if (meta.endsOnGround && !isLast && damageTo !== null && hp[damageTo] > 0) {
      const getupClip = COMBAT_GETUP_CLIPS[index % COMBAT_GETUP_CLIPS.length];
      const tauntClip = COMBAT_TAUNT_CLIPS[index % COMBAT_TAUNT_CLIPS.length];
      const recoveryDuration = Math.min(clipDuration(getupClip), clipDuration(tauntClip), 4.2);
      steps.push({
        id: `${id}-recovery-${index}`,
        kind: 'recovery',
        phase: 'recovery',
        label: 'Relevé & provocation',
        animA: damageTo === 0 ? getupClip : tauntClip,
        animB: damageTo === 1 ? getupClip : tauntClip,
        offsetB: [0, 0, 120],
        rotB: Math.PI,
        swapRoles: false,
        duration: recoveryDuration,
        hpAfter: [hp[0], hp[1]],
        damageTo: null,
        damage: 0,
      });
    }
  });

  if (winner === 'draw' && hp[0] !== hp[1]) {
    winner = hp[0] > hp[1] ? 0 : 1;
  }

  return {
    id,
    label,
    description,
    style,
    steps,
    totalDuration: steps.reduce((sum, step) => sum + step.duration, 0),
    winner,
  };
}

export const COMBAT_PRESETS: readonly CombatScenario[] = [
  buildCombatScenario(
    'sparring_amical',
    'Sparring amical',
    'Face-à-face puis échanges techniques contrôlés sans KO.',
    'sparring',
    [
      { multiActorId: 'p2' },
      { multiActorId: 's1' },
      { multiActorId: 's2', swapRoles: true },
      { multiActorId: 's5' },
      { multiActorId: 'd1', swapRoles: true },
      { multiActorId: 's4' },
    ],
  ),
  buildCombatScenario(
    'duel_technique',
    'Duel technique',
    'Montée en intensité avec kicks, projection d’épaule, relevé acrobatique et uppercut final.',
    'duel',
    [
      { multiActorId: 'p2' },
      { multiActorId: 's3' },
      { multiActorId: 'd4', swapRoles: true },
      { multiActorId: 'h2' },
      { multiActorId: 't3', swapRoles: true },
      { multiActorId: 'h4', swapRoles: true },
      { multiActorId: 'ko1' },
    ],
  ),
  buildCombatScenario(
    'bagarre_intense',
    'Bagarre intense',
    'Échanges lourds, suplex, slam au sol et KO par flip arrière.',
    'brawl',
    [
      { multiActorId: 'p2' },
      { multiActorId: 'h1' },
      { multiActorId: 't1', swapRoles: true },
      { multiActorId: 't4' },
      { multiActorId: 'b1' },
    ],
  ),
];

export function getCombatPreset(id?: string): CombatScenario | undefined {
  return id ? COMBAT_PRESETS.find(preset => preset.id === id) : undefined;
}

/** Generate a 4-act semi-scripted combat sequence driven by fighter HP and alternating roles. */
export function generateCombatScenario(options: GenerateCombatOptions = {}): CombatScenario {
  const seed = options.seed ?? Math.floor(Math.random() * 0xFFFFFFFF);
  const rng = mulberry32(seed);
  const maxHp = options.maxHp ?? 100;
  const minExchanges = options.minExchanges ?? 2;
  const maxExchanges = options.maxExchanges ?? 4;
  const allowThrows = options.allowThrows ?? true;
  const allowKo = options.allowKo ?? true;

  const sparringPool = getAllCombatMultiActorMetas('sparring');
  const exchangePool = getAllCombatMultiActorMetas('exchange');
  const throwPool = getAllCombatMultiActorMetas('throw');
  const koPool = getAllCombatMultiActorMetas('ko');

  const beats: CombatBeatSpec[] = [];
  const used = new Set<string>();
  const pickFresh = (pool: readonly CombatMultiActorMeta[]): CombatMultiActorMeta => {
    const fresh = pool.filter(meta => !used.has(meta.multiActorId));
    const chosen = pick(fresh.length ? fresh : pool, rng);
    used.add(chosen.multiActorId);
    return chosen;
  };

  // Act 1: standoff
  beats.push({ multiActorId: 'p2', swapRoles: rng() > 0.5 });

  // Act 2: sparring warm-up
  const sparringCount = rng() > 0.45 ? 2 : 1;
  for (let i = 0; i < sparringCount; i++) {
    const meta = pickFresh(sparringPool);
    beats.push({ multiActorId: meta.multiActorId, swapRoles: i % 2 === 1 });
  }

  // Act 3: escalation (exchanges & throws)
  const hp: [number, number] = [maxHp, maxHp];
  const exchangeCount = minExchanges + Math.floor(rng() * (Math.max(minExchanges, maxExchanges) - minExchanges + 1));
  for (let i = 0; i < exchangeCount; i++) {
    const useThrow = allowThrows && rng() > 0.55;
    const meta = pickFresh(useThrow ? throwPool : exchangePool);
    const swapRoles = rng() > 0.5;
    const target: 0 | 1 = meta.winner === 'A'
      ? (swapRoles ? 0 : 1)
      : (swapRoles ? 1 : 0);
    const dmg = DAMAGE_POINTS[meta.damage];
    hp[target] = Math.max(10, hp[target] - dmg);
    beats.push({ multiActorId: meta.multiActorId, swapRoles, damage: dmg });
  }

  // Act 4: finisher KO
  if (allowKo) {
    const meta = pickFresh(koPool);
    const loser: 0 | 1 = options.preferredWinner !== undefined
      ? (options.preferredWinner === 0 ? 1 : 0)
      : hp[0] <= hp[1] ? 0 : 1;
    // Align multiActor winner with the intended survivor.
    const naturalLoser: 0 | 1 = meta.winner === 'A' ? 1 : 0;
    const swapRoles = naturalLoser !== loser;
    beats.push({ multiActorId: meta.multiActorId, swapRoles });
  }

  return buildCombatScenario(
    `generated-${seed.toString(16)}`,
    'Combat généré',
    `Séquence semi-scénarisée (${beats.length} échanges, seed #${seed.toString(16).slice(0, 6)}).`,
    'generated',
    beats,
    maxHp,
  );
}

/** Convert a combat scenario into flat multiActor clips for Studio multi-actor playback. */
export function combatScenarioToMultiActorClips(scenario: CombatScenario): MultiActorAnimationDef[] {
  return scenario.steps.map(step => ({
    id: step.id,
    label: step.label,
    icon: step.phase === 'ko' ? '😵' : step.phase === 'recovery' ? '🔄' : step.phase === 'throw' ? '🤼' : '🥊',
    isCombat: true,
    animA: step.animA,
    animB: step.animB,
    offsetB: step.offsetB,
    rotB: step.rotB,
    duration: step.duration,
  }));
}
