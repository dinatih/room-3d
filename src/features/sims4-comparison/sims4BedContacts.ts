import { MathUtils, Quaternion, Vector3, type Object3D } from 'three';
import { SIMS4_LIMB_CHAINS, solveLimb } from './sims4CuddlePose';
import type { Sims4ObjectMeta } from './sims4Types';

export interface Sims4BedSupport {
  position: readonly [number, number, number];
  quaternion: readonly [number, number, number, number];
  sourceBounds: NonNullable<Sims4ObjectMeta['bbox']>;
  sourceHeight: number;
  mattressHeight: number;
  halfWidth: number;
  halfLength: number;
  massage?: { customerTransition: boolean };
}

// Joint centres sit slightly above the visible contact surface.
const JOINT_CONTACT_CM = 6;
const CONTACT_FADE_CM = 6;
const SEATED_PELVIS_CLEARANCE_CM = 24;

export function fitSims4BedContacts(rig: Object3D, bed: Sims4BedSupport, save: (joint: Object3D) => void) {
  const origin = new Vector3(...bed.position);
  const rotation = new Quaternion(...bed.quaternion).normalize();
  const inverse = rotation.clone().invert();
  const shift = bed.mattressHeight - bed.sourceHeight;
  const { min, max } = bed.sourceBounds;
  const chains = SIMS4_LIMB_CHAINS.map(names => names.map(name => rig.getObjectByName(name)));
  const pelvis = rig.getObjectByName('b__Pelvis__');
  if (!pelvis || chains.some(chain => chain.some(joint => !joint))) return;
  const [leftArm, rightArm, leftLeg, rightLeg] = chains as [Object3D, Object3D, Object3D][];

  const local = (joint: Object3D) => joint.getWorldPosition(new Vector3()).sub(origin).applyQuaternion(inverse);
  const weight = (distance: number, inner: number) => 1 - MathUtils.smoothstep(distance, inner, inner + CONTACT_FADE_CM);
  const mattressWeight = (point: Vector3, height: number) => {
    const outside = Math.max(min[0] * 100 - point.x, point.x - max[0] * 100,
      min[2] * 100 - point.z, point.z - max[2] * 100);
    return weight(outside, 0) * weight(Math.abs(point.y - height), JOINT_CONTACT_CM);
  };
  const pelvisPoint = local(pelvis);
  const pelvisHeight = MathUtils.clamp(pelvisPoint.y, bed.sourceHeight, bed.sourceHeight + SEATED_PELVIS_CLEARANCE_CM);
  const seat = mattressWeight(pelvisPoint, pelvisHeight);
  const arms = [leftArm, rightArm].map((chain, index) => {
    const palm = rig.getObjectByName(index === 0 ? 'b__L_Stigmata' : 'b__R_Stigmata') ?? chain[2];
    const point = local(palm);
    return { chain, palm, point, weight: mattressWeight(point, bed.sourceHeight) };
  });
  const legs = [leftLeg, rightLeg].map((chain, index) => {
    const toe = rig.getObjectByName(index === 0 ? 'b__L_Toe__' : 'b__R_Toe__') ?? chain[2];
    const foot = chain[2].getWorldPosition(new Vector3());
    const toeY = toe.getWorldPosition(new Vector3()).y;
    // Keep floor contacts above the floor when the clip is retargeted to a different body.
    foot.y -= Math.min(0, toeY);
    const kneeY = chain[1].getWorldPosition(new Vector3()).y;
    return {
      chain, foot,
      floor: weight(toeY, JOINT_CONTACT_CM),
      kneeling: weight(kneeY, JOINT_CONTACT_CM),
      mattress: Math.max(mattressWeight(local(chain[1]), bed.sourceHeight), mattressWeight(local(toe), bed.sourceHeight)),
    };
  });
  const floor = Math.max(...legs.map(leg => leg.floor));
  const kneeling = Math.max(...legs.map(leg => leg.kneeling));
  // A seated actor can follow the mattress while leg IK keeps their feet planted.
  // An actor kneeling beside the bed keeps their root and only reaches with their arms.
  const bodyWeight = (1 - kneeling) * Math.max(seat, (1 - floor) * Math.max(...legs.map(leg => leg.mattress)));
  if (bodyWeight > 0) {
    const root = rig.getWorldPosition(new Vector3()).add(new Vector3(0, shift * bodyWeight, 0).applyQuaternion(rotation));
    save(rig);
    rig.position.copy(rig.parent!.worldToLocal(root));
  }

  function reach(chain: [Object3D, Object3D, Object3D], position: Vector3, influence: number) {
    chain.forEach(save);
    solveLimb(chain, { position, rotation: chain[2].getWorldQuaternion(new Quaternion()), weight: influence });
  }

  for (const leg of legs) {
    if (bodyWeight > 0 && leg.floor > 0) reach(leg.chain, leg.foot, leg.floor);
  }
  for (const arm of arms) {
    if (arm.weight === 0) continue;
    const worldPalm = arm.point.set(
      MathUtils.clamp(arm.point.x, -bed.halfWidth, bed.halfWidth),
      arm.point.y + shift,
      MathUtils.clamp(arm.point.z, -bed.halfLength, bed.halfLength),
    ).applyQuaternion(rotation).add(origin);
    const wrist = arm.chain[2].getWorldPosition(new Vector3()).add(worldPalm)
      .sub(arm.palm.getWorldPosition(new Vector3()));
    reach(arm.chain, wrist, arm.weight);
  }
}
