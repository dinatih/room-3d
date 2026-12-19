import * as THREE from 'three';
import { resolveTargetBoneName } from '../scene/retargeting/boneResolver';
import { SIMS4_BONE_NAMES } from '../scene/retargeting/sims4BoneNames';
import { clipTime, SIM_ROLES, type AsmFrame, type Contact, type CuddlePlayer, type Keys, type Quat, type SimRole, type Vec3 } from './sims4Asm';

const CM_PER_METRE = 100;
export const SIMS4_LIMB_CHAINS = [
  [['b__L_UpperArm__', 'b__L_Forearm__', 'b__L_Hand__'], ['LeftArm', 'LeftForeArm', 'LeftHand']],
  [['b__R_UpperArm__', 'b__R_Forearm__', 'b__R_Hand__'], ['RightArm', 'RightForeArm', 'RightHand']],
  [['b__L_Thigh__', 'b__L_Calf__', 'b__L_Foot__'], ['LeftUpLeg', 'LeftLeg', 'LeftFoot']],
  [['b__R_Thigh__', 'b__R_Calf__', 'b__R_Foot__'], ['RightUpLeg', 'RightLeg', 'RightFoot']],
] as const;
type Limb = [THREE.Object3D, THREE.Object3D, THREE.Object3D];
const CONTACT_ANCHORS = new Map(
  ['Spine', 'Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder', 'Head'].map(name => [SIMS4_BONE_NAMES[name], name]),
);

export interface Target {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
  weight: number;
  positionWeight?: number;
  sourceRotation?: THREE.Quaternion;
  bend?: THREE.Vector3;
}

export function sample<T, U>(keys: Keys<T>, tick: number, mix: (a: T, b: T, fraction: number) => U): U {
  let lo = 0;
  let hi = keys.length - 1;
  while (hi > lo + 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid][0] <= tick) lo = mid;
    else hi = mid;
  }
  const [a, av] = keys[lo];
  const [b, bv] = keys[hi];
  return mix(av, bv, b === a ? 0 : THREE.MathUtils.clamp((tick - a) / (b - a), 0, 1));
}

const linear = (a: Vec3, b: Vec3, t: number) => new THREE.Vector3(...a).lerp(new THREE.Vector3(...b), t);
const slerp = (a: Quat, b: Quat, t: number) => new THREE.Quaternion(...a).slerp(new THREE.Quaternion(...b), t);

export function sampleContactTarget(contact: Pick<Contact, 'weights' | 'positions' | 'rotations'>, parent: THREE.Object3D, tick: number, layerWeight: number): Target | undefined {
  if (!contact.weights.length) return;
  const weight = sample(contact.weights, tick, THREE.MathUtils.lerp) * layerWeight;
  if (weight <= 0) return;
  const position = parent.localToWorld(sample(contact.positions, tick, linear));
  const rotation = parent.getWorldQuaternion(new THREE.Quaternion()).multiply(sample(contact.rotations, tick, slerp));
  return { position, rotation, weight };
}

export function mergeContactTarget(targets: Map<number, Target>, chain: number, target: Target) {
  const existing = targets.get(chain);
  if (!existing) {
    targets.set(chain, target);
    return;
  }
  existing.weight += target.weight;
  existing.position.lerp(target.position, target.weight / existing.weight);
  existing.rotation.slerp(target.rotation, target.weight / existing.weight);
}

function getBone(rig: THREE.Object3D, name: string) {
  const bone = rig.getObjectByName(name);
  if (!bone) throw new Error(`Repère Sims 4 introuvable : ${name}`);
  return bone;
}

function rotateWorld(bone: THREE.Object3D, worldRotation: THREE.Quaternion) {
  bone.quaternion.copy(bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(worldRotation));
  bone.updateWorldMatrix(false, true);
}

function placeWorld(bone: THREE.Object3D, position: THREE.Vector3) {
  bone.position.copy(bone.parent!.worldToLocal(position.clone()));
  bone.updateWorldMatrix(false, true);
}

