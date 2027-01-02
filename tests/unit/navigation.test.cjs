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

    for (const z of [-120]) it(`en contrôle manuel, ouvre en arrivant de z=${z} et libère la porte après le passage`, () => {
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
});
