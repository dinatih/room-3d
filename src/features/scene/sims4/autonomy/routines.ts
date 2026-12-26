import type { SimId } from './simInfo';
import type { AsmStateMachine, AsmStateNode, SuperInteraction } from '../tuning';
import {
  SIMS4_BATH_POOL,
  SIMS4_BATH_START,
  SIMS4_BATH_STOP,
  SIMS4_CLEAN_BATHTUB,
  SIMS4_CLEAN_SHOWER,
  SIMS4_SHAVE_ROUTINES,
  SIMS4_SHAVE_VARIANTS,
  SIMS4_SHOWER_POOL,
  SIMS4_SHOWER_START,
  SIMS4_SHOWER_STOP,
} from '../../../sims4-comparison/sims4HouseholdAnimations';

export interface RoutineBlock {
  id: string;
  label: string;
  steps: readonly SuperInteraction[];
}

export type RoutineStep = SuperInteraction | { refBlock: string; label?: string };

export type RoutineCategory = 'wake' | 'bedtime' | 'meal' | 'cleaning' | 'hygiene';

/** Mirrors a Sims 4 Schedule / RoleState routine entry. */
export interface RoutineDef {
  id: string;
  actor: SimId;
  category: RoutineCategory;
  label: string;
  scheduleTime?: string;
  steps: readonly RoutineStep[];
}

export const DINATIH_WAKE_TIME = '08:00';
export const DINATIH_BEDTIME = '23:30';

export function scheduledWakeMinute(actor: string, time: string, simulatedMinutes: number): number | undefined {
  const routines = getActorRoutines(actor);
  const wakeTime = routines.find(routine => routine.category === 'wake')?.scheduleTime;
  const bedtime = routines.find(routine => routine.category === 'bedtime')?.scheduleTime;
  if (!wakeTime || !bedtime) return undefined;
  if (time >= wakeTime && time < bedtime) return undefined;
  const minuteOfDay = (clockTime: string) => Number(clockTime.slice(0, 2)) * 60 + Number(clockTime.slice(3));
  const minutesPerDay = 24 * 60;
  const untilWake = (minuteOfDay(wakeTime) - minuteOfDay(time) + minutesPerDay) % minutesPerDay;
  return Math.floor(simulatedMinutes) + untilWake;
}

function buildActorAsm(
  steps: ReadonlyArray<{ id: string; clip: string; durationSeconds: number; loop: boolean }>,
): AsmStateMachine<'actor'> {
  const states: Record<string, AsmStateNode<'actor'>> = {};
  steps.forEach((step, index) => {
    states[step.id] = {
      id: step.id,
      roles: { actor: { clip: step.clip } },
      durationSeconds: step.durationSeconds,
      loop: step.loop,
      ...(index < steps.length - 1 ? { next: steps[index + 1].id } : {}),
    };
  });
  return { initialState: steps[0].id, states };
}

const SHAVE_FACE_MIRROR_ASM = buildActorAsm([
  { id: 'start', clip: SIMS4_SHAVE_ROUTINES.faceMirror[0], durationSeconds: 6.667, loop: false },
  { id: 'loop1', clip: SIMS4_SHAVE_ROUTINES.faceMirror[1], durationSeconds: 4.533, loop: false },
  { id: 'loop2', clip: SIMS4_SHAVE_ROUTINES.faceMirror[2], durationSeconds: 4.833, loop: false },
  { id: 'loop3', clip: SIMS4_SHAVE_ROUTINES.faceMirror[3], durationSeconds: 6.033, loop: false },
  { id: 'loop4', clip: SIMS4_SHAVE_ROUTINES.faceMirror[4], durationSeconds: 4.533, loop: false },
  { id: 'stop', clip: SIMS4_SHAVE_ROUTINES.faceMirror[5], durationSeconds: 1.067, loop: false },
]);

