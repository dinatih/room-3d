/**
 * CameraController.tsx
 *
 * Modes :
 *   orbit  — OrbitControls standard (défaut)
 *   follow — troisième personne intelligente avec lissage et suivi de cible
 *   fpv    — première personne vue subjective (niveau des yeux)
 *   top    — vue orthographique du dessus (centrée pièce ou suivi character)
 *
 * Raccourcis clavier :
 *   O          — basculer rotation / translation
 *   Alt+O / [  — vue orbit perspective par défaut
 *   M          — basculer follow / fpv
 *   1 / 3      — vue FPV (1) / vue 3ème personne (3)
 *   Alt+T / Alt+Y — vue 2D top pièce (Alt+T) / vue 2D top suivi perso (Alt+Y)
 *   K / L      — cycler les personnages humains (précédent / suivant)
 *   Y          — afficher / masquer les squelettes / bones
 *   E          — basculer les personnages extra (5 aléatoires)
 *   Échap      — quitter follow mode / top-down
 *   Flèches    — déplacement follow / pan et rotation orbit
 */
import { useEffect, useRef, useState, useCallback, useLayoutEffect } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import { OrthographicCamera } from '@react-three/drei';
import { OrbitControls } from './camera/OrbitControls';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';

import { getRaytracingPreset, parseUrlMouseMode } from './camera/cameraUrlParams';
import { subjectFollowDistance, RAYTRACING_DEBUG_POS } from './camera/cameraConstants';
import { cameraState } from './cameraState';
import { isSimsCameraSubject, resolveCameraSubject } from './camera/cameraSubjects';
import { readSubjectInput } from './camera/subjectControls';
import { useSceneStore } from './store/useSceneStore';
import { useDemoStore } from './demo/demoStore';
import { CHARACTERS } from './characterConfig';
import { appLog } from '@/appLog';
import {
  type CameraMode,
  CX,
  CZ,
  EYE_RATIO,
  PERSP_POS,
  PERSP_TARGET,
  TOP_POS,
  TOP_TARGET,
  activeFollowH,
  DEFAULT_ORBIT_DISTANCE,
  DEFAULT_ORBIT_PITCH,
  DEFAULT_FOLLOW_YAW_OFFSET,
  ORBIT_CAMERA_LERP,
  updateUrlCameraMode,
  updateUrlCameraTarget,
  updateUrlArrowControl,
  parseUrlCameraSubject,
  useCameraPointerEvents,
  useCameraShortcuts,
  useCameraFrameUpdate,
  CameraIntroController,
  easeInOutCubic,
  SKY_START_POS,
  SKY_START_TARGET,
  createSmartFollowState,
  solveSmartFollowCamera,
} from './camera';
import type { CameraTarget } from './camera/types';
import { resolveCameraView, CAMERA_VIEW_HEIGHT, type CameraViewPreset } from './camera/cameraViews';
import { getOrbitMouseButtons, getOrbitTouches } from './camera/orbitMouseButtons';
import { getInventoryGridCameraTarget } from './inventoryGridCamera';
import { DEFAULT_FPV_STABILIZATION, SimsFpvDamper } from './sims4/fpvDamping';

const FPV_DEFAULT_FOV = 80;
const FPV_DEFAULT_PITCH = -0.15;
const MODE_TRANSITION_DURATION_SEC = 0.85;

interface ModeTransition {
  startPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  startUp: THREE.Vector3;
  startFov: number;
  startZoom?: number;
  startTime: number;
  durationSec: number;
  toMode: 'fpv' | 'follow' | 'orbit';
  destPos?: THREE.Vector3;
  destTarget?: THREE.Vector3;
  destUp?: THREE.Vector3;
  destFov?: number;
}

const _tmpEyeTargetVec = new THREE.Vector3();
const _tmpEyeLookVec = new THREE.Vector3();
const _tmpEyeUpVec = new THREE.Vector3();
const _tmpEyeRightVec = new THREE.Vector3();
const _tmpAnimalCamera = new THREE.Vector3();
const _tmpAnimalTarget = new THREE.Vector3();
const _tmpStudioTarget = new THREE.Vector3(...PERSP_TARGET);

function stepAngle(current: number, target: number, rate = 0.08): { value: number; done: boolean } {
  let diff = target - current;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  if (Math.abs(diff) < 0.002) return { value: target, done: true };
  return { value: current + diff * rate, done: false };
}

function readSmartFollowLayers() {
  const layers = useSceneStore.getState().layers;
  return {
    enabled: layers.smartFollowCamera ?? true,
    layers: {
      wallStructure: Boolean(layers.wallStructure),
      pillarsOnly: Boolean(layers.pillarsOnly),
      doors: Boolean(layers.doors),
      cutWalls: Boolean(layers.cutWalls),
      structure: Boolean(layers.structure),
      furniture: Boolean(layers.furniture),
      equipment: Boolean(layers.equipment),
    },
  };
}

