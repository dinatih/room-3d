import { MathUtils, Vector3, type AnimationAction, type AnimationClip, type AnimationMixer, type Group, type Object3D } from 'three';
import { getSims4CacheAurigUrl } from '../../sims4-comparison/sims4Types';
import type { HeartParachuteHandle } from './HeartParachute';

const ARRIVAL_CLIP = 'a2o_climbingRoute_climbUp_fail_landOnFeet_x';
export const SIMS_ARRIVAL_CLIP_URL = getSims4CacheAurigUrl(ARRIVAL_CLIP);
const DESCENT_SECONDS = 6;
const DROP_HEIGHT = 2500; // cm au-dessus du point de spawn
const BACK_OFFSET = 12; // cm derrière l’os du haut du torse
const BLEND_SECONDS = 0.3;
// Repères mesurés dans le clip à 30 i/s : lâcher, début de chute, appui, flexion.
const AIR_START = 63 / 30;
const FALL_START = 67 / 30;
const TOUCHDOWN = 78 / 30;
const CROUCH = 84 / 30;
const FALL_SECONDS = TOUCHDOWN - FALL_START;
const RECOVERY_END = DESCENT_SECONDS + CROUCH - TOUCHDOWN;

const localClips = new WeakMap<AnimationClip, AnimationClip>();
function inPlaceClip(clip: AnimationClip) {
  const cached = localClips.get(clip);
  if (cached) return cached;
  const local = clip.clone();
  const root = local.tracks.find(track => track.name === 'b__ROOT_bind__.position');
  if (!root || local.duration < CROUCH) throw new Error(`Pistes d’arrivée incomplètes pour ${clip.name}`);
  // Le bassin conserve son mouvement vertical. Le point de spawn fixe l’axe XZ.
  for (let i = 0; i < root.values.length; i += 3) {
    root.values[i] = 0;
    root.values[i + 2] = 0;
  }
  localClips.set(clip, local);
  return local;
}

export function bindSimsArrival(mixer: AnimationMixer, idle: AnimationAction, rig: Object3D, body: Group, clips: AnimationClip[]) {
  const clip = clips.find(candidate => candidate.name === ARRIVAL_CLIP);
  const spine = rig.getObjectByName('b__Spine2__');
  const leftToe = rig.getObjectByName('b__L_Toe__');
  const rightToe = rig.getObjectByName('b__R_Toe__');
  if (!clip || !spine || !leftToe || !rightToe) throw new Error(`Clip ou os d’arrivée manquants pour ${body.name}`);

  const action = mixer.clipAction(inPlaceClip(clip));
  const scratch = new Vector3();
  const back = spine.getWorldPosition(new Vector3()).add(
    body.localToWorld(new Vector3(0, 0, -BACK_OFFSET)).sub(body.getWorldPosition(scratch)),
  );
  spine.worldToLocal(back);
  const lowestToe = () => Math.min(leftToe.getWorldPosition(scratch).y, rightToe.getWorldPosition(scratch).y);
  let neutralToeY = 0;
  let touchdownToeY = 0;
  let elapsed = 0;
  let rising = false;
  const pose = (time: number, x: number, y: number, z: number, yaw: number) => {
    const remaining = DESCENT_SECONDS - time;
    if (remaining > FALL_SECONDS) {
      action.time = MathUtils.lerp(AIR_START, FALL_START, time / (DESCENT_SECONDS - FALL_SECONDS));
    } else {
      action.time = Math.min(CROUCH, TOUCHDOWN - remaining);
    }
    const blend = MathUtils.smoothstep(time, RECOVERY_END, RECOVERY_END + BLEND_SECONDS);
    idle.setEffectiveWeight(blend);
    action.setEffectiveWeight(1 - blend);
    mixer.update(0);
    body.rotation.y = yaw;
    const altitude = y + DROP_HEIGHT * (Math.max(0, remaining) / DESCENT_SECONDS) ** 3;
    body.position.set(x, altitude, z);
    // Garde la chute verticale du clip en l’air et stabilise l’appui une fois au sol.
    const toeY = remaining > 0 ? touchdownToeY : lowestToe() - altitude;
    body.position.y += neutralToeY - toeY;
    body.visible = true;
  };
  return {
    start() {
      mixer.update(0);
      neutralToeY = lowestToe() - body.getWorldPosition(scratch).y;
      action.reset().play().paused = true;
      idle.setEffectiveWeight(0);
      action.time = TOUCHDOWN;
      mixer.update(0);
      touchdownToeY = lowestToe() - body.getWorldPosition(scratch).y;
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
      const done = RECOVERY_END + BLEND_SECONDS;
      if (elapsed >= done) {
        if (previous < done) {
          action.stop();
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
    get active() { return elapsed < RECOVERY_END + BLEND_SECONDS || rising; },
    get landed() { return elapsed >= DESCENT_SECONDS; },
    get frame() { return { anim: clip.name, animTime: action.time }; },
  };
}
