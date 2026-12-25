const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const { createSimsMoods, activeSimsMood, dominantEmotion, activeBuffs } = require('../../src/features/scene/sims4/autonomy/moods.ts');
const { createSimsRelationships, relationship } = require('../../src/features/scene/sims4/autonomy/relationships.ts');
const { createSimsDayCheckpoint } = load('src/features/scene/sims4/autonomy/dayCheckpoint.ts', {
  '../routing/routeService': { getContainingObjectOwner: () => undefined },
  '../routing/destinations': { isPointInsideWallOrObstacle: () => false },
  '../postures/toilet': require('../../src/features/scene/sims4/postures/toilet.ts'),
});
const { bowelTimeRemaining, tickToiletSchedule, resetToiletSchedule } = require('../../src/features/scene/sims4/postures/toilet.ts');
const { collectSimsDayReport, SIMS_DAY_MINUTES } = require('../../src/features/scene/sims4/autonomy/dayReport.ts');
const { readSimsNamedSaves, storeSimsNamedSaves, captureSimsDay, restoreSimsDay } = require('../../src/features/scene/sims4/autonomy/namedSaves.ts');

const { STUDIO_SIMS } = require('../../src/features/scene/sims4/autonomy/simInfo.ts');
const actor = 'simsa';
const partner = 'marissa-sim';
const other = 'rosanna-sim';
const blankStorage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};

it('cumule les buffs indépendants, calcule l’émotion dominante et départage seulement les loisirs', () => {
  let now = 100.25;
  const moods = createSimsMoods(() => now, () => {});
  moods.set(actor, 'satisfied');
  now += 10;
  moods.set(actor, 'upset');
  const choices = ['garden', 'toilet', 'lounge', 'dishes'];
  assert.equal(activeBuffs(moods.snapshot()[actor], now).length, 2);
  assert.deepEqual(dominantEmotion(moods.snapshot()[actor], now), { emotion: 'tense', score: 2 });
  assert.deepEqual(moods.leisureOrder(actor, choices), ['lounge', 'toilet', 'garden', 'dishes']);
  assert.equal(activeSimsMood(moods.snapshot()[actor], 170).kind, 'upset');
  assert.equal(activeSimsMood(moods.snapshot()[actor], 170.25), undefined);
  assert.equal(dominantEmotion(moods.snapshot()[actor], 160.25).emotion, 'tense');
  now = 170.25;
  assert.deepEqual(moods.leisureOrder(actor, choices), choices);
  moods.set(actor, 'upset');
  moods.set(actor, 'comforted');
  assert.deepEqual(dominantEmotion(moods.snapshot()[actor], now), { emotion: 'happy', score: 3 });
  assert.equal(activeSimsMood(moods.snapshot()[actor], now).kind, 'comforted');
  moods.set(actor, 'exercised');
  moods.set(actor, 'recovered');
  assert.deepEqual(dominantEmotion(moods.snapshot()[actor], now), { emotion: 'energized', score: 5 });
  assert.deepEqual(moods.leisureOrder(actor, choices), ['garden', 'toilet', 'lounge', 'dishes']);
});

it('garde le désaccord ouvert même après cinq souvenirs et rend la préférence à la réconciliation', () => {
  let now = 30;
  const relations = createSimsRelationships(() => {}, () => now++);
  const rank = () => relations.rank(actor, [partner, other], other);
  relations.met([actor, partner], { friendship: 5 }, ['visit']);
  assert.equal(rank()[0], partner);
  relations.met([actor, partner], { friendship: -5 }, ['disagreement']);
  for (let count = 0; count < 5; count++) relations.met([actor, partner], { friendship: 10 }, ['hug']);
  assert.equal(rank()[0], other);
  const conflict = relationship(relations.snapshot(), partner, actor);
  assert.equal(conflict.memories.length, 5);
  assert.equal(conflict.memories.some(memory => memory.kind === 'disagreement'), false);
  assert.equal(conflict.disagreement, true);
  relations.met([actor, partner], { friendship: 12 }, ['reconciliation']);
  assert.deepEqual(relationship(relations.snapshot(), actor, partner).memories[0], { kind: 'reconciliation', minutes: 37 });
  assert.equal(rank()[0], partner);
  relations.restore({ ['lara-sim:simsa']: conflict });
  assert.equal(rank()[0], other);
});