export function CameraController({ planeMode = false }: { planeMode?: boolean } = {}) {
  const { camera, size, invalidate, gl, set } = useThree();

  // Enregistrement d'invalidate pour usage externe (Studio.tsx, etc.)
  useEffect(() => {
    cameraState.invalidate = invalidate;
    return () => {
      cameraState.invalidate = null;
    };
  }, [invalidate]);

  const [mode, setMode] = useState<CameraMode>(() => {
    const storedMode = useSceneStore.getState().cameraMode;
    return storedMode === 'plane' ? 'orbit' : storedMode;
  });
  const initialMode = useRef(mode).current;
  const modeRef = useRef<CameraMode>(initialMode);
  const initialTarget = useSceneStore.getState().cameraTarget;
  const initialSubject = parseUrlCameraSubject() ?? resolveCameraSubject(initialTarget) ?? null;
  const pendingInitialSubject = useRef(initialSubject && initialSubject !== 'character' ? initialSubject : null);

  const isDemoRunning = useDemoStore(state => state.demoMode !== null);
  const cameraProjection = useSceneStore(state => state.cameraProjection);
  const orbitMouseMode = useSceneStore(state => state.orbitMouseMode);
  const cameraTarget = useSceneStore(state => state.cameraTarget);
  const cameraMovement = useSceneStore(state => state.cameraMovement);
  const lastDynamicTargetPos = useRef<[number, number, number] | null>(null);
  // Type d'orbite libre : perspective standard 3D ou isométrique orthographique 3D
  const orbitTypeRef = useRef<'persp' | 'ortho'>(useSceneStore.getState().cameraProjection);
  const projectionBeforeFpv = useRef<'persp' | 'ortho' | null>(null);
  const defaultPerspCamRef = useRef<THREE.PerspectiveCamera>(camera as THREE.PerspectiveCamera);
  const orthoCamRef = useRef<THREE.OrthographicCamera>(null!);

  const planeModeRef = useRef(planeMode);
  useEffect(() => {
    planeModeRef.current = planeMode;
  }, [planeMode]);

  const activeCharacterId = useSceneStore(state => state.activeCharacterId);
  const prevCharacterId = useRef<string | null>(null);

  // OrbitControls ref
  const ctrlRef = useRef<OrbitControlsImpl>(null!);

  // Follow state
  const initialCharacter = CHARACTERS.find(c => c.id === useSceneStore.getState().activeCharacterId) || CHARACTERS[0];
  const followPos = useRef({ x: CX, y: initialCharacter.height * EYE_RATIO, z: CZ });
  const followYaw = useRef(initialCharacter.rot);
  const followPitch = useRef(initialMode === 'fpv' ? FPV_DEFAULT_PITCH : 0);
  const orbitYaw = useRef(initialCharacter.rot);
  const orbitYawOffset = useRef(0); // Différentiel d'angle relatif au personnage
  const orbitPitch = useRef(DEFAULT_ORBIT_PITCH);
  const orbitDistance = useRef(DEFAULT_ORBIT_DISTANCE);
  const smartFollowRef = useRef(createSmartFollowState(DEFAULT_ORBIT_PITCH, DEFAULT_ORBIT_DISTANCE));
  const lastSmartTimeRef = useRef(0);
  const keys = useRef(new Set<string>());
  const dragging = useRef(false);
  const bobOffset = useRef({ y: 0, side: 0 });
  const bobPhase = useRef(0);
  const lastCharacterPos = useRef({ x: CX, z: CZ });
  const smoothedEyePos = useRef(new THREE.Vector3());
  const smoothedLookTarget = useRef(new THREE.Vector3());
  const smoothedUp = useRef(new THREE.Vector3(0, 1, 0));
  const hasInitialStabilizedPos = useRef(false);
  const [simsFpvDamper] = useState(() => new SimsFpvDamper());
  const subjectFollowPos = useRef(new THREE.Vector3());
  const subjectFollowTarget = useRef(new THREE.Vector3());
  const subjectFollowYaw = useRef(0);
  const hasSubjectFollowPose = useRef(false);
  const wasPlayerControlled = useRef(false);
  const followAutoYawTarget = useRef<number | null>(null);
  const modeTransitionRef = useRef<ModeTransition | null>(null);
  const tmpTransitionTargetPos = useRef(new THREE.Vector3());
  const tmpTransitionTargetLook = useRef(new THREE.Vector3());
  const tmpTransitionTargetUp = useRef(new THREE.Vector3());

  // Sauvegarde d'état perspective pour retour depuis top-down
  const savedPerspPos = useRef(new THREE.Vector3(...PERSP_POS));
  const savedPerspTarget = useRef(new THREE.Vector3(...PERSP_TARGET));
  const currentTarget = useRef(new THREE.Vector3(...PERSP_TARGET));
  const savedFov = useRef(50);
  const minimapThrottle = useRef(0);
  const topFollowRef = useRef(false);
  const savedMirrorsRef = useRef(false);

  // Maintient le target d'OrbitControls synchronisé avec currentTarget lors du changement de caméra
  useLayoutEffect(() => {
    if (!cameraState.isXR && ctrlRef.current && modeRef.current === 'orbit') {
      ctrlRef.current.target.copy(currentTarget.current);
      ctrlRef.current.update();
    }
  }, [camera]);

  // Synchronisation dynamique du mode d'interaction (rotation / translation) pour souris et tactile
  useEffect(() => {
    if (!ctrlRef.current) return;
    ctrlRef.current.mouseButtons = getOrbitMouseButtons(orbitMouseMode);
    ctrlRef.current.touches = getOrbitTouches(orbitMouseMode);
  }, [mode, orbitMouseMode]);

  const resolveTargetPosition = useCallback((targetKey: CameraTarget): [number, number, number] => {
    const subjectView = cameraState.subjectViews[targetKey];
    if (subjectView) return [subjectView.eyes.x, subjectView.eyes.y, subjectView.eyes.z];
    switch (targetKey) {
      case 'studio':
        return PERSP_TARGET;
      case 'inventoryObjectGrid':
        return getInventoryGridCameraTarget() ?? PERSP_TARGET;
      case 'character': {
        const charH = cameraState.characterHeight ?? 170;
        return [
          cameraState.characterX ?? followPos.current.x,
          charH * 0.5,
          cameraState.characterZ ?? followPos.current.z,
        ];
      }
      case 'dog': {
        const view = cameraState.subjectViews['shiba'];
        return view ? [view.eyes.x, view.eyes.y, view.eyes.z] : [180, 25, -120];
      }
      case 'plane':
        return [cameraState.planeX ?? 150, 75, cameraState.planeZ ?? 80];
      default:
        return PERSP_TARGET;
    }
  }, [followPos]);

  const prevCameraTargetRef = useRef<CameraTarget>(initialTarget);

  const captureCurrentCameraPose = useCallback(() => {
    const activeCam = ctrlRef.current?.object || camera;
    return {
      pos: activeCam.position.clone(),
      target: ctrlRef.current ? ctrlRef.current.target.clone() : new THREE.Vector3(),
      up: activeCam.up.clone().normalize(),
      fov: activeCam instanceof THREE.PerspectiveCamera ? activeCam.fov : savedFov.current,
      zoom: activeCam instanceof THREE.OrthographicCamera ? activeCam.zoom : undefined,
    };
  }, [camera]);

  const startOrbitTargetTransition = useCallback((nextTarget: [number, number, number]) => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    const fromPose = captureCurrentCameraPose();
    const prevTr = modeTransitionRef.current;
    const offset = (prevTr?.toMode === 'orbit' && prevTr.destPos && prevTr.destTarget)
      ? prevTr.destPos.clone().sub(prevTr.destTarget)
      : fromPose.pos.clone().sub(fromPose.target);
    const destTarget = new THREE.Vector3(...nextTarget);
    const destPos = destTarget.clone().add(offset);
    modeTransitionRef.current = {
      startPos: fromPose.pos,
      startTarget: fromPose.target,
      startUp: fromPose.up,
      startFov: fromPose.fov,
      startZoom: fromPose.zoom,
      startTime: performance.now(),
      durationSec: MODE_TRANSITION_DURATION_SEC,
      toMode: 'orbit',
      destPos,
      destTarget,
      destUp: fromPose.up.clone(),
      destFov: fromPose.fov,
    };
    invalidate();
  }, [captureCurrentCameraPose, invalidate]);

  // Synchronisation du changement de personnage actif
  useEffect(() => {
    if (activeCharacterId !== prevCharacterId.current) {
      const config = CHARACTERS.find(c => c.id === activeCharacterId);
      if (config) {
        const isSwitch = prevCharacterId.current !== null;
        const canTransition =
          isSwitch &&
          cameraState.isSceneLaunched &&
          !cameraState.isIntroRunning &&
          !cameraState.isXR &&
          !planeModeRef.current;

        if (canTransition && !cameraState.subjectTarget && (modeRef.current === 'follow' || modeRef.current === 'fpv')) {
          const fromPose = captureCurrentCameraPose();
          modeTransitionRef.current = {
            startPos: fromPose.pos,
            startTarget: fromPose.target,
            startUp: fromPose.up,
            startFov: fromPose.fov,
            startZoom: fromPose.zoom,
            startTime: performance.now(),
            durationSec: MODE_TRANSITION_DURATION_SEC,
            toMode: modeRef.current,
            destFov: modeRef.current === 'fpv' ? FPV_DEFAULT_FOV : savedFov.current,
          };
        }

        const savedPos = cameraState.positions[activeCharacterId];
        if (savedPos) {
          cameraState.characterX = savedPos.x;
          cameraState.characterZ = savedPos.z;
          cameraState.characterYaw = savedPos.yaw;
          followPos.current.x = savedPos.x;
          followPos.current.z = savedPos.z;
          followYaw.current = savedPos.yaw;
          orbitYaw.current = savedPos.yaw;
          lastCharacterPos.current.x = savedPos.x;
          lastCharacterPos.current.z = savedPos.z;
        }
        cameraState.characterHeight = config.height;
        followPos.current.y = activeFollowH();
        hasInitialStabilizedPos.current = false;
        smartFollowRef.current.initialized = false;
        smartFollowRef.current.isAdjusted = false;
        smartFollowRef.current.clearHoldTime = 0;

        // Si cameraTarget === 'character', recadrer sur le nouveau personnage
        if (useSceneStore.getState().cameraTarget === 'character' && modeRef.current === 'orbit' && ctrlRef.current) {
          const charTarget = resolveTargetPosition('character');
          if (canTransition) {
            startOrbitTargetTransition(charTarget);
          } else {
            ctrlRef.current.target.set(...charTarget);
            currentTarget.current.set(...charTarget);
            ctrlRef.current.update();
          }
        }

        invalidate();
      }
    }
    prevCharacterId.current = activeCharacterId;
  }, [activeCharacterId, resolveTargetPosition, captureCurrentCameraPose, startOrbitTargetTransition, invalidate]);

  // Synchronisation lors du changement de cameraTarget dans le store
  useEffect(() => {
    const prevTarget = prevCameraTargetRef.current;
    prevCameraTargetRef.current = cameraTarget;
    if (modeRef.current === 'orbit' && ctrlRef.current) {
      if (modeTransitionRef.current?.toMode === 'orbit' && modeTransitionRef.current.destPos && modeTransitionRef.current.destTarget) {
        return;
      }
      const targetPos = resolveTargetPosition(cameraTarget);
      const shouldTransition =
        prevTarget !== cameraTarget &&
        cameraState.isSceneLaunched &&
        !cameraState.isIntroRunning &&
        !cameraState.isXR &&
        !planeModeRef.current &&
        cameraTarget !== 'inventoryObjectGrid' &&
        prevTarget !== 'inventoryObjectGrid';
      if (shouldTransition) {
        startOrbitTargetTransition(targetPos);
      } else {
        ctrlRef.current.target.set(...targetPos);
        currentTarget.current.set(...targetPos);
        ctrlRef.current.update();
        invalidate();
      }
    }
  }, [cameraTarget, resolveTargetPosition, startOrbitTargetTransition, invalidate]);

  const changeMode = useCallback((m: CameraMode) => {
    const prev = modeRef.current;
    if (prev !== m) {
      keys.current.clear();
      if (m !== 'fpv' && m !== 'follow') useSceneStore.getState().setArrowControl('camera');
    }
    if (m === 'iso' || (m === 'orbit' && prev !== 'orbit')) {
      const store = useSceneStore.getState();
      store.setOrbitMouseMode(m === 'iso' || store.cameraProjection === 'ortho' ? (parseUrlMouseMode() ?? 'translate') : 'rotate');
    }
    modeRef.current = m;
    cameraState.mode = m;
    if (m !== 'fpv' && m !== 'follow') cameraState.subjectTarget = null;
    setMode(m);

    if (m === 'orbit' && ctrlRef.current) {
      const targetPos = resolveTargetPosition(useSceneStore.getState().cameraTarget);
      ctrlRef.current.target.set(...targetPos);
      currentTarget.current.set(...targetPos);
      ctrlRef.current.update();
    }

    // Vues Top (ortho) : Désactiver le calque Miroir dans les 2 Vues Top (pièce et suivi perso)
    const isMirrors = useSceneStore.getState().layers.mirrors;
    if (m === 'top' && prev !== 'top') {
      if (isMirrors) {
        savedMirrorsRef.current = true;
        useSceneStore.getState().toggleLayer('mirrors');
      }
    } else if (m !== 'top' && prev === 'top') {
      if (savedMirrorsRef.current && !useSceneStore.getState().layers.mirrors) {
        useSceneStore.getState().toggleLayer('mirrors');
      }
      savedMirrorsRef.current = false;
    }
  }, []);

  const resolveSmartFollow = useCallback((
    head: { x: number; y: number; z: number },
    hips: { x: number; y: number; z: number },
    focus: { x: number; y: number; z: number },
    yaw: number,
    desiredPitch: number,
    desiredDistance: number,
    isSnap: boolean,
  ): { pitch: number; distance: number; enabled: boolean } => {
    const smartCfg = readSmartFollowLayers();
    if (!smartCfg.enabled) {
      smartFollowRef.current.initialized = false;
      smartFollowRef.current.isAdjusted = false;
      smartFollowRef.current.clearHoldTime = 0;
      lastSmartTimeRef.current = 0;
      return { pitch: desiredPitch, distance: desiredDistance, enabled: false };
    }

    const now = performance.now();
    const dtSec = lastSmartTimeRef.current > 0
      ? Math.min(0.1, Math.max(0, (now - lastSmartTimeRef.current) / 1000))
      : 0.016;
    lastSmartTimeRef.current = now;

    const solved = solveSmartFollowCamera(
      head,
      hips,
      focus,
      yaw,
      desiredPitch,
      desiredDistance,
      smartFollowRef.current,
      dtSec,
      isSnap,
      smartCfg.layers,
    );
    return { pitch: solved.pitch, distance: solved.distance, enabled: true };
  }, []);

  const applyFollowTransition = useCallback((activeCam: THREE.Camera, ctrl: OrbitControlsImpl) => {
    const tr = modeTransitionRef.current;
    if (!tr || tr.toMode !== modeRef.current) return false;
    const rawT = (performance.now() - tr.startTime) / (tr.durationSec * 1000);
    const t = Math.max(0, Math.min(1, rawT));
    const e = easeInOutCubic(t);

    tmpTransitionTargetPos.current.copy(activeCam.position);
    tmpTransitionTargetLook.current.copy(ctrl.target);
    tmpTransitionTargetUp.current.copy(activeCam.up);

    activeCam.position.lerpVectors(tr.startPos, tmpTransitionTargetPos.current, e);
    ctrl.target.lerpVectors(tr.startTarget, tmpTransitionTargetLook.current, e);
    activeCam.up.lerpVectors(tr.startUp, tmpTransitionTargetUp.current, e).normalize();

    if (activeCam instanceof THREE.PerspectiveCamera && tr.destFov !== undefined) {
      activeCam.fov = THREE.MathUtils.lerp(tr.startFov, tr.destFov, e);
      activeCam.updateProjectionMatrix();
    } else if (activeCam instanceof THREE.OrthographicCamera && tr.startZoom !== undefined) {
      activeCam.zoom = THREE.MathUtils.lerp(tr.startZoom, activeCam.zoom, e);
      activeCam.updateProjectionMatrix();
    }

    if (t >= 1) {
      modeTransitionRef.current = null;
    }
    return true;
  }, []);

  const isWaitingForSubjectPose = useCallback((checkMode: 'follow' | 'fpv' = modeRef.current === 'fpv' ? 'fpv' : 'follow') => {
    const subject = cameraState.subjectTarget ?? pendingInitialSubject.current;
    if (subject && subject !== 'character') return !cameraState.subjectViews[subject];
    return checkMode === 'fpv'
      ? (!cameraState.activeEyesPos || !cameraState.activeHeadForward)
      : (!cameraState.activeHeadPos && !cameraState.activeHipsPos);
  }, []);

  const applyStudioWaitingPose = useCallback((activeCam: THREE.Camera, ctrl: OrbitControlsImpl | null) => {
    activeCam.position.set(...PERSP_POS);
    activeCam.up.set(0, 1, 0);
    if (ctrl) ctrl.target.set(...PERSP_TARGET);
    if (activeCam instanceof THREE.OrthographicCamera) {
      const dist = activeCam.position.distanceTo(ctrl ? ctrl.target : _tmpStudioTarget);
      activeCam.zoom = Math.max(0.1, Math.min(10, CAMERA_VIEW_HEIGHT / (2 * dist * Math.tan(THREE.MathUtils.degToRad(25)))));
      activeCam.updateProjectionMatrix();
    }
  }, []);

  const updateFollowLook = useCallback((delta = 0) => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;

    const isFPV = modeRef.current === 'fpv';
    const subjectView = cameraState.subjectTarget && cameraState.subjectViews[cameraState.subjectTarget];
    if (subjectView && (isFPV || modeRef.current === 'follow')) {
      const fpvPose = isFPV ? subjectView.fpv : undefined;
      const { eyes, forward, up } = fpvPose ?? subjectView;
      const activeCam = ctrl.object;
      activeCam.up.set(up?.x ?? 0, up?.y ?? 1, up?.z ?? 0);
      if (isFPV) {
        activeCam.position.set(eyes.x, eyes.y, eyes.z);
        const look = _tmpAnimalTarget.set(forward.x, forward.y, forward.z);
        if (fpvPose?.anchor && up) {
          const { fpvStabilization, fpvStabilizationFactor } = useSceneStore.getState().layers;
          simsFpvDamper.update(delta, fpvPose.anchor, eyes, forward, up,
            fpvStabilization === false ? 0 : fpvStabilizationFactor ?? DEFAULT_FPV_STABILIZATION);
          activeCam.position.copy(simsFpvDamper.position);
          activeCam.up.set(0, 1, 0).applyQuaternion(simsFpvDamper.rotation);
          look.set(0, 0, -1).applyQuaternion(simsFpvDamper.rotation);
          // Apply deliberate look input after damping the animation.
          look.applyAxisAngle(activeCam.up, orbitYaw.current);
          _tmpEyeRightVec.crossVectors(look, activeCam.up).normalize();
          look.applyAxisAngle(_tmpEyeRightVec, followPitch.current);
          activeCam.up.crossVectors(_tmpEyeRightVec, look).normalize();
        } else if (!up) {
          look.applyAxisAngle(activeCam.up, orbitYaw.current);
          const heading = Math.hypot(look.x, look.z) > Number.EPSILON ? Math.atan2(look.x, look.z) : (cameraState.positions[cameraState.subjectTarget!]?.yaw ?? 0);
          _tmpEyeRightVec.set(-Math.cos(heading), 0, Math.sin(heading));
          look.applyAxisAngle(_tmpEyeRightVec, followPitch.current);
        }
        ctrl.target.copy(activeCam.position).add(look);
        if (up) {
          applyFollowTransition(activeCam, ctrl);
          activeCam.lookAt(ctrl.target);
          activeCam.updateMatrixWorld();
          return;
        }
      } else {
        const heading = Math.atan2(forward.x, forward.z);
        subjectFollowYaw.current = stepAngle(subjectFollowYaw.current, heading).value;
        const isPlayerControlled = Boolean(readSubjectInput(cameraState.subjectTarget!));
        const isManualCameraOrbit =
          cameraState.isDragging ||
          keys.current.has('ArrowLeft') ||
          keys.current.has('ArrowRight') ||
          keys.current.has('camera:ArrowLeft') ||
          keys.current.has('camera:ArrowRight');
        if (isManualCameraOrbit) {
          followAutoYawTarget.current = null;
        } else if (isPlayerControlled !== wasPlayerControlled.current) {
          followAutoYawTarget.current = isPlayerControlled ? 0 : DEFAULT_FOLLOW_YAW_OFFSET;
        }
        wasPlayerControlled.current = isPlayerControlled;
        if (followAutoYawTarget.current !== null) {
          const next = stepAngle(orbitYaw.current, followAutoYawTarget.current);
          orbitYaw.current = next.value;
          if (next.done) followAutoYawTarget.current = null;
        }
        const yaw = subjectFollowYaw.current + orbitYaw.current;
        const desiredTarget = _tmpAnimalTarget.set(eyes.x, eyes.y, eyes.z);
        const snap = !hasSubjectFollowPose.current || subjectFollowTarget.current.distanceTo(desiredTarget) > 350;

        const rayHead = subjectView.head ?? { x: eyes.x, y: eyes.y + Math.min(20, subjectView.radius * 0.25), z: eyes.z };
        const rayHips = subjectView.hips ?? { x: eyes.x, y: Math.max(15, eyes.y - Math.min(25, subjectView.radius * 0.3)), z: eyes.z };
        const { pitch: effPitch, distance: effDist, enabled: smartEnabled } = resolveSmartFollow(
          rayHead,
          rayHips,
          desiredTarget,
          yaw,
          orbitPitch.current,
          orbitDistance.current,
          snap,
        );

        const cosP = Math.cos(effPitch);
        const sinP = Math.sin(effPitch);
        const camY = eyes.y + sinP * effDist;
        const desiredCamera = _tmpAnimalCamera.set(
          eyes.x - Math.sin(yaw) * cosP * effDist,
          smartEnabled ? Math.max(15, camY) : camY,
          eyes.z - Math.cos(yaw) * cosP * effDist,
        );
        const smooth = snap ? 1 : 0.15;
        subjectFollowPos.current.lerp(desiredCamera, smooth);
        subjectFollowTarget.current.lerp(desiredTarget, smooth);
        activeCam.position.copy(subjectFollowPos.current);
        ctrl.target.copy(subjectFollowTarget.current);
        hasSubjectFollowPose.current = true;
        if (activeCam instanceof THREE.OrthographicCamera) {
          const visibleHeight = 2 * effDist * Math.tan(THREE.MathUtils.degToRad(defaultPerspCamRef.current.fov / 2));
          activeCam.zoom = (activeCam.top - activeCam.bottom) / visibleHeight;
          activeCam.updateProjectionMatrix();
        }
      }
      applyFollowTransition(activeCam, ctrl);
      ctrl.update();
      return;
    }
    if (isWaitingForSubjectPose(isFPV ? 'fpv' : 'follow')) {
      const activeCam = ctrl.object || camera;
      applyStudioWaitingPose(activeCam, ctrl);
      applyFollowTransition(activeCam, ctrl);
      ctrl.update();
      return;
    }
    const isBobbingEnabled = useSceneStore.getState().layers.fpvHeadBobbing ?? false;

    // Calcul du déplacement réel pour cadencer le bobbing
    const dx = cameraState.characterX - lastCharacterPos.current.x;
    const dz = cameraState.characterZ - lastCharacterPos.current.z;
    const movedDist = Math.hypot(dx, dz);
    lastCharacterPos.current.x = cameraState.characterX;
    lastCharacterPos.current.z = cameraState.characterZ;

    if (isBobbingEnabled && movedDist > 0.05) {
      // Cadence proportionnelle à la foulée (~70 cm par cycle complet)
      bobPhase.current += movedDist * (Math.PI / 35);
      const targetBobY = Math.sin(bobPhase.current * 2) * 2.0;
      const targetBobSide = Math.cos(bobPhase.current) * 0.9;
      bobOffset.current.y += (targetBobY - bobOffset.current.y) * 0.3;
      bobOffset.current.side += (targetBobSide - bobOffset.current.side) * 0.3;
    } else {
      bobOffset.current.y += (0 - bobOffset.current.y) * 0.15;
      bobOffset.current.side += (0 - bobOffset.current.side) * 0.15;
    }

    if (isFPV) {
      const isRealisticEyes = (useSceneStore.getState().layers.fpvRealisticEyes ?? true) && !!cameraState.activeEyesPos && !!cameraState.activeHeadForward;

      if (isRealisticEyes && cameraState.activeEyesPos && cameraState.activeHeadForward) {
        const eyes = cameraState.activeEyesPos;
        const fwd = cameraState.activeHeadForward;
        const up = cameraState.activeHeadUp;

        // Petite avance de 2 cm dans la direction du regard pour éliminer tout risque de clipping avec les cils/nez
        const eyeX = eyes.x + fwd.x * 2.0;
        const eyeY = eyes.y + fwd.y * 2.0 + (followPos.current.y - activeFollowH());
        const eyeZ = eyes.z + fwd.z * 2.0;

        const storeLayers = useSceneStore.getState().layers;
        const isStabilizationActive = storeLayers.fpvStabilization ?? true;
        const stabFactor = Math.max(0.0, Math.min(0.95, storeLayers.fpvStabilizationFactor ?? 0.7));

        const lookDist = 200;
        const targetEyeVec = _tmpEyeTargetVec.set(eyeX, eyeY, eyeZ);
        const targetLookVec = _tmpEyeLookVec;
        const targetUpVec = _tmpEyeUpVec.set(up?.x ?? 0, up?.y ?? 1, up?.z ?? 0);
        // Les contrôles ajoutent un décalage au regard animé, dans le repère de la tête.
        targetLookVec.copy(fwd).applyAxisAngle(targetUpVec, orbitYaw.current - followYaw.current);
        _tmpEyeRightVec.crossVectors(targetLookVec, targetUpVec).normalize();
        targetLookVec.applyAxisAngle(_tmpEyeRightVec, followPitch.current).multiplyScalar(lookDist).add(targetEyeVec);

        // Détection de premier placement ou de téléportation brusque (> 100 cm)
        const distFromCurrent = smoothedEyePos.current.distanceTo(targetEyeVec);
        if (!hasInitialStabilizedPos.current || distFromCurrent > 100) {
          smoothedEyePos.current.copy(targetEyeVec);
          smoothedLookTarget.current.copy(targetLookVec);
          smoothedUp.current.copy(targetUpVec);
          hasInitialStabilizedPos.current = true;
        } else if (isStabilizationActive && stabFactor > 0.01) {
          // Facteur d'amorti progressif : atténue les saccades et secousses brusques de tête
          const lerpFactor = Math.max(0.04, 1.0 - stabFactor * 0.92);
          smoothedEyePos.current.lerp(targetEyeVec, lerpFactor);
          smoothedLookTarget.current.lerp(targetLookVec, lerpFactor);
          smoothedUp.current.lerp(targetUpVec, lerpFactor).normalize();
        } else {
          smoothedEyePos.current.copy(targetEyeVec);
          smoothedLookTarget.current.copy(targetLookVec);
          smoothedUp.current.copy(targetUpVec);
        }

        camera.position.copy(smoothedEyePos.current);
        ctrl.target.copy(smoothedLookTarget.current);
        camera.up.copy(smoothedUp.current);
        applyFollowTransition(camera, ctrl);
        ctrl.update();
      } else {
        const cosP = Math.cos(followPitch.current);
        const bobY = isBobbingEnabled ? bobOffset.current.y : 0;
        const bobSide = isBobbingEnabled ? bobOffset.current.side : 0;
        const sideX = Math.cos(followYaw.current) * bobSide;
        const sideZ = -Math.sin(followYaw.current) * bobSide;

        const targetX = followPos.current.x + sideX;
        const targetY = followPos.current.y + bobY;
        const targetZ = followPos.current.z + sideZ;

        const lookDist = 200;
        ctrl.target.set(
          targetX + Math.sin(orbitYaw.current) * cosP * lookDist,
          targetY + Math.sin(followPitch.current) * lookDist,
          targetZ + Math.cos(orbitYaw.current) * cosP * lookDist
        );
        camera.position.set(targetX, targetY, targetZ);
        camera.up.set(0, 1, 0);
        applyFollowTransition(camera, ctrl);
        ctrl.update();
      }
    } else {
      // Mode 3ème Personne Intelligent & Cinématique (style Lara Croft / Tomb Raider)
      const bobY = isBobbingEnabled ? bobOffset.current.y * 0.5 : 0;
      const head = cameraState.activeHeadPos;
      const hips = cameraState.activeHipsPos;

      let targetX = followPos.current.x;
      let targetY = followPos.current.y * 0.75 + bobY;
      let targetZ = followPos.current.z;

      if (head) {
        if (hips) {
          // Point focal dynamique : 65% tête, 35% torse/hanches (centrage anatomique naturel)
          // S'adapte instantanément et fluidement quand le perso est debout, assis, couché ou en mouvement
          targetX = head.x * 0.65 + hips.x * 0.35;
          targetY = (head.y * 0.65 + hips.y * 0.35) + bobY;
          targetZ = head.z * 0.65 + hips.z * 0.35;
        } else {
          const headOffsetY = Math.min(18, Math.max(5, (head.y / 160) * 18));
          targetX = head.x;
          targetY = Math.max(15, head.y - headOffsetY) + bobY;
          targetZ = head.z;
        }
      }

      const isPlayerControlled =
        cameraState.isUserControlling() ||
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some(k => keys.current.has('character:' + k)) ||
        (useSceneStore.getState().arrowControl === 'character' && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some(k => keys.current.has(k)));
      const isManualCameraOrbit =
        cameraState.isDragging ||
        keys.current.has('camera:ArrowLeft') ||
        keys.current.has('camera:ArrowRight') ||
        (useSceneStore.getState().arrowControl === 'camera' && (keys.current.has('ArrowLeft') || keys.current.has('ArrowRight')));

      if (isManualCameraOrbit) {
        followAutoYawTarget.current = null;
        let diff = orbitYaw.current - followYaw.current;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        orbitYawOffset.current = diff;
      } else {
        if (isPlayerControlled !== wasPlayerControlled.current) {
          followAutoYawTarget.current = isPlayerControlled ? 0 : DEFAULT_FOLLOW_YAW_OFFSET;
        }
        if (followAutoYawTarget.current !== null) {
          const next = stepAngle(orbitYawOffset.current, followAutoYawTarget.current);
          orbitYawOffset.current = next.value;
          if (next.done) followAutoYawTarget.current = null;
        }
        orbitYaw.current = stepAngle(orbitYaw.current, followYaw.current + orbitYawOffset.current).value;
      }
      wasPlayerControlled.current = isPlayerControlled;

      const distToTarget = Math.hypot(targetX - ctrl.target.x, targetZ - ctrl.target.z);
      const isSnap = distToTarget > 350;

      const rayHead = head ?? { x: targetX, y: targetY + 20, z: targetZ };
      const rayHips = hips ?? { x: targetX, y: Math.max(15, targetY - 25), z: targetZ };
      const { pitch: effPitch, distance: effDist } = resolveSmartFollow(
        rayHead,
        rayHips,
        { x: targetX, y: targetY, z: targetZ },
        orbitYaw.current,
        orbitPitch.current,
        orbitDistance.current,
        isSnap,
      );

      const cosP = Math.cos(effPitch);
      const sinP = Math.sin(effPitch);

      const camX = targetX - Math.sin(orbitYaw.current) * cosP * effDist;
      const camY = Math.max(15, targetY + sinP * effDist);
      const camZ = targetZ - Math.cos(orbitYaw.current) * cosP * effDist;

      // Détection de saut brusque / changement de pièce (> 350 cm)
      const hasActiveTransition = modeTransitionRef.current?.toMode === modeRef.current;
      const lerpFactor = (isSnap || hasActiveTransition) ? 1.0 : ORBIT_CAMERA_LERP;

      ctrl.target.x += (targetX - ctrl.target.x) * lerpFactor;
      ctrl.target.y += (targetY - ctrl.target.y) * lerpFactor;
      ctrl.target.z += (targetZ - ctrl.target.z) * lerpFactor;

      const activeCam = ctrl.object || camera;
      activeCam.position.x += (camX - activeCam.position.x) * lerpFactor;
      activeCam.position.y += (camY - activeCam.position.y) * lerpFactor;
      activeCam.position.z += (camZ - activeCam.position.z) * lerpFactor;

      if ('isOrthographicCamera' in activeCam && (activeCam as THREE.OrthographicCamera).isOrthographicCamera) {
        const ortho = activeCam as THREE.OrthographicCamera;
        const targetZoom = Math.max(0.1, Math.min(10, CAMERA_VIEW_HEIGHT / (2 * effDist * Math.tan(THREE.MathUtils.degToRad(25)))));
        ortho.zoom += (targetZoom - ortho.zoom) * lerpFactor;
        ortho.updateProjectionMatrix();
      }
      applyFollowTransition(activeCam, ctrl);
      ctrl.update();
    }
  }, [camera, resolveSmartFollow, applyFollowTransition, isWaitingForSubjectPose, applyStudioWaitingPose, simsFpvDamper]);

  const enterFollow = useCallback((x: number, z: number, followMode: 'follow' | 'fpv' = 'follow') => {
    const store = useSceneStore.getState();
    const prevMode = modeRef.current;
    const prevSubject = store.cameraTarget;
    const subject = resolveCameraSubject(cameraState.subjectTarget ?? pendingInitialSubject.current ?? 'character');
    if (!subject) throw new Error(`Objet caméra inconnu : ${cameraState.subjectTarget}`);
    const isSubjectSwitch = prevSubject !== subject && (prevMode === 'fpv' || prevMode === 'follow');
    const canTransitionProjection = store.cameraProjection === 'persp' || prevMode === followMode;
    const shouldTransition =
      cameraState.isSceneLaunched &&
      !cameraState.isIntroRunning &&
      !cameraState.isXR &&
      !planeModeRef.current &&
      canTransitionProjection &&
      (prevMode === 'fpv' || prevMode === 'follow' || prevMode === 'orbit') &&
      (prevMode !== followMode || isSubjectSwitch);
    const fromPose = shouldTransition ? captureCurrentCameraPose() : null;
    useSceneStore.setState({ cameraTarget: subject, activeSimId: isSimsCameraSubject(subject) ? subject : store.activeSimId });
    updateUrlCameraTarget(subject);
    store.setArrowControl(followMode === 'fpv' && !isSimsCameraSubject(subject) ? 'character' : 'camera');
    if (cameraState.subjectTarget && followMode === 'fpv') { orbitYaw.current = 0; followPitch.current = 0; }
    if (followMode === 'fpv' && modeRef.current !== 'fpv') {
      projectionBeforeFpv.current = store.cameraProjection;
    }
    if (followMode === 'fpv' && store.cameraProjection !== 'persp') {
      store.setCameraProjection('persp');
    } else if (followMode === 'follow' && modeRef.current === 'fpv' && projectionBeforeFpv.current) {
      store.setCameraProjection(projectionBeforeFpv.current);
      projectionBeforeFpv.current = null;
    }

    if (!cameraState.subjectTarget) {
      followPos.current = { x, y: activeFollowH(), z };
      followYaw.current = cameraState.followYaw;
    }
    const waitingForPose = isWaitingForSubjectPose(followMode);
    if (waitingForPose) {
      const proj = useSceneStore.getState().cameraProjection;
      const activeCam = (followMode === 'follow' && proj === 'ortho' && orthoCamRef.current)
        ? orthoCamRef.current
        : defaultPerspCamRef.current;
      applyStudioWaitingPose(activeCam, ctrlRef.current);
      set({ camera: activeCam });
      if (ctrlRef.current) {
        ctrlRef.current.object = activeCam;
        ctrlRef.current.update();
      }
    } else if (followMode === 'follow') {
      const initialControlled = cameraState.subjectTarget
        ? Boolean(readSubjectInput(cameraState.subjectTarget))
        : cameraState.isUserControlling();
      const initialYawOffset = initialControlled ? 0 : DEFAULT_FOLLOW_YAW_OFFSET;
      wasPlayerControlled.current = initialControlled;
      followAutoYawTarget.current = null;
      orbitYaw.current = cameraState.subjectTarget ? initialYawOffset : followYaw.current + initialYawOffset;
      orbitYawOffset.current = initialYawOffset;
      orbitPitch.current = DEFAULT_ORBIT_PITCH;
      orbitDistance.current = DEFAULT_ORBIT_DISTANCE;

      const head = cameraState.activeHeadPos;
      const hips = cameraState.activeHipsPos;
      const targetX = head && hips ? head.x * 0.65 + hips.x * 0.35 : (head ? head.x : x);
      const targetY = head && hips ? head.y * 0.65 + hips.y * 0.35 : (head ? Math.max(15, head.y - 15) : followPos.current.y * 0.75);
      const targetZ = head && hips ? head.z * 0.65 + hips.z * 0.35 : (head ? head.z : z);
      let dist = orbitDistance.current;
      let initPitch = orbitPitch.current;
      smartFollowRef.current = createSmartFollowState(initPitch, dist);
      lastSmartTimeRef.current = 0;

      const smartCfg = readSmartFollowLayers();
      if (smartCfg.enabled) {
        const rayHead = head ?? { x: targetX, y: targetY + 20, z: targetZ };
        const rayHips = hips ?? { x: targetX, y: Math.max(15, targetY - 25), z: targetZ };
        const solved = solveSmartFollowCamera(
          rayHead,
          rayHips,
          { x: targetX, y: targetY, z: targetZ },
          orbitYaw.current,
          orbitPitch.current,
          orbitDistance.current,
          smartFollowRef.current,
          0,
          true,
          smartCfg.layers,
        );
        initPitch = solved.pitch;
        dist = solved.distance;
      }
      const cosP = Math.cos(initPitch);
      const sinP = Math.sin(initPitch);
      const camX = targetX - Math.sin(orbitYaw.current) * cosP * dist;
      const camY = Math.max(15, targetY + sinP * dist);
      const camZ = targetZ - Math.cos(orbitYaw.current) * cosP * dist;

      const proj = useSceneStore.getState().cameraProjection;
      const activeCam = (proj === 'ortho' && orthoCamRef.current) ? orthoCamRef.current : defaultPerspCamRef.current;
      activeCam.position.set(camX, camY, camZ);
      activeCam.up.set(0, 1, 0);
      if (proj === 'ortho' && orthoCamRef.current) {
        orthoCamRef.current.zoom = Math.max(0.1, Math.min(10, CAMERA_VIEW_HEIGHT / (2 * dist * Math.tan(THREE.MathUtils.degToRad(25)))));
        orthoCamRef.current.updateProjectionMatrix();
      }
      set({ camera: activeCam });
      if (ctrlRef.current) {
        ctrlRef.current.object = activeCam;
        ctrlRef.current.target.set(targetX, targetY, targetZ);
        ctrlRef.current.update();
      }
    } else {
      if (!cameraState.subjectTarget) {
        followPitch.current = FPV_DEFAULT_PITCH;
        orbitYaw.current = followYaw.current;
      }
      const perspCam = defaultPerspCamRef.current;
      set({ camera: perspCam });
      if (ctrlRef.current) ctrlRef.current.object = perspCam;
    }

    const ctrl = ctrlRef.current;
    if (ctrl) {
      ctrl.enableRotate = false;
      ctrl.enablePan = false;
      ctrl.enableZoom = false;
    }

    const cam = defaultPerspCamRef.current;
    if (cam.isPerspectiveCamera) {
      if (followMode === 'fpv' && !waitingForPose) {
        if (modeRef.current !== 'fpv') {
          savedFov.current = cam.fov;
        }
        if (!cameraState.isXR && !fromPose) {
          cam.fov = FPV_DEFAULT_FOV;
          cam.updateProjectionMatrix();
        }
      } else if (!fromPose) {
        cam.fov = savedFov.current;
        cam.updateProjectionMatrix();
      }
    }

    if (fromPose) {
      const targetCam = ctrlRef.current?.object || cam;
      targetCam.position.copy(fromPose.pos);
      targetCam.up.copy(fromPose.up);
      if (ctrlRef.current) ctrlRef.current.target.copy(fromPose.target);
      if (targetCam instanceof THREE.OrthographicCamera && fromPose.zoom !== undefined) {
        targetCam.zoom = fromPose.zoom;
        targetCam.updateProjectionMatrix();
      } else if (cam.isPerspectiveCamera) {
        cam.fov = fromPose.fov;
        cam.updateProjectionMatrix();
      }
      modeTransitionRef.current = {
        startPos: fromPose.pos,
        startTarget: fromPose.target,
        startUp: fromPose.up,
        startFov: fromPose.fov,
        startZoom: fromPose.zoom,
        startTime: performance.now(),
        durationSec: MODE_TRANSITION_DURATION_SEC,
        toMode: followMode,
        destFov: followMode === 'fpv' && !waitingForPose ? FPV_DEFAULT_FOV : savedFov.current,
      };
    } else {
      modeTransitionRef.current = null;
    }

    hasInitialStabilizedPos.current = false;
    simsFpvDamper.reset();
    changeMode(followMode);
    invalidate();
  }, [changeMode, invalidate, set, captureCurrentCameraPose, isWaitingForSubjectPose, applyStudioWaitingPose, simsFpvDamper]);

  useEffect(() => {
    const handler = (event: Event) => {
      const selection = event.type === 'camera-subject'
        ? (event as CustomEvent<string | { id: string; mode: 'fpv' | 'follow' }>).detail : null;
      const subject = typeof selection === 'string' ? selection : selection?.id;
      const key = subject ? '' : (event as CustomEvent<{ key: string }>).detail.key;
      const match = /^animal-(shiba)-(fpv|follow)$/.exec(key);
      if (!subject && !match) return;
      if (planeModeRef.current || cameraState.isXR || cameraState.isIntroRunning) return;
      if (subject && !resolveCameraSubject(subject)) throw new Error(`Objet caméra inconnu : ${subject}`);
      pendingInitialSubject.current = null;
      const id = subject ? resolveCameraSubject(subject)! : match![1];
      const requestedMode = typeof selection === 'object' && selection ? selection.mode
        : subject ? modeRef.current === 'fpv' ? 'fpv' : 'follow' : match![2] as 'fpv' | 'follow';
      if (id === 'character') {
        cameraState.subjectTarget = null;
        keys.current.clear();
        enterFollow(cameraState.characterX, cameraState.characterZ, requestedMode);
        useSceneStore.getState().setActiveCameraPos(null);
        return;
      }
      const view = cameraState.subjectViews[id];
      if (!view) throw new Error(`Cible non disponible pour la caméra : ${id}`);
      cameraState.subjectTarget = id;
      subjectFollowYaw.current = Math.atan2(view.forward.x, view.forward.z);
      hasSubjectFollowPose.current = false;
      smartFollowRef.current.initialized = false;
      smartFollowRef.current.isAdjusted = false;
      smartFollowRef.current.clearHoldTime = 0;
      lastSmartTimeRef.current = 0;
      keys.current.clear();
      enterFollow(view.eyes.x, view.eyes.z, requestedMode);
      useSceneStore.getState().setActiveCameraPos(null);
      if (requestedMode === 'follow') {
        const isControlled = Boolean(readSubjectInput(id));
        orbitYaw.current = isControlled ? 0 : DEFAULT_FOLLOW_YAW_OFFSET;
        wasPlayerControlled.current = isControlled;
        followAutoYawTarget.current = null;
      } else {
        orbitYaw.current = 0;
      }
      orbitPitch.current = DEFAULT_ORBIT_PITCH;
      orbitDistance.current = subjectFollowDistance(view.radius);

    };
    document.addEventListener('furniture-toggle', handler);
    document.addEventListener('camera-subject', handler);
    return () => {
      document.removeEventListener('furniture-toggle', handler);
      document.removeEventListener('camera-subject', handler);
    };
  }, [enterFollow]);

  const exitFollow = useCallback(() => {
    const prevMode = modeRef.current;
    const shouldTransition =
      cameraState.isSceneLaunched &&
      !cameraState.isIntroRunning &&
      !cameraState.isXR &&
      !planeModeRef.current &&
      useSceneStore.getState().cameraProjection === 'persp' &&
      (prevMode === 'fpv' || prevMode === 'follow');
    const fromPose = shouldTransition ? captureCurrentCameraPose() : null;

    if (modeRef.current === 'fpv' && projectionBeforeFpv.current) {
      useSceneStore.getState().setCameraProjection(projectionBeforeFpv.current);
      projectionBeforeFpv.current = null;
    }
    dragging.current = false;
    cameraState.isDragging = false;
    cameraState.isUserMovingCamera = false;
    keys.current.clear();
    const ctrl = ctrlRef.current;
    if (ctrl) {
      ctrl.enableRotate = true;
      ctrl.enablePan = true;
      ctrl.enableZoom = true;
    }
    const cam = defaultPerspCamRef.current;
    if (fromPose) {
      modeTransitionRef.current = {
        startPos: fromPose.pos,
        startTarget: fromPose.target,
        startUp: fromPose.up,
        startFov: fromPose.fov,
        startTime: performance.now(),
        durationSec: MODE_TRANSITION_DURATION_SEC,
        toMode: 'orbit',
        destFov: savedFov.current,
      };
    } else {
      modeTransitionRef.current = null;
      if (cam.isPerspectiveCamera) {
        cam.fov = savedFov.current;
        cam.near = 5;
        cam.updateProjectionMatrix();
      }
      camera.up.set(0, 1, 0);
    }
    hasInitialStabilizedPos.current = false;
    changeMode('orbit');
    invalidate();
  }, [camera, changeMode, invalidate, captureCurrentCameraPose]);

  const setFollowCameraView = useCallback((pos: [number, number, number], target: [number, number, number]) => {
    const dx = pos[0] - target[0];
    const dy = pos[1] - target[1];
    const dz = pos[2] - target[2];
    const distance = Math.hypot(dx, dy, dz);
    const yaw = Math.atan2(-dx, -dz);
    followAutoYawTarget.current = null;
    orbitYaw.current = yaw;
    orbitYawOffset.current = yaw - followYaw.current;
    orbitPitch.current = Math.asin(dy / distance);
  }, []);

  const saveFollowCamera = useCallback(() => {
    const angles = [followPitch, orbitYaw, orbitYawOffset, orbitPitch, orbitDistance].map(ref => [ref, ref.current] as const);
    return () => { for (const [ref, value] of angles) ref.current = value; };
  }, []);

  const switchOrbitProjection = useCallback((
    targetProj: 'persp' | 'ortho',
    options?: {
      pos?: [number, number, number];
      target?: [number, number, number];
      zoom?: number;
      up?: [number, number, number];
    }
  ) => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;

    const perspCam = defaultPerspCamRef.current;
    const orthoCam = orthoCamRef.current;
    if (!perspCam || !orthoCam) return;

    const fov = perspCam.fov ?? 50;
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fov / 2));

    const isOrtho = targetProj === 'ortho';
    const activeCam = isOrtho ? orthoCam : perspCam;
    const fromCam = ctrl.object || camera;

    if (options?.target) {
      currentTarget.current.set(...options.target);
    } else if (ctrl.target.lengthSq() > 1) {
      currentTarget.current.copy(ctrl.target);
    }
    const target = currentTarget.current;

    const dir = new THREE.Vector3().subVectors(fromCam.position, target);
    const dist = Math.max(10, dir.length());
    dir.normalize();
    if (dir.lengthSq() < 0.001) dir.set(0, 0, 1);

    if (isOrtho) {
      if (options?.pos) {
        orthoCam.position.set(...options.pos);
        const pDist = Math.max(10, orthoCam.position.distanceTo(target));
        orthoCam.zoom = options.zoom ?? Math.max(0.05, Math.min(30, CAMERA_VIEW_HEIGHT / (2 * pDist * tanHalfFov)));
      } else {
        orthoCam.position.copy(target).addScaledVector(dir, dist);
        orthoCam.zoom = options?.zoom ?? Math.max(0.05, Math.min(30, CAMERA_VIEW_HEIGHT / (2 * dist * tanHalfFov)));
      }
      orthoCam.near = -20000;
      orthoCam.far = 50000;
    } else {
      if (options?.pos) {
        perspCam.position.set(...options.pos);
      } else {
        const curOrthoZoom = (fromCam as THREE.OrthographicCamera).zoom || orthoCam.zoom || 1;
        const equivalentDist = Math.max(20, Math.min(8000, CAMERA_VIEW_HEIGHT / (2 * curOrthoZoom * tanHalfFov)));
        perspCam.position.copy(target).addScaledVector(dir, equivalentDist);
      }
    }

    const tr = modeTransitionRef.current;
    const animateOrbitSwitch = !isOrtho && Boolean(options?.pos && options?.target && tr?.toMode === 'orbit');
    if (animateOrbitSwitch && tr && options?.pos && options?.target) {
      tr.destPos = new THREE.Vector3(...options.pos);
      tr.destTarget = new THREE.Vector3(...options.target);
      tr.destUp = new THREE.Vector3(...(options.up ?? [0, 1, 0])).normalize();
      tr.destFov = savedFov.current;
      perspCam.position.copy(tr.startPos);
      perspCam.up.copy(tr.startUp);
      perspCam.fov = tr.startFov;
      perspCam.updateProjectionMatrix();
      set({ camera: perspCam });
      ctrl.object = perspCam;
      ctrl.target.copy(tr.startTarget);
      ctrl.mouseButtons = getOrbitMouseButtons(useSceneStore.getState().orbitMouseMode);
      ctrl.touches = getOrbitTouches(useSceneStore.getState().orbitMouseMode);
      ctrl.enableRotate = true;
      ctrl.enablePan = true;
      ctrl.enableZoom = true;
      ctrl.update();
      orbitTypeRef.current = targetProj;
      if (useSceneStore.getState().cameraProjection !== targetProj) {
        useSceneStore.getState().setCameraProjection(targetProj);
      }
      appLog('system', '🎥 Mode Orbit 3D (Perspective)');
      invalidate();
      return;
    }
    modeTransitionRef.current = null;

    activeCam.up.fromArray(options?.up ?? [0, 1, 0]);
    activeCam.lookAt(target);
    activeCam.updateProjectionMatrix();

    set({ camera: activeCam });
    ctrl.object = activeCam;
    ctrl.target.copy(target);

    const offset = new THREE.Vector3().subVectors(activeCam.position, target);
    if ((ctrl as any).spherical) (ctrl as any).spherical.setFromVector3(offset);
    if ((ctrl as any).sphericalDelta) (ctrl as any).sphericalDelta.set(0, 0, 0);
    if ((ctrl as any).panOffset) (ctrl as any).panOffset.set(0, 0, 0);
    (ctrl as any).scale = 1;
    if (useSceneStore.getState().cameraProjection !== targetProj) {
      useSceneStore.getState().setOrbitMouseMode(targetProj === 'ortho' ? (parseUrlMouseMode() ?? 'translate') : 'rotate');
    }
    ctrl.mouseButtons = getOrbitMouseButtons(useSceneStore.getState().orbitMouseMode);
    ctrl.touches = getOrbitTouches(useSceneStore.getState().orbitMouseMode);
    ctrl.enableRotate = true;
    ctrl.enablePan = true;
    ctrl.enableZoom = true;
    ctrl.update();

    orbitTypeRef.current = targetProj;
    if (useSceneStore.getState().cameraProjection !== targetProj) {
      useSceneStore.getState().setCameraProjection(targetProj);
    }
    appLog('system', isOrtho ? '🎥 Mode Orbit 3D (Isométrique Ortho)' : '🎥 Mode Orbit 3D (Perspective)');
    invalidate();
  }, [camera, invalidate, set]);

  const applyInitialCameraView = useCallback(() => {
    const store = useSceneStore.getState();
    // La grille d'objets publie son cadrage lorsque ses dimensions sont disponibles.
    if (store.layers.inventoryGrid || store.layers.wigGrid) return;
    const posKey = store.activeCameraPos;
    const targetKey = store.cameraTarget;
    const target = resolveTargetPosition(targetKey);

    const view: CameraViewPreset | undefined = posKey ? resolveCameraView(posKey, store.cameraProjection, undefined, store.cameraElevation) : undefined;

    if (view && ctrlRef.current) {
      const offset = [
        view.pos[0] - view.target[0],
        view.pos[1] - view.target[1],
        view.pos[2] - view.target[2],
      ];
      const newPos: [number, number, number] = [
        target[0] + offset[0],
        target[1] + offset[1],
        target[2] + offset[2],
      ];
      switchOrbitProjection(store.cameraProjection, {
        pos: newPos,
        target,
        zoom: view.zoom,
      });
      return;
    }

    if (ctrlRef.current) {
      if (targetKey === 'studio') {
        switchOrbitProjection(store.cameraProjection, {
          pos: getRaytracingPreset() === 'debug' ? RAYTRACING_DEBUG_POS : PERSP_POS,
          target: PERSP_TARGET,
        });
      } else {
        const defaultView = resolveCameraView('north-east', store.cameraProjection);
        const offset: [number, number, number] = [
          defaultView.pos[0] - defaultView.target[0],
          defaultView.pos[1] - defaultView.target[1],
          defaultView.pos[2] - defaultView.target[2],
        ];
        switchOrbitProjection(store.cameraProjection, {
          pos: [target[0] + offset[0], target[1] + offset[1], target[2] + offset[2]],
          target,
        });
      }
    }
  }, [switchOrbitProjection, resolveTargetPosition]);

  // Réinitialiser la position preset active et l'auto-rotation dès que l'utilisateur manipule la caméra manuellement
  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    const onStart = () => {
      if (modeRef.current === 'orbit' && !cameraState.isIntroRunning) {
        const store = useSceneStore.getState();
        if (store.activeCameraPos) store.setActiveCameraPos(null);
        if (store.cameraMovement === 'orbit') store.setCameraMovement('fix');
      }
    };
    ctrl.addEventListener('start', onStart);
    return () => {
      ctrl.removeEventListener('start', onStart);
    };
  }, [camera]);

  const toggleOrbitType = useCallback((
    targetType?: 'persp' | 'ortho',
    options?: {
      pos?: [number, number, number];
      target?: [number, number, number];
      zoom?: number;
      up?: [number, number, number];
    }
  ) => {
    const nextType = targetType ?? (useSceneStore.getState().cameraProjection === 'persp' ? 'ortho' : 'persp');
    switchOrbitProjection(nextType, options);
  }, [switchOrbitProjection]);

  const applyTopCamera = useCallback((targetX: number, targetZ: number, proj: 'persp' | 'ortho') => {
    const isOrtho = proj === 'ortho';
    const activeCam = (isOrtho && orthoCamRef.current) ? orthoCamRef.current : defaultPerspCamRef.current;
    if (!activeCam) return;

    if (isOrtho && orthoCamRef.current) {
      orthoCamRef.current.position.set(targetX, 2000, targetZ);
      orthoCamRef.current.zoom = 1;
      orthoCamRef.current.near = -20000;
      orthoCamRef.current.far = 50000;
    } else if (defaultPerspCamRef.current) {
      defaultPerspCamRef.current.position.set(targetX, 850, targetZ);
    }
    activeCam.up.set(1, 0, 0);
    activeCam.lookAt(targetX, 0, targetZ);
    activeCam.updateProjectionMatrix();

    set({ camera: activeCam });
    if (ctrlRef.current) {
      ctrlRef.current.object = activeCam;
      ctrlRef.current.target.set(targetX, 0, targetZ);
      ctrlRef.current.update();
    }
  }, [set]);

  // Synchronisation réactive de la projection de caméra (Perspective <-> Ortho)
  useEffect(() => {
    if (cameraState.isXR) return;
    const orbitCamera = cameraProjection === 'ortho' ? orthoCamRef.current : defaultPerspCamRef.current;
    if (orbitTypeRef.current === cameraProjection && (modeRef.current !== 'orbit' || camera === orbitCamera)) return;
    orbitTypeRef.current = cameraProjection;

    if (modeRef.current === 'orbit') {
      switchOrbitProjection(cameraProjection);
    } else if (modeRef.current === 'top') {
      const targetX = topFollowRef.current ? cameraState.characterX : CX;
      const targetZ = topFollowRef.current ? cameraState.characterZ : CZ;
      applyTopCamera(targetX, targetZ, cameraProjection);
      appLog('system', cameraProjection === 'ortho' ? '🎥 Mode Top (Ortho 2D)' : '🎥 Mode Top (Perspective 3D)');
      invalidate();
    } else if (modeRef.current === 'follow' || modeRef.current === 'fpv') {
      if (modeRef.current === 'fpv' && cameraProjection === 'ortho') {
        useSceneStore.getState().setCameraProjection('persp');
        return;
      }
      const ctrl = ctrlRef.current;
      const activeCam = (cameraProjection === 'ortho' && orthoCamRef.current) ? orthoCamRef.current : defaultPerspCamRef.current;
      if (ctrl && activeCam) {
        set({ camera: activeCam });
        ctrl.object = activeCam;
      }
      updateFollowLook();
      invalidate();
    }
  }, [applyTopCamera, cameraProjection, invalidate, set, switchOrbitProjection, updateFollowLook]);

  const enterTop = useCallback((follow = false) => {
    if (modeRef.current === 'follow' || modeRef.current === 'fpv') exitFollow();
    if (modeRef.current !== 'top') {
      savedPerspPos.current.copy(ctrlRef.current?.object.position || camera.position);
      if (ctrlRef.current) savedPerspTarget.current.copy(ctrlRef.current.target);
    }
    topFollowRef.current = follow;
    const targetX = follow ? cameraState.characterX : CX;
    const targetZ = follow ? cameraState.characterZ : CZ;
    const store = useSceneStore.getState();
    store.setCameraProjection('ortho');
    store.setCameraElevation(90);
    store.setActiveCameraPos('west');
    applyTopCamera(targetX, targetZ, 'ortho');
    changeMode('top');
    invalidate();
  }, [applyTopCamera, camera.position, changeMode, exitFollow, invalidate]);

  const exitTop = useCallback(() => {
    topFollowRef.current = false;
    const proj = useSceneStore.getState().cameraProjection;
    orbitTypeRef.current = proj;
    const activeCam = (proj === 'ortho' && orthoCamRef.current) ? orthoCamRef.current : defaultPerspCamRef.current;
    if (activeCam) {
      activeCam.position.copy(savedPerspPos.current);
      activeCam.up.set(0, 1, 0);
      activeCam.updateProjectionMatrix();
      set({ camera: activeCam });
      if (ctrlRef.current) {
        ctrlRef.current.object = activeCam;
        ctrlRef.current.target.copy(savedPerspTarget.current);
        ctrlRef.current.mouseButtons = getOrbitMouseButtons(proj === 'ortho' ? 'translate' : 'rotate');
        ctrlRef.current.touches = getOrbitTouches(proj === 'ortho' ? 'translate' : 'rotate');
        ctrlRef.current.enableRotate = true;
        ctrlRef.current.enablePan = true;
        ctrlRef.current.enableZoom = true;
        ctrlRef.current.update();
      }
    }
    useSceneStore.getState().setActiveCameraPos(null);
    changeMode('orbit');
    appLog('system', proj === 'ortho' ? '🎥 Mode Orbit 3D (Isométrique Ortho)' : '🎥 Mode Orbit 3D (Perspective)');
    invalidate();
  }, [changeMode, invalidate, set]);

  const [orthoConfig, setOrthoConfig] = useState<{
    pos: [number, number, number];
    target: [number, number, number];
    up: [number, number, number];
    viewH: number;
  }>({
    pos: resolveCameraView('north-west', 'ortho', undefined, 45).pos,
    target: resolveCameraView('north-west', 'ortho', undefined, 45).target,
    up: [0, 1, 0],
    viewH: CAMERA_VIEW_HEIGHT,
  });

  const enterOrtho = useCallback((config: {
    pos: [number, number, number];
    target: [number, number, number];
    up: [number, number, number];
    viewH: number;
  }) => {
    if (modeRef.current === 'follow' || modeRef.current === 'fpv') exitFollow();
    if (modeRef.current === 'top') exitTop();
    if (modeRef.current !== 'iso') {
      savedPerspPos.current.copy(camera.position);
      if (ctrlRef.current) savedPerspTarget.current.copy(ctrlRef.current.target);
    }
    const store = useSceneStore.getState();
    store.setCameraProjection('ortho');
    store.setCameraElevation(45);
    store.setActiveCameraPos('north-west');
    setOrthoConfig(config);
    changeMode('iso');

    requestAnimationFrame(() => {
      const activeCam = ctrlRef.current?.object || camera;
      activeCam.position.set(...config.pos);
      activeCam.up.set(...config.up);
      if ('zoom' in activeCam) {
        (activeCam as THREE.OrthographicCamera).zoom = 1;
      }
      activeCam.lookAt(...config.target);
      activeCam.updateProjectionMatrix();
      if (ctrlRef.current) {
        ctrlRef.current.target.set(...config.target);
        ctrlRef.current.update();
      }
      invalidate();
    });
  }, [camera, changeMode, exitTop, exitFollow, invalidate]);

  const exitOrtho = useCallback(() => {
    changeMode('orbit');
  }, [changeMode]);

  // Synchronisation de la caméra orthographique et du target OrbitControls dès l'activation
  useEffect(() => {
    if (mode === 'iso' && ctrlRef.current) {
      const activeCam = ctrlRef.current.object || camera;
      activeCam.position.set(...orthoConfig.pos);
      activeCam.up.set(...orthoConfig.up);
      if ('zoom' in activeCam) {
        (activeCam as THREE.OrthographicCamera).zoom = 1;
      }
      activeCam.lookAt(...orthoConfig.target);
      activeCam.updateProjectionMatrix();
      ctrlRef.current.target.set(...orthoConfig.target);
      ctrlRef.current.update();
      invalidate();
    }
  }, [mode, orthoConfig, camera, invalidate]);

  useEffect(() => {
    if (cameraTarget === 'studio' && (modeRef.current === 'follow' || modeRef.current === 'fpv')) exitFollow();
  }, [cameraTarget, exitFollow]);

  // Synchronisation du mode avec le store et l'URL (une seule fois au changement d'état)
  useEffect(() => {
    useSceneStore.setState({ cameraMode: mode });
    const currentTarget = useSceneStore.getState().cameraTarget;
    updateUrlCameraMode(mode, currentTarget);
    updateUrlArrowControl(useSceneStore.getState().arrowControl, currentTarget);
    if (mode !== 'top') {
      useSceneStore.getState().setMeasurementActive(false);
    }
  }, [mode, cameraTarget]);

  // Initialisation follow look et ajustement du near plane selon le mode
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    if (cam.isPerspectiveCamera) {
      cam.near = mode === 'fpv' ? 0.1 : 5;
      cam.updateProjectionMatrix();
    }

    if (mode === 'follow' || mode === 'fpv') {
      requestAnimationFrame(() => { if (!planeModeRef.current) updateFollowLook(); });
    }
  }, [mode, camera, updateFollowLook]);

  // Contrôleur de transition d'introduction
  const introCtrlRef = useRef<CameraIntroController | null>(null);
  const [isIntroRunningState, setIsIntroRunningState] = useState(false);

  // Positionnement initial dans le ciel avant le lancement effectif
  useEffect(() => {
    if (!cameraState.isSceneLaunched) {
      camera.position.copy(SKY_START_POS);
      if (ctrlRef.current) {
        ctrlRef.current.target.copy(SKY_START_TARGET);
        ctrlRef.current.update();
      }
    }
  }, [camera]);

  // Lancement automatique de la vue initiale depuis les paramètres explicites d'URL.
  const initialModeLaunchedRef = useRef(false);
  useEffect(() => {
    if (initialModeLaunchedRef.current) return;
    if (planeModeRef.current) return;
    initialModeLaunchedRef.current = true;

    const startMode = modeRef.current;
    if (cameraState.isSceneLaunched) {
      if (startMode === 'orbit') applyInitialCameraView();
      if (startMode === 'fpv') {
        const curX = cameraState.characterX ?? followPos.current.x;
        const curZ = cameraState.characterZ ?? followPos.current.z;
        enterFollow(curX, curZ, 'fpv');
        appLog('system', '🎥 Mode FPV (1ère personne) initialisé via URL');
      } else if (startMode === 'follow') {
        const curX = cameraState.characterX ?? followPos.current.x;
        const curZ = cameraState.characterZ ?? followPos.current.z;
        enterFollow(curX, curZ, 'follow');
        appLog('system', '🎥 Mode Follow (3ème personne) initialisé via URL');
      } else if (startMode === 'iso') {
        enterOrtho(orthoConfig);
      } else if (startMode === 'top') {
        enterTop(false);
        appLog('system', '🎥 Mode 2D Top initialisé via URL');
      }
    } else {
      if (startMode !== 'orbit') {
        changeMode(startMode);
      }
    }
  }, [enterTop, enterFollow, enterOrtho, orthoConfig, changeMode, applyInitialCameraView]);

  // Écoute de l'événement de lancement pour démarrer l'animation d'intro
  useEffect(() => {
    const onStartIntro = (event: Event) => {
      if (planeModeRef.current) {
        cameraState.mode = 'plane';
        cameraState.isSceneLaunched = true;
        cameraState.isIntroRunning = false;
        window.dispatchEvent(new CustomEvent('camera-intro-finished'));
        invalidate();
        return;
      }
      if (!ctrlRef.current) return;
      if (!introCtrlRef.current) {
        introCtrlRef.current = new CameraIntroController(camera, ctrlRef.current);
      }
      setIsIntroRunningState(true);
      const targetMode = modeRef.current;
      introCtrlRef.current.start(targetMode, () => {
        setIsIntroRunningState(false);
        cameraState.isSceneLaunched = true;
        const curX = cameraState.characterX ?? followPos.current.x;
        const curZ = cameraState.characterZ ?? followPos.current.z;
        if (targetMode === 'fpv') {
          enterFollow(curX, curZ, 'fpv');
          appLog('system', '🎥 Mode FPV (1ère personne) initialisé');
        } else if (targetMode === 'follow') {
          enterFollow(curX, curZ, 'follow');
          appLog('system', '🎥 Mode Follow (3ème personne) initialisé');
        } else if (targetMode === 'top') {
          enterTop(false);
          appLog('system', '🎥 Mode 2D Top initialisé');
        } else if (targetMode === 'iso') {
          enterOrtho(orthoConfig);
        } else if (targetMode === 'orbit') {
          ctrlRef.current.enabled = !planeModeRef.current;
          ctrlRef.current.enableRotate = !planeModeRef.current;
          ctrlRef.current.enablePan = !planeModeRef.current;
          ctrlRef.current.enableZoom = !planeModeRef.current;
          applyInitialCameraView();
        }
        invalidate();
      }, (event as CustomEvent<{ skip?:boolean }>).detail?.skip === true);
    };

    document.addEventListener('start-camera-intro', onStartIntro);
    return () => {
      document.removeEventListener('start-camera-intro', onStartIntro);
      introCtrlRef.current?.destroy();
    };
  }, [camera, enterTop, enterFollow, enterOrtho, orthoConfig, invalidate, applyInitialCameraView]);

  // Actors publish their camera mounts after loading; never initialize an actor at a fake position.
  useFrame(() => {
    const subject = pendingInitialSubject.current;
    if (!subject || !cameraState.isSceneLaunched || cameraState.isIntroRunning || cameraState.isXR || planeModeRef.current) return;
    if (useSceneStore.getState().cameraTarget !== subject) {
      pendingInitialSubject.current = null;
      return;
    }
    if (!cameraState.subjectViews[subject]) { invalidate(); return; }
    pendingInitialSubject.current = null;
    if (modeRef.current === 'follow' || modeRef.current === 'fpv') {
      document.dispatchEvent(new CustomEvent('camera-subject', { detail: subject }));
    } else if (modeRef.current === 'orbit') applyInitialCameraView();
  });

  // Interrompre la transition vers Orbit si l'utilisateur prend la main.
  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    const onStart = () => {
      if (modeTransitionRef.current?.toMode === 'orbit') {
        modeTransitionRef.current = null;
      }
    };
    ctrl.addEventListener('start', onStart);
    return () => ctrl.removeEventListener('start', onStart);
  }, []);

  // Animation de transition vers la vue Studio (Orbit).
  useFrame(() => {
    const tr = modeTransitionRef.current;
    if (!tr || tr.toMode !== 'orbit' || modeRef.current !== 'orbit') return;
    if (cameraState.isIntroRunning || cameraState.isXR || planeModeRef.current || !ctrlRef.current) return;
    if (!tr.destPos || !tr.destTarget) {
      // Transition sans destination fixe (ex. Échap) : ramener doucement le FOV.
      const cam = defaultPerspCamRef.current;
      const rawT = (performance.now() - tr.startTime) / (tr.durationSec * 1000);
      const t = Math.max(0, Math.min(1, rawT));
      const e = easeInOutCubic(t);
      if (cam.isPerspectiveCamera && tr.destFov !== undefined) {
        cam.fov = THREE.MathUtils.lerp(tr.startFov, tr.destFov, e);
        cam.updateProjectionMatrix();
      }
      camera.up.lerpVectors(tr.startUp, tmpTransitionTargetUp.current.set(0, 1, 0), e).normalize();
      if (t >= 1) modeTransitionRef.current = null;
      else invalidate();
      return;
    }
    const rawT = (performance.now() - tr.startTime) / (tr.durationSec * 1000);
    const t = Math.max(0, Math.min(1, rawT));
    const e = easeInOutCubic(t);
    const activeCam = ctrlRef.current.object || camera;
    activeCam.position.lerpVectors(tr.startPos, tr.destPos, e);
    ctrlRef.current.target.lerpVectors(tr.startTarget, tr.destTarget, e);
    activeCam.up.lerpVectors(tr.startUp, tr.destUp ?? tmpTransitionTargetUp.current.set(0, 1, 0), e).normalize();
    if (activeCam instanceof THREE.PerspectiveCamera && tr.destFov !== undefined) {
      activeCam.fov = THREE.MathUtils.lerp(tr.startFov, tr.destFov, e);
      activeCam.updateProjectionMatrix();
    }
    currentTarget.current.copy(ctrlRef.current.target);
    ctrlRef.current.update();
    if (t >= 1) {
      modeTransitionRef.current = null;
    } else {
      invalidate();
    }
  });

  // Suivi dynamique de la cible d’orbite.
  useFrame(() => {
    if (cameraState.isIntroRunning || cameraState.isXR) return;
    if (modeRef.current === 'orbit' && ctrlRef.current) {
      if (modeTransitionRef.current?.toMode === 'orbit') {
        const currentCameraTarget = useSceneStore.getState().cameraTarget;
        lastDynamicTargetPos.current = (
          currentCameraTarget !== 'studio' &&
          currentCameraTarget !== 'inventoryObjectGrid'
        )
          ? resolveTargetPosition(currentCameraTarget)
          : null;
        return;
      }
      if (ctrlRef.current.target.lengthSq() > 1) {
        currentTarget.current.copy(ctrlRef.current.target);
      }
      const currentCameraTarget = useSceneStore.getState().cameraTarget;
      if (
        currentCameraTarget !== 'studio' &&
        currentCameraTarget !== 'inventoryObjectGrid'
      ) {
        const curTarget = resolveTargetPosition(currentCameraTarget);
        if (lastDynamicTargetPos.current) {
          const dx = curTarget[0] - lastDynamicTargetPos.current[0];
          const dy = curTarget[1] - lastDynamicTargetPos.current[1];
          const dz = curTarget[2] - lastDynamicTargetPos.current[2];
          if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001 || Math.abs(dz) > 0.001) {
            ctrlRef.current.target.x += dx;
            ctrlRef.current.target.y += dy;
            ctrlRef.current.target.z += dz;
            camera.position.x += dx;
            camera.position.y += dy;
            camera.position.z += dz;
            currentTarget.current.copy(ctrlRef.current.target);
            ctrlRef.current.update();
            invalidate();
          }
        }
        lastDynamicTargetPos.current = curTarget;
      } else {
        lastDynamicTargetPos.current = null;
      }
    }
  });

  // Événements pointeur (souris, touch, molette)
  useCameraPointerEvents({
    domElement: gl.domElement,
    camera,
    modeRef,
    orbitYaw,
    orbitPitch,
    orbitDistance,
    followYaw,
    followPitch,
    dragging,
    updateFollowLook,
    invalidate,
  });

  // Raccourcis clavier et événements personnalisés (minimap, views)
  useCameraShortcuts({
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
  });

  // Boucle de rendu frame
  useCameraFrameUpdate({
    camera,
    ctrlRef,
    modeRef,
    planeModeRef,
    topFollowRef,
    // The Sims publish their own positions and remove them when they leave the scene.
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
  });

  // Frustum caméra orthographique (vue dessus)
  const hasValidSize = size.width > 0 && size.height > 0;
  const lastValidAspectRef = useRef(16 / 9);
  const aspect = hasValidSize
    ? (lastValidAspectRef.current = size.width / size.height)
    : lastValidAspectRef.current;
  const viewH = CAMERA_VIEW_HEIGHT;
  const viewW = viewH * aspect;

  // Frustum caméra orthographique (grille de personnages)
  const orthoViewH = orthoConfig.viewH;
  const orthoViewW = orthoViewH * aspect;

  // Conserver les bornes orthographiques et l'aspect perspectif exacts lors des resizes
  // (R3F updateCamera écraserait sinon top/bottom avec ±size.height/2 quand manual n'est pas actif).
  useLayoutEffect(() => {
    if (!hasValidSize) return;
    const ortho = orthoCamRef.current;
    if (ortho) {
      ortho.left = -viewW / 2;
      ortho.right = viewW / 2;
      ortho.top = viewH / 2;
      ortho.bottom = -viewH / 2;
      ortho.updateProjectionMatrix();
    }
    const persp = defaultPerspCamRef.current;
    if (persp?.isPerspectiveCamera) {
      persp.aspect = aspect;
      persp.updateProjectionMatrix();
    }
    invalidate();
  }, [hasValidSize, aspect, viewW, viewH, invalidate]);

  return (
    <>
      {/* Les commandes choisissent la caméra active. makeDefault restaurerait
          une ancienne caméra à sa désactivation, écrasant ce choix. */}
      <OrthographicCamera
        ref={orthoCamRef}
        manual
        position={mode === 'top' ? (topFollowRef.current ? [cameraState.characterX, 2000, cameraState.characterZ] : TOP_POS) : undefined}
        up={mode === 'top' ? [1, 0, 0] : [0, 1, 0]}
        left={-viewW / 2}
        right={viewW / 2}
        top={viewH / 2}
        bottom={-viewH / 2}
        near={-20000}
        far={50000}
      />

      {mode === 'iso' && (
        <OrthographicCamera
          makeDefault
          manual
          position={orthoConfig.pos}
          up={orthoConfig.up}
          left={-orthoViewW / 2}
          right={orthoViewW / 2}
          top={orthoViewH / 2}
          bottom={-orthoViewH / 2}
          near={-20000}
          far={50000}
          onUpdate={(self) => {
            self.left = -orthoViewW / 2;
            self.right = orthoViewW / 2;
            self.top = orthoViewH / 2;
            self.bottom = -orthoViewH / 2;
            self.position.set(...orthoConfig.pos);
            self.up.set(...orthoConfig.up);
            self.lookAt(...orthoConfig.target);
            self.updateProjectionMatrix();
          }}
        />
      )}

      <OrbitControls
        ref={ctrlRef}
        zoomScope="scene"
        zoomSpeed={3}
        showTargetMarker
        target={
          mode === 'iso'
            ? orthoConfig.target
            : mode === 'top'
              ? (topFollowRef.current ? undefined : TOP_TARGET)
              : undefined
        }
        autoRotate={mode === 'orbit' && cameraMovement === 'orbit'}
        autoRotateSpeed={1.8}
        enableDamping={mode !== 'follow' && mode !== 'fpv' && cameraMovement !== 'orbit'}
        dampingFactor={0.08}
        maxPolarAngle={Math.PI}
        enabled={!planeMode && !isIntroRunningState && !isDemoRunning && mode !== 'follow' && mode !== 'fpv'}
        enableRotate={!planeMode && !isIntroRunningState && !isDemoRunning && mode !== 'follow' && mode !== 'fpv'}
        enablePan={!planeMode && !isIntroRunningState && !isDemoRunning && mode !== 'follow' && mode !== 'fpv'}
        enableZoom={!planeMode && !isIntroRunningState && !isDemoRunning && mode !== 'follow' && mode !== 'fpv'}
        screenSpacePanning={mode !== 'follow'}
        mouseButtons={getOrbitMouseButtons(orbitMouseMode)}
        touches={getOrbitTouches(orbitMouseMode)}
      />
    </>
  );
}
