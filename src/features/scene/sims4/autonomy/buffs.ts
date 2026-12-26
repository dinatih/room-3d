import type { SimId } from './simInfo';
import type { Motive, Motives } from './life';

export type Emotion = 'fine' | 'happy' | 'tense' | 'uncomfortable' | 'energized';

export const EMOTION_LABELS: Record<Emotion, string> = {
  fine: 'Normal',
  happy: 'Heureux',
  tense: 'Tendu',
  uncomfortable: 'Mal à l’aise',
  energized: 'Énergisé',
};

export const BUFF_DEFINITIONS = {
  satisfied: { label: 'Satisfait', cause: 'Repas terminé', emotion: 'happy', weight: 2, durationMinutes: 60 },
  relaxed: { label: 'Détendu', cause: 'Repos terminé', emotion: 'happy', weight: 1, durationMinutes: 60 },
  upset: { label: 'Contrarié', cause: 'Trajet abandonné', emotion: 'tense', weight: 2, durationMinutes: 60 },
  comforted: { label: 'Réconforté', cause: 'Câlin de réconfort', emotion: 'happy', weight: 3, durationMinutes: 60 },
  exercised: { label: 'Après l’effort', cause: 'Yoga ou danse terminé', emotion: 'energized', weight: 2, durationMinutes: 60 },
  massaged: { label: 'Détendu', cause: 'Massage des épaules', emotion: 'happy', weight: 2, durationMinutes: 60 },
  recovered: { label: 'Revigoré', cause: 'Massage des jambes', emotion: 'energized', weight: 3, durationMinutes: 90 },
  full_bladder: { label: 'Vessie pleine', cause: 'Besoin pressant d’aller aux toilettes', emotion: 'uncomfortable', weight: 3, durationMinutes: 60 },
  hungry: { label: 'Affamé', cause: 'Besoin de manger', emotion: 'uncomfortable', weight: 2, durationMinutes: 60 },
  exhausted: { label: 'Épuisé', cause: 'Besoin de dormir', emotion: 'uncomfortable', weight: 3, durationMinutes: 60 },
  bored: { label: 'Ennuyé', cause: 'Manque de divertissement', emotion: 'tense', weight: 2, durationMinutes: 60 },
  lonely: { label: 'Solitaire', cause: 'Besoin de compagnie', emotion: 'tense', weight: 2, durationMinutes: 60 },
  grimy: { label: 'Sale', cause: 'Besoin d’une douche ou d’un bain', emotion: 'uncomfortable', weight: 2, durationMinutes: 60 },
  inspired_music: { label: 'Entraîné par la musique', cause: 'Musique ou danse à proximité', emotion: 'energized', weight: 1, durationMinutes: 45 },
  delicious_aroma: { label: 'Arôme appétissant', cause: 'Repas en préparation à proximité', emotion: 'happy', weight: 1, durationMinutes: 30 },
  dirty_surroundings: { label: 'Environnement sale', cause: 'Équipement sale à proximité', emotion: 'uncomfortable', weight: 2, durationMinutes: 45 },
} as const satisfies Record<string, {
  label: string;
  cause: string;
  emotion: Exclude<Emotion, 'fine'>;
  weight: number;
  durationMinutes: number;
}>;

export type BuffKind = keyof typeof BUFF_DEFINITIONS;
export type Buff = { kind: BuffKind; until: number; weight: number };
export type BuffStates = Partial<Record<SimId, Buff[]>>;

const NEED_DISTRESS_BUFFS: Readonly<Record<Motive, { kind: BuffKind; threshold: number }>> = {
  bladder: { kind: 'full_bladder', threshold: -40 },
  hunger: { kind: 'hungry', threshold: -40 },
  energy: { kind: 'exhausted', threshold: -40 },
  fun: { kind: 'bored', threshold: -40 },
  social: { kind: 'lonely', threshold: -40 },
  hygiene: { kind: 'grimy', threshold: -40 },
};

const QUIET_ACTIVITIES = new Set(['lounge', 'cup', 'chair', 'mirror', 'living', 'computer']);
const ACTIVE_ACTIVITIES = new Set(['garden', 'social']);

export function activeBuffs(buffs: readonly Buff[] | undefined, minutes: number): Buff[] {
  if (!buffs?.length) return [];
  return buffs.filter(buff => buff.until > minutes);
}

export function hasActiveBuff(buffs: readonly Buff[] | undefined, kind: BuffKind, minutes: number): boolean {
  return activeBuffs(buffs, minutes).some(buff => buff.kind === kind);
}

export type EmotionIntensity = 'none' | 'normal' | 'very';

export function emotionIntensity(emotion: Emotion, score: number): EmotionIntensity {
  if (emotion === 'fine' || score <= 0) return 'none';
  return score >= 4 ? 'very' : 'normal';
}

