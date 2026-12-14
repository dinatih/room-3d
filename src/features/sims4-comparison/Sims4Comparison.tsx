import { Sims4SourceFilter } from './Sims4SourceFilter';
import { useWickedWhimsLoops } from './wickedWhimsScenes';
import { ComparisonCanvas } from '../scene/ComparisonCanvas';
import { runVisibleFrames } from '../../hooks/pageVisibility';
import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Grid, Html, Line } from '@react-three/drei';
import { Character } from '../scene/character/Character';
import { CharacterRuntimeProvider } from '../scene/character/CharacterRuntimeProvider';
import { getStudioCharacterProps } from '../scene/character/sims4AurigRuntime';
import type { PreviewOutfit, PreviewPlayback } from '../scene/character/characterTypes';
import { NavigationEnabledContext } from '../scene/ai/navigation/NavigationContext';
import { GlobalSkeletonHelpers } from '../scene/utils/GlobalSkeletonHelpers';
import { getAnimationDef } from '../scene/animations/animationResolver';
import {
  CHARACTERS,
  LARA_ASTRA,
  STYLIZED_LARA_CHARACTERS,
  findCharacter,
  type CharacterConfig,
} from '../scene/characterConfig';
import { SIMS4_REAL_VARIANTS } from './sims4Variants';
import { SIMS4_LARA_GLB_PATH, SIMS4_LARA_HEIGHT_CM, SIMS4_LARA_SCALE } from './sims4Lara';
import { SIMS4_LUCIA_GLB_PATH, SIMS4_LUCIA_HEIGHT_CM, SIMS4_LUCIA_SCALE } from './sims4Lucia';
import dinatihPreset from './sims4DinatihPreset.json';
import { Sims4ReferenceCharacter, type Sims4PoseSample } from './Sims4ReferenceCharacter';
import { Sims4StudioSkin } from './Sims4StudioSkin';
import { Sims4CatalogPanel } from './Sims4CatalogPanel';
import { isSims4WorldObject, Sims4ObjectProp } from './Sims4ObjectProp';
import { Sims4FightCloud, getSims4FightCloudStyle, type FightCloudStyle } from './Sims4FightCloud';
import { computeSims4ObjectPlacement } from './sims4ObjectPlacement';
import { Sims4CuddleCard, type CuddleCardProps, type RegisterRigs } from './Sims4CuddleCard';
import { useCuddleInteraction } from './useCuddleInteraction';
import { listSims4MultiActorLoops, type Sims4MultiActorLoop } from './sims4MultiActors';
import { Sims4DuoPicker } from './Sims4DuoPicker';
import { makeSims4BedSurface, Sims4BedSupport, type Sims4BedSurface } from './Sims4BedSupport';
import { useSims4Catalog } from './useSims4Catalog';
import { Sims4FavoriteButton } from './Sims4FavoriteButton';
import { useSims4Favorites } from './sims4Favorites';
import {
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
  SIMS4_CATEGORY_LABELS,
  buildNudeSims4Outfit,
  loadSims4ClothingIndex,
  pickRandomSims4Outfit,
  SIMS4_GLB_PATH,
  SIMS4_META_PATH,
  SIMS4_OBJECTS_INDEX_PATH,
  getSims4CacheOutfitUrl,
  getSims4ComparisonAurigUrl,
  getSims4ClipPlacementUrl,
  resolveSims4PartnerClip,
  resolveSims4ObjectCategory,
  sims4CatalogClipKey,
  sims4ClipToProjectAnimId,
  type Sims4CatalogClip,
  type Sims4Category,
  type Sims4ClipMeta,
  type Sims4ClipPlacement,
  type Sims4ClothingIndexJson,
  type Sims4LoadedInfo,
  type Sims4ObjectMeta,
  type Sims4ObjectsIndexJson,
  type Sims4OutfitSelection,
  type Sims4PropAttachment,
  type Sims4ReferenceMeta,
} from './sims4Types';
import { buildClipUrl, parseClipParam, resolveClipParam } from './sims4UrlClip';
import {
  Sims4ActorsTraitsPanel,
  buildExtraPartnerOutfits,
  type ResolvedSims4Actor,
} from './Sims4ActorsTraitsPanel';
import { NUDE_MODEL_CLOTHING, pickRandomModelClothing } from '../scene/character/modelClothing';
import './sims4Comparison.css';

const SIMS4_TIMELINE_FPS = 30;
const DEFAULT_BED_DUO = 'a2a_bed_cuddle_asleep_loop1_x';
const DEFAULT_SOLO_CLIP = 'idle_standing';
const BED_CAMERA_POSE: SyncedCameraPose = { target: [0, 60, 0], offset: [390, 285, 390] };
// bedDoubleC_01_set1 RIG: b__subroot__0/1 and _bind_DB_Pillow_trans_.
const DOUBLE_BED_SIDE_CM = 38.6;
const DOUBLE_BED_PILLOW_Z_CM = -96.3;

const SIMS_PRESETS = {
  lara: {
    title: 'Sims 4 · Lara Sim',
    height: SIMS4_LARA_HEIGHT_CM,
    glbPath: SIMS4_LARA_GLB_PATH,
    scale: SIMS4_LARA_SCALE,
    details: 'tenue inspirée de Lara Native',
    breastPhysics: true,
  },
  lucia: {
    title: 'Sims 4 · Lucia Sim',
    height: SIMS4_LUCIA_HEIGHT_CM,
    glbPath: SIMS4_LUCIA_GLB_PATH,
    scale: SIMS4_LUCIA_SCALE,
    details: 'tenue inspirée de Lucia (GTA VI)',
    breastPhysics: true,
  },
  dinatih: {
    title: 'dinatih',
    height: dinatihPreset.heightCm,
    glbPath: '/models/dinatih.glb',
    dressedGlbPath: '/models/dinatih_dressed.glb',
    scale: 100,
    details: '81 kg · caleçon rouge uni',
    dressedDetails: '81 kg · chemise ouverte, bermuda et baskets rouges',
    breastPhysics: false,
  },
} as const;

type SimsPresetId = keyof typeof SIMS_PRESETS;

function isSimsPresetId(id: string): id is SimsPresetId {
  return Object.prototype.hasOwnProperty.call(SIMS_PRESETS, id);
}

const COMPARE_CHARACTER_IDS = [
  'native', 'mannequin', ...STYLIZED_LARA_CHARACTERS.map(character => character.id), LARA_ASTRA.id,
] as const;

const STYLIZED_SIGNATURE_OUTFIT: PreviewOutfit = {
  laraTop: 'native',
  laraBottom: 'native',
  laraHoodieZip: 'closed',
  laraShoes: true,
  laraSocks: false,
  laraSneakers: false,
  laraGlasses: true,
  laraPistols: false,
  laraNeckBandana: false,
  laraWristBandana: false,
  accessories: true,
};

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
  showSkeleton,
  selectedBone,
  onSelectBone,
  showRuler,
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
  showSkeleton: boolean;
  selectedBone: string | null;
  onSelectBone: (bone: string | null) => void;
  showRuler: boolean;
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
          <SyncedCardCamera bus={cameraBus} projection={projection} />
          <Grid
            args={[260, 260]}
            cellSize={20}
            cellThickness={0.6}
            cellColor="#334155"
            sectionSize={100}
            sectionThickness={1.2}
            sectionColor="#64748b"
            fadeDistance={4000}
          />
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
  cuddleActive, cuddle, wireframe, showBed, aurig = false, fitBed = false, children,
}: {
  cuddleActive: boolean;
  cuddle: CuddleCardProps | null;
  wireframe: boolean;
  showBed: boolean;
  aurig?: boolean | 'y';
  fitBed?: boolean;
  children: (register?: RegisterRigs) => ReactNode;
}) {
  if (!cuddleActive) return children();
  if (!cuddle) return null;
  return (
    <Sims4CuddleCard {...cuddle} wireframe={wireframe} showBed={showBed} aurig={aurig} fitBed={fitBed}>
      {children}
    </Sims4CuddleCard>
  );
}

interface ComparisonPartner {
  id: string | number;
  asset: string;
  position: [number, number, number];
  yaw: number;
}

