const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const {
  SIMS4_TAG_ORDER,
  getSims4ClipTags,
  isSims4TagId,
} = require('../../src/features/sims4-comparison/sims4Tags.ts');
const {
  buildClipUrl,
  parseCatalogFilterParams,
} = require('../../src/features/sims4-comparison/sims4UrlClip.ts');

it('isSims4TagId reconnaît uniquement les 10 tags valides', () => {
  assert.equal(SIMS4_TAG_ORDER.length, 10);
  for (const tag of SIMS4_TAG_ORDER) {
    assert.equal(isSims4TagId(tag), true);
  }
  assert.equal(isSims4TagId('unknown'), false);
  assert.equal(isSims4TagId(''), false);
});

it('getSims4ClipTags attribue plusieurs tags quand pertinent', () => {
  assert.deepEqual(
    getSims4ClipTags({
      name: 'a2a_soc_chat_friendly_loop1_seated_x',
      prefix: 'a2a',
      category: 'soc',
    }),
    ['seated', 'discussion']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'a2a_pairedDancing_chat_and_listen_01_x',
      prefix: 'a2a',
      category: 'paireddancing',
    }),
    ['discussion', 'dance']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'a2o_plate_carry_putDown_high_seated_x',
      prefix: 'a2o',
      category: 'plate',
    }),
    ['seated', 'meal', 'object']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'a2a_actingGig_hug_riskySuccess_x',
      prefix: 'a2a',
      category: 'actinggig',
    }),
    ['hug']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'a2a_romantic_T_kiss_seated_x',
      prefix: 'a2a',
      category: 'romantic',
    }),
    ['seated', 'discussion', 'kiss']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'duo-seated-kiss',
      displayName: '💋 Câlin & Baiser Assis',
      prefix: 'a2a',
      category: 'Romance',
    }),
    ['seated', 'hug', 'kiss']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'a2o_cleanUp_dirtyDish_carry_pickUp_low_x',
      prefix: 'a2o',
      category: 'dirtydish',
    }),
    ['cleaning', 'object']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'a2a_bed_wooHoo_bigFinish1_x',
      prefix: 'a2a',
      category: 'bed',
    }),
    ['woohoo']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'a2a_bed_cuddle_asleep_loop1_x',
      prefix: 'a2a',
      category: 'bed',
    }),
    ['hug', 'lying']
  );
});

it('getSims4ClipTags exploite locations pour les scènes importées WickedWhims et mods', () => {
  assert.deepEqual(
    getSims4ClipTags({
      name: 'ww-actor-x',
      displayName: 'Scene on bed · DOUBLE_BED',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['DOUBLE_BED'],
    }),
    ['woohoo', 'lying']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'ww-actor-x',
      displayName: 'Bed-Side Hugging & Kissing (Huge) · DOUBLE_BED',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['DOUBLE_BED'],
    }),
    ['hug', 'kiss', 'woohoo', 'lying']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'ww-actor-x',
      displayName: 'Delicious Boobs (For Huge Butts) · FLOOR',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['FLOOR'],
    }),
    ['woohoo']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'ww-actor-x',
      displayName: 'Pussy Eating · WALL',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['WALL'],
    }),
    ['woohoo']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'ww-actor-x',
      displayName: 'Scene on sofa · SOFA',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['SOFA'],
    }),
    ['seated', 'woohoo']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'dance-hip-hop',
      displayName: 'Steven Studios · Hip Hop Swag · Hip-Hop',
      prefix: 'a',
      category: 'Dance',
      locations: ['Hip-Hop'],
    }),
    ['dance']
  );

  assert.deepEqual(
    getSims4ClipTags({
      name: 'massage-pose-1',
      displayName: 'Pandora · Pose massage 1 · MASSAGETABLE',
      prefix: 'a2a',
      category: 'Massage',
      locations: ['MASSAGETABLE'],
    }),
    ['lying']
  );
});

it('getSims4ClipTags évite les faux positifs connus', () => {
  assert.deepEqual(
    getSims4ClipTags({ name: 'a_fitness_situps_loop_x', prefix: 'a', category: 'situps' }),
    []
  );
  assert.deepEqual(
    getSims4ClipTags({ name: 'a2a_dumpster_diveForThrills_loop1_x', prefix: 'a2a', category: 'dumpster' }),
    []
  );
  assert.deepEqual(
    getSims4ClipTags({ name: 'a2o_piano_play_med_chordAndDanceLowNotes_x', prefix: 'a2o', category: 'piano' }),
    []
  );
  assert.deepEqual(
    getSims4ClipTags({ name: 'a2o_fireplace_warmHands_x', prefix: 'a2o', category: 'fireplace' }),
    []
  );
  assert.deepEqual(
    getSims4ClipTags({ name: 'a2a_mischief_NT_shockingStory_grabbyShock_x', prefix: 'a2a', category: 'mischief' }),
    ['discussion']
  );
  assert.deepEqual(
    getSims4ClipTags({ name: 'a2a_romantic_NT_flirt_pickUpLine_succeed_x', prefix: 'a2a', category: 'romantic' }),
    ['discussion']
  );
  assert.deepEqual(
    getSims4ClipTags({ name: 'a2a_waitStaff_placeOrder_x', prefix: 'a2a', category: 'waitstaff' }),
    []
  );
  assert.deepEqual(
    getSims4ClipTags({ name: 'a2o_massageTable_clean_rub1_x', prefix: 'a2o', category: 'massagetable' }),
    ['cleaning']
  );
});

it('parseCatalogFilterParams et buildClipUrl persistent le paramètre tags', () => {
  assert.deepEqual(parseCatalogFilterParams('?source=EA&category=soc&tags=seated,invalid,discussion,seated'), {
    source: 'EA',
    category: 'soc',
    tags: ['seated', 'discussion'],
  });
  assert.equal(
    buildClipUrl('http://localhost:5173/sims4-comparison.html?clip=foo', 'foo', {
      source: 'all',
      category: 'all',
      tags: ['seated', 'discussion'],
    }),
    '/sims4-comparison.html?clip=foo&tags=seated%2Cdiscussion'
  );
  assert.equal(
    buildClipUrl('http://localhost:5173/sims4-comparison.html?clip=foo&tags=seated', 'foo', {
      tags: [],
    }),
    '/sims4-comparison.html?clip=foo'
  );
});