/** Preserve segment lengths and the sampled bend direction while reaching the weighted endpoint. */
export function solveLimb([upper, lower, end]: Limb, target: Target, useSourceAxes: boolean) {
  const base = upper.getWorldPosition(new THREE.Vector3());
  const joint = lower.getWorldPosition(new THREE.Vector3());
  const tip = end.getWorldPosition(new THREE.Vector3());
  const upperLength = base.distanceTo(joint);
  const lowerLength = joint.distanceTo(tip);
  const goal = tip.clone().lerp(target.position, target.positionWeight ?? target.weight);
  const direction = goal.sub(base);
  if (!direction.lengthSq()) direction.copy(tip).sub(base);
  const distance = THREE.MathUtils.clamp(direction.length(), Math.abs(upperLength - lowerLength), upperLength + lowerLength);
  if (!distance || !upperLength || !lowerLength) return;
  direction.normalize();
  const along = (upperLength ** 2 + distance ** 2 - lowerLength ** 2) / (2 * distance);
  const height = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
  const bend = target.bend?.clone() ?? joint.clone().sub(base);
  bend.addScaledVector(direction, -bend.dot(direction));
  if (target.bend && bend.lengthSq() <= Number.EPSILON) {
    bend.copy(joint).sub(base);
    bend.addScaledVector(direction, -bend.dot(direction));
  }
  if (bend.lengthSq() <= Number.EPSILON) {
    bend.crossVectors(direction, Math.abs(direction.y) < Math.SQRT1_2 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0));
  }
  const newJoint = base.clone().addScaledVector(direction, along).addScaledVector(bend.normalize(), height);
  const newTip = base.clone().addScaledVector(direction, distance);
  const endRotation = end.getWorldQuaternion(new THREE.Quaternion());
  const goalRotation = !useSourceAxes && target.sourceRotation
    ? target.rotation.clone().multiply(target.sourceRotation.clone().invert()).multiply(endRotation)
    : target.rotation;
  endRotation.slerp(goalRotation, target.weight);
  const delta = new THREE.Quaternion().setFromUnitVectors(joint.sub(base).normalize(), newJoint.clone().sub(base).normalize());
  rotateWorld(upper, delta.multiply(upper.getWorldQuaternion(new THREE.Quaternion())));
  const mid = lower.getWorldPosition(new THREE.Vector3());
  delta.setFromUnitVectors(end.getWorldPosition(new THREE.Vector3()).sub(mid).normalize(), newTip.sub(mid).normalize());
  rotateWorld(lower, delta.multiply(lower.getWorldQuaternion(new THREE.Quaternion())));
  rotateWorld(end, endRotation);
}

interface PoseLayer {
  clip: string;
  time: number;
  weight: number;
}

function bindTrack(rig: THREE.Object3D, path: string, tracks: Map<string, THREE.KeyframeTrack>) {
  const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(path);
  const bone = rig.getObjectByName(nodeName);
  if (!bone) return; // A model can omit optional facial bones present in the source clip.
  const interpolants = new Map(Array.from(tracks, ([name, track]) => [name, track.InterpolantFactoryMethodLinear()]));
  if (propertyName === 'quaternion') {
    const rest = bone.quaternion.toArray();
    const next = new THREE.Quaternion();
    return (layers: PoseLayer[]) => {
      const first = layers[0];
      bone.quaternion.fromArray((first && interpolants.get(first.clip)?.evaluate(first.time)) ?? rest);
      const second = layers[1];
      if (second) bone.quaternion.slerp(next.fromArray(interpolants.get(second.clip)?.evaluate(second.time) ?? rest), second.weight);
    };
  }
  if (propertyName === 'position' || propertyName === 'scale') {
    const property = bone[propertyName];
    const rest = property.toArray();
    const next = new THREE.Vector3();
    return (layers: PoseLayer[]) => {
      const first = layers[0];
      property.fromArray((first && interpolants.get(first.clip)?.evaluate(first.time)) ?? rest);
      const second = layers[1];
      if (second) property.lerp(next.fromArray(interpolants.get(second.clip)?.evaluate(second.time) ?? rest), second.weight);
    };
  }
  throw new Error(`Propriété de piste ASM non prise en charge : ${path}`);
}

