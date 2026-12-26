import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useShallow } from 'zustand/react/shallow';
import * as THREE from 'three';
import { useGLTFClone } from '../useGLTFClone';
import { glbLocalBBox } from '../glbUtils';
import { getObjectActionIds } from '../objectActions';
import { useFurnitureToggles } from '../utils/useFurnitureToggles';
import { useSceneStore } from '../store/useSceneStore';
import { lifeClock, useSimulationTime } from '../simulationTime';
import { isHomeAssistantLinked, useHomeAssistant } from '../../home-assistant/connection';
import { applianceValue, entityAvailable } from '../../home-assistant/appliances';
import {
  CECOTEC_HA_ACTION_IDS,
  CECOTEC_HA_CONTROLS,
  CECOTEC_HEATER_ACTION_IDS,
  CECOTEC_HEATER_CONTROLS,
  CECOTEC_MODE_LABELS,
  type CecotecClockSource,
  type CecotecMode,
} from '../../home-assistant/cecotecHeater';
import { LED_CANVAS_H, LED_CANVAS_W, renderCecotecLed } from './cecotecLedDisplay';
import type { SceneItemProps } from '@shared/types';

const GLB = '/items/cecotec-readywarm-5350/cecotec-readywarm-5350.glb';

// Flap hinge angles (radians around +X: positive rotates bottom front edge DOWN & FORWARD)
const FLAP_CLOSED_RAD = 0;
const FLAP_FIXED_RAD = THREE.MathUtils.degToRad(28);
const FLAP_OSC_MIN_RAD = THREE.MathUtils.degToRad(14);
const FLAP_OSC_MAX_RAD = THREE.MathUtils.degToRad(48);
const FLAP_OSC_SPEED = 1.1; // rad/s (~5.7 s full swing cycle)
const FLAP_LERP_SPEED = 3.2;

/** Return Monday=0 .. Sunday=6 day index from JS Date.getDay(). */
function jsDayToMondayIndex(jsDay: number): number {
  return (jsDay + 6) % 7;
}

