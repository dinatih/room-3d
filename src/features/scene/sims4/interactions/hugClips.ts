import { AnimationUtils, Vector3, type AnimationClip } from 'three';
import { hugPartnerTransform, SEATED_SNUGGLE_SPACING_CM, seatedSnugglePair, type Sims4Hug } from '../../../sims4-comparison/sims4Hug';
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
export type SeatedHugSegment = {
  clips: readonly [string, string];
  duration: number;
  start?: number;
};
export type SeatedHugClip = {
  segments: readonly SeatedHugSegment[];
  duration: number;
  partnerOnLeft: true;
  spacingCm?: number;
  positiveAffinity?: boolean;
  allowFail?: boolean;
};
export type SpontaneousHugClips = { standing: StandingHugClip[]; seated: SeatedHugClip[] };

export function sampleSeatedHug(hug: { segments: readonly SeatedHugSegment[] }, time: number) {
  let remaining = Math.max(0, time);
  for (const segment of hug.segments) {
    if (remaining < segment.duration) {
      return { clips: segment.clips, time: (segment.start ?? 0) + remaining };
    }
    remaining -= segment.duration;
  }
  const last = hug.segments[hug.segments.length - 1];
  return { clips: last.clips, time: (last.start ?? 0) + last.duration };
}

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
  const sources = new Map([...standingClips, ...seatedClips, ...local].map(clip => [clip.name, clip]));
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
  const makeSegment = (clips: readonly [string, string], start = 0): SeatedHugSegment => ({
    clips,
    start,
    duration: Math.max(getClip(clips[0]).duration, getClip(clips[1]).duration) - start,
  });
  const startSeg = makeSegment(seatedSnugglePair('start'));
  const lookSeg = makeSegment(seatedSnugglePair('look'));
  const nuzzleSeg = makeSegment(seatedSnugglePair('nuzzle'));
  const rubSeg = makeSegment(seatedSnugglePair('rub'));
  const stopSeg = makeSegment(seatedSnugglePair('stop'));
  const failSeg = makeSegment(seatedSnugglePair('fail'));
  // Verified frame-by-frame (<= 0.1 cm, 0-3 deg across all 165 bones):
  // start -> {rub, look, nuzzle}* -> stop, plus standalone fail (neutral -> fail -> neutral).
  // In all 6 pairs, partnerIkOffset is (+0.75, 0, 0) so role Y sits to role X's left.
  const snuggleSequence = (loops: readonly SeatedHugSegment[]): SeatedHugClip => {
    const segments = [startSeg, ...loops, stopSeg];
    return {
      segments,
      duration: segments.reduce((sum, seg) => sum + seg.duration, 0),
      partnerOnLeft: true,
      spacingCm: SEATED_SNUGGLE_SPACING_CM,
    };
  };
  const seated: SeatedHugClip[] = [
    snuggleSequence([rubSeg, lookSeg, nuzzleSeg]),
    snuggleSequence([rubSeg, lookSeg]),
    snuggleSequence([rubSeg, nuzzleSeg]),
    {
      segments: [failSeg],
      duration: failSeg.duration,
      partnerOnLeft: true,
      spacingCm: SEATED_SNUGGLE_SPACING_CM,
      allowFail: true,
    },
  ];
  const standingActions = [...standingClips], seatedActions = [...seatedClips];
  for (const multiActor of spontaneousMultiActors) {
    const spec = multiActor.spontaneousHug!;
    const pairSources = [getClip(multiActor.animA), getClip(multiActor.animB)] as const;
    if (spec.posture === 'standing') {
      const { variant, actions } = prepareStandingHug(multiActor, pairSources);
      standing.push(variant);
      standingActions.push(...actions);
    } else {
      // In both imported seated scenes, role B sits to role A's left.
      const start = spec.start ?? 0;
      const duration = Math.min(pairSources[0].duration, pairSources[1].duration) - start;
      seated.push({
        segments: [{ clips: [multiActor.animA, multiActor.animB], start, duration }],
        duration,
        partnerOnLeft: true,
        positiveAffinity: spec.positiveAffinity,
      });
      seatedActions.push(...pairSources);
    }
  }
  return { standing, seated, standingActions, seatedActions };
}
