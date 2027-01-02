const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

it('ne saute pas eglantine-shower avec skipWhenUnavailable et conserve le skip pour les meubles absents', () => {
  const smartObjects = {
    'eglantine-shower': {
      id: 'eglantine-shower',
      name: 'Douche (Églantine)',
      category: 'hygiene',
      exclusive: true,
      builtInFixture: true,
      slots: [{ slotId: 'shower', name: 'Prendre une douche', approachOffset: [-300, 0, 580], offset: [-350, 15, 648], rotY: Math.PI / 2 }],
    },
    'missing-chair': {
      id: 'missing-chair',
      name: 'Chaise absente',
      category: 'seating',
      slots: [{ slotId: 'sit', name: 'S’asseoir', offset: [0, 0, 0], rotY: 0 }],
    },
  };
  const { createSimController } = load('src/features/scene/sims4/autonomy/simController.ts', {
    '../interactions/kitchenCooking': { startCooking() {}, cancelCooking() {}, advanceCooking: () => true, kitchenCooking: {}, COOKING_DURATION: 1 },
    '../objects/definitionManager': { getDefinedObject: id => smartObjects[id], getObjectDefinition: id => smartObjects[id] },
    '../reservations/reservationHandler': { ReservationHandler: { canUseObject: () => true, isSlotOccupied: () => false, claimSlot() {}, releaseSlot() {}, releaseAllForCharacter() {} } },
    '../interactions/slotSequence': { buildSlotSequence: () => [] },
    '../interactions/slotInteractions': { getSlotDuration: () => 5 },
    '../routing/routeService': {
      clearSimsPassing() {}, createRouteState: () => ({ path: [], index: 0, target: null, graph: null, error: null, doors: new Set() }),
      followRoute: (_r, _id, pos) => pos, resetRoute() {}, recoverDoorContact: () => undefined,
      getInteractionOwner: id => id, getContainingObjectOwner: () => undefined,
      NavigationBlockedError: class extends Error {}, getNavigationGraph: () => ({ obstacles: [] }),
      describeNavigationBlock: () => '', prepareInteractionNavigation() {}, navigationDiagnostics: () => ({}), setRouteEvents() {},
    },
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../objects/kitchenStorageClearance': { prepareKitchenStorageAccess: () => true, releaseKitchenStorageAccess() {} },
    '../routing/obstacles': { hasSimProfile: () => true, getObstacleRevision: () => 0, furnitureClearance: () => 6, getSimProfile: () => ({ radius: 20, height: 170 }), navigationDebug: new Map(), furnitureObstacles: new Map() },
    '../routing/geometry': { distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z), inflate: p => p, pointInRing: () => false, BOOLEAN_PRECISION: 0.01 },
    '../../store/useSceneStore': { useSceneStore: { getState: () => ({ triggerAction() {}, layers: { npcCollisions: true } }) } },
    '@/appLog': { appLog() {} },
    '../../animOptions': { getEstimatedClipDuration: () => 5 },
    '../../animations/animationResolver': { resolveAnimationId: id => id, getAnimationDef: () => undefined, resolveSlotAnimation: () => ({ animation: 'idle', rotY: 0 }) },
    '../cameraState': { cameraState: { positions: {} } },
    '../routing/routeGoals': { resolveInstructionCoords: instr => ({ tx: 0, ty: 0, tz: 0, label: instr.objectId ?? 'test' }) },
    '../routing/stallRecovery': { createStallRecovery: () => () => undefined },
    '../routing/avoidance': { computeSteeringVector: () => ({ steerX: 0, steerZ: 0 }), computeRotYStep: (c) => c, turnInPlace: (c) => c, setAgentVelocity() {}, reserveAgentDestination() {}, beginActorBlockCheck() {}, endActorBlockCheck: () => new Map(), actorBlocksUnchanged: () => true },
    '../routing/routeDiagnostics': { createAgentDiagnostics: () => ({ stop: undefined, hasError: false, beginFrame() {}, clearError() {}, reportStop() {}, reportResumed() {}, traceFrame() {} }) },
    '../interactions/objectHooks': { isCookingSlot: () => false, isKitchenPreparedObject: () => false, onSlotEnter() {}, onSlotExit() {}, onSlotRelease() {} },
    '../routing/doorRequests': { releaseSimDoors() {} },
    '../routing/routingScope': { RoutingScope: class { run(fn) { return fn(); } clear() {} }, RoutingPending: class extends Error {} },
    '@/devLog': { devLog() {}, NAV_TRACE_ENABLED: false },
  });

  const fixtureController = createSimController('simsa', [{ type: 'MOVE_TO', objectId: 'eglantine-shower', slotId: 'shower', skipWhenUnavailable: true }], false, () => ({ x: -300, y: 0, z: 580, rotY: 0 }));
  fixtureController.configure({ scenario: [{ type: 'MOVE_TO', objectId: 'eglantine-shower', slotId: 'shower', skipWhenUnavailable: true }], loop: false });
  fixtureController.update(0.016);
  assert.equal(fixtureController.getStatus(), 'MOVING', 'eglantine-shower must not be skipped');

  const missingController = createSimController('simsa', [{ type: 'MOVE_TO', objectId: 'missing-chair', slotId: 'sit', skipWhenUnavailable: true }], false, () => ({ x: 0, y: 0, z: 0, rotY: 0 }));
  missingController.configure({ scenario: [{ type: 'MOVE_TO', objectId: 'missing-chair', slotId: 'sit', skipWhenUnavailable: true }], loop: false });
  missingController.update(0.016);
  assert.equal(missingController.getStatus(), 'IDLE', 'missing furniture must still be skipped');
});

