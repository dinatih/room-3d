import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { acquireAnimationLibrary } from '../scene/character/animationLibrary';
import { Sims4ObjectProp } from './Sims4ObjectProp';
import { fitSims4BedSupport, makeSims4BedSurface, type Sims4BedSurface } from './Sims4BedSupport';
import { SIM_ROLES, type SimRole } from './sims4Asm';
import { CuddleActorPose, type CuddlePose } from './sims4CuddlePose';
import type { DuoPlayback } from './sims4Duos';
import { getSims4CacheMixamoPath } from './sims4Types';

export type RegisterRigs = Record<SimRole, (rig: THREE.Object3D | null) => void>;

export interface CuddleCardProps {
  player: DuoPlayback;
  pose?: CuddlePose;
}

export function Sims4CuddleCard({
  player, pose, wireframe, showBed, aurig, fitBed = false, children,
}: CuddleCardProps & {
  wireframe: boolean;
  showBed: boolean;
  aurig: boolean;
  fitBed?: boolean;
  children: (register: RegisterRigs) => ReactNode;
}) {
  const stage = useRef<THREE.Group>(null);
  const cast = useRef<THREE.Group>(null);
  const bed = useRef<THREE.Group | null>(null);
  const bedSurface = useRef<Sims4BedSurface | null>(null);
  const [x, setX] = useState<THREE.Object3D | null>(null);
  const [y, setY] = useState<THREE.Object3D | null>(null);
  const [error, setError] = useState<Error>();
  const register = useMemo(() => ({ x: setX, y: setY }), []);
  const actors = useRef<Record<SimRole, CuddleActorPose> | null>(null);
  const status = useRef<(typeof player)['frame'] | null>(null);
  const bedFrame = useRef<(typeof player)['frame'] | null>(null);
  const fitted = useRef(false);
  const support = pose?.support;
  const calibrate = fitBed && Boolean(pose);
  const loadBed = showBed || calibrate;
  useEffect(() => {
    if (!loadBed) bed.current = null;
  }, [loadBed]);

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
      for (const role of SIM_ROLES) {
        actors.current?.[role].restoreRigOrigin();
        libraries?.[role].release();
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
    if (status.current !== player.frame || group.scale.x !== mirror || fitted.current !== Boolean(support?.ready) ||
        (bed.current && bedFrame.current !== player.frame)) {
      // Evaluate all IK in the unreflected bed frame. The shared scene reflection
      // changes the bed and both actors together, including their solved contacts.
      group.scale.x = 1;
      castGroup.position.set(0, 0, 0);
      castGroup.quaternion.identity();
      group.updateWorldMatrix(true, true);
      const samplePair = (calibration = false) => {
        const frame = calibration && pose ? pose.previewFrame : player.frame;
        const placement = pose?.sample(calibration ? pose.previewFrame : undefined);
        for (const role of SIM_ROLES) {
          pair[role].sample(role, frame);
          if (placement) {
            pair[role].placePelvis(placement[role].pelvis, placement[role].rotation);
            pair[role].reach(placement[role].targets);
          }
        }
      };
      if (calibrate && bedSurface.current && support && !support.ready) {
        castGroup.visible = true;
        samplePair(true);
        const pivot = new THREE.Vector3();
        const head = new THREE.Vector3();
        const point = new THREE.Vector3();
        const legs = new Set<THREE.Object3D>();
        for (const role of SIM_ROLES) {
          pivot.add(pair[role].pelvis.getWorldPosition(point));
          head.add(pair[role].rig.getObjectByName('b__Head__')!.getWorldPosition(point));
          legs.add(pair[role].rig.getObjectByName('b__L_Thigh__')!);
          legs.add(pair[role].rig.getObjectByName('b__R_Thigh__')!);
        }
        fitSims4BedSupport(castGroup, bedSurface.current, pivot.multiplyScalar(0.5), head.multiplyScalar(0.5), legs);
        support.position.copy(castGroup.position);
        support.rotation.copy(castGroup.quaternion);
        support.ready = true;
        castGroup.position.set(0, 0, 0);
        castGroup.quaternion.identity();
        castGroup.updateWorldMatrix(true, true);
      }
      if (bed.current) {
        pose?.updateBed(bed.current);
        bedFrame.current = player.frame;
      }
      samplePair();
      const weight = pose?.previewWeight() ?? 0;
      castGroup.visible = weight === 0 || Boolean(support?.ready);
      if (support) {
        castGroup.position.copy(support.position).multiplyScalar(weight);
        castGroup.quaternion.slerp(support.rotation, weight);
      }
      fitted.current = Boolean(support?.ready);
      status.current = player.frame;
      group.scale.x = mirror;
      group.updateWorldMatrix(true, true);
    }
  });

  if (error) throw error;

  return (
    <group ref={stage} name={pose ? 'Bed_Cuddle_Asleep_Idle' : 'Sims4Duo'} visible={false}>
      <group ref={cast} name="CuddleActors">{children(register)}</group>
      {loadBed && (
        <group visible={showBed}>
          <Sims4ObjectProp objectKey="bed_cuddle" wireframe={wireframe}
            onLoaded={group => {
              bed.current = group;
              bedFrame.current = null;
              if (calibrate && !support?.ready) bedSurface.current = makeSims4BedSurface(group);
            }}
            onStatus={status => { if (status.error) setError(new Error(status.error)); }} />
        </group>
      )}
    </group>
  );
}
