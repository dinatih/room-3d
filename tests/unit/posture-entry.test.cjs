const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const THREE = require('three');
const { fitPostureTransition, measureSims4ClipRootTravel, mirrorSims4ClipX, unwrapLoungeTransition } = require('../../src/features/scene/animations/postureTransition.ts');
const { postureMotionCurve } = require('../../src/features/scene/character/walkCadence.ts');

it('ajuste la descente du bassin de la pose debout actuelle à la pose assise sans modifier le clip partagé', () => {
  const hips = new THREE.Object3D();
  new THREE.Group().add(hips);
  hips.name = 'Hips'; hips.position.set(0, 100, 0);
  const source = new THREE.AnimationClip('entry', 2, [new THREE.VectorKeyframeTrack('Hips.position', [0, 1, 2], [0, 90, 0, 0, 70, -10, 0, 50, -20])]);
  const seated = new THREE.AnimationClip('seated', 1, [new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 45, 0, 0, 45, 0])]);
  const fitted = fitPostureTransition(source, hips, seated).tracks[0];
  assert.deepEqual([...fitted.values.slice(0, 3)], [0, 100, 0]);
  assert.deepEqual([...fitted.values.slice(-3)], [0, 45, 0]);
  assert.ok(fitted.values[4] < 100 && fitted.values[4] > 45);
  assert.deepEqual([...source.tracks[0].values.slice(-3)], [0, 50, -20]);
});

it('laisse le déplacement au sol à la navigation même avec un bassin dans un repère tourné', () => {
  const parent = new THREE.Group(), hips = new THREE.Object3D();
  parent.rotation.x = -Math.PI / 2;
  parent.add(hips); parent.updateMatrixWorld(true);
  hips.name = 'Hips'; hips.position.set(0, 0, 100);
  const source = new THREE.AnimationClip('entry', 2, [new THREE.VectorKeyframeTrack('Hips.position', [0, 1, 2], [0, 0, 100, 12, -30, 70, 5, -60, 50])]);
  const seated = new THREE.AnimationClip('seated', 1, [new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 0, 45, 0, 0, 45])]);
  const fitted = fitPostureTransition(source, hips, seated).tracks[0];
  assert(Math.abs(fitted.values[3]) < 1e-6, 'Aucun déport latéral du bassin');
  assert(Math.abs(fitted.values[4]) < 1e-6, 'Aucun recul ajouté au trajet');
  assert.equal(fitted.values[5], 67.5, 'La descente verticale originale est conservée');
  assert.deepEqual([...source.tracks[0].values.slice(3, 6)], [12, -30, 70]);
});

