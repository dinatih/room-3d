import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { ArrowControl, CameraMode, CameraTarget, CameraMovement, OrbitMouseMode, FollowPosition } from './types';
import { chooseNextHumanCharacter, chooseRandomCharacter } from '../store/randomCharacter';
import { toggleNavigationDebug, useSceneStore } from '../store/useSceneStore';
import { cameraState } from '../cameraState';
import { droneInput, useDroneControlStore } from '../droneControls';
import { appLog } from '@features/ui/AppConsole';
import { dispatchView } from '../sidepanel/types';
import { PERSP_POS, PERSP_TARGET } from './cameraConstants';
import { releaseSubjectInputs, setSubjectInput } from './subjectControls';
import { isSimsCameraSubject } from './cameraSubjects';
import { updateUrlCameraMode, updateUrlCameraPos, updateUrlCameraElevation } from './cameraUrlParams';

interface UseCameraShortcutsParams {
  camera: THREE.Camera;
  ctrlRef: MutableRefObject<OrbitControlsImpl>;
  modeRef: MutableRefObject<CameraMode>;
  planeModeRef: MutableRefObject<boolean>;
  topFollowRef: MutableRefObject<boolean>;
  followPos: MutableRefObject<FollowPosition>;
  keys: MutableRefObject<Set<string>>;
  savedPerspPos: MutableRefObject<THREE.Vector3>;
  savedPerspTarget: MutableRefObject<THREE.Vector3>;
  changeMode: (mode: CameraMode) => void;
  enterFollow: (x: number, z: number, mode?: 'follow' | 'fpv') => void;
  setFollowCameraView: (pos: [number, number, number], target: [number, number, number]) => void;
  saveFollowCamera: () => () => void;
  exitFollow: () => void;
  enterTop: (follow?: boolean) => void;
  exitTop: () => void;
  toggleOrbitType?: (
    target?: 'persp' | 'ortho',
    options?: { pos?: [number, number, number]; target?: [number, number, number]; zoom?: number; up?: [number, number, number] }
  ) => void;
  enterOrtho?: (config: {
    pos: [number, number, number];
    target: [number, number, number];
    up: [number, number, number];
    viewH: number;
  }) => void;
  exitOrtho?: () => void;
  invalidate: () => void;
}

