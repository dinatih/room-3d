import { LoopOnce, Quaternion, Vector3, type AnimationAction, type AnimationClip, type AnimationMixer, type Object3D } from 'three';
import type { SimInstruction } from '../objects/types';
import type { createSimController } from '../autonomy/simController';
import { getObjectDefinition } from '../objects/definitionManager';
import { resolveAnimationId } from '../../animations/animationResolver';
import { fitPostureTransition, mirrorSims4ClipX, unwrapSlotTransition } from '../../animations/postureTransition';
import { cameraState } from '../../cameraState';
import { SIMS4_HOUSEHOLD, SIMS4_TOILET_TRANSITIONS } from '../../../sims4-comparison/sims4HouseholdAnimations';
import { isToiletObject, type createInteractionPlayback, type InteractionStatus } from '../interactions/registry';
import { preferredTableSeat, tableTurnDelta, type TableSeat } from '../autonomy/life';
import { LOUNGE_SUPPORT_Y, LOUNGE_YAW_OFFSET, SOFA_CUSHION_TOP, loungeCushionWeight, loungeWeight } from './furnitureContacts';
import { applySeatOffset, SIMS_SEAT_IDLE, slotApproachDistance, uprightSupport } from './seating';
import { canTransitionPosture, findPosturePath, getPostureNode, resolveTargetPosture, type PostureEdge, type PostureId } from './postureGraph';
import type { Motives } from '../autonomy/life';
import type { createSeatedIdlePlayback } from './seatedAnimations';
import { postureMotionCurve } from '../../character/walkCadence';

const CM_PER_METRE = 100;
const CHAIR_ID = 'chair-office';

type Agent = ReturnType<typeof createSimController>;
type SimState = ReturnType<Agent['update']>;
type PostureKind = PostureId;

export function rootTrackPosition(clip: AnimationClip, end = false) {
  const track = clip.tracks.find(item => item.name === 'b__ROOT_bind__.position');
  if (!track) throw new Error(`Piste de posture auRig introuvable : ${clip.name}`);
  return new Vector3().fromArray(track.values, end ? track.values.length - 3 : 0);
}

export function loungeStandingYawOffsets(idle: AnimationClip, entry: AnimationClip, exit: AnimationClip) {
  const rootYaw = (clip: AnimationClip, end = false) => {
    const track = clip.tracks.find(item => item.name === 'b__ROOT_bind__.quaternion');
    if (!track) throw new Error(`Rotation de posture auRig introuvable : ${clip.name}`);
    const rotation = new Quaternion().fromArray(track.values, end ? track.values.length - 4 : 0);
    const forward = new Vector3(0, 0, 1).applyQuaternion(rotation);
    return Math.atan2(forward.x, forward.z);
  };
  // The slot frame anchors the pose while the root track supplies the visible turn.
  const slotToIdle = LOUNGE_YAW_OFFSET - rootYaw(idle);
  return { entry: slotToIdle + rootYaw(entry), exit: slotToIdle + rootYaw(exit, true) };
}

