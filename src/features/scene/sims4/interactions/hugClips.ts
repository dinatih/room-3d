import { AnimationUtils, Vector3, type AnimationClip } from 'three';
import { hugPartnerTransform, SEATED_HUG_PAIRS, type Sims4Hug } from '../../../sims4-comparison/sims4Hug';
import { MULTI_ACTOR_ANIMATIONS, type MultiActorAnimationDef } from '../../animations/multiActorAnimations';
import { MILEY_HUG_DEFINITIONS } from '../../animations/mileyHugManifest';
import type { Point } from '../routing/geometry';

const UP = new Vector3(0, 1, 0);
const CM_PER_METRE = 100;
const MILEY_FPS = 30;

export type HugMotion = { path: Point[]; at: (seconds: number) => Point };
export type StandingHugClip = {
  clips: readonly [string, string];
  offset: Vector3;
  yaw: number;
  duration: number;
  motion?: readonly [HugMotion, HugMotion];
  positiveAffinity?: boolean;
};
export type SeatedHugClip = {
  clips: readonly string[];
  start?: number;
  partnerOnLeft?: boolean;
  positiveAffinity?: boolean;
};
export type SpontaneousHugClips = { standing: StandingHugClip[]; seated: SeatedHugClip[] };

const spontaneousMultiActors = MULTI_ACTOR_ANIMATIONS.filter(multiActor => multiActor.spontaneousHug);
const localClips = new Map<string, string>(MILEY_HUG_DEFINITIONS.map(({ id, path }) => [id, path]));
export const LOCAL_HUG_URLS = [...new Set(spontaneousMultiActors.flatMap(multiActor => [multiActor.animA, multiActor.animB]))].map(id => {
  const path = localClips.get(id);
  if (!path) throw new Error(`Clip auRig du câlin introuvable : ${id}`);
  return `/${path.replace(/^\//, '')}`;
});

export function prepareStandingHug(multiActor: MultiActorAnimationDef, sources: readonly [AnimationClip, AnimationClip]) {
  const spec = multiActor.spontaneousHug;
  if (spec?.posture !== 'standing') throw new Error(`Multi-acteurs debout attendu : ${multiActor.id}`);
  const yaw = multiActor.rotB ?? 0;
  const roles = sources.map((source, index) => {
    const clip = spec.frames ? AnimationUtils.subclip(source, source.name, ...spec.frames, MILEY_FPS) : source.clone();
    const track = clip.tracks.find(track => track.name === 'b__ROOT_bind__.position');
    if (!track?.times.length) throw new Error(`Piste de déplacement du câlin introuvable : ${clip.name}`);
    const rotation = index ? yaw : 0;
    const start = new Vector3(track.values[0], 0, track.values[2]).multiplyScalar(CM_PER_METRE).applyAxisAngle(UP, rotation);
    // Keep the original root height and rotation. The controller applies X/Z once, in world space.
    const trajectory = track.clone();
    for (let i = 0; i < track.values.length; i += 3) {
      trajectory.values[i] = (track.values[i] - track.values[0]) * CM_PER_METRE;
      trajectory.values[i + 2] = (track.values[i + 2] - track.values[2]) * CM_PER_METRE;
    }
    const interpolant = trajectory.InterpolantFactoryMethodLinear();
    const at = (seconds: number) => {
      const [x, , z] = interpolant.evaluate(seconds);
      return { x, z };
    };
    const path = Array.from(trajectory.times, at);
    for (let i = 0; i < track.values.length; i += 3) {
      track.values[i] = track.values[i + 2] = 0;
    }
    return { clip, start, motion: { path, at } };
  });
  const [a, b] = roles;
  const variant: StandingHugClip = {
    clips: [a.clip.name, b.clip.name],
    offset: b.start.clone().add(new Vector3(...multiActor.offsetB ?? [0, 0, 0])).sub(a.start),
    yaw,
    duration: Math.min(a.clip.duration, b.clip.duration),
    motion: [a.motion, b.motion],
    positiveAffinity: spec.positiveAffinity,
  };
  return { variant, actions: [a.clip, b.clip] };
}

export function prepareSimsHugClips(native: Sims4Hug[], standingClips: AnimationClip[], seatedClips: AnimationClip[], local: AnimationClip[]) {
  const sources = new Map([...standingClips, ...local].map(clip => [clip.name, clip]));
  const getClip = (name: string) => {
    const clip = sources.get(name);
    if (!clip) throw new Error(`Piste du câlin introuvable : ${name}`);
    return clip;
  };
  const standing: StandingHugClip[] = native.map(hug => {
    const { offset, yaw } = hugPartnerTransform(hug);
    return { clips: [hug.x.clip, hug.y.clip], offset, yaw,
      duration: Math.max(getClip(hug.x.clip).duration, getClip(hug.y.clip).duration) };
  });
  const seated: SeatedHugClip[] = SEATED_HUG_PAIRS.map(clips => ({ clips }));
  const standingActions = [...standingClips], seatedActions = [...seatedClips];
  for (const multiActor of spontaneousMultiActors) {
    const spec = multiActor.spontaneousHug!;
    const sources = [getClip(multiActor.animA), getClip(multiActor.animB)] as const;
    if (spec.posture === 'standing') {
      const { variant, actions } = prepareStandingHug(multiActor, sources);
      standing.push(variant);
      standingActions.push(...actions);
    } else {
      // In both imported seated scenes, role B sits to role A's left.
      seated.push({ clips: [multiActor.animA, multiActor.animB], partnerOnLeft: true, start: spec.start,
        positiveAffinity: spec.positiveAffinity });
      seatedActions.push(...sources);
    }
  }
  return { standing, seated, standingActions, seatedActions };
}
