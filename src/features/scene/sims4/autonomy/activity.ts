import type { createSimController } from './simController';
import type { AppLogAnimationRef, AppLogObjectRef } from '@/appLog';
import type { DomesticStatus } from '../postures/domestic';
import type { InteractionStatus } from '../interactions/registry';
import { SIMS_LABELS, type SimId } from './simInfo';
import type { SimsMultiActorScene } from '../interactions/multiActorScenes';
import { isSimsExercise, isSimsMassage } from '../interactions/commands';

export type SimsActivityStatus = 'loading' | 'walking' | 'waiting' | 'blocked' | 'working' | 'sitting-down' | 'seated' | 'standing-up'
  | 'meeting' | 'meeting-blocked' | 'hugging' | 'seatedHug' | 'yoga' | 'zumba' | 'salsa' | 'dance' | 'shoulderMassage' | 'legMassage'
  | 'mutualMassage' | 'spaMassage' | 'hairStyling' | 'danceTogether'
  | 'socialTalk' | 'socialListen' | DomesticStatus | InteractionStatus;
export type SimsWait = { reason: string; object?: AppLogObjectRef };
export type SimsNextActivity = { label: string; tentative?: boolean };
export type SimsActivity = {
  status: SimsActivityStatus; reason?: string; object?: AppLogObjectRef; animation?: AppLogAnimationRef;
  navigation?: boolean; next?: SimsNextActivity; walkStyle?: string;
  kissNGrindDance?: { host: SimId; guest: SimId; phase: 'invited' | 'dancing' | 'finishing' };
};
export type SimsActivities = Partial<Record<SimId, SimsActivity>>;
export type SimsActivityListener = (id: SimId, activity: SimsActivity) => void;
export const SIMS_WAIT_ON_SEAT: SimsWait = { reason: 'Attend qu’une activité se libère' };
export const SIM_LOADING: SimsActivity = { status: 'loading' };
export const isPausableSimsHug = (activity: SimsActivity) => activity.status === 'hugging';

export const SIMS_ACTIVITY_LABELS: Record<SimsActivityStatus, string> = {
  loading: 'Préparation de la ronde',
  walking: 'En marche',
  waiting: 'À l’arrêt',
  blocked: 'Trajet bloqué',
  working: 'En activité',
  'sitting-down': 'S’assoit',
  seated: 'Assise',
  'standing-up': 'Se relève',
  meeting: 'Rendez-vous',
  'meeting-blocked': 'Rendez-vous bloqué',
  hugging: 'Câlin au jardin',
  seatedHug: 'Câlin assis',
  yoga: 'Fait du yoga',
  zumba: 'Fait de la Zumba',
  salsa: 'Fait de la salsa',
  dance: 'Danse',
  shoulderMassage: 'Massage des épaules',
  legMassage: 'Massage des jambes',
  mutualMassage: 'Massage à tour de rôle',
  spaMassage: 'Massage du Spa',
  hairStyling: 'Coiffure dans le jardin',
  danceTogether: 'Danse à deux',
  'opening-cabinet': 'Ouvre le placard',
  'taking-cup': 'Prend la tasse',
  drinking: 'Boit',
  'putting-cup-back': 'Range la tasse',
  'closing-cabinet': 'Ferme le placard',
  'lying-down': 'Se couche',
  sleeping: 'Dort',
  'waking-up': 'Se lève du lit',
  cookMeal: 'Fait cuire le repas au four',
  prepare: 'Prépare les ingrédients',
  eat: 'Mange assis',
  tableTalk: 'Discute assis',
  tableListen: 'Écoute assis',
  socialTalk: 'Discute assis',
  socialListen: 'Écoute assis',
  bath: 'Prend un bain',
  cleanSink: 'Nettoie l’évier',
  cleanBasin: 'Nettoie le lavabo',
  cleanToilet: 'Nettoie les toilettes',
  cleanBathtub: 'Nettoie la baignoire',
  cleanShower: 'Nettoie la douche',
  cleanCounter: 'Nettoie le plan de travail',
  vacuum: 'Passe l’aspirateur',
  oven: 'Utilise le four',
  freezer: 'Ouvre le congélateur',
  fridge: 'Utilise le réfrigérateur',
  mirror: 'Se coiffe devant le miroir',
  computer: 'Utilise l’ordinateur',
  teeth: 'Se brosse les dents',
  dryWithTowel: 'Se sèche avec une serviette',
  applyLotion: 'Applique du lait Mixa Bébé',
  toilet: 'Aux toilettes',
  flush: 'Tire la chasse',
  hands: 'Se lave les mains',
  shower: 'Prend une douche',
  shaveFace: 'Se rase le visage',
  cologne: 'Se met du parfum',
  dishes: 'Fait la vaisselle',
  bonfireWarmHands: 'Se réchauffe les mains au feu',
  bonfireWarmBack: 'Se réchauffe le dos au feu',
  bonfireAddLog: 'Ajoute une bûche au feu',
  bonfirePokeFire: 'Attise le feu',
  bonfireTossTwigs: 'Jette des brindilles dans le feu',
  bonfireLight: 'Allume le feu',
  bonfireExtinguish: 'Éteint le feu',
};

