import { Euler, Quaternion, Vector3 } from 'three';
import type { Object3D } from 'three';
import { SIM_ROLES, type Contact, type Quat, type SimRole, type Vec3 } from './sims4Asm';
import { mergeContactTarget, sampleContactTarget, solveLimb, type Target } from './sims4CuddlePose';

import standingHugs from './sims4StandingHugs.json';

export const STANDING_HUG_PAIRS = standingHugs.map(name => SIM_ROLES.map(role => `${name}_${role}`));

type HugRole = {
  clip: string;
  tickDuration: number;
  offsetPosition: Vec3;
  offsetRotation: Quat;
  contacts: (Contact & { actor: SimRole })[];
};

export type Sims4Hug = Record<SimRole, HugRole>;
export type Sims4HugManifest = Sims4Hug & { variants: Sims4Hug[] };
export const hugClipNames = (hug: Sims4HugManifest) =>
  [hug, ...hug.variants].flatMap(pair => SIM_ROLES.map(role => pair[role].clip));
export const SEATED_SNUGGLE_PHASES = ['start', 'look', 'nuzzle', 'rub', 'stop', 'fail'] as const;
export const SEATED_SNUGGLE_LOOPS = ['look', 'nuzzle', 'rub'] as const;
export type SeatedSnugglePhase = typeof SEATED_SNUGGLE_PHASES[number];
export const seatedSnugglePair = (phase: SeatedSnugglePhase): [string, string] =>
  SIM_ROLES.map(role => `a2a_seated_intimate_snuggle_${phase}_${role}`) as [string, string];
export const SEATED_HUG_PAIRS = SEATED_SNUGGLE_PHASES.map(seatedSnugglePair);
// Native Sims 4 partnerIkOffset.x (0.75 m) from a2a_seated_intimate_snuggle_*.placement.json.
export const SEATED_SNUGGLE_SPACING_CM = 75;
export type HugControls = { paused: boolean };

const ARM_BONES = [
  ['b__L_UpperArm__', 'b__L_Forearm__', 'b__L_Hand__'],
  ['b__R_UpperArm__', 'b__R_Forearm__', 'b__R_Hand__'],
] as const;

function bone(rig: Object3D, name: string) {
  const node = rig.getObjectByName(name);
  if (!node) throw new Error(`Repère du câlin Sims 4 introuvable : ${name}`);
  return node;
}

export function hugPartnerTransform(hug: Sims4Hug) {
  const inverseLead = new Quaternion(...hug.x.offsetRotation).normalize().invert();
  const offset = new Vector3(...hug.y.offsetPosition)
    .sub(new Vector3(...hug.x.offsetPosition)).applyQuaternion(inverseLead).multiplyScalar(100);
  const rotation = inverseLead.multiply(new Quaternion(...hug.y.offsetRotation).normalize());
  return { offset, rotation, yaw: new Euler().setFromQuaternion(rotation, 'YXZ').y };
}

export function bindHugContacts(hug: Sims4Hug, rigs: Record<SimRole, Object3D>) {
  const roles = SIM_ROLES.map(role => ({
    arms: ARM_BONES.map(([upper, lower, hand]): [Object3D, Object3D, Object3D] =>
      [bone(rigs[role], upper), bone(rigs[role], lower), bone(rigs[role], hand)]),
    contacts: hug[role].contacts.map(contact => ({ contact, parent: bone(rigs[contact.actor], contact.bone) })),
    tickDuration: hug[role].tickDuration,
  }));
  const wrist = new Vector3();
  return (time: number, ik: boolean, inspect?: (index: number, wrist: Vector3, target: Vector3) => void) => {
    // Sample all targets before applying a correction to either rig.
    const targets = roles.map(({ contacts, tickDuration }) => {
      const byChain = new Map<number, Target>();
      const tick = time / tickDuration;
      for (const { contact, parent } of contacts) {
        const target = sampleContactTarget(contact, parent, tick, 1);
        if (target) mergeContactTarget(byChain, contact.chain, target);
      }
      return byChain;
    });
    for (const [index, { arms }] of roles.entries()) {
      for (const [chain, target] of targets[index]) {
        const arm = arms[chain];
        if (ik) solveLimb(arm, { ...target, weight: Math.min(1, target.weight) });
        if (inspect) inspect(index * ARM_BONES.length + chain, arm[2].getWorldPosition(wrist), target.position);
      }
    }
  };
}
