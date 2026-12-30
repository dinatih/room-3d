/**
 * PaperPlaneGame.tsx — Contrôleur R3F du jeu d'avion en papier dans le studio.
 *
 * Boucle : aim (visée + puissance) -> flying (planeur + anneaux + cibles + courants)
 *          -> landing (atterrissage piste) -> finished | crashed (respawn rapide).
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { cameraState } from '../cameraState';
import { CategoryLayerGroup } from '../sceneLayer';
import { LAYER_AIRCRAFT } from '../config';
import { useSceneStore } from '../store/useSceneStore';
import { AIRPERFORMER_POSITIONS } from '../furniturePositions';
import { positionState } from '../positionState';
import { glassShutterState, doorCollisionState } from '../doorObstacles';
import { getActiveAirCurrents, sampleWind } from './airCurrents';
import { getCourseById, PAPER_PLANE_COURSES } from './courses';
import {
  COMBO_MAX,
  COMBO_WINDOW_SEC,
  RING_BASE_POINTS,
  evaluateLanding,
  finalizeGameResult,
  loadBestRecords,
  saveBestRecord,
  segmentHitsTarget,
  segmentPassesThroughRing,
} from './gameEngine';
import {
  GROUND_CONTACT_Y,
  PLANE_RADIUS_CM,
  applyCaptureBoost,
  computeYawFromQuat,
  createGliderState,
  launchSpeedFromPower,
  simulateLaunchPreview,
  stepGlider,
} from './gliderPhysics';
import { PaperPlaneAudio } from './paperPlaneAudio';
import { paperPlaneInput, resetPaperPlaneInput } from './paperPlaneInput';
import { PaperPlaneModel } from './PaperPlaneModel';
import { CourseVisuals, type ConfettiBurstEvent } from './CourseVisuals';
import { captureLiveCollisionSnapshot, checkStudioCollision, clampToSkyDome, isPointInSlab } from './studioCollisions';
import { LANDING_STRIPS } from '../LandingStrips';
import { CEILING_Y } from '../building/roofData';
import {
  COLLISION_LABELS,
  type BestRecord,
  type GamePhase,
  type GameResult,
  type PaperColorKey,
  type PaperPlaneSnapshot,
  type PaperViewMode,
  type Vec3,
} from './types';

const CAM_FOLLOW_OFFSET = new THREE.Vector3(0, 26, 78);
const CAM_FOLLOW_LOOK = new THREE.Vector3(0, -2, -75);
const CAM_LERP = 0.16;
const CHARACTER_EYE_OFFSET = 2;
const CHARACTER_CAMERA_NEAR = 0.1;
const SNAPSHOT_INTERVAL_SEC = 0.08;
const MAX_SUBSTEP_DIST = PLANE_RADIUS_CM * 0.7;

function buildIntroCurve(course: typeof PAPER_PLANE_COURSES[number]): THREE.CatmullRomCurve3 {
  const clampIndoorY = (x: number, y: number, z: number) =>
    isPointInSlab(x, z) ? Math.min(y, CEILING_Y - 26) : y;

  const pts: THREE.Vector3[] = [];
  const [sx, sy, sz] = course.spawnPos;
  pts.push(new THREE.Vector3(sx, clampIndoorY(sx, sy + 24, sz + 55), sz + 55));
  for (const ring of course.rings) {
    const [rx, ry, rz] = ring.pos;
    pts.push(new THREE.Vector3(rx, clampIndoorY(rx, ry + 18, rz), rz));
  }
  const strip = LANDING_STRIPS[course.recommendedStripIndex] ?? LANDING_STRIPS[0];
  pts.push(new THREE.Vector3(strip.cx, clampIndoorY(strip.cx, 78, strip.cz), strip.cz));
  return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.45);
}

function introDurationSec(course: typeof PAPER_PLANE_COURSES[number]): number {
  return THREE.MathUtils.clamp(2.4 + course.rings.length * 0.45, 3.8, 6.2);
}

export interface PaperPlaneGameController {
  launch: () => void;
  restart: () => void;
  skipIntro: () => void;
  replayIntro: () => void;
  cycleView: () => void;
  selectCourse: (courseId: string) => void;
  nextCourse: () => void;
  setPaperColor: (color: PaperColorKey) => void;
  setLaunchPower: (power: number) => void;
  toggleMute: () => void;
  openGlassDoor: () => void;
  exit: () => void;
}

interface PaperPlaneGameProps {
  onExit: () => void;
  onSnapshot: (snapshot: PaperPlaneSnapshot) => void;
  controllerRef: React.MutableRefObject<PaperPlaneGameController | null>;
}

export function PaperPlaneGame({ onExit, onSnapshot, controllerRef }: PaperPlaneGameProps) {
  const { camera, invalidate } = useThree();
  const originalNear = useRef(camera.near);
  const planeRef = useRef<THREE.Group>(null!);
  const audioRef = useRef<PaperPlaneAudio | null>(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;

  // États réactifs pour le rendu 3D des visuels (changent rarement).
  const [courseId, setCourseId] = useState<string>(PAPER_PLANE_COURSES[0].id);
  const [paperColor, setPaperColorState] = useState<PaperColorKey>('cream');
  const [phase, setPhase] = useState<GamePhase>('aim');
  const [nextRingIndex, setNextRingIndex] = useState(0);
  const [hitTargetIds, setHitTargetIds] = useState<ReadonlySet<string>>(() => new Set());
  const [confettiBurst, setConfettiBurst] = useState<ConfettiBurstEvent | null>(null);
  const [previewPoints, setPreviewPoints] = useState<readonly Vec3[] | null>(null);

  const course = useMemo(() => getCourseById(courseId), [courseId]);
  const courseRef = useRef(course);
  courseRef.current = course;

  // État mutable haute fréquence (sans re-render React).
  const simRef = useRef({
    phase: 'aim' as GamePhase,
    viewMode: 'follow' as PaperViewMode,
    glider: createGliderState(course.spawnPos, course.spawnYaw, course.spawnPitch),
    aimYaw: course.spawnYaw,
    aimPitch: course.spawnPitch,
    launchPower: paperPlaneInput.launchPower,
    elapsedSec: 0,
    score: 0,
    ringScore: 0,
    targetScore: 0,
    combo: 1,
    comboTimer: 0,
    nextRingIndex: 0,
    hitTargets: new Set<string>(),
    crashKind: null as PaperPlaneSnapshot['crashKind'],
    crashReason: null as string | null,
    result: null as GameResult | null,
    bestRecords: {} as Record<string, BestRecord>,
    landedOrbit: 0,
    shake: 0,
    inAirCurrent: null as PaperPlaneSnapshot['inAirCurrent'],
    lastSnapshotAt: 0,
    burstId: 0,
    muted: paperPlaneInput.muted,
    activeHint: null as string | null,
    lastPreviewSig: '',
    introElapsed: 0,
    introDuration: introDurationSec(course),
    introCurve: buildIntroCurve(course),
  });

  const keys = useRef(new Set<string>());
  const _va = useRef(new THREE.Vector3());
  const _vb = useRef(new THREE.Vector3());
  const _prevPos = useRef(new THREE.Vector3());
  const _wind = useRef<Vec3>({ x: 0, y: 0, z: 0 });
  const _euler = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));

  // Abonnements ciblés pour recalculer les courants d'air des appareils domotiques.
  const airPerformerPower = useSceneStore(s => s.extraStates.airPerformerPower === true);
  const airPerformerSpeed = useSceneStore(s => Number(s.extraStates.airPerformerSpeed ?? 5));
  const cecotecPower = useSceneStore(s => s.extraStates.cecotecPower === true);
  const cecotecSwitch = useSceneStore(s => s.extraStates.cecotecSwitch !== false);
  const cecotecMode = useSceneStore(s => String(s.extraStates.cecotecMode ?? 'max'));
  const eastGlassOpen = useSceneStore(s => s.extraStates.eastGlassDoor === true);
  const leftGlassOpen = useSceneStore(s => s.extraStates.glassDoorV2LeftOpen === true);
  const glassShutterPos = useSceneStore(s => Number(s.furniture.glassDoorV2ShutterPos ?? 0));

  const airCurrents = useMemo(() => {
    const posIdx = positionState['airperformer-position']?.idx ?? 0;
    const ap = AIRPERFORMER_POSITIONS[posIdx] ?? AIRPERFORMER_POSITIONS[0];
    return getActiveAirCurrents({
      airPerformerPos: ap,
      airPerformerPower,
      airPerformerSpeed,
      cecotecPower,
      cecotecSwitch,
      cecotecMode,
      glassOpen: eastGlassOpen || leftGlassOpen,
      glassShutterClearHeight: glassShutterState.clearHeight,
      outdoorThermals: course.outdoorThermals,
    });
  }, [airPerformerPower, airPerformerSpeed, cecotecPower, cecotecSwitch, cecotecMode, eastGlassOpen, leftGlassOpen, glassShutterPos, course.outdoorThermals]);

  const airCurrentsRef = useRef(airCurrents);
  airCurrentsRef.current = airCurrents;

  const isGlassBlocked = useCallback(() => {
    const c = courseRef.current;
    if (!c.rings.some(r => r.requiresGlassDoor)) return false;
    const doorClosed = doorCollisionState.glassLeft.angle < 1.1 && doorCollisionState.glassRight.angle < 1.1;
    const shutterClosed = glassShutterState.clearHeight < 155;
    return doorClosed || shutterClosed;
  }, []);

  const emitSnapshot = useCallback((force = false) => {
    const s = simRef.current;
    const c = courseRef.current;
    const now = performance.now() / 1000;
    if (!force && now - s.lastSnapshotAt < SNAPSHOT_INTERVAL_SEC) return;
    s.lastSnapshotAt = now;
    onSnapshotRef.current({
      phase: s.phase,
      viewMode: s.viewMode,
      courseId: c.id,
      paperColor,
      speedKmh: s.phase === 'flying' || s.phase === 'landing' ? s.glider.speed * 0.036 : 0,
      altitudeM: Math.max(0, s.glider.pos.y / 100),
      elapsedSec: s.elapsedSec,
      score: s.score,
      combo: s.combo,
      ringsPassed: s.nextRingIndex,
      totalRings: c.rings.length,
      targetsHit: s.hitTargets.size,
      totalTargets: c.targets.length,
      stalling: s.phase === 'flying' && s.glider.stalling,
      inAirCurrent: s.phase === 'flying' ? s.inAirCurrent : null,
      launchPower: s.launchPower,
      aimYawDeg: Math.round(THREE.MathUtils.radToDeg(s.aimYaw)),
      aimPitchDeg: Math.round(THREE.MathUtils.radToDeg(s.aimPitch)),
      glassBlocked: isGlassBlocked(),
      muted: s.muted,
      crashReason: s.crashReason,
      crashKind: s.crashKind,
      result: s.result,
      bestRecord: s.bestRecords[c.id] ?? null,
      activeHint: s.activeHint,
      introProgress: s.phase === 'intro' ? THREE.MathUtils.clamp(s.introElapsed / s.introDuration, 0, 1) : 1,
    });
  }, [isGlassBlocked, paperColor]);

  const emitBurst = useCallback((pos: Vec3, color: string) => {
    simRef.current.burstId += 1;
    setConfettiBurst({ id: simRef.current.burstId, pos: { x: pos.x, y: pos.y, z: pos.z }, color });
  }, []);

  const resetRun = useCallback((targetCourse = courseRef.current, withIntro = false) => {
    const s = simRef.current;
    const nextPhase: GamePhase = withIntro ? 'intro' : 'aim';
    s.phase = nextPhase;
    s.aimYaw = targetCourse.spawnYaw;
    s.aimPitch = targetCourse.spawnPitch;
    s.glider = createGliderState(
      targetCourse.spawnPos,
      s.aimYaw,
      s.aimPitch,
      launchSpeedFromPower(s.launchPower),
    );
    s.elapsedSec = 0;
    s.score = 0;
    s.ringScore = 0;
    s.targetScore = 0;
    s.combo = 1;
    s.comboTimer = 0;
    s.nextRingIndex = 0;
    s.hitTargets = new Set();
    s.crashKind = null;
    s.crashReason = null;
    s.result = null;
    s.landedOrbit = 0;
    s.shake = 0;
    s.inAirCurrent = null;
    s.activeHint = null;
    s.lastPreviewSig = '';
    s.introElapsed = 0;
    s.introDuration = introDurationSec(targetCourse);
    s.introCurve = buildIntroCurve(targetCourse);
    resetPaperPlaneInput();
    cameraState.planeViewMode = nextPhase;
    cameraState.planeLaunched = false;
    cameraState.planeSpeed = 0;
    cameraState.planeSkyContact = false;
    setPhase(nextPhase);
    setNextRingIndex(0);
    setHitTargetIds(new Set());
    if (withIntro) {
      setPreviewPoints(null);
      s.introCurve.getPointAt(0, camera.position);
      s.introCurve.getPointAt(0.12, _vb.current);
      camera.lookAt(_vb.current);
    }
    audioRef.current?.updateWind(0, false, false);
    emitSnapshot(true);
    invalidate();
  }, [emitSnapshot, invalidate]);

  const skipIntro = useCallback(() => {
    const s = simRef.current;
    if (s.phase !== 'intro') return;
    s.phase = 'aim';
    s.lastPreviewSig = '';
    cameraState.planeViewMode = 'aim';
    setPhase('aim');
    emitSnapshot(true);
    invalidate();
  }, [emitSnapshot, invalidate]);

  const replayIntro = useCallback(() => {
    const s = simRef.current;
    if (s.phase !== 'aim') return;
    s.phase = 'intro';
    s.introElapsed = 0;
    s.introDuration = introDurationSec(courseRef.current);
    s.introCurve = buildIntroCurve(courseRef.current);
    cameraState.planeViewMode = 'intro';
    setPhase('intro');
    setPreviewPoints(null);
    s.introCurve.getPointAt(0, camera.position);
    s.introCurve.getPointAt(0.12, _vb.current);
    camera.lookAt(_vb.current);
    emitSnapshot(true);
    invalidate();
  }, [emitSnapshot, invalidate]);

  const launch = useCallback(() => {
    const s = simRef.current;
    if (s.phase !== 'aim') return;
    s.phase = 'flying';
    s.glider = createGliderState(
      courseRef.current.spawnPos,
      s.aimYaw,
      s.aimPitch,
      launchSpeedFromPower(s.launchPower),
    );
    s.elapsedSec = 0;
    s.activeHint = null;
    cameraState.planeLaunched = true;
    cameraState.planeViewMode = s.viewMode;
    setPhase('flying');
    setPreviewPoints(null);
    audioRef.current?.playLaunch();
    emitSnapshot(true);
    invalidate();
  }, [emitSnapshot, invalidate]);

  const cycleView = useCallback(() => {
    const s = simRef.current;
    const modes: PaperViewMode[] = ['follow', 'cockpit', 'character'];
    const idx = modes.indexOf(s.viewMode);
    s.viewMode = modes[(idx + 1) % modes.length];
    if (s.phase === 'flying') cameraState.planeViewMode = s.viewMode;
    emitSnapshot(true);
    invalidate();
  }, [emitSnapshot, invalidate]);

  const selectCourse = useCallback((id: string) => {
    const next = getCourseById(id);
    setCourseId(next.id);
    courseRef.current = next;
    resetRun(next, true);
  }, [resetRun]);

  const nextCourse = useCallback(() => {
    const idx = PAPER_PLANE_COURSES.findIndex(c => c.id === courseRef.current.id);
    const next = PAPER_PLANE_COURSES[(idx + 1) % PAPER_PLANE_COURSES.length];
    selectCourse(next.id);
  }, [selectCourse]);

  const setPaperColor = useCallback((color: PaperColorKey) => {
    setPaperColorState(color);
    invalidate();
  }, [invalidate]);

  const setLaunchPower = useCallback((power: number) => {
    const clamped = THREE.MathUtils.clamp(power, 0, 1);
    simRef.current.launchPower = clamped;
    paperPlaneInput.launchPower = clamped;
    simRef.current.lastPreviewSig = '';
    emitSnapshot(true);
    invalidate();
  }, [emitSnapshot, invalidate]);

  const toggleMute = useCallback(() => {
    const next = !simRef.current.muted;
    simRef.current.muted = next;
    paperPlaneInput.muted = next;
    audioRef.current?.setMuted(next);
    emitSnapshot(true);
  }, [emitSnapshot]);

  const openGlassDoor = useCallback(() => {
    const store = useSceneStore.getState();
    store.triggerAction('eastGlassDoor', true);
    store.triggerAction('glassDoorV2LeftOpen', true);
    if (store.furniture.glassDoorV2ShutterPos !== 0) {
      useSceneStore.setState(prev => ({
        furniture: { ...prev.furniture, glassDoorV2ShutterPos: 0 },
      }));
    }
    invalidate();
    window.setTimeout(() => emitSnapshot(true), 250);
  }, [emitSnapshot, invalidate]);

  useEffect(() => {
    controllerRef.current = {
      launch,
      restart: () => resetRun(courseRef.current, false),
      skipIntro,
      replayIntro,
      cycleView,
      selectCourse,
      nextCourse,
      setPaperColor,
      setLaunchPower,
      toggleMute,
      openGlassDoor,
      exit: () => onExitRef.current(),
    };
    return () => {
      controllerRef.current = null;
    };
  }, [controllerRef, launch, resetRun, skipIntro, replayIntro, cycleView, selectCourse, nextCourse, setPaperColor, setLaunchPower, toggleMute, openGlassDoor]);

  // Initialisation audio, records, caméra, pistes et clavier.
  useEffect(() => {
    const prevStrips = cameraState.landingStripsVisible;
    cameraState.mode = 'plane';
    cameraState.landingStripsVisible = true;
    camera.up.set(0, 1, 0);
    simRef.current.bestRecords = loadBestRecords();
    const audio = new PaperPlaneAudio();
    audio.setMuted(simRef.current.muted);
    audioRef.current = audio;
    resetRun(courseRef.current, true);

    const onDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.altKey) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      const isTextField = Boolean(
        target && (
          target.isContentEditable ||
          target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range')
        ),
      );
      if (isTextField) return;
      const isRangeFocused = target?.tagName === 'INPUT' && (target as HTMLInputElement).type === 'range';
      const isSelectFocused = target?.tagName === 'SELECT';
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') { e.preventDefault(); onExitRef.current(); return; }
      if (k === 'r') { e.preventDefault(); if (!e.repeat) resetRun(); return; }
      if (k === 'm') { e.preventDefault(); if (!e.repeat) toggleMute(); return; }
      if (k === 'c') { e.preventDefault(); if (!e.repeat) cycleView(); return; }
      if (e.key === 'Tab') { e.preventDefault(); if (!e.repeat) nextCourse(); return; }

      const currentPhase = simRef.current.phase;
      if (currentPhase === 'intro' && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        if (isRangeFocused || isSelectFocused) target?.blur();
        if (!e.repeat) skipIntro();
        return;
      }
      if (currentPhase === 'aim' && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        if (isRangeFocused || isSelectFocused) target?.blur();
        if (!e.repeat) launch();
        return;
      }
      if (currentPhase === 'aim' && (e.key === '+' || e.key === '=' || e.key === '-')) {
        e.preventDefault();
        const step = e.key === '-' ? -0.05 : 0.05;
        setLaunchPower(simRef.current.launchPower + step);
        return;
      }
      if ((currentPhase === 'crashed' || currentPhase === 'finished') && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        if (!e.repeat) resetRun();
        return;
      }
      if (isRangeFocused || isSelectFocused) return;
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        keys.current.add(k);
        e.preventDefault();
        invalidate();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      keys.current.delete(e.key.toLowerCase());
    };
    const clearKeys = () => keys.current.clear();
    const onVisibility = () => { if (document.hidden) clearKeys(); };

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', onVisibility);
      audio.dispose();
      audioRef.current = null;
      camera.up.set(0, 1, 0);
      camera.near = originalNear.current;
      camera.updateProjectionMatrix();
      cameraState.mode = 'orbit';
      cameraState.planeViewMode = 'aim';
      cameraState.planeLaunched = false;
      cameraState.planeSpeed = 0;
      cameraState.planeSkyContact = false;
      cameraState.landingStripsVisible = prevStrips;
      keys.current.clear();
      resetPaperPlaneInput();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invalidate]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const s = simRef.current;
    const c = courseRef.current;
    const k = keys.current;
    s.shake = Math.max(0, s.shake - dt * 2.8);

    // ── Phase INTRO : survol cinématique de présentation du parcours ──────
    if (s.phase === 'intro') {
      s.introElapsed += dt;
      const rawT = THREE.MathUtils.clamp(s.introElapsed / s.introDuration, 0, 1);
      // Courbe de progression douce (démarrage et freinage fluides).
      const easedT = rawT * rawT * (3 - 2 * rawT);

      _euler.current.set(s.aimPitch, s.aimYaw, 0, 'YXZ');
      s.glider.pos.set(c.spawnPos[0], c.spawnPos[1], c.spawnPos[2]);
      s.glider.quat.setFromEuler(_euler.current);
      planeRef.current?.position.copy(s.glider.pos);
      planeRef.current?.quaternion.copy(s.glider.quat);

      if (rawT < 1) {
        s.introCurve.getPointAt(easedT, _va.current);
        const lookT = Math.min(1, easedT + 0.12);
        s.introCurve.getPointAt(lookT, _vb.current);
        if (lookT >= 1) {
          const strip = LANDING_STRIPS[c.recommendedStripIndex] ?? LANDING_STRIPS[0];
          _vb.current.set(strip.cx, 12, strip.cz);
        }
        camera.position.lerp(_va.current, 1 - Math.pow(1 - 0.18, dt * 60));
        camera.up.set(0, 1, 0);
        camera.lookAt(_vb.current);
        cameraState.planeX = s.glider.pos.x;
        cameraState.planeZ = s.glider.pos.z;
        cameraState.planeYaw = s.aimYaw;
        cameraState.onUpdate?.();
        emitSnapshot(false);
        invalidate();
        return;
      }

      skipIntro();
      return;
    }

    // ── Phase AIM : réglage de l'angle et courbe de prévision ──────────────
    if (s.phase === 'aim') {
      const yawInput = (k.has('a') || k.has('arrowleft') ? 1 : 0) - (k.has('d') || k.has('arrowright') ? 1 : 0) + paperPlaneInput.aimYawDelta;
      const pitchInput = (k.has('s') || k.has('arrowdown') ? 1 : 0) - (k.has('w') || k.has('arrowup') ? 1 : 0) + paperPlaneInput.aimPitchDelta;
      if (yawInput !== 0) s.aimYaw = THREE.MathUtils.clamp(s.aimYaw + yawInput * 1.15 * dt, c.spawnYaw - 0.9, c.spawnYaw + 0.9);
      if (pitchInput !== 0) s.aimPitch = THREE.MathUtils.clamp(s.aimPitch + pitchInput * 0.85 * dt, -0.35, 0.52);

      _euler.current.set(s.aimPitch, s.aimYaw, 0, 'YXZ');
      s.glider.pos.set(c.spawnPos[0], c.spawnPos[1], c.spawnPos[2]);
      s.glider.quat.setFromEuler(_euler.current);

      const sig = `${c.id}:${s.aimYaw.toFixed(2)}:${s.aimPitch.toFixed(2)}:${s.launchPower.toFixed(2)}:${airCurrentsRef.current.length}`;
      if (sig !== s.lastPreviewSig) {
        s.lastPreviewSig = sig;
        const pts = simulateLaunchPreview(
          c.spawnPos,
          s.aimYaw,
          s.aimPitch,
          s.launchPower,
          p => sampleWind(airCurrentsRef.current, p, _wind.current).wind,
          28,
          0.055,
        );
        setPreviewPoints(pts);
      }

      planeRef.current?.position.copy(s.glider.pos);
      planeRef.current?.quaternion.copy(s.glider.quat);

      // Caméra placée légèrement derrière et au-dessus dans l'axe de visée.
      _va.current.set(0, 22, 82).applyQuaternion(s.glider.quat).add(s.glider.pos);
      _vb.current.set(0, 0, -90).applyQuaternion(s.glider.quat).add(s.glider.pos);
      camera.position.lerp(_va.current, 1 - Math.pow(1 - 0.14, dt * 60));
      camera.up.set(0, 1, 0);
      camera.lookAt(_vb.current);

      cameraState.planeX = s.glider.pos.x;
      cameraState.planeZ = s.glider.pos.z;
      cameraState.planeYaw = s.aimYaw;
      cameraState.onUpdate?.();
      emitSnapshot(false);
      invalidate();
      return;
    }

    // ── Phases CRASHED / FINISHED : orbite douce autour du point final ────
    if (s.phase === 'crashed' || s.phase === 'finished') {
      s.landedOrbit += dt * 0.35;
      const r = s.phase === 'crashed' ? 75 : 105;
      const h = s.phase === 'crashed' ? 38 : 52;
      _va.current.set(
        s.glider.pos.x + Math.cos(s.landedOrbit) * r,
        Math.max(25, s.glider.pos.y + h),
        s.glider.pos.z + Math.sin(s.landedOrbit) * r,
      );
      camera.position.lerp(_va.current, 1 - Math.pow(1 - 0.08, dt * 60));
      if (s.shake > 0.01) {
        camera.position.x += (Math.random() - 0.5) * s.shake * 5;
        camera.position.y += (Math.random() - 0.5) * s.shake * 5;
      }
      camera.up.set(0, 1, 0);
      camera.lookAt(s.glider.pos);
      audioRef.current?.updateWind(0, false, false);
      cameraState.onUpdate?.();
      invalidate();
      return;
    }

    // ── Phase FLYING : physique, courants, anneaux, cibles, collisions ────
    s.elapsedSec += dt;
    if (s.combo > 1) {
      s.comboTimer -= dt;
      if (s.comboTimer <= 0) {
        s.combo = 1;
        s.comboTimer = 0;
      }
    }

    let pitchIn = paperPlaneInput.pitch;
    let rollIn = paperPlaneInput.roll;
    if (k.has('w') || k.has('arrowup')) pitchIn -= 1;
    if (k.has('s') || k.has('arrowdown')) pitchIn += 1;
    if (k.has('a') || k.has('arrowleft')) rollIn += 1;
    if (k.has('d') || k.has('arrowright')) rollIn -= 1;

    const collisionSnapshot = captureLiveCollisionSnapshot();
    const expectedStepDist = Math.max(s.glider.speed * dt, 1);
    const substeps = Math.max(1, Math.min(6, Math.ceil(expectedStepDist / MAX_SUBSTEP_DIST)));
    const subDt = dt / substeps;
    let crashed = false;
    let skyContact = false;

    for (let step = 0; step < substeps; step++) {
      _prevPos.current.copy(s.glider.pos);
      const { wind, kind } = sampleWind(airCurrentsRef.current, s.glider.pos, _wind.current);
      s.inAirCurrent = kind;
      stepGlider(s.glider, { pitch: pitchIn, roll: rollIn }, subDt, wind);

      if (clampToSkyDome(s.glider.pos, PLANE_RADIUS_CM)) {
        skyContact = true;
      }

      // 1. Anneau actif (segment-disque : zéro tunnel même à haute vitesse).
      const activeRing = c.rings[s.nextRingIndex];
      if (activeRing && segmentPassesThroughRing(_prevPos.current, s.glider.pos, activeRing)) {
        const gain = RING_BASE_POINTS * s.combo;
        s.ringScore += gain;
        s.score += gain;
        s.nextRingIndex += 1;
        s.combo = Math.min(COMBO_MAX, s.combo + 1);
        s.comboTimer = COMBO_WINDOW_SEC;
        s.shake = Math.max(s.shake, 0.25);
        applyCaptureBoost(s.glider);
        audioRef.current?.playRing(s.combo);
        emitBurst(s.glider.pos, '#f59e0b');
        setNextRingIndex(s.nextRingIndex);
        if (s.nextRingIndex >= c.rings.length) {
          s.activeHint = 'Pose-toi sur une piste d’atterrissage !';
        }
        emitSnapshot(true);
      }

      // 2. Cibles bonus.
      for (const target of c.targets) {
        if (s.hitTargets.has(target.id)) continue;
        if (segmentHitsTarget(_prevPos.current, s.glider.pos, target, PLANE_RADIUS_CM)) {
          s.hitTargets.add(target.id);
          const gain = target.points * s.combo;
          s.targetScore += gain;
          s.score += gain;
          s.combo = Math.min(COMBO_MAX, s.combo + 1);
          s.comboTimer = COMBO_WINDOW_SEC;
          applyCaptureBoost(s.glider, 35);
          audioRef.current?.playTarget(s.combo);
          emitBurst({ x: target.pos[0], y: target.pos[1], z: target.pos[2] }, '#ef4444');
          setHitTargetIds(new Set(s.hitTargets));
          emitSnapshot(true);
        }
      }

      // 3. Collisions réelles studio.
      const hit = checkStudioCollision(_prevPos.current, s.glider.pos, collisionSnapshot, PLANE_RADIUS_CM);
      if (hit) {
        if (hit.kind === 'floor') {
          const yaw = computeYawFromQuat(s.glider.quat);
          const landing = evaluateLanding(hit.point, yaw, s.glider.verticalSpeed);
          if (landing && s.nextRingIndex >= 1) {
            s.glider.pos.set(hit.point.x, GROUND_CONTACT_Y, hit.point.z);
            _euler.current.set(0, yaw, 0, 'YXZ');
            s.glider.quat.setFromEuler(_euler.current);
            const result = finalizeGameResult(
              c,
              {
                ringScore: s.ringScore,
                targetScore: s.targetScore,
                ringsPassed: s.nextRingIndex,
                targetsHit: s.hitTargets.size,
                elapsedSec: s.elapsedSec,
                landing,
              },
              s.bestRecords[c.id] ?? null,
            );
            s.score = result.score;
            s.result = result;
            s.bestRecords[c.id] = result.bestRecord;
            saveBestRecord(c.id, result.bestRecord);
            s.phase = 'finished';
            cameraState.planeViewMode = 'finished';
            setPhase('finished');
            audioRef.current?.playLanding(landing.grade);
            emitBurst(hit.point, '#22c55e');
            emitSnapshot(true);
            crashed = true;
            break;
          }
        }
        // Crash !
        s.glider.pos.set(hit.point.x, Math.max(GROUND_CONTACT_Y, hit.point.y), hit.point.z);
        s.crashKind = hit.kind;
        s.crashReason = hit.label || COLLISION_LABELS[hit.kind];
        s.phase = 'crashed';
        s.shake = 1.0;
        cameraState.planeViewMode = 'crashed';
        setPhase('crashed');
        audioRef.current?.playCrash();
        emitBurst(hit.point, '#f87171');
        emitSnapshot(true);
        crashed = true;
        break;
      }
    }

    cameraState.planeSkyContact = skyContact;
    const yaw = computeYawFromQuat(s.glider.quat);
    cameraState.planeSpeed = crashed ? 0 : s.glider.speed;
    cameraState.planeX = s.glider.pos.x;
    cameraState.planeZ = s.glider.pos.z;
    cameraState.planeYaw = yaw;

    planeRef.current?.position.copy(s.glider.pos);
    planeRef.current?.quaternion.copy(s.glider.quat);

    audioRef.current?.updateWind(s.glider.speed, s.inAirCurrent !== null, !crashed && s.phase === 'flying');

    // ── Caméra ─────────────────────────────────────────────────────────────
    const vm = s.viewMode;
    const eyes = cameraState.activeEyesPos;
    const headForward = cameraState.activeHeadForward;
    const near = vm === 'cockpit' || vm === 'character' ? CHARACTER_CAMERA_NEAR : originalNear.current;
    if (camera.near !== near) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }

    if (vm === 'follow' || (vm === 'character' && (!eyes || !headForward))) {
      _va.current.copy(CAM_FOLLOW_OFFSET).applyQuaternion(s.glider.quat).add(s.glider.pos);
      camera.position.lerp(_va.current, 1 - Math.pow(1 - CAM_LERP, dt * 60));
      if (s.shake > 0.01) {
        camera.position.x += (Math.random() - 0.5) * s.shake * 3.5;
        camera.position.y += (Math.random() - 0.5) * s.shake * 3.5;
      }
      _vb.current.copy(CAM_FOLLOW_LOOK).applyQuaternion(s.glider.quat).add(s.glider.pos);
      camera.up.set(0, 1, 0).applyQuaternion(s.glider.quat);
      camera.lookAt(_vb.current);
    } else if (vm === 'cockpit') {
      const cockpit = planeRef.current?.getObjectByName('paper-plane-cockpit');
      if (cockpit) cockpit.getWorldPosition(camera.position);
      else camera.position.copy(s.glider.pos);
      camera.quaternion.copy(s.glider.quat);
    } else if (vm === 'character' && eyes && headForward) {
      _va.current.set(headForward.x, headForward.y, headForward.z).normalize();
      camera.position.set(eyes.x, eyes.y, eyes.z).addScaledVector(_va.current, CHARACTER_EYE_OFFSET);
      const headUp = cameraState.activeHeadUp;
      if (headUp) camera.up.set(headUp.x, headUp.y, headUp.z).normalize();
      camera.lookAt(s.glider.pos);
    }

    cameraState.camX = camera.position.x;
    cameraState.camZ = camera.position.z;
    cameraState.camRY = yaw;
    cameraState.onUpdate?.();
    emitSnapshot(false);
    invalidate();
  });

  return (
    <group name="paper-plane-game-root">
      <CategoryLayerGroup layer={LAYER_AIRCRAFT} register={false}>
        <Suspense fallback={null}>
          <PaperPlaneModel
            planeRef={planeRef}
            colorKey={paperColor}
            crashed={phase === 'crashed'}
            trailActive={phase === 'flying'}
          />
        </Suspense>
      </CategoryLayerGroup>
      <CourseVisuals
        course={course}
        nextRingIndex={nextRingIndex}
        hitTargetIds={hitTargetIds}
        airCurrents={airCurrents}
        previewPoints={phase === 'aim' ? previewPoints : null}
        confettiBurst={confettiBurst}
      />
    </group>
  );
}
