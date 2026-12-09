const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const root = '../../src/features/scene/character/';
const simsToilet = require(root + 'simsToilet.ts');
const simulationTime = require('../../src/features/scene/simulationTime.ts');
const {
  BOWEL_MAX_INTERVAL,
  BOWEL_MIN_INTERVAL,
  BOWEL_MODE_INTERVAL,
  TOILET_ACTION_SCALE,
  TOILET_BOWEL_MAX_DURATION,
  TOILET_BOWEL_MIN_DURATION,
  TOILET_NEED_PERIOD,
  TOILET_NEED_THRESHOLD,
  TOILET_URINATION_DURATION,
  VIRTUAL_DAY_SECONDS,
  completeToiletVisit,
  isBowelDue,
  nextToiletDuration,
  resetToiletSchedule,
  sampleBowelInterval,
  sampleDefecationDuration,
  tickToiletSchedule,
} = simsToilet;
const householdAnimations = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const { SIMS4_HOUSEHOLD, SIMS_MEAL_BITES } = householdAnimations;

const { NEEDS, createNeeds, satisfyNeeds, tickNeeds } = load('src/features/scene/character/simsaLife.ts', {
  '../ai/occupancyManager': { OccupancyManager: { isSlotOccupied: () => false } },
  '../ai/navigation/obstacles': { furnitureObstacles: new Map() },
  '../simsDining': { SIMS_TABLE_IDS: [], SIMS_TABLES: {} },
  '../simulationTime': simulationTime,
  '../../sims4-comparison/sims4HouseholdAnimations': householdAnimations,
  './simsaHygiene': {},
  './simsProfiles': require(root + 'simsProfiles.ts'),
  './simsHousehold': require(root + 'simsHousehold.ts'),
  './simsToilet': simsToilet,
});

it('fait évoluer les besoins et le délai des toilettes de la même façon à ×1 et ×10', () => {
  const { useSimulationTime, sleepRestRecovery } = simulationTime;
  const savedSpeed = useSimulationTime.getState().speed;
  const actor = 'simsa';
  const after = (speed, realSeconds) => {
    resetToiletSchedule(actor);
    useSimulationTime.setState({ speed });
    const needs = createNeeds(actor);
    tickNeeds(needs, realSeconds, true, sleepRestRecovery(realSeconds), actor);
    return { needs, bowelDueIn: simsToilet.bowelTimeRemaining(actor) };
  };
  try {
    assert.deepEqual(after(10, 3), after(1, 30));
  } finally {
    useSimulationTime.setState({ speed: savedSpeed });
    resetToiletSchedule(actor);
  }
});

const { createHygienePlayback, hygieneRoute } = load('src/features/scene/character/simsaHygiene.ts', {
  three: require('three'),
  '../ai/occupancyManager': { OccupancyManager: { isSlotOccupied: () => false } },
  '../ai/navigation/obstacles': { furnitureObstacles: new Map([['wc', { owner: 'toilet' }]]) },
  '../ai/smartObjectRegistry': {
    buildSmartObjectInstructionSequence: () => [
      { type: 'MOVE_TO', smartObjectId: 'toilet', slotId: 'use' },
      { type: 'USE_OBJECT', smartObjectId: 'toilet', slotId: 'use', duration: TOILET_URINATION_DURATION },
      { type: 'USE_OBJECT', smartObjectId: 'toilet', slotId: 'flush', duration: 2 },
      { type: 'USE_OBJECT', smartObjectId: 'vasque-sdb', slotId: 'wash-hands' },
    ],
    getSmartObject: () => undefined,
  },
  '../../sims4-comparison/sims4HouseholdAnimations': householdAnimations,
  '../../sims4-comparison/sims4LoungeDrinks': { LOUNGE_DRINK_SEQUENCES: [] },
  './simsProfiles': require(root + 'simsProfiles.ts'),
  './simsFurnitureQueue': { SIMS_KITCHEN_RESOURCE: 'kitchen' },
  '../store/useSceneStore': { useSceneStore: { getState: () => ({ triggerAction() {} }) } },
  '../items/Fridge': { FRIDGE_DOOR_DURATION: 1 },
  '../items/NinjaSP101': { NINJA_DOOR_DURATION: 1 },
  './simsToilet': simsToilet,
});

