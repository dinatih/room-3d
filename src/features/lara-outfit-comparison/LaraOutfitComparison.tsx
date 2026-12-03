import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls, Grid, PerspectiveCamera, OrthographicCamera } from '@react-three/drei';
import type * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { WIGS_ITEMS } from '../inventory/inventoryData';
import type { LaraTopId, LaraBottomId } from '../scene/character/laraOutfits';
import { Character } from '../scene/character/Character';
import { CharacterRuntimeProvider } from '../scene/character/CharacterRuntimeProvider';
import type { PreviewOutfit, PreviewPlayback } from '../scene/character/characterTypes';
import { NavigationEnabledContext } from '../scene/ai/navigation/NavigationContext';
import { LARA_TOP_SPECS, LARA_BOTTOM_SPECS, LARA_HOODIE_ZIP_OPTIONS, isOnePieceTop } from '../scene/character/laraOutfits';
import { HAIR_COLORS } from '../scene/items/Wig';
import { WALKER_ANIM_OPTIONS } from '../scene/animOptions';
import { findCharacter, LARA_GEMINI_4_NEON_XHIGHT_MKA, LARA_ASTRA, type CharacterConfig } from '../scene/characterConfig';
import { GlobalSkeletonHelpers } from '../scene/utils/GlobalSkeletonHelpers';
import { Sims4ReferenceCharacter } from '../sims4-comparison/Sims4ReferenceCharacter';
import { SIMS4_REAL_VARIANTS } from '../sims4-comparison/sims4Variants';
import { SIMS4_GLB_PATH } from '../sims4-comparison/sims4Types';
import { SIMS4_ANIMATION_DEFINITIONS } from '../scene/animations/sims4Manifest';
import './comparison.css';

type Outfit = { id: string; name: string; hair: string; color: string; clothing: PreviewOutfit };
const makeOutfit = (top: LaraTopId = 'native', bottom: LaraBottomId = 'native'): Outfit => ({ id: crypto.randomUUID(), name: 'Tenue', hair: 'original', color: 'naturel', clothing: { laraTop: top, laraBottom: bottom, laraHoodieZip: 'closed', laraShoes: true, laraSocks: false, laraSneakers: false, laraGlasses: false, laraPistols: false, laraNeckBandana: false, laraWristBandana: false, accessories: true } });
const nativeModel = findCharacter('native')!;
const makeHumanModels = [LARA_ASTRA, LARA_GEMINI_4_NEON_XHIGHT_MKA] as const;

interface ModelComparisonCardSpec {
  id: string;
  label: string;
  badge: string;
  model: CharacterConfig;
  isLaraStyle: boolean;
  defaultHair: string;
}

interface ModelComparisonRow {
  id: string;
  title: string;
  cards: readonly ModelComparisonCardSpec[];
}

function requireCharacter(id: string): CharacterConfig {
  const found = findCharacter(id);
  if (!found) throw new Error(`Unknown character "${id}" in model comparison`);
  return found;
}

const MODEL_COMPARISON_ROWS: readonly ModelComparisonRow[] = [
  {
    id: 'laras',
    title: 'Laras · Référence & MakeHuman',
    cards: [
      { id: 'body-native', label: 'Lara Native', badge: 'Référence', model: nativeModel, isLaraStyle: true, defaultHair: 'hair_lara_native' },
      { id: LARA_ASTRA.id, label: LARA_ASTRA.name, badge: 'MakeHuman', model: LARA_ASTRA, isLaraStyle: true, defaultHair: 'hair_lara_native' },
      { id: LARA_GEMINI_4_NEON_XHIGHT_MKA.id, label: LARA_GEMINI_4_NEON_XHIGHT_MKA.name, badge: 'MakeHuman', model: LARA_GEMINI_4_NEON_XHIGHT_MKA, isLaraStyle: true, defaultHair: 'hair_lara_native' },
    ],
  },
  {
    id: 'rigs-and-female',
    title: 'Rigs de référence & Lucia habillée',
    cards: [
      { id: 'xbot', label: 'Xbot', badge: 'Mixamo', model: requireCharacter('xbot'), isLaraStyle: false, defaultHair: 'original' },
      { id: 'mannequin', label: 'Mannequin', badge: 'Mixamo', model: requireCharacter('mannequin'), isLaraStyle: false, defaultHair: 'original' },
      { id: 'lucia', label: 'Lucia habillée', badge: 'GTA VI', model: requireCharacter('lucia'), isLaraStyle: false, defaultHair: 'original' },
    ],
  },
  {
    id: 'male-characters',
    title: 'Personnages masculins',
    cards: [
      { id: 'james', label: 'James', badge: 'Mixamo', model: requireCharacter('james'), isLaraStyle: false, defaultHair: 'original' },
      { id: 'david', label: 'David', badge: 'Mixamo', model: requireCharacter('david'), isLaraStyle: false, defaultHair: 'original' },
      { id: 'alex', label: 'Alex', badge: 'Mixamo', model: requireCharacter('alex'), isLaraStyle: false, defaultHair: 'original' },
    ],
  },
];
const NUDE_MODEL_CLOTHING: PreviewOutfit = {
  laraTop: 'none', laraBottom: 'none', laraHoodieZip: 'closed', laraShoes: false, laraSocks: false,
  laraSneakers: false, laraGlasses: false, laraPistols: false, laraNeckBandana: false, laraWristBandana: false, accessories: false,
};
const MODEL_GLB_TOP_SPECS = LARA_TOP_SPECS.filter(spec => Boolean(spec.glbBasePath));
const MODEL_GLB_BOTTOM_SPECS = LARA_BOTTOM_SPECS.filter(spec => Boolean(spec.glbBasePath));
const MODEL_TOP_OPTIONS = [{ id: 'none', label: 'Aucun (nu)' }, ...MODEL_GLB_TOP_SPECS];
const MODEL_BOTTOM_OPTIONS = [{ id: 'none', label: 'Aucun (nu)' }, ...MODEL_GLB_BOTTOM_SPECS];

function pickRandomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function pickRandomModelClothing(previous: PreviewOutfit): PreviewOutfit {
  let topSpec = pickRandomItem(MODEL_GLB_TOP_SPECS);
  for (let attempt = 0; attempt < 6 && topSpec.id === previous.laraTop; attempt++) {
    topSpec = pickRandomItem(MODEL_GLB_TOP_SPECS);
  }
  const isSwimwear = topSpec.id.startsWith('swim-') || topSpec.id === 'bikini-red' || topSpec.id.startsWith('onepiece');
  let laraBottom: LaraBottomId = 'none';
  if (!topSpec.isOnePiece) {
    const matchingBottoms = isSwimwear
      ? MODEL_GLB_BOTTOM_SPECS.filter(spec => spec.id.startsWith('swim-') || spec.id.startsWith('bikini-'))
      : MODEL_GLB_BOTTOM_SPECS.filter(spec => !spec.id.startsWith('swim-') && !spec.id.startsWith('bikini-'));
    const pool = matchingBottoms.length ? matchingBottoms : MODEL_GLB_BOTTOM_SPECS;
    laraBottom = pickRandomItem(pool).id;
  }
  const laraHoodieZip = topSpec.hasZipStates ? pickRandomItem(LARA_HOODIE_ZIP_OPTIONS).id : 'closed';
  const laraSneakers = !isSwimwear && Math.random() < 0.4;
  const laraSocks = !isSwimwear && Math.random() < 0.35;
  return {
    ...NUDE_MODEL_CLOTHING,
    laraTop: topSpec.id,
    laraBottom,
    laraHoodieZip,
    laraSneakers,
    laraSocks,
  };
}