export class CuddleActorPose {
  readonly pelvis: THREE.Object3D;
  private readonly limbs: Limb[];
  private readonly bindings: ((layers: PoseLayer[]) => void)[];
  private readonly restAxes = new Map<string, THREE.Quaternion>();
  private rigOrigin?: { position: THREE.Vector3; rotation: THREE.Quaternion };

  constructor(readonly rig: THREE.Object3D, private readonly clips: Record<string, THREE.AnimationClip>, readonly isAurig: boolean) {
    const bone = (name: string) => isAurig ? name : resolveTargetBoneName(rig, name) ?? name;
    this.pelvis = getBone(rig, bone(isAurig ? 'b__Pelvis__' : 'Hips'));
    this.limbs = SIMS4_LIMB_CHAINS.map(([sims, mixamo]) => (isAurig ? sims : mixamo).map(name => getBone(rig, bone(name))) as Limb);
    const inverseRoot = rig.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const [sims, mixamo] of CONTACT_ANCHORS) {
      const joint = rig.getObjectByName(isAurig ? sims : bone(mixamo));
      if (joint) this.restAxes.set(joint.name, inverseRoot.clone().multiply(joint.getWorldQuaternion(new THREE.Quaternion())));
    }
    const tracks = new Map<string, Map<string, THREE.KeyframeTrack>>();
    for (const [clipName, clip] of Object.entries(clips)) {
      for (const track of clip.tracks) {
        let binding = tracks.get(track.name);
        if (!binding) {
          binding = new Map();
          tracks.set(track.name, binding);
        }
        binding.set(clipName, track);
      }
    }
    const adjustedBones = this.limbs.flat();
    if (isAurig) adjustedBones.push(getBone(rig, 'b__ROOT_bind__'));
    // IK can modify an axis that lacks a track. Include its rest value in the next sample.
    for (const bone of adjustedBones) {
      for (const property of ['position', 'quaternion']) {
        const path = `${bone.name}.${property}`;
        if (!tracks.has(path)) tracks.set(path, new Map());
      }
    }
    this.bindings = Array.from(tracks, ([path, binding]) => bindTrack(rig, path, binding))
      .filter(binding => binding !== undefined);
  }

  restoreRigOrigin() {
    if (this.rigOrigin) {
      this.rig.position.copy(this.rigOrigin.position);
      this.rig.quaternion.copy(this.rigOrigin.rotation);
    }
  }

  sampleClip(clip: string, time: number) {
    this.writePose([{ clip, time: Math.min(time, this.clips[clip].duration), weight: 1 }]);
  }

  resetPose() {
    this.writePose([]);
  }

  private writePose(layers: PoseLayer[]) {
    for (const write of this.bindings) write(layers);
    this.rig.updateWorldMatrix(true, true);
  }

  sample(role: SimRole, frame: AsmFrame[]) {
    this.restoreRigOrigin();
    const layers = frame.map(layer => {
      const controller = layer.variant.controllers[role];
      return {
        clip: controller.clip,
        time: clipTime(controller, layer.time, this.clips[controller.clip].duration),
        weight: layer.weight,
      };
    });
    this.writePose(layers);
  }

  placePelvis(position: THREE.Vector3, rotation: THREE.Quaternion) {
    this.rigOrigin ??= { position: this.rig.position.clone(), rotation: this.rig.quaternion.clone() };
    // On auRig the spine and pelvis are separate branches of ROOT_bind.
    // Apply placement to the whole model to carry both branches together.
    rotateWorld(this.rig, rotation.clone().multiply(this.rig.getWorldQuaternion(new THREE.Quaternion())));
    const rigPosition = this.rig.getWorldPosition(new THREE.Vector3());
    const pelvisPosition = this.pelvis.getWorldPosition(new THREE.Vector3());
    placeWorld(this.rig, rigPosition.add(position).sub(pelvisPosition));
  }

  torso() {
    const [left, right] = this.limbs.slice(0, 2).map(([shoulder]) => shoulder.getWorldPosition(new THREE.Vector3()));
    const chest = left.clone().lerp(right, 0.5);
    const width = left.distanceTo(right);
    const across = left.sub(right).normalize();
    const hips = this.limbs[2][0].getWorldPosition(new THREE.Vector3())
      .lerp(this.limbs[3][0].getWorldPosition(new THREE.Vector3()), 0.5);
    const forward = across.clone().cross(chest.clone().sub(hips)).normalize();
    const up = forward.clone().cross(across);
    const axes = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, up, forward));
    const arm = this.limbPoints(0);
    return { chest, axes, width, reach: arm[0].distanceTo(arm[1]) + arm[1].distanceTo(arm[2]) };
  }

  limbPoints(chain: number) {
    return this.limbs[chain].map(bone => bone.getWorldPosition(new THREE.Vector3()));
  }

  alignChest(center: THREE.Vector3, axes: THREE.Quaternion) {
    const current = this.torso();
    const delta = axes.clone().multiply(current.axes.invert());
    rotateWorld(this.rig, delta.multiply(this.rig.getWorldQuaternion(new THREE.Quaternion())));
    const origin = this.rig.getWorldPosition(new THREE.Vector3());
    placeWorld(this.rig, origin.add(center).sub(this.torso().chest));
  }

  solvedLimb(chain: number, target?: Target) {
    const limb = this.limbs[chain];
    const rotations = limb.map(bone => bone.quaternion.clone());
    if (target) solveLimb(limb, target, true);
    const points = this.limbPoints(chain);
    limb.forEach((bone, index) => bone.quaternion.copy(rotations[index]));
    limb[0].updateWorldMatrix(true, true);
    return points;
  }

  reach(targets: Map<number, Target>) {
    for (const [chain, target] of targets) {
      solveLimb(this.limbs[chain], target, this.isAurig);
    }
  }

  captureLimbAxes(targets: Map<number, Target>, sourceTargets: Map<number, Target>) {
    for (const [chain, target] of targets) {
      const [upper, lower, end] = this.limbs[chain];
      target.sourceRotation = end.getWorldQuaternion(new THREE.Quaternion());
      const sourceTarget = sourceTargets.get(chain);
      if (chain >= 2 || !sourceTarget) continue;
      // Use the source elbow plane for the embrace. A retargeted FK elbow
      // can otherwise keep the wrist on target while taking the wrong route.
      const shoulder = upper.getWorldPosition(new THREE.Vector3());
      const wrist = end.getWorldPosition(new THREE.Vector3()).lerp(sourceTarget.position, sourceTarget.weight);
      const axis = wrist.sub(shoulder).normalize();
      const bend = lower.getWorldPosition(new THREE.Vector3()).sub(shoulder);
      target.bend = bend.addScaledVector(axis, -bend.dot(axis));
    }
  }

  transferContact(source: CuddleActorPose, slot: THREE.Object3D, position: THREE.Vector3, rotation: THREE.Quaternion) {
    // On rigs without a clavicle, anchor its shoulder slot to the upper spine.
    for (let anchor = slot.parent; anchor; anchor = anchor.parent) {
      const name = CONTACT_ANCHORS.get(anchor.name);
      if (!name) continue;
      const targetName = resolveTargetBoneName(this.rig, name);
      if (!targetName) continue;
      const target = getBone(this.rig, targetName);
      const sourceAxes = source.restAxes.get(anchor.name)!;
      const targetAxes = this.restAxes.get(target.name)!;
      // Preserve the authored offset while converting the two rigs' bind axes.
      const correction = target.getWorldQuaternion(new THREE.Quaternion())
        .multiply(targetAxes.clone().invert())
        .multiply(sourceAxes)
        .multiply(anchor.getWorldQuaternion(new THREE.Quaternion()).invert());
      position.sub(anchor.getWorldPosition(new THREE.Vector3())).applyQuaternion(correction)
        .add(target.getWorldPosition(new THREE.Vector3()));
      rotation.premultiply(correction);
      return;
    }
    throw new Error(`Missing anatomical anchor for Sims 4 contact ${slot.name}`);
  }
}

