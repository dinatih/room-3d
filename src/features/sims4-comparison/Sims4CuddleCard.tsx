import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Sims4ObjectProp } from './Sims4ObjectProp';
import { Sims4StudioFurniture, STUDIO_BED_MATTRESS_Y } from './Sims4StudioFurniture';
import { SIM_ROLES, type CuddlePlayer, type SimRole } from './sims4Asm';
import { useAstraMultiActor } from './AstraMultiActorDebug';
import { CuddleActorPose, sampleCuddleBed, type CuddlePose } from './sims4CuddlePose';

export type RegisterRigs = Record<SimRole, (rig: THREE.Object3D | null) => void>;

export interface CuddleCardProps {
  player: CuddlePlayer;
  pose: CuddlePose;
}

export function Sims4CuddleCard({
  player, pose, wireframe, showBed, studioFurniture, fullLivingRoom = false, cutLivingRoomWalls = false, children,
}: CuddleCardProps & {
  wireframe: boolean;
  showBed: boolean;
  studioFurniture: boolean;
  fullLivingRoom?: boolean;
  cutLivingRoomWalls?: boolean;
  children: (register: RegisterRigs) => ReactNode;
}) {
  const debug = useAstraMultiActor();
  const guides = useRef<THREE.Group>(null);
  const lastDebug = useRef<typeof debug>(undefined);
  const stage = useRef<THREE.Group>(null);
  const cast = useRef<THREE.Group>(null);
  const bed = useRef<THREE.Group | null>(null);
  const [x, setX] = useState<THREE.Object3D | null>(null);
  const [y, setY] = useState<THREE.Object3D | null>(null);
  const [error, setError] = useState<Error>();
  const register = useMemo(() => ({ x: setX, y: setY }), []);
  const actors = useRef<Record<SimRole, CuddleActorPose> | null>(null);
  const status = useRef<(typeof player)['frame'] | null>(null);
  const bedFrame = useRef<(typeof player)['frame'] | null>(null);
  const loadBed = showBed && !studioFurniture;
  const bedHeightDelta = showBed && studioFurniture ? STUDIO_BED_MATTRESS_Y - pose.blanketY : 0;
  const previousBedHeightDelta = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!loadBed) bed.current = null;
  }, [loadBed]);

  useLayoutEffect(() => {
    if (!x || !y) return;
    const pair = {
      x: new CuddleActorPose(x, player.assets.aurig),
      y: new CuddleActorPose(y, player.assets.aurig),
    };
    actors.current = pair;
    status.current = null;
    return () => {
      for (const role of SIM_ROLES) pair[role].restoreRigOrigin();
      actors.current = null;
    };
  }, [player, x, y]);

  useFrame(() => {
    const group = stage.current;
    const castGroup = cast.current;
    if (!group || !castGroup) return;
    const mirror = player.mirrored ? -1 : 1;
    const pair = actors.current;
    group.visible = Boolean(pair);
    if (!pair) return;
    if (lastDebug.current !== debug || status.current !== player.frame || group.scale.x !== mirror ||
        previousBedHeightDelta.current !== bedHeightDelta ||
        (bed.current && bedFrame.current !== player.frame)) {
      // Evaluate all IK in the unreflected bed frame. The shared scene reflection
      // changes the bed and both actors together, including their solved contacts.
      group.scale.x = 1;
      castGroup.position.set(0, 0, 0);
      castGroup.quaternion.identity();
      group.updateWorldMatrix(true, true);
      if (bed.current) {
        sampleCuddleBed(bed.current, player);
        bedFrame.current = player.frame;
      }
      const placement = pose.sample(player.frame);
      for (const role of SIM_ROLES) {
        pair[role].sample(role, player.frame);
        const { pelvis, rotation } = placement[role];
        pair[role].placePelvis(pelvis, rotation);
      }
      for (const [index, role] of SIM_ROLES.entries()) {
        const targets = placement[role].targets;
        pair[role].reach(targets);
        if (debug.targets && guides.current) {
          for (const chain of [0, 1]) {
            const marker = guides.current.children[index * 2 + chain];
            const target = targets.get(chain);
            marker.visible = Boolean(target);
            if (target) marker.position.copy(target.position);
          }
        }
      }
      castGroup.position.y = bedHeightDelta;
      previousBedHeightDelta.current = bedHeightDelta;
      castGroup.visible = true;
      status.current = player.frame;
      lastDebug.current = debug;
      group.scale.x = mirror;
      group.updateWorldMatrix(true, true);
    }
  }, -0.5);

  if (error) throw error;

  return (
    <group ref={stage} name="Bed_Cuddle_Asleep_Idle" visible={false}>
      <group ref={cast} name="CuddleActors">{children(register)}
        {debug.targets && <group ref={guides} name="Wrist IK targets">
          {SIM_ROLES.flatMap(role => [0, 1].map(chain => (
            <mesh key={role + chain} renderOrder={2}>
              <sphereGeometry args={[1.5, 12, 8]} />
              <meshBasicMaterial color={role === 'x' ? '#38c8ff' : '#ff4444'} depthTest={false} />
            </mesh>
          )))}
        </group>}
      </group>
      {showBed && (studioFurniture
        ? <Sims4StudioFurniture furnitureKey="bed" clip="bed_cuddle" wireframe={wireframe} fullLivingRoom={fullLivingRoom} cutLivingRoomWalls={cutLivingRoomWalls} />
        : <Sims4ObjectProp objectKey="bed_cuddle" wireframe={wireframe}
            onLoaded={group => {
              bed.current = group;
              bedFrame.current = null;
            }}
            onStatus={status => { if (status.error) setError(new Error(status.error)); }} />
      )}
    </group>
  );
}