const SHAVE_FACE_SHOWER_ASM = buildActorAsm([
  { id: 'start', clip: SIMS4_SHAVE_ROUTINES.faceShower[0], durationSeconds: 6.667, loop: false },
  { id: 'loop1', clip: SIMS4_SHAVE_ROUTINES.faceShower[1], durationSeconds: 4.533, loop: false },
  { id: 'loop2', clip: SIMS4_SHAVE_ROUTINES.faceShower[2], durationSeconds: 4.833, loop: false },
  { id: 'loop3', clip: SIMS4_SHAVE_ROUTINES.faceShower[3], durationSeconds: 6.033, loop: false },
  { id: 'loop4', clip: SIMS4_SHAVE_ROUTINES.faceShower[4], durationSeconds: 4.533, loop: false },
  { id: 'stop', clip: SIMS4_SHAVE_ROUTINES.faceShower[5], durationSeconds: 1.067, loop: false },
]);

const BATH_POOL_DURATIONS: Record<(typeof SIMS4_BATH_POOL)[number], number> = {
  a2o_bathtub_react_cold_shake_x: 4.1,
  a2o_bathtub_react_coldFreeze_x: 3.7,
  a2o_bathtub_soakBath_fallSleep_x: 10.233,
  a2o_bathtub_soakBath_idle_breath_x: 2.333,
  a2o_bathtub_soakBath_idle_deepBreath_x: 5.3,
  a2o_bathtub_soakBath_idle_neckRoll_x: 3.433,
  a2o_bathtub_soakBath_idle_shoulderRoll_x: 6.5,
  a2o_bathtub_soakBath_playingWith01_x: 4.4,
  a2o_bathtub_soakBath_playingWith02_x: 4.167,
  a2o_bathtub_soakBath_playingWith03_x: 3.333,
  a2o_bathtub_takeBath_bigSplash_playful_x: 6.433,
  a2o_bathtub_takeBath_blowBubbles_bored_x: 8.933,
  a2o_bathtub_takeBath_dumpWater_bored_x: 7.4,
  a2o_bathtub_takeBath_hide_embarassed_x: 8.0,
  a2o_bathtub_takebath_posture_x: 2.333,
  a2o_bathTub_takeBath_relaxNeckRub_stressed_x: 6.067,
  a2o_bathTub_takeBath_relaxShoulderRoll_stressed_x: 6.167,
  a2o_bathtub_takeBath_soak_x: 2.067,
  a2o_bathtub_takeBath_soakBreath_x: 2.033,
  a2o_bathtub_takeBath_splash_playful_x: 4.3,
  a2o_bathtub_takeBath_washLeftArm_x: 2.9,
  a2o_bathtub_takeBath_washLegs_x: 3.767,
  a2o_bathtub_takeBath_washRightArm_x: 2.067,
};

const SHOWER_POOL_DURATIONS: Record<(typeof SIMS4_SHOWER_POOL)[number], number> = {
  a2o_shower_takeShower_washBody_x: 3.967,
  a2o_shower_takeShower_washFace_x: 3.267,
  a2o_shower_takeShower_washHair_x: 3.9,
  a2o_shower_takeShower_washBody_sing_x: 3.967,
  a2o_shower_takeShower_washFace_sing_x: 3.267,
  a2o_shower_takeShower_washHair_sing_x: 3.9,
  a2o_shower_takeShower_washBody_whistle_x: 3.967,
  a2o_shower_takeShower_washFace_whistle_x: 3.267,
  a2o_shower_takeShower_washHair_whistle_x: 3.9,
  a2o_shower_react_cold_shake_x: 5.333,
  a2o_shower_react_coldFreeze_x: 3.733,
  a2o_shower_react_coldFreeze_blowInHands_x: 4.2,
};