it('ouvre eglantineShower indépendamment de shower lors de la traversée', () => {
  const g = load('src/features/scene/sims4/routing/geometry.ts', { 'polygon-clipping': require('polygon-clipping') });
  const wallData = require('../../src/features/scene/wallData.ts');
  const env = load('src/features/scene/environmentData.ts', { './wallData': wallData });
  const obstacles = load('src/features/scene/sims4/routing/obstacles.ts', { './geometry': g });
  const requests = load('src/features/scene/sims4/routing/doorRequests.ts', {});
  const doors = load('src/features/scene/doorObstacles.ts', {
    './cameraState': { cameraState: { positions: {} } },
    './environmentData': env,
    './sims4/routing/obstacles': obstacles,
    './sims4/routing/geometry': g,
    './sims4/routing/doorRequests': requests,
    './wallData': wallData,
  });
  const portals = load('src/features/scene/sims4/routing/portals.ts', {
    '../../doorObstacles': doors,
    './doorRequests': requests,
    './geometry': g,
    './obstacles': obstacles,
    './passing': require('../../src/features/scene/sims4/routing/passing.ts'),
    '../../wallData': wallData,
  });

  const s = doors.DOOR_CONFIGS.shower;
  const e = doors.DOOR_CONFIGS.eglantineShower;
  assert.equal(e.pivot.x, s.pivot.x + env.NEIGHBOR_OFFSETS[0].x);
  assert.equal(e.pivot.z, s.pivot.z + env.NEIGHBOR_OFFSETS[0].z);

  const profile = { radius: obstacles.NAVIGATION_RADIUS_CM, height: 170 };
  const midX = e.pivot.x + e.length / 2;
  const outside = { x: midX, z: e.pivot.z - 40 };
  const inside = { x: midX, z: e.pivot.z + 35 };
  const route = { path: [inside], index: 0, doors: new Set() };
  portals.passDoors(route, 'sim-eglantine', profile, outside, { x: midX, z: e.pivot.z - 20 });

  assert.equal(requests.doorRequested('eglantineShower'), true, 'eglantineShower must be requested');
  assert.equal(requests.doorRequested('shower'), false, 'main studio shower must remain closed');
});
