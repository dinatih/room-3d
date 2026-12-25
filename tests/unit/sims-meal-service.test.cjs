const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { createSimsMealService, bindSimsMealWork } = require('../../src/features/scene/sims4/interactions/simsMealService.ts');

it('confie la mise de table au convive puis le débarrassage et la vaisselle à deux Sims', () => {
  let visible = [];
  const service = createSimsMealService(plates => { visible = plates; }, () => true);
  const places = [{ table: 'sims-table', seat: 'south' }, { table: 'sims-table', seat: 'north' }];
  const helper = bindSimsMealWork('lara-sim', service, 'idle_standing');
  const washer = bindSimsMealWork('simsa', service, 'idle_standing');
  const wash = () => [{ type: 'USE_OBJECT', smartObjectId: 'cuisine-group', slotId: 'wash-dishes' }];
  service.prepare('simsa', 'lara-sim', places);
  assert(!washer.boundary(true, false, wash, () => assert.fail('Le cuisinier ne met pas la table')));
  assert(helper.boundary(true, false, wash, route => assert.equal(route[0].type, 'MOVE_TO')));
  assert(service.isSetting('simsa'));
  assert(!helper.boundary(true, false, wash, () => assert.fail('La mise de table est terminée')));
  assert.deepEqual(visible, places.map(place => ({ ...place, dirty: false })));
  service.dining();
  assert.deepEqual(visible, []);
  service.afterMeal(places, 'lara-sim', 'simsa');
  assert(visible.every(plate => plate.dirty));
  assert(!washer.boundary(true, false, wash, () => assert.fail('Le débarrassage est en cours')));
  assert(helper.boundary(true, false, wash, route => assert.equal(route.at(-1).smartObjectId, 'cuisine-group')));
  helper.boundary(true, false, wash, () => {});
  assert.deepEqual(visible, []);
  assert(washer.boundary(true, false, wash, route => assert.deepEqual(route, wash())));
  assert(!washer.boundary(true, true, wash, () => assert.fail('Les assiettes sont déjà lavées')));
  assert(!service.handlesDishes());
});

it('empêche un autre Sim de débarrasser ou faire la vaisselle sans allowClean et autorise le relais', () => {
  const service = createSimsMealService(() => {}, () => true);
  const places = [{ table: 'sims-table', seat: 'south' }, { table: 'sims-table', seat: 'north' }];
  const simsa = bindSimsMealWork('simsa', service, 'idle_standing');
  const dinatih = bindSimsMealWork('dinatih', service, 'idle_standing');
  const wash = () => [{ type: 'USE_OBJECT', smartObjectId: 'cuisine-group', slotId: 'wash-dishes' }];
  const takeOver = id => assigned => id === 'dinatih' ? assigned !== 'dinatih' : assigned === 'dinatih';

  service.prepare('simsa', 'marissa-sim', places);
  const marissa = bindSimsMealWork('marissa-sim', service, 'idle_standing');
  assert(marissa.boundary(true, false, wash, () => {}, true, undefined, false, takeOver('marissa-sim')));
  marissa.boundary(true, false, wash, () => {});
  service.dining();

  service.afterMeal(places, 'dinatih', 'dinatih');
  assert(!simsa.boundary(true, false, wash, () => assert.fail('Simsa ne doit pas débarrasser'), true, undefined, false, takeOver('simsa')));
  assert(simsa.boundary(true, false, wash, route => assert.equal(route.at(-1).smartObjectId, 'cuisine-group'), true, undefined, true, takeOver('simsa')));
  simsa.boundary(true, false, wash, () => {}, true, undefined, true, takeOver('simsa'));

  assert(!simsa.boundary(true, false, wash, () => assert.fail('Simsa ne doit pas faire la vaisselle'), true, undefined, false, takeOver('simsa')));
  assert(dinatih.boundary(true, false, wash, route => assert.deepEqual(route, wash()), true, undefined, true, takeOver('dinatih')));
  dinatih.boundary(true, true, wash, () => {});
  assert(!service.handlesDishes());

  service.afterMeal(places, 'marissa-sim', 'simsa');
  assert(!marissa.boundary(true, false, wash, () => assert.fail('Marissa ne doit pas reprendre au réveil de Dinatih'), true, undefined, false, takeOver('marissa-sim')));
  assert(dinatih.boundary(true, false, wash, route => assert.equal(route.at(-1).smartObjectId, 'cuisine-group'), true, undefined, true, takeOver('dinatih')));
});