function StudioCardBody({
  model,
  instanceId,
  characterAnim,
  playback,
  wireframe,
  haircut = 'original',
  useNativeHead = false,
  partnerModel,
  partners,
  leadPosition,
  leadYaw,
  bedSurface,
  cuddleActive,
  cuddle,
  objectKey = null,
  objectClip = null,
  propAttachment = null,
  objectScale = 100,
  objectPosition,
  objectQuaternion,
  fightCloudStyle,
  fightCloudCenter,
  clothing,
  simsSkins,
  simsPartner,
}: {
  model: CharacterConfig;
  instanceId: string;
  characterAnim: string;
  playback: PreviewPlayback;
  wireframe: boolean;
  haircut?: string;
  useNativeHead?: boolean;
  partnerModel?: CharacterConfig | null;
  partners: ComparisonPartner[];
  leadPosition: [number, number, number];
  leadYaw: number;
  bedSurface: Sims4BedSurface | null;
  cuddleActive: boolean;
  cuddle: CuddleCardProps | null;
  objectKey?: string | null;
  objectClip?: string | null;
  propAttachment?: Sims4PropAttachment | null;
  objectScale?: number;
  objectPosition?: [number, number, number];
  objectQuaternion?: [number, number, number, number];
  fightCloudStyle?: FightCloudStyle | null;
  fightCloudCenter?: [number, number, number];
  clothing?: PreviewOutfit;
  simsSkins?: { x: string; y: string };
  simsPartner?: Pick<React.ComponentProps<typeof Sims4ReferenceCharacter>,
    'glbPath' | 'playing' | 'speed' | 'seekTime' | 'seekVersion' | 'showSkeleton'>;
}) {
  const nativeOutfit = model.id === 'native' && !simsSkins;
  const outfit = useMemo<PreviewOutfit>(
    () => ({
      ...clothing,
      ...(nativeOutfit && {
        laraTop: 'native', laraBottom: 'native', laraShoes: true, laraGlasses: true,
        laraSocks: false, laraSneakers: false, laraNeckBandana: false, laraWristBandana: false,
      } as const),
      characterWireframe: wireframe, laraPistols: false, accessories: nativeOutfit,
    }),
    [wireframe, clothing, nativeOutfit]
  );

  return (
    <NavigationEnabledContext.Provider value={false}>
      <CharacterRuntimeProvider isPreview framePriority={-1}>
        <Suspense fallback={null}>
          <ComparisonActors cuddleActive={cuddleActive} cuddle={cuddle} wireframe={wireframe} showBed={Boolean(objectKey)} aurig={simsPartner ? 'y' : undefined}>
            {register => <>
              <Sims4BedSupport surface={bedSurface}>
                <Character
                  id={model.id}
                  variant={model.variant}
                  name={model.name}
                  modelPath={model.path}
                  isLara={!simsSkins && model.isLara !== false}
                  targetHeight={model.height}
                  isActive={false}
                  isPreview
                  isGridPartner
                  instanceId={instanceId}
                  previewRig={register?.x}
                  renderPreviewSkin={simsSkins && (rig => <Sims4StudioSkin glbPath={simsSkins.x} rig={rig} wireframe={wireframe} />)}
                  characterAnim={register ? undefined : characterAnim}
                  resolveClipUrl={getSims4ComparisonAurigUrl}
                  previewPlayback={playback}
                  previewOutfit={outfit}
                  previewHaircut={haircut}
                  previewHairColor="naturel"
                  useNativeHead={useNativeHead}
                  previewPosition={leadPosition}
                  previewRotationY={leadYaw}
                />
              </Sims4BedSupport>
              {partners.map((actor, index) => (
                <Sims4BedSupport key={actor.id} surface={bedSurface}>
                  {simsPartner ? (
                    <Sims4ReferenceCharacter
                      {...simsPartner}
                      animationName={register && index === 0 ? null : actor.asset}
                      previewRig={index === 0 ? register?.y : undefined}
                      previewPlayback={playback}
                      position={actor.position}
                      rotationY={actor.yaw}
                      wireframe={wireframe}
                      breastPhysics={false}
                    />
                  ) : partnerModel && (
                    <Character
                      id={partnerModel.id}
                      variant={partnerModel.variant}
                      name={partnerModel.name}
                      modelPath={partnerModel.path}
                      isLara={!simsSkins && partnerModel.isLara !== false}
                      targetHeight={partnerModel.height}
                      isActive={false}
                      isPreview
                      isGridPartner
                      instanceId={`${instanceId}-partner-${partnerModel.id}-${actor.id}`}
                      characterAnim={register && index === 0 ? undefined : actor.asset}
                      resolveClipUrl={getSims4ComparisonAurigUrl}
                      previewRig={index === 0 ? register?.y : undefined}
                      renderPreviewSkin={simsSkins && (rig => <Sims4StudioSkin glbPath={simsSkins.y} rig={rig} wireframe={wireframe} />)}
                      previewPlayback={playback}
                      previewOutfit={outfit}
                      previewHaircut={
                        partnerModel.id === LARA_ASTRA.id
                          ? 'hair_lara_native'
                          : 'original'
                      }
                      previewHairColor="naturel"
                      useNativeHead={
                        partnerModel.id === LARA_ASTRA.id
                      }
                      previewPosition={actor.position}
                      previewRotationY={actor.yaw}
                    />
                  )}
                </Sims4BedSupport>
              ))}
              {!cuddle?.pose && objectKey && (
                <Sims4ObjectProp
                  objectKey={objectKey}
                  objectClip={objectClip}
                  propAttachment={propAttachment}
                  previewPlayback={playback}
                  scale={objectScale}
                  worldPosition={objectPosition}
                  worldQuaternion={objectQuaternion}
                  wireframe={wireframe}
                />
              )}
              {fightCloudStyle && fightCloudCenter && (
                <Sims4FightCloud
                  style={fightCloudStyle}
                  center={fightCloudCenter}
                  previewPlayback={playback}
                  wireframe={wireframe}
                />
              )}
            </>}
          </ComparisonActors>
        </Suspense>
      </CharacterRuntimeProvider>
    </NavigationEnabledContext.Provider>
  );
}

