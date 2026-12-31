import { useCallback, useRef } from 'react';
import * as THREE from 'three';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import type { CharacterParts } from '../characterParts';
import type { HairNode } from '../retargeting/hairChain';

// Static temp vectors for zero-allocation per-frame physics & transforms
const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _tmpG  = new THREE.Vector3(0, -981, 0);
const HAIR_STEP = 1 / 60;
const _downWorld = new THREE.Vector3(0, -1, 0);
const _upDir = new THREE.Vector3(0, 1, 0);
const _rightDir = new THREE.Vector3(1, 0, 0);
const _backDir = new THREE.Vector3(0, 0, -1);

// Dedicated static vectors & quaternions for hair physics
const _baseParentQuat = new THREE.Quaternion();
const _boneRestWorldQuat = new THREE.Quaternion();
const _swingQuat = new THREE.Quaternion();
const _parentWQuat = new THREE.Quaternion();
const _jointWorld = new THREE.Vector3();
const _restDirWorld = new THREE.Vector3();
const _restTip = new THREE.Vector3();
const _hairVel = new THREE.Vector3();
const _hairMotion = new THREE.Vector3();
const _hairNext = new THREE.Vector3();
const _hairDir = new THREE.Vector3();
const _hairCurrentDirWorld = new THREE.Vector3();
const _colliderCenter = new THREE.Vector3();
const _colliderOffset = new THREE.Vector3();
const _clampedSwingQuat = new THREE.Quaternion();
const _headW = new THREE.Vector3();
const _hipsW = new THREE.Vector3();
const _lShoulderW = new THREE.Vector3();
const _rShoulderW = new THREE.Vector3();

export interface CharacterPhysicsContext {
  haircut: string;
  targetAnim: string;
  resetHair?: boolean;
  characterAnim?: string;
  clockElapsedTime: number;
}

