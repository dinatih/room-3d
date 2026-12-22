import { useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import { getSims4WwPropAnimUrl, getSims4WwPropObjectUrl } from './sims4Types';

function previewTime(playback: PreviewPlayback, duration: number) {
  if (playback.sceneDuration !== undefined || playback.loop === false || playback.time === duration) {
    return Math.min(playback.time, duration);
  }
  return playback.time % duration;
}

interface Sims4WwSinglePropProps {
  prop: Record<string, string>;
  previewPlayback?: PreviewPlayback;
  wireframe?: boolean;
}

function Sims4WwSingleProp({ prop, previewPlayback, wireframe = false }: Sims4WwSinglePropProps) {
  const { invalidate } = useThree();
  const [group, setGroup] = useState<THREE.Group | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionRef = useRef<THREE.AnimationAction | null>(null);
  const playbackRef = useRef(previewPlayback);
  playbackRef.current = previewPlayback;

  const guid = (prop.prop_guids ?? '').split(',').map((s) => s.trim()).find((s) => /^\d+$/.test(s)) ?? '';
  const clipName = (prop.prop_animation_clip_name ?? '').trim();

  // WickedWhims applies x along forward (+Z) and z along +90° (+X).
  const offsetX = 100 * Number(prop.prop_z_offset || 0);
  const offsetY = 100 * Number(prop.prop_y_offset || 0);
  const offsetZ = 100 * Number(prop.prop_x_offset || 0);
  const yaw = (Number(prop.prop_angle_offset || 0) * Math.PI) / 180;
  const propScale = 100 * (Number(prop.prop_scale || 1) || 1);

  useEffect(() => {
    if (!guid) {
      setGroup(null);
      return;
    }
    let cancelled = false;
    let loaded: THREE.Group | null = null;
    const loader = new GLTFLoader();
    loader.load(
      getSims4WwPropObjectUrl(guid),
      (gltf) => {
        if (cancelled) return;
        loaded = gltf.scene;
        loaded.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
          }
        });
        setGroup(loaded);
        invalidate();
      },
      undefined,
      () => {
        if (!cancelled) setGroup(null);
      },
    );
    return () => {
      cancelled = true;
      if (loaded) {
        loaded.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.geometry?.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) m?.dispose();
          }
        });
      }
      setGroup(null);
    };
  }, [guid, invalidate]);

  useEffect(() => {
    if (!group || !guid || !clipName) return;
    let cancelled = false;
    let mixer: THREE.AnimationMixer | null = null;
    const loader = new GLTFLoader();
    loader.load(
      getSims4WwPropAnimUrl(guid, clipName),
      (gltf) => {
        if (cancelled) return;
        const clip = gltf.animations[0];
        if (!clip) return;
        mixer = new THREE.AnimationMixer(group);
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
        const pb = playbackRef.current;
        if (pb && pb.ready && clip.duration > 0) {
          action.time = previewTime(pb, clip.duration);
        }
        mixer.update(0);
        mixerRef.current = mixer;
        actionRef.current = action;
        invalidate();
      },
      undefined,
      () => {
        // Animation clip unavailable for this prop; leave object in rest pose.
      },
    );
    return () => {
      cancelled = true;
      actionRef.current = null;
      mixer?.stopAllAction();
      if (mixer) mixer.uncacheRoot(mixer.getRoot());
      mixerRef.current = null;
      invalidate();
    };
  }, [group, guid, clipName, invalidate]);

  useEffect(() => {
    if (!group) return;
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mats = Array.isArray((obj as THREE.Mesh).material)
          ? ((obj as THREE.Mesh).material as THREE.Material[])
          : [(obj as THREE.Mesh).material as THREE.Material];
        for (const m of mats) {
          if (m && 'wireframe' in m) {
            (m as THREE.MeshStandardMaterial).wireframe = wireframe;
          }
        }
      }
    });
    invalidate();
  }, [group, wireframe, invalidate]);

  useFrame(() => {
    const mixer = mixerRef.current;
    const action = actionRef.current;
    const pb = playbackRef.current;
    if (!mixer || !action || !pb || !pb.ready) return;
    const dur = action.getClip().duration || 0;
    if (dur <= 0) return;
    action.time = previewTime(pb, dur);
    mixer.update(0);
  });

  if (!group) return null;

  return (
    <group position={[offsetX, offsetY, offsetZ]} rotation={[0, yaw, 0]} scale={propScale}>
      <primitive object={group} />
    </group>
  );
}

export interface Sims4WwPropsProps {
  propsList: Record<string, string>[];
  previewPlayback?: PreviewPlayback;
  wireframe?: boolean;
}

export function Sims4WwProps({ propsList, previewPlayback, wireframe = false }: Sims4WwPropsProps) {
  if (!propsList.length) return null;
  return (
    <>
      {propsList.map((prop, index) => (
        <Sims4WwSingleProp
          key={`${prop.prop_id ?? index}-${prop.prop_guids ?? ''}-${prop.prop_animation_clip_name ?? ''}`}
          prop={prop}
          previewPlayback={previewPlayback}
          wireframe={wireframe}
        />
      ))}
    </>
  );
}
