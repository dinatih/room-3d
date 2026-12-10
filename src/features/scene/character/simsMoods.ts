import type { StudioSimId } from './simsProfiles';

const MOOD_MINUTES = 60;
export const SIMS_MOODS = {
  satisfied: { label: 'Satisfait', cause: 'Repas terminé' },
  relaxed: { label: 'Détendu', cause: 'Repos terminé' },
  upset: { label: 'Contrarié', cause: 'Trajet abandonné' },
  comforted: { label: 'Réconforté', cause: 'Câlin de réconfort' },
  exercised: { label: 'Après l’effort', cause: 'Yoga ou danse terminé' },
  massaged: { label: 'Détendu', cause: 'Massage des épaules' },
  recovered: { label: 'Revigoré', cause: 'Massage des jambes' },
} as const;
type Mood = { kind: keyof typeof SIMS_MOODS; until: number };
export type SimsMoods = Partial<Record<StudioSimId, Mood>>;

const QUIET_LEISURE = new Set(['lounge', 'cup', 'chair', 'mirror', 'living', 'computer']);
const ACTIVE_LEISURE = new Set(['garden', 'social']);

export function activeSimsMood(mood: Mood | undefined, minutes: number) {
  return mood && mood.until > minutes ? mood : undefined;
}

export function createSimsMoods(clock: () => number, onChange: (moods: SimsMoods) => void) {
  let moods: SimsMoods = {};
  return {
    snapshot: () => moods,
    restore(snapshot: SimsMoods) {
      moods = { ...snapshot };
      onChange(moods);
    },
    set(actor: StudioSimId, kind: Mood['kind']) {
      moods = { ...moods, [actor]: { kind, until: clock() + MOOD_MINUTES } };
      onChange(moods);
    },
    leisureOrder<T extends string>(actor: StudioSimId, activities: readonly T[], chairId = 'chair') {
      const mood = activeSimsMood(moods[actor], clock());
      if (!mood) return activities;
      const isQuiet = (activity: T) => activity === chairId || QUIET_LEISURE.has(activity);
      const isLeisure = (activity: T) => isQuiet(activity) || ACTIVE_LEISURE.has(activity);
      const prefersQuiet = mood.kind !== 'satisfied';
      const leisure = activities.filter(isLeisure).sort((a, b) =>
        Number(isQuiet(b) === prefersQuiet) - Number(isQuiet(a) === prefersQuiet));
      let index = 0;
      return activities.map(activity => isLeisure(activity) ? leisure[index++] : activity);
    },
  };
}

export type SimsMoodState = ReturnType<typeof createSimsMoods>;
