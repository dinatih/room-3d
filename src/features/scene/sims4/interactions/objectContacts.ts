import { MathUtils, Matrix4, Quaternion, Vector3, type AnimationAction, type Object3D, type SkinnedMesh } from 'three';
import { solveLimb } from '../../../sims4-comparison/sims4CuddlePose';
import { SIMS4_HOUSEHOLD, isSims4ShowerAnimation } from '../../../sims4-comparison/sims4HouseholdAnimations';
import { NINJA_DOOR_DURATION } from '../../items/NinjaSP101';
import { FURNITURE_ANCHORS, furnitureOffset, type FurnitureContact, type FurnitureContacts } from '../postures/furnitureContacts';
import { getCachedSceneObject } from '../../utils/sceneAnchorCache';

export const PLATE_RADIUS = 10.5;
export const PLATE_TOP = 3;
const UP = new Vector3(0, 1, 0);
export const PLATE_TILT = new Quaternion().setFromUnitVectors(UP, new Vector3(-1, 0, -1).normalize());
// Native Sims 4 toothbrush (obj_toothbrush.glb) in b__L_Stigmata frame (cm):
// shaft along +Z (-7.53..+12.48), handle centerline Y≈0.92, bristles facing +Y.
export const TOOTHBRUSH_TIP_Z = 12.48;
export const TOOTHBRUSH_HANDLE_Y = 0.92;
// Map Oral-B local frame (+Y shaft, +Z bristles) to native Sims 4 frame (+Z shaft, +Y bristles).
export const TOOTHBRUSH_ROTATION = new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(new Vector3(-1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 1, 0)),
);
const PLATE_NORMAL = UP.clone().applyQuaternion(PLATE_TILT);
const WORKTOP_TOOL_CLEARANCE = 2;

function measureThighRadius(rig: Object3D, thighBone: Object3D, kneeBone: Object3D): number {
  rig.updateMatrixWorld(true);
  const thighName = thighBone.name;
  const hip = thighBone.getWorldPosition(new Vector3());
  const knee = kneeBone.getWorldPosition(new Vector3());
  const segment = knee.clone().sub(hip);
  const lengthSq = segment.lengthSq();
  if (lengthSq <= Number.EPSILON) return 0;
  const vertex = new Vector3();
  const closest = new Vector3();
  const radii: number[] = [];
  rig.traverse(node => {
    const mesh = node as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const pos = mesh.geometry.attributes.position;
    const skinIndex = mesh.geometry.attributes.skinIndex;
    const skinWeight = mesh.geometry.attributes.skinWeight;
    const bones = mesh.skeleton.bones;
    for (let i = 0; i < pos.count; i++) {
      let weight = 0;
      for (let k = 0; k < 4; k++) {
        if (bones[skinIndex.getComponent(i, k)]?.name === thighName) weight += skinWeight.getComponent(i, k);
      }
      if (weight < 0.5) continue;
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
      const t = MathUtils.clamp(closest.copy(vertex).sub(hip).dot(segment) / lengthSq, 0, 1);
      if (t < 0.15 || t > 0.9) continue;
      radii.push(vertex.distanceTo(closest.copy(hip).addScaledVector(segment, t)));
    }
  });
  if (!radii.length) return 0;
  radii.sort((a, b) => a - b);
  return radii[Math.floor(radii.length * 0.9)];
}

type Inspect = (source: Vector3 | null, target: Vector3) => void;

