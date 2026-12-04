import type { PreviewPlayback } from '../scene/character/characterTypes';
import { CUDDLE_DUO, loadCuddle, loadDuoClips, variantDuration, type ActorVariant, type ClipAssets, type Controller, type DuoFrame } from './sims4Asm';
import { CuddlePose } from './sims4CuddlePose';
import type { Sims4CatalogClip } from './sims4Types';

interface DuoPair {
  x: Sims4CatalogClip;
  y: Sims4CatalogClip;
}

export interface Sims4Duo {
  id: string;
  phases: Array<DuoPair & { name: string; order: number }>;
}

const phasePattern = /_(start|getIn|enter|idle|loop\d*|stop|end|getOut|exit)$/i;

export function groupSims4Duos(clips: Sims4CatalogClip[]): Sims4Duo[] {
  const names = new Map(clips.filter(clip => clip.prefix === 'a2a').map(clip => [clip.name, clip]));
  const duos = new Map<string, Sims4Duo>();
  for (const x of names.values()) {
    if (!x.name.endsWith('_x')) continue;
    const base = x.name.slice(0, -2);
    const y = names.get(base + '_y');
    if (!y) continue;
    const phase = phasePattern.exec(base);
    const id = phase ? base.slice(0, phase.index) : base;
    const name = phase?.[1] ?? 'Duo';
    const token = name.toLowerCase();
    const order = /^(start|getin|enter)$/.test(token) ? -2
      : token === 'idle' ? -1
      : token.startsWith('loop') ? Number(token.slice(4))
      : token === 'duo' ? 0 : Infinity;
    let duo = duos.get(id);
    if (!duo) duos.set(id, duo = { id, phases: [] });
    duo.phases.push({ x, y, name, order });
  }
  for (const duo of duos.values()) duo.phases.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  return [...duos.values()];
}

export interface DuoPlayback {
  assets: ClipAssets;
  variants: ActorVariant[];
  frame: DuoFrame[];
  mirrored: boolean;
}

export class DuoSequence<A extends ClipAssets, V extends ActorVariant> implements DuoPlayback {
  readonly clock: PreviewPlayback = { ready: true, time: 0, duration: 0, playing: false };
  readonly starts: number[] = [];
  frame: DuoFrame<V>[] = [];
  mirrored = false;
  phase = 0;

  constructor(readonly assets: A, readonly variants: V[], durations: number[]) {
    for (const length of durations) {
      this.starts.push(this.clock.duration);
      this.clock.duration += length;
    }
    this.seek(0);
  }

  seek(time: number) {
    this.clock.time = Math.max(0, Math.min(time, this.clock.duration));
    const next = this.starts.findIndex(start => start > this.clock.time);
    this.phase = (next < 0 ? this.starts.length : next) - 1;
    const variant = this.variants[this.phase];
    const elapsed = this.clock.time - this.starts[this.phase];
    const previous = this.variants[this.phase - 1];
    const duration = previous ? variant.controllers.x.transitionIn ?? previous.controllers.x.transitionOut ?? 0 : 0;
    const weight = duration > 0 ? Math.min(elapsed / duration, 1) : 1;
    this.frame = [{ variant, time: elapsed, weight }];
    if (previous && weight < 1) {
      this.frame.unshift({ variant: previous, time: this.starts[this.phase] - this.starts[this.phase - 1], weight: 1 - weight });
    }
  }
}

export async function loadDuoSequence(duo: Sims4Duo, signal: AbortSignal) {
  if (duo.id === CUDDLE_DUO) {
    const assets = await loadCuddle(signal);
    const states = assets.asm.states;
    const variants = [...states.Start.variants, ...states.Asleep_Idle.variants, ...states.Stop.variants];
    const player = new DuoSequence(assets, variants, variants.map(variantDuration));
    return { player, pose: new CuddlePose(player) };
  }

  const assets = await loadDuoClips(duo.phases.flatMap(({ x, y }) => [x.name, y.name]));
  const controller = (name: string): Controller => ({
    clip: name, duration: assets.aurig[name].duration, tickDuration: 0,
    speed: 1, loops: 1, startFrame: 0, endFrame: 0, transitionIn: null, transitionOut: null,
  });
  const variants = duo.phases.map(({ x, y, name }) => ({
    id: name,
    controllers: { x: controller(x.name), y: controller(y.name) },
  }));
  return {
    player: new DuoSequence(assets, variants, variants.map(({ controllers }) =>
      Math.max(controllers.x.duration, controllers.y.duration))),
  };
}