export function createPostureClips(
  interactions: ReturnType<typeof createInteractionPlayback>,
  chairAssets: readonly { animations: AnimationClip[] }[],
  mirrorRig: Object3D,
) {
  const [sitClip, seatedClip, riseClip] = chairAssets.map(asset => asset.animations[0]);
  const chair = getObjectDefinition(CHAIR_ID)?.slots.find(slot => slot.slotId === 'sit');
  const toilet = getObjectDefinition('toilet')?.slots.find(slot => slot.slotId === 'use');
  const sofa = getObjectDefinition('sofa-garden-east')?.slots.find(slot => slot.slotId === 'lounge');
  if (!sitClip || !seatedClip || !riseClip || !chair?.entryAnimation || !chair.exitAnimation || !sofa?.entryAnimation || !sofa.exitAnimation) {
    throw new Error('Données d’assise auRig incomplètes');
  }
  const entryId = resolveAnimationId(chair.entryAnimation);
  const exitId = resolveAnimationId(chair.exitAnimation);
  if (resolveAnimationId(toilet?.entryAnimation ?? '') !== entryId || resolveAnimationId(toilet?.exitAnimation ?? '') !== exitId
    || resolveAnimationId(sofa.entryAnimation) !== entryId || resolveAnimationId(sofa.exitAnimation) !== exitId) {
    throw new Error('Transitions d’assise auRig incohérentes');
  }
  const toiletPose = interactions.getClip(SIMS4_HOUSEHOLD.toilet[0]);
  const toiletSitClip = interactions.getClip(SIMS4_TOILET_TRANSITIONS[0]);
  const toiletRiseClip = interactions.getClip(SIMS4_TOILET_TRANSITIONS[1]);
  const loungePose = interactions.getClip(SIMS4_HOUSEHOLD.lounge[0]);
  const loungeSitClip = unwrapSlotTransition(mirrorSims4ClipX(interactions.getClip('a2o_loungeChair_transStand2Relax_x'), mirrorRig), 'entry');
  const loungeRiseClip = unwrapSlotTransition(mirrorSims4ClipX(interactions.getClip('a2o_loungeChair_transRelax2Stand_x'), mirrorRig), 'exit');
  const loungeStart = rootTrackPosition(loungeSitClip);
  const sofaTravel = Math.hypot(loungeStart.x, loungeStart.z) * CM_PER_METRE;
  return {
    sitClip, seatedClip, riseClip,
    toiletPose, toiletSitClip, toiletRiseClip,
    loungePose, loungeSitClip, loungeRiseClip,
    sofaTravel, entryId, exitId,
  };
}

export type SimsPostureClips = ReturnType<typeof createPostureClips>;

/** Avoid 0.16s root-bone crossfades when switching between standing idle/walk and unwrapped lounge entry/exit frames. */
export function transitionPostureAction(
  current: AnimationAction,
  next: AnimationAction,
  blendSeconds: number,
  actions: { loungeSit: AnimationAction; loungeRise: AnimationAction },
  idle: AnimationAction,
  walk: AnimationAction,
) {
  if ((next === actions.loungeSit && (current === idle || current === walk))
    || (current === actions.loungeRise && (next === idle || next === walk))) {
    current.stop();
    next.reset().setEffectiveWeight(1).play();
    return next;
  }
  next.reset().play();
  current.crossFadeTo(next, blendSeconds, false);
  return next;
}

export function bindSimsPostureActions(
  mixer: AnimationMixer,
  rig: Object3D,
  idleClip: AnimationClip,
  clips: SimsPostureClips,
) {
  const root = rig.getObjectByName('b__ROOT_bind__');
  if (!root) throw new Error('Racine auRig b__ROOT_bind__ introuvable');
  const fit = (clip: AnimationClip, start: AnimationClip, end: AnimationClip, preserveHorizontal = false) => {
    const action = mixer.clipAction(fitPostureTransition(clip, root, end, rootTrackPosition(start), preserveHorizontal));
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    return action;
  };
  return {
    sit: fit(clips.sitClip, idleClip, clips.seatedClip),
    seated: mixer.clipAction(clips.seatedClip),
    rise: fit(clips.riseClip, clips.seatedClip, idleClip),
    toiletSit: fit(clips.toiletSitClip, idleClip, clips.toiletPose),
    toiletRise: fit(clips.toiletRiseClip, clips.toiletPose, idleClip),
    loungeSit: fit(clips.loungeSitClip, idleClip, clips.loungePose, true),
    loungeRise: fit(clips.loungeRiseClip, clips.loungePose, idleClip, true),
  };
}

/** The seat reservation supplies the root transform for these authored sectional-sofa poses. */
export function bindSeatedHugAction(mixer: AnimationMixer, clip: AnimationClip, seat: AnimationClip) {
  const localClip = clip.clone();
  localClip.tracks = localClip.tracks.filter(track => !track.name.startsWith('b__ROOT_bind__.'));
  for (const track of seat.tracks.filter(track => track.name.startsWith('b__ROOT_bind__.'))) {
    localClip.tracks.push(track.clone());
  }
  return mixer.clipAction(localClip);
}

export type SimsPostureActions = ReturnType<typeof bindSimsPostureActions>;

