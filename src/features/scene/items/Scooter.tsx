/**
 * Scooter.tsx — Trottinette électrique Xiaomi Electric Scooter 5 Pro
 * (basée sur la géométrie réelle de la Xiaomi 4, adaptée aux dimensions officielles
 * 119,2 × 58,6 × 127,1 cm, finition noire/graphite, pistons chromés de fourche,
 * bras oscillant arrière argenté, embouts clignotants fumés et dalle Xiaomi d'origine).
 * Permet de basculer entre la version 5 Pro et la Xiaomi 4 d'origine dans l'inventaire.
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

export const SCOOTER_5PRO_GLB_PATH = 'items/xiaomi-scooter5-pro/xiaomi-scooter5-pro.glb';
export const SCOOTER_4_GLB_PATH = 'items/xiaomi-scooter4/xiaomi-scooter4.glb';
export const SCOOTER_5PRO_HEIGHT_CM = 127.1;
export const SCOOTER_4_HEIGHT_CM = 113;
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
  locked: boolean;
  tcs: boolean;
  charging: boolean;
  turnSignal: string;
  blinkOn: boolean;
  braking: boolean;
}

function drawDashboard(ctx: CanvasRenderingContext2D, s: DashboardState) {
  const W = 256;
  const H = 512;
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, W, H);

  if (!s.power && !s.charging) return;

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
  ctx.fillStyle = s.lightsOn ? '#5fc8ff' : 'rgba(255,255,255,0.12)';
  ctx.fillText(s.autoLights ? '☀A' : '☀', 64, 114);
  ctx.fillStyle = s.locked ? '#ff4d4d' : 'rgba(255,255,255,0.12)';
  ctx.fillText(s.locked ? '🔒' : '🔓', 128, 114);
  ctx.fillStyle = s.tcs ? '#5ef0d6' : 'rgba(255,255,255,0.12)';
  ctx.font = 'bold 17px monospace';
  ctx.fillText('TCS', 194, 114);

  // Central readout: Charging % OR Live Speed
  if (s.charging) {
    ctx.fillStyle = '#33e87c';
    ctx.font = 'bold 88px monospace';
    ctx.fillText(`${Math.round(s.batteryPct)}`, W / 2, 232);
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('%  ⚡', W / 2, 294);
  } else {
    ctx.fillStyle = '#f4f7fb';
    ctx.font = 'bold 112px monospace';
    ctx.fillText(String(Math.round(s.speedKmh)).padStart(2, '0'), W / 2, 236);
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
    ctx.fillText(m.label, m.x, 366);
    if (active) ctx.fillRect(m.x - 16, 388, 32, 4);
  });

  // Bottom 5-bar battery indicator
  const bars = 5;
  const filled = Math.max(0, Math.min(bars, Math.ceil((s.batteryPct / 100) * bars)));
  const bw = 34;
  const gap = 8;
  const startX = (W - (bars * bw + (bars - 1) * gap)) / 2;
  for (let i = 0; i < bars; i++) {
    const on = s.charging ? i < filled || (i === filled && s.blinkOn) : i < filled;
    ctx.fillStyle = !on
      ? 'rgba(255,255,255,0.10)'
      : filled <= 1
        ? '#ff4538'
        : filled === 2
          ? '#ffb020'
          : '#33e87c';
    ctx.fillRect(startX + i * (bw + gap), 438, bw, 34);
  }
}

function getMaterial(root: THREE.Object3D, name: string): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  root.traverse(obj => {
    if (found) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    if (mesh.material.name === name) found = mesh.material as THREE.MeshStandardMaterial;
  });
  return found;
}

function cloneMaterialOnTree(root: THREE.Object3D, matName: string): THREE.MeshStandardMaterial | null {
  const m = getMaterial(root, matName);
  if (!m) return null;
  const cloned = m.clone();
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material) && mesh.material.name === matName) {
      mesh.material = cloned;
    }
  });
  return cloned;
}

function ScooterModel({
  glbPath,
  targetHeightCm,
  is5Pro,
  values,
  isPreview,
  steeringAngle,
  onSize,
  onWheels,
}: {
  glbPath: string;
  targetHeightCm: number;
  is5Pro: boolean;
  values: Record<string, any>;
  isPreview: boolean;
  steeringAngle?: number;
  onSize?: (size: THREE.Vector3) => void;
  onWheels?: (front: THREE.Vector3[], rear: THREE.Vector3[]) => void;
}) {
  const { scene } = useGLTFClone(glbPath);
  const { invalidate } = useThree();
  const sceneNight = useSceneStore(s => s.nightLighting);

  const power = Boolean(values['scooter-power']);
  const mode = String(values['scooter-mode'] ?? 'standard');
  const lightsManual = Boolean(values['scooter-lights']);
  const autoLights = Boolean(values['scooter-auto-lights']);
  const turnSignal = String(values['scooter-turn-signal'] ?? 'off');
  const braking = Boolean(values['scooter-brake']);
  const bellToggle = Boolean(values['scooter-bell']);
  const folded = Boolean(values['scooter-fold']);
  const throttle = Boolean(values['scooter-throttle']);
  const locked = Boolean(values['scooter-lock']);
  const tcs = values['scooter-tcs'] !== false;
  const charging = Boolean(values['scooter-charging']);
  const muted = Boolean(values['scooter-audio-mute']);
  const steered = Boolean(values['scooter-steering-toggle']);
  const targetSteer = folded
    ? 0
    : steeringAngle !== undefined ? steeringAngle : steered ? SCOOTER_STEERING_ANGLE : 0;
  const lightsOn = is5Pro && (lightsManual || (power && autoLights && (sceneNight || isPreview)));

  const rig = useMemo(() => {
    const steering = scene.getObjectByName('SteeringPivot');
    if (!steering) throw new Error(`Scooter GLB (${glbPath}) is missing SteeringPivot`);
    const folding = scene.getObjectByName('FoldingPivot') ?? null;
    const frontWheel = scene.getObjectByName('FrontWheelPivot') ?? null;
    const rearWheel = scene.getObjectByName('RearWheelPivot') ?? null;
    const headlightNode = scene.getObjectByName('HeadlightLens') ?? null;
    const screenMesh = (scene.getObjectByName('DashboardScreen') as THREE.Mesh | undefined) ?? null;

    let canvas: HTMLCanvasElement | null = null;
    let ctx: CanvasRenderingContext2D | null = null;
    let texture: THREE.CanvasTexture | null = null;
    let screenMat: THREE.MeshStandardMaterial | null = null;

    if (screenMesh) {
      canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 512;
      ctx = canvas.getContext('2d')!;
      texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      screenMat = new THREE.MeshStandardMaterial({
        map: texture,
        emissiveMap: texture,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 1.35,
        roughness: 0.14,
        metalness: 0.0,
      });
      screenMesh.material = screenMat;
      screenMesh.visible = false;
    }

    const headlightMat = cloneMaterialOnTree(scene, 'HeadlightLens');
    if (headlightMat) {
      headlightMat.emissive.set('#f4f9ff');
      headlightMat.emissiveIntensity = 0;
    }
    const taillightMat = cloneMaterialOnTree(scene, 'TaillightLens');
    if (taillightMat) {
      taillightMat.emissive.set('#ff1c14');
      taillightMat.emissiveIntensity = 0.1;
    }
    const wingLeftMat = cloneMaterialOnTree(scene, 'WinglightLeftMat');
    if (wingLeftMat) {
      wingLeftMat.emissive.set('#ff9600');
      wingLeftMat.emissiveIntensity = 0;
    }
    const wingRightMat = cloneMaterialOnTree(scene, 'WinglightRightMat');
    if (wingRightMat) {
      wingRightMat.emissive.set('#ff9600');
      wingRightMat.emissiveIntensity = 0;
    }

    return {
      steering, steeringRest: steering.quaternion.clone(),
      folding, foldingRest: folding ? folding.quaternion.clone() : null,
      frontWheel, frontWheelRest: frontWheel ? frontWheel.quaternion.clone() : null,
      rearWheel, rearWheelRest: rearWheel ? rearWheel.quaternion.clone() : null,
      headlightNode,
      screenMesh,
      headlightMat,
      taillightMat,
      wingLeftMat,
      wingRightMat,
      screenMat,
      ctx,
      texture,
    };
  }, [scene, glbPath]);

  useEffect(() => () => {
    rig.texture?.dispose();
    rig.screenMat?.dispose();
  }, [rig]);

  const animRef = useRef({
    fold: 0,
    speedKmh: 0,
    wheelAngle: 0,
    batteryPct: 78,
    blinkTimer: 0,
    blinkOn: false,
    lastDrawKey: '',
  });

  // Ring bell on every toggle edge
  const bellMountedRef = useRef(false);
  useEffect(() => {
    if (!bellMountedRef.current) {
      bellMountedRef.current = true;
      return;
    }
    if (is5Pro && !muted) playBellSound();
  }, [bellToggle, is5Pro, muted]);

  // Track headlight world anchor so SpotLight & volumetric cone steer and fold accurately
  const beamGroupRef = useRef<THREE.Group>(null!);
  const spotTarget = useMemo(() => new THREE.Object3D(), []);
  const tmpBox = useMemo(() => new THREE.Box3(), []);
  const tmpCenter = useMemo(() => new THREE.Vector3(), []);
  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpInvMat = useMemo(() => new THREE.Matrix4(), []);

  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    rig.steering.quaternion.copy(rig.steeringRest);
    const raw = glbLocalBBox(scene).getSize(new THREE.Vector3());
    scene.scale.setScalar(targetHeightCm / raw.y);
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
  }, [scene, rig, targetHeightCm, onSize]);

  useLayoutEffect(() => {
    if (!Number.isFinite(targetSteer)) throw new Error('Scooter steeringAngle must be finite');
    rig.steering.quaternion.copy(rig.steeringRest).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), targetSteer),
    );
    const box = glbLocalBBox(scene);
    scene.position.y = -box.min.y;
    onSize?.(box.getSize(new THREE.Vector3()));

    if (onWheels) {
      scene.updateWorldMatrix(true, true);
      const inverse = scene.parent!.matrixWorld.clone().invert();
      const collectByName = (name: string): THREE.Vector3[] => {
        const mesh = scene.getObjectByName(name) as THREE.Mesh | undefined;
        if (!mesh || !mesh.isMesh) return [];
        const matrix = inverse.clone().multiply(mesh.matrixWorld);
        const pos = mesh.geometry.getAttribute('position');
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i < pos.count; i++) {
          pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(matrix));
        }
        return pts;
      };
      const collectByMat = (root: THREE.Object3D): THREE.Vector3[] => {
        const pts: THREE.Vector3[] = [];
        root.traverse(node => {
          const mesh = node as THREE.Mesh;
          if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.material.name !== 'Black.001') return;
          const matrix = inverse.clone().multiply(mesh.matrixWorld);
          const pos = mesh.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(matrix));
          }
        });
        return pts;
      };
      const front = collectByName('TireFront');
      const rear = collectByName('TireRear');
      onWheels(
        front.length ? front : collectByMat(scene.getObjectByName('SteeringAssembly')!),
        rear.length ? rear : collectByMat(scene.getObjectByName('ScooterBody')!),
      );
    }
    invalidate();
  }, [scene, rig, targetSteer, onSize, onWheels, invalidate]);

  useEffect(() => { invalidate(); }, [values, lightsOn, invalidate]);

  useFrame((_, rawDt) => {
    if (!is5Pro) return;
    const dt = Math.min(rawDt, 0.05);
    const a = animRef.current;
    let dirty = false;

    const damp = (cur: number, target: number, rate: number) => {
      const next = THREE.MathUtils.lerp(cur, target, 1 - Math.exp(-rate * dt));
      if (Math.abs(next - target) > 0.001) dirty = true;
      return Math.abs(next - target) < 0.0005 ? target : next;
    };

    const maxKmh = MODE_MAX_KMH[mode] ?? 20;
    const canDrive = power && throttle && !locked && !folded && !charging && !braking;
    a.fold = damp(a.fold, folded ? 1 : 0, 7.5);
    if (rig.folding && rig.foldingRest) {
      rig.folding.quaternion.copy(rig.foldingRest).multiply(
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a.fold * THREE.MathUtils.degToRad(-92)),
      );
    }
    a.speedKmh = damp(a.speedKmh, canDrive ? maxKmh : 0, braking ? 5.5 : canDrive ? 2.4 : 1.6);

    if (a.speedKmh > 0.05) {
      const mps = a.speedKmh / 3.6;
      a.wheelAngle = (a.wheelAngle + (mps / WHEEL_RADIUS_M) * dt) % (Math.PI * 2);
      const qSpin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a.wheelAngle);
      if (rig.frontWheel && rig.frontWheelRest) rig.frontWheel.quaternion.copy(rig.frontWheelRest).multiply(qSpin);
      if (rig.rearWheel && rig.rearWheelRest) rig.rearWheel.quaternion.copy(rig.rearWheelRest).multiply(qSpin);
      if (!charging) a.batteryPct = Math.max(8, a.batteryPct - dt * (mode === 'sport' ? 0.16 : 0.08));
      dirty = true;
    }

    if (charging && a.batteryPct < 100) {
      a.batteryPct = Math.min(100, a.batteryPct + dt * 2.2);
      dirty = true;
    }

    const needsBlink = (power && turnSignal !== 'off') || charging;
    if (needsBlink) {
      a.blinkTimer += dt;
      if (a.blinkTimer >= 0.48) {
        a.blinkTimer = 0;
        a.blinkOn = !a.blinkOn;
        if (power && turnSignal !== 'off' && !muted) playTurnBeep(a.blinkOn);
      }
      dirty = true;
    } else {
      a.blinkTimer = 0;
      a.blinkOn = false;
    }

    if (rig.headlightMat) {
      rig.headlightMat.color.set(lightsOn ? '#ffffff' : '#dce2e8');
      rig.headlightMat.emissiveIntensity = lightsOn ? 6.0 : 0.0;
      rig.headlightMat.toneMapped = !lightsOn;
    }
    if (rig.taillightMat) {
      const tailActive = braking || lightsOn;
      rig.taillightMat.emissiveIntensity = braking
        ? (a.blinkOn || !needsBlink ? 5.5 : 2.8)
        : lightsOn ? 2.4 : power ? 0.6 : 0.08;
      rig.taillightMat.toneMapped = !tailActive;
    }
    const leftBlink = power && turnSignal === 'left' && a.blinkOn;
    const rightBlink = power && turnSignal === 'right' && a.blinkOn;
    if (rig.wingLeftMat) {
      rig.wingLeftMat.color.set(leftBlink ? '#ffaa22' : '#121316');
      rig.wingLeftMat.emissiveIntensity = leftBlink ? 5.5 : 0.0;
      rig.wingLeftMat.toneMapped = !leftBlink;
    }
    if (rig.wingRightMat) {
      rig.wingRightMat.color.set(rightBlink ? '#ffaa22' : '#121316');
      rig.wingRightMat.emissiveIntensity = rightBlink ? 5.5 : 0.0;
      rig.wingRightMat.toneMapped = !rightBlink;
    }

    // Align headlight beam anchor to real HeadlightLens bounding center & steering/fold yaw
    if (lightsOn && rig.headlightNode && beamGroupRef.current && beamGroupRef.current.parent) {
      scene.updateWorldMatrix(true, true);
      tmpBox.setFromObject(rig.headlightNode).getCenter(tmpCenter);
      tmpInvMat.copy(beamGroupRef.current.parent.matrixWorld).invert();
      beamGroupRef.current.position.copy(tmpCenter.applyMatrix4(tmpInvMat));
      // Derive exact world yaw from parent-relative SteeringPivot + fold pitch
      const srcNode = rig.folding ?? rig.steering;
      srcNode.getWorldQuaternion(tmpQuat);
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(tmpQuat);
      const yaw = Math.atan2(fwd.x, fwd.z);
      const parentQ = beamGroupRef.current.parent.getWorldQuaternion(new THREE.Quaternion());
      const desiredQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
      beamGroupRef.current.quaternion.copy(parentQ.invert().multiply(desiredQ));
    }

    // Show the authentic original Xiaomi dalle when OFF; overlay live CanvasTexture when ON/charging!
    if (rig.screenMesh && rig.ctx && rig.texture) {
      const screenActive = power || charging || lightsOn;
      rig.screenMesh.visible = screenActive;
      if (screenActive) {
        const drawKey = `${power || lightsOn}|${Math.round(a.speedKmh)}|${Math.round(a.batteryPct)}|${mode}|${lightsOn}|${autoLights}|${locked}|${tcs}|${charging}|${turnSignal}|${a.blinkOn}|${braking}`;
        if (drawKey !== a.lastDrawKey) {
          a.lastDrawKey = drawKey;
          drawDashboard(rig.ctx, {
            power: power || lightsOn, speedKmh: a.speedKmh, batteryPct: a.batteryPct, mode, lightsOn,
            autoLights, locked, tcs, charging, turnSignal, blinkOn: a.blinkOn, braking,
          });
          rig.texture.needsUpdate = true;
        }
      }
    }

    if (dirty) invalidate();
  });

  const hoverLabel = is5Pro
    ? `Xiaomi Scooter 5 Pro · ${power ? `${mode === 'sport' ? 'S' : mode === 'pedestrian' ? 'Piéton' : 'D'}${lightsOn ? ' · Phare' : ''}${braking ? ' · E-ABS' : ''}` : 'Éteinte'}`
    : 'Trottinette Xiaomi 4 (origine)';

  return (
    <group userData={{ hoverAction: { label: hoverLabel, actions: SCOOTER_ACTION_IDS } }}>
      <primitive object={scene} />
      {lightsOn && rig.headlightNode && (
        <group ref={beamGroupRef}>
          <primitive object={spotTarget} position={[0, -55, 160]} />
          <spotLight
            position={[0, 0, 2]}
            target={spotTarget}
            intensity={12 * 100 ** 2}
            distance={420}
            angle={0.44}
            penumbra={0.55}
            color="#f2f7ff"
            decay={2}
          />
          {/* Subtle volumetric LED headlight cone (apex at lens, opening forward & slightly down) */}
          <mesh position={[0, -13, 42]} rotation={[-(Math.PI * 0.5 + 0.30), 0, 0]}>
            <coneGeometry args={[24, 84, 24, 1, true]} />
            <meshBasicMaterial
              color="#eef6ff"
              transparent
              opacity={0.14}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Bright subtle flare right at the E-Mark lens */}
          <pointLight position={[0, 0, 4]} intensity={2 * 100 ** 2} distance={50} decay={2} color="#f6faff" />
        </group>
      )}
    </group>
  );
}

export function Scooter({ onSize, actionState = {}, isPreview = false, steeringAngle, onWheels }: ScooterProps) {
  const sceneValues = useFurnitureToggles(SCOOTER_ACTION_IDS);
  const values = isPreview ? actionState : sceneValues;
  const isOriginal4 = isPreview && values['scooter-version'] === '4';

  return (
    <ScooterModel
      key={isOriginal4 ? '4' : '5pro'}
      glbPath={isOriginal4 ? SCOOTER_4_GLB_PATH : SCOOTER_5PRO_GLB_PATH}
      targetHeightCm={isOriginal4 ? SCOOTER_4_HEIGHT_CM : SCOOTER_5PRO_HEIGHT_CM}
      is5Pro={!isOriginal4}
      values={values}
      isPreview={isPreview}
      steeringAngle={steeringAngle}
      onSize={onSize}
      onWheels={onWheels}
    />
  );
}
