import * as THREE from 'three';
import { DEFAULT_SIMS4_CARTOON_FACE } from './cartoonFace';

export const DEFAULT_SIMS4_PHYSICS = {
  ...DEFAULT_SIMS4_CARTOON_FACE,
  breastPhysics: true,
  breastIntensity: 1,
  breastMass: 1,
  breastFirmness: 0.5,
  breastGravity: 1,
  hairPhysics: true,
  hairIntensity: 1,
  hairStiffness: 1,
  hairDamping: 1,
};

export type Sims4PhysicsSettings = typeof DEFAULT_SIMS4_PHYSICS;

// The Studio and comparison cards display meters in a scene measured in centimeters.
const MAX_PHYSICS_STEP = 0.1;
const BUST_TRAVEL_M = 0.035;
const HAIR_MAX_DEFLECTION = 0.25;
// The skinning already follows the animated anchors. These gains apply only
// the extra motion of the compliant tissue and free hair.
const BUST_INERTIA = 0.27;
const HAIR_INERTIA = 0.45;

function motionSpring(anchor: THREE.Object3D, anchorOffset = new THREE.Vector3()) {
  const position = new THREE.Vector3();
  const previous = new THREE.Vector3();
  const speed = new THREE.Vector3();
  const previousSpeed = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const displacement = new THREE.Vector3();
  let hasPosition = false;
  let hasSpeed = false;

  return {
    step(delta: number, stiffness: number, damping: number, response: number, travel: number) {
      if (delta <= 0) {
        hasPosition = false;
        hasSpeed = false;
        return displacement;
      }
      // The animation clocks also cap their step on slow frames.
      const dt = Math.min(delta, MAX_PHYSICS_STEP);
      anchor.localToWorld(position.copy(anchorOffset));
      speed.subVectors(position, previous).divideScalar(dt);
      if (hasSpeed) velocity.addScaledVector(speed, -response).addScaledVector(previousSpeed, response);
      // Backward Euler keeps the spring stable with varying frame rates and firmness.
      velocity.addScaledVector(displacement, -stiffness * dt).divideScalar(1 + damping * dt + stiffness * dt * dt);
      displacement.addScaledVector(velocity, dt);
      const length = displacement.length();
      if (length > travel) {
        // Keep tangential motion at the limit and release immediately on reversal.
        const outwardSpeed = velocity.dot(displacement) / (length * length);
        if (outwardSpeed > 0) velocity.addScaledVector(displacement, -outwardSpeed);
        displacement.multiplyScalar(travel / length);
      }
      previous.copy(position);
      previousSpeed.copy(speed);
      hasSpeed = hasPosition;
      hasPosition = true;
      return displacement;
    },
    reset() {
      hasPosition = false;
      hasSpeed = false;
      velocity.set(0, 0, 0);
      displacement.set(0, 0, 0);
    },
  };
}

function bindHair(mesh: THREE.SkinnedMesh, head: THREE.Object3D) {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  geometry.computeBoundingBox();
  const headToMesh = new THREE.Matrix4().copy(mesh.matrixWorld).invert().multiply(head.matrixWorld);
  const headY = new THREE.Vector3().setFromMatrixPosition(headToMesh).y;
  const freeLength = headY - geometry.boundingBox!.min.y;
  if (freeLength <= 0) return null;

  // Preserve the original skinning. The additive displacement starts below the
  // head joint and increases smoothly toward the tips of the hairstyle.
  const morphGeometry = geometry.clone();
  morphGeometry.morphTargetsRelative = true;
  morphGeometry.morphAttributes.position = [0, 1, 2].map(axis => {
    const offsets = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const length = Math.max(0, headY - position.getY(i));
      offsets[i * 3 + axis] = length * length / freeLength;
    }
    return new THREE.BufferAttribute(offsets, 3);
  });
  mesh.geometry = morphGeometry;
  mesh.updateMorphTargets();
  const restHeadToMesh = new THREE.Matrix3().setFromMatrix4(headToMesh);
  const local = new THREE.Vector3();

  return {
    travel: freeLength * HAIR_MAX_DEFLECTION,
    apply(offset: THREE.Vector3, worldToHead: THREE.Matrix3) {
      // Convert the spring's translation to a fraction of the hanging length.
      local.copy(offset).applyMatrix3(worldToHead).applyMatrix3(restHeadToMesh)
        .clampLength(0, freeLength * HAIR_MAX_DEFLECTION).divideScalar(freeLength);
      local.toArray(mesh.morphTargetInfluences!);
    },
    dispose() {
      mesh.geometry = geometry;
      delete mesh.morphTargetInfluences;
      delete mesh.morphTargetDictionary;
      morphGeometry.dispose();
    },
  };
}