it('applique l’ancrage du siège dès la première image et attend la fin réelle du relèvement', () => {
  const { harness } = load('src/features/scene/ai/agentController.ts', {}, source => {
    const begin = source.indexOf('  const beginSlotExit =');
    const end = source.indexOf('  const releaseClaimedSlot =', begin);
    const update = source.indexOf("    if (agentStatus === 'TRANSITIONING') {");
    const updateEnd = source.indexOf('    const scenarioLength =', update);
    const entry = source.indexOf('\n', source.indexOf('        if (entering) {')) + 1;
    const entryEnd = source.indexOf('          return state;', entry);
    assert(begin > 0 && end > begin && update > end && updateEnd > update);
    return `export function harness(exitAnimation, lounge = false) {
      const state = { x: 225, y: 0, z: -80, rotY: -Math.PI / 2, animation: 'sitting-idle', seatOffset: { x: 45, z: 0 } };
      const postureDistances = new Map([['sit-to-stand', 45]]);
      const postureCurves = new Map(lounge ? [['stand-to-sit', () => 1], ['sit-to-stand', () => 0]] : []);
      const cachedCoords = { exitAnimation, approach: { x: 225, z: -80 }, owner: 'sofa-garden-east' };
      let agentStatus = 'INTERACTING', postureTransition = null, animationPlayback = null;
      const resolveAnimationId = id => id;
      ${source.slice(begin, end)}
      return { begin: beginSlotExit, state, status: () => agentStatus,
        enter() {
          const position = { x: state.x, z: state.z }, currentInstruction = {};
          const target = { entryAnimation: 'stand-to-sit', anim: 'sitting-idle', tx: 270, tz: -80, owner: cachedCoords.owner };
          ${source.slice(entry, entryEnd)}
        },
        tick(progress, finished = false) {
          animationPlayback = { animation: postureTransition.animation, progress, finished };
          ${source.slice(update, updateEnd)}
        }
      };
    }`;
  });
  const plain = harness(undefined);
  assert.equal(plain.begin(), false);
  assert.equal(plain.status(), 'INTERACTING');
  const seat = harness('sit-to-stand');
  assert.equal(seat.begin(), true);
  assert.equal(seat.begin(), false, 'Do not restart a running exit');
  seat.tick(0.5);
  assert.equal(seat.state.x, 225);
  assert.deepEqual(seat.state.seatOffset, { x: 22.5, z: 0 });
  assert.equal(seat.status(), 'TRANSITIONING');
  seat.tick(1);
  assert.equal(seat.status(), 'TRANSITIONING', 'Elapsed progress alone cannot complete playback');
  seat.tick(1, true);
  assert.equal(seat.state.x, 225);
  assert.equal(seat.state.z, -80);
  assert.equal(seat.state.seatOffset, undefined);
  assert.equal(seat.state.animation, 'idle');
  assert.equal(seat.status(), 'IDLE');
  seat.enter();
  assert.equal(seat.state.seatOffset?.x ?? 0, 0);
  seat.tick(1, true);
  assert.equal(seat.status(), 'MOVING', 'L’arrivée doit poursuivre USE_OBJECT sans repasser par l’attente debout');
  assert.equal(seat.state.animation, 'sitting-idle');

  const lounge = harness('sit-to-stand', true);
  lounge.begin();
  lounge.tick(1, true);
  lounge.enter();
  assert.equal(lounge.state.animation, 'stand-to-sit');
  assert.equal(lounge.status(), 'TRANSITIONING');
  assert.deepEqual(lounge.state.seatOffset, { x: 45, z: 0 }, 'Le clip lounge déplace déjà le corps dès sa première image');
  lounge.tick(0);
  assert.deepEqual(lounge.state.seatOffset, { x: 45, z: 0 });
});

it('supprime le saut de repère Sims 4 dans la courbe et la rotation de posture', () => {
  // Simulate a 30fps Sims 4 sitting transition with a +0.56 m origin jump at frame 2 -> 3
  const times = [0, 1 / 30, 2 / 30, 3 / 30, 4 / 30];
  const sitClip = new THREE.AnimationClip('sit', 4 / 30, [
    new THREE.VectorKeyframeTrack('b__ROOT_bind__.position', times, [
      0, 1.0, -0.10,
      0, 0.85, -0.18,
      0, 0.65, -0.27,
      0, 0.57, 0.29,
      0, 0.56, 0.26,
    ]),
  ]);
  const curve = postureMotionCurve(sitClip);
  assert(curve, 'Une courbe continue doit être extraite malgré le saut d’origine');
  assert.equal(curve(0), 0);
  assert(curve(0.25) > 0.2 && curve(0.25) < 0.5, `progression intermédiaire continue attendue, reçu ${curve(0.25)}`);
  assert(curve(0.5) > 0.6 && curve(0.5) < 0.9, `pas de blocage à 0 avant le saut, reçu ${curve(0.5)}`);
  assert(curve(0.75) - curve(0.5) < 0.35, 'pas de téléportation 0->1 sur une frame');
  assert(Math.abs(curve(1) - 1) < 1e-6);

  const hips = new THREE.Object3D();
  new THREE.Group().add(hips);
  hips.name = 'b__ROOT_bind__';
  hips.position.set(0, 1, 0);
  const q0 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0);
  const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 6);
  const q2 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 3);
  const q3 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const lounge = new THREE.AnimationClip('lounge', 3 / 30, [
    new THREE.VectorKeyframeTrack('b__ROOT_bind__.position', [0, 1 / 30, 2 / 30, 3 / 30], [0, 1, 0, 0, 0.7, 0.2, 0, 0.45, -0.1, 0, 0.4, -0.4]),
    new THREE.QuaternionKeyframeTrack('b__ROOT_bind__.quaternion', [0, 1 / 30, 2 / 30, 3 / 30], [...q0.toArray(), ...q1.toArray(), ...q2.toArray(), ...q3.toArray()]),
  ]);
  const idle = new THREE.AnimationClip('idle', 1, [new THREE.VectorKeyframeTrack('b__ROOT_bind__.position', [0, 1], [0, 0.4, 0, 0, 0.4, 0])]);
  const fittedQuat = fitPostureTransition(lounge, hips, idle).tracks.find(t => t.name === 'b__ROOT_bind__.quaternion');
  const f1 = new THREE.Quaternion().fromArray(fittedQuat.values, 4);
  const f2 = new THREE.Quaternion().fromArray(fittedQuat.values, 8);
  assert(f1.angleTo(f2) < 0.7, `le saut de rotation de 90° doit être lissé (reçu ${f1.angleTo(f2).toFixed(3)} rad)`);
});

