const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

function makeController({ approach, target, rotY = 0, recoverDoorContact = () => undefined,
  scenario = [{ type: 'USE_OBJECT', objectId: 'toilet', slotId: 'use' }] }) {
  const logs = [];
  const reservations = [];
  let pos = { ...approach };
  const smartObjects = {
    toilet: {
      id: 'toilet',
      name: 'Toilettes WC',
      category: 'hygiene',
      exclusive: true,
      slots: [{ slotId: 'use', name: 'Aller aux WC', approachOffset: [approach.x, 0, approach.z], offset: [target.x, 0, target.z], rotY }],
    },
  };
  const { createSimController } = load('src/features/scene/sims4/autonomy/simController.ts', {
    '../interactions/kitchenCooking': { startCooking() {}, cancelCooking() {}, advanceCooking: () => true, kitchenCooking: {}, COOKING_DURATION: 1 },
    '../objects/definitionManager': { getObjectDefinition: id => smartObjects[id], getDefinedObject: id => smartObjects[id] },
    '../reservations/reservationHandler': { ReservationHandler: { canUseObject: () => true, isSlotOccupied: () => false, claimSlot() {}, releaseSlot() {}, releaseAllForCharacter() {} } },
    '../interactions/slotSequence': { buildSlotSequence: () => [] },
    '../interactions/slotInteractions': { getSlotDuration: () => 5 },
    '../routing/routeService': {
      clearSimsPassing() {}, createRouteState: () => ({ path: [], index: 0, target: null, graph: null, error: null, doors: new Set() }),
      followRoute: (_r, _id, current, goal, travel) => {
        const dx = goal.x - current.x, dz = goal.z - current.z;
        const d = Math.hypot(dx, dz);
        if (d <= travel) return { x: goal.x, z: goal.z };
        return { x: current.x + dx * travel / d, z: current.z + dz * travel / d };
      },
      resetRoute() {}, setRouteEvents() {}, recoverDoorContact,
      getInteractionOwner: id => id, getContainingObjectOwner: () => undefined,
      NavigationBlockedError: class extends Error {}, getNavigationGraph: () => ({ obstacles: [] }),
      describeNavigationBlock: () => '', prepareInteractionNavigation() {}, navigationDiagnostics: () => ({}),
    },
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../objects/kitchenStorageClearance': { prepareKitchenStorageAccess: () => true, releaseKitchenStorageAccess() {} },
    '../routing/obstacles': { hasSimProfile: () => true, getObstacleRevision: () => 0, furnitureClearance: () => 6, getSimProfile: () => ({ radius: 20, height: 170 }), navigationDebug: new Map(), furnitureObstacles: new Map() },
    '../routing/geometry': { distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z), inflate: p => p, pointInRing: () => false, BOOLEAN_PRECISION: 0.01 },
    '../../store/useSceneStore': { useSceneStore: { getState: () => ({ triggerAction() {}, layers: { npcCollisions: true } }) } },
    '@features/ui/AppConsole': { appLog: (_tag, msg, meta) => logs.push({ msg, ...meta }) },
    '../../animOptions': { getEstimatedClipDuration: () => 5 },
    '../../animations/animationResolver': { resolveAnimationId: id => id, getAnimationDef: () => undefined, resolveSlotAnimation: () => ({ animation: 'idle', rotY }) },
    '../cameraState': { cameraState: { positions: {} } },
    '../routing/routeGoals': { resolveInstructionCoords: instruction => instruction.type === 'WAIT' ? { tx: 0, tz: 0, label: 'WAIT' }
      : { tx: target.x, ty: 0, tz: target.z, approach, entryAnimation: 'stand-to-sit', rotY, label: 'Toilettes WC' } },
    '../routing/stallRecovery': { createStallRecovery: () => () => undefined },
    '../routing/routeDiagnostics': { createAgentDiagnostics: () => ({
      stop: undefined, hasError: false, beginFrame() {}, clearError() {},
      reportStop: ({ reason, label }) => logs.push({ action: 'nav_blocked', reason, label }),
      reportResumed() {}, traceFrame() {},
    }) },
    '../interactions/objectHooks': { isCookingSlot: () => false, isKitchenPreparedObject: () => false, onSlotEnter() {}, onSlotExit() {}, onSlotRelease() {} },
    '../routing/avoidance': {
      computeSteeringVector: () => ({ steerX: 0, steerZ: 0 }),
      computeRotYStep: (c) => c,
      turnInPlace: (cur, dst, speed, dt) => {
        const diff = dst - cur;
        const step = speed * dt;
        return Math.abs(diff) <= step ? dst : cur + Math.sign(diff) * step;
      },
      setAgentVelocity() {},
      reserveAgentDestination: (id, goal) => reservations.push({ id, goal }),
      beginActorBlockCheck() {}, endActorBlockCheck: () => new Map(), actorBlocksUnchanged: () => true,
    },
    '../routing/doorRequests': { releaseSimDoors() {} },
    '../routing/routingScope': { RoutingScope: class { run(fn) { return fn(); } clear() {} }, RoutingPending: class extends Error {} },
    '@/devLog': { devLog() {}, NAV_TRACE_ENABLED: false },
  });
  const controller = createSimController('simsa', scenario, false, () => ({ x: pos.x, y: 0, z: pos.z, rotY: 0 }));
  controller.setPostureDistance('stand-to-sit', 48);
  return { controller, logs, reservations };
}

