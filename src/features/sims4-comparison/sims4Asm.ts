import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { animationSourcePlugin, extractAnimationSource } from '../scene/character/animationSource';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import { getSims4CacheAurigUrl, getSims4CacheMixamoPath } from './sims4Types';

export const CUDDLE_CLIP = /^a2a_bed_cuddle_asleep_(?:start|idle|loop1|loop2|stop)_[xy]$/;
export const CUDDLE_DUO = 'a2a_bed_cuddle_asleep';
export const SIM_ROLES = ['x', 'y'] as const;
export type SimRole = (typeof SIM_ROLES)[number];
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type Keys<T> = [number, T][];

export interface Contact {
  actor: SimRole | 'bedIKRef';
  bone: string;
  chain: number;
  weights: Keys<number>;
  positions: Keys<Vec3>;
  rotations: Keys<Quat>;
}

export interface Controller {
  clip: string;
  duration: number;
  tickDuration: number;
  speed: number;
  loops: number;
  startFrame: number;
  endFrame: number;
  transitionIn: number | null;
  transitionOut: number | null;
}

export interface SimController extends Controller {
  contacts: Contact[];
  offsetPosition: Vec3;
  offsetRotation: Quat;
}

interface BedBone {
  name: string;
  parent: number;
  pos: Vec3;
  quat: Quat;
  scale: Vec3;
}

export interface Variant {
  id: string;
  weight: number;
  avoidRepeat: boolean;
  playFirst: boolean;
  controllers: Record<SimRole, SimController> & { bed: Controller };
  bedTrack: { status: 'header-only' | 'missing'; duration: number | null } | {
    status: 'available'; duration: number; tickDuration: number;
    tracks: Record<string, { positions: Keys<Vec3>; rotations: Keys<Quat>; scales: Keys<Vec3> }>;
  };
  unresolved: string[];
}

interface Sims4Asm {
  states: Record<string, { variants: Variant[]; repeatWeight?: number }>;
  connections: { from: string; to: string }[];
  mirror: { parameter: string; default: boolean; choices: Record<string, Partial<Record<SimRole | 'bed', boolean>>> };
  bed: { bones: BedBone[] };
  bedIKRef: { actor: 'bed'; bone: string };
}

export interface ClipAssets {
  aurig: Record<string, THREE.AnimationClip>;
  aurigRig: THREE.Object3D;
  mixamo: Record<string, ReturnType<typeof extractAnimationSource>>;
}

export interface CuddleAssets extends ClipAssets {
  asm: Sims4Asm;
}

export async function loadCuddle(signal: AbortSignal): Promise<CuddleAssets> {
  const response = await fetch('/animations/sims4/cache/bed-cuddle-asm-v1.json', { signal });
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('Démarrez Vite avec une installation locale des Sims 4 pour extraire l’ASM.');
  }
  if (!response.ok) {
    const { error } = await response.json();
    throw new Error(error);
  }
  const asm: Sims4Asm = await response.json();
  const names = Object.values(asm.states).flatMap(state =>
    state.variants.flatMap(variant => SIM_ROLES.map(role => variant.controllers[role].clip)));
  return { asm, ...await loadDuoClips(names) };
}

export async function loadDuoClips(names: string[]): Promise<ClipAssets> {
  const loader = new GLTFLoader().register(animationSourcePlugin);
  const loaded = await Promise.all(names.map(async name => {
    const [aurig, mixamo] = await Promise.all([
      loader.loadAsync(getSims4CacheAurigUrl(name)),
      loader.loadAsync('/' + getSims4CacheMixamoPath(name)),
    ]);
    if (!aurig.animations[0] || !mixamo.animations[0]) throw new Error(`Piste Sims 4 introuvable pour ${name}`);
    return { name, aurig, mixamo };
  }));
  return {
    aurig: Object.fromEntries(loaded.map(({ name, aurig }) => [name, aurig.animations[0]])),
    aurigRig: loaded[0].aurig.scene,
    mixamo: Object.fromEntries(loaded.map(({ name, mixamo }) => [name, extractAnimationSource(mixamo)])),
  };
}

export interface ActorVariant {
  id: string;
  controllers: Record<SimRole, Controller>;
}

export interface DuoFrame<V extends ActorVariant = ActorVariant> {
  variant: V;
  time: number;
  weight: number;
}

export type AsmFrame = DuoFrame<Variant>;

export function clipTime(controller: Controller, time: number, duration: number) {
  const start = controller.startFrame * controller.tickDuration;
  const end = duration - controller.endFrame * controller.tickDuration;
  const local = time * controller.speed + start;
  const span = end - start;
  if (controller.loops > 1 && local < start + span * controller.loops) return start + (local - start) % span;
  return Math.min(local, end);
}

export function variantDuration(variant: Variant) {
  const controllers = variant.controllers;
  const duration = (controller: Controller, length: number) =>
    (length - (controller.startFrame + controller.endFrame) * controller.tickDuration) * controller.loops / controller.speed;
  return Math.max(...SIM_ROLES.map(role => duration(controllers[role], controllers[role].duration)),
    variant.bedTrack.duration === null ? 0 : duration(controllers.bed, variant.bedTrack.duration));
}

