import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type TransitionEvent } from 'react';
import { useFrame } from '@react-three/fiber';
import { useStore } from 'zustand';
import { PieMenuOverlay } from '../PieMenu';
import { cameraState } from '../cameraState';
import { isAppIdle } from '../idleState';
import { simulationClock } from '../simulationTime';
import { playHouseMusic } from '../utils/houseMusic';
import { simsMissingStock, type SimsCommandInput, type SimsCommandQueue } from './interactions/commands';
import { HOUSEHOLD_SIZE } from './autonomy/household';
import { EXTRA_SIMS, MAX_SIMS_FRAME_DELTA, SIMSA_ACTOR, SIM_IDS, SIMS_LABELS, type SimId } from './autonomy/simInfo';
import { SIMS_DANCE_TEMPOS, type SimsSocialDecision } from './interactions/social';
import type { createSocialScenes } from './interactions/multiActorScenes';
import { isPausableSimsHug } from './autonomy/activity';
import type { SimActor as SimsStudioActorComponent } from './SimActor';
import type { Sims4StudioHud as Sims4StudioHudComponent } from '../../sims4-comparison/Sims4StudioHud';
import { HouseholdProps } from './objects/HouseholdProps';
import { YogaMats, ZumbaMats } from './objects/YogaMats';
import { useSimsSharedAssets } from './sharedAssets';
import type { SimsUiStore } from './autonomy/uiStore';
import { TOOLBAR_CLASS, TOOLBAR_BUTTON_CLASS } from '../toolbarStyles';
import { appLog } from '@/appLog';
import '../../sims4-comparison/Sims4StudioHud.scss';

const SimActor = lazy(() => import('./SimActor').then(module => ({ default: module.SimActor })));
const Sims4StudioHud = lazy(() => import('../../sims4-comparison/Sims4StudioHud').then(module => ({ default: module.Sims4StudioHud })));

type ActorProps = ComponentProps<typeof SimsStudioActorComponent>;
type HudProps = ComponentProps<typeof Sims4StudioHudComponent>;

interface SimsCharactersProps extends Omit<ActorProps, 'actor' | 'playArrival' | 'furnitureContacts' | 'onNeeds'> {
  simsUi: SimsUiStore;
  visibleSims: readonly SimId[];
  replayEpoch: number;
  onActorNeeds: ActorProps['onNeeds'];
}

function SimsMultiActorTicker({ multiActorScenes, yogaSession, zumbaSession, salsaSession, checkpoint, paused }: {
  multiActorScenes: ActorProps['multiActorScenes'];
  yogaSession: ActorProps['yogaSession'];
  zumbaSession: ActorProps['zumbaSession'];
  salsaSession: ActorProps['salsaSession'];
  checkpoint: ActorProps['checkpoint'];
  paused: boolean;
}) {
  const { hugClips } = useSimsSharedAssets();
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const skipNextDeltaRef = useRef(false);
  useEffect(() => {
    void multiActorScenes.prepareKissNGrind().catch(error => {
      appLog('Kiss-n-Grind', error instanceof Error ? error.message : String(error), { category: 'anim', action: 'clip_load_error' });
    });
    void multiActorScenes.prepareSpaMassages().catch(error => {
      appLog('Massages du Spa', error instanceof Error ? error.message : String(error), { category: 'anim', action: 'clip_load_error' });
    });
    void multiActorScenes.prepareHairSalon().catch(error => {
      appLog('Coiffure (chaise pliante)', error instanceof Error ? error.message : String(error), { category: 'anim', action: 'clip_load_error' });
    });
  }, [multiActorScenes]);
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) skipNextDeltaRef.current = true;
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);
  useFrame(() => {
    if (isAppIdle()) return;
    multiActorScenes.restoreCarePose();
    multiActorScenes.kissNGrindHands.restore();
  }, -2);
  useFrame(() => {
    if (isAppIdle() || checkpoint.restoring) return;
    multiActorScenes.applyCarePose();
    multiActorScenes.spontaneous.applySeatedContacts(hugClips.seatedActions);
    multiActorScenes.kissNGrindHands.apply();
  }, -0.5);
  useFrame((_, delta) => {
    if (document.hidden || isAppIdle() || checkpoint.restoring) {
      skipNextDeltaRef.current = true;
      return;
    }
    if (skipNextDeltaRef.current) {
      skipNextDeltaRef.current = false;
      return;
    }
    if (cameraState.isSceneLaunched) {
      const elapsed = simulationClock.simsTrial ? Math.min(delta, MAX_SIMS_FRAME_DELTA) : delta;
      multiActorScenes.tick(elapsed, pausedRef.current, checkpoint.stabilizing, hugClips);
      if (!pausedRef.current && !checkpoint.stabilizing) {
        yogaSession.tick(elapsed);
        zumbaSession.tick(elapsed);
        salsaSession.tick(elapsed);
      }
    }
  }, -1);
  return null;
}