export function createPostureDriver(params: {
  actorId: Parameters<typeof preferredTableSeat>[0];
  world: Object3D;
  rig: Object3D;
  agent: Agent;
  clips: SimsPostureClips;
  actions: SimsPostureActions;
  idle: AnimationAction;
  walk: AnimationAction;
  seatedIdle: ReturnType<typeof createSeatedIdlePlayback>;
}) {
  const { actorId, world, rig, agent, clips, actions, idle, walk, seatedIdle } = params;
  const root = rig.getObjectByName('b__ROOT_bind__')!;
  const bathPosition = new Vector3();
  let posture: PostureKind = 'chair';
  let transitionPlan: PostureEdge[] = [];
  let usingTable = false;
  let upright: ReturnType<typeof uprightSupport>;
  let seatedWeight = 0;
  let seatFloorContact = false;

  const configureRoute = (scenario: SimInstruction[], forceToilet = false) => {
    seatedIdle.stop();
    upright = uprightSupport(world, scenario, rig.scale.y);
    const tableStep = undefined as SimInstruction | undefined;
    usingTable = Boolean(tableStep);
    const toiletStep = scenario.find(step => isToiletObject(step.objectId));
    const standingToilet = Boolean(toiletStep && toiletStep.slotId === 'use-standing');
    const useToilet = !standingToilet && (forceToilet || Boolean(toiletStep));
    const useSofa = scenario.some(step => step.objectId === 'sofa-garden-east' && step.slotId === 'lounge');
    const useBed = scenario.some(step => step.objectId === 'bed-west' || step.objectId === 'bed-east' || step.objectId === 'bed-double');
    const useShower = scenario.some(step => step.objectId === 'shower' || step.objectId === 'eglantine-shower');
    const useBath = scenario.some(step => step.objectId === 'bathtub-garden');
    const nextPosture = resolveTargetPosture({
      hasUpright: Boolean(upright),
      hasTableStep: Boolean(tableStep),
      useToilet,
      useSofa,
      useChair: scenario.some(step => step.objectId === CHAIR_ID),
      useBed,
      useShower,
      useBath,
    });
    transitionPlan = canTransitionPosture(posture, nextPosture) ? [] : findPosturePath(posture, nextPosture);
    posture = nextPosture;
    const node = getPostureNode(posture);
    const travel = upright?.travel ?? (posture === 'table' && tableStep?.objectId
      ? slotApproachDistance(tableStep.objectId, tableStep.slotId ?? 'south', agent.state)
      : posture === 'chair' ? slotApproachDistance(CHAIR_ID, 'sit')
        : posture === 'toilet' ? slotApproachDistance(toiletStep?.objectId ?? 'toilet', 'use')
          : posture === 'sofa' ? clips.sofaTravel : undefined);
    const entryClip = node.clipSet === 'toilet' ? clips.toiletSitClip : node.clipSet === 'sofa' ? clips.loungeSitClip : clips.sitClip;
    const exitClip = node.clipSet === 'toilet' ? clips.toiletRiseClip : node.clipSet === 'sofa' ? clips.loungeRiseClip : clips.riseClip;
    if (travel !== undefined) {
      const loungeYaw = node.usesLoungeYaw
        ? loungeStandingYawOffsets(idle.getClip(), actions.loungeSit.getClip(), actions.loungeRise.getClip())
        : undefined;
      agent.setPostureDistance(clips.entryId, -travel, node.instantCurve ? () => 1 : postureMotionCurve(entryClip), loungeYaw?.entry);
      agent.setPostureDistance(clips.exitId, travel, node.instantCurve ? () => 0 : postureMotionCurve(exitClip), loungeYaw?.exit);
    }
    agent.configure({ scenario: scenario.map(step => ({ ...step })), loop: false, onComplete: undefined });
  };

  const resolveAction = (
    animation: string,
    moving: boolean,
    scenePose: { animation?: string; time: number | null; pose?: boolean; seated?: boolean; waitingAtSeat?: boolean } | undefined,
    interactionFrame: { action: AnimationAction; status: InteractionStatus; final: boolean } | undefined,
    sharedActions: ReadonlyMap<string, AnimationAction>,
    seatedHugClip?: string,
    motives?: Motives,
  ) => {
    const held = scenePose?.time === null;
    const entry = animation === clips.entryId;
    const exit = animation === clips.exitId;
    const rest = !scenePose && posture !== 'toilet' && animation === SIMS_SEAT_IDLE && agent.getStatus() === 'INTERACTING';
    if (seatedHugClip && !entry && !exit) {
      seatedIdle.suspend();
      return { action: sharedActions.get(seatedHugClip)!, entry, exit, held };
    }
    const ambientAction = seatedIdle.sample(rest ? agent.interactionSecondsRemaining : scenePose?.waitingAtSeat ? Infinity : undefined, motives);
    const node = getPostureNode(posture);
    const action = entry
      ? (node.clipSet === 'toilet' ? actions.toiletSit : node.clipSet === 'sofa' ? actions.loungeSit : actions.sit)
      : exit
        ? (node.clipSet === 'toilet' ? actions.toiletRise : node.clipSet === 'sofa' ? actions.loungeRise : actions.rise)
        : held || scenePose?.pose
          ? (ambientAction ?? (scenePose.seated ? actions.seated : idle))
          : interactionFrame?.action
            ?? sharedActions.get(scenePose?.animation ?? animation)
            ?? ambientAction ?? (animation === SIMS_SEAT_IDLE ? actions.seated : moving ? walk : idle);
    return { action, entry, exit, held };
  };

  const applyTransform = (params: {
    body: Object3D;
    state: SimState;
    action: AnimationAction;
    entry: boolean;
    exit: boolean;
    interactionActive: boolean;
    followsRoot?: boolean;
    inScene: boolean;
    sceneSeated?: boolean;
    seat?: TableSeat;
  }) => {
    const { body, state, action, entry, exit, interactionActive, inScene, sceneSeated, seat, followsRoot } = params;
    const node = getPostureNode(posture);
    const sofaActive = posture === 'sofa' && (entry || exit || interactionActive);
    const sofaWeight = posture === 'sofa' ? loungeCushionWeight(action, entry, exit, interactionActive) : 0;
    const tableTurn = usingTable ? loungeWeight(action, entry, exit, interactionActive || inScene)
      * tableTurnDelta(state.rotY, seat ?? preferredTableSeat(actorId)) : 0;
    const sitting = state.animation === SIMS_SEAT_IDLE && agent.getStatus() === 'INTERACTING';
    seatFloorContact = node.seatFloorContact && (entry || exit || sitting || Boolean(sceneSeated));
    seatedWeight = upright ? loungeWeight(action, entry, exit, sitting || interactionActive || Boolean(sceneSeated)) : 0;
    const uplift = (upright?.rise ?? 0) * seatedWeight;
    body.position.set(state.x, state.y + uplift + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * rig.scale.y), state.z);
    const yaw = state.rotY + (sofaActive ? LOUNGE_YAW_OFFSET : 0) + tableTurn;
    body.rotation.set(0, yaw, 0);
    applySeatOffset(rig, state.seatOffset, yaw);
    body.visible = true;
    const clipObj = action.getClip();
    const clip = clipObj.name;
    // The bath root moves from the standing navigation point into the tub.
    const bathing = SIMS4_HOUSEHOLD.bath.some(name => name === clip);
    if (bathing && interactionActive) {
      // The fitted horizontal path is measured against the tub at 100 cm/m.
      // Compensate in the actor frame so changing height cannot move that path.
      rig.position.addScaledVector(bathPosition.copy(root.position).setY(0), CM_PER_METRE - rig.scale.x);
    }
    if (bathing || followsRoot) root.getWorldPosition(bathPosition);
    cameraState.positions[actorId] = {
      x: bathing || followsRoot ? bathPosition.x : state.x + (state.seatOffset?.x ?? 0),
      y: state.y,
      z: bathing || followsRoot ? bathPosition.z : state.z + (state.seatOffset?.z ?? 0),
      yaw,
      anim: clip,
      animTime: action.time,
      animDuration: clipObj.duration,
    };
    return { sitting, seatedWeight };
  };

  return {
    configureRoute,
    resolveAction,
    applyTransform,
    get posture() { return posture; },
    get transitionPlan() { return transitionPlan; },
    get needsStandExit() { return transitionPlan.some(edge => edge.phase === 'exit'); },
    get upright() { return upright; },
    get seatedWeight() { return seatedWeight; },
    get seatFloorContact() { return seatFloorContact; },
    get isUsingToilet() { return posture === 'toilet'; },
    get isUsingSofa() { return posture === 'sofa'; },
  };
}
