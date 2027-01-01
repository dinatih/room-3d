import * as THREE from 'three';
import { HUMAN_BODY_RADIUS } from '../scene/doorObstacles';
import type { QuatTuple, Sims4ClipPlacement, Sims4ObjectMeta, Sims4RigAnchor, Vec3Tuple } from './sims4Types';

import { getSims4ClipPlacementUrl } from './sims4Types';
import { sectionalBedAnchor } from './sims4SectionalBedRig';

export async function loadSims4ClipPlacement(name: string, signal: AbortSignal, url = getSims4ClipPlacementUrl(name)): Promise<Sims4ClipPlacement> {
  const response = await fetch(url, { signal });
  if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
    return response.json();
  }
  const details = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
  throw new Error(details?.error ?? `Placement indisponible pour ${name} (HTTP ${response.status})`);
}

const CM_PER_METER = 100;
const PLACEMENT_TOLERANCE_CM = 1;
const UP = new THREE.Vector3(0, 1, 0);

export interface SolvedSims4PartnerPlacement {
  position: Vec3Tuple;
  yaw: number;
  quaternion?: QuatTuple;
}

export interface SolvedSims4Placement {
  objectPosition: Vec3Tuple;
  objectQuaternion: QuatTuple;
  leadPosition: Vec3Tuple;
  leadYaw: number;
  leadQuaternion?: QuatTuple;
  partners: SolvedSims4PartnerPlacement[];
  unresolvedSeat?: boolean;
  unresolvedRootIk?: boolean;
  missingObjectReference?: boolean;
  bedIntimateFallback?: boolean;
  sectionalBedRig?: boolean;
  actorReferenceIssue?: 'cycle' | 'tilt' | 'frameChange';
}

interface RigidTransform {
  pos: THREE.Vector3;
  rot: THREE.Quaternion;
}

function makeTransform(pos: Vec3Tuple, rot: QuatTuple): RigidTransform {
  return {
    pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
    rot: new THREE.Quaternion(rot[0], rot[1], rot[2], rot[3]).normalize(),
  };
}

function mulTransform(a: RigidTransform, b: RigidTransform): RigidTransform {
  return {
    pos: b.pos.clone().applyQuaternion(a.rot).add(a.pos),
    rot: a.rot.clone().multiply(b.rot).normalize(),
  };
}

function invertTransform(t: RigidTransform): RigidTransform {
  const rotInv = t.rot.clone().invert();
  return {
    pos: t.pos.clone().negate().applyQuaternion(rotInv),
    rot: rotInv,
  };
}

function isNonZeroVec(v: THREE.Vector3, eps = 1e-4): boolean {
  return v.lengthSq() > eps * eps;
}

function isNonIdentityQuat(q: THREE.Quaternion, eps = 1e-4): boolean {
  return Math.abs(Math.abs(q.w) - 1) > eps;
}

function resolveRigAnchorBone(
  rigAnchors: Record<string, Sims4RigAnchor> | undefined,
  boneName: string,
  namespace: string,
  subrootBone?: string | null,
  requireExplicitSeat = false,
): Sims4RigAnchor | null | 'ambiguous' {
  if (!rigAnchors) return null;
  if (boneName === 'b__ROOT__') {
    if (subrootBone && rigAnchors[subrootBone]) {
      return rigAnchors[subrootBone];
    }
    const tb = rigAnchors['transformBone'];
    if (tb && namespace.toLowerCase() !== 'sittemplate') {
      const tbT = makeTransform(tb.pos, tb.rot);
      if (isNonZeroVec(tbT.pos) || isNonIdentityQuat(tbT.rot)) {
        return tb;
      }
    }
  }
  if (rigAnchors[boneName]) return rigAnchors[boneName];

  if (boneName === '_IKtarget_adult_butt_' && rigAnchors['_IKtarget_butt_']) {
    return rigAnchors['_IKtarget_butt_'];
  }

  // Multi-slot furniture (sofas, hot tubs) suffixes IK target bones with _0, _1, ...
  if (boneName.endsWith('_')) {
    const slot = subrootBone?.match(/^b__subroot__(\d+)$/)?.[1];
    if (slot !== undefined && rigAnchors[`${boneName}${slot}`]) return rigAnchors[`${boneName}${slot}`];
    const numbered = Object.keys(rigAnchors)
      .filter(name => name.startsWith(boneName) && /^\d+$/.test(name.slice(boneName.length)))
      .sort((a, b) => Number(a.slice(boneName.length)) - Number(b.slice(boneName.length)));
    if (requireExplicitSeat && numbered.length > 1) return 'ambiguous';
    if (rigAnchors[`${boneName}1`]) return rigAnchors[`${boneName}1`];
    if (rigAnchors[`${boneName}0`]) return rigAnchors[`${boneName}0`];
    if (numbered.length > 0) return rigAnchors[numbered[0]];
    const stripped = boneName.slice(0, -1);
    if (rigAnchors[stripped]) return rigAnchors[stripped];
  }

  if (boneName === 'b__ROOT__') {
    if (namespace === 'sitTemplate' && rigAnchors['b__subroot__0']) {
      if (requireExplicitSeat && Object.keys(rigAnchors).some(name => /^b__subroot__[1-9]\d*$/.test(name))) return 'ambiguous';
      return rigAnchors['b__subroot__0'];
    }
    return rigAnchors['b__ROOT__'] ?? null;
  }

  return null;
}

