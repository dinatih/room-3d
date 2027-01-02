const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const root = '../../src/features/scene/sims4/';
const simulationTime = require('../../src/features/scene/simulationTime.ts');
const motives = require(root + 'autonomy/motives.ts');
const {
  COMMODITIES,
  FLEXIBLE_LENGTH_INTERACTIONS,
  MOTIVE_MAX,
  applyPeriodicStatChange,
  shouldExitNaturally,
} = motives;
const householdAnimations = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const { SIMS4_HOUSEHOLD } = householdAnimations;

const { createMotives, satisfyMotives, tickMotives } = load('src/features/scene/sims4/autonomy/life.ts', {
  '../reservations/reservationHandler': { ReservationHandler: { isSlotOccupied: () => false, canUseObject: () => true } },
  '../routing/obstacles': { furnitureObstacles: new Map() },
  '../objects/definitionManager': { getObjectDefinition: () => undefined },
  '../postures/seating': { eatSeatRoute: () => [] },
  '../../simulationTime': simulationTime,
  '../../../sims4-comparison/sims4HouseholdAnimations': householdAnimations,
  '../interactions/registry': {},
  './simInfo': require(root + 'autonomy/simInfo.ts'),
  './household': require(root + 'autonomy/household.ts'),
  './motives': motives,
  './traits': require(root + 'autonomy/traits.ts'),
});

const { createInteractionPlayback, interactionRoute } = load('src/features/scene/sims4/interactions/registry.ts', {
  '../../animations/postureTransition': { fitBathClip: clip => clip, fitShowerTransition: clip => clip },
  three: require('three'),
  '../reservations/reservationHandler': { ReservationHandler: { isSlotOccupied: () => false, canUseObject: () => true } },
  '../routing/obstacles': { furnitureObstacles: new Map([['wc', { owner: 'toilet' }]]) },
  '../objects/definitionManager': {
    getObjectDefinition: id => id === 'toilet' ? { slots: [
      { slotId: 'use' },
      { slotId: 'use-standing', rotY: Math.PI },
      { slotId: 'flush', rotY: Math.PI, duration: 2, triggerEventKey: 'wc-flush', triggerEventValue: true },
    ] } : undefined,
  },
  '../../../sims4-comparison/sims4HouseholdAnimations': householdAnimations,
  '../autonomy/motives': motives,
  '../autonomy/autonomyScorer': { OBJECT_ADVERTISEMENTS: {} },
  './commands': require(root + 'interactions/commands.ts'),
  '../reservations/furnitureQueue': { SIMS_KITCHEN_RESOURCE: 'kitchen' },
  '../../store/useSceneStore': { useSceneStore: { getState: () => ({ layers: { neighbors: true }, triggerAction() {} }) } },
  '../../cameraState': { cameraState: { positions: {} } },
  '../../items/bonfireData': { BONFIRE_OBJECT_ID: 'bonfire' },
  '../../items/Fridge': { FRIDGE_DOOR_DURATION: 1 },
  '../../items/NinjaSP101': { NINJA_DOOR_DURATION: 1 },
  '../../items/Freezer': { FREEZER_DOOR_DURATION: 1 },
  '../../items/toiletAnimation': require('../../src/features/scene/items/toiletAnimation.ts'),
  '../postures/seatingSocial': { SIMS_CHAT_CLIP_LABELS: {}, SIMS_CHAT_POOLS: { tableTalk: {}, tableListen: {} }, SIMS_SEATED_CLIPS: [] },
  '../postures/standingSocial': { SIMS_STANDING_SOCIAL_CLIPS: [] },
  '../postures/socialMood': { pickSimsVariant: pool => pool[0], resolveSimsChatMood: () => 'neutral' },
});