export function useCameraShortcuts({
  camera,
  ctrlRef,
  modeRef,
  planeModeRef,
  topFollowRef,
  followPos,
  keys,
  savedPerspPos,
  savedPerspTarget,
  changeMode,
  enterFollow,
  setFollowCameraView,
  saveFollowCamera,
  exitFollow,
  enterTop,
  exitTop,
  toggleOrbitType,
  enterOrtho,
  exitOrtho,
  invalidate,
}: UseCameraShortcutsParams) {
  const savedGridPrevConfig = useRef<{
    pos: [number, number, number];
    target: [number, number, number];
    mode: CameraMode;
    proj: 'persp' | 'ortho';
    charX: number;
    charZ: number;
    subject: CameraTarget;
    zoom: number;
    up: [number, number, number];
    activePos: string | null;
    elevation: number;
    arrowControl: ArrowControl;
    movement: CameraMovement;
    mouseMode: OrbitMouseMode;
    subjectTarget: typeof cameraState.subjectTarget;
    topFollow: boolean;
    viewH: number;
    restoreFollowCamera: () => void;
  } | null>(null);

  useEffect(() => {
    const captureGridView = () => {
      const store = useSceneStore.getState();
      const activeCamera = ctrlRef.current?.object ?? camera;
      const target = ctrlRef.current?.target ?? savedPerspTarget.current;
      return {
        pos: activeCamera.position.toArray() as [number, number, number],
        target: target.toArray() as [number, number, number],
        mode: modeRef.current, proj: store.cameraProjection,
        charX: cameraState.characterX, charZ: cameraState.characterZ,
        subject: store.cameraTarget, zoom: (activeCamera as THREE.OrthographicCamera).zoom,
        up: activeCamera.up.toArray() as [number, number, number],
        activePos: store.activeCameraPos, elevation: store.cameraElevation,
        arrowControl: store.arrowControl, movement: store.cameraMovement,
        mouseMode: store.orbitMouseMode, subjectTarget: cameraState.subjectTarget,
        topFollow: topFollowRef.current,
        viewH: (activeCamera as THREE.OrthographicCamera).top - (activeCamera as THREE.OrthographicCamera).bottom,
        restoreFollowCamera: saveFollowCamera(),
      };
    };
    const publishArrowKeys = () => {
      const baseArrows = [...keys.current].map(key => key.replace(/^(ShiftCtrl|Shift|Ctrl|Alt)/, ''));
      const allKeys = Array.from(new Set([...keys.current, ...baseArrows]));
      document.dispatchEvent(new CustomEvent('camera-arrow-keys', { detail: allKeys }));
    };
    const chooseFollow = (x: number, z: number, mode: 'follow' | 'fpv' = 'follow') => {
      const { activeSimId } = useSceneStore.getState();
      if (!cameraState.subjectTarget && cameraState.subjectViews[activeSimId]) {
        document.dispatchEvent(new CustomEvent('camera-subject', { detail: { id: activeSimId, mode } }));
        return;
      }
      const pilot = cameraState.subjectTarget === 'drone' && mode === 'fpv';
      if (pilot) {
        const view = cameraState.subjectViews.drone;
        droneInput.yaw = Math.atan2(view.forward.x, view.forward.z);
        droneInput.pitch = Math.asin(view.forward.y);
      }
      useDroneControlStore.getState().setPiloting(pilot);
      enterFollow(x, z, mode);
    };
    const releaseControls = () => {
      releaseSubjectInputs();
      keys.current.clear();
      publishArrowKeys();
      cameraState.isMoving = false;
      invalidate();
    };
    const onVisibility = () => {
      if (document.hidden) releaseControls();
    };
    const onFocus = (event: FocusEvent) => {
      const target = event.target as HTMLElement;
      if (target.matches('input, textarea, select, [contenteditable="true"]')) releaseControls();
    };
    const unsubscribe = useSceneStore.subscribe((state, previous) => {
      if (state.arrowControl !== previous.arrowControl || state.cameraMode !== previous.cameraMode || state.cameraTarget !== previous.cameraTarget || state.activeSimId !== previous.activeSimId) releaseControls();
    });
    const onArrowControl = (event: Event) => {
      if (planeModeRef.current || cameraState.isIntroRunning || cameraState.isXR) return;
      releaseControls();
      const { target, control } = (event as CustomEvent<{ target: 'studio' | 'character'; control: ArrowControl }>).detail;
      if (target === 'studio') {
        goToDefaultOrbit();
      } else {
        const wasSubject = Boolean(cameraState.subjectTarget);
        cameraState.subjectTarget = null;
        if (modeRef.current === 'top') exitTop();
        if (modeRef.current === 'iso') exitOrtho?.();
        if (modeRef.current !== 'follow' || wasSubject) {
          enterFollow(cameraState.characterX, cameraState.characterZ, 'follow');
        }
      }
      useSceneStore.getState().setArrowControl(control);
    };
    const exitGridAndRestore = () => {
      const prev = savedGridPrevConfig.current;
      savedGridPrevConfig.current = null;

      if (modeRef.current === 'iso' && exitOrtho) exitOrtho();
      if (modeRef.current === 'top') exitTop();

      if (prev) {
        const store = useSceneStore.getState();
        store.setCameraTarget(prev.subject);
        store.setCameraProjection(prev.proj);
        store.setActiveCameraPos(prev.activePos);
        store.setCameraElevation(prev.elevation);
        store.setCameraMovement(prev.movement);
        cameraState.subjectTarget = prev.subjectTarget;
        if (prev.mode === 'follow' || prev.mode === 'fpv') {
          cameraState.characterX = prev.charX;
          cameraState.characterZ = prev.charZ;
          enterFollow(prev.charX, prev.charZ, prev.mode);
          prev.restoreFollowCamera();
        } else if (prev.mode === 'top') {
          enterTop(prev.topFollow);
        } else if (prev.mode === 'iso') {
          enterOrtho?.({ pos: prev.pos, target: prev.target, up: prev.up, viewH: prev.viewH / prev.zoom });
        } else {
          if (modeRef.current === 'follow' || modeRef.current === 'fpv') exitFollow();
          changeMode('orbit');
          savedPerspPos.current.set(...prev.pos);
          savedPerspTarget.current.set(...prev.target);
        }
        if (prev.mode === 'orbit' || prev.mode === 'top') requestAnimationFrame(() => {
          toggleOrbitType?.(prev.proj, { pos: prev.pos, target: prev.target, zoom: prev.zoom, up: prev.up });
          store.setOrbitMouseMode(prev.mouseMode);
        });
        store.setOrbitMouseMode(prev.mouseMode);
        updateUrlCameraMode(prev.mode, prev.subject);
        store.setArrowControl(prev.arrowControl);
        if (prev.mode !== 'fpv') {
          updateUrlCameraPos(prev.activePos);
          updateUrlCameraElevation(prev.elevation);
        }
        invalidate();
      } else {
        goToDefaultOrbit();
      }
    };

    const goToDefaultOrbit = () => {
      const current = useSceneStore.getState();
      current.setArrowControl('camera');
      current.setCameraTarget('studio');
      current.setCameraMovement('fix');
      if (modeRef.current === 'follow' || modeRef.current === 'fpv') exitFollow();
      else if (modeRef.current === 'top') exitTop();
      else if (modeRef.current === 'iso' && exitOrtho) exitOrtho();
      const store = useSceneStore.getState();
      store.setActiveCameraPos('north-west');
      toggleOrbitType?.('persp', { pos: PERSP_POS, target: PERSP_TARGET });
    };

    const toggleOrbitMouseMode = (requestedMode?: 'rotate' | 'translate') => {
      const store = useSceneStore.getState();
      const targetMode = requestedMode ?? (store.orbitMouseMode === 'rotate' ? 'translate' : 'rotate');
      store.setOrbitMouseMode(store.orbitMouseMode === targetMode
        ? targetMode === 'rotate' ? 'translate' : 'rotate'
        : targetMode);
      invalidate();
    };

    const onDown = (e: KeyboardEvent) => {
      // Plane mode or inventory owns input — bail out so arrow/WASD don't move character or camera.
      if (planeModeRef.current || cameraState.isXR || cameraState.isIntroRunning || cameraState.isInventoryOpen || e.defaultPrevented) return;

      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }

      const direction = e.key.startsWith('Arrow') ? e.key : e.key === ' ' ? 'Elevate' : e.key.toLowerCase() === 'c' ? 'Descend' : undefined;
      const { arrowControl } = useSceneStore.getState();
      const follow = modeRef.current === 'follow' || modeRef.current === 'fpv';
      const subjectArrow = arrowControl === 'character' && direction?.startsWith('Arrow') && !e.altKey && !e.shiftKey;
      if (direction && !e.ctrlKey && !e.metaKey && (follow || subjectArrow)) {
        e.preventDefault();
        onDirectionInput(new CustomEvent('camera-direction-input', { detail: { key: `${e.altKey ? 'camera' : useSceneStore.getState().arrowControl}:${direction}`, pressed: true } }));
        return;
      }


      // Raccourci Shift+/ (ou ?) : basculer le contrôle des flèches du clavier (sujet vs caméra)
      if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === '?' || (e.shiftKey && e.code === 'Slash'))) {
        e.preventDefault();
        if (e.repeat) return;
        const store = useSceneStore.getState();
        store.setArrowControl(store.arrowControl === 'character' ? 'camera' : 'character');
        return;
      }

      // Debug gabarits et trajets : activer ou désactiver les deux ensemble.
      if (!e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        if (e.repeat) return;
        toggleNavigationDebug();
        return;
      }

      // Global shortcuts
      if (e.key === 'Escape') {
        if (modeRef.current === 'follow' || modeRef.current === 'fpv') exitFollow();
        else if (modeRef.current === 'top') exitTop();
        else if (modeRef.current === 'iso' && exitOrtho) exitOrtho();
        return;
      }

      if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'o' || e.key === 'O' || e.key === 'p' || e.key === 'P')) {
        if (e.repeat) return;
        e.preventDefault();
        if (modeRef.current === 'iso' && exitOrtho) exitOrtho();
        const store = useSceneStore.getState();
        const requestedProjection = e.key.toLowerCase() === 'o' ? 'ortho' : 'persp';
        const projection = store.cameraProjection === requestedProjection
          ? requestedProjection === 'ortho' ? 'persp' : 'ortho'
          : requestedProjection;
        store.setCameraProjection(projection);
        return;
      }

      if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === '[' || e.key === '{')) {
        e.preventDefault();
        if (!e.repeat) goToDefaultOrbit();
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'o' || e.key === 'O') {
          e.preventDefault();
          if (!e.repeat) goToDefaultOrbit();
          return;
        }
        const viewByCode: Record<string, string> = {
          Digit1: 'north', Digit2: 'north-east', Digit3: 'east', Digit4: 'south-east',
          Digit5: 'south', Digit6: 'south-west', Digit7: 'west', Digit8: 'north-west',
        };
        const view = viewByCode[e.code];
        if (view) {
          e.preventDefault();
          dispatchView(view, undefined, modeRef.current === 'follow');
          return;
        }
      }

      if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'r' || e.key === 'R' || e.key === 't' || e.key === 'T')) {
        if (e.repeat) return;
        e.preventDefault();
        if (modeRef.current === 'orbit' || modeRef.current === 'top' || modeRef.current === 'iso') {
          toggleOrbitMouseMode(e.key.toLowerCase() === 'r' ? 'rotate' : 'translate');
        }
        return;
      }

      if (e.key === '1' || e.code === 'Digit1' || e.code === 'Numpad1') {
        const curX = cameraState.characterX ?? followPos.current.x;
        const curZ = cameraState.characterZ ?? followPos.current.z;
        chooseFollow(curX, curZ, 'fpv');
        appLog('system', '🎥 Mode FPV (1ère personne)');
        return;
      }

      if (e.key === '3' || e.code === 'Digit3' || e.code === 'Numpad3') {
        const curX = cameraState.characterX ?? followPos.current.x;
        const curZ = cameraState.characterZ ?? followPos.current.z;
        chooseFollow(curX, curZ, 'follow');
        appLog('system', '🎥 Mode Follow (3ème personne)');
        return;
      }

      if (!e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'f' || e.key === 'F' || e.key === 'v' || e.key === 'V')) {
        if (e.repeat) return;
        const curX = cameraState.characterX ?? followPos.current.x;
        const curZ = cameraState.characterZ ?? followPos.current.z;
        const requestedMode = e.key.toLowerCase() === 'f' ? 'follow' : 'fpv';
        const targetMode = modeRef.current === requestedMode
          ? requestedMode === 'follow' ? 'fpv' : 'follow'
          : requestedMode;
        if (targetMode === 'fpv') {
          chooseFollow(curX, curZ, 'fpv');
          appLog('system', '🎥 Mode FPV (1ère personne)');
        } else {
          chooseFollow(curX, curZ, 'follow');
          appLog('system', '🎥 Mode Suivi Intelligent (3ème personne)');
        }
        return;
      }

      if (!e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!e.repeat) chooseRandomCharacter();
        return;
      }

      if (!e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        if (!e.repeat) chooseNextHumanCharacter();
        return;
      }

      if (e.key === 'y' || e.key === 'Y') {
        if (e.repeat) return;
        e.preventDefault();
        enterTop(true);
        appLog('system', '🎥 Mode 2D Top (Suivi Perso)');
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 't' || e.key === 'T')) {
        if (e.repeat) return;
        e.preventDefault();
        const store = useSceneStore.getState();
        store.setCameraTarget('studio');
        store.setCameraMovement('fix');
        dispatchView('west', undefined, false, 90);
        appLog('system', '🎥 Vue du dessus');
        return;
      }

      const k = e.key;
      const isArrow = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k);
      if (isArrow && modeRef.current === 'orbit') {
        const store = useSceneStore.getState();
        if (store.arrowControl === 'camera' || e.shiftKey || e.ctrlKey || e.altKey) {
          if (store.activeCameraPos) store.setActiveCameraPos(null);
          if (store.cameraMovement === 'orbit') store.setCameraMovement('fix');
        }
      }

      // Zoom (PageUp/PageDown)
      if ((modeRef.current === 'orbit' || modeRef.current === 'top' || modeRef.current === 'iso') && (k === 'PageUp' || k === 'PageDown')) {
        keys.current.add(k);
        e.preventDefault();
        invalidate();
        return;
      }

      // Orbit and Top mode arrow keys (Google Earth style)
      if ((modeRef.current === 'orbit' || modeRef.current === 'top' || modeRef.current === 'iso') && isArrow) {
        if (!e.shiftKey && !e.ctrlKey && !e.altKey) {
          keys.current.add(k);                      // plain → selected control
        } else if (e.shiftKey && e.ctrlKey) {
          keys.current.add('ShiftCtrl' + k);         // Shift+Ctrl → pan
        } else if (e.shiftKey) {
          keys.current.add('Shift' + k);             // Shift  → orbit
        } else if (e.ctrlKey) {
          keys.current.add('Ctrl' + k);              // Ctrl   → rotate camera
        } else if (e.altKey) {
          keys.current.add('Alt' + k);               // Alt    → pan
        }
        publishArrowKeys();
        e.preventDefault();
        invalidate();
        return;
      }

      // Follow-only keys
      if (modeRef.current !== 'follow' && modeRef.current !== 'fpv') return;
      if (isArrow) {
        if (e.ctrlKey) {
          keys.current.add('Ctrl' + k);
        } else if (e.altKey) {
          keys.current.add('Alt' + k);
        } else {
          keys.current.add(k);
        }
        e.preventDefault();
      }
      publishArrowKeys();
      if (keys.current.size > 0) invalidate();
    };

    const onDirectionInput = (event: Event) => {
      const { key, pressed } = (event as CustomEvent<{ key: string; pressed: boolean }>).detail;
      if (pressed && (planeModeRef.current || cameraState.isXR || cameraState.isIntroRunning || cameraState.isInventoryOpen)) return;
      if (key.startsWith('character:')) {
        const subject = cameraState.subjectTarget ?? useSceneStore.getState().activeSimId;
        if (cameraState.subjectViews[subject] && (!isSimsCameraSubject(subject) || key.startsWith('character:Arrow'))) {
          setSubjectInput(subject, key, pressed);
        }
      }
      if (pressed) {
        keys.current.add(key);
        if (key.startsWith('camera:')) {
          const store = useSceneStore.getState();
          if (store.activeCameraPos) store.setActiveCameraPos(null);
          if (store.cameraMovement === 'orbit') store.setCameraMovement('fix');
        }
      } else keys.current.delete(key);
      publishArrowKeys();
      invalidate();
    };

    const onUp = (e: KeyboardEvent) => {
      const k = e.key;
      const direction = k.startsWith('Arrow') ? k : k === ' ' ? 'Elevate' : k.toLowerCase() === 'c' ? 'Descend' : undefined;
      if (direction) for (const control of ['character', 'camera']) onDirectionInput(new CustomEvent('camera-direction-input', { detail: { key: `${control}:${direction}`, pressed: false } }));
      keys.current.delete(k);
      keys.current.delete('Shift' + k);
      keys.current.delete('Ctrl' + k);
      keys.current.delete('Alt' + k);
      keys.current.delete('ShiftCtrl' + k);
      // Modifier released → clear all keys that used it
      if (k === 'Shift')   for (const key of [...keys.current]) { if (key.startsWith('Shift')) keys.current.delete(key); }
      if (k === 'Control') for (const key of [...keys.current]) { if (key.startsWith('Ctrl')) keys.current.delete(key); }
      if (k === 'Alt')     for (const key of [...keys.current]) { if (key.startsWith('Alt')) keys.current.delete(key); }
      publishArrowKeys();
    };

    // Minimap / panel click → enter follow in that room
    const onPov = (e: Event) => {
      if (cameraState.isXR) return;
      const { x, z } = (e as CustomEvent).detail as { x: number; z: number };
      chooseFollow(x, z);
    };

    // Panel camera preset → move orbit camera
    const onView = (e: Event) => {
      if (cameraState.isXR) return;
      const { pos, target, projection, zoom, up, preserveFollow } = (e as CustomEvent).detail as {
        pos: [number, number, number];
        target: [number, number, number];
        projection?: 'persp' | 'ortho';
        zoom?: number;
        up?: [number, number, number];
        preserveFollow?: boolean;
      };
      const keepFollow = preserveFollow && modeRef.current === 'follow';
      if (!keepFollow && (modeRef.current === 'follow' || modeRef.current === 'fpv')) exitFollow();
      if (modeRef.current === 'top') {
        topFollowRef.current = false;
        if (ctrlRef.current) {
          ctrlRef.current.enableRotate = true;
          ctrlRef.current.enablePan = true;
          ctrlRef.current.enableZoom = true;
        }
      }
      if (modeRef.current === 'iso' && exitOrtho) exitOrtho();
      const targetProj = projection ?? 'persp';
      const store = useSceneStore.getState();
      if (store.layers.inventoryGrid || store.layers.wigGrid) store.setCameraTarget('inventoryObjectGrid');
      if (keepFollow) {
        setFollowCameraView(pos, target);
        toggleOrbitType?.(targetProj);
        if (ctrlRef.current) {
          ctrlRef.current.enableRotate = false;
          ctrlRef.current.enablePan = false;
          ctrlRef.current.enableZoom = false;
        }
      } else {
        changeMode('orbit');
        toggleOrbitType?.(targetProj, { pos, target, zoom, up });
        savedPerspPos.current.set(...pos);
        savedPerspTarget.current.set(...target);
      }
      invalidate();
    };

    // Grille de personnages preset → bascule vue orthographique
    const onOrthoView = (e: Event) => {
      if (cameraState.isXR) return;
      const detail = (e as CustomEvent).detail;
      if (!detail) return;
      if (enterOrtho) {
        enterOrtho(detail);
      }
    };

    const onCameraMode = (e: Event) => {
      if (planeModeRef.current || cameraState.isIntroRunning || cameraState.isXR) return;
      const requestedMode = (e as CustomEvent<'toggle-follow' | 'fpv' | 'orbit' | 'reset-orbit' | 'toggle-inventory-grid'>).detail;
      const curX = cameraState.characterX ?? followPos.current.x;
      const curZ = cameraState.characterZ ?? followPos.current.z;
      if (requestedMode === 'fpv') {
        chooseFollow(curX, curZ, 'fpv');
      } else if (requestedMode === 'toggle-follow') {
        if (modeRef.current === 'follow') exitFollow();
        else chooseFollow(curX, curZ, 'follow');
      } else if (requestedMode === 'orbit') {
        if (modeRef.current === 'orbit') {
          toggleOrbitMouseMode();
        } else {
          goToDefaultOrbit();
        }
      } else if (requestedMode === 'reset-orbit') {
        goToDefaultOrbit();
      } else if (requestedMode === 'toggle-inventory-grid') {
        const store = useSceneStore.getState();
        if (store.layers.inventoryGrid || store.layers.wigGrid) {
          store.setActiveCameraPos(null);
          exitGridAndRestore();
        } else {
          savedGridPrevConfig.current = captureGridView();
          if (modeRef.current === 'follow' || modeRef.current === 'fpv') exitFollow();
          changeMode('orbit');
          store.setActiveCameraPos('front');
          store.setCameraProjection('ortho');
          store.setOrbitMouseMode('translate');
        }
      }
    };

    const onEnterTop = () => {
      if (!cameraState.isXR) enterTop(false);
    };

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', releaseControls);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('camera-controls-release', releaseControls);
    document.addEventListener('vr-state-change', releaseControls);
    document.addEventListener('immersive-state-change', releaseControls);
    document.addEventListener('camera-direction-input', onDirectionInput);
    document.addEventListener('camera-arrow-control', onArrowControl);
    document.addEventListener('minimap-pov', onPov);
    document.addEventListener('camera-pov', onPov);
    document.addEventListener('camera-view', onView);
    document.addEventListener('camera-mode', onCameraMode);
    document.addEventListener('camera-ortho-view', onOrthoView);
    document.addEventListener('camera-enter-top', onEnterTop);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', releaseControls);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('camera-controls-release', releaseControls);
      document.removeEventListener('vr-state-change', releaseControls);
      document.removeEventListener('immersive-state-change', releaseControls);
      document.removeEventListener('camera-direction-input', onDirectionInput);
      document.removeEventListener('camera-arrow-control', onArrowControl);
      unsubscribe();
      document.removeEventListener('minimap-pov', onPov);
      document.removeEventListener('camera-pov', onPov);
      document.removeEventListener('camera-view', onView);
      document.removeEventListener('camera-mode', onCameraMode);
      document.removeEventListener('camera-ortho-view', onOrthoView);
      document.removeEventListener('camera-enter-top', onEnterTop);
    };
  }, [camera, changeMode, ctrlRef, enterOrtho, enterTop, enterFollow, setFollowCameraView, saveFollowCamera, exitOrtho, exitTop, exitFollow, invalidate, keys, modeRef, planeModeRef, savedPerspPos, savedPerspTarget, toggleOrbitType, topFollowRef, followPos]);
}
