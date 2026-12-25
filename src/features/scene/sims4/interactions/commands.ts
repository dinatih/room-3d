import type { StudioSimId } from '../autonomy/simInfo';
import type { StudioSceneProp, StudioSceneSequence } from '../postures/asm';
import type { SimsTableId } from '../../simsDining';
import type { SimsHairChoice } from './social';
import type { CancelReason, InteractionPriority } from './interactionQueue';

export const SIMS_COMMANDS = {
  fridge: 'Frigo', oven: 'Four', shower: 'Prendre une douche', dishes: 'Vaisselle', meal: 'Repas', batchMeal: 'Cuisiner pour quatre',
  leftover: 'Prendre une portion', mealTogether: 'Repas à deux', table: 'Discuter à table',
  hug: 'Câlin au jardin', groupTable: 'Discussion de groupe', westRest: 'Se reposer', bedRest: 'Repos sur un lit',
  comfortHug: 'Demander un câlin de réconfort', groupHug: 'Câlin à trois au jardin',
  yoga: 'Faire du yoga', dance: 'Danser', shoulderMassage: 'Demander un massage des épaules', legMassage: 'Demander un massage des jambes',
  mutualMassage: 'Massage à tour de rôle', hairStyling: 'Se coiffer entre amies', danceTogether: 'Inviter à danser',
  visit: 'Inviter à la maison', disagreement: 'Exprimer un désaccord', reconciliation: 'Faire la paix',
  combat: 'Combat duo (semi-scénarisé)',
} as const;

export type SimsCommand = keyof typeof SIMS_COMMANDS | 'smartObject';
export type SimsExercise = 'dance';
export type SimsMassage = 'shoulderMassage' | 'legMassage';
export const isSimsExercise = (command: SimsCommand): command is SimsExercise => command === 'dance';
export const isSimsMassage = (command: SimsCommand): command is SimsMassage => command === 'shoulderMassage' || command === 'legMassage';
export type SimsDuoKind = Extract<SimsCommand, 'table' | 'mealTogether' | 'hug' | 'comfortHug' | 'groupHug' | 'groupTable' | 'visit' | 'disagreement' | 'reconciliation'
  | 'mutualMassage' | 'hairStyling' | 'danceTogether' | 'combat'> | SimsExercise | SimsMassage;
export const isSimsDuo = (command: SimsCommand): command is SimsDuoKind =>
  command === 'table' || command === 'mealTogether' || command === 'hug' || command === 'comfortHug' || command === 'groupHug'
  || command === 'groupTable' || command === 'visit' || command === 'disagreement' || command === 'reconciliation'
  || command === 'mutualMassage' || command === 'hairStyling' || command === 'danceTogether' || command === 'combat'
  || isSimsExercise(command) || isSimsMassage(command);
export const isMealCommand = (command: SimsCommand): command is 'meal' | 'batchMeal' | 'leftover' | 'mealTogether' =>
  command === 'meal' || command === 'batchMeal' || command === 'leftover' || command === 'mealTogether';
export type SimsActor = 'simsa';
export type SimsCommandPhase = 'waiting' | 'running' | 'paused' | 'cancelling' | 'cancelled' | 'done';
export type SimsVenue = 'tables' | 'sofas' | 'beds';
export const isRestCommand = (command: SimsCommand): command is 'westRest' | 'bedRest' => command === 'westRest' || command === 'bedRest';
export type SimsSceneOptions = { sequence?: StudioSceneSequence; aperitif?: boolean; prop?: StudioSceneProp; table?: SimsTableId; hair?: SimsHairChoice; combatPreset?: string };
export type ObjectSlotTarget = { objectId: string; slotId: string; label?: string };
export type SimsCommandInput = SimsSceneOptions & {
  command: SimsCommand; partner?: StudioSimId; guests?: StudioSimId[]; venue?: SimsVenue; eventId?: number;
  smartObject?: ObjectSlotTarget;
};
export type SimsCommandRequest = SimsCommandInput & {
  id: number;
  phase: SimsCommandPhase;
  priority?: InteractionPriority;
  cancelReason?: CancelReason;
};
export type SimsCommandQueues = Partial<Record<StudioSimId, readonly SimsCommandRequest[]>>;

