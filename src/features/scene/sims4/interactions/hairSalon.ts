import { Quaternion, Vector3, type Object3D } from 'three';
import { solveLimb } from '../../../sims4-comparison/sims4CuddlePose';
import { loadSims4ClipPlacement } from '../../../sims4-comparison/sims4ObjectPlacement';
import { SIMS4_CATALOG_PATH, type Sims4CatalogJson, type Sims4ClipPlacement } from '../../../sims4-comparison/sims4Types';
import type { SimId } from '../autonomy/simInfo';

const HAIR_ASSETS = '/animations/sims4/cache/comparison';
export const HAIR_SALON_DEFAULT_STYLIST: SimId = 'marissa-sim';
export const HAIR_SALON_SCISSORS_GLB = 'animations/sims4/cache/obj_toolscissors.glb';
export const HAIR_SALON_SCISSORS_CLIP = 'animations/sims4/cache/objanim/toolscissors/a2a_hairAndMakeupChair_hair_scissors_scissors.glb';
export const hairSalonAssetPath = (clip: string) => `${HAIR_ASSETS.slice(1)}/${clip}.aurig.glb`;

/**
 * Sims 4 `sitStyling` clips are authored for a high styling chair (pelvis y = 0.800 m).
 * The garden red folding chair VIHALS has a standard 45.3 cm seat (pelvis y = 0.562 m,
 * matching `a2o_chairDining`). Drop the client by the exact difference and adjust limbs.
 */
export const HAIR_SALON_SEAT_DROP_CM = 23.8;

const START = 'hair_start';
const STOP = 'hair_stop';
const SCISSORS = 'hair_scissors';

export const HAIR_SALON_STYLES = {
  full: {
    label: 'Coupe complète',
    stages: [START, 'hair_discuss', SCISSORS, 'hair_fix', 'hair_blowDryer', 'hair_changeHair', STOP],
  },
  trim: {
    label: 'Coupe aux ciseaux',
    stages: [START, 'hair_discuss', SCISSORS, 'hair_breath', 'hair_fix', STOP],
  },
  blowDry: {
    label: 'Brushing & coiffage',
    stages: [START, 'hair_posture', 'hair_fix', 'hair_blowDryer', 'hair_changeHair', STOP],
  },
  oops: {
    label: 'Coupe ratée',
    stages: [START, SCISSORS, 'hairFail', 'hair_fix', STOP],
  },
} as const;
export type HairSalonStyle = keyof typeof HAIR_SALON_STYLES;

const poseName = (stage: string, role: 'x' | 'y') => `a2a_hairAndMakeupChair_${stage}_${role}`;

export type HairSalonStage = {
  client: string;
  stylist: string;
  duration: number;
  hasScissors: boolean;
  marks: [
    { position: [number, number, number]; yaw: number },
    { position: [number, number, number]; yaw: number },
  ];
};
export type HairSalonPlan = {
  style: HairSalonStyle;
  label: string;
  stages: HairSalonStage[];
};

const DOWN = new Vector3(0, -1, 0);
const UP = new Vector3(0, 1, 0);

function buildHairSalonPlans(
  placements: Map<string, Sims4ClipPlacement>,
  durations: Map<string, number>,
): Map<HairSalonStyle, HairSalonPlan> {
  const startPlacement = placements.get(poseName(START, 'x'));
  if (!startPlacement?.partnerIkOffset) {
    throw new Error('Repère de base coiffure introuvable : a2a_hairAndMakeupChair_hair_start_x');
  }
  const fallbackOffset = startPlacement.partnerIkOffset;
  const fallbackYaw = startPlacement.partnerIkYaw ?? 0;

  const makeStage = (stem: string): HairSalonStage => {
    const client = poseName(stem, 'x');
    const stylist = poseName(stem, 'y');
    const clientPlacement = placements.get(client);
    if (!clientPlacement) throw new Error(`Repère coiffure introuvable : ${client}`);
    const durX = durations.get(client);
    const durY = durations.get(stylist);
    if (!durX || !durY) throw new Error(`Durée coiffure introuvable : ${stem}`);
    const offset = clientPlacement.partnerIkOffset ?? fallbackOffset;
    const yaw = clientPlacement.partnerIkYaw ?? fallbackYaw;
    return {
      client,
      stylist,
      duration: Math.max(durX, durY),
      hasScissors: stem === SCISSORS,
      marks: [
        // Seated client sits squarely on the low VIHALS folding chair (drop from 80.0 to 56.2 cm pelvis).
        { position: [0, -HAIR_SALON_SEAT_DROP_CM, 0], yaw: 0 },
        // Standing stylist stays grounded on the lawn at Y = 0 behind the chair.
        { position: [offset[0] * 100, 0, offset[2] * 100], yaw },
      ],
    };
  };

  return new Map(
    (Object.keys(HAIR_SALON_STYLES) as HairSalonStyle[]).map(style => {
      const spec = HAIR_SALON_STYLES[style];
      return [style, { style, label: spec.label, stages: spec.stages.map(makeStage) }];
    }),
  );
}

