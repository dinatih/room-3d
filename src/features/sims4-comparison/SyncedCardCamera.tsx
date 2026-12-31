import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { SimsFpvDamper } from '../scene/sims4/fpvDamping';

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
export const SIMS4_CAMERA_ACTORS = ['sims4-camera-lead', 'sims4-camera-partner'] as const;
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
  followMultiActor = false,
}: {
  bus: CameraSyncBus;
  projection: CameraProjection;
  fpv?: boolean;
  followMultiActor?: boolean;
}) {
  const { camera, size } = useThree();
  const controls = useRef<OrbitControlsImpl>(null);
  const applying = useRef(false);
  const peerRef = useRef<SyncedCameraPeer | null>(null);
  const heightRef = useRef(size.height);
  heightRef.current = size.height;
  const multiActorFrame = useRef({
    center: new THREE.Vector3(),
    lead: new THREE.Vector3(),
    partner: new THREE.Vector3(),
    separation: new THREE.Vector3(),
    zoomPadding: 0,
  });
  const [fpvScratch] = useState(() => ({
    head: null as THREE.Object3D | null,
    damper: new SimsFpvDamper(),
    anchor: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    lPos: new THREE.Vector3(),
    rPos: new THREE.Vector3(),
    fwd: new THREE.Vector3(),
    up: new THREE.Vector3(),
  }));

  useEffect(() => {
    camera.layers.enableAll();
  }, [camera]);

  useFrame(({ scene }) => {
    if (!followMultiActor || fpv) return;
    const lead = scene.getObjectByName(SIMS4_CAMERA_ACTORS[0])?.getObjectByName('b__ROOT_bind__');
    const partner = scene.getObjectByName(SIMS4_CAMERA_ACTORS[1])?.getObjectByName('b__ROOT_bind__');
    if (!lead || !partner) return;

    const frame = multiActorFrame.current;
    lead.getWorldPosition(frame.lead);
    partner.getWorldPosition(frame.partner);
    frame.center.copy(frame.lead).lerp(frame.partner, 0.5).setY(0);
    const halfSpan = frame.separation.subVectors(frame.partner, frame.lead).setY(0).multiplyScalar(0.5);
    const [x, , z] = bus.pose.offset;
    const yaw = Math.atan2(x, z);
    const halfDepth = Math.abs(halfSpan.x * Math.sin(yaw) + halfSpan.z * Math.cos(yaw));
    const halfWidth = Math.abs(halfSpan.x * Math.cos(yaw) - halfSpan.z * Math.sin(yaw));
    // The usual portrait framing already has room for a nearby partner.
    const widthInDepth = halfWidth / (TAN_HALF_MODEL_FOV * size.width / size.height);
    frame.zoomPadding = Math.max(0, halfDepth + widthInDepth - SIMS4_DEFAULT_DISTANCE / 2);
    peerRef.current?.apply(bus.pose);
  });

  useFrame(({ scene, camera }, delta) => {
    const s = fpvScratch;
    if (!fpv) {
      s.head = null;
      return;
    }
    const actor = scene.getObjectByName(SIMS4_CAMERA_ACTORS[0]) ?? scene;
    const head = actor.getObjectByName('b__Head__') ?? null;
    if (head !== s.head) {
      s.head = head;
      s.damper.reset();
    }
    if (!head) return;
    const leftEye = actor.getObjectByName('b__L_Eye__');
    const rightEye = actor.getObjectByName('b__R_Eye__');
    const root = actor.getObjectByName('b__ROOT_bind__') ?? actor;
    root.getWorldPosition(s.anchor);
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
    s.lPos.addScaledVector(s.fwd, 6);
    s.damper.update(delta, s.anchor, s.lPos, s.fwd, s.up);
    camera.position.copy(s.damper.position);
    camera.quaternion.copy(s.damper.rotation);
    camera.up.set(0, 1, 0).applyQuaternion(s.damper.rotation);
  });

  useLayoutEffect(() => {
    if (fpv) return;
    camera.up.set(0, 1, 0);
    const peer: SyncedCameraPeer = {
      apply(pose) {
        const orbit = controls.current;
        if (!orbit) return;
        applying.current = true;
        const frame = multiActorFrame.current;
        orbit.target.fromArray(pose.target);
        if (followMultiActor) orbit.target.add(frame.center);
        const baseDist = Math.max(10, Math.hypot(...pose.offset));
        const dist = baseDist + (followMultiActor ? frame.zoomPadding : 0);
        if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
          const ortho = camera as THREE.OrthographicCamera;
          const placeDist = Math.max(dist, ORTHO_MIN_DISTANCE);
          ortho.position.fromArray(pose.offset).multiplyScalar(placeDist / baseDist).add(orbit.target);
          const visibleHeight = 2 * dist * TAN_HALF_MODEL_FOV;
          ortho.zoom = Math.max(0.05, heightRef.current / visibleHeight);
          ortho.updateProjectionMatrix();
        } else {
          camera.position.fromArray(pose.offset).multiplyScalar(dist / baseDist).add(orbit.target);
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
  }, [bus, camera, projection, fpv, followMultiActor, size.height]);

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
          const target = controls.current.target.clone();
          const offset = camera.position.clone().sub(target);
          let distance = offset.length();
          if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
            const ortho = camera as THREE.OrthographicCamera;
            const visibleHeight = heightRef.current / Math.max(0.05, ortho.zoom);
            distance = visibleHeight / (2 * TAN_HALF_MODEL_FOV);
          }
          if (followMultiActor) target.sub(multiActorFrame.current.center);
          offset.setLength(Math.max(10, distance - (followMultiActor ? multiActorFrame.current.zoomPadding : 0)));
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
