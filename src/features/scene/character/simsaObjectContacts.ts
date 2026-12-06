import { MathUtils, Quaternion, Vector3, type AnimationAction, type Object3D } from 'three';
import { solveLimb } from '../../sims4-comparison/sims4CuddlePose';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
import { FRIDGE_GRIP } from '../items/Fridge';

export const PLATE_RADIUS = 10.5;
export const PLATE_TOP = 3;
const UP = new Vector3(0, 1, 0);
export const PLATE_TILT = new Quaternion().setFromUnitVectors(UP, new Vector3(-1, 0, -1).normalize());
const PLATE_NORMAL = UP.clone().applyQuaternion(PLATE_TILT);

export function bindObjectContacts(world: Object3D, rig: Object3D) {
  function bone(name: string) {
    const node = rig.getObjectByName(name);
    if (!node) throw new Error(`Repère de contact auRig introuvable : ${name}`);
    return node;
  }
  const arms = (['R', 'L'] as const).map(side => ({
    chain: [bone(`b__${side}_UpperArm__`), bone(`b__${side}_Forearm__`), bone(`b__${side}_Hand__`)] as [Object3D, Object3D, Object3D],
    grip: bone(`b__${side}_Stigmata`),
    rotations: [new Quaternion(), new Quaternion(), new Quaternion()],
  }));
  let adjusted: typeof arms[number] | undefined;
  const target = new Vector3();
  const wrist = new Vector3();
  const grip = new Vector3();
  const plateTop = new Vector3();
  const normal = new Vector3();
  const direction = new Vector3();
  const rotation = new Quaternion();

  return {
    restore() {
      adjusted?.chain.forEach((joint, index) => joint.quaternion.copy(adjusted!.rotations[index]));
      adjusted = undefined;
    },
    apply(action: AnimationAction, counterOffset: readonly [number, number, number] = [0, 0, 0],
      inspect?: (hand: Vector3, target: Vector3) => void) {
      const clip = action.getClip().name;
      const opening = clip === SIMS4_HOUSEHOLD.fridge[0];
      const closing = clip === SIMS4_HOUSEHOLD.fridgeClose[0];
      const washing = clip === SIMS4_HOUSEHOLD.dishes[1];
      const wiping = clip === SIMS4_HOUSEHOLD.cleanCounter[1] || clip === SIMS4_HOUSEHOLD.prepare[0];
      if (!opening && !closing && !washing && !wiping) return;
      const arm = arms[closing ? 1 : 0];
      let weight: number;
      if (wiping) {
        // Keep the authored horizontal sweep and set the grip above the 93 cm worktop.
        arm.grip.getWorldPosition(target);
        target.set(target.x + counterOffset[0], 95 + counterOffset[1], target.z + counterOffset[2]);
        weight = 1;
      } else if (washing) {
        const holding = arms[1].grip;
        // Project the scrubbing stroke onto the top of the tilted plate.
        holding.localToWorld(plateTop.set(0, PLATE_RADIUS / holding.getWorldScale(normal).y, 0));
        holding.getWorldQuaternion(rotation);
        normal.copy(PLATE_NORMAL).applyQuaternion(rotation);
        plateTop.addScaledVector(normal, PLATE_TOP);
        direction.copy(arm.grip.getWorldPosition(grip)).sub(plateTop);
        direction.addScaledVector(normal, -direction.dot(normal)).clampLength(0, PLATE_RADIUS);
        target.copy(plateTop).add(direction);
        weight = 1;
      } else {
        const handle = world.getObjectByName(FRIDGE_GRIP);
        if (!handle) return;
        // The source reaches with the right hand at opening and the left on return.
        const time = action.time;
        weight = opening
          ? MathUtils.smoothstep(time, 0.08, 0.2) * (1 - MathUtils.smoothstep(time, 0.4, 0.68))
          : MathUtils.smoothstep(time, 0.2, 0.4) * (1 - MathUtils.smoothstep(time, 0.64, 0.85));
        if (weight === 0) return;
        handle.getWorldPosition(target);
      }
      if (wiping) plateTop.copy(target);
      const hand = arm.chain[2];
      target.add(hand.getWorldPosition(wrist)).sub(arm.grip.getWorldPosition(grip));
      arm.chain.forEach((joint, index) => arm.rotations[index].copy(joint.quaternion));
      solveLimb(arm.chain, { position: target, rotation: hand.getWorldQuaternion(rotation), weight }, true);
      adjusted = arm;
      if (wiping && inspect) inspect(arm.grip.getWorldPosition(grip), plateTop);
    },
  };
}