export function Sims4Comparison({ duoPage = false, autoPlay = true, debugControls }: { duoPage?: boolean; autoPlay?: boolean; debugControls?: ReactNode }) {
  const [meta, setMeta] = useState<Sims4ReferenceMeta | null>(null);
  const [objectsIndex, setObjectsIndex] = useState<Sims4ObjectsIndexJson | null>(null);
  const [clothingIndex, setClothingIndex] = useState<Sims4ClothingIndexJson | null>(null);
  const [clothingError, setClothingError] = useState<string>();
  const [customOutfit, setCustomOutfit] = useState<Sims4OutfitSelection | null>(null);
  const [customPartnerOutfit, setCustomPartnerOutfit] = useState<Sims4OutfitSelection | null>(null);
  const [extraPartnerOutfits, setExtraPartnerOutfits] = useState<Sims4OutfitSelection[]>([]);
  const [nudeMode, setNudeMode] = useState<boolean>(false);
  const [laraOutfitCustomized, setLaraOutfitCustomized] = useState<boolean>(false);
  const [laraClothing, setLaraClothing] = useState<PreviewOutfit>(() => pickRandomModelClothing(NUDE_MODEL_CLOTHING, duoPage));
  const [stylizedLaraAurigId, setStylizedLaraAurigId] = useState<string>(() => {
    const param = new URLSearchParams(window.location.search).get('laraAurig');
    return STYLIZED_LARA_CHARACTERS.some((c) => c.id === param) ? param! : 'marissa';
  });
  const [leadPoseSample, setLeadPoseSample] = useState<Sims4PoseSample | null>(null);
  const [partnerPoseSample, setPartnerPoseSample] = useState<Sims4PoseSample | null>(null);
  const [loadedInfo, setLoadedInfo] = useState<Sims4LoadedInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [clipLoading, setClipLoading] = useState<boolean>(false);
  const [objectStatus, setObjectStatus] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  });
  const [clipPlacementState, setClipPlacementState] = useState<{
    leadClip: string;
    partnerClip: string | null;
    lead: Sims4ClipPlacement;
    partners: Sims4ClipPlacement[];
  } | null>(null);
  const [objectMetaState, setObjectMetaState] = useState<{
    key: string;
    meta: Sims4ObjectMeta;
  } | null>(null);

  const initialUrlClip = useMemo(() => parseClipParam(window.location.search), []);
  const [pendingUrlClip, setPendingUrlClip] = useState<string | null>(initialUrlClip);
  const [missingUrlClip, setMissingUrlClip] = useState<string | null>(null);
  const [revealCatalogKey, setRevealCatalogKey] = useState<string | null>(null);
  const didExplicitClipSelectRef = useRef<boolean>(Boolean(initialUrlClip));

  const [sourceMode, setSourceMode] = useState<'preset' | 'catalog'>('catalog');
  const [categoryFilter, setCategoryFilter] = useState<Sims4Category | 'all'>('all');
  const [presetFavoritesOnly, setPresetFavoritesOnly] = useState(false);
  const { favorites, toggleFavorite } = useSims4Favorites();
  const [simsAnim, setSimsAnim] = useState(duoPage && !initialUrlClip ? DEFAULT_BED_DUO : DEFAULT_SOLO_CLIP);
  const [catalogClip, setCatalogClip] = useState<Sims4CatalogClip | null>(null);
  const [filteredCatalogClips, setFilteredCatalogClips] = useState<Sims4CatalogClip[]>([]);
  const [projectCharId, setProjectCharId] = useState<string>('native');
  const [projectAnim, setProjectAnim] = useState(() => duoPage && !initialUrlClip
    ? DEFAULT_BED_DUO : sims4ClipToProjectAnimId(DEFAULT_SOLO_CLIP));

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
  const [selectedBone, setSelectedBone] = useState<string | null>(null);
  const [bedSurface, setBedSurface] = useState<Sims4BedSurface | null>(null);
  const [copyStatus, setCopyStatus] = useState<{ clip: string; success: boolean } | null>(null);
  const [linkCopyStatus, setLinkCopyStatus] = useState<{ clip: string; success: boolean } | null>(null);
  const catalogState = useSims4Catalog(true);
  const imported = useWickedWhimsLoops(true);
  const allDuoLoops = useMemo(() => duoPage ? [...listSims4MultiActorLoops(catalogState.clips, catalogState.multiActorPairs), ...imported.loops] : [], [duoPage, catalogState.clips, catalogState.multiActorPairs, imported.loops]);
  const [duoSource, setDuoSource] = useState('all');
  const duoSources = useMemo(() => [...new Set(allDuoLoops.map(loop => loop.x.source))].sort(), [allDuoLoops]);
  const sourceDuoLoops = useMemo(() => allDuoLoops.filter(loop => duoSource === 'all' || loop.x.source === duoSource), [allDuoLoops, duoSource]);
  const [duoCategory, setDuoCategory] = useState('all');
  const duoCategories = useMemo(() => [...new Set(sourceDuoLoops.map(loop => loop.x.category))].sort(), [sourceDuoLoops]);
  const duoLoops = useMemo(
    () => sourceDuoLoops.filter(loop => duoCategory === 'all' || loop.x.category === duoCategory),
    [sourceDuoLoops, duoCategory]
  );
  const importedClips = useMemo(() => imported.loops.map(loop => loop.x), [imported.loops]);
  const activeClipKey = catalogClip ? sims4CatalogClipKey(catalogClip) : simsAnim;
  const isCurrentFavorite = favorites.has(activeClipKey);
  const selectedLoop = (duoPage ? allDuoLoops : imported.loops).find(loop => sims4CatalogClipKey(loop.x) === activeClipKey);
  const importedScene = selectedLoop?.scene;
  const [showRuler, setShowRuler] = useState(false);
  const [showExtraCards, setShowExtraCards] = useState(false);
  const [showObjects, setShowObjects] = useState(true);
  const [showFightCloud, setShowFightCloud] = useState(true);
  const [breastPhysics, setBreastPhysics] = useState<boolean>(true);
  const [showDuoPartner, setShowDuoPartner] = useState(true);
  const [duoDistanceCm, setDuoDistanceCm] = useState<number>(55);

  const cameraBus = useMemo(() => {
    const bus = createCameraSyncBus();
    if (duoPage) bus.pose = BED_CAMERA_POSE;
    return bus;
  }, [duoPage]);
  const [seekState, setSeekState] = useState<{ time: number | null; version: number }>({ time: null, version: 0 });
  const projectTimeRef = useRef<number>(0);
  const projectPlayback = useMemo<PreviewPlayback>(
    () => ({ time: 0, duration: importedScene?.duration ?? 0, sceneDuration: importedScene?.duration,
      externalDuration: true, ready: Boolean(importedScene), playing: true }),
    [simsAnim, importedScene]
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

    loadSims4ClothingIndex()
      .then(data => {
        if (!alive) return;
        setClothingIndex(data);
        setExtraPartnerOutfits(buildExtraPartnerOutfits(data, duoPage));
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

  const filteredClips = useMemo(
    () =>
      allClips.filter(
        (c) =>
          (categoryFilter === 'all' || c.category === categoryFilter) &&
          (!presetFavoritesOnly || favorites.has(c.name))
      ),
    [allClips, categoryFilter, presetFavoritesOnly, favorites]
  );

  const presetFavoriteCount = useMemo(
    () => allClips.reduce((count, clip) => count + (favorites.has(clip.name) ? 1 : 0), 0),
    [allClips, favorites]
  );

  const activeClipMeta = useMemo(
    () => allClips.find((c) => c.name === simsAnim) ?? null,
    [allClips, simsAnim]
  );

  const availableCategories = useMemo(() => {
    const set = new Set<Sims4Category>();
    for (const c of allClips) set.add(c.category);
    return (['all', 'idle', 'walk', 'run', 'dance', 'wave', 'talk', 'custom'] as const).filter(
      (cat) => cat === 'all' || set.has(cat)
    );
  }, [allClips]);

  const compareCharacters = useMemo(
    () =>
      COMPARE_CHARACTER_IDS.map((id) => findCharacter(id)).filter(
        (c): c is NonNullable<typeof c> => Boolean(c)
      ),
    []
  );

  const projectChar = useMemo(
    () => findCharacter(projectCharId) ?? CHARACTERS[0],
    [projectCharId]
  );


  const partnerSimsAnim = useMemo(() => {
    if (selectedLoop) return duoPage || showDuoPartner ? selectedLoop.y?.name ?? null : null;
    if (cuddleVariant) return cuddleVariant.controllers.y.clip;
    if (!showDuoPartner) return null;
    return resolveSims4PartnerClip(simsAnim, (name) => catalogState.clipNames.has(name), catalogState.multiActorPairs);
  }, [selectedLoop, cuddleVariant, duoPage, showDuoPartner, simsAnim, catalogState.clipNames, catalogState.multiActorPairs]);

  // Match active a2o_ or object-based a2a_ (e.g. a2a_bed_*) category strictly inside Sims4Comparison
  const activeObjectCategory = useMemo(
    () => importedScene
      ? importedScene.locations.map(location => location === 'DOUBLE_BED' ? 'bed' : location.toLowerCase())
          .find(name => objectsIndex?.categories[name]) ?? null
      : resolveSims4ObjectCategory(simsAnim, catalogClip, objectsIndex),
    [objectsIndex, catalogClip, simsAnim, importedScene]
  );

  const restHeightCm = meta?.restHeightCm ?? loadedInfo?.measuredHeightCm ?? 184.3;
  const selectedRole = simsAnim.endsWith('_y') ? 'y' : 'x';
  const currentClipName = importedScene?.actors[0].clip ?? cuddleVariant?.controllers[selectedRole].clip ?? activeClipMeta?.sourceClip ?? simsAnim;
  const copyCurrentClip = async () => {
    try {
      await navigator.clipboard.writeText(currentClipName);
      setCopyStatus({ clip: currentClipName, success: true });
    } catch {
      setCopyStatus({ clip: currentClipName, success: false });
    }
  };
  const copyCurrentLink = async () => {
    const shareUrl = new URL(buildClipUrl(window.location.href, activeClipKey), window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(shareUrl);
      setLinkCopyStatus({ clip: activeClipKey, success: true });
    } catch {
      setLinkCopyStatus({ clip: activeClipKey, success: false });
    }
  };

  const duoUsesSharedObject = Boolean(importedScene) || cuddle.active || Boolean(activeObjectCategory);
  const isBedDuo = cuddle.active || (activeObjectCategory === 'bed' && simsAnim.startsWith('a2a_bed_'));
  const usesClipPlacement = Boolean(
    !cuddle.active && !isBedDuo && !importedScene && (activeObjectCategory || partnerSimsAnim)
  );
  const usesWorldPlacement = Boolean(
    usesClipPlacement && ((activeObjectCategory && isSims4WorldObject(activeObjectCategory)) || partnerSimsAnim)
  );

  useEffect(() => {
    if (!usesClipPlacement) {
      setClipPlacementState(null);
      return;
    }
    const controller = new AbortController();
    const clipsToLoad = partnerSimsAnim ? [simsAnim, partnerSimsAnim] : [simsAnim];
    Promise.all(
      clipsToLoad.map((name) =>
        fetch(getSims4ClipPlacementUrl(name), { signal: controller.signal }).then((res) => {
          if (!res.ok) throw new Error(`Placement indisponible (${res.status})`);
          return res.json() as Promise<Sims4ClipPlacement>;
        })
      )
    )
      .then(([lead, ...partners]) => {
        if (!controller.signal.aborted) {
          setClipPlacementState({ leadClip: simsAnim, partnerClip: partnerSimsAnim, lead, partners });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setClipPlacementState(null);
      });
    return () => controller.abort();
  }, [usesClipPlacement, simsAnim, partnerSimsAnim]);

  const solvedPlacement = useMemo(() => {
    if (!usesWorldPlacement || !clipPlacementState) return null;
    if (clipPlacementState.leadClip !== simsAnim || clipPlacementState.partnerClip !== partnerSimsAnim) return null;
    const objMeta = objectMetaState?.key === activeObjectCategory ? objectMetaState.meta : null;
    return computeSims4ObjectPlacement(clipPlacementState.lead, objMeta, activeObjectCategory, clipPlacementState.partners);
  }, [usesWorldPlacement, clipPlacementState, simsAnim, partnerSimsAnim, objectMetaState, activeObjectCategory]);

  const contactSurface = isBedDuo && !cuddle.active ? bedSurface : null;
  const bedPlacement = { centerX: 0, leadX: 0, z: 0 };
  if (isBedDuo && !cuddle.active && leadPoseSample) {
    const poses = partnerSimsAnim && partnerPoseSample ? [leadPoseSample, partnerPoseSample] : [leadPoseSample];
    if (poses.every(pose => pose.lying && pose.headZ < 0)) {
      // Move the pair together, preserving the clip's spacing and motion.
      bedPlacement.centerX = -100 * poses.reduce((sum, pose) => sum + pose.pelvisX, 0) / poses.length;
      bedPlacement.z = DOUBLE_BED_PILLOW_Z_CM - 100 * poses.reduce((sum, pose) => sum + pose.headZ, 0) / poses.length;
    }
    if (partnerSimsAnim && partnerPoseSample) {
      const leadX = leadPoseSample.pelvisX * 100;
      const partnerX = partnerPoseSample.pelvisX * 100;
      if (Math.round(leadX) === Math.round(partnerX)) {
        const faceToFace = Math.abs(leadPoseSample.forwardX) > 0.2 && Math.abs(partnerPoseSample.forwardX) > 0.2
          && leadPoseSample.forwardX * partnerPoseSample.forwardX < 0;
        const leadOnRight = faceToFace ? leadPoseSample.forwardX < 0 : simsAnim.endsWith('_y');
        bedPlacement.leadX = leadOnRight ? DOUBLE_BED_SIDE_CM : -DOUBLE_BED_SIDE_CM;
      } else if (simsAnim.startsWith('a2a_bed_cuddle_')) {
        bedPlacement.leadX = partnerX - leadX;
      }
    }
  }
  const solvedDuoPartner = solvedPlacement?.partners[0];
  const hasSolvedDuoOffset = Boolean(
    solvedPlacement &&
    solvedDuoPartner &&
    (Math.hypot(
      solvedDuoPartner.position[0] - solvedPlacement.leadPosition[0],
      solvedDuoPartner.position[2] - solvedPlacement.leadPosition[2]
    ) > 1 || Math.abs(solvedDuoPartner.yaw - solvedPlacement.leadYaw) > 0.01)
  );
  const separateDuo = Boolean(partnerSimsAnim) && !duoUsesSharedObject && !hasSolvedDuoOffset;
  const simsLeadPos: [number, number, number] = importedScene?.actors[0].position ?? (separateDuo
    ? [0, 0, -duoDistanceCm / 2]
    : solvedPlacement
      ? solvedPlacement.leadPosition
      : [bedPlacement.centerX + bedPlacement.leadX, 0, bedPlacement.z]);
  const simsPartnerPos: [number, number, number] = separateDuo
    ? [0, 0, duoDistanceCm / 2]
    : solvedPlacement?.partners[0]
      ? solvedPlacement.partners[0].position
      : [bedPlacement.centerX - bedPlacement.leadX, 0, bedPlacement.z];
  const simsLeadYaw = importedScene?.actors[0].yaw ?? solvedPlacement?.leadYaw ?? 0;
  const simsPartners: ComparisonPartner[] = !partnerSimsAnim ? [] : importedScene
    ? importedScene.actors.slice(1)
    : [{
      id: 'y',
      asset: partnerSimsAnim,
      position: simsPartnerPos,
      yaw: separateDuo ? Math.PI : (solvedPlacement?.partners[0]?.yaw ?? 0),
    }];

  const hasObjectForCatalogClip = useCallback(
    (clip: Sims4CatalogClip) => Boolean(resolveSims4ObjectCategory(clip.name, clip, objectsIndex)),
    [objectsIndex]
  );

  const activeObjectEntry = activeObjectCategory ? objectsIndex?.categories[activeObjectCategory] ?? null : null;
  const visibleObjectKey = showObjects ? (cuddle.active ? 'bed' : activeObjectCategory) : null;
  const activeObjectClip =
    visibleObjectKey && usesClipPlacement && clipPlacementState?.leadClip === simsAnim
      ? (clipPlacementState.lead.objectClip ?? null)
      : null;
  const activePropAttachment =
    visibleObjectKey && usesClipPlacement && clipPlacementState?.leadClip === simsAnim
      ? (clipPlacementState.lead.propAttachment ?? null)
      : null;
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
    if (isBedDuo || importedScene?.locations.includes('DOUBLE_BED')) {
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
  }, [cameraBus, isBedDuo, importedScene]);

  useEffect(() => {
    if (duoPage) resetSyncedCamera();
  }, [duoPage, resetSyncedCamera]);

  const handleSelectSimsAnim = useCallback((name: string) => {
    didExplicitClipSelectRef.current = true;
    setPendingUrlClip(null);
    setMissingUrlClip(null);
    setCatalogClip(null);
    setLeadPoseSample(null);
    setPartnerPoseSample(null);
    setSimsAnim(name);
    setSeekState((prev) => ({ time: 0, version: prev.version + 1 }));
    projectTimeRef.current = 0;
    const mapped = sims4ClipToProjectAnimId(name);
    setProjectAnim(getAnimationDef(mapped) ? mapped : name);
  }, []);

  const handleSelectCatalogClip = useCallback((clip: Sims4CatalogClip) => {
    didExplicitClipSelectRef.current = true;
    setPendingUrlClip(null);
    setMissingUrlClip(null);
    setCatalogClip(clip);
    setLeadPoseSample(null);
    setPartnerPoseSample(null);
    setSimsAnim(clip.name);
    setSeekState((prev) => ({ time: 0, version: prev.version + 1 }));
    projectTimeRef.current = 0;
    setProjectAnim(clip.name);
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
        setSourceMode('catalog');
        setRevealCatalogKey(sims4CatalogClipKey(match.clip));
        if (duoPage) {
          setDuoSource((prev) => (prev !== 'all' && match.clip.source !== prev ? 'all' : prev));
        }
        handleSelectCatalogClip(match.clip);
      } else {
        setSourceMode('preset');
        setCategoryFilter('all');
        setPresetFavoritesOnly(false);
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
    duoPage,
    handleSelectCatalogClip,
    handleSelectSimsAnim,
  ]);

  useEffect(() => {
    if (pendingUrlClip || missingUrlClip || !didExplicitClipSelectRef.current) return;
    const nextUrl = buildClipUrl(window.location.href, activeClipKey);
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [pendingUrlClip, missingUrlClip, activeClipKey]);

  useEffect(() => {
    const onPopState = () => {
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

  const handleDuoSelect = useCallback((loop: Sims4MultiActorLoop) => {
    handleSelectCatalogClip(loop.x);
    setPlaying(autoPlay);
  }, [autoPlay, handleSelectCatalogClip]);

  const handleDuoCategory = (category: string) => {
    setDuoCategory(category);
    if (category === 'all' || selectedLoop?.x.category === category) return;
    const first = sourceDuoLoops.find(loop => loop.x.category === category);
    if (first) handleDuoSelect(first);
  };

  const stepSimsAnim = useCallback(
    (delta: number) => {
      if (duoPage) {
        if (duoLoops.length) {
          const index = selectedLoop ? duoLoops.indexOf(selectedLoop) : -1;
          handleDuoSelect(duoLoops[index < 0 ? (delta > 0 ? 0 : duoLoops.length - 1)
            : (index + delta + duoLoops.length) % duoLoops.length]);
        }
        return;
      }
      if (sourceMode === 'catalog') {
        if (filteredCatalogClips.length === 0) return;
        const index = filteredCatalogClips.findIndex(clip => sims4CatalogClipKey(clip) === activeClipKey);
        const next = index < 0 ? (delta > 0 ? 0 : filteredCatalogClips.length - 1)
          : (index + delta + filteredCatalogClips.length) % filteredCatalogClips.length;
        handleSelectCatalogClip(filteredCatalogClips[next]);
        return;
      }
      const list = filteredClips.length > 0 ? filteredClips : allClips;
      if (list.length === 0) return;
      const idx = list.findIndex((c) => c.name === simsAnim);
      const nextIdx = (idx + delta + list.length) % list.length;
      handleSelectSimsAnim(list[nextIdx].name);
    },
    [duoPage, selectedLoop, duoLoops, handleDuoSelect, sourceMode, filteredCatalogClips, filteredClips, allClips, activeClipKey, simsAnim, handleSelectCatalogClip, handleSelectSimsAnim]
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
  const activeLaraClothing = nudeMode ? NUDE_MODEL_CLOTHING : laraClothing;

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

  const resolvedPartnerActors = useMemo<ResolvedSims4Actor[]>(() => {
    const distinctSimsGlbs = [
      SIMS4_LARA_GLB_PATH,
      SIMS4_LUCIA_GLB_PATH,
      ...SIMS4_REAL_VARIANTS.slice(1).map(v => v.glbPath),
    ];
    return simsPartners.map((actor, index) => {
      const variant = SIMS4_REAL_VARIANTS[(index + 1) % SIMS4_REAL_VARIANTS.length];
      const dressedOutfit = index === 0
        ? partnerOutfit
        : (extraPartnerOutfits[index % extraPartnerOutfits.length] ?? partnerOutfit);
      const outfit = nudeMode
        ? (clothingIndex && dressedOutfit
            ? buildNudeSims4Outfit(clothingIndex, dressedOutfit.hairIdx)
            : activeSimsOutfit)
        : dressedOutfit;
      const sourceKind: ResolvedSims4Actor['sourceKind'] = nudeMode
        ? 'nude'
        : index === 0 && !customPartnerOutfit
          ? 'default'
          : 'random';
      const glbPath = outfit
        ? getSims4CacheOutfitUrl(variant.id, outfit)
        : distinctSimsGlbs[index % distinctSimsGlbs.length];
      return {
        actorIndex: index + 1,
        label: `Sim ${index + 2}`,
        roleLabel: `Partenaire ${index + 1}`,
        variant,
        heightCm: restHeightCm * variant.heightRatio,
        outfit,
        sourceKind,
        glbPath,
        clipName: actor.asset ?? null,
      };
    });
  }, [simsPartners, nudeMode, clothingIndex, activeSimsOutfit, partnerOutfit, extraPartnerOutfits, customPartnerOutfit, restHeightCm]);

  const resolvedSimsActors = useMemo<ResolvedSims4Actor[]>(() => {
    const leadVariant = SIMS4_REAL_VARIANTS[0];
    const leadActor: ResolvedSims4Actor = {
      actorIndex: 0,
      label: 'Sim 1',
      roleLabel: 'Lead',
      variant: leadVariant,
      heightCm: restHeightCm * leadVariant.heightRatio,
      outfit: activeSimsOutfit,
      sourceKind: nudeMode ? 'nude' : customOutfit ? 'random' : 'default',
      glbPath: activeSimsOutfit ? getSims4CacheOutfitUrl(leadVariant.id, activeSimsOutfit) : leadVariant.glbPath,
      clipName: simsAnim || null,
    };
    return [leadActor, ...resolvedPartnerActors];
  }, [restHeightCm, activeSimsOutfit, nudeMode, customOutfit, simsAnim, resolvedPartnerActors]);

  const randomizeSims4Outfit = useCallback(() => {
    setNudeMode(false);
    setLaraOutfitCustomized(true);
    setLaraClothing((prev) => pickRandomModelClothing(prev, duoPage));
    if (!clothingIndex) return;
    const outfitX = pickRandomSims4Outfit(clothingIndex, duoPage);
    const outfitY = pickRandomSims4Outfit(clothingIndex, duoPage);
    if (outfitX) setCustomOutfit(outfitX);
    if (outfitY) setCustomPartnerOutfit(outfitY);
    setExtraPartnerOutfits(buildExtraPartnerOutfits(clothingIndex, duoPage));
  }, [clothingIndex, duoPage]);

  const randomizeSingleSims4Actor = useCallback((actorIndex: number) => {
    if (!clothingIndex) return;
    setNudeMode(false);
    const next = pickRandomSims4Outfit(clothingIndex, duoPage);
    if (!next) return;
    if (actorIndex === 0) {
      setCustomOutfit(next);
    } else if (actorIndex === 1) {
      setCustomPartnerOutfit(next);
    } else {
      setExtraPartnerOutfits(prev => {
        const list = prev.length > 0 ? prev : buildExtraPartnerOutfits(clothingIndex, duoPage);
        const slot = (actorIndex - 1) % list.length;
        return list.map((item, i) => (i === slot ? next : item));
      });
    }
  }, [clothingIndex, duoPage]);

  const pickRandomSimsAnim = useCallback(() => {
    if (duoPage) {
      if (duoLoops.length) handleDuoSelect(duoLoops[Math.floor(Math.random() * duoLoops.length)]);
      return;
    }
    if (sourceMode === 'catalog') {
      if (filteredCatalogClips.length > 0) {
        handleSelectCatalogClip(filteredCatalogClips[Math.floor(Math.random() * filteredCatalogClips.length)]);
      }
      return;
    }
    const list = filteredClips.length > 0 ? filteredClips : allClips;
    if (list.length === 0) return;
    const pick = list[Math.floor(Math.random() * list.length)];
    handleSelectSimsAnim(pick.name);
  }, [duoPage, duoLoops, handleDuoSelect, sourceMode, filteredCatalogClips, filteredClips, allClips, handleSelectCatalogClip, handleSelectSimsAnim]);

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
        toggleFavorite(activeClipKey);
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
      if (k === 'o' || k === 'p' || event.code === 'Numpad5') {
        event.preventDefault();
        if (event.code === 'Numpad5') {
          setProjection((prev) => (prev === 'ortho' ? 'persp' : 'ortho'));
        } else {
          const requested: CameraProjection = k === 'o' ? 'ortho' : 'persp';
          setProjection((prev) => (prev === requested ? (requested === 'ortho' ? 'persp' : 'ortho') : requested));
        }
        return;
      }
      if (k === 'k') {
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
  }, [duoPage, stepSimsAnim, handleSeek, pickRandomSimsAnim, toggleFavorite, activeClipKey, randomizeSims4Outfit, resetSyncedCamera, setSyncedViewAngle]);

  const activeStylizedLara = useMemo(
    () => STYLIZED_LARA_CHARACTERS.find((c) => c.id === stylizedLaraAurigId) ?? STYLIZED_LARA_CHARACTERS[0],
    [stylizedLaraAurigId]
  );

  const stepStylizedLaraAurig = useCallback((delta: number) => {
    const idx = STYLIZED_LARA_CHARACTERS.findIndex((c) => c.id === activeStylizedLara.id);
    const next = STYLIZED_LARA_CHARACTERS[(idx + delta + STYLIZED_LARA_CHARACTERS.length) % STYLIZED_LARA_CHARACTERS.length];
    if (next) setStylizedLaraAurigId(next.id);
  }, [activeStylizedLara.id]);

  const renderRealVariant = (
    selection: (typeof SIMS4_REAL_VARIANTS)[number] | SimsPresetId | 'native' | 'mannequin' | 'astra' | CharacterConfig
  ) => {
    const dynamicChar = typeof selection === 'object' && 'path' in selection ? selection : undefined;
    const studioSkin = selection === 'native' || selection === 'mannequin' ? selection : undefined;
    const studioModel = dynamicChar
      ?? (selection === 'astra' ? LARA_ASTRA
        : studioSkin ? CHARACTERS.find(model => model.id === studioSkin)!
        : undefined);
    const usesStudioCharacter = Boolean(dynamicChar) || selection === 'astra';
    const isStudioPartnerCard = Boolean(dynamicChar) || selection === 'mannequin' || selection === 'native' || selection === 'astra';
    const partnerPool = STYLIZED_LARA_CHARACTERS.filter((c) => !c.id.endsWith('_bisa'));
    const dynamicPartnerAt = (index: number) => dynamicChar
      ? partnerPool[(partnerPool.findIndex((c) => c.id === dynamicChar.id) + 1 + index) % partnerPool.length]
      : isStudioPartnerCard
        ? partnerPool[index % partnerPool.length]
        : undefined;
    const firstDynamicPartner = simsPartners.length > 0 ? dynamicPartnerAt(0) : undefined;
    const studioTitle = dynamicChar
      ? (firstDynamicPartner
          ? `${dynamicChar.emoji} ${dynamicChar.name} × ${firstDynamicPartner.emoji} ${firstDynamicPartner.name} · auRig`
          : `${dynamicChar.emoji} ${dynamicChar.name} · auRig`)
      : selection === 'astra' ? 'Lara GPT · auRig'
      : selection === 'native' ? 'Lara Native · auRig'
      : firstDynamicPartner
        ? `Mannequin Studio × ${firstDynamicPartner.emoji} ${firstDynamicPartner.name} · auRig`
        : 'Mannequin Studio · auRig';
    const preset = typeof selection === 'string' && isSimsPresetId(selection) ? SIMS_PRESETS[selection] : undefined;
    const presetGlbPath = preset && !nudeMode && 'dressedGlbPath' in preset ? preset.dressedGlbPath : preset?.glbPath;
    const presetDetails = preset && !nudeMode && 'dressedDetails' in preset ? preset.dressedDetails : preset?.details;
    const variant = typeof selection === 'string' || 'path' in selection ? SIMS4_REAL_VARIANTS[0] : selection;
    const variantHeightCm = preset?.height ?? restHeightCm * variant.heightRatio;
    const activeGlbPath = usesStudioCharacter ? SIMS4_REAL_VARIANTS[0].glbPath : studioModel ? `/${studioModel.path}`
      : presetGlbPath ?? (activeSimsOutfit ? getSims4CacheOutfitUrl(variant.id, activeSimsOutfit) : variant.glbPath);
    const outfitLabel = presetDetails ?? activeSimsOutfit?.mainName ?? variant.fileName;
    const studioCharacterOutfit: PreviewOutfit = isStudioPartnerCard
      ? (nudeMode
          ? { ...NUDE_MODEL_CLOTHING, characterWireframe: wireframe }
          : laraOutfitCustomized
            ? { ...activeLaraClothing, characterWireframe: wireframe, laraPistols: false, accessories: false }
            : { ...STYLIZED_SIGNATURE_OUTFIT, characterWireframe: wireframe })
      : { ...activeLaraClothing, characterWireframe: wireframe, laraPistols: false, accessories: false };
    return (
      <ComparisonCard
        key={dynamicChar ? `aurig-${dynamicChar.id}` : typeof selection === 'string' ? selection : variant.id}
        id={selection === 'dinatih' ? selection : undefined}
        title={studioModel ? studioTitle : preset?.title ?? variant.title}
        badge={preset || studioModel ? "auRig" : variant.badge}
        badgeClass={preset || studioModel ? undefined : variant.badgeClass}
        footer={studioModel ? `${studioModel.height} cm · proportions Studio` : `${variantHeightCm.toFixed(1)} cm · ${outfitLabel}`}
        cameraBus={cameraBus}
        projection={projection}
        showSkeleton={showSkeleton}
        selectedBone={selectedBone}
        onSelectBone={setSelectedBone}
        showRuler={showRuler}
        rulerTargetHeightCm={preset?.height ?? projectChar.height}
        rulerSimsHeightCm={restHeightCm}
      >
        <ComparisonActors aurig cuddleActive={cuddle.active} cuddle={cuddle.interaction} wireframe={wireframe} showBed={showObjects}>
          {register => <>
            <Sims4BedSupport surface={contactSurface}>
              <Sims4ReferenceCharacter
                glbPath={activeGlbPath}
                studioSkin={studioSkin}
                renderStudioSkin={usesStudioCharacter && studioModel ? reg => (
                  <Character
                    key={studioModel.id}
                    {...getStudioCharacterProps(studioModel)}
                    instanceId={`sims4-aurig-${studioModel.id}`}
                    previewRig={reg}
                    previewOutfit={studioCharacterOutfit}
                  />
                ) : undefined}
                studioHeightCm={studioModel ? studioModel.height : undefined}
                scale={preset?.scale}
                onError={preset || studioModel ? setLoadError : undefined}
                animationName={register ? null : simsAnim}
                previewRig={register?.x}
                playing={playing}
                speed={speed}
                seekTime={seekState.time}
                seekVersion={seekState.version}
                rotationY={simsLeadYaw}
                position={simsLeadPos}
                wireframe={wireframe}
                showSkeleton={showSkeleton}
                breastPhysics={breastPhysics && (preset?.breastPhysics ?? true)}
                breastIntensity={variant.breastIntensity}
                previewPlayback={projectPlayback}
              />
            </Sims4BedSupport>
            {simsPartners.map((actor, index) => {
              const dynamicPartner = dynamicPartnerAt(index);
              const resolvedPartner = resolvedPartnerActors[index];
              const actorGlbPath = dynamicPartner
                ? SIMS4_REAL_VARIANTS[0].glbPath
                : resolvedPartner.glbPath;
              return (
                <Sims4BedSupport key={actor.id} surface={contactSurface}>
                  <Sims4ReferenceCharacter
                    glbPath={actorGlbPath}
                    renderStudioSkin={dynamicPartner ? reg => (
                      <Character
                        key={dynamicPartner.id}
                        {...getStudioCharacterProps(dynamicPartner)}
                        instanceId={`sims4-aurig-${dynamicPartner.id}-partner-${actor.id}`}
                        previewRig={reg}
                        previewOutfit={studioCharacterOutfit}
                      />
                    ) : undefined}
                    studioHeightCm={dynamicPartner ? dynamicPartner.height : undefined}
                    animationName={register && index === 0 ? null : actor.asset}
                    previewRig={index === 0 ? register?.y : undefined}
                    playing={playing}
                    speed={speed}
                    seekTime={seekState.time}
                    seekVersion={seekState.version}
                    position={actor.position}
                    rotationY={actor.yaw}
                    wireframe={wireframe}
                    showSkeleton={showSkeleton}
                    breastPhysics={breastPhysics}
                    breastIntensity={1}
                    previewPlayback={projectPlayback}
                  />
                </Sims4BedSupport>
              );
            })}
            {!cuddle.active && visibleObjectKey && (
              <Sims4ObjectProp
                objectKey={visibleObjectKey}
                objectClip={activeObjectClip}
                propAttachment={activePropAttachment}
                previewPlayback={projectPlayback}
                worldPosition={solvedPlacement?.objectPosition}
                worldQuaternion={solvedPlacement?.objectQuaternion}
                wireframe={wireframe}
              />
            )}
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

      <header className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2 flex-shrink-0">
        <div className="d-flex flex-wrap align-items-baseline gap-2">
          <h1 className="h5 mb-0">
            <i className="bi bi-diamond-fill text-success me-2" aria-hidden="true" />
            Les Sims 4 · {debugControls ? 'Astra · Duo IK' : duoPage ? 'Comparateur multi-acteurs' : 'Comparateur 3D'}
          </h1>
          <span className="text-secondary small d-none d-xl-inline">
            Caméras liées · 1 unité = 1 cm · Y-up · face +Z
          </span>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <a className="btn btn-sm btn-outline-primary" href="/create-sims-styles.html">Create Sims’ Styles</a>
          <a className="btn btn-sm btn-outline-primary" href={duoPage ? "/sims4-comparison.html" : "/sims4-duo-astra.html"}>
            {duoPage ? 'Comparer par clip' : 'Scènes multi-acteurs'}
          </a>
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
              {importedScene && <div className="small">
                {importedScene.actors.map(actor => <div key={actor.id}>Acteur {actor.id} · {actor.clip}</div>)}
                {importedScene.duration.toFixed(2)} s · {importedScene.locations.join(', ')}
                {(importedScene.objectClip || importedScene.props.length > 0) && ' · Pistes d’objet et accessoires à résoudre'}
              </div>}
              {duoPage ? (
                catalogState.error || catalogState.loading
                  ? <span role="status">{catalogState.error ?? 'Chargement des boucles…'}</span>
                  : <>
                    <Sims4SourceFilter sources={duoSources} value={duoSource} onChange={source => {
                      setDuoSource(source);
                      setDuoCategory('all');
                    }} />
                    <Sims4DuoPicker loops={duoLoops} categories={duoCategories} category={duoCategory}
                      activeClipKey={activeClipKey} onCategory={handleDuoCategory} onSelect={handleDuoSelect} />
                  </>
              ) : <>
              <div className="btn-group btn-group-sm w-100" role="group" aria-label="Source Sims 4">
                <button
                  type="button"
                  className={`btn ${sourceMode === 'preset' ? 'btn-primary' : 'btn-outline-primary'}`}
                  onClick={() => {
                    setSourceMode('preset');
                    if (sourceMode === 'catalog') handleSelectSimsAnim(allClips[0]?.name ?? 'idle_standing');
                  }}
                >
                  Lot essentiel ({allClips.length || 15})
                </button>
                <button
                  type="button"
                  className={`btn ${sourceMode === 'catalog' ? 'btn-primary' : 'btn-outline-primary'}`}
                  onClick={() => setSourceMode('catalog')}
                >
                  Catalogue complet ({(catalogState.clips.length + importedClips.length).toLocaleString('fr-FR')} adultes)
                </button>
              </div>

              {sourceMode === 'preset' ? (
                <>
                  <div className="d-flex flex-wrap gap-1 align-items-center">
                    {availableCategories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={`btn btn-sm ${categoryFilter === cat ? 'btn-success' : 'btn-outline-secondary'}`}
                        onClick={() => {
                          setCategoryFilter(cat);
                          if (cat !== 'all') {
                            const firstInCat = allClips.find((c) => c.category === cat && (!presetFavoritesOnly || favorites.has(c.name)));
                            if (firstInCat) handleSelectSimsAnim(firstInCat.name);
                          }
                        }}
                      >
                        {SIMS4_CATEGORY_LABELS[cat]}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`btn btn-sm ${presetFavoritesOnly ? 'btn-warning text-dark' : 'btn-outline-secondary'}`}
                      aria-pressed={presetFavoritesOnly}
                      onClick={() => {
                        const next = !presetFavoritesOnly;
                        setPresetFavoritesOnly(next);
                        if (next) {
                          const firstFav = allClips.find(
                            (c) => (categoryFilter === 'all' || c.category === categoryFilter) && favorites.has(c.name)
                          );
                          if (firstFav) handleSelectSimsAnim(firstFav.name);
                        }
                      }}
                      title="Afficher uniquement les animations favorites"
                    >
                      <i
                        className={`bi ${presetFavoritesOnly ? 'bi-star-fill' : 'bi-star text-warning'} me-1`}
                        aria-hidden="true"
                      />
                      Favoris ({presetFavoriteCount})
                    </button>
                  </div>
                  <div className="input-group input-group-sm">
                    <button
                      type="button"
                      className="btn btn-outline-secondary"
                      onClick={() => stepSimsAnim(-1)}
                      title="Animation précédente (←)"
                    >
                      <i className="bi bi-chevron-left" aria-hidden="true" />
                    </button>
                    <select
                      aria-label="Animation Sims 4"
                      className="form-select form-select-sm"
                      value={filteredClips.some((c) => c.name === simsAnim) ? simsAnim : ''}
                      disabled={filteredClips.length === 0}
                      onChange={(e) => handleSelectSimsAnim(e.target.value)}
                    >
                      {filteredClips.length === 0 && (
                        <option value="" disabled>
                          Aucune animation favorite
                        </option>
                      )}
                      {filteredClips.map((c) => (
                        <option key={c.name} value={c.name}>
                          {favorites.has(c.name) ? `★ ${c.label}` : c.label} ({c.duration.toFixed(2)} s)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-outline-secondary"
                      onClick={() => stepSimsAnim(1)}
                      title="Animation suivante (→)"
                    >
                      <i className="bi bi-chevron-right" aria-hidden="true" />
                    </button>
                  </div>
                </>
              ) : (
                <Sims4CatalogPanel
                  compact
                  initialPrefix="all"
                  importedClips={importedClips}
                  listMaxHeight="32vh"
                  activeClipKey={activeClipKey}
                  revealClipKey={revealCatalogKey}
                  hasObjectForClip={hasObjectForCatalogClip}
                  onSelectClip={handleSelectCatalogClip}
                  onFilteredClipsChange={setFilteredCatalogClips}
                />
              )}
              </>}
            </div>
          </section>

          <section className="card">
            <div className="card-body p-2 p-lg-3 d-flex flex-column gap-2">
              <div>
                <label className="form-label small mb-1 fw-semibold" htmlFor="sims4-current-clip">{duoPage ? 'Boucle en cours' : 'Animation en cours'}</label>
                <div className="input-group input-group-sm">
                  <input id="sims4-current-clip" className="form-control font-monospace" readOnly
                    value={currentClipName} onFocus={event => event.currentTarget.select()} />
                  <Sims4FavoriteButton
                    active={isCurrentFavorite}
                    shortcut="F"
                    onToggle={() => toggleFavorite(activeClipKey)}
                  />
                  <button type="button" className="btn btn-outline-secondary" onClick={copyCurrentClip}>
                    {copyStatus?.clip === currentClipName && copyStatus.success ? 'Copié' : 'Copier'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    onClick={copyCurrentLink}
                    title="Copier le lien direct vers cette animation (?clip=…)"
                  >
                    <i className="bi bi-link-45deg me-1" aria-hidden="true" />
                    {linkCopyStatus?.clip === activeClipKey && linkCopyStatus.success ? 'Lien copié' : 'Lien'}
                  </button>
                </div>
                <div className="small text-secondary mt-1 d-flex flex-column gap-1">
                  <div className="font-monospace text-truncate" title={catalogClip?.displayName ?? activeClipMeta?.label ?? currentClipName}>
                    {catalogClip?.displayName ?? activeClipMeta?.label ?? currentClipName}
                    {catalogClip?.displayName && catalogClip.displayName !== catalogClip.name ? ` (${catalogClip.name})` : ''}
                  </div>
                  <div className="d-flex flex-wrap gap-1 align-items-center">
                    {catalogClip && (
                      <>
                        <span className="badge text-bg-secondary">{catalogClip.source}</span>
                        <span className="badge text-bg-light text-dark border">{catalogClip.prefix}</span>
                        <span className="badge text-bg-secondary">{catalogClip.category}</span>
                        <span className="badge text-bg-dark font-monospace">
                          {catalogClip.duration.toFixed(2)} s · {catalogClip.ticks} ticks
                        </span>
                      </>
                    )}
                    {!catalogClip && activeClipMeta && (
                      <>
                        <span className="badge text-bg-secondary">Lot essentiel</span>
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
                  <label className="form-label small mb-1 fw-semibold">Personnage du studio</label>
                  <select
                    className="form-select form-select-sm"
                    value={projectCharId}
                    onChange={(e) => setProjectCharId(e.target.value)}
                  >
                    {compareCharacters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.emoji} {c.name} ({c.height} cm)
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

              <div>
                <label className="form-label small mb-1 fw-semibold" htmlFor="stylized-lara-aurig">
                  Variante Lara auRig ({STYLIZED_LARA_CHARACTERS.length})
                </label>
                <div className="input-group input-group-sm">
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    title="Variante Lara auRig précédente"
                    onClick={() => stepStylizedLaraAurig(-1)}
                  >
                    <i className="bi bi-chevron-left" aria-hidden="true" />
                  </button>
                  <select
                    id="stylized-lara-aurig"
                    className="form-select form-select-sm"
                    value={activeStylizedLara.id}
                    onChange={(e) => setStylizedLaraAurigId(e.target.value)}
                  >
                    {STYLIZED_LARA_CHARACTERS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.emoji} {c.name} ({c.height} cm)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    title="Variante Lara auRig suivante"
                    onClick={() => stepStylizedLaraAurig(1)}
                  >
                    <i className="bi bi-chevron-right" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="d-flex align-items-center gap-2 pt-1">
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

              {cuddle.active && debugControls && <fieldset className="d-flex flex-wrap gap-2 small">
                <legend className="small fw-semibold mb-0">Diagnostic Cuddle</legend>{debugControls}
              </fieldset>}
              {cuddle.active && (
                <div className="d-flex flex-wrap align-items-center gap-2 small" aria-label="Interaction Cuddle">
                  {!duoPage && <>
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
                  {cuddleVariant && (!duoPage || cuddleVariant.bedTrack.status !== 'available') && (
                    <span role="status" className="text-secondary">
                      {!duoPage && <>{cuddlePlayer.state} · {cuddleVariant.controllers.x.clip}</>}
                      {cuddleVariant.bedTrack.status !== 'available' && (duoPage ? 'Bed track unavailable' : ' · Bed track unavailable')}
                    </span>
                  )}
                  {cuddleVariant && cuddleVariant.bedTrack.status !== 'available' && (
                    <span className="text-secondary">Placement de prévisualisation sur le matelas</span>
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
                  title="Extraire et afficher l’objet Sims 4 associé aux animations a2o_ (uniquement dans ce comparateur)"
                >
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={showObjects}
                    onChange={(e) => setShowObjects(e.target.checked)}
                  />
                  Objets Sims 4
                </label>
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
                {!duoPage && <>
                  <label className="form-check-label d-inline-flex align-items-center gap-1">
                    <input
                      type="checkbox"
                      className="form-check-input mt-0"
                      checked={breastPhysics}
                      onChange={(e) => setBreastPhysics(e.target.checked)}
                    />
                    Poitrine riggée
                  </label>
                  <label className="form-check-label d-inline-flex align-items-center gap-1" title="Afficher les partenaires des animations à plusieurs">
                    <input
                      type="checkbox"
                      className="form-check-input mt-0"
                      checked={cuddle.active || showDuoPartner}
                      disabled={cuddle.active}
                      onChange={(e) => setShowDuoPartner(e.target.checked)}
                    />
                    Multi-acteurs (a2a_)
                  </label>
                </>}
                <label className="form-check-label d-inline-flex align-items-center gap-1" title="Afficher les squelettes (K)">
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={showSkeleton}
                    onChange={(e) => setShowSkeleton(e.target.checked)}
                  />
                  Squelettes (K)
                </label>
                <label className="form-check-label d-inline-flex align-items-center gap-1">
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={wireframe}
                    onChange={(e) => setWireframe(e.target.checked)}
                  />
                  Filaire
                </label>
                {!duoPage && (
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
                  {(customOutfit || customPartnerOutfit || laraOutfitCustomized) && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary"
                      onClick={() => {
                        setCustomOutfit(null);
                        setCustomPartnerOutfit(null);
                        setLaraOutfitCustomized(false);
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
                duoPage={duoPage}
                onRandomizeActor={randomizeSingleSims4Actor}
              />

              {partnerSimsAnim && !importedScene && !(duoPage && duoUsesSharedObject) && (
                <div className="pt-2 border-top">
                  <label className="form-label small mb-1 fw-semibold d-flex justify-content-between">
                    <span>Écart duo</span>
                    <span className="font-monospace">{duoDistanceCm} cm</span>
                  </label>
                  <input
                    aria-label="Distance entre partenaires"
                    type="range"
                    className="form-range mb-0"
                    min={25}
                    max={150}
                    step={5}
                    value={duoDistanceCm}
                    onChange={(e) => setDuoDistanceCm(Number(e.target.value))}
                  />
                </div>
              )}
            </div>
          </section>

          <footer className="small text-secondary d-none d-lg-block">
            Raccourcis : <kbd>O</kbd>/<kbd>P</kbd> Ortho/Persp · <kbd>D</kbd> anim aléat. · <kbd>F</kbd> favori · <kbd>R</kbd>/<kbd>Alt+R</kbd> tenue · <kbd>X</kbd>/<kbd>Alt+X</kbd> nu · <kbd>Espace</kbd> pause · <kbd>←</kbd>/<kbd>→</kbd> clip · <kbd>0</kbd> début · <kbd>K</kbd> os · <kbd>W</kbd> filaire · <kbd>1</kbd>–<kbd>4</kbd> vues · <kbd>H</kbd> recadrer
          </footer>
        </aside>

        {/* Colonne droite : cartes synchronisées (ligne haute + 2 modèles MHA dessous) */}
        <section className="col-12 col-lg-7 col-xl-8 d-flex flex-row align-items-start gap-2 sims4-stage">
          <div className="sims4-stage-main d-flex flex-column gap-2">
          {objectStatus.error && (
            <div className="alert alert-secondary py-1 px-2 small mb-0">
              Objet Sims 4 indisponible : {objectStatus.error}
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
              showSkeleton={showSkeleton}
              selectedBone={selectedBone}
              onSelectBone={setSelectedBone}
              showRuler={showRuler}
              rulerTargetHeightCm={projectChar.height}
              rulerSimsHeightCm={restHeightCm}
            >
              <ComparisonActors aurig fitBed cuddleActive={cuddle.active} cuddle={cuddle.interaction} wireframe={wireframe} showBed={showObjects}>
                {register => <>
                  <Sims4BedSupport surface={contactSurface}>
                    <Sims4ReferenceCharacter
                      glbPath={SIMS4_GLB_PATH}
                      animationName={register ? null : simsAnim}
                      previewRig={register?.x}
                      playing={playing}
                      speed={speed}
                      seekTime={seekState.time}
                      seekVersion={seekState.version}
                      rotationY={simsLeadYaw}
                      position={simsLeadPos}
                      wireframe={wireframe}
                      showSkeleton={showSkeleton}
                      breastPhysics={false}
                      previewPlayback={projectPlayback}
                      onClipDuration={(name, duration) => {
                        if (name !== simsAnim || importedScene) return;
                        projectPlayback.duration = duration;
                        projectPlayback.ready = duration > 0;
                      }}
                      onLoaded={(info) => {
                        setLoadedInfo(info);
                        setLoadError(null);
                      }}
                      onClipLoading={setClipLoading}
                      onPoseSample={setLeadPoseSample}
                      onError={setLoadError}
                    />
                  </Sims4BedSupport>
                  {simsPartners.map((actor, index) => (
                    <Sims4BedSupport key={actor.id} surface={contactSurface}>
                      <Sims4ReferenceCharacter
                        glbPath={SIMS4_GLB_PATH}
                        redMannequin
                        animationName={register && index === 0 ? null : actor.asset}
                        previewRig={index === 0 ? register?.y : undefined}
                        playing={playing}
                        speed={speed}
                        seekTime={seekState.time}
                        seekVersion={seekState.version}
                        position={actor.position}
                        rotationY={actor.yaw}
                        wireframe={wireframe}
                        showSkeleton={showSkeleton}
                        breastPhysics={false}
                        previewPlayback={projectPlayback}
                        onPoseSample={index === 0 ? setPartnerPoseSample : undefined}
                        onError={setLoadError}
                      />
                    </Sims4BedSupport>
                  ))}
                  {!cuddle.active && visibleObjectKey && (
                    <Sims4ObjectProp
                      objectKey={visibleObjectKey}
                      objectClip={activeObjectClip}
                      propAttachment={activePropAttachment}
                      previewPlayback={projectPlayback}
                      worldPosition={solvedPlacement?.objectPosition}
                      worldQuaternion={solvedPlacement?.objectQuaternion}
                      wireframe={wireframe}
                      onStatus={setObjectStatus}
                      onLoaded={(group) => {
                        setObjectMetaState({ key: visibleObjectKey, meta: (group.userData ?? {}) as Sims4ObjectMeta });
                        if (visibleObjectKey === 'bed') setBedSurface(makeSims4BedSurface(group));
                      }}
                    />
                  )}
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


            {renderRealVariant(SIMS4_REAL_VARIANTS[0])}

            {!duoPage && renderRealVariant('lara')}
            {!duoPage && renderRealVariant('lucia')}
            {renderRealVariant('native')}
            {renderRealVariant('mannequin')}
            {renderRealVariant('astra')}
            {activeStylizedLara && renderRealVariant(activeStylizedLara)}

            {duoPage && simsPartners.length > 0 && [false, true].map(mixed => {
              const native = CHARACTERS[0];
              const variant = SIMS4_REAL_VARIANTS[0];
              const outfit = nudeMode
                ? (clothingIndex && partnerOutfit
                    ? buildNudeSims4Outfit(clothingIndex, partnerOutfit.hairIdx)
                    : activeSimsOutfit)
                : partnerOutfit;
              const simsX = activeSimsOutfit ? getSims4CacheOutfitUrl(variant.id, activeSimsOutfit) : variant.glbPath;
              const simsY = outfit ? getSims4CacheOutfitUrl(variant.id, outfit) : variant.glbPath;
              return (
                <ComparisonCard
                  key={String(mixed)}
                  title={mixed ? 'Lara Native × Sims 4 Standard' : 'Sims 4 Standard × Sims 4 Standard'}
                  badge={mixed ? 'Native + auRig' : 'Native rig ×2'}
                  footer={mixed ? 'X · Lara Native / Y · Sims 4 auRig' : 'X / Y · maillages Sims 4 sur le squelette Native'}
                  cameraBus={cameraBus}
                  projection={projection}
                  showSkeleton={showSkeleton}
                  selectedBone={selectedBone}
                  onSelectBone={setSelectedBone}
                  showRuler={false}
                  rulerTargetHeightCm={native.height}
                  rulerSimsHeightCm={restHeightCm}
                >
                  <StudioCardBody
                    model={native}
                    instanceId={mixed ? 'sims4-duo-mixed' : 'sims4-duo-native-skins'}
                    characterAnim={projectAnim}
                    playback={projectPlayback}
                    wireframe={wireframe}
                    clothing={activeLaraClothing}
                    partnerModel={mixed ? null : native}
                    partners={simsPartners}
                    leadPosition={simsLeadPos}
                    leadYaw={simsLeadYaw}
                    simsSkins={mixed ? undefined : { x: simsX, y: simsY }}
                    simsPartner={mixed ? {
                      glbPath: simsY,
                      playing, speed, seekTime: seekState.time, seekVersion: seekState.version, showSkeleton: false,
                    } : undefined}
                    bedSurface={contactSurface}
                    cuddleActive={cuddle.active}
                    cuddle={cuddle.interaction}
                    objectKey={visibleObjectKey}
                    objectClip={activeObjectClip}
                    propAttachment={activePropAttachment}
                    objectPosition={solvedPlacement?.objectPosition}
                    objectQuaternion={solvedPlacement?.objectQuaternion}
                    fightCloudStyle={activeFightCloudStyle}
                    fightCloudCenter={fightCloudCenter}
                  />
                </ComparisonCard>
              );
            })}
            {showExtraCards && SIMS4_REAL_VARIANTS.slice(1).map(renderRealVariant)}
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
                  {label}
                </button>
              ))}
              <button type="button" className="btn btn-sm btn-outline-secondary" title="Recadrer (H)" onClick={resetSyncedCamera}>
                Recadrer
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
                title="Orthographique (O)"
                onClick={() => setProjection('ortho')}
              >
                Ortho
              </button>
            </div>
            <div className="d-grid gap-1 border-top pt-2">
              <button type="button" className="btn btn-sm btn-warning text-dark fw-semibold" title="Animation aléatoire (D)" onClick={pickRandomSimsAnim}>
                <i className="bi bi-shuffle me-1" aria-hidden="true" />
                Anim <kbd className="small">D</kbd>
              </button>
              <button
                type="button"
                className={`btn btn-sm ${isCurrentFavorite ? 'btn-warning text-dark fw-semibold' : 'btn-outline-secondary'}`}
                aria-pressed={isCurrentFavorite}
                title={isCurrentFavorite ? 'Retirer des favoris (F)' : 'Ajouter aux favoris (F)'}
                onClick={() => toggleFavorite(activeClipKey)}
              >
                <i className={`bi ${isCurrentFavorite ? 'bi-star-fill' : 'bi-star text-warning'} me-1`} aria-hidden="true" />
                Favori <kbd className="small">F</kbd>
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
              {(customOutfit || customPartnerOutfit || laraOutfitCustomized) && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  title="Revenir à la tenue par défaut"
                  onClick={() => {
                    setCustomOutfit(null);
                    setCustomPartnerOutfit(null);
                    setLaraOutfitCustomized(false);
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
              {(clipLoading || objectStatus.loading) && (
                <span className="badge text-bg-info text-wrap">
                  {objectStatus.loading ? 'Extraction objet Sims 4…' : 'Conversion Sims 4…'}
                </span>
              )}
              {activeObjectEntry && (
                <span className="badge text-bg-primary font-monospace text-wrap" title="Objet Sims 4 chargé uniquement ici">
                  Objet : {activeObjectEntry.name}
                </span>
              )}
              {simsPartners.length > 0 && (
                <span className="badge text-bg-danger font-monospace text-wrap">
                  {importedScene ? `${simsPartners.length + 1} personnages` : `Multi · ↔ ${partnerSimsAnim}`}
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
