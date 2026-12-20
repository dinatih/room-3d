/** Semantic actions shared by autonomous Sims 4 dogs. */
export const SIMS4_DOG_LIFE_CLIPS = {
  idle: 'al_CAS_idle_stand_x',
  rest: 'al_CAS_idle_sitOnGround_x',
  walk: 'al_loco_walk',
  run: 'al_loco_run',
  sniff: 'al_sniff_low_x',
  shake: 'al_shakeOff_x',
  lie: 'al_sleep_laze_loop_x',
  sleep: 'al_sleep_curl_loop_x',
  pee: 'al_pee_male_x',
  bark: 'al_tricksAndTraining_speak_succeed_x',
  eat: 'al2o_bowl_eat_loop1_x',
  trickSit: 'al_tricksAndTraining_sit_succeed_x',
  trickLieDown: 'al_tricksAndTraining_lieDown_succeed_x',
  trickRollOver: 'al_tricksAndTraining_rollOver_succeed_x',
  trickPlayDead: 'al_tricksAndTraining_playDead_succeed_x',
  simPet: 'a2al_soc_T_Pet_y',
  simTreat: 'a2al_soc_T_giveTreat_y',
  simSniffHand: 'a2al_soc_T_friendly_sniffHand_y',
  simShakePaw: 'a2al_tricksAndTraining_shake_succeed_y',
  simNuzzle: 'al2a_soc_T_Nuzzle_x',
} as const;

export type DogAction = keyof typeof SIMS4_DOG_LIFE_CLIPS | 'jump' | 'layDown' | 'getUp' | 'bedLay' | 'shake2' | 'poop' | 'dig';
export type DogLifeClips = Partial<Record<DogAction, string>>;

export const DOG_LYING_ACTIONS: DogAction[] = ['lie', 'bedLay', 'sleep'];
export const DOG_PAUSES: DogAction[] = ['idle', 'rest', 'jump', 'sniff', 'shake', 'shake2', 'lie', 'bedLay', 'sleep', 'pee', 'poop', 'bark', 'dig'];
export const DOG_ONE_SHOTS: DogAction[] = [
  'jump', 'sniff', 'shake', 'shake2', 'pee', 'poop', 'bark', 'dig', 'layDown', 'getUp',
  'trickSit', 'trickLieDown', 'trickRollOver', 'trickPlayDead',
  'simPet', 'simTreat', 'simSniffHand', 'simShakePaw', 'simNuzzle',
];
