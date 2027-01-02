const { it } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { load } = require('../support/load-ts.cjs');
const THREE = require('three');
const { fitBathClip, fitPostureTransition, measureSims4ClipRootTravel, mirrorSims4ClipX, unwrapSlotTransition } = require('../../src/features/scene/animations/postureTransition.ts');
const { BATHTUB, BATH_CLIP_ORIGIN_Z, BATH_CLIP_STAND, BATH_STANDING_POSITION, BATH_STANDING_YAW } = require('../../src/features/scene/bathtubData.ts');
const { SIMS4_HOUSEHOLD } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const { getAurigClipUrl } = require('../../src/features/scene/sims4/assetPaths.ts');
const { postureMotionCurve } = load('src/features/scene/character/walkCadence.ts', {
  three: THREE,
  './animationSerialization': require('../../src/features/scene/character/animationSerialization.ts'),
  '../retargeting/boneResolver': require('../../src/features/scene/retargeting/boneResolver.ts'),
  '../../sims4-comparison/sims4WalkStyles.json': require('../../src/features/sims4-comparison/sims4WalkStyles.json'),
  '../sims4/routing/walkAnimations': require('../../src/features/scene/sims4/routing/walkAnimations.ts'),
  '../sims4/interactions/registry': { isToiletObject: () => false, interactionActivityForSlot: () => undefined },
});
const { turnInPlace } = load('src/features/scene/sims4/routing/avoidance.ts', {
  '../../cameraState': {}, '../../store/useSceneStore': {}, './obstacles': {},
  './geometry': {}, '../duoSessionManager': {}, '@/devLog': {},
});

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
  const { harness } = load('src/features/scene/sims4/autonomy/simController.ts', {}, source => {
    const begin = source.indexOf('  const beginSlotExit =');
    const end = source.indexOf('  const releaseClaimedSlot =', begin);
    const update = source.indexOf("    if (agentStatus === 'TRANSITIONING') {");
    const updateEnd = source.indexOf('    const scenarioLength =', update);
    const entry = source.indexOf('\n', source.indexOf('        if (entering) {')) + 1;
    const entryEnd = source.indexOf('          return state;', entry);
    const align = source.indexOf('        const targetYaw = currentInstruction.rotY ?? target.rotY;', updateEnd);
    assert(align > updateEnd && align < entry);
    assert(begin > 0 && end > begin && update > end && updateEnd > update);
    return `export function harness(exitAnimation, lounge = false, turnInPlace) {
      const state = { x: 225, y: 0, z: -80, rotY: -Math.PI / 2, animation: 'sitting-idle', seatOffset: { x: 45, z: 0 } };
      const postureDistances = new Map([['sit-to-stand', 45]]);
      const postureCurves = new Map(lounge ? [['stand-to-sit', () => 1], ['sit-to-stand', () => 0]] : []);
      const postureYawOffsets = new Map(lounge ? [['stand-to-sit', Math.PI]] : []);
      const cachedCoords = { exitAnimation, approach: { x: 225, z: -80 }, owner: 'sofa-garden-east' };
      let agentStatus = 'INTERACTING', postureTransition = null, animationPlayback = null;
      const resolveAnimationId = id => id;
      ${source.slice(begin, end)}
      return { begin: beginSlotExit, state, status: () => agentStatus,
        enter(dt = 1 / 60) {
          const position = { x: state.x, z: state.z }, currentInstruction = { type: 'USE_OBJECT' };
          const target = { entryAnimation: 'stand-to-sit', anim: 'sitting-idle', tx: 270, tz: -80, owner: cachedCoords.owner, rotY: -Math.PI / 2 };
          const entering = true, moved = 0, ROT_SPEED = 5, NAVIGATION_WAIT_ANIMATION = 'idle';
          agentStatus = 'MOVING';
          ${source.slice(align, entryEnd)}
          }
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
  const seat = harness('sit-to-stand', false, turnInPlace);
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

  const lounge = harness('sit-to-stand', true, turnInPlace);
  lounge.begin();
  lounge.tick(1, true);
  const exitYaw = lounge.state.rotY;
  const dt = 1 / 60;
  const frames = Math.ceil(Math.PI / (5 * dt));
  for (let frame = 1; frame < frames; frame++) {
    lounge.enter(dt);
    assert.equal(lounge.status(), 'MOVING');
    assert.equal(lounge.state.animation, 'idle');
    assert.equal(lounge.state.x, 225);
    assert.equal(lounge.state.z, -80);
    assert.ok(Math.abs(lounge.state.rotY - (exitYaw + frame * 5 * dt)) < 1e-10);
  }
  lounge.enter(dt);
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

it('reflète le mouvement des sourcils dans le repère de leur parent CAS', () => {
  const rig = new THREE.Group();
  for (const [side, x] of [['L', 0.036], ['R', -0.036]]) {
    const eyeArea = new THREE.Bone();
    eyeArea.name = `b__CAS_${side}_EyeArea__`;
    eyeArea.position.x = x;
    const brow = new THREE.Bone();
    brow.name = `b__${side}_MidBrow__`;
    brow.position.y = 0.024;
    eyeArea.add(brow);
    rig.add(eyeArea);
  }
  const clip = new THREE.AnimationClip('lounge-brows', 1, [
    new THREE.VectorKeyframeTrack('b__L_MidBrow__.position', [0, 1], [0, 0.024, 0, 0.005, 0.031, 0]),
    new THREE.VectorKeyframeTrack('b__R_MidBrow__.position', [0, 1], [0, 0.024, 0, 0, 0.024, 0]),
  ]);
  const mirrored = mirrorSims4ClipX(clip, rig);
  const left = mirrored.tracks.find(track => track.name === 'b__L_MidBrow__.position');
  const right = mirrored.tracks.find(track => track.name === 'b__R_MidBrow__.position');
  assert.ok(new THREE.Vector3().fromArray(left.values, 3).distanceTo(new THREE.Vector3(0, 0.024, 0)) < 1e-6);
  assert.ok(new THREE.Vector3().fromArray(right.values, 3).distanceTo(new THREE.Vector3(-0.005, 0.031, 0)) < 1e-6);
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
  const unwrapped = unwrapSlotTransition(entry, 'entry');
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

it('enjambe le grand côté de la baignoire et raccorde les poses du bain', async () => {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  const bath = SIMS4_HOUSEHOLD.bath;
  const clips = await Promise.all(bath.map(async name => {
    const bytes = await readFile(`public${getAurigClipUrl(name)}`);
    const { animations } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    return animations[0];
  }));
  const up = new THREE.Vector3(0, 1, 0);
  const standing = new THREE.Vector3(...BATH_STANDING_POSITION);
  const inTubFrame = point => point.applyAxisAngle(up, BATH_STANDING_YAW).multiplyScalar(100).add(standing);
  const last = clips.length - 1;
  const fixed = clips.map((clip, i) => fitBathClip(clip, i === 0 ? 'entry' : i === last ? 'exit' : undefined));
  const roots = fixed.map(clip => clip.tracks.find(track => track.name === 'b__ROOT_bind__.position').values);
  const start = inTubFrame(new THREE.Vector3().fromArray(roots[0]));
  const end = inTubFrame(new THREE.Vector3().fromArray(roots[last], roots[last].length - 3));
  assert.ok(start.x < -BATHTUB.width / 2 && Math.abs(start.z) < BATHTUB.length / 2);
  assert.ok(Math.hypot(start.x - end.x, start.z - end.z) < 0.1);
  for (const [index, root] of roots.entries()) {
    const quats = fixed[index].tracks.find(track => track.name === 'b__ROOT_bind__.quaternion').values;
    for (let frame = 3; frame < root.length; frame += 3) {
      assert.ok(new THREE.Vector3().fromArray(root, frame).distanceTo(new THREE.Vector3().fromArray(root, frame - 3)) < 0.11);
    }
    for (let frame = 4; frame < quats.length; frame += 4) {
      assert.ok(new THREE.Quaternion().fromArray(quats, frame).angleTo(new THREE.Quaternion().fromArray(quats, frame - 4)) < 0.12);
    }
    if (index === last) continue;
    const seated = inTubFrame(new THREE.Vector3().fromArray(root, root.length - 3));
    const source = clips[index].tracks.find(track => track.name === 'b__ROOT_bind__.position').values;
    const original = new THREE.Vector3().fromArray(source, source.length - 3).multiplyScalar(100);
    original.z += BATH_CLIP_ORIGIN_Z;
    original.applyAxisAngle(up, BATH_STANDING_YAW - BATH_CLIP_STAND.yaw);
    assert.ok(seated.distanceTo(original) < 0.1, 'La pose reste calée par rapport au rebord');
    const next = inTubFrame(new THREE.Vector3().fromArray(roots[index + 1]));
    const isSoakSwitch = /soakBath/i.test(clips[index].name) !== /soakBath/i.test(clips[index + 1].name);
    // EA authors soakBath with a ~4.4 cm posture offset relative to takeBath; intra-group seams stay < 0.2 cm.
    assert.ok(seated.distanceTo(next) < (isSoakSwitch ? 5 : 0.2), `Écart de raccord ${clips[index].name} -> ${clips[index + 1].name}: ${seated.distanceTo(next).toFixed(3)} cm`);
  }
});
