const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { createSimsFurnitureQueue } = require('../../src/features/scene/sims4/reservations/simsFurnitureQueue.ts');

const route = [{ type: 'USE_OBJECT' }];
const available = () => route;

it('reprend les demandes dans leur ordre et laisse les autres meubles accessibles', () => {
  const queue = createSimsFurnitureQueue();
  assert.deepEqual(queue.take('simsa', 'fridge', available, false), route);
  assert.deepEqual(queue.take('sims-native', 'fridge', available, true), []);
  assert.deepEqual(queue.take('lara-sim', 'fridge', available, true), []);
  assert.deepEqual(queue.take('lara-sim', 'shower', available, false), route);
  queue.release('simsa');
  assert.deepEqual(queue.take('lara-sim', 'fridge', available, true), []);
  assert.deepEqual(queue.take('sims-mannequin', 'fridge', available, false), []);
  assert.deepEqual(queue.take('sims-native', 'fridge', available, true), route);
  queue.release('sims-native');
  assert.deepEqual(queue.take('lara-sim', 'fridge', available, true), route);
});

it('libère la file à l’annulation ou au remplacement de la demande', () => {
  const queue = createSimsFurnitureQueue();
  const unavailable = () => [];
  queue.take('simsa', 'fridge', unavailable, true);
  queue.take('lara-sim', 'fridge', available, true);
  queue.cancel('simsa');
  assert.deepEqual(queue.take('lara-sim', 'fridge', available, true), route);
  queue.take('sims-native', 'shower', unavailable, true);
  queue.take('sims-native', 'fridge', unavailable, true);
  assert.deepEqual(queue.take('sims-mannequin', 'shower', available, true), route);
});

it('expose séparément les créneaux actifs et les demandes en attente pour chaque meuble', () => {
  const queue = createSimsFurnitureQueue();
  const fridge = { id: 'fridge', label: 'Frigo', slotId: 'open-pick' };
  const sink = { id: 'cuisine-group', label: 'Évier', slotId: 'wash-dishes' };
  queue.take('simsa', 'kitchen', available, true, fridge);
  queue.take('lara-sim', 'kitchen', available, true, sink);
  assert.deepEqual(queue.reservations(), [
    { actor: 'simsa', target: fridge, waiting: false },
    { actor: 'lara-sim', target: sink, waiting: true },
  ]);
  queue.release('simsa');
  queue.cancel('lara-sim');
  assert.deepEqual(queue.reservations(), []);
});