export function bindSims4Physics(rig: THREE.Object3D, enableBust = true) {
  const head = rig.getObjectByName('b__Head__');
  const bust = (enableBust ? ['b__CAS_L_Breast__', 'b__CAS_R_Breast__'] : []).flatMap(name => {
    const bone = rig.getObjectByName(name);
    if (!bone?.parent) return [];
    const position = bone.position.clone();
    return [{
      bone,
      parent: bone.parent,
      position,
      rotation: bone.quaternion.clone(),
      spring: motionSpring(bone.parent, position.clone()),
    }];
  });

  rig.updateWorldMatrix(true, true);
  const hair: NonNullable<ReturnType<typeof bindHair>>[] = [];
  if (head) {
    rig.traverse(object => {
      const mesh = object as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh || Array.isArray(mesh.material) || mesh.material.name !== 'Sims4_Hair_Mat') return;
      const binding = bindHair(mesh, head);
      if (binding) hair.push(binding);
    });
  }
  // Sample behind the head pivot so turning the head also moves the spring anchor.
  const headOffset = new THREE.Vector3();
  if (hair.length && head) {
    rig.worldToLocal(head.getWorldPosition(headOffset));
    headOffset.z -= head.position.length();
    head.worldToLocal(rig.localToWorld(headOffset));
  }
  const hairSpring = hair.length && head ? motionSpring(head, headOffset) : null;
  const hairTravel = Math.max(0, ...hair.map(binding => binding.travel));

  const inverse = new THREE.Matrix3();
  const local = new THREE.Vector3();
  const gravity = new THREE.Vector3();
  const worldAxis = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'ZXY');
  const rotation = new THREE.Quaternion();
  let bustApplied = false;

  const restore = () => {
    if (!bustApplied) return;
    for (const { bone, position, rotation } of bust) {
      bone.position.copy(position);
      bone.quaternion.copy(rotation);
    }
    bustApplied = false;
  };

  return {
    restore,
    reset() {
      restore();
      for (const { spring } of bust) spring.reset();
      hairSpring?.reset();
    },
    step(delta: number, settings: Sims4PhysicsSettings, bustMultiplier = 1) {
      if (!bust.length && !hairSpring) return;
      rig.updateWorldMatrix(true, false);
      const worldScale = worldAxis.setFromMatrixColumn(rig.matrixWorld, 0).length();
      const intensity = settings.breastIntensity * bustMultiplier;
      if (bust.length) {
        if (settings.breastPhysics && intensity > 0) {
          const mass = settings.breastMass;
          const stiffness = 68 * settings.breastFirmness / DEFAULT_SIMS4_PHYSICS.breastFirmness / mass;
          const damping = 9 / mass;
          const response = BUST_INERTIA * intensity;
          const travel = BUST_TRAVEL_M * worldScale;
          for (const { bone, parent, position, rotation: baseRotation, spring } of bust) {
            const offset = spring.step(delta, stiffness, damping, response, travel);
            position.copy(bone.position);
            baseRotation.copy(bone.quaternion);
            parent.updateWorldMatrix(true, false);
            inverse.setFromMatrix4(parent.matrixWorld).invert();
            gravity.set(0, -1, 0).applyMatrix3(inverse).normalize();
            // Static sag is independent of inertial gain, so the two sliders can be tuned separately.
            local.copy(offset).applyMatrix3(inverse).addScaledVector(gravity, 0.003 * settings.breastGravity);
            bone.position.add(local.clampLength(0, BUST_TRAVEL_M));
            // Repère Sims 4 de b__CAS_*_Breast__ : +X=haut, +Y=avant, +Z=gauche.
            bone.quaternion.multiply(rotation.setFromEuler(euler.set(local.z * 6, 0, -local.x * 5)));
          }
          bustApplied = true;
        } else {
          for (const { spring } of bust) spring.reset();
        }
      }
      if (hairSpring && head) {
        const enabled = settings.hairPhysics && settings.hairIntensity > 0;
        if (!enabled) hairSpring.reset();
        const offset = hairSpring.step(enabled ? delta : 0,
          45 * settings.hairStiffness, 8 * settings.hairDamping, HAIR_INERTIA * settings.hairIntensity, hairTravel * worldScale);
        head.updateWorldMatrix(true, false);
        inverse.setFromMatrix4(head.matrixWorld).invert();
        for (const binding of hair) binding.apply(offset, inverse);
      }
    },
    dispose() {
      restore();
      for (const binding of hair) binding.dispose();
    },
  };
}
