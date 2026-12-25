/**
 * Scooter.tsx — Trottinette électrique Xiaomi Electric Scooter 5 Pro
 * (GLB items/xiaomi-scooter5-pro/xiaomi-scooter5-pro.glb).
 * Dimensions officielles : 119,2 × 58,6 × 127,1 cm (base au sol Y=0).
 * Écran LED dynamique (CanvasTexture), phare/feu stop/clignotants, suspensions,
 * pliage, béquille, sonnette & bip clignotants Web Audio.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { removeGlbLines, glbLocalBBox } from '@features/scene/glbUtils';
import { getObjectActionIds } from '@features/scene/objectActions';
import { useFurnitureToggles } from '@features/scene/utils/useFurnitureToggles';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import type { SceneItemProps } from '@shared/types';

export const SCOOTER_GLB_PATH = 'items/xiaomi-scooter5-pro/xiaomi-scooter5-pro.glb';
export const SCOOTER_HEIGHT_CM = 127.1;
export const SCOOTER_STEERING_ANGLE = -Math.PI / 3;
const SCOOTER_ACTION_IDS = [...getObjectActionIds('scooter')];
const WHEEL_RADIUS_M = 0.127;

const MODE_MAX_KMH: Record<string, number> = {
  pedestrian: 6,
  standard: 20,
  sport: 25,
};

type ScooterProps = Partial<Omit<SceneItemProps, 'item'>> & {
  steeringAngle?: number;
  onWheels?: (front: THREE.Vector3[], rear: THREE.Vector3[]) => void;
};

// ---------------------------------------------------------------------------
// Web Audio synthesizer (metallic Xiaomi bell + turn signal beep)
// ---------------------------------------------------------------------------
let sharedAudioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playBellSound() {
  const ctx = getAudioCtx();
  if (!ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  const freqs = [2680, 2694, 5360];
  const gains = [0.16, 0.12, 0.06];
  freqs.forEach((f, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gains[idx], now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (idx === 2 ? 0.55 : 1.15));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 1.2);
  });
}

function playTurnBeep(high: boolean) {
  const ctx = getAudioCtx();
  if (!ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(high ? 1180 : 880, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.045, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.08);
}

// ---------------------------------------------------------------------------
// Dynamic LED Cockpit Dashboard Drawer (256 × 512)
// ---------------------------------------------------------------------------
interface DashboardState {
  power: boolean;
  speedKmh: number;
  batteryPct: number;
  mode: string;
  lightsOn: boolean;
  autoLights: boolean;
  bluetooth: boolean;
  locked: boolean;
  tcs: boolean;
  charging: boolean;
  turnSignal: string;
  blinkOn: boolean;
  tireAlert: boolean;
  tempAlert: boolean;
  braking: boolean;
}

function drawDashboard(ctx: CanvasRenderingContext2D, s: DashboardState) {
  const W = 256;
  const H = 512;
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, W, H);

  if (!s.power && !s.charging) {
    // Subtle dark glass reflection when powered off
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, 'rgba(255,255,255,0.04)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.00)');
    ctx.fillStyle = grad;
    ctx.fillRect(10, 10, W - 20, H - 20);
    return;
  }

  // Subtle screen bezel line
  ctx.strokeStyle = 'rgba(130,150,180,0.18)';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, W - 20, H - 20);

  // Turn signal arrows (top row)
  const leftLit = s.power && s.turnSignal === 'left' && s.blinkOn;
  const rightLit = s.power && s.turnSignal === 'right' && s.blinkOn;
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = leftLit ? '#ff9d1a' : 'rgba(255,255,255,0.10)';
  ctx.fillText('◀', 56, 56);
  ctx.fillStyle = rightLit ? '#ff9d1a' : 'rgba(255,255,255,0.10)';
  ctx.fillText('▶', W - 56, 56);

  // Upper status icons row
  ctx.font = 'bold 20px sans-serif';
  // Headlight + auto badge
  ctx.fillStyle = s.lightsOn ? '#5fc8ff' : 'rgba(255,255,255,0.12)';
  ctx.fillText(s.autoLights ? '☀A' : '☀', 52, 114);
  // Bluetooth
  ctx.fillStyle = s.bluetooth ? '#4ea3ff' : 'rgba(255,255,255,0.12)';
  ctx.fillText('BT', 106, 114);
  // Motor lock
  ctx.fillStyle = s.locked ? '#ff4d4d' : 'rgba(255,255,255,0.12)';
  ctx.fillText(s.locked ? '🔒' : '🔓', 154, 114);
  // TCS badge
  ctx.fillStyle = s.tcs ? '#5ef0d6' : 'rgba(255,255,255,0.12)';
  ctx.font = 'bold 17px monospace';
  ctx.fillText('TCS', 206, 114);

  // Central huge readout: Charging % OR Live Speed
  if (s.charging) {
    ctx.fillStyle = '#33e87c';
    ctx.font = 'bold 88px monospace';
    ctx.fillText(`${Math.round(s.batteryPct)}`, W / 2, 232);
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('%  ⚡', W / 2, 294);
  } else {
    ctx.fillStyle = s.tempAlert ? '#ff5533' : '#f4f7fb';
    ctx.font = 'bold 112px monospace';
    const displayNum = s.tempAlert ? 'E21' : String(Math.round(s.speedKmh)).padStart(2, '0');
    ctx.fillText(displayNum, W / 2, 236);
    ctx.fillStyle = 'rgba(215,225,240,0.8)';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(s.braking ? 'E-ABS' : 'km/h', W / 2, 298);
  }

  // Riding modes strip (Piéton / D / S)
  const modes = [
    { key: 'pedestrian', label: '🚶', x: 64, color: '#ffffff' },
    { key: 'standard', label: 'D', x: 128, color: '#63d8ff' },
    { key: 'sport', label: 'S', x: 192, color: '#ff4938' },
  ];
  ctx.font = 'bold 34px sans-serif';
  modes.forEach(m => {
    const active = s.power && s.mode === m.key;
    ctx.fillStyle = active ? m.color : 'rgba(255,255,255,0.14)';
    ctx.fillText(m.label, m.x, 356);
    if (active) {
      ctx.fillRect(m.x - 16, 378, 32, 4);
    }
  });

  // Lower warning icons (temperature / tire pressure)
  ctx.font = 'bold 22px sans-serif';
  const tempBlink = s.tempAlert && s.blinkOn;
  ctx.fillStyle = tempBlink ? '#ff5030' : s.tempAlert ? '#7a2515' : 'rgba(255,255,255,0.10)';
  ctx.fillText('🌡', 86, 412);
  ctx.fillStyle = s.tireAlert ? '#ffb020' : 'rgba(255,255,255,0.10)';
  ctx.fillText('◎!', 170, 412);

  // Bottom 5-bar battery indicator
  const bars = 5;
  const filled = Math.max(0, Math.min(bars, Math.ceil((s.batteryPct / 100) * bars)));
  const bw = 34;
  const gap = 8;
  const startX = (W - (bars * bw + (bars - 1) * gap)) / 2;
  for (let i = 0; i < bars; i++) {
    const on = s.charging
      ? i < filled || (i === filled && s.blinkOn)
      : i < filled;
    ctx.fillStyle = !on
      ? 'rgba(255,255,255,0.10)'
      : filled <= 1
        ? '#ff4538'
        : filled === 2
          ? '#ffb020'
          : '#33e87c';
    ctx.fillRect(startX + i * (bw + gap), 446, bw, 32);
  }
}

function getNode(root: THREE.Object3D, name: string): THREE.Object3D {
  const node = root.getObjectByName(name);
  if (!node) throw new Error(`Scooter GLB is missing required node: ${name}`);
  return node;
}

function getMaterial(root: THREE.Object3D, name: string): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  root.traverse(obj => {
    if (found) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    if (mesh.material.name === name) {
      found = mesh.material as THREE.MeshStandardMaterial;
    }
  });
  return found;
}

export function Scooter({ onSize, actionState = {}, isPreview = false, steeringAngle, onWheels }: ScooterProps) {
  const { scene } = useGLTFClone(SCOOTER_GLB_PATH);
  const { invalidate } = useThree();
  const sceneValues = useFurnitureToggles(SCOOTER_ACTION_IDS);
  const sceneNight = useSceneStore(s => s.nightLighting);
  const values = isPreview ? actionState : sceneValues;

  const power = Boolean(values['scooter-power']);
  const mode = String(values['scooter-mode'] ?? 'standard');
  const lightsManual = Boolean(values['scooter-lights']);
  const autoLights = Boolean(values['scooter-auto-lights']);
  const turnSignal = String(values['scooter-turn-signal'] ?? 'off');
  const braking = Boolean(values['scooter-brake']);
  const bellToggle = Boolean(values['scooter-bell']);
  const folded = Boolean(values['scooter-fold']);
  const throttle = Boolean(values['scooter-throttle']);
  const kickstandFolded = Boolean(values['scooter-kickstand']);
  const locked = Boolean(values['scooter-lock']);
  const tcs = values['scooter-tcs'] !== false;
  const charging = Boolean(values['scooter-charging']);
  const bluetooth = Boolean(values['scooter-bluetooth']);
  const tireAlert = Boolean(values['scooter-tire-alert']);
  const tempAlert = Boolean(values['scooter-temp-alert']);
  const muted = Boolean(values['scooter-audio-mute']);
  const steered = Boolean(values['scooter-steering-toggle']);
  const targetSteer = folded
    ? 0
    : steeringAngle !== undefined
      ? steeringAngle
      : steered ? SCOOTER_STEERING_ANGLE : 0;
  const lightsOn = power && (lightsManual || (autoLights && (sceneNight || isPreview)));

  // Extract articulated pivots and materials once per cloned GLB instance
  const rig = useMemo(() => {
    const steering = getNode(scene, 'SteeringPivot');
    const folding = getNode(scene, 'FoldingPivot');
    const foldingLever = getNode(scene, 'FoldingLeverPivot');
    const kickstand = getNode(scene, 'KickstandPivot');
    const chargingFlap = getNode(scene, 'ChargingFlapPivot');
    const frontSusp = getNode(scene, 'FrontSuspPivot');
    const rearSwing = getNode(scene, 'RearSwingPivot');
    const frontWheel = getNode(scene, 'FrontWheelPivot');
    const rearWheel = getNode(scene, 'RearWheelPivot');
    const brakeLever = getNode(scene, 'BrakeLeverPivot');
    const throttleLever = getNode(scene, 'ThrottlePivot');
    const bellLever = getNode(scene, 'BellLeverPivot');
    const headlightNode = getNode(scene, 'HeadlightLens');
    const screenMesh = getNode(scene, 'DashboardScreen') as THREE.Mesh;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;

    const screenMat = new THREE.MeshStandardMaterial({
      map: texture,
      emissiveMap: texture,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.0,
      roughness: 0.14,
      metalness: 0.0,
    });
    screenMesh.material = screenMat;

    // Clone emissive light materials per instance so preview/scene never clash
    const cloneMat = (matName: string) => {
      const m = getMaterial(scene, matName);
      if (!m) return null;
      const cloned = m.clone();
      scene.traverse(obj => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && !Array.isArray(mesh.material) && mesh.material.name === matName) {
          mesh.material = cloned;
        }
      });
      return cloned;
    };

    return {
      steering, steeringRest: steering.quaternion.clone(),
      folding, foldingRest: folding.quaternion.clone(),
      foldingLever, foldingLeverRest: foldingLever.quaternion.clone(),
      kickstand, kickstandRest: kickstand.quaternion.clone(),
      chargingFlap, chargingFlapRest: chargingFlap.quaternion.clone(),
      frontSusp, frontSuspRestPos: frontSusp.position.clone(),
      rearSwing, rearSwingRest: rearSwing.quaternion.clone(),
      frontWheel, frontWheelRest: frontWheel.quaternion.clone(),
      rearWheel, rearWheelRest: rearWheel.quaternion.clone(),
      brakeLever, brakeLeverRest: brakeLever.quaternion.clone(),
      throttleLever, throttleLeverRest: throttleLever.quaternion.clone(),
      bellLever, bellLeverRest: bellLever.quaternion.clone(),
      headlightNode,
      headlightMat: cloneMat('HeadlightLens'),
      taillightMat: cloneMat('TaillightLens'),
      wingLeftMat: cloneMat('WinglightLeftMat'),
      wingRightMat: cloneMat('WinglightRightMat'),
      screenMat,
      canvas,
      ctx,
      texture,
    };
  }, [scene]);

  useEffect(() => () => {
    rig.texture.dispose();
    rig.screenMat.dispose();
  }, [rig]);

  // Animation state refs (smooth physics without React re-renders)
  const animRef = useRef({
    steer: 0,
    fold: 0,
    kickstand: 0,
    flap: 0,
    brake: 0,
    throttle: 0,
    bellKick: 0,
    speedKmh: 0,
    wheelAngle: 0,
    batteryPct: 78,
    blinkTimer: 0,
    blinkOn: false,
    lastDrawKey: '',
    suspOffset: 0,
  });

  // Ring bell on every toggle edge (skip initial mount)
  const bellMountedRef = useRef(false);
  useEffect(() => {
    if (!bellMountedRef.current) {
      bellMountedRef.current = true;
      return;
    }
    animRef.current.bellKick = 1.0;
    if (!muted) playBellSound();
    invalidate();
  }, [bellToggle, muted, invalidate]);

  // Headlight real SpotLight target
  const spotTarget = useMemo(() => new THREE.Object3D(), []);
  useLayoutEffect(() => {
    spotTarget.position.set(0, -0.35, 1.4);
    rig.headlightNode.add(spotTarget);
    return () => { rig.headlightNode.remove(spotTarget); };
  }, [rig.headlightNode, spotTarget]);

  // Normalize GLB to official 127.1 cm height, Y=0 ground, shadows enabled
  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    rig.steering.quaternion.copy(rig.steeringRest);
    rig.folding.quaternion.copy(rig.foldingRest);
    const raw = glbLocalBBox(scene).getSize(new THREE.Vector3());
    scene.scale.setScalar(SCOOTER_HEIGHT_CM / raw.y);
    removeGlbLines(scene);
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    const box = glbLocalBBox(scene);
    scene.position.set(
      -(box.min.x + box.max.x) / 2,
      -box.min.y,
      -(box.min.z + box.max.z) / 2,
    );
    onSize?.(box.getSize(new THREE.Vector3()));
  }, [scene, rig, onSize]);

  // Apply immediate steering angle & wheel contact points for CorridorPlacements parking
  useLayoutEffect(() => {
    if (!Number.isFinite(targetSteer)) throw new Error('Scooter steeringAngle must be finite');
    animRef.current.steer = targetSteer;
    rig.steering.quaternion.copy(rig.steeringRest).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), targetSteer),
    );
    const box = glbLocalBBox(scene);
    scene.position.y = -box.min.y;
    onSize?.(box.getSize(new THREE.Vector3()));

    if (onWheels) {
      scene.updateWorldMatrix(true, true);
      const inverse = scene.parent!.matrixWorld.clone().invert();
      const extractTire = (name: string): THREE.Vector3[] => {
        const mesh = scene.getObjectByName(name) as THREE.Mesh | undefined;
        if (!mesh || !mesh.isMesh) throw new Error(`Scooter GLB is missing ${name}`);
        const matrix = inverse.clone().multiply(mesh.matrixWorld);
        const pos = mesh.geometry.getAttribute('position');
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i < pos.count; i++) {
          pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(matrix));
        }
        return pts;
      };
      onWheels(extractTire('TireFront'), extractTire('TireRear'));
    }
    invalidate();
  }, [scene, rig, targetSteer, onSize, onWheels, invalidate]);

  // Trigger redraw whenever interactive states change
  useEffect(() => { invalidate(); }, [values, lightsOn, invalidate]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const a = animRef.current;
    let dirty = false;

    const damp = (cur: number, target: number, rate: number) => {
      const next = THREE.MathUtils.lerp(cur, target, 1 - Math.exp(-rate * dt));
      if (Math.abs(next - target) > 0.001) dirty = true;
      return Math.abs(next - target) < 0.0005 ? target : next;
    };

    // Mechanical articulation targets
    a.fold = damp(a.fold, folded ? 1 : 0, 7.5);
    a.kickstand = damp(a.kickstand, kickstandFolded ? 1 : 0, 9.0);
    a.flap = damp(a.flap, charging ? 1 : 0, 10.0);
    a.brake = damp(a.brake, braking ? 1 : 0, 14.0);
    a.throttle = damp(a.throttle, (throttle && power && !locked && !folded && !charging && !braking) ? 1 : 0, 12.0);
    if (a.bellKick > 0.001) {
      a.bellKick = Math.max(0, a.bellKick - dt * 5.2);
      dirty = true;
    }

    // Apply folding (around local X axis toward rear fender buckle, -79°)
    rig.folding.quaternion.copy(rig.foldingRest).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a.fold * THREE.MathUtils.degToRad(-79)),
    );
    // Quick-release folding lever pops outward during fold transition
    const leverPop = Math.min(1, a.fold * 2.2) * (1 - Math.max(0, a.fold - 0.75) * 2.2);
    rig.foldingLever.quaternion.copy(rig.foldingLeverRest).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), leverPop * THREE.MathUtils.degToRad(55)),
    );
    // Kickstand folds up backward alongside deck
    rig.kickstand.quaternion.copy(rig.kickstandRest).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a.kickstand * THREE.MathUtils.degToRad(74)),
    );
    // Rubber charging flap opens outward
    rig.chargingFlap.quaternion.copy(rig.chargingFlapRest).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a.flap * THREE.MathUtils.degToRad(-78)),
    );
    // Controls levers
    rig.brakeLever.quaternion.copy(rig.brakeLeverRest).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.brake * THREE.MathUtils.degToRad(18)),
    );
    rig.throttleLever.quaternion.copy(rig.throttleLeverRest).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a.throttle * THREE.MathUtils.degToRad(-28)),
    );
    rig.bellLever.quaternion.copy(rig.bellLeverRest).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.sin(a.bellKick * Math.PI) * THREE.MathUtils.degToRad(-32)),
    );

    // Speed, wheel spin, battery & suspension physics
    const maxKmh = MODE_MAX_KMH[mode] ?? 20;
    const canDrive = power && throttle && !locked && !folded && !charging && !braking && !tempAlert;
    const targetSpeed = canDrive ? maxKmh : 0;
    const accelRate = braking ? 5.5 : canDrive ? 2.4 : 1.6;
    a.speedKmh = damp(a.speedKmh, targetSpeed, accelRate);

    if (a.speedKmh > 0.05) {
      const mps = a.speedKmh / 3.6;
      a.wheelAngle = (a.wheelAngle + (mps / WHEEL_RADIUS_M) * dt) % (Math.PI * 2);
      const qSpin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a.wheelAngle);
      rig.frontWheel.quaternion.copy(rig.frontWheelRest).multiply(qSpin);
      rig.rearWheel.quaternion.copy(rig.rearWheelRest).multiply(qSpin);
      // Slight road vibration / weight transfer
      const targetSusp = braking ? -0.008 : canDrive ? 0.003 : 0;
      a.suspOffset = damp(a.suspOffset, targetSusp + Math.sin(a.wheelAngle * 2.0) * 0.0018, 12.0);
      if (!charging) a.batteryPct = Math.max(8, a.batteryPct - dt * (mode === 'sport' ? 0.16 : 0.08));
      dirty = true;
    } else {
      a.suspOffset = damp(a.suspOffset, braking ? -0.006 : 0, 10.0);
    }

    if (charging && a.batteryPct < 100) {
      a.batteryPct = Math.min(100, a.batteryPct + dt * 2.2);
      dirty = true;
    }

    rig.frontSusp.position.set(
      rig.frontSuspRestPos.x,
      rig.frontSuspRestPos.y + a.suspOffset,
      rig.frontSuspRestPos.z,
    );
    rig.rearSwing.quaternion.copy(rig.rearSwingRest).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -a.suspOffset * 1.6),
    );

    // Blinker & alert clock (2 Hz Xiaomi winglight rhythm)
    const needsBlink = (power && turnSignal !== 'off') || charging || (power && tempAlert);
    if (needsBlink) {
      a.blinkTimer += dt;
      if (a.blinkTimer >= 0.48) {
        a.blinkTimer = 0;
        a.blinkOn = !a.blinkOn;
        if (power && turnSignal !== 'off' && !muted) {
          playTurnBeep(a.blinkOn);
        }
      }
      dirty = true;
    } else {
      a.blinkTimer = 0;
      a.blinkOn = false;
    }

    // Update emissive materials (Headlight, Taillight/Brake, Winglights)
    if (rig.headlightMat) {
      rig.headlightMat.emissiveIntensity = lightsOn ? 4.2 : 0.0;
    }
    if (rig.taillightMat) {
      rig.taillightMat.emissiveIntensity = braking
        ? (a.blinkOn || !needsBlink ? 4.8 : 2.6)
        : lightsOn ? 1.8 : power ? 0.45 : 0.05;
    }
    if (rig.wingLeftMat) {
      rig.wingLeftMat.emissiveIntensity = power && turnSignal === 'left' && a.blinkOn ? 4.5 : 0.0;
    }
    if (rig.wingRightMat) {
      rig.wingRightMat.emissiveIntensity = power && turnSignal === 'right' && a.blinkOn ? 4.5 : 0.0;
    }
    rig.screenMat.emissiveIntensity = power || charging ? 1.45 : 0.0;

    // Redraw CanvasTexture only when display state changes
    const drawKey = `${power}|${Math.round(a.speedKmh)}|${Math.round(a.batteryPct)}|${mode}|${lightsOn}|${autoLights}|${bluetooth}|${locked}|${tcs}|${charging}|${turnSignal}|${a.blinkOn}|${tireAlert}|${tempAlert}|${braking}`;
    if (drawKey !== a.lastDrawKey) {
      a.lastDrawKey = drawKey;
      drawDashboard(rig.ctx, {
        power,
        speedKmh: a.speedKmh,
        batteryPct: a.batteryPct,
        mode,
        lightsOn,
        autoLights,
        bluetooth,
        locked,
        tcs,
        charging,
        turnSignal,
        blinkOn: a.blinkOn,
        tireAlert,
        tempAlert,
        braking,
      });
      rig.texture.needsUpdate = true;
    }

    if (dirty) invalidate();
  });

  const hoverLabel = `Xiaomi Scooter 5 Pro · ${power ? `${mode === 'sport' ? 'S' : mode === 'pedestrian' ? 'Piéton' : 'D'}${lightsOn ? ' · Phare' : ''}${braking ? ' · E-ABS' : ''}` : 'Éteinte'}`;

  return (
    <group userData={{ hoverAction: { label: hoverLabel, actions: SCOOTER_ACTION_IDS } }}>
      <primitive object={scene} />
      {lightsOn && (
        <spotLight
          position={[0, 121, 34]}
          target={spotTarget}
          intensity={140}
          distance={380}
          angle={0.48}
          penumbra={0.55}
          color="#f2f7ff"
          decay={2}
        />
      )}
    </group>
  );
}
