import * as THREE from 'three';
import { BATH_CLIP_STAND } from '../bathtubData';

export function measureSims4ClipRootTravel(clip: THREE.AnimationClip, boneName = 'b__ROOT_bind__'): number {
  const track = clip.tracks.find(t => t.name === `${boneName}.position`);
  if (!track || track.values.length < 6) {
    throw new Error(`Missing root position track for clip ${clip.name}`);
  }
  const dx = track.values[track.values.length - 3] - track.values[0];
  const dz = track.values[track.values.length - 1] - track.values[2];
  return Math.hypot(dx, dz);
}

function mirrorBoneName(name: string): string {
  return name.replace(/^b__(CAS_)?([LR])_/, (_, cas: string | undefined, side: string) =>
    `b__${cas ?? ''}${side === 'L' ? 'R' : 'L'}_`);
}

function reflectQuatX(q: THREE.Quaternion): THREE.Quaternion {
  return new THREE.Quaternion(q.x, -q.y, -q.z, q.w);
}

const mirroredClipCache = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();

/** Mirror an auRig clip across the local YZ plane (X -> -X, swapping L/R bones).
 * Used for asymmetric entry/exit transitions when the furniture opens on the opposite side.
 */
export function mirrorSims4ClipX(clip: THREE.AnimationClip, rig: THREE.Object3D): THREE.AnimationClip {
  const cached = mirroredClipCache.get(clip);
  if (cached) return cached;
  const cloneTree = (src: THREE.Object3D, byName: Map<string, THREE.Object3D>): THREE.Object3D => {
    const node = new THREE.Object3D();
    node.name = src.name;
    node.position.copy(src.position);
    node.quaternion.copy(src.quaternion);
    node.scale.copy(src.scale);
    if (node.name) byName.set(node.name, node);
    for (const child of src.children) {
      if (!(child as THREE.Mesh).isMesh) {
        node.add(cloneTree(child, byName));
      }
    }
    return node;
  };

  const animNodes = new Map<string, THREE.Object3D>();
  const outNodes = new Map<string, THREE.Object3D>();
  const animRoot = new THREE.Group();
  animRoot.add(cloneTree(rig, animNodes));
  const outRoot = new THREE.Group();
  outRoot.add(cloneTree(rig, outNodes));
  animRoot.updateMatrixWorld(true);
  outRoot.updateMatrixWorld(true);

  // Precompute bind-pose local-frame alignment between each bone and its L/R pair.
  const bindAlign = new Map<string, THREE.Quaternion>();
  for (const [name, bone] of animNodes) {
    const pair = animNodes.get(mirrorBoneName(name)) ?? bone;
    const qb = bone.getWorldQuaternion(new THREE.Quaternion());
    const qp = pair.getWorldQuaternion(new THREE.Quaternion());
    bindAlign.set(name, reflectQuatX(qp).invert().multiply(qb));
  }

  // Collect all unique sample times from the clip's tracks.
  const timeSet = new Set<number>();
  const animatedBones = new Set<string>();
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf('.');
    if (dot < 0) continue;
    const boneName = track.name.slice(0, dot);
    const prop = track.name.slice(dot + 1);
    if ((prop !== 'position' && prop !== 'quaternion' && prop !== 'scale') || !animNodes.has(boneName)) continue;
    animatedBones.add(boneName);
    for (let i = 0; i < track.times.length; i++) timeSet.add(track.times[i]);
  }
  const times = Array.from(timeSet).sort((a, b) => a - b);
  if (!times.length) return clip.clone();

  const recorded = new Map<string, { pos?: number[]; quat?: number[] }>();
  for (const boneName of animatedBones) {
    const mirroredName = mirrorBoneName(boneName);
    const posTrack = clip.tracks.some(t => t.name === `${mirroredName}.position`);
    const quatTrack = clip.tracks.some(t => t.name === `${mirroredName}.quaternion`);
    recorded.set(boneName, { pos: posTrack ? [] : undefined, quat: quatTrack ? [] : undefined });
  }

  const mixer = new THREE.AnimationMixer(animRoot);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const wp = new THREE.Vector3();
  const wq = new THREE.Quaternion();
  const pq = new THREE.Quaternion();
  const parentInv = new THREE.Matrix4();

  for (const t of times) {
    mixer.setTime(t);
    animRoot.updateMatrixWorld(true);

    outRoot.updateMatrixWorld(false);
    outRoot.traverse(b => {
      if (b === outRoot) return;
      const pair = animNodes.get(mirrorBoneName(b.name));
      if (!pair) {
        b.updateMatrix();
        b.matrixWorld.multiplyMatrices(b.parent!.matrixWorld, b.matrix);
        return;
      }
      pair.getWorldPosition(wp);
      wp.x = -wp.x;
      pair.getWorldQuaternion(wq);
      const mirroredWorldQuat = reflectQuatX(wq).multiply(bindAlign.get(b.name)!);
      parentInv.copy(b.parent!.matrixWorld).invert();
      b.position.copy(wp).applyMatrix4(parentInv);
      b.parent!.getWorldQuaternion(pq);
      b.quaternion.copy(pq.invert().multiply(mirroredWorldQuat)).normalize();
      b.updateMatrix();
      b.matrixWorld.multiplyMatrices(b.parent!.matrixWorld, b.matrix);

      const rec = recorded.get(b.name);
      if (rec?.pos) rec.pos.push(b.position.x, b.position.y, b.position.z);
      if (rec?.quat) rec.quat.push(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    });
  }

  const mirroredTracks: THREE.KeyframeTrack[] = [];
  for (const [boneName, rec] of recorded) {
    if (rec.pos) mirroredTracks.push(new THREE.VectorKeyframeTrack(`${boneName}.position`, times, rec.pos));
    if (rec.quat) mirroredTracks.push(new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, rec.quat));
  }
  const result = new THREE.AnimationClip(`${clip.name}_mirrorX`, clip.duration, mirroredTracks, clip.blendMode);
  mirroredClipCache.set(clip, result);
  return result;
}

