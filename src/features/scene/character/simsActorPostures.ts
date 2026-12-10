import { LoopOnce, Vector3, type AnimationAction, type AnimationClip, type AnimationMixer, type Object3D } from 'three';
import type { AgentInstruction } from '../ai/aiTypes';
import type { createAgentController } from '../ai/agentController';
import { getSmartObject } from '../ai/smartObjectRegistry';
import { resolveAnimationId } from '../animations/animationResolver';
import { fitPostureTransition, measureSims4ClipRootTravel, mirrorSims4ClipX } from '../animations/postureTransition';
import { cameraState } from '../cameraState';
import { isSimsTable } from '../simsDining';
import { SIMS4_HOUSEHOLD, SIMS4_TOILET_TRANSITIONS } from '../../sims4-comparison/sims4HouseholdAnimations';
import type { createInteractionPlayback, InteractionStatus } from './simsInteractions';
import { preferredTableSeat, tableTurnDelta, type TableSeat } from './simsaLife';
import { LOUNGE_SUPPORT_Y, LOUNGE_YAW_OFFSET, SOFA_CUSHION_TOP, loungeWeight } from './simsFurnitureContacts';
import { applySeatOffset, SIMS_SEAT_IDLE, slotApproachDistance, uprightSupport } from './simsSeating';
import { postureMotionCurve } from './walkCadence';

const CM_PER_METRE = 100;
const CHAIR_ID = 'chair-office';

type Agent = ReturnType<typeof createAgentController>;
type AgentState = ReturnType<Agent['update']>;
type PostureKind = 'table' | 'chair' | 'toilet' | 'sofa' | 'upright';

function rootTrackPosition(clip: AnimationClip) {
  const track = clip.tracks.find(item => item.name === 'b__ROOT_bind__.position');
  if (!track) throw new Error(`Piste de posture auRig introuvable : ${clip.name}`);
  return new Vector3().fromArray(track.values);
}

export function createSimsPostureClips(
  interactions: ReturnType<typeof createInteractionPlayback>,
  chairAssets: readonly { animations: AnimationClip[] }[],
  mirrorRig: Object3D,
) {
  const [sitClip, seatedClip, riseClip] = chairAssets.map(asset => asset.animations[0]);
  const chair = getSmartObject(CHAIR_ID)?.slots.find(slot => slot.slotId === 'sit');
  const toilet = getSmartObject('toilet')?.slots.find(slot => slot.slotId === 'use');
  const sofa = getSmartObject('sofa-garden-east')?.slots.find(slot => slot.slotId === 'lounge');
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
  const loungeSitClip = mirrorSims4ClipX(interactions.getClip('a2o_loungeChair_transStand2Relax_x'), mirrorRig);
  const loungeRiseClip = mirrorSims4ClipX(interactions.getClip('a2o_loungeChair_transRelax2Stand_x'), mirrorRig);
  const sofaTravel = measureSims4ClipRootTravel(loungeSitClip) * CM_PER_METRE;
  return {
    sitClip, seatedClip, riseClip,
    toiletPose, toiletSitClip, toiletRiseClip,
    loungePose, loungeSitClip, loungeRiseClip,
    sofaTravel, entryId, exitId,
  };
}

export type SimsPostureClips = ReturnType<typeof createSimsPostureClips>;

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

export type SimsPostureActions = ReturnType<typeof bindSimsPostureActions>;

