const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const profiles = require('../../src/features/scene/character/simsProfiles.ts');
const dining = require('../../src/features/scene/simsDining.ts');
const { createSimsHousehold } = require('../../src/features/scene/character/simsHousehold.ts');
const { createSimsRelationships } = require('../../src/features/scene/character/simsRelationships.ts');

const ids = ['simsa', 'lara-sim', 'sims-native', 'sims-mannequin'];
function fixture(tableReserved = () => false, onRelations = () => {}) {
  const seats = new Map();
  const house = createSimsHousehold(() => {});
  const relationships = createSimsRelationships(onRelations);
  const { createSimsDuoScenes, bindSimsDuoActor } = load('src/features/scene/character/simsDuoScenes.ts', {
    three: {},
    '../ai/agent/agentAvoidance': {}, '../ai/navigation/destinations': {}, '../ai/navigation/geometry': {},
    '../ai/navigation/groundElevation': {}, '../ai/navigation/obstacles': {}, '../ai/navigation/service': {},
    '../ai/occupancyManager': { OccupancyManager: {
      claimSlot(object, seat, actor) {
        const key = `${object}:${seat}`;
        if (seats.has(key)) return false;
        seats.set(key, actor);
        return true;
      },
      releaseSlot(object, seat, actor) { const key = `${object}:${seat}`; if (seats.get(key) === actor) seats.delete(key); },
    } },
    '../simsDining': dining,
    './simsProfiles': profiles,
    '../../sims4-comparison/sims4Hug': {}, '../../sims4-comparison/sims4HouseholdAnimations': {
      SIMS4_HOUSEHOLD: { tableTalk: ['tableTalk'], tableListen: ['tableListen'] },
    },
    './simsSeating': {
      bedSeatObjects: () => ['bed-west', 'bed-east'], WEST_SOFA: 'sofa-garden-west', EAST_SOFA: 'sofa-garden-east',
      freeSimsSeats: (_actor, objects) => objects.flatMap(id =>
        Array.from({ length: id.startsWith('bed') ? 3 : 2 }, (_, index) => ({ id, slot: `seat-${index}` }))),
    },
    './simsaCommands': require('../../src/features/scene/character/simsaCommands.ts'),
    './simsaLife': {
      preferredTableSeat: actor => actor === 'simsa' || actor === 'sims-native' ? 'south' : 'north',
      tableRoute: (_actor, activity, seat, table) => [{ animation: activity, slotId: seat, smartObjectId: table, type: 'USE_OBJECT' }],
      startSimsMeal: (_actor, _house, _request, guests, menu) => ({ guests, menu }),
    },
  });
  return { scenes: createSimsDuoScenes(tableReserved, house, relationships), bindSimsDuoActor, seats, house };
}

it('attend que la table soit libérée par un convive en route', () => {
  let reserved = true;
  const { scenes } = fixture(() => reserved);
  scenes.register('simsa', () => true, () => ({}), () => undefined);
  scenes.register('lara-sim', () => true, () => ({}), () => undefined);
  assert.equal(scenes.invite('simsa', 'table', {}), false);
  reserved = false;
  assert.equal(scenes.invite('simsa', 'table', {}), true);
});

it('réserve quatre places, attend le dernier invité et crédite les six relations', () => {
  let observed;
  const { scenes, bindSimsDuoActor, seats } = fixture(undefined, state => { observed = state; });
  const request = { id: 1, command: 'groupTable', phase: 'waiting' };
  for (const id of ids) scenes.register(id, () => true, () => ({}), () => id === 'simsa' ? request : undefined);
  assert(scenes.invite('simsa', 'groupTable', {}, request));
  assert.equal(seats.size, 4);
  const actors = ids.map(id => bindSimsDuoActor(id, scenes, () => {}, () => false, () => {}));
  actors.forEach(actor => assert(actor.boundary()));
  const frames = actors.slice(0, 3).map((actor, index) => actor.frame(index === 0 ? 'tableTalk' : 'tableListen', true));
  scenes.tick(1);
  assert.equal(scenes.current.time, null);
  frames.push(actors[3].frame('tableListen', true));
  scenes.tick(1);
  assert.equal(scenes.current.time, 0);
  frames.forEach(frame => frame.played());
  scenes.tick(28);
  actors.forEach(actor => actor.boundary());
  assert.equal(seats.size, 0);
  assert.equal(Object.keys(observed).length, 6);
});

