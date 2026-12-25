import { LOUNGE_DRINKS } from '../../../sims4-comparison/sims4LoungeDrinks';

export const SIMS_SEATED_DRINKS = [
  {
    name: 'Tasse',
    prop: { shape: 'cup', radius: 3.8, height: 8, gripHeight: 4, color: '#f1ded0' },
    clips: [
      'a2o_drinkCupTeaHandle_carry_pickUp_inventory_seated_x',
      'a2o_drinkCupTeaHandle_sip_normal_seated_x',
      'a2o_drinkCupTeaHandle_carry_putDown_inventory_seated_x',
    ],
  },
  {
    name: 'Bouteille',
    prop: LOUNGE_DRINKS.Bottle,
    clips: [
      'a2o_drinkBottle_carry_pickUp_inventory_seated_x',
      'a2o_drinkBottle_sip_normal_seated_x',
      'a2o_drinkBottle_carry_putDown_inventory_seated_x',
    ],
  },
] as const;

// Both Sims 4 pickup/put-away clips emit the same parenting events at 30 Hz.
const ATTACH_SECONDS = 12 / 30;
const RELEASE_SECONDS = 8 / 30;
export const SIMS_DRINK_GRIP = 'b__R_Stigmata';
export const seatedDrinkForClip = (clip: string) =>
  SIMS_SEATED_DRINKS.find(drink => drink.clips.some(name => name === clip));

export function heldSeatedDrink(clip: string, time: number) {
  const drink = seatedDrinkForClip(clip);
  if (!drink || clip === drink.clips[0] && time < ATTACH_SECONDS
    || clip === drink.clips[2] && time >= RELEASE_SECONDS) return;
  return drink;
}