export function simsCommandLabel(request: SimsCommandInput): string {
  return request.command === 'smartObject'
    ? request.smartObject?.label ?? `${request.smartObject?.objectId ?? 'Objet'} (${request.smartObject?.slotId ?? 'slot'})`
    : SIMS_COMMANDS[request.command];
}

export function simsMissingStock(input: SimsCommandInput, stock: { portions: number; ingredients: number }, householdSize: number) {
  const { command, guests } = input;
  if (command === 'leftover' && !stock.portions) return 'Aucune portion au frigo';
  if (command === 'batchMeal' && stock.ingredients < householdSize) return `Il faut ${householdSize} portions d’ingrédients`;
  if (command === 'meal' && !Math.max(stock.portions, stock.ingredients)) return 'Il faut une portion ou des ingrédients';
  const servings = (guests?.length ?? 1) + 1;
  if (command === 'mealTogether' && Math.max(stock.portions, stock.ingredients) < servings) {
    return `Il faut ${servings} portions préparées ou ${servings} portions d’ingrédients`;
  }
}

export function createSimsCommandQueues(onChange: (queues: SimsCommandQueues) => void,
  releaseWait: (actor: StudioSimId) => void, onStart: (request: SimsCommandRequest) => void) {
  let queues: SimsCommandQueues = {};
  let serial = 0;
  const head = (actor: StudioSimId) => queues[actor]?.[0];
  const replace = (actor: StudioSimId, items: readonly SimsCommandRequest[]) => {
    if (head(actor)?.id !== items[0]?.id) releaseWait(actor);
    queues = { ...queues, [actor]: items };
    onChange(queues);
  };
  const phase = (actor: StudioSimId, id: number, next: SimsCommandPhase, cancelReason?: CancelReason) => {
    const request = head(actor);
    if (!request || request.id !== id || request.phase === next
      || (request.phase === 'cancelling' && next !== 'cancelled')) return;
    if (next === 'running') onStart(request);
    const tail = queues[actor]!.slice(1);
    const reason = cancelReason ?? (next === 'cancelled' ? 'user' : next === 'done' ? 'completed' : request.cancelReason);
    replace(actor, next === 'done' || next === 'cancelled' ? tail : [{ ...request, phase: next, cancelReason: reason }, ...tail]);
  };
  return {
    head, phase,
    snapshot: () => queues,
    restore(snapshot: SimsCommandQueues) {
      queues = snapshot;
      serial = Math.max(0, ...Object.values(queues).flatMap(items => items.map(item => item.id)));
      onChange(queues);
    },
    enqueue(actor: StudioSimId, input: SimsCommandInput, priority: InteractionPriority = 'user') {
      const request: SimsCommandRequest = { ...input, id: ++serial, phase: 'waiting', priority };
      replace(actor, [...(queues[actor] ?? []), request]);
      return request.id;
    },
    remove(actor: StudioSimId, id: number) {
      const request = head(actor);
      if (request?.id === id && request.phase !== 'waiting') { phase(actor, id, 'cancelling'); return; }
      const items = queues[actor];
      if (items?.some(item => item.id === id)) replace(actor, items.filter(item => item.id !== id));
    },
    move(actor: StudioSimId, id: number, direction: -1 | 1) {
      const items = [...(queues[actor] ?? [])];
      const index = items.findIndex(item => item.id === id);
      const destination = index + direction;
      if (items[index]?.phase !== 'waiting' || items[destination]?.phase !== 'waiting') return;
      if (items[index].eventId !== undefined || items[destination].eventId !== undefined) return;
      [items[index], items[destination]] = [items[destination], items[index]];
      replace(actor, items);
    },
    resetActor(actor: StudioSimId) {
      const request = head(actor);
      if (request && (request.phase !== 'waiting' || request.eventId !== undefined)) phase(actor, request.id, 'cancelled');
    },
  };
}
export type SimsCommandQueue = ReturnType<typeof createSimsCommandQueues>;
