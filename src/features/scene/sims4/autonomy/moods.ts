import type { StudioSimId } from './simInfo';

export type SimsEmotion = 'fine' | 'happy' | 'tense' | 'energized';

export const SIMS_EMOTION_LABELS: Record<SimsEmotion, string> = {
  fine: 'Normal',
  happy: 'Heureux',
  tense: 'Tendu',
  energized: 'Énergisé',
};

export const SIMS_MOODS = {
  satisfied: { label: 'Satisfait', cause: 'Repas terminé', emotion: 'happy', weight: 2, durationMinutes: 60 },
  relaxed: { label: 'Détendu', cause: 'Repos terminé', emotion: 'happy', weight: 1, durationMinutes: 60 },
  upset: { label: 'Contrarié', cause: 'Trajet abandonné', emotion: 'tense', weight: 2, durationMinutes: 60 },
  comforted: { label: 'Réconforté', cause: 'Câlin de réconfort', emotion: 'happy', weight: 3, durationMinutes: 60 },
  exercised: { label: 'Après l’effort', cause: 'Yoga ou danse terminé', emotion: 'energized', weight: 2, durationMinutes: 60 },
  massaged: { label: 'Détendu', cause: 'Massage des épaules', emotion: 'happy', weight: 2, durationMinutes: 60 },
  recovered: { label: 'Revigoré', cause: 'Massage des jambes', emotion: 'energized', weight: 3, durationMinutes: 90 },
} as const satisfies Record<string, {
  label: string;
  cause: string;
  emotion: Exclude<SimsEmotion, 'fine'>;
  weight: number;
  durationMinutes: number;
}>;

export type SimsMoodKind = keyof typeof SIMS_MOODS;
export type SimsBuff = { kind: SimsMoodKind; until: number; weight: number };
export type SimsMoods = Partial<Record<StudioSimId, SimsBuff[]>>;

const QUIET_LEISURE = new Set(['lounge', 'cup', 'chair', 'mirror', 'living', 'computer']);
const ACTIVE_LEISURE = new Set(['garden', 'social']);

export function activeBuffs(buffs: readonly SimsBuff[] | undefined, minutes: number): SimsBuff[] {
  if (!buffs?.length) return [];
  return buffs.filter(buff => buff.until > minutes);
}

export function hasActiveBuff(buffs: readonly SimsBuff[] | undefined, kind: SimsMoodKind, minutes: number): boolean {
  return activeBuffs(buffs, minutes).some(buff => buff.kind === kind);
}

export function dominantEmotion(buffs: readonly SimsBuff[] | undefined, minutes: number): { emotion: SimsEmotion; score: number } {
  const current = activeBuffs(buffs, minutes);
  if (!current.length) return { emotion: 'fine', score: 0 };
  const scores = new Map<Exclude<SimsEmotion, 'fine'>, { total: number; latest: number }>();
  for (const buff of current) {
    const emotion = SIMS_MOODS[buff.kind].emotion;
    const prev = scores.get(emotion);
    scores.set(emotion, {
      total: (prev?.total ?? 0) + buff.weight,
      latest: Math.max(prev?.latest ?? 0, buff.until),
    });
  }
  let best: { emotion: SimsEmotion; score: number; latest: number } = { emotion: 'fine', score: 0, latest: 0 };
  for (const [emotion, { total, latest }] of scores) {
    if (total > best.score || (total === best.score && latest > best.latest)) {
      best = { emotion, score: total, latest };
    }
  }
  return { emotion: best.emotion, score: best.score };
}

export function activeSimsMood(buffs: readonly SimsBuff[] | undefined, minutes: number): SimsBuff | undefined {
  const current = activeBuffs(buffs, minutes);
  if (!current.length) return undefined;
  return current.reduce((best, buff) =>
    buff.weight > best.weight || (buff.weight === best.weight && buff.until > best.until) ? buff : best);
}

export function createSimsMoods(clock: () => number, onChange: (moods: SimsMoods) => void) {
  let moods: SimsMoods = {};
  return {
    snapshot: () => moods,
    restore(snapshot: SimsMoods) {
      moods = Object.fromEntries(
        Object.entries(snapshot).map(([actor, buffs]) => [actor, buffs ? buffs.map(buff => ({ ...buff })) : undefined]),
      ) as SimsMoods;
      onChange(moods);
    },
    set(actor: StudioSimId, kind: SimsMoodKind) {
      const now = clock();
      const def = SIMS_MOODS[kind];
      const next = activeBuffs(moods[actor], now).filter(buff => buff.kind !== kind);
      next.push({ kind, until: now + def.durationMinutes, weight: def.weight });
      moods = { ...moods, [actor]: next };
      onChange(moods);
    },
    remove(actor: StudioSimId, kind: SimsMoodKind) {
      const current = activeBuffs(moods[actor], clock());
      const next = current.filter(buff => buff.kind !== kind);
      if (next.length === (moods[actor]?.length ?? 0)) return;
      moods = { ...moods, [actor]: next.length ? next : undefined };
      onChange(moods);
    },
    buffs(actor: StudioSimId): SimsBuff[] {
      return activeBuffs(moods[actor], clock());
    },
    has(actor: StudioSimId, kind: SimsMoodKind): boolean {
      return hasActiveBuff(moods[actor], kind, clock());
    },
    emotion(actor: StudioSimId): { emotion: SimsEmotion; score: number } {
      return dominantEmotion(moods[actor], clock());
    },
    leisureOrder<T extends string>(actor: StudioSimId, activities: readonly T[], chairId = 'chair') {
      const { emotion } = dominantEmotion(moods[actor], clock());
      if (emotion === 'fine') return activities;
      const isQuiet = (activity: T) => activity === chairId || QUIET_LEISURE.has(activity);
      const isLeisure = (activity: T) => isQuiet(activity) || ACTIVE_LEISURE.has(activity);
      const prefersQuiet = emotion !== 'energized';
      const leisure = activities.filter(isLeisure).sort((a, b) =>
        Number(isQuiet(b) === prefersQuiet) - Number(isQuiet(a) === prefersQuiet));
      let index = 0;
      return activities.map(activity => isLeisure(activity) ? leisure[index++] : activity);
    },
  };
}

export type SimsMoodState = ReturnType<typeof createSimsMoods>;
