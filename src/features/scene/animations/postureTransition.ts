import * as THREE from 'three';

/** Extract the authored forward travel, compensating the fitted pelvis origin. */
export function createPostureMotion(original: THREE.AnimationClip, fitted: THREE.AnimationClip, hips: THREE.Object3D, root: THREE.Object3D) {
  const source = original.tracks.find(track => track.name === `${hips.name}.position`)!;
  const target = fitted.tracks.find(track => track.name === source.name)!;
  root.updateWorldMatrix(true, true);
  const toRoot = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(hips.parent!.matrixWorld));
  const sourceStart = new THREE.Vector3().fromArray(source.values);
  const targetStart = new THREE.Vector3().fromArray(target.values);
  const position = new THREE.Vector3();
  const scale = root.getWorldScale(new THREE.Vector3()).z;
  const values = Array.from(source.times, (_, frame) => position.fromArray(source.values, frame * 3).sub(sourceStart)
    .sub(new THREE.Vector3().fromArray(target.values, frame * 3).sub(targetStart)).applyMatrix3(toRoot).z * scale);
  const distance = values[values.length - 1];
  if (!distance) throw new Error(`Posture transition ${original.name}: missing forward travel`);
  return { distance, progress: new THREE.LinearInterpolant(source.times, new Float32Array(values.map(value => value / distance)), 1) };
}

/** Fit a posture change to the actual pelvis pose and the target idle endpoint.
 * Navigation owns ground motion; preserve only the clip's vertical deviation.
 * The cached retargeted clip must remain reusable by other interactions.
 */
export function fitPostureTransition(
  clip: THREE.AnimationClip,
  hips: THREE.Object3D,
  idle: THREE.AnimationClip,
  startPosition = hips.position,
): THREE.AnimationClip {
  const name = `${hips.name}.position`;
  const source = clip.tracks.find(track => track.name === name);
  const standing = idle.tracks.find(track => track.name === name);
  if (!source || !standing || clip.duration <= 0) {
    throw new Error(`Posture transition ${clip.name}: missing pelvis track or duration`);
  }
  const fitted = clip.clone();
  const quatTrack = fitted.tracks.find(t => t.name === `${hips.name}.quaternion`);
  if (quatTrack && quatTrack.times.length >= 2) {
    const qPrev = new THREE.Quaternion().fromArray(quatTrack.values, 0);
    const qCur = new THREE.Quaternion();
    const accumJump = new THREE.Quaternion();
    const unwrapped = [qPrev.clone()];
    let jumped = false;
    for (let i = 1; i < quatTrack.times.length; i++) {
      qCur.fromArray(quatTrack.values, i * 4);
      if (qCur.dot(qPrev) < 0) qCur.set(-qCur.x, -qCur.y, -qCur.z, -qCur.w);
      if (qPrev.angleTo(qCur) > 0.5) {
        accumJump.premultiply(qCur.clone().multiply(qPrev.clone().invert()));
        jumped = true;
      }
      qPrev.copy(qCur);
      unwrapped.push(accumJump.clone().invert().multiply(qCur));
    }
    if (jumped) {
      // Spread single-frame slot rotation jumps across the clip to match smooth body yaw blending.
      const identity = new THREE.Quaternion();
      const slerped = new THREE.Quaternion();
      for (let i = 0; i < quatTrack.times.length; i++) {
        slerped.copy(identity).slerp(accumJump, quatTrack.times[i] / clip.duration).multiply(unwrapped[i]);
        slerped.toArray(quatTrack.values, i * 4);
      }
    }
  }
  const track = fitted.tracks.find(track => track.name === name)!;
  const start = startPosition.clone().sub(new THREE.Vector3().fromArray(source.values, 0));
  const end = new THREE.Vector3().fromArray(standing.values, 0)
    .sub(new THREE.Vector3().fromArray(source.values, source.values.length - 3));
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(
    hips.parent!.getWorldQuaternion(new THREE.Quaternion()).invert(),
  );
  const target = new THREE.Vector3().fromArray(standing.values, 0);
  const baseline = new THREE.Vector3(), position = new THREE.Vector3();
  for (let frame = 0; frame < track.times.length; frame++) {
    const progress = track.times[frame] / clip.duration;
    for (let axis = 0; axis < 3; axis++) {
      track.values[frame * 3 + axis] += start.getComponent(axis) * (1 - progress) + end.getComponent(axis) * progress;
    }
    baseline.copy(startPosition).lerp(target, progress);
    position.fromArray(track.values, frame * 3).sub(baseline).projectOnVector(up).add(baseline)
      .toArray(track.values, frame * 3);
  }
  return fitted;
}