// Bed clips (a2o_bed_* and a2a_bed_*, including wooHoo and its transitions) are authored in
// slot-local coordinates (b__subroot__0 / b__subroot__1) while their CLIP header references
// bed:b__ROOT__. On bedDoubleC_01_set1 the two slots sit at ±38.6 cm (single beds keep both
// subroots at the origin). pillowFight animates only the left mattress side (_L_).
function resolveDoubleBedSubroot(
  clip: Sims4ClipPlacement,
  objectMeta: Sims4ObjectMeta | null,
  objectCategory: string | null,
): string | null {
  const isMurphyBedSwallow = objectCategory === 'murphybed' && clip.referenceName === 'bed'
    && /^a2a_murphyBed_brokenBed_swallowed_[xy]$/i.test(clip.clip);
  if (clip.subrootBone || (!isMurphyBedSwallow && (objectCategory !== 'bed' || !/^a2[ao]_bed_/i.test(clip.clip)))) return null;
  const sub0 = objectMeta?.rigAnchors?.['b__subroot__0'];
  const sub1 = objectMeta?.rigAnchors?.['b__subroot__1'];
  if (!sub0 || !sub1) return null;
  if (Math.hypot(sub1.pos[0] - sub0.pos[0], sub1.pos[2] - sub0.pos[2]) < 1e-3) return null;
  const isRightRole = /_y$/i.test(clip.clip)
    && (isMurphyBedSwallow || (/^a2a_bed_/i.test(clip.clip) && !/^a2a_bed_(?:pillowFight_|trans_pillowFight_)/i.test(clip.clip)));
  return isRightRole ? 'b__subroot__1' : 'b__subroot__0';
}

function computeSimInObject(
  clip: Sims4ClipPlacement,
  objectMeta: Sims4ObjectMeta | null,
  requireExplicitSeat: boolean,
  bedSeat?: Sims4RigAnchor,
  objectCategory: string | null = null,
): { simInObj: RigidTransform; usedRootIk: boolean; unresolvedSeat?: boolean; unresolvedRootIk?: boolean } {
  const rigAnchors = objectMeta?.rigAnchors;
  const rootIk = clip.rootIk;
  const subrootBone = clip.subrootBone ?? resolveDoubleBedSubroot(clip, objectMeta, objectCategory);
  let unresolvedRootIk = false;

  if (rootIk && rootIk.weight > 0.5) {
    const anchor = bedSeat ?? resolveRigAnchorBone(rigAnchors, rootIk.bone, rootIk.namespace, subrootBone, requireExplicitSeat);
    if (anchor === 'ambiguous') {
      return {
        simInObj: makeTransform(clip.initialPosition, clip.initialRotation),
        usedRootIk: false,
        unresolvedSeat: true,
      };
    }
    if (anchor) {
      const offset = makeTransform(rootIk.pos, rootIk.rot);
      // The numbered bone supplies the lateral seat position instead of the shared template's offset.
      if (bedSeat) offset.pos.x = 0;
      const targetInObj = mulTransform(makeTransform(anchor.pos, anchor.rot), offset);
      const rootBindLocal = makeTransform(clip.rootBindStartPos, clip.rootBindStartRot);
      return {
        simInObj: mulTransform(targetInObj, invertTransform(rootBindLocal)),
        usedRootIk: true,
      };
    }
    unresolvedRootIk = Boolean(rigAnchors);
  }

  // Base object frame: ASM-specified subroot (e.g. fountainPark b__subroot__8),
  // double-bed side slot (b__subroot__0/1), bathtub transformBone (-0.5, 0, 0),
  // or sitTemplate lounge b__subroot__0.
  let baseTransform: RigidTransform = {
    pos: new THREE.Vector3(),
    rot: new THREE.Quaternion(),
  };
  const sub = subrootBone ? rigAnchors?.[subrootBone] : undefined;
  const tb = rigAnchors?.['transformBone'];
  if (sub) {
    baseTransform = makeTransform(sub.pos, sub.rot);
  } else if (tb) {
    const tbT = makeTransform(tb.pos, tb.rot);
    if (isNonZeroVec(tbT.pos) || isNonIdentityQuat(tbT.rot)) {
      baseTransform = tbT;
    }
  } else if (clip.referenceName === 'sitTemplate' && rigAnchors?.['b__subroot__0']) {
    baseTransform = makeTransform(rigAnchors['b__subroot__0'].pos, rigAnchors['b__subroot__0'].rot);
  }

  const initTransform = makeTransform(clip.initialPosition, clip.initialRotation);
  return {
    simInObj: mulTransform(baseTransform, initTransform),
    usedRootIk: false,
    unresolvedRootIk,
  };
}

