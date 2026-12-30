import type { Emotion } from '../autonomy/buffs';
import { pickSimsVariant, resolveSimsChatMood } from './socialMood';

export const SIMS_STANDING_CHAT_CLIP_LABELS = {
  talk: {
    a2a_soc_chat_neutral_loop1_x: 'Conversation debout — Parler calmement 1',
    a2a_soc_chat_neutral_loop2_x: 'Conversation debout — Parler calmement 2',
    a2a_soc_chat_neutral_loop3_x: 'Conversation debout — Parler calmement 3',
    a2a_soc_chat_neutral_loop4_x: 'Conversation debout — Parler calmement 4',
    a2a_soc_chat_neutral_loop5_x: 'Conversation debout — Parler calmement 5',
    a2a_soc_chat_happy_loop1_x: 'Conversation debout — Parler avec enthousiasme 1',
    a2a_soc_chat_happy_loop2_x: 'Conversation debout — Parler avec enthousiasme 2',
    a2a_soc_chat_happy_loop3_x: 'Conversation debout — Parler avec enthousiasme 3',
    a2a_soc_chat_happy_loop4_x: 'Conversation debout — Parler avec enthousiasme 4',
    a2a_soc_chat_happy_loop5_x: 'Conversation debout — Parler avec enthousiasme 5',
    a2a_soc_chat_flirty_F_loop1_x: 'Conversation debout (flirt F) — Charmer 1',
    a2a_soc_chat_flirty_F_loop2_x: 'Conversation debout (flirt F) — Charmer 2',
    a2a_soc_chat_flirty_F_loop3_x: 'Conversation debout (flirt F) — Charmer 3',
    a2a_soc_chat_flirty_F_loop4_x: 'Conversation debout (flirt F) — Charmer 4',
    a2a_soc_chat_flirty_F_loop5_x: 'Conversation debout (flirt F) — Charmer 5',
    a2a_soc_chat_flirty_M_loop1_x: 'Conversation debout (flirt H) — Charmer 1',
    a2a_soc_chat_flirty_M_loop2_x: 'Conversation debout (flirt H) — Charmer 2',
    a2a_soc_chat_flirty_M_loop3_x: 'Conversation debout (flirt H) — Charmer 3',
    a2a_soc_chat_flirty_M_loop4_x: 'Conversation debout (flirt H) — Charmer 4',
    a2a_soc_chat_flirty_M_loop5_x: 'Conversation debout (flirt H) — Charmer 5',
    a2a_soc_chat_sad_loop1_x: 'Conversation debout (triste) — Parler 1',
    a2a_soc_chat_sad_loop2_x: 'Conversation debout (triste) — Parler 2',
    a2a_soc_chat_sad_loop3_x: 'Conversation debout (triste) — Parler 3',
    a2a_soc_chat_sad_loop4_x: 'Conversation debout (triste) — Parler 4',
    a2a_soc_chat_sad_loop5_x: 'Conversation debout (triste) — Parler 5',
    a2a_soc_chat_angry_loop1_x: 'Conversation debout (énervé) — Parler 1',
    a2a_soc_chat_angry_loop2_x: 'Conversation debout (énervé) — Parler 2',
    a2a_soc_chat_angry_loop3_x: 'Conversation debout (énervé) — Parler 3',
    a2a_soc_chat_angry_loop4_x: 'Conversation debout (énervé) — Parler 4',
    a2a_soc_chat_angry_loop5_x: 'Conversation debout (énervé) — Parler 5',
    a2a_soc_chat_bored_loop1_x: 'Conversation debout (ennuyé) — Parler 1',
    a2a_soc_chat_bored_loop2_x: 'Conversation debout (ennuyé) — Parler 2',
    a2a_soc_chat_bored_loop3_x: 'Conversation debout (ennuyé) — Parler 3',
    a2a_soc_chat_bored_loop4_x: 'Conversation debout (ennuyé) — Parler 4',
    a2a_soc_chat_bored_loop5_x: 'Conversation debout (ennuyé) — Parler 5',
    a2a_soc_chat_embarrassed_loop1_x: 'Conversation debout (gêné) — Parler 1',
    a2a_soc_chat_embarrassed_loop2_x: 'Conversation debout (gêné) — Parler 2',
    a2a_soc_chat_embarrassed_loop3_x: 'Conversation debout (gêné) — Parler 3',
    a2a_soc_chat_embarrassed_loop4_x: 'Conversation debout (gêné) — Parler 4',
  },
  listen: {
    a2a_generic_GS_listen_breathe_x: 'Conversation debout — Écouter en silence',
    a2a_generic_GS_listen_loop1_x: 'Conversation debout — Écouter avec attention 1',
    a2a_generic_GS_listen_loop2_x: 'Conversation debout — Écouter avec attention 2',
    a2a_generic_GS_listen_loop3_x: 'Conversation debout — Écouter avec attention 3',
    a2a_generic_GS_listen_loop4_x: 'Conversation debout — Écouter avec attention 4',
    a2a_generic_GS_listen_loop5_x: 'Conversation debout — Écouter avec attention 5',
    a2a_generic_GS_listen_happy_breathe_x: 'Conversation debout — Écouter avec le sourire',
    a2a_generic_GS_listen_happy_01_x: 'Conversation debout — Écouter avec le sourire 1',
    a2a_generic_GS_listen_happy_02_x: 'Conversation debout — Écouter avec le sourire 2',
    a2a_generic_GS_listen_happy_03_x: 'Conversation debout — Écouter avec le sourire 3',
    a2a_generic_GS_listen_happy_04_x: 'Conversation debout — Écouter avec le sourire 4',
    a2a_generic_GS_listen_happy_05_x: 'Conversation debout — Écouter avec le sourire 5',
    a2a_generic_GS_listen_sad_breathe_x: 'Conversation debout (triste) — Écouter en silence',
    a2a_generic_GS_listen_sad_01_x: 'Conversation debout (triste) — Écouter 1',
    a2a_generic_GS_listen_sad_02_x: 'Conversation debout (triste) — Écouter 2',
    a2a_generic_GS_listen_sad_03_x: 'Conversation debout (triste) — Écouter 3',
    a2a_generic_GS_listen_sad_04_x: 'Conversation debout (triste) — Écouter 4',
    a2a_generic_GS_listen_sad_05_x: 'Conversation debout (triste) — Écouter 5',
    a2a_generic_GS_listen_angry_breathe_x: 'Conversation debout (énervé) — Écouter en silence',
    a2a_generic_GS_listen_angry_01_x: 'Conversation debout (énervé) — Écouter 1',
    a2a_generic_GS_listen_angry_02_x: 'Conversation debout (énervé) — Écouter 2',
    a2a_generic_GS_listen_angry_03_x: 'Conversation debout (énervé) — Écouter 3',
    a2a_generic_GS_listen_angry_04_x: 'Conversation debout (énervé) — Écouter 4',
    a2a_generic_GS_listen_angry_05_x: 'Conversation debout (énervé) — Écouter 5',
    a2a_generic_GS_listen_bored_breathe_x: 'Conversation debout (ennuyé) — Écouter en silence',
    a2a_generic_GS_listen_bored_01_x: 'Conversation debout (ennuyé) — Écouter 1',
    a2a_generic_GS_listen_bored_02_x: 'Conversation debout (ennuyé) — Écouter 2',
    a2a_generic_GS_listen_bored_03_x: 'Conversation debout (ennuyé) — Écouter 3',
    a2a_generic_GS_listen_bored_04_x: 'Conversation debout (ennuyé) — Écouter 4',
    a2a_generic_GS_listen_bored_05_x: 'Conversation debout (ennuyé) — Écouter 5',
  },
};

