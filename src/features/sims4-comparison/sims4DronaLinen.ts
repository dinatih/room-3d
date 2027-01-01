import { MathUtils, Quaternion, Vector3, type Group } from 'three';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import { DRONA_PULL_BAND_GRIP, DRONA_SLIDE_TRAVEL } from '../scene/items/Drona';
import { DRONA_SE_ITEMS, KALLAX_SE_ASSEMBLY_YAW, KALLAX_SE_DRONA_POSITIONS, LINEN_DRONA_ID } from '../scene/items/kallaxSeDrona';
import { previewPlaybackTime } from '../scene/sims4/aurigRuntime';
import { sample, SIMS4_LIMB_CHAINS, solveLimb } from './sims4CuddlePose';
import type { Sims4DronaLinenPlacement, Vec3Tuple } from './sims4Types';

export function isDronaLinenClip(clip: string): boolean {
  return /^a2o_storageLockers_(?:open|close)_x$/.test(clip);
}

const up = new Vector3(0, 1, 0);

export function createDronaLinenPreview(
  placement: Sims4DronaLinenPlacement,
  lockerToActor: Quaternion,
  actorPosition: Vec3Tuple,
  actorRotation: Quaternion,
  playback: PreviewPlayback,
) {
  const rotation = actorRotation.clone().multiply(lockerToActor).normalize();
  const assemblyRotation = rotation.clone().multiply(new Quaternion().setFromAxisAngle(up, KALLAX_SE_ASSEMBLY_YAW));
  const outward = new Vector3(0, 0, -1).applyQuaternion(assemblyRotation);
  const linenCell = KALLAX_SE_DRONA_POSITIONS[DRONA_SE_ITEMS[LINEN_DRONA_ID].index];
  const gripOffset = new Vector3(...linenCell).add(new Vector3(...DRONA_PULL_BAND_GRIP)).applyQuaternion(assemblyRotation);
  const grip = new Vector3(...placement.gripCenter).multiplyScalar(100).applyQuaternion(actorRotation)
    .add(new Vector3(...actorPosition)).addScaledVector(outward, -DRONA_SLIDE_TRAVEL / 2);
  grip.y = gripOffset.y;
  const objectPosition = grip.clone().sub(gripOffset).toArray();
  const wristRotation = actorRotation.clone().multiply(new Quaternion(...placement.wristRotation)).normalize();
  const frame = () => sample(placement.frames, playback.ready ? previewPlaybackTime(playback, playback.duration) : 0,
    ([p0, w0], [p1, w1], t) => [MathUtils.lerp(p0, p1, t), MathUtils.lerp(w0, w1, t)]);

  function adjustPose(rig: Group) {
    const [progress, weight] = frame();
    if (weight <= 0) return;
    const [upper, lower, hand] = SIMS4_LIMB_CHAINS[0].map(name => rig.getObjectByName(name));
    const thumb = rig.getObjectByName('b__L_Thumb1__');
    const fingers = rig.getObjectByName('b__L_Mid0__');
    if (!upper || !lower || !hand || !thumb || !fingers) throw new Error('Repères de prise du Dröna absents du rig Sims 4');
    const fingerCenter = thumb.getWorldPosition(new Vector3()).lerp(fingers.getWorldPosition(new Vector3()), 0.5);
    const wrist = hand.getWorldPosition(new Vector3());
    const offset = wrist.sub(fingerCenter).applyQuaternion(hand.getWorldQuaternion(new Quaternion()).invert());
    // At full contact the fingers stay on the moving pull-band while the elbow follows the authored pose.
    const position = grip.clone().addScaledVector(outward, DRONA_SLIDE_TRAVEL * progress)
      .add(offset.applyQuaternion(wristRotation));
    solveLimb([upper, lower, hand], { position, rotation: wristRotation, weight });
  }

  return {
    objectPosition,
    objectQuaternion: rotation.toArray(),
    slideProgress: () => frame()[0],
    adjustPose,
  };
}
