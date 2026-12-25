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
const { buildSmartObjectInstructionSequence } = load('src/features/scene/sims4/objects/smartObjectRegistry.ts', {
  fixtures: { getSmartObject: id => objects[id], OccupancyManager: occupancy },
}, source => `
import { getSmartObject, OccupancyManager } from 'fixtures';
const SMART_OBJECTS = {}, BATHROOM_STORAGE_ITEMS = {}, KITCHEN_DRONA_ITEMS = {}, DRONA_SPECIAL_ITEMS = {}, DRONA_SE_ITEMS = {};
${source.slice(source.indexOf('export function buildSmartObjectInstructionSequence('), source.indexOf('export function getSmartObject('))}
`);
const { interactionRoute } = load('src/features/scene/sims4/interactions/simsInteractions.ts', {
  three: require('three'),
  '../../animations/postureTransition': {},
  '../../simulationTime': require('../../src/features/scene/simulationTime.ts'),
  '../reservations/occupancyManager': { OccupancyManager: occupancy },
  '../routing/obstacles': { furnitureObstacles: new Map([['freezer', { owner: 'kallax-se' }]]) },
  '../objects/smartObjectRegistry': { getSmartObject: id => objects[id] },
  '../../../sims4-comparison/sims4HouseholdAnimations': require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts'),
  '../../../sims4-comparison/sims4LoungeDrinks': { LOUNGE_DRINK_SEQUENCES: [] },
  '../autonomy/simsProfiles': {},
  '../reservations/simsFurnitureQueue': {},
  '../../store/useSceneStore': {},
  '../../items/Fridge': { FRIDGE_DOOR_DURATION: 1 },
  '../../items/NinjaSP101': { NINJA_DOOR_DURATION: 1 },
  '../../items/Freezer': { FREEZER_DOOR_DURATION: 1 },
  '../../items/toiletAnimation': {},
  '../postures/simsToilet': {},
  '../postures/simsSeatedAnimations': { SIMS_CHAT_CLIP_LABELS: {}, SIMS_SEATED_CLIPS: [] },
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
  const sequence = buildSmartObjectInstructionSequence('kallax-ne', 'inspect');
  assert.equal(sequence.at(-1).type, 'MOVE_TO');
  assert.equal(sequence.at(-1).doorKey, 'glassRight');
});

it('attend une seule lecture réelle pour le livre KALLAX et la prise au congélateur', () => {
  for (const route of [buildSmartObjectInstructionSequence('kallax-ne', 'inspect'), freezerRoute()]) {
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
    './obstacles': { hasAgentProfile: () => true, getAgentProfile: () => ({ radius: 13.3, height: 170 }) },
    './doorRequests': { protectDoor: (key, id, body) => protections.push({ key, body }) },
    '../../cameraState': { cameraState: { positions: {} } },
    './destinations': {},
    '../objects/smartObjectRegistry': { getSmartObject: id => objects[id] },
    '../../animations/animationResolver': { resolveSlotAnimation: () => null },
  });
  const sequence = freezerRoute();
  const targets = sequence.map(step => resolveInstructionCoords(step, null, 'walker', { x: 100, z: 320 }));
  assert(targets.every(target => target.tx === 205 && target.tz === 320));
  assert.equal(protections.length, sequence.length);
  assert(protections.every(({ key, body }) => key === 'living' && body.x === 205 && body.z === 320));
});
