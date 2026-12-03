import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Grid, Html, Line, OrbitControls } from '@react-three/drei';
import { Character } from '../scene/character/Character';
import { CharacterRuntimeProvider } from '../scene/character/CharacterRuntimeProvider';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import { NavigationEnabledContext } from '../scene/ai/navigation/NavigationContext';
import { GlobalSkeletonHelpers } from '../scene/utils/GlobalSkeletonHelpers';
import { WALKER_ANIM_OPTIONS } from '../scene/animOptions';
import { CHARACTERS, LARA_ASTRA, findCharacter } from '../scene/characterConfig';
import { Sims4ReferenceCharacter, type Sims4PlaybackState } from './Sims4ReferenceCharacter';
import { Sims4CatalogPanel } from './Sims4CatalogPanel';
import {
  SIMS4_CATEGORY_LABELS,
  SIMS4_GLB_PATH,
  SIMS4_META_PATH,
  getSims4CacheMixamoPath,
  sims4ClipToProjectAnimId,
  type Sims4CatalogClip,
  type Sims4Category,
  type Sims4ClipMeta,
  type Sims4LoadedInfo,
  type Sims4ReferenceMeta,
} from './sims4Types';
import './sims4Comparison.css';

const COMPARE_CHARACTER_IDS = [
  'native',
  'xbot',
  'ybot',
  'mannequin',
  LARA_ASTRA.id,
  'lara-gemini-4-neon-xhight-mka',
  'david',
  'alex',
  'james',
  'ivy',
] as const;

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

