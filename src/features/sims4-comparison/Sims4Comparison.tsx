import type { PreviewPlayback } from '../scene/character/characterTypes';
import { Sims4SourceFilter } from './Sims4SourceFilter';
import { listLocalAurigLoops } from './localAurigScenes';
import { useWickedWhimsLoops } from './wickedWhimsScenes';
import { ComparisonCanvas } from '../scene/ComparisonCanvas';
import { runVisibleFrames } from '../../hooks/pageVisibility';
import { getPlayableAudioClipSet, loadSims4AudioManifest, Sims4AudioPlayer } from './sims4Audio';
import { AUDIO_NAME_RE } from './sims4Tags';
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Grid, Html, Line } from '@react-three/drei';
import { Quaternion, Vector3, type Group } from 'three';
import { SIMS4_AURIG_DEFAULT_ROOT_Y } from '../scene/sims4/aurigRuntime';
import { GlobalSkeletonHelpers } from '../scene/utils/GlobalSkeletonHelpers';
import { SIMS4_REAL_VARIANTS } from './sims4Variants';
import { SIMS4_LUCIA_GLB_PATH, SIMS4_LUCIA_HEIGHT_CM, SIMS4_LUCIA_SCALE } from './sims4Lucia';
import { SIMS4_MARISSA_GLB_PATH, SIMS4_MARISSA_HEIGHT_CM, SIMS4_MARISSA_SCALE } from './sims4Marissa';
import { SIMS4_EXTRA_PRESETS } from './sims4Characters';
import dinatihPreset from './sims4DinatihPreset.json';
import { Sims4ReferenceCharacter } from './Sims4ReferenceCharacter';
import type { AnimationHeatmapDisplay } from '../scene/animations/ActorAnimationHeatmap';
import { Sims4PhysicsControls } from '../scene/sims4/PhysicsControls';
import { DEFAULT_SIMS4_PHYSICS } from '../scene/sims4/physics';
import { Sims4CatalogPanel } from './Sims4CatalogPanel';
import { Sims4ImportedProps, sims4ImportedPropGuid } from './Sims4ImportedProps';
import { isSims4AttachedObject, isSims4WorldObject, Sims4ObjectProp } from './Sims4ObjectProp';
import { Sims4ClipMetadata } from './Sims4ClipMetadata';
import { Sims4ActorsTraitsPanel, type ResolvedSims4Actor } from './Sims4ActorsTraitsPanel';
import { Sims4OpenShower } from './Sims4OpenShower';
import { applySledBathtubIk, getStudioFurnitureKey, getStudioFurnitureLabel, hasStudioFurniture, isActorOutsideSims4Object, isBedStudioKey, Sims4StudioFurniture, studioFurnitureEdgeOffset, studioFurnitureHeightDelta, studioFurnitureMassageChairOffset, studioSingleBedSupport, studioSledBathtubShift } from './Sims4StudioFurniture';
import type { Sims4BedSupport } from './sims4BedContacts';
import { sectionalBedSupport } from './sims4SectionalBedRig';
import { Sims4SceneContacts, type Sims4SceneContact } from './Sims4SceneContacts';
import { Sims4FightCloud, getSims4FightCloudStyle } from './Sims4FightCloud';
import { computeSims4ObjectPlacement, loadSims4ClipPlacement, estimateSims4PartnerPlacement, hasSims4ActorsSeparation } from './sims4ObjectPlacement';
import { createDronaPreview, DRONA_CLIPS, DRONA_SHELF_LABELS, DRONA_TARGETS, getDronaTarget, isDronaKallaxClip, resolveDronaActorClip, type DronaHand } from './sims4Drona';
import { getObjectActionIds } from '../scene/objectActions';
import { getActionLabel } from '../scene/objectActionRegistry';
import { Sims4CuddleCard, type CuddleCardProps, type RegisterRigs } from './Sims4CuddleCard';
import { useCuddleInteraction } from './useCuddleInteraction';
import { groupSims4CatalogClips, listSims4MultiActorLoops, type Sims4MultiActorLoop } from './sims4MultiActors';
import { Sims4MultiActorPicker } from './Sims4MultiActorPicker';
import { Sims4CombatSimulator } from './Sims4CombatSimulator';
import { useSims4Catalog } from './useSims4Catalog';
import { Sims4FavoriteButton, Sims4ToDeleteButton } from './Sims4FavoriteButton';
import { useSims4Anomalies, useSims4Favorites, useSims4ToDelete } from './sims4Favorites';
import { inventoryUrl } from '../inventory/inventoryUrlParams';
import {
  SIMS4_CAMERA_ACTORS,
  SIMS4_DEFAULT_DISTANCE,
  SIMS4_DEFAULT_OFFSET,
  SIMS4_DEFAULT_TARGET,
  SIMS4_DEFAULT_YAW,
  SyncedCardCamera,
  createCameraSyncBus,
  type CameraProjection,
  type CameraSyncBus,
  type SyncedCameraPose,
} from './SyncedCardCamera';
import {
  isSims4TuningObjectKey,
  loadSims4AsmObjectsIndex,
  loadSims4SourceIndex,
  loadSims4TuningObjectsIndex,
  resolveSims4NativeObject,
  type AsmObjectsIndex,
  type SourceIndex,
  type TuningObjectsIndex,
} from './sims4NativeSources';
import {
  buildNudeSims4Outfit,
  loadSims4ClothingIndex,
  pickRandomSims4Outfit,
  SIMS4_GLB_PATH,
  SIMS4_META_PATH,
  SIMS4_OBJECTS_INDEX_PATH,
  getSims4CacheObjectUrl,
  getSims4CacheOutfitUrl,
  getSims4ObjectAnimUrl,
  isSims4BowlPlacementClip,
  isSims4SprayBottle,
  resolveMissingSims4ObjectCategories,
  resolveSims4PropBone,
  resolveSims4ObjectCategory,
  resolveSims4PartnerClip,
  resolveSims4ObjectCategories,
  sims4CatalogClipKey,
  type Sims4CatalogClip,
  type Sims4Category,
  type Sims4ClipMeta,
  type Sims4ClipPlacement,
  type Sims4ClothingIndexJson,
  type Sims4LoadedInfo,
  type Sims4ObjectMeta,
  type Sims4ObjectsIndexJson,
  type Sims4OutfitSelection,
  type Sims4ReferenceMeta,
  type Sims4RigAnchor,
} from './sims4Types';
import { buildClipUrl, DEFAULT_PARTNER_CHOICE, parseCatalogFilterParams, parseClipParam, resolveClipParam } from './sims4UrlClip';
import { SIMS4_TAG_META, getSims4ClipTags, type Sims4TagId } from './sims4Tags';
import './sims4Comparison.css';

const SIMS4_TIMELINE_FPS = 30;
const DEFAULT_BED_MULTI_ACTOR = 'a2a_bed_cuddle_asleep_loop1_x';
const DEFAULT_SOLO_CLIP = 'idle_standing';
const BED_CAMERA_POSE: SyncedCameraPose = { target: [0, 60, 0], offset: [390, 285, 390] };
// bedDoubleC_01_set1 RIG: b__subroot__0/1 and _bind_DB_Pillow_trans_.

const SIMS_PRESETS = {
  lucia: {
    title: 'Sims 4 · Lucia Sim',
    height: SIMS4_LUCIA_HEIGHT_CM,
    glbPath: SIMS4_LUCIA_GLB_PATH,
    scale: SIMS4_LUCIA_SCALE,
    details: 'tenue inspirée de Lucia (GTA VI)',
    breastPhysics: true,
  },
  marissa: {
    title: 'Sims 4 · Marissa Sim',
    height: SIMS4_MARISSA_HEIGHT_CM,
    glbPath: SIMS4_MARISSA_GLB_PATH,
    scale: SIMS4_MARISSA_SCALE,
    details: 'cheveux châtains bouclés · piercings · tatouages',
    breastPhysics: true,
  },
  rosanna: { ...SIMS4_EXTRA_PRESETS.rosanna, breastPhysics: true },
  delphina: { ...SIMS4_EXTRA_PRESETS.delphina, breastPhysics: true },
  cha: { ...SIMS4_EXTRA_PRESETS.cha, breastPhysics: true },
  sabira: { ...SIMS4_EXTRA_PRESETS.sabira, breastPhysics: true },
  sara: { ...SIMS4_EXTRA_PRESETS.sara, breastPhysics: true },
  helena: { ...SIMS4_EXTRA_PRESETS.helena, breastPhysics: true },
  inyeong: { ...SIMS4_EXTRA_PRESETS.inyeong, breastPhysics: true },
  angelina: { ...SIMS4_EXTRA_PRESETS.angelina, breastPhysics: true },
  sandra: { ...SIMS4_EXTRA_PRESETS.sandra, breastPhysics: true },
  safa: { ...SIMS4_EXTRA_PRESETS.safa, breastPhysics: true },
  rajaa: { ...SIMS4_EXTRA_PRESETS.rajaa, breastPhysics: true },
  lgbta: { ...SIMS4_EXTRA_PRESETS.lgbta, breastPhysics: true },
  romana: { ...SIMS4_EXTRA_PRESETS.romana, breastPhysics: true },
  mariea: { ...SIMS4_EXTRA_PRESETS.mariea, breastPhysics: true },
  jennya: { ...SIMS4_EXTRA_PRESETS.jennya, breastPhysics: true },
  coralia: { ...SIMS4_EXTRA_PRESETS.coralia, breastPhysics: true },
  julia: { ...SIMS4_EXTRA_PRESETS.julia, breastPhysics: true },
  dinatih: {
    title: 'dinatih',
    height: dinatihPreset.heightCm,
    glbPath: '/models/dinatih_underwear.glb',
    dressedGlbPath: '/models/dinatih_everyday.glb',
    scale: 100,
    defaultScale: 100 * SIMS4_AURIG_DEFAULT_ROOT_Y / 0.9799902483156456,
    details: '81 kg · caleçon rouge uni',
    dressedDetails: '81 kg · chemise ouverte, bermuda et baskets rouges',
    breastPhysics: false,
  },
} as const;

type SimsPresetId = keyof typeof SIMS_PRESETS;
const SIMS_PRESET_ORDER: readonly SimsPresetId[] = ['rosanna', 'marissa', 'cha', 'sabira', 'inyeong', 'delphina', 'sara', 'helena', 'angelina', 'sandra', 'safa', 'rajaa', 'lgbta', 'romana', 'mariea', 'jennya', 'coralia', 'julia', 'lucia', 'dinatih'];

function isSimsPresetId(id: string): id is SimsPresetId {
  return Object.prototype.hasOwnProperty.call(SIMS_PRESETS, id);
}

const ANGLE_PRESETS: readonly [string, number][] = [
  ['Face', 0],
  ['Trois-quarts', Math.PI / 4],
  ['Profil', Math.PI / 2],
  ['Dos', Math.PI],
];

class ViewportErrorBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  render() {
    if (this.state.error) {
      return (
        <Html center>
          <div className="alert alert-danger small mb-0">{this.state.error}</div>
        </Html>
      );
    }
    return this.props.children;
  }
}

function SharedModelClock({
  playback,
  playing,
  speed,
  timeRef,
}: {
  playback: PreviewPlayback;
  playing: boolean;
  speed: number;
  timeRef: React.MutableRefObject<number>;
}) {
  useEffect(() => {
    return runVisibleFrames(elapsed => {
      const delta = Math.min(elapsed, 0.1);
      if (playing && playback.ready && playback.duration > 0) {
        timeRef.current = (timeRef.current + delta * speed) % playback.duration;
      }
      playback.time = timeRef.current;
      playback.playing = playing;
    });
  }, [playback, playing, speed, timeRef]);
  return null;
}

function HeightRuler({ targetHeightCm, simsHeightCm }: { targetHeightCm: number; simsHeightCm: number }) {
  const marks = useMemo(
    () => [
      { y: 100, label: '100 cm', color: '#94a3b8' },
      { y: targetHeightCm, label: `${targetHeightCm.toFixed(1)} cm`, color: '#f59e0b' },
      { y: simsHeightCm, label: `${simsHeightCm.toFixed(1)} cm`, color: '#22d3ee' },
    ],
    [targetHeightCm, simsHeightCm]
  );

  return (
    <group position={[0, 0, -48]}>
      <Line points={[[0, 0, 0], [0, 210, 0]]} color="#64748b" lineWidth={1.5} />
      {marks.map((m) => (
        <group key={`${m.label}-${m.color}`}>
          <Line points={[[-70, m.y, 0], [70, m.y, 0]]} color={m.color} lineWidth={1} dashed dashSize={4} gapSize={4} />
          <Html position={[-76, m.y, 0]} center>
            <span className="badge bg-dark bg-opacity-75 text-light border border-secondary font-monospace small text-nowrap">
              {m.label}
            </span>
          </Html>
        </group>
      ))}
    </group>
  );
}

function ComparisonCard({
  id,
  title,
  badge,
  badgeClass = 'text-bg-light border text-secondary',
  footer,
  cameraBus,
  projection,
  fpv = false,
  followMultiActor = false,
  showSkeleton,
  selectedBone,
  onSelectBone,
  showRuler,
  hideGrid = false,
  rulerTargetHeightCm,
  rulerSimsHeightCm,
  children,
}: {
  id?: string;
  title: string;
  badge: string;
  badgeClass?: string;
  footer: string;
  cameraBus: CameraSyncBus;
  projection: CameraProjection;
  fpv?: boolean;
  followMultiActor?: boolean;
  showSkeleton: boolean;
  selectedBone: string | null;
  onSelectBone: (bone: string | null) => void;
  showRuler: boolean;
  hideGrid?: boolean;
  rulerTargetHeightCm: number;
  rulerSimsHeightCm: number;
  children: ReactNode;
}) {
  return (
    <section id={id} className="card overflow-hidden" aria-label={title}>
      <div className="card-header d-flex justify-content-between align-items-center gap-2 py-2">
        <strong className="small text-truncate">{title}</strong>
        <span className={`badge ${badgeClass} text-nowrap`}>{badge}</span>
      </div>
      <div className="sims4-card-viewport">
        <ComparisonCanvas shadows dpr={[1, 1.5]}>
          <color attach="background" args={['#1b2230']} />
          <ambientLight intensity={1.45} />
          <directionalLight position={[260, 420, 320]} intensity={2.3} castShadow />
          <directionalLight position={[-260, 180, -240]} intensity={1.25} />
          <SyncedCardCamera bus={cameraBus} projection={projection} fpv={fpv} followMultiActor={followMultiActor} />
          {!hideGrid && (
            <Grid
              args={[260, 260]}
              cellSize={20}
              cellThickness={1}
              cellColor="#334155"
              sectionSize={100}
              sectionThickness={1}
              sectionColor="#64748b"
              fadeDistance={followMultiActor ? 2 * SIMS4_DEFAULT_DISTANCE : 260}
              fadeFrom={followMultiActor ? 1 : 0}
              fadeStrength={2}
              infiniteGrid={followMultiActor}
            />
          )}
          {showRuler && (
            <HeightRuler targetHeightCm={rulerTargetHeightCm} simsHeightCm={rulerSimsHeightCm} />
          )}
          <GlobalSkeletonHelpers
            show={showSkeleton}
            selectedBoneName={selectedBone}
            onSelectBoneName={onSelectBone}
          />
          <ViewportErrorBoundary>{children}</ViewportErrorBoundary>
        </ComparisonCanvas>
      </div>
      <div className="card-footer py-1 px-2 small text-secondary text-truncate">{footer}</div>
    </section>
  );
}

function Sims4Timeline({
  playback,
  onSeek,
  disabled = false,
}: {
  playback: PreviewPlayback;
  onSeek: (t: number) => void;
  disabled?: boolean;
}) {
  const range = useRef<HTMLInputElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    return runVisibleFrames(() => {
      const { time, duration } = playback;
      if (range.current) {
        range.current.disabled = disabled || duration <= 0;
        const max = String(duration);
        if (range.current.max !== max) range.current.max = max;
        const value = String(Math.min(time, duration));
        if (range.current.value !== value) range.current.value = value;
      }
      const text = `${time.toFixed(2)} / ${duration.toFixed(2)} s`;
      if (label.current && label.current.textContent !== text) label.current.textContent = text;
    });
  }, [playback, disabled]);

  return (
    <div className="d-flex align-items-center gap-2 flex-grow-1">
      <input
        ref={range}
        aria-label="Position temporelle Sims 4"
        disabled={disabled || playback.duration <= 0}
        type="range"
        className="form-range mb-0"
        min={0}
        max={playback.duration}
        step="any"
        defaultValue={0}
        onChange={event => onSeek(Number(event.target.value))}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          const { time, duration } = playback;
          const direction = event.key === 'ArrowRight' ? 1 : -1;
          const frame = Math.round(time * SIMS4_TIMELINE_FPS) + direction;
          onSeek(Math.max(0, Math.min(duration, frame / SIMS4_TIMELINE_FPS)));
        }}
      />
      <span ref={label} className="small font-monospace text-nowrap">0.00 / 0.00 s</span>
    </div>
  );
}

