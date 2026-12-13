import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { PreviewPlayback } from '../scene/character/characterTypes';

export type FightCloudStyle = 'dust' | 'explosion' | 'vampire' | 'werewolf';

const FIGHT_CLOUD_RE = /^a2a_(?:actingGig_fight|actingGig_fightExplosion|mischief_T_fisticuffs|vampireFight_T|werewolfFights?_T)_/i;
const FIGHT_TRANSITION_RE = /_(?:start|stop)_[xy]$/i;

export function getSims4FightCloudStyle(clipName: string | null): FightCloudStyle | null {
  if (!clipName || !FIGHT_CLOUD_RE.test(clipName) || FIGHT_TRANSITION_RE.test(clipName)) return null;
  if (clipName.startsWith('a2a_vampireFight_')) return 'vampire';
  if (clipName.startsWith('a2a_werewolfFight')) return 'werewolf';
  if (clipName.startsWith('a2a_actingGig_fightExplosion_')) return 'explosion';
  return 'dust';
}

interface PuffSpec {
  angle: number;
  ring: number;
  baseY: number;
  baseRadius: number;
  speed: number;
  phase: number;
  bobAmp: number;
  colorIdx: number;
}

interface SparkSpec {
  angle: number;
  radius: number;
  y: number;
  phase: number;
  speed: number;
  scale: number;
}

const PALETTES: Record<FightCloudStyle, { puffs: readonly [string, string, string]; sparks: readonly [string, string] }> = {
  dust: { puffs: ['#ebe2d3', '#d4c7b2', '#b9aa92'], sparks: ['#ffd54f', '#ff8a3d'] },
  explosion: { puffs: ['#e6d5be', '#bfa78d', '#73655c'], sparks: ['#ff6d2e', '#ffe066'] },
  vampire: { puffs: ['#5f4e7a', '#423559', '#7d699e'], sparks: ['#ff4d88', '#b87dff'] },
  werewolf: { puffs: ['#a3907a', '#7c6a57', '#c4b199'], sparks: ['#ff9436', '#ffe066'] },
};

function createSeededPuffs(): PuffSpec[] {
  const puffs: PuffSpec[] = [];
  const count = 26;
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const layer = i % 3;
    puffs.push({
      angle: t * Math.PI * 2 + (i % 5) * 0.41,
      ring: layer === 0 ? 18 + (i % 4) * 9 : layer === 1 ? 38 + (i % 5) * 7 : 52 + (i % 3) * 8,
      baseY: 36 + ((i * 37) % 108),
      baseRadius: layer === 2 ? 26 + (i % 3) * 6 : 32 + (i % 4) * 7,
      speed: (i % 2 === 0 ? 1 : -1) * (1.5 + (i % 5) * 0.45),
      phase: i * 0.93,
      bobAmp: 7 + (i % 4) * 4,
      colorIdx: i % 3,
    });
  }
  return puffs;
}

function createSeededSparks(): SparkSpec[] {
  const sparks: SparkSpec[] = [];
  for (let i = 0; i < 8; i++) {
    sparks.push({
      angle: (i / 8) * Math.PI * 2 + 0.3,
      radius: 62 + (i % 3) * 14,
      y: 45 + ((i * 29) % 95),
      phase: i * 1.15,
      speed: 2.8 + (i % 3) * 0.9,
      scale: 8 + (i % 3) * 3,
    });
  }
  return sparks;
}

export interface Sims4FightCloudProps {
  style: FightCloudStyle;
  center: [number, number, number];
  previewPlayback?: PreviewPlayback;
  wireframe?: boolean;
}

