const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');

const types = load('src/features/scene/paper-plane/types.ts', {});
const wallData = require('../../src/features/scene/wallData.ts');
const roofData = require('../../src/features/scene/building/roofData.ts');
const skyBounds = require('../../src/features/scene/skyBounds.ts');
const landingStrips = load('src/features/scene/LandingStrips.tsx', {
  './wallData': wallData,
  'react/jsx-runtime': {},
});

const glider = load('src/features/scene/paper-plane/gliderPhysics.ts', {
  three: THREE,
  './types': types,
});

const airCurrents = load('src/features/scene/paper-plane/airCurrents.ts', {
  '../wallData': wallData,
  './types': types,
});

const mockDoorCollisionState = {
  living: { angle: 0 },
  bath: { angle: 0 },
  entry: { angle: 0 },
  glassRight: { angle: 0 },
  glassLeft: { angle: 0 },
  shower: { angle: 0 },
  eglantineShower: { angle: 0 },
};
const mockGlassShutterState = { clearHeight: 210 };
const mockDoorConfigs = {
  living: {
    pivot: { x: (wallData.pX('door-living-w') + wallData.pX('door-living-e')) / 2 + 83 / 2, z: wallData.pZ('door-living-w') },
    length: 83, thickness: 4,
    closedDir: { x: -1, z: 0 }, openNormal: { x: 0, z: -1 },
    maxAngle: Math.PI / 2, yMin: 0, yMax: 204, margin: 1.5,
  },
  bath: {
    pivot: { x: wallData.pX('door-bath-n'), z: (wallData.pZ('door-bath-n') + wallData.pZ('door-bath-s')) / 2 + 83 / 2 },
    length: 83, thickness: 4,
    closedDir: { x: 0, z: -1 }, openNormal: { x: -1, z: 0 },
    maxAngle: Math.PI / 2, yMin: 0, yMax: 204, margin: 1.5,
  },
  entry: (() => {
    const center = wallData.DiagWall.p(wallData.DiagWall.door.start + wallData.DiagWall.door.width / 2, 5);
    const rotation = wallData.DiagWall.rotY - Math.PI / 2;
    return {
      pivot: {
        x: center.x - wallData.DiagWall.door.width / 2 * Math.cos(rotation),
        z: center.z + wallData.DiagWall.door.width / 2 * Math.sin(rotation),
      },
      length: 90, thickness: 4,
      closedDir: { x: Math.cos(rotation), z: -Math.sin(rotation) },
      openNormal: { x: Math.sin(rotation), z: Math.cos(rotation) },
      maxAngle: 2 * Math.PI / 3, yMin: 0, yMax: 204, margin: 1.5,
    };
  })(),
  glassRight: {
    pivot: { x: 252.5, z: 0 }, length: 75, thickness: 5.5,
    closedDir: { x: -1, z: 0 }, openNormal: { x: 0, z: 1 },
    maxAngle: Math.PI / 2, yMin: 20, yMax: 210, margin: 3.0,
  },
  glassLeft: {
    pivot: { x: 102.5, z: 0 }, length: 75, thickness: 5.5,
    closedDir: { x: 1, z: 0 }, openNormal: { x: 0, z: 1 },
    maxAngle: Math.PI, yMin: 20, yMax: 210, margin: 3.0,
  },
  shower: {
    pivot: { x: wallData.BATH_WEST_WALL + 17.1, z: wallData.SHOWER_SOUTH_WALL - 71 },
    length: 47.0, thickness: 2.6,
    closedDir: { x: 1, z: 0 }, openNormal: { x: 0, z: -1 },
    maxAngle: Math.PI * 0.47, yMin: 20, yMax: 220, margin: 1.5,
  },
  eglantineShower: {
    pivot: { x: wallData.BATH_WEST_WALL + 17.1 - 346, z: wallData.SHOWER_SOUTH_WALL - 71 + 199.76 },
    length: 47.0, thickness: 2.6,
    closedDir: { x: 1, z: 0 }, openNormal: { x: 0, z: -1 },
    maxAngle: Math.PI * 0.47, yMin: 20, yMax: 220, margin: 1.5,
  },
};
function mockDoorPolygon(key, angle) {
  const d = mockDoorConfigs[key];
  const c = Math.cos(Math.abs(angle));
  const s = Math.sin(Math.abs(angle));
  const dx = c * d.closedDir.x + s * d.openNormal.x;
  const dz = c * d.closedDir.z + s * d.openNormal.z;
  const cx = d.pivot.x + dx * d.length / 2;
  const cz = d.pivot.z + dz * d.length / 2;
  const px = -dz * d.thickness / 2;
  const pz = dx * d.thickness / 2;
  const hx = dx * d.length / 2;
  const hz = dz * d.length / 2;
  return [
    { x: cx - hx - px, z: cz - hz - pz },
    { x: cx + hx - px, z: cz + hz - pz },
    { x: cx + hx + px, z: cz + hz + pz },
    { x: cx - hx + px, z: cz - hz + pz },
  ];
}

