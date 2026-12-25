import type { Object3D } from 'three';
import type { AgentInstruction } from '../objects/aiTypes';
import type { createAgentController } from './agentController';
import { getContainingObjectOwner } from '../routing/routeService';
import { isPointInsideWallOrObstacle } from '../routing/destinations';
import type { SimsMorningProgress } from './simsMorning';
import { type StudioSimId } from './simsProfiles';
import type { MealProgress, Needs } from './simsLife';
import { bowelTimeRemaining, restoreToiletSchedule } from '../postures/simsToilet';

type Agent = ReturnType<typeof createAgentController>;
type Position = { x: number; z: number; y: number; rotY: number };
type ActorCheckpoint = { needs: Needs; position: Position; morning: SimsMorningProgress; bowelDueIn?: number; movement?: AgentInstruction };
export type StableSimsActor = Omit<ActorCheckpoint, 'movement'> & { meal?: MealProgress; sleepDay: number };
export type StableSimsActors = Record<StudioSimId, StableSimsActor>;
type Day = { minutes: number; actors: Partial<Record<StudioSimId, ActorCheckpoint>>; doors?: Record<string, boolean> };
type Block = { day: Day; actor: StudioSimId; reason: string; instruction: AgentInstruction; doors?: Record<string, boolean> };
type File = { day?: Day; block?: Block };
const KEY = 'studio-sims-day';

