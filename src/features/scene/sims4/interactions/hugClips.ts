import { AnimationUtils, Vector3, type AnimationClip } from 'three';
import {
  COMMUNITY_SEATED_HUG_SCENES,
  hugPartnerTransform,
  SEATED_HOLD_HANDS_SPACING_CM,
  SEATED_SNUGGLE_SPACING_CM,
  SECTIONAL_SOFA_SPACING_CM,
  seatedIntimatePair,
  seatedSnugglePair,
  sectionalSofaPair,
  type AxisContactSpec,
  type Sims4Hug,
} from '../../../sims4-comparison/sims4Hug';
import { type MultiActorAnimationDef } from '../../animations/multiActorAnimations';
import standingSocialManifest from '../../../sims4-comparison/sims4StandingSocial.json';
import type { Point } from '../routing/geometry';

const UP = new Vector3(0, 1, 0);
const CM_PER_METRE = 100;
const MILEY_FPS = 30;

export type HugMotion = { path: Point[]; at: (seconds: number) => Point };
export type StandingHugSegment = {
  clips: readonly [string, string];
  urls: readonly [string, string];
  duration: number;
  start?: number;
};
export type StandingHugClip = {
  clips: readonly [string, string];
  urls?: readonly [string, string];
  segments?: readonly StandingHugSegment[];
  offset: Vector3;
  yaw: number;
  duration: number;
  motion?: readonly [HugMotion, HugMotion];
  positiveAffinity?: boolean;
  minimumRomance?: number;
  allowFail?: boolean;
  category?: string;
};
export type StandingSocialManifestEntry = {
  id: string;
  category: string;
  community?: boolean;
  clips: [string, string];
  urls: [string, string];
  segments?: { clips: [string, string]; urls: [string, string]; duration: number }[];
  offset: [number, number, number];
  yaw: number;
  duration: number;
  positiveAffinity?: boolean;
  minimumRomance?: number;
  allowFail?: boolean;
};

export function sampleStandingHug(
  hug: { clips: readonly [string, string]; urls?: readonly [string, string]; segments?: readonly StandingHugSegment[] },
  time: number,
): { clips: readonly [string, string]; urls?: readonly [string, string]; time: number } {
  if (!hug.segments?.length) {
    return { clips: hug.clips, urls: hug.urls, time: Math.max(0, time) };
  }
  let remaining = Math.max(0, time);
  for (const segment of hug.segments) {
    if (remaining < segment.duration) {
      return { clips: segment.clips, urls: segment.urls, time: (segment.start ?? 0) + remaining };
    }
    remaining -= segment.duration;
  }
  const last = hug.segments[hug.segments.length - 1];
  return { clips: last.clips, urls: last.urls, time: (last.start ?? 0) + last.duration };
}
export type SeatedHugSegment = {
  clips: readonly [string, string];
  duration: number;
  start?: number;
  axisContact?: AxisContactSpec;
};
export type SeatedHugClip = {
  segments: readonly SeatedHugSegment[];
  duration: number;
  partnerOnLeft: true;
  spacingCm?: number;
  shiftWeights?: (time: number) => readonly [number, number];
  positiveAffinity?: boolean;
  allowFail?: boolean;
};
export type SpontaneousHugClips = { standing: StandingHugClip[]; seated: SeatedHugClip[] };

export function sampleSeatedHug(hug: { segments: readonly SeatedHugSegment[] }, time: number) {
  let remaining = Math.max(0, time);
  for (const segment of hug.segments) {
    if (remaining < segment.duration) {
      return { clips: segment.clips, time: (segment.start ?? 0) + remaining, axisContact: segment.axisContact };
    }
    remaining -= segment.duration;
  }
  const last = hug.segments[hug.segments.length - 1];
  return { clips: last.clips, time: (last.start ?? 0) + last.duration, axisContact: last.axisContact };
}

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

