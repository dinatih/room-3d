import { useState } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { Sims4LaraEditor } from './Sims4LaraEditor';
import { Sims4SocialControls } from './Sims4SocialControls';
import type { SimsHairStyle, SimsSocialDecision, SimsSocialInteraction } from '../scene/character/simsSocial';
import type { Sims4LaraLook } from './sims4Lara';
import type { SimsaStatus } from '../scene/character/Simsa';
import { cameraState } from '../scene/cameraState';
import { useSceneStore } from '../scene/store/useSceneStore';
import { isPausableSimsHug, SIM_LOADING, SIMS_ACTIVITY_LABELS, type SimsActivities } from '../scene/character/simsActivity';
import type { HugControls } from './sims4Hug';
import { isSimsDuo, isSimsMassage, SIMS_COMMANDS, simsMissingStock, type SimsCommand, type SimsCommandQueue, type SimsCommandQueues, type SimsDuoKind, type SimsSceneOptions, type SimsVenue } from '../scene/character/simsaCommands';
import type { SimsAppointment, SimsAppointmentInput } from '../scene/character/simsAgenda';
import { activeSimsMood, SIMS_MOODS, type SimsMoods } from '../scene/character/simsMoods';
import { simulationClock, useSimulationTime, lifeClock } from '../scene/simulationTime';
import { SimsAgendaPanel } from './SimsAgendaPanel';
import type { SimsDayCheckpoint } from '../scene/character/simsDayCheckpoint';
import { NEEDS, type Need, type Needs } from '../scene/character/simsaLife';
import { ALL_LARA_CHARACTERS } from '../scene/characterConfig';
import { EXTRA_SIMS, SIM_PROFILES, SIMS_LABELS, type StudioSimId } from '../scene/character/simsProfiles';
import { editFurnitureOffset, furnitureOffset, FURNITURE_CONTACTS, type FurnitureContact, type FurnitureContacts } from '../scene/character/simsFurnitureContacts';
import { otherSims, type SimsGroupSnapshot } from '../scene/character/simsDuoScenes';
import { HOUSEHOLD_SIZE, simsGroceryWait, type SimsHouseholdState } from '../scene/character/simsHousehold';
import { relationship, SIMS_MEMORY_LABELS, type SimsRelations } from '../scene/character/simsRelationships';
import { APERITIF_SEQUENCE, DEFAULT_STUDIO_SEQUENCE, SCENE_CLIPS, SCENE_PHASES, type StudioSceneClip, type StudioScenePhase, type StudioSceneProp } from '../scene/character/simsStudioAsm';
import { SimsSavedDays } from './SimsSavedDays';
import type { SimsDaySessions } from '../scene/character/useSimsDaySessions';
import { useWeather } from '../scene/Weather';
import './Sims4StudioHud.scss';

const MAIN_SIMS = [['simsa', 'Simsa'], ['lara-sim', 'Lara Sim']] as const;
const SIMS = [...MAIN_SIMS, ...EXTRA_SIMS.map(({ id, label }) => [id, label] as const)] as const;
const DRINK_LABELS = { Bottle: 'Bouteille', Stemmed: 'Verre à pied', Tumbler: 'Verre', TumblerStraw: 'Verre avec paille' };


const CAMERA_MODES = [['follow', 'Suivre'], ['fpv', 'FPV']] as const;

function SimsCameraButtons({ id, label, loading }: { id: StudioSimId; label: string; loading: boolean }) {
  const activeMode = useSceneStore(state => state.cameraTarget === id ? state.cameraMode : null);
  return (
    <div className="btn-group btn-group-sm" role="group" aria-label={`Caméra de ${label}`}>
      {CAMERA_MODES.map(([mode, title]) => (
        <button key={mode} type="button" className={`btn ${activeMode === mode ? 'btn-light' : 'btn-outline-light'}`}
          disabled={loading} aria-pressed={activeMode === mode} onClick={() => {
            if (activeMode === mode) document.dispatchEvent(new CustomEvent('camera-mode', { detail: 'reset-orbit' }));
            else if (cameraState.animalViews[id]) document.dispatchEvent(new CustomEvent('camera-subject', { detail: { id, mode } }));
          }}>{title} {label}</button>
      ))}
    </div>
  );
}