export function createSimsDayCheckpoint(storage: Storage, clock: () => number, doors?: {
  read: () => Record<string, boolean>;
  restore: (states: Record<string, boolean>) => void;
}) {
  let file: File = {};
  try { file = JSON.parse(storage.getItem(KEY) ?? 'null') ?? {}; }
  catch (error) { console.warn('Journée des Sims illisible', error); }
  let actors: Partial<Record<StudioSimId, ActorCheckpoint & Partial<StableSimsActor>>> = { ...file.day?.actors };
  const attached = new Set<StudioSimId>();
  const ready = new Set<StudioSimId>();
  const listeners = new Set<() => void>();
  const held = new Map<StudioSimId, StableSimsActor>();
  let stabilizing = false;
  let restoring = false;
  let temporary = false;
  let replay: Block | undefined;
  let reviewing = false;
  const previous = new Map<StudioSimId, string>();
  const allReady = () => attached.size > 0 && ready.size === attached.size;
  const notify = () => listeners.forEach(listener => listener());
  const persist = () => storage.setItem(KEY, JSON.stringify(file));
  const movement = (instruction: AgentInstruction | undefined) => instruction?.type === 'MOVE_TO'
    && !instruction.smartObjectId && !instruction.navigation ? { ...instruction } : undefined;
  const save = () => {
    if (temporary || !Object.keys(actors).length) return;
    file.day = { minutes: clock(), actors: { ...actors }, doors: doors?.read() };
    persist();
  };
  return {
    get minutes() { return file.day?.minutes; },
    get block() { return file.block; },
    get reviewing() { return reviewing; },
    get restoring() { return restoring; },
    get stabilizing() { return stabilizing; },
    get detached() { return attached.size === 0; },
    get allReady() { return allReady(); },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    attach(id: StudioSimId) {
      const wasReady = allReady();
      attached.add(id);
      if (restoring) ready.add(id);
      if (allReady() !== wasReady) notify();
      return () => {
        const wasReady = allReady();
        attached.delete(id);
        ready.delete(id);
        held.delete(id);
        if (allReady() !== wasReady) notify();
      };
    },
    beginStabilizing() { stabilizing = true; },
    resumeActors() { stabilizing = false; held.clear(); },
    isHeld: (id: StudioSimId) => held.has(id),
    hold(id: StudioSimId, needs: Needs, agent: Agent, morning: SimsMorningProgress, sleepDay: number, meal?: MealProgress) {
      const { x, y, z, rotY } = agent.state;
      held.set(id, { needs: { ...needs }, position: { x, y, z, rotY }, morning, bowelDueIn: bowelTimeRemaining(id), sleepDay, meal });
    },
    stableActors() {
      if (attached.size > 0 && held.size === attached.size) return Object.fromEntries(held) as StableSimsActors;
    },
    restoreActors(snapshot: StableSimsActors) {
      actors = snapshot;
      restoring = true;
      previous.clear();
      replay = undefined;
    },
    completeRestore() { restoring = false; },
    setTemporary(value: boolean) { temporary = value; },
    actor(id: StudioSimId) { return actors[id]; },
    takeReplay(id: StudioSimId) {
      if (replay?.actor !== id) return;
      const { instruction } = replay;
      replay = undefined;
      return instruction;
    },
    record(id: StudioSimId, needs: Needs, agent: Agent, morning: SimsMorningProgress) {
      if (!agent.hasResolvedSpawn) return;
      if (!ready.has(id)) {
        const wasReady = allReady();
        ready.add(id);
        if (allReady() !== wasReady) notify();
      }
      const { x, y, z, rotY } = agent.state;
      const status = agent.getStatus();
      const stable = status !== 'INTERACTING' && status !== 'TRANSITIONING';
      actors[id] = { needs: { ...needs }, morning, bowelDueIn: bowelTimeRemaining(id), position: stable ? { x, y, z, rotY } : actors[id]?.position ?? { x, y, z, rotY },
        movement: stable ? movement(agent.currentInstruction) : undefined };
    },
    captureBlock(id: StudioSimId, agent: Agent) {
      if (reviewing || temporary) return;
      const stop = agent.navigationStop;
      const step = agent.currentInstruction;
      if (!stop || stop.pending || agent.getStatus() !== 'BLOCKED' || !step || !actors[id]) { previous.delete(id); return; }
      if (step.type !== 'MOVE_TO' && step.type !== 'USE_OBJECT') return;
      const label = `${stop.label} · ${stop.reason}`;
      if (previous.get(id) === label) return;
      previous.set(id, label);
      const { x, y, z, rotY } = agent.state;
      const { targetPos, targetZoneId, targetLocalPos, smartObjectId, slotId, navigation, doorKey, protectedDoor } = step;
      file.block = { actor: id, reason: label, day: { minutes: clock(), actors: { ...actors, [id]: { ...actors[id]!, position: { x, y, z, rotY } } } },
        instruction: { type: 'MOVE_TO', targetPos, targetZoneId, targetLocalPos, smartObjectId, slotId, navigation, doorKey, protectedDoor },
        doors: doors?.read() };
      persist();
      notify();
    },
    save,
    autoSave() { if (!reviewing) save(); },
    replay() {
      if (!file.block) return;
      if (!file.day) save();
      reviewing = true;
      replay = file.block;
      actors = { ...replay.day.actors };
      if (replay.doors) doors?.restore(replay.doors);
      return replay.day.minutes;
    },
    resume() {
      if (!file.day) return;
      reviewing = false;
      replay = undefined;
      actors = { ...file.day.actors };
      if (file.day.doors) doors?.restore(file.day.doors);
      return file.day.minutes;
    },
  };
}
export type SimsDayCheckpoint = ReturnType<typeof createSimsDayCheckpoint>;

export function restoreSimsActor(checkpoint: SimsDayCheckpoint, id: StudioSimId, agent: Agent, body: Object3D,
  configure: (steps: AgentInstruction[]) => void, idle: string) {
  const saved = checkpoint.actor(id);
  if (!saved) return;
  if (saved.bowelDueIn !== undefined) restoreToiletSchedule(id, saved.bowelDueIn);
  const { x, y, z, rotY } = saved.position;
  if (getContainingObjectOwner(id, { x, z }) || isPointInsideWallOrObstacle({ x, z }, id)) return;
  body.position.set(x, y, z);
  body.rotation.y = rotY;
  body.visible = true;
  agent.setPosition(x, y, z);
  agent.setRotation(rotY);
  const move = checkpoint.takeReplay(id) ?? (checkpoint.reviewing ? undefined : saved.movement);
  const pause: AgentInstruction = { type: 'WAIT', animation: idle, duration: 2 };
  configure(move ? [move, pause] : [pause]);
}
