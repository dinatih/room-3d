import { LoopOnce, type AnimationAction, type AnimationClip, type AnimationMixer, type Object3D } from 'three';
import { NEED_DISTRESS_BUFFS, type Emotion } from '../autonomy/buffs';
import type { Motive, Motives } from '../autonomy/life';
import { SIMS_SEATED_DRINKS } from './seatedDrinks';

export const SIMS_SEATED_IDLE_LABELS = {
  a2o_seated_posture_female_x: 'Attente assise — Posture neutre (F)',
  a2o_seated_posture_male_x: 'Attente assise — Posture neutre (H)',
  a2o_seated_posture_x: 'Attente assise — Posture neutre',
  a2o_idle_seated_x: 'Attente assise — Rester tranquille',
  a2o_idle_F_twistLeft_look_seated_x: 'Attente assise — Regarder à gauche',
  a2o_idle_F_twistLeft_rubThigh_seated_x: 'Attente assise — Se frotter la cuisse',
  a2o_idle_F_twistLeft_yawn_seated_x: 'Attente assise — Bâiller',
  a2o_idle_male_leanRightKnee_seated_x: 'Attente assise — S’appuyer sur le genou',
  a2o_idle_male_lookRightHand_seated_x: 'Attente assise — Regarder sa main',
  a_idle_watch_01_seated_x: 'Attente assise — Observer calmement 1',
  a_idle_watch_02_seated_x: 'Attente assise — Observer calmement 2',
  a_idle_watch_03_seated_x: 'Attente assise — Observer calmement 3',
};

const SEATED_COMMON_IDLES = [
  'a2o_idle_seated_x',
  'a2o_idle_F_twistLeft_look_seated_x',
  'a2o_idle_F_twistLeft_rubThigh_seated_x',
  'a2o_idle_F_twistLeft_yawn_seated_x',
  'a2o_idle_male_leanRightKnee_seated_x',
  'a2o_idle_male_lookRightHand_seated_x',
  'a_idle_watch_01_seated_x',
  'a_idle_watch_02_seated_x',
  'a_idle_watch_03_seated_x',
] as const;

export const SIMS_SEATED_MOTIVE_POOLS = {
  energy: [
    'a_motive_energy_idle_nodOff_seated_x',
    'a_motive_energy_idle_yawnFist_seated_x',
  ],
  hunger: [
    'a_motive_hunger_idle_rubTummyPoint_seated_x',
    'a_motive_hunger_idle_twoHandTummyPat_seated_x',
    'a_motive_hunger_idle_twoHandTummyRub_seated_x',
  ],
  social: [
    'a_motive_social_idle_kickGround_seated_x',
    'a_motive_social_idle_slumpLookAround_seated_x',
  ],
  fun: [
    'a_motive_social_idle_kickGround_seated_x',
    'a_motive_social_idle_slumpLookAround_seated_x',
  ],
  bladder: [
    'a_motive_bladder_idle_dance_seated_x',
    'a_motive_bladder_idle_hop_seated_x',
  ],
  hygiene: [
    'a_motive_hygiene_idle_sniffEww_seated_x',
    'a_motive_hygiene_idle_sniffWave_seated_x',
  ],
} as const satisfies Record<Motive, readonly string[]>;

export const SIMS_SEATED_MOTIVE_LABELS = {
  a_motive_energy_idle_nodOff_seated_x: 'Attente assise (fatigue) — S’assoupir',
  a_motive_energy_idle_yawnFist_seated_x: 'Attente assise (fatigue) — Bâiller',
  a_motive_hunger_idle_rubTummyPoint_seated_x: 'Attente assise (faim) — Se frotter le ventre',
  a_motive_hunger_idle_twoHandTummyPat_seated_x: 'Attente assise (faim) — Se tapoter le ventre',
  a_motive_hunger_idle_twoHandTummyRub_seated_x: 'Attente assise (faim) — Ventre qui gargouille',
  a_motive_social_idle_kickGround_seated_x: 'Attente assise (ennui/social) — Remuer les pieds',
  a_motive_social_idle_slumpLookAround_seated_x: 'Attente assise (ennui/social) — Regarder mollement autour',
  a_motive_bladder_idle_dance_seated_x: 'Attente assise (vessie) — S’agiter sur son siège',
  a_motive_bladder_idle_hop_seated_x: 'Attente assise (vessie) — Se trémousser',
  a_motive_hygiene_idle_sniffEww_seated_x: 'Attente assise (hygiène) — Sentir une mauvaise odeur',
  a_motive_hygiene_idle_sniffWave_seated_x: 'Attente assise (hygiène) — Chasser l’odeur',
};

