import { MathUtils, Quaternion, Vector3, type Object3D } from 'three';
import type { Sims4BedSupport } from './sims4BedContacts';
import { SIMS4_LIMB_CHAINS, solveLimb } from './sims4CuddlePose';

const KNEE_CLEARANCE_CM = 6;
const TALL_KNEEL_THIGH_LEAN = MathUtils.degToRad(12);

function limbChain(rig: Object3D, index: 0 | 1 | 2 | 3) {
  return SIMS4_LIMB_CHAINS[index].map(name => {
    const bone = rig.getObjectByName(name);
    if (!bone) throw new Error(`Repère de massage Sims 4 introuvable : ${name}`);
    return bone;
  }) as [Object3D, Object3D, Object3D];
}

export function fitSims4MassageBed(rig: Object3D, bed: Sims4BedSupport, save: (joint: Object3D) => void) {
  const rotation = new Quaternion(...bed.quaternion).normalize();
  const up = new Vector3(0, 1, 0).applyQuaternion(rotation);
  const acrossBed = new Vector3(1, 0, 0).applyQuaternion(rotation);
  const origin = new Vector3(...bed.position);
  const height = (point: Vector3) => point.clone().sub(origin).dot(up);
  const legs = ([2, 3] as const).map(index => {
    const chain = limbChain(rig, index);
    const [thigh, calf, foot] = chain;
    const toe = rig.getObjectByName(index === 2 ? 'b__L_Toe__' : 'b__R_Toe__');
    if (!toe) throw new Error('Repère d’orteil du rig Sims 4 introuvable.');
    const hip = thigh.getWorldPosition(new Vector3());
    const knee = calf.getWorldPosition(new Vector3());
    const ankle = foot.getWorldPosition(new Vector3());
    const toePosition = toe.getWorldPosition(new Vector3());
    const toeOffset = toePosition.clone().sub(ankle);
    return {
      chain, hip, ankle, thighLength: hip.distanceTo(knee), shinLength: knee.distanceTo(ankle),
      toeHeight: height(toePosition), toeOffset,
      forward: toeOffset.clone().projectOnPlane(up).normalize(),
    };
  });

  const lowestToe = Math.min(...legs.map(leg => leg.toeHeight));
  const drop = (bed.sourceHeight - bed.mattressHeight) * (bed.massage?.customerTransition
    ? MathUtils.smoothstep(lowestToe, 0, bed.sourceHeight)
    : 1);
  if (drop <= 0) return;

  const moveRig = (shift: Vector3) => {
    const root = rig.getWorldPosition(new Vector3()).add(shift);
    save(rig);
    rig.position.copy(rig.parent!.worldToLocal(root));
  };
  const mattressShift = new Vector3().addScaledVector(up, -drop);
  if (bed.massage?.customerTransition || lowestToe >= drop) {
    moveRig(mattressShift);
    for (const { chain, toeHeight } of legs) {
      if (toeHeight >= drop) continue;
      const foot = chain[2];
      chain.forEach(save);
      solveLimb(chain, {
        position: foot.getWorldPosition(new Vector3()).addScaledVector(up, drop - toeHeight),
        rotation: foot.getWorldQuaternion(new Quaternion()),
        weight: 1,
      });
    }
    return;
  }

  // The bed determines clearance. The sampled stance determines the direction of the kneel.
  const stance = legs[0].ankle.clone().lerp(legs[1].ankle, 0.5);
  const outward = acrossBed.multiplyScalar(stance.clone().sub(origin).dot(acrossBed) < 0 ? -1 : 1);
  const backward = legs[0].forward.clone().add(legs[1].forward).negate();
  if (backward.lengthSq() <= Number.EPSILON) backward.crossVectors(up, legs[0].hip.clone().sub(legs[1].hip));
  backward.normalize();
  const left = new Vector3().crossVectors(backward, up);
  const knees = legs.map(({ hip, ankle, thighLength }) => {
    const lateral = ankle.clone().sub(hip).dot(left);
    const reachAlongFloor = Math.sqrt(Math.max(0, thighLength ** 2 - lateral ** 2));
    const thighRise = reachAlongFloor * Math.cos(TALL_KNEEL_THIGH_LEAN);
    return { hip, reachAlongFloor, thighRise, lateral };
  });
  // Drop the hips just far enough for both thighs to reach the knee pivots at floor level.
  const lowering = Math.max(drop, ...knees.map(knee => height(knee.hip) - KNEE_CLEARANCE_CM - knee.thighRise));
  const shift = up.clone().multiplyScalar(-lowering);
  const targets = knees.map(({ hip, reachAlongFloor, lateral }) => {
    const vertical = KNEE_CLEARANCE_CM - (height(hip) - lowering);
    const forwardReach = Math.sqrt(Math.max(0, reachAlongFloor ** 2 - vertical ** 2));
    return hip.clone().add(shift).addScaledVector(up, vertical).addScaledVector(left, lateral)
      .addScaledVector(backward, -forwardReach);
  });
  const clearance = Math.max(0, ...targets.map((knee, index) => {
    const inwardShin = Math.min(0, legs[index].shinLength * backward.dot(outward));
    return bed.halfWidth + KNEE_CLEARANCE_CM - knee.clone().sub(origin).dot(outward) - inwardShin;
  }));
  shift.addScaledVector(outward, clearance);
  targets.forEach(knee => knee.addScaledVector(outward, clearance));

  // Preserve the animated hand paths as the hips settle into the kneel.
  const hands = ([0, 1] as const).map(index => {
    const chain = limbChain(rig, index);
    return {
      chain, position: chain[2].getWorldPosition(new Vector3()).add(mattressShift),
      rotation: chain[2].getWorldQuaternion(new Quaternion()),
    };
  });

  moveRig(shift);
  legs.forEach(({ chain, hip, shinLength, forward, toeHeight, toeOffset }, index) => {
    const knee = targets[index];
    // Flex each ankle in its own sagittal plane, with the toes pointing back to the floor.
    const heading = forward.lengthSq() ? forward : backward.clone().negate();
    const originalPitch = Math.atan2(-toeOffset.dot(up), toeOffset.dot(heading));
    const toeDrop = MathUtils.clamp(KNEE_CLEARANCE_CM - toeHeight, 0, KNEE_CLEARANCE_CM);
    const kneelingPitch = Math.PI - Math.asin(Math.min(1, toeDrop / toeOffset.length()));
    const pitchAxis = new Vector3().crossVectors(up, heading);
    const footRotation = new Quaternion().setFromAxisAngle(pitchAxis, kneelingPitch - originalPitch)
      .multiply(chain[2].getWorldQuaternion(new Quaternion()));
    chain.forEach(save);
    solveLimb(chain, {
      position: knee.clone().addScaledVector(backward, shinLength),
      rotation: footRotation,
      weight: 1,
      bend: knee.clone().sub(hip).sub(shift),
    });
  });
  for (const { chain, position, rotation } of hands) {
    chain.forEach(save);
    solveLimb(chain, { position, rotation, weight: 1 });
  }
}
