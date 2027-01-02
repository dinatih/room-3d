const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

const wallData = load('src/features/scene/wallData.ts', { three: {} });
const environmentData = load('src/features/scene/environmentData.ts', { './wallData': wallData });
const geometry = load('src/features/scene/sims4/routing/geometry.ts', { 'polygon-clipping': require('polygon-clipping') });
const { NEIGHBOR_OFFSETS } = environmentData;
const { CORRIDOR_WEST_WALL, CORRIDOR_EAST_WALL, KITCHEN_SOUTH_WALL, pNorth, DiagWall } = wallData;
const { DOOR_CONFIGS } = load('src/features/scene/doorObstacles.ts', {
  './environmentData': environmentData,
  './wallData': wallData,
  './cameraState': { cameraState: { positions: {} } },
  './store/useSceneStore': { useSceneStore: { getState: () => ({ layers: { npcCollisions: true } }) } },
  './sims4/routing/geometry': geometry,
  './sims4/routing/obstacles': { getSimProfile: () => ({ radius: 6, height: 170 }), hasSimProfile: () => false },
  './sims4/routing/doorRequests': { getDoorProtections: () => [] },
});

let neighborsEnabled = false;
const { createSimsBathroomQueue } = load('src/features/scene/sims4/reservations/bathroomQueue.ts', {
  '../routing/avoidance': { isSimDestinationFree: () => true },
  '../routing/geometry': geometry,
  '../routing/groundElevation': { getWalkableGroundY: () => 0 },
  '../routing/obstacles': { getSimProfile: () => ({ radius: 6, height: 170 }) },
  '../../environmentData': environmentData,
  '../../store/useSceneStore': { useSceneStore: { getState: () => ({ layers: { neighbors: neighborsEnabled } }) } },
  '../../wallData': wallData,
});

const diagonalZ = x => DiagWall.A.z + (x - DiagWall.A.x) * DiagWall.slope;

function assertSpotIsWestAndClearOfDoors(spot, rotY, offsetX = 0, offsetZ = 0) {
  const local = { x: spot.x - offsetX, z: spot.z - offsetZ };
  const corridorMidX = (CORRIDOR_WEST_WALL + CORRIDOR_EAST_WALL) / 2;

  assert.ok(local.x >= CORRIDOR_WEST_WALL && local.x <= CORRIDOR_EAST_WALL && local.z <= diagonalZ(local.x), 'Le point d’attente doit être dans le couloir');
  assert.ok(local.x > CORRIDOR_WEST_WALL && local.x < corridorMidX, `Le point d’attente (${local.x}) doit être côté ouest du couloir`);
  assert.equal(rotY, Math.PI / 2, 'Le Sim doit faire face au couloir (+X)');
  assert.ok(local.z > KITCHEN_SOUTH_WALL, `Le point d’attente (${local.z}) doit être au sud du placard couloir (${KITCHEN_SOUTH_WALL})`);
  assert.ok(local.z < pNorth('door-bath-n'), `Le point d’attente (${local.z}) doit être au nord de la porte SDB (${pNorth('door-bath-n')})`);

  const entry = DOOR_CONFIGS.entry;
  const maxEntryRadius = Math.hypot(entry.length + entry.margin, entry.thickness / 2 + entry.margin);
  const distToEntryPivot = Math.hypot(local.x - entry.pivot.x, local.z - entry.pivot.z);
  assert.ok(
    distToEntryPivot > maxEntryRadius,
    `Le point d’attente doit être hors du débattement de la porte d’entrée (${distToEntryPivot.toFixed(1)} <= ${maxEntryRadius.toFixed(1)})`,
  );
}

it('limite chaque file de couloir à 1 personne', () => {
  neighborsEnabled = false;
  const queue = createSimsBathroomQueue();
  const first = queue.enqueue('simsa');
  assert.ok(first);
  assert.equal(first.bathroom, 'main');
  assert.equal(first.index, 0);
  assert.equal(first.size, 1);
  assert.equal(queue.enqueue('sims-native'), undefined);
  assert.deepEqual(queue.enqueue('simsa'), first);

  queue.leave('simsa');
  const next = queue.enqueue('sims-native');
  assert.ok(next);
  assert.equal(next.bathroom, 'main');
  assert.equal(next.index, 0);
  assert.equal(next.size, 1);

  neighborsEnabled = true;
  const second = queue.enqueue('lara-sim');
  assert.ok(second);
  assert.equal(second.bathroom, 'eglantine');
  assert.equal(second.index, 0);
  assert.equal(second.size, 1);
  assert.equal(queue.enqueue('sims-mannequin'), undefined);
});

it('place l’attente côté ouest du couloir hors de l’angle des portes (principal et Églantine)', () => {
  neighborsEnabled = true;
  const queue = createSimsBathroomQueue();
  const main = queue.enqueue('simsa', 'main');
  const eglantine = queue.enqueue('lara-sim', 'eglantine');
  assert.ok(main);
  assert.ok(eglantine);
  assertSpotIsWestAndClearOfDoors(main.spot, main.rotY, 0, 0);
  assertSpotIsWestAndClearOfDoors(eglantine.spot, eglantine.rotY, NEIGHBOR_OFFSETS[0].x, NEIGHBOR_OFFSETS[0].z);
});
