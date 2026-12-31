import { MathUtils, Quaternion, Vector3, type Bone, type Group, type Mesh, type Object3D, type SkinnedMesh } from 'three';
import { LAYER_WALKER_DETAIL } from '@config';
import { isHeadMesh } from '../characterParts';
import { resolveTargetBoneName } from '../retargeting/boneResolver';
import { cameraState } from '../cameraState';
import type { SimId } from './autonomy/simInfo';

const SIMS_FPV_DOWNWARD_PITCH = MathUtils.degToRad(18);

export function bindSimsCamera(id: SimId, rig: Object3D, body: Group, height: number, initialSkin: Object3D | null = rig) {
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
  const forward = new Vector3();
  const up = new Vector3();
  let visibleHead: Object3D = head;
  let visibleFace: { leftEye: Object3D; rightEye: Object3D } | null = null;
  const fpv = { eyes: new Vector3(), forward: new Vector3(), up: new Vector3(), anchor: new Vector3() };
  const view = { eyes: new Vector3(), forward: new Vector3(), radius: height / 2, fpv, head: new Vector3(), hips: new Vector3() };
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
    visibleHead = head;
    visibleFace = null;
    if (!skin) return;

    const bone = (name: string) => {
      const match = resolveTargetBoneName(skin, name);
      return (match ? skin.getObjectByName(match) : undefined) as Bone | undefined;
    };
    const skinHead = bone('Head');
    const skinNeck = bone('Neck');
    if (!skinHead?.isBone || !skinNeck?.isBone) throw new Error(`Os de tête ou de cou du modèle visible introuvable pour ${id}`);
    visibleHead = skinHead;
    const skinLeftEye = bone('FaceLeftEye');
    const skinRightEye = bone('FaceRightEye');
    if (skin !== rig && skinLeftEye?.isBone && skinRightEye?.isBone) {
      visibleFace = { leftEye: skinLeftEye, rightEye: skinRightEye };
    }

    skin.traverse(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      if (isHeadMesh(mesh)) {
        headParts.push(mesh);
        return;
      }
      const skinned = mesh as SkinnedMesh;
      if (!skinned.isSkinnedMesh || !skinned.skeleton.bones.includes(skinNeck)) return;

      const before = skinned.onBeforeRender;
      const after = skinned.onAfterRender;
      let collapsed = false;
      skinned.onBeforeRender = function (...args) {
        before.apply(this, args);
        if (!firstPerson || (args[2].layers.mask & mirrorLayer) !== 0) return;
        // Collapse the neck and its head subtree for this camera draw only.
        originalScale.copy(skinNeck.scale);
        skinNeck.scale.setScalar(0);
        skinNeck.updateMatrixWorld(true);
        this.skeleton.update();
        collapsed = true;
      };
      skinned.onAfterRender = function (...args) {
        if (collapsed) {
          skinNeck.scale.copy(originalScale);
          skinNeck.updateMatrixWorld(true);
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
      const nextFirstPerson = body.visible && cameraState.mode === 'fpv' && !cameraState.isXR && cameraState.subjectTarget === id;
      if (nextFirstPerson !== firstPerson) {
        firstPerson = nextFirstPerson;
        if (firstPerson) applyHeadLayer();
        else restoreHeadParts();
      }

      if (!body.visible) return;
      head.getWorldPosition(headPosition);
      chest.getWorldPosition(otherPoint);
      view.head.copy(headPosition);
      view.hips.copy(otherPoint);
      view.eyes.copy(headPosition).lerp(otherPoint, 0.5);
      view.forward.set(Math.sin(body.rotation.y), 0, Math.cos(body.rotation.y));
      const fpvLeftEye = visibleFace?.leftEye ?? leftEye;
      fpvLeftEye.getWorldPosition(fpv.eyes);
      (visibleFace?.rightEye ?? rightEye).getWorldPosition(otherPoint);
      fpv.eyes.lerp(otherPoint, 0.5);
      head.getWorldQuaternion(headRotation);
      forward.copy(headForward).applyQuaternion(headRotation);
      up.copy(headUp).applyQuaternion(headRotation);
      // Frame the torso from between the eye line and head pivot. For skins
      // without eye joints, transfer the driver's eye offset to the visible head.
      if (!visibleFace && visibleHead !== head) {
        fpv.eyes.sub(headPosition).add(visibleHead.getWorldPosition(otherPoint));
      }
      otherPoint.copy(fpv.eyes).sub(visibleHead.getWorldPosition(headPosition));
      fpv.eyes.addScaledVector(up, -otherPoint.dot(up) / 2);
      fpv.eyes.addScaledVector(forward, -otherPoint.dot(forward) / 2);
      fpv.forward.copy(headForward).applyAxisAngle(pitchAxis, SIMS_FPV_DOWNWARD_PITCH).applyQuaternion(headRotation);
      fpv.up.copy(headUp).applyAxisAngle(pitchAxis, SIMS_FPV_DOWNWARD_PITCH).applyQuaternion(headRotation);
      body.getWorldPosition(fpv.anchor);
      cameraState.subjectViews[id] = view;
    },
    dispose() {
      restoreHeadParts();
      restoreRenderHooks.splice(0).forEach(restore => restore());
      delete cameraState.subjectViews[id];
    },
  };
}
