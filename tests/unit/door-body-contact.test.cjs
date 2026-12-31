const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const g = require('../../src/features/scene/sims4/routing/geometry.ts');
const obstacles = require('../../src/features/scene/sims4/routing/obstacles.ts');
const cameraState = { positions: {} };
const requests = require('../../src/features/scene/sims4/routing/doorRequests.ts');
const doors = load('src/features/scene/doorObstacles.ts', {
  './cameraState': { cameraState }, './sims4/routing/obstacles': obstacles, './sims4/routing/geometry': g,
  './sims4/routing/doorRequests': requests,
  './environmentData': require('../../src/features/scene/environmentData.ts'),
  './wallData': require('../../src/features/scene/wallData.ts'),
});
const { useDoorSpring } = load('src/features/scene/items/useDoorSpring.ts', {
  react: { useRef: current => ({ current }) }, '@react-three/fiber': { useThree: () => ({ invalidate() {} }) },
});

it('la porte-fenêtre repose sans rebond contre une interaction protégée au Kallax', () => {
  const id = 'door-contact-kallax';
  requests.protectDoor('glassRight', id, { x: 212.877, z: 58.751, y: 0, radius: obstacles.NAVIGATION_RADIUS_CM, height: 170 });
  try {
    assert(requests.doorProtected('glassLeft'), 'Both leaves share the protected opening');
    const limit = doors.computeDoorAllowedAngle(doors.DOOR_CONFIGS.glassRight);
    assert(limit > 0 && limit < Math.PI / 2);
    for (const sign of [-1, 1]) for (const dt of [1 / 240, 1 / 60, 1 / 15, .5]) {
      const spring = useDoorSpring();
      let angle = 0, contact = false;
      for (let frame = 0; frame < 120; frame++) {
        angle = spring(angle, sign * limit, dt, sign < 0 ? -limit : 0, sign < 0 ? 0 : limit, 0);
        if (contact) assert.equal(angle, sign * limit, 'Continued pressure must not restart an oscillation');
        contact ||= angle === sign * limit;
      }
      assert(contact, 'The leaf must reach the protected stop');
    }
  } finally { requests.releaseDoor('glassRight', id); }
  assert(!requests.doorProtected('glassLeft'));
});

it('le battant ne traverse pas Safa après la libération du Kallax, en ouverture comme en fermeture', () => {
  const id = 'door-contact-safa', point = { x: 227.5436666666667, y: 0, z: 58.751 };
  const door = doors.DOOR_CONFIGS.glassRight;
  obstacles.setAgentProfile(id, { radius: 13.3, height: 173.4 });
  cameraState.positions[id] = point;
  try {
    for (const opening of [true, false]) for (const dt of [1 / 240, 1 / 60, 1 / 15, .5]) {
      const spring = useDoorSpring();
      let angle = opening ? 0 : door.maxAngle;
      for (let frame = 0; frame < 240; frame++) {
        const { allowed, minimum } = doors.computeDoorDynamics(door, angle);
        angle = spring(angle, opening ? allowed : minimum, dt, minimum, allowed);
        assert(g.segmentFree(point, point, [[g.inflate(doors.doorPolygon('glassRight', angle), 13.3)]]), `Leaf crossed Safa, opening=${opening}, dt=${dt}`);
      }
      assert(angle > 0 && angle < door.maxAngle, 'The body must stop the leaf on either side');
    }
    cameraState.positions[id] = { ...point, x: point.x + door.length * 2 };
    assert.equal(doors.computeDoorDynamics(door, 0).allowed, door.maxAngle, 'Leaving releases the opening stop');
  } finally { delete cameraState.positions[id]; obstacles.removeAgentProfile(id); }
});

it('ouvre le séjour sans confondre le placard derrière le battant avec une butée', () => {
  const door = doors.DOOR_CONFIGS.living;
  const closet = { id: 'door-test-closet', polygon: g.rectangle(170.6, 438.6, 59.79999923706056, 52.79999923706055), yMin: .2, yMax: 249.8 };
  obstacles.registerObstacle(closet);
  try {
    assert.equal(doors.getDoorContactAngle(door, closet.polygon), null);
    assert.equal(doors.computeDoorAllowedAngle(door), door.maxAngle);
    const spring = useDoorSpring();
    let angle = 0;
    for (let frame = 0; frame < 120; frame++) angle = spring(angle, -door.maxAngle, 1 / 60, -doors.computeDoorAllowedAngle(door), 0);
    assert.equal(angle, -door.maxAngle);
    obstacles.registerObstacle({ ...closet, polygon: g.rectangle(240, 365, 20, 20) });
    assert(doors.computeDoorAllowedAngle(door) < door.maxAngle, 'A real obstacle on the opening side must still stop the leaf');
  } finally { obstacles.unregisterObstacle(closet.id); }
});

