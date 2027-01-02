const { it } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { load } = require('../support/load-ts.cjs');
const { fitShowerTransition } = require('../../src/features/scene/animations/postureTransition.ts');
const { SIMS4_SHOWER_START, SIMS4_SHOWER_STOP } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const { getAurigClipUrl } = require('../../src/features/scene/sims4/assetPaths.ts');

it('garde le personnage dans la cabine pendant les transitions de douche', async () => {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  for (const [name, side] of [[SIMS4_SHOWER_START, 'entry'], [SIMS4_SHOWER_STOP, 'exit']]) {
    const bytes = await readFile(`public${getAurigClipUrl(name)}`);
    const { animations: [original] } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const clip = fitShowerTransition(original, side);
    assert.equal(clip.name, original.name);
    assert.equal(clip.tracks.length, original.tracks.length);
    assert(clip.duration > 0 && clip.duration < original.duration);
    const root = clip.tracks.find(track => track.name === 'b__ROOT_bind__.position');
    assert.equal(root.times[0], 0);
    for (let frame = 0; frame < root.times.length; frame++) {
      assert(Math.hypot(root.values[frame * 3], root.values[frame * 3 + 2]) < 0.20,
        `${side} repasse dans le repère extérieur à l’image ${frame}`);
    }
  }
});

it('respecte une approche de douche explicite sans déplacer les poses de douche', () => {
  const approaches = [];
  const object = { id: 'shower', name: 'Douche', category: 'hygiene', approachDoor: 'shower', position: [25, 15, 645], slots: [
    { slotId: 'right', offset: [8, 15, 650], approachOffset: [35.5, 0, 545] },
    { slotId: 'left', offset: [42, 15, 660], approachOffset: [35.5, 0, 545] },
  ] };
  const { resolveInstructionCoords } = load('src/features/scene/sims4/routing/routeGoals.ts', {
    './routeService': {
      getContainingObjectOwner: () => undefined,
      getDoorApproach: () => { throw Error('Generic door approach must not replace the shower approach'); },
      getObjectApproach: (owner, goal) => { approaches.push({ owner, goal }); return goal; },
    },
    './obstacles': { hasSimProfile: () => true },
    './doorRequests': {}, '../../cameraState': {}, './destinations': {},
    '../interactions/affordancePools': { getAffordancePool: () => undefined },
    '../interactions/slotInteractions': { getSlotAnimation: () => undefined, getSlotDuration: () => undefined },
    '../objects/definitionManager': { getObjectDefinition: () => object },
    '../../animations/animationResolver': { resolveSlotAnimation: () => null },
  });
  for (const slot of object.slots) {
    const move = resolveInstructionCoords({ type: 'MOVE_TO', objectId: 'shower', slotId: slot.slotId }, null, 'walker', { x: 100, z: 550 });
    assert.deepEqual([move.tx, move.ty, move.tz], slot.approachOffset);
    const use = resolveInstructionCoords({ type: 'USE_OBJECT', objectId: 'shower', slotId: slot.slotId }, null, 'walker');
    assert.deepEqual([use.tx, use.ty, use.tz], slot.offset);
  }
  assert.equal(approaches.length, 4, 'Les approches restent validées par la navigation et ses obstacles');
});

