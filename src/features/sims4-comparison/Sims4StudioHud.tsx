import { useEffect, useState, useSyncExternalStore } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { SimsUiStore } from '../scene/sims4/autonomy/uiStore';
import { Sims4SocialControls } from './Sims4SocialControls';
import type { SimsSocialDecision } from '../scene/sims4/interactions/social';
import { cameraState } from '../scene/cameraState';
import { toggleNavigationDebug, useSceneStore } from '../scene/store/useSceneStore';
import { RoutingDebugLegend } from '../scene/sims4/routing/RoutingDebugHelper';
import { isPausableSimsHug, SIM_LOADING, SIMS_ACTIVITY_LABELS, type SimsActivities } from '../scene/sims4/autonomy/activity';
import { isSimsMultiActor, isSimsMassage, SIMS_COMMANDS, simsCommandLabel, simsMissingStock, type SimsCommandQueue, type SimsMultiActorKind, type SimsSceneOptions, type SimsVenue } from '../scene/sims4/interactions/commands';
type HudSimsCommand = keyof typeof SIMS_COMMANDS;
import type { createAgenda, SimsAppointmentInput } from '../scene/sims4/autonomy/agenda';
import { activeBuffs, dominantEmotion, hasActiveBuff, emotionLabel, BUFF_DEFINITIONS } from '../scene/sims4/autonomy/buffs';
import { simulationClock, useSimulationTime, lifeClock } from '../scene/simulationTime';
import { SimsAgendaPanel } from './SimsAgendaPanel';
import type { SimsDayCheckpoint } from '../scene/sims4/autonomy/dayCheckpoint';
import { motiveToPercent, MOTIVES, type Motive, type Motives } from '../scene/sims4/autonomy/life';
import { SIM_PROFILES, SIMS_APPEARANCE, SIMS_LABELS, type SimId } from '../scene/sims4/autonomy/simInfo';
import { editFurnitureOffset, furnitureOffset, FURNITURE_CONTACTS, type FurnitureContact } from '../scene/sims4/postures/furnitureContacts';
import type { createSocialScenes } from '../scene/sims4/interactions/multiActorScenes';
import { HOUSEHOLD_SIZE, simsGroceryWait, type SimsHousehold } from '../scene/sims4/autonomy/household';
import { activeSentiments, relationship, SIMS_MEMORY_LABELS, SIMS_SENTIMENT_LABELS } from '../scene/sims4/autonomy/relationships';
import { getSimTraits, SIM_TRAITS } from '../scene/sims4/autonomy/traits';
import { OUTFIT_LABELS, type OutfitCategory } from '../scene/sims4/tuning';
import { getChoreState, getHouseholdObjectState, roomDustStates, type CleanlinessState } from '../scene/sims4/objects/objectStates';
import { APERITIF_SEQUENCE, DEFAULT_SCENE_SEQUENCE, SCENE_CLIPS, SCENE_PHASES, type StudioSceneClip, type StudioScenePhase, type SceneProp } from '../scene/sims4/postures/asm';
import { COMBAT_PRESETS } from '../scene/animations/combatScenarios';
import { SimsSavedDays } from './SimsSavedDays';
import type { DaySessions } from '../scene/sims4/autonomy/useDaySessions';
import { useWeather } from '../scene/Weather';
import { openInventoryTarget, type AppLogAnimationRef } from '../ui/AppConsole';
import './Sims4StudioHud.scss';

const DRINK_LABELS = { Bottle: 'Bouteille', Stemmed: 'Verre à pied', Tumbler: 'Verre', TumblerStraw: 'Verre avec paille' };

