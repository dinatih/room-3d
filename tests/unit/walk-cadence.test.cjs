const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
require('../support/load-ts.cjs');
const THREE = require('three');
const { getWalkCycleSpeed, walkTimeScale } = require('../../src/features/scene/character/walkCadence.ts');
const { NPC_WALK_ANIMATIONS, ANIMATION_WALK_SPEEDS } = require('../../src/features/scene/ai/agent/agentWalkAnimations.ts');
const { ANIMATION_DEFINITIONS } = require('../../src/features/scene/animations/animationRegistry.ts');
const { CHARACTERS } = require('../../src/features/scene/characterConfig.ts');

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