/** Remove single-frame Sims 4 parent-slot cuts so root motion stays continuous. */
export function unwrapSlotTransition(
  clip: THREE.AnimationClip,
  side: 'entry' | 'exit',
  rootBoneName = 'b__ROOT_bind__',
): THREE.AnimationClip {
  const unwrapped = clip.clone();
  const posTrack = unwrapped.tracks.find(track => track.name === `${rootBoneName}.position`);
  const quatTrack = unwrapped.tracks.find(track => track.name === `${rootBoneName}.quaternion`);
  if (!posTrack || !quatTrack || quatTrack.times.length < 2) return unwrapped;

  let cut = -1;
  let maxAngle = 0.5;
  const qPrev = new THREE.Quaternion();
  const qCur = new THREE.Quaternion();
  for (let i = 1; i < quatTrack.times.length; i++) {
    qPrev.fromArray(quatTrack.values, (i - 1) * 4);
    qCur.fromArray(quatTrack.values, i * 4);
    if (qPrev.dot(qCur) < 0) qCur.set(-qCur.x, -qCur.y, -qCur.z, -qCur.w);
    const angle = qPrev.angleTo(qCur);
    if (angle > maxAngle) {
      maxAngle = angle;
      cut = i;
    }
  }
  if (cut < 0) return unwrapped;

  const fixedIdx = side === 'entry' ? cut : cut - 1;
  const movingIdx = side === 'entry' ? cut - 1 : cut;
  const fFix = new THREE.Vector3(0, 0, 1).applyQuaternion(qPrev.fromArray(quatTrack.values, fixedIdx * 4)).setY(0).normalize();
  const fMov = new THREE.Vector3(0, 0, 1).applyQuaternion(qCur.fromArray(quatTrack.values, movingIdx * 4)).setY(0).normalize();
  const rawYaw = Math.atan2(fMov.z * fFix.x - fMov.x * fFix.z, fMov.x * fFix.x + fMov.z * fFix.z);
  // The slot and standing frames differ by a quarter turn.
  const dYaw = Math.round(rawYaw / (Math.PI / 2)) * (Math.PI / 2);
  const qDelta = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dYaw);
  const pFix = new THREE.Vector3().fromArray(posTrack.values, fixedIdx * 3);
  const pMov = new THREE.Vector3().fromArray(posTrack.values, movingIdx * 3).applyQuaternion(qDelta);
  const offset = pFix.sub(pMov).setY(0);

  const startIdx = side === 'entry' ? 0 : cut;
  const endIdx = side === 'entry' ? cut : posTrack.times.length;
  const point = new THREE.Vector3();
  for (let i = startIdx; i < endIdx; i++) {
    point.fromArray(posTrack.values, i * 3).applyQuaternion(qDelta).add(offset).toArray(posTrack.values, i * 3);
    qCur.fromArray(quatTrack.values, i * 4).premultiply(qDelta).toArray(quatTrack.values, i * 4);
  }
  for (let i = 1; i < quatTrack.times.length; i++) {
    qPrev.fromArray(quatTrack.values, (i - 1) * 4);
    qCur.fromArray(quatTrack.values, i * 4);
    if (qPrev.dot(qCur) < 0) qCur.set(-qCur.x, -qCur.y, -qCur.z, -qCur.w).toArray(quatTrack.values, i * 4);
  }
  return unwrapped;
}