it('la porte du séjour ne se referme pas sur Native arrêté à la position des logs', () => {
  const id = 'door-contact-native', door = doors.DOOR_CONFIGS.living, point = { x: 255.5, z: 364.7 };
  const profile = { radius: 13.3, height: 170 };
  obstacles.setAgentProfile(id, profile);
  cameraState.positions[id] = { ...point, y: 0 };
  try {
    assert.equal(doors.computeDoorDynamics(door, 0).minimum, 0, 'A closed door must not reopen just because someone stands in its swing area');
    const bearing = Math.atan2(door.pivot.z - point.z, door.pivot.x - point.x);
    for (const initial of [door.maxAngle, bearing]) for (const sign of [-1, 1]) for (const dt of [1 / 240, 1 / 60, 1 / 15, .5]) {
      const spring = useDoorSpring();
      let angle = sign * initial;
      for (let frame = 0; frame < 120; frame++) {
        const { allowed, minimum, push } = doors.computeDoorDynamics(door, angle);
        assert(minimum > 0);
        const target = sign * Math.max(minimum, push);
        angle = spring(angle, target, dt, sign < 0 ? -allowed : minimum, sign < 0 ? -minimum : allowed);
        assert(g.segmentFree(point, point, [[g.inflate(doors.doorPolygon('living', angle), profile.radius)]]), `Door entered the actor shoulder footprint at ${angle}, dt=${dt}`);
      }
      const escape = { x: point.x - 10, z: point.z };
      assert(g.segmentFree(point, escape, [[g.inflate(doors.doorPolygon('living', angle), profile.radius)]]), 'The actor must still be able to walk away');
    }
    cameraState.positions[id].x += door.length * 2;
    assert.equal(doors.computeDoorDynamics(door, door.maxAngle).minimum, 0, 'Leaving releases the closing stop');
  } finally { delete cameraState.positions[id]; obstacles.removeAgentProfile(id); }
});

it('la porte-fenêtre gauche respecte le rayon d’épaule dynamique près de sa charnière', () => {
  const id = 'door-contact-glass-left-hinge';
  const door = doors.DOOR_CONFIGS.glassLeft;
  const profile = { radius: 14, height: 175 };
  obstacles.setAgentProfile(id, profile);
  try {
    // 1. Côté ouverture (+Z) avec battant fermé : la porte ne s’ouvre pas dans l’épaule du personnage.
    cameraState.positions[id] = { x: door.pivot.x + 25, y: 0, z: door.pivot.z + 12 };
    assert.equal(doors.computeDoorDynamics(door, 0).allowed, 0);
    // 2. Côté ouverture (+Z) avec battant ouvert : la porte ne se referme pas sur l’épaule du personnage.
    const open = doors.computeDoorDynamics(door, Math.PI / 2);
    assert(open.minimum > 0);
    const openFootprint = [[g.inflate(doors.doorPolygon('glassLeft', open.minimum), profile.radius)]];
    assert(g.segmentFree(cameraState.positions[id], cameraState.positions[id], openFootprint));
    // 3. Côté jardin (-Z) près de la charnière gauche (x < pivot.x) : la porte réagit au rayon d’épaule réel.
    cameraState.positions[id] = { x: door.pivot.x - 4, y: 0, z: door.pivot.z - 12 };
    assert(doors.computeDoorDynamics(door, 0).push > 0, 'Un personnage côté jardin proche de la charnière gauche doit être détecté');
  } finally { delete cameraState.positions[id]; obstacles.removeAgentProfile(id); }
});

it('laisse un Sim ouvrant la porte côté battant la tirer en grand sans se bloquer lui-même', () => {
  const door = doors.DOOR_CONFIGS.living;
  const profile = { radius: 20, height: 173.4 };
  const center = { x: door.pivot.x + door.closedDir.x * door.length / 2, z: door.pivot.z + door.closedDir.z * door.length / 2 };
  for (const requester of ['door-pull-sim', 'manual:door-pull-sim']) {
    const id = 'door-pull-sim';
    obstacles.setAgentProfile(id, profile);
    cameraState.positions[id] = { x: center.x + door.openNormal.x * 60, y: 0, z: center.z + door.openNormal.z * 60 };
    try {
      // Sans demande de passage, le corps arrête bien la porte.
      assert(doors.computeDoorDynamics(door, 0).allowed < door.maxAngle);
      // Avec demande active, le Sim peut ouvrir le battant en grand (manuel ou autonome).
      requests.requestDoor('living', requester);
      assert.equal(doors.computeDoorDynamics(door, 0).allowed, door.maxAngle);
      // Un second Sim passif dans l’arc continue en revanche de limiter l’ouverture.
      const passiveId = 'door-pull-passive';
      obstacles.setAgentProfile(passiveId, profile);
      cameraState.positions[passiveId] = { x: center.x + door.openNormal.x * 35, y: 0, z: center.z + door.openNormal.z * 35 };
      try {
        assert(doors.computeDoorDynamics(door, 0).allowed < door.maxAngle);
      } finally {
        delete cameraState.positions[passiveId];
        obstacles.removeAgentProfile(passiveId);
      }
      // Vérifie que le ressort ouvre bien la porte en grand avant la traversée du plan.
      const spring = useDoorSpring();
      const dt = 1 / 60;
      let angle = 0;
      for (let across = 95; across > 0; across -= 100 * dt) {
        cameraState.positions[id] = { x: center.x + door.openNormal.x * across, y: 0, z: center.z + door.openNormal.z * across };
        const { allowed, minimum } = doors.computeDoorDynamics(door, angle);
        angle = spring(angle, allowed, dt, minimum, allowed);
      }
      assert(angle > door.maxAngle * 0.9, `Expected door wide open before threshold, got ${angle}`);
    } finally {
      requests.releaseSimDoors(requester);
      delete cameraState.positions[id];
      obstacles.removeAgentProfile(id);
    }
  }
});
