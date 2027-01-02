const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const { nextSimsActivity } = load('src/features/scene/sims4/autonomy/nextActivity.ts', {
  './activity': require('../../src/features/scene/sims4/autonomy/activity.ts'),
  '../interactions/commands': require('../../src/features/scene/sims4/interactions/commands.ts'),
  '../interactions/multiActorScenes': {
    activeSceneActors: scene => [...scene.places.keys()],
    requestedGuests: (_actor, request) => request.guests ?? [],
    simsSceneLabel: scene => ({ mealTogether: 'Repas à deux' })[scene.kind] ?? scene.kind,
  },
});
const routine = () => 'bath';

it('affiche la commande en attente puis l’étape suivante du repas en cours', () => {
  const request = { id: 1, command: 'meal', phase: 'waiting' };
  const next = meal => nextSimsActivity('simsa', request, meal && { steps: ['fridge', 'prepare', 'oven', 'eat'], ...meal }, undefined, routine);
  assert.deepEqual(next(), { label: 'Repas' });
  assert.deepEqual(next({ request, step: 0, playing: false }), { label: 'Sortir les ingrédients du frigo' });
  assert.deepEqual(next({ request, step: 0, playing: true }), { label: 'Préparer les ingrédients' });
  assert.deepEqual(next({ request, step: 4, completed: true }), { label: 'Prend un bain', tentative: true });
});

it('affiche le rendez-vous accepté à chaque partenaire puis reprend sa routine', () => {
  const scene = { host: 'simsa', kind: 'mealTogether', time: null, places: new Map([['simsa', {}], ['lara-sim', {}]]) };
  assert.deepEqual(nextSimsActivity('lara-sim', undefined, undefined, scene, routine), { label: 'Repas à deux avec Simsa' });
  assert.deepEqual(nextSimsActivity('simsa', undefined, undefined, { ...scene, time: 0 }, routine), { label: 'Prend un bain', tentative: true });
  assert.deepEqual(nextSimsActivity('sims-native', undefined, undefined, scene, routine), { label: 'Prend un bain', tentative: true });
});

it('annonce une portion au frigo puis le service à table', () => {
  const meal = { steps: ['fridge', 'eat'], step: 0, stored: true, playing: false, completed: false };
  assert.deepEqual(nextSimsActivity('simsa', undefined, meal, undefined, routine), { label: 'Prendre une portion au frigo' });
  meal.playing = true;
  assert.deepEqual(nextSimsActivity('simsa', undefined, meal, undefined, routine), { label: 'Manger assis' });
});