const PHONE_ON = 'a2o_phone_on_seated_x';
const PHONE_OFF = 'a2o_phone_off_seated_x';
const PHONE_USES = {
  a2o_phone_readLines_seated_x: 'Téléphone — Lire à l’écran',
  a2o_phone_SwipeFinger_seated_x: 'Téléphone — Balayer l’écran',
  a2o_phone_Scrollpage_seated_x: 'Téléphone — Faire défiler la page',
  a2o_phone_type_seated_x: 'Téléphone — Taper un texto',
};
export const SIMS_SEATED_PHONE_LABELS = {
  [PHONE_ON]: 'Téléphone — Sortir le portable',
  ...PHONE_USES,
  [PHONE_OFF]: 'Téléphone — Ranger le portable',
};
const PHONE_CHANCE = 0.25;
const DRINK_CHANCE = 0.25;
// The selected Sims 4 phone clips all attach the cellphone to this bone.
export const SIMS_PHONE_GRIP = 'b__R_Stigmata';

export const SIMS_SEATED_CLIPS = [
  ...Object.keys(SIMS_SEATED_IDLE_LABELS),
  ...Object.keys(SIMS_SEATED_MOTIVE_LABELS),
  ...Object.keys(SIMS_SEATED_PHONE_LABELS),
  ...SIMS_SEATED_DRINKS.flatMap(drink => drink.clips),
];

export type SimsChatMood = 'neutral' | 'happy' | 'flirty' | 'sad' | 'angry' | 'bored' | 'embarrassed';