function applyBedPose(root: THREE.Object3D, player: CuddlePlayer, frame = player.frame) {
  for (const rest of player.assets.asm.bed.bones) {
    if (!frame.some(({ variant }) => variant.bedTrack.status === 'available' && variant.bedTrack.tracks[rest.name])) continue;
    const pos = new THREE.Vector3(...rest.pos);
    const rot = new THREE.Quaternion(...rest.quat);
    const scale = new THREE.Vector3(...rest.scale);
    // There are at most two layers, with the older sampled pose first.
    for (const layer of frame) {
      const track = layer.variant.bedTrack;
      const keys = track.status === 'available' ? track.tracks[rest.name] : undefined;
      const duration = track.duration ?? 0;
      const tick = track.status === 'available' ? clipTime(layer.variant.controllers.bed, layer.time, duration) / track.tickDuration : 0;
      const weight = layer === frame[0] ? 1 : layer.weight;
      pos.lerp(keys?.positions.length ? sample(keys.positions, tick, linear) : new THREE.Vector3(...rest.pos), weight);
      rot.slerp(keys?.rotations.length ? sample(keys.rotations, tick, slerp) : new THREE.Quaternion(...rest.quat), weight);
      scale.lerp(keys?.scales.length ? sample(keys.scales, tick, linear) : new THREE.Vector3(...rest.scale), weight);
    }
    const node = getBone(root, rest.name);
    node.position.copy(pos);
    node.quaternion.copy(rot);
    node.scale.copy(scale);
  }
  root.updateWorldMatrix(true, true);
}