function solveObjectFromHandIks(
  clip: Sims4ClipPlacement,
  objectMeta: Sims4ObjectMeta,
  objectCategory: string | null,
): RigidTransform | null {
  const rigAnchors = objectMeta.rigAnchors;
  const catLow = (objectCategory ?? '').toLowerCase();
  if (!rigAnchors || !catLow || clip.handIks.length === 0) return null;

  const pairs: Array<{ objPt: THREE.Vector3; simPt: THREE.Vector3 }> = [];
  for (const hik of clip.handIks) {
    if (hik.namespace.toLowerCase() !== catLow) continue;
    const anchor = rigAnchors[hik.bone];
    if (!anchor) continue;
    const objPt = new THREE.Vector3(...hik.pos)
      .applyQuaternion(new THREE.Quaternion(...anchor.rot).normalize())
      .add(new THREE.Vector3(...anchor.pos));
    pairs.push({
      objPt,
      simPt: new THREE.Vector3(...hik.simHandPos),
    });
  }
  if (pairs.length === 0) return null;

  let yaw = Math.PI;
  if (pairs.length >= 2) {
    const dObjX = pairs[1].objPt.x - pairs[0].objPt.x;
    const dObjZ = pairs[1].objPt.z - pairs[0].objPt.z;
    const dSimX = pairs[1].simPt.x - pairs[0].simPt.x;
    const dSimZ = pairs[1].simPt.z - pairs[0].simPt.z;
    if (dObjX * dObjX + dObjZ * dObjZ > 1e-4 && dSimX * dSimX + dSimZ * dSimZ > 1e-4) {
      yaw = Math.atan2(dSimX, dSimZ) - Math.atan2(dObjX, dObjZ);
    }
  }

  const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const pos = new THREE.Vector3();
  for (const { objPt, simPt } of pairs) {
    pos.add(simPt.clone().sub(objPt.clone().applyQuaternion(rot)));
  }
  pos.divideScalar(pairs.length);
  return { pos, rot };
}

function yawFromQuat(q: THREE.Quaternion): number {
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  return Math.atan2(fwd.x, fwd.z);
}

function isSitTemplate(namespace?: string | null): boolean {
  return namespace === 'sitTemplate' || namespace === 'sitTemplate1';
}

/** Check whether all animated actor roots in XZ are separated by at least one body radius. */
export function hasSims4ActorsSeparation(
  lead: Sims4ClipPlacement,
  partners: ReadonlyArray<Sims4ClipPlacement>,
  placement: SolvedSims4Placement,
): boolean {
  if (partners.length === 0 || placement.partners.length !== partners.length) return false;
  if (placement.unresolvedSeat || placement.actorReferenceIssue) return false;
  const actors = [
    { clip: lead, position: placement.leadPosition, yaw: placement.leadYaw, quaternion: placement.leadQuaternion },
    ...partners.map((clip, i) => ({ clip, ...placement.partners[i] })),
  ];
  for (let i = 0; i < actors.length; i++) {
    for (let j = i + 1; j < actors.length; j++) {
      const a = actors[i];
      const b = actors[j];
      const aRoot = new THREE.Vector3(...a.position);
      const bRoot = new THREE.Vector3(...b.position);
      if (a.clip.referenceNamespace === b.clip.referenceNamespace || placement.sectionalBedRig) {
        for (const [actor, root] of [[a, aRoot], [b, bRoot]] as const) {
          const rotation = actor.quaternion
            ? new THREE.Quaternion(...actor.quaternion)
            : new THREE.Quaternion().setFromAxisAngle(UP, actor.yaw);
          root.add(new THREE.Vector3(...actor.clip.rootBindStartPos).multiplyScalar(CM_PER_METER).applyQuaternion(rotation));
        }
      }
      if (Math.hypot(bRoot.x - aRoot.x, bRoot.z - aRoot.z) <= HUMAN_BODY_RADIUS) {
        return false;
      }
    }
  }
  return true;
}

