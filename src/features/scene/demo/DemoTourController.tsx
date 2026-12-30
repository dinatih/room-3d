import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useSceneStore } from '../store/useSceneStore';
import { cameraState } from '../cameraState';
import { resetAppIdle } from '../idleState';
import { easeInOutCubic, SKY_START_POS } from '../camera/cameraIntroTransition';
import { createSmartFollowState, solveSmartFollowCamera, type SmartFollowState } from '../camera/smartFollowCamera';
import {
  ROOM_W,
  ROOM_D,
  WALL_H,
  KITCHEN_WEST_WALL,
  KITCHEN_EAST_WALL,
  KITCHEN_SOUTH_WALL,
  BATH_WEST_WALL,
  BATH_EAST_WALL,
  BATH_NORTH_WALL,
  BATH_SOUTH_WALL,
  CORRIDOR_WEST_WALL,
  CORRIDOR_EAST_WALL,
  CORRIDOR_NORTH_WALL,
} from '../wallData';
import { DOOR_CONFIGS } from '../doorObstacles';
import { requestDoor, releaseDoor, releaseSimDoors, type DoorKey } from '../sims4/routing/doorRequests';
import { BATHTUB } from '../bathtubData';
import { TV_POSITION } from '../tvData';
import { SOFA_EAST_TRANSFORM, SOFA_WEST_TRANSFORM, DESK1_POSITIONS } from '../furniturePositions';
import { advanceToTime, restoreSimulationClock, simulationClock, useSimulationTime } from '../simulationTime';
import { useWeather, WEATHER_PHASES } from '../Weather';
import { SIM_IDS } from '../sims4/autonomy/simInfo';
import { EIFFEL_TOWER_WORLD_CENTER, EIFFEL_TOWER_WORLD_SUMMIT } from '../EiffelTowerLights';
import { DEMO_TOURS, useDemoStore, getDemoTourMeta, type DemoLighting, type DemoMode } from './demoStore';

const DEMO_DOOR_AGENT = 'demo-tour';
const STUDIO_CENTER = new THREE.Vector3(ROOM_W / 2, 75, ROOM_D / 2);
const DIORAMA_CENTER = new THREE.Vector3(ROOM_W / 2, 40, 120);
const DRONE_APPROACH_POS = new THREE.Vector3(DIORAMA_CENTER.x + 280, 320, -260);
const DIORAMA_ORBIT_START = new THREE.Vector3(
  DIORAMA_CENTER.x + Math.sin(-2.35) * 830,
  610,
  DIORAMA_CENTER.z + Math.cos(-2.35) * 830,
);
const ISO_TOP_POS = new THREE.Vector3(DIORAMA_CENTER.x, 1500, DIORAMA_CENTER.z - 52);
const EIFFEL_LOOK_BASE = new THREE.Vector3(-40, 345, -180);
const DEFAULT_PERSP_FOV = 50;
const MORNING_ORBIT_RADIUS = 215;
const DAY_MINUTE = 13 * 60 + 30;
const NIGHT_MINUTE = 23 * 60;
const WEATHER_DRY = WEATHER_PHASES[0].weather;
const WEATHER_RAIN = WEATHER_PHASES[2].weather;
const WEATHER_SNOW = WEATHER_PHASES[3].weather;

function doorMidpoint(key: DoorKey): { x: number; z: number } {
  const door = DOOR_CONFIGS[key];
  return {
    x: door.pivot.x + door.closedDir.x * (door.length / 2),
    z: door.pivot.z + door.closedDir.z * (door.length / 2),
  };
}

interface DemoSnapshot {
  cutWalls: boolean;
  hideUI: boolean;
  characterCount: number;
  cameraProjection: 'persp' | 'ortho';
  perspFov: number;
  currentHdri: string;
  eiffelSparkle: boolean;
  lampOn: boolean;
  lampWindow: boolean;
  lampGardenStrip: boolean;
  socketGarden: boolean;
  fridge: boolean;
  simMinutes: number;
  simSpeed: ReturnType<typeof useSimulationTime.getState>['speed'];
  weather: ReturnType<typeof useWeather.getState>;
}

interface WalkthroughRig {
  posCurve: THREE.CatmullRomCurve3;
  targetCurve: THREE.CatmullRomCurve3;
  glassDoor: { x: number; z: number };
  livingDoor: { x: number; z: number };
  bathDoor: { x: number; z: number };
  steps: { until: number; label: string }[];
}