const collisions = load('src/features/scene/paper-plane/studioCollisions.ts', {
  '../environmentData': require('../../src/features/scene/environmentData.ts'),
  '../wallData': wallData,
  '../building/roofData': roofData,
  '../doorObstacles': {
    DOOR_CONFIGS: mockDoorConfigs,
    doorCollisionState: mockDoorCollisionState,
    doorPolygon: mockDoorPolygon,
    glassShutterState: mockGlassShutterState,
  },
  '../sims4/routing/obstacles': { furnitureObstacles: new Map() },
  '../skyBounds': skyBounds,
  './gliderPhysics': glider,
  './types': types,
});

const courses = load('src/features/scene/paper-plane/courses.ts', { './types': types });
const engine = load('src/features/scene/paper-plane/gameEngine.ts', {
  '../LandingStrips': landingStrips,
  './types': types,
});

function baseSnapshot(overrides = {}) {
  return {
    doors: { living: 0, bath: 0, entry: 0, glassRight: 0, glassLeft: 0, shower: 0 },
    glassShutterClearHeight: 210,
    furniture: [],
    ...overrides,
  };
}

describe('PaperPlane gliderPhysics', () => {
  it('piquer accélère et cabrer ralentit jusqu’au décrochage doux', () => {
    const dive = glider.createGliderState([150, 200, 150], 0, -0.5, 160);
    const climb = glider.createGliderState([150, 150, 150], 0, 0.75, 120);
    for (let i = 0; i < 20; i++) {
      glider.stepGlider(dive, { pitch: 0, roll: 0 }, 0.04);
      glider.stepGlider(climb, { pitch: 0, roll: 0 }, 0.04);
    }
    assert.ok(dive.speed > 175, `piqué devrait accélérer (${dive.speed})`);
    assert.ok(climb.speed < dive.speed, 'cabré devrait être plus lent que piqué');

    const stall = glider.createGliderState([150, 180, 150], 0, 0.1, 60);
    glider.stepGlider(stall, { pitch: 0, roll: 0 }, 0.04);
    assert.equal(stall.stalling, true);
  });

  it('un courant ascendant augmente la hauteur par rapport à un air calme', () => {
    const calm = glider.createGliderState([150, 140, 150], 0, 0, 185);
    const lifted = glider.createGliderState([150, 140, 150], 0, 0, 185);
    for (let i = 0; i < 15; i++) {
      glider.stepGlider(calm, { pitch: 0, roll: 0 }, 0.04, null);
      glider.stepGlider(lifted, { pitch: 0, roll: 0 }, 0.04, { x: 0, y: 80, z: 0 });
    }
    assert.ok(lifted.pos.y > calm.pos.y + 30);
  });

  it('simulateLaunchPreview génère une trajectoire bornée et déterministe', () => {
    const a = glider.simulateLaunchPreview([178, 155, 305], 0, -0.02, 0.7);
    const b = glider.simulateLaunchPreview([178, 155, 305], 0, -0.02, 0.7);
    assert.ok(a.length >= 2 && a.length <= 27);
    assert.deepEqual(a, b);
  });
});