export const SIMS_CHAT_CLIP_LABELS = {
  tableTalk: {
    a2a_soc_chat_neutral_loop1_seated_x: 'Conversation assise — Parler calmement 1',
    a2a_soc_chat_neutral_loop2_seated_x: 'Conversation assise — Parler calmement 2',
    a2a_soc_chat_neutral_loop3_seated_x: 'Conversation assise — Parler calmement 3',
    a2a_soc_chat_neutral_loop4_seated_x: 'Conversation assise — Parler calmement 4',
    a2a_soc_chat_neutral_loop5_seated_x: 'Conversation assise — Parler calmement 5',
    a2a_soc_chat_happy_loop2_seated_x: 'Conversation assise — Parler avec enthousiasme 1',
    a2a_soc_chat_happy_loop3_seated_x: 'Conversation assise — Parler avec enthousiasme 2',
    a2a_soc_chat_happy_loop4_seated_x: 'Conversation assise — Parler avec enthousiasme 3',
    a2a_soc_chat_happy_loop5_seated_x: 'Conversation assise — Parler avec enthousiasme 4',
    a2a_soc_chat_flirty_F_loop1_seated_x: 'Conversation assise (flirt F) — Charmer 1',
    a2a_soc_chat_flirty_F_loop2_seated_x: 'Conversation assise (flirt F) — Charmer 2',
    a2a_soc_chat_flirty_F_loop3_seated_x: 'Conversation assise (flirt F) — Charmer 3',
    a2a_soc_chat_flirty_F_loop4_seated_x: 'Conversation assise (flirt F) — Charmer 4',
    a2a_soc_chat_flirty_F_loop5_seated_x: 'Conversation assise (flirt F) — Charmer 5',
    a2a_soc_chat_flirty_M_loop1_seated_x: 'Conversation assise (flirt H) — Charmer 1',
    a2a_soc_chat_flirty_M_loop2_seated_x: 'Conversation assise (flirt H) — Charmer 2',
    a2a_soc_chat_flirty_M_loop3_seated_x: 'Conversation assise (flirt H) — Charmer 3',
    a2a_soc_chat_flirty_M_loop4_seated_x: 'Conversation assise (flirt H) — Charmer 4',
    a2a_soc_chat_flirty_M_loop5_seated_x: 'Conversation assise (flirt H) — Charmer 5',
    a2a_soc_chat_sad_loop1_seated_x: 'Conversation assise (triste) — Parler 1',
    a2a_soc_chat_sad_loop2_seated_x: 'Conversation assise (triste) — Parler 2',
    a2a_soc_chat_sad_loop3_seated_x: 'Conversation assise (triste) — Parler 3',
    a2a_soc_chat_sad_loop4_seated_x: 'Conversation assise (triste) — Parler 4',
    a2a_soc_chat_sad_loop5_seated_x: 'Conversation assise (triste) — Parler 5',
    a2a_soc_chat_angry_loop1_seated_x: 'Conversation assise (énervé) — Parler 1',
    a2a_soc_chat_angry_loop2_seated_x: 'Conversation assise (énervé) — Parler 2',
    a2a_soc_chat_angry_loop3_seated_x: 'Conversation assise (énervé) — Parler 3',
    a2a_soc_chat_angry_loop4_seated_x: 'Conversation assise (énervé) — Parler 4',
    a2a_soc_chat_angry_loop5_seated_x: 'Conversation assise (énervé) — Parler 5',
    a2a_soc_chat_bored_loop1_seated_x: 'Conversation assise (ennuyé) — Parler 1',
    a2a_soc_chat_bored_loop2_seated_x: 'Conversation assise (ennuyé) — Parler 2',
    a2a_soc_chat_bored_loop3_seated_x: 'Conversation assise (ennuyé) — Parler 3',
    a2a_soc_chat_bored_loop4_seated_x: 'Conversation assise (ennuyé) — Parler 4',
    a2a_soc_chat_bored_loop5_seated_x: 'Conversation assise (ennuyé) — Parler 5',
    a2a_soc_chat_embarrassed_loop1_seated_x: 'Conversation assise (gêné) — Parler 1',
    a2a_soc_chat_embarrassed_loop2_seated_x: 'Conversation assise (gêné) — Parler 2',
    a2a_soc_chat_embarrassed_loop3_seated_x: 'Conversation assise (gêné) — Parler 3',
    a2a_soc_chat_embarrassed_loop4_seated_x: 'Conversation assise (gêné) — Parler 4',
  },
  tableListen: {
    a2a_generic_GS_listen_breathe_seated_x: 'Conversation assise — Écouter en silence',
    a2a_generic_GS_listen_loop1_seated_x: 'Conversation assise — Écouter avec attention 1',
    a2a_generic_GS_listen_loop2_seated_x: 'Conversation assise — Écouter avec attention 2',
    a2a_generic_GS_listen_loop3_seated_x: 'Conversation assise — Écouter avec attention 3',
    a2a_generic_GS_listen_loop4_seated_x: 'Conversation assise — Écouter avec attention 4',
    a2a_generic_GS_listen_loop5_seated_x: 'Conversation assise — Écouter avec attention 5',
    a2a_generic_GS_listen_happy_01_seated_x: 'Conversation assise — Écouter avec le sourire 1',
    a2a_generic_GS_listen_happy_02_seated_x: 'Conversation assise — Écouter avec le sourire 2',
    a2a_generic_GS_listen_happy_03_seated_x: 'Conversation assise — Écouter avec le sourire 3',
    a2a_generic_GS_listen_happy_04_seated_x: 'Conversation assise — Écouter avec le sourire 4',
    a2a_generic_GS_listen_happy_05_seated_x: 'Conversation assise — Écouter avec le sourire 5',
    a2a_generic_GS_listen_sad_breathe_seated_x: 'Conversation assise (triste) — Écouter en silence',
    a2a_generic_GS_listen_sad_01_seated_x: 'Conversation assise (triste) — Écouter 1',
    a2a_generic_GS_listen_sad_02_seated_x: 'Conversation assise (triste) — Écouter 2',
    a2a_generic_GS_listen_sad_03_seated_x: 'Conversation assise (triste) — Écouter 3',
    a2a_generic_GS_listen_sad_04_seated_x: 'Conversation assise (triste) — Écouter 4',
    a2a_generic_GS_listen_sad_05_seated_x: 'Conversation assise (triste) — Écouter 5',
    a2a_generic_GS_listen_angry_breathe_seated_x: 'Conversation assise (énervé) — Écouter en silence',
    a2a_generic_GS_listen_angry_01_seated_x: 'Conversation assise (énervé) — Écouter 1',
    a2a_generic_GS_listen_angry_02_seated_x: 'Conversation assise (énervé) — Écouter 2',
    a2a_generic_GS_listen_angry_03_seated_x: 'Conversation assise (énervé) — Écouter 3',
    a2a_generic_GS_listen_angry_04_seated_x: 'Conversation assise (énervé) — Écouter 4',
    a2a_generic_GS_listen_angry_05_seated_x: 'Conversation assise (énervé) — Écouter 5',
    a2a_generic_GS_listen_bored_breathe_seated_x: 'Conversation assise (ennuyé) — Écouter en silence',
    a2a_generic_GS_listen_bored_01_seated_x: 'Conversation assise (ennuyé) — Écouter 1',
    a2a_generic_GS_listen_bored_02_seated_x: 'Conversation assise (ennuyé) — Écouter 2',
    a2a_generic_GS_listen_bored_03_seated_x: 'Conversation assise (ennuyé) — Écouter 3',
    a2a_generic_GS_listen_bored_04_seated_x: 'Conversation assise (ennuyé) — Écouter 4',
    a2a_generic_GS_listen_bored_05_seated_x: 'Conversation assise (ennuyé) — Écouter 5',
  },
};