export function Sims4FightCloud({
  style,
  center,
  previewPlayback,
  wireframe = false,
}: Sims4FightCloudProps) {
  const { invalidate } = useThree();
  const puffRefs = useRef<(THREE.Mesh | null)[]>([]);
  const sparkRefs = useRef<(THREE.Mesh | null)[]>([]);
  const fallbackTimeRef = useRef(0);
  const lastTimeRef = useRef(-1);

  const puffs = useMemo(() => createSeededPuffs(), []);
  const sparks = useMemo(() => createSeededSparks(), []);

  const puffGeo = useMemo(() => new THREE.IcosahedronGeometry(1, 2), []);
  const sparkGeo = useMemo(() => new THREE.OctahedronGeometry(1, 0), []);
  const palette = PALETTES[style];

  const puffMaterials = useMemo(
    () => palette.puffs.map(color => new THREE.MeshStandardMaterial({
      color,
      roughness: 0.92,
      metalness: 0.0,
      transparent: true,
      opacity: 0.9,
      wireframe,
    })),
    [palette, wireframe]
  );

  const sparkMaterials = useMemo(
    () => palette.sparks.map(color => new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      wireframe,
    })),
    [palette, wireframe]
  );

  useEffect(() => () => {
    puffGeo.dispose();
    sparkGeo.dispose();
  }, [puffGeo, sparkGeo]);

  useEffect(() => () => {
    for (const mat of puffMaterials) mat.dispose();
  }, [puffMaterials]);

  useEffect(() => () => {
    for (const mat of sparkMaterials) mat.dispose();
  }, [sparkMaterials]);

  useFrame((_, delta) => {
    let t: number;
    if (previewPlayback && previewPlayback.ready) {
      t = previewPlayback.time;
    } else {
      fallbackTimeRef.current += Math.min(delta, 0.05);
      t = fallbackTimeRef.current;
    }

    if (Math.abs(t - lastTimeRef.current) < 1e-4) return;
    lastTimeRef.current = t;

    for (let i = 0; i < puffs.length; i++) {
      const mesh = puffRefs.current[i];
      if (!mesh) continue;
      const p = puffs[i];
      const theta = p.angle + t * p.speed;
      const radialPulse = 1 + 0.14 * Math.sin(t * 4.2 + p.phase);
      const r = p.ring * radialPulse;
      mesh.position.set(
        Math.cos(theta) * r,
        p.baseY + Math.sin(t * 5.0 + p.phase) * p.bobAmp,
        Math.sin(theta) * r
      );
      const s = p.baseRadius * (0.86 + 0.22 * Math.sin(t * 6.1 + p.phase));
      mesh.scale.set(s * 1.12, s * 0.94, s * 1.12);
      mesh.rotation.set(t * 0.8 + p.phase, theta, t * 0.6);
    }

    for (let i = 0; i < sparks.length; i++) {
      const mesh = sparkRefs.current[i];
      if (!mesh) continue;
      const sp = sparks[i];
      const theta = sp.angle + t * sp.speed;
      const pop = Math.max(0, Math.sin(t * 7.5 + sp.phase));
      mesh.visible = pop > 0.15;
      if (!mesh.visible) continue;
      const r = sp.radius + pop * 16;
      mesh.position.set(
        Math.cos(theta) * r,
        sp.y + Math.cos(t * 6.0 + sp.phase) * 10,
        Math.sin(theta) * r
      );
      const s = sp.scale * pop;
      mesh.scale.set(s * 1.4, s * 0.55, s * 0.55);
      mesh.rotation.set(t * 5 + sp.phase, theta, t * 4);
    }

    invalidate();
  });

  return (
    <group position={center} name="sims4-fight-cloud">
      {puffs.map((p, idx) => (
        <mesh
          key={`puff-${idx}`}
          ref={el => { puffRefs.current[idx] = el; }}
          geometry={puffGeo}
          material={puffMaterials[p.colorIdx]}
          castShadow
          receiveShadow
        />
      ))}
      {sparks.map((_, idx) => (
        <mesh
          key={`spark-${idx}`}
          ref={el => { sparkRefs.current[idx] = el; }}
          geometry={sparkGeo}
          material={sparkMaterials[idx % sparkMaterials.length]}
        />
      ))}
    </group>
  );
}