export function emotionLabel(emotion: Emotion, score: number): string {
  const base = EMOTION_LABELS[emotion];
  return emotionIntensity(emotion, score) === 'very' ? `Très ${base.toLowerCase()}` : base;
}

export function dominantEmotion(buffs: readonly Buff[] | undefined, minutes: number): { emotion: Emotion; score: number } {
  const current = activeBuffs(buffs, minutes);
  if (!current.length) return { emotion: 'fine', score: 0 };
  const scores = new Map<Exclude<Emotion, 'fine'>, { total: number; latest: number }>();
  for (const buff of current) {
    const emotion = BUFF_DEFINITIONS[buff.kind].emotion;
    const prev = scores.get(emotion);
    scores.set(emotion, {
      total: (prev?.total ?? 0) + buff.weight,
      latest: Math.max(prev?.latest ?? 0, buff.until),
    });
  }
  let best: { emotion: Emotion; score: number; latest: number } = { emotion: 'fine', score: 0, latest: 0 };
  for (const [emotion, { total, latest }] of scores) {
    if (total > best.score || (total === best.score && latest > best.latest)) {
      best = { emotion, score: total, latest };
    }
  }
  return { emotion: best.emotion, score: best.score };
}

export function dominantBuff(buffs: readonly Buff[] | undefined, minutes: number): Buff | undefined {
  const current = activeBuffs(buffs, minutes);
  if (!current.length) return undefined;
  return current.reduce((best, buff) =>
    buff.weight > best.weight || (buff.weight === best.weight && buff.until > best.until) ? buff : best);
}

export function createBuffManager(clock: () => number, onChange: (moods: BuffStates) => void) {
  let moods: BuffStates = {};
  return {
    snapshot: () => moods,
    restore(snapshot: BuffStates) {
      moods = Object.fromEntries(
        Object.entries(snapshot).map(([actor, buffs]) => [actor, buffs ? buffs.map(buff => ({ ...buff })) : undefined]),
      ) as BuffStates;
      onChange(moods);
    },
    set(actor: SimId, kind: BuffKind) {
      const now = clock();
      const def = BUFF_DEFINITIONS[kind];
      const next = activeBuffs(moods[actor], now).filter(buff => buff.kind !== kind);
      next.push({ kind, until: now + def.durationMinutes, weight: def.weight });
      moods = { ...moods, [actor]: next };
      onChange(moods);
    },
    remove(actor: SimId, kind: BuffKind) {
      const current = activeBuffs(moods[actor], clock());
      const next = current.filter(buff => buff.kind !== kind);
      if (next.length === (moods[actor]?.length ?? 0)) return;
      moods = { ...moods, [actor]: next.length ? next : undefined };
      onChange(moods);
    },
    syncNeedBuffs(actor: SimId, needs: Motives) {
      const now = clock();
      const prev = moods[actor] ?? [];
      let next = activeBuffs(prev, now);
      let changed = next.length !== prev.length;
      for (const need of Object.keys(NEED_DISTRESS_BUFFS) as Motive[]) {
        const { kind, threshold } = NEED_DISTRESS_BUFFS[need];
        const wants = needs[need] <= threshold;
        const has = next.some(buff => buff.kind === kind);
        if (wants && !has) {
          const def = BUFF_DEFINITIONS[kind];
          next.push({ kind, until: now + def.durationMinutes, weight: def.weight });
          changed = true;
        } else if (!wants && has) {
          next = next.filter(buff => buff.kind !== kind);
          changed = true;
        }
      }
      if (!changed) return;
      moods = { ...moods, [actor]: next.length ? next : undefined };
      onChange(moods);
    },
    buffs(actor: SimId): Buff[] {
      return activeBuffs(moods[actor], clock());
    },
    has(actor: SimId, kind: BuffKind): boolean {
      return hasActiveBuff(moods[actor], kind, clock());
    },
    emotion(actor: SimId): { emotion: Emotion; score: number } {
      return dominantEmotion(moods[actor], clock());
    },
    autonomyOrder<T extends string>(actor: SimId, activities: readonly T[], chairId = 'chair') {
      const { emotion } = dominantEmotion(moods[actor], clock());
      if (emotion === 'fine') return activities;
      const isQuiet = (activity: T) => activity === chairId || QUIET_ACTIVITIES.has(activity);
      const isMoodSorted = (activity: T) => isQuiet(activity) || ACTIVE_ACTIVITIES.has(activity);
      const prefersQuiet = emotion !== 'energized';
      const sorted = activities.filter(isMoodSorted).sort((a, b) =>
        Number(isQuiet(b) === prefersQuiet) - Number(isQuiet(a) === prefersQuiet));
      let index = 0;
      return activities.map(activity => isMoodSorted(activity) ? sorted[index++] : activity);
    },
  };
}

export type BuffManager = ReturnType<typeof createBuffManager>;
