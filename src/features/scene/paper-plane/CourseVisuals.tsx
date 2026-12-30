/**
 * CourseVisuals.tsx — Anneaux, cibles bonus, courants d'air animés,
 * courbe de visée prédictive et pool de confettis papier recyclés.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AirCurrent, CourseDef, Vec3 } from './types';

export interface ConfettiBurstEvent {
  id: number;
  pos: Vec3;
  color: string;
}

const CONFETTI_COUNT = 36;
const AIR_STREAK_COUNT = 5;

function ringQuaternion(normal: readonly [number, number, number]): THREE.Quaternion {
  const n = new THREE.Vector3(normal[0], normal[1], normal[2]).normalize();
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
}

function RingVisual({
  pos,
  normal,
  radius,
  state,
}: {
  pos: readonly [number, number, number];
  normal: readonly [number, number, number];
  radius: number;
  state: 'active' | 'next' | 'upcoming';
}) {
  const meshRef = useRef<THREE.Mesh>(null!);
  const quat = useMemo(() => ringQuaternion(normal), [normal]);

  const color = state === 'active' ? '#f59e0b' : state === 'next' ? '#38bdf8' : '#cbd5e1';
  const opacity = state === 'active' ? 0.95 : state === 'next' ? 0.52 : 0.25;
  const tube = state === 'active' ? 2.6 : 1.7;

  useFrame(({ clock }) => {
    if (!meshRef.current || state !== 'active') return;
    const pulse = 1 + Math.sin(clock.getElapsedTime() * 5.2) * 0.045;
    meshRef.current.scale.setScalar(pulse);
  });

  return (
    <group position={[pos[0], pos[1], pos[2]]} quaternion={quat}>
      <mesh ref={meshRef}>
        <torusGeometry args={[radius, tube, 12, 36]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={state === 'active' ? 0.75 : state === 'next' ? 0.25 : 0.05}
          transparent
          opacity={opacity}
          roughness={0.3}
        />
      </mesh>
      {state === 'active' && (
        <mesh>
          <ringGeometry args={[radius - 3.5, radius + 3.5, 36]} />
          <meshBasicMaterial color="#fef3c7" transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

function TargetVisual({ pos, radius }: { pos: readonly [number, number, number]; radius: number }) {
  const groupRef = useRef<THREE.Group>(null!);
  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = clock.getElapsedTime();
    groupRef.current.rotation.y = t * 1.4;
    groupRef.current.position.y = pos[1] + Math.sin(t * 2.8 + pos[0] * 0.05) * 4;
  });

  return (
    <group ref={groupRef} position={[pos[0], pos[1], pos[2]]}>
      <mesh>
        <octahedronGeometry args={[radius * 0.72, 0]} />
        <meshStandardMaterial color="#ef4444" emissive="#dc2626" emissiveIntensity={0.45} roughness={0.35} />
      </mesh>
      <mesh>
        <torusGeometry args={[radius * 0.92, 1.3, 8, 24]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.85} />
      </mesh>
    </group>
  );
}

function AirCurrentVisual({ current }: { current: AirCurrent }) {
  const groupRef = useRef<THREE.Group>(null!);
  const quat = useMemo(() => {
    const dir = new THREE.Vector3(current.dir[0], current.dir[1], current.dir[2]).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  }, [current.dir]);

  const color =
    current.kind === 'heater' ? '#fb923c' :
    current.kind === 'fan' ? '#38bdf8' :
    current.kind === 'thermal' ? '#a3e635' :
    '#bae6fd';

  const streaksRef = useRef<(THREE.Mesh | null)[]>([]);
  const offsets = useMemo(
    () => Array.from({ length: AIR_STREAK_COUNT }, (_, i) => ({
      angle: (i / AIR_STREAK_COUNT) * Math.PI * 2,
      phase: i / AIR_STREAK_COUNT,
      rRatio: 0.25 + (i % 3) * 0.22,
    })),
    [],
  );

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    offsets.forEach((off, i) => {
      const mesh = streaksRef.current[i];
      if (!mesh) return;
      const progress = (t * 0.55 + off.phase) % 1;
      const r = current.radius * off.rRatio;
      mesh.position.set(
        Math.cos(off.angle + progress * 1.4) * r,
        progress * current.length,
        Math.sin(off.angle + progress * 1.4) * r,
      );
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.sin(progress * Math.PI) * 0.36;
    });
  });

  return (
    <group ref={groupRef} position={current.origin} quaternion={quat}>
      {offsets.map((_, i) => (
        <mesh
          key={i}
          ref={el => { streaksRef.current[i] = el; }}
        >
          <cylinderGeometry args={[0.9, 0.9, 28, 6]} />
          <meshBasicMaterial color={color} transparent opacity={0.28} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

function AimTrajectoryLine({ points }: { points: readonly Vec3[] }) {
  const geo = useMemo(() => new THREE.BufferGeometry(), []);
  const mat = useMemo(
    () => new THREE.LineBasicMaterial({ color: '#0ea5e9', transparent: true, opacity: 0.72, depthWrite: false }),
    [],
  );
  const line = useMemo(() => new THREE.Line(geo, mat), [geo, mat]);

  useEffect(() => {
    const arr = new Float32Array(points.length * 3);
    points.forEach((p, i) => {
      arr[i * 3] = p.x;
      arr[i * 3 + 1] = p.y;
      arr[i * 3 + 2] = p.z;
    });
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geo.computeBoundingSphere();
  }, [geo, points]);

  useEffect(() => () => {
    geo.dispose();
    mat.dispose();
  }, [geo, mat]);

  if (points.length < 2) return null;
  return <primitive object={line} frustumCulled={false} />;
}

function ConfettiPool({ burst }: { burst: ConfettiBurstEvent | null }) {
  const meshRef = useRef<THREE.InstancedMesh>(null!);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorObj = useMemo(() => new THREE.Color(), []);
  const state = useRef({
    active: false,
    age: 0,
    lastBurstId: -1,
    pos: Array.from({ length: CONFETTI_COUNT }, () => new THREE.Vector3()),
    vel: Array.from({ length: CONFETTI_COUNT }, () => new THREE.Vector3()),
    rot: Array.from({ length: CONFETTI_COUNT }, () => new THREE.Vector3()),
  });

  useEffect(() => {
    if (!burst || burst.id === state.current.lastBurstId || !meshRef.current) return;
    state.current.lastBurstId = burst.id;
    state.current.active = true;
    state.current.age = 0;
    const palette = [burst.color, '#fde047', '#f8fafc', '#38bdf8'];
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      state.current.pos[i].set(burst.pos.x, burst.pos.y, burst.pos.z);
      const theta = Math.random() * Math.PI * 2;
      const speed = 45 + Math.random() * 145;
      state.current.vel[i].set(
        Math.cos(theta) * speed,
        35 + Math.random() * 120,
        Math.sin(theta) * speed,
      );
      state.current.rot[i].set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      colorObj.set(palette[i % palette.length]);
      meshRef.current.setColorAt(i, colorObj);
    }
    if (meshRef.current.instanceColor) meshRef.current.instanceColor.needsUpdate = true;
  }, [burst, colorObj]);

  useFrame((_, delta) => {
    const s = state.current;
    const mesh = meshRef.current;
    if (!mesh) return;
    if (!s.active) {
      mesh.visible = false;
      return;
    }
    const dt = Math.min(delta, 0.05);
    s.age += dt;
    if (s.age > 1.25) {
      s.active = false;
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    const scale = Math.max(0.01, 1 - s.age / 1.25);
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      s.vel[i].y -= 180 * dt;
      s.pos[i].addScaledVector(s.vel[i], dt);
      s.rot[i].x += 5 * dt;
      s.rot[i].y += 7 * dt;
      dummy.position.copy(s.pos[i]);
      dummy.rotation.set(s.rot[i].x, s.rot[i].y, s.rot[i].z);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, CONFETTI_COUNT]} frustumCulled={false}>
      <boxGeometry args={[4.5, 0.7, 3.2]} />
      <meshBasicMaterial vertexColors={false} />
    </instancedMesh>
  );
}

interface CourseVisualsProps {
  course: CourseDef;
  nextRingIndex: number;
  hitTargetIds: ReadonlySet<string>;
  airCurrents: readonly AirCurrent[];
  previewPoints: readonly Vec3[] | null;
  confettiBurst: ConfettiBurstEvent | null;
}

export function CourseVisuals({
  course,
  nextRingIndex,
  hitTargetIds,
  airCurrents,
  previewPoints,
  confettiBurst,
}: CourseVisualsProps) {
  return (
    <group name="paper-plane-course-visuals">
      {course.rings.map((ring, idx) => {
        if (idx < nextRingIndex) return null;
        const state = idx === nextRingIndex ? 'active' : idx === nextRingIndex + 1 ? 'next' : 'upcoming';
        return <RingVisual key={ring.id} pos={ring.pos} normal={ring.normal} radius={ring.radius} state={state} />;
      })}
      {course.targets.map(target => (
        hitTargetIds.has(target.id) ? null : (
          <TargetVisual key={target.id} pos={target.pos} radius={target.radius} />
        )
      ))}
      {airCurrents.map(current => (
        <AirCurrentVisual key={current.id} current={current} />
      ))}
      {previewPoints && previewPoints.length >= 2 && <AimTrajectoryLine points={previewPoints} />}
      <ConfettiPool burst={confettiBurst} />
    </group>
  );
}
