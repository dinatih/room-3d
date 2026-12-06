import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { ArrowControl, CameraMode, CameraTarget, CameraMovement, OrbitMouseMode, FollowPosition } from './types';
import { chooseRandomCharacter } from '../store/randomCharacter';
import { useSceneStore } from '../store/useSceneStore';
import { cameraState } from '../cameraState';
import { droneInput, useDroneControlStore } from '../droneControls';
import { appLog } from '@features/ui/AppConsole';
import { CHARACTERS, isCharacterVisibleInMode } from '../characterConfig';
import { frameCharacterGridOrtho, frameCharacterGridCamera, getCharacterGridCameraView } from '../character/characterGridUtils';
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
    animalTarget: typeof cameraState.animalTarget;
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
        mouseMode: store.orbitMouseMode, animalTarget: cameraState.animalTarget,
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
      const pilot = cameraState.animalTarget === 'drone' && mode === 'fpv';
      if (pilot) {
        const view = cameraState.animalViews.drone;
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
      if (state.arrowControl !== previous.arrowControl || state.cameraMode !== previous.cameraMode || state.cameraTarget !== previous.cameraTarget || state.activeCharacterId !== previous.activeCharacterId) releaseControls();
    });
    const onArrowControl = (event: Event) => {
      if (planeModeRef.current || cameraState.isIntroRunning) return;
      releaseControls();
      const { target, control } = (event as CustomEvent<{ target: 'studio' | 'character'; control: ArrowControl }>).detail;
      if (target === 'studio') {
        goToDefaultOrbit();
      } else {
        const wasAnimal = Boolean(cameraState.animalTarget);
        cameraState.animalTarget = null;
        if (modeRef.current === 'top') exitTop();
        if (modeRef.current === 'iso') exitOrtho?.();
        if (modeRef.current !== 'follow' || wasAnimal) {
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
        cameraState.animalTarget = prev.animalTarget;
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

    const toggleNpcGrid = () => {
      const store = useSceneStore.getState();
      const wasActive = store.layers.characterGrid;
      if (!wasActive) {
        // Enregistre la configuration caméra avant d'entrer dans la grille
        if (!store.layers.inventoryGrid && !store.layers.wigGrid) savedGridPrevConfig.current = captureGridView();
        store.toggleLayer('characterGrid');
        if (modeRef.current === 'follow' || modeRef.current === 'fpv') exitFollow();
        store.setCameraTarget('charactersGrid');
        changeMode('orbit');
        store.setActiveCameraPos('front');
        store.setCameraProjection('persp');
        store.setOrbitMouseMode('rotate');
      } else {
        store.toggleLayer('characterGrid');
        store.setActiveCameraPos(null);
        exitGridAndRestore();
      }
    };

    const goToDefaultOrbit = () => {
      const current = useSceneStore.getState();
      current.setArrowControl('camera');
      if (!current.layers.characterGrid) current.setCameraTarget('studio');
      current.setCameraMovement('fix');
      if (modeRef.current === 'follow' || modeRef.current === 'fpv') exitFollow();
      else if (modeRef.current === 'top') exitTop();
      else if (modeRef.current === 'iso' && exitOrtho) exitOrtho();
      const store = useSceneStore.getState();
      if (store.layers.characterGrid) {
        store.setActiveCameraPos('front');
        store.setCameraProjection('persp');
        store.setOrbitMouseMode('rotate');
        const view = getCharacterGridCameraView();
        toggleOrbitType?.('persp', { pos: view.pos, target: view.target });
      } else {
        store.setActiveCameraPos('north-west');
        toggleOrbitType?.('persp', { pos: PERSP_POS, target: PERSP_TARGET });
      }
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
      if (planeModeRef.current || cameraState.isIntroRunning || cameraState.isInventoryOpen) return;
      if (useDroneControlStore.getState().piloting && e.key !== 'Escape') return;

      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }

      const direction = e.key.startsWith('Arrow') ? e.key : e.key === ' ' ? 'Elevate' : e.key.toLowerCase() === 'c' ? 'Descend' : undefined;
      if (direction && !e.ctrlKey && !e.metaKey && (modeRef.current === 'follow' || modeRef.current === 'fpv')) {
        e.preventDefault();
        onDirectionInput(new CustomEvent('camera-direction-input', { detail: { key: `${e.altKey ? 'camera' : useSceneStore.getState().arrowControl}:${direction}`, pressed: true } }));
        return;
      }

      // Raccourci G / g : basculer la grille de personnages (NPC)
      if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'g' || e.key === 'G')) {
        e.preventDefault();
        toggleNpcGrid();
        return;
      }

      // Raccourci ? : basculer le contrôle clavier (personnage vs caméra)
      if (!e.altKey && !e.ctrlKey && !e.metaKey && e.key === '?') {
        e.preventDefault();
        if (e.repeat) return;
        if (isSimsCameraSubject(cameraState.animalTarget)) return;
        const store = useSceneStore.getState();
        store.setArrowControl(store.arrowControl === 'character' ? 'camera' : 'character');
        return;
      }

      // Debug gabarits et trajets : activer ou désactiver les deux ensemble.
      if (!e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        if (e.repeat) return;
        const store = useSceneStore.getState();
        const enabled = !(store.layers.debugNpcCollisions && store.layers.debugFurnitureCollisions);
        if (store.layers.debugNpcCollisions !== enabled) store.toggleLayer('debugNpcCollisions');
        if (store.layers.debugFurnitureCollisions !== enabled) store.toggleLayer('debugFurnitureCollisions');
        invalidate();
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
          if (useSceneStore.getState().layers.characterGrid && view === 'front') {
            frameCharacterGridCamera(undefined, useSceneStore.getState().cameraProjection);
            return;
          }
          const target = useSceneStore.getState().layers.characterGrid
            ? getCharacterGridCameraView().target
            : undefined;
          dispatchView(view, target, modeRef.current === 'follow');
          return;
        }
      }

      // Raccourcis grille de personnages (vues orthographiques)
      const characterGridActive = useSceneStore.getState().layers.characterGrid;
      if (characterGridActive) {
        const isNum1 = e.code === 'Numpad1' && !e.ctrlKey;
        const isNum2 = (e.code === 'Numpad1' && e.ctrlKey) || (e.code === 'Numpad2');
        const isNum3 = e.code === 'Numpad3' && e.ctrlKey;
        const isNum4 = (e.code === 'Numpad3' && !e.ctrlKey) || (e.code === 'Numpad4');
        const isNum7 = e.code === 'Numpad7' && !e.ctrlKey;
        const isNum9 = (e.code === 'Numpad7' && e.ctrlKey) || (e.code === 'Numpad9') || (e.code === 'Numpad8');
        const isNum5 = e.code === 'Numpad5';

        if (isNum1) {
          e.preventDefault();
          frameCharacterGridOrtho('front');
          return;
        }
        if (isNum2) {
          e.preventDefault();
          frameCharacterGridOrtho('back');
          return;
        }
        if (isNum3) {
          e.preventDefault();
          frameCharacterGridOrtho('left');
          return;
        }
        if (isNum4) {
          e.preventDefault();
          frameCharacterGridOrtho('right');
          return;
        }
        if (isNum7) {
          e.preventDefault();
          frameCharacterGridOrtho('top');
          return;
        }
        if (isNum9) {
          e.preventDefault();
          frameCharacterGridOrtho('bottom');
          return;
        }
        if (isNum5) {
          e.preventDefault();
          if (modeRef.current === 'iso' && exitOrtho) {
            exitOrtho();
            frameCharacterGridCamera();
          } else {
            frameCharacterGridOrtho('front');
          }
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

      if (e.key === 'l' || e.key === 'L') {
        const store = useSceneStore.getState();
        const laraCount = store.layers.laraCount;
        const visibleChars = CHARACTERS.filter(c => isCharacterVisibleInMode(c.id, laraCount, store.activeCharacterId, store.layers.extraCharacters ?? false, store.activeExtraIds, store.activeMainIds));
        const currentIndex = visibleChars.findIndex(c => c.id === store.activeCharacterId);
        const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % visibleChars.length;
        store.setActiveCharacterId(visibleChars[nextIndex].id);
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
      if (isSimsCameraSubject(cameraState.animalTarget) && (modeRef.current === 'fpv' || key.startsWith('character:'))) return;
      if (cameraState.animalTarget && key.startsWith('character:') && !planeModeRef.current && !cameraState.isIntroRunning) {
        setSubjectInput(cameraState.animalTarget, key, pressed);
      }
      if (pressed) {
        if (planeModeRef.current || cameraState.isIntroRunning) return;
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
      const { x, z } = (e as CustomEvent).detail as { x: number; z: number };
      chooseFollow(x, z);
    };

    // Panel camera preset → move orbit camera
    const onView = (e: Event) => {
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
      else if (store.layers.characterGrid) store.setCameraTarget('charactersGrid');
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
      const detail = (e as CustomEvent).detail;
      if (!detail) return;
      if (enterOrtho) {
        enterOrtho(detail);
      }
    };

    const onCameraMode = (e: Event) => {
      if (planeModeRef.current || cameraState.isIntroRunning) return;
      const requestedMode = (e as CustomEvent<'toggle-follow' | 'fpv' | 'orbit' | 'reset-orbit' | 'toggle-npc-grid' | 'toggle-inventory-grid'>).detail;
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
      } else if (requestedMode === 'toggle-npc-grid') {
        toggleNpcGrid();
      } else if (requestedMode === 'toggle-inventory-grid') {
        const store = useSceneStore.getState();
        if (store.layers.inventoryGrid || store.layers.wigGrid) {
          store.setActiveCameraPos(null);
          exitGridAndRestore();
        } else {
          if (!store.layers.characterGrid) savedGridPrevConfig.current = captureGridView();
          if (modeRef.current === 'follow' || modeRef.current === 'fpv') exitFollow();
          changeMode('orbit');
          store.setActiveCameraPos('front');
          store.setCameraProjection('ortho');
          store.setOrbitMouseMode('translate');
        }
      }
    };

    const onEnterTop = () => {
      enterTop(false);
    };

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', releaseControls);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('camera-controls-release', releaseControls);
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
