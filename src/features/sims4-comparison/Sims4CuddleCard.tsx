import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { acquireAnimationLibrary } from '../scene/character/animationLibrary';
import { Sims4ObjectProp } from './Sims4ObjectProp';
import { SIM_ROLES, type CuddlePlayer, type SimRole } from './sims4Asm';
import { CuddleActorPose, sampleCuddleBed, type CuddlePose } from './sims4CuddlePose';
import { getSims4CacheMixamoPath } from './sims4Types';

export type RegisterRigs = Record<SimRole, (rig: THREE.Object3D | null) => void>;

export interface CuddleCardProps {
  player: CuddlePlayer;
  pose: CuddlePose;
}

export function Sims4CuddleCard({
  player, pose, wireframe, showBed, aurig, children,
}: CuddleCardProps & {
  wireframe: boolean;
  showBed: boolean;
  aurig: boolean;
  children: (register: RegisterRigs) => ReactNode;
}) {
  const stage = useRef<THREE.Group>(null);
  const bed = useRef<THREE.Group | null>(null);
  const [x, setX] = useState<THREE.Object3D | null>(null);
  const [y, setY] = useState<THREE.Object3D | null>(null);
  const [error, setError] = useState<Error>();
  const register = useMemo(() => ({ x: setX, y: setY }), []);
  const actors = useRef<Record<SimRole, CuddleActorPose> | null>(null);
  const status = useRef<(typeof player)['frame'] | null>(null);
  const bedFrame = useRef<(typeof player)['frame'] | null>(null);

  useEffect(() => {
    if (!showBed) bed.current = null;
  }, [showBed]);

  useEffect(() => {
    if (!x || !y) return;
    let active = true;
    const libraries = aurig ? null : { x: acquireAnimationLibrary(x), y: acquireAnimationLibrary(y) };
    const prepare = async (role: SimRole, rig: THREE.Object3D) => {
      if (!libraries) return new CuddleActorPose(rig, player.assets.aurig, true);
      const clips = await Promise.all(player.variants.map(async variant => {
        const name = variant.controllers[role].clip;
        const path = getSims4CacheMixamoPath(name);
        const clip = await libraries[role].prepare(path, path, player.assets.mixamo[name]);
        return [name, clip] as const;
      }));
      return new CuddleActorPose(rig, Object.fromEntries(clips), false);
    };
    void Promise.all([prepare('x', x), prepare('y', y)]).then(([xPose, yPose]) => {
      if (!active) return;
      actors.current = { x: xPose, y: yPose };
      status.current = null;
    }).catch(error => {
      if (active) setError(error);
    });
    return () => {
      active = false;
      for (const role of SIM_ROLES) libraries?.[role].release();
      actors.current = null;
    };
  }, [aurig, player, x, y]);

  useFrame(() => {
    const group = stage.current;
    if (!group) return;
    const mirror = player.mirrored ? -1 : 1;
    const pair = actors.current;
    group.visible = Boolean(pair);
    if (!pair) return;
    if (status.current !== player.frame || group.scale.x !== mirror || (bed.current && bedFrame.current !== player.frame)) {
      // Evaluate all IK in the unreflected bed frame. The shared scene reflection
      // changes the bed and both actors together, including their solved contacts.
      group.scale.x = 1;
      group.updateWorldMatrix(true, true);
      const placement = pose.sample();
      if (bed.current) {
        sampleCuddleBed(bed.current, player);
        bedFrame.current = player.frame;
      }
      for (const role of SIM_ROLES) {
        pair[role].sample(role, player.frame);
        pair[role].placePelvis(placement[role].pelvis, placement[role].rotation);
        pair[role].reach(placement[role].targets);
      }
      status.current = player.frame;
      group.scale.x = mirror;
      group.updateWorldMatrix(true, true);
    }
  });

  if (error) throw error;

  return (
    <group ref={stage} name="Bed_Cuddle_Asleep_Idle" visible={false}>
      {children(register)}
      {showBed && <Sims4ObjectProp objectKey="bed_cuddle" wireframe={wireframe}
        onLoaded={group => { bed.current = group; bedFrame.current = null; }}
        onStatus={status => { if (status.error) setError(new Error(status.error)); }} />}
    </group>
  );
}
