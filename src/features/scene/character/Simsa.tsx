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
import { isAgentDestinationFree } from '../ai/agent/agentAvoidance';
import { segmentFree } from '../ai/navigation/geometry';
import { bindHugContacts, hugPartnerTransform, SIMS4_HUG_MANIFEST, type Sims4Hug } from '../../sims4-comparison/sims4Hug';

const ID = 'simsa';
const PARTNER_ID = 'simsa-partner';
const IDLE = 'idle_standing';
const WALK = 'walk_female';
const CENTIMETRES_PER_METRE = 100;
const PAUSE_SECONDS = 2;
const BLEND_SECONDS = 0.15;
const MAX_FRAME_DELTA = 0.1;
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

export type SimsaStatus = 'loading' | 'walking' | 'waiting' | 'blocked' | 'sitting-down' | 'seated' | 'standing-up' | 'hugging';

export function Simsa({ onStatus, hugRequest }: { onStatus: (status: SimsaStatus) => void; hugRequest: number }) {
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
    const idleClip = animations.find(clip => clip.name === IDLE);
    if (!walkClip || !idleClip) throw new Error('Clips de locomotion auRig de Simsa introuvables');

    scene.scale.setScalar(CENTIMETRES_PER_METRE);
    const height = new Box3().setFromObject(scene).getSize(new Vector3()).y;
    const cycleSpeed = measureWalkCycleSpeed(walkClip, scene);
    setAgentProfile(ID, measureHumanProfile(scene, height));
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
    let servedRequest = pendingRequest.current;
    const walk = mixer.clipAction(walkClip);
    const idle = mixer.clipAction(idleClip).play();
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
    onStatus(lastStatus);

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
        partnerBody.visible = false;
        removeAgentProfile(PARTNER_ID);
        delete cameraState.positions[PARTNER_ID];
        hug.stop();
        active = idle.reset().play();
      }
      const { x, z } = agent.state;
      const state = agent.update(delta);
      if (!agent.hasResolvedSpawn) {
        if (agent.getStatus() === 'BLOCKED' && lastStatus !== 'blocked') onStatus(lastStatus = 'blocked');
        return;
      }

      if (state.animation === GARDEN_IDLE && pendingRequest.current !== servedRequest) {
        try {
          const profile = getAgentProfile(ID);
          const graph = getNavigationGraph(profile);
          const heading = [state.rotY, state.rotY + Math.PI / 2, state.rotY - Math.PI / 2, state.rotY + Math.PI]
            .map(yaw => {
              const offset = partnerTransform.offset.clone().applyAxisAngle(up, yaw);
              return { yaw, x: x + offset.x, y: state.y + offset.y, z: z + offset.z };
            })
            .find(point => segmentFree({ x, z }, point, graph.obstacles) && isAgentDestinationFree(ID, point));
          if (heading) {
            servedRequest = pendingRequest.current;
            hugTime = 0;
            agent.setRotation(heading.yaw);
            body.rotation.y = heading.yaw;
            partnerBody.position.set(heading.x, heading.y, heading.z);
            partnerBody.quaternion.setFromAxisAngle(up, heading.yaw).multiply(partnerTransform.rotation);
            partnerBody.visible = true;
            setAgentProfile(PARTNER_ID, profile);
            cameraState.positions[PARTNER_ID] = { x: heading.x, y: heading.y, z: heading.z, yaw: heading.yaw + partnerTransform.yaw, anim: partnerHugClip.name };
            cameraState.positions[ID] = { x, y: state.y, z, yaw: heading.yaw, anim: hugClip.name };
            mixer.stopAllAction();
            hug.reset().play();
            partnerHug.reset().play();
            mixer.update(0);
            partnerMixer.update(0);
            applyContacts(0);
            onStatus(lastStatus = 'hugging');
            return;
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
      const status = agent.getStatus() === 'BLOCKED' ? 'blocked' : action === sit ? 'sitting-down'
        : action === seated ? 'seated' : action === rise ? 'standing-up' : distance > 0 ? 'walking' : 'waiting';
      if (status !== lastStatus) onStatus(lastStatus = status);
    };
    invalidate();

    return () => {
      tick.current = null;
      body.visible = false;
      disconnect();
      resetAgentDeployment(ID);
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