it('conserve l’approche frontale du WC lors du passage à la pose assise', () => {
  const toiletRig = require('../../src/features/scene/items/toiletRig.ts');
  const { object } = load('src/features/scene/sims4/objects/definitionManager.ts', {
    '../../items/toiletRig': toiletRig,
  }, source => {
    const begin = source.indexOf('const TOILET_DEFINITION: ObjectDefinition = {');
    const end = source.indexOf('const VASQUE_DEFINITION: ObjectDefinition = {', begin);
    assert(begin > 0 && end > begin);
    return `import { TOILET_BONE_BUTT, TOILET_BUTT_POS, TOILET_SEAT_Y, TOILET_STANDING_POS, TOILET_STANDING_ROT_Y, toiletBoneName } from '../../items/toiletRig';
      const OBJECT_ADVERTISEMENTS = { toilet: {} };
      ${source.slice(begin, end)}
      export const object = TOILET_DEFINITION;`;
  });
  const useSlot = object.slots.find(s => s.slotId === 'use');
  const flushSlot = object.slots.find(s => s.slotId === 'flush');
  const fs = require('node:fs');
  const defSource = fs.readFileSync('src/features/scene/sims4/objects/definitionManager.ts', 'utf8');
  const oldRegistryBlock = defSource.slice(
    defSource.indexOf('export const OBJECT_DEFINITIONS'),
    defSource.indexOf('export const SIMS4_RIG_OBJECTS'),
  );
  const rigRegistryBlock = defSource.slice(
    defSource.indexOf('export const SIMS4_RIG_OBJECTS'),
    defSource.indexOf('export const getDefinedObject'),
  );
  assert.ok(!oldRegistryBlock.includes("'toilet':"), 'toilet n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'vasque-sdb':"), 'vasque-sdb n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'shower':"), 'shower n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'sdb-closet':"), 'sdb-closet n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'towel-rack-sdb':"), 'towel-rack-sdb n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'mixa-bebe':"), 'mixa-bebe n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'bed-west':"), 'bed-west n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'sofa-garden-east':"), 'sofa-garden-east n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'bathtub-garden':"), 'bathtub-garden n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'cuisine-group':"), 'cuisine-group n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'fridge':"), 'fridge n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'corridor-closet':"), 'corridor-closet n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'hugs-point':"), 'hugs-point n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(!oldRegistryBlock.includes("'garden-conversation':"), 'garden-conversation n’est plus dans OBJECT_DEFINITIONS');
  assert.ok(rigRegistryBlock.includes('[BONFIRE_OBJECT_ID]:'), 'bonfire est dans SIMS4_RIG_OBJECTS');
  assert.ok(rigRegistryBlock.includes("'toilet': TOILET_DEFINITION"), 'toilet est dans SIMS4_RIG_OBJECTS');
  assert.equal(useSlot.approachZ, undefined, 'L’ancien approachZ non Sims 4 est supprimé');
  assert.equal(useSlot.seatAnchor, 'toilet:_IKtarget_butt_');
  assert.equal(flushSlot.relative, undefined, 'flush est relatif au WC et non en coordonnées monde');
  assert.deepEqual(flushSlot.offset, toiletRig.TOILET_STANDING_POS);
  for (const id of ['use-standing', 'flush', 'clean-toilet']) {
    const slot = object.slots.find(s => s.slotId === id);
    assert.deepEqual(slot.offset, toiletRig.TOILET_STANDING_POS, `${id} utilise la position frontale Sims 4`);
    assert.equal(slot.rotY, Math.PI);
  }
  assert.ok(toiletRig.TOILET_RIG_BONES.some(b => b.name === '_IKtarget_butt_'));
  assert.ok(toiletRig.TOILET_RIG_BONES.some(b => b.name === '_IKtarget_L_foot_'));
  assert.ok(toiletRig.TOILET_RIG_BONES.some(b => b.name === '_IKtarget_R_foot_'));
  assert.ok(toiletRig.TOILET_RIG_BONES.some(b => b.name === '_bind_handlePosition'));
  const { frontObstacleApproach, furnitureObstacles, registerObstacle } = require('../../src/features/scene/sims4/routing/obstacles.ts');
  registerObstacle({
    id: 'toilet-test',
    owner: 'toilet',
    yMin: 0,
    yMax: 80,
    polygon: [{ x: -20, z: -35 }, { x: 20, z: -35 }, { x: 20, z: 35 }, { x: -20, z: 35 }],
  });
  const { resolveInstructionCoords } = load('src/features/scene/sims4/routing/routeGoals.ts', {
    './routeService': { getContainingObjectOwner: () => undefined, getObjectApproach: (owner, goal) => goal, isPostureTransitionFree: () => true },
    './obstacles': { hasSimProfile: () => true, frontObstacleApproach, furnitureObstacles },
    './doorRequests': {}, '../../cameraState': {}, './destinations': {},
    '../interactions/affordancePools': { getAffordancePool: () => undefined },
    '../interactions/slotInteractions': { getSlotAnimation: () => undefined, getSlotDuration: () => undefined },
    '../objects/definitionManager': { getObjectDefinition: () => object },
    '../../animations/animationResolver': { resolveSlotAnimation: () => null },
  });
  const move = resolveInstructionCoords({ type: 'MOVE_TO', objectId: 'toilet', slotId: 'use' }, null, 'walker');
  const use = resolveInstructionCoords({ type: 'USE_OBJECT', objectId: 'toilet', slotId: 'use' }, null, 'walker');
  assert.deepEqual([move.tx, move.tz], [0, 63]);
  assert.deepEqual([use.tx, use.tz], [0, 10]);
  assert.equal(use.entryAnimation, 'stand-to-sit');
  assert.equal(use.exitAnimation, 'sit-to-stand', 'Le WC doit déclarer sa sortie depuis la suppression des relèvements automatiques');
  assert.deepEqual(use.approach, { x: 0, z: 63 }, 'L’entrée et la sortie restent devant la cuvette plutôt que sur le bord latéral le plus proche');
  const measuredMove = resolveInstructionCoords({ type: 'MOVE_TO', objectId: 'toilet', slotId: 'use' }, null, 'walker', undefined, undefined, -40);
  const measuredUse = resolveInstructionCoords({ type: 'USE_OBJECT', objectId: 'toilet', slotId: 'use' }, null, 'walker', undefined, undefined, -40);
  assert.deepEqual([measuredMove.tx, measuredMove.tz], [0, 50], 'La marche rejoint l’approche mesurée avant de plier les jambes');
  assert.deepEqual(measuredUse.approach, { x: 0, z: 50 }, 'L’assise commence au même point, sans reprendre l’ancien dégagement');
});

