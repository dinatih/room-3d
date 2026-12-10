import * as THREE from 'three';
import { captureAnimationRig, restoreAnimationRig } from '../character/animationSerialization';
import { SIMS4_BONE_NAMES } from './sims4BoneNames';

type Motor = {
  node: THREE.Object3D;
  axis: THREE.Vector3;
  rest: THREE.Quaternion;
  angle: number;
  lower: number;
  upper: number;
  values: number[];
};

// Angular convergence for orientation fitting; unreachable orientations stop at the constrained minimum.
const ANGULAR_PRECISION = 1e-5;

const TPOSE_CHILD_TARGETS: Record<string, [string, [number, number, number]]> = {
  LeftArm: ['LeftForeArm', [1, 0, 0]],
  RightArm: ['RightForeArm', [-1, 0, 0]],
  LeftForeArm: ['LeftHand', [1, 0, 0]],
  RightForeArm: ['RightHand', [-1, 0, 0]],
  LeftUpLeg: ['LeftLeg', [0, -1, 0]],
  RightUpLeg: ['RightLeg', [0, -1, 0]],
  LeftLeg: ['LeftFoot', [0, -1, 0]],
  RightLeg: ['RightFoot', [0, -1, 0]],
};

const WALK_GROUNDED_CLIPS = new Set(['walk_default', 'walk_female', 'jog_default', 'jog_female']);

function getAurigBone(root: THREE.Object3D, semantic: string): THREE.Object3D | undefined {
  const mapped = SIMS4_BONE_NAMES[semantic];
  return mapped ? root.getObjectByName(mapped) : undefined;
}

