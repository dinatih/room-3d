import type { Object3D } from 'three';
import type { AgentInstruction } from '../ai/aiTypes';
import type { createAgentController } from '../ai/agentController';
import type { SimsMorningProgress } from './simsMorning';
import type { StudioSimId } from './simsProfiles';
import type { Needs } from './simsaLife';

type Agent = ReturnType<typeof createAgentController>;
type Position = { x: number; z: number; y: number; rotY: number };
type ActorCheckpoint = { needs: Needs; position: Position; morning: SimsMorningProgress; movement?: AgentInstruction };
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
  let actors = { ...file.day?.actors };
  let replay: Block | undefined;
  let reviewing = false;
  const previous = new Map<StudioSimId, string>();
  const persist = () => storage.setItem(KEY, JSON.stringify(file));
  const movement = (instruction: AgentInstruction | undefined) => instruction?.type === 'MOVE_TO'
    && !instruction.smartObjectId && !instruction.navigation ? { ...instruction } : undefined;
  const save = () => {
    if (!Object.keys(actors).length) return;
    file.day = { minutes: clock(), actors: { ...actors }, doors: doors?.read() };
    persist();
  };
  return {
    get minutes() { return file.day?.minutes; },
    get block() { return file.block; },
    get reviewing() { return reviewing; },
    actor(id: StudioSimId) { return actors[id]; },
    takeReplay(id: StudioSimId) {
      if (replay?.actor !== id) return;
      const { instruction } = replay;
      replay = undefined;
      return instruction;
    },
    record(id: StudioSimId, needs: Needs, agent: Agent, morning: SimsMorningProgress) {
      if (!agent.hasResolvedSpawn) return;
      const { x, y, z, rotY } = agent.state;
      const status = agent.getStatus();
      const stable = status !== 'INTERACTING' && status !== 'TRANSITIONING';
      actors[id] = { needs: { ...needs }, morning, position: stable ? { x, y, z, rotY } : actors[id]?.position ?? { x, y, z, rotY },
        movement: stable ? movement(agent.currentInstruction) : undefined };
    },
    captureBlock(id: StudioSimId, agent: Agent) {
      if (reviewing) return;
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
  const { x, y, z, rotY } = saved.position;
  body.position.set(x, y, z);
  body.rotation.y = rotY;
  body.visible = true;
  agent.setPosition(x, y, z);
  agent.setRotation(rotY);
  const move = checkpoint.takeReplay(id) ?? (checkpoint.reviewing ? undefined : saved.movement);
  const pause: AgentInstruction = { type: 'WAIT', animation: idle, duration: 2 };
  configure(move ? [move, pause] : [pause]);
}