export function bindObjectContacts(world: Object3D, rig: Object3D, body: Object3D, model: string, minFootY = 0) {
  function bone(name: string) {
    const node = rig.getObjectByName(name);
    if (!node) throw new Error(`Repère de contact auRig introuvable : ${name}`);
    return node;
  }
  const limb = (side: 'R' | 'L', upper: string, lower: string, end: string, point: string) => ({
    chain: [upper, lower, end].map(name => bone(`b__${side}_${name}__`)) as [Object3D, Object3D, Object3D],
    point: bone(`b__${side}_${point}`),
    localPoint: new Vector3(),
    rotations: [new Quaternion(), new Quaternion(), new Quaternion()],
    adjusted: false,
  });
  const right = limb('R', 'UpperArm', 'Forearm', 'Hand', 'Stigmata');
  const left = limb('L', 'UpperArm', 'Forearm', 'Hand', 'Stigmata');
  const feet = (['L', 'R'] as const).map(side => limb(side, 'Thigh', 'Calf', 'Foot', 'Toe__'));
  const floorY = rig.getWorldPosition(new Vector3()).y;
  for (const foot of feet) {
    // Use the sole below the toe joint in the standing rig, carried with the foot.
    foot.point.getWorldPosition(foot.localPoint).setY(floorY);
    foot.point.worldToLocal(foot.localPoint);
  }
  const limbs = [right, left, ...feet];
  const hands = [left, right];
  const thighRadii = feet.map(foot => measureThighRadius(rig, foot.chain[0], foot.chain[1]));
  const thighBefore = feet.map(() => ({ hip: new Vector3(), knee: new Vector3() }));
  const thighAfter = feet.map(() => ({ hip: new Vector3(), knee: new Vector3() }));
  const handPoint = new Vector3();
  const handGoal = new Vector3();
  const seg = new Vector3();
  const segClosest = new Vector3();
  const segRaised = new Vector3();
  const segShift = new Vector3();
  const spine = bone('b__Spine2__');
  const pelvis = rig.getObjectByName('b__Pelvis__') ?? spine;
  const applied = new Vector3();
  const anchorRotation = new Quaternion();
  const boneRotation = new Quaternion();
  const origin = new Vector3();
  const offset = new Vector3();
  const goal = new Vector3();
  const point = new Vector3();
  const normal = new Vector3();
  const end = new Vector3();
  const middle = new Vector3();
  const base = new Vector3();
  const target = new Vector3();
  const sample = (part: typeof right) => part.point.localToWorld(point.copy(part.localPoint));

  function frame(settings: FurnitureContacts, contact: FurnitureContact, clip: string) {
    const object = contact === 'seat' ? undefined : getCachedSceneObject(world, FURNITURE_ANCHORS[contact]);
    if (!object) return;
    object.getWorldPosition(origin);
    object.getWorldQuaternion(anchorRotation);
    offset.fromArray(furnitureOffset(settings, contact, clip, model)).applyQuaternion(anchorRotation);
    return object;
  }

  function reach(part: typeof right, goal: Vector3, weight: number, hardContact = false) {
    const [upper, lower, tip] = part.chain;
    sample(part);
    tip.getWorldPosition(end);
    target.copy(goal).add(end).sub(point);
    upper.getWorldPosition(base);
    lower.getWorldPosition(middle);
    const forearm = middle.distanceTo(end);
    const span = base.distanceTo(middle) + forearm;
    // Fade back to the authored pose when this rig cannot reach the target.
    const reachable = hardContact ? weight : weight * (1 - MathUtils.smoothstep(base.distanceTo(target), span, span + forearm));
    if (reachable <= 0) return;
    if (!part.adjusted) part.chain.forEach((joint, index) => part.rotations[index].copy(joint.quaternion));
    solveLimb(part.chain, { position: target, rotation: tip.getWorldQuaternion(boneRotation), weight: reachable });
    part.adjusted = true;
  }

  return {
    restore() {
      for (const part of limbs) {
        if (!part.adjusted) continue;
        part.chain.forEach((joint, index) => joint.quaternion.copy(part.rotations[index]));
        part.adjusted = false;
      }
      body.position.sub(applied);
      applied.set(0, 0, 0);
    },
    apply(action: AnimationAction, settings: FurnitureContacts, inspect?: Inspect, seated = 0,
      seatFeet?: readonly Object3D[], seatFloorContact = seated > 0) {
      const clip = action.getClip().name;
      const duration = action.getClip().duration;
      const progress = MathUtils.clamp(action.time / duration, 0, 1);
      const animationWeight = action.getEffectiveWeight();
      const bathStage = (SIMS4_HOUSEHOLD.bath as readonly string[]).indexOf(clip);
      const support = clip.startsWith('a2o_loungeChair_') ? 'sofa' : bathStage >= 0 ? 'bath' : undefined;
      const anchor = (type: FurnitureContact) => frame(settings, type, clip);
      const report = (type: FurnitureContact, source: Vector3 | null) => {
        if (inspect && settings.target === type) inspect(source, goal);
      };
      const anyLegTarget = seated > 0 && settings.ik && Boolean(seatFeet?.some(Boolean));
      let capturedThighs = false;
      const captureThighs = () => {
        if (capturedThighs) return;
        capturedThighs = true;
        feet.forEach((foot, index) => {
          foot.chain[0].getWorldPosition(thighBefore[index].hip);
          foot.chain[1].getWorldPosition(thighBefore[index].knee);
        });
      };
      if (seated > 0) {
        offset.fromArray(furnitureOffset(settings, 'seat', clip, model)).applyQuaternion(body.quaternion).multiplyScalar(seated);
        goal.copy(pelvis.getWorldPosition(point)).add(offset);
        report('seat', point);
        if (settings.ik) {
          applied.copy(offset);
          body.position.add(applied);
          if (applied.lengthSq() > 0) body.updateMatrixWorld(true);
          if (anyLegTarget || seatFloorContact) captureThighs();
          feet.forEach((foot, index) => {
            sample(foot);
            const anchor = seatFeet?.[index];
            if (anchor) {
              anchor.getWorldPosition(goal);
              goal.y += minFootY;
              // The mixer has already blended the pose. Keep the furniture
              // contact tied to sitting/rising, even when the active clip changes.
              reach(foot, goal, seated);
            }
          });
        }
      }
      if (settings.ik && seatFloorContact) {
        captureThighs();
        // The fit to the seat fades in and out, but the floor is solid throughout the transition.
        for (const foot of feet) {
          sample(foot);
          if (point.y < minFootY) reach(foot, goal.copy(point).setY(minFootY), 1, true);
        }
      }
      if (capturedThighs && feet.some(foot => foot.adjusted)) {
        feet.forEach((foot, index) => {
          foot.chain[0].getWorldPosition(thighAfter[index].hip);
          foot.chain[1].getWorldPosition(thighAfter[index].knee);
        });
        for (const hand of hands) {
          sample(hand);
          handPoint.copy(point);
          let bestIndex = -1;
          let bestT = 0;
          let bestDistBefore = Infinity;
          for (let i = 0; i < feet.length; i++) {
            if (thighRadii[i] <= 0) continue;
            seg.copy(thighBefore[i].knee).sub(thighBefore[i].hip);
            const lenSq = seg.lengthSq();
            if (lenSq <= Number.EPSILON) continue;
            const t = MathUtils.clamp(segClosest.copy(handPoint).sub(thighBefore[i].hip).dot(seg) / lenSq, 0, 1);
            segClosest.copy(thighBefore[i].hip).addScaledVector(seg, t);
            const dist = handPoint.distanceTo(segClosest);
            if (dist < bestDistBefore) {
              bestDistBefore = dist;
              bestIndex = i;
              bestT = t;
            }
          }
          if (bestIndex < 0) continue;
          segClosest.copy(thighBefore[bestIndex].hip).lerp(thighBefore[bestIndex].knee, bestT);
          segRaised.copy(thighAfter[bestIndex].hip).lerp(thighAfter[bestIndex].knee, bestT);
          if (segRaised.y <= segClosest.y) continue;
          seg.copy(thighAfter[bestIndex].knee).sub(thighAfter[bestIndex].hip);
          const afterLenSq = seg.lengthSq();
          if (afterLenSq <= Number.EPSILON) continue;
          const afterT = MathUtils.clamp(handGoal.copy(handPoint).sub(thighAfter[bestIndex].hip).dot(seg) / afterLenSq, 0, 1);
          const distAfter = handPoint.distanceTo(handGoal.copy(thighAfter[bestIndex].hip).addScaledVector(seg, afterT));
          const radius = thighRadii[bestIndex];
          const weight = 1 - MathUtils.smoothstep(distAfter, radius, radius * 1.5);
          if (weight <= 0) continue;
          segShift.copy(segRaised).sub(segClosest);
          handGoal.copy(handPoint).addScaledVector(segShift, weight);
          reach(hand, handGoal, 1);
        }
      }
      if (inspect && anchor(settings.target)) {
        goal.copy(origin).add(offset);
        report(settings.target, null);
      }
      if (support && anchor(support)) {
        const enter = support === 'sofa' ? clip === 'a2o_loungeChair_transStand2Relax_x' : bathStage === 0;
        const exit = support === 'sofa' ? clip === 'a2o_loungeChair_transRelax2Stand_x' : bathStage === SIMS4_HOUSEHOLD.bath.length - 1;
        applied.copy(offset).multiplyScalar(enter ? progress : exit ? 1 - progress : 1);
        body.position.add(applied);
        if (support === 'sofa') {
          goal.copy(origin).add(offset);
          report('sofa', spine.getWorldPosition(point));
          return;
        }
        if (enter || exit) return;
      }
      const floor = support === 'bath' ? 'bath' : isSims4ShowerAnimation(clip) ? 'shower' : undefined;
      if (floor && anchor(floor)) {
        // The bathtub offset places the whole body. The tub floor itself stays fixed.
        if (floor === 'bath') offset.set(0, 0, 0);
        normal.copy(UP).applyQuaternion(anchorRotation);
        origin.addScaledVector(normal, offset.dot(normal));
        offset.addScaledVector(normal, -offset.dot(normal));
        let deepest = -Infinity;
        for (const foot of feet) {
          sample(foot);
          const depth = goal.copy(origin).sub(point).dot(normal);
          goal.copy(point).addScaledVector(normal, depth).add(offset);
          if (settings.ik && depth > 0) reach(foot, goal, animationWeight);
          if (depth > deepest) {
            report(floor, sample(foot));
            deepest = depth;
          }
        }
        return;
      }
      const fridgeOpen = clip === SIMS4_HOUSEHOLD.fridge[0];
      const fridgeClose = clip === SIMS4_HOUSEHOLD.fridgeClose[0];
      const oven = clip === SIMS4_HOUSEHOLD.ovenOpen[0] || clip === SIMS4_HOUSEHOLD.ovenClose[0];
      const washing = clip === SIMS4_HOUSEHOLD.dishes[1];
      const wiping = clip === SIMS4_HOUSEHOLD.cleanCounter[1] || clip === SIMS4_HOUSEHOLD.prepare[0];
      const type = fridgeOpen || fridgeClose ? 'fridge' : oven ? 'oven' : washing ? 'sink' : wiping ? 'counter' : undefined;
      if (!type || !anchor(type)) return;
      const hand = fridgeClose ? left : right;
      let weight = 1;
      if (type === 'counter') {
        // Preserve the animated sweep and project the tool onto the worktop plane.
        normal.copy(UP).applyQuaternion(anchorRotation);
        goal.copy(hand.point.getWorldPosition(point)).add(offset);
        goal.addScaledVector(normal, WORKTOP_TOOL_CLEARANCE - target.copy(point).sub(origin).dot(normal));
      } else if (type === 'sink') {
        left.point.localToWorld(goal.set(0, PLATE_RADIUS / left.point.getWorldScale(normal).y, 0));
        normal.copy(PLATE_NORMAL).applyQuaternion(left.point.getWorldQuaternion(boneRotation));
        goal.addScaledVector(normal, PLATE_TOP);
        target.copy(hand.point.getWorldPosition(point)).sub(goal);
        target.addScaledVector(normal, -target.dot(normal)).clampLength(0, PLATE_RADIUS);
        goal.add(target).add(offset);
      } else {
        goal.copy(origin).add(offset);
        if (oven) {
          const doorProgress = MathUtils.clamp((action.time - Math.max(0, duration - NINJA_DOOR_DURATION)) / NINJA_DOOR_DURATION, 0, 1);
          weight = Math.sin(Math.PI * doorProgress);
        } else {
          const time = action.time;
          // The source reaches with the right hand at opening and the left on return.
          weight = fridgeOpen
            ? MathUtils.smoothstep(time, 0.08, 0.2) * (1 - MathUtils.smoothstep(time, 0.4, 0.68))
            : MathUtils.smoothstep(time, 0.2, 0.4) * (1 - MathUtils.smoothstep(time, 0.64, 0.85));
        }
      }
      if (settings.ik && weight > 0) reach(hand, goal, weight * animationWeight);
      report(type, sample(hand));
    },
  };
}
