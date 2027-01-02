const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const g = load('src/features/scene/sims4/routing/geometry.ts', {
  'polygon-clipping': require('polygon-clipping'),
});
const obstacles = load('src/features/scene/sims4/routing/obstacles.ts', { './geometry': g });
const arch = load('src/features/scene/sims4/routing/architecture.ts', {
  './geometry': g,
  '../../runningTrackShape': require('../../src/features/scene/runningTrackShape.ts'),
  '../../wallData': require('../../src/features/scene/wallData.ts'),
  '../../environmentData': require('../../src/features/scene/environmentData.ts'),
});
const meshMod = load('src/features/scene/sims4/routing/mesh.ts', {
  'polygon-clipping': require('polygon-clipping'),
  three: require('three'),
  './geometry': g,
});
const queries = load('src/features/scene/sims4/routing/queries.ts', { './geometry': g, './mesh': meshMod });
const { BATHTUB } = require('../../src/features/scene/bathtubData.ts');
const cameraState = { positions: {} };
const requests = load('src/features/scene/sims4/routing/doorRequests.ts', {});
const doors = load('src/features/scene/doorObstacles.ts', {
  './cameraState': { cameraState },
  './environmentData': require('../../src/features/scene/environmentData.ts'),
  './sims4/routing/obstacles': obstacles,
  './sims4/routing/geometry': g,
  './sims4/routing/doorRequests': requests,
  './wallData': require('../../src/features/scene/wallData.ts'),
});
const avoidance = load('src/features/scene/sims4/routing/avoidance.ts', {
  '@/devLog': { devLog() {}, NAV_TRACE_ENABLED: false },
  '../../cameraState': { cameraState },
  '../../store/useSceneStore': { useSceneStore: { getState: () => ({ layers: { npcCollisions: true } }) } },
  './obstacles': obstacles,
  './geometry': g,
});
const wallData = require('../../src/features/scene/wallData.ts');
const portals = load('src/features/scene/sims4/routing/portals.ts', {
  '../../doorObstacles': doors,
  './doorRequests': requests,
  './geometry': g,
  './obstacles': obstacles,
  './passing': load('src/features/scene/sims4/routing/passing.ts', { './geometry': g }),
  '../../wallData': wallData,
});
const roomObstacles = load('src/features/scene/sims4/routing/roomObstacles.ts', {
  '../../positionState': { positionState: {} },
  './architecture': arch,
  './obstacles': obstacles,
  './geometry': g,
  '../reservations/reservationHandler': {
    LIMITED_ROOMS: ['living', 'bathroom', 'corridor'],
    ROOM_FOOTPRINTS: Object.fromEntries(['living', 'bathroom', 'corridor'].map(r => [r, g.rectangle(0, 0, 100, 100)])),
  },
});