describe('PaperPlane airCurrents', () => {
  it('active Air Performer et Cecotec uniquement lorsqu’ils sont allumés', () => {
    const off = airCurrents.getActiveAirCurrents({
      airPerformerPos: { x: 257, z: 76, ry: 0 },
      airPerformerPower: false,
      airPerformerSpeed: 8,
      cecotecPower: false,
      cecotecSwitch: true,
      cecotecMode: 'max',
      glassOpen: false,
      glassShutterClearHeight: 210,
      outdoorThermals: [],
    });
    assert.equal(off.some(c => c.kind === 'fan'), false);
    assert.equal(off.some(c => c.kind === 'heater'), false);

    const on = airCurrents.getActiveAirCurrents({
      airPerformerPos: { x: 257, z: 76, ry: 0 },
      airPerformerPower: true,
      airPerformerSpeed: 8,
      cecotecPower: true,
      cecotecSwitch: true,
      cecotecMode: 'max',
      glassOpen: true,
      glassShutterClearHeight: 210,
      outdoorThermals: [],
    });
    assert.equal(on.some(c => c.kind === 'fan'), true);
    assert.equal(on.some(c => c.kind === 'heater'), true);
    assert.equal(on.filter(c => c.kind === 'window').length, 2);
  });
});

describe('PaperPlane studioCollisions', () => {
  it('détecte le mur Est et le plafond intérieur mais pas de plafond dans le jardin', () => {
    const snap = baseSnapshot();
    const wallHit = collisions.checkStudioCollision(
      { x: 280, y: 150, z: 200 },
      { x: 340, y: 150, z: 200 },
      snap,
    );
    assert.equal(wallHit?.kind, 'wall');

    const ceilingHit = collisions.checkStudioCollision(
      { x: 150, y: 215, z: 200 },
      { x: 150, y: 260, z: 200 },
      snap,
    );
    assert.equal(ceilingHit?.kind, 'ceiling');

    const gardenClear = collisions.checkStudioCollision(
      { x: 150, y: 215, z: -220 },
      { x: 150, y: 280, z: -220 },
      snap,
    );
    assert.equal(gardenClear, null);
  });

  it('respecte l’état réel de la porte séjour et du volet baie vitrée', () => {
    const doorX = (wallData.pX('door-living-w') + wallData.pX('door-living-e')) / 2;
    const doorZ = wallData.pZ('door-living-w');

    const closedHit = collisions.checkStudioCollision(
      { x: doorX, y: 130, z: doorZ - 45 },
      { x: doorX, y: 130, z: doorZ + 45 },
      baseSnapshot({ doors: { living: 0, bath: 0, entry: 0, glassRight: 0, glassLeft: 0, shower: 0 } }),
    );
    assert.equal(closedHit?.kind, 'door');

    const openHit = collisions.checkStudioCollision(
      { x: doorX, y: 130, z: doorZ - 45 },
      { x: doorX, y: 130, z: doorZ + 45 },
      baseSnapshot({ doors: { living: Math.PI / 2, bath: 0, entry: 0, glassRight: 0, glassLeft: 0, shower: 0 } }),
    );
    assert.equal(openHit, null);

    const shutterClosed = collisions.checkStudioCollision(
      { x: 178, y: 140, z: 40 },
      { x: 178, y: 140, z: -40 },
      baseSnapshot({
        doors: { living: 0, bath: 0, entry: 0, glassRight: Math.PI / 2, glassLeft: Math.PI / 2, shower: 0 },
        glassShutterClearHeight: 80,
      }),
    );
    assert.equal(shutterClosed?.kind, 'shutter');

    const glassOpen = collisions.checkStudioCollision(
      { x: 178, y: 140, z: 40 },
      { x: 178, y: 140, z: -40 },
      baseSnapshot({
        doors: { living: 0, bath: 0, entry: 0, glassRight: Math.PI / 2, glassLeft: Math.PI / 2, shower: 0 },
        glassShutterClearHeight: 210,
      }),
    );
    assert.equal(glassOpen, null);
  });

  it('détecte un meuble issuing de furnitureObstacles', () => {
    const snap = baseSnapshot({
      furniture: [{
        kind: 'furniture',
        label: 'table-test',
        yMin: 0,
        yMax: 110,
        polygon: [{ x: 120, z: 180 }, { x: 180, z: 180 }, { x: 180, z: 220 }, { x: 120, z: 220 }],
      }],
    });
    const hitLow = collisions.checkStudioCollision({ x: 150, y: 80, z: 140 }, { x: 150, y: 80, z: 240 }, snap);
    assert.equal(hitLow?.kind, 'furniture');
    assert.equal(hitLow?.label, 'table-test');

    const missHigh = collisions.checkStudioCollision({ x: 150, y: 160, z: 140 }, { x: 150, y: 160, z: 240 }, snap);
    assert.equal(missHigh, null);
  });

  it('chaque circuit démarre dans un espace libre (zéro collision au spawn)', () => {
    const openSnap = baseSnapshot({
      doors: { living: Math.PI / 2, bath: 0, entry: 0, glassRight: Math.PI / 2, glassLeft: Math.PI / 2, shower: 0 },
    });
    for (const c of courses.PAPER_PLANE_COURSES) {
      const p = { x: c.spawnPos[0], y: c.spawnPos[1], z: c.spawnPos[2] };
      assert.equal(collisions.checkStudioCollision(p, p, openSnap), null, `Spawn collision sur ${c.id}`);
    }
  });
});

