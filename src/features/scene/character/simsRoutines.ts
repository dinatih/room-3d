import type { StudioSimId } from './simsProfiles';
import type { SuperInteraction } from './sims4Tuning';

export interface RoutineBlock {
  id: string;
  label: string;
  steps: readonly SuperInteraction[];
}

export type RoutineStep = SuperInteraction | { refBlock: string; label?: string };

export type RoutineCategory = 'wake' | 'bedtime' | 'meal' | 'cleaning';

/** Mirrors a Sims 4 Schedule / RoleState routine entry. */
export interface RoutineDef {
  id: string;
  actor: StudioSimId;
  category: RoutineCategory;
  label: string;
  scheduleTime?: string;
  steps: readonly RoutineStep[];
}

export const DINATIH_WAKE_TIME = '08:00';
export const DINATIH_BEDTIME = '23:30';

export function dinatihWakeMinute(time: string, simulatedMinutes: number): number | undefined {
  if (time >= DINATIH_WAKE_TIME && time < DINATIH_BEDTIME) return;
  const minuteOfDay = (clockTime: string) => Number(clockTime.slice(0, 2)) * 60 + Number(clockTime.slice(3));
  const minutesPerDay = 24 * 60;
  const untilWake = (minuteOfDay(DINATIH_WAKE_TIME) - minuteOfDay(time) + minutesPerDay) % minutesPerDay;
  return Math.floor(simulatedMinutes) + untilWake;
}

export const ROUTINE_BLOCKS: Record<string, RoutineBlock> = {
  salle_de_bain_hygiene: {
    id: 'salle_de_bain_hygiene',
    label: 'Bloc commun — Salle de bain & hygiène',
    steps: [
      {
        id: 'toilet_bowel',
        label: 'Aller aux toilettes (selles)',
        smartObjectId: 'toilet',
        slotId: 'use',
        asmState: 'toilet',
        availability: 'ready',
        note: 'Utilise aujourd’hui le slot unique toilet/use (variante selles à distinguer).',
      },
      {
        id: 'undress_pajamas_drona',
        label: 'Retirer le pyjama (t-shirt, caleçon, bas de survêtement) et le déposer sur le Dröna Est',
        smartObjectId: 'drona-se-pyjama',
        slotId: 'pick-item',
        outfitChange: 'BATHING',
        availability: 'missing_outfit',
        note: 'Bascule tenue vers nu (BATHING) et dépôt linge à brancher.',
      },
      {
        id: 'take_shower',
        label: 'Prendre une douche',
        smartObjectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shower',
        availability: 'ready',
      },
      {
        id: 'dry_with_towel',
        label: 'Se sécher avec une serviette du séchoir',
        availability: 'missing_prop',
        note: 'SmartObject séchoir/serviette à ajouter.',
      },
      {
        id: 'brush_teeth',
        label: 'Se brosser les dents',
        smartObjectId: 'vasque-sdb',
        slotId: 'brush-teeth',
        asmState: 'teeth',
        availability: 'ready',
      },
      {
        id: 'apply_body_lotion',
        label: 'Mettre du lait de corps sur tout le corps',
        availability: 'missing_prop',
        note: 'Prop et animation d’application à ajouter.',
      },
      {
        id: 'dress_base_underwear',
        label: 'S’habiller d’un t-shirt noir et d’un caleçon rouge',
        outfitChange: 'UNDERWEAR',
        availability: 'missing_outfit',
        note: 'Tenue de base partagée entre réveil et coucher.',
      },
    ],
  },
};

export const SIMS_ROUTINES: readonly RoutineDef[] = [
  {
    id: 'dinatih_wake_up',
    actor: 'dinatih',
    category: 'wake',
    label: 'Routine du réveil',
    scheduleTime: DINATIH_WAKE_TIME,
    steps: [
      { refBlock: 'salle_de_bain_hygiene' },
      {
        id: 'return_living_dress_pants',
        label: 'Retourner dans le séjour et mettre le pantalon rouge',
        outfitChange: 'EVERYDAY',
        availability: 'missing_outfit',
      },
      {
        id: 'apply_cologne',
        label: 'Se mettre du parfum',
        asmState: 'cologne',
        asm: {
          initialState: 'apply',
          states: {
            apply: {
              id: 'apply',
              roles: {
                actor: { clip: 'a2a_romantic_NT_cologne_m_succeed_x' },
              },
              durationSeconds: 4.033,
              loop: false,
            },
          },
        },
        availability: 'missing_animation',
        note: 'Animation a2a_romantic_NT_cologne_m_succeed_x (4,033 s) disponible dans le cache ; exécution à orchestrer dans la routine.',
      },
      {
        id: 'eat_breakfast',
        label: 'Prendre le petit-déjeuner',
        smartObjectId: 'fridge',
        slotId: 'open-pick',
        asmState: 'breakfast',
        availability: 'ready',
      },
      {
        id: 'wash_dishes',
        label: 'Faire la vaisselle',
        smartObjectId: 'cuisine-group',
        slotId: 'wash-dishes',
        asmState: 'dishes',
        availability: 'ready',
      },
      {
        id: 'go_outside_phone',
        label: 'Sortir dehors et consulter ses notifications sur téléphone',
        durationMinutes: 15,
        availability: 'missing_animation',
        note: 'Action téléphone existante dans le registre ; sortie jardin 15 min à orchestrer.',
      },
      {
        id: 'job_search_computer',
        label: 'Rentrer et faire ses recherches d’emploi sur l’ordinateur',
        smartObjectId: 'desk-bollsidan-2',
        slotId: 'work-standing',
        asmState: 'computer',
        availability: 'ready',
      },
    ],
  },
  {
    id: 'dinatih_bedtime',
    actor: 'dinatih',
    category: 'bedtime',
    label: 'Routine du coucher',
    scheduleTime: DINATIH_BEDTIME,
    steps: [
      { refBlock: 'salle_de_bain_hygiene' },
      {
        id: 'dress_sleep_pants',
        label: 'Mettre le bas de survêtement coton rouge comme pyjama',
        outfitChange: 'SLEEP',
        availability: 'missing_outfit',
      },
      {
        id: 'go_to_sleep',
        label: 'Aller se coucher',
        smartObjectId: 'bed-east',
        slotId: 'lie-down',
        asmState: 'sleeping',
        availability: 'ready',
      },
    ],
  },
];

export function getActorRoutines(actor: string): RoutineDef[] {
  return SIMS_ROUTINES.filter(routine => routine.actor === actor);
}

export function resolveRoutineSteps(routine: RoutineDef): Array<SuperInteraction & { blockLabel?: string }> {
  return routine.steps.flatMap(step => {
    if ('refBlock' in step) {
      const block = ROUTINE_BLOCKS[step.refBlock];
      if (!block) throw new Error(`Bloc de routine introuvable : ${step.refBlock}`);
      return block.steps.map(item => ({ ...item, blockLabel: block.label }));
    }
    return [step];
  });
}
