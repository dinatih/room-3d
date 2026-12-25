import * as THREE from 'three';
import { SIMS4_LIMB_CHAINS, solveLimb } from './sims4CuddlePose';
import type { Sims4ClipPlacement } from './sims4Types';

/**
 * Bone axis pairs for Sims 4 surface *_Target_slot bones.
 * Using parent -> anatomical child avoids relying on glTF bone tail orientation.
 */
const BONE_AXIS_CHILD: Readonly<Record<string, string>> = {
  b__L_Thigh__: 'b__L_Calf__',
  b__R_Thigh__: 'b__R_Calf__',
  b__L_Calf__: 'b__L_Foot__',
  b__R_Calf__: 'b__R_Foot__',
  b__Spine0__: 'b__Spine1__',
  b__Spine1__: 'b__Spine2__',
  b__Spine2__: 'b__Neck__',
  b__Pelvis__: 'b__Spine0__',
};

const MIN_SKIN_WEIGHT = 0.25;
const SLICE_HALF_LEN_M = 0.045; // axial window along parent bone around slot
const CONE_RADIUS_M = 0.035;    // lateral patch radius around outward normal ray
const MIN_DELTA_M = 0.002;      // ignore sub-2mm mannequin noise
const FULL_CONTACT_DIST_M = 0.04;
const NO_CONTACT_DIST_M = 0.12;

export interface SurfaceSlotFit {
  slotBone: THREE.Object3D;
  parentBone: THREE.Object3D;
  /** Unit outward direction in parentBone's local space. */
  outDirParent: THREE.Vector3;
  /** Outward distance (in raw GLB meters) from mannequin slot to real body+clothing surface. */
  deltaM: number;
}

const _pHead = new THREE.Vector3();
const _cHead = new THREE.Vector3();
const _sPos = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _axisN = new THREE.Vector3();
const _center = new THREE.Vector3();
const _out = new THREE.Vector3();
const _outN = new THREE.Vector3();
const _vert = new THREE.Vector3();
const _u = new THREE.Vector3();
const _perp = new THREE.Vector3();
const _parentInv = new THREE.Matrix4();

/**
 * Measure every *_Target_slot bone against the actual SkinnedMesh geometry (body + active outfit)
 * in bind pose, matching how Sims 4 DMAP morphs push surface slots outward for larger builds/clothing.
 */
export function fitSurfaceTargetSlots(rigRoot: THREE.Object3D): Map<string, SurfaceSlotFit> {
  const fits = new Map<string, SurfaceSlotFit>();
  rigRoot.updateMatrixWorld(true);

  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  const slotBones: THREE.Object3D[] = [];
  rigRoot.traverse(obj => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      if (sm.geometry.getAttribute('skinIndex') && sm.geometry.getAttribute('skinWeight')) {
        skinnedMeshes.push(sm);
      }
    }
    if (obj.name.endsWith('Target_slot') && obj.parent && BONE_AXIS_CHILD[obj.parent.name]) {
      slotBones.push(obj);
    }
  });
  if (skinnedMeshes.length === 0 || slotBones.length === 0) return fits;

  // Map each SkinnedMesh to the bone indices of relevant parent bones once
  const meshBoneIndices = new Map<THREE.SkinnedMesh, Map<string, number>>();
  for (const sm of skinnedMeshes) {
    const map = new Map<string, number>();
    sm.skeleton.bones.forEach((bone, idx) => {
      if (bone.name in BONE_AXIS_CHILD) map.set(bone.name, idx);
    });
    meshBoneIndices.set(sm, map);
  }

  for (const slotBone of slotBones) {
    const parentBone = slotBone.parent!;
    const childName = BONE_AXIS_CHILD[parentBone.name];
    const axisChild = parentBone.getObjectByName(childName) ?? rigRoot.getObjectByName(childName);
    if (!axisChild) continue;

    parentBone.getWorldPosition(_pHead);
    axisChild.getWorldPosition(_cHead);
    slotBone.getWorldPosition(_sPos);

    _axis.subVectors(_cHead, _pHead);
    if (_axis.lengthSq() < 1e-8) continue;
    _axisN.copy(_axis).normalize();

    const along = _u.subVectors(_sPos, _pHead).dot(_axisN);
    _center.copy(_pHead).addScaledVector(_axisN, along);
    _out.subVectors(_sPos, _center);
    const rSlot = _out.length();
    if (rSlot < 1e-4) continue;
    _outN.copy(_out).divideScalar(rSlot);

    let rMax = 0;
    for (const sm of skinnedMeshes) {
      const targetBoneIdx = meshBoneIndices.get(sm)?.get(parentBone.name);
      if (targetBoneIdx === undefined) continue;
      const posAttr = sm.geometry.getAttribute('position');
      const idxAttr = sm.geometry.getAttribute('skinIndex');
      const wgtAttr = sm.geometry.getAttribute('skinWeight');
      const count = posAttr.count;
      for (let i = 0; i < count; i++) {
        let weight = 0;
        if (idxAttr.getX(i) === targetBoneIdx) weight += wgtAttr.getX(i);
        if (idxAttr.getY(i) === targetBoneIdx) weight += wgtAttr.getY(i);
        if (idxAttr.getZ(i) === targetBoneIdx) weight += wgtAttr.getZ(i);
        if (idxAttr.getW(i) === targetBoneIdx) weight += wgtAttr.getW(i);
        if (weight < MIN_SKIN_WEIGHT) continue;

        sm.getVertexPosition(i, _vert).applyMatrix4(sm.matrixWorld);
        _u.subVectors(_vert, _center);
        if (Math.abs(_u.dot(_axisN)) > SLICE_HALF_LEN_M) continue;
        const proj = _u.dot(_outN);
        _perp.copy(_u).addScaledVector(_outN, -proj);
        if (_perp.lengthSq() < CONE_RADIUS_M * CONE_RADIUS_M && proj > rMax) {
          rMax = proj;
        }
      }
    }

    const deltaM = rMax - rSlot;
    if (deltaM <= MIN_DELTA_M) continue;

    // Express outward unit direction in parentBone's local space so it tracks every pose automatically
    _parentInv.copy(parentBone.matrixWorld).invert();
    const outDirParent = _outN.clone().transformDirection(_parentInv).normalize();
    fits.set(slotBone.name, { slotBone, parentBone, outDirParent, deltaM });
  }

  return fits;
}

