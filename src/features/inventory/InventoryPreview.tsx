import { PreviewCameraKeyboardController } from './PreviewCameraKeyboardController';
import { GroundDatumLines } from './GroundDatumLines';
import { PreviewCameraControls } from './PreviewCameraControls';
import { usePreviewViewStore } from './usePreviewViewStore';
import { SIMS4_DOG_LIFE_CLIPS } from '../scene/items/dogLifeClips';
import { SIMS4_DOG_ESSENTIAL_PRESETS } from '../sims4-comparison/sims4DogTypes';
import type { Sims4MultiActorScene } from '../sims4-comparison/sims4MultiActors';
import '../scene/utils/zeroEnergyLights';
import { disposeModelResources } from '../scene/utils/disposeModelResources';
import { enableWireframe } from '../scene/utils/wireframe';
import { OptimizedGlassContext, SCENE_GLASS_ITEM_IDS } from '../scene/utils/useSceneGlass';
import type { SceneItemProps } from '@shared/types';
import { useState, useRef, useLayoutEffect, useCallback, useEffect, Suspense, useMemo, type ReactNode } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import { Html, Line, Grid } from '@react-three/drei';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as THREE from 'three';
import { type InventoryItem, type StorageSpace } from './inventoryData';
import { SCENE_REGISTRY } from './previewRegistry';
import { getActionDef, getPreviewActionIds, getActionLabel, toggleObjectAction } from '@features/scene/objectActionRegistry';
import { GlobalSkeletonHelpers } from '@features/scene/utils/GlobalSkeletonHelpers';
import { GroundPoint } from '@features/scene/character/GroundPoint';
import { SkeletonHierarchyPanel } from '@features/scene/utils/SkeletonHierarchyPanel';
import type { SkeletonGroup } from '@features/scene/utils/skeletonTypes';
import { WALKER_ANIM_OPTIONS } from '@features/scene/animOptions';
import { findAppAnimation } from './appAnimationsCatalog';
import { resolveAnimationId } from '@features/scene/animations/animationResolver';
import { resolveMultiActorPreviewParticipants, type MultiActorAnimation } from '@features/scene/animations/multiActorAnimations';
import type { AnimationHeatmapDisplay } from '@features/scene/animations/ActorAnimationHeatmap';
import { CHARACTERS } from '@features/scene/characterConfig';
import { SkySphere } from '@features/scene/SkySphere';
import { useAnimPreviewStore } from './useAnimPreviewStore';
import { WigFitPanel } from './WigFitPanel';
import { AnimFrameController } from './AnimFrameController';
import { buildPreviewSimPlan, getPreviewSmartObject } from './smartObjectPreviewSim';
import { PREVIEW_SIM_ACTORS, SmartObjectPreviewActor, type PreviewSimActorId, type PreviewSimStatus } from './SmartObjectPreviewActor';
import { useSceneStore, getSceneActionValue } from '@features/scene/store/useSceneStore';
import { DevToolsGroups } from '@features/scene/DevToolsOverlay';
import { DevToolsCollector } from '@features/scene/DevToolsCollector';
import { ViewControlBar } from '@features/scene/ViewControlBar';
import { TOOLBAR_BUTTON_CLASS } from '@features/scene/toolbarStyles';
import { useIsMobile } from '@shared/hooks/useIsMobile';

export interface GlbDebugStats {
  fileSize?: number;
  triangles: number;
  drawCalls: number;
  glbPath?: string;
}

const glbSizeCache = new Map<string, number>();
const pendingGlbSizeRequests = new Map<string, Promise<number | undefined>>();

function ensureGlbFileSize(path: string, onLoaded?: () => void): number | undefined {
  if (!path) return 0;
  const cached = glbSizeCache.get(path);
  if (cached !== undefined) return cached;
  let pending = pendingGlbSizeRequests.get(path);
  if (!pending) {
    pending = fetch(path, { method: 'HEAD' })
      .then(res => {
        const len = res.headers.get('content-length');
        const sz = len ? parseInt(len, 10) : NaN;
        if (!isNaN(sz)) {
          glbSizeCache.set(path, sz);
          return sz;
        }
        return undefined;
      })
      .catch(() => undefined)
      .finally(() => {
        pendingGlbSizeRequests.delete(path);
      });
    pendingGlbSizeRequests.set(path, pending);
  }
  if (onLoaded) {
    void pending.then(sz => {
      if (sz !== undefined) onLoaded();
    });
  }
  return undefined;
}

function GlbScene({ glbPath, onSize, onStats }: { glbPath: string; onSize?: () => void; onStats?: (s: GlbDebugStats) => void }) {
  const [scene, setScene] = useState<THREE.Group | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);

  useFrame((_, delta) => {
    mixerRef.current?.update(delta);
  });

  useEffect(() => {
    const draco = new DRACOLoader(); draco.setDecoderPath('/draco/');
    const loader = new GLTFLoader(); loader.setDRACOLoader(draco);
    let cancelled = false;

    // Fetch file size if not cached
    if (glbPath) {
      ensureGlbFileSize(glbPath);
    }

    loader.load(glbPath, gltf => {
      if (cancelled) {
        disposeModelResources(gltf.scene);
      } else {
        // Normaliser l'échelle si le modèle est en mètres (IKEA models < 5 unités de haut/large)
        const rawBox = new THREE.Box3().setFromObject(gltf.scene);
        const rawSize = rawBox.getSize(new THREE.Vector3());
        const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
        if (maxDim > 0 && maxDim < 5) {
          gltf.scene.scale.setScalar(100);
        }

        setScene(gltf.scene);

        if (gltf.animations && gltf.animations.length > 0) {
          const mixer = new THREE.AnimationMixer(gltf.scene);
          gltf.animations.forEach(clip => {
            mixer.clipAction(clip).play();
          });
          mixerRef.current = mixer;
        }

        // Compute geometry stats
        let tris = 0;
        let meshes = 0;
        gltf.scene.traverse((node: any) => {
          if (node.isMesh && node.geometry) {
            meshes++;
            const geom = node.geometry as THREE.BufferGeometry;
            if (geom.index) {
              tris += geom.index.count / 3;
            } else if (geom.attributes?.position) {
              tris += geom.attributes.position.count / 3;
            }
          }
        });
        const sz = glbSizeCache.get(glbPath);
        onStats?.({
          fileSize: sz,
          triangles: Math.round(tris),
          drawCalls: meshes,
        });
      }
    }, undefined, () => undefined);
    return () => {
      cancelled = true;
      draco.dispose();
      mixerRef.current?.stopAllAction();
      mixerRef.current = null;
      setScene(previous => {
        if (previous) disposeModelResources(previous);
        return null;
      });
    };
  }, [glbPath, onStats]);

  useLayoutEffect(() => {
    if (scene) onSize?.();
  }, [scene, onSize]);

  if (!scene) return null;
  return <primitive object={scene} dispose={null} />;
}

