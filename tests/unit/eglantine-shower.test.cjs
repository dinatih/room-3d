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
      slots: [{ slotId: 'take-shower-1', name: 'Prendre une douche', approachOffset: [-300, 0, 580], offset: [-350, 15, 648], rotY: Math.PI / 2 }],
    },
    'missing-chair': {
      id: 'missing-chair',
      name: 'Chaise absente',
      category: 'seating',
      slots: [{ slotId: 'sit', name: 'S’asseoir', offset: [0, 0, 0], rotY: 0 }],
    },
  };
  const { createAgentController } = load('src/features/scene/ai/agentController.ts', {
    './kitchenCooking': { startCooking() {}, cancelCooking() {}, advanceCooking: () => true, kitchenCooking: {}, COOKING_DURATION: 1 },
    './smartObjectRegistry': { SMART_OBJECTS: smartObjects, getSmartObject: id => smartObjects[id] },
    './occupancyManager': { OccupancyManager: { canUseObject: () => true, isSlotOccupied: () => false, claimSlot() {}, releaseSlot() {}, releaseAllForCharacter() {} } },
    './buildSlotSequence': { buildSmartObjectInstructionSequence: () => [] },
    './slotInteractions': { getSlotDuration: () => 5 },
    './navigation/service': {
      clearSimsPassing() {}, createRouteState: () => ({ path: [], index: 0, target: null, graph: null, error: null, doors: new Set() }),
      followRoute: (_r, _id, pos) => pos, resetRoute() {}, recoverDoorContact: () => undefined,
      getInteractionOwner: id => id, getContainingObjectOwner: () => undefined,
      NavigationBlockedError: class extends Error {}, getNavigationGraph: () => ({ obstacles: [] }),
      describeNavigationBlock: () => '', prepareInteractionNavigation() {}, navigationDiagnostics: () => ({}),
    },
    './navigation/groundElevation': { getWalkableGroundY: () => 0 },
    './diyChairClearance': { prepareKitchenStorageAccess: () => true, releaseKitchenStorageAccess() {} },
    './navigation/obstacles': { hasAgentProfile: () => true, getObstacleRevision: () => 0, furnitureClearance: () => 6, getAgentProfile: () => ({ radius: 20, height: 170 }), navigationDebug: new Map(), furnitureObstacles: new Map() },
    './navigation/geometry': { distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z), inflate: p => p, pointInRing: () => false, BOOLEAN_PRECISION: 0.01 },
    '../store/useSceneStore': { useSceneStore: { getState: () => ({ triggerAction() {}, layers: { npcCollisions: true } }) } },
    '@features/ui/AppConsole': { appLog() {} },
    '../animOptions': { getEstimatedClipDuration: () => 5 },
    '../animations/animationResolver': { resolveAnimationId: id => id, getAnimationDef: () => undefined, resolveSlotAnimation: () => ({ animation: 'idle', rotY: 0 }) },
    '../cameraState': { cameraState: { positions: {} } },
    './agent/agentInstructionCoords': { resolveInstructionCoords: instr => ({ tx: 0, ty: 0, tz: 0, label: instr.smartObjectId ?? 'test' }) },
    './agent/stallRecovery': { createStallRecovery: () => () => undefined },
    './agent/agentAvoidance': { computeSteeringVector: () => ({ steerX: 0, steerZ: 0 }), computeRotYStep: (c) => c, turnInPlace: (c) => c, setAgentVelocity() {}, reserveAgentDestination() {}, beginActorBlockCheck() {}, endActorBlockCheck: () => new Map(), actorBlocksUnchanged: () => true },
    './agent/agentDiagnostics': { createAgentDiagnostics: () => ({ stop: undefined, hasError: false, beginFrame() {}, clearError() {}, reportStop() {}, reportResumed() {}, traceFrame() {} }) },
    './agent/objectHooks': { isCookingSlot: () => false, isKitchenPreparedObject: () => false, onSlotEnter() {}, onSlotExit() {}, onSlotRelease() {} },
    './navigation/doorRequests': { releaseAgentDoors() {} },
    './navigation/navigationScope': { NavigationScope: class { run(fn) { return fn(); } clear() {} }, NavigationPending: class extends Error {} },
    '@/devLog': { devLog() {}, NAV_TRACE_ENABLED: false },
  });

  const fixtureController = createAgentController('simsa', [{ type: 'MOVE_TO', smartObjectId: 'eglantine-shower', slotId: 'take-shower-1', skipWhenUnavailable: true }], false, () => ({ x: -300, y: 0, z: 580, rotY: 0 }));
  fixtureController.configure({ scenario: [{ type: 'MOVE_TO', smartObjectId: 'eglantine-shower', slotId: 'take-shower-1', skipWhenUnavailable: true }], loop: false });
  fixtureController.update(0.016);
  assert.equal(fixtureController.getStatus(), 'MOVING', 'eglantine-shower must not be skipped');

  const missingController = createAgentController('simsa', [{ type: 'MOVE_TO', smartObjectId: 'missing-chair', slotId: 'sit', skipWhenUnavailable: true }], false, () => ({ x: 0, y: 0, z: 0, rotY: 0 }));
  missingController.configure({ scenario: [{ type: 'MOVE_TO', smartObjectId: 'missing-chair', slotId: 'sit', skipWhenUnavailable: true }], loop: false });
  missingController.update(0.016);
  assert.equal(missingController.getStatus(), 'IDLE', 'missing furniture must still be skipped');
});
