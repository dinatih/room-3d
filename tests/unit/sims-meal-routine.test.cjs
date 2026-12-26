const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const root = '../../src/features/scene/sims4/';
const { createHousehold, HOUSEHOLD_SIZE, FRIDGE_CAPACITY, DAILY_GROCERY_CREDITS } = require(root + 'autonomy/household.ts');
const { createSimsMorning } = require(root + 'autonomy/morning.ts');
const { createSimsFurnitureQueue } = require(root + 'reservations/furnitureQueue.ts');
const { SIMS4_HOUSEHOLD } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const {
  createMotives, startSimsMeal, finishMealStep, reserveMealStep, tryMealToiletBreak, observeMealToiletBreak,
} = load('src/features/scene/sims4/autonomy/life.ts', {
  '../reservations/reservationHandler': { ReservationHandler: { isSlotOccupied: () => false } },
  '../routing/obstacles': { furnitureObstacles: new Map([['sink', { owner: 'vasque-sdb' }]]) },
  '../../simulationTime': require('../../src/features/scene/simulationTime.ts'),
  '../../../sims4-comparison/sims4HouseholdAnimations': { SIMS4_HOUSEHOLD },
  '../interactions/registry': {},
  './simInfo': require(root + 'autonomy/simInfo.ts'),
  './household': require(root + 'autonomy/household.ts'),
  './motives': require(root + 'autonomy/motives.ts'),
  './traits': require(root + 'autonomy/traits.ts'),
  '../postures/toilet': require(root + 'postures/toilet.ts'),
});

it('termine l’étape en cours avant de faire une pause et reprend au même endroit', () => {
  const portions = createHousehold(() => {});
  const meal = startSimsMeal('simsa', portions);
  const toilet = [{ type: 'USE_OBJECT', objectId: 'toilet' }];
  const hungry = { ...createMotives(), bladder: -80 };
  meal.playing = meal.completed = true;
  assert.equal(finishMealStep('simsa', meal, portions), false);
  assert.equal(meal.steps[meal.step], 'prepare');
  assert.equal(tryMealToiletBreak(meal, hungry, () => []), undefined);
  assert.deepEqual(tryMealToiletBreak(meal, hungry, () => toilet), toilet);
  assert.equal(meal.pausedForToilet, true);
  assert.equal(finishMealStep('simsa', meal, portions), false);
  assert.equal(meal.steps[meal.step], 'prepare');
  observeMealToiletBreak(meal, SIMS4_HOUSEHOLD.flush.at(-1));
  assert.deepEqual(tryMealToiletBreak(meal, hungry, task => {
    assert.equal(task, 'hands');
    return [];
  }), []);
  observeMealToiletBreak(meal, SIMS4_HOUSEHOLD.hands.at(-1));
  assert.equal(tryMealToiletBreak(meal, hungry, () => toilet), undefined);
  assert.equal(meal.pausedForToilet, false);
});

it('stocke une portion par convive restant après une fournée et rend une portion réservée si le convive annule', () => {
  let stock = 0;
  const portions = createHousehold(state => { stock = state.portions; });
  const meal = startSimsMeal('simsa', portions, { command: 'batchMeal', id: 1, phase: 'running' });
  Object.assign(meal, { step: meal.steps.indexOf('oven'), playing: true, completed: true });
  finishMealStep('simsa', meal, portions);
  finishMealStep('simsa', meal, portions);
  assert.equal(stock, HOUSEHOLD_SIZE - 1);
  const guest = startSimsMeal('marissa-sim', portions);
  assert.equal(guest.stored, true);
  assert.equal(stock, HOUSEHOLD_SIZE - 2);
  guest.playing = guest.completed = true;
  finishMealStep('marissa-sim', guest, portions);
  assert.equal(guest.steps[guest.step], 'eat');
  const cancelled = startSimsMeal('delphina-sim', portions);
  assert.equal(cancelled.stored, true);
  portions.release('delphina-sim');
  assert.equal(stock, HOUSEHOLD_SIZE - 2);
  guest.playing = guest.completed = true;
  finishMealStep('marissa-sim', guest, portions);
  portions.release('marissa-sim');
  assert.equal(stock, HOUSEHOLD_SIZE - 2);
});

it('prépare les portions à partager à la dernière étape de chaque menu et sert les restes sans recuire', () => {
  for (const [menu, steps] of [
    ['breakfast', ['fridge', 'eat']], ['cold', ['fridge', 'prepare', 'eat']], ['hot', ['fridge', 'prepare', 'oven', 'eat']],
  ]) {
    const house = createHousehold(() => {});
    const meal = startSimsMeal('simsa', house, undefined, ['delphina-sim'], menu);
    assert.deepEqual(meal.steps, steps);
    for (const step of steps.slice(0, -1)) {
      assert.equal(meal.steps[meal.step], step);
      assert.equal(meal.unserved, undefined);
      meal.playing = meal.completed = true;
      finishMealStep('simsa', meal, house);
    }
    assert.equal(meal.unserved, 1);
    assert.equal(house.snapshot().counter, menu === 'breakfast' ? 0 : 1);
    const stock = house.ingredients;
    house.cooked(1);
    const leftover = startSimsMeal('delphina-sim', house, undefined, [], 'cold');
    assert.deepEqual(leftover.steps, ['fridge', 'eat']);
    leftover.playing = leftover.completed = true;
    finishMealStep('delphina-sim', leftover, house);
    assert.equal(house.ingredients, stock);
  }
});