interface Placement {
  torso: ReturnType<CuddleActorPose['torso']>;
  limbs: THREE.Vector3[][];
  pelvis: THREE.Vector3;
  rootBind: THREE.Vector3;
  rotation: THREE.Quaternion;
  targets: (actors?: Record<SimRole, CuddleActorPose>) => Map<number, Target>;
}

/** Reproduce the reference pair around its shoulder midpoint, in the unmirrored bed frame. */
export function alignCuddlePair(actors: Record<SimRole, CuddleActorPose>, reference: Record<SimRole, Placement>) {
  const x = actors.x.torso();
  const y = actors.y.torso();
  const scale = { x: x.reach / reference.x.torso.reach, y: y.reach / reference.y.torso.reach };
  const spacing = (x.width + y.width) / (reference.x.torso.width + reference.y.torso.width);
  const pivot = reference.x.torso.chest.clone().lerp(reference.y.torso.chest,
    actors.y.isAurig ? 1 : actors.x.isAurig ? 0 : 0.5);
  for (const role of SIM_ROLES) {
    if (actors[role].isAurig) continue;
    const torso = reference[role].torso;
    const chest = torso.chest.clone().sub(pivot).multiplyScalar(spacing).add(pivot);
    actors[role].alignChest(chest, torso.axes);
  }
  return scale;
}

export function fitCuddleLimbs(role: SimRole, actors: Record<SimRole, CuddleActorPose>,
  reference: Record<SimRole, Placement>, scale: Record<SimRole, number>, targets: Map<number, Target>) {
  const partner = role === 'x' ? 'y' : 'x';
  for (const chain of [0, 1]) {
    const target = targets.get(chain);
    if (!target) continue;
    const [shoulder, elbow, wrist] = reference[role].limbs[chain];
    // On the sleeping loops X encloses Y. Y's left arm reaches back towards X,
    // while the right arm rests beside Y. The original IK includes bed-space
    // tracks for X's wrists, so simply transferring named partner slots misses both.
    const anchor = role === 'y' && chain === 1 ? role : partner;
    target.position = wrist.clone().sub(reference[anchor].torso.chest)
      .multiplyScalar(scale[anchor]).add(actors[anchor].torso().chest);
    const base = actors[role].limbPoints(chain)[0];
    const axis = target.position.clone().sub(base).normalize();
    const pole = elbow.clone().sub(shoulder);
    target.bend = pole.addScaledVector(axis, -pole.dot(axis));
    // The reference wrist already contains the blended FK / IK position.
    target.positionWeight = 1;
  }
  if (actors[role].isAurig) return;
  for (const chain of [2, 3]) {
    const [hip, knee, ankle] = actors[role].limbPoints(chain);
    const [sourceHip, sourceKnee, sourceAnkle] = reference[role].limbs[chain];
    // Reconstruct the animated triangle with this rig's two segment lengths.
    // The knee keeps its authored side of the partner, even for short legs.
    const thigh = sourceKnee.clone().sub(sourceHip).normalize().multiplyScalar(hip.distanceTo(knee));
    const shin = sourceAnkle.clone().sub(sourceKnee).normalize().multiplyScalar(knee.distanceTo(ankle));
    const target = targets.get(chain) ?? { weight: 0, rotation: new THREE.Quaternion(), position: ankle };
    target.position = hip.add(thigh).add(shin);
    target.positionWeight = 1;
    target.bend = thigh;
    targets.set(chain, target);
  }
}