export function Sims4StudioHud({ status, observedSim, activitiesStore, laraLook, lucia, laraAurigId, onLaraAurigChange, onLaraLook, onClose, hugControls, onHugControls, commands, household, inventory, relations, commandQueue, selectedSim: initiator, onSelectSim, guest, onGuest, appointments, onSaveAppointment, onCancelAppointment, needsStore, moods, furnitureContacts, onFurnitureContacts, checkpoint, sessions, onReplay, onResumeDay, group, onGroupJoin, onGroupLeave, interaction, favoriteHair, onSocialDecision }: {
  status: SimsaStatus;
  observedSim: StudioSimId;
  activitiesStore: StoreApi<SimsActivities>;
  laraLook: Sims4LaraLook;
  laraAurigId: string;
  onLaraAurigChange: (id: string) => void;
  onLaraLook: (look: Sims4LaraLook, path: string) => void;
  lucia: boolean;
  interaction?: SimsSocialInteraction;
  favoriteHair: readonly SimsHairStyle[];
  onSocialDecision: (decision: SimsSocialDecision) => void;
  onClose: () => void;
  commands: SimsCommandQueues;
  household: SimsHouseholdState;
  inventory: SimsHouseholdState;
  relations: SimsRelations;
  furnitureContacts: FurnitureContacts;
  onFurnitureContacts: (controls: FurnitureContacts) => void;
  moods: SimsMoods;
  needsStore: StoreApi<Partial<Record<StudioSimId, Needs>>>;
  commandQueue: SimsCommandQueue;
  selectedSim: StudioSimId;
  onSelectSim: (id: StudioSimId) => void;
  guest: StudioSimId;
  onGuest: (id: StudioSimId) => void;
  appointments: SimsAppointment[];
  onSaveAppointment: (input: SimsAppointmentInput, id?: number) => string | undefined;
  onCancelAppointment: (id: number) => void;
  checkpoint: SimsDayCheckpoint;
  sessions: SimsDaySessions;
  onReplay: () => void;
  onResumeDay: () => void;
  group?: SimsGroupSnapshot;
  onGroupJoin: (actor: StudioSimId) => boolean;
  onGroupLeave: (actor: StudioSimId) => void;
  hugControls: HugControls;
  onHugControls: (controls: HugControls) => void;
}) {
  const activities = useStore(activitiesStore);
  const needs = useStore(needsStore);
  useSimulationTime(state => state.minute);
  const { minutes } = simulationClock;
  const moodLine = (id: StudioSimId) => {
    const mood = activeSimsMood(moods[id], minutes);
    if (!mood) return 'Humeur neutre';
    const { label, cause } = SIMS_MOODS[mood.kind];
    return `${label} · ${cause} · ${Math.ceil(mood.until - minutes)} min`;
  };
  const commandLabels = { waiting: 'en attente', running: 'en cours', cancelling: 'annulation en cours',
    paused: 'en pause · besoin urgent', cancelled: 'annulé', done: 'terminé' };
  const [editing, setEditing] = useState(false);
  const [contactClip, setContactClip] = useState<string>();
  const [modelContact, setModelContact] = useState(true);
  const [venue, setVenue] = useState<SimsVenue>('tables');
  const [savedDay, setSavedDay] = useState(false);
  const doubleBed = useSceneStore(state => state.furniture.bedDouble);
  const [duoKind, setDuoKind] = useState<SimsDuoKind>('table');
  const [guests, setGuests] = useState(() => otherSims(initiator));
  const [sequence, setSequence] = useState(DEFAULT_STUDIO_SEQUENCE);
  const [sceneProp, setSceneProp] = useState<StudioSceneProp>();
  const [hugJoinError, setHugJoinError] = useState<StudioSimId>();
  const outdoorUnavailable = useWeather(state => state.enabled && (state.rain > 0 || state.snow > 0));
  const commandsDisabled = status === 'loading' || checkpoint.reviewing || sessions.busy && !sessions.observing;
  const groupUnavailable = commandsDisabled || guests.length < 2;
  const hugging = Object.values(activities).some(isPausableSimsHug);
  const canRecover = activeSimsMood(moods[initiator], minutes)?.kind === 'exercised';
  const stylingQueued = commands['lara-sim']?.some(request => request.command === 'hairStyling') ?? false;
  const busy = hugging || commandsDisabled;
  const onCommand = (actor: StudioSimId, command: SimsCommand, partner?: StudioSimId, guests?: StudioSimId[], venue?: SimsVenue, options?: SimsSceneOptions) =>
    commandQueue.enqueue(actor, { ...options, command, partner, guests, venue });
  const groceryWait = simsGroceryWait(inventory);
  const lastPurchase = inventory.lastPurchase && lifeClock(inventory.lastPurchase.minutes);
  const contactModel = modelContact ? observedSim === 'sims-native' ? laraAurigId
    : observedSim === 'lara-sim' ? `lara-sim:${laraLook.morph}`
    : observedSim === 'sims-mannequin' ? 'mannequin' : observedSim : undefined;
  const contactOffset = furnitureOffset(furnitureContacts, furnitureContacts.target, contactClip, contactModel);
  const currentActivity = activities[observedSim] ?? SIM_LOADING;
  const activeLaraAurig = ALL_LARA_CHARACTERS.find(c => c.id === laraAurigId) ?? ALL_LARA_CHARACTERS[0];
  const simLabel = (id: StudioSimId) => id === 'sims-native' ? `${activeLaraAurig.name} auRig`
    : id === 'lara-sim' && lucia ? 'Lucia Sim' : SIMS_LABELS[id];
  return (
    <section
      className="sims4-studio-hud position-fixed start-0 m-2 p-2 bg-dark bg-opacity-75 text-light rounded border border-secondary shadow d-grid gap-2 small overflow-auto"
      aria-label="Commandes de Simsa et Lara Sim"
    >
      <header className="d-flex align-items-start justify-content-between gap-2">
        <div aria-live="polite" aria-label="Activité du Sim observé">
          <strong>{simLabel(observedSim)}</strong>
          <div className="text-info">{moodLine(observedSim)}</div>
          <div className="text-light opacity-75">{SIMS_ACTIVITY_LABELS[currentActivity.status]}</div>
          {currentActivity.reason && <small className="d-block text-light text-break">{currentActivity.reason}</small>}
          {currentActivity.next && <small className="d-block text-info text-break">
            {currentActivity.next.tentative ? 'Envisagée' : 'Prochaine activité'} · {currentActivity.next.label}
          </small>}
        </div>
        <button type="button" className="btn-close btn-close-white" disabled={sessions.busy} onClick={onClose} aria-label="Masquer le panneau du foyer" title="Masquer le panneau du foyer" />
      </header>
      {MAIN_SIMS.map(([id, label]) => (
        <SimsCameraButtons key={id} id={id} label={id === 'lara-sim' ? simLabel(id) : label} loading={(activities[id] ?? SIM_LOADING).status === 'loading'} />
      ))}
      <button type="button" className="btn btn-sm btn-outline-light" disabled={editing || commandsDisabled}
        onClick={() => onCommand(initiator, 'hug', guest)}>Ajouter un câlin au jardin</button>
      {hugging && <button type="button" className="btn btn-sm btn-outline-light" disabled={commandsDisabled}
        onClick={() => onHugControls({ ...hugControls, paused: !hugControls.paused })}>
        {hugControls.paused ? 'Reprendre le câlin' : 'Mettre le câlin en pause'}
      </button>}
      <details className="border-top border-secondary pt-2">
        <summary className="text-light user-select-none">Laras auRig et mannequin</summary>
        <div className="d-grid gap-2 mt-2">
          <label className="d-grid gap-1">
            <span>Variante Lara auRig</span>
            <select aria-label="Variante Lara auRig" className="form-select form-select-sm" value={activeLaraAurig.id} disabled={commandsDisabled}
              onChange={event => onLaraAurigChange(event.target.value)}>
              {ALL_LARA_CHARACTERS.map(c => (
                <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>
              ))}
            </select>
          </label>
          {EXTRA_SIMS.map(({ id }) => (
            <SimsCameraButtons key={id} id={id} label={simLabel(id)} loading={(activities[id] ?? SIM_LOADING).status === 'loading'} />
          ))}
        </div>
      </details>
      <details className="border-top border-secondary pt-2">
        <summary className="text-light user-select-none">Contacts des meubles</summary>
        <div className="d-grid gap-2 mt-2">
          <select aria-label="Contact à régler" className="form-select form-select-sm" value={furnitureContacts.target}
            onChange={event => onFurnitureContacts({ ...furnitureContacts, target: event.target.value as FurnitureContact })}>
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
            <button type="button" className={`btn btn-sm ${contactClip ? 'btn-outline-light' : 'btn-light'}`}
              onClick={() => setContactClip(undefined)} aria-pressed={!contactClip}>Par meuble</button>
            <button type="button" className={`btn btn-sm ${contactClip ? 'btn-light' : 'btn-outline-light'}`}
              disabled={status === 'loading'} onClick={() => {
                const clip = cameraState.positions[observedSim]?.anim;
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
                  onFurnitureContacts(editFurnitureOffset(furnitureContacts, contactClip, offset, contactModel));
                }} />
            </label>)}
          </div>
          <div className="d-flex flex-wrap gap-1">
            <button type="button" className="btn btn-sm btn-outline-info" aria-pressed={furnitureContacts.show}
              onClick={() => onFurnitureContacts({ ...furnitureContacts, show: !furnitureContacts.show })}>Repères des meubles</button>
            <button type="button" className="btn btn-sm btn-outline-light" aria-pressed={furnitureContacts.ik}
              onClick={() => onFurnitureContacts({ ...furnitureContacts, ik: !furnitureContacts.ik })}>IK des membres</button>
            <button type="button" className="btn btn-sm btn-outline-light" aria-pressed={furnitureContacts.paused} disabled={commandsDisabled}
              onClick={() => onFurnitureContacts({ ...furnitureContacts, paused: !furnitureContacts.paused })}>
              {furnitureContacts.paused ? 'Reprendre' : 'Figer la pose'}
            </button>
            <button type="button" className="btn btn-sm btn-outline-light" onClick={() =>
              onFurnitureContacts(editFurnitureOffset(furnitureContacts, contactClip, undefined, contactModel))}>Réinitialiser le calage</button>
          </div>
          {furnitureContacts.show && <small><span className="text-info">Contact du Sim</span> · <span className="text-warning">Cible</span></small>}
        </div>
      </details>
      <details className="border-top border-secondary pt-2">
        <summary className="text-light user-select-none">Actions à la demande</summary>
        <div className="d-grid gap-2 mt-2">
          {group?.hug && <div className="border border-secondary rounded p-2" aria-label="Câlin collectif">
            <div className="fw-semibold">Câlin collectif</div>
            {SIMS.map(([id]) => {
              const present = group.seated.includes(id);
              const coming = group.arriving.includes(id);
              return <div key={id} className="d-flex flex-wrap justify-content-between align-items-center gap-1 mt-1">
                <span>{simLabel(id)}{present ? ' · Présent' : coming ? ' · En route' : ''}</span>
                {!present && !coming && group.seated.length + group.arriving.length === 2 && <>
                  <button type="button" className="btn btn-sm btn-outline-light" disabled={commandsDisabled}
                    aria-label={`Rejoindre le câlin pour ${simLabel(id)}`}
                    onClick={() => setHugJoinError(onGroupJoin(id) ? undefined : id)}>Rejoindre</button>
                  {hugJoinError === id && <small role="status">Ce Sim est occupé. Réessayez quand il est disponible.</small>}
                </>}
              </div>;
            })}
          </div>}
          {group && !group.hug && <div className="border border-secondary rounded p-2" aria-label="Discussion en cours">
            <div className="fw-semibold">{group.indoors ? 'Discussion à l’intérieur' : 'Discussion en cours'}</div>
            {SIMS.map(([id]) => {
              const attending = group.seated.includes(id);
              const arriving = group.arriving.includes(id);
              const away = group.away.includes(id);
              const departing = group.departing.includes(id);
              const member = attending || arriving || away;
              return <div key={id} className="d-flex flex-wrap justify-content-between align-items-center gap-1 mt-1">
                <span>{simLabel(id)}{attending ? ' · Présent' : away ? ' · Aux toilettes' : arriving ? ' · Rejoint le groupe' : departing ? ' · S’en va' : ''}</span>
                <button type="button" className="btn btn-sm btn-outline-light" disabled={commandsDisabled || departing}
                  aria-label={`${member ? 'Quitter le groupe' : 'Rejoindre le groupe'} pour ${simLabel(id)}`}
                  onClick={() => member ? onGroupLeave(id) : onGroupJoin(id)}>{member ? 'Quitter' : 'Rejoindre'}</button>
              </div>;
            })}
          </div>}
          <div className="small text-light" role="status" aria-label="Portions au frigo">
            {household.portions} {household.portions === 1 ? 'portion au frigo' : 'portions au frigo'}
          </div>
          <div className="row g-1">
            <label className="col-6">Sim à commander
              <select className="form-select form-select-sm" value={initiator} onChange={event => {
                const id = event.target.value as StudioSimId;
                onSelectSim(id);
                setGuests(otherSims(id));
              }}>
                {SIMS.map(([id]) => <option key={id} value={id}>{simLabel(id)}</option>)}
              </select>
            </label>
            <label className="col-6">{duoKind === 'visit' ? 'Invité' : 'Partenaire'}
              <select className="form-select form-select-sm" value={guest} onChange={event => onGuest(event.target.value as StudioSimId)}>
                {SIMS.filter(([id]) => id !== initiator).map(([id]) => <option key={id} value={id}>{simLabel(id)}</option>)}
              </select>
            </label>
            <label className="col">Scène sociale
              <select className="form-select form-select-sm" value={duoKind} onChange={event => setDuoKind(event.target.value as SimsDuoKind)}>
                {(['table', 'groupTable', 'hug', 'comfortHug', 'groupHug', 'mutualMassage', 'danceTogether', 'mealTogether', 'visit', 'disagreement', 'reconciliation'] as const).map(kind => <option key={kind} value={kind}>{SIMS_COMMANDS[kind]}</option>)}
              </select>
            </label>
            <div className="col-auto align-self-end">
              <button type="button" className="btn btn-sm btn-outline-light" disabled={commandsDisabled
                || (duoKind === 'reconciliation' && !relationship(relations, initiator, guest).disagreement)
                || (duoKind === 'groupTable' && (guests.length < 2 || venue === 'beds' && doubleBed && guests.length > 2))}
                onClick={() => duoKind === 'groupTable' ? onCommand(initiator, duoKind, undefined, guests, venue) : onCommand(initiator, duoKind, guest)}>
                {duoKind === 'groupTable' ? 'Ajouter le groupe' : duoKind === 'visit' ? 'Ajouter la visite' : 'Ajouter le duo'}</button>
            </div>
          </div>
          <Sims4SocialControls interaction={interaction} ready={!stylingQueued && !editing} disabled={commandsDisabled}
            recipient={simLabel('lara-sim')} morph={laraLook.morph} label={simLabel} favoriteHair={favoriteHair}
            onStyle={(partner, hair) => onCommand('lara-sim', 'hairStyling', partner, undefined, undefined, { hair })}
            onDecision={onSocialDecision} />
          <div className="d-flex flex-wrap gap-1" role="group" aria-label={`Activité et récupération pour ${simLabel(initiator)}`}>
            {(['yoga', 'dance'] as const).map(command => <button key={command} type="button" className="btn btn-sm btn-outline-light"
              disabled={commandsDisabled} onClick={() => onCommand(initiator, command)}>{SIMS_COMMANDS[command]}</button>)}
            {canRecover && (['shoulderMassage', 'legMassage'] as const).map(command => <button key={command} type="button" className="btn btn-sm btn-outline-light"
              disabled={commandsDisabled || commands[initiator]?.some(request => isSimsMassage(request.command))}
              onClick={() => onCommand(initiator, command, guest)}>{SIMS_COMMANDS[command]}</button>)}
          </div>
          {duoKind === 'groupTable' && <label className="d-grid gap-1">
            Lieu de la discussion
            <select className="form-select form-select-sm" value={venue} onChange={event => setVenue(event.target.value as SimsVenue)}>
              <option value="tables">Tables du jardin</option>
              <option value="sofas">Canapés du jardin</option>
              <option value="beds">Bords des lits</option>
            </select>
            {venue === 'beds' && doubleBed && <small>Trois places sur le lit double</small>}
          </label>}
          {duoKind === 'groupTable' && <fieldset className="d-flex flex-wrap gap-2">
            <legend className="small mb-1">Invités</legend>
            {otherSims(initiator).map(id => <label key={id} className="form-check">
              <input className="form-check-input" type="checkbox" checked={guests.includes(id)}
                onChange={event => setGuests(event.target.checked ? [...guests, id] : guests.filter(actor => actor !== id))} />
              {SIMS_LABELS[id]}
            </label>)}
          </fieldset>}
          {duoKind === 'groupTable' && <>
            <button type="button" className="btn btn-sm btn-outline-light" disabled={groupUnavailable || outdoorUnavailable}
              onClick={() => onCommand(initiator, 'groupTable', undefined, guests, 'tables', { sequence: APERITIF_SEQUENCE, aperitif: true })}>
              {outdoorUnavailable ? 'Apéro au jardin · météo défavorable' : 'Lancer l’apéro autour du plateau'}
            </button>
            <details className="border rounded p-2">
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
              <button type="button" className="btn btn-sm btn-outline-light" disabled={groupUnavailable || (venue === 'beds' && doubleBed && guests.length > 2)}
                onClick={() => onCommand(initiator, 'groupTable', undefined, guests, venue, { sequence, prop: venue === 'tables' ? sceneProp : undefined })}>Tester la séquence</button>
            </details>
          </>}
          <div className="d-flex flex-wrap gap-1" role="group" aria-label={`Actions pour ${simLabel(initiator)}`}>
            {(Object.entries(SIMS_COMMANDS) as [SimsCommand, string][]).filter(([command]) => !isSimsDuo(command)).map(([command, title]) => (
              <button key={command} type="button" className="btn btn-sm btn-outline-light"
                aria-label={`${title} pour ${simLabel(initiator)}`} disabled={commandsDisabled}
                onClick={() => onCommand(initiator, command)}>{title}</button>
            ))}
          </div>
          <div>
            <div className="fw-semibold">File de {simLabel(initiator)}</div>
            {!commands[initiator]?.length && <small className="text-light opacity-75">Aucune action en file</small>}
            <ol className="ps-3 mb-0" aria-label={`File de ${simLabel(initiator)}`}>
              {commands[initiator]?.map((request, index, queue) => {
                const movable = request.phase === 'waiting' && request.eventId === undefined;
                const canMove = (at: number) => movable && queue[at]?.phase === 'waiting' && queue[at]?.eventId === undefined;
                const reason = index > 0 ? simsMissingStock(request, household, HOUSEHOLD_SIZE) ?? 'Attend son tour'
                  : (request.phase === 'waiting' ? simsMissingStock(request, household, HOUSEHOLD_SIZE) : undefined)
                    ?? (activities[initiator]?.status === 'waiting' || activities[initiator]?.status === 'blocked' ? activities[initiator]?.reason : undefined);
                return <li key={request.id} className="mt-1">
                  <div className="text-info" role="status">{SIMS_COMMANDS[request.command]} · {commandLabels[request.phase]}
                    {request.partner && ` · ${simLabel(request.partner)}`}
                    {request.guests && ` · ${request.guests.map(simLabel).join(', ')}`}
                  </div>
                  {reason && <div className="text-warning">{reason}</div>}
                  {(request.phase !== 'cancelling' && (request.eventId === undefined || request.phase !== 'waiting')) &&
                    <div className="d-flex gap-1 mt-1">
                      {movable && <>
                        <button type="button" className="btn btn-sm btn-outline-light py-0" disabled={commandsDisabled || !canMove(index - 1)}
                          aria-label={`Monter ${SIMS_COMMANDS[request.command]}`} onClick={() => commandQueue.move(initiator, request.id, -1)}>↑</button>
                        <button type="button" className="btn btn-sm btn-outline-light py-0" disabled={commandsDisabled || !canMove(index + 1)}
                          aria-label={`Descendre ${SIMS_COMMANDS[request.command]}`} onClick={() => commandQueue.move(initiator, request.id, 1)}>↓</button>
                      </>}
                      <button type="button" className="btn btn-sm btn-outline-light py-0"
                        disabled={commandsDisabled} onClick={() => commandQueue.remove(initiator, request.id)}>{movable ? 'Retirer' : 'Annuler'}</button>
                    </div>}
                </li>;
              })}
            </ol>
          </div>
        </div>
      </details>
      <SimsAgendaPanel events={appointments} disabled={commandsDisabled} save={onSaveAppointment} cancel={onCancelAppointment} />
      <details className="border-top border-secondary pt-2">
        <summary className="text-light user-select-none">Journée et navigation</summary>
        <div className="d-grid gap-2 mt-2">
          <SimsSavedDays sessions={sessions} disabled={!checkpoint.allReady || checkpoint.reviewing} />
          <button type="button" className="btn btn-sm btn-outline-light" disabled={status === 'loading' || checkpoint.reviewing || sessions.busy}
            onClick={() => { checkpoint.save(); setSavedDay(true); }}>
            Sauvegarder la journée
          </button>
          {savedDay && <small role="status">Journée sauvegardée</small>}
          <button type="button" className="btn btn-sm btn-outline-light" disabled={!checkpoint.block || status === 'loading' || sessions.busy} onClick={onReplay}>
            Rejouer le dernier trajet bloqué
          </button>
          {checkpoint.reviewing && <button type="button" className="btn btn-sm btn-outline-light" onClick={onResumeDay}>
            Reprendre la journée sauvegardée
          </button>}
          {checkpoint.block && <small>{simLabel(checkpoint.block.actor)} · {checkpoint.block.reason}</small>}
        </div>
      </details>
      <details className="border-top border-secondary pt-2">
        <summary className="text-light user-select-none">Maison et relations</summary>
        <div className="d-grid gap-2 mt-2">
          <div>{inventory.ingredients} portions d’ingrédients</div>
          <div>Solde des courses · {inventory.groceryCredits} crédits</div>
          <div>Dernier achat · {lastPurchase
            ? `${inventory.lastPurchase!.quantity} portions · J${lastPurchase.day} à ${lastPurchase.time}` : 'Aucun'}</div>
          {groceryWait && <div className="text-warning" role="status">{groceryWait}</div>}
          <div>Vaisselle sale · {household.dishes}</div>
          <div>Plan de travail · {household.counter ? 'À nettoyer' : 'Propre'}</div>
          <div>Évier · {household.sink ? 'À nettoyer' : 'Propre'}</div>
          <ul className="list-unstyled mb-0" aria-label={`Relations de ${SIMS_LABELS[observedSim]}`}>
            {otherSims(observedSim).map(id => {
              const { affinity, encounters, memories, disagreement } = relationship(relations, observedSim, id);
              return <li key={id} className="mb-1">
                <details>
                  <summary>{simLabel(id)} · Affinité {affinity}/20 · {encounters} rencontre{encounters === 1 ? '' : 's'}</summary>
                  {disagreement && <div className="text-warning">Désaccord en cours</div>}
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
      <details className="border-top border-secondary pt-2">
        <summary className="text-light user-select-none">Besoins</summary>
        <div className="row g-2 mt-1">
          {SIMS.map(([id, label]) => (
            <div className="col-6" key={id}>
              <strong>{label}</strong>
              <div className="text-info">{moodLine(id)}</div>
              <div className="text-light opacity-75">Place {SIM_PROFILES[id].seat} · {DRINK_LABELS[SIM_PROFILES[id].drink]}</div>
              {(Object.keys(NEEDS) as Need[]).map(need => {
                const value = Math.round((needs[id]?.[need] ?? 0) * 100);
                return <div key={need} className="d-flex justify-content-between gap-1">
                  <span>{NEEDS[need].label}</span><span>{value} %</span>
                </div>;
              })}
            </div>
          ))}
        </div>
      </details>
      <details className="border-top border-secondary pt-2" onToggle={event => {
        if (!event.currentTarget.open) setEditing(false);
      }}>
        <summary className="text-light user-select-none">Options</summary>
        <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
          <button type="button" className={`btn btn-sm ${hugControls.showContacts ? 'btn-info' : 'btn-outline-info'}`}
            aria-pressed={hugControls.showContacts}
            onClick={() => onHugControls({ ...hugControls, showContacts: !hugControls.showContacts })}>Contacts du câlin</button>
          {hugControls.showContacts && <>
            <button type="button" className="btn btn-sm btn-outline-light" aria-pressed={hugControls.ik}
              onClick={() => onHugControls({ ...hugControls, ik: !hugControls.ik })}>IK du câlin</button>
            <div className="w-100"><span className="text-info">Poignets</span> · <span className="text-warning">Cibles</span></div>
          </>}
          <button type="button" className="btn btn-sm btn-outline-light" onClick={() => setEditing(!editing)} disabled={busy || stylingQueued} aria-expanded={editing}>
            Personnaliser Lara Sim
          </button>
          <a className="btn btn-sm btn-outline-light" href="/sims4-comparison.html" target="_blank" rel="noopener noreferrer">
            Comparateur
          </a>
          {editing && <Sims4LaraEditor look={laraLook} disabled={busy || stylingQueued} onClose={() => setEditing(false)} onApply={(look, path) => {
            onLaraLook(look, path);
            setEditing(false);
          }} />}
        </div>
      </details>
    </section>
  );
}
