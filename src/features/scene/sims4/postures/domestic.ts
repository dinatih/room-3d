import { Box3, Euler, LoopOnce, AnimationMixer, MathUtils, Object3D, Quaternion, type SkinnedMesh, Vector3 } from 'three';
import type { AnimationClip } from 'three';
import type { Contact, Quat, Vec3 } from '../../../sims4-comparison/sims4Asm';
import { mergeContactTarget, sampleContactTarget, solveLimb, type Target } from '../../../sims4-comparison/sims4CuddlePose';
import type { SimInstruction } from '../objects/types';
import { isSimDestinationFree } from '../routing/avoidance';
import { ReservationHandler } from '../reservations/reservationHandler';
import { getObjectDefinition } from '../objects/definitionManager';
import { getWalkableGroundY } from '../routing/groundElevation';
import type { Point } from '../routing/geometry';
import type { NavigationGraph } from '../routing/pathfindingClient';
import { KITCHEN_CABINET_HINGE, KITCHEN_CABINET_OPEN_ANGLE, KITCHEN_CUP, KITCHEN_CUP_SHELF } from '../../items/KitchenCabinet';
import { lifeClock, lifeNightDay, simulationClock, sleepDurationMinutes } from '../../simulationTime';
import { useSceneStore } from '../../store/useSceneStore';
import type { Motives } from '../autonomy/life';
import { pickSimsVariant } from './seatedAnimations';

export const DOMESTIC_WAIT = 'simsa-domestic';

type SleepStage = {
  clip: string;
  blend: number;
  tickDuration: number;
  offsetPosition: Vec3;
  offsetRotation: Quat;
  rootContacts: (Omit<Contact, 'actor'> & { namespace: 'bed' | 'x' })[];
};
export type DomesticManifest = {
  cup: { clips: [string, string, string]; attach: number; release: number; grip: string };
  sleep: { enter: SleepStage; idle: SleepStage[]; exit: SleepStage };
};
export const domesticClipNames = ({ cup, sleep }: DomesticManifest) =>
  [...cup.clips, sleep.enter.clip, ...sleep.idle.map(stage => stage.clip), sleep.exit.clip];
export type DomesticStatus = 'opening-cabinet' | 'taking-cup' | 'drinking' | 'putting-cup-back' | 'closing-cabinet'
  | 'lying-down' | 'sleeping' | 'waking-up';

type Place = { objectId: string; slotId: string; position: [number, number, number]; yaw: number };
type CupPlan = Place & { kind: 'cup'; shelf: Object3D; cup: Object3D; hinge: Object3D };
type SleepPlan = Place & { kind: 'sleep'; surface: Object3D; bedYaw: number; bedPosition?: [number, number, number]; wakeMinute?: number };
export type DomesticPlan = CupPlan | SleepPlan;
export type SleepOutcome = { completed: boolean; nightDay: number | null };

const CM_PER_METRE = 100;
const HINGE_EPSILON = 0.001; // Same settled angle as KitchenCabinet.
const CUP_BLEND_SECONDS = 0.15;
const CUP_STATUSES = ['taking-cup', 'drinking', 'putting-cup-back'] as const;
const SLEEP_STATUSES = ['lying-down', 'sleeping', 'waking-up'] as const;
const SLEEP_SUPPORT_BONES = new Set(['b__Pelvis__', 'b__Spine0__', 'b__Spine1__', 'b__Spine2__']);

/** Measure the lowest world Y of pelvis/spine skin vertices (ignoring hanging feet/hands below the hips). */
function measureTorsoSupportMinY(rig: Object3D): number {
  let minY = Infinity;
  const vertex = new Vector3();
  rig.traverse(node => {
    const mesh = node as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const pos = mesh.geometry.attributes.position;
    const idx = mesh.geometry.attributes.skinIndex;
    const wgt = mesh.geometry.attributes.skinWeight;
    const bones = mesh.skeleton.bones;
    for (let i = 0; i < pos.count; i++) {
      let bodyWeight = 0;
      for (let k = 0; k < 4; k++) {
        if (SLEEP_SUPPORT_BONES.has(bones[idx.getComponent(i, k)]?.name ?? '')) {
          bodyWeight += wgt.getComponent(i, k);
        }
      }
      if (bodyWeight < 0.5) continue;
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
      if (vertex.y < minY) minY = vertex.y;
    }
  });
  return Number.isFinite(minY) ? minY : new Box3().setFromObject(rig, true).min.y;
}