const QUICK_ANIM_PRESETS = [
  { id: 't-pose', label: 'T-Pose' },
  { id: 'a-pose', label: 'A-Pose' },
  { id: 'idle', label: 'Idle' },
  { id: 'skinning-test', label: 'Skinning Test' },
] as const;

type ModelCameraPose = {
  target: [number, number, number];
  offset: [number, number, number];
};

type SyncedCameraPeer = {
  apply: (pose: ModelCameraPose) => void;
};

interface CameraSyncBus {
  pose: ModelCameraPose;
  peers: Set<SyncedCameraPeer>;
  broadcast: (next: ModelCameraPose, source?: SyncedCameraPeer) => void;
}

const FULL_BODY_TARGET: [number, number, number] = [0, 88, 0];
const BUST_TARGET: [number, number, number] = [0, 132, 0];
const FULL_BODY_DISTANCE = 430;
const BUST_DISTANCE = 175;
const MODEL_CAMERA_FOV = 28;
const TAN_HALF_MODEL_FOV = Math.tan((MODEL_CAMERA_FOV / 2) * (Math.PI / 180));
const ORTHO_MIN_DISTANCE = 500;
type CameraProjection = 'persp' | 'ortho';

function createCameraSyncBus(): CameraSyncBus {
  const bus: CameraSyncBus = {
    pose: {
      target: [...FULL_BODY_TARGET],
      offset: [0, 0, FULL_BODY_DISTANCE],
    },
    peers: new Set(),
    broadcast(next, source) {
      bus.pose = next;
      for (const peer of bus.peers) {
        if (peer !== source) peer.apply(next);
      }
    },
  };
  return bus;
}

function SyncedModelCamera({ bus, projection }: { bus: CameraSyncBus; projection: CameraProjection }) {
  const { camera, size, invalidate } = useThree();
  const controls = useRef<OrbitControlsImpl>(null);
  const applying = useRef(false);
  const peerRef = useRef<SyncedCameraPeer | null>(null);
  const heightRef = useRef(size.height);
  heightRef.current = size.height;

  useEffect(() => {
    camera.layers.enableAll();
  }, [camera]);

  useLayoutEffect(() => {
    const peer: SyncedCameraPeer = {
      apply(pose) {
        const orbit = controls.current;
        if (!orbit) return;
        applying.current = true;
        orbit.target.set(pose.target[0], pose.target[1], pose.target[2]);
        const dist = Math.max(10, Math.hypot(pose.offset[0], pose.offset[1], pose.offset[2]));
        if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
          const ortho = camera as THREE.OrthographicCamera;
          const placeDist = Math.max(dist, ORTHO_MIN_DISTANCE);
          const scale = placeDist / dist;
          ortho.position.set(
            pose.target[0] + pose.offset[0] * scale,
            pose.target[1] + pose.offset[1] * scale,
            pose.target[2] + pose.offset[2] * scale,
          );
          const visibleHeight = 2 * dist * TAN_HALF_MODEL_FOV;
          ortho.zoom = Math.max(0.05, heightRef.current / visibleHeight);
          ortho.updateProjectionMatrix();
        } else {
          camera.position.set(
            pose.target[0] + pose.offset[0],
            pose.target[1] + pose.offset[1],
            pose.target[2] + pose.offset[2],
          );
        }
        orbit.update();
        applying.current = false;
        invalidate();
      },
    };
    peerRef.current = peer;
    bus.peers.add(peer);
    peer.apply(bus.pose);
    return () => {
      bus.peers.delete(peer);
      if (peerRef.current === peer) peerRef.current = null;
    };
  }, [bus, camera, projection, size.height, invalidate]);

  return (
    <>
      {projection === 'ortho' ? (
        <OrthographicCamera makeDefault near={1} far={10000} />
      ) : (
        <PerspectiveCamera makeDefault fov={MODEL_CAMERA_FOV} near={1} far={10000} />
      )}
      <OrbitControls
        key={projection}
        ref={controls}
        makeDefault
        enableDamping={false}
        onChange={() => {
          if (applying.current || !controls.current) return;
          const target = controls.current.target;
          const offset = camera.position.clone().sub(target);
          if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
            const ortho = camera as THREE.OrthographicCamera;
            const visibleHeight = heightRef.current / Math.max(0.05, ortho.zoom);
            const equivDist = Math.max(10, visibleHeight / (2 * TAN_HALF_MODEL_FOV));
            const len = offset.length();
            if (len > 1e-4) offset.multiplyScalar(equivDist / len);
          }
          bus.broadcast(
            {
              target: [target.x, target.y, target.z],
              offset: [offset.x, offset.y, offset.z],
            },
            peerRef.current ?? undefined,
          );
        }}
      />
    </>
  );
}

const SIMS4_CARDS = [
  { id: 'mannequin', title: 'Sims 4 · Mannequin Bleu', glbPath: SIMS4_GLB_PATH },
  ...SIMS4_REAL_VARIANTS,
];

const SIMS4_COMMON_ANIMATIONS = new Map(
  SIMS4_ANIMATION_DEFINITIONS.map(({ id }) => [id, id.slice('sims4-'.length).replace(/-/g, '_')]),
);

function ModelCardScene({ bus, projection }: { bus: CameraSyncBus; projection: CameraProjection }) {
  return (
    <>
      <color attach="background" args={['#202735']} />
      <ambientLight intensity={1.6} />
      <directionalLight position={[300, 500, 400]} intensity={2.5} />
      <directionalLight position={[-300, 200, -300]} intensity={1.5} />
      <SyncedModelCamera bus={bus} projection={projection} />
      <Grid args={[160, 160]} cellSize={20} sectionSize={100} fadeDistance={10000} />
    </>
  );
}

function Sims4ModelCard({ card, animationName, bus, projection, playback, wireframe, showSkeleton }: {
  card: (typeof SIMS4_CARDS)[number];
  animationName: string | null;
  bus: CameraSyncBus;
  projection: CameraProjection;
  playback: PreviewPlayback;
  wireframe: boolean;
  showSkeleton: boolean;
}) {
  const [error, setError] = useState<string>();
  const [ready, setReady] = useState(false);
  return (
    <section className="card overflow-hidden" aria-label={card.title} data-sims4-model={card.id}>
      <div className="card-header py-2"><strong className="small">{card.title}</strong></div>
      <div className="lara-model-card-viewport position-relative">
        <Canvas dpr={[1, 1.5]} frameloop={animationName === null ? 'demand' : 'always'}>
          <ModelCardScene bus={bus} projection={projection} />
          <Sims4ReferenceCharacter
            glbPath={card.glbPath}
            animationName={animationName}
            previewPlayback={playback}
            playing={false}
            wireframe={wireframe}
            showSkeleton={showSkeleton}
            breastPhysics={false}
            onLoaded={() => setReady(true)}
            onError={setError}
          />
        </Canvas>
        {(!ready || error) && (
          <div className="position-absolute top-50 start-50 translate-middle">
            {error
              ? <div role="alert" className="alert alert-danger small mb-0">{error}</div>
              : <span role="status" className="badge text-bg-secondary">Chargement…</span>}
          </div>
        )}
      </div>
    </section>
  );
}