function buildWalkthroughRig(): WalkthroughRig {
  const glassX = (DOOR_CONFIGS.glassLeft.pivot.x + DOOR_CONFIGS.glassRight.pivot.x) / 2;
  const livingDoor = doorMidpoint('living');
  const bathDoor = doorMidpoint('bath');
  const kitchenMidX = (KITCHEN_WEST_WALL + KITCHEN_EAST_WALL) / 2;
  const corrMidX = (CORRIDOR_WEST_WALL + CORRIDOR_EAST_WALL) / 2;
  const bathMidX = (BATH_WEST_WALL + BATH_EAST_WALL) / 2;
  const bathMidZ = (BATH_NORTH_WALL + BATH_SOUTH_WALL) / 2;
  const desk1 = DESK1_POSITIONS[0];

  const posPoints = [
    // 0. Ouverture céleste au-dessus du jardin
    new THREE.Vector3(ROOM_W / 2 - 40, 520, -680),
    new THREE.Vector3(240, 260, -490),
    // 1. Jardin, baignoire balnéo et canapés
    new THREE.Vector3(260, 155, -360),
    new THREE.Vector3(205, 130, -210),
    new THREE.Vector3(glassX, 145, -105),
    // 2. Passage baie vitrée (axe X = glassX, Y = 148 pour franchir marche + linteau)
    new THREE.Vector3(glassX, 148, -32),
    new THREE.Vector3(glassX, 148, 0),
    new THREE.Vector3(glassX, 148, 65),
    // 3. Séjour / bureaux / TV / lit
    new THREE.Vector3(195, 145, 145),
    new THREE.Vector3(220, 145, 235),
    new THREE.Vector3(155, 140, 315),
    // 4. Ouverture et vue cuisine
    new THREE.Vector3(kitchenMidX + 12, 135, 345),
    new THREE.Vector3(kitchenMidX + 10, 132, 390),
    new THREE.Vector3(kitchenMidX + 14, 130, 412),
    new THREE.Vector3(kitchenMidX + 18, 138, 355),
    // 5. Approche et passage porte séjour -> couloir
    new THREE.Vector3(livingDoor.x, 144, 340),
    new THREE.Vector3(livingDoor.x, 144, livingDoor.z),
    new THREE.Vector3(corrMidX, 142, CORRIDOR_NORTH_WALL + 48),
    // 6. Couloir -> passage porte SDB
    new THREE.Vector3(corrMidX, 142, bathDoor.z - 28),
    new THREE.Vector3(corrMidX - 4, 142, bathDoor.z),
    new THREE.Vector3(bathDoor.x, 142, bathDoor.z),
    // 7. Intérieur salle de bain : miroir / vasque / douche
    new THREE.Vector3(bathMidX + 40, 142, bathDoor.z),
    new THREE.Vector3(bathMidX + 18, 138, bathMidZ - 10),
    new THREE.Vector3(bathMidX + 40, 142, bathDoor.z),
    // 8. Retour couloir -> séjour -> baie vitrée -> vue Tour Eiffel -> ciel
    new THREE.Vector3(corrMidX, 142, CORRIDOR_NORTH_WALL + 52),
    new THREE.Vector3(livingDoor.x, 145, livingDoor.z),
    new THREE.Vector3(livingDoor.x, 150, 290),
    new THREE.Vector3(glassX, 150, 80),
    new THREE.Vector3(glassX, 152, -45),
    new THREE.Vector3(45, 345, -180),
    new THREE.Vector3(ROOM_W / 2 - 40, 520, -680),
  ];

  const targetPoints = [
    new THREE.Vector3(ROOM_W / 2, 60, -80),
    new THREE.Vector3(BATHTUB.position[0], BATHTUB.waterHeight, BATHTUB.position[2]),
    new THREE.Vector3(SOFA_WEST_TRANSFORM.x + 20, 45, SOFA_WEST_TRANSFORM.z),
    new THREE.Vector3(SOFA_EAST_TRANSFORM.x - 40, 65, SOFA_EAST_TRANSFORM.z + 20),
    new THREE.Vector3(glassX, 110, 40),
    new THREE.Vector3(glassX, 115, 110),
    new THREE.Vector3(ROOM_W / 2, 100, 190),
    new THREE.Vector3(desk1.x + 15, 95, desk1.z + 40),
    new THREE.Vector3(TV_POSITION[0], TV_POSITION[1] - 20, TV_POSITION[2] + 35),
    new THREE.Vector3(85, 75, 185),
    new THREE.Vector3(kitchenMidX, 95, KITCHEN_SOUTH_WALL - 10),
    new THREE.Vector3(kitchenMidX - 18, 96, KITCHEN_SOUTH_WALL - 20),
    new THREE.Vector3(KITCHEN_WEST_WALL + 10, 92, KITCHEN_SOUTH_WALL - 18),
    new THREE.Vector3(KITCHEN_EAST_WALL - 10, 96, KITCHEN_SOUTH_WALL - 25),
    new THREE.Vector3(livingDoor.x, 105, livingDoor.z + 40),
    new THREE.Vector3(livingDoor.x, 115, livingDoor.z + 60),
    new THREE.Vector3(corrMidX, 120, CORRIDOR_NORTH_WALL + 90),
    new THREE.Vector3(corrMidX + 10, 120, bathDoor.z),
    new THREE.Vector3(bathDoor.x - 60, 120, bathDoor.z),
    new THREE.Vector3(BATH_WEST_WALL + 20, 118, bathMidZ),
    new THREE.Vector3(BATH_WEST_WALL + 12, 115, bathMidZ),
    new THREE.Vector3(BATH_WEST_WALL + 8, 125, bathMidZ - 18),
    new THREE.Vector3(BATH_WEST_WALL + 35, 85, BATH_SOUTH_WALL + 25),
    new THREE.Vector3(corrMidX, 118, bathDoor.z - 20),
    new THREE.Vector3(livingDoor.x, 125, 290),
    new THREE.Vector3(ROOM_W / 2, 105, 160),
    new THREE.Vector3(glassX, 110, 30),
    new THREE.Vector3(glassX, 110, -110),
    new THREE.Vector3(BATHTUB.position[0], 60, -260),
    EIFFEL_TOWER_WORLD_CENTER.clone(),
    new THREE.Vector3(ROOM_W / 2, 60, -80),
  ];

  return {
    posCurve: new THREE.CatmullRomCurve3(posPoints, false, 'centripetal', 0.5),
    targetCurve: new THREE.CatmullRomCurve3(targetPoints, false, 'centripetal', 0.5),
    glassDoor: { x: glassX, z: 0 },
    livingDoor,
    bathDoor,
    steps: [
      { until: 0.08, label: 'Ciel de Paris & survol du jardin' },
      { until: 0.16, label: 'Jardin, canapés & baignoire balnéo' },
      { until: 0.23, label: 'Passage par la baie vitrée' },
      { until: 0.35, label: 'Séjour, bureaux, TV & lit' },
      { until: 0.45, label: 'Cuisine & plan de travail' },
      { until: 0.54, label: 'Couloir & éclairage d’ambiance' },
      { until: 0.68, label: 'Salle de bain, miroir & douche' },
      { until: 0.88, label: 'Sortie vers le jardin & les toits' },
      { until: 0.96, label: 'Panorama sur la Tour Eiffel' },
      { until: 1.0, label: 'Retour panoramique' },
    ],
  };
}

