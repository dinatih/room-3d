import { Object3D, Quaternion, Vector3, type AnimationClip } from 'three';
import { SIMS4_LIMB_CHAINS, solveLimb } from '../../sims4-comparison/sims4CuddlePose';

// In the native CAS idle and talk_neutral, the shoulder socket sits 8.8 mm
// below its bind height for a 140 mm clavicle.
const NATIVE_SHOULDER_DEPRESSION = 8.8 / 140;

function raiseClavicle(
  offset: Vector3, up: Vector3, lift: number, wrist: Vector3 | null,
  minReach: number, maxReach: number, raised: Vector3,
): void {
  const lengthSquared = offset.lengthSq();
  const height = offset.dot(up);
  const horizontal = offset.clone().addScaledVector(up, -height).normalize();
  const atLift = (amount: number) => {
    const raisedHeight = Math.min(Math.sqrt(lengthSquared), height + amount);
    return raised.copy(horizontal)
      .multiplyScalar(Math.sqrt(Math.max(0, lengthSquared - raisedHeight ** 2)))
      .addScaledVector(up, raisedHeight);
  };
  if (!wrist) {
    atLift(lift);
    return;
  }
  const isReachable = (amount: number) => {
    const distance = atLift(amount).distanceToSquared(wrist);
    return distance >= minReach ** 2 && distance <= maxReach ** 2;
  };
  if (isReachable(lift)) return;

  // Keep the lift inside the arm's reach when the hand is already near full extension.
  let low = 0;
  let high = lift;
  const keyframePrecision = Math.sqrt(lengthSquared) * 2 ** -23;
  while (high - low > keyframePrecision) {
    const mid = (low + high) / 2;
    if (isReachable(mid)) low = mid;
    else high = mid;
  }
  atLift(low);
}

export function retargetAurigShoulders(clip: AnimationClip, rig: Object3D, armsHangFreely = false): void {
  const neck = rig.getObjectByName('b__Neck__');
  if (!neck) throw new Error(`Repère de thorax auRig introuvable pour « ${clip.name} »`);
  const up = neck.position.clone().normalize();
  const arms = (['L', 'R'] as const).map((side, index) => {
    const names = [`b__${side}_Clavicle__`, ...SIMS4_LIMB_CHAINS[index]] as const;
    const tracks = names.map(name => {
      const track = clip.tracks.find(track => track.name === `${name}.quaternion`);
      if (!track) throw new Error(`Piste auRig introuvable pour « ${clip.name} » · ${name}`);
      return track;
    });
    const [clavicle, upper, forearm, hand] = names.map(name => {
      const source = rig.getObjectByName(name);
      if (!source) throw new Error(`Os auRig introuvable pour « ${clip.name} » · ${name}`);
      const joint = new Object3D();
      joint.position.copy(source.position);
      joint.quaternion.copy(source.quaternion);
      return joint;
    });
    clavicle.add(upper);
    upper.add(forearm);
    forearm.add(hand);
    const restOffset = upper.position.clone().applyQuaternion(clavicle.quaternion);
    return {
      tracks, joints: [clavicle, upper, forearm, hand],
      limb: [upper, forearm, hand] as [Object3D, Object3D, Object3D],
      clavicle, upper, forearm, hand,
      relaxedHeight: restOffset.dot(up) - restOffset.length() * NATIVE_SHOULDER_DEPRESSION,
      minReach: Math.abs(forearm.position.length() - hand.position.length()),
      maxReach: forearm.position.length() + hand.position.length(),
      offset: new Vector3(),
    };
  });

  const times = arms[0].tracks[0].times;
  if (arms.some(({ tracks }) => tracks.some(track =>
    track.times.length !== times.length || !track.times.every((time, index) => time === times[index])
  ))) throw new Error(`Pistes des bras auRig désynchronisées pour « ${clip.name} »`);

  // Standing idles have no hand contact. Remove each shoulder's constant
  // downward bias and let the arm follow while keeping its authored angles.
  const idleLifts = armsHangFreely ? arms.map(({ relaxedHeight, tracks, offset, upper, clavicle }) => {
    let height = 0;
    for (let frame = 0; frame < times.length; frame++) {
      clavicle.quaternion.fromArray(tracks[0].values, frame * 4);
      height += offset.copy(upper.position).applyQuaternion(clavicle.quaternion).dot(up);
    }
    return Math.max(0, relaxedHeight - height / times.length);
  }) : null;

  const shoulder = new Vector3();
  const raised = new Vector3();
  const wristFromClavicle = new Vector3();
  const swing = new Quaternion();
  const upperRotation = new Quaternion();
  const target = { position: new Vector3(), rotation: new Quaternion(), bend: new Vector3(), weight: 1 };

  for (let frame = 0; frame < times.length; frame++) {
    const key = frame * 4;
    for (const { joints, tracks, offset, upper, clavicle } of arms) {
      joints.forEach((joint, i) => joint.quaternion.fromArray(tracks[i].values, key));
      offset.copy(upper.position).applyQuaternion(clavicle.quaternion);
    }
    // Correct only the depression the two shoulders have in common, retaining asymmetry in the gesture.
    const sharedLift = idleLifts ? 0 : Math.min(...arms.map(({ relaxedHeight, offset }) => relaxedHeight - offset.dot(up)));

    for (const [index, arm] of arms.entries()) {
      const lift = idleLifts?.[index] ?? sharedLift;
      if (lift <= 0) continue;
      const { joints, tracks, offset, clavicle, upper, forearm, hand, minReach, maxReach, limb } = arm;
      upper.getWorldQuaternion(upperRotation);
      if (!idleLifts) {
        hand.getWorldPosition(target.position);
        hand.getWorldQuaternion(target.rotation);
        forearm.getWorldPosition(target.bend).sub(upper.getWorldPosition(shoulder));
        wristFromClavicle.copy(target.position).sub(clavicle.position);
      }
      raiseClavicle(offset, up, lift, idleLifts ? null : wristFromClavicle, minReach, maxReach, raised);
      clavicle.quaternion.premultiply(swing.setFromUnitVectors(offset.normalize(), raised.normalize())).normalize();
      upper.quaternion.copy(clavicle.quaternion).invert().multiply(upperRotation);
      if (!idleLifts) solveLimb(limb, target);
      joints.forEach((joint, i) => joint.quaternion.toArray(tracks[i].values, key));
    }
  }
}
