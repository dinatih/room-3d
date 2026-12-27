const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load } = require('../support/load-ts.cjs');
const THREE = require('three');
const { getWalkCycleSpeed, selectSimsWalkStyleName, SIM_SIGNATURE_WALKS, SIMS_PEE_WALK, SIMS_WALK_STYLES, walkTimeScale } = load('src/features/scene/character/walkCadence.ts', {
  three: THREE,
  './animationSerialization': require('../../src/features/scene/character/animationSerialization.ts'),
  '../retargeting/boneResolver': require('../../src/features/scene/retargeting/boneResolver.ts'),
  '../../sims4-comparison/sims4WalkStyles.json': require('../../src/features/sims4-comparison/sims4WalkStyles.json'),
  '../sims4/routing/walkAnimations': require('../../src/features/scene/sims4/routing/walkAnimations.ts'),
  '../sims4/interactions/registry': {
    isToiletObject: id => id === 'toilet' || id === 'eglantine-toilet',
    interactionActivityForSlot: (objId, slotId) => {
      if (objId === 'cuisine-group' && slotId === 'wash-dishes') return 'dishes';
      if (objId === 'vasque-sdb' && slotId === 'brush-teeth') return 'teeth';
      return undefined;
    },
  },
});

it('inclut les 32 styles de marche bipèdes uniques Sims 4', () => {
  assert.equal(SIMS_WALK_STYLES.length, 32);
  for (const name of [
    'walk-cycle-power', 'walk-cycle-power-2', 'walk-cycle-sad', 'walk-cycle-angry',
    'walk-cycle-butler', 'walk-cycle-patient', 'walk-cycle-dramatic', 'walk-cycle-trudge',
    'a_CAS_loco_walk_goofy_medium_x', 'a_CAS_loco_walk_sleepy_medium_x',
    'a_CAS_loco_male_walk_x', 'a_loco_blizzard_default_walk_medium_x',
  ]) {
    assert(SIMS_WALK_STYLES.includes(name), `Style manquant : ${name}`);
  }
});

it('choisit une démarche réaliste et cohérente, sans exception pipi pour un passage normal aux toilettes', () => {
  for (const clip of Object.values(SIM_SIGNATURE_WALKS)) {
    assert(SIMS_WALK_STYLES.includes(clip), `Style signature absent de sims4WalkStyles.json : ${clip}`);
  }
  assert.equal(SIM_SIGNATURE_WALKS.dinatih, 'a_CAS_loco_walk_masculine_medium_x');
  assert.equal(SIM_SIGNATURE_WALKS['lgbta-sim'], 'a_CAS_loco_walk_goofy_medium_x');
  assert.equal(SIM_SIGNATURE_WALKS['rosanna-sim'], 'walk-cycle-patient');
  assert.equal(SIM_SIGNATURE_WALKS['romana-sim'], 'walk-cycle-butler');
  const base = { emotion: 'fine', energy: 50, urgentBladder: false, exhausted: false, angry: false, sad: false, seekingShelter: false, snowing: false, yogaActive: false, traits: [] };
  const toiletStep = { type: 'MOVE_TO', objectId: 'toilet', slotId: 'use' };
  // Passage normal aux toilettes : garde la démarche personnelle (pas de marche pipi forcée).
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'dinatih', step: toiletStep }), 'a_CAS_loco_walk_masculine_medium_x');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', step: toiletStep }), 'a_CAS_loco_female_walk_x');
  // Vessie vraiment urgente : déclenche la marche pressée.
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', step: toiletStep, urgentBladder: true }), SIMS_PEE_WALK);
  // Contextes et humeurs.
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'dinatih', exhausted: true }), 'a_CAS_loco_walk_sleepy_medium_x');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', angry: true }), 'walk-cycle-angry');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', sad: true }), 'walk-cycle-sad');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', emotion: 'uncomfortable', energy: 20 }), 'a_loco_default_walk_fullCycle_short_x');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', emotion: 'uncomfortable', energy: -20 }), 'walk-cycle-trudge');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', seekingShelter: true }), 'a_CAS_loco_walk_energetic_medium_x');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', seekingShelter: true, snowing: true }), 'a_loco_blizzard_default_walk_medium_x');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', yogaActive: true }), 'walk-cycle-focused');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', step: { type: 'MOVE_TO', objectId: 'cuisine-group', slotId: 'wash-dishes' } }), 'walk-cycle-focused');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'dinatih', emotion: 'energized', traits: ['active'] }), 'a_CAS_loco_walk_energetic_medium_x');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'lucia-sim', emotion: 'energized', traits: ['active'] }), 'walk-cycle-power');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'sandra-sim', emotion: 'energized', traits: ['active'] }), 'walk-cycle-power-2');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'dinatih', emotion: 'happy' }), 'a_CAS_loco_walk_confident_medium_x');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'marissa-sim', emotion: 'happy', traits: ['outgoing'] }), 'a_CAS_loco_walk_perky_medium_x');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'lgbta-sim', emotion: 'happy', traits: ['outgoing'] }), 'a_CAS_loco_walk_goofy_medium_x');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'simsa', emotion: 'tense' }), 'walk-cycle-focused');
  assert.equal(selectSimsWalkStyleName({ ...base, actorId: 'sara-sim', emotion: 'tense' }), 'walk-cycle-dramatic');
});