export function prepareSimsHugClips(native: Sims4Hug[], standingClips: AnimationClip[], seatedClips: AnimationClip[]) {
  const sources = new Map([...standingClips, ...seatedClips].map(clip => [clip.name, clip]));
  const getClip = (name: string) => {
    const clip = sources.get(name);
    if (!clip) throw new Error(`Piste du câlin introuvable : ${name}`);
    return clip;
  };
  const standing: StandingHugClip[] = [
    ...native.map(hug => {
      const { offset, yaw } = hugPartnerTransform(hug);
      return { clips: [hug.x.clip, hug.y.clip] as [string, string], offset, yaw,
        duration: Math.max(getClip(hug.x.clip).duration, getClip(hug.y.clip).duration) };
    }),
    ...(standingSocialManifest as StandingSocialManifestEntry[]).map(entry => ({
      clips: entry.clips,
      urls: entry.urls,
      segments: entry.segments,
      offset: new Vector3(...entry.offset),
      yaw: entry.yaw,
      duration: entry.duration,
      positiveAffinity: entry.positiveAffinity,
      minimumRomance: entry.minimumRomance,
      allowFail: entry.allowFail,
      category: entry.category,
    })),
  ];
  const makeSegment = (
    clips: readonly [string, string],
    start = 0,
    axisContact?: AxisContactSpec,
  ): SeatedHugSegment => ({
    clips,
    start,
    duration: Math.max(getClip(clips[0]).duration, getClip(clips[1]).duration) - start,
    axisContact,
  });
  const rootXSampler = (clip: AnimationClip) => {
    const track = clip.tracks.find(item => item.name === 'b__ROOT_bind__.position');
    if (!track?.times.length) return undefined;
    const interpolant = track.InterpolantFactoryMethodLinear();
    return {
      times: track.times,
      at: (time: number) => interpolant.evaluate(time)[0] * CM_PER_METRE,
    };
  };
  const deriveShiftWeights = (segments: readonly SeatedHugSegment[]): SeatedHugClip['shiftWeights'] => {
    const samplers = segments.map(segment => [
      rootXSampler(getClip(segment.clips[0])),
      rootXSampler(getClip(segment.clips[1])),
    ] as const);
    const first = samplers[0];
    if (!first?.[0] || !first[1]) return undefined;
    const startTime = segments[0].start ?? 0;
    const startCloser = first[0].at(startTime) - first[1].at(startTime);
    if (Math.abs(startCloser) >= 1) return undefined;
    const segModes = segments.map((segment, index) => {
      const [sx, sy] = samplers[index];
      if (!sx || !sy) return undefined;
      const segStart = segment.start ?? 0;
      const segEnd = segStart + segment.duration;
      const sCloser = sx.at(segStart) - sy.at(segStart);
      const eCloser = sx.at(segEnd) - sy.at(segEnd);
      if (Math.abs(sCloser) < 1 && eCloser > 1) {
        return { sx, sy, refX: sx.at(segEnd), refY: -sy.at(segEnd) };
      }
      if (sCloser > 1 && Math.abs(eCloser) < 1) {
        return { sx, sy, refX: sx.at(segStart), refY: -sy.at(segStart) };
      }
      return 'full' as const;
    });
    if (!segModes.some(mode => mode && mode !== 'full')) return undefined;
    const unit = (value: number, ref: number) => (ref > 0 ? Math.max(0, Math.min(1, value / ref)) : 1);
    return (time: number) => {
      let remaining = Math.max(0, time);
      for (let i = 0; i < segments.length; i++) {
        const segment = segments[i];
        if (remaining < segment.duration || i === segments.length - 1) {
          const mode = segModes[i];
          if (!mode || mode === 'full') return [1, 1] as const;
          const sampleTime = (segment.start ?? 0) + Math.min(remaining, segment.duration);
          return [
            unit(mode.sx.at(sampleTime), mode.refX),
            unit(-mode.sy.at(sampleTime), mode.refY),
          ] as const;
        }
        remaining -= segment.duration;
      }
      return [0, 0] as const;
    };
  };
  const sequenceOf = (
    segments: readonly SeatedHugSegment[],
    spacingCm?: number,
    options?: { positiveAffinity?: boolean; allowFail?: boolean },
  ): SeatedHugClip => ({
    segments,
    duration: segments.reduce((sum, seg) => sum + seg.duration, 0),
    partnerOnLeft: true,
    spacingCm,
    shiftWeights: deriveShiftWeights(segments),
    ...options,
  });
  const single = (
    pair: readonly [string, string],
    spacingCm?: number,
    options?: { positiveAffinity?: boolean; allowFail?: boolean },
  ): SeatedHugClip => sequenceOf([makeSegment(pair)], spacingCm, options);

  // Snuggle (verified <= 0.1 cm across all 165 bones): start -> {rub, look, nuzzle}* -> stop, plus fail.
  const snuggleStart = makeSegment(seatedSnugglePair('start'));
  const snuggleLook = makeSegment(seatedSnugglePair('look'));
  const snuggleNuzzle = makeSegment(seatedSnugglePair('nuzzle'));
  const snuggleRub = makeSegment(seatedSnugglePair('rub'));
  const snuggleStop = makeSegment(seatedSnugglePair('stop'));
  const snuggleFail = makeSegment(seatedSnugglePair('fail'));

  // Arm stretch (verified 0.0 cm): start -> {breathe, lookAway}* -> succeed, plus standalone fail.
  const armStart = makeSegment(seatedIntimatePair('armStretch_start'));
  const armBreathe = makeSegment(seatedIntimatePair('armStretch_breathe'));
  const armLookAway = makeSegment(seatedIntimatePair('armStretch_lookAway'));
  const armSucceed = makeSegment(seatedIntimatePair('armStretch_succeed'));

  // Hold hands (verified 0.0 cm, spacing 73.4 cm): start -> {breathe, caress}* -> succeed, plus fail.
  const handsStart = makeSegment(seatedIntimatePair('holdHands_start'));
  const handsBreathe = makeSegment(seatedIntimatePair('holdHands_breathe'));
  const handsCaress = makeSegment(seatedIntimatePair('holdHands_caress'));
  const handsSucceed = makeSegment(seatedIntimatePair('holdHands_succeed'));

  // Make out (verified <= 1.3 cm, spacing 75 cm): start -> {breathe, kiss}* -> stop, plus fail.
  const makeOutStart = makeSegment(seatedIntimatePair('makeOut_start'));
  const makeOutBreathe = makeSegment(seatedIntimatePair('makeOut_breathe'));
  const makeOutKiss = makeSegment(seatedIntimatePair('makeOut_kiss'));
  const makeOutStop = makeSegment(seatedIntimatePair('makeOut_stop'));

  // Sectional sofa intimate idle & watch (verified <= 2.5 cm, spacing 100 cm).
  const secToIntimate = makeSegment(sectionalSofaPair('trans_sit_to_intimate'));
  const secToSit = makeSegment(sectionalSofaPair('trans_intimate_to_sit'));
  const secIdleBreathe = makeSegment(sectionalSofaPair('seated_intimate_idle_breathe'));
  const secIdleNudge = makeSegment(sectionalSofaPair('seated_intimate_idle_nudge'));
  const secIdleSigh = makeSegment(sectionalSofaPair('seated_intimate_idle_sigh'));
  const secIdleSmile = makeSegment(sectionalSofaPair('seated_intimate_idle_smile'));
  const secToWatch = makeSegment(sectionalSofaPair('sit_trans_sitIntimate_to_sitIntimateWatch'));
  const secFromWatch = makeSegment(sectionalSofaPair('sit_trans_sitIntimateWatch_to_sitIntimate'));
  const secWatchIdle = makeSegment(sectionalSofaPair('sitIntimateWatch_idleWatch'));
  const secWatchLook = makeSegment(sectionalSofaPair('sitIntimateWatch_idleLookAtEachother'));
  const secWatchPosture = makeSegment(sectionalSofaPair('sitIntimateWatch_posture'));
  const secWatchReactions = (['cheer', 'cry', 'laugh', 'shocked'] as const).flatMap(kind =>
    (['low01', 'high01'] as const).map(level => makeSegment(sectionalSofaPair(`sitIntimateWatch_react_${kind}_${level}`))),
  );

  const communityById = new Map(COMMUNITY_SEATED_HUG_SCENES.map(scene => [scene.id, scene]));
  const getCommunity = (id: string) => {
    const scene = communityById.get(id);
    if (!scene) throw new Error(`Scène assise communautaire introuvable : ${id}`);
    return scene;
  };
  const communitySegment = (id: string) => {
    const scene = getCommunity(id);
    return makeSegment(scene.clips, 0, scene.axisContact);
  };
  // Mercuryfoam_Cuddle_LieOnLap4_ASM: GetIn (lap-2) -> Succeed (lap-1 | lap-4 | lap-5).
  const intimateHug = getCommunity('intimate-hug');
  const lapGetIn = communitySegment('mercuryfoam-lap-2');
  const lapSucceed = ['mercuryfoam-lap-1', 'mercuryfoam-lap-4', 'mercuryfoam-lap-5'].map(communitySegment);

  const seated: SeatedHugClip[] = [
    // Snuggle
    sequenceOf([snuggleStart, snuggleRub, snuggleLook, snuggleNuzzle, snuggleStop], SEATED_SNUGGLE_SPACING_CM),
    sequenceOf([snuggleStart, snuggleRub, snuggleLook, snuggleStop], SEATED_SNUGGLE_SPACING_CM),
    sequenceOf([snuggleStart, snuggleRub, snuggleNuzzle, snuggleStop], SEATED_SNUGGLE_SPACING_CM),
    sequenceOf([snuggleFail], SEATED_SNUGGLE_SPACING_CM, { allowFail: true }),
    // Arm stretch (bras autour des épaules)
    sequenceOf([armStart, armBreathe, armLookAway, armSucceed], SEATED_SNUGGLE_SPACING_CM),
    sequenceOf([armStart, armBreathe, armSucceed], SEATED_SNUGGLE_SPACING_CM),
    single(seatedIntimatePair('armStretch_fail'), SEATED_SNUGGLE_SPACING_CM, { allowFail: true }),
    // Hold hands (mains tenues)
    sequenceOf([handsStart, handsBreathe, handsCaress, handsSucceed], SEATED_HOLD_HANDS_SPACING_CM),
    sequenceOf([handsStart, handsCaress, handsSucceed], SEATED_HOLD_HANDS_SPACING_CM),
    single(seatedIntimatePair('holdHands_fail'), SEATED_HOLD_HANDS_SPACING_CM, { allowFail: true }),
    // Intimate idle (complicité côte à côte)
    single(seatedIntimatePair('idle_breathe'), SEATED_SNUGGLE_SPACING_CM),
    single(seatedIntimatePair('idle_nudge'), SEATED_SNUGGLE_SPACING_CM),
    single(seatedIntimatePair('idle_sigh'), SEATED_SNUGGLE_SPACING_CM),
    single(seatedIntimatePair('idle_smile'), SEATED_SNUGGLE_SPACING_CM),
    // Kiss & make out (affinité positive requise)
    single(seatedIntimatePair('kiss_succeed'), SEATED_SNUGGLE_SPACING_CM, { positiveAffinity: true }),
    single(seatedIntimatePair('kiss_fail'), SEATED_SNUGGLE_SPACING_CM, { allowFail: true }),
    sequenceOf([makeOutStart, makeOutKiss, makeOutBreathe, makeOutKiss, makeOutStop], SEATED_SNUGGLE_SPACING_CM, { positiveAffinity: true }),
    sequenceOf([makeOutStart, makeOutKiss, makeOutStop], SEATED_SNUGGLE_SPACING_CM, { positiveAffinity: true }),
    single(seatedIntimatePair('makeOut_fail'), SEATED_SNUGGLE_SPACING_CM, { allowFail: true }),
    // Pillow talk, whisper secret, tickle, massages
    single(seatedIntimatePair('pillowTalk_succeed'), SEATED_SNUGGLE_SPACING_CM, { positiveAffinity: true }),
    single(seatedIntimatePair('pillowTalk_fail'), SEATED_SNUGGLE_SPACING_CM, { allowFail: true }),
    single(seatedIntimatePair('whisperSecret_succeed'), SEATED_SNUGGLE_SPACING_CM),
    single(seatedIntimatePair('whisperSecret_fail'), SEATED_SNUGGLE_SPACING_CM, { allowFail: true }),
    single(seatedIntimatePair('tickle_succeed'), SEATED_SNUGGLE_SPACING_CM, { positiveAffinity: true }),
    single(seatedIntimatePair('tickle_fail'), SEATED_SNUGGLE_SPACING_CM, { allowFail: true }),
    single(seatedIntimatePair('askMassage_succeed'), SEATED_SNUGGLE_SPACING_CM, { positiveAffinity: true }),
    single(seatedIntimatePair('askMassage_fail'), SEATED_SNUGGLE_SPACING_CM, { allowFail: true }),
    single(seatedIntimatePair('giveMassage_succeed'), SEATED_SNUGGLE_SPACING_CM, { positiveAffinity: true }),
    single(seatedIntimatePair('giveMassage_fail'), SEATED_SNUGGLE_SPACING_CM, { allowFail: true }),
    // Sectional sofa intimate idle & watch (100 cm)
    sequenceOf([secToIntimate, secIdleBreathe, secIdleNudge, secIdleSmile, secToSit], SECTIONAL_SOFA_SPACING_CM),
    sequenceOf([secToIntimate, secIdleSigh, secIdleSmile, secToSit], SECTIONAL_SOFA_SPACING_CM),
    sequenceOf([secToIntimate, secToWatch, secWatchIdle, secWatchLook, secFromWatch, secToSit], SECTIONAL_SOFA_SPACING_CM),
    sequenceOf([secToIntimate, secToWatch, secWatchPosture, secFromWatch, secToSit], SECTIONAL_SOFA_SPACING_CM),
    ...secWatchReactions.map(reaction =>
      sequenceOf([secToIntimate, secToWatch, reaction, secWatchLook, secFromWatch, secToSit], SECTIONAL_SOFA_SPACING_CM),
    ),
    // Community seated hugs (Romantic Extensions intimate hug + Mercuryfoam_Cuddle_LieOnLap4_ASM)
    single(intimateHug.clips, intimateHug.spacingCm, { positiveAffinity: intimateHug.positiveAffinity }),
    ...lapSucceed.map(succeed =>
      sequenceOf([lapGetIn, succeed], undefined, { positiveAffinity: true }),
    ),
  ];
  return { standing, seated, standingActions: [...standingClips], seatedActions: [...seatedClips] };
}
