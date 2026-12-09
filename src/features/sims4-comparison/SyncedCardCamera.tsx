import { useEffect, useLayoutEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import type * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';

export type CameraProjection = 'persp' | 'ortho';

export interface SyncedCameraPose {
  target: [number, number, number];
  offset: [number, number, number];
}

export interface SyncedCameraPeer {
  apply: (pose: SyncedCameraPose) => void;
}

export interface CameraSyncBus {
  pose: SyncedCameraPose;
  peers: Set<SyncedCameraPeer>;
  broadcast: (next: SyncedCameraPose, source?: SyncedCameraPeer) => void;
}

export const SIMS4_DEFAULT_TARGET: [number, number, number] = [0, 92, 0];
export const SIMS4_DEFAULT_DISTANCE = 440;
export const SIMS4_DEFAULT_YAW = Math.PI / 4;
export const SIMS4_DEFAULT_OFFSET: [number, number, number] = [
  Math.sin(SIMS4_DEFAULT_YAW) * SIMS4_DEFAULT_DISTANCE,
  0,
  Math.cos(SIMS4_DEFAULT_YAW) * SIMS4_DEFAULT_DISTANCE,
];
const MODEL_CAMERA_FOV = 28;
const TAN_HALF_MODEL_FOV = Math.tan((MODEL_CAMERA_FOV / 2) * (Math.PI / 180));
const ORTHO_MIN_DISTANCE = 500;

export function createCameraSyncBus(): CameraSyncBus {
  const bus: CameraSyncBus = {
    pose: {
      target: [...SIMS4_DEFAULT_TARGET],
      offset: [...SIMS4_DEFAULT_OFFSET],
    },
    peers: new Set(),
    broadcast(next, source) {
      bus.pose = next;
      for (const peer of bus.peers) {
        if (peer !== source) peer.apply(next);
      }
    },
  };
  return bus;
}

export function SyncedCardCamera({
  bus,
  projection,
}: {
  bus: CameraSyncBus;
  projection: CameraProjection;
}) {
  const { camera, size } = useThree();
  const controls = useRef<OrbitControlsImpl>(null);
  const applying = useRef(false);
  const peerRef = useRef<SyncedCameraPeer | null>(null);
  const heightRef = useRef(size.height);
  heightRef.current = size.height;

  useEffect(() => {
    camera.layers.enableAll();
  }, [camera]);

  useLayoutEffect(() => {
    const peer: SyncedCameraPeer = {
      apply(pose) {
        const orbit = controls.current;
        if (!orbit) return;
        applying.current = true;
        orbit.target.set(pose.target[0], pose.target[1], pose.target[2]);
        const dist = Math.max(10, Math.hypot(pose.offset[0], pose.offset[1], pose.offset[2]));
        if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
          const ortho = camera as THREE.OrthographicCamera;
          const placeDist = Math.max(dist, ORTHO_MIN_DISTANCE);
          const scale = placeDist / dist;
          ortho.position.set(
            pose.target[0] + pose.offset[0] * scale,
            pose.target[1] + pose.offset[1] * scale,
            pose.target[2] + pose.offset[2] * scale,
          );
          const visibleHeight = 2 * dist * TAN_HALF_MODEL_FOV;
          ortho.zoom = Math.max(0.05, heightRef.current / visibleHeight);
          ortho.updateProjectionMatrix();
        } else {
          camera.position.set(
            pose.target[0] + pose.offset[0],
            pose.target[1] + pose.offset[1],
            pose.target[2] + pose.offset[2],
          );
        }
        orbit.update();
        applying.current = false;
      },
    };
    peerRef.current = peer;
    bus.peers.add(peer);
    peer.apply(bus.pose);
    return () => {
      bus.peers.delete(peer);
      if (peerRef.current === peer) peerRef.current = null;
    };
  }, [bus, camera, projection, size.height]);

  return (
    <>
      {projection === 'ortho' ? (
        <OrthographicCamera makeDefault near={1} far={10000} />
      ) : (
        <PerspectiveCamera makeDefault fov={MODEL_CAMERA_FOV} near={1} far={10000} />
      )}
      <OrbitControls
        key={projection}
        ref={controls}
        makeDefault
        enableDamping={false}
        onChange={() => {
          if (applying.current || !controls.current) return;
          const target = controls.current.target;
          const offset = camera.position.clone().sub(target);
          if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
            const ortho = camera as THREE.OrthographicCamera;
            const visibleHeight = heightRef.current / Math.max(0.05, ortho.zoom);
            const equivDist = Math.max(10, visibleHeight / (2 * TAN_HALF_MODEL_FOV));
            const len = offset.length();
            if (len > 1e-4) offset.multiplyScalar(equivDist / len);
          }
          bus.broadcast(
            {
              target: [target.x, target.y, target.z],
              offset: [offset.x, offset.y, offset.z],
            },
            peerRef.current ?? undefined,
          );
        }}
      />
    </>
  );
}
