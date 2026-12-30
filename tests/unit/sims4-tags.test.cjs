const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const {
  SIMS4_TAG_ORDER,
  buildSims4ClipTagMap,
  countSims4Tags,
  getSims4ClipTags,
  isSims4TagId,
} = require('../../src/features/sims4-comparison/sims4Tags.ts');
const {
  buildClipUrl,
  parseCatalogFilterParams,
} = require('../../src/features/sims4-comparison/sims4UrlClip.ts');

it('isSims4TagId reconnaît tous les tags publics sans doublon', () => {
  assert.equal(new Set(SIMS4_TAG_ORDER).size, SIMS4_TAG_ORDER.length);
  for (const tag of ['standing', 'seated', 'bathroom_sink', 'kitchen_sink', 'hottub']) assert.ok(SIMS4_TAG_ORDER.includes(tag));
  for (const tag of SIMS4_TAG_ORDER) {
    assert.equal(isSims4TagId(tag), true);
  }
  assert.equal(isSims4TagId('unknown'), false);
  assert.equal(isSims4TagId(''), false);
});

it('regroupe les variantes de flirt des noms de clips, des acteurs et des titres', () => {
  const clip = { name: 'a2a_romantic_NT_flirt_blowKiss_fail_x', prefix: 'a2a', category: 'romantic' };
  const names = [clip.name, 'a2a_NT_textMsg_send_flirty_x', 'a2o_stereo_dance_sideToSide_mFlirt_x'];
  for (const name of names) assert.ok(getSims4ClipTags({ ...clip, name }).includes('flirt'));

  const neutral = { ...clip, name: 'a2a_romantic_chat_x' };
  assert.ok(getSims4ClipTags({ ...neutral, actorClipNames: [clip.name] }).includes('flirt'));
  assert.ok(getSims4ClipTags({ ...neutral, displayName: 'Flirting at the bar' }).includes('flirt'));
  assert.ok(!getSims4ClipTags(neutral).includes('flirt'));
  assert.ok(!getSims4ClipTags({ ...neutral, name: 'a_CAS_trait_unflirty_x' }).includes('flirt'));
});

it('identifie une posture debout et distingue les assises', () => {
  const standing = { name: 'a2a_pairedDancing_chat_and_listen_01_x', prefix: 'a2a', category: 'paireddancing' };
  const seated = { name: 'a2a_soc_chat_friendly_loop1_seated_x', prefix: 'a2a', category: 'soc' };
  assert.deepEqual(getSims4ClipTags(standing), ['standing', 'discussion', 'dance']);
  assert.deepEqual(getSims4ClipTags(seated), ['seated', 'discussion']);
});

it('combine 1S et Danse pour les solos avec ou sans objet', () => {
  const solo = { name: 'solo-dance', prefix: 'a', category: 'Dance', actorClipNames: ['solo-dance', 'solo-alias'] };
  const soloWithObject = { name: 'a2o_stereo_dance_x', prefix: 'a2o', category: 'stereo' };
  const duo = { name: 'a2a_pairedDancing_loop_x', prefix: 'a2a', category: 'paireddancing' };
  const unpairedRole = { ...duo, name: 'a2a_pairedDancing_start_x' };
  const otherSolo = { name: 'a_walk_loop_x', prefix: 'a', category: 'walk' };
  const clips = [solo, soloWithObject, duo, unpairedRole, otherSolo];
  const tags = buildSims4ClipTagMap(clips, clip => ({
    hasPartner: clip === duo,
    objectCount: Number(clip === soloWithObject),
  }));
  assert.deepEqual(clips.filter(clip => tags.get(clip).includes('sim1')), [solo, soloWithObject, otherSolo]);
  assert.ok(tags.get(soloWithObject).includes('sim1_obj1'));
  assert.equal(countSims4Tags(clips, tags, ['dance']).sim1, 2);
  assert.equal(countSims4Tags(clips, tags, ['sim1']).dance, 2);
});

