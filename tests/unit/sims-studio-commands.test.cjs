const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { createSimsCommandQueues, simsCommandLabel, simsMissingStock } = require('../../src/features/scene/sims4/interactions/simsaCommands.ts');
const { load } = require('../support/load-ts.cjs');
const { createSimsFurnitureQueue } = require('../../src/features/scene/sims4/reservations/simsFurnitureQueue.ts');
const { createSimsAgenda } = require('../../src/features/scene/sims4/autonomy/simsAgenda.ts');
const { createSimsHousehold, simsGroceryWait, HOUSEHOLD_SIZE, DAILY_GROCERY_CREDITS } = require('../../src/features/scene/sims4/autonomy/simsHousehold.ts');
const { lifeClock, lifeWakeDay, LIFE_MINUTES_PER_SECOND } = require('../../src/features/scene/simulationTime.ts');

const host = 'simsa', guest = 'lara-sim';
function memoryStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

it('exécute uniquement la tête de chaque file et permet de déplacer ou retirer les commandes en attente', () => {
  const started = [];
  let snapshot;
  const queue = createSimsCommandQueues(next => { snapshot = next; }, () => {}, request => started.push(request.id));
  const shower = queue.enqueue(host, { command: 'shower' });
  const fridge = queue.enqueue(host, { command: 'fridge' });
  const rest = queue.enqueue(host, { command: 'westRest' });
  const meal = queue.enqueue(guest, { command: 'leftover' });
  queue.move(host, rest, -1);
  assert.deepEqual(snapshot[host].map(item => item.id), [shower, rest, fridge]);
  queue.phase(host, fridge, 'running');
  queue.phase(host, shower, 'running');
  queue.phase(guest, meal, 'running');
  queue.move(host, rest, -1);
  assert.equal(queue.head(host).id, shower);
  queue.remove(host, fridge);
  queue.phase(host, shower, 'paused');
  assert.equal(queue.head(host).id, shower);
  queue.phase(host, shower, 'running');
  queue.phase(host, shower, 'done');
  assert.equal(queue.head(host).id, rest);
  assert.equal(queue.head(guest).id, meal);
  assert.deepEqual(started, [shower, meal, shower]);
});

it('attend la sortie du meuble avant de remettre la file en marche après une annulation', () => {
  const furniture = createSimsFurnitureQueue();
  const route = () => [{ type: 'USE_OBJECT', smartObjectId: 'shower' }];
  const target = { id: 'shower', label: 'Douche' };
  const queue = createSimsCommandQueues(() => {}, furniture.cancel, () => {});
  const shower = queue.enqueue(host, { command: 'shower' });
  const next = queue.enqueue(host, { command: 'westRest' });
  furniture.take(host, 'shower', route, true, target);
  queue.phase(host, shower, 'running');
  queue.remove(host, shower);
  assert.equal(queue.head(host).phase, 'cancelling');
  assert.equal(furniture.take(guest, 'shower', route, true, target).length, 0);
  queue.phase(host, shower, 'done');
  assert.equal(queue.head(host).id, shower);
  furniture.release(host);
  queue.phase(host, shower, 'cancelled');
  assert.equal(queue.head(host).id, next);
  assert.equal(furniture.take(guest, 'shower', route, true, target).length, 1);
});

it('identifie le stock requis pour la commande de frigo et le dîner', () => {
  assert.match(simsMissingStock({ command: 'leftover' }, { ingredients: 12, portions: 0 }, 4), /Aucune portion/);
  assert.match(simsMissingStock({ command: 'mealTogether' }, { ingredients: 1, portions: 1 }, 4), /2 portions/);
  assert.equal(simsMissingStock({ command: 'mealTogether' }, { ingredients: 2, portions: 0 }, 4), undefined);
});

it('réessaie le dîner à ×10, lance une seule commande et conserve le lancement au rechargement', () => {
  const storage = memoryStorage();
  const agenda = createSimsAgenda(storage, () => {});
  const queue = createSimsCommandQueues(() => {}, () => {}, request => agenda.start(request.eventId));
  agenda.save({ kind: 'dinner', day: 1, time: '08:02', host, guest }, 0);
  const frame = LIFE_MINUTES_PER_SECOND * 10 / 60;
  let launches = 0;
  let stock = false;
  const dispatch = event => {
    if (!stock) return 'Il faut 2 portions';
    if (!queue.head(host)) {
      launches++;
      queue.enqueue(host, { command: 'mealTogether', partner: guest, eventId: event.id });
    }
  };
  for (let now = 0; now < 4; now += frame) agenda.tick(now, dispatch);
  assert.equal(agenda.events[0].status, 'waiting');
  assert.equal(agenda.events[0].reason, 'Il faut 2 portions');
  stock = true;
  for (let now = 4; now < 6; now += frame) agenda.tick(now, dispatch);
  assert.equal(queue.head(host).command, 'mealTogether');
  queue.phase(host, queue.head(host).id, 'running');
  queue.phase(host, queue.head(host).id, 'done');
  agenda.tick(10, dispatch);
  const reloaded = createSimsAgenda(storage, () => {});
  reloaded.tick(11, dispatch);
  assert.equal(reloaded.events[0].status, 'started');
  assert.equal(launches, 1);
});