export const SIMS_CHAT_POOLS = {
  tableTalk: {
    neutral: [
      'a2a_soc_chat_neutral_loop1_seated_x',
      'a2a_soc_chat_neutral_loop2_seated_x',
      'a2a_soc_chat_neutral_loop3_seated_x',
      'a2a_soc_chat_neutral_loop4_seated_x',
      'a2a_soc_chat_neutral_loop5_seated_x',
    ],
    happy: [
      'a2a_soc_chat_happy_loop1_seated_x',
      'a2a_soc_chat_happy_loop2_seated_x',
      'a2a_soc_chat_happy_loop3_seated_x',
      'a2a_soc_chat_happy_loop4_seated_x',
      'a2a_soc_chat_happy_loop5_seated_x',
    ],
    flirtyF: [
      'a2a_soc_chat_flirty_F_loop1_seated_x',
      'a2a_soc_chat_flirty_F_loop2_seated_x',
      'a2a_soc_chat_flirty_F_loop3_seated_x',
      'a2a_soc_chat_flirty_F_loop4_seated_x',
      'a2a_soc_chat_flirty_F_loop5_seated_x',
    ],
    flirtyM: [
      'a2a_soc_chat_flirty_M_loop1_seated_x',
      'a2a_soc_chat_flirty_M_loop2_seated_x',
      'a2a_soc_chat_flirty_M_loop3_seated_x',
      'a2a_soc_chat_flirty_M_loop4_seated_x',
      'a2a_soc_chat_flirty_M_loop5_seated_x',
    ],
    sad: [
      'a2a_soc_chat_sad_loop1_seated_x',
      'a2a_soc_chat_sad_loop2_seated_x',
      'a2a_soc_chat_sad_loop3_seated_x',
      'a2a_soc_chat_sad_loop4_seated_x',
      'a2a_soc_chat_sad_loop5_seated_x',
    ],
    angry: [
      'a2a_soc_chat_angry_loop1_seated_x',
      'a2a_soc_chat_angry_loop2_seated_x',
      'a2a_soc_chat_angry_loop3_seated_x',
      'a2a_soc_chat_angry_loop4_seated_x',
      'a2a_soc_chat_angry_loop5_seated_x',
    ],
    bored: [
      'a2a_soc_chat_bored_loop1_seated_x',
      'a2a_soc_chat_bored_loop2_seated_x',
      'a2a_soc_chat_bored_loop3_seated_x',
      'a2a_soc_chat_bored_loop4_seated_x',
      'a2a_soc_chat_bored_loop5_seated_x',
    ],
    embarrassed: [
      'a2a_soc_chat_embarrassed_loop1_seated_x',
      'a2a_soc_chat_embarrassed_loop2_seated_x',
      'a2a_soc_chat_embarrassed_loop3_seated_x',
      'a2a_soc_chat_embarrassed_loop4_seated_x',
    ],
  },
  tableListen: {
    neutral: [
      'a2a_generic_GS_listen_breathe_seated_x',
      'a2a_generic_GS_listen_loop1_seated_x',
      'a2a_generic_GS_listen_loop2_seated_x',
      'a2a_generic_GS_listen_loop3_seated_x',
      'a2a_generic_GS_listen_loop4_seated_x',
      'a2a_generic_GS_listen_loop5_seated_x',
    ],
    happy: [
      'a2a_generic_GS_listen_happy_breathe_seated_x',
      'a2a_generic_GS_listen_happy_01_seated_x',
      'a2a_generic_GS_listen_happy_02_seated_x',
      'a2a_generic_GS_listen_happy_03_seated_x',
      'a2a_generic_GS_listen_happy_04_seated_x',
      'a2a_generic_GS_listen_happy_05_seated_x',
    ],
    flirty: [
      'a2a_generic_GS_listen_happy_breathe_seated_x',
      'a2a_generic_GS_listen_happy_01_seated_x',
      'a2a_generic_GS_listen_happy_02_seated_x',
      'a2a_generic_GS_listen_happy_03_seated_x',
      'a2a_generic_GS_listen_happy_04_seated_x',
      'a2a_generic_GS_listen_happy_05_seated_x',
    ],
    sad: [
      'a2a_generic_GS_listen_sad_breathe_seated_x',
      'a2a_generic_GS_listen_sad_01_seated_x',
      'a2a_generic_GS_listen_sad_02_seated_x',
      'a2a_generic_GS_listen_sad_03_seated_x',
      'a2a_generic_GS_listen_sad_04_seated_x',
      'a2a_generic_GS_listen_sad_05_seated_x',
    ],
    angry: [
      'a2a_generic_GS_listen_angry_breathe_seated_x',
      'a2a_generic_GS_listen_angry_01_seated_x',
      'a2a_generic_GS_listen_angry_02_seated_x',
      'a2a_generic_GS_listen_angry_03_seated_x',
      'a2a_generic_GS_listen_angry_04_seated_x',
      'a2a_generic_GS_listen_angry_05_seated_x',
    ],
    bored: [
      'a2a_generic_GS_listen_bored_breathe_seated_x',
      'a2a_generic_GS_listen_bored_01_seated_x',
      'a2a_generic_GS_listen_bored_02_seated_x',
      'a2a_generic_GS_listen_bored_03_seated_x',
      'a2a_generic_GS_listen_bored_04_seated_x',
      'a2a_generic_GS_listen_bored_05_seated_x',
    ],
    embarrassed: [
      'a2a_generic_GS_listen_sad_breathe_seated_x',
      'a2a_generic_GS_listen_sad_01_seated_x',
      'a2a_generic_GS_listen_bored_02_seated_x',
    ],
  },
} as const;

