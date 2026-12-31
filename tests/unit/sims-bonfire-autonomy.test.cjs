const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

const { BONFIRE_OBJECT_ID, BONFIRE_POSITION } = require('../../src/features/scene/items/bonfireData.ts');
const { OBJECT_ADVERTISEMENTS } = require('../../src/features/scene/sims4/autonomy/autonomyScorer.ts');
const { roofHeightAt } = require('../../src/features/scene/building/roofData.ts');
const { isBonfireCommand, SIMS_COMMANDS } = require('../../src/features/scene/sims4/interactions/commands.ts');
const { SIMS4_HOUSEHOLD } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const { clampMotive } = require('../../src/features/scene/sims4/autonomy/motives.ts');
const life = load('src/features/scene/sims4/autonomy/life.ts', {
  '../../../sims4-comparison/sims4HouseholdAnimations': {
    SIMS4_HOUSEHOLD,
    isSims4EatAnimation: () => false,
    isSims4DrinkSipAnimation: () => false,
  },
  './motives': { clampMotive },
}, source => {
  const start = source.indexOf('const BATH_STOP =');
  const end = source.indexOf('const ACTIVITY_NEED:', start);
  return `import { isSims4DrinkSipAnimation, isSims4EatAnimation, SIMS4_HOUSEHOLD } from '../../../sims4-comparison/sims4HouseholdAnimations';
    import { clampMotive } from './motives';
    const FLUSH = SIMS4_HOUSEHOLD.flush[0];
    const MOTIVE_MAX = 100;
    export const recoverMotive = (needs, key, amount) => { needs[key] = clampMotive(needs[key] + amount); };
    ${source.slice(start, end)}`;
});

const OBJECT_DEFS = {
  'bonfire-damien': { id: BONFIRE_OBJECT_ID, category: 'outdoor', position: BONFIRE_POSITION, advertisement: OBJECT_ADVERTISEMENTS['bonfire-damien'] },
  'bathtub-garden': { id: 'bathtub-garden', category: 'hygiene', position: [150, 0, -250], advertisement: OBJECT_ADVERTISEMENTS['bathtub-garden'] },
  toilet: { id: 'toilet', category: 'hygiene', position: [40, 0, 420], advertisement: OBJECT_ADVERTISEMENTS.toilet },
  shower: { id: 'shower', category: 'hygiene', position: [15, 0, 310], advertisement: OBJECT_ADVERTISEMENTS.shower },
  'vasque-sdb': { id: 'vasque-sdb', category: 'hygiene', position: [90, 0, 360], advertisement: OBJECT_ADVERTISEMENTS['vasque-sdb'] },
  'cuisine-group': { id: 'cuisine-group', category: 'surface', position: [100, 0, 120] },
  'desk-bollsidan-2': { id: 'desk-bollsidan-2', category: 'surface', position: [280, 0, 120] },
  fridge: { id: 'fridge', category: 'appliance', position: [60, 0, 120], advertisement: OBJECT_ADVERTISEMENTS.fridge },
  freezer: { id: 'freezer', category: 'appliance', position: [250, 0, 400] },
  'towel-rack-sdb': { id: 'towel-rack-sdb', category: 'hygiene', position: [20, 0, 390] },
  'mixa-bebe': { id: 'mixa-bebe', category: 'hygiene', position: [90, 0, 360] },
};

const storeState = { extraStates: { bonfireLit: true }, layers: { neighbors: true } };
const useSceneStore = { getState: () => storeState };

const registry = load('src/features/scene/sims4/interactions/registry.ts', {
  '../../items/bonfireData': { BONFIRE_OBJECT_ID },
  '../autonomy/autonomyScorer': { OBJECT_ADVERTISEMENTS },
  '../objects/definitionManager': { getObjectDefinition: id => OBJECT_DEFS[id] },
  './commands': { isBonfireCommand },
  '../../store/useSceneStore': { useSceneStore },
  '../reservations/furnitureQueue': { SIMS_KITCHEN_RESOURCE: 'kitchen' },
}, source => {
  const locationsStart = source.indexOf('const LOCATIONS = {');
  const locationsEnd = source.indexOf('export const INTERACTION_CLIPS =', locationsStart);
  const locationsBlock = source.slice(locationsStart, source.indexOf('function shuffleClips', locationsStart));
  const exportedStart = source.indexOf('export type InteractionActivity');
  const exportedEnd = source.indexOf('const INTERACTION_EVENTS:', exportedStart);
  const resourceStart = source.indexOf('export function interactionResource(');
  const resourceEnd = source.indexOf('export function interactionTarget(', resourceStart);
  return `import { BONFIRE_OBJECT_ID } from '../../items/bonfireData';
    import { OBJECT_ADVERTISEMENTS } from '../autonomy/autonomyScorer';
    import { getObjectDefinition } from '../objects/definitionManager';
    import { isBonfireCommand, type SimsCommand } from './commands';
    import { useSceneStore } from '../../store/useSceneStore';
    import { SIMS_KITCHEN_RESOURCE } from '../reservations/furnitureQueue';
    ${locationsBlock}
    ${source.slice(exportedStart, exportedEnd)}
    ${source.slice(resourceStart, resourceEnd)}`;
});