export function CecotecReadywarm5350({
  onSize,
  actionState = {},
  isPreview = false,
}: Partial<Omit<SceneItemProps, 'item'>>) {
  const { scene } = useGLTFClone(GLB);
  const { invalidate } = useThree();

  const local = useFurnitureToggles(CECOTEC_HEATER_ACTION_IDS);
  const simMinute = useSimulationTime(s => s.minute);

  const haSnapshot = useHomeAssistant(useShallow(s => [
    isHomeAssistantLinked(s),
    s.status === 'connected',
    s.entities['climate.readywarm_5350'],
    s.entities['sensor.salle_de_bain_temperature'],
    s.entities['sensor.salle_de_bain_humidite'],
    ...CECOTEC_HA_ACTION_IDS.map(id => s.entities[CECOTEC_HA_CONTROLS[id].entity]),
  ] as const));

  const haLinked = haSnapshot[0];
  const haConnected = haSnapshot[1];
  const haClimate = haSnapshot[2];
  const haTempSensor = haSnapshot[3];
  const haHumSensor = haSnapshot[4];
  const remote = !isPreview && haLinked;

  const values = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const id of CECOTEC_HEATER_ACTION_IDS) {
      if (isPreview) {
        out[id] = actionState[id] ?? CECOTEC_HEATER_CONTROLS[id].initialValue;
      } else if (remote && id in CECOTEC_HA_CONTROLS) {
        const idx = CECOTEC_HA_ACTION_IDS.indexOf(id as keyof typeof CECOTEC_HA_CONTROLS);
        out[id] = applianceValue(id as keyof typeof CECOTEC_HA_CONTROLS, haSnapshot[idx + 5] as any)
          ?? local[id]
          ?? CECOTEC_HEATER_CONTROLS[id].initialValue;
      } else {
        out[id] = local[id] ?? CECOTEC_HEATER_CONTROLS[id].initialValue;
      }
    }
    return out;
  }, [isPreview, actionState, remote, local, haSnapshot]);

  const switchOn = values.cecotecSwitch !== false;
  const powerOn = switchOn && values.cecotecPower === true;
  const mode = (values.cecotecMode as CecotecMode) ?? 'max';
  const targetTemp = Number(values.cecotecTemperature ?? 23);
  const oscillation = values.cecotecOscillation === true;
  const timer = String(values.cecotecTimer ?? 'Off');
  const windowOpen = values.cecotecWindowOpen === true;
  const childLock = values.cecotecChildLock === true;
  const weeklySchedule = values.cecotecWeeklySchedule === true;
  const clockSource = (values.cecotecClockSource as CecotecClockSource) ?? 'real';
  const localRoomTemp = Number(values.cecotecRoomTemp ?? 21);
  const wifiLocal = values.cecotecWifi !== false;

  // Real room temperature from Home Assistant (climate current_temperature or bathroom sensor)
  const haRoomTemp = useMemo(() => {
    if (!remote) return null;
    if (entityAvailable(haClimate) && typeof haClimate!.attributes.current_temperature === 'number') {
      return haClimate!.attributes.current_temperature;
    }
    if (entityAvailable(haTempSensor) && Number.isFinite(Number(haTempSensor!.state))) {
      return Number(haTempSensor!.state);
    }
    return null;
  }, [remote, haClimate, haTempSensor]);

  const roomTemp = haRoomTemp ?? localRoomTemp;
  const humidity = remote && entityAvailable(haHumSensor) ? haHumSensor!.state : null;
  const wifiConnected = remote ? haConnected : wifiLocal;

  // Effective heating state (Auto mode matches official Cecotec manual thermostat rule)
  const isHeating = useMemo(() => {
    if (!powerOn) return false;
    if (mode === 'fan') return false;
    if (mode === 'auto') return roomTemp < targetTemp;
    return true;
  }, [powerOn, mode, roomTemp, targetTemp]);

  const heatingLevel: 'off' | 'eco' | 'max' = useMemo(() => {
    if (!isHeating) return 'off';
    if (mode === 'eco') return 'eco';
    if (mode === 'auto') return targetTemp - roomTemp >= 4 ? 'max' : 'eco';
    return 'max';
  }, [isHeating, mode, roomTemp, targetTemp]);

  // Real-time wall clock tick (1 s interval for blinking colon + exact minute updates)
  const [realTick, setRealTick] = useState(() => new Date());
  useEffect(() => {
    if (clockSource !== 'real') return;
    const id = window.setInterval(() => setRealTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [clockSource]);

  // Flash target temperature (ST) for 3 seconds when user changes it (real Cecotec behavior)
  const prevTargetRef = useRef(targetTemp);
  const [showTargetTemp, setShowTargetTemp] = useState(false);
  useEffect(() => {
    if (prevTargetRef.current === targetTemp) return;
    prevTargetRef.current = targetTemp;
    setShowTargetTemp(true);
    const id = window.setTimeout(() => setShowTargetTemp(false), 3000);
    return () => window.clearTimeout(id);
  }, [targetTemp]);

  // Local countdown timer (1h..12h) when not controlled by HA
  useEffect(() => {
    if (isPreview || remote || !powerOn || timer === 'Off') return;
    const hours = Number(timer.replace('h', ''));
    if (!Number.isFinite(hours) || hours <= 0) return;
    const timeout = window.setTimeout(() => {
      useSceneStore.getState().triggerAction('cecotecPower', false, 'user');
    }, hours * 3600 * 1000);
    return () => window.clearTimeout(timeout);
  }, [isPreview, remote, powerOn, timer]);

  // Live CanvasTextures for front glass panel (created once per mounted instance)
  const textures = useMemo(() => {
    const albCanvas = document.createElement('canvas');
    albCanvas.width = LED_CANVAS_W;
    albCanvas.height = LED_CANVAS_H;
    const emCanvas = document.createElement('canvas');
    emCanvas.width = LED_CANVAS_W;
    emCanvas.height = LED_CANVAS_H;
    const albCtx = albCanvas.getContext('2d')!;
    const emCtx = emCanvas.getContext('2d')!;

    const albTex = new THREE.CanvasTexture(albCanvas);
    albTex.colorSpace = THREE.SRGBColorSpace;
    albTex.flipY = false;
    albTex.anisotropy = 4;

    const emTex = new THREE.CanvasTexture(emCanvas);
    emTex.colorSpace = THREE.SRGBColorSpace;
    emTex.flipY = false;
    emTex.anisotropy = 4;

    return { albCanvas, emCanvas, albCtx, emCtx, albTex, emTex };
  }, []);

  useEffect(() => () => {
    textures.albTex.dispose();
    textures.emTex.dispose();
  }, [textures]);

  const flapRef = useRef<THREE.Object3D | null>(null);
  const ptcMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const oscPhaseRef = useRef(0);

  // Locate animated parts and bind live CanvasTextures
  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    const flap = scene.getObjectByName('Bottom_Outlet_Flap');
    if (flap) flapRef.current = flap;

    const frontMesh = scene.getObjectByName('Front_Panel') as THREE.Mesh | undefined;
    if (frontMesh?.isMesh) {
      const mat = (frontMesh.material as THREE.MeshStandardMaterial).clone();
      mat.map = textures.albTex;
      mat.emissiveMap = textures.emTex;
      mat.emissive = new THREE.Color('#ffffff');
      mat.emissiveIntensity = 1.9;
      mat.needsUpdate = true;
      frontMesh.material = mat;
    }

    const ptcMesh = scene.getObjectByName('Bottom_PTC_Core') as THREE.Mesh | undefined;
    if (ptcMesh?.isMesh) {
      const mat = (ptcMesh.material as THREE.MeshStandardMaterial).clone();
      ptcMesh.material = mat;
      ptcMatRef.current = mat;
    }

    scene.scale.setScalar(100);
    const box = glbLocalBBox(scene);
    scene.position.set(
      -(box.min.x + box.max.x) / 2,
      -box.min.y,
      -(box.min.z + box.max.z) / 2,
    );
    scene.userData.sceneItemRoot = scene.userData.skipMerge = true;
    onSize?.(box.getSize(new THREE.Vector3()));
  }, [scene, textures, onSize]);

  // Compute displayed clock (real system clock OR virtual scene clock)
  const simClock = useMemo(() => lifeClock(simMinute), [simMinute]);
  const clockDisplay = useMemo(() => {
    if (clockSource === 'virtual') {
      const [hh, mm] = simClock.time.split(':').map(Number);
      return {
        hour: hh,
        minute: mm,
        dayIndex: (simClock.day - 1) % 7,
        colonVisible: true,
        label: `${simClock.time} (virt.)`,
      };
    }
    const hh = realTick.getHours();
    const mm = realTick.getMinutes();
    return {
      hour: hh,
      minute: mm,
      dayIndex: jsDayToMondayIndex(realTick.getDay()),
      colonVisible: realTick.getSeconds() % 2 === 0,
      label: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} (réel)`,
    };
  }, [clockSource, simClock, realTick]);

  // Redraw LED CanvasTextures whenever state or displayed clock changes
  useEffect(() => {
    renderCecotecLed(textures.albCtx, textures.emCtx, {
      switchOn,
      powerOn,
      mode,
      oscillation,
      roomTemp,
      targetTemp,
      showTargetTemp,
      hour: clockDisplay.hour,
      minute: clockDisplay.minute,
      dayIndex: clockDisplay.dayIndex,
      colonVisible: clockDisplay.colonVisible,
      timer,
      windowOpen,
      childLock,
      weeklySchedule,
      wifiConnected,
      isHeating,
    });
    textures.albTex.needsUpdate = true;
    textures.emTex.needsUpdate = true;

    if (ptcMatRef.current) {
      if (heatingLevel === 'max') {
        ptcMatRef.current.emissive.set('#ff6b1a');
        ptcMatRef.current.emissiveIntensity = 1.1;
      } else if (heatingLevel === 'eco') {
        ptcMatRef.current.emissive.set('#ff8830');
        ptcMatRef.current.emissiveIntensity = 0.45;
      } else {
        ptcMatRef.current.emissive.set('#000000');
        ptcMatRef.current.emissiveIntensity = 0;
      }
    }
    invalidate();
  }, [
    textures,
    switchOn,
    powerOn,
    mode,
    oscillation,
    roomTemp,
    targetTemp,
    showTargetTemp,
    clockDisplay,
    timer,
    windowOpen,
    childLock,
    weeklySchedule,
    wifiConnected,
    isHeating,
    heatingLevel,
    invalidate,
  ]);

  // Smoothly animate lower oscillating flap every frame while moving or oscillating
  useFrame((_, dt) => {
    const flap = flapRef.current;
    if (!flap) return;
    const clampedDt = Math.min(dt, 0.1);
    let targetAngle = FLAP_CLOSED_RAD;
    if (powerOn) {
      if (oscillation && !(isPreview && actionState.previewPaused)) {
        oscPhaseRef.current += clampedDt * FLAP_OSC_SPEED;
        const s = 0.5 - 0.5 * Math.cos(oscPhaseRef.current);
        targetAngle = THREE.MathUtils.lerp(FLAP_OSC_MIN_RAD, FLAP_OSC_MAX_RAD, s);
      } else {
        targetAngle = FLAP_FIXED_RAD;
      }
    }
    const diff = targetAngle - flap.rotation.x;
    if (Math.abs(diff) > 0.0008) {
      flap.rotation.x += diff * Math.min(1, clampedDt * FLAP_LERP_SPEED);
      invalidate();
    } else if (powerOn && oscillation && !(isPreview && actionState.previewPaused)) {
      invalidate();
    }
  });

  const statusText = !switchOn
    ? 'Coupé (interrupteur O)'
    : !powerOn
      ? `Veille · RT ${roomTemp.toFixed(1).replace('.0', '')} °C · ${clockDisplay.label}`
      : `${CECOTEC_MODE_LABELS[mode]} · RT ${roomTemp.toFixed(1).replace('.0', '')} °C / ST ${targetTemp} °C · ${clockDisplay.label}${oscillation ? ' · Osc.' : ''}${humidity !== null ? ` · ${humidity}%` : ''}`;

  return (
    <group
      userData={{
        skipMerge: true,
        pieMenu: {
          label: `ReadyWarm 5350 · ${statusText}`,
          actions: getObjectActionIds('cecotec-readywarm-5350'),
        },
      }}
    >
      <primitive object={scene} />
    </group>
  );
}
