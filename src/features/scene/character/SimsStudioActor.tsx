import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, FileLoader, LoopOnce, Vector3, type Group, type Mesh, type MeshStandardMaterial } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { bindStudioSkinToAurig } from '../../sims4-comparison/bindStudioSkinToAurig';
import { getSims4CacheAurigUrl, SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { CHARACTERS } from '../characterConfig';
import { cameraState } from '../cameraState';
import { useGLTFClone } from '../useGLTFClone';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { createAgentController, resetAgentDeployment } from '../ai/agentController';
import type { AgentInstruction } from '../ai/aiTypes';
import { useNavigationEnabled } from '../ai/navigation/NavigationContext';
import { getZoneDestination } from '../ai/navigation/destinations';
import { removeAgentProfile, setAgentProfile, getAgentProfile } from '../ai/navigation/obstacles';
import { measureHumanProfile } from '../ai/navigation/profiles';
import { getNavigationGraph, NavigationBlockedError } from '../ai/navigation/service';
import { NavigationPending } from '../ai/navigation/navigationScope';
import { measureWalkCycleSpeed, walkTimeScale } from './walkCadence';
import { createHygienePlayback, HYGIENE_CLIPS, hygieneRoute } from './simsaHygiene';
import { SimsaHygieneProps } from './SimsaHygieneProps';
import type { MealProps } from './SimsaMealProps';
import { createDomesticPlayer, domesticRoute, DOMESTIC_MANIFEST, DOMESTIC_WAIT, type DomesticManifest, type DomesticPlan } from './simsaDomestic';
import { SIM_PROFILES, type ExtraSim } from './simsProfiles';
import { simsDayPhase } from './simsDayPhase';

import { getSmartObject } from '../ai/smartObjectRegistry';
import { resolveAnimationId } from '../animations/animationResolver';
import { fitPostureTransition } from '../animations/postureTransition';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
import { LOUNGE_SUPPORT_Y, LOUNGE_YAW_OFFSET, SOFA_CUSHION_TOP, loungeWeight, type FurnitureContacts } from './simsFurnitureContacts';

import { bindObjectContacts } from './simsaObjectContacts';

const WALK = 'walk_default';
const IDLE = 'idle_standing';
const PAUSE = 3;

export function SimsStudioActor({ actor, furnitureContacts }: { actor: ExtraSim; furnitureContacts: FurnitureContacts }) {
  const { id, model, label, zone } = actor;
  const source = CHARACTERS.find(item => item.id === model)!;
  const { scene: template } = useGLTFClone(SIMS4_REAL_SIM_GLB_PATH);
  const { scene: skin } = useGLTFClone(`/${source.path}`, 'color' in actor);
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const hygieneAssets = useGLTF(HYGIENE_CLIPS.map(getSims4CacheAurigUrl));
  const domesticJson = useLoader(FileLoader, DOMESTIC_MANIFEST);
  const domesticData = useMemo(() => JSON.parse(domesticJson as string) as DomesticManifest, [domesticJson]);
  const domesticAssets = useGLTF([...domesticData.cup.clips, ...domesticData.sleep.map(stage => stage.clip)].map(getSims4CacheAurigUrl));
  const controls = useRef(furnitureContacts);
  controls.current = furnitureContacts;
  const markers = useRef<Group>(null!);
  const bodyRef = useRef<Group>(null!);
  const emptyMeal = useRef<MealProps>({});
  const tick = useRef<((delta: number) => void) | null>(null);
  const world = useThree(state => state.scene);
  const invalidate = useThree(state => state.invalidate);
  const enabled = useNavigationEnabled();

  const { driver, pose, profile, supportRig } = useMemo(() => {
    const driver = clone(template) as Group;
    driver.scale.setScalar(100);
    driver.updateMatrixWorld(true);
    const profile = measureHumanProfile(driver, source.height);
    driver.scale.setScalar(1);
    driver.updateMatrixWorld(true);
    const visibleSkin = clone(skin) as Group;
    if ('color' in actor) visibleSkin.traverse(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials as MeshStandardMaterial[]) material.color?.set(actor.color);
    });
    const pose = bindStudioSkinToAurig(visibleSkin, driver, model === 'native', source.height / 100, false);
    driver.scale.setScalar(100);
    driver.updateMatrixWorld(true);
    const supportRig = clone(template) as Group;
    supportRig.scale.setScalar(100);
    return { driver, pose, profile, supportRig };
  }, [template, skin, model, source.height, actor]);

  useLayoutEffect(() => {
    if (!enabled) return;
    const body = bodyRef.current;
    const walkClip = animations.find(clip => clip.name === WALK);
    const idleClip = animations.find(clip => clip.name === IDLE);
    const head = driver.getObjectByName('b__Head__');
    const chest = driver.getObjectByName('b__Spine2__');
    if (!walkClip || !idleClip || !head || !chest) throw new Error(`Rig Studio incomplet pour ${label}`);
    const objectContacts = bindObjectContacts(world, driver);
    const spine = driver.getObjectByName('b__Spine2__')!;
    const extraOffset = new Vector3();
    const show = (point: Vector3, target: Vector3) => {
      markers.current.visible = true;
      markers.current.children[0].position.copy(point);
      markers.current.children[1].position.copy(target);
    };
    const camera = { eyes: new Vector3(), forward: new Vector3(), radius: source.height / 2 };
    const chestPosition = new Vector3();
    const mixer = new AnimationMixer(driver);
    const walk = mixer.clipAction(walkClip);
    const idle = mixer.clipAction(idleClip).play();
    const hygiene = createHygienePlayback(mixer, hygieneAssets.flatMap(asset => asset.animations));
    const sofa = getSmartObject('sofa-garden-east')?.slots.find(slot => slot.slotId === 'lounge');
    const root = driver.getObjectByName('b__ROOT_bind__');
    const loungePose = hygiene.getClip(SIMS4_HOUSEHOLD.lounge[0]);
    const poseTrack = (clip: typeof walkClip) => {
      const track = clip.tracks.find(track => track.name === 'b__ROOT_bind__.position');
      if (!track) throw new Error(`Piste de posture introuvable : ${clip.name}`);
      return new Vector3().fromArray(track.values);
    };
    if (!sofa?.approachOffset || !sofa.offset || !sofa.entryAnimation || !sofa.exitAnimation || !root) throw new Error('Repères du canapé Est incomplets');
    const fitLounge = (name: string, start: typeof walkClip, end: typeof walkClip) => {
      const action = mixer.clipAction(fitPostureTransition(hygiene.getClip(name), root, end, poseTrack(start))).setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      return action;
    };
    const sit = fitLounge('a2o_loungeChair_transStand2Relax_x', idleClip, loungePose);
    const rise = fitLounge('a2o_loungeChair_transRelax2Stand_x', loungePose, idleClip);
    const entryId = resolveAnimationId(sofa.entryAnimation);
    const exitId = resolveAnimationId(sofa.exitAnimation);
    const sofaTravel = Math.hypot(sofa.approachOffset[0] - sofa.offset[0], sofa.approachOffset[2] - sofa.offset[2]);
    const domestic = createDomesticPlayer(world, driver, mixer, domesticData, [idleClip, ...domesticAssets.flatMap(asset => asset.animations)], supportRig);
    const speed = measureWalkCycleSpeed(walkClip, driver);
    setAgentProfile(id, profile);
    const spawn = getZoneDestination(zone);
    const first: AgentInstruction[] = [{ type: 'MOVE_TO', targetZoneId: zone }, { type: 'WAIT', animation: IDLE, duration: PAUSE }];
    const controller = createAgentController(id, first, false, () => ({
      x: body.visible ? body.position.x : spawn.x, y: body.position.y, z: body.visible ? body.position.z : spawn.z, rotY: body.rotation.y,
    }), undefined, 0, false, undefined, true, { animation: WALK, speed });
    controller.setPostureDistance(entryId, -sofaTravel);
    controller.setPostureDistance(exitId, sofaTravel);
    const disconnect = controller.connect();
    const configure = (scenario: AgentInstruction[]) => controller.configure({ scenario, loop: false, onComplete: undefined, landingAnim: '' });
    let active = idle;
    let rest = 0.25;
    let sleeping = false;
    let plan: DomesticPlan | undefined;
    let step = 0;

    const choose = () => {
      const phase = simsDayPhase();
      if (phase.night && rest >= SIM_PROFILES[id].restAt) {
        const bed = domestic.sleepPlan(id, controller.state, getNavigationGraph(getAgentProfile(id)));
        if (bed) {
          plan = bed;
          configure(domesticRoute(bed));
          return;
        }
      }
      const favorite = SIM_PROFILES[id].leisure;
      const cycle = [favorite, 'wash', 'lounge', 'living', zone] as const;
      const activity = cycle[step++ % cycle.length];
      const route = activity === 'mirror' || activity === 'cleanCounter' || activity === 'wash' || activity === 'lounge'
        ? hygieneRoute(activity === 'wash' ? 'teeth' : activity, id, false)
        : [{ type: 'MOVE_TO' as const, targetZoneId: activity }, { type: 'WAIT' as const, animation: IDLE, duration: PAUSE }];
      configure(route.length ? route : [{ type: 'WAIT', animation: IDLE, duration: PAUSE }]);
    };
    tick.current = delta => {
      if (!cameraState.isSceneLaunched) return;
      rest = Math.min(1, rest + delta / (simsDayPhase().night ? 100 : 220));
      if (sleeping) {
        const frame = domestic.update(delta);
        if (frame) {
          cameraState.positions[id].anim = frame.animation;
          return;
        }
        sleeping = false;
        rest = 0;
        active = idle.reset().play();
      }
      if (controller.hasResolvedSpawn && ['FINISHED', 'BLOCKED'].includes(controller.getStatus())) {
        try { choose(); }
        catch (error) {
          if (error instanceof NavigationPending) return;
          if (!(error instanceof NavigationBlockedError)) throw error;
          configure([{ type: 'WAIT', animation: IDLE, duration: PAUSE }]);
        }
      }
      const { x, z } = controller.state;
      const state = controller.update(delta);
      if (!controller.hasResolvedSpawn) return;
      const distance = Math.hypot(x - state.x, z - state.z);
      const frame = hygiene.sample(state.animation);
      const entry = state.animation === entryId;
      const exit = state.animation === exitId;
      const action = entry ? sit : exit ? rise : frame?.action ?? (state.animation === WALK && distance > 0 ? walk : idle);
      if (active !== action) {
        action.reset().play();
        active.crossFadeTo(action, 0.15, false);
        active = action;
      }
      walk.setEffectiveTimeScale(walkTimeScale(distance, delta, speed));
      action.paused = Boolean(state.animationPaused);
      mixer.update(delta);
      if (frame || entry || exit) controller.reportAnimationPlayback(state.animation, Math.min(1, action.time / action.getClip().duration),
        (!frame || frame.final) && action.time >= action.getClip().duration);
      const sofaWeight = loungeWeight(action, entry, exit, Boolean(frame?.status === 'lounge'
        || frame?.status === 'nap' || frame?.status === 'sunbathe' || frame?.status === 'loungeDrink'));
      body.position.set(state.x, state.y + sofaWeight * (SOFA_CUSHION_TOP - LOUNGE_SUPPORT_Y * 100), state.z);
      body.rotation.y = state.rotY + sofaWeight * LOUNGE_YAW_OFFSET;
      if (exit && action.time >= action.getClip().duration) rest = 0;
      body.visible = true;
      cameraState.positions[id] = { x: state.x, y: state.y, z: state.z, yaw: body.rotation.y, anim: action.getClip().name };
      if (state.animation === DOMESTIC_WAIT && plan) {
        body.rotation.y = plan.yaw;
        controller.setRotation(plan.yaw);
        domestic.start(plan);
        plan = undefined;
        sleeping = true;
      }
    };
    const publishCamera = () => {
      if (!body.visible) return;
      head.getWorldPosition(camera.eyes).lerp(chest.getWorldPosition(chestPosition), 0.5);
      camera.forward.set(Math.sin(body.rotation.y), 0, Math.cos(body.rotation.y));
      cameraState.animalViews[id] = camera;
    };
    const advance = tick.current;
    const target = new Vector3();
    const currentPoint = new Vector3();
    tick.current = delta => {
      objectContacts.restore();
      body.position.sub(extraOffset);
      extraOffset.set(0, 0, 0);
      markers.current.visible = false;
      const selected = cameraState.animalTarget === id;
      if (!selected || !controls.current.paused) advance(delta);
      const clip = active.getClip().name;
      if (body.visible && cameraState.positions[id]?.anim === clip) {
        const debug = selected && controls.current.show;
        if (clip.includes('loungeChair_')) {
          const entry = active === sit;
          const exit = active === rise;
          extraOffset.fromArray(controls.current.offsets.sofa).multiplyScalar(loungeWeight(active, entry, exit, !entry && !exit));
          body.position.add(extraOffset);
          if (debug && controls.current.target === 'sofa') show(spine.getWorldPosition(currentPoint), target.set(270, SOFA_CUSHION_TOP + 20, -58));
        }
        objectContacts.apply(active, controls.current.offsets.counter, debug && controls.current.target === 'counter' ? show : undefined);
      }
      pose.update();
      publishCamera();
    };
    invalidate();
    return () => {
      tick.current = null;
      objectContacts.restore();
      body.visible = false;
      domestic.stop(true);
      disconnect();
      resetAgentDeployment(id);
      removeAgentProfile(id);
      delete cameraState.positions[id];
      delete cameraState.animalViews[id];
      mixer.stopAllAction();
      mixer.uncacheRoot(driver);
    };
  }, [animations, domesticAssets, domesticData, driver, enabled, hygieneAssets, id, invalidate, label, pose, profile, source.height, supportRig, world, zone]);

  useFrame((_, delta) => { tick.current?.(Math.min(0.1, delta)); }, -1);
  return <>
    <group ref={markers} name={`${id}-furniture-contact`} visible={false}>
      <mesh renderOrder={1}><sphereGeometry args={[2]} /><meshBasicMaterial color="#22d3ee" depthTest={false} depthWrite={false} /></mesh>
      <mesh renderOrder={1}><octahedronGeometry args={[3]} /><meshBasicMaterial color="#fbbf24" depthTest={false} depthWrite={false} wireframe /></mesh>
    </group>
    <SimsaHygieneProps rig={driver} actorId={id} meal={emptyMeal} />
    <group ref={bodyRef} name={label} visible={false} dispose={null}><primitive object={driver} /></group>
  </>;
}
