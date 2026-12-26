import { MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { solveLimb } from '../../../sims4-comparison/sims4CuddlePose';
import type { SimsActivityStatus } from '../autonomy/activity';
import type { BuffManager } from '../autonomy/buffs';
import { clampMotive, MOTIVE_MAX, MOTIVE_MIN } from '../autonomy/motives';
import type { Motives } from '../autonomy/life';
import { isSimsExercise, isSimsMassage, type SimsMultiActorKind, type SimsExercise, type SimsMassage } from './commands';
import type { SimId } from '../autonomy/simInfo';

export const SIMS_EXERCISE_CLIP: Record<SimsExercise, string> = {
  dance: 'a2o_stereo_dance_bustAMove01_x',
};
export const CARE_POSE = 'sims-care-pose';
const SECONDS = { embrace: 5, massage: 9, styling: 7, transition: 0.8 };
export const EXERCISE_ENERGY_COST = 36;
const DOWN = new Vector3(0, -1, 0);

export const isCarePose = (kind?: SimsMultiActorKind | 'smartObject'): kind is 'comfortHug' | 'groupHug' | 'mutualMassage' | 'hairStyling' | SimsMassage =>
  kind === 'comfortHug' || kind === 'groupHug' || kind === 'mutualMassage' || kind === 'hairStyling'
  || (kind !== undefined && isSimsMassage(kind));
export const careDuration = (kind: SimsMultiActorKind | 'smartObject') => isSimsMassage(kind) || kind === 'mutualMassage' ? SECONDS.massage
  : kind === 'hairStyling' ? SECONDS.styling : SECONDS.embrace;

export function careStatus(kind: SimsMultiActorKind | 'smartObject'): SimsActivityStatus {
  if (kind === 'hug') return 'hugging';
  if (isCarePose(kind) || isSimsExercise(kind) || kind === 'danceTogether') return kind;
  return 'waiting';
}

export function completeSimsScene(host: boolean, kind: SimsMultiActorKind, actor: SimId, needs: Motives, moods: BuffManager,
  receivedMassage = false) {
  if (!isSimsExercise(kind)) needs.social = MOTIVE_MAX;
  if (kind === 'danceTogether') needs.fun = clampMotive(needs.fun + 45);
  if (receivedMassage) moods.set(actor, 'massaged');
  if (!host) return;
  if (kind === 'comfortHug') moods.set(actor, 'comforted');
  if (isSimsExercise(kind)) {
    needs.energy = Math.max(MOTIVE_MIN, needs.energy - EXERCISE_ENERGY_COST);
    needs.fun = clampMotive(needs.fun + 45);
    moods.set(actor, 'exercised');
  }
  if (kind === 'shoulderMassage') moods.set(actor, 'massaged');
  if (kind === 'legMassage') {
    needs.energy = Math.min(MOTIVE_MAX, needs.energy + EXERCISE_ENERGY_COST);
    moods.set(actor, 'recovered');
  }
}

export function bindSimsCareRig(rig: Object3D, refresh?: () => void) {
  const bone = (name: string) => {
    const node = rig.getObjectByName(`b__${name}__`);
    if (!node) throw new Error(`Repère de contact manquant · ${rig.name}/${name}`);
    return node;
  };
  const arms = (['L', 'R'] as const).map(side => ({
    chain: [bone(`${side}_UpperArm`), bone(`${side}_Forearm`), bone(`${side}_Hand`)] as [Object3D, Object3D, Object3D],
    thigh: bone(`${side}_Thigh`), knee: bone(`${side}_Calf`),
  }));
  const bones = arms.flatMap(({ chain }) => chain);
  const head = bone('Head');
  const pelvis = bone('Pelvis');
  const rotations = bones.map(() => new Quaternion());
  const at = (node: Object3D) => node.getWorldPosition(new Vector3());
  let modified = false;
  return {
    arms, refresh,
    restore() {
      if (!modified) return;
      modified = false;
      bones.forEach((node, index) => node.quaternion.copy(rotations[index]));
    },
    reach(targets: (Vector3 | undefined)[], weight: number) {
      if (weight <= 0) return;
      modified = true;
      bones.forEach((node, index) => rotations[index].copy(node.quaternion));
      arms.forEach(({ chain }, index) => {
        const position = targets[index];
        if (position) solveLimb(chain, { position, weight, bend: DOWN,
          rotation: chain[2].getWorldQuaternion(new Quaternion()) });
      });
    },
    nearArm(point: Vector3) {
      return at(arms[0].chain[0]).distanceToSquared(point) <= at(arms[1].chain[0]).distanceToSquared(point) ? 0 : 1;
    },
    shoulder(index: number) { return at(arms[index].chain[0]); },
    scalp() { return at(head); },
    waist() { return at(pelvis); },
    leg(index: number, along: number) {
      return at(arms[index].thigh).lerp(at(arms[index].knee), along);
    },
  };
}

type CareRig = ReturnType<typeof bindSimsCareRig>;

export function poseSimsCare(kind: SimsMultiActorKind, rigs: CareRig[], time: number, reciprocal = false) {
  const weight = MathUtils.smoothstep(kind === 'danceTogether' ? time : Math.min(time, careDuration(kind) - time), 0, SECONDS.transition);
  if (kind === 'groupHug') {
    const touches = rigs.map((rig, index) => {
      const neighbours = rigs.filter((_, other) => other !== index);
      return rig.arms.map(({ chain }, arm) => {
        const other = neighbours[arm] ?? neighbours[0];
        const from = other.nearArm(atShoulder(chain[0]));
        return other.shoulder(rigs.length === 2 ? 1 - arm : from);
      });
    });
    rigs.forEach((rig, index) => rig.reach(touches[index], weight));
  } else if (kind === 'hairStyling') {
    const [client, stylist] = rigs;
    const head = client.scalp();
    const left = client.shoulder(0).sub(client.shoulder(1));
    const reach = left.length() / 4;
    const stroke = Math.sin(time * Math.PI);
    left.normalize();
    stylist.reach([head.clone().addScaledVector(left, reach).addScaledVector(DOWN, -reach * (1 + stroke / 3)),
      head.clone().addScaledVector(left, -reach).addScaledVector(DOWN, -reach * (1 - stroke / 3))], weight);
  } else if (kind === 'danceTogether') {
    const [host, guest] = rigs;
    const arm = host.nearArm(guest.waist());
    const hands: (Vector3 | undefined)[] = [];
    hands[arm] = host.waist().lerp(guest.waist(), 0.65);
    host.reach(hands, weight);
  } else if (kind === 'comfortHug') {
    const touches = rigs.map((helper, index) => {
      const receiver = rigs[1 - index];
      const arm = helper.nearArm(receiver.waist());
      const side = receiver.nearArm(helper.shoulder(arm));
      const targets: (Vector3 | undefined)[] = [];
      targets[arm] = receiver.shoulder(1 - side).lerp(receiver.shoulder(side), 0.3);
      return targets;
    });
    if (reciprocal) rigs[0].reach(touches[0], weight);
    rigs[1].reach(touches[1], weight);
  } else {
    const [receiver, helper] = rigs;
    const helperArm = helper.nearArm(receiver.shoulder(0));
    const side = receiver.nearArm(helper.shoulder(helperArm));
    const targets: (Vector3 | undefined)[] = [];
    // Alternate pressure along the thigh and across the shoulder at different speeds.
    const stroke = (Math.sin(time * Math.PI) + 1) / 2;
    targets[helperArm] = kind === 'legMassage'
      ? receiver.leg(side, MathUtils.lerp(0.35, 0.85, stroke))
      : receiver.shoulder(1 - side).lerp(receiver.shoulder(side), 0.65 + stroke * 0.25);
    helper.reach(targets, weight);
  }
  rigs.forEach(rig => rig.refresh?.());
}

const atShoulder = (node: Object3D) => node.getWorldPosition(new Vector3());
