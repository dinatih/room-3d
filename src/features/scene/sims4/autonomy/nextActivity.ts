import { SIMS_ACTIVITY_LABELS, simsName, type SimsActivityStatus, type SimsNextActivity } from './activity';
import { isSimsMultiActor, simsCommandLabel, type SimsCommandRequest } from '../interactions/commands';
import type { MealProgress, MealStep } from './life';
import { activeSceneActors, requestedGuests, simsSceneLabel, type SimsMultiActorScene } from '../interactions/multiActorScenes';
import type { SimId } from './simInfo';

const MEAL_LABELS: Record<MealStep, string> = {
  fridge: 'Sortir les ingrédients du frigo',
  prepare: 'Préparer les ingrédients',
  oven: 'Faire cuire le repas au four',
  eat: 'Manger à table',
};
const ROUTINE_LABELS: Record<string, string> = {
  cup: 'Boire une tasse', sleep: 'Dormir', chair: 'S’asseoir sur la chaise',
  social: 'Retrouver un Sim au jardin', garden: 'Aller au jardin', living: 'Aller dans le séjour',
  bathroom: 'Aller dans la salle de bains',
  shaveFace: 'Se raser le visage',
  cologne: 'Se mettre du parfum',
  breakfast: 'Prendre le petit-déjeuner',
  autonomousInteraction: 'Choisir un loisir',
  yoga: 'Aller à la salle de yoga (Églantine)',
  vacuumLiving: 'Passer l’aspirateur (Séjour)',
  vacuumBathroom: 'Passer l’aspirateur (Salle de bain)',
  vacuumCorridor: 'Passer l’aspirateur (Couloir)',
  vacuumWestNeighbor: 'Passer l’aspirateur (Studio Églantine)',
  vacuumEastNeighbor: 'Passer l’aspirateur (Studio Damien)',
};

export function nextSimsActivity(
  actor: SimId,
  request: SimsCommandRequest | undefined,
  meal: MealProgress | undefined,
  scene: SimsMultiActorScene | undefined,
  routine: () => string | undefined,
): SimsNextActivity | undefined {
  if (scene && !scene.aborted && scene.places.has(actor)) {
    if (scene.visit?.stage === 'welcome') return { label: 'Se retrouver à la porte d’entrée' };
    if (scene.visit?.stage === 'farewell') return { label: 'Se dire au revoir à la porte' };
    if (scene.time === null) {
      const label = simsSceneLabel(scene);
      const others = activeSceneActors(scene).filter(id => id !== actor).map(simsName);
      return { label: others.length ? `${label} avec ${others.join(', ')}` : label };
    }
  }
  if (request?.phase === 'waiting' && request.id !== meal?.request?.id) {
    const label = simsCommandLabel(request);
    const others = isSimsMultiActor(request.command) ? requestedGuests(actor, request).map(simsName) : [];
    return { label: others.length ? `${label} avec ${others.join(', ')}` : label };
  }
  if (meal && request?.phase !== 'cancelling') {
    const advancing = meal.playing || meal.completed;
    const step = meal.steps[meal.step + (advancing ? 1 : 0)];
    if (step === 'fridge' && meal.stored) return { label: 'Prendre une portion au frigo' };
    if (step === 'fridge' && meal.menu === 'breakfast') return { label: 'Sortir le petit-déjeuner du frigo' };
    if (step === 'prepare' && meal.menu === 'cold') return { label: 'Préparer un repas froid' };
    if (step === 'eat' && meal.guests?.length) return { label: 'Manger ensemble' };
    if (step) return { label: MEAL_LABELS[step] };
  }
  const candidate = routine();
  const label = candidate && (ROUTINE_LABELS[candidate] ?? SIMS_ACTIVITY_LABELS[candidate as SimsActivityStatus]);
  return label ? { label, tentative: true } : undefined;
}