export interface ArmPoseSnapshot {
  bones: [THREE.Object3D, THREE.Object3D, THREE.Object3D];
  quats: [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];
}

export function captureArmPose(rigRoot: THREE.Object3D): ArmPoseSnapshot[] {
  const out: ArmPoseSnapshot[] = [];
  for (let chain = 0; chain < 2; chain++) {
    const [uName, lName, hName] = SIMS4_LIMB_CHAINS[chain];
    const u = rigRoot.getObjectByName(uName);
    const l = rigRoot.getObjectByName(lName);
    const h = rigRoot.getObjectByName(hName);
    if (u && l && h) {
      out.push({
        bones: [u, l, h],
        quats: [u.quaternion.clone(), l.quaternion.clone(), h.quaternion.clone()],
      });
    }
  }
  return out;
}

const _ikPos = new THREE.Vector3();
const _origTargetW = new THREE.Vector3();
const _handW = new THREE.Vector3();
const _handQ = new THREE.Quaternion();
const _deltaW = new THREE.Vector3();
const _goalW = new THREE.Vector3();

function smoothstep01(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Push self-contact hands (actorIks with namespace === selfRole targeting *_Target_slot)
 * outward by the fitted body+clothing surface delta using the existing 2-bone solveLimb.
 * Smoothly weighted by current proximity to the un-shifted slot target so raised hands stay untouched.
 */
export function applySelfActorIks(
  rigRoot: THREE.Object3D,
  fits: Map<string, SurfaceSlotFit>,
  actorIks: Sims4ClipPlacement['actorIks'],
  selfRole: string | undefined,
): void {
  if (!actorIks?.length || !selfRole || fits.size === 0) return;
  rigRoot.updateMatrixWorld(true);

  for (const ik of actorIks) {
    if (ik.namespace !== selfRole) continue;
    if (ik.chain !== 0 && ik.chain !== 1) continue;
    if (ik.weight <= 0 || !ik.bone.endsWith('Target_slot')) continue;

    const fit = fits.get(ik.bone);
    if (!fit) continue;

    const [uName, lName, hName] = SIMS4_LIMB_CHAINS[ik.chain];
    const upper = rigRoot.getObjectByName(uName);
    const lower = rigRoot.getObjectByName(lName);
    const hand = rigRoot.getObjectByName(hName);
    if (!upper || !lower || !hand) continue;

    const rigScale = fit.parentBone.matrixWorld.getMaxScaleOnAxis();
    if (!Number.isFinite(rigScale) || rigScale <= 0) continue;

    _origTargetW.copy(_ikPos.set(ik.pos[0], ik.pos[1], ik.pos[2])).applyMatrix4(fit.slotBone.matrixWorld);
    hand.getWorldPosition(_handW);
    const distM = _handW.distanceTo(_origTargetW) / rigScale;
    if (distM >= NO_CONTACT_DIST_M) continue;

    const proximity = smoothstep01((NO_CONTACT_DIST_M - distM) / (NO_CONTACT_DIST_M - FULL_CONTACT_DIST_M));
    const strength = proximity * Math.min(1, ik.weight);
    if (strength <= 1e-3) continue;

    _deltaW.copy(fit.outDirParent).transformDirection(fit.parentBone.matrixWorld).multiplyScalar(fit.deltaM * rigScale * strength);
    _goalW.copy(_handW).add(_deltaW);
    hand.getWorldQuaternion(_handQ);
    solveLimb([upper, lower, hand], { position: _goalW, rotation: _handQ, weight: 1 });
  }
}