export function resolveSimsChatMood(params: {
  emotion?: Emotion;
  friendship?: number;
  lonely?: boolean;
  bored?: boolean;
  upset?: boolean;
  embarrassed?: boolean;
}): SimsChatMood {
  const { emotion, friendship, lonely, bored, upset, embarrassed } = params;
  if (embarrassed) return 'embarrassed';
  if (upset || (friendship !== undefined && friendship < 0)) return 'angry';
  if (lonely) return 'sad';
  if (bored) return 'bored';
  if (friendship !== undefined && friendship > 0 && emotion === 'happy') return 'flirty';
  if (emotion === 'happy' || emotion === 'energized') return 'happy';
  if (emotion === 'tense') return 'angry';
  if (emotion === 'uncomfortable') return 'sad';
  return 'neutral';
}

export function pickSimsVariant<T>(pool: readonly T[], previous?: T): T {
  const choices = pool.length > 1 ? pool.filter(item => item !== previous) : pool;
  return choices[Math.floor(Math.random() * choices.length)];
}

export function pickDistressedMotive(motives: Motives | undefined): Motive | undefined {
  if (!motives) return undefined;
  let worst: { motive: Motive; value: number } | undefined;
  for (const motive of Object.keys(NEED_DISTRESS_BUFFS) as Motive[]) {
    const value = motives[motive];
    if (value <= NEED_DISTRESS_BUFFS[motive].threshold && (!worst || value < worst.value)) {
      worst = { motive, value };
    }
  }
  return worst?.motive;
}

