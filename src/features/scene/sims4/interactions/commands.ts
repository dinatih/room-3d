import type { SimId } from '../autonomy/simInfo';
import type { SceneProp, SceneSequence } from '../postures/asm';
import type { SimsHairChoice } from './social';
import type { SpaMassageStyle } from './spaMassage';
import type { HairSalonStyle } from './hairSalon';

export type CancelReason =
  | 'user'
  | 'need_urgent'
  | 'blocked'
  | 'target_unavailable'
  | 'preempted'
  | 'scene_aborted'
  | 'completed';

export type InteractionPriority = 'user' | 'urgent_need' | 'scheduled' | 'social' | 'autonomy';

export const INTERACTION_PRIORITY_RANK: Readonly<Record<InteractionPriority, number>> = {
  user: 100,
  urgent_need: 80,
  scheduled: 60,
  social: 40,
  autonomy: 20,
};

export const SIMS_COMMANDS = {
  fridge: 'Frigo', oven: 'Four', shower: 'Prendre une douche', dishes: 'Vaisselle', meal: 'Repas', batchMeal: 'Cuisiner pour quatre',
  leftover: 'Prendre une portion', mealTogether: 'Repas à deux', table: 'Discuter assis',
  hug: 'Câlin au jardin', westRest: 'Se reposer', bedRest: 'Repos sur un lit',
  yoga: 'Faire du yoga', zumba: 'Faire de la Zumba', salsa: 'Cours de salsa', dance: 'Danser', shoulderMassage: 'Demander un massage des épaules', legMassage: 'Demander un massage des jambes',
  mutualMassage: 'Massage à tour de rôle', hairStyling: 'Coiffure (chaise pliante)', danceTogether: 'Inviter à danser',
  spaMassage: 'Demander un massage du Spa',
  kissNGrindDance: 'Danser ensemble', kissNGrindKiss: 'Embrasser', kissNGrindTease: 'Taquiner',
  disagreement: 'Exprimer un désaccord', reconciliation: 'Faire la paix',
  combat: 'Combat multi-acteurs (semi-scénarisé)',
  bonfireWarmHands: 'Se réchauffer les mains',
  bonfireWarmBack: 'Se réchauffer le dos',
  bonfireAddLog: 'Ajouter une bûche',
  bonfirePokeFire: 'Attiser le feu',
  bonfireTossTwigs: 'Jeter des brindilles',
  bonfireLight: 'Allumer le feu',
  bonfireExtinguish: 'Éteindre le feu',
} as const;

export type SimsCommand = keyof typeof SIMS_COMMANDS | 'smartObject';
export type SimsExercise = 'dance';
export type SimsMassage = 'shoulderMassage' | 'legMassage';
export type SimsKissNGrind = 'kissNGrindDance' | 'kissNGrindKiss' | 'kissNGrindTease';
export const isSimsKissNGrind = (command: string): command is SimsKissNGrind =>
  command === 'kissNGrindDance' || command === 'kissNGrindKiss' || command === 'kissNGrindTease';
export const isSimsExercise = (command: SimsCommand): command is SimsExercise => command === 'dance';
export const isSimsMassage = (command: SimsCommand): command is SimsMassage => command === 'shoulderMassage' || command === 'legMassage';
export type SimsMultiActorKind = Extract<SimsCommand, 'table' | 'mealTogether' | 'hug' | 'disagreement' | 'reconciliation'
  | 'mutualMassage' | 'spaMassage' | 'hairStyling' | 'danceTogether' | 'combat'> | SimsExercise | SimsMassage | SimsKissNGrind;
export const isSimsMultiActor = (command: SimsCommand): command is SimsMultiActorKind =>
  command === 'table' || command === 'mealTogether' || command === 'hug'
  || command === 'disagreement' || command === 'reconciliation'
  || command === 'mutualMassage' || command === 'spaMassage' || command === 'hairStyling' || command === 'danceTogether' || command === 'combat'
  || isSimsExercise(command) || isSimsMassage(command) || isSimsKissNGrind(command);
export const isMealCommand = (command: SimsCommand): command is 'meal' | 'batchMeal' | 'leftover' | 'mealTogether' =>
  command === 'meal' || command === 'batchMeal' || command === 'leftover' || command === 'mealTogether';
export type SimsActor = 'dinatih';
export type SimsCommandPhase = 'waiting' | 'running' | 'paused' | 'cancelling' | 'cancelled' | 'done';
export type SimsVenue = 'sofas' | 'beds';
export type SimsBonfireCommand =
  | 'bonfireWarmHands'
  | 'bonfireWarmBack'
  | 'bonfireAddLog'
  | 'bonfirePokeFire'
  | 'bonfireTossTwigs'
  | 'bonfireLight'
  | 'bonfireExtinguish';
export const isBonfireCommand = (command: SimsCommand): command is SimsBonfireCommand =>
  command === 'bonfireWarmHands'
  || command === 'bonfireWarmBack'
  || command === 'bonfireAddLog'
  || command === 'bonfirePokeFire'
  || command === 'bonfireTossTwigs'
  || command === 'bonfireLight'
  || command === 'bonfireExtinguish';
