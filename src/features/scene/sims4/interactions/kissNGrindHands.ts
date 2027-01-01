import { MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { mergeContactTarget, sampleContactTarget, SIMS4_LIMB_CHAINS, solveLimb, type Target } from '../../../sims4-comparison/sims4CuddlePose';
import type { Sims4SceneContact } from '../../../sims4-comparison/Sims4SceneContacts';

type Role = 0 | 1;
export type KissNGrindHandContact = Extract<Sims4SceneContact, { kind: 'ik' }> & {
  actor: Role; targetActor: Role; chain: 0 | 1;
};
export type KissNGrindHandsFrame = { clip: string; role: Role; contacts: readonly KissNGrindHandContact[] };
type Sample = KissNGrindHandsFrame & { rig: Object3D; time: number; weight: number };

export function isKissNGrindHandContact(contact: Sims4SceneContact): contact is KissNGrindHandContact {
  return contact.kind === 'ik' && (contact.chain === 0 || contact.chain === 1)
    && (contact.actor === 0 || contact.actor === 1) && contact.targetActor === 1 - contact.actor;
}

export function createKissNGrindHands() {
  const pending = new Map<object, [Sample?, Sample?]>();
  const restored = new Map<Object3D, Quaternion>();
  const bones = new WeakMap<Object3D, Map<string, Object3D>>();
  function bone(rig: Object3D, name: string) {
    let joints = bones.get(rig);
    if (!joints) bones.set(rig, joints = new Map());
    let joint = joints.get(name);
    if (!joint) {
      joint = rig.getObjectByName(name);
      if (!joint) throw new Error(`Repère IK Kiss-n-Grind introuvable · ${rig.name}/${name}`);
      joints.set(name, joint);
    }
    return joint;
  }
  const elbow = new Vector3();
  const shoulder = new Vector3();
  const wrist = new Vector3();
  return {
    sample(pair: object, frame: KissNGrindHandsFrame, rig: Object3D, time: number, weight: number) {
      let roles = pending.get(pair);
      if (!roles) pending.set(pair, roles = []);
      roles[frame.role] = { ...frame, rig, time, weight };
    },
    restore() {
      for (const [joint, rotation] of restored) joint.quaternion.copy(rotation);
      restored.clear();
      pending.clear();
    },
    apply() {
      for (const [first, second] of pending.values()) {
        if (!first || !second || first.clip !== second.clip) continue;
        const actors = [first, second];
        const targets = [new Map<number, Target>(), new Map<number, Target>()];
        // Snapshot both actors' goals before rotating either of their rigs.
        for (const contact of first.contacts) {
          const source = actors[contact.actor];
          const parent = bone(actors[contact.targetActor].rig, contact.bone);
          const target = sampleContactTarget(contact, parent, source.time / contact.tickDuration, source.weight);
          if (target) mergeContactTarget(targets[contact.actor], contact.chain, target);
        }
        for (const [role, goals] of targets.entries()) {
          const rig = actors[role].rig;
          for (const [chain, goal] of goals) {
            const [upper, lower, hand] = SIMS4_LIMB_CHAINS[chain].map(name => bone(rig, name));
            upper.getWorldPosition(shoulder);
            lower.getWorldPosition(elbow);
            hand.getWorldPosition(wrist);
            const forearm = elbow.distanceTo(wrist);
            const reach = shoulder.distanceTo(elbow) + forearm;
            const weight = Math.min(1, goal.weight)
              * (1 - MathUtils.smoothstep(shoulder.distanceTo(goal.position), reach, reach + forearm));
            if (weight <= 0) continue;
            for (const joint of [upper, lower, hand]) restored.set(joint, joint.quaternion.clone());
            solveLimb([upper, lower, hand], { ...goal, weight });
          }
        }
      }
      pending.clear();
    },
  };
}
