import { SIMS_ACTIVITY_LABELS, type SimsActivityStatus, type SimsNextActivity } from './simsActivity';
import { SIMS_COMMANDS, type SimsCommandRequest } from './simsaCommands';
import { MEAL_STEPS, type MealProgress, type MealStep } from './simsaLife';
import type { SimsDuoScene } from './simsDuoScenes';
import type { StudioSimId } from './simsProfiles';

const MEAL_LABELS: Record<MealStep, string> = {
  fridge: 'Sortir les ingrédients du frigo',
  prepare: 'Préparer les ingrédients',
  oven: 'Faire cuire le repas au four',
  eat: 'Manger à table',
  dishes: 'Faire la vaisselle',
};
const ROUTINE_LABELS: Record<string, string> = {
  cup: 'Boire une tasse', sleep: 'Dormir', chair: 'S’asseoir sur la chaise',
  social: 'Retrouver Lara Sim au jardin', garden: 'Aller au jardin', living: 'Aller dans le séjour',
  corridor: 'Aller dans le couloir', bathroom: 'Aller dans la salle de bains',
  breakfast: 'Prendre le petit-déjeuner',
};

export function nextSimsActivity(
  actor: StudioSimId,
  request: SimsCommandRequest | undefined,
  meal: MealProgress | undefined,
  scene: SimsDuoScene | undefined,
  routine: () => string | undefined,
): SimsNextActivity | undefined {
  if (scene && !scene.aborted && scene.places.has(actor)) {
    if (scene.time === null) return { label: SIMS_COMMANDS[scene.kind] };
    if (scene.kind === 'mealTogether' && scene.host === actor) return { label: MEAL_LABELS.dishes };
  }
  if (request?.phase === 'waiting' && request.id !== meal?.request?.id) return { label: SIMS_COMMANDS[request.command] };
  if (meal && request?.phase !== 'cancelling') {
    const advancing = meal.playing || meal.completed;
    const current = MEAL_STEPS[meal.step];
    const step = meal.stored && current === 'fridge' && advancing ? 'eat' : MEAL_STEPS[meal.step + (advancing ? 1 : 0)];
    if (step === 'fridge' && meal.stored) return { label: 'Prendre une portion au frigo' };
    if (step === 'eat' && (meal.shared || meal.request?.command === 'mealTogether')) return { label: SIMS_COMMANDS.mealTogether };
    if (step) return { label: MEAL_LABELS[step] };
  }
  const candidate = routine();
  const label = candidate && (ROUTINE_LABELS[candidate] ?? SIMS_ACTIVITY_LABELS[candidate as SimsActivityStatus]);
  return label ? { label, tentative: true } : undefined;
}
