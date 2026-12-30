const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

it('garde les activités du bâtiment B à l’intérieur du sol, avec un dégagement pour le corps', () => {
  const { EXTERIOR_GROUND } = require('../../src/features/scene/environmentData.ts');
  const { object } = load('src/features/scene/sims4/objects/definitionManager.ts', { fixture: { EXTERIOR_GROUND } }, source => {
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
  const { getAllObjectIds } = load('src/features/scene/sims4/objects/definitionManager.ts', { '../../positionState': { positionState } }, source => {
    const begin = source.indexOf('export function getAllObjectIds()');
    const end = source.indexOf('export function getObjectDefinitionsByCategory', begin);
    return `import { positionState } from '../../positionState';
      const OBJECT_DEFINITIONS = { 'bed-double': {}, 'bed-west': {}, 'bed-east': {}, shower: {} };
      ${source.slice(begin, end)}`;
  });
  assert.deepEqual(getAllObjectIds(), ['bed-west', 'bed-east', 'shower']);
  positionState['bed-double'] = { idx: 1 };
  assert.deepEqual(getAllObjectIds(), ['bed-double', 'shower']);
  positionState['bed-double'].idx = 0;
  assert.deepEqual(getAllObjectIds(), ['bed-west', 'bed-east', 'shower']);
});

it('déclare des places de couchage qui autorisent les assises simultanées', () => {
  const { beds } = load('src/features/scene/sims4/objects/definitionManager.ts', {
    furniture: require('../../src/features/scene/furniturePositions.ts'),
    rig: require('../../src/features/scene/items/utakerBedRig.ts'),
  }, source => {
    const makeSeats = source.slice(source.indexOf('function utakerSeatSlots('), source.indexOf('export const OBJECT_DEFINITIONS'));
    const begin = source.indexOf("  'bed-double': {");
    const end = source.indexOf("\n  },", source.indexOf("  'bed-east': {", begin)) + 5;
    return `import { BED_FRAME_WIDTH, SINGLE_BED_POSITIONS } from 'furniture';
      import { UTAKER_DOUBLE_SLEEP_SLOTS, utakerSeatAnchors } from 'rig';
      const OBJECT_ADVERTISEMENTS = {};
      ${makeSeats}
      export const beds = { ${source.slice(begin, end)} };`;
  });
  for (const [id, bed] of Object.entries(beds)) {
    const sleep = bed.slots.filter(slot => slot.slotId.startsWith('lie-down'));
    assert.deepEqual(sleep.map(slot => slot.slotId), id === 'bed-double'
      ? ['lie-down-length-1', 'lie-down-length-2', 'lie-down-length-3'] : ['lie-down']);
    const seats = bed.slots.filter(slot => slot.seatAnchor);
    assert.deepEqual(seats.map(slot => slot.slotId), ['seat-north', 'seat-middle-north', 'seat-middle-south', 'seat-south']);
    for (const slot of [...sleep, ...seats]) {
      assert.equal(slot.animation, undefined);
      assert.equal(slot.animationsRandom, undefined);
      assert.equal(slot.excludes, undefined);
    }
  }
});