const tagsWithoutDefaultStance = clip => getSims4ClipTags(clip).filter(tag => tag !== 'standing');

it('getSims4ClipTags attribue plusieurs tags quand pertinent', () => {
  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_soc_chat_friendly_loop1_seated_x',
      prefix: 'a2a',
      category: 'soc',
    }),
    ['seated', 'discussion']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_pairedDancing_chat_and_listen_01_x',
      prefix: 'a2a',
      category: 'paireddancing',
    }),
    ['discussion', 'dance']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_plate_carry_putDown_high_seated_x',
      prefix: 'a2o',
      category: 'plate',
    }),
    ['seated', 'meal', 'object', 'daily_life']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_actingGig_hug_riskySuccess_x',
      prefix: 'a2a',
      category: 'actinggig',
    }),
    ['hug', 'succeed']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_hairAndMakeupChair_hairFail_x',
      prefix: 'a2a',
      category: 'hairandmakeupchair',
    }),
    ['seated', 'hair', 'fail']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_romantic_T_kiss_seated_x',
      prefix: 'a2a',
      category: 'romantic',
    }),
    ['seated', 'discussion', 'kiss']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'duo-seated-kiss',
      displayName: '💋 Câlin & Baiser Assis',
      prefix: 'a2a',
      category: 'Romance',
    }),
    ['seated', 'hug', 'kiss']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_cleanUp_dirtyDish_carry_pickUp_low_x',
      prefix: 'a2o',
      category: 'dirtydish',
    }),
    ['cleaning', 'object']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_bed_wooHoo_bigFinish1_x',
      prefix: 'a2a',
      category: 'bed',
    }),
    ['woohoo']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_bed_cuddle_asleep_loop1_x',
      prefix: 'a2a',
      category: 'bed',
    }),
    ['hug', 'lying', 'daily_life']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_soccerBall_x2y_loop_01_x',
      prefix: 'a2a',
      category: 'soccerball',
    }),
    ['sport', 'football']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_freeWeights_bicepCurl_x',
      prefix: 'a2o',
      category: 'freeweights',
    }),
    ['fitness']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_hairAndMakeupChair_hair_blowDryer_x',
      prefix: 'a2a',
      category: 'hairandmakeupchair',
    }),
    ['seated', 'hair']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_vanityTable_applyMakeUp_lipstick_seated_x',
      prefix: 'a2o',
      category: 'vanitytable',
    }),
    ['seated', 'beauty', 'daily_life']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_wardrobeFittingPedestal_clothesChange_x',
      prefix: 'a2a',
      category: 'wardrobefittingpedestal',
    }),
    ['dressing']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_bar_giveDrink_drinkStemmed_seated_y',
      prefix: 'a2a',
      category: 'bar',
    }),
    ['seated', 'drink']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_entertainer_T3_react_succeed_laughPoint_seated_x',
      prefix: 'a2a',
      category: 'entertainer',
    }),
    ['seated', 'reaction_positive', 'smile', 'succeed']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a_react_angry_exhaleShakeHead_seated_x',
      prefix: 'a',
      category: 'react',
    }),
    ['seated', 'reaction_negative']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_catWand_carry_pickUp_low_x',
      prefix: 'a2o',
      category: 'catwand',
    }),
    ['object', 'pet']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_bird_soc_NT_singToBirds_success_x',
      prefix: 'a2o',
      category: 'bird',
    }),
    ['succeed', 'bird']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_showerTub_woohoo_getIn_x',
      prefix: 'a2a',
      category: 'showertub',
    }),
    ['woohoo', 'shower', 'bathtub']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_bowl_eat_x',
      prefix: 'a2o',
      category: 'bowl',
    }),
    ['meal', 'daily_life']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_repair_plumbing_toilet_loop_x',
      prefix: 'a2o',
      category: 'repair',
    }),
    ['daily_life', 'toilet', 'diy']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_sink_brushTeeth_loop_mild_x',
      prefix: 'a2o',
      category: 'sink',
    }),
    ['daily_life', 'bathroom_sink']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_sink_plate_washDishes_start_x',
      prefix: 'a2o',
      category: 'sink',
    }),
    ['cleaning', 'daily_life', 'kitchen_sink']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_sink_clean_scrubLoop01_x',
      prefix: 'a2o',
      category: 'sink',
    }),
    ['cleaning', 'daily_life', 'bathroom_sink', 'kitchen_sink']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_cuttingBoard_chop_x',
      prefix: 'a2o',
      category: 'cuttingboard',
    }),
    ['cooking']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_computer_idle_breathLoop_x',
      prefix: 'a2o',
      category: 'computer',
    }),
    ['daily_life', 'laptop']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_phone_SwipeFinger_seated_x',
      prefix: 'a2o',
      category: 'phone',
    }),
    ['seated', 'discussion', 'daily_life', 'phone']
  );
});

