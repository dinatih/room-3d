const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const {
  createBuffManager,
  dominantEmotion,
  hasActiveBuff,
} = require('../../src/features/scene/sims4/autonomy/buffs.ts');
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
  const moods = createBuffManager(() => now, () => {});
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
    portions: 3, ingredients: 9, dishes: 3, counter: 4, sink: 0, basin: 0, toilet: 5, bathtub: 0, shower: 0,
    dust: { living: 20, bathroom: 0, corridor: 60, west_neighbor: 0, east_neighbor: 75 },
    groceryCredits: 12, groceryDay: 1,
  };
  assert.equal(cleanlinessFromDirt(0, 4), 'clean');
  assert.equal(cleanlinessFromDirt(3, 4), 'used');
  assert.equal(cleanlinessFromDirt(4, 4), 'dirty');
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
  store.set('shower', { chore: 'cleanShower', dirt: 6 });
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
  createRelationships,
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

  const relations = createRelationships(() => {}, () => now);
  relations.met(['simsa', 'lara-sim'], { friendship: 15, romance: 10, sentiment: 'inspired' }, ['danceTogether']);
  const rel = relationship(relations.snapshot(), 'simsa', 'lara-sim');
  assert.equal(rel.friendship, 15);
  assert.equal(rel.romance, 10);
  assert.deepEqual(activeSentiments(rel, now), [{ kind: 'inspired', until: 215 }]);
  assert.deepEqual(activeSentiments(rel, 215), []);
});