export function createSeatedIdlePlayback(
  mixer: AnimationMixer, getClip: (name: string) => AnimationClip, rig: Object3D, phone: Object3D, isMale = false,
) {
  const grip = rig.getObjectByName(SIMS_PHONE_GRIP);
  if (!grip) throw new Error('Repère auRig du téléphone introuvable');

  const makeAction = (name: string) => {
    const action = mixer.clipAction(getClip(name)).setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    return action;
  };
  const posture = makeAction(isMale ? 'a2o_seated_posture_male_x' : 'a2o_seated_posture_female_x');
  const idles = [posture, ...SEATED_COMMON_IDLES.map(makeAction)];
  const motiveActions = new Map<Motive, AnimationAction[]>(
    (Object.keys(SIMS_SEATED_MOTIVE_POOLS) as Motive[]).map(motive => [
      motive,
      SIMS_SEATED_MOTIVE_POOLS[motive].map(makeAction),
    ]),
  );
  const on = makeAction(PHONE_ON), off = makeAction(PHONE_OFF);
  const phones = Object.keys(PHONE_USES).map(name => [on, makeAction(name), off]);
  const drinks = SIMS_SEATED_DRINKS.map(drink => drink.clips.map(makeAction));
  const fits = (options: AnimationAction[][], remaining: number) => options.filter(sequence =>
    sequence.reduce((seconds, item) => seconds + item.getClip().duration, 0) <= remaining);
  let action: AnimationAction | undefined;
  let lastIdle: AnimationAction | undefined;
  let lastPhone: AnimationAction[] | undefined;
  let lastDrink: AnimationAction[] | undefined;
  let sequence: AnimationAction[] | undefined;
  let phase = 0;
  let considered = false;
  let idleCount = 0;

  const nextIdle = (motives?: Motives) => {
    idleCount++;
    const distressed = idleCount % 2 === 1 ? pickDistressedMotive(motives) : undefined;
    const pool = distressed ? motiveActions.get(distressed)! : idles;
    return lastIdle = pickSimsVariant(pool, lastIdle);
  };
  const suspend = () => {
    if (phone.parent === grip) phone.removeFromParent();
    action = undefined;
    sequence = undefined;
  };
  const stop = () => {
    suspend();
    considered = false;
    idleCount = 0;
  };

  return {
    stop,
    suspend,
    sample(secondsRemaining: number | undefined, motives?: Motives) {
      if (secondsRemaining === undefined) { stop(); return; }
      if (!action) return action = nextIdle(motives);
      if (action.time < action.getClip().duration) return action;
      if (sequence) {
        phase++;
        if (phase < sequence.length) return action = sequence[phase];
        phone.removeFromParent();
        sequence = undefined;
      }
      if (!considered) {
        considered = true;
        const roll = Math.random();
        if (roll < PHONE_CHANCE) {
          const eligible = fits(phones, secondsRemaining);
          if (eligible.length) {
            sequence = lastPhone = pickSimsVariant(eligible, lastPhone);
            grip.add(phone);
          }
        } else if (roll < PHONE_CHANCE + DRINK_CHANCE) {
          const eligible = fits(drinks, secondsRemaining);
          if (eligible.length) sequence = lastDrink = pickSimsVariant(eligible, lastDrink);
        }
        if (sequence) {
          phase = 0;
          return action = sequence[phase];
        }
      }
      return action = nextIdle(motives);
    },
  };
}
