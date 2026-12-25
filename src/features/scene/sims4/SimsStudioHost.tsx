import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, type ComponentProps } from 'react';
import { useFrame } from '@react-three/fiber';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { HoverOverlay } from '../HoverMenu';
import { cameraState } from '../cameraState';
import { isAppIdle } from '../idleState';
import { playHouseMusic } from '../utils/houseMusic';
import { simsMissingStock, type SimsCommandQueue } from './interactions/simsaCommands';
import { HOUSEHOLD_SIZE } from './autonomy/simsHousehold';
import { EXTRA_SIMS, MAX_SIMS_FRAME_DELTA, SIMSA_ACTOR, SIMS_LABELS, type StudioSimId } from './autonomy/simsProfiles';
import { SIMS_DANCE_TEMPOS, type SimsSocialDecision } from './interactions/simsSocial';
import { isPausableSimsHug } from './autonomy/simsActivity';
import type { SimsStudioActor as SimsStudioActorComponent } from './SimsStudioActor';
import type { Sims4StudioHud as Sims4StudioHudComponent } from '../../sims4-comparison/Sims4StudioHud';
import { SimsHouseholdProps } from './objects/SimsHouseholdProps';
import { SimsDiningPlacement } from '../placements/GardenPlacements';
import { useSimsSharedAssets } from './simsSharedAssets';
import type { SimsUiStore } from './autonomy/simsUiStore';

const SimsStudioActor = lazy(() => import('./SimsStudioActor').then(module => ({ default: module.SimsStudioActor })));
const Sims4StudioHud = lazy(() => import('../../sims4-comparison/Sims4StudioHud').then(module => ({ default: module.Sims4StudioHud })));

type ActorProps = ComponentProps<typeof SimsStudioActorComponent>;
type HudProps = ComponentProps<typeof Sims4StudioHudComponent>;

interface SimsCharactersProps extends Omit<ActorProps, 'actor' | 'playArrival' | 'furnitureContacts' | 'onNeeds'> {
  simsUi: SimsUiStore;
  visibleSims: readonly StudioSimId[];
  replayEpoch: number;
  onActorNeeds: ActorProps['onNeeds'];
}

function SimsDuoTicker({ duoScenes, yogaSession, checkpoint, paused }: {
  duoScenes: ActorProps['duoScenes'];
  yogaSession: ActorProps['yogaSession'];
  checkpoint: ActorProps['checkpoint'];
  paused: boolean;
}) {
  const { hugClips } = useSimsSharedAssets();
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  useFrame(() => { if (!isAppIdle()) duoScenes.restoreCarePose(); }, -2);
  useFrame(() => { if (!isAppIdle() && !checkpoint.restoring) duoScenes.applyCarePose(); }, -0.5);
  useFrame((_, delta) => {
    if (isAppIdle() || checkpoint.restoring) return;
    if (cameraState.isSceneLaunched) {
      const clamped = Math.min(delta, MAX_SIMS_FRAME_DELTA);
      duoScenes.tick(clamped, pausedRef.current, checkpoint.stabilizing, hugClips);
      if (!pausedRef.current && !checkpoint.stabilizing) yogaSession.tick(clamped);
    }
  }, -1);
  return null;
}

function SimsKitchenProps({ simsUi, household }: { simsUi: SimsUiStore; household: ActorProps['household'] }) {
  const householdState = useStore(simsUi, state => state.household);
  const dirtyOnTables = useStore(simsUi, state => state.plates.filter(plate => plate.dirty).length);
  const stock = useMemo(() => household.inventory(), [household, householdState]);
  return <SimsHouseholdProps stock={stock} dirtyOnTables={dirtyOnTables} />;
}

function SimsDiningProps({ simsUi }: { simsUi: SimsUiStore }) {
  const plates = useStore(simsUi, state => state.plates);
  const trayTables = useStore(simsUi, useShallow(state => state.group?.trayTables));
  return <SimsDiningPlacement plates={plates} trayTables={trayTables} />;
}

export const SimsCharacters = memo(function SimsCharacters({ simsUi, visibleSims, replayEpoch, onActorNeeds, onActivity, ...shared }: SimsCharactersProps) {
  const hugControls = useStore(simsUi, state => state.hugControls);
  const furnitureContacts = useStore(simsUi, state => state.furnitureContacts);
  const actors = useMemo(() => {
    const visible = new Set(visibleSims);
    return [SIMSA_ACTOR, ...EXTRA_SIMS].filter(actor => visible.has(actor.id));
  }, [visibleSims]);
  const handleActivity = useCallback<ActorProps['onActivity']>((id, activity) => {
    onActivity(id, activity);
    if (id === 'simsa') {
      const sceneFrame = shared.duoScenes.current?.host === id || shared.duoScenes.current?.places.has(id);
      simsUi.setStatus(sceneFrame && activity.status === 'hugging' ? 'meeting' : activity.status);
    }
  }, [onActivity, shared.duoScenes, simsUi]);
  return <>
    <Suspense fallback={null}>
      <SimsDuoTicker duoScenes={shared.duoScenes} yogaSession={shared.yogaSession} checkpoint={shared.checkpoint} paused={hugControls.paused} />
      <SimsKitchenProps simsUi={simsUi} household={shared.household} />
      <SimsDiningProps simsUi={simsUi} />
    </Suspense>
    {actors.map(actor => <Suspense key={`${actor.id}:${replayEpoch}`} fallback={null}>
      <SimsStudioActor actor={actor} playArrival={replayEpoch === 0} {...shared} onActivity={handleActivity} onNeeds={onActorNeeds} furnitureContacts={furnitureContacts} />
    </Suspense>)}
  </>;
});

export function SimsHudHost({ visible, ...props }: Omit<HudProps, 'onSocialDecision'> & { visible: boolean }) {
  const { simsUi, activitiesStore, scenes } = props;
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

  return visible && <Suspense fallback={null}>
    <Sims4StudioHud {...props} onSocialDecision={decideSimsSocial} />
  </Suspense>;
}

export function SimsHoverOverlay({ simsUi, reservations, selectedSim, guest, blocked, commandQueue }: {
  simsUi: SimsUiStore;
  reservations: NonNullable<ComponentProps<typeof HoverOverlay>['simsReservations']>;
  selectedSim: StudioSimId | undefined;
  guest: StudioSimId | undefined;
  blocked: boolean;
  commandQueue: SimsCommandQueue;
}) {
  const status = useStore(simsUi, state => state.status);
  const household = useStore(simsUi, state => state.household);
  return <HoverOverlay simsReservations={reservations}
    simsActions={selectedSim ? {
      label: SIMS_LABELS[selectedSim],
      disabled: input => status === 'loading' || blocked || input.command === 'table' && !guest,
      reason: input => input.command === 'table' && !guest ? 'Il faut deux personnages dans la scène' : simsMissingStock(input, household, HOUSEHOLD_SIZE),
      run: input => commandQueue.enqueue(selectedSim, input.command === 'table' ? { ...input, partner: guest } : input),
    } : undefined} />;
}