function SimsKitchenProps({ simsUi, household }: { simsUi: SimsUiStore; household: ActorProps['household'] }) {
  const householdState = useStore(simsUi, state => state.household);
  const stock = useMemo(() => household.inventory(), [household, householdState]);
  return <HouseholdProps stock={stock} />;
}

export const SimsCharacters = memo(function SimsCharacters({ simsUi, visibleSims, replayEpoch, onActorNeeds, onActivity, ...shared }: SimsCharactersProps) {
  const hugControls = useStore(simsUi, state => state.hugControls);
  const furnitureContacts = useStore(simsUi, state => state.furnitureContacts);
  const actors = useMemo(() => {
    const visible = new Set(visibleSims);
    const byId = new Map([SIMSA_ACTOR, ...EXTRA_SIMS].map(actor => [actor.id, actor]));
    return SIM_IDS.filter(id => visible.has(id)).map(id => byId.get(id)!);
  }, [visibleSims]);
  const handleActivity = useCallback<ActorProps['onActivity']>((id, activity) => {
    onActivity(id, activity);
    if (id === 'dinatih') {
      const sceneFrame = Boolean(shared.multiActorScenes.sceneFor(id));
      simsUi.setStatus(sceneFrame && activity.status === 'hugging' ? 'meeting' : activity.status);
    }
  }, [onActivity, shared.multiActorScenes, simsUi]);
  return <>
    <Suspense fallback={null}>
      <SimsMultiActorTicker multiActorScenes={shared.multiActorScenes} yogaSession={shared.yogaSession} zumbaSession={shared.zumbaSession} salsaSession={shared.salsaSession} checkpoint={shared.checkpoint} paused={hugControls.paused} />
      <SimsKitchenProps simsUi={simsUi} household={shared.household} />
      <YogaMats yogaSession={shared.yogaSession} />
      <ZumbaMats zumbaSession={shared.zumbaSession} />
    </Suspense>
    {actors.map(actor => <Suspense key={`${actor.id}:${replayEpoch}`} fallback={null}>
      <SimActor actor={actor} playArrival={replayEpoch === 0} {...shared} onActivity={handleActivity} onNeeds={onActorNeeds} furnitureContacts={furnitureContacts} />
    </Suspense>)}
  </>;
});