describe('Refonte gestion des obstacles Sims 4 way', () => {
  it('connecte jardin, séjour, couloir, salle de bains et douche avec les vrais rayons profilés', () => {
    for (const [label, radius] of [['marissa', 22.42], ['rosanna', 20.14], ['shiba', 12]]) {
      const profile = { radius, height: 170 };
      const solids = arch.architectureObstacles.map(o => ({ polygon: o.polygon, radius: obstacles.wallClearance(profile) }));
      const tubPoly = g.stadiumFootprint(BATHTUB.width, BATHTUB.length, BATHTUB.cornerRadius).map(p => {
        const c = Math.cos(BATHTUB.rotation[1]), s = Math.sin(BATHTUB.rotation[1]);
        return { x: BATHTUB.position[0] + c * p.x + s * p.z, z: BATHTUB.position[2] - s * p.x + c * p.z };
      });
      solids.push({ polygon: tubPoly, radius: obstacles.furnitureClearance(profile) });
      solids.push({ polygon: g.circleFootprint(16, 10).map(p => ({ x: 155 + p.x, z: -355 + p.z })), radius: obstacles.furnitureClearance(profile) });
      for (const rings of arch.walkableSurfaces) for (const ring of rings) for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        solids.push({ polygon: g.rectangle((a.x + b.x) / 2, (a.z + b.z) / 2, g.distance(a, b), 0, Math.atan2(a.z - b.z, b.x - a.x)), radius: obstacles.NAVIGATION_RADIUS_CM });
      }
      const mesh = queries.buildNavigationGraph({ solids, surfaces: arch.walkableSurfaces });
      const garden = { x: 200, z: -200 };
      const living = { x: 150, z: 200 };
      const corridor = { x: 230, z: 450 };
      const bath = { x: 50, z: 500 };
      const shower = { x: 15, z: 650 };
      assert.equal(mesh.canReach(garden, living), true, `${label}: garden -> living`);
      assert.equal(mesh.canReach(living, corridor), true, `${label}: living -> corridor`);
      assert.equal(mesh.canReach(corridor, bath), true, `${label}: corridor -> bath`);
      assert.equal(mesh.canReach(bath, shower), true, `${label}: bath -> shower`);
    }
  });

  it('dérive actorRadius et furnitureClearance du vrai profil sans constante 3 cm', () => {
    const human = { radius: 22.4, height: 173 };
    const dog = { radius: 12, height: 40 };
    assert.ok(avoidance.actorRadius(human) > 12, 'Le rayon corps humain doit refléter les hanches/torse (~13.4 cm)');
    assert.ok(avoidance.actorRadius(human) > avoidance.actorRadius(dog));
    assert.ok(obstacles.furnitureClearance(human) > obstacles.NAVIGATION_RADIUS_CM);
    assert.equal(obstacles.furnitureClearance(dog), obstacles.NAVIGATION_RADIUS_CM);
  });

  it('traite les portes ouvertes comme des portails passables sans gel door_opening', () => {
    const profile = { radius: 20.5, height: 173 };
    doors.glassShutterState.clearHeight = 210;
    doors.doorCollisionState.living.angle = 0; // même visuellement fermée, elle s'anime en traversant
    const d = doors.DOOR_CONFIGS.living;
    const crossX = d.pivot.x + d.closedDir.x * d.length / 2;
    const start = { x: crossX, z: d.pivot.z + 30 };
    const next = { x: crossX, z: d.pivot.z - 30 };
    const route = { path: [next], index: 0, doors: new Set(), waitCode: undefined, waitReason: undefined };
    const out = portals.passDoors(route, 'walker', profile, start, next);
    assert.deepEqual(out, next, 'Un portail déverrouillé ne doit jamais figer le Sim');
    assert.equal(route.waitCode, undefined);
    assert.ok(requests.doorRequested('living'), 'Le portail doit demander son animation d’ouverture');
    requests.releaseSimDoors('walker');

    // Volet roulant baissé : portail baie vitrée réellement bloqué.
    doors.glassShutterState.clearHeight = 100;
    try {
      const gDoor = doors.DOOR_CONFIGS.glassRight;
      const gx = gDoor.pivot.x + gDoor.closedDir.x * gDoor.length / 2;
      const gStart = { x: gx, z: 30 };
      const gNext = { x: gx, z: -30 };
      const gRoute = { path: [gNext], index: 0, doors: new Set(), waitCode: undefined, waitReason: undefined };
      const blocked = portals.passDoors(gRoute, 'walker', profile, gStart, gNext);
      assert.deepEqual(blocked, gStart, 'Un volet baissé doit bloquer la traversée');
      assert.equal(gRoute.waitCode, 'geometry_blocked');
    } finally {
      doors.glassShutterState.clearHeight = 210;
    }
  });

  it('exclut les empreintes soft/passable des barrières solides', () => {
    const profile = { radius: 20, height: 170 };
    obstacles.registerObstacle({ id: 'test-soft', kind: 'soft', polygon: g.rectangle(100, 100, 30, 30), yMin: 0, yMax: 20 });
    obstacles.registerObstacle({ id: 'test-solid', kind: 'solid', polygon: g.rectangle(200, 200, 30, 30), yMin: 0, yMax: 20 });
    try {
      const live = roomObstacles.getCachedLiveFurniture(profile);
      assert.equal(live.some(rings => g.pointInRing({ x: 100, z: 100 }, rings[0])), false, 'soft ne bloque pas le NavMesh');
      assert.equal(live.some(rings => g.pointInRing({ x: 200, z: 200 }, rings[0])), true, 'solid bloque le NavMesh');
    } finally {
      obstacles.unregisterObstacle('test-soft');
      obstacles.unregisterObstacle('test-solid');
    }
  });

  it('génère des empreintes stadium et circulaires fidèles pour la baignoire et le bol', () => {
    const tub = g.stadiumFootprint(BATHTUB.width, BATHTUB.length, BATHTUB.cornerRadius);
    assert.ok(tub.length >= 12);
    // Un coin du rectangle englobant est strictement hors de la baignoire arrondie.
    assert.equal(g.pointInRing({ x: BATHTUB.width / 2 - 1, z: BATHTUB.length / 2 - 1 }, tub), false);
    assert.equal(g.pointInRing({ x: 0, z: 0 }, tub), true);
    const bowl = g.circleFootprint(15, 8);
    assert.equal(bowl.length, 8);
    assert.equal(g.pointInRing({ x: 0, z: 0 }, bowl), true);
  });
});