export function canSleepDuringRound(nightDay: number | null, energy: number, energyAt: number, lastSleepDay: number) {
  return nightDay !== null ? lastSleepDay !== nightDay && energy <= energyAt : energy <= -60;
}

export function applySleepOutcome(outcome: SleepOutcome | null, needs: Motives, lastSleepDay: number, onRelaxed: () => void) {
  if (!outcome) return lastSleepDay;
  if (outcome.completed) {
    needs.energy = 100;
    onRelaxed();
  }
  return outcome.nightDay !== null && (outcome.completed || needs.energy >= 80) ? outcome.nightDay : lastSleepDay;
}

function findBone(rig: Object3D, name: string) {
  const bone = rig.getObjectByName(name);
  if (!bone) throw new Error(`Repère auRig introuvable : ${name}`);
  return bone;
}

export function domesticRoute(plan: DomesticPlan): SimInstruction[] {
  const target = { objectId: plan.objectId, slotId: plan.slotId, targetPos: plan.position,
    rotY: plan.yaw, skipWhenUnavailable: true };
  return [{ ...target, type: 'MOVE_TO' }, { ...target, type: 'WAIT', animation: DOMESTIC_WAIT, duration: 1 }];
}

export function resolveBedSleepSurfaceName(objectId: string, _slotId: string): 'BedWestSleepSurface' | 'BedEastSleepSurface' {
  if (objectId === 'bed-east') return 'BedEastSleepSurface';
  if (objectId === 'bed-double') {
    const bedPosEast = Boolean(useSceneStore.getState().extraStates?.['bed-position']);
    return bedPosEast ? 'BedWestSleepSurface' : 'BedEastSleepSurface';
  }
  return 'BedWestSleepSurface';
}

export function computeSleepPlacement(
  surface: Object3D,
  objectId: string,
  slotId: string,
  manifest: DomesticManifest,
  groundY?: number,
): SleepPlan {
  const up = new Vector3(0, 1, 0);
  const standingOffset = new Vector3(...manifest.sleep.enter.offsetPosition).multiplyScalar(CM_PER_METRE);
  const standingYaw = new Euler().setFromQuaternion(new Quaternion(...manifest.sleep.enter.offsetRotation).normalize(), 'YXZ').y;
  const surfacePosition = surface.getWorldPosition(new Vector3());
  const bedYaw = new Euler().setFromQuaternion(surface.getWorldQuaternion(new Quaternion()), 'YXZ').y;
  const origin = standingOffset.clone().applyAxisAngle(up, bedYaw).add(surfacePosition);
  let bedPosition: [number, number, number] | undefined;
  if (objectId === 'bed-double' && slotId.startsWith('lie-down-length-')) {
    const idx = Number(slotId.slice('lie-down-length-'.length)) - 1;
    if (idx >= 0 && idx <= 2) {
      const surfaceDoubleX = surface.name === 'BedWestSleepSurface' ? -83 / 2 : 83 / 2;
      const targetDoubleX = 2 * 83 * (idx - 1) / 3;
      const frameQuat = surface.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
      const bedWorld = surfacePosition.clone().add(new Vector3(targetDoubleX - surfaceDoubleX, 0, 0).applyQuaternion(frameQuat));
      bedPosition = [bedWorld.x, bedWorld.y, bedWorld.z];
    }
  }
  return {
    kind: 'sleep',
    objectId,
    slotId,
    surface,
    bedYaw,
    bedPosition,
    position: [origin.x, groundY ?? getWalkableGroundY(origin.x, origin.z), origin.z],
    yaw: bedYaw + standingYaw,
  };
}