it('getSims4ClipTags exploite locations pour les scènes importées WickedWhims et mods', () => {
  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'ww-actor-x',
      displayName: 'Scene on bed · DOUBLE_BED',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['DOUBLE_BED'],
    }),
    ['woohoo', 'lying']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'ww-actor-x',
      displayName: 'Bed-Side Hugging & Kissing (Huge) · DOUBLE_BED',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['DOUBLE_BED'],
    }),
    ['hug', 'kiss', 'woohoo', 'lying']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'ww-actor-x',
      displayName: 'Delicious Boobs (For Huge Butts) · FLOOR',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['FLOOR'],
    }),
    ['woohoo']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'ww-actor-x',
      displayName: 'Pussy Eating · WALL',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['WALL'],
    }),
    ['woohoo']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'ww-actor-x',
      displayName: 'Scene on sofa · SOFA',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['SOFA'],
    }),
    ['seated', 'woohoo']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'ww-actor-x',
      displayName: 'Shower Together · SHOWER',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['SHOWER'],
    }),
    ['woohoo', 'shower']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_fabricator_make_x',
      prefix: 'a2o',
      category: 'fabricator',
    }),
    ['diy']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_cellDoor_lockSuspect_x',
      prefix: 'a2a',
      category: 'celldoor',
    }),
    []
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'ww-actor-x',
      displayName: 'Spanking Joy · Happy Facial · CHAIR_LIVING',
      prefix: 'a2a',
      category: 'WickedWhims',
      locations: ['CHAIR_LIVING'],
    }),
    ['seated', 'woohoo']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'dance-hip-hop',
      displayName: 'Steven Studios · Hip Hop Swag · Hip-Hop',
      prefix: 'a',
      category: 'Dance',
      locations: ['Hip-Hop'],
    }),
    ['locomotion', 'dance']
  );

  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'massage-pose-1',
      displayName: 'Pandora · Pose massage 1 · MASSAGETABLE',
      prefix: 'a2a',
      category: 'Massage',
      locations: ['MASSAGETABLE'],
    }),
    ['lying', 'massage']
  );
});