function getRoomLabel(x: number, z: number): string {
  if (z < 0) return 'Jardin';
  if (z <= ROOM_D) return 'Séjour';
  if (x <= KITCHEN_EAST_WALL && z <= KITCHEN_SOUTH_WALL) return 'Cuisine';
  if (x <= BATH_EAST_WALL && z > BATH_NORTH_WALL) return 'Salle de bain';
  return 'Couloir';
}

function setDoorState(key: DoorKey, open: boolean) {
  if (open) requestDoor(key, DEMO_DOOR_AGENT);
  else releaseDoor(key, DEMO_DOOR_AGENT);
}

function ensureProjection(projection: 'persp' | 'ortho') {
  const store = useSceneStore.getState();
  if (store.cameraProjection !== projection) {
    store.setCameraProjection(projection);
  }
}

function ensureParisSkyForEiffel() {
  const store = useSceneStore.getState();
  if (store.currentHdri !== 'default') store.setHdri('default');
  if (!store.layers.eiffelSparkle) store.setLayers({ eiffelSparkle: true });
}

function applyLightingPreset(preset: 'day' | 'night') {
  const store = useSceneStore.getState();
  if (preset === 'night') {
    ensureParisSkyForEiffel();
    advanceToTime(NIGHT_MINUTE);
    store.triggerAction('lamp-toggle', true);
    store.triggerAction('socket-garden-toggle', true);
    store.triggerAction('lamp-window-toggle', true);
    store.triggerAction('lamp-garden-toggle', true);
  } else {
    advanceToTime(DAY_MINUTE);
    store.triggerAction('lamp-toggle', false);
    store.triggerAction('lamp-window-toggle', false);
    store.triggerAction('lamp-garden-toggle', false);
  }
}

