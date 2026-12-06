import { MathUtils, Quaternion, Vector3, type Bone, type Group, type Mesh, type Object3D, type SkinnedMesh } from 'three';
import { LAYER_WALKER_DETAIL } from '@config';
import { isHeadMesh } from '../characterParts';
import { resolveTargetBoneName } from '../retargeting/boneResolver';
import { cameraState } from '../cameraState';
import type { StudioSimId } from './simsProfiles';

const SIMS_FPV_DOWNWARD_PITCH = MathUtils.degToRad(32);

export function bindSimsCamera(id: StudioSimId, rig: Object3D, body: Group, height: number, initialSkin: Object3D | null = rig) {
  const head = rig.getObjectByName('b__Head__');
  const chest = rig.getObjectByName('b__Spine2__');
  const leftEye = rig.getObjectByName('b__L_Eye__');
  const rightEye = rig.getObjectByName('b__R_Eye__');
  if (!head || !chest || !leftEye || !rightEye) throw new Error(`Repères de caméra auRig introuvables pour ${id}`);

  // Convert the model's forward and up axes to the head bone's rest space.
  const restRotation = head.getWorldQuaternion(new Quaternion()).invert()
    .multiply(body.getWorldQuaternion(new Quaternion()));
  const headRotation = new Quaternion();
  const headForward = new Vector3(0, 0, 1).applyQuaternion(restRotation);
  const headUp = new Vector3(0, 1, 0).applyQuaternion(restRotation);
  const otherPoint = new Vector3();
  const headPosition = new Vector3();
  const pitchAxis = headUp.clone().cross(headForward);
  const fpvForward = headForward.clone().applyAxisAngle(pitchAxis, SIMS_FPV_DOWNWARD_PITCH);
  const fpvUp = headUp.clone().applyAxisAngle(pitchAxis, SIMS_FPV_DOWNWARD_PITCH);
  const fpv = { eyes: new Vector3(), forward: new Vector3(), up: new Vector3() };
  const view = { eyes: new Vector3(), forward: new Vector3(), radius: height / 2, fpv };
  const headParts: Object3D[] = [];
  const headPartMasks = new Map<Object3D, number>();
  const restoreRenderHooks: Array<() => void> = [];
  const originalScale = new Vector3();
  const mirrorLayer = 1 << LAYER_WALKER_DETAIL;
  let firstPerson = false;

  const restoreHeadParts = () => {
    for (const [part, mask] of headPartMasks) part.layers.mask = mask;
    headPartMasks.clear();
  };

  const applyHeadLayer = () => {
    for (const part of headParts) {
      headPartMasks.set(part, part.layers.mask);
      part.layers.set(LAYER_WALKER_DETAIL);
    }
  };

  const setSkin = (skin: Object3D | null) => {
    restoreHeadParts();
    restoreRenderHooks.splice(0).forEach(restore => restore());
    headParts.length = 0;
    if (!skin) return;

    const headName = resolveTargetBoneName(skin, 'Head');
    const skinHead = (headName ? skin.getObjectByName(headName) : undefined) as Bone | undefined;
    if (!skinHead?.isBone) throw new Error(`Os de tête du modèle visible introuvable pour ${id}`);

    skin.traverse(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      if (isHeadMesh(mesh)) {
        headParts.push(mesh);
        return;
      }
      const skinned = mesh as SkinnedMesh;
      if (!skinned.isSkinnedMesh || !skinned.skeleton.bones.includes(skinHead)) return;

      const before = skinned.onBeforeRender;
      const after = skinned.onAfterRender;
      let collapsed = false;
      skinned.onBeforeRender = function (...args) {
        before.apply(this, args);
        if (!firstPerson || (args[2].layers.mask & mirrorLayer) !== 0) return;
        // Collapse the head of combined meshes for this camera draw only.
        originalScale.copy(skinHead.scale);
        skinHead.scale.setScalar(0);
        skinHead.updateMatrixWorld(true);
        this.skeleton.update();
        collapsed = true;
      };
      skinned.onAfterRender = function (...args) {
        if (collapsed) {
          skinHead.scale.copy(originalScale);
          skinHead.updateMatrixWorld(true);
          this.skeleton.update();
          collapsed = false;
        }
        after.apply(this, args);
      };
      restoreRenderHooks.push(() => {
        skinned.onBeforeRender = before;
        skinned.onAfterRender = after;
      });
    });
    if (firstPerson) applyHeadLayer();
  };

  setSkin(initialSkin);

  return {
    setSkin,
    update() {
      const nextFirstPerson = body.visible && cameraState.mode === 'fpv' && !cameraState.isXR && cameraState.animalTarget === id;
      if (nextFirstPerson !== firstPerson) {
        firstPerson = nextFirstPerson;
        if (firstPerson) applyHeadLayer();
        else restoreHeadParts();
      }

      if (!body.visible) return;
      head.getWorldPosition(headPosition);
      view.eyes.copy(headPosition).lerp(chest.getWorldPosition(otherPoint), 0.5);
      view.forward.set(Math.sin(body.rotation.y), 0, Math.cos(body.rotation.y));
      leftEye.getWorldPosition(fpv.eyes);
      rightEye.getWorldPosition(otherPoint);
      const eyeSpacing = fpv.eyes.distanceTo(otherPoint);
      fpv.eyes.lerp(otherPoint, 0.5);
      head.getWorldQuaternion(headRotation);
      fpv.forward.copy(headForward).applyQuaternion(headRotation);
      // At eye level in head space, move one eye spacing behind the head pivot.
      const eyeDepth = otherPoint.copy(fpv.eyes).sub(headPosition).dot(fpv.forward);
      fpv.eyes.addScaledVector(fpv.forward, -(eyeDepth + eyeSpacing));
      fpv.forward.copy(fpvForward).applyQuaternion(headRotation);
      fpv.up.copy(fpvUp).applyQuaternion(headRotation);
      cameraState.animalViews[id] = view;
    },
    dispose() {
      restoreHeadParts();
      restoreRenderHooks.splice(0).forEach(restore => restore());
      delete cameraState.animalViews[id];
    },
  };
}