function Dimensions({ dims, worldSize, grounded = false }: { dims: { w: number, d: number, h: number }; worldSize: { x: number; y: number; z: number }; grounded?: boolean; }) {
  const hx = worldSize.x / 2, hy = worldSize.y / 2, hz = worldSize.z / 2, off = Math.max(5, Math.min(worldSize.x, worldSize.z) * 0.1), LC = '#0058a3';
  const pill: React.CSSProperties = { background: 'rgba(255, 255, 255, 0.4)', padding: '2px 5px', color: LC, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', pointerEvents: 'none', borderRadius: 3 };

  const axes = useMemo(() => {
    const h = new THREE.AxesHelper(Math.max(20, Math.max(worldSize.x, worldSize.y, worldSize.z) * 0.25));
    h.renderOrder = 999; (h.material as THREE.Material).depthTest = false;
    return h;
  }, [worldSize.x, worldSize.y, worldSize.z]);

  const groupY = grounded ? 0 : -hy;

  return (
    <group position={[0, groupY, 0]}>
      <primitive object={axes} />
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.5, 2, 32]} />
        <meshBasicMaterial color={LC} transparent opacity={0.3} side={THREE.DoubleSide} />
      </mesh>

      {/* Height */}
      <Line points={[[hx + off, 0, hz], [hx + off, hy * 2, hz]]} color={LC} lineWidth={1.5} />
      <Html position={[hx + off, hy, hz]} center distanceFactor={150}><div style={pill}>{dims.h} cm</div></Html>

      {/* Width */}
      <Line points={[[-hx, 0, hz], [-hx, -off, hz + off]]} color={LC} lineWidth={1.5} />
      <Line points={[[ hx, 0, hz], [ hx, -off, hz + off]]} color={LC} lineWidth={1.5} />
      <Line points={[[-hx, -off, hz + off], [hx, -off, hz + off]]} color={LC} lineWidth={1.5} />
      <Html position={[0, -off, hz + off]} center distanceFactor={150}><div style={pill}>{dims.w} cm</div></Html>

      {/* Depth */}
      <Line points={[[hx, 0, -hz], [hx + off, 0, -hz - off]]} color={LC} lineWidth={1.5} />
      <Line points={[[hx, 0,  hz], [hx + off, 0,  hz + off]]} color={LC} lineWidth={1.5} />
      <Line points={[[hx + off, 0, -hz - off], [hx + off, 0, hz + off]]} color={LC} lineWidth={1.5} />
      <Html position={[hx + off, 0, 0]} center distanceFactor={150} rotation={[0, Math.PI / 2, 0]}><div style={pill}>{dims.d} cm</div></Html>
    </group>
  );
}

function WalkDebugGround() {
  const ref = useRef<THREE.Group>(null!);
  useFrame(() => {
    const state = useAnimPreviewStore.getState();
    ref.current.position.z = -state.currentTime * (state.walkCycleSpeed ?? 0);
  });
  return <group ref={ref}><Grid infiniteGrid followCamera={false} fadeDistance={800} cellColor="#777777" sectionColor="#444444" cellSize={10} sectionSize={50} position={[0, -0.01, 0]} /></group>;
}

function PreviewEnvironment({ showGrid, neutralLighting }: { showGrid: boolean; neutralLighting: boolean }) {
  const neutralBackground = useMemo(() => new THREE.Color('#d2d2d2'), []);
  const { scene } = useThree();
  useLayoutEffect(() => { if (neutralLighting) scene.environment = null; }, [scene, neutralLighting]);

  useFrame(({ scene }) => {
    scene.background = neutralBackground;
  });

  return neutralLighting ? null : <SkySphere envOnly={showGrid} showSpaceBackdrop={false} />;
}

