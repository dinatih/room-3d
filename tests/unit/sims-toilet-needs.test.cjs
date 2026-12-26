const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const root = '../../src/features/scene/sims4/';
const simsToilet = require(root + 'postures/toilet.ts');
const simulationTime = require('../../src/features/scene/simulationTime.ts');
const {
  BOWEL_MAX_INTERVAL,
  BOWEL_MIN_INTERVAL,
  BOWEL_MODE_INTERVAL,
  TOILET_ACTION_SCALE,
  TOILET_BOWEL_MAX_DURATION,
  TOILET_BOWEL_MIN_DURATION,
  TOILET_NEED_PERIOD,
  BLADDER_NEED_THRESHOLD,
  TOILET_URINATION_DURATION,
  completeToiletVisit,
  isBowelDue,
  nextToiletDuration,
  resetToiletSchedule,
  restoreToiletSchedule,
  sampleBowelInterval,
  sampleDefecationDuration,
  tickToiletSchedule,
} = simsToilet;
const householdAnimations = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const { SIMS4_HOUSEHOLD, SIMS4_LOUNGE_VARIATIONS, SIMS4_TOILET_TRANSITIONS } = householdAnimations;

const { MOTIVES, createMotives, satisfyMotives, tickMotives } = load('src/features/scene/sims4/autonomy/life.ts', {
  '../reservations/reservationHandler': { ReservationHandler: { isSlotOccupied: () => false, canUseObject: () => true } },
  '../routing/obstacles': { furnitureObstacles: new Map() },
  '../../simsDining': { SIMS_TABLE_IDS: [], SIMS_TABLES: {} },
  '../../simulationTime': simulationTime,
  '../../../sims4-comparison/sims4HouseholdAnimations': householdAnimations,
  '../interactions/registry': {},
  './simInfo': require(root + 'autonomy/simInfo.ts'),
  './household': require(root + 'autonomy/household.ts'),
  './motives': require(root + 'autonomy/motives.ts'),
  './traits': require(root + 'autonomy/traits.ts'),
  '../postures/toilet': simsToilet,
});

it('fait évoluer les besoins et le délai des toilettes de la même façon à ×1 et ×10', () => {
  const { useSimulationTime, sleepRestRecovery } = simulationTime;
  const savedSpeed = useSimulationTime.getState().speed;
  const actor = 'simsa';
  const after = (speed, realSeconds) => {
    resetToiletSchedule(actor);
    useSimulationTime.setState({ speed });
    const needs = createMotives(actor);
    tickMotives(needs, realSeconds, true, sleepRestRecovery(realSeconds), actor);
    return { needs, bowelDueIn: simsToilet.bowelTimeRemaining(actor) };
  };
  try {
    assert.deepEqual(after(10, 3), after(1, 30));
    const needs = createMotives(actor);
    restoreToiletSchedule(actor, 100);
    tickMotives(needs, 30, false, undefined, actor);
    assert.equal(simsToilet.bowelTimeRemaining(actor), 90);
    assert.equal(needs.hunger, createMotives(actor).hunger - (10 * 200) / MOTIVES.hunger.period);
  } finally {
    useSimulationTime.setState({ speed: savedSpeed });
    resetToiletSchedule(actor);
  }
});

const { interactionRoute } = load('src/features/scene/sims4/interactions/registry.ts', {
  '../../animations/postureTransition': require('../../src/features/scene/animations/postureTransition.ts'),
  '../../simulationTime': require('../../src/features/scene/simulationTime.ts'),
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
  '../../../sims4-comparison/sims4LoungeDrinks': { LOUNGE_DRINK_SEQUENCES: [] },
  '../autonomy/simInfo': require(root + 'autonomy/simInfo.ts'),
  '../reservations/furnitureQueue': { SIMS_KITCHEN_RESOURCE: 'kitchen' },
  '../../store/useSceneStore': { useSceneStore: { getState: () => ({ layers: { neighbors: true }, triggerAction() {} }) } },
  '../../items/Fridge': { FRIDGE_DOOR_DURATION: 1 },
  '../../items/NinjaSP101': { NINJA_DOOR_DURATION: 1 },
  '../../items/Freezer': { FREEZER_DOOR_DURATION: 1 },
  '../../items/toiletAnimation': require('../../src/features/scene/items/toiletAnimation.ts'),
  '../postures/toilet': simsToilet,
  '../postures/seatedAnimations': require(root + 'postures/seatedAnimations.ts'),
});

it('ralentit l’évolution du besoin Toilette pour rester entre 4 et 8 passages par jour virtuel', () => {
  resetToiletSchedule();
  assert.equal(MOTIVES.bladder.period, TOILET_NEED_PERIOD);
  assert.equal(TOILET_NEED_PERIOD, 180);

  const needs = createMotives('simsa');
  needs.bladder = 100;

  // Simuler 36 minutes réelles à ×1, dont 12 minutes de sommeil.
  let visits = 0;
  for (let s = 0; s < 36 * 60; s += 3) {
    const sleeping = s >= 24 * 60;
    tickMotives(needs, 3, sleeping, sleeping ? 0.01 : undefined);
    if (needs.bladder <= BLADDER_NEED_THRESHOLD) {
      visits++;
      satisfyMotives(needs, SIMS4_HOUSEHOLD.flush[0]);
    }
  }
  assert.ok(visits >= 4 && visits <= 8, `Attendu 4 à 8 passages/jour, obtenu ${visits}`);

  // Vérifier que le sommeil réduit bien de moitié l'évolution de la vessie
  const awake = createMotives('simsa');
  const asleep = createMotives('simsa');
  awake.bladder = 100;
  asleep.bladder = 100;
  tickMotives(awake, 60, false);
  tickMotives(asleep, 60, true, 0.1);
  assert.equal(Math.round(((100 - awake.bladder) / (100 - asleep.bladder)) * 100) / 100, 2);
});