/** Preview only. Seat anchors can suggest a position even when the CLIP omits its seat assignment. */
export function estimateSims4PartnerPlacement(
  placement: SolvedSims4Placement | null,
  objectMeta: Sims4ObjectMeta | undefined,
  partnerClip: Sims4ClipPlacement | undefined,
  leadClip?: Sims4ClipPlacement,
): SolvedSims4PartnerPlacement {
  const lead = new THREE.Vector3(...(placement?.leadPosition ?? [0, 0, 0]));
  const leadYaw = placement?.leadYaw ?? 0;
  const clearance = 2 * HUMAN_BODY_RADIUS;
  const rootIk = partnerClip?.rootIk;
  if (placement?.unresolvedSeat && partnerClip && rootIk?.bone.endsWith('_') && objectMeta?.rigAnchors) {
    const objectFrame = makeTransform(placement.objectPosition, placement.objectQuaternion);
    const rootOffset = makeTransform(rootIk.pos, rootIk.rot);
    const inverseRoot = invertTransform(makeTransform(partnerClip.rootBindStartPos, partnerClip.rootBindStartRot));
    let nearest: SolvedSims4PartnerPlacement | undefined;
    let nearestDistance = Infinity;
    for (const [name, anchor] of Object.entries(objectMeta.rigAnchors)) {
      if (!name.startsWith(rootIk.bone) || !/^\d+$/.test(name.slice(rootIk.bone.length))) continue;
      const localRoot = mulTransform(makeTransform(anchor.pos, anchor.rot), rootOffset);
      const target = mulTransform(objectFrame, { pos: localRoot.pos.multiplyScalar(CM_PER_METER), rot: localRoot.rot });
      const distance = Math.hypot(target.pos.x - lead.x, target.pos.z - lead.z);
      if (distance < clearance || distance >= nearestDistance) continue;
      const actor = mulTransform(target, { pos: inverseRoot.pos.clone().multiplyScalar(CM_PER_METER), rot: inverseRoot.rot });
      nearest = { position: actor.pos.toArray(), yaw: yawFromQuat(actor.rot) };
      nearestDistance = distance;
    }
    if (nearest) return nearest;
  }

  const seat = objectMeta?.rigAnchors?.['_IKtarget_butt_'];
  const foot = objectMeta?.rigAnchors?.['_IKtarget_L_foot_'] ?? objectMeta?.rigAnchors?.['_IKtarget_R_foot_'];
  let forwardClearance = clearance;
  if (seat && foot) {
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...seat.rot));
    const footReach = new THREE.Vector3(...foot.pos).sub(new THREE.Vector3(...seat.pos)).dot(forward) * CM_PER_METER;
    const seatedActors = Number(Boolean(leadClip?.rootIk?.bone.includes('butt')))
      + Number(Boolean(rootIk?.bone.includes('butt')));
    // Facing actors need space for each seated actor's legs, plus a body radius between two sets of feet.
    forwardClearance += seatedActors * Math.max(0, footReach - HUMAN_BODY_RADIUS);
    if (seatedActors === 2) forwardClearance += HUMAN_BODY_RADIUS;
  }
  const previewOffset = new THREE.Vector3(0, 0, forwardClearance).applyAxisAngle(UP, leadYaw);
  return { position: lead.add(previewOffset).toArray(), yaw: leadYaw + Math.PI };
}

interface PartnerIkTransform {
  pos: THREE.Vector3;
  rot: THREE.Quaternion;
  yaw: number;
  hasRotation: boolean;
}

interface SubrootPair {
  leadPos: THREE.Vector3;
  leadRot: THREE.Quaternion;
  partnerPos: THREE.Vector3;
  partnerRot: THREE.Quaternion;
}

function solvePartnerTransformFromActorIks(
  leadClip: Sims4ClipPlacement,
  partnerClip: Sims4ClipPlacement,
): PartnerIkTransform | null {
  const leadRole = leadClip.clip.endsWith('_y') ? 'y' : 'x';
  const partnerRole = leadRole === 'x' ? 'y' : 'x';
  const constraints: Array<{ a: THREE.Vector3; b: THREE.Vector3; w: number }> = [];

  if (leadClip.actorIks) {
    for (const ik of leadClip.actorIks) {
      if (ik.namespace !== partnerRole || ik.weight <= 0) continue;
      const poseMap = ik.frame === 'end' ? partnerClip.actorBonePoseEnd : partnerClip.actorBonePose;
      const targetBone = poseMap?.[ik.bone];
      if (!targetBone) continue;
      const targetRot = new THREE.Quaternion(...targetBone.rot).normalize();
      const targetInPartner = new THREE.Vector3(...ik.pos).applyQuaternion(targetRot).add(new THREE.Vector3(...targetBone.pos));
      constraints.push({
        a: new THREE.Vector3(...ik.simHandPos),
        b: targetInPartner,
        w: ik.weight,
      });
    }
  }

  if (partnerClip.actorIks) {
    for (const ik of partnerClip.actorIks) {
      if (ik.namespace !== leadRole || ik.weight <= 0) continue;
      const poseMap = ik.frame === 'end' ? leadClip.actorBonePoseEnd : leadClip.actorBonePose;
      const targetBone = poseMap?.[ik.bone];
      if (!targetBone) continue;
      const targetRot = new THREE.Quaternion(...targetBone.rot).normalize();
      const targetInLead = new THREE.Vector3(...ik.pos).applyQuaternion(targetRot).add(new THREE.Vector3(...targetBone.pos));
      constraints.push({
        a: targetInLead,
        b: new THREE.Vector3(...ik.simHandPos),
        w: ik.weight,
      });
    }
  }

  if (constraints.length === 0) return null;

  const meanA = new THREE.Vector3();
  const meanB = new THREE.Vector3();
  let totalWeight = 0;
  for (const { a, b, w } of constraints) {
    meanA.addScaledVector(a, w);
    meanB.addScaledVector(b, w);
    totalWeight += w;
  }
  meanA.divideScalar(totalWeight);
  meanB.divideScalar(totalWeight);

  // Closed-form 2D Procrustes around Y minimizing sum w_i ||a_i - (p + R_y(yaw) b_i)||^2
  let cosSum = 0;
  let sinSum = 0;
  for (const { a, b, w } of constraints) {
    const ux = a.x - meanA.x;
    const uz = a.z - meanA.z;
    const vx = b.x - meanB.x;
    const vz = b.z - meanB.z;
    cosSum += w * (ux * vx + uz * vz);
    sinSum += w * (ux * vz - uz * vx);
  }
  const hasRotation = cosSum * cosSum + sinSum * sinSum > 1e-8;
  const yaw = hasRotation ? Math.atan2(sinSum, cosSum) : 0;
  const rot = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
  const pos = meanA.clone().sub(meanB.clone().applyQuaternion(rot));
  return { pos, rot, yaw, hasRotation };
}

