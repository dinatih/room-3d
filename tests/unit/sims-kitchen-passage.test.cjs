const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const { createSimsFurnitureQueue, SIMS_KITCHEN_RESOURCE } = require('../../src/features/scene/character/simsFurnitureQueue.ts');

const work = () => [{ type: 'USE_OBJECT' }];
const fridgeStance = { x: 90, z: 335 };
const ovenStance = { x: 56, z: 364 };
const outside = { x: 158, z: 203 };

function fixture() {
  const queue = createSimsFurnitureQueue();
  let destination = outside;
  let free = true;
  class NavigationBlockedError extends Error {}
  const { kitchenClearanceRoute } = load('src/features/scene/character/simsKitchenPassage.ts', {
    '../ai/navigation/destinations': { getZoneDestination: id => {
      assert.equal(id, 'living');
      if (!destination) throw new NavigationBlockedError();
      return destination;
    } },
    '../ai/navigation/obstacles': { getAgentProfile: () => ({ radius: 6 }) },
    '../ai/navigation/service': { NavigationBlockedError },
    '../ai/agent/agentAvoidance': { isAgentDestinationFree: () => free },
    '../ai/smartObjectRegistry': { getSmartObject: () => ({ slots: [{ slotId: 'open-pick', offset: [101.5, 0, 335] }] }) },
    '../wallData': { KITCHEN_EAST_WALL: 126, KITCHEN_WEST_WALL: 33, ROOM_D: 400 },
  });
  return { queue, route: (actor, start) => kitchenClearanceRoute(queue, actor, start),
    setDestination: target => { destination = target; }, occupy: () => { free = false; } };
}

it('fait dégager l’utilisateur sortant et le Sim en attente, en gardant la réservation jusqu’à la sortie', () => {
  const { queue, route } = fixture();
  queue.take('simsa', SIMS_KITCHEN_RESOURCE, work, true);
  assert.equal(route('simsa', ovenStance), undefined);
  assert.deepEqual(queue.take('lara-sim', SIMS_KITCHEN_RESOURCE, work, true), []);
  const clearance = [{ type: 'MOVE_TO', targetPos: [158, 0, 203] }];
  assert.deepEqual(route('simsa', ovenStance), clearance);
  assert.deepEqual(route('lara-sim', fridgeStance), clearance);
  assert.equal(route('lara-sim', outside), undefined);
  assert.deepEqual(queue.take('lara-sim', SIMS_KITCHEN_RESOURCE, work, true), []);
  assert.equal(route('simsa', outside), undefined);
  queue.release('simsa');
  assert.equal(route('lara-sim', fridgeStance), undefined);
  assert.deepEqual(queue.take('lara-sim', SIMS_KITCHEN_RESOURCE, work, true), work());
});

it('conserve l’attente normale si le poste de dégagement est occupé ou inaccessible', () => {
  const { queue, route, setDestination, occupy } = fixture();
  queue.take('simsa', SIMS_KITCHEN_RESOURCE, work, true);
  queue.take('lara-sim', SIMS_KITCHEN_RESOURCE, work, true);
  setDestination(fridgeStance);
  assert.equal(route('simsa', ovenStance), undefined);
  setDestination(null);
  assert.equal(route('simsa', ovenStance), undefined);
  setDestination(outside);
  occupy();
  assert.equal(route('simsa', ovenStance), undefined);
});
