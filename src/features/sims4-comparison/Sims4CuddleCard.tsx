import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { acquireAnimationLibrary } from '../scene/character/animationLibrary';
import { Sims4ObjectProp } from './Sims4ObjectProp';
import { SIM_ROLES, type CuddlePlayer, type SimRole } from './sims4Asm';
import { useAstraDuo } from './AstraDuoDebug';
import { alignCuddlePair, fitCuddleLimbs, CuddleActorPose, sampleCuddleBed, type CuddlePose } from './sims4CuddlePose';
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
  aurig: boolean | 'y';
  children: (register: RegisterRigs) => ReactNode;
}) {
  const debug = useAstraDuo();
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
  const loadBed = showBed;
  useEffect(() => {
    if (!loadBed) bed.current = null;
  }, [loadBed]);

  useEffect(() => {
    if (!x || !y) return;
    let active = true;
    const libraries = {
      x: aurig === true ? null : acquireAnimationLibrary(x),
      y: aurig ? null : acquireAnimationLibrary(y),
    };
    const prepare = async (role: SimRole, rig: THREE.Object3D) => {
      const library = libraries[role];
      if (!library) return new CuddleActorPose(rig, player.assets.aurig, true);
      const clips = await Promise.all(player.variants.map(async variant => {
        const name = variant.controllers[role].clip;
        const path = getSims4CacheMixamoPath(name);
        const clip = await library.prepare(path, path, player.assets.mixamo[name]);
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
      for (const role of SIM_ROLES) {
        actors.current?.[role].restoreRigOrigin();
        libraries[role]?.release();
      }
      actors.current = null;
    };
  }, [aurig, player, x, y]);

  useFrame(() => {
    const group = stage.current;
    const castGroup = cast.current;
    if (!group || !castGroup) return;
    const mirror = player.mirrored ? -1 : 1;
    const pair = actors.current;
    group.visible = Boolean(pair);
    if (!pair) return;
    if (lastDebug.current !== debug || status.current !== player.frame || group.scale.x !== mirror ||
        (bed.current && bedFrame.current !== player.frame)) {
      // Evaluate all IK in the unreflected bed frame. The shared scene reflection
      // changes the bed and both actors together, including their solved contacts.
      group.scale.x = 1;
      castGroup.position.set(0, 0, 0);
      castGroup.quaternion.identity();
      group.updateWorldMatrix(true, true);
      const samplePair = (frame = player.frame) => {
        const placement = pose.sample(frame);
        for (const role of SIM_ROLES) {
          pair[role].sample(role, frame);
          const { pelvis, rootBind, rotation } = placement[role];
          pair[role].placePelvis(pair[role].isAurig ? pelvis : rootBind, rotation);
        }
        const looping = frame.every(layer => /_loop[12]_x$/.test(layer.variant.controllers.x.clip));
        const scale = debug.adapt && looping && aurig !== true ? alignCuddlePair(pair, placement) : null;
        const targets = SIM_ROLES.map(role => placement[role].targets(aurig === true ? undefined : pair));
        for (const [index, role] of SIM_ROLES.entries()) {
          if (scale) fitCuddleLimbs(role, pair, placement, scale, targets[index]);
          pair[role].reach(targets[index]);
          if (debug.targets && guides.current) {
            for (const chain of [0, 1]) {
              const marker = guides.current.children[index * 2 + chain];
              const target = targets[index].get(chain);
              marker.visible = Boolean(target);
              if (target) marker.position.copy(target.position);
            }
          }
        }
      };
      if (bed.current) {
        sampleCuddleBed(bed.current, player);
        bedFrame.current = player.frame;
      }
      samplePair();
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
      {loadBed && (
        <group visible={showBed}>
          <Sims4ObjectProp objectKey="bed_cuddle" wireframe={wireframe}
            onLoaded={group => {
              bed.current = group;
              bedFrame.current = null;
            }}
            onStatus={status => { if (status.error) setError(new Error(status.error)); }} />
        </group>
      )}
    </group>
  );
}
