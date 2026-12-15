import { useEffect, useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';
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
const FPV_CAMERA_FOV = 65;
const FPV_PITCH_RAD = THREE.MathUtils.degToRad(12);
const HEAD_LOCAL_FORWARD = new THREE.Vector3(-Math.sin(FPV_PITCH_RAD), Math.cos(FPV_PITCH_RAD), 0);
const HEAD_LOCAL_UP = new THREE.Vector3(Math.cos(FPV_PITCH_RAD), Math.sin(FPV_PITCH_RAD), 0);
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
  fpv = false,
}: {
  bus: CameraSyncBus;
  projection: CameraProjection;
  fpv?: boolean;
}) {
  const { camera, size } = useThree();
  const controls = useRef<OrbitControlsImpl>(null);
  const applying = useRef(false);
  const peerRef = useRef<SyncedCameraPeer | null>(null);
  const heightRef = useRef(size.height);
  heightRef.current = size.height;
  const fpvScratch = useRef({
    quat: new THREE.Quaternion(),
    lPos: new THREE.Vector3(),
    rPos: new THREE.Vector3(),
    fwd: new THREE.Vector3(),
    up: new THREE.Vector3(),
    look: new THREE.Vector3(),
  });

  useEffect(() => {
    camera.layers.enableAll();
  }, [camera]);

  useFrame(({ scene }) => {
    if (!fpv) return;
    const head = scene.getObjectByName('b__Head__');
    if (!head) return;
    const leftEye = scene.getObjectByName('b__L_Eye__');
    const rightEye = scene.getObjectByName('b__R_Eye__');
    const s = fpvScratch.current;
    head.getWorldQuaternion(s.quat);
    if (leftEye && rightEye) {
      leftEye.getWorldPosition(s.lPos);
      rightEye.getWorldPosition(s.rPos);
      s.lPos.lerp(s.rPos, 0.5);
    } else {
      head.getWorldPosition(s.lPos);
    }
    s.fwd.copy(HEAD_LOCAL_FORWARD).applyQuaternion(s.quat).normalize();
    s.up.copy(HEAD_LOCAL_UP).applyQuaternion(s.quat).normalize();
    camera.position.copy(s.lPos).addScaledVector(s.fwd, 6);
    camera.up.copy(s.up);
    s.look.copy(camera.position).addScaledVector(s.fwd, 100);
    camera.lookAt(s.look);
  });

  useLayoutEffect(() => {
    if (fpv) return;
    camera.up.set(0, 1, 0);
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
  }, [bus, camera, projection, fpv, size.height]);

  return (
    <>
      {!fpv && projection === 'ortho' ? (
        <OrthographicCamera makeDefault near={1} far={10000} />
      ) : (
        <PerspectiveCamera makeDefault fov={fpv ? FPV_CAMERA_FOV : MODEL_CAMERA_FOV} near={1} far={10000} />
      )}
      {!fpv && <OrbitControls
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
      />}
    </>
  );
}