it('permet de modifier et annuler avant le départ, puis marque les rendez-vous dépassés ou bloqués', () => {
  const storage = memoryStorage();
  let agenda = createSimsAgenda(storage, () => {});
  const input = { kind: 'visit', day: 1, time: '08:10', host, guest };
  assert.match(agenda.save({ ...input, guest: host }, 0), /deux Sims/);
  agenda.save(input, 0);
  const first = agenda.events[0].id;
  agenda.save({ ...input, time: '08:15' }, 0, first);
  agenda.save({ ...input, time: '08:20' }, 0);
  agenda.save({ ...input, time: '08:30' }, 0);
  agenda.cancel(agenda.events[2].id);
  agenda.tick(18, () => assert.fail('Lancement rétroactif'), 8);
  assert.equal(agenda.events[0].status, 'missed');
  agenda.tick(20, () => 'Table occupée');
  agenda = createSimsAgenda(storage, () => {});
  assert.equal(agenda.events[1].status, 'waiting');
  agenda.tick(79.99, () => 'Table occupée');
  assert.equal(agenda.events[1].status, 'waiting');
  agenda.tick(80, () => assert.fail('Lancement après une heure'));
  assert.equal(agenda.events[1].status, 'missed');
  assert.equal(agenda.events[1].reason, 'Table occupée');
  assert.equal(agenda.events[2].status, 'cancelled');
});

it('achète selon le stock physique, débite un achat partiel et renouvelle le solde une fois au réveil', () => {
  const storage = memoryStorage();
  storage.setItem('studio-sims-household', JSON.stringify({ ingredients: HOUSEHOLD_SIZE + 1, groceryCredits: 1 }));
  const house = createSimsHousehold(() => {}, storage);
  assert(house.reserveIngredients(host, 4));
  house.shop(50, lifeWakeDay(lifeClock(50)));
  assert.equal(house.inventory().ingredients, HOUSEHOLD_SIZE + 1);
  assert.equal(house.inventory().groceryCredits, 1);
  house.collectIngredients(host);
  house.shop(51, lifeWakeDay(lifeClock(51)));
  assert.equal(house.inventory().ingredients, HOUSEHOLD_SIZE - 2);
  assert.equal(house.inventory().groceryCredits, 0);
  assert.deepEqual(house.inventory().lastPurchase, { minutes: 51, quantity: 1 });
  assert.match(simsGroceryWait(house.inventory()), /Budget épuisé/);
  const restored = createSimsHousehold(() => {}, storage);
  assert.deepEqual(restored.inventory(), house.inventory());
  const beforeWake = 22 * 60 - 1;
  restored.shop(beforeWake, lifeWakeDay(lifeClock(beforeWake)));
  assert.equal(restored.inventory().ingredients, HOUSEHOLD_SIZE - 2);
  const wake = beforeWake + 1;
  restored.shop(wake, lifeWakeDay(lifeClock(wake)));
  assert.equal(restored.inventory().ingredients, HOUSEHOLD_SIZE - 2 + DAILY_GROCERY_CREDITS);
  assert.equal(restored.inventory().groceryCredits, 0);
  restored.shop(wake + 1, lifeWakeDay(lifeClock(wake + 1)));
  restored.shop(0, lifeWakeDay(lifeClock(0)));
  assert.equal(restored.inventory().groceryCredits, 0);
});

const householdAnimations = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const THREE = require('three');

