import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, Box3, FileLoader, LoopOnce, Vector3, type AnimationAction, type Group } from 'three';
import { getSims4CacheAurigUrl, SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { createAgentController, resetAgentDeployment } from '../ai/agentController';
import type { AgentInstruction } from '../ai/aiTypes';
import { measureHumanProfile } from '../ai/navigation/profiles';
import { getAgentProfile, removeAgentProfile, setAgentProfile } from '../ai/navigation/obstacles';
import { useNavigationEnabled } from '../ai/navigation/NavigationContext';
import { getZoneDestination } from '../ai/navigation/destinations';
import { cameraState } from '../cameraState';
import { useGLTFClone } from '../useGLTFClone';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { measureWalkCycleSpeed, walkTimeScale } from './walkCadence';
import { getSmartObject } from '../ai/smartObjectRegistry';
import { resolveAnimationId } from '../animations/animationResolver';
import { fitPostureTransition } from '../animations/postureTransition';
import { getNavigationGraph } from '../ai/navigation/service';
import { NavigationPending } from '../ai/navigation/navigationScope';
import { computeRotYStep, isAgentDestinationFree } from '../ai/agent/agentAvoidance';
import { segmentFree } from '../ai/navigation/geometry';
import { bindHugContacts, hugPartnerTransform, SIMS4_HUG_MANIFEST, type Sims4Hug } from '../../sims4-comparison/sims4Hug';

const ID = 'simsa';
const PARTNER_ID = 'simsa-partner';
const IDLE = 'idle_standing';
const WALK = 'walk_female';
const PARTNER_WALK = 'walk_default';
const CENTIMETRES_PER_METRE = 100;
const PAUSE_SECONDS = 2;
const BLEND_SECONDS = 0.15;
const MAX_FRAME_DELTA = 0.1;
const RENDEZVOUS_TURN_SPEED = 5;
const RENDEZVOUS_FACING_TOLERANCE = Math.PI / 90;
const PARTNER_HOME_ZONE = 'bathroom';
const CHAIR = 'chair-office';
const SEATED = 'a2o_seated_posture_female_x';
const CHAIR_CLIPS = ['a2o_chairDining_getIn_seated_x', SEATED, 'a2o_chairDining_getOut_seated_x'];
const GARDEN_IDLE = 'simsa-garden-idle';
const RONDE: readonly AgentInstruction[] = [
  { type: 'MOVE_TO', targetZoneId: 'living' },
  { type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS },
  { type: 'USE_OBJECT', smartObjectId: CHAIR, slotId: 'sit', animation: SEATED, duration: 5, skipWhenUnavailable: true },
  { type: 'MOVE_TO', targetZoneId: 'garden' },
  { type: 'WAIT', animation: GARDEN_IDLE, duration: PAUSE_SECONDS },
];

export type SimsaStatus = 'loading' | 'walking' | 'waiting' | 'blocked' | 'sitting-down' | 'seated' | 'standing-up'
  | 'meeting' | 'meeting-blocked' | 'hugging';

export function Simsa({ onStatus, hugRequest }: { onStatus: (status: SimsaStatus) => void; hugRequest: number | null }) {
  const { scene } = useGLTFClone(SIMS4_REAL_SIM_GLB_PATH);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const { scene: mannequin } = useGLTFClone(SIMS4_GLB_PATH);
  const chairAssets = useGLTF(CHAIR_CLIPS.map(getSims4CacheAurigUrl));
  const hugJson = useLoader(FileLoader, SIMS4_HUG_MANIFEST);
  const hugData = useMemo(() => JSON.parse(hugJson as string) as Sims4Hug, [hugJson]);
  const hugAssets = useGLTF([hugData.x.clip, hugData.y.clip].map(getSims4CacheAurigUrl));
  const group = useRef<Group>(null);
  const partner = useRef<Group>(null);
  const pendingRequest = useRef(hugRequest);
  pendingRequest.current = hugRequest;
  const invalidate = useThree(state => state.invalidate);
  const navigationEnabled = useNavigationEnabled();
  const tick = useRef<((delta: number) => void) | null>(null);

  useLayoutEffect(() => {
    const body = group.current!;
    const partnerBody = partner.current!;
    if (!navigationEnabled) return;
    const walkClip = animations.find(clip => clip.name === WALK);
    const partnerWalkClip = animations.find(clip => clip.name === PARTNER_WALK);
    const idleClip = animations.find(clip => clip.name === IDLE);
    if (!walkClip || !partnerWalkClip || !idleClip) throw new Error('Clips de locomotion auRig introuvables');

    scene.scale.setScalar(CENTIMETRES_PER_METRE);
    const height = new Box3().setFromObject(scene).getSize(new Vector3()).y;
    const cycleSpeed = measureWalkCycleSpeed(walkClip, scene);
    setAgentProfile(ID, measureHumanProfile(scene, height));
    const mannequinBody = mannequin.getObjectByName('Sims4_ReferenceMannequin');
    if (!mannequinBody) throw new Error('Maillage du mannequin auRig introuvable');
    mannequin.updateWorldMatrix(true, true);
    const partnerHeight = new Box3().setFromObject(mannequinBody).getSize(new Vector3()).y;
    setAgentProfile(PARTNER_ID, measureHumanProfile(mannequin, partnerHeight));
    const mixer = new AnimationMixer(scene);
    const partnerMixer = new AnimationMixer(mannequin);
    const [hugClip, partnerHugClip] = hugAssets.map(asset => asset.animations[0]);
    if (!hugClip || !partnerHugClip) throw new Error('Pistes du duo de Simsa introuvables');
    const hug = mixer.clipAction(hugClip).setLoop(LoopOnce, 1);
    const partnerHug = partnerMixer.clipAction(partnerHugClip).setLoop(LoopOnce, 1);
    hug.clampWhenFinished = partnerHug.clampWhenFinished = true;
    const hugDuration = Math.max(hugClip.duration, partnerHugClip.duration);
    const applyContacts = bindHugContacts(hugData, { x: scene, y: mannequin });
    const partnerTransform = hugPartnerTransform(hugData);
    const up = new Vector3(0, 1, 0);
    const marker = mannequin.getObjectByName('Sims4_Plumbob');
    if (marker) marker.visible = false;
    let hugTime: number | null = null;
    let meeting: { yaw: number; x: number; y: number; z: number } | null = null;
    let servedRequest = pendingRequest.current;
    const walk = mixer.clipAction(walkClip);
    const idle = mixer.clipAction(idleClip).play();
    const partnerWalk = partnerMixer.clipAction(partnerWalkClip);
    const partnerIdle = partnerMixer.clipAction(idleClip).play();
    const partnerSpeed = measureWalkCycleSpeed(partnerWalkClip, mannequin);
    let partnerActive = partnerIdle;
    const [sitClip, seatedClip, riseClip] = chairAssets.map(asset => asset.animations[0]);
    const chair = getSmartObject(CHAIR)?.slots.find(slot => slot.slotId === 'sit');
    const root = scene.getObjectByName('b__ROOT_bind__');
    const standingTrack = idleClip.tracks.find(track => track.name === 'b__ROOT_bind__.position');
    const seatedTrack = seatedClip?.tracks.find(track => track.name === 'b__ROOT_bind__.position');
    if (!sitClip || !riseClip || !root || !standingTrack || !seatedTrack || !chair?.entryAnimation || !chair.exitAnimation || !chair.offset || !chair.approachOffset) {
      throw new Error('Données de l’assise auRig de Simsa incomplètes');
    }
    const fit = (clip: typeof walkClip, target: typeof walkClip, start: typeof standingTrack) => {
      const action = mixer.clipAction(fitPostureTransition(clip, root, target, new Vector3().fromArray(start.values)));
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      return action;
    };
    const sit = fit(sitClip, seatedClip, standingTrack);
    const seated = mixer.clipAction(seatedClip);
    const rise = fit(riseClip, idleClip, seatedTrack);
    const entryId = resolveAnimationId(chair.entryAnimation);
    const exitId = resolveAnimationId(chair.exitAnimation);
    const travel = Math.hypot(chair.approachOffset[0] - chair.offset[0], chair.approachOffset[2] - chair.offset[2]);
    let active: AnimationAction = idle;
    let lastStatus: SimsaStatus = 'loading';
    const spawn = getZoneDestination('living');
    const agent = createAgentController(ID, RONDE.map(step => ({ ...step })), true, () => ({ ...spawn, y: 0, rotY: 0 }),
      undefined, 0, false, undefined, true, { animation: WALK, speed: cycleSpeed });
    agent.setPostureDistance(entryId, -travel);
    agent.setPostureDistance(exitId, travel);
    const disconnect = agent.connect();
    const home = getZoneDestination(PARTNER_HOME_ZONE);
    const homeRoute: AgentInstruction[] = [{ type: 'MOVE_TO', targetZoneId: PARTNER_HOME_ZONE }];
    const partnerAgent = createAgentController(PARTNER_ID, homeRoute, false, () => ({
      x: partnerBody.visible ? partnerBody.position.x : home.x,
      y: partnerBody.position.y,
      z: partnerBody.visible ? partnerBody.position.z : home.z,
      rotY: cameraState.positions[PARTNER_ID]?.yaw ?? 0,
    }), undefined, 0, false, undefined, true, { animation: PARTNER_WALK, speed: partnerSpeed });
    const setPartnerRoute = (scenario: AgentInstruction[]) =>
      partnerAgent.configure({ scenario, loop: false, onComplete: undefined, landingAnim: '' });
    setPartnerRoute(homeRoute);
    const disconnectPartner = partnerAgent.connect();
    onStatus(lastStatus);

    const updatePartner = (delta: number) => {
      const { x, z } = partnerAgent.state;
      const state = partnerAgent.update(delta);
      if (!partnerAgent.hasResolvedSpawn) return;
      const travel = state.animation === PARTNER_WALK ? Math.hypot(state.x - x, state.z - z) : 0;
      const action = travel > 0 ? partnerWalk : partnerIdle;
      if (action !== partnerActive) {
        action.reset().play();
        partnerActive.crossFadeTo(action, BLEND_SECONDS, false);
        partnerActive = action;
      }
      partnerWalk.setEffectiveTimeScale(walkTimeScale(travel, delta, partnerSpeed));
      partnerMixer.update(delta);
      partnerBody.position.set(state.x, state.y, state.z);
      partnerBody.rotation.set(0, state.rotY, 0);
      partnerBody.visible = true;
      cameraState.positions[PARTNER_ID] = { x: state.x, y: state.y, z: state.z, yaw: state.rotY, anim: action.getClip().name };
    };

    tick.current = delta => {
      if (!cameraState.isSceneLaunched) return;
      if (hugTime !== null) {
        hugTime = Math.min(hugTime + delta, hugDuration);
        hug.time = Math.min(hugTime, hugClip.duration);
        partnerHug.time = Math.min(hugTime, partnerHugClip.duration);
        mixer.update(0);
        partnerMixer.update(0);
        applyContacts(hugTime);
        if (hugTime < hugDuration) return;
        hugTime = null;
        partnerHug.stop();
        partnerActive = partnerIdle.reset().play();
        setPartnerRoute(homeRoute);
        meeting = null;
        hug.stop();
        active = idle.reset().play();
      }

      updatePartner(delta);
      if (meeting && pendingRequest.current === null) {
        meeting = null;
        setPartnerRoute(homeRoute);
      }
      if (meeting) {
        mixer.update(delta);
        const yaw = meeting.yaw;
        const partnerYaw = yaw + partnerTransform.yaw;
        agent.setRotation(computeRotYStep(agent.state.rotY, yaw, RENDEZVOUS_TURN_SPEED, delta));
        body.rotation.y = agent.state.rotY;
        cameraState.positions[ID].yaw = agent.state.rotY;
        const arrived = partnerAgent.getStatus() === 'FINISHED';
        if (arrived) {
          partnerAgent.setRotation(computeRotYStep(partnerAgent.state.rotY, partnerYaw, RENDEZVOUS_TURN_SPEED, delta));
          partnerBody.rotation.y = partnerAgent.state.rotY;
          cameraState.positions[PARTNER_ID].yaw = partnerAgent.state.rotY;
        }
        const facing = (actual: number, target: number) =>
          Math.cos(actual - target) >= Math.cos(RENDEZVOUS_FACING_TOLERANCE);
        if (arrived && facing(agent.state.rotY, yaw) && facing(partnerAgent.state.rotY, partnerYaw)) {
          servedRequest = pendingRequest.current;
          hugTime = 0;
          agent.setRotation(yaw);
          partnerAgent.setRotation(partnerYaw);
          body.rotation.y = yaw;
          partnerBody.quaternion.setFromAxisAngle(up, yaw).multiply(partnerTransform.rotation);
          cameraState.positions[ID].yaw = yaw;
          cameraState.positions[ID].anim = hugClip.name;
          cameraState.positions[PARTNER_ID].yaw = partnerYaw;
          cameraState.positions[PARTNER_ID].anim = partnerHugClip.name;
          mixer.stopAllAction();
          partnerMixer.stopAllAction();
          hug.reset().play();
          partnerHug.reset().play();
          mixer.update(0);
          partnerMixer.update(0);
          applyContacts(0);
          onStatus(lastStatus = 'hugging');
        } else {
          const status = partnerAgent.getStatus() === 'BLOCKED' ? 'meeting-blocked' : 'meeting';
          if (lastStatus !== status) onStatus(lastStatus = status);
        }
        return;
      }
      const { x, z } = agent.state;
      const state = agent.update(delta);
      if (!agent.hasResolvedSpawn) {
        if (agent.getStatus() === 'BLOCKED' && lastStatus !== 'blocked') onStatus(lastStatus = 'blocked');
        return;
      }

      if (state.animation === GARDEN_IDLE && pendingRequest.current !== null
        && pendingRequest.current !== servedRequest && partnerAgent.getStatus() === 'FINISHED') {
        try {
          const profile = getAgentProfile(PARTNER_ID);
          const graph = getNavigationGraph(profile);
          const heading = [state.rotY, state.rotY + Math.PI / 2, state.rotY - Math.PI / 2, state.rotY + Math.PI]
            .map(yaw => {
              const offset = partnerTransform.offset.clone().applyAxisAngle(up, yaw);
              return { yaw, x: x + offset.x, y: state.y + offset.y, z: z + offset.z };
            })
            .find(point => segmentFree({ x, z }, point, graph.obstacles)
              && isAgentDestinationFree(PARTNER_ID, point) && graph.canReach(partnerAgent.state, point));
          if (heading) {
            meeting = heading;
            setPartnerRoute([{ type: 'MOVE_TO', targetPos: [heading.x, heading.y, heading.z] }]);
          }
        } catch (error) {
          if (!(error instanceof NavigationPending)) throw error;
        }
      }
      const distance = state.animation === WALK ? Math.hypot(state.x - x, state.z - z) : 0;
      const action = state.animation === entryId ? sit : state.animation === exitId ? rise
        : state.animation === SEATED ? seated : distance > 0 ? walk : idle;
      if (action !== active) {
        action.reset().play();
        active.crossFadeTo(action, BLEND_SECONDS, false);
        active = action;
      }
      walk.setEffectiveTimeScale(walkTimeScale(distance, delta, cycleSpeed));
      action.paused = Boolean(state.animationPaused);
      mixer.update(delta);
      if (action === sit || action === rise) {
        const duration = action.getClip().duration;
        agent.reportAnimationPlayback(state.animation, Math.min(1, action.time / duration), action.time >= duration);
      }
      body.position.set(state.x, state.y, state.z);
      body.rotation.y = state.rotY;
      body.visible = true;
      cameraState.positions[ID] = { x: state.x, y: state.y, z: state.z, yaw: state.rotY, anim: action.getClip().name };
      const status = meeting ? 'meeting' : agent.getStatus() === 'BLOCKED' ? 'blocked' : action === sit ? 'sitting-down'
        : action === seated ? 'seated' : action === rise ? 'standing-up' : distance > 0 ? 'walking' : 'waiting';
      if (status !== lastStatus) onStatus(lastStatus = status);
    };
    invalidate();

    return () => {
      tick.current = null;
      body.visible = false;
      disconnect();
      disconnectPartner();
      resetAgentDeployment(ID);
      resetAgentDeployment(PARTNER_ID);
      removeAgentProfile(ID);
      delete cameraState.positions[ID];
      removeAgentProfile(PARTNER_ID);
      delete cameraState.positions[PARTNER_ID];
      partnerBody.visible = false;
      partnerMixer.stopAllAction();
      partnerMixer.uncacheRoot(mannequin);
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
    };
  }, [scene, animations, mannequin, chairAssets, hugAssets, hugData, invalidate, navigationEnabled, onStatus]);

  useFrame((_, delta) => {
    tick.current?.(Math.min(delta, MAX_FRAME_DELTA));
    if (tick.current) invalidate();
  }, -1);

  return <>
    <group ref={group} name="Simsa" visible={false} dispose={null}><primitive object={scene} /></group>
    <group ref={partner} name="Partenaire de Simsa" visible={false} dispose={null}>
      <primitive object={mannequin} scale={CENTIMETRES_PER_METRE} />
    </group>
  </>;
}