/** Express the bath sequence in the standing actor's frame, keeping its pose in the tub. */
export function fitBathClip(clip: THREE.AnimationClip, side?: 'entry' | 'exit'): THREE.AnimationClip {
  const fitted = side ? unwrapSlotTransition(clip, side) : clip.clone();
  const position = fitted.tracks.find(track => track.name === 'b__ROOT_bind__.position');
  const rotation = fitted.tracks.find(track => track.name === 'b__ROOT_bind__.quaternion');
  if (!position || !rotation) throw new Error(`Missing bath root tracks for ${clip.name}`);

  const toStanding = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -BATH_CLIP_STAND.yaw);
  const origin = new THREE.Vector3(-BATH_CLIP_STAND.x / 100, 0, -BATH_CLIP_STAND.z / 100);
  const exitCorrection = side === 'exit'
    ? new THREE.Vector3().fromArray(position.values, position.values.length - 3).add(origin).setY(0)
    : new THREE.Vector3();
  const point = new THREE.Vector3();
  for (const [index, time] of position.times.entries()) {
    point.fromArray(position.values, index * 3).add(origin)
      .addScaledVector(exitCorrection, -time / fitted.duration)
      .applyQuaternion(toStanding).toArray(position.values, index * 3);
  }
  const orientation = new THREE.Quaternion();
  for (let index = 0; index < rotation.times.length; index++) {
    orientation.fromArray(rotation.values, index * 4).premultiply(toStanding).toArray(rotation.values, index * 4);
  }
  return fitted;
}

/** Keep the frames in the shower slot; Studio navigation handles crossing the door. */
export function fitShowerTransition(clip: THREE.AnimationClip, side: 'entry' | 'exit'): THREE.AnimationClip {
  // The baked 30 fps clips change parent on frame 22 (into the shower) and 11 (out of it).
  return side === 'entry'
    ? THREE.AnimationUtils.subclip(clip, clip.name, 22, Infinity)
    : THREE.AnimationUtils.subclip(clip, clip.name, 0, 11);
}

/** Fit a posture change to the actual pelvis pose and the target idle endpoint.
 * Navigation owns ground motion; preserve only the clip's vertical deviation.
 * The cached retargeted clip must remain reusable by other interactions.
 */
const fittedPostureCache = new WeakMap<THREE.AnimationClip, Map<string, THREE.AnimationClip>>();

export function fitPostureTransition(
  clip: THREE.AnimationClip,
  hips: THREE.Object3D,
  idle: THREE.AnimationClip,
  startPosition = hips.position,
  preserveHorizontal = false,
): THREE.AnimationClip {
  const cacheKey = `${hips.name}|${idle.uuid}|${startPosition.x.toFixed(4)},${startPosition.y.toFixed(4)},${startPosition.z.toFixed(4)}|${preserveHorizontal ? 1 : 0}`;
  let byKey = fittedPostureCache.get(clip);
  const cached = byKey?.get(cacheKey);
  if (cached) return cached;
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
  if (preserveHorizontal) {
    start.set(0, start.y, 0);
    end.set(0, end.y, 0);
  }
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
    if (!preserveHorizontal) {
      baseline.copy(startPosition).lerp(target, progress);
      position.fromArray(track.values, frame * 3).sub(baseline).projectOnVector(up).add(baseline)
        .toArray(track.values, frame * 3);
    }
  }
  if (!byKey) {
    byKey = new Map();
    fittedPostureCache.set(clip, byKey);
  }
  byKey.set(cacheKey, fitted);
  return fitted;
}