it('déclenche et retire automatiquement les buffs de détresse selon les 6 besoins Sims 4', () => {
  const moods = createBuffManager(() => 10, () => {});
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

const { createCommandQueues } = require('../../src/features/scene/sims4/interactions/commands.ts');
const { emotionIntensity, emotionLabel } = require('../../src/features/scene/sims4/autonomy/buffs.ts');
const { traitBuffForBroadcast } = require('../../src/features/scene/sims4/autonomy/traits.ts');
const { createRoutineScheduler, getScheduledRoutines } = require('../../src/features/scene/sims4/autonomy/routines.ts');
const { currentOutfitForActor, resolveActorOutfitGlb } = require('../../src/features/scene/sims4/autonomy/simInfo.ts');
const { canRunSuperInteraction, resolveAsmBranch } = require('../../src/features/scene/sims4/tuning.ts');

it('priorise et préempte la file de commandes selon INTERACTION_PRIORITY_RANK', () => {
  const queue = createCommandQueues(() => {}, () => {}, () => {});
  const auto = queue.enqueue('simsa', { command: 'westRest' }, 'autonomy');
  queue.phase('simsa', auto, 'running');
  const social = queue.enqueue('simsa', { command: 'hug' }, 'social');
  assert.equal(queue.head('simsa').id, auto);
  assert.equal(queue.head('simsa').phase, 'cancelling');
  assert.equal(queue.head('simsa').cancelReason, 'preempted');
  assert.equal(queue.snapshot().simsa[1].id, social);
  const urgent = queue.enqueue('simsa', { command: 'shower' }, 'urgent_need');
  assert.equal(queue.snapshot().simsa[1].id, urgent);
  queue.clear('simsa', 'scene_aborted');
  assert.equal(queue.head('simsa').cancelReason, 'scene_aborted');
  assert.equal(queue.snapshot().simsa.length, 1);
});

it('synchronise ObjectStates avec household sans écraser power', () => {
  const store = createObjectStateStore();
  store.setPower('fridge', true);
  store.syncHousehold({
    portions: 2, ingredients: 5, dishes: 4, counter: 0, sink: 0, basin: 0, toilet: 5, bathtub: 0, shower: 0,
    dust: { living: 0, bathroom: 0, corridor: 0, west_neighbor: 0, east_neighbor: 0 },
    groceryCredits: 12, groceryDay: 1,
  });
  assert.equal(store.get('fridge').power, true);
  assert.equal(store.get('fridge').servings, 2);
  assert.equal(store.get('cuisine-group').needsCleaning, true);
  assert.equal(store.get('toilet').needsCleaning, true);
});

it('étend PostureGraph avec bed/shower/bath/carry et conserve les transitions via stand', () => {
  assert.equal(getPostureNode('carry').mobile, true);
  assert.equal(getPostureNode('bed').mobile, false);
  const path = findPosturePath('bed', 'shower');
  assert.deepEqual(path.map(edge => `${edge.from}->${edge.to}`), ['bed->stand', 'stand->shower']);
});

it('gère intensité émotionnelle, buffs par trait/broadcast, sentiments dans rank() et décroissance', () => {
  assert.equal(emotionIntensity('fine', 0), 'none');
  assert.equal(emotionIntensity('happy', 2), 'normal');
  assert.equal(emotionIntensity('happy', 4), 'very');
  assert.equal(emotionLabel('happy', 4), 'Très heureux');
  assert.equal(traitBuffForBroadcast('dinatih', 'cooking'), 'delicious_aroma');
  assert.equal(traitBuffForBroadcast('dinatih', 'dirty_fixture'), 'dirty_surroundings');
  assert.equal(traitBuffForBroadcast('helena-sim', 'music'), undefined);

  let now = 10;
  const rels = createRelationships(() => {}, () => now);
  rels.met(['simsa', 'marissa-sim'], { friendship: 20, sentiment: 'close' }, ['hug']);
  rels.met(['simsa', 'dinatih'], { friendship: 20, sentiment: 'hurt' }, []);
  const ranked = rels.rank('simsa', ['dinatih', 'marissa-sim'], 'dinatih');
  assert.equal(ranked[0], 'marissa-sim');
  now = 250;
  rels.decay(120);
  const decayed = relationship(rels.snapshot(), 'simsa', 'marissa-sim');
  assert.equal(decayed.friendship, 19);
  assert.deepEqual(decayed.sentiments, []);
});

it('gère le scheduler de routines générique, la résolution de tenues, les préconditions SI et les branches ASM', () => {
  const scheduled = getScheduledRoutines('dinatih', '23:45');
  assert.ok(scheduled.some(r => r.id === 'dinatih_wake_up'));
  assert.ok(scheduled.some(r => r.id === 'dinatih_bedtime'));
  const scheduler = createRoutineScheduler('dinatih');
  assert.ok(scheduler.due({ day: 1, time: '08:05' }, 'wake').some(r => r.id === 'dinatih_wake_up'));
  scheduler.complete('dinatih_wake_up', { day: 1 });
  assert.equal(scheduler.due({ day: 1, time: '08:10' }, 'wake').length, 0);
  assert.equal(scheduler.due({ day: 2, time: '08:10' }, 'wake').length, 1);

  assert.equal(currentOutfitForActor({ sleeping: true }), 'SLEEP');
  assert.equal(currentOutfitForActor({ bathing: true }), 'BATHING');
  assert.equal(currentOutfitForActor({ underwear: true }), 'UNDERWEAR');
  assert.equal(currentOutfitForActor({ nude: true }), 'NUDE');
  assert.equal(resolveActorOutfitGlb('dinatih', '/models/dinatih_everyday.glb', 'SLEEP'), '/models/dinatih_sleep.glb');
  assert.equal(resolveActorOutfitGlb('dinatih', '/models/dinatih_everyday.glb', 'BATHING'), '/models/dinatih_bathing.glb');
  assert.equal(resolveActorOutfitGlb('dinatih', '/models/dinatih_everyday.glb', 'UNDERWEAR'), '/models/dinatih_underwear.glb');
  assert.equal(resolveActorOutfitGlb('dinatih', '/models/dinatih_everyday.glb', 'NUDE'), '/models/dinatih_nude.glb');

  const si = {
    id: 'test_si',
    label: 'Test',
    availability: 'ready',
    preconditions: { minEnergy: 0, weather: 'dry' },
  };
  assert.equal(canRunSuperInteraction(si, { energy: 10, dry: true }), true);
  assert.equal(canRunSuperInteraction(si, { energy: -10, dry: true }), false);
  assert.equal(canRunSuperInteraction(si, { energy: 10, dry: false }), false);

  const asm = {
    initialState: 'start',
    states: {
      start: { id: 'start', roles: { actor: { clip: 'a' } }, durationSeconds: 1, loop: false, branches: { fail: 'abort', ok: 'done' } },
      done: { id: 'done', roles: { actor: { clip: 'b' } }, durationSeconds: 1, loop: false },
      abort: { id: 'abort', roles: { actor: { clip: 'c' } }, durationSeconds: 1, loop: false },
    },
  };
  assert.equal(resolveAsmBranch(asm, 'start', 'fail'), 'abort');
  assert.equal(resolveAsmBranch(asm, 'start', 'ok'), 'done');
  assert.throws(() => resolveAsmBranch(asm, 'start', 'unknown'));
});

it('teste le swap SkinnedMesh de tenue sans perdre les os vivants', () => {
  const THREE = require('three');
  const { createOutfitSwapper } = require('../../src/features/scene/sims4/outfitSwap.ts');
  const makeRig = (color) => {
    const root = new THREE.Group();
    const bone = new THREE.Bone();
    bone.name = 'b__ROOT_bind__';
    root.add(bone);
    const geom = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ color });
    const mesh = new THREE.SkinnedMesh(geom, mat);
    mesh.name = 'Sims4_RealSim';
    mesh.add(bone);
    mesh.bind(new THREE.Skeleton([bone]));
    root.add(mesh);
    return { root, mesh, bone };
  };
  const base = makeRig(0x00ff00);
  const bathing = makeRig(0xff0000);
  const swapper = createOutfitSwapper(base.root, true);
  swapper.apply('BATHING', bathing.root);
  assert.equal(base.mesh.visible, false);
  const swapped = base.root.children.find(child => child.userData.__isOutfitSwapMesh);
  assert.ok(swapped);
  assert.equal(swapped.visible, true);
  assert.equal(swapped.skeleton.bones[0], base.bone);
  swapper.apply('EVERYDAY', undefined);
  assert.equal(base.mesh.visible, true);
  assert.equal(swapped.visible, false);
  swapper.dispose();
  assert.equal(base.root.children.some(child => child.userData.__isOutfitSwapMesh), false);
});

