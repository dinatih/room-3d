const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const {
  createSimsMoods,
  dominantEmotion,
  hasActiveBuff,
} = require('../../src/features/scene/sims4/autonomy/moods.ts');
const {
  cleanlinessFromDirt,
  getHouseholdObjectState,
  householdObjectStates,
  isObjectDirty,
  createObjectStateStore,
} = require('../../src/features/scene/sims4/objects/objectStates.ts');
const {
  canTransitionPosture,
  findPosturePath,
  getPostureNode,
  resolveTargetPosture,
} = require('../../src/features/scene/sims4/postures/postureGraph.ts');

it('gère les buffs cumulables, la suppression et le clonage au restore', () => {
  let now = 10;
  const moods = createSimsMoods(() => now, () => {});
  moods.set('simsa', 'relaxed'); // happy +1 (until 70)
  moods.set('simsa', 'upset');   // tense +2 (until 70)
  assert.deepEqual(moods.emotion('simsa'), { emotion: 'tense', score: 2 });
  moods.set('simsa', 'massaged'); // happy +2 -> happy total 3 > tense 2
  assert.deepEqual(moods.emotion('simsa'), { emotion: 'happy', score: 3 });
  moods.remove('simsa', 'massaged');
  assert.equal(moods.has('simsa', 'massaged'), false);
  assert.deepEqual(moods.emotion('simsa'), { emotion: 'tense', score: 2 });
  const saved = moods.snapshot();
  moods.remove('simsa', 'upset');
  moods.restore(saved);
  assert.equal(hasActiveBuff(moods.snapshot().simsa, 'upset', now), true);
  assert.deepEqual(dominantEmotion(moods.snapshot().simsa, 70), { emotion: 'fine', score: 0 });
});

it('projette l’état des objets ménagers et stocke des états transitoires par objectId', () => {
  const stock = {
    portions: 3, ingredients: 9, dishes: 1, counter: 1, sink: 0, basin: 0, toilet: 2, bathtub: 0, shower: 0,
    groceryCredits: 12, groceryDay: 1,
  };
  assert.equal(cleanlinessFromDirt(0, 2), 'clean');
  assert.equal(cleanlinessFromDirt(1, 2), 'used');
  assert.equal(cleanlinessFromDirt(2, 2), 'dirty');
  assert.deepEqual(getHouseholdObjectState('fridge', stock), {
    objectId: 'fridge', dirt: 0, cleanliness: 'clean', needsCleaning: false, servings: 3, ingredients: 9,
  });
  assert.equal(getHouseholdObjectState('cuisine-group', stock).cleanliness, 'used');
  assert.equal(isObjectDirty('cuisine-group', stock), false);
  assert.equal(isObjectDirty('kallax-cuisine', stock), true);
  assert.equal(isObjectDirty('toilet', stock), true);
  assert.equal(householdObjectStates(stock).length, 7);

  const store = createObjectStateStore();
  let notifications = 0;
  const unsub = store.subscribe(() => { notifications++; });
  store.setPower('ninja', true);
  store.set('shower', { chore: 'cleanShower', dirt: 1 });
  assert.equal(store.get('ninja').power, true);
  assert.equal(store.get('shower').cleanliness, 'dirty');
  assert.equal(store.get('shower').needsCleaning, true);
  assert.equal(notifications, 2);
  const snap = store.snapshot();
  store.setPower('ninja', false);
  store.restore(snap);
  assert.equal(store.get('ninja').power, true);
  unsub();
});

it('calcule les transitions multi-étapes du PostureGraph et les métadonnées de posture', () => {
  assert.equal(canTransitionPosture('stand', 'sofa'), true);
  assert.equal(canTransitionPosture('sofa', 'toilet'), false);
  assert.deepEqual(findPosturePath('stand', 'stand'), []);
  const hop = findPosturePath('sofa', 'toilet');
  assert.deepEqual(hop.map(edge => `${edge.from}->${edge.to}:${edge.phase}:${edge.clipSet}`), [
    'sofa->stand:exit:sofa',
    'stand->toilet:enter:toilet',
  ]);
  assert.equal(getPostureNode('toilet').seatFloorContact, false);
  assert.equal(getPostureNode('sofa').usesLoungeYaw, true);
  assert.equal(getPostureNode('sofa').instantCurve, true);
  assert.equal(getPostureNode('chair').seatFloorContact, true);
  assert.equal(resolveTargetPosture({
    hasUpright: false, hasTableStep: false, useToilet: false, useSofa: true, useChair: true,
  }), 'sofa');
});