function ComparisonActors({
  cuddleActive, cuddle, wireframe, showBed, studioFurniture, fullLivingRoom = false, cutLivingRoomWalls = false, contacts, bedSupport, sceneId, children,
}: {
  cuddleActive: boolean;
  cuddle: CuddleCardProps | null;
  wireframe: boolean;
  showBed: boolean;
  studioFurniture: boolean;
  fullLivingRoom?: boolean;
  cutLivingRoomWalls?: boolean;
  contacts?: Sims4SceneContact[];
  bedSupport?: Sims4BedSupport;
  sceneId?: string;
  children: (register?: RegisterRigs) => ReactNode;
}) {
  if (!cuddleActive) {
    return contacts?.length || bedSupport
      ? <Sims4SceneContacts key={sceneId} contacts={contacts} bed={bedSupport}>{children()}</Sims4SceneContacts>
      : children();
  }
  if (!cuddle) return null;
  return (
    <Sims4CuddleCard {...cuddle} wireframe={wireframe} showBed={showBed} studioFurniture={studioFurniture} fullLivingRoom={fullLivingRoom} cutLivingRoomWalls={cutLivingRoomWalls}>
      {children}
    </Sims4CuddleCard>
  );
}

interface ComparisonPartner {
  id: string | number;
  asset: string;
  position: [number, number, number];
  yaw: number;
  quaternion?: [number, number, number, number];
  postPoseAdjust?: (rigRoot: Group) => void;
}

const PARTNER_IDS: string[] = [
  ...Object.keys(SIMS_PRESETS),
  ...SIMS4_REAL_VARIANTS.filter(v => v.id !== 'curvy').map(v => v.id),
  ...SIMS4_REAL_VARIANTS.filter(v => v.id === 'curvy').map(v => v.id),
];