export function createSimsPostureDriver(params: {
  actorId: Parameters<typeof preferredTableSeat>[0];
  world: Object3D;
  rig: Object3D;
  agent: Agent;
  scale: number;
  clips: SimsPostureClips;
  actions: SimsPostureActions;
  idle: AnimationAction;
  walk: AnimationAction;
}) {
  const { actorId, world, rig, agent, scale, clips, actions, idle, walk } = params;
  let posture: PostureKind = 'chair';
  let usingTable = false;
  let upright: ReturnType<typeof uprightSupport>;
  let seatedWeight = 0;

  const configureRoute = (scenario: AgentInstruction[], forceToilet = false) => {
    upright = uprightSupport(world, scenario, scale);
    const tableStep = scenario.find(step => isSimsTable(step.smartObjectId));
    usingTable = Boolean(tableStep);
    const useToilet = forceToilet || scenario.some(step => step.smartObjectId === 'toilet');
    const useSofa = scenario.some(step => step.smartObjectId === 'sofa-garden-east' && step.slotId === 'lounge');
    posture = upright ? 'upright' : tableStep ? 'table' : useToilet ? 'toilet' : useSofa ? 'sofa'
      : scenario.some(step => step.smartObjectId === CHAIR_ID) ? 'chair' : 'upright';
    const travel = upright?.travel ?? (posture === 'table' && tableStep?.smartObjectId
      ? slotApproachDistance(tableStep.smartObjectId, tableStep.slotId ?? 'south', agent.state)
      : posture === 'chair' ? slotApproachDistance(CHAIR_ID, 'sit')
        : posture === 'toilet' ? slotApproachDistance('toilet', 'use')
          : posture === 'sofa' ? clips.sofaTravel : undefined);
    const entryClip = posture === 'toilet' ? clips.toiletSitClip : posture === 'sofa' ? clips.loungeSitClip : clips.sitClip;
    const exitClip = posture === 'toilet' ? clips.toiletRiseClip : posture === 'sofa' ? clips.loungeRiseClip : clips.riseClip;
    if (travel !== undefined) {
      agent.setPostureDistance(clips.entryId, -travel, postureMotionCurve(entryClip));
      agent.setPostureDistance(clips.exitId, travel, postureMotionCurve(exitClip));
    }
    agent.configure({ scenario: scenario.map(step => ({ ...step })), loop: false, onComplete: undefined });
  };

  const resolveAction = (
    animation: string,
    moving: boolean,
    scenePose: { animation?: string; time: number | null; pose?: boolean; seated?: boolean } | undefined,
    interactionFrame: { action: AnimationAction; status: InteractionStatus; final: boolean } | undefined,
    sharedActions: ReadonlyMap<string, AnimationAction>,
  ) => {
    const held = scenePose?.time === null;
    const entry = animation === clips.entryId;
    const exit = animation === clips.exitId;
    const action = entry
      ? (posture === 'toilet' ? actions.toiletSit : posture === 'sofa' ? actions.loungeSit : actions.sit)
      : exit
        ? (posture === 'toilet' ? actions.toiletRise : posture === 'sofa' ? actions.loungeRise : actions.rise)
        : held || scenePose?.pose
          ? (scenePose.seated ? actions.seated : idle)
          : interactionFrame?.action
            ?? sharedActions.get(scenePose?.animation ?? animation)
            ?? (animation === SIMS_SEAT_IDLE ? actions.seated : moving ? walk : idle);
    return { action, entry, exit, held };
  };

  const applyTransform = (params: {
    body: Object3D;
    state: AgentState;
    action: AnimationAction;
    entry: boolean;
    exit: boolean;
    interactionActive: boolean;
    inScene: boolean;
    sceneSeated?: boolean;
    seat?: TableSeat;
  }) => {
    const { body, state, action, entry, exit, interactionActive, inScene, sceneSeated, seat } = params;
    const sofaWeight = posture === 'sofa' ? loungeWeight(action, entry, exit, interactionActive) : 0;
    const tableTurn = usingTable ? loungeWeight(action, entry, exit, interactionActive || inScene)
      * tableTurnDelta(state.rotY, seat ?? preferredTableSeat(actorId)) : 0;
    const sitting = state.animation === SIMS_SEAT_IDLE && agent.getStatus() === 'INTERACTING';
    seatedWeight = upright ? loungeWeight(action, entry, exit, sitting || interactionActive || Boolean(sceneSeated)) : 0;
    const uplift = (upright?.rise ?? 0) * seatedWeight;
    body.position.set(state.x, state.y + uplift + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * scale), state.z);
    const yaw = state.rotY + sofaWeight * LOUNGE_YAW_OFFSET + tableTurn;
    body.rotation.set(0, yaw, 0);
    applySeatOffset(rig, state.seatOffset, yaw);
    body.visible = true;
    cameraState.positions[actorId] = {
      x: state.x + (state.seatOffset?.x ?? 0),
      y: state.y,
      z: state.z + (state.seatOffset?.z ?? 0),
      yaw,
      anim: action.getClip().name,
    };
    return { sitting, seatedWeight };
  };

  return {
    configureRoute,
    resolveAction,
    applyTransform,
    get posture() { return posture; },
    get upright() { return upright; },
    get seatedWeight() { return seatedWeight; },
    get isUsingToilet() { return posture === 'toilet'; },
    get isUsingSofa() { return posture === 'sofa'; },
  };
}
