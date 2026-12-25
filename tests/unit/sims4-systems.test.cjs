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

const {
  pickBestAutonomyCandidate,
  rankAutonomyCandidates,
} = require('../../src/features/scene/sims4/autonomy/autonomyScorer.ts');
const {
  createRouteEventRunner,
} = require('../../src/features/scene/sims4/routing/routeEvents.ts');
const {
  createJigReservationManager,
} = require('../../src/features/scene/sims4/routing/jigs.ts');
const {
  createInteractionQueue,
} = require('../../src/features/scene/sims4/interactions/interactionQueue.ts');
const {
  createSocialBroadcaster,
} = require('../../src/features/scene/sims4/autonomy/broadcasters.ts');
const {
  createSimsRelationships,
  relationship,
  activeSentiments,
} = require('../../src/features/scene/sims4/autonomy/relationships.ts');

it('note les annonces d’autonomie selon besoins, émotion et distance', () => {
  const needs = { bladder: 80, hunger: -80, energy: 20, fun: 40, social: 40, hygiene: 60 };
  const candidates = [
    { id: 'shower', position: { x: 0, z: 0 } },
    { id: 'oven', position: { x: 100, z: 0 } },
    { id: 'sofa-garden-east', position: { x: 0, z: 0 }, available: false },
  ];
  const best = pickBestAutonomyCandidate(candidates, needs, 'fine', { x: 0, z: 0 });
  assert.equal(best.id, 'oven');
  assert.ok(best.score > 0.9);
  const ranked = rankAutonomyCandidates(candidates, needs, 'tense', { x: 0, z: 0 });
  assert.equal(ranked.some(item => item.id === 'sofa-garden-east'), false);
  const energizedBest = pickBestAutonomyCandidate(
    [{ id: 'dance' }, { id: 'shower' }],
    { bladder: 80, hunger: 80, energy: 80, fun: -60, social: 40, hygiene: 60 },
    'energized',
  );
  assert.equal(energizedBest.id, 'dance');
});

it('déclenche les RouteEvents au bon seuil sans doublon', () => {
  const seen = [];
  const runner = createRouteEventRunner([
    { id: 'open-door', atDistanceRemaining: 120, onTrigger: ctx => seen.push(`door:${Math.round(ctx.remainingDistance)}`) },
    { id: 'halfway', atProgress: 0.5, onTrigger: () => seen.push('half') },
  ]);
  assert.deepEqual(runner.evaluate({ x: 0, z: 0 }, 300, 400), []);
  assert.deepEqual(runner.evaluate({ x: 0, z: 100 }, 200, 400), ['halfway']);
  assert.deepEqual(runner.evaluate({ x: 0, z: 200 }, 100, 400), ['open-door']);
  assert.deepEqual(runner.evaluate({ x: 0, z: 250 }, 50, 400), []);
  runner.reset();
  assert.deepEqual(runner.evaluate({ x: 0, z: 250 }, 50, 400), ['open-door', 'halfway']);
  assert.deepEqual(seen, ['half', 'door:100', 'door:50', 'half']);
});

it('réserve et libère les empreintes Jigs sans chevauchement', () => {
  const manager = createJigReservationManager();
  const hug = manager.reserve({ id: 'hug-1', center: { x: 0, z: 0 }, width: 120, depth: 80, participants: ['simsa', 'lara-sim'] });
  assert.ok(hug);
  assert.equal(manager.reserve({ id: 'hug-2', center: { x: 40, z: 0 }, width: 120, depth: 80, participants: ['marissa-sim', 'rosanna-sim'] }), undefined);
  assert.ok(manager.reserve({ id: 'hug-3', center: { x: 200, z: 0 }, width: 100, depth: 80, participants: ['marissa-sim', 'rosanna-sim'] }));
  assert.equal(manager.isPointInsideOtherJig({ x: 10, z: 10 }, 'simsa'), false);
  assert.equal(manager.isPointInsideOtherJig({ x: 10, z: 10 }, 'marissa-sim'), true);
  assert.deepEqual(manager.releaseActor('simsa'), ['hug-1']);
  assert.equal(manager.active().length, 1);
});