it('fait évoluer les Commodity EA à la même vitesse à ×1 et ×10 (decay_rate par min Sim)', () => {
  const { useSimulationTime, sleepRestRecovery } = simulationTime;
  const savedSpeed = useSimulationTime.getState().speed;
  const actor = 'simsa';
  const after = (speed, realSeconds) => {
    useSimulationTime.setState({ speed });
    const needs = createMotives(actor);
    tickMotives(needs, realSeconds, true, sleepRestRecovery(realSeconds), actor);
    return needs;
  };
  try {
    assert.deepEqual(after(10, 3), after(1, 30));
    const needs = createMotives(actor);
    const startHunger = needs.hunger;
    const startBladder = needs.bladder;
    tickMotives(needs, 30, false, undefined, actor); // 20 min Sim
    assert.ok(Math.abs(needs.hunger - (startHunger - 20 * COMMODITIES.hunger.decayRate)) < 1e-9);
    assert.ok(Math.abs(needs.bladder - (startBladder - 20 * COMMODITIES.bladder.decayRate)) < 1e-9);
  } finally {
    useSimulationTime.setState({ speed: savedSpeed });
  }

  // Vérifie les decay_rate EA exacts extraits de SimulationDeltaBuild0.package
  assert.equal(COMMODITIES.bladder.decayRate, 0.1736);
  assert.equal(COMMODITIES.hygiene.decayRate, 0.0694);
  assert.equal(COMMODITIES.hunger.decayRate, 0.2083);
  assert.equal(COMMODITIES.energy.decayRate, 0.1389);
  assert.equal(COMMODITIES.fun.decayRate, 0.1488);
  assert.equal(COMMODITIES.social.decayRate, 0.0868);

  // Vérifie que le sommeil divise par 2 le decay_rate de motive_Bladder
  const awake = createMotives('simsa');
  const asleep = createMotives('simsa');
  awake.bladder = asleep.bladder = 100;
  tickMotives(awake, 60, false);
  tickMotives(asleep, 60, true, 0.1);
  assert.equal(Math.round(((100 - awake.bladder) / (100 - asleep.bladder)) * 100) / 100, 2);
});

it('pilote toilet-use-sitting/standing en flexible_length EA (periodic_stat_change + min_time)', () => {
  const sitting = FLEXIBLE_LENGTH_INTERACTIONS['toilet-use-sitting'];
  const standing = FLEXIBLE_LENGTH_INTERACTIONS['toilet-use-standing'];
  assert.equal(sitting.id, 14427);
  assert.equal(standing.id, 14428);
  assert.equal(sitting.periodicStatChange.amount, 20);
  assert.equal(sitting.conditionalActions.minTimeMinutes, 2);

  // Depuis -40 -> +100 : 140 / 20 = 7 min Sim (EXIT_NATURALLY)
  const needs = { ...createMotives('simsa'), bladder: -40 };
  applyPeriodicStatChange(needs, sitting, 6);
  assert.equal(needs.bladder, 80);
  assert.equal(shouldExitNaturally(needs, sitting, 6), false);
  applyPeriodicStatChange(needs, sitting, 1);
  assert.equal(needs.bladder, MOTIVE_MAX);
  assert.equal(shouldExitNaturally(needs, sitting, 7), true);

  // Depuis 90 -> +100 : min_time = 2 min Sim respecté
  const almostFull = { ...createMotives('simsa'), bladder: 90 };
  applyPeriodicStatChange(almostFull, sitting, 1);
  assert.equal(almostFull.bladder, MOTIVE_MAX);
  assert.equal(shouldExitNaturally(almostFull, sitting, 1), false);
  assert.equal(shouldExitNaturally(almostFull, sitting, 2), true);
});

it('pilote shower_TakeShower et bathtub_TakeBath en flexible_length EA (propre/sale, rasage, min/max)', () => {
  const shower = FLEXIBLE_LENGTH_INTERACTIONS.shower_TakeShower;
  assert.equal(shower.id, 13950);
  assert.equal(shower.periodicStatChange.amount, 5.6);
  assert.equal(shower.periodicStatChange.dirtyAmount, 4);
  assert.equal(shower.conditionalActions.minTimeMinutes, 5);

  // Douche propre : -40 -> +100 en 25 min Sim
  const cleanNeeds = { ...createMotives('simsa'), hygiene: -40 };
  applyPeriodicStatChange(cleanNeeds, shower, 25, false);
  assert.equal(cleanNeeds.hygiene, MOTIVE_MAX);
  assert.equal(shouldExitNaturally(cleanNeeds, shower, 25), true);
  // Bloqué pendant le rasage (buff_PubertyChanges_CurrentlyShaving_BG)
  assert.equal(shouldExitNaturally(cleanNeeds, shower, 25, true), false);

  // Douche sale : +4 / min Sim
  const dirtyNeeds = { ...createMotives('simsa'), hygiene: -40 };
  applyPeriodicStatChange(dirtyNeeds, shower, 25, true);
  assert.equal(dirtyNeeds.hygiene, 60);
  assert.equal(shouldExitNaturally(dirtyNeeds, shower, 25), false);
  applyPeriodicStatChange(dirtyNeeds, shower, 10, true);
  assert.equal(dirtyNeeds.hygiene, MOTIVE_MAX);
  assert.equal(shouldExitNaturally(dirtyNeeds, shower, 35), true);

  // Bain : +2.22 / min Sim, min_time=20, max_time=60 (ExitCondition_MotiveHygieneBathing 30697)
  const bath = FLEXIBLE_LENGTH_INTERACTIONS.bathtub_TakeBath;
  assert.equal(bath.id, 13084);
  const fullSoon = { ...createMotives('simsa'), hygiene: 90 };
  applyPeriodicStatChange(fullSoon, bath, 10);
  assert.equal(fullSoon.hygiene, MOTIVE_MAX);
  assert.equal(shouldExitNaturally(fullSoon, bath, 10), false);
  assert.equal(shouldExitNaturally(fullSoon, bath, 20), true);
  const veryDirty = { ...createMotives('simsa'), hygiene: -100 };
  applyPeriodicStatChange(veryDirty, bath, 60);
  assert.ok(veryDirty.hygiene < MOTIVE_MAX);
  assert.equal(shouldExitNaturally(veryDirty, bath, 60), true);
});