/** Bake native Sims 4 auRig poses onto Unitree H2's 31 single-axis URDF motor chains without altering link pivots. */
export function retargetH2FromAurig(
  rawAurigClip: THREE.AnimationClip,
  targetRobot: THREE.Object3D,
  aurigTemplate: THREE.Object3D,
): THREE.AnimationClip {
  const robot = restoreAnimationRig(captureAnimationRig(targetRobot));
  if (!robot.getObjectByName('H2')?.userData.h2MotionDriver) {
    throw new Error('Missing H2 rig marker');
  }
  const driver = restoreAnimationRig(captureAnimationRig(aurigTemplate));
  robot.updateMatrixWorld(true);
  driver.updateMatrixWorld(true);

  const auHipsRestBone = getAurigBone(driver, 'Hips');
  if (!auHipsRestBone) throw new Error('Missing auRig pelvis bone b__Pelvis__');

  let h2PelvisRestNode: THREE.Object3D | undefined;
  robot.traverse((node) => {
    if (node.userData.humanoidBone === 'Hips') h2PelvisRestNode = node;
  });
  if (!h2PelvisRestNode) throw new Error('Missing H2 pelvis humanoidBone');

  const h2PelvisRestPos = h2PelvisRestNode.getWorldPosition(new THREE.Vector3());
  const auPelvisRestPos = auHipsRestBone.getWorldPosition(new THREE.Vector3());
  if (auPelvisRestPos.y <= 0 || h2PelvisRestPos.y <= 0) {
    throw new Error('Invalid pelvis rest height for H2 retargeting');
  }
  driver.scale.multiplyScalar(h2PelvisRestPos.y / auPelvisRestPos.y);
  driver.updateMatrixWorld(true);

  // Align auRig's A-pose rest limbs onto H2's T-pose motionRestWorld orientations.
  const alignedRestWorld = new Map<string, THREE.Quaternion>();
  for (const semantic of Object.keys(SIMS4_BONE_NAMES)) {
    const bone = getAurigBone(driver, semantic);
    if (!bone) continue;
    const rawRestQ = bone.getWorldQuaternion(new THREE.Quaternion());
    const targetRule = TPOSE_CHILD_TARGETS[semantic];
    if (targetRule) {
      const [childSemantic, targetVec] = targetRule;
      const childBone = getAurigBone(driver, childSemantic);
      if (childBone) {
        const dir = childBone
          .getWorldPosition(new THREE.Vector3())
          .sub(bone.getWorldPosition(new THREE.Vector3()))
          .normalize();
        const delta = new THREE.Quaternion().setFromUnitVectors(dir, new THREE.Vector3(...targetVec));
        rawRestQ.premultiply(delta);
      }
    }
    alignedRestWorld.set(semantic, rawRestQ);
  }

  const mixer = new THREE.AnimationMixer(driver);
  mixer.clipAction(rawAurigClip).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true;

  const motors = new Map<THREE.Object3D, Motor>();
  const endpoints: {
    node: THREE.Object3D;
    reference: THREE.Object3D;
    semantic: string;
    correction: THREE.Quaternion;
    chain: Motor[];
  }[] = [];
  const feet: THREE.Object3D[] = [];
  let pelvis: THREE.Object3D | undefined;

  robot.traverse((node) => {
    const joint = node.userData.robotJoint;
    if (joint) {
      const axis = new THREE.Vector3().fromArray(joint.axis);
      if (axis.lengthSq() !== 1 || !Number.isFinite(joint.lower) || !Number.isFinite(joint.upper) || !(joint.lower < joint.upper)) {
        throw new Error(`Invalid H2 motor: ${node.name}`);
      }
      motors.set(node, { node, axis, rest: node.quaternion.clone(), angle: 0, lower: joint.lower, upper: joint.upper, values: [] });
    }
    if (node.userData.footBounds) feet.push(node);
    const semantic = node.userData.humanoidBone as string | undefined;
    if (!semantic) return;
    if (semantic === 'Hips') pelvis = node;
    const reference = getAurigBone(driver, semantic);
    const restQ = alignedRestWorld.get(semantic);
    if (!reference || !restQ) throw new Error(`Missing H2 auRig motion reference: ${semantic}`);
    const correction = restQ.clone().invert().multiply(new THREE.Quaternion().fromArray(node.userData.motionRestWorld));
    const chain: Motor[] = [];
    for (let link: THREE.Object3D | null = node; link; link = link.parent) {
      if (link !== node && link.userData.humanoidBone) break;
      const motor = motors.get(link);
      if (motor) chain.push(motor);
    }
    endpoints.push({ node, reference, semantic, correction, chain });
  });

  if (motors.size !== 31 || !pelvis || feet.length !== 2) {
    throw new Error('Incomplete official H2 motor rig');
  }

  // Keep relative turns while starting every clip aligned with H2's forward heading (+Z).
  mixer.setTime(0);
  driver.updateMatrixWorld(true);
  const hipsEndpoint = endpoints.find((ep) => ep.node === pelvis)!;
  const hipsRestQ = alignedRestWorld.get('Hips')!;
  const sourceHeading = hipsEndpoint.reference.getWorldQuaternion(new THREE.Quaternion()).multiply(hipsRestQ.clone().invert());
  const sourceForward = new THREE.Vector3(0, 0, 1).applyQuaternion(sourceHeading);
  const north = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(sourceForward.x, sourceForward.z));

  const current = new THREE.Quaternion();
  const desired = new THREE.Quaternion();
  const error = new THREE.Quaternion();
  const rotation = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const point = new THREE.Vector3();
  const rootPositions: number[] = [];
  const rootRotations: number[] = [];
  const times: number[] = [];
  const frames = Math.max(1, Math.ceil(rawAurigClip.duration * 30));
  const shouldGroundToSole = WALK_GROUNDED_CLIPS.has(rawAurigClip.name);

  const setAngle = (motor: Motor, angle: number) => {
    motor.angle = angle;
    motor.node.quaternion.copy(motor.rest).multiply(rotation.setFromAxisAngle(motor.axis, angle));
    motor.node.updateMatrixWorld(true);
  };

  for (let frame = 0; frame <= frames; frame++) {
    const time = rawAurigClip.duration * frame / frames;
    times.push(time);
    mixer.setTime(time);
    driver.updateMatrixWorld(true);
    robot.updateMatrixWorld(true);

    for (const endpoint of endpoints) {
      desired.copy(north).multiply(endpoint.reference.getWorldQuaternion(current)).multiply(endpoint.correction);
      if (endpoint.node === pelvis) {
        pelvis.quaternion.copy(pelvis.parent!.getWorldQuaternion(current).invert()).multiply(desired);
        endpoint.reference.getWorldPosition(point).applyQuaternion(north);
        pelvis.position.copy(pelvis.parent!.worldToLocal(point));
        pelvis.updateMatrixWorld(true);
        continue;
      }
      const residual = () => 1 - Math.abs(desired.dot(endpoint.node.getWorldQuaternion(current)));
      let improvement: number;
      do {
        const before = residual();
        for (const motor of endpoint.chain) {
          motor.node.getWorldQuaternion(current);
          axis.copy(motor.axis).applyQuaternion(current);
          error.copy(desired).multiply(endpoint.node.getWorldQuaternion(current).invert());
          const delta = 2 * Math.atan2(error.x * axis.x + error.y * axis.y + error.z * axis.z, error.w);
          const previous = motor.angle;
          let bestAngle = previous;
          let bestError = residual();
          // Equivalent revolutions are compared to avoid discontinuities at +/- pi.
          const turn = Math.round(-delta / (2 * Math.PI));
          for (const winding of [turn - 1, turn, turn + 1]) {
            const angle = THREE.MathUtils.clamp(previous + delta + winding * 2 * Math.PI, motor.lower, motor.upper);
            setAngle(motor, angle);
            const candidate = residual();
            if (candidate < bestError - Number.EPSILON) {
              bestAngle = angle;
              bestError = candidate;
            }
          }
          setAngle(motor, bestAngle);
        }
        improvement = 2 * (
          Math.acos(THREE.MathUtils.clamp(1 - before, -1, 1))
          - Math.acos(THREE.MathUtils.clamp(1 - residual(), -1, 1))
        );
      } while (improvement > ANGULAR_PRECISION);
    }

    // Sole bounds come from the official foot meshes; only whole-body height may change.
    let floor = Infinity;
    for (const foot of feet) {
      for (const corner of foot.userData.footBounds) {
        floor = Math.min(floor, point.fromArray(corner).applyMatrix4(foot.matrixWorld).y);
      }
    }
    if (!Number.isFinite(floor)) throw new Error('Invalid H2 sole bounds');
    if (floor < 0 || shouldGroundToSole) {
      pelvis.position.y -= floor / pelvis.parent!.getWorldScale(point).y;
    }
    rootPositions.push(...pelvis.position.toArray());
    rootRotations.push(...pelvis.quaternion.toArray());
    for (const motor of motors.values()) motor.values.push(...motor.node.quaternion.toArray());
  }

  mixer.stopAllAction();
  mixer.uncacheRoot(driver);
  return new THREE.AnimationClip(rawAurigClip.name, rawAurigClip.duration, [
    new THREE.VectorKeyframeTrack(`${pelvis.name}.position`, times, rootPositions),
    new THREE.QuaternionKeyframeTrack(`${pelvis.name}.quaternion`, times, rootRotations),
    ...[...motors.values()].map((motor) => new THREE.QuaternionKeyframeTrack(`${motor.node.name}.quaternion`, times, motor.values)),
  ]);
}