function CenteredItem({ Component, actionState, item, grounded = false, preserveOrigin = false, showDims = false, wireframe = false, glbPath, onTargetChange, onBoundsChange, onBoxMeasured, onStats, children }: { Component?: any; actionState: Record<string, any>; item: PreviewTarget; grounded?: boolean; preserveOrigin?: boolean; showDims?: boolean; wireframe?: boolean; glbPath?: string; onTargetChange?: (t: [number, number, number]) => void; onBoundsChange?: (radius: number) => void; onBoxMeasured?: (box: THREE.Box3) => void; onStats?: (s: GlbDebugStats) => void; children?: ReactNode; }) {
  const PreviewComponent = useMemo(() => Component ?? function GlbPreview({ onSize }: SceneItemProps) {
    return <GlbScene glbPath={glbPath!} onSize={() => onSize(new THREE.Vector3())} onStats={onStats} />;
  }, [Component, glbPath, onStats]);
  const outerRef = useRef<THREE.Group>(null!), innerRef = useRef<THREE.Group>(null!);
  const invalidate = useThree(state => state.invalidate);
  const [worldSize, setWorldSize] = useState<{ x: number; y: number; z: number } | null>(null);
  const lastTargetYRef = useRef<number | null>(null);
  const lastRadiusRef = useRef<number | null>(null);
  const lastStatsRef = useRef<{ sz?: number; tris: number; calls: number; glbPath?: string } | null>(null);

  useLayoutEffect(() => {
    if (wireframe) return enableWireframe(innerRef.current, invalidate);
  }, [wireframe, actionState, item, PreviewComponent, invalidate]);

  const fit = useCallback(() => {
    if (!outerRef.current || !innerRef.current) return;
    outerRef.current.scale.set(1, 1, 1); outerRef.current.position.set(0, 0, 0); outerRef.current.updateMatrixWorld(true);

    const box = new THREE.Box3();
    let totalTris = 0;
    let totalMeshes = 0;
    let previewGlbPathOverride: string | undefined;
    innerRef.current.traverse(o => {
      if ((o as THREE.Mesh).isMesh && o.visible) {
        let p: THREE.Object3D | null = o;
        let isVis = true;
        while (p && p !== innerRef.current) {
          if (!p.visible || p.userData.debugOverlay || p.type.includes('Helper') || p.name === 'GroundPoint') {
            isVis = false;
            break;
          }
          p = p.parent;
        }
        if (isVis) {
          const mesh = o as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          totalMeshes++;
          if (previewGlbPathOverride === undefined && mesh.userData?.previewGlbPath !== undefined) {
            previewGlbPathOverride = mesh.userData.previewGlbPath;
          }
          if (mesh.geometry) {
            if (mesh.geometry.index) {
              totalTris += mesh.geometry.index.count / 3;
            } else if (mesh.geometry.attributes?.position) {
              totalTris += mesh.geometry.attributes.position.count / 3;
            }
          }
          const meshBox = new THREE.Box3().setFromObject(o);
          if (!meshBox.isEmpty()) {
            box.union(meshBox);
          }
        }
      }
    });

    if (totalMeshes > 0 && onStats) {
      const effectiveGlbPath = previewGlbPathOverride !== undefined ? previewGlbPathOverride : glbPath;
      const sz = effectiveGlbPath !== undefined ? ensureGlbFileSize(effectiveGlbPath, fit) : undefined;
      const tris = Math.round(totalTris);
      if (
        !lastStatsRef.current ||
        lastStatsRef.current.sz !== sz ||
        lastStatsRef.current.tris !== tris ||
        lastStatsRef.current.calls !== totalMeshes ||
        lastStatsRef.current.glbPath !== effectiveGlbPath
      ) {
        lastStatsRef.current = { sz, tris, calls: totalMeshes, glbPath: effectiveGlbPath };
        onStats({
          fileSize: sz,
          triangles: tris,
          drawCalls: totalMeshes,
          glbPath: effectiveGlbPath,
        });
      }
    }

    if (box.isEmpty()) return;

    // Dimensions réelles en cm (1 unité = 1 cm)
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    setWorldSize(prev => {
      if (
        prev &&
        Math.abs(prev.x - size.x) < 0.01 &&
        Math.abs(prev.y - size.y) < 0.01 &&
        Math.abs(prev.z - size.z) < 0.01
      ) {
        return prev;
      }
      return { x: size.x, y: size.y, z: size.z };
    });

    // Offset outer group to center the item in X/Z
    const px = preserveOrigin ? 0 : -center.x;
    const pz = preserveOrigin ? 0 : -center.z;

    if (grounded) {
      // Les personnages conservent leur origine au sol, quelle que soit la pose.
      outerRef.current.position.set(px, preserveOrigin ? 0 : -box.min.y, pz);
    } else {
      // Center vertically in view
      outerRef.current.position.set(px, -center.y, pz);
    }
    onBoxMeasured?.(box.clone());

    const isWigCategory = Boolean(item && 'category' in item && (item as any).category === 'wigs');
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const newRadius = Math.max(12, sphere.radius * (isWigCategory ? 0.62 : 1));
    if (lastRadiusRef.current === null || Math.abs(lastRadiusRef.current - newRadius) > 0.5) {
      lastRadiusRef.current = newRadius;
      onBoundsChange?.(newRadius);
    }

    if (onTargetChange) {
      const targetY = grounded ? (isWigCategory ? size.y * 0.58 : preserveOrigin ? center.y : size.y / 2) : 0;
      if (lastTargetYRef.current === null || Math.abs(lastTargetYRef.current - targetY) > 0.1) {
        lastTargetYRef.current = targetY;
        onTargetChange([0, targetY, 0]);
      }
    }
  }, [grounded, preserveOrigin, onTargetChange, onBoundsChange, onBoxMeasured, onStats, glbPath, item]);

  useLayoutEffect(() => {
    lastStatsRef.current = null;
    lastRadiusRef.current = null;
    lastTargetYRef.current = null;

    // If glbPath is present, trigger size fetch
    if (glbPath) {
      ensureGlbFileSize(glbPath, fit);
    }

    // Retries to ensure async GLTF / cloned components (like Variera) compute matrices & meshes
    fit();
    const t1 = setTimeout(fit, 60);
    const t2 = setTimeout(fit, 250);
    const t3 = setTimeout(fit, 800);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [fit, item?.id, glbPath]);

  return (
    <group>
      <group ref={outerRef}>
        <group ref={innerRef}>
          <PreviewComponent item={item ?? {} as any} isPreview actionState={actionState} onSize={fit} />
        </group>
        {children}
      </group>
      {showDims && item?.dims && worldSize && <Dimensions dims={item.dims} worldSize={worldSize} grounded={grounded} />}
    </group>
  );
}

const NON_HUMAN_CHARACTER_IDS = ['ushiro', 'shiba-inu', 'black-hornet-drone', 'ring-drone-cam'];
const USHIRO_SIMS4_CLIP_VALUES = new Set<string>(Object.values(SIMS4_DOG_LIFE_CLIPS));
const USHIRO_SIMS4_ANIM_OPTIONS = SIMS4_DOG_ESSENTIAL_PRESETS.filter(p => USHIRO_SIMS4_CLIP_VALUES.has(p.value));

function buildDefaultActionStates(itemId?: string, initialMultiActorAnim?: MultiActorAnimation, initialMultiActorPartner?: string): Record<string, any> {
  const studioState = useSceneStore.getState();
  const next: Record<string, any> = {};
  if (itemId) {
    for (const id of getPreviewActionIds(itemId)) {
      const value = getSceneActionValue(id, studioState);
      if (value !== undefined) next[id] = value;
    }
  }
  if (initialMultiActorAnim) {
    next.multiActorAnimDef = initialMultiActorAnim;
    next.multiActorPartnerId = initialMultiActorPartner || (itemId === 'dinatih' ? 'simsa' : 'dinatih');
  }
  return next;
}

function RegistryScene({ item, actionState, showDims, wireframe, onTargetChange, onBoundsChange, onBoxMeasured, onStats, children }: { item: InventoryItem; actionState: Record<string, any>; showDims: boolean; wireframe: boolean; onTargetChange?: (t: [number, number, number]) => void; onBoundsChange?: (r: number) => void; onBoxMeasured?: (box: THREE.Box3) => void; onStats?: (s: GlbDebugStats) => void; children?: ReactNode; }) {
  const Component = SCENE_REGISTRY[item.id], isCharacter = item.category === 'characters' || item.category === 'animals' || (item.category === 'robots' && !['unitree-g1', 'unitree-go2', 'unitree-as2w', 'raph-rover', 'jumper-robot', 'microduck'].includes(item.id));
  return (
    <>
      <CenteredItem Component={Component} actionState={actionState} item={item} grounded={true} preserveOrigin={isCharacter} showDims={showDims} wireframe={wireframe} glbPath={item.glbPath} onTargetChange={onTargetChange} onBoundsChange={onBoundsChange} onBoxMeasured={onBoxMeasured} onStats={onStats}>
        {children}
      </CenteredItem>
      {(!isCharacter || NON_HUMAN_CHARACTER_IDS.includes(item.id)) && <GroundPoint />}
    </>
  );
}

function PhotoGallery({ photos, referenceSheet, initialIndex = 0, onIndexChange }: { photos: string[], referenceSheet?: string, initialIndex?: number, onIndexChange?: (i: number) => void }) {
  const [idx, setIdx] = useState(initialIndex);
  useEffect(() => {
    setIdx(initialIndex);
  }, [initialIndex]);

  const handleNext = () => {
    const next = (idx + 1) % photos.length;
    setIdx(next);
    onIndexChange?.(next);
  };
  const handlePrev = () => {
    const prev = (idx - 1 + photos.length) % photos.length;
    setIdx(prev);
    onIndexChange?.(prev);
  };

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#f0f0f0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <img src={photos[idx]} alt={photos[idx] === referenceSheet ? 'Référence radiographique : squelette et rig, vues Anterior, Lateral, Posterior et Dorsal' : `Photo ${idx + 1}`} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', display: 'block' }} />
      <a href={photos[idx]} target="_blank" rel="noreferrer" className="btn btn-sm btn-light border position-absolute top-0 end-0 m-2" aria-label="Ouvrir l’image en pleine résolution">
        <i className="bi bi-arrows-fullscreen me-1" aria-hidden="true" />Pleine résolution
      </a>
      {photos.length > 1 && (
        <>
          <button onClick={handlePrev} className="btn btn-sm btn-light border shadow-sm position-absolute start-0 top-50 translate-middle-y ms-1">‹</button>
          <button onClick={handleNext} className="btn btn-sm btn-light border shadow-sm position-absolute end-0 top-50 translate-middle-y me-1">›</button>
          <div style={{ position: 'absolute', bottom: 30, left: 0, right: 0, textAlign: 'center', fontSize: 10, color: '#666', pointerEvents: 'none' }}>{idx + 1} / {photos.length}</div>
        </>
      )}
    </div>
  );
}

type PreviewTarget = InventoryItem | StorageSpace | null;