it('garde une discussion active pendant un départ, une arrivée et un retour', () => {
  const { scenes, bindSimsDuoActor, seats } = fixture();
  const request = { id: 1, command: 'groupTable', guests: ids.slice(1, 3), phase: 'waiting' };
  ids.forEach(id => scenes.register(id, () => true, () => ({}), () => id === 'simsa' ? request : undefined));
  assert(scenes.invite('simsa', 'groupTable', {}, request));
  const actors = ids.map(id => bindSimsDuoActor(id, scenes, () => {}, () => false, () => {}));
  const frame = index => actors[index].frame(index === 0 ? 'tableTalk' : 'tableListen', true);
  actors.slice(0, 3).forEach(actor => assert(actor.boundary()));
  [0, 1, 2].forEach(frame);
  scenes.tick(0);
  scenes.tick(8);
  assert(scenes.requestJoin(ids[3]));
  assert(actors[3].boundary());
  assert.equal(frame(0).time, 8);
  assert.equal(frame(3).time, 8);
  assert.equal(seats.size, 4);
  assert(scenes.requestBreak(ids[2]));
  assert(frame(2).complete);
  assert(!frame(0).complete);
  assert(!actors[2].boundary());
  scenes.tick(24);
  assert(!frame(0).complete);
  scenes.returnFromBreak(ids[2]);
  assert(actors[2].boundary());
  assert.equal(frame(2).time, 32);
  scenes.requestLeave(ids[1]);
  assert(frame(1).complete);
  assert(!actors[1].boundary());
  assert.equal(seats.size, 3);
  scenes.tick(1);
  assert(!frame(0).complete);
  scenes.tick(19);
  assert(frame(0).complete);
});

it('désigne un seul cuisinier autonome et prépare pour les Sims qui ont faim', () => {
  const { scenes } = fixture();
  ids.forEach((id, index) => scenes.register(id, () => true, () => ({}), () => undefined, () => index === 3 ? 0.1 : 0.65));
  assert.equal(scenes.startMeal('simsa', 'betweenMeals'), undefined);
  const hot = scenes.startMeal('simsa', 'mealtime');
  assert.deepEqual(hot.guests, ['sims-native', 'lara-sim']);
  assert.equal(hot.menu, 'hot');
  assert.equal(scenes.startMeal('lara-sim', 'mealtime'), undefined);
  scenes.releaseCook('simsa');
  assert.equal(scenes.startMeal('simsa', 'breakfast').menu, 'breakfast');
  scenes.releaseCook('simsa');
  scenes.register('simsa', () => true, () => ({}), () => undefined, () => 0.9);
  assert.equal(scenes.startMeal('simsa', 'mealtime').menu, 'cold');
});

it('sélectionne deux invités et trois places sur le même lit', () => {
  const { scenes, seats } = fixture();
  const request = { id: 1, command: 'groupTable', phase: 'waiting', guests: ['lara-sim', 'sims-mannequin'], venue: 'beds' };
  ids.forEach(id => scenes.register(id, () => true, () => ({}), () => id === 'simsa' ? request : undefined));
  assert(scenes.invite('simsa', 'groupTable', {}, request));
  assert.deepEqual([...scenes.current.places.keys()], ['simsa', ...request.guests]);
  assert.equal(seats.size, 3);
  assert([...seats.keys()].every(slot => slot.startsWith('bed-west:')));
});

