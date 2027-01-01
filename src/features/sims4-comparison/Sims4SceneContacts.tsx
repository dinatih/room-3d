import { createContext, useMemo, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Keys, Quat, Vec3 } from './sims4Asm';
import { mergeContactTarget, sample, sampleContactTarget, SIMS4_LIMB_CHAINS, solveLimb, type Target } from './sims4CuddlePose';
import { fitSims4BedContacts, type Sims4BedSupport } from './sims4BedContacts';
import { fitSims4MassageBed } from './sims4MassageBed';
import { applyAxisContact } from './sims4Hug';

interface ContactBinding {
  actor: number;
  targetActor: number;
  weights: Keys<number>;
}

export type Sims4SceneContact = ContactBinding & (
  { kind: 'axis'; sourceAnchors: [string, string]; anchors: [string, string]; axis: Vec3 }
  | { kind: 'ik'; bone: string; chain: number; tickDuration: number; positions: Keys<Vec3>; rotations: Keys<Quat> }
);

interface SampledActor {
  rig: THREE.Object3D;
  time: number;
}

export const Sims4SceneContactContext = createContext<{
  restore: (actor: number) => void;
  sampled: (actor: number, rig: THREE.Object3D, time: number) => void;
} | null>(null);

function bone(rig: THREE.Object3D, name: string) {
  const match = rig.getObjectByName(name);
  if (!match) throw new Error(`Repère de contact Sims 4 introuvable : ${name}`);
  return match;
}

export function Sims4SceneContacts({ contacts, bed, children }: {
  contacts?: Sims4SceneContact[];
  bed?: Sims4BedSupport;
  children: ReactNode;
}) {
  const actors = useMemo(() => new Map<number, SampledActor>(), []);
  const restores = useMemo(() => new Map<number, (() => void)[]>(), []);
  const context = useMemo(() => ({
    restore(actor: number) {
      restores.get(actor)?.forEach(restore => restore());
      restores.delete(actor);
    },
    sampled(actor: number, rig: THREE.Object3D, time: number) {
      actors.set(actor, { rig, time });
    },
  }), [actors, restores]);

  // Sample both rigs before solving contacts, then let the cards transfer the pose to their skins.
  useFrame(() => {
    function save(actor: number, joint: THREE.Object3D) {
      const position = joint.position.clone();
      const rotation = joint.quaternion.clone();
      const restore = () => {
        joint.position.copy(position);
        joint.quaternion.copy(rotation);
      };
      const list = restores.get(actor);
      if (list) list.unshift(restore);
      else restores.set(actor, [restore]);
    }

    function solveIk(rootOnly: boolean) {
      const targets = new Map<number, Map<number, Target>>();
      for (const contact of contacts ?? []) {
        if (contact.kind !== 'ik' || (contact.chain === 4) !== rootOnly) continue;
        const source = actors.get(contact.actor);
        const target = actors.get(contact.targetActor);
        if (!source || !target) continue;
        const anchor = bone(target.rig, contact.bone);
        const goal = sampleContactTarget(contact, anchor, source.time / contact.tickDuration, 1);
        if (!goal) continue;
        let chains = targets.get(contact.actor);
        if (!chains) targets.set(contact.actor, chains = new Map());
        mergeContactTarget(chains, contact.chain, goal);
      }

      for (const [actor, chains] of targets) {
        const { rig } = actors.get(actor)!;
        for (const [chain, goal] of chains) {
          goal.weight = Math.min(1, goal.weight);
          if (chain === 4) {
            const root = bone(rig, 'b__ROOT_bind__');
            save(actor, root);
            const position = root.getWorldPosition(new THREE.Vector3()).lerp(goal.position, goal.weight);
            const rotation = root.getWorldQuaternion(new THREE.Quaternion()).slerp(goal.rotation, goal.weight);
            root.position.copy(root.parent!.worldToLocal(position));
            root.quaternion.copy(root.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(rotation));
          } else {
            const [upper, lower, tip] = SIMS4_LIMB_CHAINS[chain].map(name => bone(rig, name));
            for (const joint of [upper, lower, tip]) save(actor, joint);
            solveLimb([upper, lower, tip], goal);
          }
        }
      }
    }

    solveIk(true);
    for (const contact of contacts ?? []) {
      if (contact.kind !== 'axis') continue;
      const source = actors.get(contact.actor);
      const target = actors.get(contact.targetActor);
      if (!source || !target) continue;
      const weight = sample(contact.weights, source.time, THREE.MathUtils.lerp);
      applyAxisContact(source.rig, target.rig, contact, weight, rig => save(contact.actor, rig));
    }

    solveIk(false);
    if (bed) {
      const fit = bed.massage ? fitSims4MassageBed : fitSims4BedContacts;
      for (const [actor, { rig }] of actors) fit(rig, bed, joint => save(actor, joint));
    }
    actors.clear();
  }, -0.5);

  return <Sims4SceneContactContext.Provider value={context}>{children}</Sims4SceneContactContext.Provider>;
}
