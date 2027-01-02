const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const { SIMS4_HOUSEHOLD } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const objects = {
  freezer: { id: 'freezer', category: 'appliance', position: [290, 0, 320],
    slots: [{ slotId: 'open-pick', offset: [205, 0, 320], rotY: Math.PI / 2 }] },
  'kallax-ne': { id: 'kallax-ne', category: 'storage', position: [290, 0, 320],
    slots: [{ slotId: 'inspect', offset: [205, 0, 320], animation: 'take-book-shelf', rotY: Math.PI / 2 }] },
};
const occupancy = { canUseObject: () => true, isSlotOccupied: () => false };
const { buildSlotSequence } = load('src/features/scene/sims4/interactions/slotSequence.ts', {
  './affordancePools': { getAffordancePool: () => undefined },
  '../reservations/reservationHandler': { ReservationHandler: occupancy },
  './slotInteractions': { getSlotAnimation: slot => slot.animation, getSlotDuration: slot => slot.duration },
  '../objects/definitionManager': { getObjectDefinition: id => objects[id] },
  '../../items/bathroomStorage': { BATHROOM_STORAGE_ITEMS: [] },
  '../../items/dronaStorage': { DRONA_SPECIAL_ITEMS: [] },
  '../../items/kallaxCuisineDrona': { KITCHEN_DRONA_ITEMS: [] },
  '../../items/kallaxSeDrona': { DRONA_SE_ITEMS: [] },
  '../../wallData': { ROOM_W: 316 },
  './objectHooks': { buildClosetDoorSequence: () => [], CLOSET_DOOR_KEYS: new Set(), isKitchenPreparedObject: () => false },
});
const { interactionRoute } = load('src/features/scene/sims4/interactions/registry.ts', {
  three: require('three'),
  '../../animations/postureTransition': {},
  '../../cameraState': { cameraState: { positions: {} } },
  '../../items/bonfireData': { BONFIRE_OBJECT_ID: 'bonfire' },
  '../../simulationTime': require('../../src/features/scene/simulationTime.ts'),
  '../reservations/reservationHandler': { ReservationHandler: occupancy },
  '../routing/obstacles': { furnitureObstacles: new Map([['freezer', { owner: 'kallax-se' }]]) },
  '../objects/definitionManager': { getObjectDefinition: id => objects[id] },
  '../../../sims4-comparison/sims4HouseholdAnimations': require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts'),
  '../autonomy/simInfo': {},
  '../reservations/furnitureQueue': {},
  '../../store/useSceneStore': {},
  '../../items/Fridge': { FRIDGE_DOOR_DURATION: 1 },
  '../../items/NinjaSP101': { NINJA_DOOR_DURATION: 1 },
  '../../items/Freezer': { FREEZER_DOOR_DURATION: 1 },
  '../../items/toiletAnimation': {},
  '../autonomy/motives': require('../../src/features/scene/sims4/autonomy/motives.ts'),
  '../autonomy/autonomyScorer': { OBJECT_ADVERTISEMENTS: {} },
  './commands': require('../../src/features/scene/sims4/interactions/commands.ts'),
  '../postures/seatingSocial': { SIMS_CHAT_CLIP_LABELS: {}, SIMS_CHAT_POOLS: { tableTalk: {}, tableListen: {} }, SIMS_SEATED_CLIPS: [] },
  '../postures/standingSocial': { SIMS_STANDING_SOCIAL_CLIPS: [] },
  '../postures/socialMood': { pickSimsVariant: pool => pool[0], resolveSimsChatMood: () => 'neutral' },
});
const freezerRoute = () => interactionRoute('freezer', 'simsa', false);

it('repart du congélateur après fermeture sans imposer un détour par la porte du séjour', () => {
  const sequence = freezerRoute();
  assert.deepEqual(sequence.map(step => step.type), ['MOVE_TO', 'WAIT', 'USE_OBJECT', 'WAIT']);
  assert.deepEqual(sequence.slice(1).map(step => step.animation), [
    SIMS4_HOUSEHOLD.freezerOpen[0], SIMS4_HOUSEHOLD.freezer[0], SIMS4_HOUSEHOLD.freezerClose[0],
  ]);
  assert.equal(sequence[0].doorKey, undefined);
  assert.deepEqual(sequence.filter(step => step.triggerEventKey === 'freezer').map(step => step.triggerEventValue), [true, false]);
  assert(sequence.slice(1).every(step => step.protectedDoor === 'living'));
  assert.equal(sequence.at(-1).duration, 1);
});

it('conserve le dégagement de sortie du KALLAX nord-est', () => {
  const sequence = buildSlotSequence('kallax-ne', 'inspect');
  assert.equal(sequence.at(-1).type, 'MOVE_TO');
  assert.equal(sequence.at(-1).doorKey, 'glassRight');
});

it('attend une seule lecture réelle pour le livre KALLAX et la prise au congélateur', () => {
  for (const route of [buildSlotSequence('kallax-ne', 'inspect'), freezerRoute()]) {
    const actions = route.filter(step => step.type === 'USE_OBJECT');
    assert.equal(actions.length, 1);
    assert.equal(actions[0].repeatCount, 1);
    assert.equal(actions[0].waitForAnimation, true);
  }
});

it('arrive au point de l’animation avant ouverture, sans étape de dégagement intermédiaire', () => {
  const protections = [];
  const { resolveInstructionCoords } = load('src/features/scene/sims4/routing/routeGoals.ts', {
    './routeService': {
      getContainingObjectOwner: () => undefined,
      getObjectApproach: (owner, target) => target,
      getDoorApproach: () => ({ x: 190, z: 300 }),
    },
    './obstacles': { hasSimProfile: () => true, getSimProfile: () => ({ radius: 13.3, height: 170 }) },
    './doorRequests': { protectDoor: (key, id, body) => protections.push({ key, body }) },
    '../../cameraState': { cameraState: { positions: {} } },
    './destinations': {},
    '../objects/definitionManager': { getObjectDefinition: id => objects[id] },
    '../interactions/affordancePools': { getAffordancePool: () => undefined },
    '../interactions/slotInteractions': { getSlotAnimation: slot => slot.animation, getSlotDuration: slot => slot.duration },
    '../../animations/animationResolver': { resolveSlotAnimation: () => null },
  });
  const sequence = freezerRoute();
  const targets = sequence.map(step => resolveInstructionCoords(step, null, 'walker', { x: 100, z: 320 }));
  assert(targets.every(target => target.tx === 205 && target.tz === 320));
  assert.equal(protections.length, sequence.length);
  assert(protections.every(({ key, body }) => key === 'living' && body.x === 205 && body.z === 320));
});
