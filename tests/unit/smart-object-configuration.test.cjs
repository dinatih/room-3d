const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

it('garde les activités du bâtiment B à l’intérieur du sol, avec un dégagement pour le corps', () => {
  const { EXTERIOR_GROUND } = require('../../src/features/scene/environmentData.ts');
  const { object } = load('src/features/scene/ai/smartObjectRegistry.ts', { fixture: { EXTERIOR_GROUND } }, source => {
    const begin = source.indexOf("  'building-b-corridor': {");
    const end = source.indexOf("  'building-b-garden':", begin);
    return `import { EXTERIOR_GROUND } from 'fixture'; const HUMAN_BODY_RADIUS = 20;
      export const object = ({${source.slice(begin, end)}})['building-b-corridor'];`;
  });
  for (const slot of object.slots) {
    const [x, , z] = slot.offset ?? object.position;
    assert(x > EXTERIOR_GROUND.x - EXTERIOR_GROUND.width / 2);
    assert(x < EXTERIOR_GROUND.x + EXTERIOR_GROUND.width / 2);
    assert(z > EXTERIOR_GROUND.z - EXTERIOR_GROUND.depth / 2);
    assert(z <= EXTERIOR_GROUND.z + EXTERIOR_GROUND.depth / 2 - 20);
  }
});

it('expose uniquement les lits présents dans la configuration active', () => {
  const positionState = {};
  const { getAllSmartObjectIds } = load('src/features/scene/ai/smartObjectRegistry.ts', { '../positionState': { positionState } }, source => {
    const begin = source.indexOf('export function getAllSmartObjectIds()');
    const end = source.indexOf('export function getSmartObjectsByCategory', begin);
    return `import { positionState } from '../positionState';
      const SMART_OBJECTS = { 'bed-double': {}, 'bed-west': {}, 'bed-east': {}, shower: {} };
      ${source.slice(begin, end)}`;
  });
  assert.deepEqual(getAllSmartObjectIds(), ['bed-west', 'bed-east', 'shower']);
  positionState['bed-double'] = { idx: 1 };
  assert.deepEqual(getAllSmartObjectIds(), ['bed-double', 'shower']);
  positionState['bed-double'].idx = 0;
  assert.deepEqual(getAllSmartObjectIds(), ['bed-west', 'bed-east', 'shower']);
});

it('déclare des places de couchage qui bloquent chaque assise du même lit', () => {
  const { UTAKER_SEAT_IDS } = require('../../src/features/scene/items/utakerBedRig.ts');
  const { beds } = load('src/features/scene/ai/smartObjectRegistry.ts', {
    furniture: require('../../src/features/scene/furniturePositions.ts'),
    rig: require('../../src/features/scene/items/utakerBedRig.ts'),
  }, source => {
    const makeSeats = source.slice(source.indexOf('function utakerSeatSlots('), source.indexOf('export const SMART_OBJECTS'));
    const begin = source.indexOf("  'bed-double': {");
    const end = source.indexOf("\n  },", source.indexOf("  'bed-east': {", begin)) + 5;
    return `import { BED_FRAME_WIDTH, SINGLE_BED_POSITIONS } from 'furniture';
      import { utakerSeatAnchors, UTAKER_SEAT_IDS } from 'rig';
      ${makeSeats}
      export const beds = { ${source.slice(begin, end)} };`;
  });
  for (const [id, bed] of Object.entries(beds)) {
    const sleep = bed.slots.filter(slot => slot.slotId.startsWith('lie-down'));
    assert.equal(sleep.length, id === 'bed-double' ? 3 : 1);
    for (const slot of sleep) {
      assert.equal(slot.animationsRandom, 'sleep');
      assert.deepEqual(slot.excludes, UTAKER_SEAT_IDS);
    }
  }
});