it('isole dryWithTowel/applyLotion dans morning.observe selon le slot actif', () => {
  const { createSimsMorning } = require('../../src/features/scene/sims4/autonomy/morning.ts');
  const { SIMS4_HOUSEHOLD } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
  const morning = createSimsMorning('dinatih');
  const clock = { day: 1, time: '09:00' };
  const dryEnd = SIMS4_HOUSEHOLD.dryWithTowel[SIMS4_HOUSEHOLD.dryWithTowel.length - 1];
  const lotionEnd = SIMS4_HOUSEHOLD.applyLotion[SIMS4_HOUSEHOLD.applyLotion.length - 1];
  morning.observe(dryEnd, clock, 'take-shower-1');
  assert.equal(morning.tasks(clock, true).includes('dryWithTowel'), true);
  morning.observe(dryEnd, clock, 'dry-with-towel');
  assert.equal(morning.tasks(clock, true).includes('dryWithTowel'), false);
  morning.observe(lotionEnd, clock);
  assert.equal(morning.tasks(clock, true).includes('applyLotion'), true);
  assert.equal(morning.tasks(clock, true).includes('cologne'), false);
  morning.observe(lotionEnd, clock, 'apply-lotion');
  assert.equal(morning.tasks(clock, true).includes('applyLotion'), false);
});