let pending: Promise<Map<HairSalonStyle, HairSalonPlan>> | undefined;
export function loadHairSalonPlans(): Promise<Map<HairSalonStyle, HairSalonPlan>> {
  pending ??= (async () => {
    const signal = new AbortController().signal;
    const stems = new Set(Object.values(HAIR_SALON_STYLES).flatMap(spec => [...spec.stages]));
    const names = [...stems].flatMap(stem => [poseName(stem, 'x'), poseName(stem, 'y')]);
    const [response, ...clips] = await Promise.all([
      fetch(SIMS4_CATALOG_PATH),
      ...names.map(name => loadSims4ClipPlacement(name, signal, `${HAIR_ASSETS}/${name}.placement.json`)),
    ]);
    if (!response.ok) throw new Error(`Catalogue coiffure : HTTP ${response.status}`);
    const catalog: Sims4CatalogJson = await response.json();
    return buildHairSalonPlans(
      new Map(clips.map(clip => [clip.clip, clip])),
      new Map(catalog.clips.map(row => [row[0], row[4]])),
    );
  })().catch(error => {
    pending = undefined;
    throw error;
  });
  return pending;
}

/**
 * Adapts the native Sims 4 `sitStyling` limbs for the standard 45.3 cm VIHALS chair:
 * - Client (`x`): grounds both feet on the lawn in front of the chair (matching `a2o_chairDining`).
 * - Stylist (`y`): lowers both hand targets by `HAIR_SALON_SEAT_DROP_CM` so hands and scissors
 *   meet the seated client's head accurately while feet remain planted on `Y = 0`.
 */
export function fitHairSalonPose(
  driver: Object3D,
  role: 'client' | 'stylist',
  saveBone: (bone: Object3D) => void,
) {
  driver.updateMatrixWorld(true);
  if (role === 'client') {
    const chairOrigin = new Vector3();
    const chairQuat = new Quaternion();
    driver.getWorldPosition(chairOrigin);
    driver.getWorldQuaternion(chairQuat);
    const localForward = new Vector3(0, 0, 1).applyQuaternion(chairQuat);
    const bend = localForward.clone().add(UP).normalize();
    for (const side of ['L', 'R'] as const) {
      const thigh = driver.getObjectByName(`b__${side}_Thigh__`);
      const calf = driver.getObjectByName(`b__${side}_Calf__`);
      const foot = driver.getObjectByName(`b__${side}_Foot__`);
      if (!thigh || !calf || !foot) continue;
      saveBone(thigh); saveBone(calf); saveBone(foot);
      const sideSign = side === 'L' ? 1 : -1;
      // Grounded ankle position in front of the chair (from `a2o_chairDining_getIn_seated_x`).
      const targetPos = new Vector3(sideSign * 9.9, 0, 49.0).applyQuaternion(chairQuat).add(chairOrigin);
      targetPos.y = 11.1;
      const rotation = foot.getWorldQuaternion(new Quaternion());
      solveLimb([thigh, calf, foot], { position: targetPos, rotation, weight: 1, bend });
    }
    return;
  }

  for (const side of ['L', 'R'] as const) {
    const upper = driver.getObjectByName(`b__${side}_UpperArm__`);
    const fore = driver.getObjectByName(`b__${side}_Forearm__`);
    const hand = driver.getObjectByName(`b__${side}_Hand__`);
    if (!upper || !fore || !hand) continue;
    saveBone(upper); saveBone(fore); saveBone(hand);
    const targetPos = hand.getWorldPosition(new Vector3());
    targetPos.y -= HAIR_SALON_SEAT_DROP_CM;
    const rotation = hand.getWorldQuaternion(new Quaternion());
    solveLimb([upper, fore, hand], { position: targetPos, rotation, weight: 1, bend: DOWN });
  }
}