it('supprime les durées en dur des toilettes et ne force plus les jauges dans satisfyMotives', () => {
  const simsaRoute = interactionRoute('toilet', 'simsa', true);
  const simsaUse = simsaRoute.find(step => step.type === 'USE_OBJECT' && step.slotId === 'use');
  assert.equal(simsaUse.duration, undefined);
  assert.equal(simsaUse.waitForAnimation, true);
  assert.deepEqual(simsaRoute.slice(-2).map(step => [step.slotId, step.animation, step.waitForAnimation]), [
    ['flush', SIMS4_HOUSEHOLD.flush[0], true],
    ['wash-hands', SIMS4_HOUSEHOLD.hands[0], true],
  ]);

  const dinatihRoute = interactionRoute('toilet', 'dinatih', false);
  const dinatihUse = dinatihRoute.find(step => step.type === 'USE_OBJECT' && step.objectId === 'toilet');
  assert.equal(dinatihUse.slotId, 'use-standing');
  assert.equal(dinatihUse.animation, SIMS4_HOUSEHOLD.toiletStanding[0]);
  assert.equal(dinatihUse.duration, undefined);
  assert.equal(dinatihUse.waitForAnimation, true);

  let toiletCount = 0;
  let showerCount = 0;
  let bathCount = 0;
  const house = {
    usedToilet: () => { toiletCount++; },
    usedShower: () => { showerCount++; },
    usedBathtub: () => { bathCount++; },
  };
  const needs = { ...createMotives('simsa'), bladder: 20, hygiene: 30 };
  satisfyMotives(needs, SIMS4_HOUSEHOLD.flush[0], 'simsa', house);
  assert.equal(needs.bladder, 20);
  assert.equal(toiletCount, 1);
  satisfyMotives(needs, SIMS4_HOUSEHOLD.shower[SIMS4_HOUSEHOLD.shower.length - 1], 'simsa', house);
  assert.equal(needs.hygiene, 30);
  assert.equal(showerCount, 1);
  satisfyMotives(needs, SIMS4_HOUSEHOLD.bath[SIMS4_HOUSEHOLD.bath.length - 1], 'simsa', house);
  assert.equal(needs.hygiene, 30);
  assert.equal(bathCount, 1);
});