function SharedModelClock({ playback, playing, speed, time }: { playback: PreviewPlayback; playing: boolean; speed: number; time: { current: number } }) {
  useEffect(() => {
    let previous = performance.now();
    let frameId = 0;
    const step = (now: number) => {
      const delta = Math.min((now - previous) / 1000, 0.1);
      previous = now;
      if (playing && playback.ready && playback.duration > 0) {
        time.current = (time.current + delta * speed) % playback.duration;
      }
      playback.time = time.current;
      playback.playing = playing;
      frameId = requestAnimationFrame(step);
    };
    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [playback, playing, speed, time]);
  return null;
}

const bodyReferences: Outfit[] = [
  { id: 'body-native', name: 'Lara Native', hair: 'original', color: 'naturel', clothing: NUDE_MODEL_CLOTHING },
  { id: LARA_ASTRA.id, name: LARA_ASTRA.name, hair: 'hair_lara_native', color: 'naturel', clothing: NUDE_MODEL_CLOTHING },
  { id: LARA_GEMINI_4_NEON_XHIGHT_MKA.id, name: LARA_GEMINI_4_NEON_XHIGHT_MKA.name, hair: 'hair_lara_native', color: 'naturel', clothing: NUDE_MODEL_CLOTHING },
];
const wigs = WIGS_ITEMS.filter(w => Boolean(w.glbPath));
const extras = [['laraShoes', 'Bottes'], ['laraSocks', 'Chaussettes rouges'], ['laraSneakers', 'Baskets rouges'], ['laraNeckBandana', 'Bandana cou'], ['laraWristBandana', 'Bandana poignet'], ['laraGlasses', 'Lunettes'], ['laraPistols', 'Pistolets en mains'], ['accessories', 'Accessoires natifs']] as const;
class ModelError extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(error: Error) { return { error: error.message }; }
  render() { return this.state.error ? <Html center><div className="alert alert-danger">{this.state.error}</div></Html> : this.props.children; }
}
function Clock({ playback, playing, speed, time }: { playback: PreviewPlayback; playing: boolean; speed: number; time: { current: number } }) {
  useFrame((_, delta) => {
    if (playing && playback.ready && playback.duration > 0) time.current = (time.current + delta * speed) % playback.duration;
    playback.time = time.current; playback.playing = playing;
  }, -1);
  return null;
}
function Timeline({ playback, seek }: { playback: PreviewPlayback; seek: (t: number) => void }) {
  const [{ time, duration }, setPosition] = useState({ time: playback.time, duration: playback.duration });
  useEffect(() => {
    const refresh = () => setPosition({ time: playback.time, duration: playback.duration });
    refresh();
    const timer = window.setInterval(refresh, 100);
    return () => window.clearInterval(timer);
  }, [playback]);
  return <div className="w-100 d-flex gap-3 align-items-center"><input aria-label="Temps de l’animation" className="form-range" type="range" min="0" max={duration || 0} step={1 / 30} value={time} onChange={e => { const value = Number(e.target.value); seek(value); setPosition({ time: value, duration: playback.duration }); }} /><span className="text-nowrap small font-monospace">{time.toFixed(2)} / {duration.toFixed(2)} s</span></div>;
}
function CameraLayers({ width, rows, framing, centerY, projection }: { width: number; rows: number; framing: number; centerY: number; projection: CameraProjection }) {
  const { camera, size } = useThree();
  useEffect(() => {
    camera.layers.enableAll();
    const fov = 'fov' in camera && typeof camera.fov === 'number' ? camera.fov : 50;
    const neededHeight = Math.max(rows * framing, width / (size.width / size.height)) * 1.15;
    const distance = neededHeight / (2 * Math.tan((fov / 2) * Math.PI / 180));
    if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
      const ortho = camera as THREE.OrthographicCamera;
      ortho.zoom = Math.max(0.05, size.height / neededHeight);
      ortho.position.set(0, centerY, Math.max(distance, 1200));
      ortho.lookAt(0, centerY, 0);
      ortho.updateProjectionMatrix();
    } else {
      camera.position.set(0, centerY, distance);
      camera.lookAt(0, centerY, 0);
    }
  }, [camera, width, rows, framing, centerY, size.width, size.height, projection]);
  return null;
}
function Select({ label, value, options, onChange }: { label: string; value: string; options: readonly { id: string; label: string }[]; onChange: (s: string) => void }) {
  return <label className="d-flex flex-column gap-1 small">{label}<select className="form-select form-select-sm" value={value} onChange={e => onChange(e.target.value)}>{options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>;
}
export function LaraOutfitComparison() {
  const [outfits, setOutfits] = useState<Outfit[]>(() => [makeOutfit(), makeOutfit('tshirt', 'legging'), makeOutfit('hoodie', 'sweatpants'), makeOutfit('onepiece', 'none')]);
  const [selected, setSelected] = useState(outfits[0].id);
  const compareModels = new URLSearchParams(location.search).get('models') === '1';
  const [animation, setAnimation] = useState(compareModels ? 't-pose' : 'idle'), [playing, setPlaying] = useState(true), [speed, setSpeed] = useState(1), [wireframe, setWireframe] = useState(false), [showSkeleton, setShowSkeleton] = useState(() => new URLSearchParams(location.search).get('skeleton') === '1'), [selectedBone, setSelectedBone] = useState<string | null>(null), [angle, setAngle] = useState(0), [search, setSearch] = useState('');
  const [projection, setProjection] = useState<CameraProjection>(() => new URLSearchParams(location.search).get('proj') === 'ortho' ? 'ortho' : 'persp');
  const [useNativeHead, setUseNativeHead] = useState(() => new URLSearchParams(location.search).get('nativeHead') === '1');
  const [modelHaircut, setModelHaircut] = useState<string>('original');
  const [modelHairColor, setModelHairColor] = useState<string>('naturel');
  const [astraClassic, setAstraClassic] = useState(0);
  const [g4nClassic, setG4nClassic] = useState(0);
  const [chestView, setChestView] = useState(false);
  const cameraBus = useMemo(() => createCameraSyncBus(), []);
  const [modelClothing, setModelClothing] = useState<PreviewOutfit>(NUDE_MODEL_CLOTHING);
  const modelPreviewOutfit = useMemo<PreviewOutfit>(
    () => ({ ...modelClothing, characterWireframe: wireframe }),
    [modelClothing, wireframe],
  );
  const nonLaraPreviewOutfit = useMemo<PreviewOutfit>(
    () => ({ characterWireframe: wireframe }),
    [wireframe],
  );
  const activeModelTopSpec = MODEL_GLB_TOP_SPECS.find(spec => spec.id === modelClothing.laraTop);
  const isModelNude = modelClothing.laraTop === 'none' && modelClothing.laraBottom === 'none' && !modelClothing.laraSneakers && !modelClothing.laraSocks;
  const updateModelClothing = (change: Partial<PreviewOutfit>) => setModelClothing(prev => ({ ...prev, ...change }));
  const hairColorIds = useMemo(() => Object.keys(HAIR_COLORS), []);
  const modelHaircutOptions = useMemo(
    () => [{ id: 'original', label: 'Origine (Lara Native)' }, ...wigs.map(w => ({ id: w.id, label: w.name }))],
    [],
  );
  const astraMorph = useMemo(() => ({ name: 'Galbe Classic 2', value: astraClassic }), [astraClassic]);
  const g4nMorph = useMemo(() => ({ name: 'Galbe Classic 2', value: g4nClassic }), [g4nClassic]);
  const morphByModelId: Record<string, { name: string; value: number }> = {
    [LARA_ASTRA.id]: astraMorph,
    [LARA_GEMINI_4_NEON_XHIGHT_MKA.id]: g4nMorph,
  };
  const galbeControls = [
    { model: LARA_ASTRA, value: astraClassic, onChange: setAstraClassic },
    { model: LARA_GEMINI_4_NEON_XHIGHT_MKA, value: g4nClassic, onChange: setG4nClassic },
  ];
  const time = useRef(0), playback = useMemo<PreviewPlayback>(() => ({ time: 0, duration: 0, ready: false, playing: true }), [animation]);
  const sims4Animation = SIMS4_COMMON_ANIMATIONS.get(animation) ?? null;
  const current = outfits.find(o => o.id === selected)!;
  const displayed = useMemo(
    () => (compareModels
      ? bodyReferences.map(ref => ({
          ...ref,
          hair: modelHaircut === 'original' ? ref.hair : modelHaircut,
          color: modelHairColor,
          clothing: modelClothing,
        }))
      : outfits),
    [compareModels, modelClothing, modelHaircut, modelHairColor, outfits],
  );
  const columns = compareModels ? displayed.length : Math.ceil(Math.sqrt(displayed.length));
  const rows = Math.ceil(displayed.length / columns);
  const spacing = compareModels ? 185 : 220;
  const cameraWidth = compareModels && chestView ? (columns - 1) * spacing + 40 : columns * spacing;
  const centerY = compareModels && chestView ? 132 : 85;
  const framing = compareModels ? (chestView ? 115 : 200) : 240;
  const update = (change: Partial<Outfit>) => setOutfits(list => list.map(o => o.id === selected ? { ...o, ...change } : o));
  const clothing = (change: PreviewOutfit) => update({ clothing: { ...current.clothing, ...change } });
  const add = (items: Outfit[]) => { setOutfits(list => [...list, ...items]); if (items.length) setSelected(items[0].id); };
  const seek = (t: number) => { setPlaying(false); time.current = Math.max(0, Math.min(playback.duration, t)); playback.time = time.current; };
  const filteredAnimations = useMemo(
    () => WALKER_ANIM_OPTIONS.filter(o => o.label.toLowerCase().includes(search.toLowerCase())),
    [search],
  );
  const selectAnimation = (id: string) => {
    setAnimation(id);
    time.current = 0;
    setPlaying(true);
  };
  const setModelViewAngle = (radians: number) => {
    const prev = cameraBus.pose;
    const dist = Math.max(50, Math.hypot(...prev.offset));
    cameraBus.broadcast({
      target: [...prev.target],
      offset: [Math.sin(radians) * dist, 0, Math.cos(radians) * dist],
    });
  };
  const toggleModelChestView = () => {
    const next = !chestView;
    setChestView(next);
    const prev = cameraBus.pose;
    const horiz = Math.hypot(prev.offset[0], prev.offset[2]);
    const dirX = horiz > 1e-3 ? prev.offset[0] / horiz : 0;
    const dirZ = horiz > 1e-3 ? prev.offset[2] / horiz : 1;
    const dist = next ? BUST_DISTANCE : FULL_BODY_DISTANCE;
    cameraBus.broadcast({
      target: [...(next ? BUST_TARGET : FULL_BODY_TARGET)],
      offset: [dirX * dist, 0, dirZ * dist],
    });
  };
  const resetModelCamera = () => {
    setChestView(false);
    cameraBus.broadcast({ target: [...FULL_BODY_TARGET], offset: [0, 0, FULL_BODY_DISTANCE] });
  };
  const pickRandomAnimation = () => {
    const basePool = filteredAnimations.length ? filteredAnimations : WALKER_ANIM_OPTIONS;
    const dynamicPool = basePool.filter(o => o.value !== 't-pose' && o.value !== 'a-pose');
    const pool = (dynamicPool.length ? dynamicPool : basePool).filter(o => o.value !== animation);
    if (!pool.length) return;
    selectAnimation(pickRandomItem(pool).value);
  };
  const pickRandomHair = () => {
    const allHaircuts = ['original', ...wigs.map(w => w.id)];
    const currentHair = compareModels ? modelHaircut : current.hair;
    const currentColor = compareModels ? modelHairColor : current.color;
    const hairPool = allHaircuts.filter(h => h !== currentHair);
    const colorPool = hairColorIds.filter(c => c !== currentColor);
    const nextHair = hairPool.length ? pickRandomItem(hairPool) : currentHair;
    const nextColor = colorPool.length ? pickRandomItem(colorPool) : currentColor;
    if (compareModels) {
      setModelHaircut(nextHair);
      setModelHairColor(nextColor);
    } else {
      update({ hair: nextHair, color: nextColor });
    }
  };
  const randomizeOutfitAction = () => {
    if (compareModels) {
      setModelClothing(prev => pickRandomModelClothing(prev));
    } else {
      update({ clothing: pickRandomModelClothing(current.clothing) });
    }
  };
  const toggleNudeAction = () => {
    if (compareModels) {
      setModelClothing(prev => (
        prev.laraTop === 'none' && prev.laraBottom === 'none' && !prev.laraSneakers && !prev.laraSocks
          ? pickRandomModelClothing(prev)
          : NUDE_MODEL_CLOTHING
      ));
    } else {
      const isNude = current.clothing.laraTop === 'none' && current.clothing.laraBottom === 'none';
      clothing({ laraTop: isNude ? 'native' : 'none', laraBottom: isNude ? 'native' : 'none' });
    }
  };
  const toggleTopAction = () => {
    if (compareModels) {
      setModelClothing(prev => ({
        ...prev,
        laraTop: prev.laraTop === 'none' ? pickRandomItem(MODEL_GLB_TOP_SPECS).id : 'none',
      }));
    } else {
      clothing({ laraTop: current.clothing.laraTop === 'none' ? 'native' : 'none' });
    }
  };
  const toggleBottomAction = () => {
    if (compareModels) {
      setModelClothing(prev => ({
        ...prev,
        laraBottom: prev.laraBottom === 'none' ? pickRandomItem(MODEL_GLB_BOTTOM_SPECS).id : 'none',
      }));
    } else {
      clothing({ laraBottom: current.clothing.laraBottom === 'none' ? 'native' : 'none' });
    }
  };

  const shortcutHandlersRef = useRef({
    pickRandomAnimation,
    pickRandomHair,
    randomizeOutfitAction,
    toggleNudeAction,
    toggleTopAction,
    toggleBottomAction,
    seek,
  });
  shortcutHandlersRef.current = {
    pickRandomAnimation,
    pickRandomHair,
    randomizeOutfitAction,
    toggleNudeAction,
    toggleTopAction,
    toggleBottomAction,
    seek,
  };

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
        ),
      );
      if (isTextInput) return;
      if (event.ctrlKey || event.metaKey) return;
      const k = event.key.toLowerCase();

      // Raccourcis Alt+<touche> (identiques à room-3d Studio.tsx)
      if (event.altKey) {
        if (event.repeat) return;
        if (k === 'r') { event.preventDefault(); shortcutHandlersRef.current.randomizeOutfitAction(); return; }
        if (k === 'x') { event.preventDefault(); shortcutHandlersRef.current.toggleNudeAction(); return; }
        if (k === 'z') { event.preventDefault(); shortcutHandlersRef.current.toggleTopAction(); return; }
        if (k === 'c') { event.preventDefault(); shortcutHandlersRef.current.toggleBottomAction(); return; }
        return;
      }

      if (event.code === 'Space') {
        if (tag === 'BUTTON' || tag === 'INPUT') return;
        event.preventDefault();
        if (!event.repeat) setPlaying(prev => !prev);
        return;
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const step = (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 5 : 1);
        shortcutHandlersRef.current.seek(time.current + step / 30);
        return;
      }
      if (event.key === 'Home' || event.key === '0') {
        event.preventDefault();
        shortcutHandlersRef.current.seek(0);
        return;
      }
      if (event.shiftKey) return;
      if (event.repeat) return;

      if (k === 'd') { event.preventDefault(); shortcutHandlersRef.current.pickRandomAnimation(); return; }
      if (k === 'c') { event.preventDefault(); shortcutHandlersRef.current.pickRandomHair(); return; }
      if (k === 'o' || k === 'p' || event.code === 'Numpad5') {
        event.preventDefault();
        if (event.code === 'Numpad5') {
          setProjection(prev => (prev === 'ortho' ? 'persp' : 'ortho'));
        } else {
          const requested: CameraProjection = k === 'o' ? 'ortho' : 'persp';
          setProjection(prev => (prev === requested ? (requested === 'ortho' ? 'persp' : 'ortho') : requested));
        }
        return;
      }
      if (k === 'k') {
        event.preventDefault();
        setShowSkeleton(prev => {
          if (prev) setSelectedBone(null);
          return !prev;
        });
        return;
      }
      if (k === 'w') {
        event.preventDefault();
        setWireframe(prev => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  return <main className="container-fluid p-3 lara-comparison">
    <header className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <div>
        <h1 className="h3 mb-1">Lara · Comparaison des {compareModels ? 'modèles' : 'tenues'}</h1>
        {!compareModels && <p className="text-secondary mb-0">Composer, comparer et inspecter les vêtements en mouvement.</p>}
      </div>
      <div className="d-flex flex-wrap gap-2">
        <div className="btn-group" role="group" aria-label="Comparaison">
          <a className={`btn ${compareModels ? 'btn-outline-primary' : 'btn-primary'}`} aria-current={!compareModels ? 'page' : undefined} href="lara-outfit-comparison.html">Tenues</a>
          <a className={`btn ${compareModels ? 'btn-primary' : 'btn-outline-primary'}`} aria-current={compareModels ? 'page' : undefined} href="?models=1">Modèles</a>
        </div>
        <a className="btn btn-outline-secondary" href="/">Retour au studio</a>
      </div>
    </header>
    <section className="card mb-2"><div className="card-body py-2 d-flex flex-column gap-2">
      <div className="d-flex flex-wrap gap-2 align-items-end">
        <label className="small">Rechercher une animation<input className="form-control form-control-sm" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <Select label="Animation commune" value={animation} options={WALKER_ANIM_OPTIONS.filter(o => o.value === animation || o.label.toLowerCase().includes(search.toLowerCase())).map(o => ({ id: o.value, label: o.label }))} onChange={selectAnimation} />
        <div className="btn-group btn-group-sm" role="group" aria-label="Animations rapides">
          {QUICK_ANIM_PRESETS.map(preset => (
            <button
              key={preset.id}
              type="button"
              className={`btn ${animation === preset.id ? 'btn-primary' : 'btn-outline-secondary'}`}
              aria-pressed={animation === preset.id}
              onClick={() => selectAnimation(preset.id)}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-outline-primary btn-sm" title="Animation aléatoire (D)" onClick={pickRandomAnimation}>Animation au hasard <kbd className="ms-1 small">D</kbd></button>
      </div>
      <div className="d-flex flex-wrap gap-2 align-items-center">
        <button type="button" className="btn btn-primary btn-sm" title="Lecture / Pause (Espace)" onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Lecture'}</button>
        <button type="button" className="btn btn-outline-secondary btn-sm" title="Image précédente (←)" onClick={() => seek(time.current - 1 / 30)}>Image précédente</button>
        <button type="button" className="btn btn-outline-secondary btn-sm" title="Image suivante (→)" onClick={() => seek(time.current + 1 / 30)}>Image suivante</button>
        <label className="d-flex align-items-center gap-1 small mb-0">
          Vitesse
          <select className="form-select form-select-sm w-auto" value={String(speed)} onChange={e => setSpeed(Number(e.target.value))}>
            {[.25, .5, 1, 2].map(s => <option key={s} value={String(s)}>{s}×</option>)}
          </select>
        </label>
        <label className="small mb-0 ms-1" title="Mode filaire (touche W)"><input type="checkbox" className="form-check-input me-2" checked={wireframe} onChange={e => setWireframe(e.target.checked)} />Filaire</label>
        <label className="small mb-0" title="Afficher ou masquer les squelettes (touche K)"><input type="checkbox" className="form-check-input me-2" checked={showSkeleton} onChange={e => { setShowSkeleton(e.target.checked); if (!e.target.checked) setSelectedBone(null); }} />Squelettes</label>
      </div>
      <Timeline playback={playback} seek={seek} />
    </div></section>
    {compareModels && (
      <section className="card mb-3"><div className="card-body py-2 d-flex flex-wrap gap-2 align-items-end">
        <span className="small fw-semibold text-secondary align-self-center me-1">Style Lara :</span>
        <div className="form-check form-switch mb-1 me-2" title="Interchanger la tête MakeHuman d’Astra et de Gemini avec la tête de Lara Native">
          <input
            id="toggle-native-head"
            type="checkbox"
            role="switch"
            className="form-check-input"
            checked={useNativeHead}
            onChange={e => setUseNativeHead(e.target.checked)}
          />
          <label className="form-check-label small fw-semibold" htmlFor="toggle-native-head">Tête Lara Native</label>
        </div>
        <button type="button" className="btn btn-primary btn-sm" title="Tenue aléatoire (Alt+R)" onClick={randomizeOutfitAction}>Tenue au hasard <kbd className="ms-1 small">Alt+R</kbd></button>
        <button type="button" className="btn btn-outline-secondary btn-sm" title="Déshabiller / rhabiller (Alt+X)" disabled={isModelNude} onClick={() => setModelClothing(NUDE_MODEL_CLOTHING)}>Nu</button>
        <Select
          label="Haut commun"
          value={modelClothing.laraTop ?? 'none'}
          options={MODEL_TOP_OPTIONS}
          onChange={s => updateModelClothing({
            laraTop: s as LaraTopId,
            ...(isOnePieceTop(s as LaraTopId) && s !== 'body-native-red' ? { laraBottom: 'none' } : {}),
          })}
        />
        <Select
          label="Bas commun"
          value={modelClothing.laraBottom ?? 'none'}
          options={MODEL_BOTTOM_OPTIONS}
          onChange={s => updateModelClothing({ laraBottom: s as LaraBottomId })}
        />
        {activeModelTopSpec?.hasZipStates && (
          <Select
            label="Fermeture"
            value={modelClothing.laraHoodieZip ?? 'closed'}
            options={LARA_HOODIE_ZIP_OPTIONS}
            onChange={s => updateModelClothing({ laraHoodieZip: s as PreviewOutfit['laraHoodieZip'] })}
          />
        )}
        <label className="small mb-1"><input type="checkbox" className="form-check-input me-2" checked={Boolean(modelClothing.laraSocks)} onChange={e => updateModelClothing({ laraSocks: e.target.checked })} />Chaussettes</label>
        <label className="small mb-1"><input type="checkbox" className="form-check-input me-2" checked={Boolean(modelClothing.laraSneakers)} onChange={e => updateModelClothing({ laraSneakers: e.target.checked })} />Baskets</label>
        <div className="vr d-none d-md-block mx-1 align-self-stretch" />
        <button type="button" className="btn btn-outline-primary btn-sm" title="Coupe et couleur aléatoires (C)" onClick={pickRandomHair}>Coupe au hasard <kbd className="ms-1 small">C</kbd></button>
        <Select label="Coiffure" value={modelHaircut} options={modelHaircutOptions} onChange={setModelHaircut} />
        <Select label="Couleur" value={modelHairColor} options={hairColorIds.map(id => ({ id, label: id }))} onChange={setModelHairColor} />
      </div></section>
    )}
    <div className="row g-3">{!compareModels && <aside className="col-12 col-xl-3"><section className="card"><div className="card-body d-flex flex-column gap-3">
      <h2 className="h5 mb-0">{outfits.length} tenues sur la grille</h2>
      <Select label="Tenue à modifier" value={selected} options={outfits.map((o, i) => ({ id: o.id, label: `${i + 1}. ${o.name}` }))} onChange={setSelected} />
      <label className="small">Nom<input className="form-control form-control-sm" value={current.name} onChange={e => update({ name: e.target.value })} /></label>
      <Select label="Haut / robe / maillot" value={current.clothing.laraTop!} options={LARA_TOP_SPECS} onChange={s => clothing({ laraTop: s as PreviewOutfit['laraTop'], ...(isOnePieceTop(s as LaraTopId) && s !== 'body-native-red' ? { laraBottom: 'none' as const } : {}) })} />
      <Select label="Bas" value={current.clothing.laraBottom!} options={LARA_BOTTOM_SPECS} onChange={s => clothing({ laraBottom: s as PreviewOutfit['laraBottom'] })} />
      <Select label="Fermeture du sweat" value={current.clothing.laraHoodieZip!} options={LARA_HOODIE_ZIP_OPTIONS} onChange={s => clothing({ laraHoodieZip: s as PreviewOutfit['laraHoodieZip'] })} />
      <Select label="Perruque" value={current.hair} options={[{ id: 'original', label: 'Cheveux d’origine' }, ...wigs.map(w => ({ id: w.id, label: w.name }))]} onChange={s => update({ hair: s })} />
      <Select label="Couleur des cheveux" value={current.color} options={Object.keys(HAIR_COLORS).map(id => ({ id, label: id }))} onChange={s => update({ color: s })} />
      <fieldset><legend className="h6">Chaussures et accessoires</legend>{extras.map(([key, label]) => <label className="d-block small mb-2" key={key}><input className="form-check-input me-2" type="checkbox" checked={Boolean(current.clothing[key])} onChange={e => clothing({ [key]: e.target.checked })} />{label}</label>)}</fieldset>
      <div className="d-flex flex-wrap gap-2"><button className="btn btn-primary btn-sm" onClick={() => add([{ ...current, id: crypto.randomUUID(), name: `${current.name} copie`, clothing: { ...current.clothing } }])}>Dupliquer</button><button className="btn btn-outline-danger btn-sm" disabled={outfits.length === 1} onClick={() => { setOutfits(outfits.filter(o => o.id !== selected)); setSelected(outfits.find(o => o.id !== selected)!.id); }}>Supprimer</button></div>
      <button className="btn btn-outline-primary btn-sm" onClick={() => add(LARA_TOP_SPECS.map(s => ({ ...makeOutfit(s.id, s.isOnePiece ? 'none' : 'native'), name: s.label })))}>Ajouter tous les hauts</button>
      <button className="btn btn-outline-primary btn-sm" onClick={() => {
        const paired: Array<[string, LaraTopId, LaraBottomId]> = [
          ['Une-pièce classique', 'swim-onepiece-classic-g4h-high', 'none'],
          ['Une-pièce dos nu', 'swim-onepiece-halter-g4h-high', 'none'],
          ['Une-pièce asymétrique', 'swim-onepiece-asymmetric-g4h-high', 'none'],
          ['Maillot de natation', 'swim-onepiece-training-g4h-high', 'none'],
          ['Bikini triangle', 'swim-top-triangle-g4h-high', 'swim-bottom-tie-g4h-high'],
          ['Bikini bandeau', 'swim-top-bandeau-g4h-high', 'swim-bottom-classic-g4h-high'],
          ['Bikini brassière', 'swim-top-bralette-g4h-high', 'swim-bottom-classic-g4h-high'],
          ['Bikini taille haute', 'swim-top-balconette-g4h-high', 'swim-bottom-highwaist-g4h-high'],
          ['Tankini', 'swim-top-tankini-g4h-high', 'swim-bottom-classic-g4h-high'],
          ['Trikini', 'swim-trikini-g4h-high', 'none'],
          ['Maillot de surf', 'swim-top-rashguard-g4h-high', 'swim-bottom-classic-g4h-high'],
          ['Maillot couvrant', 'swim-fullcover-g4h-high', 'none'],
        ];
        add(paired.map(([name, top, bottom]) => {
          const o = makeOutfit(top, bottom);
          return { ...o, name: `${name} · Gemini 4 Hydrogen (High)`, clothing: { ...o.clothing, laraShoes: false, accessories: false } };
        }));
      }}>Basiques 01 · Maillots · Gemini 4 Hydrogen (High)</button>
      <button className="btn btn-outline-primary btn-sm" onClick={() => {
        const paired: Array<[string, LaraTopId, LaraBottomId]> = [
          ['Brassière + legging', 'sport-top-bra-g4h-high', 'sport-bottom-legging-g4h-high'],
          ['Débardeur + legging', 'sport-top-tank-g4h-high', 'sport-bottom-legging-g4h-high'],
          ['Brassière + cycliste', 'sport-top-bra-g4h-high', 'sport-bottom-cycliste-g4h-high'],
          ['T-shirt + short de course', 'sport-top-tshirt-g4h-high', 'sport-bottom-runningshorts-g4h-high'],
          ['Débardeur + jupe-short', 'sport-top-tank-g4h-high', 'sport-bottom-skort-g4h-high'],
          ['Robe de tennis', 'sport-tennis-dress-g4h-high', 'none'],
          ['Combinaison de yoga', 'sport-yoga-unitard-g4h-high', 'none'],
          ['Justaucorps de danse', 'sport-dance-leotard-g4h-high', 'none'],
          ['Haut manches longues + legging évasé', 'sport-top-longsleeve-g4h-high', 'sport-bottom-flarelegging-g4h-high'],
          ['Sweat + jogging', 'sport-top-sweatshirt-g4h-high', 'sport-bottom-jogging-g4h-high'],
          ['Veste zippée + pantalon', 'sport-top-trackjacket-g4h-high', 'sport-bottom-trackpants-g4h-high'],
          ['Combinaison de cyclisme', 'sport-cycling-skinsuit-g4h-high', 'none'],
        ];
        add(paired.map(([name, top, bottom]) => {
          const o = makeOutfit(top, bottom);
          return { ...o, name: `${name} · Gemini 4 Hydrogen (High)`, clothing: { ...o.clothing, laraShoes: false, accessories: false } };
        }));
      }}>Basiques 02 · Sport · Gemini 4 Hydrogen (High)</button>
      <button className="btn btn-outline-primary btn-sm" onClick={() => {
        const paired: Array<[string, LaraTopId, LaraBottomId]> = [
          ['Combinaison streetwear', 'street-jumpsuit-hoodie-g4h-high', 'none'],
          ['Hoodie zippé sans manches', 'street-hoodie-sleeveless-g4h-high', 'sport-bottom-legging-g4h-high'],
          ['Hoodie zippé court manches longues', 'street-hoodie-crop-long-g4h-high', 'sport-bottom-legging-g4h-high'],
          ['Hoodie zippé court sans manches', 'street-hoodie-crop-sleeveless-g4h-high', 'sport-bottom-legging-g4h-high'],
          ['Robe hoodie zippée manches longues', 'street-dress-hoodie-long-g4h-high', 'none'],
          ['Robe hoodie zippée sans manches', 'street-dress-hoodie-sleeveless-g4h-high', 'none'],
        ];
        add(paired.map(([name, top, bottom]) => {
          const o = makeOutfit(top, bottom);
          return { ...o, name: `${name} · Gemini 4 Hydrogen (High)`, clothing: { ...o.clothing, laraShoes: false, accessories: false } };
        }));
      }}>Basiques 03 · Streetwear · Gemini 4 Hydrogen (High)</button>
      <button className="btn btn-outline-primary btn-sm" onClick={() => {
        const denimTops = LARA_TOP_SPECS.filter(s => s.id.startsWith('denim-') && s.id.endsWith('-g4h-high')).map(s => ({
          ...makeOutfit(s.id, s.isOnePiece ? 'none' : 'denim-jeans-classic-g4h-high'),
          name: s.label,
          clothing: { ...makeOutfit(s.id, s.isOnePiece ? 'none' : 'denim-jeans-classic-g4h-high').clothing, laraShoes: false, accessories: false },
        }));
        const denimBottoms = LARA_BOTTOM_SPECS.filter(s => s.id.startsWith('denim-') && s.id.endsWith('-g4h-high')).map(s => ({
          ...makeOutfit('none', s.id),
          name: s.label,
          clothing: { ...makeOutfit('none', s.id).clothing, laraShoes: false, accessories: false },
        }));
        add([...denimTops, ...denimBottoms]);
      }}>Basiques · Denim · Gemini 4 Hydrogen (High)</button>
      <button className="btn btn-outline-primary btn-sm" onClick={() => {
        const comparisons = LARA_BOTTOM_SPECS.filter(s => s.id.endsWith('-sol-high')).flatMap(s => {
          const original = LARA_BOTTOM_SPECS.find(o => o.id === s.id.replace('-sol-high', ''));
          return (original ? [original, s] : [s]).map(spec => { const outfit = makeOutfit('native', spec.id); return { ...outfit, name: spec.label, clothing: { ...outfit.clothing, laraShoes: false, accessories: false } }; });
        });
        const references = (['native', 'bikini'] as const).map(bottom => { const outfit = makeOutfit('native', bottom); return { ...outfit, name: bottom === 'native' ? 'Référence · Short natif' : 'Référence · Bikini natif', clothing: { ...outfit.clothing, laraShoes: false, accessories: false } }; });
        add([...references, ...comparisons]);
      }}>Comparer les bas · GPT-6.1-Sol high</button>
      <button className="btn btn-outline-primary btn-sm" onClick={() => add(LARA_BOTTOM_SPECS.map(s => ({ ...makeOutfit('native', s.id), name: s.label })))}>Ajouter tous les bas</button>
      <button className="btn btn-outline-primary btn-sm" onClick={() => add(wigs.map(w => ({ ...current, id: crypto.randomUUID(), name: w.name, hair: w.id, clothing: { ...current.clothing } })))}>Comparer toutes les perruques</button>
    </div></section></aside>}
    <section className={compareModels ? 'col-12' : 'col-12 col-xl-9'}>
      <div className="d-flex flex-wrap gap-2 mb-2">
        {[['Face', 0], ['Profil', Math.PI / 2], ['Dos', Math.PI], ['Trois-quarts', Math.PI / 4]].map(([label, value]) => (
          <button
            key={label}
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() => (compareModels ? setModelViewAngle(Number(value)) : setAngle(Number(value)))}
          >
            {label}
          </button>
        ))}
        {compareModels && (
          <>
            <button type="button" className={`btn btn-sm ${chestView ? 'btn-primary' : 'btn-outline-primary'}`} aria-pressed={chestView} onClick={toggleModelChestView}>Bustes</button>
            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={resetModelCamera}>Recadrer</button>
          </>
        )}
        <div className="btn-group btn-group-sm" role="group" aria-label="Projection caméra" title="Basculer Perspective / Orthographique (O / P / Num 5)">
          <button
            type="button"
            className={`btn ${projection === 'persp' ? 'btn-primary' : 'btn-outline-secondary'}`}
            aria-pressed={projection === 'persp'}
            onClick={() => setProjection('persp')}
          >
            Persp
          </button>
          <button
            type="button"
            className={`btn ${projection === 'ortho' ? 'btn-primary' : 'btn-outline-secondary'}`}
            aria-pressed={projection === 'ortho'}
            onClick={() => setProjection('ortho')}
          >
            Ortho
          </button>
        </div>
        {showSkeleton && selectedBone && <span className="badge text-bg-info align-self-center font-monospace">Os : {selectedBone}</span>}
        <span className="small text-secondary align-self-center">
          {compareModels
            ? 'Caméras liées · O/P : Ortho/Persp · D : anim · C : coupe · Alt+R : tenue · Espace : pause · ←/→ : images · K : squelettes · W : filaire'
            : 'O/P : Ortho/Persp · D : anim · C : coupe · Alt+R : tenue · souris : tourner · molette : zoom'}
        </span>
      </div>
      {compareModels ? (
        <>
          <SharedModelClock playback={playback} playing={playing} speed={speed} time={time} />
          <div className="d-flex flex-column gap-3">
            {MODEL_COMPARISON_ROWS.map(row => (
              <div key={row.id} className="d-flex flex-column gap-2">
                <h2 className="h6 text-secondary mb-0">{row.title}</h2>
                <div className="lara-model-grid">
                  {row.cards.map(card => {
                    const { model } = card;
                    const galbeControl = galbeControls.find(entry => entry.model.id === model.id);
                    const cardHair = card.isLaraStyle
                      ? (modelHaircut === 'original' ? card.defaultHair : modelHaircut)
                      : 'original';
                    const cardHairColor = card.isLaraStyle ? modelHairColor : 'naturel';
                    const cardHeightLabel = `${model.height.toFixed(1).replace('.', ',')} cm`;
                    return (
                      <section key={card.id} className="card overflow-hidden" aria-label={card.label} data-model={model.id}>
                        <div className="card-header d-flex justify-content-between align-items-center gap-2 py-2">
                          <strong className="small text-truncate">{card.label}</strong>
                          <span className="badge text-bg-light border text-secondary">{card.badge}</span>
                        </div>
                        <div className="lara-model-card-viewport">
                          <Canvas dpr={[1, 1.5]}>
                            <ModelCardScene bus={cameraBus} projection={projection} />
                            <GlobalSkeletonHelpers show={showSkeleton} selectedBoneName={selectedBone} onSelectBoneName={setSelectedBone} />
                            <NavigationEnabledContext.Provider value={false}>
                              <CharacterRuntimeProvider isPreview>
                                <ModelError>
                                  <Suspense fallback={null}>
                                    <Character
                                      id={model.id}
                                      variant={model.variant}
                                      name={card.label}
                                      modelPath={model.path}
                                      isLara={model.isLara !== false}
                                      targetHeight={model.height}
                                      isActive={false}
                                      isPreview
                                      isGridPartner
                                      instanceId={card.id}
                                      characterAnim={animation}
                                      previewPlayback={playback}
                                      previewOutfit={card.isLaraStyle ? modelPreviewOutfit : nonLaraPreviewOutfit}
                                      previewHaircut={cardHair}
                                      previewHairColor={cardHairColor}
                                      useNativeHead={card.isLaraStyle && useNativeHead}
                                      previewMorph={morphByModelId[model.id]}
                                      previewPosition={[0, 0, 0]}
                                      previewRotationY={0}
                                    />
                                  </Suspense>
                                </ModelError>
                              </CharacterRuntimeProvider>
                            </NavigationEnabledContext.Provider>
                          </Canvas>
                        </div>
                        <div className="card-footer py-2">
                          {galbeControl ? (
                            <label className="small d-flex flex-column gap-1 mb-0">
                              <span className="d-flex justify-content-between">
                                <span>Galbe</span>
                                <span className="text-secondary">{galbeControl.value === 0 ? 'Naturel' : galbeControl.value === 1 ? 'Classic 2' : `Classic 2 · ${Math.round(galbeControl.value * 100)} %`}</span>
                              </span>
                              <input
                                aria-label={`Galbe ${galbeControl.model.name}`}
                                aria-valuetext={galbeControl.value === 0 ? 'Naturel' : galbeControl.value === 1 ? 'Classic 2' : `Classic 2 · ${Math.round(galbeControl.value * 100)} %`}
                                className="form-range mb-0"
                                type="range"
                                min={0}
                                max={1}
                                step={0.01}
                                value={galbeControl.value}
                                onChange={e => galbeControl.onChange(Number(e.target.value))}
                              />
                              <span className="d-flex justify-content-between text-secondary"><span>Naturel</span><span>Classic 2</span></span>
                            </label>
                          ) : (
                            <span className="small text-secondary">
                              {card.id === 'body-native' ? `Silhouette de référence · ${cardHeightLabel}` : `${cardHeightLabel} · ${model.path.split('/').pop()}`}
                            </span>
                          )}
                        </div>
                      </section>
                    );
                  })}
                </div>
                {row.id === 'laras' && (
                  <section className="d-flex flex-column gap-2" aria-labelledby="lara-sims4-heading">
                    <div className="d-flex flex-wrap gap-2 justify-content-between align-items-center">
                      <h2 id="lara-sims4-heading" className="h6 text-secondary mb-0">Les Sims 4</h2>
                      {sims4Animation === null && (
                        <div className="d-flex align-items-center gap-2">
                          <span className="small text-secondary">Pose de repos</span>
                          <button className="btn btn-sm btn-outline-secondary" type="button" onClick={() => selectAnimation('sims4-idle-standing')}>
                            Jouer une animation commune Sims 4
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="lara-model-grid">
                      {SIMS4_CARDS.map(card => (
                        <Sims4ModelCard
                          key={card.id}
                          card={card}
                          animationName={sims4Animation}
                          bus={cameraBus}
                          projection={projection}
                          playback={playback}
                          wireframe={wireframe}
                          showSkeleton={showSkeleton}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="lara-outfit-viewport rounded border"><Canvas>
          {projection === 'ortho' ? (
            <OrthographicCamera makeDefault near={1} far={20000} />
          ) : (
            <PerspectiveCamera makeDefault position={[0, 450, 700]} near={1} far={20000} />
          )}
          <CameraLayers width={cameraWidth} rows={rows} framing={framing} centerY={centerY} projection={projection} /><color attach="background" args={['#202735']} /><ambientLight intensity={1.6} /><directionalLight position={[300, 500, 400]} intensity={2.5} /><directionalLight position={[-300, 200, -300]} intensity={1.5} />
          <OrbitControls key={projection} makeDefault target={[0, centerY, 0]} />
          <GlobalSkeletonHelpers show={showSkeleton} selectedBoneName={selectedBone} onSelectBoneName={setSelectedBone} />
          <Clock playback={playback} playing={playing} speed={speed} time={time} />
          <NavigationEnabledContext.Provider value={false}><CharacterRuntimeProvider isPreview>{displayed.map((o, i) => {
            const model = makeHumanModels.find(candidate => candidate.id === o.id) ?? nativeModel;
            return <group key={o.id} position={[(i % columns - (columns - 1) / 2) * spacing, ((rows - 1) / 2 - Math.floor(i / columns)) * 240, 0]}>
              <Grid args={[200, 180]} cellSize={20} sectionSize={100} fadeDistance={10000} />
              <Html position={[0, 200, 0]} center><button className={`btn btn-sm text-nowrap ${selected === o.id ? 'btn-primary' : 'btn-light'}`} title={o.name} onClick={() => setSelected(o.id)}>{i + 1}. {o.name.split(' · ')[0].replace(/^Bas maillot /, '')}{o.name.includes(' · ') && <span className="d-block small">{o.name.split(' · ').slice(1).join(' · ')}</span>}</button></Html>
              <ModelError><Suspense fallback={<Html center><span className="badge bg-secondary">Chargement…</span></Html>}>
                <Character id={model.id} variant={model.variant} name={o.name} modelPath={model.path} isLara={model.isLara !== false} targetHeight={model.height}
                  isActive={false} isPreview isGridPartner instanceId={o.id} characterAnim={animation} previewPlayback={playback}
                  previewOutfit={{ ...o.clothing, characterWireframe: wireframe }} previewHaircut={o.hair} previewHairColor={o.color}
                  previewMorph={morphByModelId[model.id]} previewPosition={[0, 0, 0]} previewRotationY={angle} />
              </Suspense></ModelError>
            </group>;
          })}</CharacterRuntimeProvider></NavigationEnabledContext.Provider>
        </Canvas></div>
      )}
    </section></div>
  </main>;
}
