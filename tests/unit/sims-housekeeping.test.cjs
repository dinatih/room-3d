const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const simInfo = require('../../src/features/scene/sims4/autonomy/simInfo.ts');
const household = require('../../src/features/scene/sims4/autonomy/household.ts');
const motives = require('../../src/features/scene/sims4/autonomy/motives.ts');
const traits = require('../../src/features/scene/sims4/autonomy/traits.ts');
const scorer = require('../../src/features/scene/sims4/autonomy/autonomyScorer.ts');
const dayReport = require('../../src/features/scene/sims4/autonomy/dayReport.ts');
const { SIMS4_HOUSEHOLD } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');

const life = load('src/features/scene/sims4/autonomy/life.ts', {
  '../interactions/registry': { FRIDGE_PICKUP_TIME: 0.5, interactionResource: () => '', interactionRoute: () => [], interactionTarget: () => ({}) },
  '../objects/definitionManager': { getObjectDefinition: () => undefined },
  '../postures/seating': { eatSeatRoute: () => [] },
  '../routing/obstacles': { furnitureObstacles: new Map() },
  '../../simulationTime': { simulationMinutes: () => 0 },
  './simInfo': simInfo,
  './household': household,
  './motives': motives,
  './traits': traits,
  '../../../sims4-comparison/sims4HouseholdAnimations': {
    isSims4EatAnimation: () => false,
    SIMS4_HOUSEHOLD,
  },
});

it('différencie les seuils de ménage entre Dinatih, les autres Sims neat et les autres Sims', () => {
  assert.equal(household.HOUSEHOLD_CLEANING_LEAD, 'dinatih');
  assert.equal(household.choreThresholdMultiplier('dinatih'), 1);
  assert.equal(household.choreThresholdMultiplier('simsa'), 1.5);
  assert.equal(household.choreThresholdMultiplier('marissa-sim'), 2);
  assert.equal(household.choreThresholdMultiplier('marissa-sim', true), 1);

  assert.equal(household.effectiveChoreThreshold('dishes', 'dinatih'), 4);
  assert.equal(household.effectiveChoreThreshold('dishes', 'simsa'), 6);
  assert.equal(household.effectiveChoreThreshold('dishes', 'marissa-sim'), 8);
  assert.equal(household.effectiveChoreThreshold('dishes', 'marissa-sim', true), 4);

  // Plafonne le seuil de poussière à DUST_MAX pour ne jamais rendre l’aspirateur impossible.
  assert.equal(household.effectiveChoreThreshold('vacuumLiving', 'dinatih'), 60);
  assert.equal(household.effectiveChoreThreshold('vacuumLiving', 'simsa'), 90);
  assert.equal(household.effectiveChoreThreshold('vacuumLiving', 'marissa-sim'), household.DUST_MAX);
  assert.equal(household.effectiveChoreThreshold('vacuumLiving', 'marissa-sim', true), 60);

  const house = household.createHousehold(() => {});
  for (let i = 0; i < 4; i++) house.ate();
  assert.equal(life.cleaningChoreNeeded(house, 'dishes', 'dinatih'), true);
  assert.equal(life.cleaningChoreNeeded(house, 'dishes', 'simsa'), false);
  assert.equal(life.cleaningChoreNeeded(house, 'dishes', 'marissa-sim'), false);
  assert.equal(life.cleaningChoreNeeded(house, 'dishes', 'marissa-sim', true), true);

  house.ate();
  house.ate();
  assert.equal(life.cleaningChoreNeeded(house, 'dishes', 'simsa'), true);
  assert.equal(life.cleaningChoreNeeded(house, 'dishes', 'marissa-sim'), false);
});

it('donne une choreAdvertisement dédiée prioritaire pour Dinatih sans écraser les besoins critiques', () => {
  const calmNeeds = { bladder: 60, hunger: 40, energy: 60, fun: 40, social: 40, hygiene: 60 };
  const dirt = { dirt: 4, threshold: 4 };
  const leadAd = scorer.choreAdvertisement('dishes', 'dinatih', dirt);
  const neatAd = scorer.choreAdvertisement('dishes', 'simsa', { dirt: 6, threshold: 4 });
  const otherAd = scorer.choreAdvertisement('dishes', 'marissa-sim', { dirt: 8, threshold: 4 });

  const leadScore = scorer.scoreAutonomyCandidate({ id: 'dishes', advertisement: leadAd }, calmNeeds, 'fine', undefined, 'dinatih').score;
  const danceScore = scorer.scoreAutonomyCandidate({ id: 'dance' }, calmNeeds, 'fine', undefined, 'dinatih').score;
  const neatScore = scorer.scoreAutonomyCandidate({ id: 'dishes', advertisement: neatAd }, calmNeeds, 'fine', undefined, 'simsa').score;
  const otherScore = scorer.scoreAutonomyCandidate({ id: 'dishes', advertisement: otherAd }, calmNeeds, 'fine', undefined, 'marissa-sim').score;

  assert.ok(leadScore > danceScore, `Dinatih devrait préférer le ménage (${leadScore}) à la danse (${danceScore})`);
  assert.ok(leadScore > neatScore, `Dinatih (${leadScore}) devrait primer sur un autre Sim neat (${neatScore})`);
  assert.ok(leadScore > otherScore, `Dinatih (${leadScore}) devrait primer sur un autre Sim (${otherScore})`);

  const urgentNeeds = { ...calmNeeds, bladder: -80 };
  const urgentToilet = scorer.scoreAutonomyCandidate({ id: 'toilet' }, urgentNeeds, 'uncomfortable', undefined, 'dinatih').score;
  const urgentChore = scorer.scoreAutonomyCandidate({ id: 'dishes', advertisement: leadAd }, urgentNeeds, 'uncomfortable', undefined, 'dinatih').score;
  assert.ok(urgentToilet > urgentChore, `Un besoin urgent (${urgentToilet}) doit rester prioritaire sur le ménage (${urgentChore})`);
});

it('retourne la tâche nettoyée et comptabilise la part de ménage par Sim dans le bilan journalier', () => {
  const house = household.createHousehold(() => {});
  house.ate();
  house.addDust('living', 70);

  assert.equal(life.observeSimsCleaning(house, SIMS4_HOUSEHOLD.dishes.at(-1), 'wash-dishes'), 'dishes');
  assert.equal(life.observeSimsCleaning(house, SIMS4_HOUSEHOLD.dishes.at(-1), 'wash-dishes'), undefined);
  assert.equal(life.observeSimsCleaning(house, SIMS4_HOUSEHOLD.vacuum.at(-1), undefined, 'living'), 'vacuumLiving');
  assert.equal(life.observeSimsCleaning(house, SIMS4_HOUSEHOLD.vacuum.at(-1), undefined, 'living'), undefined);

  const report = dayReport.collectSimsDayReport(0, 0);
  report.log({ category: 'life', action: 'sims_chore_cleaned', actors: ['dinatih'] });
  report.log({ category: 'life', action: 'sims_chore_cleaned', actors: ['dinatih'] });
  report.log({ category: 'life', action: 'sims_chore_cleaned', actors: ['dinatih'] });
  report.log({ category: 'life', action: 'sims_chore_cleaned', actors: ['simsa'] });
  const snapshot = report.sample(10, {});
  assert.deepEqual(snapshot.cleanings, { dinatih: 3, simsa: 1 });
});