const weather = load('src/features/scene/sims4/autonomy/weatherShelter.ts', {
  '../../Weather': { useWeather: { getState: () => ({ enabled: false, rain: 0, snow: 0 }) } },
  '../../building/roofData': { roofHeightAt },
  '../../store/useSceneStore': { useSceneStore },
  '../interactions/registry': { interactionObjectId: registry.interactionObjectId },
  '../objects/definitionManager': { getObjectDefinition: id => OBJECT_DEFS[id] },
});

const actionRegistry = load('src/features/scene/objectActionRegistry.ts', {
  './sims4/interactions/commands': { SIMS_COMMANDS },
}, source => {
  const start = source.indexOf('export function getActionDef(');
  const end = source.indexOf("if (id.startsWith('sims-reservations:::'))", start);
  return `import { SIMS_COMMANDS, type SimsCommand } from './sims4/interactions/commands';
    const ACTIONS = {};
    ${source.slice(start, end)}
    return undefined; }`;
});

it('inclut automatiquement les interactions objet annoncées et exclut les sous-étapes', () => {
  const autonomous = registry.getAutonomousObjectInteractions();
  for (const activity of [
    'bonfireWarmHands', 'bonfireWarmBack', 'bonfireAddLog', 'bonfirePokeFire', 'bonfireTossTwigs', 'bonfireLight',
    'toilet', 'shower', 'bath', 'mirror', 'computer', 'dishes',
    'cleanCounter', 'cleanSink', 'cleanBasin', 'cleanToilet', 'cleanShower', 'cleanBathtub',
  ]) {
    assert.ok(autonomous.includes(activity), `${activity} doit être autonome`);
  }
  for (const excluded of [
    'prepare', 'oven', 'freezer', 'fridge',
    'flush', 'hands',
    'shaveFace', 'teeth', 'dryWithTowel', 'applyLotion',
    'bonfireExtinguish',
  ]) {
    assert.ok(!autonomous.includes(excluded), `${excluded} ne doit pas être autonome`);
  }
  assert.equal(registry.isInteractionActivity('bonfireWarmHands'), true);
  assert.equal(registry.isInteractionActivity('dance'), false);
});

it('filtre les activités feu de bois selon bonfireLit et autorise le multi-Sims', () => {
  storeState.extraStates.bonfireLit = true;
  assert.equal(registry.isInteractionStateAllowed('bonfireWarmHands'), true);
  assert.equal(registry.isInteractionStateAllowed('bonfireLight'), false);
  assert.equal(registry.isInteractionStateAllowed('bonfireExtinguish'), true);

  storeState.extraStates.bonfireLit = false;
  assert.equal(registry.isInteractionStateAllowed('bonfireWarmHands'), false);
  assert.equal(registry.isInteractionStateAllowed('bonfireLight'), true);
  assert.equal(registry.isInteractionStateAllowed('bonfireExtinguish'), false);

  assert.notEqual(
    registry.interactionResource('bonfireWarmHands', 'bonfire-damien', 'simsa'),
    registry.interactionResource('bonfireWarmHands', 'bonfire-damien', 'dinatih'),
  );
});

it('classe automatiquement le feu de bois et les objets extérieurs hors abri', () => {
  for (const outdoor of ['garden', 'bath', 'cleanBathtub', 'bonfireWarmHands', 'bonfireLight']) {
    assert.equal(weather.isOutdoorActivity(outdoor), true, `${outdoor} doit être extérieur`);
  }
  for (const indoor of ['toilet', 'shower', 'mirror', 'computer', 'dishes', 'cleanCounter', 'cleanSink', 'cleanBasin', 'cleanToilet', 'cleanShower']) {
    assert.equal(weather.isOutdoorActivity(indoor), false, `${indoor} doit être intérieur`);
  }
});

it('rend du divertissement à la fin d’une interaction feu de bois et résout les commandes sims:::', () => {
  const needs = { bladder: 0, hunger: 0, energy: 0, fun: 10, social: 0, hygiene: 0 };
  life.satisfyMotives(needs, SIMS4_HOUSEHOLD.bonfireWarmHands[0], 'dinatih');
  assert.equal(needs.fun, 30);

  const def = actionRegistry.getActionDef('sims:::bonfireWarmHands');
  assert.equal(def?.simsCommand?.command, 'bonfireWarmHands');
  assert.equal(def?.sceneOnly, true);
  assert.equal(actionRegistry.getActionDef('sims:::inconnu'), undefined);
});
