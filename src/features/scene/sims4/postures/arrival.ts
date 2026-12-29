import { MathUtils, Vector3, type AnimationAction, type AnimationClip, type AnimationMixer, type Group, type Object3D } from 'three';
import type { HeartParachuteHandle } from '../../character/HeartParachute';

const ARRIVAL_CLIPS = ['falling', 'falling-idle', 'pistol-kneel-to-stand'] as const;
export const SIMS_ARRIVAL_CLIP_URLS = ARRIVAL_CLIPS.map(name => `/animations/aurig/arrival/${name}.aurig.glb`);
const DESCENT_SECONDS = 6;
const FALLING_IDLE_START = DESCENT_SECONDS / 2;
const DROP_HEIGHT = 2500; // cm au-dessus du point de spawn
const BACK_OFFSET = 12; // cm derrière l’os du haut du torse
const BLEND_SECONDS = 0.3;

const localClips = new WeakMap<AnimationClip, AnimationClip>();
function inPlaceClip(clip: AnimationClip) {
  const cached = localClips.get(clip);
  if (cached) return cached;
  const local = clip.clone();
  const root = local.tracks.find(track => track.name === 'b__ROOT_bind__.position');
  if (!root || local.duration <= 0) throw new Error(`Pistes d’arrivée incomplètes pour ${clip.name}`);
  // Le bassin conserve son mouvement vertical. Le point de spawn fixe l’axe XZ.
  for (let i = 0; i < root.values.length; i += 3) {
    root.values[i] = 0;
    root.values[i + 2] = 0;
  }
  localClips.set(clip, local);
  return local;
}

export function bindSimsArrival(mixer: AnimationMixer, idle: AnimationAction, rig: Object3D, body: Group, clips: AnimationClip[]) {
  const spine = rig.getObjectByName('b__Spine2__');
  const leftToe = rig.getObjectByName('b__L_Toe__');
  const rightToe = rig.getObjectByName('b__R_Toe__');
  if (!spine || !leftToe || !rightToe) throw new Error(`Os d’arrivée manquants pour ${body.name}`);

  const [fall, fallIdle, land] = ARRIVAL_CLIPS.map(name => {
    const clip = clips.find(candidate => candidate.name === name);
    if (!clip) throw new Error(`Clip d’arrivée manquant : ${name}`);
    return mixer.clipAction(inPlaceClip(clip));
  });
  const actions = [fall, fallIdle, land];
  const landingDuration = land.getClip().duration;
  const recoveryEnd = DESCENT_SECONDS + landingDuration;
  const scratch = new Vector3();
  const back = spine.getWorldPosition(new Vector3()).add(
    body.localToWorld(new Vector3(0, 0, -BACK_OFFSET)).sub(body.getWorldPosition(scratch)),
  );
  spine.worldToLocal(back);
  const lowestToe = () => Math.min(leftToe.getWorldPosition(scratch).y, rightToe.getWorldPosition(scratch).y);
  let neutralToeY = 0;
  let elapsed = 0;
  let rising = false;
  let active = fall;
  const pose = (time: number, x: number, y: number, z: number, yaw: number) => {
    const fallingIdleWeight = MathUtils.smoothstep(time, FALLING_IDLE_START, FALLING_IDLE_START + BLEND_SECONDS);
    const landingWeight = MathUtils.smoothstep(time, DESCENT_SECONDS, DESCENT_SECONDS + BLEND_SECONDS);
    const idleWeight = MathUtils.smoothstep(time, recoveryEnd - BLEND_SECONDS, recoveryEnd);
    fall.time = Math.min(time, fall.getClip().duration);
    fallIdle.time = Math.max(0, time - FALLING_IDLE_START) % fallIdle.getClip().duration;
    land.time = Math.min(Math.max(0, time - DESCENT_SECONDS), landingDuration);
    fall.setEffectiveWeight(1 - fallingIdleWeight);
    fallIdle.setEffectiveWeight(fallingIdleWeight * (1 - landingWeight));
    land.setEffectiveWeight(landingWeight * (1 - idleWeight));
    idle.setEffectiveWeight(idleWeight);
    active = time >= DESCENT_SECONDS ? land : time >= FALLING_IDLE_START ? fallIdle : fall;
    mixer.update(0);
    body.rotation.y = yaw;
    const remaining = Math.max(0, DESCENT_SECONDS - time);
    const altitude = y + DROP_HEIGHT * (remaining / DESCENT_SECONDS) ** 3;
    body.position.set(x, altitude, z);
    body.position.y += altitude + neutralToeY - lowestToe();
    body.visible = true;
  };
  return {
    start() {
      mixer.update(0);
      neutralToeY = lowestToe() - body.getWorldPosition(scratch).y;
      for (const action of actions) {
        action.reset().setEffectiveWeight(0).play().paused = true;
      }
    },
    update(delta: number, ground: { x: number; y: number; z: number; rotY: number }, heart: HeartParachuteHandle) {
      const { x, y, z, rotY } = ground;
      const previous = elapsed;
      elapsed += delta;
      if (previous < DESCENT_SECONDS && elapsed >= DESCENT_SECONDS) {
        pose(DESCENT_SECONDS, x, y, z, rotY);
        heart.follow(spine.localToWorld(scratch.copy(back)), DESCENT_SECONDS);
        rising = true;
      }
      if (rising) rising = heart.rise(elapsed - DESCENT_SECONDS);
      if (elapsed >= recoveryEnd) {
        if (previous < recoveryEnd) {
          for (const action of actions) action.stop();
          idle.setEffectiveWeight(1);
          mixer.update(0);
          body.position.set(x, y, z);
        }
        return false;
      }
      pose(elapsed, x, y, z, rotY);
      if (elapsed < DESCENT_SECONDS) heart.follow(spine.localToWorld(scratch.copy(back)), elapsed);
      return true;
    },
    get active() { return elapsed < recoveryEnd || rising; },
    get landed() { return elapsed >= DESCENT_SECONDS; },
    get clip() { return active.getClip(); },
    get frame() {
      const clip = active.getClip();
      return { anim: clip.name, animTime: active.time, animDuration: clip.duration };
    },
  };
}
