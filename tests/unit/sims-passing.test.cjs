const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { createSimsPassing } = require('../../src/features/scene/sims4/routing/simsPassing.ts');

const doorway = { label: 'au seuil', center: { x: 0, z: 0 }, across: { x: 1, z: 0 }, width: 70 };
const person = (id, x, z, target) => ({ id, from: { x, z }, toward: { x: 0, z: target }, radius: 25 });

it('fait patienter le Sim le plus éloigné dans un renfoncement pendant le passage', () => {
  const passing = createSimsPassing([doorway]);
  const bay = point => point.x > 0;
  assert.equal(passing.step(person('first', 0, -30, 120), bay, 30), undefined);
  const yielding = passing.step(person('second', 0, 50, -120), bay, 100);
  assert.deepEqual(yielding, { position: { x: 60, z: 50 }, to: 'first', label: doorway.label });
  assert(passing.step(person('second', 60, 50, -120), bay, 100));
  passing.step(person('first', 0, 51, 120), bay, 30);
  assert.equal(passing.step(person('second', 60, 50, -120), bay, 100), undefined);
});

it('conserve le trajet si le renfoncement est occupé ou si les deux Sims vont dans le même sens', () => {
  const passing = createSimsPassing([doorway]);
  passing.step(person('first', 0, -25, 100), () => true, 30);
  assert.equal(passing.step(person('second', 0, -40, 100), () => true, 30), undefined);
  assert.equal(passing.step(person('second', 0, 40, -100), () => false, 30), undefined);
});
