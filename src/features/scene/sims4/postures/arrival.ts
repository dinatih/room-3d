import { MathUtils, Vector3, type AnimationAction, type AnimationClip, type AnimationMixer, type Group, type Object3D } from 'three';
import type { HeartParachuteHandle } from '../../character/HeartParachute';

const FALL_CLIP = 'ff-cobra-jump';
export const SIMS_ARRIVAL_CLIP_URLS = ['/animations/aurig/arrival/anim_ff_cobra_jump.aurig.glb'];
const DESCENT_SECONDS = 6; // Contact au sol de ff-cobra-jump à ~6 s ; relevage jusqu'à 7 s
const DESCENT_SPEED = 400; // cm/s : vitesse constante de descente en parachute (~4 m/s)
const DROP_HEIGHT = DESCENT_SPEED * DESCENT_SECONDS; // cm au-dessus du point de spawn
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

export function bindSimsArrival(
  mixer: AnimationMixer,
  idle: AnimationAction,
  rig: Object3D,
  body: Group,
  clips: AnimationClip[],
  options?: { parachute?: boolean; endAtLanding?: boolean },
) {
  const useParachute = options?.parachute ?? true;
  const endAtLanding = options?.endAtLanding ?? false;
  const spine = rig.getObjectByName('b__Spine2__');
  if (!spine) throw new Error(`Os d’arrivée manquant pour ${body.name}`);

  const fallClip = clips.find(candidate => candidate.name === FALL_CLIP);
  if (!fallClip) throw new Error(`Clip d’arrivée manquant : ${FALL_CLIP}`);
  const fall = mixer.clipAction(inPlaceClip(fallClip));
  const recoveryEnd = endAtLanding ? DESCENT_SECONDS : fall.getClip().duration;
  const scratch = new Vector3();
  const back = spine.getWorldPosition(new Vector3()).add(
    body.localToWorld(new Vector3(0, 0, -BACK_OFFSET)).sub(body.getWorldPosition(scratch)),
  );
  spine.worldToLocal(back);
  let elapsed = 0;
  let rising = false;
  const pose = (time: number, x: number, y: number, z: number, yaw: number) => {
    const idleWeight = endAtLanding ? 0 : MathUtils.smoothstep(time, recoveryEnd - BLEND_SECONDS, recoveryEnd);
    fall.time = Math.min(time, recoveryEnd);
    fall.setEffectiveWeight(1 - idleWeight);
    idle.setEffectiveWeight(idleWeight);
    mixer.update(0);
    body.rotation.y = yaw;
    const remaining = Math.max(0, DESCENT_SECONDS - time);
    const altitude = y + DROP_HEIGHT * (remaining / DESCENT_SECONDS);
    body.position.set(x, altitude, z);
    body.visible = true;
    body.updateMatrixWorld(true);
  };
  return {
    start() {
      fall.reset().setEffectiveWeight(0).play().paused = true;
    },
    update(delta: number, ground: { x: number; y: number; z: number; rotY: number }, heart: HeartParachuteHandle) {
      const { x, y, z, rotY } = ground;
      const previous = elapsed;
      elapsed += delta;
      if (useParachute && previous < DESCENT_SECONDS && elapsed >= DESCENT_SECONDS) {
        pose(DESCENT_SECONDS, x, y, z, rotY);
        heart.follow(spine.localToWorld(scratch.copy(back)), DESCENT_SECONDS);
        rising = true;
      }
      if (rising) rising = heart.rise(elapsed - DESCENT_SECONDS);
      if (elapsed >= recoveryEnd) {
        if (previous < recoveryEnd) {
          fall.stop();
          idle.setEffectiveWeight(1);
          mixer.update(0);
          body.position.set(x, y, z);
        }
        return false;
      }
      pose(elapsed, x, y, z, rotY);
      if (useParachute && elapsed < DESCENT_SECONDS) heart.follow(spine.localToWorld(scratch.copy(back)), elapsed);
      return true;
    },
    get active() { return elapsed < recoveryEnd || rising; },
    get landed() { return elapsed >= DESCENT_SECONDS; },
    get clip() { return fall.getClip(); },
    get frame() {
      const clip = fall.getClip();
      return { anim: clip.name, animTime: fall.time, animDuration: clip.duration };
    },
  };
}