export function DemoTourController({
  onSetHideUI,
  getHideUI,
}: {
  onSetHideUI: (hidden: boolean) => void;
  getHideUI: () => boolean;
}) {
  const { camera, gl, controls, invalidate } = useThree();
  const demoMode = useDemoStore(state => state.demoMode);
  const demoLighting = useDemoStore(state => state.demoLighting);
  const setDemoMode = useDemoStore(state => state.setDemoMode);
  const setDemoStatus = useDemoStore(state => state.setDemoStatus);

  const rigRef = useRef<WalkthroughRig | null>(null);
  const cameraRef = useRef(camera);
  const controlsRef = useRef(controls);
  cameraRef.current = camera;
  controlsRef.current = controls;
  const elapsedRef = useRef(0);
  const loopRef = useRef(0);
  const snapshotRef = useRef<DemoSnapshot | null>(null);
  const activeModeRef = useRef<DemoMode | null>(null);
  const activeLightingRef = useRef<DemoLighting>('auto');
  const lastPhaseRef = useRef('');
  const desiredPos = useRef(new THREE.Vector3());
  const desiredTarget = useRef(new THREE.Vector3());
  const currentTarget = useRef(new THREE.Vector3(...STUDIO_CENTER));
  const droneEye = useRef(new THREE.Vector3());
  const droneForward = useRef(new THREE.Vector3());
  const dinatihFocus = useRef(new THREE.Vector3(...STUDIO_CENTER));
  const nightAppliedRef = useRef(false);
  const weatherAppliedRef = useRef<'none' | 'rain' | 'snow'>('none');
  const fridgeOpenedRef = useRef(false);
  const droneTourTriggeredRef = useRef(false);
  const morningFollowRef = useRef<SmartFollowState | null>(null);

  const restoreSnapshot = () => {
    releaseSimDoors(DEMO_DOOR_AGENT);
    const snap = snapshotRef.current;
    if (!snap) return;
    snapshotRef.current = null;
    const store = useSceneStore.getState();
    store.setLayers({ cutWalls: snap.cutWalls, eiffelSparkle: snap.eiffelSparkle });
    if (store.characterCount !== snap.characterCount) store.setCharacterCount(snap.characterCount);
    if (store.currentHdri !== snap.currentHdri) store.setHdri(snap.currentHdri);
    store.setCameraProjection(snap.cameraProjection);
    const activeCam = cameraRef.current;
    if (activeCam instanceof THREE.PerspectiveCamera && activeCam.fov !== snap.perspFov) {
      activeCam.fov = snap.perspFov;
      activeCam.updateProjectionMatrix();
    }
    store.triggerAction('lamp-toggle', snap.lampOn);
    store.triggerAction('lamp-window-toggle', snap.lampWindow);
    store.triggerAction('lamp-garden-toggle', snap.lampGardenStrip);
    store.triggerAction('socket-garden-toggle', snap.socketGarden);
    store.triggerAction('fridge', snap.fridge);
    useSimulationTime.setState({ speed: snap.simSpeed });
    restoreSimulationClock(snap.simMinutes);
    useWeather.setState({
      enabled: snap.weather.enabled,
      automatic: snap.weather.automatic,
      coverage: snap.weather.coverage,
      rain: snap.weather.rain,
      snow: snap.weather.snow,
      windSpeed: snap.weather.windSpeed,
      windDirection: snap.weather.windDirection,
    });
    onSetHideUI(snap.hideUI);
    nightAppliedRef.current = false;
    weatherAppliedRef.current = 'none';
    fridgeOpenedRef.current = false;
    droneTourTriggeredRef.current = false;
  };

  useEffect(() => {
    activeLightingRef.current = demoLighting;
    if (!demoMode || !activeModeRef.current) return;
    if (demoLighting === 'day' || demoLighting === 'night') {
      applyLightingPreset(demoLighting);
      invalidate();
    }
  }, [demoLighting, demoMode, invalidate]);

  useEffect(() => {
    if (!demoMode) {
      cameraState.isDemoRunning = false;
      if (activeModeRef.current) {
        const orbit = controlsRef.current as OrbitControlsImpl | null;
        if (orbit && 'target' in orbit) {
          orbit.target.copy(currentTarget.current);
          orbit.update();
        }
        restoreSnapshot();
        activeModeRef.current = null;
        invalidate();
      }
      return;
    }

    cameraState.skipIntro?.();
    if (cameraState.mode !== 'orbit') {
      document.dispatchEvent(new CustomEvent('camera-mode', { detail: 'reset-orbit' }));
    }
    const store = useSceneStore.getState();

    if (activeModeRef.current !== demoMode) {
      if (!snapshotRef.current) {
        const w = useWeather.getState();
        snapshotRef.current = {
          cutWalls: Boolean(store.layers.cutWalls),
          hideUI: getHideUI(),
          characterCount: store.characterCount,
          cameraProjection: store.cameraProjection,
          perspFov: cameraRef.current instanceof THREE.PerspectiveCamera ? cameraRef.current.fov : DEFAULT_PERSP_FOV,
          currentHdri: store.currentHdri,
          eiffelSparkle: Boolean(store.layers.eiffelSparkle),
          lampOn: Boolean(store.furniture.lampOn),
          lampWindow: Boolean(store.furniture.lampWindow),
          lampGardenStrip: Boolean(store.furniture.lampGardenStrip),
          socketGarden: Boolean(store.furniture.socketGarden),
          fridge: Boolean(store.furniture.fridge),
          simMinutes: simulationClock.minutes,
          simSpeed: useSimulationTime.getState().speed,
          weather: w,
        };
      } else {
        releaseSimDoors(DEMO_DOOR_AGENT);
        store.setLayers({ cutWalls: false });
        nightAppliedRef.current = false;
        weatherAppliedRef.current = 'none';
        fridgeOpenedRef.current = false;
        droneTourTriggeredRef.current = false;
      }

      activeModeRef.current = demoMode;
      morningFollowRef.current = null;
      activeLightingRef.current = useDemoStore.getState().demoLighting;
      elapsedRef.current = 0;
      loopRef.current = 0;
      lastPhaseRef.current = '';
      cameraState.isDemoRunning = true;
      onSetHideUI(true);
      resetAppIdle();

      if (activeLightingRef.current === 'day' || activeLightingRef.current === 'night') {
        applyLightingPreset(activeLightingRef.current);
      }

      if (demoMode === 'walkthrough') {
        rigRef.current ??= buildWalkthroughRig();
        ensureProjection('persp');
        ensureParisSkyForEiffel();
        store.setLayers({ cutWalls: false });
        cameraRef.current.position.copy(SKY_START_POS);
        currentTarget.current.set(ROOM_W / 2, 60, -80);
      } else if (demoMode === 'living-day') {
        ensureProjection('persp');
        ensureParisSkyForEiffel();
        store.setLayers({ cutWalls: false });
        if (activeLightingRef.current === 'auto') {
          advanceToTime(8 * 60 + 30);
        }
        useWeather.setState({ ...WEATHER_DRY, enabled: true, automatic: false });
        currentTarget.current.copy(STUDIO_CENTER);
      } else if (demoMode === 'diorama-drone') {
        ensureProjection('ortho');
        ensureParisSkyForEiffel();
        store.setLayers({ cutWalls: true });
        currentTarget.current.copy(DIORAMA_CENTER);
      } else if (demoMode === 'iso-ortho') {
        ensureProjection('ortho');
        store.setLayers({ cutWalls: false });
        currentTarget.current.copy(DIORAMA_CENTER);
      } else if (demoMode === 'dinatih-life') {
        ensureProjection('ortho');
        if (store.characterCount < 2) store.setCharacterCount(2);
        const dinatih = cameraState.positions.dinatih;
        if (dinatih) currentTarget.current.set(dinatih.x, dinatih.y + 85, dinatih.z);
        else currentTarget.current.copy(STUDIO_CENTER);
      }
    }

    const stopDemo = () => {
      if (useDemoStore.getState().demoMode !== null) {
        setDemoMode(null);
      }
    };

    const dom = gl.domElement;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') stopDemo();
    };
    dom.addEventListener('pointerdown', stopDemo);
    dom.addEventListener('wheel', stopDemo, { passive: true });
    dom.addEventListener('touchstart', stopDemo, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    invalidate();

    return () => {
      dom.removeEventListener('pointerdown', stopDemo);
      dom.removeEventListener('wheel', stopDemo);
      dom.removeEventListener('touchstart', stopDemo);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [demoMode, gl, invalidate, setDemoMode, onSetHideUI, getHideUI]);

  useEffect(() => () => {
    cameraState.isDemoRunning = false;
    restoreSnapshot();
  }, []);

  useFrame((_, rawDelta) => {
    const mode = activeModeRef.current;
    if (!mode || !cameraState.isSceneLaunched) return;

    const delta = Math.min(rawDelta, 0.08);
    const meta = getDemoTourMeta(mode);
    const lighting = activeLightingRef.current;
    const isAutoCycle = lighting === 'auto';
    elapsedRef.current += delta;
    resetAppIdle();

    if (elapsedRef.current >= meta.durationSec) {
      const currentIdx = DEMO_TOURS.findIndex(tour => tour.id === mode);
      const nextTour = DEMO_TOURS[(currentIdx + 1) % DEMO_TOURS.length];
      elapsedRef.current = 0;
      activeModeRef.current = null;
      setDemoMode(nextTour.id);
      return;
    }

    const t = elapsedRef.current / meta.durationSec;
    let stepLabel = meta.label;
    let directPose = false;
    let smartFollowPose = false;
    let desiredFov = DEFAULT_PERSP_FOV;
    let desiredOrthoZoom = 1;

    if (mode === 'walkthrough') {
      ensureProjection('persp');
      const rig = (rigRef.current ??= buildWalkthroughRig());
      const u = easeInOutCubic(Math.min(1, t));
      rig.posCurve.getPoint(u, desiredPos.current);
      rig.targetCurve.getPoint(u, desiredTarget.current);
      stepLabel = rig.steps.find(step => t <= step.until)?.label ?? meta.label;
      if (t > 0.88 && t <= 0.96) desiredFov = 34;

      const cam = desiredPos.current;
      const near = (door: { x: number; z: number }, dist: number) => Math.hypot(cam.x - door.x, cam.z - door.z) < dist;
      setDoorState('glassRight', near(rig.glassDoor, 145) && cam.y < DOOR_CONFIGS.glassRight.yMax);
      setDoorState('living', near(rig.livingDoor, 120));
      setDoorState('bath', near(rig.bathDoor, 120));

      const inKitchen = cam.x < KITCHEN_EAST_WALL + 20 && cam.z > ROOM_D - 40 && cam.z < KITCHEN_SOUTH_WALL;
      if (inKitchen !== fridgeOpenedRef.current) {
        fridgeOpenedRef.current = inKitchen;
        useSceneStore.getState().triggerAction('fridge', inKitchen);
      }
    } else if (mode === 'living-day') {
      ensureProjection('persp');
      const s = elapsedRef.current;

      if (s < 20) {
        stepLabel = isAutoCycle ? 'Matin (08h30) · Séjour & Sims' : 'Séjour & Sims';
        const p = s / 20;
        const angle = -0.6 + p * 1.15;
        const sim = SIM_IDS.find(id => cameraState.positions[id]);
        const view = sim ? cameraState.subjectViews[sim] : null;
        const focus = desiredTarget.current;
        const height = 165 - p * 18;
        const layers = useSceneStore.getState().layers;
        if (view && (layers.smartFollowCamera ?? true)) {
          focus.copy(view.eyes);
          const pitch = Math.atan2(height - focus.y, MORNING_ORBIT_RADIUS);
          const distance = Math.hypot(MORNING_ORBIT_RADIUS, height - focus.y);
          const follow = (morningFollowRef.current ??= createSmartFollowState(pitch, distance));
          // Le solveur attend un lacet orienté du point de vue vers le Sim.
          const solved = solveSmartFollowCamera(
            view.head ?? focus, view.hips ?? focus, focus, angle + Math.PI,
            pitch, distance, follow, delta, false, layers,
          );
          const radius = Math.cos(solved.pitch) * solved.distance;
          desiredPos.current.set(
            focus.x + Math.sin(angle) * radius,
            Math.max(15, focus.y + Math.sin(solved.pitch) * solved.distance),
            focus.z + Math.cos(angle) * radius,
          );
          smartFollowPose = true;
        } else {
          morningFollowRef.current = null;
          if (sim) {
            const pos = cameraState.positions[sim];
            focus.set(pos.x, pos.y + 110, pos.z);
          } else {
            focus.copy(STUDIO_CENTER);
          }
          desiredPos.current.set(
            focus.x + Math.sin(angle) * MORNING_ORBIT_RADIUS, height, focus.z + Math.cos(angle) * MORNING_ORBIT_RADIUS,
          );
        }
        if (lastPhaseRef.current !== 'morning') {
          lastPhaseRef.current = 'morning';
          useWeather.setState({ ...WEATHER_DRY, enabled: true, automatic: false });
          if (isAutoCycle) {
            advanceToTime(8 * 60 + 30);
            const store = useSceneStore.getState();
            store.triggerAction('lamp-window-toggle', false);
            store.triggerAction('lamp-garden-toggle', false);
          }
        }
      } else if (s < 38) {
        stepLabel = isAutoCycle ? 'Matinée (11h00) · Cuisine' : 'Cuisine & vie domestique';
        const p = (s - 20) / 18;
        const kitchenMidX = (KITCHEN_WEST_WALL + KITCHEN_EAST_WALL) / 2;
        desiredPos.current.set(kitchenMidX + 42 - p * 45, 145, 315 + p * 52);
        desiredTarget.current.set(kitchenMidX - 10, 96, KITCHEN_SOUTH_WALL - 15);
        if (lastPhaseRef.current !== 'kitchen') {
          lastPhaseRef.current = 'kitchen';
          if (isAutoCycle) advanceToTime(11 * 60);
        }
      } else if (s < 56) {
        stepLabel = isAutoCycle ? 'Midi (12h30) · Ushiro & robots' : 'Jardin · Ushiro & robots';
        const p = (s - 38) / 18;
        if (p < 0.5) {
          const dog = cameraState.positions.shiba;
          const focusX = dog?.x ?? 180;
          const focusZ = dog?.z ?? -120;
          const a = p * 2 * Math.PI * 0.65 - 0.8;
          desiredPos.current.set(focusX + Math.sin(a) * 145, 88, focusZ + Math.cos(a) * 145);
          desiredTarget.current.set(focusX, 34, focusZ);
        } else {
          const q = (p - 0.5) * 2;
          const a = 0.7 - q * 1.4;
          desiredPos.current.set(250 + Math.sin(a) * 290, 140, -500 + Math.cos(a) * 260);
          desiredTarget.current.set(250, 48, -500);
        }
        if (lastPhaseRef.current !== 'garden') {
          lastPhaseRef.current = 'garden';
          if (isAutoCycle) advanceToTime(12 * 60 + 30);
        }
      } else if (s < 74) {
        stepLabel = isAutoCycle ? 'Après-midi (17h30) · Black Hornet' : 'Vol du Black Hornet';
        const p = (s - 56) / 18;
        const drone = cameraState.positions.drone;
        if (drone) {
          const yaw = (drone.yaw ?? 0) + Math.PI * 0.15;
          desiredPos.current.set(drone.x - Math.sin(yaw) * 85, Math.min(WALL_H - 18, Math.max(70, drone.y + 28)), drone.z - Math.cos(yaw) * 85);
          desiredTarget.current.set(drone.x, drone.y, drone.z);
        } else {
          const a = p * Math.PI;
          desiredPos.current.set(ROOM_W / 2 + Math.sin(a) * 280, 160, -180 + Math.cos(a) * 210);
          desiredTarget.current.set(ROOM_W / 2, 100, 10);
        }
        if (lastPhaseRef.current !== 'afternoon') {
          lastPhaseRef.current = 'afternoon';
          if (isAutoCycle) advanceToTime(17 * 60 + 30);
        }
      } else if (s < 90) {
        stepLabel = lighting === 'day' ? 'Tour Eiffel & horizon de Paris' : 'Nuit (23h00) · Tour Eiffel scintillante';
        const p = (s - 74) / 16;
        if (!nightAppliedRef.current) {
          nightAppliedRef.current = true;
          lastPhaseRef.current = 'eiffel';
          if (isAutoCycle) applyLightingPreset('night');
        }
        desiredFov = 32;
        desiredPos.current.set(EIFFEL_LOOK_BASE.x + p * 120, EIFFEL_LOOK_BASE.y + Math.sin(p * Math.PI) * 28, EIFFEL_LOOK_BASE.z + p * 260);
        desiredTarget.current.lerpVectors(EIFFEL_TOWER_WORLD_CENTER, EIFFEL_TOWER_WORLD_SUMMIT, Math.sin(p * Math.PI) * 0.45);
      } else if (s < 104) {
        stepLabel = lighting === 'day' ? 'Vue façade & jardin' : 'Nuit · Paris illuminé & bandeaux LED';
        const p = (s - 90) / 14;
        const a = -0.35 + p * 0.9;
        desiredPos.current.set(ROOM_W / 2 + Math.sin(a) * 430, 145 + p * 45, -390 + Math.cos(a) * 80);
        desiredTarget.current.set(ROOM_W / 2, 115, 160);
      } else {
        const useSnow = loopRef.current % 2 === 1;
        stepLabel = useSnow ? 'Neige au jardin · Traces au sol' : 'Pluie au jardin · Reflets';
        const targetWeather = useSnow ? 'snow' : 'rain';
        if (weatherAppliedRef.current !== targetWeather) {
          weatherAppliedRef.current = targetWeather;
          lastPhaseRef.current = targetWeather;
          useWeather.setState({ ...(useSnow ? WEATHER_SNOW : WEATHER_RAIN), enabled: true, automatic: false });
        }
        const p = (s - 104) / 16;
        const a = 0.55 - p * 0.95;
        desiredPos.current.set(ROOM_W / 2 + Math.sin(a) * 320, 112, -260 + Math.cos(a) * 160);
        desiredTarget.current.set(BATHTUB.position[0] + 55, 65, -40);
      }
    } else if (mode === 'diorama-drone') {
      const s = elapsedRef.current;
      const store = useSceneStore.getState();

      if (s < 24) {
        stepLabel = 'Maquette Ortho · Coupe Magazine 1,35 m';
        ensureProjection('ortho');
        desiredOrthoZoom = 1.08;
        if (!store.layers.cutWalls) store.setLayers({ cutWalls: true });
        const p = s / 24;
        const angle = -2.35 + p * Math.PI * 1.15;
        const radius = 830;
        desiredPos.current.set(DIORAMA_CENTER.x + Math.sin(angle) * radius, 610, DIORAMA_CENTER.z + Math.cos(angle) * radius);
        desiredTarget.current.copy(DIORAMA_CENTER);
      } else if (s < 30) {
        stepLabel = 'Connexion au drone Black Hornet…';
        ensureProjection('persp');
        if (store.layers.cutWalls) store.setLayers({ cutWalls: false });
        if (!droneTourTriggeredRef.current) {
          droneTourTriggeredRef.current = true;
          document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: 'drone-patrol-all' } }));
        }
        const p = easeInOutCubic((s - 24) / 6);
        const view = cameraState.subjectViews.drone;
        if (view) {
          droneEye.current.set(view.eyes.x, view.eyes.y, view.eyes.z);
          droneForward.current.set(view.forward.x, view.forward.y, view.forward.z).normalize();
          desiredPos.current.lerpVectors(DRONE_APPROACH_POS, droneEye.current, p);
          desiredTarget.current.copy(droneEye.current).addScaledVector(droneForward.current, 140);
        } else {
          desiredPos.current.set(ROOM_W / 2, 165, -240);
          desiredTarget.current.copy(STUDIO_CENTER);
        }
      } else if (s < 70) {
        stepLabel = 'Patrouille embarquée · Black Hornet';
        ensureProjection('persp');
        const view = cameraState.subjectViews.drone;
        if (view) {
          directPose = true;
          droneEye.current.set(view.eyes.x, view.eyes.y, view.eyes.z);
          droneForward.current.set(view.forward.x, view.forward.y, view.forward.z).normalize();
          desiredPos.current.copy(droneEye.current);
          desiredTarget.current.copy(droneEye.current).addScaledVector(droneForward.current, 160);
        } else {
          const p = (s - 30) / 40;
          const a = p * Math.PI * 1.4;
          desiredPos.current.set(ROOM_W / 2 + Math.sin(a) * 320, 175, ROOM_D / 2 + Math.cos(a) * 320);
          desiredTarget.current.copy(STUDIO_CENTER);
        }
      } else {
        stepLabel = 'Sortie panoramique · Vue Tour Eiffel';
        ensureProjection('persp');
        desiredFov = 36;
        const p = easeInOutCubic((s - 70) / 15);
        const view = cameraState.subjectViews.drone;
        const from = view
          ? droneEye.current.set(view.eyes.x, view.eyes.y, view.eyes.z)
          : droneEye.current.set(ROOM_W / 2, 175, -180);
        desiredPos.current.lerpVectors(from, EIFFEL_LOOK_BASE, Math.min(1, p * 1.15));
        desiredTarget.current.lerpVectors(STUDIO_CENTER, EIFFEL_TOWER_WORLD_CENTER, p);
      }
    } else if (mode === 'iso-ortho') {
      ensureProjection('ortho');
      const s = elapsedRef.current;
      const store = useSceneStore.getState();

      if (s < 22) {
        stepLabel = 'Vue isométrique 45° · Ensemble studio & jardin';
        if (store.layers.cutWalls) store.setLayers({ cutWalls: false });
        const p = s / 22;
        const angle = -2.35 + p * Math.PI * 1.1;
        const dist = 1150;
        desiredOrthoZoom = 0.92 + p * 0.14;
        desiredPos.current.set(DIORAMA_CENTER.x + Math.sin(angle) * dist, dist * Math.sin(Math.PI / 4), DIORAMA_CENTER.z + Math.cos(angle) * dist);
        desiredTarget.current.copy(DIORAMA_CENTER);
      } else if (s < 42) {
        stepLabel = 'Vue isométrique 45° · Coupe Magazine 1,35 m';
        if (!store.layers.cutWalls) store.setLayers({ cutWalls: true });
        const p = (s - 22) / 20;
        const angle = 1.1 + p * Math.PI * 0.85;
        const dist = 1050;
        desiredOrthoZoom = 1.28;
        desiredPos.current.set(STUDIO_CENTER.x + Math.sin(angle) * dist, dist * Math.sin(Math.PI / 4), STUDIO_CENTER.z + Math.cos(angle) * dist);
        desiredTarget.current.copy(STUDIO_CENTER).setY(35);
      } else if (s < 58) {
        stepLabel = 'Plongée orthographique 60° · Pièces intérieures';
        if (!store.layers.cutWalls) store.setLayers({ cutWalls: true });
        const p = (s - 42) / 16;
        const angle = 3.77 + p * Math.PI * 0.7;
        const horiz = 1000 * Math.cos(Math.PI / 3);
        const vert = 1000 * Math.sin(Math.PI / 3);
        desiredOrthoZoom = 1.42;
        desiredPos.current.set(STUDIO_CENTER.x + Math.sin(angle) * horiz, vert, STUDIO_CENTER.z + 80 + Math.cos(angle) * horiz);
        desiredTarget.current.set(STUDIO_CENTER.x, 30, STUDIO_CENTER.z + 80);
      } else if (s < 70) {
        stepLabel = 'Plan orthographique du dessus (Top)';
        if (!store.layers.cutWalls) store.setLayers({ cutWalls: true });
        const p = easeInOutCubic((s - 58) / 12);
        desiredOrthoZoom = 1.04 + Math.sin(p * Math.PI) * 0.14;
        // 88° au lieu de 90° pour préserver l'orientation `up = (0, 1, 0)` sans saut gimbal.
        desiredPos.current.copy(ISO_TOP_POS);
        desiredTarget.current.copy(DIORAMA_CENTER);
      } else {
        stepLabel = 'Retour isométrique Nord-Ouest 45°';
        if (store.layers.cutWalls) store.setLayers({ cutWalls: false });
        const p = easeInOutCubic((s - 70) / 10);
        desiredOrthoZoom = 0.92;
        desiredPos.current.lerpVectors(ISO_TOP_POS, DIORAMA_ORBIT_START, p);
        desiredTarget.current.copy(DIORAMA_CENTER);
      }
    } else if (mode === 'dinatih-life') {
      ensureProjection('ortho');
      const s = elapsedRef.current;
      const store = useSceneStore.getState();
      if (store.characterCount < 2) store.setCharacterCount(2);

      const dinatih = cameraState.positions.dinatih;
      if (dinatih) {
        dinatihFocus.current.set(dinatih.x, dinatih.y + 85, dinatih.z);
      } else {
        dinatihFocus.current.copy(STUDIO_CENTER);
      }
      const room = dinatih ? getRoomLabel(dinatih.x, dinatih.z) : 'Chargement…';
      const inside = !dinatih || dinatih.z >= 0;

      if (s < 25) {
        stepLabel = `Iso 45° · Dinatih (${room})`;
        if (Boolean(store.layers.cutWalls) !== inside) store.setLayers({ cutWalls: inside });
        const p = s / 25;
        const angle = -2.35 + p * Math.PI * 0.9;
        const dist = 1000;
        desiredOrthoZoom = 1.55;
        desiredPos.current.set(
          dinatihFocus.current.x + Math.sin(angle) * dist,
          dinatihFocus.current.y + dist * Math.sin(Math.PI / 4),
          dinatihFocus.current.z + Math.cos(angle) * dist,
        );
        desiredTarget.current.copy(dinatihFocus.current);
      } else if (s < 45) {
        stepLabel = `Plongée 60° · Dinatih (${room})`;
        if (Boolean(store.layers.cutWalls) !== inside) store.setLayers({ cutWalls: inside });
        const p = (s - 25) / 20;
        const angle = 0.48 + p * Math.PI * 0.8;
        const dist = 950;
        const horiz = dist * Math.cos(Math.PI / 3);
        const vert = dist * Math.sin(Math.PI / 3);
        desiredOrthoZoom = 1.72;
        desiredPos.current.set(
          dinatihFocus.current.x + Math.sin(angle) * horiz,
          dinatihFocus.current.y + vert,
          dinatihFocus.current.z + Math.cos(angle) * horiz,
        );
        desiredTarget.current.copy(dinatihFocus.current);
      } else if (s < 60) {
        stepLabel = `Plan Top · Dinatih (${room})`;
        if (Boolean(store.layers.cutWalls) !== inside) store.setLayers({ cutWalls: inside });
        const p = easeInOutCubic((s - 45) / 15);
        desiredOrthoZoom = 1.32 + Math.sin(p * Math.PI) * 0.16;
        // 88° pour garder `up = (0, 1, 0)` sans saut gimbal.
        desiredPos.current.set(dinatihFocus.current.x, 1500, dinatihFocus.current.z - 52);
        desiredTarget.current.copy(dinatihFocus.current).setY(35);
      } else if (s < 80) {
        stepLabel = `Vue d'ensemble Iso 45° · Autour de Dinatih (${room})`;
        if (Boolean(store.layers.cutWalls) !== inside) store.setLayers({ cutWalls: inside });
        const p = (s - 60) / 20;
        const angle = 3.0 + p * Math.PI * 0.95;
        const dist = 1100;
        desiredOrthoZoom = 1.15;
        desiredPos.current.set(
          dinatihFocus.current.x + Math.sin(angle) * dist,
          dinatihFocus.current.y + dist * Math.sin(Math.PI / 4),
          dinatihFocus.current.z + Math.cos(angle) * dist,
        );
        desiredTarget.current.copy(dinatihFocus.current).setY(55);
      } else {
        stepLabel = `Iso 45° · Dinatih (${room})`;
        if (Boolean(store.layers.cutWalls) !== inside) store.setLayers({ cutWalls: inside });
        const p = easeInOutCubic((s - 80) / 10);
        const angle = THREE.MathUtils.lerp(3.0 + Math.PI * 0.95, 2 * Math.PI - 2.35, p);
        const dist = 1000;
        desiredOrthoZoom = THREE.MathUtils.lerp(1.15, 1.55, p);
        desiredPos.current.set(
          dinatihFocus.current.x + Math.sin(angle) * dist,
          dinatihFocus.current.y + dist * Math.sin(Math.PI / 4),
          dinatihFocus.current.z + Math.cos(angle) * dist,
        );
        desiredTarget.current.copy(dinatihFocus.current);
      }
    }

    if (smartFollowPose) {
      // L'interpolation cartésienne pourrait retraverser l'obstacle évité par le solveur.
      camera.position.copy(desiredPos.current);
      currentTarget.current.copy(desiredTarget.current);
    } else {
      const posAlpha = 1 - Math.exp(-delta * (directPose ? 10 : 2.8));
      const targetAlpha = 1 - Math.exp(-delta * (directPose ? 12 : 3.5));
      camera.position.lerp(desiredPos.current, posAlpha);
      currentTarget.current.lerp(desiredTarget.current, targetAlpha);
    }
    camera.up.set(0, 1, 0);
    camera.lookAt(currentTarget.current);

    if (camera instanceof THREE.PerspectiveCamera) {
      if (Math.abs(camera.fov - desiredFov) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, desiredFov, 1 - Math.exp(-delta * 3));
        camera.updateProjectionMatrix();
      }
    } else if (camera instanceof THREE.OrthographicCamera) {
      if (Math.abs(camera.zoom - desiredOrthoZoom) > 0.002) {
        camera.zoom = THREE.MathUtils.lerp(camera.zoom, desiredOrthoZoom, 1 - Math.exp(-delta * 3));
        camera.updateProjectionMatrix();
      }
    }

    cameraState.camX = camera.position.x;
    cameraState.camZ = camera.position.z;
    cameraState.onUpdate?.();
    setDemoStatus(stepLabel, t);
    invalidate();
  });

  return null;
}