function fixture(scale = 1) {
  const rig = new THREE.Group();
  rig.scale.setScalar(scale);
  for (const [name, y] of [['LeftFoot', 0], ['RightFoot', 10]]) {
    const foot = new THREE.Bone(); foot.name = name; foot.position.y = y; rig.add(foot);
  }
  const clip = new THREE.AnimationClip('walking', 1, [
    new THREE.VectorKeyframeTrack('LeftFoot.position', [0, 0.5, 1], [0, 0, 0, 0, 0, -50, 0, 0, -100]),
    new THREE.VectorKeyframeTrack('RightFoot.position', [0, 0.5, 1], [0, 10, 0, 0, 10, 50, 0, 10, 0]),
  ]);
  return { rig, clip };
}
it('mesure le pied en appui, respecte les proportions et ne modifie pas le personnage', () => {
  for (const scale of [1, 2]) {
    const { rig, clip } = fixture(scale);
    assert.equal(getWalkCycleSpeed(clip, rig), 100 * scale);
    assert.equal(rig.getObjectByName('LeftFoot').position.z, 0);
    assert.equal(getWalkCycleSpeed(clip, rig), 100 * scale);
  }
  assert.equal(getWalkCycleSpeed(new THREE.AnimationClip('idle'), new THREE.Group()), null);
});
it('synchronise la phase avec la distance, quels que soient le FPS et les ralentissements', () => {
  for (const fps of [12, 30, 60, 144]) {
    let phase = 0;
    for (let frame = 0; frame < fps; frame++) {
      const dt = 1 / fps, distance = 75 * dt;
      phase += dt * walkTimeScale(distance, dt, 100);
    }
    assert(Math.abs(phase - 0.75) < 1e-12);
  }
  assert.equal(walkTimeScale(0, 1 / 60, 100), 0);
  assert.equal(walkTimeScale(0, 0, 100), 0);
});
it('calibre les pieds avec un bassin animé et des ancêtres tournés et redimensionnés', () => {
  const { rig, clip } = fixture();
  const pelvis = new THREE.Bone(); pelvis.name = 'Pelvis';
  pelvis.add(...rig.children.slice()); rig.add(pelvis);
  rig.rotation.y = Math.PI / 3; rig.scale.set(2, 3, 4); rig.position.set(100, 10, 50);
  clip.tracks.push(new THREE.VectorKeyframeTrack('Pelvis.position', [0, 1], [0, 0, 0, 0, 0, 20]));
  assert(Math.abs(getWalkCycleSpeed(clip, rig) - 160) < 1e-10);
  assert.equal(pelvis.position.z, 0, 'La calibration ne modifie pas la pose affichée');
});
it('mesure les avant-pieds plutôt que les chevilles pendant le déroulé du pied', () => {
  const { rig, clip } = fixture();
  for (const side of ['Left', 'Right']) {
    const toe = new THREE.Bone();
    toe.name = `${side}ToeBase`;
    rig.add(toe);
    clip.tracks.push(new THREE.VectorKeyframeTrack(`${toe.name}.position`, [0, 1], [0, 0, 0, 0, 0, -200]));
  }
  assert.equal(getWalkCycleSpeed(clip, rig), 200);
});
it('ignore le déplacement latéral et le retour aérien, et respecte la marche arrière', () => {
  for (const backwards of [false, true]) {
    const { rig, clip } = fixture();
    if (backwards) clip.name = 'walking-backward';
    const direction = backwards ? -1 : 1;
    clip.tracks[0] = new THREE.VectorKeyframeTrack('LeftFoot.position', [0, 0.25, 0.5, 1],
      [0, 0, 0, 25, 0, -25 * direction, 50, 0, 50 * direction, 100, 0, 0]);
    assert.equal(getWalkCycleSpeed(clip, rig), 100);
  }
});
it('exclut les animations solo même lorsque leurs pieds bougent', () => {
  for (const name of ['bureau-2', 'idle', 'dancing']) {
    const { rig, clip } = fixture();
    clip.name = name;
    assert.equal(getWalkCycleSpeed(clip, rig), null);
  }
});
it('signale les marches invalides et permet de recalibrer un clip corrigé', () => {
  const { rig, clip } = fixture();
  assert.throws(() => getWalkCycleSpeed(clip, new THREE.Group()), /Pied manquant.*walking/);
  assert.equal(getWalkCycleSpeed(clip, rig), 100);
  assert.throws(() => getWalkCycleSpeed(new THREE.AnimationClip('walking'), rig), /Échantillons insuffisants.*walking/);
  const stationary = new THREE.AnimationClip('walking', 1, [
    new THREE.VectorKeyframeTrack('LeftFoot.position', [0, 1], [0, 0, 0, 0, 0, 0]),
  ]);
  assert.throws(() => getWalkCycleSpeed(stationary, rig), /Foulée invalide.*walking/);
});