type Agent = ReturnType<typeof createSimController>;
export function simsBetweenActions(agent: Agent) {
  const status = agent.getStatus();
  return status === 'FINISHED' || status === 'BLOCKED' || (!agent.currentObject && status !== 'TRANSITIONING');
}
const DOOR_LABELS: Record<string, string> = { bath: 'de la salle de bains', shower: 'de la douche', living: 'du séjour',
  entry: 'd’entrée', glassLeft: 'vitrée gauche', glassRight: 'vitrée droite' };

export const simsName = (id: string) => Object.prototype.hasOwnProperty.call(SIMS_LABELS, id) ? SIMS_LABELS[id as SimId] : id;

export function simsMultiActorWait(id: SimId, scene?: SimsMultiActorScene): SimsWait {
  const partners = scene && [...scene.places].filter(([actor, place]) => actor !== id && !place.arrived).map(([actor]) => simsName(actor));
  if (!scene || !partners?.length) return { reason: 'Attend le rendez-vous' };
  if (scene.smartMultiActor) return { reason: `Attend ${partners.join(', ')} · ${scene.smartMultiActor.label ?? 'activité à deux'}` };
  const venue = scene.venue;
  if (venue === 'beds' || venue === 'sofas') return { reason: `Attend ${partners.join(', ')} ${venue === 'beds' ? 'près des lits' : 'sur les canapés'}` };
  if (scene.kind === 'hairStyling') return { reason: `Attend ${partners.join(', ')} à la chaise pliante` };
  if (scene.kind === 'spaMassage') return { reason: `Attend ${partners.join(', ')} près du lit UTÅKER` };
  if (scene.kind === 'mutualMassage' || isSimsMassage(scene.kind)) return { reason: `Attend ${partners.join(', ')} sur l’assise` };
  if (scene.kind === 'danceTogether') return { reason: `Attend ${partners.join(', ')} sur la piste` };
  const seated = scene.kind !== 'hug' && !isSimsExercise(scene.kind);
  return { reason: `Attend ${partners.join(', ')}${seated ? ' sur les assises' : ' au jardin'}` };
}

export function simsActivity(status: SimsActivityStatus, agent: Agent, wait?: SimsWait): SimsActivity {
  const stop = agent.navigationStop;
  if (stop) {
    const door = /^Battant (\S+) sur le trajet, attente d'ouverture$/.exec(stop.reason)?.[1];
    const reason = stop.reason.startsWith('Aucun déplacement produit') ? `Trajet sans progression vers ${stop.label}`
      : door ? `Attend l’ouverture de la porte${DOOR_LABELS[door] ? ` ${DOOR_LABELS[door]}` : ''} · vers ${stop.label}`
        : `${stop.reason} · vers ${stop.label}`;
    return { status: stop.pending || door ? 'waiting' : 'blocked', reason, navigation: true,
      object: stop.objectId ? { id: stop.objectId, label: stop.label, slotId: stop.slotId } : undefined };
  }
  const object = agent.currentObject;
  if (wait) {
    if (status === 'seated' || status === 'seatedHug' || status === 'tableTalk' || status === 'tableListen') return { status, object, ...wait };
    return { status: 'waiting', ...wait };
  }
  if (status === 'waiting') {
    const agentStatus = agent.getStatus();
    if (agentStatus === 'MOVING') return { status: 'walking', object };
    if (agentStatus === 'INTERACTING' && object) return { status: 'working', reason: object.label, object };
    const reason = agentStatus === 'TRANSITIONING' ? (object ? `Transition en cours · ${object.label}` : 'Transition en cours')
      : agentStatus === 'FINISHED' ? (object ? `Action terminée · ${object.label}` : 'Action terminée · choix de la prochaine activité')
      : agentStatus === 'INTERACTING' ? 'Interaction en cours'
      : agentStatus === 'BLOCKED' ? (object ? `Bloqué · ${object.label}` : 'Trajet sans progression')
      : object ? `En attente · ${object.label}` : 'En attente d’une activité';
    return object ? { status, reason, object } : { status, reason };
  }
  if (status === 'blocked') return { status, reason: 'Trajet sans progression' };
  if (object && (status === 'tableTalk' || status === 'tableListen')) {
    return { status: status === 'tableTalk' ? 'socialTalk' : 'socialListen', object };
  }
  return object ? { status, object } : { status };
}

export function sameSimsActivity(a: SimsActivity | undefined, b: SimsActivity) {
  return a?.status === b.status && a.reason === b.reason && a.navigation === b.navigation
    && a.walkStyle === b.walkStyle
    && a.kissNGrindDance?.host === b.kissNGrindDance?.host && a.kissNGrindDance?.guest === b.kissNGrindDance?.guest
    && a.kissNGrindDance?.phase === b.kissNGrindDance?.phase
    && a.animation?.id === b.animation?.id && a.animation?.mode === b.animation?.mode && a.animation?.label === b.animation?.label
    && a.animation?.actorId === b.animation?.actorId && a.animation?.partnerId === b.animation?.partnerId
    && a.object?.id === b.object?.id && a.object?.slotId === b.object?.slotId && a.object?.label === b.object?.label;
}
