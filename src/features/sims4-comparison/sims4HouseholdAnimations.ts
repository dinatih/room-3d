export const SIMS4_HOUSEHOLD = {
  mirror: ['a2o_mirror_male_fussHair_x'],
  lounge: ['a2o_loungeChair_posture_loop_x'],
  relax: ['a2o_loungeChair_relax_loop_x'],
  teeth: ['a2o_sink_brushTeeth_start_x', 'a2o_sink_brushTeeth_loop_mild_x', 'a2o_sink_brushTeeth_stop_x'],
  toilet: ['a2o_toilet_seated_posture_x'],
  flush: ['a2o_toilet_flush_x'],
  hands: ['a2o_sink_washHands_start_x', 'a2o_sink_washHands_washHands_x', 'a2o_sink_washHands_stop_x'],
  shower: ['a2o_shower_takeShower_washBody_x', 'a2o_shower_takeShower_washHair_x'],
  dishes: ['a2o_sink_washDishes_start_x', 'a2o_sink_washDishes_loop1_x', 'a2o_sink_washDishes_stop_x'],
} as const;

export const SIMS4_TOILET_TRANSITIONS = ['a2o_toilet_getIn_seated_x', 'a2o_toilet_getOut_seated_x'];

export function isSims4FaucetAnimation(slotId: string, clip: string) {
  const sequence: readonly string[] | undefined = slotId === 'brush-teeth' ? SIMS4_HOUSEHOLD.teeth
    : slotId === 'wash-hands' ? SIMS4_HOUSEHOLD.hands : slotId === 'wash-dishes' ? SIMS4_HOUSEHOLD.dishes : undefined;
  return sequence?.includes(clip) ?? false;
}

export function isSims4ShowerAnimation(clip: string) {
  return SIMS4_HOUSEHOLD.shower.some(name => name === clip);
}
