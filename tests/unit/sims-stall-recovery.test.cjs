const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { createStallRecovery } = require('../../src/features/scene/sims4/routing/stallRecovery.ts');

it('recalcule une fois puis abandonne un passage qui reste bloqué', () => {
  const inspect = createStallRecovery();
  const route = { type: 'MOVE_TO' };
  const blocked = 'step_rejected';
  assert.equal(inspect(route, 2, false, blocked), undefined);
  assert.equal(inspect(route, 1, false, blocked), 'replan');
  assert.equal(inspect(route, 2, false, blocked), undefined);
  assert.equal(inspect(route, 1, false, blocked), 'abandon');
  assert.equal(inspect({ ...route }, 3, false, blocked), 'replan');
  assert.equal(inspect({ ...route }, 3, false, 'geometry_blocked'), 'replan');
});

it('remet le délai à zéro après un déplacement ou une attente normale', () => {
  const inspect = createStallRecovery();
  const route = { type: 'MOVE_TO' };
  for (const code of ['door_opening', 'planning', 'room_full', 'yielding', 'door_clearing']) {
    assert.equal(inspect(route, 2, false), undefined);
    assert.equal(inspect(route, 10, false, code), undefined);
  }
  assert.equal(inspect(route, 2, false), undefined);
  assert.equal(inspect(route, 1, true), undefined);
  assert.equal(inspect(route, 1, false), undefined);
});
