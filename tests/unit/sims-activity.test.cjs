const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { isSimsCameraSubject, selectCameraSubject } = require('../../src/features/scene/camera/cameraSubjects.ts');
const { SIMS_WAIT_ON_SEAT, simsActivity, simsMultiActorWait, sameSimsActivity } = require('../../src/features/scene/sims4/autonomy/activity.ts');
const { createSimsFurnitureQueue } = require('../../src/features/scene/sims4/reservations/furnitureQueue.ts');

it('reconnaît les Sims parmi les sujets disponibles en suivi et en FPV', () => {
  for (const id of Object.keys(require('../../src/features/scene/sims4/autonomy/simInfo.ts').SIMS_LABELS)) {
    assert.equal(isSimsCameraSubject(id), true);
    assert.equal(selectCameraSubject({ cameraMode: 'follow', cameraTarget: id }), id);
    assert.equal(selectCameraSubject({ cameraMode: 'fpv', cameraTarget: id }), id);
    assert.equal(selectCameraSubject({ cameraMode: 'orbit', cameraTarget: id }), null);
  }
  assert.equal(isSimsCameraSubject('ushiro'), false);
  assert.equal(isSimsCameraSubject('ulotte'), false);
  assert.equal(isSimsCameraSubject('unitree-g1'), false);
});

it('affiche la cause de navigation prioritaire et abandonne la raison dès la reprise', () => {
  const agent = { navigationStop: { reason: "Battant bath sur le trajet, attente d'ouverture", label: 'Cuisine', pending: false } };
  const wait = simsActivity('waiting', agent, { reason: 'Attend de pouvoir poursuivre le repas' });
  assert.equal(wait.status, 'waiting');
  assert.match(wait.reason, /porte de la salle de bains/);
  assert(sameSimsActivity(wait, simsActivity('waiting', agent)));
  agent.navigationStop.reason = 'Aucun déplacement produit par le suivi du trajet (cause non identifiée)';
  assert.equal(simsActivity('waiting', agent).reason, 'Trajet sans progression vers Cuisine');
  agent.navigationStop = undefined;
  assert.deepEqual(simsActivity('walking', agent), { status: 'walking' });
  agent.getStatus = () => 'FINISHED';
  assert.deepEqual(simsActivity('waiting', agent), { status: 'waiting', reason: 'Action terminée · choix de la prochaine activité' });
});

it('nomme le Sim qui réserve le meuble puis efface la raison en obtenant le créneau', () => {
  const queue = createSimsFurnitureQueue();
  const route = () => [{ type: 'USE_OBJECT' }];
  const object = { id: 'cuisine-group', label: 'Évier', slotId: 'wash-dishes' };
  queue.take('marissa-sim', 'kitchen', route, true, object);
  assert.deepEqual(queue.take('simsa', 'kitchen', route, true, object), []);
  assert.deepEqual(queue.getWait('simsa'), { reason: 'Attend la disponibilité du meuble · Évier · réservé par Marissa Sim', object });
  queue.release('marissa-sim');
  queue.take('simsa', 'kitchen', route, true, object);
  assert.equal(queue.getWait('simsa'), undefined);
});

it('nomme le partenaire attendu sur les assises du rendez-vous', () => {
  const wait = simsMultiActorWait('simsa', { kind: 'mealTogether', places: new Map([['simsa', {}], ['dinatih', {}]]) });
  assert.equal(wait.reason, 'Attend Dinatih sur les assises');
  assert.equal(wait.object, undefined);
});

it('garde le statut assis avec la raison de l’attente et le meuble utilisé', () => {
  const object = { id: 'bed-east', label: 'Lit Utåker Est', slotId: 'seat-middle' };
  const agent = { currentObject: object };
  assert.deepEqual(simsActivity('seated', agent, SIMS_WAIT_ON_SEAT), {
    status: 'seated', object, reason: 'Attend qu’une activité se libère',
  });
  assert.deepEqual(simsActivity('seated', agent), { status: 'seated', object });
  assert.equal(simsActivity('tableTalk', agent, { reason: 'Attend Simsa à table' }).status, 'tableTalk');
});