function useLiveClip(actorId: SimId): { anim: string; progress: string } | null {
  const [clip, setClip] = useState<{ anim: string; progress: string } | null>(null);
  useEffect(() => {
    const update = () => {
      const pose = cameraState.positions[actorId];
      const anim = pose?.anim ?? '';
      const duration = pose?.animDuration;
      const time = pose?.animTime;
      const progress = duration != null && Number.isFinite(duration) && duration > 0 && time != null && Number.isFinite(time)
        ? `${Math.max(0, duration - Math.min(time, duration)).toFixed(1)}/${duration.toFixed(1)}s`
        : '';
      if (!anim && !progress) {
        setClip(prev => prev === null ? prev : null);
      } else {
        setClip(prev => prev && prev.anim === anim && prev.progress === progress
          ? prev
          : { anim, progress });
      }
    };
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [actorId]);
  return clip;
}

function SimsClipProgress({ actorId }: { actorId: SimId }) {
  const clip = useLiveClip(actorId);
  if (!clip?.progress) return null;
  return (
    <span className="ms-1 text-muted font-monospace text-nowrap" title="Secondes restantes / durée totale du clip en cours">
      {clip.progress}
    </span>
  );
}

function SimsAnimationInventoryButton({ animation }: { animation: AppLogAnimationRef }) {
  return (
    <button
      type="button"
      className="btn btn-outline-danger py-0 px-1 lh-1 ms-1 align-baseline"
      style={{ fontSize: 'inherit' }}
      onClick={() => openInventoryTarget({ type: 'animation', animation })}
      title={`Ouvrir l'animation "${animation.label ?? animation.id}" dans Inventaire > Animations`}
      aria-label={`Ouvrir l'animation ${animation.id} dans Inventaire > Animations`}
    >
      <i className="bi bi-film" aria-hidden="true" />
    </button>
  );
}

function SimsLiveClipLine({ actorId }: { actorId: SimId }) {
  const clip = useLiveClip(actorId);
  if (!clip?.anim) return null;
  return (
    <small className="d-block text-muted font-monospace text-break" title="Clip en cours (secondes restantes / durée totale)">
      {clip.anim}
      {clip.progress && <span className="ms-1 text-nowrap">{clip.progress}</span>}
      <SimsAnimationInventoryButton animation={{ id: clip.anim, mode: 'solo', label: clip.anim, actorId }} />
    </small>
  );
}

function SimsNeedsSection({ needsStore, visibleSims }: {
  needsStore: StoreApi<Partial<Record<SimId, Motives>>>;
  visibleSims: readonly SimId[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className="border-top border-secondary-subtle pt-2" onToggle={e => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="text-dark user-select-none">Besoins</summary>
      {open && <SimsNeedsGrid needsStore={needsStore} visibleSims={visibleSims} />}
    </details>
  );
}

function SimsNeedsGrid({ needsStore, visibleSims }: {
  needsStore: StoreApi<Partial<Record<SimId, Motives>>>;
  visibleSims: readonly SimId[];
}) {
  const needs = useStore(needsStore);
  const simLabel = (id: SimId) => `${SIMS_APPEARANCE[id].emoji} ${SIMS_LABELS[id]}`;
  return (
    <div className="row g-2 mt-1">
      {visibleSims.map(id => (
        <div className="col-6" key={id}>
          <strong>{simLabel(id)}</strong>
          <div className="text-muted">Place {SIM_PROFILES[id].seat} · {DRINK_LABELS[SIM_PROFILES[id].drink]}</div>
          {cameraState.positions[id]?.outfit && (
            <div className="text-muted">Tenue · {OUTFIT_LABELS[cameraState.positions[id].outfit as OutfitCategory] ?? cameraState.positions[id].outfit}</div>
          )}
          <div className="d-flex flex-wrap gap-1 my-1">
            {getSimTraits(id).map(trait => (
              <span key={trait} className="badge text-bg-light border">{SIM_TRAITS[trait].label}</span>
            ))}
          </div>
          {(Object.keys(MOTIVES) as Motive[]).map(need => {
            const raw = Math.round(needs[id]?.[need] ?? 100);
            const percent = motiveToPercent(raw);
            const barClass = raw >= 25 ? 'bg-success' : raw >= -40 ? 'bg-warning' : 'bg-danger';
            return <div key={need} className="mb-1">
              <div className="d-flex justify-content-between gap-1">
                <span>{MOTIVES[need].label}</span><span>{raw}</span>
              </div>
              <div className="progress" style={{ height: '4px' }} role="progressbar" aria-valuenow={raw} aria-valuemin={-100} aria-valuemax={100}>
                <div className={`progress-bar ${barClass}`} style={{ width: `${percent}%` }} />
              </div>
            </div>;
          })}
        </div>
      ))}
    </div>
  );
}

export function Sims4StudioHud({
  simsUi, activitiesStore, needsStore, simsHousehold, agenda, scenes, commandQueue,
  visibleSims, selectedSim: initiator, guest, onGuest, onSaveAppointment, onCancelAppointment,
  checkpoint, sessions, onReplay, onResumeDay, onClose, onSocialDecision,
}: {
  simsUi: SimsUiStore;
  activitiesStore: StoreApi<SimsActivities>;
  needsStore: StoreApi<Partial<Record<SimId, Motives>>>;
  simsHousehold: SimsHousehold;
  agenda: ReturnType<typeof createAgenda>;
  scenes: ReturnType<typeof createSocialScenes>;
  commandQueue: SimsCommandQueue;
  visibleSims: readonly SimId[];
  selectedSim: SimId;
  guest: SimId | undefined;
  onGuest: (id: SimId) => void;
  onSaveAppointment: (input: SimsAppointmentInput, id?: number) => string | undefined;
  onCancelAppointment: (id: number) => void;
  checkpoint: SimsDayCheckpoint;
  sessions: DaySessions;
  onReplay: () => void;
  onResumeDay: () => void;
  onClose: () => void;
  onSocialDecision: (decision: SimsSocialDecision) => void;
}) {
  const {
    status, moods, household, relations, commands, agendaChanges, group, social: interaction, hugControls, furnitureContacts,
  } = useStore(simsUi, useShallow(state => ({
    status: state.status, moods: state.moods, household: state.household, relations: state.relations,
    commands: state.commands, agendaChanges: state.agendaChanges, group: state.group, social: state.social,
    hugControls: state.hugControls, furnitureContacts: state.furnitureContacts,
  })));
  const inventory = simsHousehold.inventory();
  const appointments = agendaChanges ?? agenda.events;
  const { setHugControls, setFurnitureContacts } = simsUi;
  const allReady = useSyncExternalStore(checkpoint.subscribe, () => checkpoint.allReady);
  const blockedRoute = useSyncExternalStore(checkpoint.subscribe, () => checkpoint.block);
  const currentActivity = useStore(activitiesStore, s => s[initiator] ?? SIM_LOADING);
  const hugging = useStore(activitiesStore, s => Object.values(s).some(isPausableSimsHug));
  const debugActors = useSceneStore(state => state.layers.debugNpcCollisions);
  const debugFurniture = useSceneStore(state => state.layers.debugFurnitureCollisions);
  const npcCollisions = useSceneStore(state => state.layers.npcCollisions);
  const simulationMinute = useSimulationTime(state => state.minute);
  const canRecover = hasActiveBuff(moods[initiator], 'exercised', simulationMinute);
  const actorBuffs = activeBuffs(moods[initiator], simulationMinute);
  const actorEmotion = dominantEmotion(actorBuffs, simulationMinute);
  const commandLabels = { waiting: 'en attente', running: 'en cours', cancelling: 'annulation en cours',
    paused: 'en pause · besoin urgent', cancelled: 'annulé', done: 'terminé' };
  const [contactClip, setContactClip] = useState<string>();
  const [modelContact, setModelContact] = useState(true);
  const [venue, setVenue] = useState<SimsVenue>('beds');
  const [savedDay, setSavedDay] = useState(false);
  const doubleBed = useSceneStore(state => state.furniture.bedDouble);
  const [multiActorKind, setMultiActorKind] = useState<SimsMultiActorKind>('table');
  const [combatPreset, setCombatPreset] = useState<string>('');
  const [excludedGuests, setExcludedGuests] = useState<SimId[]>([]);
  const partners = visibleSims.filter(id => id !== initiator);
  const guests = partners.filter(id => !excludedGuests.includes(id));
  const [sequence, setSequence] = useState(DEFAULT_SCENE_SEQUENCE);
  const [sceneProp, setSceneProp] = useState<SceneProp>();
  const [hugJoinError, setHugJoinError] = useState<SimId>();
  const outdoorUnavailable = useWeather(state => state.enabled && (state.rain > 0 || state.snow > 0));
  const commandsDisabled = status === 'loading' || checkpoint.reviewing || sessions.busy && !sessions.observing;
  const groupUnavailable = commandsDisabled || guests.length < 2;
  const onCommand = (actor: SimId, command: HudSimsCommand, partner?: SimId, guests?: SimId[], venue?: SimsVenue, options?: SimsSceneOptions) =>
    commandQueue.enqueue(actor, { ...options, command, partner, guests, venue });
  const groceryWait = simsGroceryWait(inventory);
  const lastPurchase = inventory.lastPurchase && lifeClock(inventory.lastPurchase.minutes);
  const contactModel = modelContact ? initiator : undefined;
  const contactOffset = furnitureOffset(furnitureContacts, furnitureContacts.target, contactClip, contactModel);
  const simLabel = (id: SimId) => `${SIMS_APPEARANCE[id].emoji} ${SIMS_LABELS[id]}`;
  return (
    <section
      className="sims4-studio-hud position-fixed start-0 m-2 p-2 glass-card text-dark d-grid gap-2 small overflow-auto"
      aria-label="Commandes du foyer Sims"
    >
      <header className="sims4-studio-hud__header d-flex align-items-start justify-content-between gap-2">
        <div aria-live="polite" aria-label="Activité du Sim actif">
          <strong>{simLabel(initiator)} ({visibleSims.length})</strong>
          <div className="text-muted">
            {SIMS_ACTIVITY_LABELS[currentActivity.status]}
            {currentActivity.status === 'walking' && currentActivity.walkStyle ? ` · ${currentActivity.walkStyle}` : ''}
          </div>
          {currentActivity.reason && (
            <small className="d-block text-dark text-break">
              {currentActivity.reason}
              {currentActivity.animation && (
                <>
                  <SimsClipProgress actorId={initiator} />
                  <SimsAnimationInventoryButton animation={currentActivity.animation} />
                </>
              )}
            </small>
          )}
          {!currentActivity.animation && <SimsLiveClipLine actorId={initiator} />}
          {currentActivity.next && <small className="d-block text-primary text-break">
            {currentActivity.next.tentative ? 'Envisagée' : 'Prochaine activité'} · {currentActivity.next.label}
          </small>}
          {actorBuffs.length > 0 && <div className="d-flex flex-wrap align-items-center gap-1 mt-1" aria-label="Émotion et buffs actifs">
            <span className={`badge ${actorEmotion.emotion === 'uncomfortable' ? 'text-bg-danger' : actorEmotion.emotion === 'tense' ? 'text-bg-warning' : actorEmotion.emotion === 'energized' ? 'text-bg-info' : 'text-bg-success'}`}>
              {emotionLabel(actorEmotion.emotion, actorEmotion.score)} +{actorEmotion.score}
            </span>
            {actorBuffs.map(buff => (
              <span key={buff.kind} className="badge text-bg-secondary" title={BUFF_DEFINITIONS[buff.kind].cause}>
                {BUFF_DEFINITIONS[buff.kind].label}
              </span>
            ))}
          </div>}
        </div>
        <button type="button" className="btn-close" disabled={sessions.busy} onClick={onClose} aria-label="Masquer le panneau du foyer" title="Masquer le panneau du foyer" />
      </header>
      <button type="button" className="btn btn-sm btn-danger" disabled={commandsDisabled || !guest}
        onClick={() => onCommand(initiator, 'hug', guest)}>Ajouter un câlin au jardin</button>
      {hugging && <button type="button" className="btn btn-sm btn-outline-secondary" disabled={commandsDisabled}
        onClick={() => setHugControls({ ...hugControls, paused: !hugControls.paused })}>
        {hugControls.paused ? 'Reprendre le câlin' : 'Mettre le câlin en pause'}
      </button>}
      <details className="border-top border-secondary-subtle pt-2">
        <summary className="text-dark user-select-none">Contacts des meubles</summary>
        <div className="d-grid gap-2 mt-2">
          <select aria-label="Contact à régler" className="form-select form-select-sm" value={furnitureContacts.target}
            onChange={event => setFurnitureContacts({ ...furnitureContacts, target: event.target.value as FurnitureContact })}>
            {(Object.entries(FURNITURE_CONTACTS) as [FurnitureContact, string][]).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <label className="d-grid gap-1">
            Modèle du calage
            <select className="form-select form-select-sm" value={modelContact ? 'model' : 'shared'}
              onChange={event => setModelContact(event.target.value === 'model')}>
              <option value="model">Modèle observé</option>
              <option value="shared">Commun aux modèles</option>
            </select>
          </label>
          <div className="d-flex flex-wrap gap-1" role="group" aria-label="Portée du calage">
            <button type="button" className={`btn btn-sm ${contactClip ? 'btn-outline-secondary' : 'btn-primary'}`}
              onClick={() => setContactClip(undefined)} aria-pressed={!contactClip}>Par meuble</button>
            <button type="button" className={`btn btn-sm ${contactClip ? 'btn-primary' : 'btn-outline-secondary'}`}
              disabled={status === 'loading'} onClick={() => {
                const clip = cameraState.positions[initiator]?.anim;
                if (clip) setContactClip(clip);
              }}>Animation en cours</button>
          </div>
          {contactClip && <small className="text-break" aria-live="polite">{contactClip}</small>}
          <div className="row g-1">
            {['X', 'Y', 'Z'].map((axis, index) => <label key={axis} className="col-4">{axis} (cm)
              <input type="number" step="1" className="form-control form-control-sm"
                value={contactOffset[index]}
                onChange={event => {
                  const value = event.target.valueAsNumber;
                  if (!Number.isFinite(value)) return;
                  const offset = [...contactOffset] as [number, number, number];
                  offset[index] = value;
                  setFurnitureContacts(editFurnitureOffset(furnitureContacts, contactClip, offset, contactModel));
                }} />
            </label>)}
          </div>
          <div className="d-flex flex-wrap gap-1">
            <button type="button" className="btn btn-sm btn-outline-primary" aria-pressed={furnitureContacts.show}
              onClick={() => setFurnitureContacts({ ...furnitureContacts, show: !furnitureContacts.show })}>Repères des meubles</button>
            <button type="button" className="btn btn-sm btn-outline-secondary" aria-pressed={furnitureContacts.ik}
              onClick={() => setFurnitureContacts({ ...furnitureContacts, ik: !furnitureContacts.ik })}>IK des membres</button>
            <button type="button" className="btn btn-sm btn-outline-secondary" aria-pressed={furnitureContacts.paused} disabled={commandsDisabled}
              onClick={() => setFurnitureContacts({ ...furnitureContacts, paused: !furnitureContacts.paused })}>
              {furnitureContacts.paused ? 'Reprendre' : 'Figer la pose'}
            </button>
            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() =>
              setFurnitureContacts(editFurnitureOffset(furnitureContacts, contactClip, undefined, contactModel))}>Réinitialiser le calage</button>
          </div>
          {furnitureContacts.show && <small><span className="text-primary">Contact du Sim</span> · <span className="text-warning-emphasis">Cible</span></small>}
        </div>
      </details>
      <details className="border-top border-secondary-subtle pt-2">
        <summary className="text-dark user-select-none">Actions à la demande</summary>
        <div className="d-grid gap-2 mt-2">
          {group?.hug && <div className="border border-secondary-subtle bg-white bg-opacity-25 rounded p-2" aria-label="Câlin collectif">
            <div className="fw-semibold">Câlin collectif</div>
            {visibleSims.map(id => {
              const present = group.seated.includes(id);
              const coming = group.arriving.includes(id);
              return <div key={id} className="d-flex flex-wrap justify-content-between align-items-center gap-1 mt-1">
                <span>{simLabel(id)}{present ? ' · Présent' : coming ? ' · En route' : ''}</span>
                {!present && !coming && group.seated.length + group.arriving.length === 2 && <>
                  <button type="button" className="btn btn-sm btn-outline-secondary" disabled={commandsDisabled}
                    aria-label={`Rejoindre le câlin pour ${simLabel(id)}`}
                    onClick={() => setHugJoinError(scenes.requestJoin(id) ? undefined : id)}>Rejoindre</button>
                  {hugJoinError === id && <small role="status">Ce Sim est occupé. Réessayez quand il est disponible.</small>}
                </>}
              </div>;
            })}
          </div>}
          {group && !group.hug && <div className="border border-secondary-subtle bg-white bg-opacity-25 rounded p-2" aria-label="Discussion en cours">
            <div className="fw-semibold">{group.indoors ? 'Discussion à l’intérieur' : 'Discussion en cours'}</div>
            {visibleSims.map(id => {
              const attending = group.seated.includes(id);
              const arriving = group.arriving.includes(id);
              const away = group.away.includes(id);
              const departing = group.departing.includes(id);
              const member = attending || arriving || away;
              return <div key={id} className="d-flex flex-wrap justify-content-between align-items-center gap-1 mt-1">
                <span>{simLabel(id)}{attending ? ' · Présent' : away ? ' · Aux toilettes' : arriving ? ' · Rejoint le groupe' : departing ? ' · S’en va' : ''}</span>
                <button type="button" className="btn btn-sm btn-outline-secondary" disabled={commandsDisabled || departing}
                  aria-label={`${member ? 'Quitter le groupe' : 'Rejoindre le groupe'} pour ${simLabel(id)}`}
                  onClick={() => member ? scenes.requestLeave(id) : scenes.requestJoin(id)}>{member ? 'Quitter' : 'Rejoindre'}</button>
              </div>;
            })}
          </div>}
          <div className="small text-muted" role="status" aria-label="Portions au frigo">
            {household.portions} {household.portions === 1 ? 'portion au frigo' : 'portions au frigo'}
          </div>
          <div className="row g-1">
            <label className="col-6">{multiActorKind === 'visit' ? 'Invité' : 'Partenaire'}
              <select className="form-select form-select-sm" value={guest ?? ''} disabled={!guest}
                onChange={event => onGuest(event.target.value as SimId)}>
                {!guest && <option value="">Aucun</option>}
                {partners.map(id => <option key={id} value={id}>{simLabel(id)}</option>)}
              </select>
            </label>
            <label className="col">Scène sociale
              <select className="form-select form-select-sm" value={multiActorKind} onChange={event => setMultiActorKind(event.target.value as SimsMultiActorKind)}>
                {(['table', 'groupTable', 'hug', 'comfortHug', 'groupHug', 'mutualMassage', 'danceTogether', 'mealTogether', 'visit', 'disagreement', 'reconciliation', 'combat'] as const).map(kind => <option key={kind} value={kind}>{SIMS_COMMANDS[kind]}</option>)}
              </select>
            </label>
            <div className="col-auto align-self-end">
              <button type="button" className="btn btn-sm btn-outline-secondary" disabled={commandsDisabled
                || !guest || (multiActorKind === 'reconciliation' && !relationship(relations, initiator, guest).disagreement)
                || (multiActorKind === 'groupTable' && (guests.length < 2 || venue === 'beds' && doubleBed && guests.length > 2))}
                onClick={() => multiActorKind === 'groupTable'
                  ? onCommand(initiator, multiActorKind, undefined, guests, venue)
                  : onCommand(initiator, multiActorKind, guest, undefined, undefined, multiActorKind === 'combat' && combatPreset ? { combatPreset } : undefined)}>
                {multiActorKind === 'groupTable' ? 'Ajouter le groupe' : multiActorKind === 'visit' ? 'Ajouter la visite' : 'Ajouter la scène multi-acteurs'}</button>
            </div>
          </div>
          <Sims4SocialControls interaction={interaction} disabled={commandsDisabled}
            label={simLabel} onDecision={onSocialDecision} />
          <div className="d-flex flex-wrap gap-1" role="group" aria-label={`Activité et récupération pour ${simLabel(initiator)}`}>
            {(['yoga', 'dance'] as const).map(command => <button key={command} type="button" className="btn btn-sm btn-outline-secondary"
              disabled={commandsDisabled} onClick={() => onCommand(initiator, command)}>{SIMS_COMMANDS[command]}</button>)}
            {canRecover && (['shoulderMassage', 'legMassage'] as const).map(command => <button key={command} type="button" className="btn btn-sm btn-outline-secondary"
              disabled={commandsDisabled || !guest || commands[initiator]?.some(request => isSimsMassage(request.command))}
              onClick={() => onCommand(initiator, command, guest)}>{SIMS_COMMANDS[command]}</button>)}
          </div>
          {multiActorKind === 'combat' && <label className="d-grid gap-1">
            Scénario de combat
            <select className="form-select form-select-sm" value={combatPreset} onChange={event => setCombatPreset(event.target.value)}>
              <option value="">Aléatoire (semi-scénarisé)</option>
              {COMBAT_PRESETS.map(preset => (
                <option key={preset.id} value={preset.id}>{preset.label}</option>
              ))}
            </select>
          </label>}
          {multiActorKind === 'groupTable' && <label className="d-grid gap-1">
            Lieu de la discussion
            <select className="form-select form-select-sm" value={venue} onChange={event => setVenue(event.target.value as SimsVenue)}>
              <option value="tables">Tables du jardin</option>
              <option value="sofas">Canapés du jardin</option>
              <option value="beds">Bords des lits</option>
            </select>
            {venue === 'beds' && doubleBed && <small>Trois places sur le lit double</small>}
          </label>}
          {multiActorKind === 'groupTable' && <fieldset className="d-flex flex-wrap gap-2">
            <legend className="small mb-1">Invités</legend>
            {partners.map(id => <label key={id} className="form-check">
              <input className="form-check-input" type="checkbox" checked={guests.includes(id)}
                onChange={event => setExcludedGuests(event.target.checked ? excludedGuests.filter(actor => actor !== id) : [...excludedGuests, id])} />
              {simLabel(id)}
            </label>)}
          </fieldset>}
          {multiActorKind === 'groupTable' && <>
            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={groupUnavailable || outdoorUnavailable}
              onClick={() => onCommand(initiator, 'groupTable', undefined, guests, 'tables', { sequence: APERITIF_SEQUENCE, aperitif: true })}>
              {outdoorUnavailable ? 'Apéro au jardin · météo défavorable' : 'Lancer l’apéro autour du plateau'}
            </button>
            <details className="border border-secondary-subtle bg-white bg-opacity-25 rounded p-2">
              <summary>Éditeur ASM de groupe</summary>
              <p className="small mt-2 mb-1">L’arrivée et le relèvement utilisent les assises du lieu choisi. Pour ajuster les contacts IK d’un modèle, ouvrir « Contacts des meubles ».</p>
              {venue === 'tables' && <label className="d-grid mb-2">Objet par rôle
                <select className="form-select form-select-sm" value={sceneProp ?? ''} onChange={event => {
                  const prop = event.target.value;
                  setSceneProp(prop === 'cup' || prop === 'plate' ? prop : undefined);
                }}>
                  <option value="">Aucun</option><option value="cup">Tasse</option><option value="plate">Assiette</option>
                </select>
              </label>}
              {(Object.keys(SCENE_PHASES) as StudioScenePhase[]).map(phase => <fieldset key={phase} className="row g-1 mb-2">
                <legend className="small mb-0">{SCENE_PHASES[phase]}</legend>
                {(['host', 'guest'] as const).map(role => <label key={role} className="col-4">
                  {role === 'host' ? 'Hôte' : 'Invités'}
                  <select className="form-select form-select-sm" value={sequence[phase][role]} onChange={event => {
                    const clip = event.target.value as StudioSceneClip;
                    setSequence(current => ({ ...current, [phase]: { ...current[phase], [role]: clip } }));
                  }}>
                    {Object.entries(SCENE_CLIPS).map(([clip, label]) => <option key={clip} value={clip}>{label}</option>)}
                  </select>
                </label>)}
                <label className="col-4">Secondes
                  <input type="number" className="form-control form-control-sm" min={1} max={60} value={sequence[phase].seconds}
                    onChange={event => {
                      const seconds = event.currentTarget.valueAsNumber;
                      if (seconds >= 1 && seconds <= 60) setSequence(current => ({ ...current, [phase]: { ...current[phase], seconds } }));
                    }} />
                </label>
              </fieldset>)}
              <button type="button" className="btn btn-sm btn-outline-secondary" disabled={groupUnavailable || (venue === 'beds' && doubleBed && guests.length > 2)}
                onClick={() => onCommand(initiator, 'groupTable', undefined, guests, venue, { sequence, prop: venue === 'tables' ? sceneProp : undefined })}>Tester la séquence</button>
            </details>
          </>}
          <div className="d-flex flex-wrap gap-1" role="group" aria-label={`Actions pour ${simLabel(initiator)}`}>
            {(Object.entries(SIMS_COMMANDS) as [HudSimsCommand, string][]).filter(([command]) => !isSimsMultiActor(command) && command !== 'yoga').map(([command, title]) => (
              <button key={command} type="button" className="btn btn-sm btn-outline-secondary"
                aria-label={`${title} pour ${simLabel(initiator)}`} disabled={commandsDisabled}
                onClick={() => onCommand(initiator, command)}>{title}</button>
            ))}
          </div>
          <div>
            <div className="fw-semibold">File de {simLabel(initiator)}</div>
            {!commands[initiator]?.length && <small className="text-muted">Aucune action en file</small>}
            <ol className="ps-3 mb-0" aria-label={`File de ${simLabel(initiator)}`}>
              {commands[initiator]?.map((request, index, queue) => {
                const movable = request.phase === 'waiting' && request.eventId === undefined;
                const canMove = (at: number) => movable && queue[at]?.phase === 'waiting' && queue[at]?.eventId === undefined;
                const reason = index > 0 ? simsMissingStock(request, household, HOUSEHOLD_SIZE) ?? 'Attend son tour'
                  : (request.phase === 'waiting' ? simsMissingStock(request, household, HOUSEHOLD_SIZE) : undefined)
                    ?? (currentActivity.status === 'waiting' || currentActivity.status === 'blocked' ? currentActivity.reason : undefined);
                const requestLabel = simsCommandLabel(request);
                return <li key={request.id} className="mt-1">
                  <div className="text-primary" role="status">{requestLabel} · {commandLabels[request.phase]}
                    {request.partner && ` · ${simLabel(request.partner)}`}
                    {request.guests && ` · ${request.guests.map(simLabel).join(', ')}`}
                  </div>
                  {reason && <div className="text-warning-emphasis">{reason}</div>}
                  {(request.phase !== 'cancelling' && (request.eventId === undefined || request.phase !== 'waiting')) &&
                    <div className="d-flex gap-1 mt-1">
                      {movable && <>
                        <button type="button" className="btn btn-sm btn-outline-secondary py-0" disabled={commandsDisabled || !canMove(index - 1)}
                          aria-label={`Monter ${requestLabel}`} onClick={() => commandQueue.move(initiator, request.id, -1)}>↑</button>
                        <button type="button" className="btn btn-sm btn-outline-secondary py-0" disabled={commandsDisabled || !canMove(index + 1)}
                          aria-label={`Descendre ${requestLabel}`} onClick={() => commandQueue.move(initiator, request.id, 1)}>↓</button>
                      </>}
                      <button type="button" className="btn btn-sm btn-outline-secondary py-0"
                        disabled={commandsDisabled} onClick={() => commandQueue.remove(initiator, request.id)}>{movable ? 'Retirer' : 'Annuler'}</button>
                    </div>}
                </li>;
              })}
            </ol>
          </div>
        </div>
      </details>
      <SimsAgendaPanel events={appointments} disabled={commandsDisabled} save={onSaveAppointment} cancel={onCancelAppointment} />
      <details className="border-top border-secondary-subtle pt-2">
        <summary className="text-dark user-select-none">Journée et navigation</summary>
        <div className="d-grid gap-2 mt-2">
          <button type="button" className="btn btn-sm btn-outline-secondary" aria-pressed={debugActors && debugFurniture} onClick={toggleNavigationDebug}>
            Contours de navigation (J)
          </button>
          {(debugActors || debugFurniture) && <RoutingDebugLegend furniture={debugFurniture} actors={debugActors} npcCollisions={npcCollisions} />}
          <SimsSavedDays sessions={sessions} disabled={!allReady || checkpoint.reviewing} />
          <button type="button" className="btn btn-sm btn-outline-secondary" disabled={status === 'loading' || checkpoint.reviewing || sessions.busy}
            onClick={() => { checkpoint.save(); setSavedDay(true); }}>
            Sauvegarder la journée
          </button>
          {savedDay && <small role="status">Journée sauvegardée</small>}
          <button type="button" className="btn btn-sm btn-outline-secondary" disabled={!blockedRoute || status === 'loading' || sessions.busy} onClick={onReplay}>
            Rejouer le dernier trajet bloqué
          </button>
          {checkpoint.reviewing && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={onResumeDay}>
            Reprendre la journée sauvegardée
          </button>}
          {blockedRoute && <small>{simLabel(blockedRoute.actor)} · {blockedRoute.reason}</small>}
        </div>
      </details>
      <details className="border-top border-secondary-subtle pt-2">
        <summary className="text-dark user-select-none">Maison et relations</summary>
        <div className="d-grid gap-2 mt-2">
          <div>{inventory.ingredients} portions d’ingrédients</div>
          <div>Solde des courses · {inventory.groceryCredits} crédits</div>
          <div>Dernier achat · {lastPurchase
            ? `${inventory.lastPurchase!.quantity} portions · J${lastPurchase.day} à ${lastPurchase.time}` : 'Aucun'}</div>
          {groceryWait && <div className="text-warning-emphasis" role="status">{groceryWait}</div>}
          {(() => {
            const fridge = simsUi.objectStates.get('fridge') ?? getHouseholdObjectState('fridge', household);
            const oven = simsUi.objectStates.get('oven');
            const badge = (state: CleanlinessState) => state === 'dirty'
              ? { cls: 'text-bg-danger', label: 'À nettoyer' }
              : state === 'used' ? { cls: 'text-bg-warning', label: 'Usé' } : { cls: 'text-bg-success', label: 'Propre' };
            const chores: Array<[string, ReturnType<typeof getChoreState>]> = [
              ['Vaisselle', getChoreState('dishes', household)],
              ['Plan de travail', getChoreState('cleanCounter', household)],
              ['Évier', getChoreState('cleanSink', household)],
              ['Lavabo', getChoreState('cleanBasin', household)],
              ['Toilettes', getChoreState('cleanToilet', household)],
              ['Douche', getChoreState('cleanShower', household)],
              ['Baignoire', getChoreState('cleanBathtub', household)],
            ];
            const rooms = roomDustStates(household);
            return <>
              <div>Frigo · {fridge.servings ?? 0} portions · {fridge.ingredients ?? 0} ingrédients{fridge.power ? ' · Ouvert' : ''}</div>
              {oven?.power !== undefined && <div>Four · {oven.power ? 'Allumé' : 'Éteint'}</div>}
              {chores.map(([label, state]) => {
                const info = badge(state.cleanliness);
                return <div key={state.chore} className="d-flex justify-content-between align-items-center gap-2">
                  <span>{label} · {state.dirt}/{state.threshold}</span>
                  <span className={`badge ${info.cls}`}>{info.label}</span>
                </div>;
              })}
              <div className="fw-semibold mt-1">Poussière des sols (aspirateur)</div>
              {rooms.map(room => {
                const cls = room.cleanliness === 'dirty' ? 'text-bg-danger'
                  : room.cleanliness === 'used' ? 'text-bg-warning' : 'text-bg-success';
                const label = room.cleanliness === 'dirty' ? 'À aspirer'
                  : room.cleanliness === 'used' ? 'Poussiéreux' : 'Propre';
                return <div key={room.room} className="d-flex justify-content-between align-items-center gap-2">
                  <span>{room.label} · {room.dust}%</span>
                  <span className={`badge ${cls}`}>{label}</span>
                </div>;
              })}
            </>;
          })()}
          <ul className="list-unstyled mb-0" aria-label={`Relations de ${simLabel(initiator)}`}>
            {partners.map(id => {
              const relation = relationship(relations, initiator, id);
              const { encounters, memories, disagreement, friendship, romance } = relation;
              const sentiments = activeSentiments(relation, simulationClock.minutes);
              return <li key={id} className="mb-1">
                <details>
                  <summary>{simLabel(id)} · Amitié {friendship} · Romance {romance} · {encounters} rencontre{encounters === 1 ? '' : 's'}</summary>
                  {sentiments.length > 0 && <div className="d-flex flex-wrap gap-1 my-1">
                    {sentiments.map(sentiment => (
                      <span key={sentiment.kind} className="badge text-bg-info">{SIMS_SENTIMENT_LABELS[sentiment.kind]}</span>
                    ))}
                  </div>}
                  {disagreement && <div className="text-warning-emphasis">Désaccord en cours</div>}
                  {memories.length ? <ul className="ps-3 mb-1">
                    {memories.map(({ kind, minutes }, index) => {
                      const { day, time } = lifeClock(minutes);
                      return <li key={index}>{SIMS_MEMORY_LABELS[kind]} · J{day} à {time}</li>;
                    })}
                  </ul> : <div>Aucun souvenir marquant</div>}
                </details>
              </li>;
            })}
          </ul>
        </div>
      </details>
      <SimsNeedsSection needsStore={needsStore} visibleSims={visibleSims} />
      <details className="border-top border-secondary-subtle pt-2">
        <summary className="text-dark user-select-none">Options</summary>
        <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
          <button type="button" className={`btn btn-sm ${hugControls.showContacts ? 'btn-primary' : 'btn-outline-primary'}`}
            aria-pressed={hugControls.showContacts}
            onClick={() => setHugControls({ ...hugControls, showContacts: !hugControls.showContacts })}>Contacts du câlin</button>
          {hugControls.showContacts && <>
            <button type="button" className="btn btn-sm btn-outline-secondary" aria-pressed={hugControls.ik}
              onClick={() => setHugControls({ ...hugControls, ik: !hugControls.ik })}>IK du câlin</button>
            <div className="w-100"><span className="text-primary">Poignets</span> · <span className="text-warning-emphasis">Cibles</span></div>
          </>}
          {import.meta.env.MODE !== 'pages' && <a className="btn btn-sm btn-outline-secondary" href="/sims4-comparison.html" target="_blank" rel="noopener noreferrer">
            Comparateur
          </a>}
        </div>
      </details>
    </section>
  );
}