const BED_INTIMATE_MULTI_ACTOR_RE = /^a2a_bed_(?:intimate_|trans_intimate_to_)/;

function resolveBedIntimateSubrootPair(
  leadClip: Sims4ClipPlacement,
  rigAnchors: Record<string, Sims4RigAnchor> | undefined,
): SubrootPair | null {
  if (!BED_INTIMATE_MULTI_ACTOR_RE.test(leadClip.clip)) return null;
  const sub0 = rigAnchors?.['b__subroot__0'];
  const sub1 = rigAnchors?.['b__subroot__1'];
  if (!sub0 || !sub1) return null;
  const lead = leadClip.clip.endsWith('_y') ? sub1 : sub0;
  const partner = leadClip.clip.endsWith('_y') ? sub0 : sub1;
  return {
    leadPos: new THREE.Vector3(...lead.pos),
    leadRot: new THREE.Quaternion(...lead.rot).normalize(),
    partnerPos: new THREE.Vector3(...partner.pos),
    partnerRot: new THREE.Quaternion(...partner.rot).normalize(),
  };
}

function resolveMassageTableSubrootPair(
  rigAnchors: Record<string, Sims4RigAnchor> | undefined,
  lead: Sims4ClipPlacement,
  partner: Sims4ClipPlacement,
  leadInTable: RigidTransform,
  partnerInTable: RigidTransform,
): SubrootPair | null {
  const isOnTable = (clip: Sims4ClipPlacement) =>
    clip.rootIk?.namespace.toLowerCase() === 'massagetable' && clip.rootIk.bone === 'b__ROOT__';
  const leadOnTable = isOnTable(lead);
  if (!rigAnchors || leadOnTable === isOnTable(partner)) return null;

  const standing = leadOnTable ? partnerInTable : leadInTable;
  const tableRoot = rigAnchors['b__ROOT__'];
  if (!tableRoot) return null;
  const centre = new THREE.Vector3(...tableRoot.pos);
  let slot: RigidTransform | undefined;
  let best = 0;
  for (const [name, anchor] of Object.entries(rigAnchors)) {
    if (!/^b__subroot__\d+$/.test(name)) continue;
    const subroot = makeTransform(anchor.pos, anchor.rot);
    const frame = mulTransform(subroot, standing);
    const towardTable = centre.clone().sub(frame.pos);
    const score = new THREE.Vector3(0, 0, 1).applyQuaternion(frame.rot).dot(towardTable);
    if (score <= best) continue;
    slot = subroot;
    best = score;
  }
  if (!slot) return null;

  // The lying pose already resolves its object-root IK in computeSimInObject.
  const atRoot = { pos: new THREE.Vector3(), rot: new THREE.Quaternion() };
  const [a, b] = leadOnTable ? [atRoot, slot] : [slot, atRoot];
  return { leadPos: a.pos, leadRot: a.rot, partnerPos: b.pos, partnerRot: b.rot };
}

function matchSubrootPair(
  rigAnchors: Record<string, Sims4RigAnchor> | undefined,
  partnerInLead: PartnerIkTransform,
  leadSimInObj: RigidTransform,
  partnerSimInObj: RigidTransform,
): SubrootPair | null {
  if (!rigAnchors) return null;
  const subroots = Object.entries(rigAnchors)
    .filter(([name]) => /^b__subroot__\d+$/.test(name))
    .sort(([a], [b]) => Number(a.slice('b__subroot__'.length)) - Number(b.slice('b__subroot__'.length)))
    .map(([, anchor]) => makeTransform(anchor.pos, anchor.rot));
  let best: { dist: number; angleDiff: number; originScore: number; lead: RigidTransform; partner: RigidTransform } | null = null;
  for (let i = 0; i < subroots.length; i++) {
    const leadFrame = mulTransform(subroots[i], leadSimInObj);
    const invLeadFrame = invertTransform(leadFrame);
    for (let j = 0; j < subroots.length; j++) {
      if (i === j) continue;
      // Express partner frame (subroot + clip initial transform) in lead's local rotated frame.
      const partnerFrame = mulTransform(subroots[j], partnerSimInObj);
      const rel = mulTransform(invLeadFrame, partnerFrame);
      const dist = rel.pos.distanceTo(partnerInLead.pos);
      if (dist >= 0.05) continue;
      const angleDiff = partnerInLead.hasRotation ? rel.rot.angleTo(partnerInLead.rot) : 0;
      if (partnerInLead.hasRotation && angleDiff >= 0.1) continue;
      const originScore = subroots[i].pos.lengthSq() + subroots[j].pos.lengthSq();
      if (
        !best
        || dist < best.dist - 0.01
        || (Math.abs(dist - best.dist) <= 0.01 && (
          angleDiff < best.angleDiff - 0.01
          || (Math.abs(angleDiff - best.angleDiff) <= 0.01 && originScore < best.originScore)
        ))
      ) {
        best = { dist, angleDiff, originScore, lead: subroots[i], partner: subroots[j] };
      }
    }
  }
  return best
    ? {
        leadPos: best.lead.pos,
        leadRot: best.lead.rot,
        partnerPos: best.partner.pos,
        partnerRot: best.partner.rot,
      }
    : null;
}

