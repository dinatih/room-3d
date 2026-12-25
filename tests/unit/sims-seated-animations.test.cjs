const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { AnimationClip, AnimationMixer, Object3D } = require('three');
const { createSeatedIdlePlayback } = require('../../src/features/scene/sims4/postures/simsSeatedAnimations.ts');
const { SIMS_SEATED_DRINKS, heldSeatedDrink } = require('../../src/features/scene/sims4/postures/simsSeatedDrinks.ts');

it('termine le téléphone en trois phases et ne le ressort pas pendant la même attente', t => {
  const rig = new Object3D();
  const grip = new Object3D();
  grip.name = 'b__R_Stigmata';
  rig.add(grip);
  const phone = new Object3D();
  const mixer = new AnimationMixer(rig);
  const playback = createSeatedIdlePlayback(mixer, name => new AnimationClip(name, 1, []), rig, phone);
  t.mock.method(Math, 'random', () => 0);
  const finish = action => { action.time = action.getClip().duration; };

  const firstIdle = playback.sample(12);
  assert.equal(phone.parent, null);
  finish(firstIdle);
  const on = playback.sample(11);
  assert.match(on.getClip().name, /phone_on/);
  assert.equal(phone.parent, grip);
  finish(on);
  const reading = playback.sample(10);
  assert.match(reading.getClip().name, /phone_readLines/);
  finish(reading);
  const off = playback.sample(9);
  assert.match(off.getClip().name, /phone_off/);
  assert.equal(phone.parent, grip);
  finish(off);
  const secondIdle = playback.sample(8);
  assert.equal(phone.parent, null);
  assert.notEqual(secondIdle, firstIdle);
  finish(secondIdle);
  assert.doesNotMatch(playback.sample(7).getClip().name, /phone/);

  playback.stop();
  finish(playback.sample(3));
  assert.doesNotMatch(playback.sample(2).getClip().name, /phone/);
  playback.stop();
  finish(playback.sample(Infinity));
  assert.match(playback.sample(Infinity).getClip().name, /phone_on/);
  assert.equal(playback.sample(undefined), undefined);
  assert.equal(phone.parent, null);
});

it('alterne la tasse et la bouteille dans le même créneau de tirage et les retire à l’interruption', t => {
  const rig = new Object3D(), grip = new Object3D(), phone = new Object3D();
  grip.name = 'b__R_Stigmata';
  rig.add(grip);
  const playback = createSeatedIdlePlayback(new AnimationMixer(rig), name => new AnimationClip(name, 1, []), rig, phone);
  let roll = 0.3;
  t.mock.method(Math, 'random', () => roll);
  const finish = action => { action.time = action.getClip().duration; };
  for (const drink of SIMS_SEATED_DRINKS) {
    finish(playback.sample(9));
    const pick = playback.sample(8);
    assert.equal(pick.getClip().name, drink.clips[0]);
    assert.equal(heldSeatedDrink(pick.getClip().name, 0.2), undefined);
    assert.equal(heldSeatedDrink(pick.getClip().name, 0.5), drink);
    finish(pick);
    const sip = playback.sample(7);
    assert.equal(heldSeatedDrink(sip.getClip().name, 0), drink);
    assert.equal(phone.parent, null);
    finish(sip);
    const put = playback.sample(6);
    assert.equal(heldSeatedDrink(put.getClip().name, 0.1), drink);
    assert.equal(heldSeatedDrink(put.getClip().name, 0.4), undefined);
    assert.equal(playback.sample(undefined), undefined);
    assert.equal(heldSeatedDrink(playback.sample(9).getClip().name, 0), undefined);
    playback.stop();
  }
  finish(playback.sample(3));
  assert.equal(heldSeatedDrink(playback.sample(2).getClip().name, 0.6), undefined);
  playback.stop();
  roll = 0.1;
  finish(playback.sample(9));
  assert.match(playback.sample(8).getClip().name, /phone_on/);
});