it('resolves an arrival without attempting a zero-distance door recovery', () => {
  const spawn = { x: 188, z: 547.5 };
  const recoverySteps = [];
  const { controller } = makeController({ approach: spawn, target: spawn, scenario: [{ type: 'WAIT', duration: 0.5 }],
    recoverDoorContact: (_route, _id, position, travel) => {
      recoverySteps.push(travel);
      return { x: position.x + travel, z: position.z };
    },
  });
  controller.update(0);
  assert.equal(controller.hasResolvedSpawn, true);
  assert.equal(controller.state.x, spawn.x);
  assert.deepEqual(recoverySteps, []);
  controller.setPosition(spawn.x, 0, spawn.z);
  controller.update(0.05);
  assert.equal(recoverySteps.length, 1);
  assert.ok(controller.state.x > spawn.x);
});

it('n’émet pas de faux nav_blocked pendant turnInPlace à l’approche d’un objet', () => {
  const { controller, logs } = makeController({ approach: { x: 50, z: 566.7 }, target: { x: 50, z: 518.7 }, rotY: Math.PI });
  controller.configure({ scenario: [{ type: 'USE_OBJECT', objectId: 'toilet', slotId: 'use' }], loop: false });
  // Step 1: start moving & arrive at approach facing 0, must turn in place toward Math.PI.
  controller.update(0.016);
  controller.update(0.016);
  assert.equal(logs.filter(l => l.action === 'nav_blocked').length, 0, 'turnInPlace must never report nav_blocked');
});

it('réserve la destination active du Sim puis la libère à l’arrivée et au démontage', () => {
  const { controller, reservations } = makeController({ approach: { x: 50, z: 566.7 }, target: { x: 50, z: 518.7 }, rotY: 0 });
  controller.setPosition(50, 0, 580);
  reservations.length = 0;
  controller.configure({ scenario: [{ type: 'USE_OBJECT', objectId: 'toilet', slotId: 'use' }], loop: false });
  controller.update(0.05);
  assert.deepEqual(reservations[0], { id: 'simsa', goal: { x: 50, z: 566.7 } });
  controller.update(0.5);
  assert.deepEqual(reservations.at(-1), { id: 'simsa', goal: null }, `state=${JSON.stringify(controller.state)} reservations=${JSON.stringify(reservations)}`);
  controller.connect()();
  assert.equal(reservations.at(-1).goal, null);
});