function solveActorReferencedMultiActor(
  lead: Sims4ClipPlacement,
  partner: Sims4ClipPlacement,
  origin: THREE.Vector3,
): SolvedSims4Placement | null {
  const leadRole = lead.clip.match(/_([xy])$/)?.[1];
  const partnerRole = partner.clip.match(/_([xy])$/)?.[1];
  if (!leadRole || !partnerRole || leadRole === partnerRole) return null;

  const leadInPartner = lead.referenceName === partnerRole;
  const partnerInLead = partner.referenceName === leadRole;
  if (!leadInPartner && !partnerInLead) return null;

  const relative = leadInPartner
    ? invertTransform(makeTransform(lead.initialPosition, lead.initialRotation))
    : makeTransform(partner.initialPosition, partner.initialRotation);
  const position = origin.clone();
  let yaw = 0;
  let actorReferenceIssue: SolvedSims4Placement['actorReferenceIssue'];
  if (leadInPartner && partnerInLead) {
    actorReferenceIssue = 'cycle';
  } else if (isNonZeroVec(UP.clone().applyQuaternion(relative.rot).sub(UP))) {
    // The comparison cards support yaw for actor placement.
    actorReferenceIssue = 'tilt';
  } else {
    position.add(relative.pos);
    yaw = yawFromQuat(relative.rot);
    if (lead.hasReferenceFrameChanges || partner.hasReferenceFrameChanges) {
      actorReferenceIssue = 'frameChange';
    }
  }
  return {
    objectPosition: [0, 0, 0],
    objectQuaternion: [0, 0, 0, 1],
    leadPosition: origin.clone().multiplyScalar(CM_PER_METER).toArray(),
    leadYaw: 0,
    partners: [{ position: position.multiplyScalar(CM_PER_METER).toArray(), yaw }],
    actorReferenceIssue,
  };
}

/**
 * Compute world placements (in cm) for the Sims 4 object and character(s)
 * keeping the lead Sim centered at (0, 0) in X/Z facing +Z.
 */
