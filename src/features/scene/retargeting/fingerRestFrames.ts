import * as THREE from 'three';
import { resolveTargetBoneName } from './boneResolver';

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;

type RestJoint = { position: THREE.Vector3; rotation: THREE.Quaternion };
type SourceJoint = { bone: THREE.Bone; restWorldQuaternion: THREE.Quaternion };
type TargetBone = THREE.Object3D & { restWorldQuaternion: THREE.Quaternion; restWorldPosition: THREE.Vector3 };

export function palmFrame(wrist: THREE.Vector3, index: THREE.Vector3, middle: THREE.Vector3, pinky: THREE.Vector3): THREE.Quaternion {
  const forward = middle.clone().sub(wrist).normalize();
  const across = index.clone().sub(pinky);
  const normal = new THREE.Vector3().crossVectors(across, forward).normalize();
  across.crossVectors(forward, normal);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, forward, normal));
}

interface FingerRestFrame {
  sourceToTarget: THREE.Quaternion;
  targetToSource: THREE.Quaternion;
  parentRest: THREE.Quaternion;
  boneRest: THREE.Quaternion;
}

/** Carry the authored pose in palm coordinates, accounting for the bent MPFB bind pose. */
export function buildFingerRestFrames(
  target: THREE.Object3D,
  source: Record<string, SourceJoint>,
): Map<string, FingerRestFrame> {
  const frames = new Map<string, FingerRestFrame>();
  const sourceJoint = (name: string): RestJoint | undefined => {
    const joint = source[name];
    if (joint) return { position: joint.bone.getWorldPosition(new THREE.Vector3()), rotation: joint.restWorldQuaternion };
  };
  const targetJoint = (name: string): RestJoint | undefined => {
    const resolved = resolveTargetBoneName(target, name);
    const bone = resolved ? target.getObjectByName(resolved) as TargetBone : undefined;
    if (bone?.restWorldPosition && bone.restWorldQuaternion) {
      return { position: bone.restWorldPosition, rotation: bone.restWorldQuaternion };
    }
  };

  for (const side of ['Left', 'Right']) {
    const hand = `${side}Hand`;
    const landmarks = [hand, `${hand}Index1`, `${hand}Middle1`, `${hand}Pinky1`] as const;
    const [srcWrist, srcIndex, srcMiddle, srcPinky] = landmarks.map(sourceJoint);
    const [tgtWrist, tgtIndex, tgtMiddle, tgtPinky] = landmarks.map(targetJoint);
    if (!srcWrist || !srcIndex || !srcMiddle || !srcPinky || !tgtWrist || !tgtIndex || !tgtMiddle || !tgtPinky) continue;

    const srcPalm = palmFrame(srcWrist.position, srcIndex.position, srcMiddle.position, srcPinky.position);
    const sourceToTarget = palmFrame(tgtWrist.position, tgtIndex.position, tgtMiddle.position, tgtPinky.position)
      .multiply(srcPalm.invert());
    const targetToSource = sourceToTarget.clone().invert();
    for (const finger of FINGERS) {
      let parentRest = tgtWrist.rotation;
      for (let segment = 1; segment <= 3; segment++) {
        const name = `${hand}${finger}${segment}`;
        const from = sourceJoint(name);
        const to = targetJoint(name);
        if (!from || !to) break;
        const next = sourceJoint(`${hand}${finger}${segment + 1}`);
        const previous = sourceJoint(`${hand}${finger}${segment - 1}`);
        // A terminal joint has no child to describe its forward axis. Carry
        // the preceding phalanx's local axis into this joint's rest frame.
        const fromDir = next
          ? next.position.sub(from.position).normalize()
          : previous && from.position.clone().sub(previous.position).normalize()
            .applyQuaternion(previous.rotation.clone().invert())
            .applyQuaternion(from.rotation);
        if (!fromDir) break;
        const toDir = new THREE.Vector3(0, 1, 0).applyQuaternion(to.rotation);
        const swing = new THREE.Quaternion().setFromUnitVectors(toDir, fromDir.applyQuaternion(sourceToTarget));
        const boneRest = swing.multiply(to.rotation);
        frames.set(name, { sourceToTarget, targetToSource, parentRest, boneRest });
        parentRest = boneRest;
      }
    }
  }
  return frames;
}
