import * as THREE from 'three';

export const DEFAULT_SIMS4_PHYSICS = {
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
    step(dt: number, stiffness: number, damping: number, response: number, travel: number) {
      if (!(dt > 0 && dt <= MAX_PHYSICS_STEP)) {
        hasPosition = false;
        hasSpeed = false;
        return displacement;
      }
      anchor.localToWorld(position.copy(anchorOffset));
      speed.subVectors(position, previous).divideScalar(dt);
      if (hasSpeed) velocity.addScaledVector(speed, -response).addScaledVector(previousSpeed, response);
      // Backward Euler keeps the spring stable with varying frame rates and firmness.
      velocity.addScaledVector(displacement, -stiffness * dt).divideScalar(1 + damping * dt + stiffness * dt * dt);
      displacement.addScaledVector(velocity, dt).clampLength(0, travel);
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
    apply(offset: THREE.Vector3, worldToHead: THREE.Matrix3, scale: number) {
      local.copy(offset).applyMatrix3(worldToHead).applyMatrix3(restHeadToMesh).multiplyScalar(scale);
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
  const spine = rig.getObjectByName('b__Spine2__');
  const head = rig.getObjectByName('b__Head__');
  const bust = (enableBust && spine ? ['b__CAS_L_Breast__', 'b__CAS_R_Breast__'] : []).flatMap(name => {
    const bone = rig.getObjectByName(name);
    return bone?.parent ? [{ bone, parent: bone.parent, position: bone.position.clone(), rotation: bone.quaternion.clone() }] : [];
  });
  const bustSpring = bust.length && spine ? motionSpring(spine) : null;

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
      bustSpring?.reset();
      hairSpring?.reset();
    },
    step(delta: number, settings: Sims4PhysicsSettings, bustMultiplier = 1) {
      if (!bustSpring && !hairSpring) return;
      rig.updateWorldMatrix(true, false);
      const worldScale = worldAxis.setFromMatrixColumn(rig.matrixWorld, 0).length();
      const intensity = settings.breastIntensity * bustMultiplier;
      if (bustSpring && settings.breastPhysics && intensity > 0) {
        const mass = settings.breastMass;
        const offset = bustSpring.step(delta, 68 * settings.breastFirmness / DEFAULT_SIMS4_PHYSICS.breastFirmness / mass,
          9 / mass, 0.012 * intensity / mass, BUST_TRAVEL_M * worldScale * intensity);
        for (const { bone, parent, position, rotation: baseRotation } of bust) {
          position.copy(bone.position);
          baseRotation.copy(bone.quaternion);
          parent.updateWorldMatrix(true, false);
          inverse.setFromMatrix4(parent.matrixWorld).invert();
          gravity.set(0, -1, 0).applyMatrix3(inverse).normalize();
          local.copy(offset).applyMatrix3(inverse).addScaledVector(gravity, 0.01 * settings.breastGravity * intensity);
          bone.position.add(local.clampLength(0, BUST_TRAVEL_M * intensity));
          bone.quaternion.multiply(rotation.setFromEuler(euler.set(local.z * 6, local.x * 4, local.y * 5)));
        }
        bustApplied = true;
      } else {
        bustSpring?.reset();
      }
      if (hairSpring && head) {
        const enabled = settings.hairPhysics && settings.hairIntensity > 0;
        if (!enabled) hairSpring.reset();
        const offset = hairSpring.step(enabled ? delta : 0,
          45 * settings.hairStiffness, 8 * settings.hairDamping, 0.022, HAIR_MAX_DEFLECTION * worldScale);
        head.updateWorldMatrix(true, false);
        inverse.setFromMatrix4(head.matrixWorld).invert();
        for (const binding of hair) binding.apply(offset, inverse, settings.hairIntensity);
      }
    },
    dispose() {
      restore();
      for (const binding of hair) binding.dispose();
    },
  };
}