it('répartit quatre Sims sur les deux canapés du jardin', () => {
  const { scenes, seats } = fixture();
  const request = { id: 1, command: 'groupTable', phase: 'waiting', venue: 'sofas' };
  ids.forEach(id => scenes.register(id, () => true, () => ({}), () => id === 'simsa' ? request : undefined));
  assert(scenes.invite('simsa', 'groupTable', {}, request));
  assert.equal(seats.size, 4);
  assert.deepEqual(new Set([...seats.keys()].map(slot => slot.split(':')[0])), new Set(['sofa-garden-west', 'sofa-garden-east']));
});

it('privilégie une affinité durable et alterne après une rencontre récente', () => {
  const relations = createSimsRelationships(() => {});
  const rank = () => relations.rank('simsa', ['lara-sim', 'sims-native'], 'lara-sim')[0];
  assert.equal(rank(), 'lara-sim');
  relations.met(['simsa', 'lara-sim'], 1);
  assert.equal(rank(), 'sims-native');
  relations.met(['simsa', 'lara-sim'], 2);
  assert.equal(rank(), 'lara-sim');
});

it('assigne deux places et attend les deux acteurs pour les six paires dans les deux sens', () => {
  for (const host of ids) for (const partner of ids.filter(id => id !== host)) {
    const { scenes, bindSimsDuoActor, seats } = fixture();
    const request = { id: 1, command: 'table', phase: 'waiting', partner };
    scenes.register(host, () => true, () => ({}), () => request);
    scenes.register(partner, () => true, () => ({}), () => undefined);
    const entered = new Map();
    const outcome = new Map();
    const participant = id => bindSimsDuoActor(id, scenes, route => entered.set(id, route[0]), () => false, (_, success) => outcome.set(id, success));
    const initiator = participant(host), guest = participant(partner);
    assert(scenes.invite(host, 'table', {}, request));
    assert(initiator.boundary());
    assert(guest.boundary());
    assert.equal(entered.get(host).animation, 'tableTalk');
    assert.equal(entered.get(partner).animation, 'tableListen');
    assert.notEqual(entered.get(host).slotId, entered.get(partner).slotId);
    assert.equal(initiator.frame('tableTalk', true).time, null);
    scenes.tick(1);
    assert.equal(initiator.frame('tableTalk', true).time, null);
    assert.equal(guest.frame('tableListen', true).time, null);
    scenes.tick(1);
    assert.equal(initiator.frame('tableTalk', true).time, 0);
    scenes.tick(1);
    const actorFrame = initiator.frame('tableTalk', true), guestFrame = guest.frame('tableListen', true);
    assert.equal(actorFrame.time, guestFrame.time);
    actorFrame.played();
    assert.equal(actorFrame.complete, false);
    guestFrame.played();
    assert(actorFrame.complete);
    assert(initiator.boundary());
    assert.equal(guest.boundary(), false);
    assert.equal(initiator.boundary(), false);
    assert.equal(seats.size, 0);
    assert.deepEqual([...outcome.values()], [true, true]);
  }
});

it('donne la priorité au plus ancien duo quand deux demandes ont un participant commun', () => {
  const { scenes } = fixture();
  const older = { id: 1, command: 'mealTogether', phase: 'waiting', partner: 'sims-native' };
  const newer = { id: 2, command: 'hug', phase: 'waiting', partner: 'simsa' };
  scenes.register('simsa', () => true, () => ({}), () => older);
  scenes.register('sims-native', () => true, () => ({}), () => newer);
  assert(scenes.hasPriority('simsa', older));
  assert.equal(scenes.hasPriority('sims-native', newer), false);
  assert(scenes.hasIncomingRequest('sims-native'));
  older.phase = 'cancelled';
  assert(scenes.hasPriority('sims-native', newer));
  assert.equal(scenes.hasIncomingRequest('sims-native'), false);
});
