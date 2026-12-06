const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { createStallRecovery } = require('../../src/features/scene/ai/agent/stallRecovery.ts');

it('recalcule une fois puis abandonne un passage qui reste bloqué', () => {
  const inspect = createStallRecovery();
  const route = { type: 'MOVE_TO' };
  const blocked = 'Pas refusé par la géométrie de navigation';
  assert.equal(inspect(route, 2, false, blocked), undefined);
  assert.equal(inspect(route, 1, false, blocked), 'replan');
  assert.equal(inspect(route, 2, false, blocked), undefined);
  assert.equal(inspect(route, 1, false, blocked), 'abandon');
  assert.equal(inspect({ ...route }, 3, false, blocked), 'replan');
});

it('remet le délai à zéro après un déplacement ou une attente normale', () => {
  const inspect = createStallRecovery();
  const route = { type: 'MOVE_TO' };
  for (const reason of ["Battant bath sur le trajet, attente d'ouverture", 'Calcul de navigation en cours', 'Couloir complet (2 personnages)']) {
    assert.equal(inspect(route, 2, false), undefined);
    assert.equal(inspect(route, 10, false, reason), undefined);
  }
  assert.equal(inspect(route, 2, false), undefined);
  assert.equal(inspect(route, 1, true), undefined);
  assert.equal(inspect(route, 1, false), undefined);
});
