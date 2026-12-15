import { LoopOnce, type AnimationAction, type AnimationClip, type AnimationMixer, type Object3D } from 'three';

export const SIMS_SEATED_IDLE_LABELS = {
  a2o_idle_seated_x: 'Attente assise — Rester tranquille',
  a2o_idle_F_twistLeft_look_seated_x: 'Attente assise — Regarder à gauche',
  a2o_idle_F_twistLeft_rubThigh_seated_x: 'Attente assise — Se frotter la cuisse',
  a2o_idle_F_twistLeft_yawn_seated_x: 'Attente assise — Bâiller',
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
// The selected Sims 4 phone clips all attach the cellphone to this bone.
export const SIMS_PHONE_GRIP = 'b__R_Stigmata';

export const SIMS_SEATED_CLIPS = [...Object.keys(SIMS_SEATED_IDLE_LABELS), ...Object.keys(SIMS_SEATED_PHONE_LABELS)];

export const SIMS_CHAT_CLIP_LABELS = {
  tableTalk: {
    a2a_soc_chat_neutral_loop1_seated_x: 'Conversation assise — Parler calmement 1',
    a2a_soc_chat_neutral_loop2_seated_x: 'Conversation assise — Parler calmement 2',
    a2a_soc_chat_neutral_loop3_seated_x: 'Conversation assise — Parler calmement 3',
    a2a_soc_chat_happy_loop2_seated_x: 'Conversation assise — Parler avec enthousiasme 1',
    a2a_soc_chat_happy_loop3_seated_x: 'Conversation assise — Parler avec enthousiasme 2',
  },
  tableListen: {
    a2a_generic_GS_listen_breathe_seated_x: 'Conversation assise — Écouter en silence',
    a2a_generic_GS_listen_loop1_seated_x: 'Conversation assise — Écouter avec attention 1',
    a2a_generic_GS_listen_loop2_seated_x: 'Conversation assise — Écouter avec attention 2',
    a2a_generic_GS_listen_happy_01_seated_x: 'Conversation assise — Écouter avec le sourire',
  },
};

export function pickSimsVariant<T>(pool: readonly T[], previous?: T): T {
  const choices = pool.length > 1 ? pool.filter(item => item !== previous) : pool;
  return choices[Math.floor(Math.random() * choices.length)];
}

export function createSeatedIdlePlayback(
  mixer: AnimationMixer, getClip: (name: string) => AnimationClip, rig: Object3D, phone: Object3D,
) {
  const grip = rig.getObjectByName(SIMS_PHONE_GRIP);
  if (!grip) throw new Error('Repère auRig du téléphone introuvable');

  const makeAction = (name: string) => {
    const action = mixer.clipAction(getClip(name)).setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    return action;
  };
  const idles = Object.keys(SIMS_SEATED_IDLE_LABELS).map(makeAction);
  const on = makeAction(PHONE_ON);
  const off = makeAction(PHONE_OFF);
  const uses = Object.keys(PHONE_USES).map(makeAction);
  const transitionDuration = on.getClip().duration + off.getClip().duration;
  let action: AnimationAction | undefined;
  let lastIdle: AnimationAction | undefined;
  let lastUse: AnimationAction | undefined;
  let phoneUse: AnimationAction | undefined;
  let consideredPhone = false;

  const nextIdle = () => lastIdle = pickSimsVariant(idles, lastIdle);
  const stop = () => {
    if (phone.parent === grip) phone.removeFromParent();
    action = undefined;
    phoneUse = undefined;
    consideredPhone = false;
  };

  return {
    stop,
    sample(secondsRemaining: number | undefined) {
      if (secondsRemaining === undefined) { stop(); return; }
      if (!action) return action = nextIdle();
      if (action.time < action.getClip().duration) return action;
      if (action === on) return action = phoneUse!;
      if (action === phoneUse) return action = off;
      if (action === off) {
        phone.removeFromParent();
        phoneUse = undefined;
      }

      if (!consideredPhone) {
        consideredPhone = true;
        const eligible = uses.filter(use => transitionDuration + use.getClip().duration <= secondsRemaining);
        if (eligible.length && Math.random() < PHONE_CHANCE) {
          phoneUse = lastUse = pickSimsVariant(eligible, lastUse);
          grip.add(phone);
          return action = on;
        }
      }
      return action = nextIdle();
    },
  };
}
