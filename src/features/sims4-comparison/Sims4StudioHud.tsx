import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { SimsUiStore } from '../scene/sims4/autonomy/uiStore';
import { Sims4SocialControls } from './Sims4SocialControls';
import type { SimsSocialDecision } from '../scene/sims4/interactions/social';
import { cameraState } from '../scene/cameraState';
import { useSceneStore } from '../scene/store/useSceneStore';
import { isPausableSimsHug, SIM_LOADING, SIMS_ACTIVITY_LABELS, type SimsActivities } from '../scene/sims4/autonomy/activity';
import { isSimsMultiActor, isSimsMassage, SIMS_COMMANDS, simsCommandLabel, simsMissingStock, type SimsCommandPhase, type SimsCommandQueue, type SimsCommandQueues, type SimsCommandRequest, type SimsMultiActorKind, type SimsSceneOptions, type SimsVenue } from '../scene/sims4/interactions/commands';
type HudSimsCommand = keyof typeof SIMS_COMMANDS;
import type { createAgenda, SimsAppointmentInput } from '../scene/sims4/autonomy/agenda';
import { activeBuffs, dominantEmotion, hasActiveBuff, emotionLabel, BUFF_DEFINITIONS } from '../scene/sims4/autonomy/buffs';
import { simulationClock, useSimulationTime, lifeClock } from '../scene/simulationTime';
import { SimsAgendaPanel } from './SimsAgendaPanel';
import { SimProfileSheet } from './SimProfileSheet';
import { motiveToPercent, MOTIVES, type Motive, type Motives } from '../scene/sims4/autonomy/life';
import { SIMS_APPEARANCE, SIMS_LABELS, type SimId } from '../scene/sims4/autonomy/simInfo';
import { getSimTraits, SIM_TRAITS } from '../scene/sims4/autonomy/traits';
import { OUTFIT_LABELS, type OutfitCategory } from '../scene/sims4/tuning';
import type { createSocialScenes } from '../scene/sims4/interactions/multiActorScenes';
import { HOUSEHOLD_SIZE, floorCleaningToolForRoom, simsGroceryWait, type SimsHousehold } from '../scene/sims4/autonomy/household';
import { activeSentiments, relationship, SIMS_MEMORY_LABELS, SIMS_SENTIMENT_LABELS } from '../scene/sims4/autonomy/relationships';
import { getChoreState, getHouseholdObjectState, roomDustStates, type CleanlinessState } from '../scene/sims4/objects/objectStates';
import { APERITIF_SEQUENCE } from '../scene/sims4/postures/asm';
import { COMBAT_PRESETS } from '../scene/animations/combatScenarios';
import { useWeather } from '../scene/Weather';
import { openInventoryTarget } from '../ui/AppConsole';
import './Sims4StudioHud.scss';

type HudPopover = 'activity' | 'needs' | 'social' | 'house' | 'queue' | null;

const MOTIVE_ICONS: Record<Motive, string> = {
  bladder: 'bi-droplet-fill',
  hunger: 'bi-egg-fried',
  energy: 'bi-lightning-charge-fill',
  fun: 'bi-controller',
  social: 'bi-chat-dots-fill',
  hygiene: 'bi-stars',
};

function motiveBarClass(raw: number): string {
  return raw >= 25 ? 'bg-success' : raw >= -40 ? 'bg-warning' : 'bg-danger';
}