export function useCharacterPhysics() {
  const hairChainRef = useRef<HairNode[]>([]);
  const customHairChainRef = useRef<HairNode[]>([]);
  const previousHairChainRef = useRef<HairNode[]>([]);

  // Collision bones
  const headBoneRef = useRef<THREE.Bone | null>(null);
  const hipsBoneRef = useRef<THREE.Bone | null>(null);
  const lShoulderRef = useRef<THREE.Bone | null>(null);
  const rShoulderRef = useRef<THREE.Bone | null>(null);

  const hairAccumulator = useRef(0);

  const initPhysicsBones = useCallback((parts: CharacterParts) => {
    hipsBoneRef.current = parts.bones.hips;
    headBoneRef.current = parts.bones.head;
    lShoulderRef.current = parts.bones.lShoulder;
    rShoulderRef.current = parts.bones.rShoulder;
  }, []);

  const updatePhysics = (delta: number, ctx: CharacterPhysicsContext, scene: THREE.Object3D) => {
    const layers = useSceneStore.getState().layers;
    const enableHairPhysics = layers.hairPhysics;

    // Ponytail & Wig physics simulation (Verlet)
    const activeHairChain = ctx.haircut !== 'original'
      ? customHairChainRef.current
      : hairChainRef.current;

    if (previousHairChainRef.current !== activeHairChain) {
      hairAccumulator.current = 0;
      for (const node of previousHairChainRef.current) {
        node.bone.quaternion.copy(node.restQuat);
        node.needsReset = true;
      }
      previousHairChainRef.current = activeHairChain;
    }

    for (const node of activeHairChain) {
      if (!enableHairPhysics || ctx.resetHair) {
        if (!node.needsReset) node.bone.quaternion.copy(node.restQuat);
        node.needsReset = true;
      } else if (delta <= 0) {
        node.tipPrev.copy(node.tipWorld);
      }
    }

    if (delta <= 0) {
      hairAccumulator.current = 0;
      return;
    }

    if (!enableHairPhysics || activeHairChain.length === 0) {
      hairAccumulator.current = 0;
      return;
    }

    if (hipsBoneRef.current) {
      hipsBoneRef.current.updateWorldMatrix(true, true);
    } else {
      scene.updateMatrixWorld(true);
    }

    const simDt = Math.min(delta, 0.05);

    if (enableHairPhysics && activeHairChain.length > 0) {
      hairAccumulator.current += simDt;
      _upDir.set(0, 1, 0);
      _rightDir.set(1, 0, 0);
      _backDir.set(0, 0, -1);
      if (headBoneRef.current && hipsBoneRef.current && lShoulderRef.current && rShoulderRef.current) {
        const headW = _headW.setFromMatrixPosition(headBoneRef.current.matrixWorld);
        const hipsW = _hipsW.setFromMatrixPosition(hipsBoneRef.current.matrixWorld);
        const lShoulderW = _lShoulderW.setFromMatrixPosition(lShoulderRef.current.matrixWorld);
        const rShoulderW = _rShoulderW.setFromMatrixPosition(rShoulderRef.current.matrixWorld);

        _upDir.subVectors(headW, hipsW).normalize();
        _rightDir.subVectors(lShoulderW, rShoulderW).normalize();
        _backDir.crossVectors(_upDir, _rightDir).normalize();
        _rightDir.crossVectors(_backDir, _upDir);
      }

      const isWig = ctx.haircut !== 'original';

      const userWigStiffness = isWig ? (layers.wigStiffness ?? 1.0) : 1.0;
      const damping = isWig ? (layers.wigDamping ?? 0.80) : 0.80;
      const userWigGravity = isWig ? (layers.wigGravity ?? 1.0) : 1.0;
      const userWigInertia = isWig ? (layers.wigInertia ?? 1.0) : 1.0;
      const userWigTipWeight = isWig ? (layers.wigTipWeight ?? 1.2) : 1.2;
      const userWigWind = isWig ? (layers.wigWind ?? 0.0) : 0.0;
      const headColliderRadius = isWig ? (layers.wigHeadCollisionRadius ?? 13.0) : 13.0;

      const stiffness = THREE.MathUtils.clamp(0.038 * userWigStiffness, 0, 1);
      const wigMaxAngle = THREE.MathUtils.degToRad(layers.wigMaxAngle ?? 15);

      // Fixed steps keep gravity, damping and contacts consistent when the render rate varies.
      while (hairAccumulator.current >= HAIR_STEP) {
        hairAccumulator.current -= HAIR_STEP;
        let lastRootParent: THREE.Object3D | null = null;
        for (const node of activeHairChain) {
          const { bone, rootParent, relQuat, axis, length, progress } = node;
          const parent = bone.parent;
          if (!parent) continue;

          bone.updateMatrix();
          bone.matrixWorld.multiplyMatrices(parent.matrixWorld, bone.matrix);
          if (rootParent !== lastRootParent) {
            rootParent.matrixWorld.decompose(_tmpV1, _baseParentQuat, _tmpV2);
            lastRootParent = rootParent;
          }
          const jointWorld = _jointWorld.setFromMatrixPosition(bone.matrixWorld);
          const worldLength = _hairDir.copy(axis).multiplyScalar(length).applyMatrix4(bone.matrixWorld).distanceTo(jointWorld);
          const restDirWorld = _restDirWorld.copy(axis).applyQuaternion(_boneRestWorldQuat.copy(_baseParentQuat).multiply(relQuat)).normalize();
          const restTip = _restTip.copy(jointWorld).addScaledVector(restDirWorld, worldLength);

          if (node.needsReset) {
            node.needsReset = false;
            node.tipWorld.copy(restTip);
            node.tipPrev.copy(restTip);
          }

          const nodeDamping = isWig ? THREE.MathUtils.lerp(damping, 0.96, progress * 0.5) : damping;
          const velocity = _hairVel.subVectors(node.tipWorld, node.tipPrev).multiplyScalar(1 - nodeDamping);
          const tipWeight = isWig ? userWigTipWeight * progress * progress : 0;
          const inertia = isWig
            ? 1 + (userWigInertia - 1) * (1 - progress * 0.5)
            : 1 + progress * 0.40;
          const next = _hairNext.copy(node.tipWorld)
            .add(velocity)
            .addScaledVector(_tmpG, HAIR_STEP * HAIR_STEP * inertia * userWigGravity)
            .addScaledVector(_downWorld, HAIR_STEP * HAIR_STEP * 4800 * tipWeight);

          if (userWigWind > 0) {
            const tWind = (ctx.clockElapsedTime - hairAccumulator.current) * 3 + progress;
            const windDisplacement = 900 * userWigWind * HAIR_STEP * HAIR_STEP;
            next.x += Math.sin(tWind) * windDisplacement;
            next.z += Math.cos(tWind * 0.7) * windDisplacement;
          }

          next.lerp(restTip, stiffness);
          const motion = _hairMotion.subVectors(next, node.tipWorld);

          // Constraints pass (2 passes)
          for (let i = 0; i < 2; i++) {
            const dir = _hairDir.subVectors(next, jointWorld);
            const currentLen = dir.length();
            if (currentLen > 1e-6) {
              dir.multiplyScalar(worldLength / currentLen);
            } else {
              dir.copy(restDirWorld).multiplyScalar(worldLength);
            }
            next.copy(jointWorld).add(dir);

            // Tête (Sphère douce)
            if (headBoneRef.current) {
              const center = _colliderCenter.setFromMatrixPosition(headBoneRef.current.matrixWorld).addScaledVector(_backDir, isWig ? 2 : 4);
              const radius = headColliderRadius;
              const dCenter = next.distanceTo(center);
              if (dCenter < radius) {
                const normal = _colliderOffset.subVectors(next, center);
                if (dCenter > 0) normal.divideScalar(dCenter);
                else normal.copy(restDirWorld);
                next.addScaledVector(normal, radius - dCenter);
                motion.addScaledVector(normal, -Math.min(0, motion.dot(normal)));
              }
            }
          }

          const currentDirWorld = _hairCurrentDirWorld.subVectors(next, jointWorld).normalize();
          if (currentDirWorld.lengthSq() === 0) currentDirWorld.copy(restDirWorld);

          const swing = _swingQuat.setFromUnitVectors(restDirWorld, currentDirWorld);
          if (isWig) {
            swing.copy(_clampedSwingQuat.identity().rotateTowards(swing, wigMaxAngle));
            currentDirWorld.copy(restDirWorld).applyQuaternion(swing);
          }

          // Carry only tangential motion. Constraint corrections must never feed the next Verlet step.
          motion.addScaledVector(currentDirWorld, -motion.dot(currentDirWorld));
          node.tipWorld.copy(jointWorld).addScaledVector(currentDirWorld, worldLength);
          node.tipPrev.copy(node.tipWorld).sub(motion);

          parent.matrixWorld.decompose(_tmpV1, _parentWQuat, _tmpV2);
          const boneRestWorldQuat = _boneRestWorldQuat.copy(_baseParentQuat).multiply(relQuat);
          const newWorldQuat = swing.multiply(boneRestWorldQuat);
          bone.quaternion.copy(_parentWQuat.invert().multiply(newWorldQuat)).normalize();
          bone.updateWorldMatrix(false, false);
        }
      }
    }
  };

  return {
    hairChainRef,
    customHairChainRef,
    initPhysicsBones,
    updatePhysics
  };
}