function ProjectClock({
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
  useFrame((_, delta) => {
    if (playing && playback.ready && playback.duration > 0) {
      timeRef.current = (timeRef.current + Math.min(delta, 0.1) * speed) % playback.duration;
    }
    playback.time = timeRef.current;
    playback.playing = playing;
  }, -1);
  return null;
}

function CameraInit() {
  const { camera } = useThree();
  useEffect(() => {
    camera.layers.enableAll();
    camera.position.set(0, 145, 440);
    camera.lookAt(0, 95, 0);
  }, [camera]);
  return null;
}

function HeightRuler({ targetHeightCm, simsHeightCm }: { targetHeightCm: number; simsHeightCm: number }) {
  const marks = useMemo(() => {
    const raw = [
      { y: 100, label: '100 cm', color: '#94a3b8' },
      { y: targetHeightCm, label: `${targetHeightCm.toFixed(1)} cm (Projet)`, color: '#f59e0b' },
      { y: simsHeightCm, label: `${simsHeightCm.toFixed(1)} cm (Sims 4)`, color: '#22d3ee' },
    ];
    return raw;
  }, [targetHeightCm, simsHeightCm]);

  return (
    <group position={[0, 0, -55]}>
      <Line points={[[0, 0, 0], [0, 210, 0]]} color="#64748b" lineWidth={1.5} />
      {marks.map((m) => (
        <group key={`${m.label}-${m.y}`}>
          <Line points={[[-150, m.y, 0], [150, m.y, 0]]} color={m.color} lineWidth={1} dashed dashSize={4} gapSize={4} />
          <Html position={[0, m.y, 0]} center>
            <span className="badge bg-dark bg-opacity-75 text-light border border-secondary font-monospace small text-nowrap">
              {m.label}
            </span>
          </Html>
        </group>
      ))}
    </group>
  );
}

function Sims4Timeline({
  playbackRef,
  onSeek,
}: {
  playbackRef: React.MutableRefObject<Sims4PlaybackState>;
  onSeek: (t: number) => void;
}) {
  const [pos, setPos] = useState({ time: 0, duration: 0 });
  useEffect(() => {
    const id = window.setInterval(() => {
      setPos({ time: playbackRef.current.time, duration: playbackRef.current.duration });
    }, 80);
    return () => window.clearInterval(id);
  }, [playbackRef]);

  return (
    <div className="d-flex align-items-center gap-2 flex-grow-1">
      <input
        aria-label="Position temporelle Sims 4"
        type="range"
        className="form-range mb-0"
        min={0}
        max={pos.duration || 0}
        step={1 / 30}
        value={Math.min(pos.time, pos.duration || 0)}
        onChange={(e) => {
          const t = Number(e.target.value);
          onSeek(t);
          setPos({ time: t, duration: pos.duration });
        }}
      />
      <span className="small font-monospace text-nowrap">
        {pos.time.toFixed(2)} / {pos.duration.toFixed(2)} s
      </span>
    </div>
  );
}

export function Sims4Comparison() {
  const [meta, setMeta] = useState<Sims4ReferenceMeta | null>(null);
  const [loadedInfo, setLoadedInfo] = useState<Sims4LoadedInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [clipLoading, setClipLoading] = useState<boolean>(false);

  const [sourceMode, setSourceMode] = useState<'preset' | 'catalog'>('preset');
  const [categoryFilter, setCategoryFilter] = useState<Sims4Category | 'all'>('all');
  const [simsAnim, setSimsAnim] = useState<string>('idle_standing');
  const [catalogClip, setCatalogClip] = useState<Sims4CatalogClip | null>(null);
  const [projectCharId, setProjectCharId] = useState<string>('native');
  const [projectAnim, setProjectAnim] = useState<string>(() => sims4ClipToProjectAnimId('idle_standing'));
  const [syncSims4Anim, setSyncSims4Anim] = useState<boolean>(true);

  const [playing, setPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<number>(1);
  const [angle, setAngle] = useState<number>(0);
  const [wireframe, setWireframe] = useState<boolean>(false);
  const [showSkeleton, setShowSkeleton] = useState<boolean>(
    () => new URLSearchParams(window.location.search).get('skeleton') === '1'
  );
  const [selectedBone, setSelectedBone] = useState<string | null>(null);
  const [scaleMode, setScaleMode] = useState<'real' | 'normalized'>('real');
  const [showRuler, setShowRuler] = useState<boolean>(true);

  const [seekState, setSeekState] = useState<{ time: number | null; version: number }>({ time: null, version: 0 });
  const simsPlaybackRef = useRef<Sims4PlaybackState>({ time: 0, duration: 0 });
  const projectTimeRef = useRef<number>(0);
  const projectPlayback = useMemo<PreviewPlayback>(
    () => ({ time: 0, duration: 0, ready: false, playing: true }),
    [projectAnim]
  );

  // Load companion metadata JSON if present
  useEffect(() => {
    let alive = true;
    fetch(SIMS4_META_PATH)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Sims4ReferenceMeta | null) => {
        if (!alive || !data) return;
        setMeta(data);
        if (data.clips.length > 0) {
          setSimsAnim((prev) => (data.clips.some((c) => c.name === prev) ? prev : data.clips[0].name));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Build unified clip list from metadata + loaded GLB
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
    () => (categoryFilter === 'all' ? allClips : allClips.filter((c) => c.category === categoryFilter)),
    [allClips, categoryFilter]
  );

  const activeClipMeta = useMemo(
    () => allClips.find((c) => c.name === simsAnim) ?? allClips[0] ?? null,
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

  const handleSelectSimsAnim = useCallback(
    (name: string) => {
      setSimsAnim(name);
      setSeekState((prev) => ({ time: 0, version: prev.version + 1 }));
      projectTimeRef.current = 0;
      if (syncSims4Anim) {
        const mapped = sims4ClipToProjectAnimId(name);
        if (WALKER_ANIM_OPTIONS.some((o) => o.value === mapped)) {
          setProjectAnim(mapped);
        }
      }
    },
    [syncSims4Anim]
  );

  const handleSelectCatalogClip = useCallback(
    (clip: Sims4CatalogClip) => {
      setCatalogClip(clip);
      setSimsAnim(clip.name);
      setSeekState((prev) => ({ time: 0, version: prev.version + 1 }));
      projectTimeRef.current = 0;
      if (syncSims4Anim) {
        setProjectAnim(getSims4CacheMixamoPath(clip.name));
      }
    },
    [syncSims4Anim]
  );

  const stepSimsAnim = useCallback(
    (delta: number) => {
      const list = filteredClips.length > 0 ? filteredClips : allClips;
      if (list.length === 0) return;
      const idx = list.findIndex((c) => c.name === simsAnim);
      const nextIdx = (idx + delta + list.length) % list.length;
      handleSelectSimsAnim(list[nextIdx].name);
    },
    [filteredClips, allClips, simsAnim, handleSelectSimsAnim]
  );

  const handleSeek = useCallback((t: number) => {
    setPlaying(false);
    setSeekState((prev) => ({ time: t, version: prev.version + 1 }));
    if (projectPlayback.duration > 0) {
      projectTimeRef.current = t % projectPlayback.duration;
      projectPlayback.time = projectTimeRef.current;
    }
  }, [projectPlayback]);

  // Keyboard shortcuts: Space (play/pause), Left/Right (prev/next clip), K (skeletons)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.code === 'Space') {
        event.preventDefault();
        setPlaying((p) => !p);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepSimsAnim(1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepSimsAnim(-1);
      } else if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setShowSkeleton((s) => !s);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepSimsAnim]);

  const restHeightCm = meta?.restHeightCm ?? loadedInfo?.measuredHeightCm ?? 184.3;
  const effectiveSimsScale = scaleMode === 'normalized' ? (projectChar.height / restHeightCm) * 100 : 100;
  const displayedSimsHeightCm = scaleMode === 'normalized' ? projectChar.height : restHeightCm;

  return (
    <main className="container-fluid p-2 p-lg-3 d-flex flex-column sims4-comparison">
      <header className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2 flex-shrink-0">
        <div className="d-flex flex-wrap align-items-baseline gap-2">
          <h1 className="h5 mb-0">
            <i className="bi bi-diamond-fill text-success me-2" aria-hidden="true" />
            Les Sims 4 (<code className="small">auRig</code>) · Comparateur 3D
          </h1>
          <span className="text-secondary small d-none d-xl-inline">
            1 unité = 1 cm · Y-up · face +Z
          </span>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <a className="btn btn-sm btn-outline-primary" href="/lara-outfit-comparison.html?models=1">
            Comparer modèles Lara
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

      <div className="row g-3 flex-grow-1 sims4-split-row">
        {/* Colonne gauche : sélection, catalogue et contrôles */}
        <aside className="col-12 col-lg-5 col-xl-4 d-flex flex-column gap-2 sims4-sidebar">
          <section className="card">
            <div className="card-body p-2 p-lg-3 d-flex flex-column gap-2">
              <div className="btn-group btn-group-sm w-100" role="group" aria-label="Source Sims 4">
                <button
                  type="button"
                  className={`btn ${sourceMode === 'preset' ? 'btn-primary' : 'btn-outline-primary'}`}
                  onClick={() => {
                    setSourceMode('preset');
                    if (catalogClip) {
                      const fallback = allClips[0]?.name ?? 'idle_standing';
                      handleSelectSimsAnim(fallback);
                    }
                  }}
                >
                  Lot essentiel ({allClips.length || 15})
                </button>
                <button
                  type="button"
                  className={`btn ${sourceMode === 'catalog' ? 'btn-primary' : 'btn-outline-primary'}`}
                  onClick={() => setSourceMode('catalog')}
                >
                  Catalogue complet (23 080)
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
                            const firstInCat = allClips.find((c) => c.category === cat);
                            if (firstInCat) handleSelectSimsAnim(firstInCat.name);
                          }
                        }}
                      >
                        {SIMS4_CATEGORY_LABELS[cat]}
                      </button>
                    ))}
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
                      value={simsAnim}
                      onChange={(e) => handleSelectSimsAnim(e.target.value)}
                    >
                      {filteredClips.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.label} ({c.duration.toFixed(2)} s)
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
                  listMaxHeight="32vh"
                  activeClipName={simsAnim}
                  onSelectClip={handleSelectCatalogClip}
                />
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-body p-2 p-lg-3 d-flex flex-column gap-2">
              <div className="row g-2">
                <div className="col-6">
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

                <div className="col-6">
                  <label className="form-label small mb-1 fw-semibold">Échelle Sims 4</label>
                  <select
                    className="form-select form-select-sm"
                    value={scaleMode}
                    onChange={(e) => setScaleMode(e.target.value as 'real' | 'normalized')}
                  >
                    <option value="real">Réelle ×100 ({restHeightCm.toFixed(1)} cm)</option>
                    <option value="normalized">Normalisée ({projectChar.height} cm)</option>
                  </select>
                </div>

                <div className="col-8">
                  <label className="form-label small mb-1 fw-semibold">Animation studio</label>
                  <select
                    className="form-select form-select-sm"
                    value={projectAnim}
                    onChange={(e) => {
                      setProjectAnim(e.target.value);
                      projectTimeRef.current = 0;
                    }}
                  >
                    {WALKER_ANIM_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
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

              <div className="d-flex align-items-center gap-2 pt-1">
                <button
                  type="button"
                  className="btn btn-sm btn-primary flex-shrink-0"
                  onClick={() => setPlaying((p) => !p)}
                  title="Lecture / Pause (Espace)"
                >
                  <i className={`bi ${playing ? 'bi-pause-fill' : 'bi-play-fill'} me-1`} aria-hidden="true" />
                  {playing ? 'Pause' : 'Lecture'}
                </button>
                <Sims4Timeline playbackRef={simsPlaybackRef} onSeek={handleSeek} />
              </div>

              <div className="d-flex flex-wrap align-items-center gap-3 small pt-1 border-top">
                <label
                  className="form-check-label d-inline-flex align-items-center gap-1"
                  title="Appliquer automatiquement la même animation Sims 4 retargetée sur le personnage du studio"
                >
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={syncSims4Anim}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setSyncSims4Anim(next);
                      if (next) {
                        const mapped = sourceMode === 'catalog'
                          ? getSims4CacheMixamoPath(simsAnim)
                          : sims4ClipToProjectAnimId(simsAnim);
                        if (sourceMode === 'catalog' || WALKER_ANIM_OPTIONS.some((o) => o.value === mapped)) {
                          setProjectAnim(mapped);
                          projectTimeRef.current = 0;
                        }
                      }
                    }}
                  />
                  Même anim Sims 4 sur notre perso
                </label>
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
                <label className="form-check-label d-inline-flex align-items-center gap-1">
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={showRuler}
                    onChange={(e) => setShowRuler(e.target.checked)}
                  />
                  Toise cm
                </label>
              </div>
            </div>
          </section>

          <footer className="small text-secondary d-none d-lg-block">
            Raccourcis : <kbd>Espace</kbd> lecture/pause · <kbd>←</kbd>/<kbd>→</kbd> clip · <kbd>K</kbd> squelettes
          </footer>
        </aside>

        {/* Colonne droite : viewport 3D plein cadre */}
        <section className="col-12 col-lg-7 col-xl-8 d-flex flex-column sims4-stage">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2 flex-shrink-0">
            <div className="d-flex flex-wrap gap-1 align-items-center">
              {(
                [
                  ['Face', 0],
                  ['Trois-quarts', Math.PI / 4],
                  ['Profil', Math.PI / 2],
                  ['Dos', Math.PI],
                ] as const
              ).map(([label, val]) => (
                <button
                  key={label}
                  type="button"
                  className={`btn btn-sm ${Math.abs(angle - val) < 0.01 ? 'btn-secondary' : 'btn-outline-secondary'}`}
                  onClick={() => setAngle(val)}
                >
                  {label}
                </button>
              ))}
              {showSkeleton && selectedBone && (
                <span className="badge text-bg-info font-monospace ms-2">Os : {selectedBone}</span>
              )}
            </div>

            <div className="d-flex flex-wrap gap-2 small">
              {clipLoading && (
                <span className="badge text-bg-info">Conversion Sims 4…</span>
              )}
              <span
                className="badge text-bg-success font-monospace"
                title="Dans Les Sims 4, le squelette adulte auRig mesure nativement ~184,3 cm (yeux à 174,5 cm, bassin à 101,2 cm dans le repère métrique EA conçu pour la grille 1 m)."
              >
                Sims 4 (auRig) : {displayedSimsHeightCm.toFixed(1)} cm · {loadedInfo?.boneCount ?? meta?.boneCount ?? 165} os
              </span>
              <span className="badge text-bg-warning text-dark font-monospace">
                {projectChar.name} : {projectChar.height} cm
              </span>
              {(sourceMode === 'catalog' || activeClipMeta) && (
                <span className="badge text-bg-dark font-monospace" title="Nom CLIP Sims 4 source">
                  {sourceMode === 'catalog' ? simsAnim : activeClipMeta!.sourceClip}
                </span>
              )}
            </div>
          </div>

          <div className="sims4-viewport flex-grow-1 rounded border overflow-hidden">
            <Canvas shadows camera={{ position: [0, 145, 440], fov: 35, near: 1, far: 15000 }}>
              <CameraInit />
              <color attach="background" args={['#1b2230']} />
              <ambientLight intensity={1.35} />
              <directionalLight position={[260, 420, 320]} intensity={2.3} castShadow />
              <directionalLight position={[-260, 180, -240]} intensity={1.2} />
              <OrbitControls makeDefault target={[0, 95, 0]} />

              <Grid
                args={[500, 360]}
                cellSize={20}
                cellThickness={0.6}
                cellColor="#334155"
                sectionSize={100}
                sectionThickness={1.2}
                sectionColor="#64748b"
                fadeDistance={6000}
              />

              {showRuler && <HeightRuler targetHeightCm={projectChar.height} simsHeightCm={displayedSimsHeightCm} />}

              <GlobalSkeletonHelpers
                show={showSkeleton}
                selectedBoneName={selectedBone}
                onSelectBoneName={setSelectedBone}
              />
              <ProjectClock playback={projectPlayback} playing={playing} speed={speed} timeRef={projectTimeRef} />

              {/* Left: Sims 4 Reference Character (auRig + AnimationMixer) */}
              <group position={[-75, 0, 0]}>
                <Html position={[0, displayedSimsHeightCm + 42, 0]} center>
                  <div className="badge bg-success text-white text-nowrap shadow-sm">
                    Sims 4 · {activeClipMeta?.label ?? simsAnim}
                  </div>
                </Html>
                <ViewportErrorBoundary>
                  <Sims4ReferenceCharacter
                    glbPath={SIMS4_GLB_PATH}
                    animationName={simsAnim}
                    playing={playing}
                    speed={speed}
                    seekTime={seekState.time}
                    seekVersion={seekState.version}
                    scale={effectiveSimsScale}
                    rotationY={angle}
                    wireframe={wireframe}
                    showSkeleton={showSkeleton}
                    playbackRef={simsPlaybackRef}
                    onLoaded={(info) => {
                      setLoadedInfo(info);
                      setLoadError(null);
                      if (info.clipNames.length > 0) {
                        setSimsAnim((prev) => (info.clipNames.includes(prev) ? prev : info.clipNames[0]));
                      }
                    }}
                    onClipLoading={setClipLoading}
                    onError={setLoadError}
                  />
                </ViewportErrorBoundary>
              </group>

              {/* Right: Project Reference Character */}
              <group position={[75, 0, 0]}>
                <Html position={[0, projectChar.height + 22, 0]} center>
                  <div className="badge bg-warning text-dark text-nowrap shadow-sm">
                    {projectChar.emoji} {projectChar.name} · {projectAnim}
                  </div>
                </Html>
                <ViewportErrorBoundary>
                  <NavigationEnabledContext.Provider value={false}>
                    <CharacterRuntimeProvider isPreview>
                      <Suspense fallback={null}>
                        <Character
                          id={projectChar.id}
                          variant={projectChar.variant}
                          name={projectChar.name}
                          modelPath={projectChar.path}
                          isLara={projectChar.isLara !== false}
                          targetHeight={projectChar.height}
                          isActive={false}
                          isPreview
                          isGridPartner
                          instanceId={`sims4-compare-${projectChar.id}`}
                          characterAnim={projectAnim}
                          previewPlayback={projectPlayback}
                          previewOutfit={{ characterWireframe: wireframe }}
                          previewPosition={[0, 0, 0]}
                          previewRotationY={angle}
                        />
                      </Suspense>
                    </CharacterRuntimeProvider>
                  </NavigationEnabledContext.Provider>
                </ViewportErrorBoundary>
              </group>
            </Canvas>
          </div>
        </section>
      </div>
    </main>
  );
}
