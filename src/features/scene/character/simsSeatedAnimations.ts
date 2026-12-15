import { LoopOnce, type AnimationAction, type AnimationClip, type AnimationMixer, type Object3D } from 'three';

const SEATED_IDLES = [
  'a2o_idle_seated_x',
  'a2o_idle_F_twistLeft_look_seated_x',
  'a2o_idle_F_twistLeft_rubThigh_seated_x',
  'a2o_idle_F_twistLeft_yawn_seated_x',
];
const PHONE_ON = 'a2o_phone_on_seated_x';
const PHONE_OFF = 'a2o_phone_off_seated_x';
const PHONE_USES = [
  'a2o_phone_readLines_seated_x',
  'a2o_phone_SwipeFinger_seated_x',
  'a2o_phone_Scrollpage_seated_x',
  'a2o_phone_type_seated_x',
];
const PHONE_CHANCE = 0.25;

export const SIMS_SEATED_CLIPS = [...SEATED_IDLES, PHONE_ON, ...PHONE_USES, PHONE_OFF];

export const SIMS_CHAT_VARIANTS = {
  tableTalk: [
    'a2a_soc_chat_neutral_loop1_seated_x',
    'a2a_soc_chat_neutral_loop2_seated_x',
    'a2a_soc_chat_neutral_loop3_seated_x',
    'a2a_soc_chat_happy_loop2_seated_x',
    'a2a_soc_chat_happy_loop3_seated_x',
  ],
  tableListen: [
    'a2a_generic_GS_listen_breathe_seated_x',
    'a2a_generic_GS_listen_loop1_seated_x',
    'a2a_generic_GS_listen_loop2_seated_x',
    'a2a_generic_GS_listen_happy_01_seated_x',
  ],
};

export function pickSimsVariant<T>(pool: readonly T[], previous?: T): T {
  const choices = pool.length > 1 ? pool.filter(item => item !== previous) : pool;
  return choices[Math.floor(Math.random() * choices.length)];
}

export function createSeatedIdlePlayback(
  mixer: AnimationMixer, getClip: (name: string) => AnimationClip, rig: Object3D, phone: Object3D,
) {
  // The selected Sims 4 phone clips all attach the cellphone to this bone.
  const grip = rig.getObjectByName('b__R_Stigmata');
  if (!grip) throw new Error('Repère auRig du téléphone introuvable');

  const makeAction = (name: string) => {
    const action = mixer.clipAction(getClip(name)).setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    return action;
  };
  const idles = SEATED_IDLES.map(makeAction);
  const on = makeAction(PHONE_ON);
  const off = makeAction(PHONE_OFF);
  const uses = PHONE_USES.map(makeAction);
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