/** The page owns one player. Canvases only sample its current frame. */
export class CuddlePlayer {
  readonly clock: PreviewPlayback = { ready: false, time: 0, duration: 0, playing: false };
  readonly variants: Variant[];
  mirrored: boolean;
  frame: AsmFrame[] = [];
  variant: Variant;
  state: string;
  running = false;
  finished = false;
  private previous: AsmFrame | null = null;
  private blendDuration = 0;
  private finishRequested = false;

  constructor(readonly assets: CuddleAssets, clip: string) {
    this.variants = Object.values(assets.asm.states).flatMap(state => state.variants);
    this.mirrored = assets.asm.mirror.default;
    const commands = assets.asm.mirror.choices.true;
    if (!commands.x || !commands.y || !commands.bed) {
      throw new Error(`Miroir ASM incomplet pour ${assets.asm.mirror.parameter}`);
    }
    const [state, variant] = this.find(clip);
    this.state = state;
    this.variant = variant;
    this.select(clip);
  }

  private find(clip: string): [string, Variant] {
    for (const [state, { variants }] of Object.entries(this.assets.asm.states)) {
      const match = variants.find(variant => SIM_ROLES.some(role => variant.controllers[role].clip === clip));
      if (match) return [state, match];
    }
    throw new Error(`Clip absent de l’ASM Cuddle : ${clip}`);
  }

  private setVariant(state: string, variant: Variant, blend: boolean) {
    const old = this.variant;
    this.previous = blend ? { variant: old, time: this.clock.time, weight: 1 } : null;
    this.blendDuration = blend ? variant.controllers.x.transitionIn ?? old.controllers.x.transitionOut ?? 0 : 0;
    this.state = state;
    this.variant = variant;
    this.clock.duration = variantDuration(variant);
    this.clock.ready = true;
    this.clock.time = 0;
    this.updateFrame();
  }

  select(clip: string) {
    const [state, variant] = this.find(clip);
    if (variant === this.variant && this.clock.ready && !this.running && !this.finished) return;
    this.running = this.finishRequested = this.finished = false;
    this.setVariant(state, variant, false);
  }

  private next(state: string) {
    const connection = this.assets.asm.connections.find(c => c.from === state);
    if (!connection) throw new Error(`Transition ASM introuvable depuis ${state}`);
    return connection.to;
  }

  play() {
    this.running = true;
    this.finishRequested = this.finished = false;
    const states = this.assets.asm.states;
    let entry = this.next('entry');
    while (!states[entry]?.variants.length) entry = this.next(entry);
    this.setVariant(entry, states[entry].variants[0], false);
  }

  stop() {
    if (this.running) {
      this.finishRequested = true;
      if (this.state === 'Asleep_Idle' && !this.previous) this.advanceState();
    }
  }

  seek(time: number) {
    this.previous = null;
    this.clock.time = THREE.MathUtils.clamp(time, 0, this.clock.duration);
    this.updateFrame();
  }

  private advanceState() {
    const states = this.assets.asm.states;
    const current = states[this.state];
    if (this.state === 'Asleep_Idle' && !this.finishRequested) {
      const choices = current.variants.map(variant => ({
        variant,
        weight: variant === this.variant ? (variant.avoidRepeat ? 0 : current.repeatWeight ?? variant.weight) : variant.weight,
      }));
      let draw = Math.random() * choices.reduce((sum, choice) => sum + choice.weight, 0);
      const choice = choices.find(({ weight }) => (draw -= weight) < 0);
      if (!choice) throw new Error('Choix ASM sans poids de lecture');
      this.setVariant(this.state, choice.variant, true);
      return;
    }
    const next = this.next(this.state);
    if (next === 'exit') {
      this.running = this.clock.playing = false;
      this.finished = true;
      return;
    }
    this.setVariant(next, states[next].variants[0], true);
  }

  tick(delta: number, playing: boolean) {
    this.clock.playing = playing && !this.finished;
    if (!this.clock.playing) return;
    const time = this.clock.time + delta;
    const end = this.clock.duration;
    this.clock.time = Math.min(time, end);
    if (this.running && this.finishRequested && this.state === 'Asleep_Idle' &&
        (!this.previous || time >= this.blendDuration)) {
      this.advanceState();
      return;
    }
    if (time >= end) {
      if (this.running) this.advanceState();
      else this.clock.time = time % end;
    }
    this.updateFrame();
  }

  private updateFrame() {
    const t = this.clock.time;
    const weight = this.previous && t < this.blendDuration ? t / this.blendDuration : 1;
    this.frame = [{ variant: this.variant, time: t, weight }];
    if (weight < 1 && this.previous) this.frame.unshift({ ...this.previous, weight: 1 - weight });
    else this.previous = null;
  }
}
