import { SIMS_ACTIVITY_LABELS, type SimsActivityStatus, type SimsNextActivity } from './simsActivity';
import { SIMS_COMMANDS, simsCommandLabel, type SimsCommandRequest } from '../interactions/simsaCommands';
import type { MealProgress, MealStep } from './simsLife';
import type { SimsMultiActorScene } from '../interactions/simsMultiActorScenes';
import type { StudioSimId } from './simsProfiles';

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
  smartLeisure: 'Choisir un loisir',
  yoga: 'Aller à la salle de yoga (Églantine)',
};

export function nextSimsActivity(
  actor: StudioSimId,
  request: SimsCommandRequest | undefined,
  meal: MealProgress | undefined,
  scene: SimsMultiActorScene | undefined,
  routine: () => string | undefined,
): SimsNextActivity | undefined {
  if (scene && !scene.aborted && scene.places.has(actor)) {
    if (scene.visit?.stage === 'welcome') return { label: 'Se retrouver à la porte d’entrée' };
    if (scene.visit?.stage === 'farewell') return { label: 'Se dire au revoir à la porte' };
    if (scene.time === null) return { label: scene.kind === 'smartObject' ? scene.smartDuo?.target.label ?? 'Activité à deux' : SIMS_COMMANDS[scene.kind] };
  }
  if (request?.phase === 'waiting' && request.id !== meal?.request?.id) return { label: simsCommandLabel(request) };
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