export const ROUTINE_BLOCKS: Record<string, RoutineBlock> = {
  bain_detente: {
    id: 'bain_detente',
    label: 'Bloc bain — 10 min à 1 h (25 clips Sims 4)',
    steps: [
      {
        id: 'take_bath_random',
        label: 'Prendre un bain (10 min à 1 h, animations aléatoires)',
        objectId: 'bathtub-garden',
        slotId: 'native-bath',
        asmState: 'bath',
        asm: buildActorAsm([
          { id: 'getIn', clip: SIMS4_BATH_START, durationSeconds: 3.067, loop: false },
          ...SIMS4_BATH_POOL.map((clip, index) => ({
            id: `pool_${index + 1}`,
            clip,
            durationSeconds: BATH_POOL_DURATIONS[clip],
            loop: false,
          })),
          { id: 'getOut', clip: SIMS4_BATH_STOP, durationSeconds: 2.167, loop: false },
        ]),
        durationMinutes: 60,
        availability: 'ready',
        note: 'Entrée getIn_x → tirage aléatoire sans répétition immédiate parmi 2 clips react, 8 clips soakBath (dont fallSleep) et 13 clips takeBath (sans humeurs tristes) pendant 10 à 60 min simulées → sortie getOut_x.',
      },
    ],
  },
  douche_quotidienne: {
    id: 'douche_quotidienne',
    label: 'Bloc douche — 5 à 15 min (14 clips + rasage occasionnel)',
    steps: [
      {
        id: 'take_shower_random',
        label: 'Prendre une douche (5 à 15 min, aléatoire + rasage ~30 %)',
        objectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shower',
        asm: buildActorAsm([
          { id: 'start', clip: SIMS4_SHOWER_START, durationSeconds: 1.667, loop: false },
          ...SIMS4_SHOWER_POOL.map((clip, index) => ({
            id: `pool_${index + 1}`,
            clip,
            durationSeconds: SHOWER_POOL_DURATIONS[clip],
            loop: false,
          })),
          { id: 'stop', clip: SIMS4_SHOWER_STOP, durationSeconds: 1.533, loop: false },
        ]),
        durationMinutes: 15,
        availability: 'ready',
        note: 'Entrée stand_to_takeShower → tirage aléatoire sans répétition (washBody/Face/Hair + sing/whistle + réactions froid, sans humeurs tristes) pendant 5 à 15 min simulées, avec rasage sous la douche dans ~30 % des cas → sortie takeShower_to_stand.',
      },
    ],
  },
  nettoyage_baignoire: {
    id: 'nettoyage_baignoire',
    label: 'Bloc ménage — Nettoyer la baignoire (5 clips Sims 4)',
    steps: [
      {
        id: 'clean_bathtub',
        label: 'Nettoyer la baignoire',
        objectId: 'bathtub-garden',
        slotId: 'clean-bathtub',
        asmState: 'cleanBathtub',
        asm: buildActorAsm([
          { id: 'start', clip: SIMS4_CLEAN_BATHTUB[0], durationSeconds: 1.167, loop: false },
          { id: 'washLeft', clip: SIMS4_CLEAN_BATHTUB[1], durationSeconds: 1.433, loop: false },
          { id: 'washCenter', clip: SIMS4_CLEAN_BATHTUB[2], durationSeconds: 1.667, loop: false },
          { id: 'washRight', clip: SIMS4_CLEAN_BATHTUB[3], durationSeconds: 1.367, loop: false },
          { id: 'stop', clip: SIMS4_CLEAN_BATHTUB[4], durationSeconds: 1.667, loop: false },
        ]),
        availability: 'ready',
        note: 'Séquence complète start → washLeft → washCenter → washRight → stop, déclenchée automatiquement après un bain (hors abri météo).',
      },
    ],
  },
  nettoyage_douche: {
    id: 'nettoyage_douche',
    label: 'Bloc ménage — Nettoyer la douche (6 clips Sims 4)',
    steps: [
      {
        id: 'clean_shower',
        label: 'Nettoyer la cabine de douche',
        objectId: 'shower',
        slotId: 'clean-shower',
        asmState: 'cleanShower',
        asm: buildActorAsm([
          { id: 'start', clip: SIMS4_CLEAN_SHOWER[0], durationSeconds: 0.7, loop: false },
          { id: 'spray', clip: SIMS4_CLEAN_SHOWER[1], durationSeconds: 3.167, loop: false },
          { id: 'scrub', clip: SIMS4_CLEAN_SHOWER[2], durationSeconds: 4.333, loop: false },
          { id: 'spraySpot', clip: SIMS4_CLEAN_SHOWER[3], durationSeconds: 5.0, loop: false },
          { id: 'inspect', clip: SIMS4_CLEAN_SHOWER[4], durationSeconds: 3.867, loop: false },
          { id: 'stop', clip: SIMS4_CLEAN_SHOWER[5], durationSeconds: 0.933, loop: false },
        ]),
        availability: 'ready',
        note: 'Séquence complète start → spray → scrub → spraySpot → inspect → stop, déclenchée automatiquement après une douche.',
      },
    ],
  },
  rasage_corps: {
    id: 'rasage_corps',
    label: 'Bloc rasage — Corps & visage (30 clips Sims 4)',
    steps: [
      {
        id: 'shave_arm_shower',
        label: 'Se raser les bras (douche)',
        objectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shaveArm',
        asm: buildActorAsm([
          { id: 'start', clip: SIMS4_SHAVE_ROUTINES.arm[0], durationSeconds: 0.467, loop: false },
          { id: 'loop', clip: SIMS4_SHAVE_ROUTINES.arm[1], durationSeconds: 6.5, loop: true },
          { id: 'stop', clip: SIMS4_SHAVE_ROUTINES.arm[2], durationSeconds: 0.533, loop: false },
        ]),
        availability: 'ready',
        note: '3 clips : start (0,467 s) → loop (6,5 s) → stop (0,533 s).',
      },
      {
        id: 'shave_back_shower',
        label: 'Se raser le dos (douche)',
        objectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shaveBack',
        asm: buildActorAsm([
          { id: 'start', clip: SIMS4_SHAVE_ROUTINES.back[0], durationSeconds: 1.333, loop: false },
          { id: 'loop', clip: SIMS4_SHAVE_ROUTINES.back[1], durationSeconds: 4.567, loop: true },
          { id: 'stop', clip: SIMS4_SHAVE_ROUTINES.back[2], durationSeconds: 1.233, loop: false },
        ]),
        availability: 'ready',
        note: '3 clips : start (1,333 s) → loop (4,567 s) → stop (1,233 s).',
      },
      {
        id: 'shave_chest_shower',
        label: 'Se raser le torse (douche, homme)',
        objectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shaveChest',
        asm: buildActorAsm([
          { id: 'start', clip: SIMS4_SHAVE_ROUTINES.chest[0], durationSeconds: 1.6, loop: false },
          { id: 'loop', clip: SIMS4_SHAVE_ROUTINES.chest[1], durationSeconds: 6.367, loop: true },
          { id: 'stop', clip: SIMS4_SHAVE_ROUTINES.chest[2], durationSeconds: 1.367, loop: false },
        ]),
        availability: 'ready',
        note: '3 clips : start (1,6 s) → loop (6,367 s) → stop (1,367 s).',
      },
      {
        id: 'shave_chest_f_shower',
        label: 'Se raser le torse / poitrine (douche, femme)',
        objectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shaveChestF',
        asm: buildActorAsm([
          { id: 'start', clip: SIMS4_SHAVE_ROUTINES.chestF[0], durationSeconds: 1.6, loop: false },
          { id: 'loop', clip: SIMS4_SHAVE_ROUTINES.chestF[1], durationSeconds: 6.367, loop: true },
          { id: 'stop', clip: SIMS4_SHAVE_ROUTINES.chestF[2], durationSeconds: 1.367, loop: false },
        ]),
        availability: 'ready',
        note: '3 clips : start (1,6 s) → loop (6,367 s) → stop (1,367 s).',
      },
      {
        id: 'shave_face_mirror',
        label: 'Se raser le visage (miroir / vasque)',
        objectId: 'vasque-sdb',
        slotId: 'shave-makeup',
        asmState: 'shaveFace',
        asm: SHAVE_FACE_MIRROR_ASM,
        availability: 'ready',
        note: '6 clips : start (6,667 s) → loop1 (4,533 s) → loop2 (4,833 s) → loop3 (6,033 s) → loop4 (4,533 s) → stop (1,067 s).',
      },
      {
        id: 'shave_face_mirror_nick',
        label: 'Se raser le visage — coupure (miroir / vasque)',
        objectId: 'vasque-sdb',
        slotId: 'shave-makeup',
        asmState: 'shaveFaceNick',
        asm: buildActorAsm([
          { id: 'nick', clip: SIMS4_SHAVE_VARIANTS.faceMirrorNick, durationSeconds: 6.167, loop: false },
        ]),
        availability: 'ready',
        note: '1 clip variante : nick (6,167 s).',
      },
      {
        id: 'shave_face_shower',
        label: 'Se raser le visage (douche)',
        objectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shaveFaceShower',
        asm: SHAVE_FACE_SHOWER_ASM,
        availability: 'ready',
        note: '6 clips : start (6,667 s) → loop1 (4,533 s) → loop2 (4,833 s) → loop3 (6,033 s) → loop4 (4,533 s) → stop (1,067 s).',
      },
      {
        id: 'shave_face_shower_nick',
        label: 'Se raser le visage — coupure (douche)',
        objectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shaveFaceShowerNick',
        asm: buildActorAsm([
          { id: 'nick', clip: SIMS4_SHAVE_VARIANTS.faceShowerNick, durationSeconds: 6.167, loop: false },
        ]),
        availability: 'ready',
        note: '1 clip variante : nick (6,167 s).',
      },
      {
        id: 'shave_leg_shower',
        label: 'Se raser les jambes (douche)',
        objectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shaveLeg',
        asm: buildActorAsm([
          { id: 'start', clip: SIMS4_SHAVE_ROUTINES.leg[0], durationSeconds: 0.8, loop: false },
          { id: 'loop', clip: SIMS4_SHAVE_ROUTINES.leg[1], durationSeconds: 6.367, loop: true },
          { id: 'stop', clip: SIMS4_SHAVE_ROUTINES.leg[2], durationSeconds: 1.033, loop: false },
        ]),
        availability: 'ready',
        note: '3 clips : start (0,8 s) → loop (6,367 s) → stop (1,033 s).',
      },
      {
        id: 'shave_leg_shower_nick',
        label: 'Se raser les jambes — coupure (douche)',
        objectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shaveLegNick',
        asm: buildActorAsm([
          { id: 'nick', clip: SIMS4_SHAVE_VARIANTS.legNick, durationSeconds: 3.667, loop: false },
        ]),
        availability: 'ready',
        note: '1 clip variante : nick (3,667 s).',
      },
    ],
  },
  salle_de_bain_hygiene: {
    id: 'salle_de_bain_hygiene',
    label: 'Bloc commun — Salle de bain & hygiène',
    steps: [
      {
        id: 'toilet_bowel',
        label: 'Aller aux toilettes (selles)',
        objectId: 'toilet',
        slotId: 'use',
        asmState: 'toilet',
        availability: 'ready',
        note: 'Utilise aujourd’hui le slot unique toilet/use (variante selles à distinguer).',
      },
      {
        id: 'undress_pajamas_drona',
        label: 'Retirer le pyjama (t-shirt, caleçon, bas de survêtement) et le déposer sur le Dröna Est',
        objectId: 'drona-se-pyjama',
        slotId: 'pick-item',
        outfitChange: 'BATHING',
        availability: 'missing_outfit',
        note: 'Bascule tenue vers nu (BATHING) et dépôt linge à brancher.',
      },
      {
        id: 'take_shower',
        label: 'Prendre une douche',
        objectId: 'shower',
        slotId: 'take-shower-1',
        asmState: 'shower',
        outfitChange: 'BATHING',
        availability: 'ready',
      },
      {
        id: 'dry_with_towel',
        label: 'Se sécher avec une serviette du séchoir SDB',
        objectId: 'towel-rack-sdb',
        slotId: 'dry-with-towel',
        asmState: 'dryWithTowel',
        outfitChange: 'UNDERWEAR',
        availability: 'ready',
        note: 'Utilise le porte-serviettes WY008-3 et la grande serviette rouge de la SDB.',
      },
      {
        id: 'brush_teeth',
        label: 'Se brosser les dents',
        objectId: 'vasque-sdb',
        slotId: 'brush-teeth',
        asmState: 'teeth',
        availability: 'ready',
      },
      {
        id: 'apply_body_lotion',
        label: 'Mettre du lait Mixa Bébé sur tout le corps',
        objectId: 'mixa-bebe',
        slotId: 'apply-lotion',
        asmState: 'applyLotion',
        outfitChange: 'UNDERWEAR',
        availability: 'ready',
        note: 'Utilise le flacon Mixa Bébé 750 ml de l’inventaire (meuble SDB Est).',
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
        id: 'shave_face_morning',
        label: 'Se raser le visage après la douche',
        objectId: 'vasque-sdb',
        slotId: 'shave-makeup',
        asmState: 'shaveFace',
        asm: SHAVE_FACE_MIRROR_ASM,
        availability: 'ready',
        note: 'Séquence miroir complète (start → loop1..4 → stop) exécutée après la douche du matin de dinatih.',
      },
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
        availability: 'ready',
        note: 'Animation a2a_romantic_NT_cologne_m_succeed_x (4,033 s) branchée dans la routine du matin après le retour dans le séjour.',
      },
      {
        id: 'eat_breakfast',
        label: 'Prendre le petit-déjeuner',
        objectId: 'fridge',
        slotId: 'open-pick',
        asmState: 'breakfast',
        availability: 'ready',
      },
      {
        id: 'wash_dishes',
        label: 'Faire la vaisselle',
        objectId: 'cuisine-group',
        slotId: 'wash-dishes',
        asmState: 'dishes',
        availability: 'ready',
      },
      {
        id: 'go_outside_phone',
        label: 'Sortir dans le jardin Ouest avec le téléphone (statique / en rond)',
        objectId: 'garden-west-phone',
        slotId: 'phone-wander',
        asmState: 'phoneWander',
        durationMinutes: 15,
        availability: 'ready',
        note: 'Marche vers l’extrémité ouest du jardin et alterne aléatoirement entre clips téléphone debout et marche en rond/pacing.',
      },
      {
        id: 'job_search_computer',
        label: 'Rentrer et faire ses recherches d’emploi sur l’ordinateur',
        objectId: 'desk-bollsidan-2',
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
        objectId: 'bed-east',
        slotId: 'lie-down',
        asmState: 'sleeping',
        availability: 'ready',
      },
    ],
  },
  {
    id: 'dinatih_shaving',
    actor: 'dinatih',
    category: 'hygiene',
    label: 'Routine de rasage (corps & visage)',
    steps: [
      { refBlock: 'rasage_corps' },
    ],
  },
  {
    id: 'dinatih_bath',
    actor: 'dinatih',
    category: 'hygiene',
    label: 'Routine de bain (10 min à 1 h)',
    steps: [
      { refBlock: 'bain_detente' },
    ],
  },
  {
    id: 'dinatih_shower',
    actor: 'dinatih',
    category: 'hygiene',
    label: 'Routine de douche (5 à 15 min + rasage occasionnel)',
    steps: [
      { refBlock: 'douche_quotidienne' },
    ],
  },
  {
    id: 'dinatih_clean_bathtub',
    actor: 'dinatih',
    category: 'cleaning',
    label: 'Nettoyer la baignoire',
    steps: [
      { refBlock: 'nettoyage_baignoire' },
    ],
  },
  {
    id: 'dinatih_clean_shower',
    actor: 'dinatih',
    category: 'cleaning',
    label: 'Nettoyer la douche',
    steps: [
      { refBlock: 'nettoyage_douche' },
    ],
  },
];