export const SIMS_STANDING_CHAT_POOLS = {
  talk: {
    neutral: [
      'a2a_soc_chat_neutral_loop1_x',
      'a2a_soc_chat_neutral_loop2_x',
      'a2a_soc_chat_neutral_loop3_x',
      'a2a_soc_chat_neutral_loop4_x',
      'a2a_soc_chat_neutral_loop5_x',
    ],
    happy: [
      'a2a_soc_chat_happy_loop1_x',
      'a2a_soc_chat_happy_loop2_x',
      'a2a_soc_chat_happy_loop3_x',
      'a2a_soc_chat_happy_loop4_x',
      'a2a_soc_chat_happy_loop5_x',
    ],
    flirtyF: [
      'a2a_soc_chat_flirty_F_loop1_x',
      'a2a_soc_chat_flirty_F_loop2_x',
      'a2a_soc_chat_flirty_F_loop3_x',
      'a2a_soc_chat_flirty_F_loop4_x',
      'a2a_soc_chat_flirty_F_loop5_x',
    ],
    flirtyM: [
      'a2a_soc_chat_flirty_M_loop1_x',
      'a2a_soc_chat_flirty_M_loop2_x',
      'a2a_soc_chat_flirty_M_loop3_x',
      'a2a_soc_chat_flirty_M_loop4_x',
      'a2a_soc_chat_flirty_M_loop5_x',
    ],
    sad: [
      'a2a_soc_chat_sad_loop1_x',
      'a2a_soc_chat_sad_loop2_x',
      'a2a_soc_chat_sad_loop3_x',
      'a2a_soc_chat_sad_loop4_x',
      'a2a_soc_chat_sad_loop5_x',
    ],
    angry: [
      'a2a_soc_chat_angry_loop1_x',
      'a2a_soc_chat_angry_loop2_x',
      'a2a_soc_chat_angry_loop3_x',
      'a2a_soc_chat_angry_loop4_x',
      'a2a_soc_chat_angry_loop5_x',
    ],
    bored: [
      'a2a_soc_chat_bored_loop1_x',
      'a2a_soc_chat_bored_loop2_x',
      'a2a_soc_chat_bored_loop3_x',
      'a2a_soc_chat_bored_loop4_x',
      'a2a_soc_chat_bored_loop5_x',
    ],
    embarrassed: [
      'a2a_soc_chat_embarrassed_loop1_x',
      'a2a_soc_chat_embarrassed_loop2_x',
      'a2a_soc_chat_embarrassed_loop3_x',
      'a2a_soc_chat_embarrassed_loop4_x',
    ],
  },
  listen: {
    neutral: [
      'a2a_generic_GS_listen_breathe_x',
      'a2a_generic_GS_listen_loop1_x',
      'a2a_generic_GS_listen_loop2_x',
      'a2a_generic_GS_listen_loop3_x',
      'a2a_generic_GS_listen_loop4_x',
      'a2a_generic_GS_listen_loop5_x',
    ],
    happy: [
      'a2a_generic_GS_listen_happy_breathe_x',
      'a2a_generic_GS_listen_happy_01_x',
      'a2a_generic_GS_listen_happy_02_x',
      'a2a_generic_GS_listen_happy_03_x',
      'a2a_generic_GS_listen_happy_04_x',
      'a2a_generic_GS_listen_happy_05_x',
    ],
    flirty: [
      'a2a_generic_GS_listen_happy_breathe_x',
      'a2a_generic_GS_listen_happy_01_x',
      'a2a_generic_GS_listen_happy_02_x',
      'a2a_generic_GS_listen_happy_03_x',
      'a2a_generic_GS_listen_happy_04_x',
      'a2a_generic_GS_listen_happy_05_x',
    ],
    sad: [
      'a2a_generic_GS_listen_sad_breathe_x',
      'a2a_generic_GS_listen_sad_01_x',
      'a2a_generic_GS_listen_sad_02_x',
      'a2a_generic_GS_listen_sad_03_x',
      'a2a_generic_GS_listen_sad_04_x',
      'a2a_generic_GS_listen_sad_05_x',
    ],
    angry: [
      'a2a_generic_GS_listen_angry_breathe_x',
      'a2a_generic_GS_listen_angry_01_x',
      'a2a_generic_GS_listen_angry_02_x',
      'a2a_generic_GS_listen_angry_03_x',
      'a2a_generic_GS_listen_angry_04_x',
      'a2a_generic_GS_listen_angry_05_x',
    ],
    bored: [
      'a2a_generic_GS_listen_bored_breathe_x',
      'a2a_generic_GS_listen_bored_01_x',
      'a2a_generic_GS_listen_bored_02_x',
      'a2a_generic_GS_listen_bored_03_x',
      'a2a_generic_GS_listen_bored_04_x',
      'a2a_generic_GS_listen_bored_05_x',
    ],
    embarrassed: [
      'a2a_generic_GS_listen_sad_breathe_x',
      'a2a_generic_GS_listen_sad_01_x',
      'a2a_generic_GS_listen_bored_02_x',
    ],
  },
} as const;