it('enchaîne start -> pool -> stop en flexible_length dans createInteractionPlayback', () => {
  const { AnimationClip, AnimationMixer, NumberKeyframeTrack, Object3D } = require('three');
  const clipNames = new Set([
    ...Object.values(SIMS4_HOUSEHOLD).flat(),
    ...householdAnimations.SIMS4_SHOWER_SHAVE_SEQUENCES.flat(),
    ...Object.values(householdAnimations.SIMS4_SHAVE_VARIANTS),
    ...householdAnimations.SIMS4_TOILET_SEATED_POOL,
    ...householdAnimations.SIMS4_TOILET_TRANSITIONS,
    ...householdAnimations.SIMS4_BATH_POOL,
    ...householdAnimations.SIMS4_SHOWER_POOL,
    ...householdAnimations.SIMS4_COMPUTER_STAND_POOL,
    ...householdAnimations.SIMS4_EAT_PLATE_POOL,
    ...householdAnimations.SIMS4_VACUUM_LOOPS,
    ...householdAnimations.SIMS4_TEETH_LOOPS,
    ...householdAnimations.SIMS4_CLEAN_SINK_LOOPS,
  ]);
  const clips = [...clipNames].map(name => new AnimationClip(name, 2, [new NumberKeyframeTrack('.position[x]', [0, 2], [0, 0])]));
  const playback = createInteractionPlayback(new AnimationMixer(new Object3D()), clips);
  const needs = { ...createMotives('dinatih'), bladder: -40 };
  const ctx = { hungry: false, traits: [], emotion: 'fine', needs, simMinutes: 0 };

  // toilet-use-standing: boucle tant que bladder < 100 ou elapsed < 2 min Sim, puis exitNow
  // Simule aussi le decay_rate exécuté avant sample() sur chaque frame (régression 99.967 < 100).
  let frame = playback.sample(SIMS4_HOUSEHOLD.toiletStanding[0], undefined, ctx);
  assert.equal(frame.flexibleLength, 'toilet-use-standing');
  assert.equal(frame.exitNow, false);
  ctx.simMinutes = 6;
  needs.bladder -= 6 * COMMODITIES.bladder.decayRate;
  frame = playback.sample(SIMS4_HOUSEHOLD.toiletStanding[0], undefined, ctx);
  assert.equal(frame.exitNow, false);
  ctx.simMinutes = 1.1;
  needs.bladder -= 1.1 * COMMODITIES.bladder.decayRate;
  frame = playback.sample(SIMS4_HOUSEHOLD.toiletStanding[0], undefined, ctx);
  assert.equal(needs.bladder, MOTIVE_MAX);
  assert.equal(frame.exitNow, true);
  assert.equal(frame.final, true);

  // Vérifie le maintien de exitNow même après un tick de décroissance sur la frame suivante
  needs.bladder -= 0.2 * COMMODITIES.bladder.decayRate;
  ctx.simMinutes = 0.2;
  frame = playback.sample(SIMS4_HOUSEHOLD.toiletStanding[0], undefined, ctx);
  assert.equal(needs.bladder, MOTIVE_MAX);
  assert.equal(frame.exitNow, true);

  // shower_TakeShower: start -> pool -> stop quand hygiene >= 100 et elapsed >= 5 min Sim
  const savedRandom = Math.random;
  Math.random = () => 0.99; // évite la séquence de rasage aléatoire pour ce test déterministe
  try {
    needs.hygiene = 90;
    ctx.simMinutes = 0;
    frame = playback.sample(householdAnimations.SIMS4_SHOWER_START, undefined, ctx);
    assert.equal(frame.flexibleLength, 'shower_TakeShower');
    assert.equal(frame.action.getClip().name, householdAnimations.SIMS4_SHOWER_START);
    frame.action.time = frame.action.getClip().duration;
    frame = playback.sample(householdAnimations.SIMS4_SHOWER_START, undefined, ctx);
    assert.ok(householdAnimations.SIMS4_SHOWER_POOL.includes(frame.action.getClip().name));
    assert.equal(frame.final, false);
    ctx.simMinutes = 5.1;
    needs.hygiene -= 5.1 * COMMODITIES.hygiene.decayRate;
    frame.action.time = frame.action.getClip().duration;
    frame = playback.sample(householdAnimations.SIMS4_SHOWER_START, undefined, ctx);
    assert.equal(frame.action.getClip().name, householdAnimations.SIMS4_SHOWER_STOP);
    assert.equal(frame.final, true);
  } finally {
    Math.random = savedRandom;
  }
});

it('remonte légèrement la faim et baisse la vessie après une gorgée de boisson', () => {
  const needs = { ...createMotives('dinatih'), hunger: 10, bladder: 50 };
  satisfyMotives(needs, 'a2o_drinkCupTeaHandle_carry_pickUp_low_x', 'dinatih');
  assert.equal(needs.hunger, 10);
  assert.equal(needs.bladder, 50);

  satisfyMotives(needs, 'a2o_drinkCupTeaHandle_sip_normal_x', 'dinatih');
  assert.equal(needs.hunger, 20);
  assert.equal(needs.bladder, 40);

  satisfyMotives(needs, 'a2o_drinkCupTeaHandle_sip_normal_seated_x', 'dinatih');
  assert.equal(needs.hunger, 30);
  assert.equal(needs.bladder, 30);

  satisfyMotives(needs, 'a2o_drinkBottle_sip_normal_seated_x', 'dinatih');
  assert.equal(needs.hunger, 40);
  assert.equal(needs.bladder, 20);

  satisfyMotives(needs, 'a2o_loungeChair_drinkTumbler_sip_normal_x', 'dinatih');
  assert.equal(needs.hunger, 50);
  assert.equal(needs.bladder, 10);
});