function useLiveClip(actorId: SimId): { anim: string; remaining: string; progress: string } | null {
  const [clip, setClip] = useState<{ anim: string; remaining: string; progress: string } | null>(null);
  useEffect(() => {
    const update = () => {
      const pose = cameraState.positions[actorId];
      const anim = pose?.anim ?? '';
      const duration = pose?.animDuration;
      const time = pose?.animTime;
      const hasTime = duration != null && Number.isFinite(duration) && duration > 0 && time != null && Number.isFinite(time);
      const remaining = hasTime ? `${Math.max(0, duration - Math.min(time, duration)).toFixed(1)} s` : '';
      const progress = hasTime ? `${Math.max(0, duration - Math.min(time, duration)).toFixed(1)} / ${duration.toFixed(1)} s` : '';
      if (!anim && !progress) {
        setClip(prev => prev === null ? prev : null);
      } else {
        setClip(prev => prev && prev.anim === anim && prev.progress === progress
          ? prev
          : { anim, remaining, progress });
      }
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [actorId]);
  return clip;
}

function ActiveSimMotiveStrip({ needsStore, actorId, active, onToggle }: {
  needsStore: StoreApi<Partial<Record<SimId, Motives>>>;
  actorId: SimId;
  active: boolean;
  onToggle: () => void;
}) {
  const motives = useStore(needsStore, s => s[actorId]);
  return (
    <button
      type="button"
      className={`sims4-hud-bar__motives btn btn-sm p-1 d-flex align-items-center gap-2 border-0 w-100 ${active ? 'is-active' : ''}`}
      onClick={onToggle}
      aria-expanded={active}
      aria-label="Afficher le détail des besoins du Sim actif"
      title="Cliquer pour ouvrir le panneau des besoins"
    >
      {(Object.keys(MOTIVES) as Motive[]).map(need => {
        const raw = Math.round(motives?.[need] ?? 100);
        const percent = motiveToPercent(raw);
        const barClass = motiveBarClass(raw);
        const iconClass = raw >= 25 ? 'text-success' : raw >= -40 ? 'text-warning-emphasis' : 'text-danger';
        return (
          <span key={need} className="sims4-hud-bar__motive d-flex align-items-center gap-1 flex-fill" aria-label={`${MOTIVES[need].label} : ${raw}`}>
            <i className={`bi ${MOTIVE_ICONS[need]} ${iconClass} sims4-hud-bar__motive-icon`} aria-hidden="true" />
            <span className="progress flex-fill" role="progressbar" aria-valuenow={raw} aria-valuemin={-100} aria-valuemax={100}>
              <span className={`progress-bar ${barClass}`} style={{ width: `${percent}%` }} />
            </span>
          </span>
        );
      })}
    </button>
  );
}

function NeedsDetailContent({ needsStore, visibleSims, initiator, showAll, onToggleAll, onOpenProfile }: {
  needsStore: StoreApi<Partial<Record<SimId, Motives>>>;
  visibleSims: readonly SimId[];
  initiator: SimId;
  showAll: boolean;
  onToggleAll: () => void;
  onOpenProfile: (id: SimId) => void;
}) {
  const needs = useStore(needsStore);
  const simLabel = (id: SimId) => `${SIMS_APPEARANCE[id].emoji} ${SIMS_LABELS[id]}`;
  const list = showAll ? visibleSims : [initiator];
  return (
    <div className="d-grid gap-2">
      <div className="d-flex align-items-center justify-content-between gap-2">
        <span className="fw-semibold">Besoins</span>
        {visibleSims.length > 1 && (
          <button type="button" className="btn btn-sm btn-link p-0 text-decoration-none" onClick={onToggleAll}>
            {showAll ? 'Sim actif seul' : `Tout le foyer (${visibleSims.length})`}
          </button>
        )}
      </div>
      <div className="d-grid gap-2">
        {list.map(id => {
          const outfit = cameraState.positions[id]?.outfit;
          return (
            <div key={id} className="sims4-hud-popover__subcard d-grid gap-1">
              <div className="d-flex align-items-center justify-content-between gap-2">
                <button
                  type="button"
                  className="btn btn-sm btn-link p-0 text-decoration-none fw-bold text-dark d-inline-flex align-items-center gap-1"
                  onClick={() => onOpenProfile(id)}
                  title={`Ouvrir la fiche de ${SIMS_LABELS[id]}`}
                >
                  <span>{simLabel(id)}</span>
                  <i className="bi bi-person-vcard text-muted" aria-hidden="true" />
                </button>
                {outfit && <span className="text-muted">{OUTFIT_LABELS[outfit as OutfitCategory] ?? outfit}</span>}
              </div>
              <div className="d-flex flex-wrap gap-1">
                {getSimTraits(id).map(trait => (
                  <span key={trait} className="badge text-bg-light border">{SIM_TRAITS[trait].label}</span>
                ))}
              </div>
              {(Object.keys(MOTIVES) as Motive[]).map(need => {
                const raw = Math.round(needs[id]?.[need] ?? 100);
                const percent = motiveToPercent(raw);
                const barClass = motiveBarClass(raw);
                return (
                  <div key={need}>
                    <div className="d-flex align-items-center justify-content-between gap-2">
                      <span className="d-inline-flex align-items-center gap-1">
                        <i className={`bi ${MOTIVE_ICONS[need]} text-muted`} aria-hidden="true" />
                        <span>{MOTIVES[need].label}</span>
                      </span>
                      <span className="fw-semibold font-monospace">{raw}</span>
                    </div>
                    <div className="progress sims4-hud-popover__progress" role="progressbar" aria-valuenow={raw} aria-valuemin={-100} aria-valuemax={100}>
                      <div className={`progress-bar ${barClass}`} style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const SCENE_PHASE_BADGE: Record<SimsCommandPhase, string> = {
  waiting: 'text-bg-light border text-dark',
  running: 'text-bg-primary',
  paused: 'text-bg-warning',
  cancelling: 'text-bg-secondary',
  cancelled: 'text-bg-secondary',
  done: 'text-bg-success',
};

function ActiveSocialScenesStatus({
  activitiesStore,
  commands,
  commandLabels,
  commandQueue,
  initiator,
  visibleSims,
  commandsDisabled,
}: {
  activitiesStore: StoreApi<SimsActivities>;
  commands: SimsCommandQueues;
  commandLabels: Record<SimsCommandPhase, string>;
  commandQueue: SimsCommandQueue;
  initiator: SimId;
  visibleSims: readonly SimId[];
  commandsDisabled: boolean;
}) {
  const activities = useStore(activitiesStore);
  const activeScenes: { owner: SimId; request: SimsCommandRequest }[] = [];
  for (const owner of visibleSims) {
    for (const request of commands[owner] ?? []) {
      if (!isSimsMultiActor(request.command) || request.phase === 'done' || request.phase === 'cancelled') continue;
      const involved = owner === initiator || request.partner === initiator || request.guests?.includes(initiator);
      if (involved) activeScenes.push({ owner, request });
    }
  }
  const ownActivity = activities[initiator] ?? SIM_LOADING;
  const showAutonomousWait = !activeScenes.length && (
    ownActivity.status === 'meeting'
    || ownActivity.status === 'meeting-blocked'
    || ownActivity.animation?.mode === 'multi-actor'
    || (ownActivity.status === 'waiting' && Boolean(ownActivity.reason?.startsWith('Attend ')))
  );

  if (!activeScenes.length && !showAutonomousWait) return null;

  return (
    <div className="d-flex flex-column gap-1 w-100" aria-live="polite" aria-label="État de la scène">
      {activeScenes.map(({ owner, request }) => {
        const presetLabel = request.combatPreset
          ? COMBAT_PRESETS.find(preset => preset.id === request.combatPreset)?.label
          : undefined;
        const title = presetLabel ?? simsCommandLabel(request);
        const participants = Array.from(new Set<SimId>([
          owner,
          ...(request.partner ? [request.partner] : []),
          ...(request.guests ?? []),
        ]));
        return (
          <div key={`${owner}-${request.id}`} className="sims4-hud-popover__subcard d-flex flex-column gap-1 w-100 overflow-hidden">
            <div className="d-flex align-items-center gap-1 w-100 overflow-hidden">
              <strong className="text-truncate flex-grow-1" title={title}>{title}</strong>
              <span className={`badge rounded-pill flex-shrink-0 ${SCENE_PHASE_BADGE[request.phase]}`}>
                {commandLabels[request.phase]}
              </span>
              {request.phase !== 'cancelling' && (
                <button
                  type="button"
                  className="btn btn-sm p-0 px-1 border-0 text-danger flex-shrink-0 lh-1"
                  disabled={commandsDisabled}
                  title={request.phase === 'waiting' ? 'Retirer la scène' : 'Annuler la scène'}
                  aria-label={request.phase === 'waiting' ? `Retirer ${title}` : `Annuler ${title}`}
                  onClick={() => commandQueue.remove(owner, request.id)}
                >
                  <i className="bi bi-x-lg" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="d-flex flex-column gap-0">
              {participants.map(actorId => {
                const act = activities[actorId] ?? SIM_LOADING;
                const statusClass = act.status === 'blocked' || act.status === 'meeting-blocked'
                  ? 'text-danger'
                  : act.status === 'waiting' ? 'text-warning-emphasis' : 'text-muted';
                const head = commands[actorId]?.[0];
                const extraQueue = head && head.id !== request.id && head.phase !== 'done' && head.phase !== 'cancelled'
                  ? `file : ${simsCommandLabel(head)}`
                  : undefined;
                const stateText = act.reason ?? SIMS_ACTIVITY_LABELS[act.status];
                return (
                  <div key={actorId} className="d-flex flex-column overflow-hidden">
                    <div className="d-flex align-items-baseline gap-1 overflow-hidden">
                      <span className="fw-semibold flex-shrink-0">{SIMS_APPEARANCE[actorId].emoji} {SIMS_LABELS[actorId].split(' ')[0]}</span>
                      <span className={`text-truncate ${statusClass}`} title={`${SIMS_ACTIVITY_LABELS[act.status]}${act.reason ? ` · ${act.reason}` : ''}`}>
                        {stateText}
                      </span>
                    </div>
                    {extraQueue && <span className="text-secondary text-truncate ps-3" title={extraQueue}>↳ {extraQueue}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {showAutonomousWait && (
        <div className="sims4-hud-popover__subcard d-flex align-items-center gap-1 w-100 overflow-hidden">
          <span className="badge rounded-pill text-bg-light border text-dark flex-shrink-0">{SIMS_ACTIVITY_LABELS[ownActivity.status]}</span>
          {ownActivity.reason && (
            <span className={`text-truncate ${ownActivity.status === 'meeting-blocked' ? 'text-danger' : 'text-warning-emphasis'}`} title={ownActivity.reason}>
              {ownActivity.reason}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function Sims4StudioHud({
  simsUi, activitiesStore, needsStore, simsHousehold, agenda, scenes, commandQueue,
  visibleSims, selectedSim: initiator, guest, onGuest, onSaveAppointment, onCancelAppointment,
  onClose, onSocialDecision,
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
  onClose: () => void;
  onSocialDecision: (decision: SimsSocialDecision) => void;
}) {
  const {
    status, moods, household, relations, commands, agendaChanges, group, social: interaction, hugControls,
  } = useStore(simsUi, useShallow(state => ({
    status: state.status, moods: state.moods, household: state.household, relations: state.relations,
    commands: state.commands, agendaChanges: state.agendaChanges, group: state.group, social: state.social,
    hugControls: state.hugControls,
  })));
  const rootRef = useRef<HTMLElement>(null);
  const [openPopover, setOpenPopover] = useState<HudPopover>(null);
  const [profileSimId, setProfileSimId] = useState<SimId | null>(null);
  const [hoverActivity, setHoverActivity] = useState(false);
  const [showAllNeeds, setShowAllNeeds] = useState(false);
  const [showCleanChores, setShowCleanChores] = useState(false);
  const inventory = simsHousehold.inventory();
  const appointments = agendaChanges ?? agenda.events;
  const { setHugControls } = simsUi;
  const currentActivity = useStore(activitiesStore, s => s[initiator] ?? SIM_LOADING);
  const hugging = useStore(activitiesStore, s => Object.values(s).some(isPausableSimsHug));
  const liveClip = useLiveClip(initiator);
  const simulationMinute = useSimulationTime(state => state.minute);
  const canRecover = hasActiveBuff(moods[initiator], 'exercised', simulationMinute);
  const actorBuffs = activeBuffs(moods[initiator], simulationMinute);
  const actorEmotion = dominantEmotion(actorBuffs, simulationMinute);
  const commandLabels = { waiting: 'en attente', running: 'en cours', cancelling: 'annulation',
    paused: 'en pause · besoin', cancelled: 'annulé', done: 'terminé' };
  const [venue, setVenue] = useState<SimsVenue>('beds');
  const doubleBed = useSceneStore(state => state.furniture.bedDouble);
  const [multiActorKind, setMultiActorKind] = useState<SimsMultiActorKind>('table');
  const [combatPreset, setCombatPreset] = useState<string>('');
  const [excludedGuests, setExcludedGuests] = useState<SimId[]>([]);
  const partners = visibleSims.filter(id => id !== initiator);
  const guests = partners.filter(id => !excludedGuests.includes(id));
  const [hugJoinError, setHugJoinError] = useState<SimId>();
  const outdoorUnavailable = useWeather(state => state.enabled && (state.rain > 0 || state.snow > 0));
  const commandsDisabled = status === 'loading';
  const groupUnavailable = commandsDisabled || guests.length < 2;
  const onCommand = (actor: SimId, command: HudSimsCommand, partner?: SimId, guests?: SimId[], venue?: SimsVenue, options?: SimsSceneOptions) =>
    commandQueue.enqueue(actor, { ...options, command, partner, guests, venue });
  const groceryWait = simsGroceryWait(inventory);
  const lastPurchase = inventory.lastPurchase && lifeClock(inventory.lastPurchase.minutes);
  const simLabel = (id: SimId) => `${SIMS_APPEARANCE[id].emoji} ${SIMS_LABELS[id]}`;
  const isKnownSim = (id: string | undefined): id is SimId => Boolean(id && Object.prototype.hasOwnProperty.call(SIMS_LABELS, id));
  const queueItems = commands[initiator] ?? [];
  const activeAnimation = currentActivity.animation ?? (liveClip?.anim
    ? { id: liveClip.anim, mode: 'solo' as const, label: liveClip.anim, actorId: initiator }
    : undefined);

  // Collecter les participants impliqués dans l'activité en cours.
  const participantIds = Array.from(new Set<SimId>([
    initiator,
    ...(isKnownSim(activeAnimation?.actorId) ? [activeAnimation.actorId] : []),
    ...(isKnownSim(activeAnimation?.partnerId) ? [activeAnimation.partnerId] : []),
    ...(group && (group.seated.includes(initiator) || group.arriving.includes(initiator))
      ? [...group.seated, ...group.arriving]
      : []),
    ...(interaction && (interaction.host === initiator || interaction.guest === initiator)
      ? [interaction.host, interaction.guest]
      : []),
    ...(queueItems[0]?.phase === 'running' && queueItems[0].partner ? [queueItems[0].partner] : []),
    ...(queueItems[0]?.phase === 'running' && queueItems[0].guests ? queueItems[0].guests : []),
  ]));

  const emotionTooltip = actorBuffs.length > 0
    ? actorBuffs.map(buff => `${BUFF_DEFINITIONS[buff.kind].label} — ${BUFF_DEFINITIONS[buff.kind].cause}`).join('\n')
    : emotionLabel(actorEmotion.emotion, actorEmotion.score);

  const emotionClass = actorEmotion.emotion === 'uncomfortable'
    ? 'text-bg-danger'
    : actorEmotion.emotion === 'tense'
      ? 'text-bg-warning'
      : actorEmotion.emotion === 'energized'
        ? 'text-bg-info'
        : 'text-bg-success';

  const fridge = simsUi.objectStates.get('fridge') ?? getHouseholdObjectState('fridge', household);
  const oven = simsUi.objectStates.get('oven');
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
  const dirtyChoresCount = chores.filter(([, state]) => state.cleanliness === 'dirty').length;
  const dirtyRoomsCount = rooms.filter(room => room.cleanliness === 'dirty').length;
  const houseAlertCount = dirtyChoresCount + dirtyRoomsCount;
  const showActivityCard = openPopover === 'activity' || (openPopover === null && hoverActivity);

  useEffect(() => {
    if (!openPopover) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenPopover(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpenPopover(null);
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [openPopover]);

  useEffect(() => {
    const onCycle = (event: Event) => {
      event.preventDefault();
      if (openPopover === 'activity') {
        setOpenPopover(null);
        onClose();
      } else {
        setOpenPopover('activity');
      }
    };
    document.addEventListener('sims-hud-cycle', onCycle);
    return () => document.removeEventListener('sims-hud-cycle', onCycle);
  }, [openPopover, onClose]);

  const togglePopover = (target: Exclude<HudPopover, null>) => {
    setOpenPopover(current => current === target ? null : target);
  };

  const cleanlinessBadge = (state: CleanlinessState) => state === 'dirty'
    ? { cls: 'text-bg-danger', label: 'À nettoyer' }
    : state === 'used' ? { cls: 'text-bg-warning', label: 'Usé' } : { cls: 'text-bg-success', label: 'Propre' };

  return (
    <section
      ref={rootRef}
      className="sims4-hud-bar d-flex flex-column align-items-start gap-2 small"
      aria-label="État du foyer Sims"
    >
      {/* Barre compacte façon Sims 4 : identité, émotion, activité (info-bulle riche instantanée), besoins avec icônes */}
      <div className="sims4-hud-bar__pill glass-card d-flex flex-column gap-1 px-2 py-1">
        <div className="d-flex align-items-center gap-2 flex-nowrap">
          <button
            type="button"
            className="btn btn-sm p-0 px-1 border-0 rounded-pill text-dark fw-bold text-nowrap sims4-hud-bar__name d-inline-flex align-items-center gap-1"
            onClick={() => { setOpenPopover(null); setProfileSimId(initiator); }}
            title={`Ouvrir la fiche de ${SIMS_LABELS[initiator]}`}
            aria-label={`Ouvrir la fiche de ${SIMS_LABELS[initiator]}`}
          >
            <span className="text-truncate">{simLabel(initiator)}</span>
          </button>
          <span className={`badge rounded-pill flex-shrink-0 ${emotionClass}`} title={emotionTooltip}>
            {emotionLabel(actorEmotion.emotion, actorEmotion.score)}
            {actorBuffs.length > 0 && ` +${actorEmotion.score}`}
          </span>
          <button
            type="button"
            className={`btn btn-sm p-0 px-1 border-0 rounded-pill sims4-hud-bar__activity d-inline-flex align-items-center gap-1 text-truncate min-w-0 ${openPopover === 'activity' ? 'is-active' : ''}`}
            onMouseEnter={() => setHoverActivity(true)}
            onMouseLeave={() => setHoverActivity(false)}
            onFocus={() => setHoverActivity(true)}
            onBlur={() => setHoverActivity(false)}
            onClick={() => togglePopover('activity')}
            aria-expanded={openPopover === 'activity'}
            aria-label="Détails de l’activité et de l’animation"
            title="Détails de l’activité et de l’animation (N)"
          >
            <span className="text-truncate">
              {SIMS_ACTIVITY_LABELS[currentActivity.status]}
              {currentActivity.status === 'walking' && currentActivity.walkStyle ? ` · ${currentActivity.walkStyle}` : ''}
            </span>
            <i className="bi bi-info-circle flex-shrink-0" aria-hidden="true" />
          </button>
          <div className="d-flex align-items-center gap-1 flex-shrink-0 ms-auto">
            {queueItems.length > 0 && (
              <button
                type="button"
                className={`btn btn-sm rounded-pill sims4-hud-bar__icon-btn ${openPopover === 'queue' ? 'is-active' : ''}`}
                aria-pressed={openPopover === 'queue'}
                aria-label={`File d’attente (${queueItems.length})`}
                title={`File d’attente (${queueItems.length})`}
                onClick={() => togglePopover('queue')}
              >
                <i className="bi bi-list-task" aria-hidden="true" />
                <span>{queueItems.length}</span>
              </button>
            )}
            <button
              type="button"
              className={`btn btn-sm rounded-pill sims4-hud-bar__icon-btn ${openPopover === 'social' ? 'is-active' : ''}`}
              aria-pressed={openPopover === 'social'}
              aria-label="Relations et scènes sociales"
              title="Relations et scènes sociales"
              onClick={() => togglePopover('social')}
            >
              <i className="bi bi-people-fill" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`btn btn-sm rounded-pill sims4-hud-bar__icon-btn position-relative ${openPopover === 'house' ? 'is-active' : ''}`}
              aria-pressed={openPopover === 'house'}
              aria-label="Maison et agenda"
              title={houseAlertCount > 0 ? `Maison et agenda (${houseAlertCount} alerte${houseAlertCount > 1 ? 's' : ''})` : 'Maison et agenda'}
              onClick={() => togglePopover('house')}
            >
              <i className="bi bi-house-heart-fill" aria-hidden="true" />
              {houseAlertCount > 0 && <span className="sims4-hud-bar__badge badge rounded-pill text-bg-danger">{houseAlertCount}</span>}
            </button>
            <button
              type="button"
              className="btn btn-sm rounded-circle sims4-hud-bar__close p-0 d-inline-flex align-items-center justify-content-center"
              onClick={onClose}
              aria-label="Réduire la barre du foyer"
              title="Réduire la barre du foyer (N)"
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
            </button>
          </div>
        </div>
        <ActiveSimMotiveStrip
          needsStore={needsStore}
          actorId={initiator}
          active={openPopover === 'needs'}
          onToggle={() => togglePopover('needs')}
        />
      </div>

      {/* Info-bulle riche instantanée (au survol ou épinglée au clic) */}
      {showActivityCard && (
        <div
          className="sims4-hud-popover glass-card p-2 text-dark d-grid gap-1"
          role={openPopover === 'activity' ? 'dialog' : 'tooltip'}
          aria-label="Détails de l’activité en cours"
          onMouseEnter={() => setHoverActivity(true)}
          onMouseLeave={() => setHoverActivity(false)}
        >
          <div className="d-flex align-items-center justify-content-between gap-2">
            <strong>{SIMS_ACTIVITY_LABELS[currentActivity.status]}</strong>
            {liveClip?.progress && (
              <span className="badge text-bg-light border font-monospace">{liveClip.progress}</span>
            )}
          </div>
          {currentActivity.reason && <div className="text-break">{currentActivity.reason}</div>}
          <div className="d-grid gap-1 border-top border-secondary-subtle pt-1">
            {liveClip?.remaining && (
              <div className="d-flex justify-content-between gap-2">
                <span className="text-muted">Temps restant</span>
                <span className="fw-semibold font-monospace">{liveClip.remaining}</span>
              </div>
            )}
            <div className="d-flex justify-content-between gap-2">
              <span className="text-muted">Participants</span>
              <span className="text-end fw-semibold">{participantIds.map(simLabel).join(', ')}</span>
            </div>
            {(currentActivity.animation?.id || liveClip?.anim) && (
              <div className="d-flex flex-column gap-0">
                <span className="text-muted">ID d’animation</span>
                <code className="text-break sims4-hud-popover__code">{currentActivity.animation?.id ?? liveClip?.anim}</code>
              </div>
            )}
            {currentActivity.next && (
              <div className="text-primary text-break">
                {currentActivity.next.tentative ? 'Envisagée' : 'Suite'} · {currentActivity.next.label}
              </div>
            )}
          </div>
          {activeAnimation && (
            <button
              type="button"
              className="btn btn-sm btn-outline-danger mt-1 d-inline-flex align-items-center justify-content-center gap-1"
              onClick={() => openInventoryTarget({ type: 'animation', animation: activeAnimation })}
            >
              <i className="bi bi-film" aria-hidden="true" />
              <span>Ouvrir dans Inventaire</span>
            </button>
          )}
        </div>
      )}

      {/* Popover : Besoins détaillés */}
      {openPopover === 'needs' && (
        <div className="sims4-hud-popover glass-card p-2 text-dark overflow-auto" role="dialog" aria-label="Besoins du Sim">
          <NeedsDetailContent
            needsStore={needsStore}
            visibleSims={visibleSims}
            initiator={initiator}
            showAll={showAllNeeds}
            onToggleAll={() => setShowAllNeeds(v => !v)}
            onOpenProfile={id => { setOpenPopover(null); setProfileSimId(id); }}
          />
        </div>
      )}

      {/* Popover : File d'attente (uniquement à la demande) */}
      {openPopover === 'queue' && (
        <div className="sims4-hud-popover glass-card p-2 text-dark overflow-auto d-grid gap-2" role="dialog" aria-label={`File de ${simLabel(initiator)}`}>
          <div className="fw-semibold">File de {simLabel(initiator)}</div>
          {!queueItems.length && <small className="text-muted">Aucune action en file</small>}
          <ol className="ps-3 mb-0">
            {queueItems.map((request, index, queue) => {
              const movable = request.phase === 'waiting' && request.eventId === undefined;
              const canMove = (at: number) => movable && queue[at]?.phase === 'waiting' && queue[at]?.eventId === undefined;
              const reason = index > 0 ? simsMissingStock(request, household, HOUSEHOLD_SIZE) ?? 'Attend son tour'
                : (request.phase === 'waiting' ? simsMissingStock(request, household, HOUSEHOLD_SIZE) : undefined)
                  ?? (currentActivity.status === 'waiting' || currentActivity.status === 'blocked' ? currentActivity.reason : undefined);
              const requestLabel = simsCommandLabel(request);
              return (
                <li key={request.id} className="mt-1">
                  <div className="text-primary" role="status">
                    {requestLabel} · {commandLabels[request.phase]}
                    {request.partner && ` · ${simLabel(request.partner)}`}
                    {request.guests && ` · ${request.guests.map(simLabel).join(', ')}`}
                  </div>
                  {reason && <div className="text-warning-emphasis">{reason}</div>}
                  {(request.phase !== 'cancelling' && (request.eventId === undefined || request.phase !== 'waiting')) && (
                    <div className="d-flex gap-1 mt-1">
                      {movable && (
                        <>
                          <button type="button" className="btn btn-sm btn-outline-secondary py-0" disabled={commandsDisabled || !canMove(index - 1)}
                            aria-label={`Monter ${requestLabel}`} onClick={() => commandQueue.move(initiator, request.id, -1)}>↑</button>
                          <button type="button" className="btn btn-sm btn-outline-secondary py-0" disabled={commandsDisabled || !canMove(index + 1)}
                            aria-label={`Descendre ${requestLabel}`} onClick={() => commandQueue.move(initiator, request.id, 1)}>↓</button>
                        </>
                      )}
                      <button type="button" className="btn btn-sm btn-outline-secondary py-0"
                        disabled={commandsDisabled} onClick={() => commandQueue.remove(initiator, request.id)}>{movable ? 'Retirer' : 'Annuler'}</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {/* Popover : Social & scènes */}
      {openPopover === 'social' && (
        <div className="sims4-hud-popover glass-card p-2 text-dark overflow-x-hidden overflow-y-auto d-flex flex-column gap-2" role="dialog" aria-label="Relations et scènes sociales">
          {hugging && (
            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={commandsDisabled}
              onClick={() => setHugControls({ paused: !hugControls.paused })}>
              {hugControls.paused ? 'Reprendre le câlin' : 'Mettre le câlin en pause'}
            </button>
          )}
          {group?.hug && (
            <div className="border border-secondary-subtle bg-white bg-opacity-50 rounded-3 p-2" aria-label="Câlin collectif">
              <div className="fw-semibold">Câlin collectif</div>
              {visibleSims.map(id => {
                const present = group.seated.includes(id);
                const coming = group.arriving.includes(id);
                return (
                  <div key={id} className="d-flex flex-wrap justify-content-between align-items-center gap-1 mt-1">
                    <span>{simLabel(id)}{present ? ' · Présent' : coming ? ' · En route' : ''}</span>
                    {!present && !coming && group.seated.length + group.arriving.length === 2 && (
                      <>
                        <button type="button" className="btn btn-sm btn-outline-secondary" disabled={commandsDisabled}
                          aria-label={`Rejoindre le câlin pour ${simLabel(id)}`}
                          onClick={() => setHugJoinError(scenes.requestJoin(id) ? undefined : id)}>Rejoindre</button>
                        {hugJoinError === id && <small role="status">Ce Sim est occupé.</small>}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {group && !group.hug && (
            <div className="border border-secondary-subtle bg-white bg-opacity-50 rounded-3 p-2" aria-label="Discussion en cours">
              <div className="fw-semibold">{group.indoors ? 'Discussion à l’intérieur' : 'Discussion en cours'}</div>
              {visibleSims.map(id => {
                const attending = group.seated.includes(id);
                const arriving = group.arriving.includes(id);
                const away = group.away.includes(id);
                const departing = group.departing.includes(id);
                const member = attending || arriving || away;
                return (
                  <div key={id} className="d-flex flex-wrap justify-content-between align-items-center gap-1 mt-1">
                    <span>{simLabel(id)}{attending ? ' · Présent' : away ? ' · Aux toilettes' : arriving ? ' · En route' : departing ? ' · S’en va' : ''}</span>
                    <button type="button" className="btn btn-sm btn-outline-secondary" disabled={commandsDisabled || departing}
                      aria-label={`${member ? 'Quitter le groupe' : 'Rejoindre le groupe'} pour ${simLabel(id)}`}
                      onClick={() => member ? scenes.requestLeave(id) : scenes.requestJoin(id)}>{member ? 'Quitter' : 'Rejoindre'}</button>
                  </div>
                );
              })}
            </div>
          )}
          <Sims4SocialControls interaction={interaction} disabled={commandsDisabled}
            label={simLabel} onDecision={onSocialDecision} />

          <div className="row g-1">
            <label className="col-5">{multiActorKind === 'visit' ? 'Invité' : 'Partenaire'}
              <select className="form-select form-select-sm" value={guest ?? ''} disabled={!guest}
                onChange={event => onGuest(event.target.value as SimId)}>
                {!guest && <option value="">Aucun</option>}
                {partners.map(id => <option key={id} value={id}>{simLabel(id)}</option>)}
              </select>
            </label>
            <label className="col-7">Scène sociale
              <select className="form-select form-select-sm" value={multiActorKind} onChange={event => setMultiActorKind(event.target.value as SimsMultiActorKind)}>
                {(['table', 'groupTable', 'hug', 'comfortHug', 'groupHug', 'mutualMassage', 'danceTogether', 'mealTogether', 'visit', 'disagreement', 'reconciliation', 'combat'] as const).map(kind => (
                  <option key={kind} value={kind}>{SIMS_COMMANDS[kind]}</option>
                ))}
              </select>
            </label>
          </div>
          {multiActorKind === 'combat' && (
            <select className="form-select form-select-sm" value={combatPreset} onChange={event => setCombatPreset(event.target.value)} aria-label="Scénario de combat">
              <option value="">Aléatoire (semi-scénarisé)</option>
              {COMBAT_PRESETS.map(preset => (
                <option key={preset.id} value={preset.id}>{preset.label}</option>
              ))}
            </select>
          )}
          {multiActorKind === 'groupTable' && (
            <>
              <select className="form-select form-select-sm" value={venue} onChange={event => setVenue(event.target.value as SimsVenue)} aria-label="Lieu de la discussion">
                <option value="tables">Tables du jardin</option>
                <option value="sofas">Canapés du jardin</option>
                <option value="beds">Bords des lits</option>
              </select>
              {venue === 'beds' && doubleBed && <small className="text-muted">Trois places sur le lit double</small>}
              <fieldset className="d-flex flex-wrap gap-2">
                {partners.map(id => (
                  <label key={id} className="form-check">
                    <input className="form-check-input" type="checkbox" checked={guests.includes(id)}
                      onChange={event => setExcludedGuests(event.target.checked ? excludedGuests.filter(actor => actor !== id) : [...excludedGuests, id])} />
                    {simLabel(id)}
                  </label>
                ))}
              </fieldset>
              <button type="button" className="btn btn-sm btn-outline-secondary" disabled={groupUnavailable || outdoorUnavailable}
                onClick={() => onCommand(initiator, 'groupTable', undefined, guests, 'tables', { sequence: APERITIF_SEQUENCE, aperitif: true })}>
                {outdoorUnavailable ? 'Apéro · météo défavorable' : 'Lancer l’apéro'}
              </button>
            </>
          )}
          <button type="button" className="btn btn-sm btn-danger" disabled={commandsDisabled
            || !guest || (multiActorKind === 'reconciliation' && !relationship(relations, initiator, guest).disagreement)
            || (multiActorKind === 'groupTable' && (guests.length < 2 || venue === 'beds' && doubleBed && guests.length > 2))}
            onClick={() => multiActorKind === 'groupTable'
              ? onCommand(initiator, multiActorKind, undefined, guests, venue)
              : onCommand(initiator, multiActorKind, guest, undefined, undefined, multiActorKind === 'combat' && combatPreset ? { combatPreset } : undefined)}>
            {multiActorKind === 'groupTable' ? 'Lancer le groupe' : multiActorKind === 'visit' ? 'Lancer la visite' : 'Lancer la scène'}
          </button>

          <ActiveSocialScenesStatus
            activitiesStore={activitiesStore}
            commands={commands}
            commandLabels={commandLabels}
            commandQueue={commandQueue}
            initiator={initiator}
            visibleSims={visibleSims}
            commandsDisabled={commandsDisabled}
          />

          <div className="d-flex flex-wrap gap-1 border-top border-secondary-subtle pt-2" role="group" aria-label={`Actions rapides pour ${simLabel(initiator)}`}>
            {(['yoga', 'dance'] as const).map(command => (
              <button key={command} type="button" className="btn btn-sm btn-outline-secondary"
                disabled={commandsDisabled} onClick={() => onCommand(initiator, command)}>{SIMS_COMMANDS[command]}</button>
            ))}
            {canRecover && (['shoulderMassage', 'legMassage'] as const).map(command => (
              <button key={command} type="button" className="btn btn-sm btn-outline-secondary"
                disabled={commandsDisabled || !guest || commands[initiator]?.some(request => isSimsMassage(request.command))}
                onClick={() => onCommand(initiator, command, guest)}>{SIMS_COMMANDS[command]}</button>
            ))}
            {(Object.entries(SIMS_COMMANDS) as [HudSimsCommand, string][]).filter(([command]) => !isSimsMultiActor(command) && command !== 'yoga').map(([command, title]) => (
              <button key={command} type="button" className="btn btn-sm btn-outline-secondary"
                aria-label={`${title} pour ${simLabel(initiator)}`} disabled={commandsDisabled}
                onClick={() => onCommand(initiator, command)}>{title}</button>
            ))}
          </div>

          <div className="border-top border-secondary-subtle pt-2">
            <div className="fw-semibold mb-1">Relations de {simLabel(initiator)}</div>
            <ul className="list-unstyled d-grid gap-1 mb-0">
              {partners.map(id => {
                const relation = relationship(relations, initiator, id);
                const { encounters, memories, disagreement, friendship, romance } = relation;
                const sentiments = activeSentiments(relation, simulationClock.minutes);
                const friendshipRounded = Math.round(friendship);
                const romanceRounded = Math.round(romance);
                return (
                  <li key={id}>
                    <details className="sims4-hud-popover__subcard">
                      <summary className="d-flex align-items-center justify-content-between gap-2">
                        <span>{simLabel(id)} · {friendshipRounded}/{romanceRounded} · {encounters} renc.</span>
                        <button
                          type="button"
                          className="btn btn-sm p-0 border-0 text-muted"
                          aria-label={`Ouvrir la fiche de ${SIMS_LABELS[id]}`}
                          title={`Ouvrir la fiche de ${SIMS_LABELS[id]}`}
                          onClick={event => {
                            event.preventDefault();
                            event.stopPropagation();
                            setOpenPopover(null);
                            setProfileSimId(id);
                          }}
                        >
                          <i className="bi bi-person-vcard" aria-hidden="true" />
                        </button>
                      </summary>
                      {sentiments.length > 0 && (
                        <div className="d-flex flex-wrap gap-1 my-1">
                          {sentiments.map(sentiment => (
                            <span key={sentiment.kind} className="badge text-bg-info">{SIMS_SENTIMENT_LABELS[sentiment.kind]}</span>
                          ))}
                        </div>
                      )}
                      {disagreement && <div className="text-warning-emphasis">Désaccord en cours</div>}
                      {memories.length ? (
                        <ul className="ps-3 mb-0">
                          {memories.map(({ kind, minutes }, index) => {
                            const { day, time } = lifeClock(minutes);
                            return <li key={index}>{SIMS_MEMORY_LABELS[kind]} · J{day} à {time}</li>;
                          })}
                        </ul>
                      ) : <small className="text-muted">Aucun souvenir marquant</small>}
                    </details>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {/* Popover : Maison & Agenda */}
      {openPopover === 'house' && (
        <div className="sims4-hud-popover glass-card p-2 text-dark overflow-auto d-grid gap-2" role="dialog" aria-label="Maison et agenda">
          <div className="d-flex flex-wrap gap-2 align-items-center justify-content-between">
            <span className="fw-semibold">Frigo &amp; courses</span>
            <span className="badge text-bg-light border">{fridge.servings ?? 0} portions</span>
          </div>
          <div className="text-muted">
            {inventory.ingredients} ingrédients · {inventory.groceryCredits} crédits
            {fridge.power ? ' · Frigo ouvert' : ''}
            {oven?.power !== undefined ? ` · Four ${oven.power ? 'allumé' : 'éteint'}` : ''}
          </div>
          {lastPurchase && <div className="text-muted">Dernier achat · {inventory.lastPurchase!.quantity} portions · J{lastPurchase.day} à {lastPurchase.time}</div>}
          {groceryWait && <div className="text-warning-emphasis" role="status">{groceryWait}</div>}

          <div className="border-top border-secondary-subtle pt-2 d-grid gap-1">
            <div className="d-flex justify-content-between align-items-center">
              <span className="fw-semibold">Propreté &amp; sols</span>
              <button
                type="button"
                className="btn btn-sm btn-link p-0 text-decoration-none"
                onClick={() => setShowCleanChores(v => !v)}
              >
                {showCleanChores ? 'Alertes seules' : 'Tout voir'}
              </button>
            </div>
            {chores
              .filter(([, state]) => showCleanChores || state.cleanliness !== 'clean')
              .map(([label, state]) => {
                const info = cleanlinessBadge(state.cleanliness);
                return (
                  <div key={state.chore} className="d-flex justify-content-between align-items-center gap-2">
                    <span>{label} · {Math.round(state.dirt)}/{Math.round(state.threshold)}</span>
                    <span className={`badge ${info.cls}`}>{info.label}</span>
                  </div>
                );
              })}
            {rooms
              .filter(room => showCleanChores || room.cleanliness !== 'clean')
              .map(room => {
                const cls = room.cleanliness === 'dirty' ? 'text-bg-danger'
                  : room.cleanliness === 'used' ? 'text-bg-warning' : 'text-bg-success';
                const tool = floorCleaningToolForRoom(room.room);
                const label = room.cleanliness === 'dirty' ? (tool === 'vacuum' ? 'À aspirer' : 'À balayer')
                  : room.cleanliness === 'used' ? 'Poussiéreux' : 'Propre';
                return (
                  <div key={room.room} className="d-flex justify-content-between align-items-center gap-2">
                    <span>{room.label} · {Math.round(room.dust)}%</span>
                    <span className={`badge ${cls}`}>{label}</span>
                  </div>
                );
              })}
            {!showCleanChores && chores.every(([, s]) => s.cleanliness === 'clean') && rooms.every(r => r.cleanliness === 'clean') && (
              <small className="text-success">Toute la maison est propre.</small>
            )}
          </div>

          <div className="border-top border-secondary-subtle pt-2">
            <SimsAgendaPanel events={appointments} disabled={commandsDisabled} save={onSaveAppointment} cancel={onCancelAppointment} />
          </div>
        </div>
      )}

      {profileSimId && createPortal(
        <SimProfileSheet
          simId={profileSimId}
          visibleSims={visibleSims}
          activitiesStore={activitiesStore}
          needsStore={needsStore}
          moods={moods}
          relations={relations}
          onSelectSim={setProfileSimId}
          onClose={() => setProfileSimId(null)}
        />,
        document.body,
      )}
    </section>
  );
}
