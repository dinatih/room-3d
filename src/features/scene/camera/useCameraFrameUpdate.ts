import { useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { CameraMode, FollowPosition } from './types';
import {
  WALK_SPEED,
  ORBIT_CAMERA_LERP,
  DEFAULT_ORBIT_DISTANCE,
  subjectFollowDistance,
  PERSP_POS,
  PERSP_TARGET,
  _tmpOffset,
  _tmpSph,
  _tmpCamDir,
  _tmpCamRight,
  _tmpCamForward,
  _tmpPanDelta,
  _tmpDollyDir,
} from './cameraConstants';

const PERSP_DEFAULT_DISTANCE = Math.hypot(
  PERSP_POS[0] - PERSP_TARGET[0],
  PERSP_POS[1] - PERSP_TARGET[1],
  PERSP_POS[2] - PERSP_TARGET[2],
);
import { cameraState } from '../cameraState';
import { useSceneStore } from '../store/useSceneStore';

interface UseCameraFrameUpdateParams {
  camera: THREE.Camera;
  ctrlRef: MutableRefObject<OrbitControlsImpl>;
  modeRef: MutableRefObject<CameraMode>;
  planeModeRef: MutableRefObject<boolean>;
  topFollowRef: MutableRefObject<boolean>;
  followPos: MutableRefObject<FollowPosition>;
  followYaw: MutableRefObject<number>;
  followPitch: MutableRefObject<number>;
  orbitYaw: MutableRefObject<number>;
  orbitPitch: MutableRefObject<number>;
  orbitDistance: MutableRefObject<number>;
  keys: MutableRefObject<Set<string>>;
  minimapThrottle: MutableRefObject<number>;
  updateFollowLook: (delta: number) => void;
  invalidate: () => void;
}

export function useCameraFrameUpdate({
  camera,
  ctrlRef,
  modeRef,
  planeModeRef,
  topFollowRef,
  followPos,
  followYaw,
  followPitch,
  orbitYaw,
  orbitPitch,
  orbitDistance,
  keys,
  minimapThrottle,
  updateFollowLook,
  invalidate,
}: UseCameraFrameUpdateParams) {
  const keyboardOrbit = useRef<THREE.Vector3 | null>(null);
  useEffect(() => {
    const reset = () => { keyboardOrbit.current = null; };
    const controls = ctrlRef.current;
    controls?.addEventListener('start', reset);
    const events = ['camera-controls-release', 'camera-view', 'camera-mode', 'camera-arrow-control', 'camera-enter-top', 'camera-ortho-view', 'camera-zoom'];
    events.forEach(event => document.addEventListener(event, reset));
    const onKey = (event: KeyboardEvent) => { if (!event.key.startsWith('Arrow')) reset(); };
    window.addEventListener('keydown', onKey);
    const unsubscribe = useSceneStore.subscribe((state, previous) => {
      if (state.cameraMode !== previous.cameraMode || state.cameraTarget !== previous.cameraTarget || state.cameraProjection !== previous.cameraProjection) reset();
    });
    return () => {
      controls?.removeEventListener('start', reset);
      events.forEach(event => document.removeEventListener(event, reset));
      window.removeEventListener('keydown', onKey);
      unsubscribe();
    };
  }, [ctrlRef]);

  useFrame((_, delta) => {
    if (cameraState.isXR) return;
    if (planeModeRef.current) return;
    if (cameraState.isIntroRunning) return;
    if (cameraState.isDemoRunning) return;

    // Normalize to 60 fps baseline so speed is frame-rate independent
    const dt = Math.min(delta, 0.1) * 60;

    cameraState.camX = camera.position.x;
    cameraState.camZ = camera.position.z;
    const publishZoomFactor = () => {
      const activeCam = ctrlRef.current?.object || camera;
      let nextZoom = cameraState.zoomFactor;
      const subject = cameraState.subjectTarget && cameraState.subjectViews[cameraState.subjectTarget];
      if (modeRef.current === 'follow' && subject) {
        nextZoom = subjectFollowDistance(subject.radius) / orbitDistance.current;
      } else if ((activeCam as THREE.OrthographicCamera).isOrthographicCamera) {
        nextZoom = (activeCam as THREE.OrthographicCamera).zoom;
      } else if (modeRef.current === 'follow') {
        nextZoom = orbitDistance.current > 0 ? DEFAULT_ORBIT_DISTANCE / orbitDistance.current : 1;
      } else if (ctrlRef.current) {
        const dist = activeCam.position.distanceTo(ctrlRef.current.target);
        nextZoom = dist > 0 ? PERSP_DEFAULT_DISTANCE / dist : 1;
      }
      if (Number.isFinite(nextZoom) && Math.abs(nextZoom - cameraState.zoomFactor) > 0.01) {
        cameraState.zoomFactor = nextZoom;
        document.dispatchEvent(new CustomEvent('camera-zoom-level', { detail: nextZoom }));
      }
    };
    if (cameraState.subjectTarget && (modeRef.current === 'fpv' || modeRef.current === 'follow')) {
      // Vue embarquée passive : ne pas transmettre les contrôles au personnage humain.
      cameraState.isFollowing = false;
      cameraState.isMoving = false;
      if (modeRef.current === 'follow') {
        const radius = cameraState.subjectViews[cameraState.subjectTarget]?.radius;
        if (radius && keys.current.has('CtrlArrowUp')) orbitDistance.current = Math.max(radius, orbitDistance.current - 4 * dt);
        if (keys.current.has('CtrlArrowDown')) orbitDistance.current += 4 * dt;
        if (keys.current.has('ArrowLeft') || keys.current.has('camera:ArrowLeft')) orbitYaw.current -= 0.03 * dt;
        if (keys.current.has('ArrowRight') || keys.current.has('camera:ArrowRight')) orbitYaw.current += 0.03 * dt;
        if (keys.current.has('ArrowUp') || keys.current.has('camera:ArrowUp')) orbitPitch.current = Math.min(1.45, orbitPitch.current + 0.03 * dt);
        if (keys.current.has('ArrowDown') || keys.current.has('camera:ArrowDown')) orbitPitch.current = Math.max(-0.6, orbitPitch.current - 0.03 * dt);
        cameraState.isUserMovingCamera = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].some(a => keys.current.has(a) || keys.current.has('camera:' + a)) || keys.current.has('CtrlArrowUp') || keys.current.has('CtrlArrowDown');
      } else {
        cameraState.isUserMovingCamera = false;
        const k = keys.current;
        const hasHeadPose = !!cameraState.subjectViews[cameraState.subjectTarget]?.fpv?.anchor;
        const cameraArrows = hasHeadPose && useSceneStore.getState().arrowControl === 'camera';
        const lookKey = (key: string) =>
          k.has('camera:' + key) || (hasHeadPose && k.has('Alt' + key)) || (cameraArrows && k.has(key));
        if (lookKey('ArrowLeft')) orbitYaw.current += 0.03 * dt;
        if (lookKey('ArrowRight')) orbitYaw.current -= 0.03 * dt;
        if (lookKey('ArrowUp')) followPitch.current = Math.min(1.4, followPitch.current + 0.02 * dt);
        if (lookKey('ArrowDown')) followPitch.current = Math.max(-1.4, followPitch.current - 0.02 * dt);
      }
      updateFollowLook(delta);
      publishZoomFactor();
      cameraState.onUpdate?.();
      invalidate();
      return;
    }
    const store = useSceneStore.getState();
    const k = keys.current;
    const movesCharacter = (store.arrowControl === 'character') && !cameraState.subjectTarget;
    const cameraArrow = (key: string) => k.has('camera:' + key) || (!movesCharacter && k.has(key));
    const hasCameraArrow = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].some(cameraArrow);
    cameraState.isUserMovingCamera = hasCameraArrow
      || k.has('ShiftArrowLeft') || k.has('ShiftArrowRight') || k.has('ShiftArrowUp') || k.has('ShiftArrowDown')
      || ((modeRef.current === 'top' || modeRef.current === 'iso') && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].some(a => k.has(a)))
      || k.has('PageUp') || k.has('PageDown');
    if (cameraState.isAIControlled) {
      followPos.current.x = cameraState.characterX;
      followPos.current.z = cameraState.characterZ;
      if (modeRef.current === 'fpv') orbitYaw.current += cameraState.followYaw - followYaw.current;
      followYaw.current = cameraState.followYaw;
    }
    cameraState.isFollowing = modeRef.current === 'follow' || modeRef.current === 'fpv';
    cameraState.isMoving = false;

    if (cameraState.isFollowing) {
      if (!cameraState.isAIControlled) {
        cameraState.followYaw = followYaw.current;
        cameraState.followPitch = modeRef.current === 'follow' ? orbitPitch.current : followPitch.current;
        cameraState.characterX = followPos.current.x;
        cameraState.characterZ = followPos.current.z;
      }
    } else {
      if (!cameraState.isAIControlled) {
        cameraState.characterX = followPos.current.x;
        cameraState.characterZ = followPos.current.z;
      }
    }

    // Sync character yaw for minimap before onUpdate call
    cameraState.characterYaw = cameraState.followYaw;

    // Throttle minimap redraw à ~15fps (67ms) — drawFloorPlan est coûteux
    minimapThrottle.current += delta;
    if (minimapThrottle.current >= 0.067) {
      minimapThrottle.current = 0;
      cameraState.onUpdate?.();
    }

    // ── Orbit and Top mode keyboard navigation (Google Earth style) ─────────────
    if ((modeRef.current === 'orbit' || modeRef.current === 'top' || modeRef.current === 'iso') && keys.current.size > 0) {
      const k = keys.current;
      const ctrl = ctrlRef.current;
      invalidate();

      if (ctrl) {
        const activeCamera = ctrl.object;
        const plainCamera = modeRef.current === 'orbit';
        const plainPan = modeRef.current === 'top' || modeRef.current === 'iso';
        // Shift+arrows — orbit (rotate camera around target)
        if ((plainCamera && hasCameraArrow) || k.has('ShiftArrowLeft') || k.has('ShiftArrowRight') || k.has('ShiftArrowUp') || k.has('ShiftArrowDown')) {
          const rotates = (key: string) => k.has('Shift' + key) || (plainCamera && cameraArrow(key));
          if (!keyboardOrbit.current) keyboardOrbit.current = activeCamera.position.clone().sub(ctrl.target);
          _tmpOffset.copy(keyboardOrbit.current);
          _tmpSph.setFromVector3(_tmpOffset);
          if (rotates('ArrowLeft')) _tmpSph.theta -= 0.03 * dt;
          if (rotates('ArrowRight')) _tmpSph.theta += 0.03 * dt;
          if (rotates('ArrowUp')) _tmpSph.phi -= 0.03 * dt;
          if (rotates('ArrowDown')) _tmpSph.phi += 0.03 * dt;
          _tmpSph.makeSafe();
          keyboardOrbit.current.setFromSpherical(_tmpSph);
        }

        // Alt, Shift+Ctrl ou Ctrl+gauche/droite — pan rapide (translate camera + target ensemble)
        const hasPan = (plainPan && hasCameraArrow) || ['ArrowLeft', 'ArrowRight'].some(a => k.has('Ctrl' + a)) || ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].some(
          a => k.has('Alt' + a) || k.has('ShiftCtrl' + a)
        );
        if (hasPan) {
          keyboardOrbit.current = null;
          if (plainPan && hasCameraArrow) topFollowRef.current = false;
          activeCamera.getWorldDirection(_tmpCamDir);
          if (plainPan) _tmpCamRight.setFromMatrixColumn(activeCamera.matrixWorld, 0);
          else _tmpCamRight.set(-_tmpCamDir.z, 0, _tmpCamDir.x).normalize();
          const panStep = Math.max(3, ctrl.target.distanceTo(activeCamera.position) * 0.015) * dt;
          _tmpPanDelta.set(0, 0, 0);
          const isPan = (a: string) => (plainPan && cameraArrow(a)) || k.has('Alt' + a) || k.has('ShiftCtrl' + a) || ((a === 'ArrowLeft' || a === 'ArrowRight') && k.has('Ctrl' + a));

          if (plainPan) _tmpCamForward.setFromMatrixColumn(activeCamera.matrixWorld, 1);
          else {
            _tmpCamForward.copy(_tmpCamDir);
            _tmpCamForward.y = 0;
            _tmpCamForward.normalize();
          }

          if (isPan('ArrowLeft')) _tmpPanDelta.addScaledVector(_tmpCamRight, -panStep);
          if (isPan('ArrowRight')) _tmpPanDelta.addScaledVector(_tmpCamRight, panStep);
          if (isPan('ArrowUp')) _tmpPanDelta.addScaledVector(_tmpCamForward, panStep);
          if (isPan('ArrowDown')) _tmpPanDelta.addScaledVector(_tmpCamForward, -panStep);

          activeCamera.position.add(_tmpPanDelta);
          ctrl.target.add(_tmpPanDelta);
          ctrl.update();
        }

        // PageUp/PageDown ou Ctrl+Haut/Bas — zoom (dolly ou zoom orthographique)
        if (k.has('camera:Elevate') || k.has('camera:Descend')) {
          const panStep = Math.max(3, ctrl.target.distanceTo(activeCamera.position) * 0.015) * dt;
          const dy = (k.has('camera:Elevate') ? 1 : -1) * panStep;
          activeCamera.position.y += dy;
          ctrl.target.y += dy;
          ctrl.update();
        }
        const hasZoomIn = k.has('PageUp') || k.has('CtrlArrowUp');
        const hasZoomOut = k.has('PageDown') || k.has('CtrlArrowDown');
        if (hasZoomIn || hasZoomOut) {
          keyboardOrbit.current = null;
          if ((activeCamera as THREE.OrthographicCamera).isOrthographicCamera) {
            const factor = Math.pow(0.95, dt);
            const ortho = activeCamera as THREE.OrthographicCamera;
            if (hasZoomIn) ortho.zoom = Math.min(30, ortho.zoom / factor);
            if (hasZoomOut) ortho.zoom = Math.max(0.05, ortho.zoom * factor);
            ortho.updateProjectionMatrix();
          } else {
            _tmpDollyDir.subVectors(ctrl.target, activeCamera.position);
            const dist = _tmpDollyDir.length();
            _tmpDollyDir.normalize();
            const step = Math.min(dist * 0.015 * dt, Math.max(0, dist - 10));
            if (hasZoomIn) activeCamera.position.addScaledVector(_tmpDollyDir, step);
            if (hasZoomOut) activeCamera.position.addScaledVector(_tmpDollyDir, -dist * 0.015 * dt);
          }
          ctrl.update();
        }
      }
    }

    if (keyboardOrbit.current && ctrlRef.current) {
      const ctrl = ctrlRef.current;
      _tmpOffset.copy(keyboardOrbit.current).add(ctrl.target);
      ctrl.object.position.lerp(_tmpOffset, ORBIT_CAMERA_LERP);
      // L'orbite clavier utilise Y comme verticale, même après un preset zénith/nadir.
      ctrl.object.up.set(0, 1, 0);
      ctrl.update();
      // Arrêter la boucle à la précision numérique de la position monde.
      if (ctrl.object.position.distanceToSquared(_tmpOffset) <= Number.EPSILON * Math.max(1, _tmpOffset.lengthSq())) {
        keyboardOrbit.current = null;
      } else invalidate();
    }

    if (modeRef.current === 'top' && topFollowRef.current) {
      const targetX = cameraState.characterX;
      const targetZ = cameraState.characterZ;
      const activeCam = ctrlRef.current?.object || camera;
      activeCam.position.x = targetX;
      activeCam.position.z = targetZ;
      if (ctrlRef.current) {
        ctrlRef.current.target.set(targetX, 0, targetZ);
        ctrlRef.current.update();
      }
      invalidate();
    }

    if (modeRef.current !== 'follow' && modeRef.current !== 'fpv') {
      publishZoomFactor();
      return;
    }

    if (modeRef.current === 'follow' || modeRef.current === 'fpv') {
      invalidate();
    }

    if (keys.current.size > 0) {
      invalidate();
      const k = keys.current;
      if (modeRef.current === 'fpv') {
        const isArrowPress = k.has('ArrowUp') || k.has('ArrowDown') || k.has('ArrowLeft') || k.has('ArrowRight') ||
          k.has('AltArrowUp') || k.has('AltArrowDown') || k.has('AltArrowLeft') || k.has('AltArrowRight');
        if (isArrowPress) {
          cameraState.recordUserControl();
        }
      }

      const sp = WALK_SPEED * dt;

      if (modeRef.current === 'follow') {
        // 3rd Person : Les touches fléchées orbitent la caméra autour du personnage
        if (cameraArrow('ArrowLeft')) orbitYaw.current -= 0.03 * dt;
        if (cameraArrow('ArrowRight')) orbitYaw.current += 0.03 * dt;

        // Ctrl+Haut / Bas : Zoom (rapprocher / éloigner la caméra)
        if (k.has('CtrlArrowUp')) orbitDistance.current = Math.max(30, orbitDistance.current - 4 * dt);
        if (k.has('CtrlArrowDown')) orbitDistance.current = orbitDistance.current + 4 * dt;

        // Haut / Bas simples : Inclinaison verticale (pitch)
        if (cameraArrow('ArrowUp')) orbitPitch.current = Math.min(1.45, orbitPitch.current + 0.03 * dt);
        if (cameraArrow('ArrowDown')) orbitPitch.current = Math.max(-0.6, orbitPitch.current - 0.03 * dt);

        if (k.has('AltArrowUp')) followPos.current.y += sp;
        if (k.has('AltArrowDown')) followPos.current.y -= sp;
      } else {
        // Mode FPV (1ère personne)
        if (k.has('camera:ArrowLeft') || k.has('AltArrowLeft')) orbitYaw.current += 0.03 * dt;
        if (k.has('camera:ArrowRight') || k.has('AltArrowRight')) orbitYaw.current -= 0.03 * dt;
        if (k.has('camera:ArrowUp') || k.has('AltArrowUp')) followPitch.current = Math.min(1.4, followPitch.current + 0.02 * dt);
        if (k.has('camera:ArrowDown') || k.has('AltArrowDown')) followPitch.current = Math.max(-1.4, followPitch.current - 0.02 * dt);
        if (k.has('CtrlArrowUp') || k.has('CtrlArrowDown')) {
          const cam = camera as THREE.PerspectiveCamera;
          if (cam.isPerspectiveCamera && !cameraState.isXR) {
            const step = (k.has('CtrlArrowUp') ? -0.5 : 0.5) * dt;
            cam.fov = Math.max(30, Math.min(120, cam.fov + step));
            cam.updateProjectionMatrix();
          }
        }
      }

      if (k.has('camera:Elevate')) followPos.current.y += sp;
      if (k.has('camera:Descend')) followPos.current.y -= sp;
    }

    updateFollowLook(delta);
    publishZoomFactor();
  });
}
