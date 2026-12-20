import { lazy, memo, Suspense, useEffect, useMemo, useRef, type ComponentProps } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { HoverOverlay } from '../HoverMenu';
import { playHouseMusic } from '../utils/houseMusic';
import { simsMissingStock, type SimsCommandQueue } from './simsaCommands';
import { HOUSEHOLD_SIZE } from './simsHousehold';
import { EXTRA_SIMS, SIMS_LABELS, type StudioSimId } from './simsProfiles';
import { SIMS_DANCE_TEMPOS, type SimsSocialDecision } from './simsSocial';
import { isPausableSimsHug } from './simsActivity';
import type { Simsa as SimsaComponent } from './Simsa';
import type { SimsStudioActor as SimsStudioActorComponent } from './SimsStudioActor';
import type { Sims4StudioHud as Sims4StudioHudComponent } from '../../sims4-comparison/Sims4StudioHud';
import { SimsHouseholdProps } from './SimsHouseholdProps';
import { SimsDiningPlacement } from '../placements/GardenPlacements';
import type { SimsUiStore } from './simsUiStore';

const Simsa = lazy(() => import('./Simsa').then(module => ({ default: module.Simsa })));
const SimsStudioActor = lazy(() => import('./SimsStudioActor').then(module => ({ default: module.SimsStudioActor })));
const Sims4StudioHud = lazy(() => import('../../sims4-comparison/Sims4StudioHud').then(module => ({ default: module.Sims4StudioHud })));

type SimsaProps = ComponentProps<typeof SimsaComponent>;
type ActorProps = ComponentProps<typeof SimsStudioActorComponent>;
type HudProps = ComponentProps<typeof Sims4StudioHudComponent>;

interface SimsCharactersProps extends Omit<SimsaProps, 'hugControls' | 'furnitureContacts' | 'onNeeds' | 'onStatus'> {
  simsUi: SimsUiStore;
  characterCount: number;
  replayEpoch: number;
  onPairNeeds: SimsaProps['onNeeds'];
  onActorNeeds: ActorProps['onNeeds'];
}

function SimsKitchenProps({ simsUi, household }: { simsUi: SimsUiStore; household: SimsaProps['household'] }) {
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

export const SimsCharacters = memo(function SimsCharacters({ simsUi, characterCount, replayEpoch, onPairNeeds, onActorNeeds, ...shared }: SimsCharactersProps) {
  const hugControls = useStore(simsUi, state => state.hugControls);
  const furnitureContacts = useStore(simsUi, state => state.furnitureContacts);
  return <>
    <Suspense fallback={null}>
      <SimsKitchenProps simsUi={simsUi} household={shared.household} />
      <SimsDiningProps simsUi={simsUi} />
      <Simsa key={replayEpoch} {...shared} onStatus={simsUi.setStatus} onNeeds={onPairNeeds} hugControls={hugControls} furnitureContacts={furnitureContacts} />
    </Suspense>
    {EXTRA_SIMS.slice(0, characterCount - 1).map(actor => <Suspense key={`${actor.id}:${replayEpoch}`} fallback={null}>
      <SimsStudioActor actor={actor} {...shared} onNeeds={onActorNeeds} furnitureContacts={furnitureContacts} />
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