it('choisit le côté libre le plus proche pour une chaise de table sans contourner par l’Est', () => {
  const { frontObstacleApproach, lateralObstacleApproach, furnitureObstacles, registerObstacle } = require('../../src/features/scene/sims4/routing/obstacles.ts');
  const seat = { slotId: 'south', name: 'Place sud', offset: [0, 0, 56], approachSide: 'lateral', relative: true, rotY: Math.PI, entryAnimation: 'stand-to-sit', exitAnimation: 'sit-to-stand' };
  const worldSeat = {
    ...seat,
    offset: [225 + seat.offset[0], 0, -485 + seat.offset[2]],
  };
  registerObstacle({
    id: 'sims-table-test',
    owner: 'sims-table',
    yMin: 0,
    yMax: 80,
    polygon: [{ x: 225 - 36, z: -485 - 76 }, { x: 225 + 36, z: -485 - 76 }, { x: 225 + 36, z: -485 + 76 }, { x: 225 - 36, z: -485 + 76 }],
  });
  const tableObj = { id: 'sims-table', name: 'Table Est', category: 'seating', position: [225, 0, -485], slots: [worldSeat] };
  const { resolveInstructionCoords } = load('src/features/scene/sims4/routing/routeGoals.ts', {
    './routeService': { getContainingObjectOwner: () => undefined, getObjectApproach: (_, goal) => goal, isPostureTransitionFree: () => true },
    './obstacles': { hasSimProfile: () => true, frontObstacleApproach, lateralObstacleApproach, furnitureObstacles },
    './doorRequests': {}, '../../cameraState': {}, './destinations': {},
    '../interactions/affordancePools': { getAffordancePool: () => undefined },
    '../interactions/slotInteractions': { getSlotAnimation: () => undefined, getSlotDuration: () => undefined },
    '../objects/definitionManager': { getObjectDefinition: () => tableObj },
    '../../animations/animationResolver': { resolveSlotAnimation: () => null },
  });
  const fromWest = resolveInstructionCoords({ type: 'USE_OBJECT', objectId: 'sims-table', slotId: 'south' }, null, 'simsa', { x: 140, z: -430 });
  assert.equal(fromWest.approach.x, 225 - 36 - 28, 'Approche ouest retenue quand la Sim arrive de l’Ouest');
  assert(Math.abs(fromWest.rotY - 3 * Math.PI / 2) < 1e-6);
  const fromEast = resolveInstructionCoords({ type: 'USE_OBJECT', objectId: 'sims-table', slotId: 'south' }, null, 'simsa', { x: 310, z: -430 });
  assert.equal(fromEast.approach.x, 225 + 36 + 28, 'Approche est retenue quand la Sim arrive de l’Est');
  assert(Math.abs(fromEast.rotY - Math.PI / 2) < 1e-6);
});