export function InventoryPreview({
  item,
  width = '100%',
  height = '100%',
  hideFooter = false,
  initialMultiActorAnim,
  initialMultiActorPartner,
  multiActorScene,
  initialAnim,
  resolveClipUrl,
  hideAnimFrameController = false,
  hideViewControlBar = false,
  showPhotoGallery = true,
  defaultShowGrid = false,
  neutralLighting = false,
  defaultAutoRotate = true,
  defaultShowMiniPerf,
  preserveStateOnItemChange = false,
  externalHairColor,
  externalLaraVariant,
  onGlbStats,
  onSelectItemId: _onSelectItemId,
  toolbarPrefix,
  afterToolbarActions,
}: {
  item: PreviewTarget;
  width?: string | number;
  height?: string | number;
  hideFooter?: boolean;
  initialMultiActorAnim?: MultiActorAnimation;
  initialMultiActorPartner?: string;
  multiActorScene?: Sims4MultiActorScene;
  initialAnim?: string;
  resolveClipUrl?: (clipName: string) => string;
  hideAnimFrameController?: boolean;
  hideViewControlBar?: boolean;
  showPhotoGallery?: boolean;
  defaultShowGrid?: boolean;
  neutralLighting?: boolean;
  defaultAutoRotate?: boolean;
  defaultShowMiniPerf?: boolean;
  preserveStateOnItemChange?: boolean;
  externalHairColor?: string;
  externalLaraVariant?: string;
  onGlbStats?: (s: GlbDebugStats | null) => void;
  onSelectItemId?: (id: string) => void;
  toolbarPrefix?: ReactNode;
  afterToolbarActions?: ReactNode;
}) {
  const isMobile = useIsMobile();
  const walkDebug = useAnimPreviewStore(state => state.walkDebug);
  const [showMiniPerf, setShowMiniPerf] = useState(() => defaultShowMiniPerf !== undefined ? defaultShowMiniPerf : !isMobile);
  const glbPath = item && 'glbPath' in item ? item.glbPath : undefined;
  const referenceSheet = item && 'referenceSheet' in item ? item.referenceSheet : undefined;
  const itemPhotos = item && 'photos' in item ? item.photos : undefined;
  const photos = referenceSheet ? [...(itemPhotos ?? []), referenceSheet] : itemPhotos;
  const hasRegistry = item ? !!SCENE_REGISTRY[item.id] : false, has3D = !!glbPath || hasRegistry, hasPhotos = showPhotoGallery && !!photos && photos.length > 0;
  const actionKeys = item && (!('category' in item && item.category === 'characters') || ['unitree-g1', 'unitree-go2', 'unitree-as2w', 'raph-rover', 'jumper-robot', 'microduck'].includes(item.id))
    ? getPreviewActionIds(item.id)
    : [];
  const [actionStates, setActionStates] = useState<Record<string, any>>(() => buildDefaultActionStates(item?.id, initialMultiActorAnim, initialMultiActorPartner)), [viewMode, setViewMode] = useState<'3d' | 'photos'>('3d'), [showDims, setShowDims] = useState(false), [autoRotate, setAutoRotate] = useState(defaultAutoRotate && !usePreviewViewStore.getState().pose);
  const [target, setTarget] = useState<[number, number, number]>([0, 0, 0]);
  const [boundsRadius, setBoundsRadius] = useState<number>(50);
  const initialFraming = useRef<{ target?: [number, number, number]; radius?: number }>({});
  const handleTargetChange = useCallback((next: [number, number, number]) => {
    if (preserveStateOnItemChange && initialFraming.current.target) return;
    initialFraming.current.target = next;
    setTarget(next);
  }, [preserveStateOnItemChange]);
  const handleBoundsChange = useCallback((next: number) => {
    if (preserveStateOnItemChange && initialFraming.current.radius !== undefined) return;
    initialFraming.current.radius = next;
    setBoundsRadius(next);
  }, [preserveStateOnItemChange]);
  const savedGrid = usePreviewViewStore(state => state.showGrid);
  const showGrid = savedGrid ?? defaultShowGrid;
  const setShowGrid = (update: (value: boolean) => boolean) => usePreviewViewStore.setState({ showGrid: update(showGrid) });
  const [optimizedGlass, setOptimizedGlass] = useState(false);
  const [photoIdx, setPhotoIdx] = useState(0);
  const previewView = usePreviewViewStore(state => state.view);
  const setPreviewView = (view: string) => usePreviewViewStore.setState({ view, pose: null });
  const handleResetPreviewView = useCallback(() => {
    setPreviewView('free');
    setAutoRotate(false);
    useSceneStore.getState().setCameraProjection('persp');
    document.dispatchEvent(new CustomEvent('camera-view', { detail: { key: 'free', projection: 'persp' } }));
  }, []);
  const cameraProjection = useSceneStore(state => state.cameraProjection);
  const layers = useSceneStore(state => state.layers);
  const toggleLayer = useSceneStore(state => state.toggleLayer);
  const wireframe = !!layers.wireframe;
  const showSkeleton = !!layers.skeleton;
  const setWireframe = useCallback((updater: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof updater === 'function' ? updater(!!useSceneStore.getState().layers.wireframe) : updater;
    if (next !== !!useSceneStore.getState().layers.wireframe) {
      toggleLayer('wireframe');
    }
  }, [toggleLayer]);

  const [selectedBoneName, setSelectedBoneName] = useState<string | null>(null);
  const [skeletonGroups, setSkeletonGroups] = useState<SkeletonGroup[]>([]);
  const [showBoneTree, setShowBoneTree] = useState<boolean>(false);
  const [simulateMotion, setSimulateMotion] = useState<boolean>(true);
  const lastSoloAnimRef = useRef<string>('idle');
  const [simActive, setSimActive] = useState(false);
  const [simSlotId, setSimSlotId] = useState('lounge');
  const [simActorId, setSimActorId] = useState<PreviewSimActorId>('dinatih');
  const [simRunKey, setSimRunKey] = useState(0);
  const [simPaused, setSimPaused] = useState(false);
  const [simLoop, setSimLoop] = useState(true);
  const [simShowDebug, setSimShowDebug] = useState(true);
  const [simStatus, setSimStatus] = useState<PreviewSimStatus | null>(null);
  const [simBox, setSimBox] = useState<THREE.Box3 | null>(null);
  const handleLoopReplay = useCallback(() => setSimRunKey(k => k + 1), []);

  useEffect(() => {
    if (preserveStateOnItemChange) return;
    setActionStates(buildDefaultActionStates(item?.id, initialMultiActorAnim, initialMultiActorPartner));
    lastSoloAnimRef.current = 'idle';
    setViewMode('3d');
    setTarget([0, 0, 0]);
    setBoundsRadius(50);
    setPhotoIdx(0);
    setSelectedBoneName(null);
    setSkeletonGroups([]);
    setShowBoneTree(false);
    setSimActive(false);
    setSimBox(null);
    setSimStatus(null);
    setSimPaused(false);
    useAnimPreviewStore.getState().reset();
  }, [item?.id, preserveStateOnItemChange]);

  const toggleSkeleton = () => {
    const next = !showSkeleton;
    if (!next) {
      setSelectedBoneName(null);
      setShowBoneTree(false);
    }
    toggleLayer('skeleton');
  };

  // Map ViewControlBar camera-view events to preview ortho views
  useEffect(() => {
    const onView = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail) return;
      if (detail.projection === 'ortho' || detail.projection === 'persp') {
        useSceneStore.getState().setCameraProjection(detail.projection);
      }
      if (detail.key) {
        setPreviewView(detail.key);
        setAutoRotate(false);
      }
    };
    document.addEventListener('camera-view', onView);
    return () => document.removeEventListener('camera-view', onView);
  }, []);

  useEffect(() => {
    if (initialAnim && !initialMultiActorAnim) {
      setActionStates(s => ({
        ...s,
        characterAnim: initialAnim,
        multiActorAnimDef: undefined,
        isPaused: false,
      }));
      useAnimPreviewStore.getState().play();
    }
  }, [initialAnim, initialMultiActorAnim]);

  useEffect(() => {
    if (initialMultiActorAnim) {
      setActionStates(s => ({
        ...s,
        multiActorAnimDef: initialMultiActorAnim,
        multiActorPartnerId: initialMultiActorPartner || s.multiActorPartnerId || (item?.id === 'dinatih' ? 'simsa' : 'dinatih'),
        characterAnim: undefined,
        isPaused: false
      }));
      useAnimPreviewStore.getState().play();
    }
  }, [initialMultiActorAnim]);

  useEffect(() => {
    if (initialMultiActorPartner) setActionStates(s => ({ ...s, multiActorPartnerId: initialMultiActorPartner }));
  }, [initialMultiActorPartner]);

  const multiActorParticipants = actionStates.multiActorAnimDef || multiActorScene
    ? resolveMultiActorPreviewParticipants(item?.id, actionStates.multiActorPartnerId)
    : undefined;
  const [animationHeatmap, setAnimationHeatmap] = useState<AnimationHeatmapDisplay>({ ground: false, volume: false });
  const baseActionStates = {
    ...actionStates,
    animationHeatmap,
    showBones: showSkeleton,
    simulateMotion,
    ...(multiActorScene ? { multiActorScene, multiActorLeaderId: item?.id } : {}),
    ...(resolveClipUrl ? { resolveClipUrl } : {}),
    ...(externalHairColor ? { previewHairColor: externalHairColor } : {}),
    ...(externalLaraVariant ? { previewLaraVariant: externalLaraVariant } : {}),
  };
  const previewActionStates = multiActorParticipants
    ? { ...baseActionStates, multiActorPartnerId: multiActorParticipants.partnerId }
    : baseActionStates;

  const showing3D = has3D && (!hasPhotos || viewMode === '3d'), showingPhotos = hasPhotos && (!has3D || viewMode === 'photos');
  const previewSmartObject = useMemo(
    () => (showing3D && item ? getPreviewSmartObject(item.id, previewActionStates) : undefined),
    [showing3D, item, Boolean(actionStates['bed-double'])],
  );
  useEffect(() => {
    if (previewSmartObject && !previewSmartObject.slots.some(slot => slot.slotId === simSlotId) && simSlotId !== '__random__') {
      setSimSlotId(previewSmartObject.slots[0]?.slotId ?? 'lounge');
    }
  }, [previewSmartObject, simSlotId]);
  const simPlan = useMemo(() => {
    if (!previewSmartObject || !simActive || !simBox) return null;
    const chosenSlot = simSlotId === '__random__'
      ? previewSmartObject.slots[Math.floor(Math.random() * previewSmartObject.slots.length)]?.slotId ?? previewSmartObject.slots[0].slotId
      : simSlotId;
    return buildPreviewSimPlan(previewSmartObject, chosenSlot, simBox, Math.random);
  }, [previewSmartObject, simActive, simBox, simSlotId, simRunKey]);
  const effectiveBoundsRadius = simPlan ? Math.max(boundsRadius, 165) : boundsRadius;

  const isCharacterItem = showing3D && item && 'category' in item && ['characters', 'animals', 'robots'].includes(item.category) && !['unitree-g1', 'unitree-go2', 'unitree-as2w', 'raph-rover', 'jumper-robot', 'microduck'].includes(item.id);
  const isHumanCharacter = Boolean(isCharacterItem && !NON_HUMAN_CHARACTER_IDS.includes(item.id));
  const isWigItem = Boolean(showing3D && item && 'category' in item && ((item as any).category === 'wigs'));

  const animalAnimOptions = useMemo(() => {
    if (!item?.id) return undefined;
    if (item.id === 'unitree-h2') return WALKER_ANIM_OPTIONS;
    if (['ushiro', 'shiba-inu'].includes(item.id)) return USHIRO_SIMS4_ANIM_OPTIONS;
    if (item.id === 'black-hornet-drone' || item.id === 'ring-drone-cam') return [
      { value: 'Drone_Hover', label: 'Vol stationnaire' },
      { value: 'Drone_Fly', label: 'Vol' },
      { value: 'Drone_Scan', label: 'Observation' },
      { value: 'Drone_Landed', label: 'Au sol' },
    ];
    return undefined;
  }, [item?.id]);

  const currentTargetId = resolveAnimationId(actionStates.characterAnim || 'idle');
  const currentAppAnim = isHumanCharacter && item?.id !== 'unitree-h2'
    ? findAppAnimation(actionStates.characterAnim || 'idle')
    : undefined;
  const currentAnimOpt = isHumanCharacter ? WALKER_ANIM_OPTIONS.find(a => a.value === currentTargetId || a.value === actionStates.characterAnim) : null;
  const currentAnimLabel = actionStates.characterAnim === 't-pose'
    ? 'T-Pose'
    : (currentAppAnim?.label ?? (currentAnimOpt ? currentAnimOpt.label : (actionStates.characterAnim || 'Idle')));

  // Raccourcis clavier dans la preview 3D :
  // 'K' pour afficher / masquer le squelette
  // Les raccourcis d’animation sont gérés uniquement par AnimFrameController.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (e.ctrlKey || e.altKey || e.metaKey || (targetEl && (/^(INPUT|TEXTAREA|SELECT)$/.test(targetEl.tagName) || targetEl.isContentEditable))) {
        return;
      }
      if (e.key === 'k' || e.key === 'K') {
        // Own K while a preview is open: Studio also has a global K handler.
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.repeat) return;
        toggleSkeleton();
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setShowMiniPerf(v => !v);
        return;
      }
      if (isWigItem && (e.key === 'm' || e.key === 'M')) {
        setSimulateMotion(v => !v);
        return;
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [showSkeleton, isWigItem]);

  return (
    <div className="inventory-preview-container" style={{ width }}>
      <div className="inventory-preview-canvas-wrap" style={{ height: height === '100%' ? undefined : height }}>
        {!item && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#444', fontSize: 12, pointerEvents: 'none' }}>Sélectionner un objet</div>}
      {item && (
        <>
          <div className="position-absolute top-0 start-0 m-2 z-3 d-flex flex-column align-items-start gap-1">
            {showing3D && (
              showMiniPerf ? (
                <div className="inventory-mini-perf glass-card shadow-lg rounded-2 p-1 position-relative" style={{ width: 190 }}>
                  <button
                    type="button"
                    className="btn-close btn-close-white position-absolute top-0 end-0 m-1"
                    style={{ fontSize: '0.6rem', zIndex: 2 }}
                    onClick={() => setShowMiniPerf(false)}
                    title="Masquer les performances (H)"
                    aria-label="Masquer les performances"
                  />
                  <DevToolsGroups Group={({ children }: any) => <>{children}</>} compact headerless />
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-light border shadow-sm p-1 d-flex align-items-center justify-content-center"
                  style={{ width: 28, height: 28, borderRadius: 6 }}
                  onClick={() => setShowMiniPerf(true)}
                  title="Afficher les performances (H)"
                  aria-label="Afficher les performances"
                >
                  <i className="bi bi-bar-chart-fill" style={{ fontSize: 13 }} aria-hidden="true" />
                </button>
              )
            )}
            {showing3D && showSkeleton && (skeletonGroups.length > 0 || ('category' in item && ['characters', 'animals', 'robots', 'wigs'].includes(item.category))) && (
              <button
                type="button"
                onClick={() => setShowBoneTree(v => !v)}
                className={`btn btn-sm ${showBoneTree ? 'btn-info fw-bold' : 'btn-light border'} py-1 px-2 small d-flex align-items-center gap-1`}
                title={showBoneTree ? "Masquer l'arbre des os" : "Afficher l'arborescence complète des os"}
              >
                <span>🌳</span>
                <span>
                  {showBoneTree ? 'Masquer Os' : 'Arbre des Os'}
                  {skeletonGroups.length > 0 ? ` (${skeletonGroups.reduce((acc, s) => acc + s.totalBones, 0)})` : ''}
                </span>
              </button>
            )}
          {/* Menu Arbre des os & Influence heatmap */}
          {showing3D && showSkeleton && (showBoneTree || selectedBoneName) && (
            <div
              className="d-flex flex-column gap-2"
              onClick={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
              onPointerDown={e => e.stopPropagation()}
              onWheel={e => e.stopPropagation()}
            >
              {selectedBoneName && (
                <div className="d-flex flex-column gap-1 bg-body text-body border border-primary px-2 py-1 rounded shadow-sm" style={{ maxWidth: 280 }}>
                  <div className="d-flex align-items-center justify-content-between gap-2 small fw-bold">
                    <span className="text-truncate">
                      🎨 Influence : <span className="font-monospace text-primary text-decoration-underline">{selectedBoneName}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedBoneName(null)}
                      className="btn btn-sm btn-link text-danger p-0"
                      title="Désactiver l'influence de l'os"
                    >
                      ✕
                    </button>
                  </div>
                  {/* Légende Heatmap des couleurs d'influence */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <div className="d-flex justify-content-between small text-body-secondary">
                      <span>0.0 (Bleu)</span>
                      <span>0.5 (Vert/Jaune)</span>
                      <span>1.0 (Rouge)</span>
                    </div>
                    <div
                      style={{
                        height: 6,
                        borderRadius: 3,
                        background: 'linear-gradient(to right, rgb(15,25,76) 0%, rgb(0,217,242) 25%, rgb(0,247,0) 50%, rgb(242,247,0) 75%, rgb(255,0,0) 100%)',
                        border: '1px solid rgba(255,255,255,0.2)',
                      }}
                      title="Bleu = 0% | Jaune = ~75% | Rouge = 100% (le maillage suit l'os à 100%)"
                    />
                    <div className="small text-body-secondary text-center">
                      Rouge: 100% suit l'os | Bleu: statique (0%)
                    </div>
                  </div>
                </div>
              )}

              {showBoneTree && (
                <SkeletonHierarchyPanel
                  skeletons={skeletonGroups}
                  selectedBoneName={selectedBoneName}
                  onSelectBoneName={setSelectedBoneName}
                  onClose={() => setShowBoneTree(false)}
                />
              )}
            </div>
          )}

          </div>
          {showing3D ? (
            <>
            <Canvas className="inventory-preview-renderer" shadows={{ type: THREE.PCFShadowMap }} frameloop="always" events={() => ({ enabled: false } as any)} camera={{ fov: 45, near: 0.5, far: 10000, position: [70, 50, 90] }} gl={{ powerPreference: 'default', antialias: true, alpha: false, toneMapping: THREE.AgXToneMapping }} onCreated={({ scene, camera, gl }) => { camera.layers.enableAll(); scene.background = new THREE.Color('#d2d2d2'); gl.toneMapping = THREE.AgXToneMapping; }}>
              <PreviewEnvironment showGrid={showGrid || walkDebug} neutralLighting={neutralLighting} />
              <ambientLight intensity={0.7} />
              <directionalLight position={[effectiveBoundsRadius * 2, effectiveBoundsRadius * 3, effectiveBoundsRadius * 2]} intensity={1.0} castShadow
                onUpdate={light => { light.layers.enableAll(); light.shadow.camera.layers.enableAll(); light.shadow.camera.updateProjectionMatrix(); }}
                shadow-mapSize={[2048, 2048]} shadow-camera-left={-effectiveBoundsRadius * 2} shadow-camera-right={effectiveBoundsRadius * 2}
                shadow-camera-top={effectiveBoundsRadius * 2} shadow-camera-bottom={-effectiveBoundsRadius * 2} shadow-camera-far={effectiveBoundsRadius * 8} shadow-normalBias={0.05} />
              <directionalLight position={[-100, 50, -100]} intensity={0.4} color="#aabbff" />
              <mesh rotation-x={-Math.PI / 2} receiveShadow>
                <planeGeometry args={[effectiveBoundsRadius * 8, effectiveBoundsRadius * 8]} />
                <shadowMaterial transparent opacity={0.35} depthWrite={false} />
              </mesh>
              <PreviewCameraControls mode={previewView} target={target} boundsRadius={effectiveBoundsRadius}
                autoRotate={autoRotate} onInteraction={() => setAutoRotate(false)} />
              {cameraProjection === 'ortho' &&
                <GroundDatumLines mode={previewView} />}
              <PreviewCameraKeyboardController onResetView={handleResetPreviewView} onUserInteraction={() => setAutoRotate(false)} />
              {walkDebug ? <WalkDebugGround /> : showGrid && <Grid infiniteGrid fadeDistance={Math.max(800, effectiveBoundsRadius * 20)} cellColor="#777777" sectionColor="#444444" cellSize={10} sectionSize={50} position={[5, -0.01, 5]} />}
              <OptimizedGlassContext.Provider value={optimizedGlass}>
                <Suspense fallback={null}>
                  <RegistryScene item={item as InventoryItem} actionState={previewActionStates} showDims={showDims} wireframe={wireframe} onTargetChange={handleTargetChange} onBoundsChange={handleBoundsChange} onBoxMeasured={setSimBox} onStats={onGlbStats}>
                    {simPlan && (
                      <Suspense fallback={null}>
                        <SmartObjectPreviewActor
                          key={simActorId}
                          actorId={simActorId}
                          plan={simPlan}
                          runKey={simRunKey}
                          paused={simPaused}
                          loop={simLoop}
                          showDebug={simShowDebug}
                          onStatus={setSimStatus}
                          onLoopReplay={handleLoopReplay}
                        />
                      </Suspense>
                    )}
                  </RegistryScene>
                </Suspense>
              </OptimizedGlassContext.Provider>
              <GlobalSkeletonHelpers
                show={showSkeleton}
                selectedBoneName={selectedBoneName}
                onSelectBoneName={setSelectedBoneName}
                onSkeletonGroupsChange={setSkeletonGroups}
              />
              <DevToolsCollector />
            </Canvas>
            </>
          ) : showingPhotos ? <PhotoGallery key={item.id + '-photos'} photos={photos!} referenceSheet={referenceSheet} initialIndex={photoIdx} onIndexChange={setPhotoIdx} /> : null}
          <div className="position-absolute top-0 end-0 m-2 z-3 d-flex gap-2 align-items-center">
            {showing3D && isWigItem && (
              <button
                type="button"
                onClick={() => setSimulateMotion(v => !v)}
                className={`btn btn-sm ${simulateMotion ? 'btn-success fw-bold' : 'btn-light border'} py-1 px-2 small d-flex align-items-center gap-1`}
                style={{ fontSize: 11 }}
                title={simulateMotion ? "Arrêter la simulation de mouvements (M)" : "Simuler le vent et les mouvements des bustes (M)"}
                aria-pressed={simulateMotion}
              >
                <i className={`bi ${simulateMotion ? 'bi-wind' : 'bi-activity'}`} aria-hidden="true" />
                <span>{simulateMotion ? 'Mouvements : Actifs' : 'Simuler mouvements'}</span>
              </button>
            )}
          </div>
          {showing3D && actionKeys.length > 0 && (
            <div className="position-absolute end-0 top-0 m-2 z-3 d-flex flex-column gap-1">
              {actionKeys.map(key => {
                const action = getActionDef(key)!;
                if (action.type === 'select') return (
                  <select
                    key={key}
                    className="form-select form-select-sm"
                    aria-label={getActionLabel(key)}
                    data-object-action={key}
                    value={actionStates[key] ?? action.initialValue ?? action.options?.[0]?.value}
                    onChange={event => setActionStates(s => toggleObjectAction(key, s, event.target.value))}
                  >
                    {action.options!.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                );
                const on = !!actionStates[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActionStates(s => toggleObjectAction(key, s))}
                    className={`btn btn-sm ${on ? 'btn-primary' : 'btn-light border'} py-1 px-2 small shadow-sm`}
                    aria-pressed={on}
                    data-object-action={key}
                  >
                    {getActionLabel(key, actionStates[key] ?? action.initialValue ?? false)}
                  </button>
                );
              })}
            </div>
          )}

          {!hideFooter && (
            <div className="position-absolute bottom-0 start-0 end-0 px-2 py-1 bg-body text-body border-top small d-flex align-items-center">
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 'bold', fontSize: 12 }}>{item.name}</div>
                <div style={{ opacity: 0.8 }}>
                  {item.dims.w}×{item.dims.d}×{item.dims.h} cm
                  {'price' in item && item.price ? ` · ${item.price} €` : ''}
                </div>
              </div>
              {item && 'url' in item && (item as InventoryItem).url && <a href={(item as InventoryItem).url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} title={(item as InventoryItem).url} style={{ marginLeft: 8, color: '#7ab8ff', textDecoration: 'none', pointerEvents: 'auto' }}>🔗</a>}
            </div>
          )}
        </>
      )}
    </div>
    {item && !hideViewControlBar && (
      <ViewControlBar inline inventoryLayout activeCameraPos={showing3D && previewView !== 'free' ? previewView : null} showOrbitControls={showing3D} toolbarPrefix={toolbarPrefix} afterToolbarActions={afterToolbarActions} beforeAmbianceActions={showing3D && (
        <>
        <button
          type="button"
          className={`${TOOLBAR_BUTTON_CLASS} ${showSkeleton ? 'btn-primary' : 'btn-outline-secondary'}`}
          onClick={toggleSkeleton}
          title={showSkeleton ? 'Masquer le squelette (K)' : 'Afficher le squelette (K)'}
          aria-label="Squelette"
          aria-pressed={!!showSkeleton}
        >
          <span aria-hidden="true">🦴</span>
        </button>
        <button
          type="button"
          className={`${TOOLBAR_BUTTON_CLASS} ${wireframe ? 'btn-primary' : 'btn-outline-secondary'}`}
          onClick={() => setWireframe(v => !v)}
          title={wireframe ? 'Désactiver le wireframe' : 'Activer le wireframe'}
          aria-label={wireframe ? 'Désactiver le wireframe' : 'Activer le wireframe'}
          aria-pressed={wireframe}
        >
          <i className="bi bi-box" aria-hidden="true" />
        </button>
        </>
      )} toolbarActions={showing3D && (
        <>
        {'category' in item && item.category === 'characters' && (
          <div className="btn-group btn-group-sm" role="group" aria-label="Heatmap d’animation">
            <button type="button" className={`${TOOLBAR_BUTTON_CLASS} ${animationHeatmap.ground ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setAnimationHeatmap(value => ({ ...value, ground: !value.ground }))} aria-pressed={animationHeatmap.ground}
              title="Afficher l’emprise au sol sur la durée du clip" aria-label="Heatmap au sol">
              <i className="bi bi-thermometer-half" aria-hidden="true" /> Sol
            </button>
            <button type="button" className={`${TOOLBAR_BUTTON_CLASS} ${animationHeatmap.volume ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setAnimationHeatmap(value => ({ ...value, volume: !value.volume }))} aria-pressed={animationHeatmap.volume}
              title="Afficher le volume occupé sur la durée du clip" aria-label="Heatmap en volume">
              <i className="bi bi-box" aria-hidden="true" /> Volume
            </button>
          </div>
        )}
        {SCENE_GLASS_ITEM_IDS.includes(item.id) && (
          <button type="button" className={`${TOOLBAR_BUTTON_CLASS} ${optimizedGlass ? 'btn-primary' : 'btn-outline-secondary'}`}
            onClick={() => setOptimizedGlass(value => !value)} aria-label="Vitrage optimisé" aria-pressed={optimizedGlass}
            title="Comparer le vitrage optimisé au vitrage d’origine">
            <i className="bi bi-window" aria-hidden="true" /> Vitrage optimisé
          </button>
        )}
        <button
          type="button"
          className={`${TOOLBAR_BUTTON_CLASS} ${showMiniPerf ? 'btn-primary' : 'btn-outline-secondary'}`}
          onClick={() => setShowMiniPerf(v => !v)}
          title={showMiniPerf ? 'Masquer les performances (H)' : 'Afficher les performances (H)'}
          aria-label={showMiniPerf ? 'Masquer les performances (H)' : 'Afficher les performances (H)'}
          aria-pressed={showMiniPerf}
        >
          <i className="bi bi-bar-chart-fill" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`${TOOLBAR_BUTTON_CLASS} ${showGrid ? 'btn-primary' : 'btn-outline-secondary'}`}
          onClick={() => setShowGrid(v => !v)}
          title={showGrid ? 'Masquer la grille et afficher le ciel' : 'Afficher la grille sur fond neutre'}
          aria-label={showGrid ? 'Masquer la grille et afficher le ciel' : 'Afficher la grille sur fond neutre'}
          aria-pressed={showGrid}
        >
          <i className="bi bi-grid-3x3" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`${TOOLBAR_BUTTON_CLASS} ${showDims ? 'btn-primary' : 'btn-outline-secondary'}`}
          onClick={() => setShowDims(v => !v)}
          title={showDims ? 'Masquer les dimensions' : 'Afficher les dimensions'}
          aria-label={showDims ? 'Masquer les dimensions' : 'Afficher les dimensions'}
          aria-pressed={showDims}
        >
          <i className="bi bi-rulers" aria-hidden="true" />
        </button>
        {previewSmartObject && (
          <button
            type="button"
            className={`${TOOLBAR_BUTTON_CLASS} ${simActive ? 'btn-primary' : 'btn-outline-secondary'}`}
            onClick={() => {
              setSimActive(prev => {
                const next = !prev;
                if (next) {
                  setAutoRotate(false);
                  setSimRunKey(k => k + 1);
                } else {
                  setSimStatus(null);
                }
                return next;
              });
            }}
            title={simActive ? 'Arrêter la simulation SmartObject' : 'Simuler l’utilisation par un personnage'}
            aria-pressed={simActive}
            data-smartobject-sim-toggle
          >
            <i className="bi bi-person-walking me-1" aria-hidden="true" />
            Simuler perso
          </button>
        )}
        {isWigItem && (
          <button
            type="button"
            className={`${TOOLBAR_BUTTON_CLASS} ${simulateMotion ? 'btn-success text-white' : 'btn-outline-secondary'}`}
            onClick={() => setSimulateMotion(v => !v)}
            title={simulateMotion ? 'Arrêter la simulation de mouvements (M)' : 'Simuler des mouvements (vent & bustes) (M)'}
            aria-label="Simulation de mouvements"
            aria-pressed={simulateMotion}
          >
            <i className="bi bi-wind" aria-hidden="true" />
          </button>
        )}
        </>
      )}>
        {showing3D && isCharacterItem && !hideAnimFrameController && (
          <AnimFrameController
            compact
            animName={actionStates.multiActorAnimDef ? actionStates.multiActorAnimDef.label : currentAnimLabel}
            animKey={actionStates.characterAnim || (['black-hornet-drone', 'ring-drone-cam'].includes(item.id) ? 'Drone_Hover' : undefined)}
            isHumanCharacter={isHumanCharacter}
            characterId={item.id}
            multiActorAnimDef={actionStates.multiActorAnimDef}
            multiActorPartnerId={multiActorParticipants?.partnerId ?? actionStates.multiActorPartnerId}
            animalAnimOptions={animalAnimOptions}
            onSelectAnim={(val) => {
              lastSoloAnimRef.current = val;
              setActionStates(s => ({ ...s, characterAnim: val, multiActorAnimDef: undefined }));
              useAnimPreviewStore.getState().play();
            }}
            onSelectMultiActorAnim={(def) => {
              if (!actionStates.multiActorAnimDef) lastSoloAnimRef.current = actionStates.characterAnim || 'idle';
              const otherChars = CHARACTERS.filter(c => c.id !== item.id);
              const defaultPartner = otherChars.find(c => c.id === actionStates.multiActorPartnerId)?.id || otherChars[0]?.id;
              setActionStates(s => ({
                ...s,
                multiActorAnimDef: def,
                multiActorPartnerId: defaultPartner,
                isPaused: false,
                characterAnim: def ? undefined : lastSoloAnimRef.current,
              }));
              useAnimPreviewStore.getState().play();
            }}
            onSelectMultiActorPartner={(partnerId) => {
              setActionStates(s => ({ ...s, multiActorPartnerId: partnerId }));
            }}
            style={{
              position: 'relative',
              inset: 'auto',
              width: '100%',
              margin: 0,
              zIndex: 2,
            }}
          />
        )}
      </ViewControlBar>
    )}
    {showing3D && previewSmartObject && simActive && (
      <div className="d-flex flex-wrap align-items-center gap-2 px-2 py-2 bg-body-tertiary border-bottom small">
        <select
          className="form-select form-select-sm w-auto"
          aria-label="Slot SmartObject"
          value={simSlotId}
          onChange={e => { setSimSlotId(e.target.value); setSimStatus(null); setSimRunKey(k => k + 1); }}
        >
          {previewSmartObject.slots.map(slot => (
            <option key={slot.slotId} value={slot.slotId}>{slot.name}</option>
          ))}
          <option value="__random__">Slot aléatoire</option>
        </select>
        <select
          className="form-select form-select-sm w-auto"
          aria-label="Personnage de test"
          value={simActorId}
          onChange={e => { setSimActorId(e.target.value as PreviewSimActorId); setSimStatus(null); setSimRunKey(k => k + 1); }}
        >
          {PREVIEW_SIM_ACTORS.map(actor => (
            <option key={actor.id} value={actor.id}>{actor.label}</option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => { setSimPaused(false); setSimRunKey(k => k + 1); }}
          data-smartobject-sim-randomize
        >
          🎲 Placer aléatoirement
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => setSimPaused(v => !v)}
          aria-pressed={simPaused}
        >
          {simPaused ? '▶ Reprendre' : '⏸ Pause'}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${simLoop ? 'btn-success' : 'btn-outline-secondary'}`}
          onClick={() => setSimLoop(v => !v)}
          aria-pressed={simLoop}
        >
          🔁 Boucle
        </button>
        <button
          type="button"
          className={`btn btn-sm ${simShowDebug ? 'btn-info' : 'btn-outline-secondary'}`}
          onClick={() => setSimShowDebug(v => !v)}
          aria-pressed={simShowDebug}
        >
          🧭 Repères
        </button>
        {simStatus && (
          <span className="badge text-bg-dark ms-auto font-monospace">
            {({
              walking: `Marche (${simStatus.spawnDistanceCm} cm)`,
              turning: 'Orientation',
              entering: 'Installation',
              using: 'Utilisation',
              exiting: 'Sortie',
              done: 'Terminé',
            } as const)[simStatus.phase]} · {simStatus.clip}
          </span>
        )}
      </div>
    )}
    {isWigItem && item && <WigFitPanel key={item.id} wigId={item.id} />}
    {item && hasPhotos && showPhotoGallery && (
      <div style={{ display: 'flex', overflowX: 'auto', gap: 6, padding: '8px', width: '100%', background: '#eaeaea' }}>
        {has3D && (
          <div onClick={() => setViewMode('3d')} style={{ width: 56, height: 56, flexShrink: 0, border: '1px solid #ccc', borderRadius: 4, background: viewMode === '3d' ? '#ddd' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', opacity: viewMode === '3d' ? 0.5 : 1 }} title="Vue 3D">
            <span style={{ fontSize: 16, fontWeight: 'bold', color: '#555' }}>3D</span>
          </div>
        )}
        {photos!.map((p, i) => (
          <img key={i} src={p} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 4, flexShrink: 0, border: '1px solid #ccc', background: '#fff', cursor: 'pointer', opacity: photoIdx === i && viewMode === 'photos' ? 0.5 : 1 }} onClick={() => { setPhotoIdx(i); setViewMode('photos'); }} title="Voir cette photo" />
        ))}
      </div>
    )}
    </div>
  );
}
