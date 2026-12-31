const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const g = require('../../src/features/scene/sims4/routing/geometry.ts');
const obstacles = require('../../src/features/scene/sims4/routing/obstacles.ts');
const requests = require('../../src/features/scene/sims4/routing/doorRequests.ts');
const queries = require('../../src/features/scene/sims4/routing/queries.ts');
const cameraState = { positions: {} };

const doors = load('src/features/scene/doorObstacles.ts', {
  './cameraState': { cameraState },
  './sims4/routing/obstacles': obstacles,
  './sims4/routing/geometry': g,
  './sims4/routing/doorRequests': requests,
  './environmentData': require('../../src/features/scene/environmentData.ts'),
  './wallData': { pX: () => 0, pZ: () => 0, BATH_WEST_WALL: 0, SHOWER_SOUTH_WALL: 0, DiagWall: { p: () => ({ x: 1000, z: 1000 }), door: { start: 0, width: 90 }, rotY: 0 } },
});

const architecture = {
  studioRobotObstacle: require('../../src/features/scene/sims4/routing/architecture.ts').studioRobotObstacle,
  architectureObstacles: [],
  walkableSurfaces: [[g.rectangle(200, 200, 400, 400)]],
};

const deps = {
  '@/devLog': { devLog() {}, NAV_TRACE_ENABLED: false },
  './passing': require('../../src/features/scene/sims4/routing/passing.ts'),
  './routeEvents': require('../../src/features/scene/sims4/routing/routeEvents.ts'),
  '../autonomy/simInfo': require('../../src/features/scene/sims4/autonomy/simInfo.ts'),
  '../../wallData': require('../../src/features/scene/wallData.ts'),
  './routingScope': require('../../src/features/scene/sims4/routing/routingScope.ts'),
  '../reservations/reservationHandler': {
    ReservationHandler: { hasRoomCapacity: () => true },
    isInRoom: () => true,
    LIMITED_ROOMS: ['living'],
    ROOM_CAPACITIES: { living: 8 },
    ROOM_FOOTPRINTS: { living: g.rectangle(200, 200, 400, 400) },
  },
  '../../positionState': { positionState: {} },
  '../../furniturePositions': { movingFurniture: new Set() },
  './architecture': architecture,
  './obstacles': obstacles,
  './geometry': g,
  '../../doorObstacles': doors,
  './doorRequests': requests,
  './avoidance': {
    actorRadius: profile => Math.max(obstacles.NAVIGATION_RADIUS_CM * 0.5, profile.radius * obstacles.ACTOR_RADIUS_SCALE),
    limitSimMovement: (_id, _start, proposed) => proposed,
    isSimDestinationFree: () => true,
    getSimObstacles: () => [],
    beginActorBlockCheck: () => {},
    endActorBlockCheck: () => new Map(),
    actorBlocksUnchanged: () => true,
    clearPassingSides: () => {},
  },
  './pathfindingClient': {
    prepareNavigationGraph: definition => {
      const graph = 'solids' in definition ? queries.buildNavigationGraph(definition) : new g.VisibilityGraph(g.mergeObstacles(definition.obstacles));
      graph.definition = definition;
      graph.findReachable = (start, targets) => targets.find(target => graph.canReach(start, target)) ?? null;
      return { get pending() { return false; }, retain: () => () => {}, read: () => graph, cancel() {} };
    },
    readObjectApproach: (graph, query) => queries.objectApproachCandidates(query, graph),
    findPath: (graph, start, target) => graph.find(start, target),
  },
  '../../cameraState': { cameraState },
};
deps['./portals'] = load('src/features/scene/sims4/routing/portals.ts', deps);
deps['./roomObstacles'] = load('src/features/scene/sims4/routing/roomObstacles.ts', deps);
const nav = load('src/features/scene/sims4/routing/routeService.ts', deps);

describe('Sortie depuis deux empreintes gonflées qui se chevauchent', () => {
  it('sort du chevauchement bed-west / dimpa-2 sans bloquer sur localMove', () => {
    for (const [key, door] of Object.entries(doors.DOOR_CONFIGS)) {
      door.pivot = { x: 1000, z: 1000 };
      doors.doorCollisionState[key].angle = 0;
    }
    obstacles.setAgentProfile('lucia-sim', { radius: 20.56217, height: 170 });
    // Mirror bed-west (x: [35.5, 118.5], z: [50, 255]) and dimpa-2 (x: [8, 30], z: [195, 245]).
    obstacles.registerObstacle({ id: 'bed-west:0', owner: 'bed-west', polygon: g.rectangle(77, 152.5, 83, 205), yMin: 0, yMax: 50 });
    obstacles.registerObstacle({ id: 'dimpa-2:0', owner: 'dimpa-2', polygon: g.rectangle(19, 220, 22, 50), yMin: 0, yMax: 60 });
    try {
      let pos = { x: 31.6, z: 234.3 };
      const target = { x: 250, z: 250 };
      const route = nav.createRouteState();
      for (let i = 0; i < 60 && g.distance(pos, target) > 0; i++) {
        pos = nav.followRoute(route, 'lucia-sim', pos, target, 10);
        assert.equal(route.error, null, route.error ?? '');
      }
      assert.equal(g.distance(pos, target), 0, `Lucia bloquée à ${JSON.stringify(pos)} (${route.waitReason ?? ''})`);
    } finally {
      obstacles.unregisterObstacle('bed-west:0');
      obstacles.unregisterObstacle('dimpa-2:0');
      obstacles.removeAgentProfile('lucia-sim');
    }
  });
});