export const SIMS_STANDING_GESTURE_LABELS = {
  a2a_friendly_NT_wave_succeed_x: 'Salutation — Faire un signe de la main',
  a2a_soc_NT_bowGreeting_x: 'Salutation — Saluer d’une révérence',
  a2a_soc_greeting_GS_screamAndWave_x: 'Salutation — Agiter la main avec joie',
  a2a_entertain_NT_tellJoke_succeed_x: 'Conversation debout — Raconter une blague (réussi)',
  a2a_entertain_NT_tellJoke_fail_x: 'Conversation debout — Raconter une blague (raté)',
  a2a_soc_actingSkill_NT_tellJoke_succeed_x: 'Conversation debout — Raconter une blague (expressive)',
  a2a_romantic_NT_cupidsBow_fail_x: 'Flirt debout — Arc de Cupidon (raté)',
  a2a_soc_T_hugItOut_fail_x: 'Câlin debout — Se réconcilier (raté)',
};

export const SIMS_STANDING_SOCIAL_CLIPS = [
  ...Object.keys(SIMS_STANDING_CHAT_CLIP_LABELS.talk),
  ...Object.keys(SIMS_STANDING_CHAT_CLIP_LABELS.listen),
  ...Object.keys(SIMS_STANDING_GESTURE_LABELS),
];

export function pickStandingChatClip(
  role: 'talk' | 'listen',
  context: {
    emotion?: Emotion;
    friendship?: number;
    lonely?: boolean;
    bored?: boolean;
    upset?: boolean;
    embarrassed?: boolean;
    isMale?: boolean;
  },
  previous?: string,
): string {
  const mood = resolveSimsChatMood(context);
  const pool = role === 'talk'
    ? SIMS_STANDING_CHAT_POOLS.talk[mood === 'flirty' ? (context.isMale ? 'flirtyM' : 'flirtyF') : mood]
    : SIMS_STANDING_CHAT_POOLS.listen[mood];
  return pickSimsVariant(pool, previous);
}
