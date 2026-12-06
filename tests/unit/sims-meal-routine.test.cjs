const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const root = '../../src/features/scene/character/';
const { createSimsMealPortions } = require(root + 'simsMealPortions.ts');
const { createSimsMorning } = require(root + 'simsMorning.ts');
const { createSimsFurnitureQueue } = require(root + 'simsFurnitureQueue.ts');
const { SIMS4_HOUSEHOLD } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const dining = require('../../src/features/scene/simsDining.ts');
const {
  MEAL_STEPS, createNeeds, startSimsMeal, finishMealStep, reserveMealStep, tryMealToiletBreak, observeMealToiletBreak,
} = load('src/features/scene/character/simsaLife.ts', {
  '../ai/occupancyManager': { OccupancyManager: { isSlotOccupied: () => false } },
  '../ai/navigation/obstacles': { furnitureObstacles: new Map([
    ['table', { owner: dining.SIMS_TABLE }], ['sink', { owner: 'vasque-sdb' }],
  ]) },
  '../simsDining': dining,
  '../../sims4-comparison/sims4HouseholdAnimations': { SIMS4_HOUSEHOLD },
  './simsaHygiene': {},
  './simsProfiles': require(root + 'simsProfiles.ts'),
});

it('termine l’étape en cours avant de faire une pause et reprend au même endroit', () => {
  const portions = createSimsMealPortions(() => {});
  const meal = startSimsMeal('simsa', portions);
  const toilet = [{ type: 'USE_OBJECT', smartObjectId: 'toilet' }];
  const hungry = { ...createNeeds(), toilet: 0.9 };
  meal.playing = meal.completed = true;
  assert.equal(finishMealStep('simsa', meal, portions), false);
  assert.equal(MEAL_STEPS[meal.step], 'prepare');
  assert.equal(tryMealToiletBreak(meal, hungry, () => []), undefined);
  assert.deepEqual(tryMealToiletBreak(meal, hungry, () => toilet), toilet);
  assert.equal(meal.pausedForToilet, true);
  assert.equal(finishMealStep('simsa', meal, portions), false);
  assert.equal(MEAL_STEPS[meal.step], 'prepare');
  observeMealToiletBreak(meal, SIMS4_HOUSEHOLD.flush.at(-1));
  assert.deepEqual(tryMealToiletBreak(meal, hungry, task => {
    assert.equal(task, 'hands');
    return [];
  }), []);
  observeMealToiletBreak(meal, SIMS4_HOUSEHOLD.hands.at(-1));
  assert.equal(tryMealToiletBreak(meal, hungry, () => toilet), undefined);
  assert.equal(meal.pausedForToilet, false);
});

it('produit trois portions à stocker après une fournée et rend une portion réservée si le convive annule', () => {
  let stock = 0;
  const portions = createSimsMealPortions(count => { stock = count; });
  const meal = startSimsMeal('simsa', portions, { command: 'batchMeal', id: 1, phase: 'running' });
  Object.assign(meal, { step: MEAL_STEPS.indexOf('oven'), playing: true, completed: true });
  finishMealStep('simsa', meal, portions);
  finishMealStep('simsa', meal, portions);
  assert.equal(stock, 3);
  const guest = startSimsMeal('sims-native', portions);
  assert.equal(guest.stored, true);
  assert.equal(stock, 2);
  guest.playing = guest.completed = true;
  finishMealStep('sims-native', guest, portions);
  assert.equal(MEAL_STEPS[guest.step], 'eat');
  const cancelled = startSimsMeal('lara-sim', portions);
  assert.equal(cancelled.stored, true);
  portions.release('lara-sim');
  assert.equal(stock, 2);
  guest.playing = guest.completed = true;
  finishMealStep('sims-native', guest, portions);
  portions.release('sims-native');
  assert.equal(stock, 2);
});

it('assoit deux Sims qui préfèrent la même place et met le troisième en attente', () => {
  const queue = createSimsFurnitureQueue();
  const first = {}, second = {}, third = {};
  assert.equal(reserveMealStep(queue, 'simsa', 'eat', first)[0].slotId, 'south');
  assert.equal(reserveMealStep(queue, 'sims-native', 'eat', second)[0].slotId, 'north');
  assert.deepEqual(reserveMealStep(queue, 'lara-sim', 'eat', third), []);
  queue.release('simsa');
  assert.equal(reserveMealStep(queue, 'lara-sim', 'eat', third)[0].slotId, 'south');
  assert.equal(queue.getWait('lara-sim'), undefined);
});

it('échelonne les départs du matin et redonne les activités le lendemain', () => {
  const sims = ['simsa', 'lara-sim', 'sims-native', 'sims-mannequin'].map(createSimsMorning);
  const clock = time => ({ day: 1, time });
  for (const [index, time] of ['08:00', '08:20', '08:40', '09:00'].entries()) {
    assert.equal(sims.filter(sim => sim.tasks(clock(time), true).length).length, index + 1);
  }
  const [simsa] = sims;
  simsa.observe(SIMS4_HOUSEHOLD.shower.at(-1), clock('09:00'));
  simsa.observe(SIMS4_HOUSEHOLD.teeth.at(-1), clock('09:00'));
  assert.deepEqual(simsa.tasks(clock('09:00'), true), ['breakfast']);
  simsa.observe(SIMS4_HOUSEHOLD.eat[0], clock('09:00'));
  assert.deepEqual(simsa.tasks(clock('09:00'), true), []);
  assert.deepEqual(simsa.tasks({ day: 2, time: '09:00' }, false), ['bath', 'teeth', 'breakfast']);
  assert.deepEqual(sims[1].tasks(clock('10:30'), true), []);
});