export class CuddlePose {
  readonly previewFrame: AsmFrame[];
  readonly support = { position: new THREE.Vector3(), rotation: new THREE.Quaternion(), ready: false };
  private readonly bed = new THREE.Group();
  private readonly source: Record<SimRole, CuddleActorPose>;
  private readonly pillowOffset: number;
  private frame: AsmFrame[] | undefined;
  private placements?: Record<SimRole, Placement>;

  constructor(private readonly player: CuddlePlayer) {
    const nodes = player.assets.asm.bed.bones.map(bone => {
      const node = new THREE.Bone();
      node.name = bone.name;
      node.position.fromArray(bone.pos);
      node.quaternion.fromArray(bone.quat);
      node.scale.fromArray(bone.scale);
      return node;
    });
    player.assets.asm.bed.bones.forEach((bone, index) => {
      (nodes[bone.parent] ?? this.bed).add(nodes[index]);
    });
    this.bed.scale.setScalar(CM_PER_METRE);
    const makeActor = () => {
      const rig = player.assets.aurigRig.clone();
      rig.scale.setScalar(CM_PER_METRE);
      return new CuddleActorPose(rig, player.assets.aurig, true);
    };
    this.source = { x: makeActor(), y: makeActor() };

    const idle = player.assets.asm.states.Asleep_Idle.variants[0];
    this.previewFrame = [{ variant: { ...idle, bedTrack: { status: 'missing', duration: null } }, time: 0, weight: 1 }];
    for (const role of SIM_ROLES) this.source[role].sample(role, this.previewFrame);
    const headZ = (role: SimRole) => getBone(this.source[role].rig, 'b__Head__').getWorldPosition(new THREE.Vector3()).z;
    const pillowZ = (getBone(this.bed, '_bind_DB_Pillow_trans_L_').getWorldPosition(new THREE.Vector3()).z +
      getBone(this.bed, '_bind_DB_Pillow_trans_R_').getWorldPosition(new THREE.Vector3()).z) / 2;
    this.pillowOffset = pillowZ - (headZ('x') + headZ('y')) / 2;
  }

  previewWeight(frame = this.player.frame) {
    return frame.reduce((weight, layer) => weight + (layer.variant.bedTrack.status === 'available' ? 0 : layer.weight), 0);
  }

