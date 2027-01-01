import { MathUtils, Quaternion, Vector3, type Object3D } from 'three';
import type { Sims4BedSupport } from './sims4BedContacts';
import { SIMS4_LIMB_CHAINS, solveLimb } from './sims4CuddlePose';

// Keep a slight knee bend even when the source pose locks the leg straight.
const KNEE_FLEX_COS = Math.cos(MathUtils.degToRad(25));

export function fitSims4MassageBed(rig: Object3D, bed: Sims4BedSupport, save: (joint: Object3D) => void) {
  const rotation = new Quaternion(...bed.quaternion).normalize();
  const up = new Vector3(0, 1, 0).applyQuaternion(rotation);
  const acrossBed = new Vector3(1, 0, 0).applyQuaternion(rotation);
  const origin = new Vector3(...bed.position);
  const legs = ([2, 3] as const).map(index => {
    const bones = SIMS4_LIMB_CHAINS[index].map(name => rig.getObjectByName(name));
    const toe = rig.getObjectByName(index === 2 ? 'b__L_Toe__' : 'b__R_Toe__');
    if (!toe || bones.some(bone => !bone)) throw new Error('Repères de jambe du rig Sims 4 introuvables.');
    const chain = bones as [Object3D, Object3D, Object3D];
    const ankle = chain[2].getWorldPosition(new Vector3());
    const toePosition = toe.getWorldPosition(new Vector3());
    return { chain, ankle, toeHeight: toePosition.clone().sub(origin).dot(up), forward: toePosition.sub(ankle) };
  });
  const drop = (bed.sourceHeight - bed.mattressHeight) * (bed.massage?.customerTransition
    ? MathUtils.smoothstep(Math.min(...legs.map(leg => leg.toeHeight)), 0, bed.sourceHeight)
    : 1);
  if (drop <= 0) return;

  const root = rig.getWorldPosition(new Vector3()).addScaledVector(up, -drop);
  save(rig);
  rig.position.copy(rig.parent!.worldToLocal(root));

  // Both feet step away from the long side together, preserving their stagger along the bed.
  const backward = acrossBed.multiplyScalar(legs[0].forward.clone().add(legs[1].forward).dot(acrossBed) > 0 ? -1 : 1);
  const bend = backward.clone().negate();
  for (const { chain, ankle, toeHeight } of legs) {
    const soleLift = drop - toeHeight;
    if (soleLift <= 0) continue;

    const [thigh, calf, foot] = chain;
    const hip = thigh.getWorldPosition(new Vector3());
    const knee = calf.getWorldPosition(new Vector3());
    const shiftedAnkle = foot.getWorldPosition(new Vector3());
    const thighLength = hip.distanceTo(knee);
    const calfLength = knee.distanceTo(shiftedAnkle);
    const flexedReachSq = thighLength ** 2 + calfLength ** 2 + 2 * thighLength * calfLength * KNEE_FLEX_COS;
    const reachSq = Math.min(flexedReachSq, hip.distanceToSquared(shiftedAnkle));
    const target = ankle.addScaledVector(up, -toeHeight);
    const offset = target.clone().sub(hip);
    const along = offset.dot(backward);
    const acrossSq = offset.lengthSq() - along ** 2;
    // Use a fixed setback for the height difference, limited by reach as the hips move.
    const setback = Math.sqrt(Math.max(0, drop * (2 * Math.sqrt(flexedReachSq) - drop)));
    const maxSetback = Math.max(0, Math.sqrt(Math.max(0, reachSq - acrossSq)) - along);
    target.addScaledVector(backward, Math.min(maxSetback, setback * Math.min(1, soleLift / drop)));
    chain.forEach(save);
    solveLimb(chain, { position: target, rotation: foot.getWorldQuaternion(new Quaternion()), weight: 1, bend });
  }
}