it('borne l’intervalle des selles entre 3 fois/jour et 3 fois/semaine autour de 1 fois/jour', () => {
  assert.equal(BOWEL_MIN_INTERVAL, 240);
  assert.equal(BOWEL_MODE_INTERVAL, 720);
  assert.equal(BOWEL_MAX_INTERVAL, 1680);

  assert.equal(sampleBowelInterval(() => 0), BOWEL_MIN_INTERVAL);
  assert.equal(sampleBowelInterval(() => 1), BOWEL_MAX_INTERVAL);
  const split = (BOWEL_MODE_INTERVAL - BOWEL_MIN_INTERVAL) / (BOWEL_MAX_INTERVAL - BOWEL_MIN_INTERVAL);
  assert.ok(Math.abs(sampleBowelInterval(() => split) - BOWEL_MODE_INTERVAL) < 1e-9);

  for (let i = 0; i <= 10; i++) {
    const interval = sampleBowelInterval(() => i / 10);
    assert.ok(interval >= BOWEL_MIN_INTERVAL && interval <= BOWEL_MAX_INTERVAL);
  }
});

it('adapte les durées réelles (21 s pour uriner, 1 à 5 min pour la selle) à l’échelle virtuelle', () => {
  resetToiletSchedule();
  assert.equal(TOILET_ACTION_SCALE, 1 / 40);
  assert.equal(TOILET_URINATION_DURATION, 0.525);
  assert.equal(TOILET_BOWEL_MIN_DURATION, 1.5);
  assert.equal(TOILET_BOWEL_MAX_DURATION, 7.5);
  assert.equal(sampleDefecationDuration(() => 0), TOILET_BOWEL_MIN_DURATION);
  assert.equal(sampleDefecationDuration(() => 0.5), (TOILET_BOWEL_MIN_DURATION + TOILET_BOWEL_MAX_DURATION) / 2);
  assert.equal(sampleDefecationDuration(() => 1), TOILET_BOWEL_MAX_DURATION);

  // Le délai des selles reste actif pendant la miction.
  const actor = 'simsa';
  const urineRoute = interactionRoute('toilet', actor, true);
  const urineUse = urineRoute.find(step => step.type === 'USE_OBJECT' && step.slotId === 'use');
  assert.equal(urineUse.duration, TOILET_URINATION_DURATION);
  assert.deepEqual(urineRoute.slice(-2).map(step => [step.slotId, step.animation, step.waitForAnimation]), [
    ['flush', SIMS4_HOUSEHOLD.flush[0], true],
    ['wash-hands', SIMS4_HOUSEHOLD.hands[0], true],
  ]);
  assert.equal(urineRoute.at(-2).triggerEventKey, 'wc-flush');
  assert.equal(isBowelDue(actor), false);

  // Déclencher une selle après 18 minutes réelles (12 heures virtuelles).
  const needs = createMotives(actor);
  needs.bladder = 100;
  tickMotives(needs, 18 * 60, false, undefined, actor);
  assert.equal(isBowelDue(actor), true);
  assert.ok(needs.bladder <= BLADDER_NEED_THRESHOLD);

  const bowelRoute = interactionRoute('toilet', actor, true);
  const bowelUse = bowelRoute.find(step => step.type === 'USE_OBJECT' && step.slotId === 'use');
  assert.ok(bowelUse.duration >= TOILET_BOWEL_MIN_DURATION && bowelUse.duration <= TOILET_BOWEL_MAX_DURATION);

  // Interrompre avant la chasse ne perd pas le besoin d'aller à la selle
  assert.equal(isBowelDue(actor), true);

  // Tirer la chasse puis se laver les mains réinitialise les besoins une seule fois
  satisfyMotives(needs, SIMS4_HOUSEHOLD.flush[0], actor);
  assert.equal(needs.bladder, 100);
  assert.equal(isBowelDue(actor), false);

  // Le lavage des mains qui suit la chasse garde le nouvel intervalle intact
  tickToiletSchedule(actor, 10);
  satisfyMotives(needs, SIMS4_HOUSEHOLD.hands[SIMS4_HOUSEHOLD.hands.length - 1], actor);
  assert.equal(nextToiletDuration(actor), TOILET_URINATION_DURATION);
  completeToiletVisit(actor);
});

it('anime Dinatih debout pour uriner et assis pour aller à la selle', () => {
  const actor = 'dinatih';
  try {
    resetToiletSchedule(actor);
    const visit = () => interactionRoute('toilet', actor, false).find(step =>
      step.type === 'USE_OBJECT' && step.objectId === 'toilet');
    const standing = visit();
    assert.equal(standing.slotId, 'use-standing');
    assert.equal(standing.animation, SIMS4_HOUSEHOLD.toiletStanding[0]);
    assert.equal(standing.duration, TOILET_URINATION_DURATION);

    restoreToiletSchedule(actor, 0);
    const seated = visit();
    assert.equal(seated.slotId, 'use');
    assert.equal(seated.animation, SIMS4_HOUSEHOLD.toilet[0]);
  } finally {
    resetToiletSchedule(actor);
  }
});