it('conserve le trajet final du clip lors du miroir X même au temps clip.duration', () => {
  const rig = new THREE.Group();
  const root = new THREE.Object3D();
  root.name = 'b__ROOT_bind__';
  rig.add(root);
  const clip = new THREE.AnimationClip('lounge-mirror', 1, [
    new THREE.VectorKeyframeTrack('b__ROOT_bind__.position', [0, 0.5, 1], [0.05, 1.0, 0, 0.02, 0.7, -0.22, 0, 0.4, -0.44]),
  ]);
  const mirrored = mirrorSims4ClipX(clip, rig);
  assert(Math.abs(measureSims4ClipRootTravel(mirrored) - measureSims4ClipRootTravel(clip)) < 1e-5);
});

it('supprime le saut de repère position+rotation des transitions lounge', () => {
  const up = new THREE.Vector3(0, 1, 0);
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion().setFromAxisAngle(up, -0.4);
  const q2 = new THREE.Quaternion().setFromAxisAngle(up, -0.8);
  const q3 = new THREE.Quaternion().setFromAxisAngle(up, -0.8 + Math.PI / 2);
  const q4 = new THREE.Quaternion();
  // Frame 2->3 simulates the Sims 4 +90° ChangeParent cut with a ~0.82m position teleport.
  const entry = new THREE.AnimationClip('lounge-entry', 4 / 30, [
    new THREE.VectorKeyframeTrack('b__ROOT_bind__.position', [0, 1 / 30, 2 / 30, 3 / 30, 4 / 30], [
      0, 1.0, 0,
      -0.06, 0.72, 0.34,
      -0.12, 0.42, 0.68,
      0.02, 0.43, -0.13,
      0, 0.40, -0.44,
    ]),
    new THREE.QuaternionKeyframeTrack('b__ROOT_bind__.quaternion', [0, 1 / 30, 2 / 30, 3 / 30, 4 / 30], [
      ...q0.toArray(), ...q1.toArray(), ...q2.toArray(), ...q3.toArray(), ...q4.toArray(),
    ]),
  ]);
  const unwrapped = unwrapLoungeTransition(entry, 'entry');
  const pos = unwrapped.tracks.find(t => t.name === 'b__ROOT_bind__.position');
  const quat = unwrapped.tracks.find(t => t.name === 'b__ROOT_bind__.quaternion');
  const p2 = new THREE.Vector3().fromArray(pos.values, 6);
  const p3 = new THREE.Vector3().fromArray(pos.values, 9);
  const f2 = new THREE.Quaternion().fromArray(quat.values, 8);
  const f3 = new THREE.Quaternion().fromArray(quat.values, 12);
  assert(p2.distanceTo(p3) < 0.05, `saut horizontal attendu supprimé, reçu ${p2.distanceTo(p3).toFixed(3)} m`);
  assert(f2.angleTo(f3) < 0.05, `saut angulaire attendu supprimé, reçu ${f2.angleTo(f3).toFixed(3)} rad`);
  const hips = new THREE.Object3D();
  new THREE.Group().add(hips);
  hips.name = 'b__ROOT_bind__';
  hips.position.set(0, 1.0, 0);
  const loungePose = new THREE.AnimationClip('lounge-idle', 1, [new THREE.VectorKeyframeTrack('b__ROOT_bind__.position', [0, 1], [0, 0.40, -0.44, 0, 0.40, -0.44])]);
  const fitted = fitPostureTransition(unwrapped, hips, loungePose, hips.position, true);
  const fittedPos = fitted.tracks.find(t => t.name === 'b__ROOT_bind__.position');
  assert(Math.hypot(fittedPos.values[0], fittedPos.values[2]) > 0.6, `preserveHorizontal doit conserver le départ approche (reçu ${fittedPos.values[0]}, ${fittedPos.values[2]})`);
});