function loadInteractions(isSlotOccupied = () => false) {
  const { LOUNGE_DRINK_SEQUENCES } = require('../../src/features/sims4-comparison/sims4LoungeDrinks.ts');
  const slots = {
    'sofa-garden-east': [{ slotId: 'lounge' }],
    'vasque-sdb': [{ slotId: 'shave-makeup', rotY: Math.PI }],
  };
  return load('src/features/scene/sims4/interactions/simsInteractions.ts', {
    '../../animations/postureTransition': require('../../src/features/scene/animations/postureTransition.ts'),
    '../../simulationTime': require('../../src/features/scene/simulationTime.ts'),
    three: THREE,
    '../reservations/occupancyManager': { OccupancyManager: { isSlotOccupied, canUseObject: () => true } },
    '../routing/obstacles': { furnitureObstacles: new Map(Object.keys(slots).map(owner => [owner, { owner }])) },
    '../objects/smartObjectRegistry': { getSmartObject: id => ({ slots: slots[id] }) },
    '../../../sims4-comparison/sims4HouseholdAnimations': householdAnimations,
    '../../../sims4-comparison/sims4LoungeDrinks': { LOUNGE_DRINK_SEQUENCES },
    '../autonomy/simsProfiles': require('../../src/features/scene/sims4/autonomy/simsProfiles.ts'),
    '../reservations/simsFurnitureQueue': { SIMS_KITCHEN_RESOURCE: 'kitchen' },
    '../../store/useSceneStore': { useSceneStore: {} },
    '../../items/Fridge': { FRIDGE_DOOR_DURATION: 0.5 },
    '../../items/NinjaSP101': { NINJA_DOOR_DURATION: 0.5 },
    '../../items/Freezer': { FREEZER_DOOR_DURATION: 0.5 },
    '../../items/toiletAnimation': require('../../src/features/scene/items/toiletAnimation.ts'),
    '../postures/simsToilet': require('../../src/features/scene/sims4/postures/simsToilet.ts'),
    '../postures/simsSeatedAnimations': require('../../src/features/scene/sims4/postures/simsSeatedAnimations.ts'),
  });
}

it('libelle une commande smartObject et fait tourner les variantes du canapé sans répétition immédiate', () => {
  assert.equal(simsCommandLabel({
    command: 'smartObject',
    smartObject: { objectId: 'sofa-garden-east', slotId: 'lounge', label: 'Canapé Jardin Est · Se détendre au centre' },
  }), 'Canapé Jardin Est · Se détendre au centre');
  const { interactionActivityForSlot, interactionRoute } = loadInteractions();
  assert.equal(interactionActivityForSlot('sofa-garden-east', 'lounge'), 'lounge');
  assert.equal(interactionActivityForSlot('cuisine-group', 'clean-counter'), 'cleanCounter');
  const count = 12 + householdAnimations.SIMS4_LOUNGE_VARIATIONS.length;
  const picks = Array.from({ length: count }, () => interactionRoute('lounge', host, true)[0].animation);
  assert.equal(picks[0], 'a2o_loungeChair_drinkBottle_start_x');
  assert.equal(new Set(picks).size, count);
  const next = interactionRoute('lounge', host, true)[0].animation;
  assert.notEqual(next, picks[picks.length - 1]);
});

it('réserve la vasque pour le rasage et termine la routine au dernier clip', () => {
  let occupied = true;
  const { interactionActivityForSlot, interactionRoute, INTERACTION_CLIPS, createInteractionPlayback } = loadInteractions(() => occupied);
  const clips = householdAnimations.SIMS4_SHAVE_ROUTINES.faceMirror;
  assert.equal(interactionActivityForSlot('vasque-sdb', 'shave-makeup'), 'mirror');
  assert.deepEqual(interactionRoute('shaveFace', 'dinatih', true), []);
  occupied = false;
  const [step] = interactionRoute('shaveFace', 'dinatih', true);
  assert.equal(step.type, 'USE_OBJECT');
  assert.equal(step.smartObjectId, 'vasque-sdb');
  assert.equal(step.slotId, 'shave-makeup');
  assert.equal(step.waitForAnimation, true);
  assert.equal(step.animation, clips[0]);
  assert.ok(clips.every(clip => INTERACTION_CLIPS.includes(clip)));

  const mixer = new THREE.AnimationMixer(new THREE.Group());
  const root = new THREE.Bone();
  root.name = 'b__ROOT_bind__';
  mixer.getRoot().add(root);
  const playback = createInteractionPlayback(mixer, INTERACTION_CLIPS.map(name => new THREE.AnimationClip(name, 1, [
    new THREE.VectorKeyframeTrack('b__ROOT_bind__.position', [0, 1], [0, 0, 0, 0, 0, 0]),
    new THREE.QuaternionKeyframeTrack('b__ROOT_bind__.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
  ])));
  const { createSimsMorning } = require('../../src/features/scene/sims4/autonomy/simsMorning.ts');
  const morning = createSimsMorning('dinatih');
  const clock = { day: 1, time: '09:00' };
  for (const [index, clip] of clips.entries()) {
    const frame = playback.sample(step.animation);
    assert.equal(frame.status, 'shaveFace');
    assert.equal(frame.action.getClip().name, clip);
    assert.equal(frame.final, index === clips.length - 1);
    frame.action.reset().play();
    mixer.update(frame.action.getClip().duration);
    assert.equal(frame.action.time, frame.action.getClip().duration);
    morning.observe(clip, clock);
    assert.equal(morning.tasks(clock, true).includes('shaveFace'), !frame.final);
  }
});