const cachedMattressHeights = new WeakMap<AnimationClip, number>();
const cachedCupGrips = new WeakMap<AnimationClip, { offset: Vector3; rotation: Quaternion }>();

export function createDomesticPlayer(world: Object3D, rig: Object3D, mixer: AnimationMixer, manifest: DomesticManifest,
  clips: AnimationClip[], supportRig = rig) {
  const clip = (name: string) => {
    const result = clips.find(item => item.name === name);
    if (!result) throw new Error(`Piste Sims 4 introuvable : ${name}`);
    return result;
  };
  const oneShot = (name: string) => {
    const action = mixer.clipAction(clip(name)).setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    return action;
  };
  const [pick, drink, put] = manifest.cup.clips.map(oneShot);
  const { enter, idle: sleepVariants, exit } = manifest.sleep;
  const sleepActions = new Map([enter, ...sleepVariants, exit].map(spec => [spec, oneShot(spec.clip)]));
  const grip = findBone(rig, manifest.cup.grip);
  const root = findBone(rig, 'b__ROOT_bind__');
  const arm: [Object3D, Object3D, Object3D] = [
    findBone(rig, 'b__R_UpperArm__'), findBone(rig, 'b__R_Forearm__'), findBone(rig, 'b__R_Hand__'),
  ];

  const captureGrip = (action: typeof pick, time: number) => {
    const srcClip = action.getClip();
    const cached = cachedCupGrips.get(srcClip);
    if (cached) return { offset: cached.offset.clone(), rotation: cached.rotation.clone() };
    action.reset().play();
    action.time = time;
    mixer.update(0);
    const offset = rig.worldToLocal(grip.getWorldPosition(new Vector3()));
    const rotation = rig.getWorldQuaternion(new Quaternion()).invert().multiply(grip.getWorldQuaternion(new Quaternion()));
    action.stop();
    cachedCupGrips.set(srcClip, { offset: offset.clone(), rotation: rotation.clone() });
    return { offset, rotation };
  };
  const pickGrip = captureGrip(pick, manifest.cup.attach);
  const putGrip = captureGrip(put, manifest.cup.release);
  // Measure pelvis/spine contact surface once per sleep clip and reuse across all 11 Sims.
  const sleepClip = clip(sleepVariants[0].clip);
  let mattressHeight = cachedMattressHeights.get(sleepClip);
  if (mattressHeight === undefined) {
    const supportMixer = supportRig === rig ? mixer : new AnimationMixer(supportRig);
    const supportAction = supportMixer.clipAction(sleepClip).reset().play();
    supportMixer.update(0);
    supportRig.updateMatrixWorld(true);
    const originY = supportRig.getWorldPosition(new Vector3()).y;
    const rigScaleY = supportRig.getWorldScale(new Vector3()).y || 1;
    const cmScale = CM_PER_METRE / rigScaleY;
    const measured = (measureTorsoSupportMinY(supportRig) - originY) * cmScale;
    const supportLimit = (findBone(supportRig, 'b__ROOT_bind__').getWorldPosition(new Vector3()).y - originY) * cmScale;
    supportAction.stop();
    if (supportRig !== rig) {
      supportMixer.uncacheRoot(supportRig);
      supportRig.traverse(node => { if ((node as SkinnedMesh).isSkinnedMesh) (node as SkinnedMesh).skeleton.pose(); });
      supportRig.updateMatrixWorld(true);
    }
    if (!Number.isFinite(measured) || measured < 0 || measured > supportLimit) {
      throw new Error('Surface d’appui du clip de sommeil invalide');
    }
    mattressHeight = measured;
    cachedMattressHeights.set(sleepClip, mattressHeight);
  }

  const up = new Vector3(0, 1, 0);
  const bedFrame = new Object3D();
  const standingFrame = new Object3D();
  bedFrame.scale.setScalar(CM_PER_METRE);
  standingFrame.scale.setScalar(CM_PER_METRE);
  let current: DomesticPlan | null = null;
  let stage = 0;
  let sleepSpec = enter;
  let previousSleep: SleepStage | undefined;
  let time = 0;
  let wasOpen = false;
  let sleepUntilMinutes: number | null = null;
  let sleepNightDay: number | null = null;
  let sleepWokenEarly = false;
  let pendingSleepOutcome: SleepOutcome | null = null;

  const placeAvailable = (plan: Place, actor: string, start: Point, graph: NavigationGraph) => {
    const [x, , z] = plan.position;
    return ReservationHandler.canUseObject(plan.objectId, actor)
      && !ReservationHandler.isSlotOccupied(plan.objectId, plan.slotId, actor)
      && isSimDestinationFree(actor, { x, z }) && graph.canReach(start, { x, z });
  };

  const cupPlan = (actor: string, start: Point, graph: NavigationGraph): CupPlan | undefined => {
    const shelf = world.getObjectByName(KITCHEN_CUP_SHELF);
    const cup = shelf?.getObjectByName(KITCHEN_CUP);
    const hinge = world.getObjectByName(KITCHEN_CABINET_HINGE);
    if (!cup || !shelf || !hinge) return;
    const origin = shelf.getWorldPosition(new Vector3());
    const rotation = shelf.getWorldQuaternion(new Quaternion());
    const offset = pickGrip.offset.clone().multiplyScalar(CM_PER_METRE).applyQuaternion(rotation);
    const x = origin.x - offset.x, z = origin.z - offset.z;
    const plan: CupPlan = {
      kind: 'cup', objectId: 'simsa-cabinet', slotId: 'cup', shelf, cup, hinge,
      position: [x, getWalkableGroundY(x, z), z], yaw: new Euler().setFromQuaternion(rotation, 'YXZ').y,
    };
    if (placeAvailable(plan, actor, start, graph)) return plan;
  };

  const sleepTargetPlan = (surface: Object3D, objectId: string, slotId: string, groundY = 0): SleepPlan =>
    computeSleepPlacement(surface, objectId, slotId, manifest, groundY);

  const sleepPlan = (actor: string, start: Point, graph: NavigationGraph,
    target?: { objectId: string; slotId: string }): SleepPlan | undefined => {
    const double = useSceneStore.getState().furniture.bedDouble;
    const targetSurface = target ? resolveBedSleepSurfaceName(target.objectId, target.slotId) : undefined;
    const sides = (double ? ['east', 'west'] as const : ['east', 'west'] as const).filter(side =>
      !targetSurface || targetSurface === (side === 'east' ? 'BedEastSleepSurface' : 'BedWestSleepSurface'));
    for (const side of sides) {
      const surface = world.getObjectByName(side === 'east' ? 'BedEastSleepSurface' : 'BedWestSleepSurface');
      if (!surface) continue;
      const surfacePosition = surface.getWorldPosition(new Vector3());
      const objectId = double ? 'bed-double' : `bed-${side}`;
      const slots = getObjectDefinition(objectId)?.slots;
      const slot = target
        ? slots?.find(item => item.slotId === target.slotId && item.offset)
        : slots?.filter(slot => slot.slotId.startsWith('lie-down') && slot.offset)
          .sort((a, b) => Math.abs(a.offset![0] - surfacePosition.x) - Math.abs(b.offset![0] - surfacePosition.x))[0];
      if (!slot) continue;
      const plan = computeSleepPlacement(surface, objectId, slot.slotId, manifest);
      if (placeAvailable(plan, actor, start, graph)) return plan;
    }
  };

  const playSleep = (spec: SleepStage, blend: number) => {
    if (previousSleep) sleepActions.get(previousSleep)!.stop();
    const previous = sleepActions.get(sleepSpec)!;
    const next = sleepActions.get(spec)!;
    previousSleep = blend > 0 ? sleepSpec : undefined;
    if (!previousSleep) mixer.stopAllAction();
    sleepSpec = spec;
    time = 0;
    next.reset().play();
    if (previousSleep) previous.crossFadeTo(next, blend, false);
    mixer.update(0);
  };

  const setStage = (index: number) => {
    const previous = stage;
    stage = index;
    time = 0;
    if (current?.kind === 'sleep') {
      if (index === 1) sleepUntilMinutes = current.wakeMinute ?? (simulationClock.minutes + sleepDurationMinutes(simulationClock.minutes));
      const spec = index === 0 ? enter : index === 1 ? pickSimsVariant(sleepVariants) : exit;
      playSleep(spec, index === 0 ? 0 : spec.blend);
      return;
    }
    const idle = mixer.clipAction(clip('idle_standing'));
    const cupActions = [idle, pick, drink, put, idle];
    if (current?.kind === 'cup' && index > previous) {
      const next = cupActions[index].reset().play();
      cupActions[previous].crossFadeTo(next, CUP_BLEND_SECONDS, false);
      mixer.update(0);
      return;
    }
    mixer.stopAllAction();
    cupActions[index].reset().play();
    mixer.update(0);
  };

  const start = (plan: DomesticPlan) => {
    current = plan;
    pendingSleepOutcome = null;
    sleepUntilMinutes = null;
    sleepNightDay = plan.kind === 'sleep' ? lifeNightDay(lifeClock(simulationClock.minutes)) : null;
    sleepWokenEarly = false;
    setStage(0);
    if (plan.kind === 'cup') {
      wasOpen = useSceneStore.getState().furniture.cabinet;
      useSceneStore.getState().triggerAction('cabinet', true);
    } else {
      standingFrame.position.fromArray(plan.position);
      standingFrame.quaternion.setFromAxisAngle(up, plan.yaw);
      if (plan.bedPosition) bedFrame.position.fromArray(plan.bedPosition);
      else bedFrame.position.copy(plan.surface.getWorldPosition(new Vector3()));
      bedFrame.position.y -= mattressHeight;
      bedFrame.quaternion.setFromAxisAngle(up, plan.bedYaw);
    }
  };

  const cupPose = ({ cup, shelf }: CupPlan, localGrip: typeof pickGrip, correction: number, held: boolean) => {
    const shelfPosition = shelf.getWorldPosition(new Vector3());
    if (correction > 0) {
      const position = arm[2].getWorldPosition(new Vector3())
        .add(shelfPosition.sub(rig.localToWorld(localGrip.offset.clone())).multiplyScalar(correction));
      solveLimb(arm, { position, rotation: arm[2].getWorldQuaternion(new Quaternion()), weight: 1 });
    }
    if (held) {
      cup.position.copy(shelf.worldToLocal(grip.getWorldPosition(new Vector3())));
      cup.quaternion.copy(shelf.getWorldQuaternion(new Quaternion()).invert()
        .multiply(grip.getWorldQuaternion(new Quaternion())).multiply(pickGrip.rotation.clone().invert()));
      if (stage === 3) cup.quaternion.slerp(new Quaternion(), correction);
    } else {
      cup.position.set(0, 0, 0);
      cup.quaternion.identity();
    }
    cup.userData.held = held;
  };

  const applySleepRoot = () => {
    const targets = new Map<number, Target>();
    for (const spec of previousSleep ? [previousSleep, sleepSpec] : [sleepSpec]) {
      const action = sleepActions.get(spec)!;
      for (const contact of spec.rootContacts) {
        const frame = contact.namespace === 'bed' ? bedFrame : standingFrame;
        const target = sampleContactTarget(contact, frame,
          action.time / spec.tickDuration, action.getEffectiveWeight());
        if (target) mergeContactTarget(targets, contact.chain, target);
      }
    }
    const target = targets.get(4);
    if (!target || !root.parent) throw new Error(`Racine de sommeil introuvable pour ${sleepSpec.clip}`);
    root.position.copy(root.parent.worldToLocal(target.position));
    root.quaternion.copy(root.parent.getWorldQuaternion(new Quaternion()).invert().multiply(target.rotation));
    root.updateWorldMatrix(false, true);
  };

  const stop = (interrupted: boolean) => {
    if (current?.kind === 'sleep' && !interrupted) {
      pendingSleepOutcome = { completed: !sleepWokenEarly, nightDay: sleepNightDay };
    }
    if (current?.kind === 'cup') {
      current.cup.position.set(0, 0, 0);
      current.cup.quaternion.identity();
      current.cup.userData.held = false;
      if (interrupted) useSceneStore.getState().triggerAction('cabinet', wasOpen);
    }
    sleepUntilMinutes = null;
    sleepNightDay = null;
    sleepWokenEarly = false;
    current = null;
    mixer.stopAllAction();
  };

  const update = (delta: number, wakeEarly = false): { status: DomesticStatus; animation: string; reason?: string; time?: number; duration?: number } | null => {
    if (!current) return null;
    time += delta;
    if (current.kind === 'sleep') {
      if (stage === 1) {
        const reachedWakeTime = sleepUntilMinutes !== null && simulationClock.minutes >= sleepUntilMinutes;
        if (wakeEarly || reachedWakeTime) {
          if (wakeEarly && !reachedWakeTime) sleepWokenEarly = true;
          setStage(2);
          applySleepRoot();
          const wakeAction = sleepActions.get(sleepSpec)!;
          return { status: SLEEP_STATUSES[2], animation: sleepSpec.clip, time: wakeAction.time, duration: wakeAction.getClip().duration };
        }
      }
      const duration = sleepActions.get(sleepSpec)!.getClip().duration;
      mixer.update(Math.min(delta, Math.max(0, duration - (time - delta))));
      if (time >= duration) {
        if (stage === 2) { stop(false); return null; }
        if (stage === 0) setStage(1);
        else {
          const next = pickSimsVariant(sleepVariants, sleepSpec);
          playSleep(next, next.blend);
        }
      }
      applySleepRoot();
      const sleepAction = sleepActions.get(sleepSpec)!;
      return {
        status: SLEEP_STATUSES[stage],
        animation: sleepSpec.clip,
        reason: stage === 1 && sleepUntilMinutes !== null ? `Jusqu’à ${lifeClock(sleepUntilMinutes).time}` : undefined,
        time: sleepAction.time,
        duration: sleepAction.getClip().duration,
      };
    }

    if (stage === 0 || stage === 4) {
      const angle = stage === 0 ? KITCHEN_CABINET_OPEN_ANGLE : 0;
      if (Math.abs(current.hinge.rotation.y - angle) > HINGE_EPSILON) {
        mixer.update(delta);
        return { status: stage === 0 ? 'opening-cabinet' : 'closing-cabinet', animation: 'idle_standing' };
      }
      if (stage === 4) { stop(false); return null; }
      setStage(1);
    }
    const action = [pick, drink, put][stage - 1];
    mixer.update(delta);
    const sampleTime = action.time;
    const held = stage === 1 ? sampleTime >= manifest.cup.attach : stage === 2 || sampleTime < manifest.cup.release;
    const correction = stage === 1
      ? 1 - MathUtils.smoothstep(Math.abs(sampleTime - manifest.cup.attach), 0, manifest.cup.attach)
      : stage === 3 ? 1 - MathUtils.smoothstep(Math.abs(sampleTime - manifest.cup.release), 0, manifest.cup.release) : 0;
    cupPose(current, stage === 3 ? putGrip : pickGrip, correction, held);
    const clipDuration = action.getClip().duration;
    const frame = { status: CUP_STATUSES[stage - 1], animation: action.getClip().name, time: sampleTime, duration: clipDuration };
    if (sampleTime >= clipDuration) {
      setStage(stage + 1);
      if (stage === 4) useSceneStore.getState().triggerAction('cabinet', false);
    }
    return frame;
  };

  const isSleeping = () => current?.kind === 'sleep';
  const takeSleepOutcome = () => {
    const result = pendingSleepOutcome;
    pendingSleepOutcome = null;
    return result;
  };

  return {
    cupPlan, sleepPlan, sleepTargetPlan, start, update, stop, isSleeping, takeSleepOutcome,
    get clip() {
      if (!current) return null;
      if (current.kind === 'sleep') return sleepActions.get(sleepSpec)!.getClip();
      return [pick, drink, put][stage - 1]?.getClip() ?? clip('idle_standing');
    },
  };
}