it('attend tout le foyer et charge des copies indépendantes du même état', () => {
  const storage = blankStorage();
  const checkpoint = createSimsDayCheckpoint(storage, () => 55);
  const agent = { state: { x: 45, y: 0, z: 80, rotY: 1.5 } };
  const morning = { day: 1, done: ['teeth'] };
  const needs = { hunger: 0.53, hygiene: 0.2, rest: 0.5, company: 0.4, toilet: 0.56 };
  resetToiletSchedule(actor);
  tickToiletSchedule(actor, 41);
  const bowelDueIn = bowelTimeRemaining(actor);
  checkpoint.beginStabilizing();
  for (const id of STUDIO_SIMS) checkpoint.attach(id);
  for (const id of STUDIO_SIMS.slice(0, -1)) checkpoint.hold(id, needs, agent, morning, 0);
  assert.equal(checkpoint.stableActors(), undefined);
  checkpoint.hold(STUDIO_SIMS.at(-1), needs, agent, morning, 0);
  const stock = { ingredients: 6, groceryCredits: 4 };
  const events = [{ id: 1, status: 'planned' }];
  const relations = createSimsRelationships(() => {});
  const moods = createSimsMoods(() => 55, () => {});
  moods.set(actor, 'upset');
  const restored = {};
  const services = {
    checkpoint, moods, relationships: relations,
    household: { inventory: () => stock, restore: value => { restored.stock = value; } },
    mealService: { snapshot: () => ({}), restore() {} },
    agenda: { events, restore: value => { restored.agenda = value; } },
    commands: { snapshot: () => ({}), restore() {} },
    readHome: () => ({ furniture: {}, extraStates: { entryDoor: true }, positions: {} }),
    restoreHome: value => { restored.home = value; },
  };
  const day = captureSimsDay(services, 55, checkpoint.stableActors());
  storeSimsNamedSaves(storage, [{ name: 'Matin', day }]);
  resetToiletSchedule(actor);
  stock.ingredients = 2;
  agent.state.x = 100;
  events[0].status = 'started';
  for (let trial = 0; trial < 2; trial++) {
    restoreSimsDay(services, day);
    assert.deepEqual(restored.stock, { ingredients: 6, groceryCredits: 4 });
    assert.equal(checkpoint.actor(actor).position.x, 45);
    assert.equal(checkpoint.actor(actor).bowelDueIn, bowelDueIn);
    assert.equal(restored.agenda[0].status, 'planned');
    assert.equal(restored.home.extraStates.entryDoor, true);
    assert.equal(moods.emotion(actor).emotion, 'tense');
    assert.equal(moods.has(actor, 'upset'), true);
    restored.stock.ingredients = 0;
    checkpoint.actor(actor).position.x = 777;
    restored.agenda[0].status = 'cancelled';
  }
  assert.deepEqual(readSimsNamedSaves(storage), JSON.parse(JSON.stringify([{ name: 'Matin', day }])));
});

it('arrête le bilan à 24 h et ne double pas la saturation quand deux Sims attendent le même meuble', () => {
  const run = collectSimsDayReport(130, 0);
  const wait = { status: 'waiting', reason: 'Attend la disponibilité du meuble', object: { id: 'fridge', label: 'Frigo' } };
  run.log({ action: 'sims_shared_meal' });
  run.log({ reason: 'Trajet abandonné après recalcul', actors: ['native'] });
  run.log({ reason: 'Trajet abandonné après recalcul', actors: [actor] });
  run.sample(135, { [actor]: wait, [partner]: wait });
  const result = run.sample(9999, {});
  assert.deepEqual(result, { minutes: SIMS_DAY_MINUTES, meals: 1, abandoned: 1,
    waits: { [actor]: 5, [partner]: 5 }, furniture: { Frigo: 5 } });
});