it('ralentit l’évolution du besoin Toilette pour rester entre 4 et 8 passages par jour virtuel', () => {
  resetToiletSchedule();
  assert.equal(NEEDS.toilet.period, TOILET_NEED_PERIOD);
  assert.equal(TOILET_NEED_PERIOD, 180);

  const needs = createNeeds('sims-native');
  needs.toilet = 0;

  // Simuler 1 journée virtuelle (720 s : 16 h éveillé + 8 h endormi à 0,5x)
  let visits = 0;
  for (let s = 0; s < VIRTUAL_DAY_SECONDS; s++) {
    const sleeping = s >= 480;
    tickNeeds(needs, 1, sleeping, sleeping ? 0.01 : undefined);
    if (needs.toilet >= TOILET_NEED_THRESHOLD) {
      visits++;
      satisfyNeeds(needs, SIMS4_HOUSEHOLD.flush[0]);
    }
  }
  assert.ok(visits >= 4 && visits <= 8, `Attendu 4 à 8 passages/jour, obtenu ${visits}`);

  // Vérifier que le sommeil réduit bien de moitié l'évolution de la vessie
  const awake = createNeeds('simsa');
  const asleep = createNeeds('simsa');
  awake.toilet = 0;
  asleep.toilet = 0;
  tickNeeds(awake, 60, false);
  tickNeeds(asleep, 60, true, 0.1);
  assert.equal(Math.round((awake.toilet / asleep.toilet) * 100) / 100, 2);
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
  assert.equal(TOILET_ACTION_SCALE, 1 / 120);
  assert.equal(TOILET_URINATION_DURATION, 0.175);
  assert.equal(TOILET_BOWEL_MIN_DURATION, 0.5);
  assert.equal(TOILET_BOWEL_MAX_DURATION, 2.5);
  assert.equal(sampleDefecationDuration(() => 0), TOILET_BOWEL_MIN_DURATION);
  assert.equal(sampleDefecationDuration(() => 0.5), (TOILET_BOWEL_MIN_DURATION + TOILET_BOWEL_MAX_DURATION) / 2);
  assert.equal(sampleDefecationDuration(() => 1), TOILET_BOWEL_MAX_DURATION);

  // Uriner : bowelDueIn pas encore écoulé -> 0,175 s et ne réinitialise pas le compteur de selle
  const actor = 'simsa';
  const urineRoute = hygieneRoute('toilet', actor, true);
  const urineUse = urineRoute.find(step => step.type === 'USE_OBJECT' && step.slotId === 'use');
  assert.equal(urineUse.duration, TOILET_URINATION_DURATION);
  assert.equal(isBowelDue(actor), false);

  // Déclencher une selle (360 s initiaux pour simsa)
  const needs = createNeeds(actor);
  needs.toilet = 0;
  tickNeeds(needs, 360, false, undefined, actor);
  assert.equal(isBowelDue(actor), true);
  assert.ok(needs.toilet >= TOILET_NEED_THRESHOLD);

  const bowelRoute = hygieneRoute('toilet', actor, true);
  const bowelUse = bowelRoute.find(step => step.type === 'USE_OBJECT' && step.slotId === 'use');
  assert.ok(bowelUse.duration >= TOILET_BOWEL_MIN_DURATION && bowelUse.duration <= TOILET_BOWEL_MAX_DURATION);

  // Interrompre avant la chasse ne perd pas le besoin d'aller à la selle
  assert.equal(isBowelDue(actor), true);

  // Tirer la chasse puis se laver les mains réinitialise les besoins une seule fois
  satisfyNeeds(needs, SIMS4_HOUSEHOLD.flush[0], actor);
  assert.equal(needs.toilet, 0);
  assert.equal(isBowelDue(actor), false);

  // Le lavage des mains qui suit la chasse garde le nouvel intervalle intact
  tickToiletSchedule(actor, 10);
  satisfyNeeds(needs, SIMS4_HOUSEHOLD.hands[SIMS4_HOUSEHOLD.hands.length - 1], actor);
  assert.equal(nextToiletDuration(actor), TOILET_URINATION_DURATION);
  completeToiletVisit(actor);
});

it('répète le geste central du brossage et les bouchées du repas solo avec le mixer Three.js', () => {
  const { AnimationClip, AnimationMixer, Object3D } = require('three');
  const mixer = new AnimationMixer(new Object3D());
  const clips = [...new Set(Object.values(SIMS4_HOUSEHOLD).flat())].map(name => new AnimationClip(name, 2, []));
  const playback = createHygienePlayback(mixer, clips);
  const [start, brush, stop] = SIMS4_HOUSEHOLD.teeth;

  playback.sample(start).action.reset().play();
  mixer.update(2);
  const brushing = playback.sample(start);
  assert.equal(brushing.action.getClip().name, brush);
  assert.equal(brushing.final, false);
  brushing.action.reset().play();
  mixer.update(18.5);
  assert.equal(playback.sample(start).action, brushing.action);
  mixer.update(1.5);
  const ending = playback.sample(start);
  assert.equal(ending.action.getClip().name, stop);
  assert(ending.final);

  const eating = playback.sample(SIMS4_HOUSEHOLD.eat[0]).action.reset().play();
  mixer.update(2 * SIMS_MEAL_BITES - 0.5);
  assert.equal(eating.time, 1.5);
  mixer.update(0.5);
  assert.equal(eating.time, 2);
  assert(eating.paused);
});
