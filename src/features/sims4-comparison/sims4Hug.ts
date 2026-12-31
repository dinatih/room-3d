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
export const hugClipNames = (hugs: readonly Sims4Hug[]) =>
  hugs.flatMap(pair => SIM_ROLES.map(role => pair[role].clip));
export const seatedIntimatePair = (name: string): [string, string] =>
  SIM_ROLES.map(role => `a2a_seated_intimate_${name}_${role}`) as [string, string];
export const sectionalSofaPair = (name: string): [string, string] =>
  SIM_ROLES.map(role => `a2a_sectionalSofas_${name}_${role}`) as [string, string];

export const SEATED_SNUGGLE_PHASES = ['start', 'look', 'nuzzle', 'rub', 'stop', 'fail'] as const;
export type SeatedSnugglePhase = typeof SEATED_SNUGGLE_PHASES[number];
export const seatedSnugglePair = (phase: SeatedSnugglePhase): [string, string] =>
  seatedIntimatePair(`snuggle_${phase}`);

export const SEATED_ARM_STRETCH_PHASES = ['start', 'breathe', 'lookAway', 'succeed', 'fail'] as const;
export const SEATED_HOLD_HANDS_PHASES = ['start', 'breathe', 'caress', 'succeed', 'fail'] as const;
export const SEATED_INTIMATE_IDLE_PHASES = ['breathe', 'nudge', 'sigh', 'smile'] as const;
export const SEATED_KISS_PHASES = ['succeed', 'fail'] as const;
export const SEATED_MAKE_OUT_PHASES = ['start', 'breathe', 'kiss', 'stop', 'fail'] as const;
export const SEATED_PILLOW_TALK_PHASES = ['succeed', 'fail'] as const;
export const SEATED_WHISPER_SECRET_PHASES = ['succeed', 'fail'] as const;
export const SEATED_TICKLE_PHASES = ['succeed', 'fail'] as const;
export const SEATED_ASK_MASSAGE_PHASES = ['succeed', 'fail'] as const;
export const SEATED_GIVE_MASSAGE_PHASES = ['succeed', 'fail'] as const;

export const SECTIONAL_INTIMATE_NAMES = [
  'trans_sit_to_intimate',
  'trans_intimate_to_sit',
  'seated_intimate_idle_breathe',
  'seated_intimate_idle_nudge',
  'seated_intimate_idle_sigh',
  'seated_intimate_idle_smile',
  'sit_trans_sitIntimate_to_sitIntimateWatch',
  'sit_trans_sitIntimateWatch_to_sitIntimate',
  'sitIntimateWatch_posture',
  'sitIntimateWatch_idleWatch',
  'sitIntimateWatch_idleLookAtEachother',
  'sitIntimateWatch_react_cheer_high01',
  'sitIntimateWatch_react_cheer_low01',
  'sitIntimateWatch_react_cry_high01',
  'sitIntimateWatch_react_cry_low01',
  'sitIntimateWatch_react_laugh_high01',
  'sitIntimateWatch_react_laugh_low01',
  'sitIntimateWatch_react_shocked_high01',
  'sitIntimateWatch_react_shocked_low01',
] as const;

export const SEATED_HUG_PAIRS: [string, string][] = [
  ...SEATED_SNUGGLE_PHASES.map(seatedSnugglePair),
  ...SEATED_ARM_STRETCH_PHASES.map(p => seatedIntimatePair(`armStretch_${p}`)),
  ...SEATED_HOLD_HANDS_PHASES.map(p => seatedIntimatePair(`holdHands_${p}`)),
  ...SEATED_INTIMATE_IDLE_PHASES.map(p => seatedIntimatePair(`idle_${p}`)),
  ...SEATED_KISS_PHASES.map(p => seatedIntimatePair(`kiss_${p}`)),
  ...SEATED_MAKE_OUT_PHASES.map(p => seatedIntimatePair(`makeOut_${p}`)),
  ...SEATED_PILLOW_TALK_PHASES.map(p => seatedIntimatePair(`pillowTalk_${p}`)),
  ...SEATED_WHISPER_SECRET_PHASES.map(p => seatedIntimatePair(`whisperSecret_${p}`)),
  ...SEATED_TICKLE_PHASES.map(p => seatedIntimatePair(`tickle_${p}`)),
  ...SEATED_ASK_MASSAGE_PHASES.map(p => seatedIntimatePair(`askMassage_${p}`)),
  ...SEATED_GIVE_MASSAGE_PHASES.map(p => seatedIntimatePair(`giveMassage_${p}`)),
  ...SECTIONAL_INTIMATE_NAMES.map(sectionalSofaPair),
];

// Native Sims 4 partnerIkOffset.x values verified via *.placement.json.
export const SEATED_SNUGGLE_SPACING_CM = 75;
export const SEATED_HOLD_HANDS_SPACING_CM = 73.4;
export const SECTIONAL_SOFA_SPACING_CM = 100;

export interface AxisContactSpec {
  sourceAnchors: readonly [string, string];
  anchors: readonly [string, string];
  axis: readonly [number, number, number];
  reclineEntry?: boolean;
}

