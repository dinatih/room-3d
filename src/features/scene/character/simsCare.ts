import { MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { solveLimb } from '../../sims4-comparison/sims4CuddlePose';
import type { SimsActivityStatus } from './simsActivity';
import type { SimsMoodState } from './simsMoods';
import type { Needs } from './simsaLife';
import { isSimsExercise, isSimsMassage, type SimsDuoKind, type SimsExercise } from './simsaCommands';
import type { StudioSimId } from './simsProfiles';

export const SIMS_EXERCISE_CLIP: Record<SimsExercise, string> = {
  yoga: 'a2o_yoga_warrior_x',
  dance: 'a2o_stereo_dance_bustAMove01_x',
};
export const CARE_POSE = 'sims-care-pose';
const SECONDS = { embrace: 5, massage: 9, transition: 0.8 };
const EXERCISE_FATIGUE = 0.18;
const DOWN = new Vector3(0, -1, 0);

export const isCarePose = (kind?: SimsDuoKind) =>
  kind === 'comfortHug' || kind === 'groupHug' || (kind !== undefined && isSimsMassage(kind));
export const careDuration = (kind: SimsDuoKind) => isSimsMassage(kind) ? SECONDS.massage : SECONDS.embrace;

export function careStatus(kind: SimsDuoKind): SimsActivityStatus {
  if (kind === 'hug') return 'hugging';
  if (kind === 'comfortHug' || kind === 'groupHug' || isSimsExercise(kind) || isSimsMassage(kind)) return kind;
  return 'waiting';
}

export function completeSimsScene(host: boolean, kind: SimsDuoKind, actor: StudioSimId, needs: Needs, moods: SimsMoodState) {
  if (!isSimsExercise(kind)) needs.company = 0;
  if (!host) return;
  if (kind === 'comfortHug') moods.set(actor, 'comforted');
  if (isSimsExercise(kind)) {
    needs.rest = Math.min(1, needs.rest + EXERCISE_FATIGUE);
    moods.set(actor, 'exercised');
  }
  if (kind === 'shoulderMassage') moods.set(actor, 'massaged');
  if (kind === 'legMassage') {
    needs.rest = Math.max(0, needs.rest - EXERCISE_FATIGUE);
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
          rotation: chain[2].getWorldQuaternion(new Quaternion()) }, true);
      });
    },
    nearArm(point: Vector3) {
      return at(arms[0].chain[0]).distanceToSquared(point) <= at(arms[1].chain[0]).distanceToSquared(point) ? 0 : 1;
    },
    shoulder(index: number) { return at(arms[index].chain[0]); },
    leg(index: number, along: number) {
      return at(arms[index].thigh).lerp(at(arms[index].knee), along);
    },
  };
}

type CareRig = ReturnType<typeof bindSimsCareRig>;

export function poseSimsCare(kind: SimsDuoKind, rigs: CareRig[], time: number) {
  const weight = MathUtils.smoothstep(Math.min(time, careDuration(kind) - time), 0, SECONDS.transition);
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
  } else {
    const [receiver, helper] = rigs;
    const helperArm = helper.nearArm(receiver.shoulder(0));
    const side = receiver.nearArm(helper.shoulder(helperArm));
    const targets: (Vector3 | undefined)[] = [];
    // Alternate pressure along the thigh and across the shoulder at different speeds.
    const stroke = (Math.sin(time * Math.PI) + 1) / 2;
    targets[helperArm] = kind === 'legMassage'
      ? receiver.leg(side, MathUtils.lerp(0.35, 0.85, stroke))
      : receiver.shoulder(1 - side).lerp(receiver.shoulder(side), kind === 'comfortHug' ? 0.3 : 0.65 + stroke * 0.25);
    helper.reach(targets, weight);
  }
  rigs.forEach(rig => rig.refresh?.());
}

const atShoulder = (node: Object3D) => node.getWorldPosition(new Vector3());