it('positionne le nettoyage de douche à l’intérieur de la cabine avec approche dynamique', () => {
  const { OBJECT_DEFINITIONS } = load('src/features/scene/sims4/objects/definitionManager.ts', {}, source => {
    const extentsStart = source.indexOf("const SHOWER_EAST_WALL = pWest('shower-ne');");
    const extentsEnd = source.indexOf('const EGLANTINE', extentsStart);
    const defStart = source.indexOf('const SHOWER_DEFINITION: ObjectDefinition = {');
    const defEnd = source.indexOf('\n\n/**', defStart);
    assert(extentsStart > 0 && extentsEnd > extentsStart && defStart > 0 && defEnd > defStart);
    return `const DOOR_CONFIGS = { shower: { pivot: { x: 10, z: 612.8 }, length: 51, closedDir: { x: 1, z: 0 }, margin: 1.5 } };
      const OBJECT_ADVERTISEMENTS = { shower: {} };
      const BATH_WEST_WALL = -10, SHOWER_SOUTH_WALL = 683.8, pWest = () => 61;
      ${source.slice(extentsStart, extentsEnd)}
      ${source.slice(defStart, defEnd)}
      export const OBJECT_DEFINITIONS = { shower: SHOWER_DEFINITION };`;
  });
  const takeShower = OBJECT_DEFINITIONS.shower.slots.find(slot => slot.slotId === 'shower');
  const cleanShower = OBJECT_DEFINITIONS.shower.slots.find(slot => slot.slotId === 'clean-shower');
  assert(Math.abs(takeShower.offset[0] - 14.95) < 1e-6);
  assert.deepEqual(takeShower.offset.slice(1), [15, 648.3]);
  assert(Math.abs(cleanShower.offset[0] - 11.6) < 1e-6);
  assert.deepEqual(cleanShower.offset.slice(1), [15, 648.3]);
  assert.equal(takeShower.approachOffset, undefined);
  assert.equal(cleanShower.approachOffset, undefined);
  assert.equal(cleanShower.rotY, takeShower.rotY);

  const householdAnimations = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
  const { SIMS4_CLEAN_SHOWER } = householdAnimations;
  const { interactionRoute } = load('src/features/scene/sims4/interactions/registry.ts', {
    'three': { LoopOnce: 2200 },
    '../routing/obstacles': { furnitureObstacles: new Map() },
    '../reservations/reservationHandler': { ReservationHandler: { canUseObject: () => true, isSlotOccupied: () => false } },
    '../objects/definitionManager': { getObjectDefinition: id => id === 'shower' ? OBJECT_DEFINITIONS.shower : undefined },
    '../../animations/postureTransition': {},
    '../../cameraState': { cameraState: { positions: {} } },
    '../../items/bonfireData': { BONFIRE_OBJECT_ID: 'bonfire' },
    '../../simulationTime': { LIFE_MINUTES_PER_SECOND: 1 },
    '../../../sims4-comparison/sims4HouseholdAnimations': householdAnimations,
    '../autonomy/simInfo': { SIM_PROFILES: {} },
    '../reservations/furnitureQueue': { SIMS_KITCHEN_RESOURCE: 'kitchen' },
    '../../store/useSceneStore': { useSceneStore: { getState: () => ({ layers: { neighbors: true }, triggerAction: () => {} }) } },
    '../../items/Fridge': { FRIDGE_DOOR_DURATION: 0.5 },
    '../../items/NinjaSP101': { NINJA_DOOR_DURATION: 0.5 },
    '../../items/Freezer': { FREEZER_DOOR_DURATION: 0.5 },
    '../../items/toiletAnimation': { TOILET_HINGE_DURATION: 0.5 },
    '../autonomy/motives': require('../../src/features/scene/sims4/autonomy/motives.ts'),
    '../autonomy/autonomyScorer': { OBJECT_ADVERTISEMENTS: {} },
    './commands': require('../../src/features/scene/sims4/interactions/commands.ts'),
    '../postures/seatingSocial': { SIMS_CHAT_CLIP_LABELS: {}, SIMS_CHAT_POOLS: { tableTalk: {}, tableListen: {} }, SIMS_SEATED_CLIPS: [] },
    '../postures/standingSocial': { SIMS_STANDING_SOCIAL_CLIPS: [] },
    '../postures/socialMood': { pickSimsVariant: pool => pool[0], resolveSimsChatMood: () => 'neutral' },
  });
  const route = interactionRoute('cleanShower', 'rosanna-sim', true);
  assert.equal(route.length, 3);
  assert.deepEqual(route.map(step => step.type), ['MOVE_TO', 'USE_OBJECT', 'MOVE_TO']);
  assert.equal(route[1].slotId, 'clean-shower');
  assert.equal(route[1].animation, SIMS4_CLEAN_SHOWER[0]);
  assert.equal(route[1].rotY, Math.PI / 2);
});
