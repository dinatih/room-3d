const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const { createSimsDayCheckpoint, restoreSimsActor } = load('src/features/scene/sims4/autonomy/dayCheckpoint.ts', {
  '../routing/routeService': { getContainingObjectOwner: () => undefined },
  '../routing/destinations': { isPointInsideWallOrObstacle: () => false },
  '../postures/toilet': require('../../src/features/scene/sims4/postures/toilet.ts'),
});
const { bowelTimeRemaining, tickToiletSchedule, resetToiletSchedule } = require('../../src/features/scene/sims4/postures/toilet.ts');
const { Object3D } = require('three');

it('sauvegarde les besoins, la ronde du matin et le trajet à reprendre', () => {
  let value;
  const storage = { getItem: () => value, setItem: (_, next) => { value = next; } };
  const create = () => createSimsDayCheckpoint(storage, () => 55);
  const day = create();
  const position = { x: 45, y: 0, z: 80, rotY: 1.5 };
  const agent = { hasResolvedSpawn: true, state: position, getStatus: () => 'MOVING',
    currentInstruction: { type: 'MOVE_TO', targetZoneId: 'garden' }, setPosition() {}, setRotation() {} };
  const ready = [];
  const unsubscribe = day.subscribe(() => ready.push(day.allReady));
  const detach = day.attach('simsa');
  resetToiletSchedule('simsa');
  tickToiletSchedule('simsa', 41);
  const before = bowelTimeRemaining('simsa');
  day.record('simsa', { hunger: 0.53 }, agent, { day: 1, done: ['teeth'] });
  day.record('simsa', { hunger: 0.53 }, agent, { day: 1, done: ['teeth'] });
  detach();
  unsubscribe();
  assert.deepEqual(ready, [true, false]);
  day.save();
  const loaded = create();
  assert.equal(loaded.minutes, 55);
  assert.equal(loaded.actor('simsa').needs.hunger, 0.53);
  assert.deepEqual(loaded.actor('simsa').morning.done, ['teeth']);
  const body = new Object3D();
  resetToiletSchedule('simsa');
  restoreSimsActor(loaded, 'simsa', agent, body, route => assert.equal(route[0].targetZoneId, 'garden'), 'idle');
  assert.equal(bowelTimeRemaining('simsa'), before);
  resetToiletSchedule('simsa');
  assert.deepEqual(body.position.toArray(), [45, 0, 80]);
  assert.equal(body.rotation.y, 1.5);
});

it('charge le dernier blocage avec la position de départ et le trajet sans événement du meuble', () => {
  let value;
  const storage = { getItem: () => value, setItem: (_, next) => { value = next; } };
  const create = () => createSimsDayCheckpoint(storage, () => 403);
  const day = create();
  const agent = { hasResolvedSpawn: true, state: { x: 40, y: 0, z: 80, rotY: 0 }, getStatus: () => 'BLOCKED',
    navigationStop: { label: 'Cuisine', reason: 'Trajet obstrué', pending: false },
    currentInstruction: { type: 'USE_OBJECT', objectId: 'fridge', slotId: 'open-pick', triggerEventKey: 'fridge' } };
  day.record('simsa', { hunger: 0.53 }, agent, { day: 1, done: [] });
  day.save();
  const blocks = [];
  day.subscribe(() => blocks.push(day.block));
  day.captureBlock('simsa', agent);
  day.captureBlock('simsa', agent);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].reason, 'Cuisine · Trajet obstrué');
  const loaded = create();
  assert.equal(loaded.replay(), 403);
  assert.equal(loaded.actor('simsa').position.x, 40);
  const target = loaded.takeReplay('simsa');
  assert.equal(target.type, 'MOVE_TO');
  assert.equal(target.objectId, 'fridge');
  assert.equal(target.triggerEventKey, undefined);
  assert.equal(loaded.takeReplay('simsa'), undefined);
  agent.state.x = 100;
  loaded.record('simsa', { hunger: 0.2 }, agent, { day: 1, done: [] });
  loaded.autoSave();
  assert.equal(loaded.resume(), 403);
  assert.equal(loaded.actor('simsa').position.x, 40);
});
