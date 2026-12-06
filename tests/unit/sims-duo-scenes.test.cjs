const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

const ids = ['simsa', 'lara-sim', 'sims-native', 'sims-mannequin'];
function fixture(tableReserved = () => false) {
  const seats = new Map();
  const { createSimsDuoScenes, bindSimsDuoActor } = load('src/features/scene/character/simsDuoScenes.ts', {
    three: {},
    '../ai/agent/agentAvoidance': {}, '../ai/navigation/destinations': {}, '../ai/navigation/geometry': {},
    '../ai/navigation/groundElevation': {}, '../ai/navigation/obstacles': {}, '../ai/navigation/service': {},
    '../ai/occupancyManager': { OccupancyManager: {
      claimSlot(_object, seat, actor) {
        if (seats.has(seat)) return false;
        seats.set(seat, actor);
        return true;
      },
      releaseSlot(_object, seat, actor) { if (seats.get(seat) === actor) seats.delete(seat); },
    } },
    '../simsDining': { SIMS_TABLE: 'sims-table' },
    '../../sims4-comparison/sims4Hug': {}, '../../sims4-comparison/sims4HouseholdAnimations': {},
    './simsaCommands': require('../../src/features/scene/character/simsaCommands.ts'),
    './simsaLife': {
      preferredTableSeat: actor => actor === 'simsa' || actor === 'sims-native' ? 'south' : 'north',
      tableRoute: (_actor, activity, seat) => [{ animation: activity, slotId: seat, type: 'USE_OBJECT' }],
    },
  });
  return { scenes: createSimsDuoScenes(tableReserved), bindSimsDuoActor, seats };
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
