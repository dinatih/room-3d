const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const { createDayCheckpoint, restoreSimsActor } = load('src/features/scene/sims4/autonomy/dayCheckpoint.ts', {
  '../routing/routeService': { getContainingObjectOwner: () => undefined },
  '../routing/destinations': { isPointInsideWallOrObstacle: () => false },
});
const { Object3D } = require('three');

it('ignore une ancienne sauvegarde de journée au démarrage et suit les acteurs enregistrés', () => {
  const value = JSON.stringify({
    day: {
      minutes: 1230,
      actors: { simsa: { needs: { hunger: 0.2 }, position: { x: 10, y: 0, z: 20, rotY: 0 }, morning: { day: 2, done: [] } } },
    },
  });
  const storage = { getItem: () => value, setItem() {} };
  const day = createDayCheckpoint(storage, () => 0);
  assert.equal(day.actor('simsa'), undefined);
  const position = { x: 45, y: 0, z: 80, rotY: 1.5 };
  const agent = { hasResolvedSpawn: true, state: position, getStatus: () => 'MOVING',
    currentInstruction: { type: 'MOVE_TO', targetZoneId: 'garden' }, setPosition() {}, setRotation() {} };
  const ready = [];
  const unsubscribe = day.subscribe(() => ready.push(day.allReady));
  const detach = day.attach('simsa');
  day.record('simsa', { hunger: 0.53 }, agent, { day: 1, done: ['teeth'] });
  day.record('simsa', { hunger: 0.53 }, agent, { day: 1, done: ['teeth'] });
  detach();
  unsubscribe();
  assert.deepEqual(ready, [true, false]);
  assert.equal(day.actor('simsa').needs.hunger, 0.53);
  assert.deepEqual(day.actor('simsa').morning.done, ['teeth']);
  const body = new Object3D();
  restoreSimsActor(day, 'simsa', agent, body, route => assert.equal(route[0].targetZoneId, 'garden'), 'idle');
  assert.deepEqual(body.position.toArray(), [45, 0, 80]);
  assert.equal(body.rotation.y, 1.5);
});

it('charge le dernier blocage avec la position de départ et le trajet sans événement du meuble', () => {
  let value;
  const storage = { getItem: () => value, setItem: (_, next) => { value = next; } };
  const create = () => createDayCheckpoint(storage, () => 403);
  const day = create();
  const agent = { hasResolvedSpawn: true, state: { x: 40, y: 0, z: 80, rotY: 0 }, getStatus: () => 'BLOCKED',
    navigationStop: { label: 'Cuisine', reason: 'Trajet obstrué', pending: false },
    currentInstruction: { type: 'USE_OBJECT', objectId: 'fridge', slotId: 'open-pick', triggerEventKey: 'fridge' } };
  day.record('simsa', { hunger: 0.53 }, agent, { day: 1, done: [] });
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
});
