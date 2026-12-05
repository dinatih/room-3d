import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, Box3, Vector3, type AnimationAction, type Group } from 'three';
import { SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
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

const ID = 'simsa';
const IDLE = 'idle_standing';
const WALK = 'walk_female';
const CENTIMETRES_PER_METRE = 100;
const PAUSE_SECONDS = 2;
const BLEND_SECONDS = 0.15;
const MAX_FRAME_DELTA = 0.1;
const RONDE: AgentInstruction[] = [
  { type: 'MOVE_TO', targetZoneId: 'living' },
  { type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS },
  { type: 'MOVE_TO', targetZoneId: 'garden' },
  { type: 'WAIT', animation: IDLE, duration: PAUSE_SECONDS },
];

export type SimsaStatus = 'loading' | 'walking' | 'waiting' | 'blocked';

export function Simsa({ onStatus }: { onStatus: (status: SimsaStatus) => void }) {
  const { scene } = useGLTFClone(SIMS4_REAL_SIM_GLB_PATH);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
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
    let active: AnimationAction = idle;
    let lastStatus: SimsaStatus = 'loading';
    const spawn = getZoneDestination('living');
    const agent = createAgentController(ID, RONDE, true, () => ({ ...spawn, y: 0, rotY: 0 }),
      undefined, 0, false, undefined, true, { animation: WALK, speed: cycleSpeed });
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
      const action = distance > 0 ? walk : idle;
      if (action !== active) {
        action.reset().play();
        active.crossFadeTo(action, BLEND_SECONDS, false);
        active = action;
      }
      walk.setEffectiveTimeScale(walkTimeScale(distance, delta, cycleSpeed));
      mixer.update(delta);
      body.position.set(state.x, state.y, state.z);
      body.rotation.y = state.rotY;
      body.visible = true;
      cameraState.positions[ID] = { x: state.x, y: state.y, z: state.z, yaw: state.rotY, anim: action.getClip().name };
      const status = agent.getStatus() === 'BLOCKED' ? 'blocked' : distance > 0 ? 'walking' : 'waiting';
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
  }, [scene, animations, invalidate, navigationEnabled, onStatus]);

  useFrame((_, delta) => {
    tick.current?.(Math.min(delta, MAX_FRAME_DELTA));
    if (tick.current) invalidate();
  }, -1);

  return <group ref={group} name="Simsa" visible={false} dispose={null}><primitive object={scene} /></group>;
}
