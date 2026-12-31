const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const g = require('../../src/features/scene/sims4/routing/geometry.ts');
const obstacles = require('../../src/features/scene/sims4/routing/obstacles.ts');
const requests = require('../../src/features/scene/sims4/routing/doorRequests.ts');
const cameraState = { positions: {} };
const doors = load('src/features/scene/doorObstacles.ts', {
    './cameraState': { cameraState }, './sims4/routing/obstacles': obstacles, './sims4/routing/geometry': g, './sims4/routing/doorRequests': requests,
    './environmentData': require('../../src/features/scene/environmentData.ts'),
    './wallData': { pX: () => 0, pZ: () => 0, BATH_WEST_WALL: 0, SHOWER_SOUTH_WALL: 0, DiagWall: { p: () => ({ x: 1000, z: 1000 }), door: { start: 0, width: 90 }, rotY: 0 } },
});
const architecture = { studioRobotObstacle: require('../../src/features/scene/sims4/routing/architecture.ts').studioRobotObstacle, architectureObstacles: [], walkableSurfaces: [[g.rectangle(0, 0, 600, 600)]] };
const queries = require('../../src/features/scene/sims4/routing/queries.ts');
let pathRequests = 0, cancelledGraphs = 0, holdBuilds = false;
let roomFull = false, checkedRoom;
const navigationDependencies = {
    '@/devLog': { devLog() {}, NAV_TRACE_ENABLED: false },
    './passing': require('../../src/features/scene/sims4/routing/passing.ts'),
    './routeEvents': require('../../src/features/scene/sims4/routing/routeEvents.ts'),
    '../autonomy/simInfo': require('../../src/features/scene/sims4/autonomy/simInfo.ts'),
    '../../wallData': require('../../src/features/scene/wallData.ts'),
    './routingScope': require('../../src/features/scene/sims4/routing/routingScope.ts'),
    '../reservations/reservationHandler': { ReservationHandler: { hasRoomCapacity: room => room !== checkedRoom || !roomFull }, isInRoom: (room, point) => room === checkedRoom && point.x > 0, LIMITED_ROOMS: ['living', 'bathroom', 'corridor'], ROOM_CAPACITIES: { living: 8, bathroom: 3, corridor: 2 }, ROOM_FOOTPRINTS: Object.fromEntries(['living', 'bathroom', 'corridor'].map(room => [room, g.rectangle(0, 0, 600, 600)])) },
    '../../positionState': { positionState: {} }, '../../furniturePositions': { movingFurniture: new Set() }, './architecture': architecture, './obstacles': obstacles, './geometry': g,
    '../../doorObstacles': doors, './doorRequests': requests, './avoidance': { actorRadius: profile => Math.max(obstacles.NAVIGATION_RADIUS_CM * 0.5, profile.radius * obstacles.ACTOR_RADIUS_SCALE), limitSimMovement: (id, start, proposed) => proposed, isSimDestinationFree: () => true, getSimObstacles: () => [], beginActorBlockCheck: () => { }, endActorBlockCheck: () => new Map(), actorBlocksUnchanged: () => true, clearPassingSides: () => { } },
    './pathfindingClient': {
      prepareNavigationGraph: definition => { const graph = 'solids' in definition ? queries.buildNavigationGraph(definition) : new g.VisibilityGraph(g.mergeObstacles(definition.obstacles)); let ready = false; graph.definition = definition; graph.findReachable = (start, targets) => targets.find(target => graph.canReach(start, target)) ?? null; return { get pending() { return holdBuilds && !ready; }, retain: () => () => {}, read: () => { if (holdBuilds && !ready) throw new navigationDependencies['./routingScope'].RoutingPending({ status: 'pending', settled: Promise.resolve(), cancel() {} }); ready = true; return graph; }, cancel() { cancelledGraphs++; } }; },
      readObjectApproach: (graph, query) => queries.objectApproachCandidates(query, graph),
      findPath: (graph, start, target) => { pathRequests++; return graph.find(start, target); },
    }, '../../cameraState': { cameraState },
};
navigationDependencies['./portals'] = load('src/features/scene/sims4/routing/portals.ts', navigationDependencies);
navigationDependencies['./roomObstacles'] = load('src/features/scene/sims4/routing/roomObstacles.ts', navigationDependencies);
const nav = load('src/features/scene/sims4/routing/routeService.ts', navigationDependencies);
const loadAvoidance = (radiusScale = obstacles.ACTOR_RADIUS_SCALE) => load('src/features/scene/sims4/routing/avoidance.ts', {
    '@/devLog': { devLog() {} }, '../../cameraState': { cameraState },
    '../../store/useSceneStore': { useSceneStore: { getState: () => ({ layers: { npcCollisions: true } }) } },
    './obstacles': { ...obstacles, ACTOR_RADIUS_SCALE: radiusScale }, './geometry': g,
    '../duoSessionManager': { duoSessionManager: { getSessionFor: () => undefined } },
});
function setup(active, gap) {
    for (const [key, door] of Object.entries(doors.DOOR_CONFIGS)) {
        requests.releaseSimDoors('walker');
        requests.releaseSimDoors('storage');
        door.pivot = { x: 1000, z: 1000 };
        doors.doorCollisionState[key].angle = 0;
    }
    architecture.architectureObstacles.splice(0, architecture.architectureObstacles.length, { id: 'left-wall', polygon: g.rectangle(-300, 0, 600 - gap, 4), yMin: 0, yMax: 250 }, { id: 'right-wall', polygon: g.rectangle(300, 0, 600 - gap, 4), yMin: 0, yMax: 250 });
    // A new registration invalidates the door limits after fixture changes.
    obstacles.registerObstacle({ id: 'revision-marker', polygon: g.rectangle(1000, 1000, 1, 1), yMin: 0, yMax: 1 });
    obstacles.unregisterObstacle('revision-marker');
    obstacles.removeAgentProfile('walker');
    obstacles.setAgentProfile('walker', { radius: 13.3, height: 170 });
    for (const [key, config] of Object.entries(active))
        Object.assign(doors.DOOR_CONFIGS[key], config);
    requests.protectDoor('entry', 'revision', { x: 1000, z: 1000, y: 0, radius: 1, height: 1 });
    requests.releaseSimDoors('revision');
}
function walk(start, target, keys, steer) {
    const route = nav.createRouteState();
    let position = start;
    for (let i = 0; i < 1000 && g.distance(position, target) !== 0; i++) {
        const before = position;
        position = nav.followRoute(route, 'walker', position, target, 3, steer);
        assert.equal(route.error, null, route.error || '');
        for (const key of keys)
            assert(g.segmentFree(before, position, [[g.inflate(doors.doorPolygon(key, doors.doorCollisionState[key].angle), obstacles.NAVIGATION_RADIUS_CM)]]), `Crossed ${key} leaf`);
    }
    assert(g.distance(position, target) === 0, `Stopped at ${JSON.stringify(position)}: ${route.waitReason}`);
    nav.resetRoute(route, 'walker');
}
const leaf = { length: 83, thickness: 4, closedDir: { x: 1, z: 0 }, openNormal: { x: 0, z: 1 }, maxAngle: Math.PI / 2, yMin: 0, yMax: 204, margin: 1.5 };
describe('Navigation et portes — géométrie isolée', () => {
    it('écarte le débattement des battants des points d’atterrissage', t => {
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        const { getRandomSceneSpawn } = load('src/features/scene/sims4/routing/destinations.ts', {
            ...navigationDependencies, './routeService': nav, '../../environmentData': {}, '../objects/lotZone': {},
        });
        const random = [0.5, 0.5, 0.75, 0.75];
        t.mock.method(Math, 'random', () => random.shift());
        assert.deepEqual(getRandomSceneSpawn('walker'), { x: 150, z: 150 });
    });

    for (const z of [-120, 120, 25]) it(`en contrôle manuel, ouvre en arrivant de z=${z} et libère la porte après le passage`, () => {
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        const door = doors.DOOR_CONFIGS.living;
        const collision = doors.doorCollisionState.living;
        const route = nav.createRouteState();
        const requester = 'manual:walker';
        const target = -Math.sign(z) * 120;
        let point = { x: 0, y: 0, z };
        let requested = false;
        try {
            for (let frame = 0; frame < 300 && point.z !== target; frame++) {
                cameraState.positions.walker = point;
                const goal = { x: point.x, z: point.z + Math.sign(target - point.z) * Math.min(3, Math.abs(target - point.z)) };
                const next = nav.moveManualStep(route, 'walker', requester, point, goal);
                requested ||= requests.doorRequested('living');
                assert(g.segmentFree(point, next, [[g.inflate(doors.doorPolygon('living', collision.angle), obstacles.NAVIGATION_RADIUS_CM)]]));
                point = { ...next, y: 0 };
                cameraState.positions.walker = point;
                const dynamics = doors.computeDoorDynamics(door, collision.angle);
                const desired = requests.doorRequested('living') ? dynamics.allowed : Math.max(dynamics.minimum, dynamics.push);
                collision.angle += Math.max(-0.04, Math.min(0.04, desired - collision.angle));
            }
            assert(requested, 'Le déplacement manuel doit demander l’ouverture');
            assert.equal(point.z, target, `${JSON.stringify(point)} · angle ${collision.angle} · ${route.waitReason ?? 'aucune attente'}`);
            assert(!requests.doorRequested('living'));
        } finally {
            nav.resetRoute(route, requester);
            delete cameraState.positions.walker;
        }
    });

    it('relâche une demande manuelle annulée sans fermer la porte demandée par un Sim autonome', () => {
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        const route = nav.createRouteState();
        const requester = 'manual:walker';
        const start = { x: 0, y: 0, z: -60 };
        try {
            nav.moveManualStep(route, 'walker', requester, start, { ...start, z: -57 });
            assert(requests.doorRequested('living'));
            requests.requestDoor('living', 'walker');
            nav.moveManualStep(route, 'walker', requester, start, start);
            assert.deepEqual(requests.getDoorRequestDiagnostics().passages, [{ door: 'living', actors: ['walker'] }]);
        } finally {
            nav.resetRoute(route, requester);
            requests.releaseSimDoors('walker');
        }
    });

    it('demande les deux battants de la baie en contrôle manuel et respecte son volet fermé', () => {
        setup({
            glassLeft: { ...leaf, pivot: { x: -75, z: 0 }, length: 75 },
            glassRight: { ...leaf, pivot: { x: 75, z: 0 }, length: 75, closedDir: { x: -1, z: 0 } },
        }, 150);
        const route = nav.createRouteState();
        const requester = 'manual:walker';
        const clearHeight = doors.glassShutterState.clearHeight;
        try {
            doors.glassShutterState.clearHeight = 0;
            const start = { x: -25, y: 0, z: -60 };
            nav.moveManualStep(route, 'walker', requester, start, { ...start, z: -57 });
            assert(requests.doorRequested('glassLeft') && requests.doorRequested('glassRight'));
            doors.doorCollisionState.glassLeft.angle = doors.DOOR_CONFIGS.glassLeft.maxAngle;
            doors.doorCollisionState.glassRight.angle = doors.DOOR_CONFIGS.glassRight.maxAngle;
            const threshold = { ...start, z: -10 };
            const crossing = { ...threshold, z: 10 };
            assert.deepEqual(nav.moveManualStep(route, 'walker', requester, threshold, crossing), threshold);
            doors.glassShutterState.clearHeight = clearHeight;
            assert.deepEqual(nav.moveManualStep(route, 'walker', requester, threshold, crossing), crossing);
        } finally {
            doors.glassShutterState.clearHeight = clearHeight;
            nav.resetRoute(route, requester);
        }
    });

    for (const profile of [{ radius: 13.3, height: 170 }, { radius: 7.70504, height: 40 }]) it(`dégage le battant puis reprend le trajet sans reboucler (hauteur ${profile.height} cm)`, () => {
        setup({ bath: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        obstacles.setAgentProfile('walker', profile);
        doors.doorCollisionState.bath.angle = 0.21765831600078125;
        const route = nav.createRouteState(), target = { x: 0, z: -100 };
        let position = { x: 41.5, z: 27.83034 };
        cameraState.positions.walker = { ...position, y: 0 };
        assert(doors.computeDoorDynamics(doors.DOOR_CONFIGS.bath, doors.doorCollisionState.bath.angle).allowed < Math.PI / 2);
        route.waitCode = 'door_opening';
        route.waitReason = "Battant bath sur le trajet, attente d'ouverture";
        try {
            do {
                const next = nav.followRoute(route, 'walker', position, target, 3);
                assert(next); position = next;
                cameraState.positions.walker = { ...position, y: 0 };
            } while (route.doorEscape);
            const outside = { ...position };
            assert.equal(doors.computeDoorDynamics(doors.DOOR_CONFIGS.bath, doors.doorCollisionState.bath.angle).allowed, Math.PI / 2, 'Le personnage dégagé ne doit plus retenir la porte');
            for (let frame = 0; frame < 10; frame++) {
                position = nav.followRoute(route, 'walker', position, target, 3);
                assert.deepEqual(position, outside, 'Ne pas rentrer dans l’arc avant que le passage réel soit libre');
                assert(requests.doorRequested('bath'));
            }
            doors.doorCollisionState.bath.angle = Math.PI / 2;
            for (let frame = 0; frame < 200 && g.distance(position, target); frame++) position = nav.followRoute(route, 'walker', position, target, 3);
            assert.deepEqual(position, target, 'Le trajet doit reprendre lorsque la porte est ouverte');
        } finally { delete cameraState.positions.walker; nav.resetRoute(route, 'walker'); }
    });
    it('réutilise le réseau après une révision sans changement de géométrie retenue', () => {
        setup({}, 83);
        const profile = obstacles.getSimProfile('walker'), graph = nav.getNavigationGraph(profile);
        try {
            obstacles.registerObstacle({ id: 'above-agent', polygon: g.rectangle(0, 0, 40, 40), yMin: 300, yMax: 400 });
            assert.equal(nav.getNavigationGraph(profile), graph, 'An obstacle above the actor must not replace its network');
            obstacles.unregisterObstacle('above-agent');
            assert.equal(nav.getNavigationGraph(profile), graph, 'Removing excluded geometry must preserve the preparation');
            obstacles.registerObstacle({ id: 'above-agent', polygon: g.rectangle(0, 0, 40, 40), yMin: 0, yMax: 200 });
            assert.notEqual(nav.getNavigationGraph(profile), graph, 'A physical change must replace the network');
        } finally { obstacles.unregisterObstacle('above-agent'); }
    });
    it('acquiert le remplacement avant de libérer une préparation encore en cours', () => {
        setup({}, 83);
        const events = [];
        const pending = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies,
            './pathfindingClient': { ...navigationDependencies['./pathfindingClient'], prepareNavigationGraph: definition => {
                events.push('prepare');
                const preparation = navigationDependencies['./pathfindingClient'].prepareNavigationGraph(definition);
                return { ...preparation, cancel() { events.push('cancel'); preparation.cancel(); } };
            } },
        });
        holdBuilds = true;
        try {
            const profile = obstacles.getSimProfile('walker');
            assert.throws(() => pending.getNavigationGraph(profile), navigationDependencies['./routingScope'].RoutingPending);
            obstacles.registerObstacle({ id: 'replacement-order', polygon: g.rectangle(0, 0, 40, 40), yMin: 0, yMax: 200 });
            assert.throws(() => pending.getNavigationGraph(profile), navigationDependencies['./routingScope'].RoutingPending);
            assert.deepEqual(events, ['prepare', 'prepare', 'cancel']);
        } finally { holdBuilds = false; obstacles.unregisterObstacle('replacement-order'); obstacles.removeAgentProfile('walker'); }
    });
    for (const crossing of [false, true]) for (const travel of [3, 11]) it(`${crossing ? 'croise à angle droit' : 'anticipe un face-à-face'} sans arrêt (${travel} cm par pas)`, () => {
        setup({}, 83);
        const avoidance = loadAvoidance(), ids = ['walker', 'oncoming'];
        obstacles.setAgentProfile('oncoming', obstacles.getSimProfile('walker'));
        const clearance = avoidance.actorClearance(...ids.map(obstacles.getSimProfile));
        const actors = ids.map((id, i) => ({ id, position: crossing && i ? { x: 0, z: -10 } : { x: i ? 60 : -60, z: 50 }, target: crossing && i ? { x: 0, z: 110 } : { x: i ? -60 : 60, z: 50 } }));
        try {
            let anticipated = false;
            for (let frame = 0; frame < 200; frame++) {
                for (const a of actors) {
                    cameraState.positions[a.id] = { ...a.position, y: 0 };
                    avoidance.setAgentVelocity(a.id, a.previous ? { x: a.position.x - a.previous.x, z: a.position.z - a.previous.z } : null);
                    a.previous = { ...a.position };
                }
                const next = actors.map(a => {
                    const remaining = g.distance(a.position, a.target);
                    if (!remaining) return a.position;
                    const dx = (a.target.x - a.position.x) / remaining, dz = (a.target.z - a.position.z) / remaining;
                    const s = avoidance.computeSteeringVector(a.id, a.position.x, a.position.z, dx, dz, remaining);
                    if (frame === 0 && s.steerZ !== 0) anticipated = true;
                    const proposed = remaining <= travel ? a.target : { x: a.position.x + s.steerX * travel, z: a.position.z + s.steerZ * travel };
                    const p = avoidance.limitSimMovement(a.id, a.position, proposed);
                    assert(g.distance(a.position, p) > 0, JSON.stringify({ crossing, travel, frame, actor: a, steering: s }));
                    cameraState.positions[a.id] = { ...p, y: 0 };
                    avoidance.setAgentVelocity(a.id, { x: p.x - a.position.x, z: p.z - a.position.z });
                    return p;
                });
                actors.forEach((a, i) => { a.position = next[i]; });
                assert(!g.pointInRing(actors[0].position, g.inflate([actors[1].position], clearance)), JSON.stringify({ crossing, travel, frame, actors }));
                if (actors.every(a => g.distance(a.position, a.target) === 0)) break;
            }
            assert(crossing || anticipated, 'Avoidance must begin before the former 24 cm limit');
            assert(actors.every(a => g.distance(a.position, a.target) === 0));
        } finally { for (const id of ids) delete cameraState.positions[id]; obstacles.removeAgentProfile('oncoming'); }
    });
    it('calcule un détour de dégagement quand le mobilier interdit toutes les sorties directes', () => {
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        const furniture = { id: 'escape-screen', polygon: g.rectangle(0, 30, 100, 4), yMin: 0, yMax: 200 };
        obstacles.registerObstacle(furniture);
        const route = nav.createRouteState();
        route.waitCode = 'door_opening';
        route.waitReason = "Battant living sur le trajet, attente d'ouverture";
        let position = { x: -5, z: 18 }, detoured = false;
        try {
            for (let frame = 0; frame < 150; frame++) {
                const next = nav.recoverDoorContact(route, 'walker', position, 3);
                if (!next) break;
                detoured ||= !!route.doorEscape?.path?.length;
                assert(g.segmentFree(position, next, [[g.inflate(furniture.polygon, obstacles.NAVIGATION_RADIUS_CM)], [g.inflate(doors.doorPolygon('living', 0), obstacles.NAVIGATION_RADIUS_CM)]]));
                position = next;
            }
            assert(detoured, 'The escape must use a path around the furniture');
            assert(g.distance(position, { x: -41.5, z: 0 }) > leaf.length);
        } finally { obstacles.unregisterObstacle(furniture.id); nav.resetRoute(route, 'walker'); }
    });
    it('ne dégage pas un battant en entrant dans une pièce déjà pleine', () => {
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        checkedRoom = 'bathroom'; roomFull = true;
        navigationDependencies['../reservations/reservationHandler'].ROOM_FOOTPRINTS.bathroom = g.rectangle(150, 0, 300, 600);
        const route = nav.createRouteState();
        route.waitCode = 'door_opening';
        route.waitReason = "Battant living sur le trajet, attente d'ouverture";
        let position = { x: -5, z: 15 };
        try {
            for (let frame = 0; frame < 100; frame++) {
                const next = nav.recoverDoorContact(route, 'walker', position, 3);
                if (!next) break;
                assert(next.x < 0, 'Recovery entered a full room');
                position = next;
            }
            assert(g.distance(position, { x: -41.5, z: 0 }) > leaf.length, 'A safe escape must still be available');
        } finally { checkedRoom = undefined; roomFull = false; navigationDependencies['../reservations/reservationHandler'].ROOM_FOOTPRINTS.bathroom = g.rectangle(0, 0, 600, 600); nav.resetRoute(route, 'walker'); }
    });
    it('dégage trois PNJ du battant sans traverser les corps ni le mur, puis reprend les trajets', () => {
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        const avoidance = loadAvoidance();
        const recovery = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies, './avoidance': avoidance });
        const ids = ['escape-a', 'escape-b', 'escape-c'];
        const actors = ids.map((id, i) => {
            obstacles.setAgentProfile(id, obstacles.getSimProfile('walker'));
            const position = { x: -5 + i * 16, z: 15 + i * 12 };
            cameraState.positions[id] = { ...position, y: 0 };
            const route = recovery.createRouteState();
            route.waitCode = 'door_opening';
        route.waitReason = "Battant living sur le trajet, attente d'ouverture";
            return { id, position, route, escaped: false };
        });
        try {
            for (let frame = 0; frame < 150; frame++) for (const actor of actors) {
                if (actor.escaped) continue;
                const before = actor.position;
                const next = recovery.recoverDoorContact(actor.route, actor.id, before, 3);
                assert(next, `No escape for ${actor.id}`);
                assert(g.distance(before, next) <= 3 + g.BOOLEAN_PRECISION, 'Recovery must walk, never teleport');
                assert(g.segmentFree(before, next, architecture.architectureObstacles.map(o => [g.inflate(o.polygon, obstacles.NAVIGATION_RADIUS_CM)])), 'Recovery crossed a wall');
                assert(g.segmentFree(before, next, [[g.inflate(doors.doorPolygon('living', 0), obstacles.NAVIGATION_RADIUS_CM)]]), 'Recovery crossed the leaf');
                actor.position = next;
                cameraState.positions[actor.id] = { ...next, y: 0 };
                actor.escaped = !actor.route.doorEscape;
            }
            assert(actors.every(a => a.escaped), JSON.stringify(actors));
            assert.equal(doors.computeDoorDynamics(doors.DOOR_CONFIGS.living, 0).allowed, Math.PI / 2, 'Escaped actors must no longer hold the opening stop');
            for (const actor of actors) {
                assert(requests.doorRequested('living'), 'Keep the opening request while resuming the route');
                actor.route.waitReason = "Battant living sur le trajet, attente d'ouverture";
                assert.equal(recovery.recoverDoorContact(actor.route, actor.id, actor.position, 3), undefined, 'An actor outside the swing must not restart a zero-length escape');
            }
            doors.doorCollisionState.living.angle = Math.PI / 2;
            for (const actor of actors) {
                const target = { x: actor.position.x, z: actor.position.z + 30 };
                for (let frame = 0; frame < 60 && g.distance(actor.position, target); frame++) actor.position = nav.followRoute(actor.route, actor.id, actor.position, target, 3);
                assert.equal(g.distance(actor.position, target), 0, 'The interrupted route must resume');
            }
            doors.doorCollisionState.living.angle = 0;
            const trapped = recovery.createRouteState();
            let position = { x: 0, z: 0 };
            assert(g.pointInRing(position, g.inflate(doors.doorPolygon('living', 0), obstacles.NAVIGATION_RADIUS_CM)));
            for (let frame = 0; frame < 100; frame++) {
                const next = recovery.recoverDoorContact(trapped, 'walker', position, 3);
                if (!next) break;
                assert(g.distance(position, next) <= 3 + g.BOOLEAN_PRECISION);
                position = next;
            }
            assert(!g.pointInRing(position, g.inflate(doors.doorPolygon('living', 0), obstacles.NAVIGATION_RADIUS_CM)), 'An actor already inside a leaf must also escape');
        } finally { for (const id of ids) { delete cameraState.positions[id]; obstacles.removeAgentProfile(id); requests.releaseSimDoors(id); } }
    });
    it('traverse un PNJ qui bouche un couloir sans traverser les murs', () => {
        setup({}, 83);
        const halfGap = obstacles.wallClearance(obstacles.getSimProfile('walker')) + g.CLEARANCE_ERROR;
        architecture.architectureObstacles.splice(0, architecture.architectureObstacles.length,
            ...[-1, 1].map(side => ({ id: `neck-${side}`, polygon: g.rectangle(side * (150 + halfGap / 2), 0, 300 - halfGap, 80), yMin: 0, yMax: 250 })));
        const avoidance = loadAvoidance(), { NavigationMesh } = require('../../src/features/scene/sims4/routing/mesh.ts');
        const crowded = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies,
            './avoidance': avoidance, './pathfindingClient': { ...navigationDependencies['./pathfindingClient'],
                prepareNavigationGraph: definition => {
                    const graph = 'solids' in definition ? queries.buildNavigationGraph(definition) : new NavigationMesh(g.mergeObstacles(definition.obstacles), definition.surfaces);
                    return { pending: false, read: () => graph, retain: () => () => {}, cancel() {} };
                },
            },
        });
        const route = crowded.createRouteState(), target = { x: 0, z: -100 };
        let position = { x: 0, z: 100 }, crossed = false;
        obstacles.setAgentProfile('blocker', obstacles.getSimProfile('walker'));
        cameraState.positions.blocker = { x: 0, y: 0, z: 0 };
        cameraState.positions.walker = { ...position, y: 0 };
        try {
            for (let frame = 0; frame < 1000 && g.distance(position, target) > 0; frame++) {
                const before = position;
                position = crowded.followRoute(route, 'walker', position, target, 3);
                assert(g.distance(before, position) > 0 && g.distance(before, position) <= 3 + g.BOOLEAN_PRECISION, 'A blocked detour must continue walking without teleporting');
                assert.equal(route.error, null);
                assert(g.segmentFree(before, position, route.crowd?.base.obstacles ?? route.graph.obstacles), 'Walls must still block every step');
                cameraState.positions.walker = { ...position, y: 0 };
                crossed ||= g.distance(position, cameraState.positions.blocker) < 2 * avoidance.actorRadius(obstacles.getSimProfile('walker'));
            }
            assert(crossed, 'An impossible detour must allow crossing the actor');
            assert.deepEqual(position, target);
            assert.equal(cameraState.positions.blocker.z, 0);
            crowded.resetRoute(route, 'walker');
            for (let frame = 0; frame < 1000 && g.distance(position, cameraState.positions.blocker) > 0; frame++) {
                const body = cameraState.positions.blocker;
                position = crowded.followRoute(route, 'walker', position, { x: body.x, z: body.z }, 3);
                cameraState.positions.walker = { ...position, y: 0 };
                assert.equal(route.error, null, 'An actor at the destination must never invalidate it');
            }
            assert.deepEqual(position, { x: 0, z: 0 });
        } finally { crowded.resetRoute(route, 'walker'); delete cameraState.positions.walker; delete cameraState.positions.blocker; obstacles.removeAgentProfile('blocker'); }
    });
    it('laisse Vivida et Ybot suivre leurs tangentes sans enfermer les départs au contact après arrondi', () => {
        setup({}, 83);
        // These recorded contact coordinates use the original 6 cm footprint per actor.
        const avoidance = loadAvoidance(1);
        const cases = [
            [{ x: -211.06665584452736, z: -206.72909010546846 }, { x: -216.83606, z: -217.32803 }, { x: -216.83606, z: -204.33932 }, true],
            [{ x: -216.83606, z: -217.32803 }, { x: -211.06665584452736, z: -206.72909010546846 }, { x: -211.06666, z: -219.7178 }, true],
            [{ x: 228.0614667015447, z: -83.23971738885206 }, { x: 239.70823511084012, z: -80 }, { x: 227.55645, z: -80 }, false],
        ];
        obstacles.setAgentProfile('encounter', obstacles.getSimProfile('walker'));
        try {
            for (const [position, other, tangent, traversable] of cases) {
                cameraState.positions.walker = { ...position, y: 0 };
                cameraState.positions.encounter = { ...other, y: 0 };
                const next = avoidance.limitSimMovement('walker', position, tangent);
                const footprints = avoidance.getSimObstacles('walker', position).map(polygon => [polygon]);
                const { NavigationMesh } = require('../../src/features/scene/sims4/routing/mesh.ts');
                const graph = new NavigationMesh(g.mergeObstacles(footprints), [[g.rectangle(0, 0, 2000, 2000)]]);
                assert(graph.canReach(position, position), 'Rounded overlap contours must not enclose the departure');
                if (traversable) assert(g.distance(next, position) > 0, `The computed tangent must remain usable at ${JSON.stringify(position)}`);
                else assert.deepEqual(next, position, 'An obsolete inward detour must still be rejected');
                assert(g.distance(other, g.projectToSegment(other, position, next)) >= avoidance.actorClearance(obstacles.getSimProfile('walker'), obstacles.getSimProfile('encounter')) - Math.SQRT2 * g.BOOLEAN_PRECISION);
                assert.deepEqual(avoidance.limitSimMovement('walker', position, other), position, 'Inward movement must still stop');
            }
        } finally { delete cameraState.positions.walker; delete cameraState.positions.encounter; obstacles.removeAgentProfile('encounter'); }
    });
    it('esquive avec un rayon de 12 cm sans élargir les collisions obligatoires', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const avoidance = loadAvoidance();
        const crowded = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies, './avoidance': avoidance });
        obstacles.setAgentProfile('encounter', { radius: 20, height: 170 });
        const target = { x: 100, z: 0 }, route = crowded.createRouteState();
        let position = { x: -100, z: 0 }, lateral = 0;
        cameraState.positions.encounter = { x: 0, z: 14, y: 0 };
        try {
            // This neighbour misses the hard footprint but enters the 24 cm soft clearance.
            for (let frame = 0; frame < 200 && g.distance(position, target); frame++) {
                cameraState.positions.walker = { ...position, y: 0 };
                const next = crowded.followRoute(route, 'walker', position, target, 3, (direction, remaining) => {
                    const s = avoidance.computeSteeringVector('walker', position.x, position.z, direction.x, direction.z, remaining);
                    return { x: s.steerX, z: s.steerZ };
                });
                assert(g.distance(position, next) > 0, 'Soft avoidance must keep advancing');
                assert.equal(route.error, null);
                lateral = Math.max(lateral, Math.abs(next.z));
                position = next;
            }
            assert(lateral > avoidance.actorRadius(obstacles.getSimProfile('walker')), 'The sidestep must be visible beyond the hard footprint');
            assert.deepEqual(position, target);
        } finally {
            crowded.resetRoute(route, 'walker');
            delete cameraState.positions.walker;
            delete cameraState.positions.encounter;
            obstacles.removeAgentProfile('encounter');
        }
    });
    it('dégage le corps des murs tout en franchissant une ouverture de largeur suffisante', () => {
        const gap = 40;
        setup({ living: { ...leaf, length: gap, thickness: 1, pivot: { x: -gap / 2, z: 0 } } }, gap);
        const profile = obstacles.getSimProfile('walker'), graph = nav.getNavigationGraph(profile);
        const clearance = obstacles.wallClearance(profile);
        assert.equal(clearance, profile.radius);
        assert.equal(loadAvoidance().actorRadius(profile), obstacles.NAVIGATION_RADIUS_CM / 2);
        assert.equal(obstacles.furnitureClearance(profile), obstacles.NAVIGATION_RADIUS_CM);
        const wallHugging = { x: gap / 2 - clearance / 2, z: 0 };
        assert(!graph.canReach(wallHugging, wallHugging), 'La marge aux murs doit rester interdite');
        const start = { x: 0, z: -50 }, target = { x: wallHugging.x, z: 100 }, path = graph.find(start, target);
        assert(path, 'Le même trajet doit rester possible en s’écartant du mur');
        const walls = architecture.architectureObstacles.map(o => [g.inflate(o.polygon, clearance)]);
        assert(path.every((point, i) => g.segmentFree(i ? path[i - 1] : start, point, walls)));
        doors.doorCollisionState.living.angle = Math.PI / 2;
        walk(start, target, ['living']);
        setup({}, clearance * 2 - g.CLEARANCE_ERROR);
        assert(!nav.getNavigationGraph(obstacles.getSimProfile('walker')).canReach(start, target), 'Une ouverture plus étroite que le gabarit de navigation est bloquée');
    });
    it('contourne une pièce de transit pleine puis reprend le chemin direct quand elle se libère', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const footprint = [{ x: -20, z: -40 }, { x: 20, z: -40 }, { x: 20, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 40 }, { x: -20, z: 40 }];
        const isInRoom = (room, point) => room === 'living' && Math.abs(point.x) <= 20 && Math.abs(point.z) <= 40 && (point.x <= 0 || point.z <= 0);
        let full = true;
        const deps = { ...navigationDependencies, '../reservations/reservationHandler': {
            ...navigationDependencies['../reservations/reservationHandler'], isInRoom, ROOM_FOOTPRINTS: { ...navigationDependencies['../reservations/reservationHandler'].ROOM_FOOTPRINTS, living: footprint },
            ReservationHandler: { hasRoomCapacity: room => room !== 'living' || !full },
        } };
        deps['./roomObstacles'] = load('src/features/scene/sims4/routing/roomObstacles.ts', deps);
        const transit = load('src/features/scene/sims4/routing/routeService.ts', deps);
        const route = transit.createRouteState(), target = { x: 100, z: 0 };
        let position = { x: -100, z: 0 };
        try {
            const budget = Math.ceil((g.distance(position, target) + 2 * (40 + 80)) / 3) + footprint.length;
            for (let frame = 0; frame < budget && g.distance(position, target) > 0; frame++) {
                const before = position;
                position = transit.followRoute(route, 'walker', position, target, 3);
                assert(!isInRoom('living', position), 'A detour must respect the occupied room boundary');
                assert(g.distance(position, before) > 0, route.waitReason);
                if (route.roomDetour?.graph) assert(!g.insideObstacle({ x: 5, z: 5 }, route.roomDetour.graph.obstacles), 'The room concavity must leave the adjoining corridor free');
            }
            assert.deepEqual(position, target);
            transit.resetRoute(route, 'walker');
            position = transit.followRoute(route, 'walker', { x: -100, z: 0 }, target, 3);
            assert(route.roomDetour);
            full = false;
            transit.followRoute(route, 'walker', position, target, 3);
            assert.equal(route.roomDetour, undefined, 'An available room restores the shorter static route');
        } finally { transit.resetRoute(route, 'walker'); }
    });
    it('sépare Alex et Rajaa au contact relevé pendant la simulation à 25 PNJ', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const surfaces = architecture.walkableSurfaces.splice(0, architecture.walkableSurfaces.length, [g.rectangle(0, 0, 2000, 2000)]);
        const avoidance = loadAvoidance();
        const crowded = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies, './avoidance': avoidance });
        const actors = [
            { id: 'walker', position: { x: 249.43726991434085, z: -413.99102991434086 }, target: { x: 400, z: -300 }, route: crowded.createRouteState() },
            { id: 'encounter', position: { x: 250.52280797221866, z: -412.24813860307967 }, target: { x: -300, z: -200 }, route: crowded.createRouteState() },
        ];
        obstacles.setAgentProfile('encounter', obstacles.getSimProfile('walker'));
        actors.forEach(actor => { cameraState.positions[actor.id] = { ...actor.position, y: 0 }; });
        try {
            for (const actor of actors) {
                const other = actors.find(other => other !== actor);
                assert.deepEqual(avoidance.limitSimMovement(actor.id, actor.position, other.position), actor.position, 'Deepening the body overlap must remain forbidden');
                const before = actor.position;
                actor.position = crowded.followRoute(actor.route, actor.id, actor.position, actor.target, 3);
                cameraState.positions[actor.id] = { ...actor.position, y: 0 };
                if (g.distance(before, actor.position) === 0) {
                    const next = crowded.followRoute(actor.route, actor.id, actor.position, actor.target, 3);
                    assert(g.distance(next, actor.position) > 0, `${actor.id} remains blocked after a ready detour: ${JSON.stringify({ position: actor.position, others: cameraState.positions, path: actor.route.path, obstacles: avoidance.getSimObstacles(actor.id, actor.position) })}`);
                    assert(g.distance(next, other.position) >= g.distance(actor.position, other.position) - Math.SQRT2 * g.BOOLEAN_PRECISION);
                }
            }
        } finally {
            actors.forEach(actor => { crowded.resetRoute(actor.route, actor.id); delete cameraState.positions[actor.id]; });
            obstacles.removeAgentProfile('encounter');
            architecture.walkableSurfaces.splice(0, architecture.walkableSurfaces.length, ...surfaces);
        }
    });
    it('conserve le réseau statique lors de la protection ou du mouvement d’une porte', () => {
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        const profile = obstacles.getSimProfile('walker');
        const before = nav.getNavigationGraph(profile);
        const angle = doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.living);
        const insideDoorOpening = { x: 0, z: leaf.length / 2 };
        requests.protectDoor('living', 'storage', { x: -1.5, z: 60, y: 0, radius: 13.3, height: 170 });
        try {
            const after = nav.getNavigationGraph(profile);
            assert.equal(after, before, 'Door protection must not rebuild the static navigation mesh');
            assert(after.canReach(insideDoorOpening, insideDoorOpening), 'Doorway opening remains walkable while door protection only limits swing');
        } finally { requests.releaseSimDoors('storage'); }
    });
    it('partage le même réseau pour les écarts flottants du même gabarit sans réduire les dimensions', () => {
        setup({}, 83);
        const radii = [13.265273447935224, 13.265273447935268, 13.265273447935357];
        try {
            radii.forEach((radius, i) => obstacles.setAgentProfile(`same-body-${i}`, { radius, height: 173.4 }));
            const profile = obstacles.getSimProfile('same-body-0'), graph = nav.getNavigationGraph(profile);
            radii.forEach((radius, i) => {
                assert.equal(obstacles.getSimProfile(`same-body-${i}`), profile);
                assert(profile.radius >= radius && profile.radius - radius <= g.BOOLEAN_PRECISION);
                assert.equal(nav.getNavigationGraph(obstacles.getSimProfile(`same-body-${i}`)), graph);
            });
            obstacles.setAgentProfile('same-body-0', profile);
            assert.equal(obstacles.getSimProfile('same-body-0'), profile, 'Canonical profiles must not grow when registered again');
        } finally { radii.forEach((_, i) => obstacles.removeAgentProfile(`same-body-${i}`)); }
    });

    it('avance au contact pendant la préparation d’un détour puis utilise le détour disponible', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const avoidance = loadAvoidance();
        let limitStep = false;
        const crowded = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies, './avoidance': { ...avoidance,
            limitSimMovement: (id, start, proposed) => limitStep && g.distance(start, proposed) <= 3 + g.BOOLEAN_PRECISION ? start : avoidance.limitSimMovement(id, start, proposed),
        } });
        const route = crowded.createRouteState(), target = { x: 100, z: -100 };
        let position = { x: -100, z: -100 };
        obstacles.setAgentProfile('blocker', obstacles.getSimProfile('walker'));
        cameraState.positions.blocker = { x: 0, y: 0, z: -100 };
        cameraState.positions.walker = { ...position, y: 0 };
        try {
            assert(crowded.planRoute(route, 'walker', position, target));
            position = crowded.followRoute(route, 'walker', position, target, 3);
            cameraState.positions.walker = { ...position, y: 0 };
            const readyPreparation = route.crowd.preparation, waypoint = route.path[route.index];
            obstacles.setAgentProfile('distant', obstacles.getSimProfile('walker'));
            cameraState.positions.distant = { x: 200, y: 0, z: 200 };
            for (const z of [190, 180]) {
                cameraState.positions.distant.z = z;
                limitStep = true;
                position = crowded.followRoute(route, 'walker', position, target, 3);
                limitStep = false;
                cameraState.positions.walker = { ...position, y: 0 };
                assert.equal(route.crowd.preparation, readyPreparation, 'A distant moving actor must not rebuild a safe detour');
            }
            cameraState.positions.blocker.x += 1;
            position = crowded.followRoute(route, 'walker', position, target, 3);
            cameraState.positions.walker = { ...position, y: 0 };
            assert.equal(route.crowd.preparation, readyPreparation, 'A moved obstacle that leaves the detour free must preserve it');
            cameraState.positions.blocker = { x: (position.x + waypoint.x) / 2, y: 0, z: (position.z + waypoint.z) / 2 };
            holdBuilds = true;
            const beforeRenewal = position;
            position = crowded.followRoute(route, 'walker', position, target, 3);
            assert.notEqual(route.crowd.preparation, readyPreparation, 'An obstruction of a remaining segment must replace the detour');
            assert(g.distance(position, beforeRenewal) > 0);
            cameraState.positions.walker = { ...position, y: 0 };
            for (let frame = 0; frame < 10; frame++) {
                const before = position, preparation = route.crowd?.preparation;
                position = crowded.followRoute(route, 'walker', position, target, 3);
                assert(g.distance(position, before) > 0, 'A future collision must not stop the free current step');
                assert.equal(route.waitReason, undefined);
                if (preparation) assert.equal(route.crowd.preparation, preparation);
                cameraState.positions.walker = { ...position, y: 0 };
            }
            const footprints = avoidance.getSimObstacles('walker', position).map(polygon => [polygon]);
            position = footprints[0][0].reduce((a, b) => a.x < b.x ? a : b);
            cameraState.positions.walker = { ...position, y: 0 };
            const crossing = crowded.followRoute(route, 'walker', position, target, 3);
            assert(g.distance(crossing, position) > 0, 'A pending actor detour must not pause the walker at contact');
            assert.equal(route.waitReason, undefined);
            holdBuilds = false;
            crowded.followRoute(route, 'walker', position, target, 3);
            const budget = route.path.reduce((frames, point, i) => frames + Math.ceil(g.distance(i ? route.path[i - 1] : position, point) / 3), 0);
            for (let frame = 0; frame <= budget && g.distance(position, target) > 0; frame++) {
                const before = position;
                position = crowded.followRoute(route, 'walker', position, target, 3);
                assert(g.distance(before, position) > 0, `A ready detour must progress: ${route.waitReason}`);
                assert(g.segmentFree(before, position, footprints));
                cameraState.positions.walker = { ...position, y: 0 };
            }
            assert.deepEqual(position, target);
        } finally {
            holdBuilds = false; crowded.resetRoute(route, 'walker');
            delete cameraState.positions.blocker; delete cameraState.positions.walker;
            obstacles.removeAgentProfile('blocker');
            delete cameraState.positions.distant; obstacles.removeAgentProfile('distant');
        }
    });
    it('quitte le contact de Sandra aux coordonnées du blocage de David', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const avoidance = loadAvoidance();
        const start = { x: 498.3174969946046, z: -298.91871689634644 }, target = { x: 500, z: -100 };
        cameraState.positions.walker = { ...start, y: 0 };
        cameraState.positions.sandra = { x: 500, z: -300, y: 0 };
        obstacles.setAgentProfile('sandra', obstacles.getSimProfile('walker'));
        const surfaces = architecture.walkableSurfaces.splice(0, architecture.walkableSurfaces.length, [g.rectangle(0, 0, 2000, 2000)]);
        const crowded = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies, './avoidance': avoidance });
        const route = crowded.createRouteState();
        try {
            assert.deepEqual(avoidance.limitSimMovement('walker', start, target), target, 'Separating from contact must remain possible');
            assert.deepEqual(avoidance.limitSimMovement('walker', start, cameraState.positions.sandra), start, 'Entering the same body must still be blocked');
            let position = start;
            for (let frame = 0; frame < Math.ceil(g.distance(start, target) / 3); frame++) {
                const next = crowded.followRoute(route, 'walker', position, target, 3);
                assert(g.distance(next, target) < g.distance(position, target), 'Every step must progress without another detour');
                position = next;
                cameraState.positions.walker = { ...position, y: 0 };
            }
            assert.deepEqual(position, target);
            assert.equal(route.crowd, undefined);
        } finally {
            crowded.resetRoute(route, 'walker');
            architecture.walkableSurfaces.splice(0, architecture.walkableSurfaces.length, ...surfaces);
            delete cameraState.positions.walker; delete cameraState.positions.sandra;
            obstacles.removeAgentProfile('sandra');
        }
    });
    it('choisit une place libre au sol pour atterrir près d’un PNJ ou de sa destination réservée', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const avoidance = loadAvoidance();
        const crowded = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies, './avoidance': avoidance });
        const goal = { x: -100, z: -200 };
        obstacles.setAgentProfile('sandra', obstacles.getSimProfile('walker'));
        cameraState.positions.walker = { ...goal, y: 2500 };
        try {
            for (const reserved of [false, true]) {
                cameraState.positions.sandra = { x: reserved ? 100 : goal.x, z: goal.z, y: 0 };
                avoidance.reserveAgentDestination('sandra', reserved ? goal : null);
                assert.equal(avoidance.isSimDestinationFree('walker', goal), false);
                const target = crowded.getObjectApproach('duo-zone', goal, 'walker');
                assert(target, reserved ? 'A reservation must offer a neighbouring landing point' : 'Landing must consider actors on the ground');
                assert(avoidance.isSimDestinationFree('walker', target));
                assert(g.distance(target, goal) <= avoidance.actorClearance({}, {}) + g.CLEARANCE_ERROR);
                if (reserved) assert.equal(avoidance.getSimObstacles('walker', { x: -150, z: -200 }).length, 0, 'Ground reservations must not become bodies at the flying actor’s altitude');
            }
        } finally {
            avoidance.reserveAgentDestination('sandra', null);
            delete cameraState.positions.sandra; delete cameraState.positions.walker;
            obstacles.removeAgentProfile('sandra');
        }
    });
    it('ouvre la prochaine porte seulement à proximité et libère la demande si le PNJ recule', () => {
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        const route = nav.createRouteState(), start = { x: 20, z: -200 }, target = { x: 20, z: 100 };
        try {
            assert(nav.planRoute(route, 'walker', start, target));
            route.path.unshift({ x: 20, z: -100 });
            const next = nav.followRoute(route, 'walker', start, target, 3);
            assert(g.distance(next, start) > 0);
            assert.equal(requests.doorRequested('living'), false, 'A known path must not open a distant door');
            const nearby = { x: 20, z: -50 };
            route.path.shift();
            const approaching = nav.followRoute(route, 'walker', nearby, target, 3);
            assert(g.distance(approaching, nearby) > 0, 'Opening anticipation must still allow movement before contact');
            assert.equal(requests.doorRequested('living'), true, 'A nearby actor must request the next opening');
            nav.followRoute(route, 'walker', start, target, 3);
            assert.equal(requests.doorRequested('living'), false, 'Moving away must release the opening even when the route still crosses it');
            assert.equal(route.waitReason, undefined);
        } finally { nav.resetRoute(route, 'walker'); }
    });

    it('traverse une porte animée par le ressort réel dans les deux sens sans la traverser ni l’ouvrir de loin', () => {
        const { useDoorSpring } = load('src/features/scene/items/useDoorSpring.ts', {
            react: { useRef: value => ({ current: value }) },
            '@react-three/fiber': { useThree: () => ({ invalidate() {} }) },
        });
        for (const speed of [60, 180]) for (const side of [-1, 1]) {
            setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
            const route = nav.createRouteState(), spring = useDoorSpring(), dt = 1 / 60;
            let position = { x: 20, z: side * 200 };
            const target = { x: 20, z: -side * 200 };
            try {
                assert(nav.planRoute(route, 'walker', position, target));
                const budget = route.path.reduce((frames, point, i) => frames + Math.ceil(g.distance(i ? route.path[i - 1] : position, point) / (speed * dt)), 0) + 60;
                for (let frame = 0; frame <= budget && g.distance(position, target) > 0; frame++) {
                    const before = position;
                    position = nav.followRoute(route, 'walker', position, target, speed * dt);
                    assert.equal(route.error, null);
                    if (frame === 0) assert.equal(requests.doorRequested('living'), false, 'Must not open the door from 2 m away');
                    if (side < 0) {
                        assert(!route.waitReason, `${speed} cm/s, closed side, frame ${frame}: ${route.waitReason}`);
                        assert(g.distance(before, position) > 0, 'Closed-side approach must not stop while the leaf swings away');
                    } else if (route.waitReason) {
                        assert.equal(route.waitCode, 'door_opening');
                    }
                    assert(g.segmentFree(before, position, [[g.inflate(doors.doorPolygon('living', doors.doorCollisionState.living.angle), obstacles.NAVIGATION_RADIUS_CM)]]), 'The actor must never cross the actual leaf');
                    doors.doorCollisionState.living.angle = spring(doors.doorCollisionState.living.angle, requests.doorRequested('living') ? Math.PI / 2 : 0, dt, 0, Math.PI / 2);
                }
                assert.deepEqual(position, target);
                assert.equal(requests.doorRequested('living'), false, 'The cleared opening must close again');
            } finally { nav.resetRoute(route, 'walker'); }
        }
    });

    it('refuse une assise dont l’entrée ou le relèvement traverse le Mackapär', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const seat = { x: 96, z: 0 }, instruction = { type: 'USE_OBJECT', objectId: 'chair-office', slotId: 'sit' };
        const coords = load('src/features/scene/sims4/routing/routeGoals.ts', {
            './routeService': nav, './obstacles': obstacles, './doorRequests': requests,
            '../../cameraState': { cameraState }, './destinations': {},
            '../interactions/affordancePools': { getAffordancePool: () => undefined },
            '../interactions/slotInteractions': { getSlotAnimation: () => undefined, getSlotDuration: () => undefined },
            '../objects/definitionManager': { getObjectDefinition: () => ({ id: 'chair-office', name: 'Chaise', category: 'seating',
                slots: [{ slotId: 'sit', offset: [seat.x, 0, seat.z], approachOffset: [48, 0, 0], rotY: -Math.PI / 2,
                    entryAnimation: 'stand-to-sit', exitAnimation: 'sit-to-stand' }] }) },
            '../../animations/animationResolver': { resolveSlotAnimation: () => null },
        });
        obstacles.registerObstacle({ id: 'chair-fixture', owner: 'chair-office', polygon: g.rectangle(96, 0, 66, 51.742), yMin: 0, yMax: 108 });
        obstacles.registerObstacle({ id: 'cabinet-fixture', owner: 'mackapar', polygon: g.rectangle(32, 0, 77.522, 32.068), yMin: 0, yMax: 200 });
        try {
            const resolve = (entry, exit) => coords.resolveInstructionCoords(instruction, null, 'walker', undefined, undefined, entry, exit);
            assert.throws(() => resolve(-48, 10), nav.NavigationBlockedError, 'Entrée obstruée');
            assert.throws(() => resolve(-10, 48), nav.NavigationBlockedError, 'Sortie obstruée malgré une entrée libre');
            assert.equal(resolve(-10, 10).tx, seat.x, 'La chaise seule ne bloque pas sa propre transition');
            obstacles.unregisterObstacle('cabinet-fixture');
            assert.equal(resolve(-48, 48).tx, seat.x, 'La même transition devient accessible sans le meuble voisin');
        } finally {
            obstacles.unregisterObstacle('chair-fixture'); obstacles.unregisterObstacle('cabinet-fixture');
        }
    });

    it('résout une nouvelle activité et quitte un canapé sans propriétaire de départ mémorisé', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const start = { x: -100, z: -50 }, goal = { x: 100, z: -50 };
        const route = nav.createRouteState();
        const coords = load('src/features/scene/sims4/routing/routeGoals.ts', {
            '../objects/types': {}, './routeService': nav, './obstacles': obstacles,
            './doorRequests': requests, '../../cameraState': { cameraState },
            './destinations': {}, '../interactions/affordancePools': { getAffordancePool: () => undefined },
            '../interactions/slotInteractions': { getSlotAnimation: () => undefined, getSlotDuration: () => undefined },
            '../objects/definitionManager': { getObjectDefinition: () => ({
                id: 'next-activity', name: 'Next activity', category: 'storage', position: [goal.x, 0, goal.z], rotationY: 0,
                slots: [{ slotId: 'use', offset: [goal.x, 0, goal.z] }],
            }) }, '../../animations/animationResolver': { resolveSlotAnimation: () => null }, './routeTypes': {},
        });
        obstacles.registerObstacle({ id: 'departure-sofa', owner: 'departure-sofa', polygon: g.rectangle(start.x, start.z, 60, 60), yMin: 0, yMax: 90 });
        obstacles.registerObstacle({ id: 'next-activity', owner: 'next-activity', polygon: g.rectangle(goal.x, goal.z, 40, 40), yMin: 0, yMax: 90 });
        try {
            for (const rememberedOwner of [undefined, 'old-unrelated-object']) {
                const target = coords.resolveInstructionCoords({ type: 'MOVE_TO', objectId: 'next-activity', slotId: 'use' }, null, 'walker', start, rememberedOwner);
                const destination = { x: target.tx, z: target.tz };
                assert(!g.insideObstacle(destination, nav.getNavigationGraph(obstacles.getSimProfile('walker')).obstacles));
                let position = start;
                for (let frame = 0; frame < 1000 && g.distance(position, destination) > 0; frame++) {
                    position = nav.followRoute(route, 'walker', position, destination, 3, undefined, target.owner);
                    assert.equal(route.error, null);
                }
                assert.deepEqual(position, destination, 'The actor must actually exit the sofa and reach the next activity');
                nav.resetRoute(route, 'walker');
            }
        } finally {
            nav.resetRoute(route, 'walker');
            obstacles.unregisterObstacle('departure-sofa'); obstacles.unregisterObstacle('next-activity');
        }
    });

    it('termine une accessibilité sur le même graphe malgré des reconstructions par d’autres acteurs', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const { RoutingScope, RoutingPending, routingQuery } = navigationDependencies['./routingScope'];
        const scope = new RoutingScope(), released = [], jobs = [];
        let built = 0;
        const stable = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies, './pathfindingClient': {
            ...navigationDependencies['./pathfindingClient'],
            prepareNavigationGraph(definition) {
                const id = ++built, graph = queries.buildNavigationGraph(definition);
                let users = 1;
                graph.definition = definition;
                graph.canReach = () => routingQuery(`reach:${id}`, () => {
                    const job = { description: 'reach', status: 'pending', settled: Promise.resolve(), cancel() {} };
                    jobs.push(job); return job;
                });
                const release = () => { if (--users === 0) released.push(id); };
                return { read: () => graph, retain: () => { users++; return release; }, cancel: release };
            },
        } });
        const profile = obstacles.getSimProfile('walker');
        const operation = () => stable.getNavigationGraph(profile).canReach({ x: -100, z: 0 }, { x: 100, z: 0 });
        try {
            assert.throws(() => scope.run(operation), RoutingPending);
            for (let change = 0; change < 3; change++) {
                obstacles.registerObstacle({ id: 'remote-snapshot-change', polygon: g.rectangle(change * 10, 200, 4, 4), yMin: 0, yMax: 250 });
                stable.getNavigationGraph(profile);
                assert.throws(() => scope.run(operation), RoutingPending);
            }
            assert.equal(jobs.length, 1, 'The same accessibility query must not restart for each global revision');
            assert(!released.includes(1), 'An active operation still owns its original graph');
            jobs[0].status = 'ready'; jobs[0].result = true;
            assert.equal(scope.run(operation), true);
            assert(released.includes(1), 'Completion releases the obsolete graph');
        } finally { scope.clear(); obstacles.unregisterObstacle('remote-snapshot-change'); }
    });

    it('continue un trajet libre pendant une reconstruction partagée et l’attente d’un autre acteur', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        obstacles.setAgentProfile('waiting', obstacles.getSimProfile('walker'));
        const route = nav.createRouteState(), waiting = nav.createRouteState();
        const target = { x: 100, z: -50 }, blockedStart = { x: -100, z: 100 }, blockedTarget = { x: 0, z: 100 };
        try {
            obstacles.registerObstacle({ id: 'remote-obstacle', polygon: g.rectangle(0, 100, 40, 40), yMin: 0, yMax: 250 });
            nav.followRoute(waiting, 'waiting', blockedStart, blockedTarget, 3);
            assert(waiting.error, 'The remote actor must really be blocked');
            let position = nav.followRoute(route, 'walker', { x: -100, z: -50 }, target, 3);
            const path = route.path, cancelled = cancelledGraphs;
            holdBuilds = true;
            obstacles.registerObstacle({ id: 'unrelated-rebuild', polygon: g.rectangle(0, 200, 40, 40), yMin: 0, yMax: 250 });
            for (let frame = 0; frame < 3; frame++) {
                assert.deepEqual(nav.followRoute(waiting, 'waiting', blockedStart, blockedTarget, 3), blockedStart);
                const before = position;
                position = nav.followRoute(route, 'walker', position, target, 3);
                assert(g.distance(before, position) > 0, 'An unrelated pending graph must not stop this actor');
                assert.equal(route.path, path);
                assert.equal(cancelledGraphs, cancelled, 'The graph still serving existing paths must stay alive until its replacement is ready');
            }
            const barrier = g.rectangle(position.x + 4 / 2 + obstacles.NAVIGATION_RADIUS_CM + g.CLEARANCE_ERROR, position.z, 4, 40);
            obstacles.registerObstacle({ id: 'live-barrier', polygon: barrier, yMin: 0, yMax: 250 });
            assert.deepEqual(nav.followRoute(route, 'walker', position, target, 3), position, 'Live geometry must stop an unsafe step before the worker replies');
            assert.match(route.waitReason, /géométrie actuelle/);
            holdBuilds = false;
            const next = nav.followRoute(route, 'walker', position, target, 3);
            assert(g.distance(position, next) > 0, 'A blocked route must replan once its graph is ready');
            assert(g.segmentFree(position, next, [[g.inflate(barrier, obstacles.furnitureClearance(obstacles.getSimProfile('walker')))]]));
        } finally {
            holdBuilds = false;
            nav.resetRoute(route, 'walker'); nav.resetRoute(waiting, 'waiting');
            obstacles.removeAgentProfile('waiting');
            for (const id of ['remote-obstacle', 'unrelated-rebuild', 'live-barrier']) obstacles.unregisterObstacle(id);
        }
    });

    it('peut démarrer et finir une approche d’objet pendant le mouvement d’un meuble éloigné', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const moving = navigationDependencies['../../furniturePositions'].movingFurniture;
        const route = nav.createRouteState(), target = { x: 0, z: -50 };
        obstacles.registerObstacle({ id: 'interaction-object', owner: 'interaction-object', polygon: g.rectangle(0, -50, 40, 40), yMin: 0, yMax: 250 });
        moving.add('distant-furniture');
        try {
            let position = { x: -80, z: -50 };
            for (let frame = 0; frame < 100 && g.distance(position, target) > 0; frame++) {
                const before = position;
                position = nav.followRoute(route, 'walker', position, target, 3, undefined, 'interaction-object', true);
                assert.equal(route.error, null);
                assert(g.distance(before, position) > 0, route.waitReason);
            }
            assert.deepEqual(position, target, 'A remote furniture animation must not hold an actor in front of their object');
        } finally {
            moving.delete('distant-furniture'); nav.resetRoute(route, 'walker'); obstacles.unregisterObstacle('interaction-object');
        }
    });

    it('entre dans le WC depuis son approche explicite sans détour latéral', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        obstacles.registerObstacle({ id: 'test-toilet', owner: 'test-toilet', polygon: g.rectangle(0, 0, 40, 70), yMin: 0, yMax: 85 });
        const target = { x: 0, z: 10 }, approach = { x: 0, z: 63 };
        const route = nav.createRouteState();
        route.approach = approach;
        route.interactionTarget = target;
        try {
            let position = approach;
            while (g.distance(position, target) > 0) {
                const previous = position;
                position = nav.followRoute(route, 'walker', position, target, 3, undefined, 'test-toilet', true);
                assert.equal(route.error, null);
                assert.equal(position.x, 0, 'L’approche frontale ne doit pas être recalculée sur le côté du WC');
                assert(g.distance(position, target) < g.distance(previous, target), 'Chaque pas progresse vers la cuvette');
            }
        } finally { nav.resetRoute(route, 'walker'); obstacles.unregisterObstacle('test-toilet'); }
    });

    for (const room of ['living', 'bathroom', 'corridor']) it(`attend hors de la pièce pleine (${room}) puis reprend sans bloquer les sorties`, () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const route = nav.createRouteState(), target = { x: 9, z: -100 };
        checkedRoom = room; roomFull = true;
        try {
            let position = nav.followRoute(route, 'walker', { x: -3, z: -100 }, target, 3);
            assert.equal(position.x, 0);
            const planned = pathRequests;
            position = nav.followRoute(route, 'walker', position, target, 3);
            assert.equal(position.x, 0);
            assert.equal(route.waitCode, 'room_full');
            assert.match(route.waitReason, { living: /Séjour complet \(8 PNJ\)/, bathroom: /Salle de bains complète \(3 personnages\)/, corridor: /Couloir complet \(2 personnages\)/ }[room]);
            assert.equal(route.error, null);
            roomFull = false;
            position = nav.followRoute(route, 'walker', position, target, 3);
            assert.equal(position.x, 3);
            assert.equal(pathRequests, planned, 'Admission must resume the existing path');
            roomFull = true;
            const contact = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies,
                './avoidance': { ...navigationDependencies['./avoidance'], limitSimMovement: (_id, start) => start } });
            assert.deepEqual(contact.followRoute(contact.createRouteState(), 'walker', { x: 0, z: -100 }, target, 3), { x: 0, z: -100 },
                'Crossing an actor must still respect room admission even when contact clips the step before the entrance');
            position = nav.followRoute(route, 'walker', position, { x: -3, z: -100 }, 6);
            assert.equal(position.x, -3, 'Leaving a full room must remain possible');
        } finally { checkedRoom = undefined; roomFull = false; nav.resetRoute(route, 'walker'); }
    });
    it('conserve un trajet encore libre après modification et recalcule si un obstacle le coupe', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const route = nav.createRouteState(), target = { x: 100, z: -50 };
        let position = nav.followRoute(route, 'walker', { x: -100, z: -50 }, target, 3);
        const planned = pathRequests, originalPath = route.path;
        try {
            obstacles.registerObstacle({ id: 'unrelated-change', polygon: g.rectangle(0, 100, 40, 40), yMin: 0, yMax: 250 });
            const before = position;
            position = nav.followRoute(route, 'walker', position, target, 3);
            assert.equal(pathRequests, planned, 'An unrelated obstacle must not restart the path search');
            assert.equal(route.path, originalPath);
            assert(g.distance(before, position) > 0, 'Safe movement must continue');
            obstacles.registerObstacle({ id: 'blocking-change', polygon: g.rectangle(0, -50, 40, 40), yMin: 0, yMax: 250 });
            position = nav.followRoute(route, 'walker', position, target, 3);
            assert.equal(pathRequests, planned + 1, 'A blocked segment must trigger a new search');
            assert.notEqual(route.path, originalPath);
            const remaining = [position, ...route.path.slice(route.index)];
            assert(remaining.every((p, i) => !i || g.segmentFree(remaining[i - 1], p, route.graph.obstacles)), 'Replanned path must avoid the new obstacle');
        } finally {
            nav.resetRoute(route, 'walker');
            obstacles.unregisterObstacle('unrelated-change');
            obstacles.unregisterObstacle('blocking-change');
        }
    });
    it("attend devant le battant fermé puis traverse son ouverture partielle", () => {
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        const storage = { x: -1.5, z: 60, y: 0, radius: 13.3, height: 170 };
        requests.protectDoor('living', 'storage', storage);
        const revision = requests.getDoorProtectionRevision();
        for (let i = 0; i < 100; i++)
            requests.protectDoor('living', 'storage', storage);
        assert.equal(requests.getDoorProtectionRevision(), revision, 'A stationary interaction must not invalidate the graph every frame');
        const limit = doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.living);
        assert(limit > 0 && limit < Math.PI / 2, `Expected partial opening, got ${limit}`);
        requests.requestDoor('living', 'walker');
        assert(requests.doorRequested('living'));
        assert(!g.pointInRing(storage, g.inflate(doors.doorPolygon('living', limit), obstacles.NAVIGATION_RADIUS_CM)), 'Door entered protected navigation footprint');
        doors.doorCollisionState.living.angle = limit;
        walk({ x: 20, z: -50 }, { x: 20, z: 100 }, ['living']);
        const blockedRoute = nav.createRouteState();
        doors.doorCollisionState.living.angle = 0;
        const start = { x: 20, z: -50 };
        let next = start;
        for (let i = 0; i < 100 && !blockedRoute.waitReason; i++)
            next = nav.followRoute(blockedRoute, 'walker', next, { x: 20, z: 100 }, 3);
        assert.equal(blockedRoute.error, null);
        assert.equal(blockedRoute.waitCode, 'door_opening');
        assert(/Battant/.test(blockedRoute.waitReason), 'Must wait on the real closed leaf');
        nav.resetRoute(blockedRoute, 'walker');
        requests.releaseSimDoors('storage');
        assert.equal(doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.living), Math.PI / 2);
        console.log('Living door: partial protected opening passes; actual closed leaf still blocks; stable geometry cache passed', limit * 180 / Math.PI);
    });
    it("traverse la double porte et protège la pose Kallax jusqu’à la sortie", () => {
        setup({ glassLeft: { ...leaf, length: 75, thickness: 5.5, margin: 3, pivot: { x: -75, z: 0 } }, glassRight: { ...leaf, length: 75, thickness: 5.5, margin: 3, pivot: { x: 75, z: 0 }, closedDir: { x: -1, z: 0 } } }, 150);
        requests.protectDoor('glassRight', 'storage', { x: 40, z: 50, y: 0, radius: 13.3, height: 170 });
        const left = doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.glassLeft), right = doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.glassRight);
        assert.equal(left, Math.PI / 2);
        assert(right > 0 && right < Math.PI / 2);
        assert.equal(doors.getDoorLimitDiagnostics('glassRight').angle, right);
        assert.deepEqual(doors.getDoorLimitDiagnostics('glassRight').contacts.map(contact => contact.protection), [...requests.getDoorProtections('glassRight')]);
        doors.doorCollisionState.glassLeft.angle = -left;
        doors.doorCollisionState.glassRight.angle = right;
        walk({ x: -30, z: -50 }, { x: -30, z: 100 }, ['glassLeft', 'glassRight']);
        assert.equal([...requests.getDoorProtections('glassLeft')].length, 1, 'Glass leaves share the protected footprint');
        requests.releaseSimDoors('storage');
        console.log('Double door: one protected partial leaf leaves the other passage usable', right * 180 / Math.PI);
        assert.equal(doors.getDoorLimitDiagnostics('glassRight').angle, Math.PI / 2);
        assert.deepEqual(doors.getDoorLimitDiagnostics('glassRight').contacts, []);
        // Coordinate resolution protects the interaction pose and retains it while exiting.
        const coords = load('src/features/scene/sims4/routing/routeGoals.ts', {
            '../objects/types': {}, './routeService': nav, './obstacles': obstacles, './doorRequests': requests, '../../cameraState': { cameraState },
            './destinations': { getZoneDestination: () => ({ x: 0, z: 100 }) },
            '../interactions/affordancePools': { getAffordancePool: () => undefined },
            '../interactions/slotInteractions': { getSlotAnimation: () => undefined, getSlotDuration: () => undefined },
            '../objects/definitionManager': { getObjectDefinition: () => ({ id: 'storage-fixture', name: 'Storage', category: 'storage', position: [0, 0, 100], rotationY: 0, slots: [{ slotId: 'use', offset: [40, 0, 50] }] }) },
            '../../animations/animationResolver': { resolveSlotAnimation: () => null }, './routeTypes': {},
        });
        coords.resolveInstructionCoords({ type: 'MOVE_TO', objectId: 'storage-fixture', slotId: 'use', protectedDoor: 'glassRight' }, null, 'walker', { x: -30, z: 100 });
        const protectedPoint = [...requests.getDoorProtections('glassRight')][0];
        assert.equal(protectedPoint.x, 40);
        assert.equal(protectedPoint.z, 50);
        coords.resolveInstructionCoords({ type: 'MOVE_TO', objectId: 'storage-fixture', slotId: 'use', doorKey: 'glassRight', protectedDoor: 'glassRight' }, null, 'walker', { x: -30, z: 100 });
        assert.deepEqual([...requests.getDoorProtections('glassRight')][0], protectedPoint, 'Exit must keep the interaction footprint until clear');
        requests.releaseSimDoors('walker');
        console.log('Interaction coordinates: protected pose registered and retained through exit');
    });
    it("libère la protection après échec et ne recalcule pas sans changement", () => {
        // Failed routes release their footprint without invalidating their own failure
        // on every frame, and restore the footprint when a route can be retried.
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        const storage = { x: -1.5, z: 60, y: 0, radius: 13.3, height: 170 };
        requests.protectDoor('living', 'walker', storage);
        const failedRoute = nav.createRouteState(), failedStart = { x: 20, z: -50 }, invalidGoal = { x: 1000, z: 0 };
        nav.followRoute(failedRoute, 'walker', failedStart, invalidGoal, 3, undefined, undefined, false, 'living');
        assert(failedRoute.error);
        assert.equal(requests.getAgentDoorProtection('living', 'walker'), undefined);
        const failure = failedRoute.failure;
        nav.followRoute(failedRoute, 'walker', failedStart, invalidGoal, 3, undefined, undefined, false, 'living');
        assert.equal(failedRoute.failure, failure, 'Released protection must not trigger its own route retry');
        doors.doorCollisionState.living.angle = doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.living);
        nav.followRoute(failedRoute, 'walker', failedStart, { x: 20, z: 100 }, 3, undefined, undefined, false, 'living');
        assert.equal(failedRoute.error, null);
        assert.deepEqual(requests.getAgentDoorProtection('living', 'walker'), storage);
        nav.resetRoute(failedRoute, 'walker');
        console.log('Failed interaction route: stable failure cache, released protection restored on retry');
    });
    it("termine quinze trajets malgré un steering latéral persistant", () => {
        // Even with a lateral avoidance force, the actual route must finish its final
        // step rather than orbit its waypoint forever in unobstructed space.
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        for (let actor = 0; actor < 15; actor++) {
            walk({ x: 0, z: actor }, { x: 50, z: actor }, [], direction => {
                const x = direction.x - direction.z, z = direction.z + direction.x, length = Math.hypot(x, z);
                return { x: x / length, z: z / length };
            });
        }
        console.log('15 open-space routes: persistent lateral steering still reaches each exact waypoint');
    });
    it('détecte la réintroduction du steering responsable de la rotation sans fin', () => {
        setup({}, 83);
        architecture.architectureObstacles.length = 0;
        const sourceLine = 'const steered = step === remaining || graph === route.crowd?.graph ? direction : steer?.(direction, remaining) ?? direction;';
        const broken = load('src/features/scene/sims4/routing/routeService.ts', navigationDependencies, source => {
            assert(source.includes(sourceLine), 'Mutation no longer matches the production source');
            return source.replace(sourceLine, 'const steered = steer?.(direction, remaining) ?? direction;').replace('const step = Math.min(travel, remaining);', 'const step = travel;');
        });
        const route = broken.createRouteState(), target = { x: 50, z: 0 };
        let position = { x: 0, z: 0 };
        // Same finite budget as the working regression; the old bug keeps orbiting.
        for (let frame = 0; frame < 1000; frame++)
            position = broken.followRoute(route, 'walker', position, target, 3, direction => {
                const x = direction.x - direction.z, z = direction.z + direction.x, length = Math.hypot(x, z);
                return { x: x / length, z: z / length };
            });
        assert.throws(() => assert.deepEqual(position, target, 'Destination not reached'), /Destination not reached/);
        broken.resetRoute(route, 'walker');
    });
    it('dégage deux personnages déjà dans la zone souple sans blocage ni orbite', () => {
        setup({}, 83);
        const avoidance = loadAvoidance(), ids = ['walker', 'oncoming'];
        obstacles.setAgentProfile('oncoming', obstacles.getSimProfile('walker'));
        try {
            for (const dist of [10, 15, 20, 23]) {
                const actors = [
                    { id: 'walker', position: { x: -dist / 2, z: 0 }, target: { x: 60, z: 0 } },
                    { id: 'oncoming', position: { x: dist / 2, z: 0 }, target: { x: -60, z: 0 } },
                ];
                actors.forEach(a => { cameraState.positions[a.id] = { ...a.position, y: 0 }; avoidance.setAgentVelocity(a.id, null); avoidance.clearPassingSides(a.id); });
                for (let frame = 0; frame < 150 && actors.some(a => g.distance(a.position, a.target) > 1e-3); frame++) {
                    for (const a of actors) {
                        const rem = g.distance(a.position, a.target);
                        if (rem <= 1e-3) { avoidance.setAgentVelocity(a.id, null); continue; }
                        const dx = (a.target.x - a.position.x) / rem, dz = (a.target.z - a.position.z) / rem;
                        const s = avoidance.computeSteeringVector(a.id, a.position.x, a.position.z, dx, dz, rem);
                        assert(dx * s.steerX + dz * s.steerZ > 0, `Steering reversed toward behind the target (dist=${dist}, frame=${frame})`);
                        const step = Math.min(2, rem);
                        const proposed = step === rem ? a.target : { x: a.position.x + s.steerX * step, z: a.position.z + s.steerZ * step };
                        const next = avoidance.limitSimMovement(a.id, a.position, proposed);
                        avoidance.setAgentVelocity(a.id, { x: next.x - a.position.x, z: next.z - a.position.z });
                        a.position = next;
                        cameraState.positions[a.id] = { ...next, y: 0 };
                    }
                }
                assert(actors.every(a => g.distance(a.position, a.target) <= 1e-3), `Close head-on stalled at dist=${dist}`);
            }
        } finally { for (const id of ids) { delete cameraState.positions[id]; avoidance.setAgentVelocity(id, null); avoidance.clearPassingSides(id); } obstacles.removeAgentProfile('oncoming'); }
    });
    it('n’orbite pas autour d’un personnage immobile proche de la cible et oublie le côté après resetRoute', () => {
        setup({}, 83);
        const avoidance = loadAvoidance(), ids = ['walker', 'stationary'];
        obstacles.setAgentProfile('stationary', obstacles.getSimProfile('walker'));
        const crowded = load('src/features/scene/sims4/routing/routeService.ts', { ...navigationDependencies, './avoidance': avoidance });
        const route = crowded.createRouteState();
        try {
            cameraState.positions.stationary = { x: 50, y: 0, z: 45 };
            avoidance.setAgentVelocity('stationary', null);
            let pos = { x: -40, z: -30 };
            const target = { x: 50, z: 50 };
            cameraState.positions.walker = { ...pos, y: 0 };
            avoidance.setAgentVelocity('walker', null);
            for (let frame = 0; frame < 100 && g.distance(pos, target) > 1e-3; frame++) {
                const rem = g.distance(pos, target);
                const dx = (target.x - pos.x) / rem, dz = (target.z - pos.z) / rem;
                const s = avoidance.computeSteeringVector('walker', pos.x, pos.z, dx, dz, rem);
                assert(dx * s.steerX + dz * s.steerZ > 0.99, `Must not detour around a stationary actor inside target zone (frame=${frame})`);
                const step = Math.min(2, rem);
                const next = step === rem ? target : { x: pos.x + s.steerX * step, z: pos.z + s.steerZ * step };
                avoidance.setAgentVelocity('walker', { x: next.x - pos.x, z: next.z - pos.z });
                pos = next;
                cameraState.positions.walker = { ...pos, y: 0 };
            }
            assert(g.distance(pos, target) <= 1e-3);
            cameraState.positions.walker = { x: 0, y: 0, z: 0 };
            cameraState.positions.stationary = { x: 30, y: 0, z: 2 };
            avoidance.computeSteeringVector('walker', 0, 0, 1, 0, 100);
            assert(avoidance.getActorNavigationDiagnostics().find(d => d.id === 'walker').passingSides.length > 0);
            crowded.resetRoute(route, 'walker');
            assert.deepEqual(avoidance.getActorNavigationDiagnostics().find(d => d.id === 'walker').passingSides, []);
        } finally { for (const id of ids) { delete cameraState.positions[id]; avoidance.setAgentVelocity(id, null); avoidance.clearPassingSides(id); } obstacles.removeAgentProfile('stationary'); }
    });
    it('ne retourne jamais en arrière lors d’un croisement dense dans une pièce étroite', () => {
        setup({}, 83);
        const avoidance = loadAvoidance(), ids = ['a', 'b', 'c', 'd'];
        ids.forEach(id => obstacles.setAgentProfile(id, obstacles.getSimProfile('walker')));
        const actors = [
            { id: 'a', position: { x: -45, z: -20 }, target: { x: 45, z: 25 } },
            { id: 'b', position: { x: 45, z: -25 }, target: { x: -45, z: 20 } },
            { id: 'c', position: { x: -10, z: 50 }, target: { x: 15, z: -45 } },
            { id: 'd', position: { x: 20, z: -40 }, target: { x: -15, z: 50 } },
        ];
        try {
            actors.forEach(a => { cameraState.positions[a.id] = { ...a.position, y: 0 }; avoidance.setAgentVelocity(a.id, null); });
            for (let frame = 0; frame < 200 && actors.some(a => g.distance(a.position, a.target) > 1e-3); frame++) {
                for (const a of actors) {
                    const rem = g.distance(a.position, a.target);
                    if (rem <= 1e-3) { avoidance.setAgentVelocity(a.id, null); continue; }
                    const dx = (a.target.x - a.position.x) / rem, dz = (a.target.z - a.position.z) / rem;
                    const s = avoidance.computeSteeringVector(a.id, a.position.x, a.position.z, dx, dz, rem);
                    assert(dx * s.steerX + dz * s.steerZ > 0, `Agent ${a.id} steered backwards at frame ${frame}`);
                    const step = Math.min(2, rem);
                    const proposed = step === rem ? a.target : { x: a.position.x + s.steerX * step, z: a.position.z + s.steerZ * step };
                    const next = avoidance.limitSimMovement(a.id, a.position, proposed);
                    avoidance.setAgentVelocity(a.id, { x: next.x - a.position.x, z: next.z - a.position.z });
                    a.position = next;
                    cameraState.positions[a.id] = { ...next, y: 0 };
                }
            }
            assert(actors.every(a => g.distance(a.position, a.target) <= 1e-3), `Not all agents reached target: ${JSON.stringify(actors)}`);
        } finally { for (const id of ids) { delete cameraState.positions[id]; avoidance.setAgentVelocity(id, null); avoidance.clearPassingSides(id); if (id !== 'walker') obstacles.removeAgentProfile(id); } }
    });
    it('contourne un battant bloqué fermé par un meuble pour passer par le battant libre', () => {
        setup({ glassLeft: { ...leaf, length: 75, thickness: 5.5, margin: 3, pivot: { x: -75, z: 0 } }, glassRight: { ...leaf, length: 75, thickness: 5.5, margin: 3, pivot: { x: 75, z: 0 }, closedDir: { x: -1, z: 0 } } }, 150);
        // Leave a micrometric gap matching the live Bollsidan bbox rounding (angle > 0, gap << body diameter).
        obstacles.registerObstacle({ id: 'desk-blocking-left', polygon: g.rectangle(-41, 23.8, 68, 36), yMin: 0, yMax: 100 });
        try {
            const leftLimit = doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.glassLeft);
            assert(leftLimit > 0 && leftLimit < 0.01, `Expected near-zero blocked angle, got ${leftLimit}`);
            assert.equal(doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.glassRight), Math.PI / 2);
            doors.doorCollisionState.glassLeft.angle = 0;
            doors.doorCollisionState.glassRight.angle = Math.PI / 2;
            const route = nav.createRouteState();
            const target = { x: -30, z: -60 };
            let position = { x: 0, z: 30 };
            for (let frame = 0; frame < 100 && g.distance(position, target) > 0; frame++) {
                position = nav.followRoute(route, 'walker', position, target, 3);
                assert.equal(route.error, null);
                assert.notEqual(route.waitCode, 'door_opening', `Ne doit pas attendre le battant gauche bloqué : ${route.waitReason}`);
            }
            assert.equal(g.distance(position, target), 0);
            // Every segment next to glassLeft must stay strictly free of its inflated runtime footprint.
            const leftFootprint = [g.inflate(doors.doorPolygon('glassLeft', 0), obstacles.NAVIGATION_RADIUS_CM)];
            const routeFromGarden = nav.createRouteState();
            let pos = { x: -30, z: -60 };
            for (let frame = 0; frame < 100 && g.distance(pos, { x: 0, z: 30 }) > 0; frame++) {
                const prev = pos;
                pos = nav.followRoute(routeFromGarden, 'walker', pos, { x: 0, z: 30 }, 3);
                assert.equal(routeFromGarden.error, null);
                assert.notEqual(routeFromGarden.waitCode, 'door_opening', `Ne doit pas effleurer le battant gauche bloqué : ${routeFromGarden.waitReason}`);
                assert(g.segmentFree(prev, pos, [leftFootprint]), `Segment crossed glassLeft footprint: ${JSON.stringify([prev, pos])}`);
            }
            assert.equal(g.distance(pos, { x: 0, z: 30 }), 0);
        } finally { obstacles.unregisterObstacle('desk-blocking-left'); }
    });
    it('contourne le battant droit ouvert mais limité par un meuble (porte-fenêtre droite)', () => {
        setup({
            glassLeft: { ...leaf, length: 75, thickness: 5.5, margin: 3, pivot: { x: -75, z: 0 } },
            glassRight: { ...leaf, length: 75, thickness: 5.5, margin: 3, pivot: { x: 75, z: 0 }, closedDir: { x: -1, z: 0 } },
        }, 150);
        obstacles.registerObstacle({ id: 'desk-blocking-left', polygon: g.rectangle(-41, 23.8, 68, 36), yMin: 0, yMax: 100 });
        obstacles.registerObstacle({ id: 'furniture-limiting-right', polygon: g.rectangle(65, 84, 24, 16), yMin: 0, yMax: 150 });
        try {
            const rightLimit = doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.glassRight);
            assert(rightLimit > 1.0 && rightLimit < Math.PI / 2, `Expected partial right opening, got ${rightLimit}`);
            doors.doorCollisionState.glassLeft.angle = 0;
            doors.doorCollisionState.glassRight.angle = rightLimit;
            const rightFootprint = [g.inflate(doors.doorPolygon('glassRight', rightLimit), obstacles.NAVIGATION_RADIUS_CM)];
            const leftFootprint = [g.inflate(doors.doorPolygon('glassLeft', 0), obstacles.NAVIGATION_RADIUS_CM)];
            for (const [start, target] of [[{ x: 45, z: 100 }, { x: 45, z: -100 }], [{ x: 45, z: -100 }, { x: 45, z: 100 }]]) {
                const route = nav.createRouteState();
                let pos = start;
                for (let frame = 0; frame < 200 && g.distance(pos, target) > 0; frame++) {
                    const prev = pos;
                    pos = nav.followRoute(route, 'walker', pos, target, 3);
                    assert.equal(route.error, null);
                    assert.notEqual(route.waitCode, 'door_opening', `Ne doit pas attendre le battant déjà ouvert à sa butée (${rightLimit.toFixed(2)} rad) : ${route.waitReason}`);
                    assert(g.segmentFree(prev, pos, [rightFootprint]), `Segment crossed glassRight footprint at limit: ${JSON.stringify([prev, pos])}`);
                    assert(g.segmentFree(prev, pos, [leftFootprint]), `Segment crossed closed glassLeft footprint: ${JSON.stringify([prev, pos])}`);
                }
                assert.equal(g.distance(pos, target), 0);
                nav.resetRoute(route, 'walker');
            }
        } finally {
            obstacles.unregisterObstacle('desk-blocking-left');
            obstacles.unregisterObstacle('furniture-limiting-right');
        }
    });
    it('contourne une porte d’entrée ou de séjour déjà ouverte à sa butée meuble et attend normalement tant qu’elle s’ouvre', () => {
        const entryConfig = {
            pivot: { x: 50, z: 0 },
            length: 90,
            thickness: 4,
            closedDir: { x: -1, z: 0 },
            openNormal: { x: 0, z: 1 },
            maxAngle: 2 * Math.PI / 3,
            yMin: 0,
            yMax: 204,
            margin: 1.5,
        };
        setup({ entry: entryConfig }, 90);
        // Obstacle mimicking the corridor scooter stopping entry near 90° instead of 120°.
        obstacles.registerObstacle({ id: 'scooter-stop', polygon: g.rectangle(68, 45, 16, 60), yMin: 0, yMax: 130 });
        try {
            const limit = doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.entry);
            assert(limit > 1.2 && limit < entryConfig.maxAngle, `Expected partial entry opening, got ${limit}`);
            const openFootprint = [g.inflate(doors.doorPolygon('entry', limit), obstacles.NAVIGATION_RADIUS_CM)];

            // Closed -> approaching -> opening -> open at limit must not deadlock when walking across the doorway.
            doors.doorCollisionState.entry.angle = 0;
            const route = nav.createRouteState();
            const start = { x: 10, z: -120 }, target = { x: 20, z: 140 };
            let pos = start;
            pos = nav.followRoute(route, 'walker', pos, target, 3);
            assert.equal(route.error, null);
            assert.equal(requests.doorRequested('entry'), false, 'Ne doit pas ouvrir la porte fermée de loin');
            for (let frame = 0; frame < 60 && !requests.doorRequested('entry'); frame++) {
                pos = nav.followRoute(route, 'walker', pos, target, 3);
                assert.equal(route.error, null);
            }
            assert.ok(requests.doorRequested('entry'), 'Doit demander l’ouverture de la porte fermée à proximité');
            doors.doorCollisionState.entry.angle = limit;
            for (let frame = 0; frame < 200 && g.distance(pos, target) > 0; frame++) {
                const prev = pos;
                pos = nav.followRoute(route, 'walker', pos, target, 3);
                assert.equal(route.error, null);
                assert.notEqual(route.waitCode, 'door_opening', `Ne doit pas attendre entry déjà ouvert à ${limit.toFixed(2)} rad : ${route.waitReason}`);
                assert(g.segmentFree(prev, pos, [openFootprint]), `Segment crossed open entry leaf: ${JSON.stringify([prev, pos])}`);
            }
            assert.equal(g.distance(pos, target), 0);
            nav.resetRoute(route, 'walker');

            // Entering from outside while entry is already at its furniture limit must also succeed immediately.
            const reverseRoute = nav.createRouteState();
            let rev = target;
            for (let frame = 0; frame < 200 && g.distance(rev, start) > 0; frame++) {
                const prev = rev;
                rev = nav.followRoute(reverseRoute, 'walker', rev, start, 3);
                assert.equal(reverseRoute.error, null);
                assert.notEqual(reverseRoute.waitCode, 'door_opening', `Ne doit pas bloquer en entrant quand entry est à sa butée : ${reverseRoute.waitReason}`);
                assert(g.segmentFree(prev, rev, [openFootprint]), `Reverse segment crossed open entry leaf: ${JSON.stringify([prev, rev])}`);
            }
            assert.equal(g.distance(rev, start), 0);
            nav.resetRoute(reverseRoute, 'walker');
        } finally {
            obstacles.unregisterObstacle('scooter-stop');
        }
    });
    it('conserve le motif d’attente porte lorsqu’un autre PNJ est sur le segment', () => {
        setup({ living: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 83);
        const blockerNav = load('src/features/scene/sims4/routing/routeService.ts', {
            ...navigationDependencies,
            './avoidance': {
                ...navigationDependencies['./avoidance'],
                limitSimMovement: (_id, start) => start,
                getSimObstacles: () => [g.rectangle(20, 40, 20, 20)],
            },
        });
        doors.doorCollisionState.living.angle = 0;
        const route = blockerNav.createRouteState();
        const start = { x: 20, z: -20 }, target = { x: 20, z: 100 };
        const position = blockerNav.followRoute(route, 'walker', start, target, 10);
        assert.equal(route.waitCode, 'door_opening');
        assert.match(route.waitReason, /Battant living/);
        assert.equal(position.z, start.z);
        blockerNav.resetRoute(route, 'walker');
    });
    it('n’enferme pas un Sim au large rayon d’épaule devant la porte SDB déjà ouverte à 90°', () => {
        setup({ bath: { ...leaf, pivot: { x: -41.5, z: 0 } } }, 120);
        obstacles.setAgentProfile('walker', { radius: 20.56, height: 170 });
        doors.doorCollisionState.bath.angle = leaf.maxAngle;
        const route = nav.createRouteState();
        // Trajet à 16,5 cm de la face du battant ouvert à 90° (comme lucia-sim / delphina-sim vers la douche) :
        // libre pour NAVIGATION_RADIUS_CM (6 cm), mais bloqué à tort si le battant utilisait profile.radius (20,56 cm).
        const start = { x: -23, z: -80 }, target = { x: -23, z: 120 };
        let pos = start;
        for (let frame = 0; frame < 100 && g.distance(pos, target) > 0; frame++) {
            pos = nav.followRoute(route, 'walker', pos, target, 3);
            assert.equal(route.error, null);
            assert.notEqual(route.waitCode, 'door_opening', `Ne doit pas bloquer devant bath déjà ouvert à 90° : ${route.waitReason}`);
        }
        assert.equal(g.distance(pos, target), 0);
        nav.resetRoute(route, 'walker');
    });
    it('ne repousse pas un Sim côté opposé à l’ouverture de bath et évite le halo statique d’entry', () => {
        const entryConfig = {
            pivot: { x: 114, z: -52 },
            length: 90,
            thickness: 4,
            closedDir: { x: -0.8660254, z: 0.5 },
            openNormal: { x: -0.5, z: -0.8660254 },
            maxAngle: 2 * Math.PI / 3,
            yMin: 0,
            yMax: 204,
            margin: 1.5,
        };
        const bathConfig = {
            pivot: { x: 0, z: 0 },
            length: 83,
            thickness: 4,
            closedDir: { x: 0, z: -1 },
            openNormal: { x: -1, z: 0 },
            maxAngle: Math.PI / 2,
            yMin: 0,
            yMax: 204,
            margin: 1.5,
        };
        setup({ bath: bathConfig, entry: entryConfig }, 120);
        const profile = { radius: 22.34416, height: 170 };
        obstacles.setAgentProfile('walker', profile);
        // Obstacle mimicking the scooter stopping entry near 1.56 rad.
        obstacles.registerObstacle({ id: 'entry-stop', polygon: g.rectangle(68, -142, 16, 20), yMin: 0, yMax: 130 });
        try {
            const limit = doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.entry);
            assert(limit > 1.2 && limit < entryConfig.maxAngle, `Expected partial entry opening, got ${limit}`);
            doors.doorCollisionState.bath.angle = 0.13;
            doors.doorCollisionState.entry.angle = limit;

            // 1. Waiting on bath's non-opening side (+X while bath opens to -X) must NOT trigger an escape retreat.
            const waitPos = { x: 26.6, z: -35.1 };
            const waitRoute = nav.createRouteState();
            waitRoute.waitCode = 'door_opening';
            waitRoute.waitReason = "Battant bath sur le trajet, attente d'ouverture";
            assert.equal(nav.recoverDoorContact(waitRoute, 'walker', waitPos, 3), undefined);
            nav.resetRoute(waitRoute, 'walker');

            // 2. When forced to escape on the swing side near a partial door, the landing point must stay reachable in the static nav graph.
            const graph = nav.getNavigationGraph(profile);
            const swingPos = { x: -10, z: -35.1 };
            const escapeRoute = nav.createRouteState();
            escapeRoute.waitCode = 'door_opening';
            escapeRoute.waitReason = "Battant bath sur le trajet, attente d'ouverture";
            let pos = swingPos;
            for (let frame = 0; frame < 100; frame++) {
                const next = nav.recoverDoorContact(escapeRoute, 'walker', pos, 3);
                if (!next) break;
                pos = next;
            }
            assert(!g.insideObstacle(pos, graph.obstacles), `Escape landed inside static nav obstacle at ${JSON.stringify(pos)}`);
            nav.resetRoute(escapeRoute, 'walker');
        } finally {
            obstacles.unregisterObstacle('entry-stop');
        }
    });
});