export function computeSims4ObjectPlacement(
  leadClip: Sims4ClipPlacement,
  objectMeta: Sims4ObjectMeta | null,
  objectCategory: string | null,
  partnerClips: ReadonlyArray<Sims4ClipPlacement> = [],
  animatedAnchors?: Record<string, Sims4RigAnchor> | null,
): SolvedSims4Placement {
  const effectiveMeta = animatedAnchors && objectMeta ? { ...objectMeta, rigAnchors: animatedAnchors } : objectMeta;
  const shiftX = -leadClip.rootBindStartPos[0];
  const shiftZ = -leadClip.rootBindStartPos[2];

  if (objectCategory === 'table' && leadClip.bowl?.kind === 'table') {
    const tableSlot = resolveRigAnchorBone(effectiveMeta?.rigAnchors, '_ctnm_eat_', 'surface');
    if (tableSlot && tableSlot !== 'ambiguous') {
      const { anchor } = leadClip.bowl;
      const table = mulTransform(makeTransform(anchor.pos, anchor.rot), invertTransform(makeTransform(tableSlot.pos, tableSlot.rot)));
      return {
        objectPosition: [(table.pos.x + shiftX) * CM_PER_METER, table.pos.y * CM_PER_METER, (table.pos.z + shiftZ) * CM_PER_METER],
        objectQuaternion: table.rot.toArray(),
        leadPosition: [shiftX * CM_PER_METER, 0, shiftZ * CM_PER_METER],
        leadYaw: 0,
        partners: [],
      };
    }
  }

  if (!objectCategory && partnerClips.length === 1) {
    const multiActor = solveActorReferencedMultiActor(leadClip, partnerClips[0], new THREE.Vector3(shiftX, 0, shiftZ));
    if (multiActor) return multiActor;
  }

  // Tabletop/desk objects targeted by handIks during sitTemplate clips (e.g. computer on desk while Sim sits)
  const catLow = (objectCategory ?? '').toLowerCase();
  if (
    effectiveMeta &&
    catLow &&
    leadClip.referenceName === 'sitTemplate' &&
    leadClip.handIks.some(h => h.namespace.toLowerCase() === catLow)
  ) {
    const handSolved = solveObjectFromHandIks(leadClip, effectiveMeta, objectCategory);
    if (handSolved) {
      return {
        objectPosition: [
          (handSolved.pos.x + shiftX) * CM_PER_METER,
          handSolved.pos.y * CM_PER_METER,
          (handSolved.pos.z + shiftZ) * CM_PER_METER,
        ],
        objectQuaternion: [handSolved.rot.x, handSolved.rot.y, handSolved.rot.z, handSolved.rot.w],
        leadPosition: [shiftX * CM_PER_METER, 0, shiftZ * CM_PER_METER],
        leadYaw: 0,
        partners: partnerClips.map(() => ({ position: [0, 0, 0] as Vec3Tuple, yaw: 0 })),
      };
    }
  }

  const leadBedSeat = objectCategory === 'sit' ? sectionalBedAnchor(leadClip) : undefined;
  const { simInObj, usedRootIk, unresolvedSeat: unresolvedLeadSeat, unresolvedRootIk: unresolvedLeadRootIk } = computeSimInObject(leadClip, effectiveMeta, partnerClips.length > 0, leadBedSeat, objectCategory);
  const missingObjectReference = Boolean(objectCategory)
    && !usedRootIk
    && !leadClip.referenceName
    && !leadClip.referenceNamespace
    && !leadClip.subrootBone
    && !isNonZeroVec(simInObj.pos)
    && !isNonIdentityQuat(simInObj.rot);
  const followAnimatedAnchor = Boolean(animatedAnchors && usedRootIk);
  const objInSim = invertTransform(simInObj);

  let leadY = 0;
  let objY = objInSim.pos.y;

  if (usedRootIk) {
    // Keep seats/treadmills/workout machines grounded at Y=0 and lift/lower the Sim to the seat bone.
    // On Sims 4 obj_sit, _IKtarget_butt_ (0.500 m) is the cushion surface while standard sitTemplate
    // clips author b__ROOT_bind__ at ~0.562 m with soles already at Y=0; dropping by -6.2 cm sinks
    // both the feet underground (making the chair look floating) and the thighs into the cushion.
    // The massageChair rig also places _IKtarget_butt_ at 0.562 m, so matching it against sitLivingC_01_set1
    // (0.500 m) would otherwise drop every massageChair actor by the same -6.2 cm.
    const isGroundedSitTemplate = (
      objectCategory === 'sit'
      && isSitTemplate(leadClip.referenceName ?? leadClip.rootIk?.namespace)
      && leadClip.rootIk?.bone === '_IKtarget_butt_'
      && leadClip.rootBindStartPos[1] >= 0.54
      && leadClip.rootBindStartPos[1] <= 0.59
    ) || (
      objectCategory === 'massagechair'
      && leadClip.rootIk?.bone === '_IKtarget_butt_'
    );
    leadY = isGroundedSitTemplate ? 0 : simInObj.pos.y;
    objY = 0;
  } else if (objInSim.pos.y > 0.05) {
    // Negative initial_position.y (e.g. -1.0m on stacked dryer or microwave) lifts countertop props,
    // UNLESS the clip references a sub-slot on a taller floor-standing object (e.g. canvas on easel).
    const maxY = effectiveMeta?.bbox?.max[1] ?? 0;
    const minY = effectiveMeta?.bbox?.min[1] ?? 0;
    const refLow = (leadClip.referenceName ?? '').toLowerCase();
    const catLow = (objectCategory ?? '').toLowerCase();
    const isSubSlotOnFloorObject =
      Boolean(refLow) && refLow !== catLow && minY >= -0.02 && maxY > objInSim.pos.y + 0.1;
    if (isSubSlotOnFloorObject) {
      objY = 0;
    }
  } else if (objInSim.pos.y < -0.05) {
    // Avoid sinking floor-standing objects underground
    leadY = simInObj.pos.y;
    objY = 0;
  }

  const leadPosMeters = new THREE.Vector3(shiftX, leadY, shiftZ);
  let objPosMeters = followAnimatedAnchor
    ? new THREE.Vector3(shiftX - simInObj.pos.x, objY, shiftZ - simInObj.pos.z)
    : new THREE.Vector3(objInSim.pos.x + shiftX, objY, objInSim.pos.z + shiftZ);
  let objRot = followAnimatedAnchor ? new THREE.Quaternion() : objInSim.rot;
  const leadRot = followAnimatedAnchor ? simInObj.rot : null;
  const objWorldTransform: RigidTransform = {
    pos: objPosMeters,
    rot: objRot,
  };

  let unresolvedSeat = Boolean(unresolvedLeadSeat);
  let bedIntimateFallback = false;
  const partners: SolvedSims4PartnerPlacement[] = partnerClips.map((pClip, index) => {
    const partnerBedSeat = leadBedSeat && sectionalBedAnchor(pClip);
    const { simInObj: pSimInObj, unresolvedSeat: unresolvedPartnerSeat } = computeSimInObject(pClip, effectiveMeta, true, partnerBedSeat, objectCategory);
    unresolvedSeat ||= Boolean(unresolvedPartnerSeat);
    const pWorld = mulTransform(objWorldTransform, pSimInObj);

    if (partnerBedSeat) {
      // Keep the sampled foot height for both actors before fitting them to the mattress.
      pWorld.pos.y += leadY - simInObj.pos.y;
      return {
        position: pWorld.pos.multiplyScalar(CM_PER_METER).toArray(),
        yaw: yawFromQuat(pWorld.rot),
        quaternion: pWorld.rot.toArray(),
      };
    }

    const sameAnchorXZ = Math.hypot(pWorld.pos.x - leadPosMeters.x, pWorld.pos.z - leadPosMeters.z) < PLACEMENT_TOLERANCE_CM / CM_PER_METER;
    if (index === 0 && !unresolvedSeat && sameAnchorXZ) {
      const ikFromPose = solvePartnerTransformFromActorIks(leadClip, pClip);
      const cachedYaw = leadClip.partnerIkYaw ?? 0;
      const ikTransform: PartnerIkTransform | null = ikFromPose?.hasRotation
        ? ikFromPose
        : leadClip.partnerIkOffset
          ? {
              pos: new THREE.Vector3(...leadClip.partnerIkOffset),
              rot: new THREE.Quaternion().setFromAxisAngle(UP, cachedYaw),
              yaw: cachedYaw,
              hasRotation: leadClip.partnerIkYaw != null,
            }
          : ikFromPose;
      const matchedSubrootPair = ikTransform && (ikTransform.pos.lengthSq() > 1e-4 || ikTransform.hasRotation)
        ? matchSubrootPair(effectiveMeta?.rigAnchors, ikTransform, simInObj, pSimInObj)
        : null;
      const intimateSubroots = matchedSubrootPair ? null : resolveBedIntimateSubrootPair(leadClip, effectiveMeta?.rigAnchors);
      const subrootPair = matchedSubrootPair ?? intimateSubroots ?? (objectCategory === 'massagetable'
        ? resolveMassageTableSubrootPair(effectiveMeta?.rigAnchors, leadClip, pClip, simInObj, pSimInObj)
        : null);
      if (subrootPair) {
        if (intimateSubroots) bedIntimateFallback = true;
        // Align the object on the matched RIG subroots (position and rotation) so both actors sit on their real slots.
        const leadFrame = mulTransform({ pos: subrootPair.leadPos, rot: subrootPair.leadRot }, simInObj);
        const partnerFrame = mulTransform({ pos: subrootPair.partnerPos, rot: subrootPair.partnerRot }, pSimInObj);
        const leadWorldFrame: RigidTransform = {
          pos: leadPosMeters.clone(),
          rot: leadRot ? leadRot.clone() : new THREE.Quaternion(),
        };
        const solvedObj = mulTransform(leadWorldFrame, invertTransform(leadFrame));
        objPosMeters = solvedObj.pos;
        objRot = solvedObj.rot;
        const solvedPartner = mulTransform(solvedObj, partnerFrame);
        return {
          position: [solvedPartner.pos.x * CM_PER_METER, solvedPartner.pos.y * CM_PER_METER, solvedPartner.pos.z * CM_PER_METER],
          yaw: yawFromQuat(solvedPartner.rot),
        };
      }
      if (ikTransform && (ikTransform.pos.lengthSq() > 1e-4 || ikTransform.hasRotation)) {
        const leadWorldRot = leadRot ?? new THREE.Quaternion();
        const pPos = leadPosMeters.clone().add(ikTransform.pos.clone().applyQuaternion(leadWorldRot));
        return {
          position: [pPos.x * CM_PER_METER, pPos.y * CM_PER_METER, pPos.z * CM_PER_METER],
          yaw: ikTransform.hasRotation ? yawFromQuat(leadWorldRot) + ikTransform.yaw : yawFromQuat(pWorld.rot),
        };
      }
    }

    return {
      position: [pWorld.pos.x * CM_PER_METER, pWorld.pos.y * CM_PER_METER, pWorld.pos.z * CM_PER_METER],
      yaw: yawFromQuat(pWorld.rot),
      quaternion: followAnimatedAnchor ? [pWorld.rot.x, pWorld.rot.y, pWorld.rot.z, pWorld.rot.w] : undefined,
    };
  });

  return {
    objectPosition: [
      objPosMeters.x * CM_PER_METER,
      objPosMeters.y * CM_PER_METER,
      objPosMeters.z * CM_PER_METER,
    ],
    objectQuaternion: [objRot.x, objRot.y, objRot.z, objRot.w],
    leadPosition: [leadPosMeters.x * CM_PER_METER, leadPosMeters.y * CM_PER_METER, leadPosMeters.z * CM_PER_METER],
    leadYaw: leadRot ? yawFromQuat(leadRot) : 0,
    leadQuaternion: leadRot ? [leadRot.x, leadRot.y, leadRot.z, leadRot.w] : undefined,
    partners,
    unresolvedSeat,
    unresolvedRootIk: unresolvedLeadRootIk || undefined,
    missingObjectReference: missingObjectReference || undefined,
    bedIntimateFallback: bedIntimateFallback || undefined,
    sectionalBedRig: Boolean(leadBedSeat) || undefined,
  };
}