export function Sims4Comparison({ multiActorPage = false, autoPlay = true }: { multiActorPage?: boolean; autoPlay?: boolean }) {
  const [meta, setMeta] = useState<Sims4ReferenceMeta | null>(null);
  const [objectsIndex, setObjectsIndex] = useState<Sims4ObjectsIndexJson | null>(null);
  const [nativeSources, setNativeSources] = useState<SourceIndex | null>(null);
  const [asmObjectsIndex, setAsmObjectsIndex] = useState<AsmObjectsIndex | null>(null);
  const [tuningObjectsIndex, setTuningObjectsIndex] = useState<TuningObjectsIndex | null>(null);
  const [clothingIndex, setClothingIndex] = useState<Sims4ClothingIndexJson | null>(null);
  const [clothingError, setClothingError] = useState<string>();
  const [customOutfit, setCustomOutfit] = useState<Sims4OutfitSelection | null>(null);
  const [customPartnerOutfit, setCustomPartnerOutfit] = useState<Sims4OutfitSelection | null>(null);
  const [nudeMode, setNudeMode] = useState<boolean>(false);
  const initialUrlClip = useMemo(() => parseClipParam(window.location.search), []);
  const initialUrlFilters = useMemo(() => parseCatalogFilterParams(window.location.search), []);
  const [partnerChoice, setPartnerChoice] = useState<string>(() => {
    const fromUrl = initialUrlFilters.partner;
    return fromUrl && PARTNER_IDS.includes(fromUrl) ? fromUrl : DEFAULT_PARTNER_CHOICE;
  });
  const [loadedInfo, setLoadedInfo] = useState<Sims4LoadedInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [clipLoading, setClipLoading] = useState<boolean>(false);
  const [objectStatus, setObjectStatus] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  });
  const [secondaryObjectErrors, setSecondaryObjectErrors] = useState<Record<string, string>>({});
  const [propObjectErrors, setPropObjectErrors] = useState<Record<string, string>>({});
  const [clipPlacementState, setClipPlacementState] = useState<{
    leadClip: string;
    partnerClip: string | null;
    lead: Sims4ClipPlacement;
    partners: Sims4ClipPlacement[];
  } | null>(null);
  const [clipPlacementError, setClipPlacementError] = useState<{
    leadClip: string;
    partnerClip: string | null;
    message: string;
  } | null>(null);
  const [objectMetas, setObjectMetas] = useState<Record<string, Sims4ObjectMeta>>({});
  const [animatedObjectAnchors, setAnimatedObjectAnchors] = useState<{
    animUrl: string;
    anchors: Record<string, Sims4RigAnchor>;
  } | null>(null);

  const [catalogSource, setCatalogSource] = useState<string>(initialUrlFilters.source);
  const [catalogCategory, setCatalogCategory] = useState<string>(initialUrlFilters.category);
  const [catalogTags, setCatalogTags] = useState<Sims4TagId[]>(initialUrlFilters.tags);
  const [catalogSearch, setCatalogSearch] = useState<string>(initialUrlFilters.search);
  const [pendingUrlClip, setPendingUrlClip] = useState<string | null>(initialUrlClip);
  const [missingUrlClip, setMissingUrlClip] = useState<string | null>(null);
  const didExplicitClipSelectRef = useRef<boolean>(Boolean(initialUrlClip));

  const { favorites, toggleFavorite } = useSims4Favorites();
  const { toDelete, toggleToDelete } = useSims4ToDelete();
  const { anomalies, toggleAnomaly } = useSims4Anomalies();
  const [simsAnim, setSimsAnim] = useState(multiActorPage && !initialUrlClip ? DEFAULT_BED_MULTI_ACTOR : DEFAULT_SOLO_CLIP);
  const [catalogClip, setCatalogClip] = useState<Sims4CatalogClip | null>(null);
  const [filteredCatalogClips, setFilteredCatalogClips] = useState<Sims4CatalogClip[]>([]);

  const [playing, setPlaying] = useState(autoPlay);
  const [speed, setSpeed] = useState<number>(1);
  const cuddle = useCuddleInteraction(simsAnim, playing, speed, setPlaying);
  const cuddlePlayer = cuddle.interaction?.player;
  const cuddleVariant = cuddlePlayer?.variant;
  const [activeAngle, setActiveAngle] = useState(SIMS4_DEFAULT_YAW);
  const [projection, setProjection] = useState<CameraProjection>('persp');
  const [wireframe, setWireframe] = useState<boolean>(false);
  const [showSkeleton, setShowSkeleton] = useState<boolean>(
    () => new URLSearchParams(window.location.search).get('skeleton') === '1'
  );
  const [animationHeatmap, setAnimationHeatmap] = useState<AnimationHeatmapDisplay>({ ground: false, volume: false });
  const [selectedBone, setSelectedBone] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<{ clip: string; success: boolean } | null>(null);
  const [linkCopyStatus, setLinkCopyStatus] = useState<{ clip: string; success: boolean } | null>(null);
  const catalogState = useSims4Catalog(true);
  const imported = useWickedWhimsLoops(true);
  const localAurigLoops = useMemo(() => listLocalAurigLoops(), []);
  const combinedImportedLoops = useMemo(() => [...localAurigLoops, ...imported.loops], [localAurigLoops, imported.loops]);
  const allMultiActorLoops = useMemo(() => multiActorPage ? [...combinedImportedLoops, ...listSims4MultiActorLoops(catalogState.clips, catalogState.multiActorPairs)] : [], [multiActorPage, catalogState.clips, catalogState.multiActorPairs, combinedImportedLoops]);
  const groupedEaClipCount = useMemo(
    () => groupSims4CatalogClips(catalogState.clips, catalogState.clipNames, catalogState.multiActorPairs).clips.length,
    [catalogState.clips, catalogState.clipNames, catalogState.multiActorPairs]
  );
  const [multiActorSource, setMultiActorSource] = useState('all');
  const multiActorSources = useMemo(() => {
    const counts = new Map<string, number>();
    for (const loop of allMultiActorLoops) {
      counts.set(loop.x.source, (counts.get(loop.x.source) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [allMultiActorLoops]);
  const sourceMultiActorLoops = useMemo(() => allMultiActorLoops.filter(loop => multiActorSource === 'all' || loop.x.source === multiActorSource), [allMultiActorLoops, multiActorSource]);
  const [multiActorCategory, setMultiActorCategory] = useState('all');
  const multiActorCategories = useMemo(() => [...new Set(sourceMultiActorLoops.map(loop => loop.x.category))].sort(), [sourceMultiActorLoops]);
  const multiActorLoops = useMemo(
    () => sourceMultiActorLoops.filter(loop => multiActorCategory === 'all' || loop.x.category === multiActorCategory),
    [sourceMultiActorLoops, multiActorCategory]
  );
  const importedClips = useMemo(() => combinedImportedLoops.map(loop => loop.x), [combinedImportedLoops]);
  const activeClipKey = catalogClip ? sims4CatalogClipKey(catalogClip) : simsAnim;
  const selectedLoop = (multiActorPage ? allMultiActorLoops : combinedImportedLoops).find(loop => sims4CatalogClipKey(loop.x) === activeClipKey);
  const importedScene = selectedLoop?.scene;
  const activePairKeys = useMemo(() => {
    if (importedScene || cuddleVariant) return [activeClipKey];
    const partner = resolveSims4PartnerClip(simsAnim, (name) => catalogState.clipNames.has(name), catalogState.multiActorPairs);
    if (!partner || partner === simsAnim) return [activeClipKey];
    const leadKey = /_(y|b|1)$/i.test(simsAnim) && /_(x|a|0)$/i.test(partner) ? partner : activeClipKey;
    const otherKey = leadKey === activeClipKey ? partner : activeClipKey;
    return [leadKey, otherKey];
  }, [importedScene, cuddleVariant, activeClipKey, simsAnim, catalogState.clipNames, catalogState.multiActorPairs]);
  const isCurrentFavorite = activePairKeys.some((k) => favorites.has(k));
  const isCurrentToDelete = activePairKeys.some((k) => toDelete.has(k));
  const isCurrentAnomaly = activePairKeys.some((k) => anomalies.has(k));
  const toggleCurrentFavorite = useCallback(() => {
    const activeKeys = activePairKeys.filter((k) => favorites.has(k));
    if (activeKeys.length > 0) {
      for (const k of activeKeys) toggleFavorite(k);
    } else {
      toggleFavorite(activePairKeys[0]);
    }
  }, [activePairKeys, favorites, toggleFavorite]);
  const toggleCurrentToDelete = useCallback(() => {
    const activeKeys = activePairKeys.filter((k) => toDelete.has(k));
    if (activeKeys.length > 0) {
      for (const k of activeKeys) toggleToDelete(k);
    } else {
      toggleToDelete(activePairKeys[0]);
    }
  }, [activePairKeys, toDelete, toggleToDelete]);
  const toggleCurrentAnomaly = useCallback(() => {
    const activeKeys = activePairKeys.filter((k) => anomalies.has(k));
    if (activeKeys.length > 0) {
      for (const k of activeKeys) toggleAnomaly(k);
    } else {
      toggleAnomaly(activePairKeys[0]);
    }
  }, [activePairKeys, anomalies, toggleAnomaly]);
  const [showRuler, setShowRuler] = useState(false);
  const [uniformDefaultHeight, setUniformDefaultHeight] = useState(true);
  const [fpv, setFpv] = useState(false);
  const [showExtraCards, setShowExtraCards] = useState(false);
  const [showObjects, setShowObjects] = useState(true);
  const [useStudioFurniture, setUseStudioFurniture] = useState(initialUrlFilters.objectsMode === 'studio');
  const [dronaTarget, setDronaTarget] = useState(() => getDronaTarget(new URLSearchParams(window.location.search).get('drona')));
  const [dronaHand, setDronaHand] = useState<DronaHand>(() => getDronaTarget(new URLSearchParams(window.location.search).get('drona')).hand);
  const isStudioDrona = useStudioFurniture && isDronaKallaxClip(simsAnim);
  const showDronaPreview = showObjects && isStudioDrona;
  const hadDronaCamera = useRef(false);
  const actorClip = showDronaPreview ? resolveDronaActorClip(dronaTarget, simsAnim, dronaHand) : simsAnim;
  const [loungeSofaFurniture, setLoungeSofaFurniture] = useState<'singleBed' | 'sofa'>('singleBed');
  const [showFullLivingRoom, setShowFullLivingRoom] = useState(false);
  const [cutLivingRoomWalls, setCutLivingRoomWalls] = useState(false);
  const [showFightCloud, setShowFightCloud] = useState(true);
  const [physicsSettings, setPhysicsSettings] = useState(DEFAULT_SIMS4_PHYSICS);
  const [showMultiActorPartner, setShowMultiActorPartner] = useState(true);
  const [roleOrder, setRoleOrder] = useState<number[]>([]);
  const localAurigMultiActor = Boolean(selectedLoop?.y && localAurigLoops.includes(selectedLoop) && (multiActorPage || showMultiActorPartner));
  const followMultiActor = false;

  const cameraBus = useMemo(() => {
    const bus = createCameraSyncBus();
    if (multiActorPage) bus.pose = BED_CAMERA_POSE;
    return bus;
  }, [multiActorPage]);
  const [seekState, setSeekState] = useState<{ time: number | null; version: number }>({ time: null, version: 0 });
  const projectTimeRef = useRef<number>(0);
  const projectPlayback = useMemo<PreviewPlayback>(
    () => ({ time: 0, duration: importedScene?.duration ?? 0, sceneDuration: importedScene?.duration,
      externalDuration: true, ready: Boolean(importedScene), playing: true }),
    [actorClip, importedScene]
  );

  // Load companion metadata & Sims 4 objects lookup JSON
  useEffect(() => {
    let alive = true;
    fetch(SIMS4_META_PATH)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Sims4ReferenceMeta | null) => {
        if (!alive || !data) return;
        setMeta(data);
      })
      .catch(() => {});

    fetch(SIMS4_OBJECTS_INDEX_PATH)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Sims4ObjectsIndexJson | null) => {
        if (alive && data) setObjectsIndex(data);
      })
      .catch(() => {});

    void loadSims4SourceIndex().then(data => { if (alive) setNativeSources(data); }).catch(() => {});
    void loadSims4AsmObjectsIndex().then(data => { if (alive) setAsmObjectsIndex(data); }).catch(() => {});
    void loadSims4TuningObjectsIndex().then(data => { if (alive) setTuningObjectsIndex(data); }).catch(() => {});

    loadSims4ClothingIndex()
      .then(data => {
        if (!alive) return;
        setClothingIndex(data);
      })
      .catch(error => {
        if (alive) setClothingError(String(error));
      });

    return () => {
      alive = false;
    };
  }, []);

  const allClips = useMemo<Sims4ClipMeta[]>(() => {
    if (meta && meta.clips.length > 0) return meta.clips;
    if (!loadedInfo) return [];
    return loadedInfo.clipNames.map((name) => ({
      id: name,
      name,
      label: name,
      category: 'custom' as Sims4Category,
      sourceClip: name,
      ticks: Math.round((loadedInfo.clipDurations[name] ?? 0) * 30),
      fps: 30,
      duration: Math.round((loadedInfo.clipDurations[name] ?? 0) * 1000) / 1000,
      animatedBones: loadedInfo.boneCount,
    }));
  }, [meta, loadedInfo]);

  const activeClipMeta = useMemo(
    () => allClips.find((c) => c.name === simsAnim) ?? null,
    [allClips, simsAnim]
  );

  const partnerSimsAnim = useMemo(() => {
    if (selectedLoop) return multiActorPage || showMultiActorPartner ? selectedLoop.y?.name ?? null : null;
    if (cuddleVariant) return cuddleVariant.controllers.y.clip;
    if (!showMultiActorPartner) return null;
    return resolveSims4PartnerClip(simsAnim, (name) => catalogState.clipNames.has(name), catalogState.multiActorPairs);
  }, [selectedLoop, cuddleVariant, multiActorPage, showMultiActorPartner, simsAnim, catalogState.clipNames, catalogState.multiActorPairs]);

  const placementPartnerClip = importedScene ? null : partnerSimsAnim;
  const currentClipPlacement = clipPlacementState?.leadClip === simsAnim && clipPlacementState.partnerClip === placementPartnerClip
    ? clipPlacementState : null;
  const activePropAttachment = currentClipPlacement?.lead.propAttachment ?? null;
  const bowlPlacement = currentClipPlacement?.lead.bowl ?? undefined;
  const giftPropAttachment = resolveSims4PropBone('gift', activePropAttachment, 0)
    ? activePropAttachment
    : currentClipPlacement?.partners[0]?.propAttachment;
  const selfIkPropsForSlot = (slotIndex: number) => {
    const roleIdx = activeRoleOrder[slotIndex] ?? slotIndex;
    const placement = roleIdx === 0 ? currentClipPlacement?.lead : currentClipPlacement?.partners[roleIdx - 1];
    if (!placement?.actorIks?.length) return {};
    return {
      selfIks: placement.actorIks,
      selfRole: placement.clip.endsWith('_y') ? 'y' : 'x',
    };
  };

  const nativeObjectMatch = useMemo(
    () => (importedScene ? null : resolveSims4NativeObject(simsAnim, nativeSources, asmObjectsIndex, tuningObjectsIndex)),
    [importedScene, simsAnim, nativeSources, asmObjectsIndex, tuningObjectsIndex],
  );

  // Keep the scene fixture as the placement reference when a handheld prop is listed first.
  const activeObjectCategories = useMemo(
    () => {
      const clip = importedScene
        ? { prefix: catalogClip?.prefix ?? 'a2a', category: catalogClip?.category ?? '', locations: importedScene.locations }
        : catalogClip;
      const hasFallback = (category: string) => hasStudioFurniture(category, simsAnim);
      const categories = resolveSims4ObjectCategories(
        simsAnim,
        clip,
        objectsIndex,
        catalogState.clipObjects,
        hasFallback,
      );
      if (nativeObjectMatch && !useStudioFurniture) {
        const nativeKey = nativeObjectMatch.objects[0].key;
        const attached = categories.filter(cat => isSims4AttachedObject(cat, activePropAttachment));
        return [nativeKey, ...attached];
      }
      if (!isSims4AttachedObject(categories[0] ?? null, activePropAttachment)) return categories;
      const worldCategories = categories.filter(cat => isSims4WorldObject(cat, activePropAttachment));
      const reference = currentClipPlacement?.lead.referenceName?.toLowerCase();
      const named = categories.some(isSims4SprayBottle) && resolveSims4ObjectCategory(simsAnim, clip, objectsIndex, hasFallback);
      const main = worldCategories.find(cat => cat === reference)
        ?? worldCategories[0]
        ?? (named && named === reference ? named : null);
      return main ? [main, ...categories.filter(cat => cat !== main)] : categories;
    },
    [objectsIndex, catalogClip, simsAnim, importedScene, catalogState.clipObjects, activePropAttachment, currentClipPlacement, nativeObjectMatch, useStudioFurniture]
  );
  const activeObjectCategory = activeObjectCategories[0] ?? null;
  const unresolvedGrips = activeObjectCategories.filter(category => {
    if (category === 'laundrybag') return !activePropAttachment;
    return (isSims4SprayBottle(category) || category === 'sponge' || category === 'gift')
      && !resolveSims4PropBone(category, category === 'gift' ? giftPropAttachment : activePropAttachment, 0);
  });
  const secondaryObjectCategories = useMemo(
    () => activeObjectCategories.slice(1),
    [activeObjectCategories]
  );
  const missingObjectCategories = useMemo(
    () => resolveMissingSims4ObjectCategories(
      simsAnim,
      objectsIndex,
      catalogState.clipObjects,
      cat => hasStudioFurniture(cat, simsAnim)
    ),
    [simsAnim, objectsIndex, catalogState.clipObjects]
  );
  useEffect(() => {
    setSecondaryObjectErrors({});
    setPropObjectErrors({});
  }, [simsAnim, importedScene?.id, useStudioFurniture, showObjects]);

  const restHeightCm = meta?.restHeightCm ?? loadedInfo?.measuredHeightCm ?? 184.3;
  const presetScaleFor = useCallback(
    (p: { scale: number; height: number; breastPhysics: boolean; defaultScale?: number }) =>
      uniformDefaultHeight ? (p.defaultScale ?? (p.breastPhysics ? 100 : (100 * restHeightCm / p.height))) : p.scale,
    [uniformDefaultHeight, restHeightCm]
  );
  const selectedRole = simsAnim.endsWith('_y') ? 'y' : 'x';
  const currentClipName = importedScene?.actors[0].clip ?? cuddleVariant?.controllers[selectedRole].clip ?? activeClipMeta?.sourceClip ?? simsAnim;
  const inventoryAnimId = importedScene?.id.startsWith('multiActor-')
    ? importedScene.id.slice(4)
    : (catalogClip?.name ?? currentClipName);
  const inventoryAnimMode = importedScene && importedScene.actors.length > 1 ? 'multi-actor' : 'solo';
  const inventoryAnimUrl = inventoryAnimId
    ? inventoryUrl(
        { open: true, category: 'animations', target: { type: 'animation', mode: inventoryAnimMode, id: inventoryAnimId } },
        `${window.location.origin}/`,
      )
    : null;
  const [audioManifestLoaded, setAudioManifestLoaded] = useState(false);
  const [audioClipSet, setAudioClipSet] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let active = true;
    void loadSims4AudioManifest().then(manifest => {
      if (!active) return;
      setAudioClipSet(getPlayableAudioClipSet(manifest));
      setAudioManifestLoaded(true);
    });
    return () => { active = false; };
  }, []);
  const activeAudioClipNames = useMemo(() => {
    const names = importedScene
      ? importedScene.actors.map(actor => actor.asset)
      : cuddleVariant
        ? [cuddleVariant.controllers.x.clip, cuddleVariant.controllers.y.clip]
        : [simsAnim, ...(partnerSimsAnim ? [partnerSimsAnim] : [])];
    return [...new Set(names.filter(Boolean))];
  }, [importedScene, cuddleVariant, simsAnim, partnerSimsAnim]);
  const audioExpected = AUDIO_NAME_RE.test(currentClipName) || activeAudioClipNames.some(name => AUDIO_NAME_RE.test(name));
  const audioPresent = activeAudioClipNames.some(name => audioClipSet.has(name));
  const audioMissing = audioManifestLoaded && audioExpected && !audioPresent;
  const copyCurrentClip = async () => {
    try {
      await navigator.clipboard.writeText(currentClipName);
      setCopyStatus({ clip: currentClipName, success: true });
    } catch {
      setCopyStatus({ clip: currentClipName, success: false });
    }
  };
  const copyCurrentLink = async () => {
    const shareUrl = new URL(
      buildClipUrl(window.location.href, activeClipKey, {
        source: catalogSource,
        category: catalogCategory,
        tags: catalogTags,
        search: catalogSearch,
        partner: partnerChoice,
      }),
      window.location.origin
    ).toString();
    try {
      await navigator.clipboard.writeText(shareUrl);
      setLinkCopyStatus({ clip: activeClipKey, success: true });
    } catch {
      setLinkCopyStatus({ clip: activeClipKey, success: false });
    }
  };

  const hasWorldObject = Boolean(activeObjectCategory && isSims4WorldObject(activeObjectCategory));
  const usesClipPlacement = Boolean(
    !cuddle.active && (importedScene ? hasWorldObject : (activeObjectCategory || partnerSimsAnim))
  );
  const usesWorldPlacement = Boolean(
    usesClipPlacement && (hasWorldObject || (!importedScene && partnerSimsAnim))
  );

  useEffect(() => {
    if (!usesClipPlacement) {
      setClipPlacementState(null);
      setClipPlacementError(null);
      return;
    }
    const controller = new AbortController();
    setClipPlacementError(null);
    const clipsToLoad = placementPartnerClip ? [simsAnim, placementPartnerClip] : [simsAnim];
    Promise.all(
      clipsToLoad.map(name => loadSims4ClipPlacement(name, controller.signal))
    )
      .then(([lead, ...partners]) => {
        if (!controller.signal.aborted) {
          setClipPlacementState({ leadClip: simsAnim, partnerClip: placementPartnerClip, lead, partners });
          setClipPlacementError(null);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setClipPlacementState(null);
          setClipPlacementError({
            leadClip: simsAnim,
            partnerClip: placementPartnerClip,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      });
    return () => controller.abort();
  }, [usesClipPlacement, simsAnim, placementPartnerClip]);

  const toImportedSceneObjectPlacement = useCallback((
    solved: ReturnType<typeof computeSims4ObjectPlacement>,
    scene: NonNullable<typeof importedScene>,
  ) => {
    const actor0 = scene.actors[0];
    if (solved.missingObjectReference) {
      return {
        ...solved,
        objectPosition: [0, 0, 0] as [number, number, number],
        objectQuaternion: [0, 0, 0, 1] as [number, number, number, number],
        leadPosition: [...actor0.position] as [number, number, number],
        leadYaw: actor0.yaw,
      };
    }
    const actorYawQuat = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), actor0.yaw);
    const relPos = new Vector3(
      solved.objectPosition[0] - solved.leadPosition[0],
      0,
      solved.objectPosition[2] - solved.leadPosition[2],
    ).applyQuaternion(actorYawQuat);
    const objQuat = actorYawQuat.clone().multiply(new Quaternion(...solved.objectQuaternion)).normalize();
    return {
      ...solved,
      objectPosition: [
        actor0.position[0] + relPos.x,
        actor0.position[1] + solved.objectPosition[1],
        actor0.position[2] + relPos.z,
      ] as [number, number, number],
      objectQuaternion: [objQuat.x, objQuat.y, objQuat.z, objQuat.w] as [number, number, number, number],
      leadPosition: [...actor0.position] as [number, number, number],
      leadYaw: actor0.yaw,
    };
  }, []);

  const activeSledAnimUrl =
    showObjects && !cuddle.active && activeObjectCategory === 'sled' && usesClipPlacement && clipPlacementState?.leadClip === simsAnim && clipPlacementState.lead.objectClip
      ? getSims4ObjectAnimUrl('sled', clipPlacementState.lead.objectClip)
      : null;

  const solvedPlacement = useMemo(() => {
    if (!usesWorldPlacement || !clipPlacementState) return null;
    if (clipPlacementState.leadClip !== simsAnim || clipPlacementState.partnerClip !== placementPartnerClip) return null;
    const objMeta = activeObjectCategory ? (objectMetas[activeObjectCategory] ?? null) : null;
    const sledAnchors = activeSledAnimUrl && animatedObjectAnchors?.animUrl === activeSledAnimUrl
      ? animatedObjectAnchors.anchors
      : null;
    const solved = computeSims4ObjectPlacement(
      clipPlacementState.lead,
      objMeta,
      activeObjectCategory,
      importedScene ? [] : clipPlacementState.partners,
      sledAnchors,
    );
    return importedScene ? toImportedSceneObjectPlacement(solved, importedScene) : solved;
  }, [usesWorldPlacement, clipPlacementState, simsAnim, placementPartnerClip, objectMetas, activeObjectCategory, activeSledAnimUrl, animatedObjectAnchors, importedScene, toImportedSceneObjectPlacement]);
  const preserveHorizontalRootMotion = localAurigMultiActor || activeObjectCategory === 'murphybed' || isStudioDrona;

  const secondaryObjectPlacements = useMemo(() => {
    if (!clipPlacementState || !solvedPlacement || secondaryObjectCategories.length === 0) return [];
    if (clipPlacementState.leadClip !== simsAnim || clipPlacementState.partnerClip !== placementPartnerClip) return [];
    return secondaryObjectCategories.filter(cat => isSims4WorldObject(cat, clipPlacementState.lead.propAttachment ?? null)).map((category) => {
      const solved = computeSims4ObjectPlacement(
        clipPlacementState.lead,
        objectMetas[category] ?? null,
        category,
        importedScene ? [] : clipPlacementState.partners
      );
      if (importedScene) {
        const placed = toImportedSceneObjectPlacement(solved, importedScene);
        return {
          category,
          objectPosition: placed.objectPosition,
          objectQuaternion: placed.objectQuaternion,
        };
      }
      return {
        category,
        objectPosition: [
          solved.objectPosition[0] + (solvedPlacement.leadPosition[0] - solved.leadPosition[0]),
          solved.objectPosition[1] + (solvedPlacement.leadPosition[1] - solved.leadPosition[1]),
          solved.objectPosition[2] + (solvedPlacement.leadPosition[2] - solved.leadPosition[2]),
        ] as [number, number, number],
        objectQuaternion: solved.objectQuaternion,
      };
    });
  }, [clipPlacementState, solvedPlacement, secondaryObjectCategories, simsAnim, placementPartnerClip, objectMetas, importedScene, toImportedSceneObjectPlacement]);
  const placementIssue = useMemo(() => {
    if (!partnerSimsAnim || importedScene || cuddle.active) return null;
    if (clipPlacementError && clipPlacementError.leadClip === simsAnim && clipPlacementError.partnerClip === partnerSimsAnim) {
      return `Données de placement indisponibles (${clipPlacementError.message}).`;
    }
    if (!clipPlacementState || clipPlacementState.leadClip !== simsAnim || clipPlacementState.partnerClip !== partnerSimsAnim) {
      return null;
    }
    if (activeObjectCategory && !solvedPlacement?.sectionalBedRig
      && isSims4WorldObject(activeObjectCategory, clipPlacementState.lead.propAttachment ?? null) && !objectMetas[activeObjectCategory]) {
      if (showObjects && !objectStatus.error) return null;
      return `Les repères de « ${activeObjectCategory} » sont indisponibles.`;
    }

    const leadClip = clipPlacementState.lead;
    const partnerClip = clipPlacementState.partners[0];
    if (solvedPlacement?.unresolvedSeat) {
      return `Les données du clip ne précisent pas quelle assise de « ${activeObjectCategory} » revient à chaque acteur.`;
    }
    switch (solvedPlacement?.actorReferenceIssue) {
      case 'cycle':
        return 'Les deux clips se référencent mutuellement sans repère de départ.';
      case 'tilt':
        return 'Le repère entre acteurs contient une inclinaison que le comparateur ne peut pas appliquer.';
      case 'frameChange':
        return 'Le repère entre acteurs change pendant le clip. Seul le placement initial est appliqué.';
    }
    if (partnerClip && solvedPlacement && hasSims4ActorsSeparation(leadClip, clipPlacementState.partners, solvedPlacement)) return null;

    const leadRef = leadClip.referenceName ?? `ns:${leadClip.referenceNamespace}`;
    const partnerRef = partnerClip ? (partnerClip.referenceName ?? `ns:${partnerClip.referenceNamespace}`) : null;
    const rawCat = (catalogClip?.category || simsAnim.split('_')[1] || '').toLowerCase();

    if (!activeObjectCategory) {
      if (partnerRef && leadRef !== partnerRef) {
        return `Repères distincts (${leadRef} / ${partnerRef}) et aucun objet 3D indexé pour la catégorie « ${rawCat || '?'} ».`;
      }
      return 'Les données des clips ne fournissent aucun repère commun permettant de séparer les deux acteurs.';
    }
    return `Les acteurs se superposent avec les repères de « ${activeObjectCategory} ».`;
  }, [
    partnerSimsAnim,
    importedScene,
    cuddle.active,
    clipPlacementError,
    clipPlacementState,
    simsAnim,
    activeObjectCategory,
    objectMetas,
    solvedPlacement,
    showObjects,
    objectStatus.error,
    catalogClip,
  ]);
  const objectPlacementIssue = useMemo(() => {
    if (partnerSimsAnim || importedScene || cuddle.active) return null;
    if (!activeObjectCategory || !isSims4WorldObject(activeObjectCategory, clipPlacementState?.leadClip === simsAnim ? (clipPlacementState.lead.propAttachment ?? null) : null)) return null;
    if (clipPlacementError && clipPlacementError.leadClip === simsAnim && clipPlacementError.partnerClip === partnerSimsAnim) {
      return `Données de placement indisponibles pour « ${activeObjectCategory} » (${clipPlacementError.message}).`;
    }
    if (!clipPlacementState || clipPlacementState.leadClip !== simsAnim || clipPlacementState.partnerClip !== partnerSimsAnim) {
      return null;
    }
    if (solvedPlacement?.unresolvedRootIk && clipPlacementState.lead.rootIk) {
      const { namespace, bone } = clipPlacementState.lead.rootIk;
      return `Le repère d’ancrage « ${namespace}:${bone} » est absent de « ${activeObjectCategory} ».`;
    }
    if (solvedPlacement?.missingObjectReference) {
      return `Les données du clip ne fournissent aucun repère de positionnement pour « ${activeObjectCategory} ».`;
    }
    return null;
  }, [
    partnerSimsAnim,
    importedScene,
    cuddle.active,
    activeObjectCategory,
    clipPlacementError,
    clipPlacementState,
    simsAnim,
    solvedPlacement,
  ]);
  const estimatedPartner = placementIssue && solvedPlacement?.actorReferenceIssue !== 'frameChange'
    ? estimateSims4PartnerPlacement(
        solvedPlacement,
        activeObjectCategory ? objectMetas[activeObjectCategory] : undefined,
        currentClipPlacement?.partners[0],
        currentClipPlacement?.lead,
      )
    : null;
  const cuddlePreviewWarning = cuddle.active && cuddleVariant && cuddleVariant.bedTrack.status !== 'available'
    ? `Piste d’animation du lit indisponible (${cuddleVariant.controllers.x.clip}) · Pose de repos du lit conservée.`
    : null;
  const bedIntimateFallbackWarning = solvedPlacement?.bedIntimateFallback
    ? `Placement déduit sur les slots du lit · Aucun IK croisé entre les acteurs (${simsAnim}), alignement appliqué via Bed_Intimate_Posture (b__subroot__0 / b__subroot__1).`
    : null;
  const sectionalSofaSeatWarning = solvedPlacement?.sectionalBedRig
    ? 'Placement adapté par le comparateur. Les Sims sont ancrés aux quatre assises canapé intégrées au rig du lit UTÅKER.'
    : null;
  const isChairLoungeSofa = Boolean(importedScene?.locations.some(loc => loc.toUpperCase() === 'CHAIR_LOUNGE_SOFA'));
  const usesLoungeOrSofa = isChairLoungeSofa || activeObjectCategory === 'loungechair' || activeObjectCategory === 'sofa';
  const studioKey = (category: string | null) => {
    if (isSims4TuningObjectKey(category)) return null;
    if (category === 'locker' && isStudioDrona) return 'kallaxDrona';
    const key = getStudioFurnitureKey(category, simsAnim);
    if (key === 'singleBedChaise' || key === 'singleBedSectionalSofa'
      || category === 'rug' || category === 'yogamat' || category === 'energydrink' || category === 'schoolprojectbox' || key === 'drinkcup'
      || isSims4SprayBottle(category) || category === 'sponge' || category === 'gift'
      || (category === 'bowl' && bowlPlacement)) {
      return key;
    }
    if (!useStudioFurniture) {
      // Fall back to the Studio item automatically when Sims 4 has no indexed model for this category.
      if (category && !objectsIndex?.categories[category]) {
        return key;
      }
      return null;
    }
    if (category === 'surface') {
      const locs = (importedScene?.locations ?? catalogClip?.locations ?? []).map(loc => loc.toUpperCase());
      const actorCount = importedScene?.actors.length ?? (partnerSimsAnim ? 2 : 1);
      const isLongTable = actorCount >= 3 || locs.some(loc =>
        loc === 'TABLE_DINING_LONG' || loc === 'TABLE_DINING_2X' || loc === 'TABLE_DINING_3X' || loc === 'TABLE_PICNIC'
      );
      const isShortTable = locs.some(loc => loc === 'TABLE_DINING_SHORT' || loc === 'TABLE_COFFEE' || loc === 'DINNING_TABLE');
      if (isLongTable && !isShortTable) return 'table4X';
      if (locs.includes('DESK') && !isShortTable && !isLongTable) return 'table2Z';
      return 'table2Z';
    }
    if (usesLoungeOrSofa && (category === 'sofa' || category === 'loungechair')) {
      if (loungeSofaFurniture === 'sofa') return 'sofa';
      return category === 'loungechair' ? 'singleBedLounge' : 'singleBedSofa';
    }
    return key;
  };
  const activeStudioKey = studioKey(activeObjectCategory);
  const isBedStudioScene = showObjects && (cuddle.active ? useStudioFurniture : isBedStudioKey(activeStudioKey));
  const fullLivingRoomActive = isBedStudioScene && showFullLivingRoom;
  const activeStudioMeta = activeStudioKey && activeObjectCategory ? objectMetas[activeObjectCategory] : undefined;
  let bedSupport: Sims4BedSupport | undefined;
  if (showObjects && !cuddle.active) {
    if (solvedPlacement?.sectionalBedRig) {
      bedSupport = sectionalBedSupport(solvedPlacement.objectPosition, solvedPlacement.objectQuaternion);
    } else if (activeStudioKey === 'singleBed') {
      bedSupport = studioSingleBedSupport(activeStudioMeta, solvedPlacement?.objectPosition, solvedPlacement?.objectQuaternion,
        activeObjectCategory === 'massagetable'
          ? { customerTransition: /^a2o_massageTable_customer_get(?:In|Out)_/i.test(simsAnim) }
          : undefined);
    }
  }
  const leadPlacement = clipPlacementState?.leadClip === simsAnim ? clipPlacementState.lead : null;
  const studioEdgeActorPos = importedScene && solvedPlacement?.missingObjectReference && leadPlacement
    ? (() => {
        const actor0 = importedScene.actors[0];
        const rb = new Vector3(
          leadPlacement.rootBindStartPos[0] * 100,
          leadPlacement.rootBindStartPos[1] * 100,
          leadPlacement.rootBindStartPos[2] * 100,
        ).applyAxisAngle(new Vector3(0, 1, 0), actor0.yaw);
        return [actor0.position[0] + rb.x, actor0.position[1] + rb.y, actor0.position[2] + rb.z] as [number, number, number];
      })()
    : solvedPlacement?.leadPosition;
  const activeStudioEdgeOffset = showObjects && !cuddle.active
    ? studioFurnitureEdgeOffset(
        activeStudioKey,
        activeStudioMeta,
        studioEdgeActorPos,
        solvedPlacement?.objectPosition,
        solvedPlacement?.objectQuaternion,
      )
    : null;
  const studioEdgeOffsetWarning = activeStudioEdgeOffset
    ? activeStudioEdgeOffset.x && activeStudioEdgeOffset.z
      ? `${getStudioFurnitureLabel(activeStudioKey!)} décalé (${activeStudioEdgeOffset.x.toFixed(1)} cm en X, ${activeStudioEdgeOffset.z.toFixed(1)} cm en Z) · Aligné sur l’objet Sims 4.`
      : `${getStudioFurnitureLabel(activeStudioKey!)} décalé de ${(activeStudioEdgeOffset.x || activeStudioEdgeOffset.z).toFixed(1)} cm en ${activeStudioEdgeOffset.edge[1]} · Bord ${activeStudioEdgeOffset.edge} aligné sur l’objet Sims 4.`
    : null;
  const placementWarning = placementIssue
    ? `${estimatedPartner ? 'Placement estimé du second acteur' : 'Placement multi-acteurs incomplet'} · ${placementIssue}`
    : objectPlacementIssue
      ? `${solvedPlacement?.unresolvedRootIk ? 'Repère d’ancrage introuvable' : 'Position objet absente'} · ${objectPlacementIssue}`
      : sectionalSofaSeatWarning ?? bedIntimateFallbackWarning ?? cuddlePreviewWarning ?? studioEdgeOffsetWarning;
  const importedPlacementWarning = importedScene?.placementEstimated
    ? 'Placement estimé · Le placement d’origine des personnages n’a pas pu être reproduit pour cette scène.'
    : null;
  const studioSupportCategory = activeStudioKey === 'computer' && secondaryObjectCategories.includes('sit') ? 'sit' : activeObjectCategory;
  const studioSupportKey = studioKey(studioSupportCategory);
  const studioSupportMeta = studioSupportCategory ? objectMetas[studioSupportCategory] : undefined;
  const adjustsHeight = studioSupportKey === 'sit' || studioSupportKey === 'toilet' || studioSupportKey === 'singleBedChaise'
    ? Boolean(leadPlacement?.rootIk?.bone.includes('butt'))
    : studioSupportKey === 'bathtub'
      ? Boolean(studioSupportMeta && !isActorOutsideSims4Object(studioSupportMeta, solvedPlacement?.leadPosition, solvedPlacement?.objectPosition, solvedPlacement?.objectQuaternion))
      : true;
  const studioHeight = showObjects && !cuddle.active && adjustsHeight
    ? studioFurnitureHeightDelta(studioSupportKey, studioSupportMeta)
    : 0;
  const onStudioSupport = ([x, y, z]: [number, number, number]): [number, number, number] => [x, y + studioHeight, z];
  const baseLeadPos = onStudioSupport(isStudioDrona ? [0, 0, 0] : importedScene?.actors[0].position
    ?? solvedPlacement?.leadPosition
    ?? [0, 0, 0]);
  const partnerPlacement = estimatedPartner ?? solvedPlacement?.partners[0];
  const basePartnerPos = onStudioSupport(partnerPlacement?.position ?? [0, 0, 0]);
  const simsLeadYaw = importedScene?.actors[0].yaw ?? solvedPlacement?.leadYaw ?? 0;
  const simsLeadQuat = importedScene ? undefined : solvedPlacement?.leadQuaternion;
  const leadIsFrontSled = leadPlacement?.rootIk?.bone === '_IKtarget_butt_front';
  const sledTubPositions = showObjects && !cuddle.active && activeStudioKey === 'sled' && !importedScene
    && partnerSimsAnim && !estimatedPartner && leadPlacement?.rootIk
    ? studioSledBathtubShift(baseLeadPos, basePartnerPos, simsLeadQuat, leadIsFrontSled)
    : null;
  const sledTubWorld = useMemo(() => {
    if (!sledTubPositions || !solvedPlacement) return null;
    const objPos = solvedPlacement.objectPosition;
    const objQuat = solvedPlacement.objectQuaternion;
    const oq = new Quaternion(objQuat[0], objQuat[1], objQuat[2], objQuat[3]).normalize();
    const bindRot = activeSledAnimUrl && animatedObjectAnchors?.animUrl === activeSledAnimUrl
      ? animatedObjectAnchors.anchors['_bind_sled_rot']
      : null;
    const pos = new Vector3(objPos[0], objPos[1], objPos[2]);
    if (bindRot) {
      const offset = new Vector3(bindRot.pos[0] * 100, bindRot.pos[1] * 100, bindRot.pos[2] * 100).applyQuaternion(oq);
      pos.add(offset);
      oq.multiply(new Quaternion(bindRot.rot[0], bindRot.rot[1], bindRot.rot[2], bindRot.rot[3]).normalize()).normalize();
    }
    return {
      pos: [pos.x, pos.y, pos.z] as [number, number, number],
      quat: [oq.x, oq.y, oq.z, oq.w] as [number, number, number, number],
    };
  }, [sledTubPositions, solvedPlacement, activeSledAnimUrl, animatedObjectAnchors]);
  const sledLeadAdjust = useMemo(() => {
    if (!sledTubWorld) return undefined;
    const role: 'rear' | 'front' = leadIsFrontSled ? 'front' : 'rear';
    return (rigRoot: Group) => applySledBathtubIk(rigRoot, role, sledTubWorld.pos, sledTubWorld.quat);
  }, [sledTubWorld, leadIsFrontSled]);
  const sledPartnerAdjust = useMemo(() => {
    if (!sledTubWorld) return undefined;
    const role: 'rear' | 'front' = leadIsFrontSled ? 'rear' : 'front';
    return (rigRoot: Group) => applySledBathtubIk(rigRoot, role, sledTubWorld.pos, sledTubWorld.quat);
  }, [sledTubWorld, leadIsFrontSled]);
  const simsLeadPos = sledTubPositions?.lead ?? baseLeadPos;
  const dronaPreview = showDronaPreview && currentClipPlacement?.lead.drona
    ? createDronaPreview(
        currentClipPlacement.lead.drona,
        dronaTarget,
        dronaHand,
        new Quaternion(...currentClipPlacement.lead.initialRotation).invert(),
        simsLeadPos,
        simsLeadQuat ? new Quaternion(...simsLeadQuat) : new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), simsLeadYaw),
        projectPlayback,
      )
    : null;
  const bowlAnchor = bowlPlacement?.kind === 'table' ? bowlPlacement.anchor : bowlPlacement?.transition?.anchor;
  const bowlActorRotation = bowlAnchor && (simsLeadQuat
    ? new Quaternion(...simsLeadQuat)
    : new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), simsLeadYaw));
  const bowlWorld = bowlAnchor && bowlActorRotation ? {
    position: new Vector3(...bowlAnchor.pos).multiplyScalar(100).applyQuaternion(bowlActorRotation)
      .add(new Vector3(...simsLeadPos)).toArray(),
    quaternion: bowlActorRotation.multiply(new Quaternion(...bowlAnchor.rot)).normalize().toArray(),
  } : null;
  const simsPartnerPos = sledTubPositions?.partner ?? basePartnerPos;
  const simsPartners: ComparisonPartner[] = !partnerSimsAnim ? [] : importedScene
    ? importedScene.actors.slice(1).map(actor => ({ ...actor, position: onStudioSupport(actor.position) }))
    : [{
      id: 'y',
      asset: partnerSimsAnim,
      position: simsPartnerPos,
      yaw: partnerPlacement?.yaw ?? 0,
      quaternion: estimatedPartner ? undefined : solvedPlacement?.partners[0]?.quaternion,
      postPoseAdjust: sledPartnerAdjust,
    }];
  const totalActors = simsPartners.length + 1;

  useEffect(() => {
    setRoleOrder(Array.from({ length: totalActors }, (_, i) => i));
  }, [activeClipKey, totalActors]);

  const activeRoleOrder = useMemo(
    () => (roleOrder.length === totalActors ? roleOrder : Array.from({ length: totalActors }, (_, i) => i)),
    [roleOrder, totalActors]
  );
  const allRoleSlots = useMemo<ComparisonPartner[]>(
    () => [{ id: 'lead', asset: actorClip, position: simsLeadPos, yaw: simsLeadYaw, quaternion: simsLeadQuat, postPoseAdjust: dronaPreview?.adjustPose ?? sledLeadAdjust }, ...simsPartners],
    [actorClip, simsLeadPos, simsLeadYaw, simsLeadQuat, dronaPreview, sledLeadAdjust, simsPartners]
  );
  const orderedLeadRole = allRoleSlots[activeRoleOrder[0]] ?? allRoleSlots[0];
  const orderedPartnerRoles = useMemo(
    () => activeRoleOrder.slice(1).map((idx) => allRoleSlots[idx]),
    [activeRoleOrder, allRoleSlots]
  );
  const swapOrShuffleRoles = useCallback(() => {
    if (totalActors < 2) return;
    setRoleOrder((prev) => {
      const current = prev.length === totalActors ? prev : Array.from({ length: totalActors }, (_, i) => i);
      if (totalActors === 2) return [current[1], current[0]];
      let next = [...current];
      for (let attempt = 0; attempt < 8; attempt++) {
        next = [...current];
        for (let i = next.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [next[i], next[j]] = [next[j], next[i]];
        }
        if (next.some((val, idx) => val !== current[idx])) break;
      }
      return next;
    });
  }, [totalActors]);

  const hasObjectForCatalogClip = useCallback(
    (clip: Sims4CatalogClip) =>
      Boolean(clip.propCount && clip.propCount > 0) ||
      resolveSims4ObjectCategories(clip.name, clip, objectsIndex, catalogState.clipObjects, cat => hasStudioFurniture(cat, clip.name)).length > 0,
    [objectsIndex, catalogState.clipObjects]
  );

  const visibleObjectKey = showObjects && !cuddle.active ? activeObjectCategory : null;
  const hasGripError = visibleObjectKey && unresolvedGrips.length > 0
    && (currentClipPlacement || clipPlacementError?.leadClip === simsAnim);
  const activeObjectClip =
    visibleObjectKey && nativeObjectMatch && visibleObjectKey === nativeObjectMatch.objects[0].key
      ? nativeObjectMatch.objectClip
      : visibleObjectKey && usesClipPlacement && clipPlacementState?.leadClip === simsAnim
        ? (clipPlacementState.lead.objectClip ?? null)
        : null;
  const isOpenShowerOnly = Boolean(
    importedScene?.locations.some(loc => loc.toUpperCase() === 'OPEN_SHOWER') &&
    !importedScene?.locations.some(loc => {
      const upper = loc.toUpperCase();
      return upper === 'SHOWER' || upper === 'SHOWER_TUB';
    })
  );
  const declaredObjectClip =
    importedScene?.objectClip?.trim() ||
    (clipPlacementState?.leadClip === simsAnim ? (clipPlacementState.lead.objectClip?.trim() || '') : '') ||
    null;
  const missingCustomLocations = showObjects && !cuddle.active && !visibleObjectKey
    ? (importedScene?.customLocations ?? []).filter(Boolean)
    : [];
  const unresolvedObjectClip = showObjects && !cuddle.active && !visibleObjectKey && !isOpenShowerOnly
    ? declaredObjectClip
    : null;
  const invalidProps = showObjects && !cuddle.active
    ? (importedScene?.props ?? []).filter(prop => !sims4ImportedPropGuid(prop))
    : [];
  const objectLabel = (category: string) => {
    if (isSims4TuningObjectKey(category)) {
      return tuningObjectsIndex?.objects[category.slice('tuning-'.length)]?.name ?? category;
    }
    const key = studioKey(category);
    return key ? getStudioFurnitureLabel(key) : objectsIndex?.categories[category]?.name ?? category;
  };
  const renderObjects = (referenceCard: boolean) => {
    const openShowerElement = showObjects && !cuddle.active && isOpenShowerOnly
      ? <Sims4OpenShower wireframe={wireframe} />
      : null;
    const propElements = showObjects && !cuddle.active && importedScene?.props?.length ? (
      <Sims4ImportedProps
        props={importedScene.props}
        playback={projectPlayback}
        wireframe={wireframe}
        onStatus={referenceCard ? (key, status) => {
          setPropObjectErrors(prev => {
            if (!status.error) {
              if (!(key in prev)) return prev;
              const next = { ...prev };
              delete next[key];
              return next;
            }
            return prev[key] === status.error ? prev : { ...prev, [key]: status.error };
          });
        } : undefined}
      />
    ) : null;
    if (!visibleObjectKey) return (openShowerElement || propElements) ? <>{openShowerElement}{propElements}</> : null;
    const actorIndex = (simsAnim.includes('_watch_') || simsAnim.includes('_x2y_pass_x') || simsAnim.includes('_y2x_pass_y')) && simsPartners.length > 0 ? 1 : 0;
    const actorIndexByRole: Record<string, number> = {
      [selectedRole]: Math.max(0, activeRoleOrder.indexOf(0)),
    };
    simsPartners.forEach((partner, partnerIdx) => {
      const roleKey = !importedScene && partnerIdx === 0
        ? (selectedRole === 'x' ? 'y' : 'x')
        : String(partner.id).toLowerCase();
      actorIndexByRole[roleKey] = Math.max(0, activeRoleOrder.indexOf(partnerIdx + 1));
    });
    return (
      <>
        {openShowerElement}
        {propElements}
        {[visibleObjectKey, ...secondaryObjectCategories].map((category, index) => {
          const main = index === 0;
          const propRole = category === 'pillowx' || category === 'bottlemassage' ? 'x' : category === 'pillowy' ? 'y' : null;
          const partnerProp = propRole !== null && propRole !== selectedRole;
          if (partnerProp && simsPartners.length === 0) return null;
          const propAttachment = category === 'gift' ? giftPropAttachment
            : partnerProp ? currentClipPlacement?.partners[0]?.propAttachment : activePropAttachment;
          if (unresolvedGrips.includes(category)) return null;
          const bowl = category === 'bowl' ? bowlPlacement : undefined;
          if (category === 'bowl' && isSims4BowlPlacementClip(simsAnim) && !bowl) return null;
          const attached = isSims4AttachedObject(category, propAttachment);
          const roleIndex = partnerProp ? 1 : main ? actorIndex : 0;
          const placement = main ? solvedPlacement : secondaryObjectPlacements.find(item => item.category === category);
          if (!main && !attached && !placement) return null;
          const furnitureKey = studioKey(category);
          const drona = furnitureKey === 'kallaxDrona';
          if (drona && !dronaPreview) return null;
          const studioOnly = category === 'rug' || category === 'yogamat' || category === 'schoolprojectbox' || furnitureKey === 'singleBedSectionalSofa' || drona;
          const referenceKey = studioOnly ? null : isSims4TuningObjectKey(category) || objectsIndex?.categories[category]
            ? category
            : furnitureKey && objectsIndex?.categories[furnitureKey]
              ? furnitureKey
              : furnitureKey === 'massagechair' && objectsIndex?.categories['sit']
                ? 'sit'
                : null;
          const massageSitterClip = furnitureKey === 'massagechair' && currentClipPlacement
            ? (currentClipPlacement.lead.clip.endsWith('_y') ? currentClipPlacement.partners[0] : currentClipPlacement.lead)
            : undefined;
          const edgeOffset = furnitureKey === 'massagechair'
            ? studioFurnitureMassageChairOffset(objectMetas[category], massageSitterClip?.rootBindStartPos)
            : studioFurnitureEdgeOffset(
                furnitureKey,
                objectMetas[category],
                studioEdgeActorPos,
                placement?.objectPosition,
                placement?.objectQuaternion,
              );
          const position = drona ? dronaPreview?.objectPosition : placement?.objectPosition;
          const usesSupportHeight = (furnitureKey === 'computer' && position && position[1] > 0)
            || (category === 'table' && bowlPlacement?.kind === 'table');
          const worldPosition = bowl ? bowlWorld?.position
            : position && usesSupportHeight ? onStudioSupport(position) : position;
          return (
            <Sims4ObjectProp
              key={category}
              objectKey={category}
              objectUrl={referenceKey ? getSims4CacheObjectUrl(referenceKey) : ''}
              objectClip={main && referenceKey === category ? activeObjectClip : null}
              animUrl={main && referenceKey && referenceKey !== category && activeObjectClip
                ? getSims4ObjectAnimUrl(referenceKey, activeObjectClip)
                : undefined}
              simClipName={simsAnim}
              targetActorIndex={Math.max(0, activeRoleOrder.indexOf(roleIndex))}
              actorIndexByRole={actorIndexByRole}
              propAttachment={main || attached ? propAttachment : null}
              bowlPlacement={bowl}
              previewPlayback={projectPlayback}
              worldPosition={worldPosition}
              worldQuaternion={bowl ? bowlWorld?.quaternion : drona ? dronaPreview?.objectQuaternion : placement?.objectQuaternion}
              wireframe={wireframe}
              replacement={furnitureKey ? (
                <Sims4StudioFurniture furnitureKey={furnitureKey} clip={simsAnim}
                  anchorY={worldPosition?.[1]} meta={objectMetas[category]}
                  edgeOffset={edgeOffset}
                  wireframe={wireframe}
                  fullLivingRoom={fullLivingRoomActive && isBedStudioKey(furnitureKey)}
                  cutLivingRoomWalls={cutLivingRoomWalls}
                  dronaSlide={drona ? dronaPreview?.slide : undefined} />
              ) : undefined}
              animateReplacement={furnitureKey === 'sit' || furnitureKey === 'massagechair' || furnitureKey === 'vacuumstanding' || furnitureKey === 'sled'}
              onStatus={referenceCard ? (main ? setObjectStatus : (status) => {
                setSecondaryObjectErrors(prev => {
                  if (!status.error) {
                    if (!(category in prev)) return prev;
                    const next = { ...prev };
                    delete next[category];
                    return next;
                  }
                  return prev[category] === status.error ? prev : { ...prev, [category]: status.error };
                });
              }) : undefined}
              onLoaded={referenceCard ? (group) => {
                const meta = group.userData as Sims4ObjectMeta;
                setObjectMetas(prev => ({ ...prev, [category]: meta }));
              } : undefined}
              onAnimatedAnchors={referenceCard && category === 'sled' ? (animUrl, anchors) => {
                setAnimatedObjectAnchors({ animUrl, anchors });
              } : undefined}
            />
          );
        })}
      </>
    );
  };
  const fightCloudClipStyle = useMemo(() => getSims4FightCloudStyle(simsAnim), [simsAnim]);
  const activeFightCloudStyle = showFightCloud ? fightCloudClipStyle : null;
  const fightCloudCenter: [number, number, number] = simsPartners.length > 0
    ? [
      (simsLeadPos[0] + simsPartners[0].position[0]) / 2,
      0,
      (simsLeadPos[2] + simsPartners[0].position[2]) / 2,
    ]
    : [simsLeadPos[0], 0, simsLeadPos[2]];

  const setSyncedViewAngle = useCallback(
    (yaw: number) => {
      setActiveAngle(yaw);
      const cur = cameraBus.pose.offset;
      const dist = Math.max(40, Math.hypot(cur[0], cur[1], cur[2]) || SIMS4_DEFAULT_DISTANCE);
      cameraBus.broadcast({
        target: [...cameraBus.pose.target],
        offset: [Math.sin(yaw) * dist, cur[1] * 0.35, Math.cos(yaw) * dist],
      });
    },
    [cameraBus]
  );

  const resetSyncedCamera = useCallback(() => {
    if (showDronaPreview) {
      setActiveAngle(Math.PI / 2);
      cameraBus.broadcast({ target: [0, 100, 40], offset: [SIMS4_DEFAULT_DISTANCE, 0, 0] });
      return;
    }
    if (cuddle.active || activeObjectCategory === 'bed' || activeObjectCategory === 'singlebed' || importedScene?.locations.includes('DOUBLE_BED')) {
      setActiveAngle(Math.PI / 4);
      cameraBus.broadcast(BED_CAMERA_POSE);
      return;
    }
    setActiveAngle(SIMS4_DEFAULT_YAW);
    // The clips carry their own root motion relative to the object. Spawn
    // offsets alone can lie a full metre outside a shower containing both Sims.
    cameraBus.broadcast({
      target: [...SIMS4_DEFAULT_TARGET],
      offset: [...SIMS4_DEFAULT_OFFSET],
    });
  }, [cameraBus, cuddle.active, activeObjectCategory, importedScene, showDronaPreview]);

  useEffect(() => {
    if (multiActorPage || showDronaPreview || hadDronaCamera.current) resetSyncedCamera();
    hadDronaCamera.current = showDronaPreview;
  }, [multiActorPage, resetSyncedCamera, showDronaPreview]);

  const handleSelectSimsAnim = useCallback((name: string) => {
    didExplicitClipSelectRef.current = true;
    setPendingUrlClip(null);
    setMissingUrlClip(null);
    setCatalogClip(null);
    setSimsAnim(name);
    setSeekState((prev) => ({ time: 0, version: prev.version + 1 }));
    projectTimeRef.current = 0;
  }, []);

  const handleSelectCatalogClip = useCallback((clip: Sims4CatalogClip) => {
    didExplicitClipSelectRef.current = true;
    setPendingUrlClip(null);
    setMissingUrlClip(null);
    setCatalogClip(clip);
    setSimsAnim(clip.name);
    setSeekState((prev) => ({ time: 0, version: prev.version + 1 }));
    projectTimeRef.current = 0;
  }, []);

  useEffect(() => {
    if (!pendingUrlClip || catalogState.loading) return;

    const match = resolveClipParam(pendingUrlClip, {
      catalogClips: catalogState.clips,
      importedClips,
      presetClips: allClips,
    });

    if (match) {
      didExplicitClipSelectRef.current = true;
      setPendingUrlClip(null);
      setMissingUrlClip(null);
      if (match.kind === 'catalog') {
        if (multiActorPage) {
          setMultiActorSource((prev) => (prev !== 'all' && match.clip.source !== prev ? 'all' : prev));
        }
        handleSelectCatalogClip(match.clip);
      } else {
        handleSelectSimsAnim(match.clip.name);
      }
      return;
    }

    if (imported.loading || (!meta && !loadedInfo)) return;

    setPendingUrlClip(null);
    setMissingUrlClip(pendingUrlClip);
  }, [
    pendingUrlClip,
    catalogState.loading,
    catalogState.clips,
    imported.loading,
    importedClips,
    meta,
    loadedInfo,
    allClips,
    multiActorPage,
    handleSelectCatalogClip,
    handleSelectSimsAnim,
  ]);

  useEffect(() => {
    const currentClip = parseClipParam(window.location.search);
    const clipForUrl = !pendingUrlClip && !missingUrlClip && didExplicitClipSelectRef.current
      ? activeClipKey
      : currentClip;
    const next = new URL(buildClipUrl(window.location.href, clipForUrl, {
      source: catalogSource,
      category: catalogCategory,
      tags: catalogTags,
      search: catalogSearch,
      objectsMode: useStudioFurniture ? 'studio' : 'sims4',
      partner: partnerChoice,
    }), window.location.origin);
    if (clipForUrl && isDronaKallaxClip(clipForUrl)) next.searchParams.set('drona', dronaTarget.id);
    else next.searchParams.delete('drona');
    const nextUrl = next.pathname + next.search + next.hash;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      const clipChanged = Boolean(clipForUrl && currentClip && clipForUrl !== currentClip);
      if (clipChanged) {
        window.history.pushState(null, '', nextUrl);
      } else {
        window.history.replaceState(null, '', nextUrl);
      }
    }
  }, [pendingUrlClip, missingUrlClip, activeClipKey, catalogSource, catalogCategory, catalogTags, catalogSearch, useStudioFurniture, partnerChoice, dronaTarget.id]);

  useEffect(() => {
    const onPopState = () => {
      const filters = parseCatalogFilterParams(window.location.search);
      setCatalogSource(filters.source);
      setCatalogCategory(filters.category);
      setCatalogTags(filters.tags);
      setCatalogSearch(filters.search);
      setUseStudioFurniture(filters.objectsMode === 'studio');
      const nextTarget = getDronaTarget(new URLSearchParams(window.location.search).get('drona'));
      setDronaTarget(nextTarget);
      setDronaHand(nextTarget.hand);
      setPartnerChoice(
        filters.partner && PARTNER_IDS.includes(filters.partner)
          ? filters.partner
          : DEFAULT_PARTNER_CHOICE
      );
      const next = parseClipParam(window.location.search);
      if (next) {
        didExplicitClipSelectRef.current = true;
        setMissingUrlClip(null);
        setPendingUrlClip(next);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleMultiActorSelect = useCallback((loop: Sims4MultiActorLoop) => {
    handleSelectCatalogClip(loop.x);
    setPlaying(autoPlay);
  }, [autoPlay, handleSelectCatalogClip]);

  const handleMultiActorCategory = (category: string) => {
    setMultiActorCategory(category);
    if (category === 'all' || selectedLoop?.x.category === category) return;
    const first = sourceMultiActorLoops.find(loop => loop.x.category === category);
    if (first) handleMultiActorSelect(first);
  };

  const stepSimsAnim = useCallback(
    (delta: number) => {
      if (multiActorPage) {
        if (multiActorLoops.length) {
          const index = selectedLoop ? multiActorLoops.indexOf(selectedLoop) : -1;
          handleMultiActorSelect(multiActorLoops[index < 0 ? (delta > 0 ? 0 : multiActorLoops.length - 1)
            : (index + delta + multiActorLoops.length) % multiActorLoops.length]);
        }
        return;
      }
      if (filteredCatalogClips.length === 0) return;
      const index = filteredCatalogClips.findIndex(clip => sims4CatalogClipKey(clip) === activeClipKey);
      const next = index < 0 ? (delta > 0 ? 0 : filteredCatalogClips.length - 1)
        : (index + delta + filteredCatalogClips.length) % filteredCatalogClips.length;
      handleSelectCatalogClip(filteredCatalogClips[next]);
    },
    [multiActorPage, selectedLoop, multiActorLoops, handleMultiActorSelect, filteredCatalogClips, activeClipKey, handleSelectCatalogClip]
  );

  const handleSeek = useCallback(
    (t: number) => {
      setPlaying(false);
      if (cuddlePlayer) {
        cuddlePlayer.seek(t);
        return;
      }
      setSeekState((prev) => ({ time: t, version: prev.version + 1 }));
      projectTimeRef.current = Math.min(t, projectPlayback.duration);
      projectPlayback.time = projectTimeRef.current;
    },
    [cuddlePlayer, projectPlayback]
  );

  const nudeOutfit = useMemo<Sims4OutfitSelection | null>(() => {
    if (!clothingIndex) return null;
    const hairList = clothingIndex.categories.hair;
    const defaultHair = hairList.indexOf('yfHair_PonyMidBraid_Brown');
    const hairIdx = customOutfit?.hairIdx ?? (defaultHair >= 0 ? defaultHair : 0);
    return buildNudeSims4Outfit(clothingIndex, hairIdx);
  }, [clothingIndex, customOutfit]);
  const activeSimsOutfit = nudeMode ? nudeOutfit : customOutfit;

  const partnerOutfit = useMemo<Sims4OutfitSelection | null>(() => {
    if (customPartnerOutfit) return customPartnerOutfit;
    if (!clothingIndex) return null;
    const { top, bottom, shoes, hair } = clothingIndex.categories;
    const mainIdx = top.indexOf('yfTop_BraSports_Black');
    const bottomIdx = bottom.indexOf('yfBottom_ShortShorts_Black');
    const shoesIdx = shoes.indexOf('yfShoes_CrossTrainersAthletic_White');
    const hairIdx = hair.indexOf('yfHair_PonyTailTight_Red');
    if (mainIdx === -1 || bottomIdx === -1 || shoesIdx === -1 || hairIdx === -1) return null;
    return {
      revision: clothingIndex.revision,
      mainType: 't', mainIdx, bottomIdx, shoesIdx, hairIdx,
      mainName: top[mainIdx], bottomName: bottom[bottomIdx], shoesName: shoes[shoesIdx], hairName: hair[hairIdx],
    };
  }, [clothingIndex, customPartnerOutfit]);

  const resolvedFirstPartner = useMemo(() => {
    const presetPartner = isSimsPresetId(partnerChoice) ? SIMS_PRESETS[partnerChoice] : undefined;
    const variant = presetPartner
      ? SIMS4_REAL_VARIANTS[0]
      : (SIMS4_REAL_VARIANTS.find(v => v.id === partnerChoice) ?? SIMS4_REAL_VARIANTS[1]);
    const outfit = presetPartner
      ? null
      : nudeMode
        ? (clothingIndex && partnerOutfit
            ? buildNudeSims4Outfit(clothingIndex, partnerOutfit.hairIdx)
            : activeSimsOutfit)
        : partnerOutfit;
    const glbPath = presetPartner
      ? (!nudeMode && 'dressedGlbPath' in presetPartner ? presetPartner.dressedGlbPath : presetPartner.glbPath)
      : outfit
        ? getSims4CacheOutfitUrl(variant.id, outfit)
        : variant.glbPath;
    return {
      glbPath,
      scale: presetPartner ? presetScaleFor(presetPartner) : undefined,
      breastPhysics: presetPartner?.breastPhysics ?? true,
      breastIntensity: presetPartner ? (presetPartner.breastPhysics ? 1 : 0) : variant.breastIntensity,
    };
  }, [partnerChoice, nudeMode, clothingIndex, activeSimsOutfit, partnerOutfit, presetScaleFor]);

  const randomizeSims4Outfit = useCallback(() => {
    setNudeMode(false);
    if (!clothingIndex) return;
    const outfitX = pickRandomSims4Outfit(clothingIndex, multiActorPage);
    const outfitY = pickRandomSims4Outfit(clothingIndex, multiActorPage);
    if (outfitX) setCustomOutfit(outfitX);
    if (outfitY) setCustomPartnerOutfit(outfitY);
  }, [clothingIndex, multiActorPage]);

  const randomizeSingleSims4Actor = useCallback((actorIndex: number) => {
    if (!clothingIndex) return;
    const picked = pickRandomSims4Outfit(clothingIndex, multiActorPage);
    if (!picked) return;
    setNudeMode(false);
    if (actorIndex === 0) {
      setCustomOutfit(picked);
    } else {
      setCustomPartnerOutfit(picked);
    }
  }, [clothingIndex, multiActorPage]);

  const resolvedSimsActors = useMemo<ResolvedSims4Actor[]>(() => {
    const leadVariant = SIMS4_REAL_VARIANTS[0];
    const leadHeightCm = uniformDefaultHeight ? restHeightCm : restHeightCm * leadVariant.heightRatio;
    const actors: ResolvedSims4Actor[] = [{
      actorIndex: 0,
      label: 'Sim #1',
      roleLabel: 'Principal',
      variant: leadVariant,
      heightCm: leadHeightCm,
      outfit: activeSimsOutfit,
      sourceKind: nudeMode ? 'nude' : customOutfit ? 'random' : 'default',
      glbPath: activeSimsOutfit ? getSims4CacheOutfitUrl(leadVariant.id, activeSimsOutfit) : leadVariant.glbPath,
      clipName: simsAnim || null,
    }];

    if (simsPartners.length > 0 && !isSimsPresetId(partnerChoice)) {
      const partnerVariant = SIMS4_REAL_VARIANTS.find(v => v.id === partnerChoice) ?? SIMS4_REAL_VARIANTS[1];
      const partnerHeightCm = uniformDefaultHeight ? restHeightCm : restHeightCm * partnerVariant.heightRatio;
      const resolvedOutfit = nudeMode
        ? (clothingIndex && partnerOutfit
            ? buildNudeSims4Outfit(clothingIndex, partnerOutfit.hairIdx)
            : activeSimsOutfit)
        : partnerOutfit;
      actors.push({
        actorIndex: 1,
        label: 'Sim #2',
        roleLabel: 'Partenaire',
        variant: partnerVariant,
        heightCm: partnerHeightCm,
        outfit: resolvedOutfit,
        sourceKind: nudeMode ? 'nude' : customPartnerOutfit ? 'random' : 'default',
        glbPath: resolvedOutfit ? getSims4CacheOutfitUrl(partnerVariant.id, resolvedOutfit) : partnerVariant.glbPath,
        clipName: simsPartners[0].asset ?? null,
      });
    }

    return actors;
  }, [
    uniformDefaultHeight,
    restHeightCm,
    activeSimsOutfit,
    nudeMode,
    customOutfit,
    simsAnim,
    simsPartners,
    partnerChoice,
    clothingIndex,
    partnerOutfit,
    customPartnerOutfit,
  ]);

  const pickRandomSimsAnim = useCallback(() => {
    if (multiActorPage) {
      if (multiActorLoops.length) handleMultiActorSelect(multiActorLoops[Math.floor(Math.random() * multiActorLoops.length)]);
      return;
    }
    if (filteredCatalogClips.length > 0) {
      handleSelectCatalogClip(filteredCatalogClips[Math.floor(Math.random() * filteredCatalogClips.length)]);
    }
  }, [multiActorPage, multiActorLoops, handleMultiActorSelect, filteredCatalogClips, handleSelectCatalogClip]);

  const cyclePartnerChoice = useCallback((delta: 1 | -1) => {
    setPartnerChoice((prev) => {
      const idx = PARTNER_IDS.indexOf(prev);
      if (idx === -1) return PARTNER_IDS[0];
      return PARTNER_IDS[(idx + delta + PARTNER_IDS.length) % PARTNER_IDS.length];
    });
  }, []);

  // Raccourcis clavier alignés avec room-3d (Studio / LaraOutfitComparison)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTextInput = Boolean(
        target && (
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable ||
          (tag === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit', 'reset'].includes((target as HTMLInputElement).type))
        )
      );
      if (isTextInput) return;
      if (event.ctrlKey || event.metaKey) return;
      const k = event.key.toLowerCase();

      // Alt+R : Tenue Sims 4 aléatoire (comme Alt+R dans room-3d)
      if (event.altKey) {
        if (event.repeat) return;
        if (k === 'r') {
          event.preventDefault();
          randomizeSims4Outfit();
        } else if (k === 'x') {
          event.preventDefault();
          setNudeMode((n) => !n);
        } else if (k === 'h' && !event.shiftKey) {
          event.preventDefault();
          setAnimationHeatmap((prev) => (
            prev.ground && !prev.volume
              ? { ground: false, volume: true }
              : prev.volume
                ? { ground: false, volume: false }
                : { ground: true, volume: false }
          ));
        }
        return;
      }

      if (event.code === 'Space') {
        if (tag === 'BUTTON' || tag === 'INPUT') return;
        event.preventDefault();
        if (!event.repeat) setPlaying((p) => !p);
        return;
      }
      if (target instanceof HTMLInputElement && target.type === 'range' &&
          (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepSimsAnim(1);
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepSimsAnim(-1);
        return;
      }
      if (event.key === 'Home' || event.key === '0') {
        event.preventDefault();
        handleSeek(0);
        return;
      }
      if (event.shiftKey || event.repeat) return;

      if (k === 'd') {
        event.preventDefault();
        pickRandomSimsAnim();
        return;
      }
      if (k === 'f') {
        event.preventDefault();
        toggleCurrentFavorite();
        return;
      }
      if (event.key === 'Delete') {
        event.preventDefault();
        toggleCurrentToDelete();
        return;
      }
      if (k === 'r') {
        event.preventDefault();
        randomizeSims4Outfit();
        return;
      }
      if (k === 'x') {
        event.preventDefault();
        setNudeMode((n) => !n);
        return;
      }
      if (k === 'i') {
        event.preventDefault();
        swapOrShuffleRoles();
        return;
      }
      if (k === 'o') {
        event.preventDefault();
        setShowObjects((v) => !v);
        return;
      }
      if (k === 'z') {
        event.preventDefault();
        setUseStudioFurniture((v) => !v);
        return;
      }
      if (k === 't') {
        event.preventDefault();
        setUniformDefaultHeight((v) => !v);
        return;
      }
      if (k === 'k') {
        event.preventDefault();
        cyclePartnerChoice(-1);
        return;
      }
      if (k === 'l') {
        event.preventDefault();
        cyclePartnerChoice(1);
        return;
      }
      if (k === 'p' || event.code === 'Numpad5') {
        event.preventDefault();
        setProjection((prev) => (prev === 'ortho' ? 'persp' : 'ortho'));
        return;
      }
      if (k === 'a') {
        event.preventDefault();
        setFpv((v) => !v);
        return;
      }
      if (k === 'y') {
        event.preventDefault();
        setShowSkeleton((s) => {
          if (s) setSelectedBone(null);
          return !s;
        });
        return;
      }
      if (k === 'w') {
        event.preventDefault();
        setWireframe((w) => !w);
        return;
      }
      if (k === 'h') {
        event.preventDefault();
        resetSyncedCamera();
        return;
      }
      if (k === '1' || k === '2' || k === '3' || k === '4') {
        event.preventDefault();
        const preset = ANGLE_PRESETS[Number(k) - 1];
        if (preset) setSyncedViewAngle(preset[1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [multiActorPage, stepSimsAnim, handleSeek, pickRandomSimsAnim, toggleCurrentFavorite, toggleCurrentToDelete, randomizeSims4Outfit, resetSyncedCamera, setSyncedViewAngle, swapOrShuffleRoles, cyclePartnerChoice]);

  const renderRealVariant = (selection: (typeof SIMS4_REAL_VARIANTS)[number] | SimsPresetId) => {
    const preset = typeof selection === 'string' && isSimsPresetId(selection) ? SIMS_PRESETS[selection] : undefined;
    const presetGlbPath = preset && !nudeMode && 'dressedGlbPath' in preset ? preset.dressedGlbPath : preset?.glbPath;
    const presetDetails = preset && !nudeMode && 'dressedDetails' in preset ? preset.dressedDetails : preset?.details;
    const variant = typeof selection === 'string' ? SIMS4_REAL_VARIANTS[0] : selection;
    const variantHeightCm = uniformDefaultHeight ? restHeightCm : (preset?.height ?? restHeightCm * variant.heightRatio);
    const activeGlbPath = presetGlbPath ?? (activeSimsOutfit ? getSims4CacheOutfitUrl(variant.id, activeSimsOutfit) : variant.glbPath);
    const outfitLabel = presetDetails ?? activeSimsOutfit?.mainName ?? variant.fileName;
    return (
      <ComparisonCard
        key={typeof selection === 'string' ? selection : variant.id}
        id={selection === 'dinatih' ? selection : undefined}
        title={preset?.title ?? variant.title}
        badge={preset ? "auRig" : variant.badge}
        badgeClass={preset ? undefined : variant.badgeClass}
        footer={`${variantHeightCm.toFixed(1)} cm · ${outfitLabel}`}
        cameraBus={cameraBus}
        projection={projection}
        fpv={fpv}
        followMultiActor={followMultiActor}
        showSkeleton={showSkeleton}
        selectedBone={selectedBone}
        onSelectBone={setSelectedBone}
        showRuler={showRuler}
        hideGrid={fullLivingRoomActive}
        rulerTargetHeightCm={uniformDefaultHeight ? restHeightCm : (preset?.height ?? restHeightCm)}
        rulerSimsHeightCm={restHeightCm}
      >
        <ComparisonActors cuddleActive={cuddle.active} cuddle={cuddle.interaction} wireframe={wireframe} showBed={showObjects} studioFurniture={useStudioFurniture} fullLivingRoom={fullLivingRoomActive} cutLivingRoomWalls={cutLivingRoomWalls} contacts={importedScene?.contacts} bedSupport={bedSupport} sceneId={importedScene?.id}>
          {register => <>
              <Sims4ReferenceCharacter
                name={followMultiActor ? SIMS4_CAMERA_ACTORS[0] : undefined}
                glbPath={activeGlbPath}
                scale={preset ? presetScaleFor(preset) : undefined}
                preserveHorizontalRootMotion={preserveHorizontalRootMotion}
                onError={preset ? setLoadError : undefined}
                animationName={register ? null : orderedLeadRole.asset}
                sceneActor={activeRoleOrder[0] ?? 0}
                previewRig={register?.x}
                playing={playing}
                speed={speed}
                seekTime={seekState.time}
                seekVersion={seekState.version}
                rotationY={orderedLeadRole.yaw}
                quaternion={orderedLeadRole.quaternion}
                position={orderedLeadRole.position}
                wireframe={wireframe}
                showSkeleton={showSkeleton}
                heatmap={animationHeatmap}
                breastPhysics={preset?.breastPhysics}
                breastIntensity={variant.breastIntensity}
                physicsSettings={physicsSettings}
                previewPlayback={projectPlayback}
                postPoseAdjust={orderedLeadRole.postPoseAdjust}
                {...selfIkPropsForSlot(0)}
              />
            {orderedPartnerRoles.map((actor, index) => {
              const partnerPool = SIMS_PRESET_ORDER.filter(id => id !== selection && id !== partnerChoice);
              const preset = index >= 1 ? SIMS_PRESETS[partnerPool[(index - 1) % partnerPool.length]] : undefined;
              const actorGlbPath = preset
                ? (!nudeMode && 'dressedGlbPath' in preset ? preset.dressedGlbPath : preset.glbPath)
                : resolvedFirstPartner.glbPath;
              return (
                  <Sims4ReferenceCharacter
                    key={`slot-${index + 1}-${actor.id}`}
                    name={followMultiActor && index === 0 ? SIMS4_CAMERA_ACTORS[1] : undefined}
                    glbPath={actorGlbPath}
                    scale={preset ? presetScaleFor(preset) : resolvedFirstPartner.scale}
                    preserveHorizontalRootMotion={preserveHorizontalRootMotion}
                    animationName={register && index === 0 ? null : actor.asset}
                    sceneActor={activeRoleOrder[index + 1] ?? index + 1}
                    previewRig={index === 0 ? register?.y : undefined}
                    playing={playing}
                    speed={speed}
                    seekTime={seekState.time}
                    seekVersion={seekState.version}
                    position={actor.position}
                    rotationY={actor.yaw}
                    quaternion={actor.quaternion}
                    wireframe={wireframe}
                    showSkeleton={showSkeleton}
                    heatmap={{ ...animationHeatmap, partner: true }}
                    breastPhysics={preset ? preset.breastPhysics : resolvedFirstPartner.breastPhysics}
                    breastIntensity={preset ? (preset.breastPhysics ? 1 : 0) : resolvedFirstPartner.breastIntensity}
                    physicsSettings={physicsSettings}
                    previewPlayback={projectPlayback}
                    postPoseAdjust={actor.postPoseAdjust}
                    {...selfIkPropsForSlot(index + 1)}
                  />
              );
            })}
            {renderObjects(false)}
            {activeFightCloudStyle && (
              <Sims4FightCloud
                style={activeFightCloudStyle}
                center={fightCloudCenter}
                previewPlayback={projectPlayback}
                wireframe={wireframe}
              />
            )}
          </>}
        </ComparisonActors>
      </ComparisonCard>
    );
  };

  return (
    <main className="container-fluid p-2 p-lg-3 d-flex flex-column sims4-page">
      {!cuddle.active && <SharedModelClock
        playback={projectPlayback}
        playing={playing}
        speed={speed}
        timeRef={projectTimeRef}
      />}
      <Sims4AudioPlayer
        clipNames={activeAudioClipNames}
        playback={cuddlePlayer?.clock ?? projectPlayback}
        playing={playing}
      />

      <header className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2 flex-shrink-0">
        <div className="d-flex flex-wrap align-items-baseline gap-2">
          <h1 className="h5 mb-0">
            <i className="bi bi-diamond-fill text-success me-2" aria-hidden="true" />
            Les Sims 4 · {multiActorPage ? 'Comparateur multi-acteurs' : 'Comparateur 3D'}
          </h1>
          <span className="text-secondary small d-none d-xl-inline">
            Caméras liées · 1 unité = 1 cm · Y-up · face +Z
          </span>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <a className="btn btn-sm btn-outline-primary" href="/create-sims-styles.html">Create Sims’ Styles</a>
          <a className="btn btn-sm btn-outline-secondary" href="/">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" />
            Retour au studio
          </a>
        </div>
      </header>

      {loadError && (
        <div className="alert alert-warning py-2 px-3 d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2 flex-shrink-0 small">
          <div>
            <strong className="me-2">{loadedInfo ? 'Erreur de chargement d’animation Sims 4 :' : 'Modèle Sims 4 non généré ou introuvable :'}</strong>
            <span>{loadError}</span>
          </div>
          {!loadedInfo && <code>python3 scripts/sims4_pipeline/run_sims4_pipeline.py</code>}
        </div>
      )}

      {missingUrlClip && (
        <div className="alert alert-warning py-2 px-3 d-flex align-items-center justify-content-between gap-2 mb-2 flex-shrink-0 small">
          <span>
            Animation demandée dans l’URL introuvable : <code className="ms-1">{missingUrlClip}</code>
          </span>
          <button
            type="button"
            className="btn-close"
            aria-label="Fermer"
            onClick={() => setMissingUrlClip(null)}
          />
        </div>
      )}

      <div className="row g-3 flex-grow-1 sims4-split-row">
        {/* Colonne gauche : sélection, catalogue et contrôles */}
        <aside className="col-12 col-lg-5 col-xl-4 d-flex flex-column gap-2 sims4-sidebar">
          <section className="card">
            <div className="card-body p-2 p-lg-3 d-flex flex-column gap-2">
              {imported.error && <span role="alert">{imported.error}</span>}
              {multiActorPage ? (
                catalogState.error || catalogState.loading
                  ? <span role="status">{catalogState.error ?? 'Chargement des boucles…'}</span>
                  : <>
                    <Sims4SourceFilter sources={multiActorSources} value={multiActorSource} onChange={source => {
                      setMultiActorSource(source);
                      setMultiActorCategory('all');
                    }} />
                    <Sims4MultiActorPicker loops={multiActorLoops} categories={multiActorCategories} category={multiActorCategory}
                      activeClipKey={activeClipKey} tags={catalogTags} onTagsChange={setCatalogTags}
                      search={catalogSearch} onSearchChange={setCatalogSearch}
                      onCategory={handleMultiActorCategory} onSelect={handleMultiActorSelect} />
                    <Sims4CombatSimulator loops={allMultiActorLoops} onSelectLoop={handleMultiActorSelect} />
                  </>
              ) : <>
              <div className="small text-muted">
                {(groupedEaClipCount + importedClips.length).toLocaleString('fr-FR')} clips adultes ·{' '}
                {groupedEaClipCount.toLocaleString('fr-FR')} clips du jeu + {importedClips.length.toLocaleString('fr-FR')} importés
              </div>
              <Sims4CatalogPanel
                compact
                initialPrefix="all"
                source={catalogSource}
                onSourceChange={setCatalogSource}
                onSelectFirstClip={clip => {
                  handleSelectCatalogClip(clip);
                  setPlaying(true);
                }}
                category={catalogCategory}
                onCategoryChange={setCatalogCategory}
                tags={catalogTags}
                onTagsChange={setCatalogTags}
                search={catalogSearch}
                onSearchChange={setCatalogSearch}
                importedClips={importedClips}
                listMaxHeight="32vh"
                activeClipKey={activeClipKey}
                hasObjectForClip={hasObjectForCatalogClip}
                onSelectClip={handleSelectCatalogClip}
                onFilteredClipsChange={setFilteredCatalogClips}
              />
              </>}
            </div>
          </section>

          <section className="card">
            <div className="card-body p-2 p-lg-3 d-flex flex-column gap-2">
              <div>
                <label className="form-label small mb-1 fw-semibold" htmlFor="sims4-current-clip">{multiActorPage ? 'Boucle en cours' : 'Clip en cours'}</label>
                <div className="d-flex align-items-center gap-2 mb-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary flex-shrink-0"
                    onClick={() => setPlaying(p => !p)}
                    title="Lecture / Pause (Espace)"
                  >
                    <i className={`bi ${playing ? 'bi-pause-fill' : 'bi-play-fill'} me-1`} aria-hidden="true" />
                    {playing ? 'Pause' : 'Lecture'}
                  </button>
                  <Sims4Timeline
                    playback={cuddlePlayer?.clock ?? projectPlayback}
                    disabled={cuddle.active && !cuddlePlayer}
                    onSeek={handleSeek}
                  />
                </div>
                <div className="input-group input-group-sm">
                  <input id="sims4-current-clip" className="form-control font-monospace" readOnly
                    value={currentClipName} onFocus={event => event.currentTarget.select()} />
                  <Sims4FavoriteButton
                    active={isCurrentFavorite}
                    shortcut="F"
                    onToggle={toggleCurrentFavorite}
                  />
                  <Sims4ToDeleteButton
                    active={isCurrentToDelete}
                    shortcut="Suppr"
                    onToggle={toggleCurrentToDelete}
                  />
                  <button type="button" className="btn btn-outline-secondary" onClick={copyCurrentClip}>
                    {copyStatus?.clip === currentClipName && copyStatus.success ? 'Copié' : 'Copier'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    onClick={copyCurrentLink}
                    title="Copier le lien direct vers ce clip (?clip=…)"
                  >
                    <i className="bi bi-link-45deg me-1" aria-hidden="true" />
                    {linkCopyStatus?.clip === activeClipKey && linkCopyStatus.success ? 'Lien copié' : 'Lien'}
                  </button>
                </div>
                <label
                  className={`form-check-label small d-inline-flex align-items-center gap-1 mt-1 ${
                    isCurrentAnomaly ? 'text-warning-emphasis fw-semibold' : 'text-secondary'
                  }`}
                  title="Marquer cette animation comme ayant une anomalie"
                >
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={isCurrentAnomaly}
                    onChange={toggleCurrentAnomaly}
                  />
                  <i
                    className={`bi ${isCurrentAnomaly ? 'bi-exclamation-triangle-fill' : 'bi-exclamation-triangle'} text-warning-emphasis`}
                    aria-hidden="true"
                  />
                  Anomalie
                </label>
                <div className="small text-secondary mt-1 d-flex flex-column gap-1">
                  <div className="d-flex align-items-center gap-1 min-w-0">
                    <div className="font-monospace text-truncate" title={catalogClip?.displayName ?? activeClipMeta?.label ?? currentClipName}>
                      {catalogClip?.displayName ?? activeClipMeta?.label ?? currentClipName}
                      {catalogClip?.displayName && catalogClip.displayName !== catalogClip.name ? ` (${catalogClip.name})` : ''}
                    </div>
                    {inventoryAnimUrl && (
                      <a
                        className="btn btn-sm btn-outline-danger py-0 px-1 lh-1 flex-shrink-0"
                        href={inventoryAnimUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Ouvrir l'animation "${catalogClip?.displayName ?? activeClipMeta?.label ?? currentClipName}" dans Inventaire > Animations`}
                        aria-label={`Ouvrir l'animation ${currentClipName} dans Inventaire > Animations`}
                      >
                        <i className="bi bi-film" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  <div className="d-flex flex-wrap gap-1 align-items-center">
                    {catalogClip && (
                      <>
                        {getSims4ClipTags(catalogClip).map((tagId) => {
                          const meta = SIMS4_TAG_META[tagId];
                          return (
                            <span
                              key={tagId}
                              className={`badge ${meta.badgeClass}`}
                              title={meta.description}
                            >
                              <i className={`bi ${meta.icon} me-1`} aria-hidden="true" />
                              {meta.label}
                            </span>
                          );
                        })}
                        <span className="badge text-bg-secondary">{catalogClip.source}</span>
                        <span className="badge text-bg-light text-dark border">{catalogClip.prefix}</span>
                        <span className="badge text-bg-light text-secondary border">{catalogClip.category}</span>
                        <span className="badge text-bg-dark font-monospace">
                          {catalogClip.duration.toFixed(2)} s · {catalogClip.ticks} ticks
                        </span>
                      </>
                    )}
                    {!catalogClip && activeClipMeta && (
                      <>
                        <span className="badge text-bg-secondary">{activeClipMeta.category}</span>
                        <span className="badge text-bg-dark font-monospace">
                          {activeClipMeta.duration.toFixed(2)} s · {activeClipMeta.ticks} ticks · {activeClipMeta.fps} fps · {activeClipMeta.animatedBones} os
                        </span>
                      </>
                    )}
                    {activeObjectCategory && (
                      <span className="badge text-bg-info text-dark">Objet : {activeObjectCategory}</span>
                    )}
                    {partnerSimsAnim && (
                      <span className="badge text-bg-light text-dark border font-monospace">
                        Partenaire : {partnerSimsAnim}
                      </span>
                    )}
                  </div>
                </div>
                {((copyStatus?.clip === currentClipName && !copyStatus.success) ||
                  (linkCopyStatus?.clip === activeClipKey && !linkCopyStatus.success)) && (
                  <div className="small text-danger" role="status">Sélectionnez le nom ou l’URL pour copier manuellement.</div>
                )}
              </div>
              <div className="row g-2">
                <div className="col-8">
                  <label className="form-label small mb-1 fw-semibold">Perso secondaire <kbd className="small">K</kbd>/<kbd className="small">L</kbd></label>
                  <select
                    className="form-select form-select-sm"
                    value={partnerChoice}
                    onChange={(e) => setPartnerChoice(e.target.value)}
                  >
                    {(Object.entries(SIMS_PRESETS) as [SimsPresetId, typeof SIMS_PRESETS[SimsPresetId]][]).map(([id, p]) => (
                      <option key={id} value={id}>
                        {p.title} ({p.height} cm)
                      </option>
                    ))}
                    {[...SIMS4_REAL_VARIANTS.filter(v => v.id !== 'curvy'), ...SIMS4_REAL_VARIANTS.filter(v => v.id === 'curvy')].map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.badge}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-4">
                  <label className="form-label small mb-1 fw-semibold">Vitesse</label>
                  <select
                    className="form-select form-select-sm"
                    value={String(speed)}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                  >
                    {[0.25, 0.5, 1, 1.5, 2].map((s) => (
                      <option key={s} value={String(s)}>
                        {s}×
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {cuddle.active && (
                <div className="d-flex flex-wrap align-items-center gap-2 small" aria-label="Interaction Cuddle">
                  {!multiActorPage && <>
                    <button type="button" className="btn btn-sm btn-outline-primary" disabled={!cuddlePlayer || cuddlePlayer.running} onClick={cuddle.play}>
                      Jouer l’interaction
                    </button>
                    <button type="button" className="btn btn-sm btn-outline-secondary" disabled={!cuddlePlayer?.running || cuddlePlayer.state === 'Stop'} onClick={cuddle.stop}>
                      Terminer
                    </button>
                  </>}
                  {cuddlePlayer && (
                    <label className="form-check-label d-inline-flex align-items-center gap-1">
                      <input type="checkbox" className="form-check-input m-0" checked={cuddlePlayer.mirrored}
                        onChange={event => cuddle.mirror(event.target.checked)} />
                      Miroir
                    </label>
                  )}
                  {cuddleVariant && !multiActorPage && (
                    <span role="status" className="text-secondary">
                      {cuddlePlayer.state} · {cuddleVariant.controllers.x.clip}
                    </span>
                  )}
                  {cuddle.loading && <span role="status">Extraction de l’interaction Sims 4…</span>}
                  {cuddle.error && <span role="alert" className="text-danger">Interaction Sims 4 indisponible · {cuddle.error}</span>}
                  {cuddleVariant?.unresolved.map(message => (
                    <span key={message} role="alert" className="text-danger">Référence IK non résolue · {message}</span>
                  ))}
                </div>
              )}

              <label className="form-check-label d-inline-flex align-items-center gap-2 small">
                <input type="checkbox" className="form-check-input m-0" checked={showExtraCards}
                  onChange={event => setShowExtraCards(event.target.checked)} />
                Silhouettes Sims 4 supplémentaires
              </label>

              <div className="d-flex flex-wrap align-items-center gap-3 small pt-1 border-top">
                <label
                  className="form-check-label d-inline-flex align-items-center gap-1"
                  title="Afficher les objets associés à l’animation (O)"
                >
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={showObjects}
                    onChange={(e) => setShowObjects(e.target.checked)}
                  />
                  Afficher les objets <kbd className="small">O</kbd>
                </label>
                <div className="btn-group btn-group-sm" role="group" aria-label="Source des meubles" title="Basculer Sims 4 / Studio (Z)">
                  <input type="radio" className="btn-check" name="furniture-source" id="furniture-sims4"
                    checked={!useStudioFurniture} disabled={!showObjects} onChange={() => setUseStudioFurniture(false)} />
                  <label className="btn btn-outline-secondary" htmlFor="furniture-sims4">Sims 4</label>
                  <input type="radio" className="btn-check" name="furniture-source" id="furniture-studio"
                    checked={useStudioFurniture} disabled={!showObjects} onChange={() => setUseStudioFurniture(true)} />
                  <label className="btn btn-outline-secondary" htmlFor="furniture-studio">Studio <kbd className="small">Z</kbd></label>
                </div>
                {showDronaPreview && (
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <label className="form-label mb-0" htmlFor="sims4-drona-target">Dröna</label>
                    <select id="sims4-drona-target" className="form-select form-select-sm w-auto" value={dronaTarget.id}
                      onChange={event => {
                        const nextTarget = getDronaTarget(event.target.value);
                        setDronaTarget(nextTarget);
                        setDronaHand(nextTarget.hand);
                        projectTimeRef.current = 0;
                        projectPlayback.time = 0;
                        setSeekState(prev => ({ time: 0, version: prev.version + 1 }));
                      }}>
                      {Object.entries(DRONA_SHELF_LABELS).map(([shelf, label]) => (
                        <optgroup key={shelf} label={label}>
                          {DRONA_TARGETS.filter(target => target.shelf === shelf).map(target => (
                            <option key={target.id} value={target.id}>{target.label}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <div className="btn-group btn-group-sm" role="group" aria-label="Geste du Dröna">
                      {Object.values(DRONA_CLIPS).map(clip => (
                        <button key={clip} type="button" className="btn btn-outline-secondary" aria-pressed={simsAnim === clip}
                          onClick={() => {
                            const entry = catalogState.clips.find(item => item.name === clip);
                            if (entry) handleSelectCatalogClip(entry);
                          }}>
                          {getActionLabel(getObjectActionIds(dronaTarget.id)[0], clip === DRONA_CLIPS.close)}
                        </button>
                      ))}
                    </div>
                    <div className="btn-group btn-group-sm" role="group" aria-label="Main du Dröna">
                      {(['L', 'R'] as const).map(side => (
                        <button key={side} type="button" className="btn btn-outline-secondary" aria-pressed={dronaHand === side}
                          onClick={() => setDronaHand(side)}>
                          {side === 'L' ? 'Main gauche' : 'Main droite'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {useStudioFurniture && usesLoungeOrSofa && (
                  <div className="btn-group btn-group-sm" role="group" aria-label="Meuble studio pour canapé méridienne">
                    <input type="radio" className="btn-check" name="lounge-sofa-furniture" id="lounge-sofa-single-bed"
                      checked={loungeSofaFurniture === 'singleBed'} disabled={!showObjects} onChange={() => setLoungeSofaFurniture('singleBed')} />
                    <label className="btn btn-outline-secondary" htmlFor="lounge-sofa-single-bed">Lit 1 place</label>
                    <input type="radio" className="btn-check" name="lounge-sofa-furniture" id="lounge-sofa-east"
                      checked={loungeSofaFurniture === 'sofa'} disabled={!showObjects} onChange={() => setLoungeSofaFurniture('sofa')} />
                    <label className="btn btn-outline-secondary" htmlFor="lounge-sofa-east">Canapé Est</label>
                  </div>
                )}
                {isBedStudioScene && (
                  <>
                    <label
                      className="form-check-label d-inline-flex align-items-center gap-1"
                      title="Afficher tout le séjour autour du lit simple ou double"
                    >
                      <input
                        type="checkbox"
                        className="form-check-input mt-0"
                        checked={showFullLivingRoom}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          setShowFullLivingRoom(enabled);
                          if (enabled) {
                            setActiveAngle(Math.PI / 4);
                            cameraBus.broadcast(BED_CAMERA_POSE);
                          }
                        }}
                      />
                      Séjour entier
                    </label>
                    {showFullLivingRoom && (
                      <label
                        className="form-check-label d-inline-flex align-items-center gap-1"
                        title="Couper les murs et portes du séjour à 1,35 m (mode Magazine)"
                      >
                        <input
                          type="checkbox"
                          className="form-check-input mt-0"
                          checked={cutLivingRoomWalls}
                          onChange={(e) => setCutLivingRoomWalls(e.target.checked)}
                        />
                        Murs 1,35 m
                      </label>
                    )}
                  </>
                )}
                <label
                  className="form-check-label d-inline-flex align-items-center gap-1"
                  title="Afficher le nuage de poussière cartoon des animations de bagarre (actingGig, fisticuffs, vampire, loup-garou)"
                >
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={showFightCloud}
                    onChange={(e) => setShowFightCloud(e.target.checked)}
                  />
                  Nuage de bagarre
                  {fightCloudClipStyle && <span className="badge text-bg-warning">Actif</span>}
                </label>
                {!multiActorPage && <>
                  <label className="form-check-label d-inline-flex align-items-center gap-1" title="Afficher les partenaires des animations à plusieurs">
                    <input
                      type="checkbox"
                      className="form-check-input mt-0"
                      checked={cuddle.active || showMultiActorPartner}
                      disabled={cuddle.active}
                      onChange={(e) => setShowMultiActorPartner(e.target.checked)}
                    />
                    Multi-acteurs (a2a_)
                  </label>
                </>}
                <label className="form-check-label d-inline-flex align-items-center gap-1" title="Afficher les squelettes (Y)">
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={showSkeleton}
                    onChange={(e) => setShowSkeleton(e.target.checked)}
                  />
                  Squelettes <kbd className="small">Y</kbd>
                </label>
                <label className="form-check-label d-inline-flex align-items-center gap-1">
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={wireframe}
                    onChange={(e) => setWireframe(e.target.checked)}
                  />
                  Filaire <kbd className="small">W</kbd>
                </label>
                <div className="btn-group btn-group-sm" role="group" aria-label="Heatmap d’animation">
                  <button
                    type="button"
                    className={`btn ${animationHeatmap.ground ? 'btn-primary' : 'btn-outline-secondary'}`}
                    onClick={() => setAnimationHeatmap((value) => ({ ...value, ground: !value.ground }))}
                    aria-pressed={animationHeatmap.ground}
                    title="Afficher l’emprise au sol sur la durée du clip (Alt+H)"
                    aria-label="Heatmap au sol"
                  >
                    <i className="bi bi-thermometer-half" aria-hidden="true" /> Sol
                  </button>
                  <button
                    type="button"
                    className={`btn ${animationHeatmap.volume ? 'btn-primary' : 'btn-outline-secondary'}`}
                    onClick={() => setAnimationHeatmap((value) => ({ ...value, volume: !value.volume }))}
                    aria-pressed={animationHeatmap.volume}
                    title="Afficher le volume occupé sur la durée du clip (Alt+H)"
                    aria-label="Heatmap en volume"
                  >
                    <i className="bi bi-box" aria-hidden="true" /> Volume
                  </button>
                </div>
                <label className="form-check-label d-inline-flex align-items-center gap-1">
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={uniformDefaultHeight}
                    onChange={(e) => setUniformDefaultHeight(e.target.checked)}
                  />
                  Taille par défaut (1,84 m) <kbd className="small">T</kbd>
                </label>
                <label className="form-check-label d-inline-flex align-items-center gap-1">
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={fpv}
                    onChange={(e) => setFpv(e.target.checked)}
                  />
                  Vue FPV <kbd className="small">A</kbd>
                </label>
                {!multiActorPage && (
                  <label className="form-check-label d-inline-flex align-items-center gap-1">
                    <input
                      type="checkbox"
                      className="form-check-input mt-0"
                      checked={showRuler}
                      onChange={(e) => setShowRuler(e.target.checked)}
                    />
                    Toise cm
                  </label>
                )}
              </div>
              {(animationHeatmap.ground || animationHeatmap.volume) && (
                <div className="small text-secondary">
                  Heatmap : plus la couleur est chaude, plus la zone est occupée (acteur principal : cyan → rouge · partenaire : violet → orange).
                </div>
              )}

              <details className="border-top pt-2">
                <summary className="small fw-semibold">Physique des personnages</summary>
                <div className="pt-2">
                  <Sims4PhysicsControls settings={physicsSettings}
                    onChange={patch => setPhysicsSettings(settings => ({ ...settings, ...patch }))} />
                </div>
              </details>

              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-2 border-top">
                <div className="d-flex flex-wrap align-items-center gap-1">
                  <button
                    type="button"
                    className="btn btn-sm btn-success"
                    disabled={!clothingIndex}
                    onClick={randomizeSims4Outfit}
                    title="Tirer une tenue complète Les Sims 4 au hasard (R ou Alt+R)"
                  >
                    <i className="bi bi-shuffle me-1" aria-hidden="true" />
                    Tenue Sims 4 aléatoire <kbd className="ms-1 small">Alt+R</kbd>
                  </button>
                  {(customOutfit || customPartnerOutfit) && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary"
                      onClick={() => {
                        setCustomOutfit(null);
                        setCustomPartnerOutfit(null);
                      }}
                      title="Revenir à la tenue par défaut"
                    >
                      Défaut
                    </button>
                  )}
                </div>
                {clothingError && <span className="small text-warning" role="status">{clothingError}</span>}
                {clothingIndex && (
                  <span
                    className="small text-secondary"
                    title="Items féminins adultes complets (GEOM + RLE2) disponibles localement"
                  >
                    <strong>{clothingIndex.counts.total.toLocaleString('fr-FR')}</strong> items ({clothingIndex.counts.top} hauts · {clothingIndex.counts.bottom} bas · {clothingIndex.counts.fullBody} tenues · {clothingIndex.counts.shoes} chauss. · {clothingIndex.counts.hair} coiff.)
                  </span>
                )}
              </div>

              <Sims4ActorsTraitsPanel
                actors={resolvedSimsActors}
                canRandomize={Boolean(clothingIndex)}
                multiActorPage={multiActorPage}
                onRandomizeActor={randomizeSingleSims4Actor}
              />

              <Sims4ClipMetadata
                clipName={simsAnim}
                hasNativeSource={catalogState.clipNames.has(simsAnim)}
                scene={importedScene}
              />

            </div>
          </section>

          <footer className="small text-secondary d-none d-lg-block">
            Raccourcis : <kbd>A</kbd> FPV · <kbd>P</kbd> Ortho/Persp · <kbd>O</kbd> objets · <kbd>Z</kbd> Sims 4/Studio · <kbd>I</kbd> intervertir · <kbd>K</kbd>/<kbd>L</kbd> perso sec. · <kbd>T</kbd> taille · <kbd>D</kbd> anim aléat. · <kbd>F</kbd> favori · <kbd>Suppr</kbd> to delete · <kbd>R</kbd>/<kbd>Alt+R</kbd> tenue · <kbd>X</kbd>/<kbd>Alt+X</kbd> nu · <kbd>Espace</kbd> pause · <kbd>←</kbd>/<kbd>→</kbd> clip · <kbd>0</kbd> début · <kbd>Y</kbd> os · <kbd>W</kbd> filaire · <kbd>1</kbd>–<kbd>4</kbd> vues · <kbd>H</kbd> recadrer
          </footer>
        </aside>

        {/* Colonne droite : cartes synchronisées (ligne haute + 2 modèles MHA dessous) */}
        <section className="col-12 col-lg-7 col-xl-8 d-flex flex-row align-items-start gap-2 sims4-stage">
          <div className="sims4-stage-main d-flex flex-column gap-2">
          {visibleObjectKey && objectStatus.error && (
            <div className="alert alert-secondary py-1 px-2 small mb-0">
              {activeStudioKey ? 'Repères de placement Sims 4 indisponibles' : 'Objet Sims 4 indisponible'} · {objectStatus.error}
            </div>
          )}
          {showObjects && missingObjectCategories.length > 0 && (
            <div className="alert alert-warning py-1 px-2 small mb-0" role="alert">
              Objet(s) référencé(s) manquant(s) dans l’index 3D : {missingObjectCategories.join(', ')}
            </div>
          )}
          {hasGripError && (
            <div className="alert alert-warning py-1 px-2 small mb-0" role="alert">
              Prise en main indisponible · {clipPlacementError?.message ?? unresolvedGrips.map(objectLabel).join(', ')}
            </div>
          )}
          {(unresolvedObjectClip || missingCustomLocations.length > 0) && (
            <div className="alert alert-warning py-1 px-2 small mb-0" role="alert">
              {missingCustomLocations.length > 0 && unresolvedObjectClip
                ? `Objet 3D personnalisé introuvable (animation_custom_locations : ${missingCustomLocations.join(', ')}) · Piste d’objet sans modèle : ${unresolvedObjectClip}`
                : missingCustomLocations.length > 0
                  ? `Objet(s) 3D personnalisé(s) introuvable(s) (animation_custom_locations) : ${missingCustomLocations.join(', ')}`
                  : `Piste d’objet sans objet 3D résolu : ${unresolvedObjectClip}`}
            </div>
          )}
          {invalidProps.length > 0 && (
            <div className="alert alert-warning py-1 px-2 small mb-0" role="alert">
              {invalidProps.length} prop(s) déclaré(s) sans GUID numérique valide.
            </div>
          )}
          {showObjects && Object.entries(propObjectErrors).map(([propKey, err]) => (
            <div key={propKey} className="alert alert-warning py-1 px-2 small mb-0" role="alert">
              Prop introuvable ({propKey}) · {err}
            </div>
          ))}
          {audioMissing && (
            <div className="alert alert-warning py-1 px-2 small mb-0" role="alert">
              Audio manquant dans le manifeste pour ce clip ({currentClipName}).
            </div>
          )}
          {showObjects && Object.entries(secondaryObjectErrors).map(([cat, err]) => (
            <div key={cat} className="alert alert-warning py-1 px-2 small mb-0" role="alert">
              Objet secondaire manquant ({cat}) · {err}
            </div>
          ))}
          {(placementWarning || importedPlacementWarning) && (
            <div className="alert alert-warning py-1 px-2 small mb-0" role="alert">
              {[placementWarning, importedPlacementWarning].filter(Boolean).join(' · ')}
            </div>
          )}

          <div className="sims4-card-grid">
            {renderRealVariant('dinatih')}
            <ComparisonCard
              title="Sims 4 · Mannequin Bleu"
              badge="auRig"
              badgeClass="text-bg-info text-dark"
              footer={`${restHeightCm.toFixed(1)} cm · ${activeClipMeta?.label ?? simsAnim}`}
              cameraBus={cameraBus}
              projection={projection}
              fpv={fpv}
              followMultiActor={followMultiActor}
              showSkeleton={showSkeleton}
              selectedBone={selectedBone}
              onSelectBone={setSelectedBone}
              showRuler={showRuler}
              hideGrid={fullLivingRoomActive}
              rulerTargetHeightCm={restHeightCm}
              rulerSimsHeightCm={restHeightCm}
            >
              <ComparisonActors cuddleActive={cuddle.active} cuddle={cuddle.interaction} wireframe={wireframe} showBed={showObjects} studioFurniture={useStudioFurniture} fullLivingRoom={fullLivingRoomActive} cutLivingRoomWalls={cutLivingRoomWalls} contacts={importedScene?.contacts} bedSupport={bedSupport} sceneId={importedScene?.id}>
                {register => <>
                    <Sims4ReferenceCharacter
                      name={followMultiActor ? SIMS4_CAMERA_ACTORS[0] : undefined}
                      glbPath={SIMS4_GLB_PATH}
                      animationName={register ? null : orderedLeadRole.asset}
                      sceneActor={activeRoleOrder[0] ?? 0}
                      previewRig={register?.x}
                      playing={playing}
                      speed={speed}
                      seekTime={seekState.time}
                      seekVersion={seekState.version}
                      rotationY={orderedLeadRole.yaw}
                      quaternion={orderedLeadRole.quaternion}
                      position={orderedLeadRole.position}
                      wireframe={wireframe}
                      showSkeleton={showSkeleton}
                      heatmap={animationHeatmap}
                      breastPhysics={false}
                      previewPlayback={projectPlayback}
                      postPoseAdjust={orderedLeadRole.postPoseAdjust}
                      preserveHorizontalRootMotion={preserveHorizontalRootMotion}
                      onClipDuration={(name, duration) => {
                        if (name !== orderedLeadRole.asset || importedScene) return;
                        projectPlayback.duration = duration;
                        projectPlayback.ready = duration > 0;
                      }}
                      onLoaded={(info) => {
                        setLoadedInfo(info);
                        setLoadError(null);
                      }}
                      onClipLoading={setClipLoading}
                      onError={setLoadError}
                    />
                  {orderedPartnerRoles.map((actor, index) => (
                      <Sims4ReferenceCharacter
                        key={`slot-${index + 1}-${actor.id}`}
                        name={followMultiActor && index === 0 ? SIMS4_CAMERA_ACTORS[1] : undefined}
                        glbPath={SIMS4_GLB_PATH}
                        redMannequin
                        animationName={register && index === 0 ? null : actor.asset}
                        sceneActor={activeRoleOrder[index + 1] ?? index + 1}
                        previewRig={index === 0 ? register?.y : undefined}
                        playing={playing}
                        speed={speed}
                        seekTime={seekState.time}
                        seekVersion={seekState.version}
                        position={actor.position}
                        rotationY={actor.yaw}
                        quaternion={actor.quaternion}
                        wireframe={wireframe}
                        showSkeleton={showSkeleton}
                        heatmap={{ ...animationHeatmap, partner: true }}
                        breastPhysics={false}
                        previewPlayback={projectPlayback}
                        postPoseAdjust={actor.postPoseAdjust}
                        preserveHorizontalRootMotion={preserveHorizontalRootMotion}
                        onError={setLoadError}
                      />
                  ))}
                  {renderObjects(true)}
                  {activeFightCloudStyle && (
                    <Sims4FightCloud
                      style={activeFightCloudStyle}
                      center={fightCloudCenter}
                      previewPlayback={projectPlayback}
                      wireframe={wireframe}
                    />
                  )}
                </>}
              </ComparisonActors>
            </ComparisonCard>


            {showExtraCards && <>
              {renderRealVariant(SIMS4_REAL_VARIANTS[0])}
              {renderRealVariant('marissa')}
              {renderRealVariant('rosanna')}
              {renderRealVariant('delphina')}
              {renderRealVariant('cha')}
              {renderRealVariant('sabira')}
              {renderRealVariant('sara')}
              {renderRealVariant('helena')}
              {renderRealVariant('lucia')}
              {renderRealVariant('inyeong')}
              {renderRealVariant('angelina')}
              {renderRealVariant('sandra')}
              {renderRealVariant('safa')}
              {renderRealVariant('rajaa')}
              {renderRealVariant('lgbta')}
              {renderRealVariant('romana')}
              {renderRealVariant('mariea')}
              {renderRealVariant('jennya')}
              {renderRealVariant('coralia')}
              {renderRealVariant('julia')}
              {SIMS4_REAL_VARIANTS.slice(1).map(renderRealVariant)}
            </>}
          </div>
          </div>

          {/* Barre latérale droite collée : toujours accessible sans remonter la page */}
          <aside className="sims4-right-rail d-flex flex-column gap-2 flex-shrink-0">
            <div className="d-grid gap-1">
              {ANGLE_PRESETS.map(([label, val], idx) => (
                <button
                  key={label}
                  type="button"
                  className={`btn btn-sm ${Math.abs(activeAngle - val) < 0.01 ? 'btn-secondary' : 'btn-outline-secondary'}`}
                  title={`${label} (${idx + 1})`}
                  onClick={() => setSyncedViewAngle(val)}
                >
                  {label} <kbd className="small">{idx + 1}</kbd>
                </button>
              ))}
              <button type="button" className="btn btn-sm btn-outline-secondary" title="Recadrer (H)" onClick={resetSyncedCamera}>
                Recadrer <kbd className="small">H</kbd>
              </button>
            </div>
            <div className="btn-group btn-group-sm w-100" role="group" aria-label="Projection caméra">
              <button
                type="button"
                className={`btn ${projection === 'persp' ? 'btn-primary' : 'btn-outline-secondary'}`}
                aria-pressed={projection === 'persp'}
                title="Perspective (P)"
                onClick={() => setProjection('persp')}
              >
                Persp
              </button>
              <button
                type="button"
                className={`btn ${projection === 'ortho' ? 'btn-primary' : 'btn-outline-secondary'}`}
                aria-pressed={projection === 'ortho'}
                title="Orthographique (P)"
                onClick={() => setProjection('ortho')}
              >
                Ortho
              </button>
            </div>
            <div className="d-grid gap-1 border-top pt-2">
              <button type="button" className="btn btn-sm btn-warning text-dark fw-semibold" title="Clip aléatoire (D)" onClick={pickRandomSimsAnim}>
                <i className="bi bi-shuffle me-1" aria-hidden="true" />
                Clip <kbd className="small">D</kbd>
              </button>
              {totalActors >= 2 && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary"
                  title={totalActors === 2 ? 'Intervertir les rôles de la scène multi-acteurs (I)' : 'Mélanger aléatoirement les rôles des acteurs (I)'}
                  onClick={swapOrShuffleRoles}
                >
                  <i className={`bi ${totalActors === 2 ? 'bi-arrow-left-right' : 'bi-shuffle'} me-1`} aria-hidden="true" />
                  {totalActors === 2 ? 'Intervertir' : 'Mélanger rôles'} <kbd className="small">I</kbd>
                </button>
              )}
              <button
                type="button"
                className={`btn btn-sm ${isCurrentFavorite ? 'btn-warning text-dark fw-semibold' : 'btn-outline-secondary'}`}
                aria-pressed={isCurrentFavorite}
                title={isCurrentFavorite ? 'Retirer des favoris (F)' : 'Ajouter aux favoris (F)'}
                onClick={toggleCurrentFavorite}
              >
                <i className={`bi ${isCurrentFavorite ? 'bi-star-fill' : 'bi-star text-warning'} me-1`} aria-hidden="true" />
                Favori <kbd className="small">F</kbd>
              </button>
              <button
                type="button"
                className={`btn btn-sm ${isCurrentToDelete ? 'btn-danger fw-semibold' : 'btn-outline-secondary'}`}
                aria-pressed={isCurrentToDelete}
                title={isCurrentToDelete ? 'Retirer de « To delete » (Suppr)' : 'Marquer « To delete » (Suppr)'}
                onClick={toggleCurrentToDelete}
              >
                <i className={`bi ${isCurrentToDelete ? 'bi-trash-fill' : 'bi-trash text-danger'} me-1`} aria-hidden="true" />
                To delete <kbd className="small">Suppr</kbd>
              </button>
              <button type="button" className="btn btn-sm btn-success" title="Tenue aléatoire (R / Alt+R)" disabled={!clothingIndex} onClick={randomizeSims4Outfit}>
                <i className="bi bi-shuffle me-1" aria-hidden="true" />
                Tenue <kbd className="small">R</kbd>
              </button>
              <button
                type="button"
                className={`btn btn-sm ${nudeMode ? 'btn-dark' : 'btn-outline-dark'}`}
                aria-pressed={nudeMode}
                title="Voir sans vêtements : Lara et Sims (X / Alt+X)"
                onClick={() => setNudeMode((n) => !n)}
              >
                Nu <kbd className="small">X</kbd>
              </button>
              {(customOutfit || customPartnerOutfit) && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  title="Revenir à la tenue par défaut"
                  onClick={() => {
                    setCustomOutfit(null);
                    setCustomPartnerOutfit(null);
                  }}
                >
                  Défaut
                </button>
              )}
            </div>
            <div className="d-flex flex-column gap-1 small border-top pt-2">
              {showSkeleton && selectedBone && (
                <span className="badge text-bg-info font-monospace text-wrap">Os : {selectedBone}</span>
              )}
              {(clipLoading || (visibleObjectKey && objectStatus.loading)) && (
                <span className="badge text-bg-info text-wrap">
                  {visibleObjectKey && objectStatus.loading ? 'Chargement des repères de l’objet…' : 'Conversion Sims 4…'}
                </span>
              )}
              {showObjects && (cuddle.active ? ['bed'] : activeObjectCategories.filter(
                category => category === visibleObjectKey || secondaryObjectCategories.includes(category)
              )).map(category => (
                <span key={category} className="badge text-bg-primary font-monospace text-wrap">
                  Objet : {objectLabel(category)}
                </span>
              ))}
              {simsPartners.length > 0 && (
                <span className="badge text-bg-danger font-monospace text-wrap">
                  {importedScene ? `${simsPartners.length + 1} personnages` : `Multi · ↔ ${partnerSimsAnim}`}
                </span>
              )}
              {placementWarning && (
                <span className="badge text-bg-warning text-wrap" title={placementWarning}>
                  {estimatedPartner ? 'Placement estimé' : objectPlacementIssue ? (solvedPlacement?.unresolvedRootIk ? 'Repère introuvable' : 'Position objet absente') : sectionalSofaSeatWarning ? 'Placement adapté' : bedIntimateFallbackWarning ? 'Placement déduit' : cuddlePreviewWarning ? 'Animation lit absente' : studioEdgeOffsetWarning ? 'Bord aligné' : 'Placement incomplet'}
                </span>
              )}
              {importedPlacementWarning && (
                <span className="badge text-bg-warning text-wrap" title={importedPlacementWarning}>
                  Placement estimé
                </span>
              )}
              {simsPartners.length > 0 && importedScene?.contacts?.some(contact => contact.kind === 'axis') && (
                <span className="badge text-bg-warning text-wrap" title="Le comparateur aligne des repères anatomiques à partir de la pose animée.">
                  Contact déduit
                </span>
              )}
              <span className="badge text-bg-success font-monospace text-wrap">
                Sims 4 : {restHeightCm.toFixed(1)} cm · {loadedInfo?.boneCount ?? meta?.boneCount ?? 165} os
              </span>
            </div>
          </aside>
        </section>
      </div>
    </main>
  );
}