  sample(frame = this.player.frame) {
    const player = this.player;
    if (this.frame === frame && this.placements) return this.placements;
    this.frame = frame;
    resetBedPose(this.bed, player);
    applyBedPose(this.bed, player, frame);
    const bedRef = getBone(this.bed, player.assets.asm.bedIKRef.bone);
    // Both clips use the authored left-slot frame. Moving y to the other
    // sleep slot aligns x's left-hand bed target with y's encoded torso target.
    const left = getBone(this.bed, 'b__subroot__0').getWorldPosition(new THREE.Vector3());
    const right = getBone(this.bed, 'b__subroot__1').getWorldPosition(new THREE.Vector3());
    const slotOffset = { x: new THREE.Vector3(), y: right.sub(left) };

    const rawPelvis = {} as Record<SimRole, THREE.Quaternion>;
    for (const role of SIM_ROLES) {
      const rig = this.source[role].rig;
      // The CLIP header describes the Sim's origin relative to the ASM namespace.
      rig.position.set(0, 0, 0);
      rig.quaternion.identity();
      for (const [index, layer] of this.frame.entries()) {
        const controller = layer.variant.controllers[role];
        const weight = index === 0 ? 1 : layer.weight;
        rig.position.lerp(bedRef.localToWorld(new THREE.Vector3(...controller.offsetPosition)), weight);
        rig.quaternion.slerp(bedRef.getWorldQuaternion(new THREE.Quaternion()).multiply(
          new THREE.Quaternion(...controller.offsetRotation).normalize()), weight);
      }
      rig.position.add(slotOffset[role]);
      rig.position.z += this.pillowOffset * this.previewWeight(frame);
      this.source[role].sample(role, this.frame);
      rawPelvis[role] = rig.quaternion.clone().invert().multiply(
        this.source[role].pelvis.getWorldQuaternion(new THREE.Quaternion()),
      );
    }

    const readTargets = (role: SimRole, rootOnly: boolean, actors?: Record<SimRole, CuddleActorPose>) => {
      const targets = new Map<number, Target>();
      for (const layer of frame) {
        const controller = layer.variant.controllers[role];
        const tick = clipTime(controller, layer.time, controller.duration) / controller.tickDuration;
        for (const contact of controller.contacts) {
          if ((contact.chain === 4) !== rootOnly || !contact.weights.length) continue;
          const parent = contact.actor === 'bedIKRef' ? getBone(this.bed, contact.bone) :
            getBone(this.source[contact.actor].rig, contact.bone);
          const target = sampleContactTarget(contact, parent, tick, layer.weight);
          if (!target) continue;
          const { position, rotation } = target;
          if (contact.actor === 'bedIKRef') {
            position.add(slotOffset[role]);
            if (layer.variant.bedTrack.status !== 'available') position.z += this.pillowOffset;
          }
          if (actors && contact.actor !== 'bedIKRef' && !actors[contact.actor].isAurig) {
            actors[contact.actor].transferContact(this.source[contact.actor], parent, position, rotation);
          }
          mergeContactTarget(targets, contact.chain, target);
        }
      }
      for (const target of targets.values()) target.weight = Math.min(1, target.weight);
      return targets;
    };

    for (const role of SIM_ROLES) {
      const target = readTargets(role, true).get(4);
      if (!target) continue;
      const bind = getBone(this.source[role].rig, 'b__ROOT_bind__');
      placeWorld(bind, bind.getWorldPosition(new THREE.Vector3()).lerp(target.position, target.weight));
      rotateWorld(bind, bind.getWorldQuaternion(new THREE.Quaternion()).slerp(target.rotation, target.weight));
    }

    const place = (role: SimRole): Placement => {
      const source = this.source[role];
      const sourceTargets = readTargets(role, false);
      return {
        torso: source.torso(),
        limbs: SIMS4_LIMB_CHAINS.map((_, chain) => source.solvedLimb(chain, sourceTargets.get(chain))),
        pelvis: source.pelvis.getWorldPosition(new THREE.Vector3()),
        rootBind: getBone(source.rig, 'b__ROOT_bind__').getWorldPosition(new THREE.Vector3()),
        rotation: source.pelvis.getWorldQuaternion(new THREE.Quaternion()).multiply(rawPelvis[role].invert()),
        targets: actors => {
          if (!actors) return sourceTargets;
          const targets = readTargets(role, false, actors);
          if (!actors[role].isAurig) source.captureLimbAxes(targets, sourceTargets);
          return targets;
        },
      };
    };
    this.placements = { x: place('x'), y: place('y') };
    return this.placements;
  }
}

function resetBedPose(bed: THREE.Object3D, player: CuddlePlayer) {
  for (const rest of player.assets.asm.bed.bones) {
    const node = getBone(bed, rest.name);
    node.position.fromArray(rest.pos);
    node.quaternion.fromArray(rest.quat);
    node.scale.fromArray(rest.scale);
  }
}

export function sampleCuddleBed(bed: THREE.Object3D, player: CuddlePlayer) {
  resetBedPose(bed, player);
  applyBedPose(bed, player);
}