describe('PaperPlane gameEngine', () => {
  it('détecte le passage d’anneau même sur un grand segment (anti-tunnel)', () => {
    const ring = { id: 'r1', pos: [178, 148, 165], normal: [0, 0, -1], radius: 48 };
    assert.equal(engine.segmentPassesThroughRing({ x: 178, y: 148, z: 300 }, { x: 178, y: 148, z: 0 }, ring), true);
    assert.equal(engine.segmentPassesThroughRing({ x: 260, y: 148, z: 300 }, { x: 260, y: 148, z: 0 }, ring), false);
    assert.equal(engine.segmentPassesThroughRing({ x: 178, y: 148, z: 300 }, { x: 178, y: 148, z: 200 }, ring), false);
  });

  it('détecte les cibles bonus par segment-sphère', () => {
    const target = { id: 't1', pos: [150, 150, 150], radius: 22, points: 150 };
    assert.equal(engine.segmentHitsTarget({ x: 150, y: 150, z: 240 }, { x: 150, y: 150, z: 60 }, target, 9), true);
    assert.equal(engine.segmentHitsTarget({ x: 220, y: 150, z: 240 }, { x: 220, y: 150, z: 60 }, target, 9), false);
  });

  it('évalue l’atterrissage de précision sur LANDING_STRIPS', () => {
    const strip = landingStrips.LANDING_STRIPS[1]; // piste N-S
    const perfect = engine.evaluateLanding({ x: strip.cx, y: 5, z: strip.cz }, 0, -30);
    assert.equal(perfect?.grade, 'perfect');
    assert.equal(perfect?.score, 500);

    const hard = engine.evaluateLanding({ x: strip.cx, y: 5, z: strip.cz }, 0, -180);
    assert.equal(hard, null);

    const misaligned = engine.evaluateLanding({ x: strip.cx, y: 5, z: strip.cz }, Math.PI / 2, -25);
    assert.equal(misaligned, null);
  });
});
