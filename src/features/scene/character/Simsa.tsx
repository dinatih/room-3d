import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, Box3, LoopOnce, Vector3, type AnimationAction, type Group } from 'three';
import { getSims4CacheAurigUrl, SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { createAgentController, resetAgentDeployment } from '../ai/agentController';
import type { AgentInstruction } from '../ai/aiTypes';
import { measureHumanProfile } from '../ai/navigation/profiles';
import { removeAgentProfile, setAgentProfile } from '../ai/navigation/obstacles';
import { useNavigationEnabled } from '../ai/navigation/NavigationContext';
import { getZoneDestination } from '../ai/navigation/destinations';
import { cameraState } from '../cameraState';
import { useGLTFClone } from '../useGLTFClone';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { measureWalkCycleSpeed, walkTimeScale } from './walkCadence';
import { getSmartObject } from '../ai/smartObjectRegistry';
import { resolveAnimationId } from '../animations/animationResolver';
import { fitPostureTransition } from '../animations/postureTransition';

const ID = 'simsa';
const IDLE = 'idle_standing';
const WALK = 'walk_female';
const CENTIMETRES_PER_METRE = 100;
const PAUSE_SECONDS = 2;
const BLEND_SECONDS = 0.15;
const MAX_FRAME_DELTA = 0.1;
const CHAIR = 'chair-office';
const SEATED = 'a2o_seated_posture_female_x';
const CHAIR_CLIPS = ['a2o_chairDining_getIn_seated_x', SEATED, 'a2o_chairDining_getOut_seated_x'];
const RONDE: readonly AgentInstruction[] = [
  { type: 'MOVE_TO', targetZoneId: 'living' },
  { type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS },
  { type: 'USE_OBJECT', smartObjectId: CHAIR, slotId: 'sit', animation: SEATED, duration: 5, skipWhenUnavailable: true },
  { type: 'MOVE_TO', targetZoneId: 'garden' },
  { type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS },
];

export type SimsaStatus = 'loading' | 'walking' | 'waiting' | 'blocked' | 'sitting-down' | 'seated' | 'standing-up';

export function Simsa({ onStatus }: { onStatus: (status: SimsaStatus) => void }) {
  const { scene } = useGLTFClone(SIMS4_REAL_SIM_GLB_PATH);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const chairAssets = useGLTF(CHAIR_CLIPS.map(getSims4CacheAurigUrl));
  const group = useRef<Group>(null);
  const invalidate = useThree(state => state.invalidate);
  const navigationEnabled = useNavigationEnabled();
  const tick = useRef<((delta: number) => void) | null>(null);

  useLayoutEffect(() => {
    const body = group.current!;
    if (!navigationEnabled) return;
    const walkClip = animations.find(clip => clip.name === WALK);
    const idleClip = animations.find(clip => clip.name === IDLE);
    if (!walkClip || !idleClip) throw new Error('Clips de locomotion auRig de Simsa introuvables');

    scene.scale.setScalar(CENTIMETRES_PER_METRE);
    const height = new Box3().setFromObject(scene).getSize(new Vector3()).y;
    const cycleSpeed = measureWalkCycleSpeed(walkClip, scene);
    setAgentProfile(ID, measureHumanProfile(scene, height));
    const mixer = new AnimationMixer(scene);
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
      const { x, z } = agent.state;
      const state = agent.update(delta);
      if (!agent.hasResolvedSpawn) {
        if (agent.getStatus() === 'BLOCKED' && lastStatus !== 'blocked') onStatus(lastStatus = 'blocked');
        return;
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
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
    };
  }, [scene, animations, chairAssets, invalidate, navigationEnabled, onStatus]);

  useFrame((_, delta) => {
    tick.current?.(Math.min(delta, MAX_FRAME_DELTA));
    if (tick.current) invalidate();
  }, -1);

  return <group ref={group} name="Simsa" visible={false} dispose={null}><primitive object={scene} /></group>;
}