it('arbitre les priorités et motifs d’annulation dans la file d’interactions', () => {
  const cancelled = [];
  const queue = createInteractionQueue((entry, reason) => cancelled.push(`${entry.label}:${reason}`));
  const auto = queue.enqueue({ label: 'Loisir', priority: 'autonomy', payload: 'lounge' });
  const urgent = queue.enqueue({ label: 'WC urgent', priority: 'urgent_need', payload: 'toilet' });
  assert.equal(urgent.preempted.id, auto.entry.id);
  assert.equal(queue.current().label, 'WC urgent');
  const social = queue.enqueue({ label: 'Discussion', priority: 'social', payload: 'talk' });
  const user = queue.enqueue({ label: 'Ordre joueur', priority: 'user', payload: 'shower' });
  assert.equal(user.preempted.id, urgent.entry.id);
  assert.equal(queue.list().map(item => item.label).join(','), 'Ordre joueur,Discussion');
  queue.cancel(social.entry.id, 'target_unavailable');
  assert.equal(queue.complete(user.entry.id).cancelReason, 'completed');
  assert.deepEqual(cancelled, ['Loisir:preempted', 'WC urgent:preempted', 'Discussion:target_unavailable']);
});

it('diffuse les événements sociaux de proximité et gère les pistes relationnelles + sentiments', () => {
  let now = 20;
  const broadcaster = createSocialBroadcaster(() => now);
  broadcaster.emit({ id: 'dance-1', source: 'simsa', kind: 'dancing', position: { x: 0, z: 0 }, radiusCm: 200, ttlMinutes: 15 });
  assert.equal(broadcaster.sampleForListener('simsa', { x: 0, z: 0 }).length, 0);
  assert.equal(broadcaster.sampleForListener('lara-sim', { x: 150, z: 0 }).length, 1);
  assert.equal(broadcaster.sampleForListener('marissa-sim', { x: 300, z: 0 }).length, 0);
  now = 35;
  assert.equal(broadcaster.sampleForListener('lara-sim', { x: 0, z: 0 }).length, 0);

  const relations = createSimsRelationships(() => {}, () => now);
  relations.met(['simsa', 'lara-sim'], { friendship: 15, romance: 10, sentiment: 'inspired' }, ['danceTogether']);
  const rel = relationship(relations.snapshot(), 'simsa', 'lara-sim');
  assert.equal(rel.friendship, 15);
  assert.equal(rel.romance, 10);
  assert.deepEqual(activeSentiments(rel, now), [{ kind: 'inspired', until: 215 }]);
  assert.deepEqual(activeSentiments(rel, 215), []);
});

it('déclenche et retire automatiquement les buffs de détresse selon les 6 besoins Sims 4', () => {
  const moods = createSimsMoods(() => 10, () => {});
  const needs = { bladder: 80, hunger: 80, energy: 80, fun: 80, social: 80, hygiene: 80 };
  moods.syncNeedBuffs('simsa', needs);
  assert.equal(moods.emotion('simsa').emotion, 'fine');
  needs.bladder = -60;
  needs.hunger = -50;
  moods.syncNeedBuffs('simsa', needs);
  assert.equal(moods.has('simsa', 'full_bladder'), true);
  assert.equal(moods.has('simsa', 'hungry'), true);
  assert.deepEqual(moods.emotion('simsa'), { emotion: 'uncomfortable', score: 5 });
  needs.bladder = 100;
  moods.syncNeedBuffs('simsa', needs);
  assert.equal(moods.has('simsa', 'full_bladder'), false);
  assert.equal(moods.has('simsa', 'hungry'), true);
  assert.deepEqual(moods.emotion('simsa'), { emotion: 'uncomfortable', score: 2 });
});

const {
  SIM_TRAIT_ASSIGNMENTS,
  getSimTraits,
  traitNeedDecayMultiplier,
  traitAutonomyBonus,
} = require('../../src/features/scene/sims4/autonomy/traits.ts');

it('attribue 3 traits distincts par Sim et module besoins et autonomie', () => {
  for (const [sim, traits] of Object.entries(SIM_TRAIT_ASSIGNMENTS)) {
    assert.equal(traits.length, 3, `${sim} doit avoir 3 traits`);
    assert.equal(new Set(traits).size, 3, `${sim} doit avoir 3 traits distincts`);
  }
  assert.deepEqual(getSimTraits('dinatih'), ['active', 'foodie', 'neat']);
  assert.ok(traitNeedDecayMultiplier('dinatih', 'energy') < 1);
  assert.ok(traitNeedDecayMultiplier('helena-sim', 'energy') > 1);
  assert.ok(traitNeedDecayMultiplier('helena-sim', 'social') < 1);
  assert.equal(traitNeedDecayMultiplier('simsa', 'hunger'), 1);
  assert.ok(traitAutonomyBonus('marissa-sim', 'dance') > traitAutonomyBonus('helena-sim', 'dance'));
  assert.ok(traitAutonomyBonus('helena-sim', 'lounge') > traitAutonomyBonus('marissa-sim', 'lounge'));
});
