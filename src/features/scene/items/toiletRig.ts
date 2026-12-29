/**
 * toiletRig.ts — Hiérarchie et repères Sims 4 du WC (`obj_toilet.glb` + placements `a2o_toilet_*`),
 * alignés sur la géométrie réelle du modèle President Toilet (1 unité = 1 cm).
 */

export const TOILET_BONE_ROOT = 'b__ROOT__';
export const TOILET_BONE_TRANSFORM = 'transformBone';
export const TOILET_BONE_BUTT = '_IKtarget_butt_';
export const TOILET_BONE_FOOT_L = '_IKtarget_L_foot_';
export const TOILET_BONE_FOOT_R = '_IKtarget_R_foot_';
export const TOILET_BONE_FX_STINK = '_FX_stink';
export const TOILET_BONE_FX_REPAIR = '_FX_repair';
export const TOILET_BONE_CHILD_BUTT = '_IKtarget_child_butt_';
export const TOILET_BONE_CHILD_FOOT_L = '_IKtarget_child_L_foot_';
export const TOILET_BONE_CHILD_FOOT_R = '_IKtarget_child_R_foot_';
export const TOILET_BONE_HANDLE_POS = '_bind_handlePosition';
export const TOILET_BONE_HANDLE = '_bind_handle';
export const TOILET_BONE_DECO_SLOTS = ['_deco_sml_1', '_deco_sml_2', '_deco_sml_3'] as const;

/** Centre de la cuvette dans le modèle President Toilet recentré (également utilisé par l'eau). */
export const TOILET_BOWL_CENTER: [number, number, number] = [0, 17.5, 10];
export const TOILET_SEAT_Y = 42;

/** Position assise `_IKtarget_butt_` alignée sur la cuvette et la hauteur d'assise du modèle Studio. */
export const TOILET_BUTT_POS: [number, number, number] = [TOILET_BOWL_CENTER[0], TOILET_SEAT_Y, TOILET_BOWL_CENTER[2]];

// Ancres brutes mesurées dans public/animations/sims4/cache/obj_toilet.glb (en cm).
const SIMS4_TOILET_BUTT: [number, number, number] = [0, 56.2, -2.5];
const SIMS4_BUTT_DELTA: [number, number, number] = [
  TOILET_BUTT_POS[0] - SIMS4_TOILET_BUTT[0],
  TOILET_BUTT_POS[1] - SIMS4_TOILET_BUTT[1],
  TOILET_BUTT_POS[2] - SIMS4_TOILET_BUTT[2],
];
const shiftFromSims4 = ([x, y, z]: readonly [number, number, number]): [number, number, number] => [
  Number((x + SIMS4_BUTT_DELTA[0]).toFixed(3)),
  Number((y + SIMS4_BUTT_DELTA[1]).toFixed(3)),
  Number((z + SIMS4_BUTT_DELTA[2]).toFixed(3)),
];

/** Position debout frontale Sims 4 issue des placement.json `a2o_toilet_*` (0.59177 m, rotY = π). */
export const TOILET_STANDING_POS: [number, number, number] = [0, 0, 59.177];
export const TOILET_STANDING_ROT_Y = Math.PI;

// Centre du bouton de chasse et dessus du réservoir mesurés sur president-toilet.glb recentré.
const PRESIDENT_BUTTON_CENTER: [number, number, number] = [0, 84.04, -25.79];
const PRESIDENT_TANK_TOP_Y = 83.82;
const PRESIDENT_TANK_CENTER_Z = -25.8;

export interface ToiletRigBoneSpec {
  name: string;
  position: [number, number, number];
  quaternion?: [number, number, number, number];
  children?: readonly ToiletRigBoneSpec[];
}

export const TOILET_RIG_BONES: readonly ToiletRigBoneSpec[] = [
  { name: TOILET_BONE_BUTT, position: TOILET_BUTT_POS },
  // Écart des pieds adultes Sims 4 (±9.9 cm en X, +51.5 cm devant `_IKtarget_butt_`), posés au sol Y = 0.
  { name: TOILET_BONE_FOOT_L, position: [9.9, 0, Number((TOILET_BUTT_POS[2] + 51.5).toFixed(3))] },
  { name: TOILET_BONE_FOOT_R, position: [-9.9, 0, Number((TOILET_BUTT_POS[2] + 51.5).toFixed(3))] },
  { name: TOILET_BONE_FX_STINK, position: shiftFromSims4([0.041, 45.3, 3.531]) },
  { name: TOILET_BONE_FX_REPAIR, position: shiftFromSims4([0.041, 45.3, 3.531]) },
  { name: TOILET_BONE_CHILD_BUTT, position: shiftFromSims4([0, 52.287, 1.067]) },
  {
    name: TOILET_BONE_CHILD_FOOT_L,
    position: shiftFromSims4([5.584, 20.922, 38.317]),
    quaternion: [0.10438535328632723, -0.005470423475795222, -0.05204907042791388, 0.9931589332800034],
  },
  {
    name: TOILET_BONE_CHILD_FOOT_R,
    position: shiftFromSims4([-5.584, 20.891, 38.337]),
    quaternion: [0.21504834187624491, 0.024501550821096726, 0.11051985566618713, 0.970020229772124],
  },
  {
    name: TOILET_BONE_HANDLE_POS,
    position: PRESIDENT_BUTTON_CENTER,
    children: [{ name: TOILET_BONE_HANDLE, position: [0, 0, 0] }],
  },
  { name: TOILET_BONE_DECO_SLOTS[0], position: [0, PRESIDENT_TANK_TOP_Y, PRESIDENT_TANK_CENTER_Z] },
  { name: TOILET_BONE_DECO_SLOTS[1], position: [-13.3, PRESIDENT_TANK_TOP_Y, PRESIDENT_TANK_CENTER_Z] },
  { name: TOILET_BONE_DECO_SLOTS[2], position: [13.3, PRESIDENT_TANK_TOP_Y, PRESIDENT_TANK_CENTER_Z] },
];

export const toiletBoneName = (objectId: string, boneName: string) => `${objectId}:${boneName}`;