export function SimsHudHost({ visible, open, onOpen, scenes, ...props }: Omit<HudProps, 'onSocialDecision'> & {
  visible: boolean;
  open: boolean;
  onOpen: () => void;
  scenes: ReturnType<typeof createSocialScenes>;
}) {
  const { simsUi, activitiesStore } = props;
  const social = useStore(simsUi, state => state.social);
  const hugPaused = useStore(simsUi, state => state.hugControls.paused);
  const anySimHugging = useStore(activitiesStore, activities => Object.values(activities).some(isPausableSimsHug));
  const danceMusic = useRef<ReturnType<typeof playHouseMusic> | null>(null);

  useEffect(() => {
    if (!anySimHugging && hugPaused) simsUi.resumeHug();
  }, [anySimHugging, hugPaused, simsUi]);

  useEffect(() => {
    if (social?.kind === 'danceTogether' && social.accepted) {
      danceMusic.current?.setTempo(SIMS_DANCE_TEMPOS[social.tempo]);
    } else {
      danceMusic.current?.stop();
      danceMusic.current = null;
    }
  }, [social]);
  useEffect(() => () => {
    danceMusic.current?.stop();
    danceMusic.current = null;
  }, []);

  const decideSimsSocial = (decision: SimsSocialDecision) => {
    if (!scenes.decide(decision)) return;
    if (decision.type === 'dance' && decision.action === 'accept') danceMusic.current = playHouseMusic();
  };

  const isDrawerOpen = visible && open;
  const isToggleOpen = visible && !open;
  const [rendered, setRendered] = useState(isDrawerOpen);
  const [entered, setEntered] = useState(isDrawerOpen);
  const drawerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const rootStyle = document.documentElement.style;
    const container = isDrawerOpen ? drawerRef.current : isToggleOpen ? toggleRef.current : null;
    if (!container) {
      rootStyle.removeProperty('--mobile-foyer-offset');
      rootStyle.removeProperty('--mobile-foyer-toggle-offset');
      return;
    }
    const updateOffset = () => {
      const target = isDrawerOpen
        ? (container.querySelector<HTMLElement>('.sims4-hud-bar__pill') ?? container)
        : container;
      const height = Math.ceil(target.getBoundingClientRect().height);
      const activeVar = isDrawerOpen ? '--mobile-foyer-offset' : '--mobile-foyer-toggle-offset';
      const inactiveVar = isDrawerOpen ? '--mobile-foyer-toggle-offset' : '--mobile-foyer-offset';
      rootStyle.removeProperty(inactiveVar);
      if (height > 0) rootStyle.setProperty(activeVar, `${height + 8}px`);
      else rootStyle.removeProperty(activeVar);
    };
    const observer = new ResizeObserver(updateOffset);
    observer.observe(container);
    updateOffset();
    return () => {
      observer.disconnect();
      rootStyle.removeProperty('--mobile-foyer-offset');
      rootStyle.removeProperty('--mobile-foyer-toggle-offset');
    };
  }, [isDrawerOpen, isToggleOpen, rendered]);

  useEffect(() => {
    if (isDrawerOpen) {
      if (!rendered) {
        setRendered(true);
        return;
      }
      if (!entered) {
        let innerFrame = 0;
        const outerFrame = requestAnimationFrame(() => {
          innerFrame = requestAnimationFrame(() => setEntered(true));
        });
        return () => {
          cancelAnimationFrame(outerFrame);
          cancelAnimationFrame(innerFrame);
        };
      }
      return;
    }
    setEntered(false);
    const node = drawerRef.current;
    if (!node) {
      setRendered(false);
      return;
    }
    // Démonter immédiatement si aucune transition ne tourne (ex. prefers-reduced-motion).
    const frame = requestAnimationFrame(() => {
      if (node.getAnimations().length === 0) setRendered(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [isDrawerOpen, rendered, entered]);

  const handleDrawerTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (!isDrawerOpen && event.target === event.currentTarget && event.propertyName === 'transform') {
      setRendered(false);
    }
  };

  if (!visible && !rendered) return null;
  return (
    <>
      {visible && (
        <div
          ref={toggleRef}
          className={`sims4-studio-hud-toggle position-fixed start-0 mx-2 ${TOOLBAR_CLASS}${isToggleOpen ? ' is-open' : ''}`}
          aria-hidden={!isToggleOpen}
          inert={!isToggleOpen}
        >
          <button
            type="button"
            className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary text-dark`}
            onClick={onOpen}
            aria-label="Afficher le panneau du foyer"
            aria-expanded={open}
            title="Afficher le panneau du foyer (N)"
          >
            <i className="bi bi-diamond-fill text-success" aria-hidden="true" />
            <span>Foyer</span>
          </button>
        </div>
      )}
      {rendered && (
        <div
          ref={drawerRef}
          className={`sims4-studio-hud-drawer position-fixed start-0 mx-2${entered && isDrawerOpen ? ' is-open' : ''}`}
          onTransitionEnd={handleDrawerTransitionEnd}
          aria-hidden={!isDrawerOpen}
          inert={!isDrawerOpen}
        >
          <Suspense fallback={null}>
            <Sims4StudioHud {...props} onSocialDecision={decideSimsSocial} />
          </Suspense>
        </div>
      )}
    </>
  );
}

export function SimsPieMenuOverlay({ simsUi, reservations, selectedSim, guest, blocked, commandQueue }: {
  simsUi: SimsUiStore;
  reservations: NonNullable<ComponentProps<typeof PieMenuOverlay>['simsReservations']>;
  selectedSim: SimId | undefined;
  guest: SimId | undefined;
  blocked: boolean;
  commandQueue: SimsCommandQueue;
}) {
  const status = useStore(simsUi, state => state.status);
  const household = useStore(simsUi, state => state.household);
  const needsGuest = ({ command }: SimsCommandInput) => command === 'table' || command === 'spaMassage' || command === 'hairStyling';
  return <PieMenuOverlay simsReservations={reservations}
    simsActions={selectedSim ? {
      label: SIMS_LABELS[selectedSim],
      disabled: input => status === 'loading' || blocked || needsGuest(input) && !guest,
      reason: input => needsGuest(input) && !guest ? 'Il faut deux personnages dans la scène' : simsMissingStock(input, household, HOUSEHOLD_SIZE),
      run: input => commandQueue.enqueue(selectedSim, needsGuest(input) ? { ...input, partner: guest } : input),
    } : undefined} />;
}