it('ignore la réservation de table après suppression de simsDining', () => {
  const queue = createSimsFurnitureQueue();
  assert.deepEqual(reserveMealStep(queue, 'simsa', 'eat', {}), []);
});

it('garde la vaisselle, les surfaces sales, la poussière et les stocks au rechargement', () => {
  const storage = new Map();
  storage.getItem = key => storage.get(key);
  storage.setItem = (key, value) => storage.set(key, value);
  const create = () => createHousehold(() => {}, storage);
  const emptyDust = { living: 0, bathroom: 0, corridor: 0, west_neighbor: 0, east_neighbor: 0 };
  const first = create();
  first.reserveIngredients('simsa', 4);
  first.collectIngredients('simsa');
  first.cooked(3);
  first.prepared();
  first.ate();
  first.ate();
  const second = create();
  assert.deepEqual(second.snapshot(), { ingredients: FRIDGE_CAPACITY - 4, portions: 3, dishes: 2, counter: 1, sink: 0, basin: 0, toilet: 0, bathtub: 0, shower: 0, dust: emptyDust, groceryCredits: DAILY_GROCERY_CREDITS, groceryDay: 1 });
  assert.equal(second.needsCleaning('dishes'), false);
  assert.equal(second.needsCleaning('cleanCounter'), false);
  second.ate();
  second.ate();
  assert.equal(second.needsCleaning('dishes'), true);
  second.cleaned('dishes');
  second.cleaned('cleanCounter');
  assert.equal(second.needsCleaning('cleanSink'), false);
  for (let i = 0; i < 4; i++) second.usedBathtub();
  assert.equal(second.needsCleaning('cleanBathtub'), false);
  second.usedBathtub();
  assert.equal(second.needsCleaning('cleanBathtub'), true);
  for (let i = 0; i < 5; i++) second.usedShower();
  assert.equal(second.needsCleaning('cleanShower'), false);
  second.usedShower();
  assert.equal(second.needsCleaning('cleanShower'), true);
  second.addDust('living', 59);
  assert.equal(second.needsVacuum('living'), false);
  second.addDust('living', 1);
  assert.equal(second.needsVacuum('living'), true);
  second.addDust('west_neighbor', 65);
  assert.equal(second.needsVacuum('west_neighbor'), true);
  assert.deepEqual(create().snapshot(), { ingredients: FRIDGE_CAPACITY - 4, portions: 3, dishes: 0, counter: 0, sink: 1, basin: 0, toilet: 0, bathtub: 5, shower: 6, dust: { ...emptyDust, living: 60, west_neighbor: 65 }, groceryCredits: DAILY_GROCERY_CREDITS, groceryDay: 1 });
  second.cleaned('cleanBathtub');
  second.cleaned('cleanShower');
  second.vacuumed('living');
  second.cleaned('vacuumWestNeighbor');
  assert.equal(second.needsCleaning('cleanBathtub'), false);
  assert.equal(second.needsCleaning('cleanShower'), false);
  assert.equal(second.needsVacuum('living'), false);
  assert.equal(second.needsVacuum('west_neighbor'), false);
  assert.deepEqual(create().snapshot(), { ingredients: FRIDGE_CAPACITY - 4, portions: 3, dishes: 0, counter: 0, sink: 1, basin: 0, toilet: 0, bathtub: 0, shower: 0, dust: emptyDust, groceryCredits: DAILY_GROCERY_CREDITS, groceryDay: 1 });
});

it('échelonne les départs du matin et redonne les activités le lendemain', () => {
  const sims = ['simsa', 'lucia-sim', 'marissa-sim', 'rosanna-sim'].map(createSimsMorning);
  const clock = time => ({ day: 1, time });
  for (const [index, time] of ['08:00', '08:40', '09:40', '09:50'].entries()) {
    assert.equal(sims.filter(sim => sim.tasks(clock(time), true).length).length, index + 1);
  }
  const [simsa] = sims;
  simsa.observe(SIMS4_HOUSEHOLD.shower.at(-1), clock('09:00'));
  simsa.observe(SIMS4_HOUSEHOLD.teeth.at(-1), clock('09:00'));
  assert.deepEqual(simsa.tasks(clock('09:00'), true), ['breakfast']);
  simsa.observe(SIMS4_HOUSEHOLD.eat[0], clock('09:00'));
  assert.deepEqual(simsa.tasks(clock('09:00'), true), []);
  assert.deepEqual(simsa.tasks({ day: 2, time: '09:00' }, false), ['bath', 'breakfast']);
  assert.deepEqual(sims[1].tasks(clock('10:30'), true), []);
});
