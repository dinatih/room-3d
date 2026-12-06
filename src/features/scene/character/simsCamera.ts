import { Quaternion, Vector3, type Group, type Mesh, type Object3D } from 'three';
import { LAYER_WALKER_DETAIL } from '@config';
import { cameraState } from '../cameraState';
import type { StudioSimId } from './simsProfiles';

export function bindSimsCamera(id: StudioSimId, rig: Object3D, body: Group, height: number) {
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
  const fpv = { eyes: new Vector3(), forward: new Vector3(), up: new Vector3() };
  const view = { eyes: new Vector3(), forward: new Vector3(), radius: height / 2, fpv };
  const hiddenMeshes = new Map<Object3D, number>();
  const restore = () => {
    for (const [mesh, mask] of hiddenMeshes) mesh.layers.mask = mask;
    hiddenMeshes.clear();
  };

  return {
    update() {
      const firstPerson = body.visible && cameraState.mode === 'fpv' && !cameraState.isXR && cameraState.animalTarget === id;
      if (firstPerson && hiddenMeshes.size === 0) {
        // The Sims skins can combine face and body in one mesh. Keep the avatar in mirrors.
        rig.traverse(object => {
          if (!(object as Mesh).isMesh) return;
          hiddenMeshes.set(object, object.layers.mask);
          object.layers.set(LAYER_WALKER_DETAIL);
        });
      } else if (!firstPerson) restore();

      if (!body.visible) return;
      head.getWorldPosition(view.eyes).lerp(chest.getWorldPosition(otherPoint), 0.5);
      view.forward.set(Math.sin(body.rotation.y), 0, Math.cos(body.rotation.y));
      leftEye.getWorldPosition(fpv.eyes).lerp(rightEye.getWorldPosition(otherPoint), 0.5);
      head.getWorldQuaternion(headRotation);
      fpv.forward.copy(headForward).applyQuaternion(headRotation);
      fpv.up.copy(headUp).applyQuaternion(headRotation);
      cameraState.animalViews[id] = view;
    },
    dispose() {
      restore();
      delete cameraState.animalViews[id];
    },
  };
}