export function getActorRoutines(actor: string): RoutineDef[] {
  return SIMS_ROUTINES.filter(routine => routine.actor === actor);
}

export function getScheduledRoutines(actor: string, time: string, category?: RoutineCategory): RoutineDef[] {
  return getActorRoutines(actor).filter(routine => {
    if (category && routine.category !== category) return false;
    return !routine.scheduleTime || time >= routine.scheduleTime;
  });
}

export type RoutineSchedulerProgress = { day: number; completed: string[] };

export function createRoutineScheduler(actor: SimId, saved?: RoutineSchedulerProgress) {
  let day = saved?.day ?? 0;
  const completed = new Set<string>(saved?.completed);
  return {
    snapshot: (): RoutineSchedulerProgress => ({ day, completed: [...completed] }),
    due(clock: { day: number; time: string }, category?: RoutineCategory): RoutineDef[] {
      if (day !== clock.day) { day = clock.day; completed.clear(); }
      return getScheduledRoutines(actor, clock.time, category)
        .filter(routine => !completed.has(routine.id) && routine.scheduleTime !== undefined);
    },
    complete(routineId: string, clock: { day: number }) {
      if (day !== clock.day) { day = clock.day; completed.clear(); }
      completed.add(routineId);
    },
    isComplete(routineId: string, clock: { day: number }): boolean {
      if (day !== clock.day) return false;
      return completed.has(routineId);
    },
  };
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