interface CommunitySeatedHugScene {
  id: string;
  assets: readonly [string, string];
  clips: readonly [string, string];
  spacingCm?: number;
  axisContact?: AxisContactSpec;
  positiveAffinity: boolean;
}

const LAP_LIE_AXIS_CONTACT: AxisContactSpec = {
  sourceAnchors: ['b__L_Eye__', 'b__R_Eye__'],
  anchors: ['b__L_Thigh__', 'b__R_Thigh__'],
  axis: [1, 0, 0],
};

const LAP_LIE_ENTRY_AXIS_CONTACT: AxisContactSpec = {
  ...LAP_LIE_AXIS_CONTACT,
  reclineEntry: true,
};

export const COMMUNITY_SEATED_HUG_SCENES: readonly CommunitySeatedHugScene[] = [
  {
    id: 'intimate-hug',
    assets: ['ww-8810b968f12b726980e9844b', 'ww-6900c045bc1acd235754fb48'],
    clips: ['Error404Phillips:PosePack_202411052319230647_set_3', 'Error404Phillips:PosePack_202411052319230647_set_4'],
    spacingCm: 76.3,
    positiveAffinity: true,
  },
  {
    id: 'mercuryfoam-lap-1',
    assets: ['ww-dd21088e53622c15294f7a77', 'ww-722fb57c8f80ca652a303510'],
    clips: ['Mercuryfoam:PosePack_202110011013365532_set_1', 'Mercuryfoam:PosePack_202110011013365532_set_2'],
    axisContact: LAP_LIE_AXIS_CONTACT,
    positiveAffinity: true,
  },
  {
    id: 'mercuryfoam-lap-2',
    assets: ['ww-0a52d5d89092fbf50257d9d0', 'ww-fedb21f37d8efcf8cd5305c4'],
    clips: ['Mercuryfoam:PosePack_202110011013365532_set_3', 'Mercuryfoam:PosePack_202110011013365532_set_4'],
    axisContact: LAP_LIE_ENTRY_AXIS_CONTACT,
    positiveAffinity: true,
  },
  {
    id: 'mercuryfoam-lap-3',
    assets: ['ww-6a8ef88e0b8a4067e8a02c06', 'ww-92384b78cb2df0003af4d6b6'],
    clips: ['Mercuryfoam:PosePack_202110011013365532_set_5', 'Mercuryfoam:PosePack_202110011013365532_set_6'],
    axisContact: LAP_LIE_AXIS_CONTACT,
    positiveAffinity: true,
  },
  {
    id: 'mercuryfoam-lap-4',
    assets: ['ww-c9a42ec2ae769798ed7eb4bc', 'ww-5b3b38f274b7d23904b734ef'],
    clips: ['Mercuryfoam:PosePack_202110011013365532_set_7', 'Mercuryfoam:PosePack_202110011013365532_set_8'],
    axisContact: LAP_LIE_AXIS_CONTACT,
    positiveAffinity: true,
  },
  {
    id: 'mercuryfoam-lap-5',
    assets: ['ww-b15428643db96c9cb6d7db3f', 'ww-337dd121be46baf5ea7398a4'],
    clips: ['Mercuryfoam:PosePack_202110011013365532_set_9', 'Mercuryfoam:PosePack_202110011013365532_set_10'],
    axisContact: LAP_LIE_AXIS_CONTACT,
    positiveAffinity: true,
  },
];

export const COMMUNITY_SEATED_HUG_URLS = COMMUNITY_SEATED_HUG_SCENES.flatMap(scene =>
  scene.assets.map(asset => `/animations/sims4/cache/ww/${asset}.aurig.glb`),
);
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

const _axisVec = new Vector3();
const _targetMid = new Vector3();
const _sourceMid = new Vector3();
const _bonePos = new Vector3();
const _origin = new Vector3();
const _targetQuat = new Quaternion();

function midpointInto(rig: Object3D, [left, right]: readonly [string, string], out: Vector3) {
  return bone(rig, left).getWorldPosition(out).lerp(bone(rig, right).getWorldPosition(_bonePos), 0.5);
}

export function applyAxisContact(
  sourceRig: Object3D,
  targetRig: Object3D,
  contact: Pick<AxisContactSpec, 'sourceAnchors' | 'anchors' | 'axis'>,
  weight: number,
  onSave?: (rig: Object3D) => void,
) {
  if (weight <= 0) return;
  const axis = _axisVec.set(contact.axis[0], contact.axis[1], contact.axis[2])
    .applyQuaternion(targetRig.getWorldQuaternion(_targetQuat));
  const gap = midpointInto(targetRig, contact.anchors, _targetMid)
    .sub(midpointInto(sourceRig, contact.sourceAnchors, _sourceMid));
  const distance = gap.dot(axis) * weight;
  const origin = sourceRig.getWorldPosition(_origin).addScaledVector(axis, distance);
  onSave?.(sourceRig);
  sourceRig.position.copy(sourceRig.parent!.worldToLocal(origin));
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
