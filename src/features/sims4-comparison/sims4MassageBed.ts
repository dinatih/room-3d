import { MathUtils, Quaternion, Vector3, type Object3D } from 'three';
import type { Sims4BedSupport } from './sims4BedContacts';
import { SIMS4_LIMB_CHAINS, solveLimb } from './sims4CuddlePose';

const KNEE_CLEARANCE_CM = 6;
const TALL_KNEEL_THIGH_LEAN = MathUtils.degToRad(12);
// Foot orientation and knee spacing from a_kneel_posture_x, facing +Z.
const KNEEL_FOOT_ROTATIONS = [
  new Quaternion(-0.650512, 0.236763, 0.707969, 0.139850).normalize(),
  new Quaternion(0.707919, 0.139921, -0.650604, 0.236616).normalize(),
];
const KNEEL_HALF_SPAN_PER_THIGH_LENGTH = 12.5 / 48.5;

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
    return {
      chain, hip, ankle, thighLength: hip.distanceTo(knee), shinLength: knee.distanceTo(ankle),
      toeHeight: height(toePosition), forward: toePosition.sub(ankle),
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

  const side = legs[0].forward.add(legs[1].forward).dot(acrossBed) > 0 ? -1 : 1;
  const outward = acrossBed.multiplyScalar(side);
  const left = new Vector3().crossVectors(outward, up);
  // Keep the stance centred on the sampled feet rather than sliding with the upper body.
  const stance = legs[0].ankle.clone().lerp(legs[1].ankle, 0.5);
  const knees = legs.map(({ hip, thighLength }, index) => {
    const span = thighLength * KNEEL_HALF_SPAN_PER_THIGH_LENGTH * (index === 0 ? 1 : -1);
    const lateral = stance.clone().sub(hip).dot(left) + span;
    const reachAlongFloor = Math.sqrt(Math.max(0, thighLength ** 2 - lateral ** 2));
    const thighRise = reachAlongFloor * Math.cos(TALL_KNEEL_THIGH_LEAN);
    return { hip, reachAlongFloor, thighRise, lateral };
  });
  // Drop the hips just far enough for both thighs to reach the knee pivots at floor level.
  const lowering = Math.max(drop, ...knees.map(knee => height(knee.hip) - KNEE_CLEARANCE_CM - knee.thighRise));
  const shift = up.clone().multiplyScalar(-lowering);
  const targets = knees.map(({ hip, reachAlongFloor, lateral }) => {
    const vertical = KNEE_CLEARANCE_CM - (height(hip) - lowering);
    const towardBed = Math.sqrt(Math.max(0, reachAlongFloor ** 2 - vertical ** 2));
    return hip.clone().add(shift).addScaledVector(up, vertical).addScaledVector(left, lateral)
      .addScaledVector(outward, -towardBed);
  });
  const clearance = Math.max(0, ...targets.map(knee => bed.halfWidth + KNEE_CLEARANCE_CM - knee.clone().sub(origin).dot(outward)));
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
  const facing = rotation.clone().multiply(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(-side, 0, 0)));
  legs.forEach(({ chain, hip, shinLength }, index) => {
    const knee = targets[index];
    chain.forEach(save);
    solveLimb(chain, {
      position: knee.clone().addScaledVector(outward, shinLength),
      rotation: facing.clone().multiply(KNEEL_FOOT_ROTATIONS[index]),
      weight: 1,
      bend: knee.clone().sub(hip).sub(shift),
    });
  });
  for (const { chain, position, rotation } of hands) {
    chain.forEach(save);
    solveLimb(chain, { position, rotation, weight: 1 });
  }
}