export const isRestCommand = (command: SimsCommand): command is 'westRest' | 'bedRest' => command === 'westRest' || command === 'bedRest';
export type SimsSceneOptions = {
  sequence?: SceneSequence; prop?: SceneProp; hair?: SimsHairChoice; combatPreset?: string; kissNGrindVariant?: string; spaMassageStyle?: SpaMassageStyle; hairSalonStyle?: HairSalonStyle;
};
export type ObjectSlotTarget = { objectId: string; slotId: string; label?: string };
export type SimsCommandInput = SimsSceneOptions & {
  command: SimsCommand; partner?: SimId; guests?: SimId[]; venue?: SimsVenue;
  smartObject?: ObjectSlotTarget;
};
export type SimsCommandRequest = SimsCommandInput & {
  id: number;
  phase: SimsCommandPhase;
  priority?: InteractionPriority;
  cancellable?: boolean;
  cancelReason?: CancelReason;
};
export type SimsCommandQueues = Partial<Record<SimId, readonly SimsCommandRequest[]>>;

export function mealTogetherLabel(participantCount: number): string {
  return participantCount > 2 ? 'Repas partagé' : SIMS_COMMANDS.mealTogether;
}

export function simsCommandLabel(request: SimsCommandInput): string {
  if (request.command === 'smartObject') {
    return request.smartObject?.label ?? `${request.smartObject?.objectId ?? 'Objet'} (${request.smartObject?.slotId ?? 'slot'})`;
  }
  if (request.command === 'mealTogether') {
    return mealTogetherLabel((request.guests?.length ?? 1) + 1);
  }
  return SIMS_COMMANDS[request.command];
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

export function createCommandQueues(onChange: (queues: SimsCommandQueues) => void,
  releaseWait: (actor: SimId) => void, onStart: (request: SimsCommandRequest) => void) {
  let queues: SimsCommandQueues = {};
  let serial = 0;
  const head = (actor: SimId) => queues[actor]?.[0];
  const replace = (actor: SimId, items: readonly SimsCommandRequest[]) => {
    if (head(actor)?.id !== items[0]?.id) releaseWait(actor);
    queues = { ...queues, [actor]: items };
    onChange(queues);
  };
  const phase = (actor: SimId, id: number, next: SimsCommandPhase, cancelReason?: CancelReason) => {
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
    enqueue(actor: SimId, input: SimsCommandInput, priority: InteractionPriority = 'user', cancellable = true) {
      const request: SimsCommandRequest = { ...input, id: ++serial, phase: 'waiting', priority, cancellable };
      const current = queues[actor] ?? [];
      const rank = INTERACTION_PRIORITY_RANK[priority];
      const headItem = current[0];
      const headRank = headItem ? INTERACTION_PRIORITY_RANK[headItem.priority ?? 'user'] : -1;
      const canPreempt = headItem && (headItem.cancellable !== false || priority === 'user');
      if (canPreempt && headItem.phase !== 'waiting' && headItem.phase !== 'cancelling' && rank > headRank) {
        const preemptedHead: SimsCommandRequest = { ...headItem, phase: 'cancelling', cancelReason: 'preempted' };
        replace(actor, [preemptedHead, request, ...current.slice(1)]);
        return request.id;
      }
      const insertStart = headItem && headItem.phase !== 'waiting' ? 1 : 0;
      let insertAt = current.length;
      for (let i = insertStart; i < current.length; i++) {
        const itemRank = INTERACTION_PRIORITY_RANK[current[i].priority ?? 'user'];
        if (rank > itemRank) { insertAt = i; break; }
      }
      replace(actor, [...current.slice(0, insertAt), request, ...current.slice(insertAt)]);
      return request.id;
    },
    clear(actor: SimId, reason: CancelReason = 'user') {
      const current = queues[actor];
      if (!current?.length) return;
      const headItem = current[0];
      if (headItem.phase !== 'waiting') {
        replace(actor, [{ ...headItem, phase: 'cancelling', cancelReason: reason }]);
        return;
      }
      replace(actor, []);
    },
    remove(actor: SimId, id: number) {
      const request = head(actor);
      if (request?.id === id && request.phase !== 'waiting') { phase(actor, id, 'cancelling'); return; }
      const items = queues[actor];
      if (items?.some(item => item.id === id)) replace(actor, items.filter(item => item.id !== id));
    },
    move(actor: SimId, id: number, direction: -1 | 1) {
      const items = [...(queues[actor] ?? [])];
      const index = items.findIndex(item => item.id === id);
      const destination = index + direction;
      if (items[index]?.phase !== 'waiting' || items[destination]?.phase !== 'waiting') return;
      [items[index], items[destination]] = [items[destination], items[index]];
      replace(actor, items);
    },
    resetActor(actor: SimId) {
      const request = head(actor);
      if (request && request.phase !== 'waiting') phase(actor, request.id, 'cancelled');
    },
  };
}
export type SimsCommandQueue = ReturnType<typeof createCommandQueues>;