it('getSims4ClipTags évite les faux positifs connus', () => {
  assert.deepEqual(
    tagsWithoutDefaultStance({ name: 'a_fitness_situps_loop_x', prefix: 'a', category: 'situps' }),
    ['fitness']
  );
  assert.deepEqual(
    tagsWithoutDefaultStance({ name: 'a2a_dumpster_diveForThrills_loop1_x', prefix: 'a2a', category: 'dumpster' }),
    []
  );
  assert.deepEqual(
    tagsWithoutDefaultStance({ name: 'a2o_piano_play_med_chordAndDanceLowNotes_x', prefix: 'a2o', category: 'piano' }),
    []
  );
  assert.deepEqual(
    tagsWithoutDefaultStance({ name: 'a2o_fireplace_warmHands_x', prefix: 'a2o', category: 'fireplace' }),
    []
  );
  assert.deepEqual(
    tagsWithoutDefaultStance({ name: 'a2a_mischief_NT_shockingStory_grabbyShock_x', prefix: 'a2a', category: 'mischief' }),
    ['discussion']
  );
  assert.deepEqual(
    tagsWithoutDefaultStance({ name: 'a2a_romantic_NT_flirt_pickUpLine_succeed_x', prefix: 'a2a', category: 'romantic' }),
    ['discussion', 'flirt', 'succeed']
  );
  assert.deepEqual(
    tagsWithoutDefaultStance({ name: 'a2a_waitStaff_placeOrder_x', prefix: 'a2a', category: 'waitstaff' }),
    []
  );
  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_massageTable_clean_rub1_x',
      prefix: 'a2o',
      category: 'massagetable',
    }),
    ['cleaning']
  );
  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2o_fruitPunchFountain_fill_x',
      prefix: 'a2o',
      category: 'fruitpunchfountain',
    }),
    []
  );
  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_bed_pillowFight_fail_x',
      prefix: 'a2a',
      category: 'bed',
    }),
    ['daily_life', 'fail']
  );
  assert.deepEqual(
    tagsWithoutDefaultStance({
      name: 'a2a_mischief_NT_scaryStory_monsterAttacks_x',
      prefix: 'a2a',
      category: 'mischief',
    }),
    ['discussion']
  );
});

it('getSims4ClipTags attribue le tag combat aux scènes Miley, Mixamo et EA', () => {
  assert.equal(
    tagsWithoutDefaultStance({
      name: 'miley-armature-f2-attack-straight-punch02',
      displayName: '🥊 F2',
      prefix: 'a2a',
      category: 'Combat',
      actorClipNames: ['f2', 'miley-armature-f2-attack-straight-punch02', 'miley-armature-f2-fall-to-ground-face-up01'],
    }).includes('combat'),
    true
  );
  assert.equal(
    tagsWithoutDefaultStance({
      name: 'best-double-leg-takedown-attacker',
      displayName: '🤼 Double Leg Takedown',
      prefix: 'a2a',
      category: 'Combat',
      actorClipNames: ['double_leg_takedown', 'best-double-leg-takedown-attacker', 'best-double-leg-takedown-victim'],
    }).includes('combat'),
    true
  );
  assert.equal(
    tagsWithoutDefaultStance({
      name: 'a2a_mischief_T_fisticuffs_headLock_x',
      prefix: 'a2a',
      category: 'mischief',
    }).includes('combat'),
    true
  );
  assert.equal(
    tagsWithoutDefaultStance({
      name: 'a2a_actingGig_fight_riskySuccess_headLock_x',
      prefix: 'a2a',
      category: 'actinggig',
    }).includes('combat'),
    true
  );
  assert.equal(
    tagsWithoutDefaultStance({
      name: 'a2o_punchingBag_leftJab_x',
      prefix: 'a2o',
      category: 'punchingbag',
    }).includes('combat'),
    true
  );
});

it('parseCatalogFilterParams et buildClipUrl persistent les paramètres tags et search', () => {
  assert.deepEqual(parseCatalogFilterParams('?source=EA&category=soc&tags=sim1,invalid,dance,sim1&search=%20hug%20kiss%20'), {
    source: 'EA',
    category: 'soc',
    partner: null,
    objectsMode: 'sims4',
    tags: ['sim1', 'dance'],
    search: 'hug kiss',
  });
  assert.equal(
    buildClipUrl('http://localhost:5173/sims4-comparison.html?clip=foo', 'foo', {
      source: 'all',
      category: 'all',
      tags: ['sim1', 'dance'],
      search: ' hug kiss ',
    }),
    '/sims4-comparison.html?clip=foo&tags=sim1%2Cdance&search=hug+kiss'
  );
  assert.equal(
    buildClipUrl('http://localhost:5173/sims4-comparison.html?clip=foo&tags=seated&search=dance', 'foo', {
      tags: [],
      search: '   ',
    }),
    '/sims4-comparison.html?clip=foo'
  );
});
