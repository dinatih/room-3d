import './utils/zeroEnergyLights';
import { SimulationClock } from './SimulationClock';
import { SceneModelContext } from './useGLTFClone';
import { WeatherSystem } from './WeatherSystem';
import { simsSeekShelter } from './sims4/autonomy/weatherShelter';
import { Sims4PhysicsControls } from './sims4/PhysicsControls';
/**
 * Studio.tsx — racine R3F : Canvas, lumières, fog, env map, état UI global.
 */
import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef, Suspense, lazy } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { createStore } from 'zustand';

import { useProgress } from '@react-three/drei';
import {
  AgXToneMapping, PCFShadowMap, Color,
  Scene, Mesh, WebGLRenderer, Group,
  PerspectiveCamera, OrthographicCamera, type LightShadow,
} from 'three';
import { CameraController } from '@features/scene/CameraController';
import { DemoTourController } from './demo/DemoTourController';
import { DemoTourHud } from './demo/DemoTourHud';
import { EarthTourHud } from './items/EarthMoonGlobe';
import { cameraState }      from '@features/scene/cameraState';
import { SKY_START_POS }     from '@features/scene/camera';
import { parseUrlHideUI, updateUrlHideUI, parseUrlFlightMode, updateUrlFlightMode, parseUrlSkipIntro, getRaytracingPreset, getDefaultRaytracingUrl, isHaUrl } from '@features/scene/camera/cameraUrlParams';
import { parseUrlInventory, updateUrlInventory } from '@features/inventory/inventoryUrlParams';
import type { LidarMode } from './sidepanel/types';
import { LayersButton } from './LayersButton';
import { ProfileButton } from './ProfileButton';
import { InteractiveSection } from './sidepanel/sections/InteractiveSection';
import { PanelPopover } from './sidepanel/PanelPopover';
import { TOOLBAR_CLASS, TOOLBAR_BUTTON_CLASS } from './toolbarStyles';
import { isHouseMusicPlaying, playHouseMusic, stopHouseMusic } from './utils/houseMusic';
import { ShortcutsModal } from './sidepanel/modals/ShortcutsModal';
import { matchLayerShortcut } from './layerShortcuts';
import { Walls, Floor, DoorsPlacement, MirrorFrames, MirrorReflectors } from './Building';
import { MagazineCutController } from './building/MagazineCutController';
import { Neighbors }        from '@features/scene/Neighbors';
import { CategoryLayerGroup, SceneLayerController } from '@features/scene/sceneLayer';
import { Equipment, Furniture, Furnishings, Decor, Animals, Robots } from './Placements';
import { LotZonesHelper } from './sims4/objects/LotZonesHelper';
import { RoutingDebugHelper } from './sims4/routing/RoutingDebugHelper';
import { WireframeLayer }   from '@features/scene/WireframeLayer';
import { WallEdgesLayer, EdgeHoverRaycaster, EdgeHoverOverlay } from '@features/scene/WallEdgesLayer';
import { GridLayer }        from '@features/scene/Grid';
import { LightHelpers }     from '@features/scene/LightHelpers';
import { PieMenuPicker, PieMenuOverlay } from '@features/scene/PieMenu';
import { DevToolsCollector }            from '@features/scene/DevToolsCollector';
import { getUnusedShadows } from './utils/visibleShadowReceivers';
import { VRMode }                       from '@features/scene/VRMode';
import { ImmersiveMode }                from '@features/scene/ImmersiveMode';
import { FloorPlan }                    from '@features/scene/FloorPlan';
import { Controller }                  from '@features/scene/Controller';
import { LidarScan }                    from '@features/scene/LidarScan';
import { GlbReveal }                    from '@features/scene/GlbReveal';
import { PresenceLightController }       from './PresenceLightController';
import { SunLight, SunSphere } from '@features/scene/SunLight';
import { SkySphere, preloadCurrentSkyTexture } from './SkySphere';
import { AIRCRAFT_MODELS, DEFAULT_PLANE_MODEL } from './aircraftModels';
import { PlaneControls } from './PlaneControls';
import { HornetControls } from './HornetControls';
import { PaperPlane, type PlaneModelKey, type PlaneViewMode } from '@features/scene/PaperPlane';
import { AutopilotPlane }             from '@features/scene/AutopilotPlane';
import { LandingStrips }              from '@features/scene/LandingStrips';
import { cycleAnimationHeatmap, getSceneActionValue, selectCharacterCount, useSceneStore } from '@features/scene/store/useSceneStore';
import type { LayerState } from './sidepanel/types';
import { HDRI_LIST, getHdriById }  from '@features/scene/hdriConfig';
import { resetAppIdle, useAppIdle }    from './idleState';
import { MeasurementTool }            from './MeasurementTool';
import { RealMeasurementsLayer }      from './RealMeasurementsLayer';
import { AppConsole, appLog, type AppLogEntry }                 from '@features/ui/AppConsole';
import { GlobalSkeletonHelpers } from './utils/GlobalSkeletonHelpers';
import { createCommandQueues, isSimsMultiActor, simsMissingStock, type SimsCommandRequest } from './sims4/interactions/commands';
import { canEditAppointment, createAgenda, type SimsAppointment, type SimsAppointmentInput } from './sims4/autonomy/agenda';
import { lifeClock, lifeWakeDay, restoreSimulationClock, simulationClock } from './simulationTime';
import { positionState } from './positionState';
import type { SimsHome } from './sims4/autonomy/namedSaves';
import { useDaySessions } from './sims4/autonomy/useDaySessions';
import { SimsCharacters, SimsPieMenuOverlay, SimsHudHost } from './sims4/SimHost';
import { createSimsUi } from './sims4/autonomy/uiStore';
import { createBuffManager } from './sims4/autonomy/buffs';
import { createDayCheckpoint } from './sims4/autonomy/dayCheckpoint';
import type { Motives } from './sims4/autonomy/life';
import { getVisibleSims, SIMS_LABELS, type SimId } from './sims4/autonomy/simInfo';
import { sameSimsActivity, SIMS_ACTIVITY_LABELS, type SimsActivities, type SimsActivityListener } from './sims4/autonomy/activity';
import { createSocialScenes, defaultSimsPartner, requestedGuests } from './sims4/interactions/multiActorScenes';
import { createSimsYogaSession } from './sims4/autonomy/yogaSession';
import { createSimsBathroomQueue } from './sims4/reservations/bathroomQueue';
import { createSimsFurnitureQueue } from './sims4/reservations/furnitureQueue';
import { createHousehold, HOUSEHOLD_SIZE } from './sims4/autonomy/household';
import { OBJECT_CHORE_MAP, isObjectDirty } from './sims4/objects/objectStates';
import { getObjectDefinition } from './sims4/objects/definitionManager';
import { createRelationships } from './sims4/autonomy/relationships';
import { setActiveJigs } from './sims4/routing/avoidance';
import { ViewControlBar }        from './ViewControlBar';
import { isMobileViewport, useIsMobile } from '@shared/hooks/useIsMobile';
import { ROOM_W, ROOM_D, WALL_H } from './wallData';
import { getObjectActionIds } from './objectActions';
import { ReolinkFeW } from './items/ReolinkFeW';
import { FisheyeCameraCapture, FisheyeCameraModal } from './FisheyeCameraModal';
import { ceilingCameraFeed } from './ceilingCameraFeed';
import { HomeAssistantModal, HomeAssistantModalButton } from '../home-assistant/HomeAssistant';
import { useHomeAssistant } from '../home-assistant/connection';

const CEILING_CAMERA_POS: [number, number, number] = [ROOM_W / 2, WALL_H, ROOM_D / 2];
const SIMS_REPLAY_DOORS = ['entryDoor', 'livingDoor', 'bathroomDoor', 'showerDoor', 'eastGlassDoor', 'glassDoorV2LeftOpen'];
const SIMS_HOME_POSITIONS = ['bed-position', 'desk1-position', 'desk2-position', 'smorkull-position', 'desk1-toggle', 'desk2-toggle'];

function readSimsHome(): SimsHome {
  const { furniture, extraStates } = useSceneStore.getState();
  return { furniture, extraStates, positions: Object.fromEntries(
    SIMS_HOME_POSITIONS.flatMap(key => positionState[key] ? [[key, positionState[key].idx]] : []),
  ) };
}

function restoreSimsHome({ furniture, extraStates, positions }: SimsHome) {
  useSceneStore.setState({ furniture, extraStates });
  for (const [key, index] of Object.entries(positions)) {
    document.dispatchEvent(new CustomEvent('furniture-position-set', { detail: { key, index, positions } }));
  }
}

const CEILING_CAMERA_CAPTURE_POS: [number, number, number] = [ROOM_W / 2, WALL_H - 6, ROOM_D / 2];

// The inventory pulls in a second R3F canvas, its GLTF loaders and a large
// catalogue. Do not parse it until the user explicitly opens the inventory.
const Inventory = lazy(() => import('@features/inventory/Inventory').then(module => ({ default: module.Inventory })));
const InventoryObjectsGrid = lazy(() => import('@features/scene/InventoryObjectsGrid').then(module => ({ default: module.InventoryObjectsGrid })));
const RaytracingPhotoModal = lazy(() => import('./photo/RaytracingPhotoModal').then(module => ({ default: module.RaytracingPhotoModal })));
const Sims4CatalogModal = lazy(() => import('@features/sims4-comparison/Sims4CatalogModal').then(module => ({ default: module.Sims4CatalogModal })));


import {
  LAYER_EQUIPMENT, LAYER_FURNITURE, LAYER_FURNISHINGS, LAYER_DECOR, LAYER_NEIGHBORS, LAYER_LIDAR,
  LAYER_WALKER_DETAIL, LAYER_MIRRORS, LAYER_WALKER, LAYER_ENVIRONMENT,
  LAYER_WALL_STRUCTURE, LAYER_DOORS, LAYER_FLOOR_COVERINGS, LAYER_ANIMALS, LAYER_ROBOTS,
} from '@config';


const setCeilingCameraGroup = (node: Group | null) => { ceilingCameraFeed.cameraGroup = node; };

/** Force le shadow map à se recalculer après le chargement initial des GLBs. */
function ShadowWarmup() {
  const { gl, invalidate } = useThree();
  useEffect(() => {
    const kick = () => { gl.shadowMap.needsUpdate = true; invalidate(); };
    const t1 = setTimeout(kick, 500);
    const t2 = setTimeout(kick, 1500);
    const t3 = setTimeout(kick, 3000);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [gl, invalidate]);
  return null;
}

/** Compilation asynchrone de la scène éclairée, animations et premières ombres. */
function GpuWarmup({ active, onReady }: { active: boolean; onReady: () => void }) {
  const { gl, scene, camera, invalidate } = useThree();
  const readyRef = useRef(false);
  const [compiling, setCompiling] = useState(true);
  const [warmupError, setWarmupError] = useState<Error | null>(null);
  // Éviter qu'un premier rendu compile les shaders avant la phase annoncée.
  useFrame(() => {}, compiling ? 1 : 0);

  useLayoutEffect(() => {
    if (!active || readyRef.current) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const prepare = async () => {
      const bar = document.getElementById('loading-bar');
      const itemEl = document.getElementById('loading-item');
      const shaderEl = document.getElementById('loading-shaders');
      const updateShaders = () => {
        if (shaderEl) shaderEl.textContent = `Shaders GPU : ${gl.info.programs?.length ?? 0}`;
      };
      const phase = (text: string) => {
        if (itemEl) {
          itemEl.textContent = text;
          itemEl.title = text;
        }
      };
      if (bar) {
        bar.style.width = '100%';
        bar.classList.add('is-preparing');
      }
      phase('⚡ Compilation des shaders GPU…');
      // Céder la main sans attendre une image, suspendue dans un onglet caché.
      const pause = () => new Promise<void>(resolve => {
        timer = setTimeout(resolve, 0);
      });
      await pause();
      if (cancelled) return;
      phase('⚡ Chargement de l’environnement HDRI…');
      await preloadCurrentSkyTexture(scene).catch((err) => {
        console.warn('Préchargement HDRI ignoré :', err);
        return null;
      });
      if (cancelled) return;
      // Three.js visits every renderable, including hidden objects and meshes
      // sharing a material. Per-material calls repeat the scene's light scan
      // and are redundant with this complete compilation.
      phase('⚡ Préparation 3D : compilation des shaders et animations…');
      updateShaders();
      await gl.compileAsync(scene, camera);
      if (cancelled) return;
      updateShaders();
      phase('⚡ Préparation des textures GPU…');
      if (typeof gl.initTexture === 'function' && typeof scene?.traverse === 'function') {
        const textures = new Set<any>();
        if ((scene as any).environment?.isTexture) textures.add((scene as any).environment);
        if ((scene as any).background?.isTexture) textures.add((scene as any).background);
        scene.traverse(object => {
          const mesh = object as Mesh;
          const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
          for (const mat of mats) {
            for (const value of Object.values(mat as unknown as Record<string, unknown>)) {
              if (value && typeof value === 'object' && (value as { isTexture?: boolean }).isTexture) {
                textures.add(value);
              }
            }
          }
        });
        let texIndex = 0;
        for (const texture of textures) {
          if (document.hidden) break;
          gl.initTexture(texture);
          if (++texIndex % 24 === 0) {
            await pause();
            if (cancelled) return;
          }
        }
      }
      phase('⚡ Initialisation du rendu 3D…');
      await pause();
      if (cancelled) return;

      // Préparer géométries (VBOs), textures et ombres même hors frustum initial pour éviter les gels post-chargement.
      const savedCull = new Map<any, boolean>();
      const savedReflectorForce = new Map<any, boolean>();
      const savedMirrorGroups = new Map<any, boolean>();
      if (typeof scene?.traverse === 'function') {
        scene.traverse(object => {
          const anyObj = object as any;
          if (anyObj.isMesh) {
            savedCull.set(anyObj, anyObj.frustumCulled);
            anyObj.frustumCulled = false;
          }
          if (anyObj.userData?.mirrorFrustumGroup) {
            savedMirrorGroups.set(anyObj, anyObj.visible);
            anyObj.visible = true;
          }
          if (anyObj.isReflector && 'forceUpdate' in anyObj) {
            savedReflectorForce.set(anyObj, Boolean(anyObj.forceUpdate));
            anyObj.forceUpdate = true;
          }
        });
      }
      try {
        gl.shadowMap.needsUpdate = true;
        gl.render(scene, camera);
      } finally {
        for (const [obj, val] of savedCull) obj.frustumCulled = val;
        for (const [obj, val] of savedReflectorForce) obj.forceUpdate = val;
        for (const [obj, val] of savedMirrorGroups) obj.visible = val;
      }
      readyRef.current = true;
      setCompiling(false);
      invalidate();
      phase('✅ Scène 3D prête');
      onReady();
    };
    void prepare().catch(error => {
      if (!cancelled) setWarmupError(error instanceof Error ? error : new Error(String(error)));
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, gl, scene, camera, invalidate, onReady]);

  if (warmupError) throw warmupError;
  return null;
}

/** Active/désactive les ombres en réponse au toggle UI. */
function ShadowController({ enabled }: { enabled: boolean }) {
  const { gl, scene, invalidate } = useThree();

  useEffect(() => {
    const beforeRender = scene.onBeforeRender;
    const afterRender = scene.onAfterRender;
    let autoUpdate = gl.shadowMap.autoUpdate;
    let needsUpdate = gl.shadowMap.needsUpdate;
    let skipped = false;
    let shadowUpdates: { shadow: LightShadow; autoUpdate: boolean; needsUpdate: boolean }[] = [];

    scene.onBeforeRender = (...args) => {
      beforeRender.apply(scene, args);
      const [renderer, currentScene, camera] = args;
      if (renderer.getRenderTarget() !== null) return;
      autoUpdate = renderer.shadowMap.autoUpdate;
      needsUpdate = renderer.shadowMap.needsUpdate;
      const unused = renderer.shadowMap.enabled ? getUnusedShadows(currentScene, camera) : { shadows: [], allUnused: false };
      shadowUpdates = unused.shadows.map(shadow => ({ shadow, autoUpdate: shadow.autoUpdate, needsUpdate: shadow.needsUpdate }));
      for (const { shadow } of shadowUpdates) {
        shadow.autoUpdate = false;
        shadow.needsUpdate = false;
      }
      skipped = unused.allUnused;
      if (skipped) {
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = false;
      }
    };
    scene.onAfterRender = (...args) => {
      const [renderer] = args;
      if (renderer.getRenderTarget() === null) {
        if (skipped) {
          renderer.shadowMap.autoUpdate = autoUpdate;
          renderer.shadowMap.needsUpdate = needsUpdate;
        }
        for (const update of shadowUpdates) {
          update.shadow.autoUpdate = update.autoUpdate;
          update.shadow.needsUpdate = update.needsUpdate;
        }
      }
      afterRender.apply(scene, args);
    };
    return () => {
      scene.onBeforeRender = beforeRender;
      scene.onAfterRender = afterRender;
    };
  }, [gl, scene]);

  useEffect(() => {
    (window as any).__THREE_SCENE__ = scene;
  }, [scene]);

  useEffect(() => {
    if (gl.shadowMap.enabled === enabled) return;
    gl.shadowMap.enabled = enabled;
    scene.traverse(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) material.needsUpdate = true;
    });
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [enabled, gl, scene, invalidate]);
  return null;
}

function FrameloopController({ isIdle, showInventory, isCvModalOpen, isPhotoModeOpen, isFisheyeModalOpen, isOrbiting }: { isIdle: boolean; showInventory: boolean; isCvModalOpen: boolean; isPhotoModeOpen: boolean; isFisheyeModalOpen: boolean; isOrbiting: boolean }) {
  const setFrameloop = useThree((state) => state.setFrameloop);
  const invalidate = useThree((state) => state.invalidate);
  const gl = useThree((state) => state.gl);
  const internal = useThree((state) => state.internal);

  useLayoutEffect(() => {
    const updateLoop = (event?: Event | { type: string }) => {
      const isXRActive = cameraState.isXR || gl.xr.isPresenting;
      const loop = isXRActive ? 'always'
        : document.hidden ? 'never'
        : cameraState.isIntroRunning || event?.type === 'start-camera-intro' ? 'always'
        : (showInventory || isCvModalOpen || isPhotoModeOpen || isIdle) ? 'never'
        : (isOrbiting || isFisheyeModalOpen) ? 'always' : 'demand';
      // Discard queued frames before 'never' interprets their RAF timestamps as manual time.
      if (loop === 'never') internal.frames = 0;
      setFrameloop(loop);
      if (loop !== 'never') invalidate();
    };
    const stopLoop = () => {
      internal.frames = 0;
      setFrameloop('never');
    };
    const events = ['visibilitychange', 'start-camera-intro', 'vr-state-change', 'immersive-state-change'];
    updateLoop();
    events.forEach(event => document.addEventListener(event, updateLoop));
    gl.xr.addEventListener('sessionend', updateLoop);
    window.addEventListener('camera-intro-finished', updateLoop);
    window.addEventListener('pagehide', stopLoop);
    window.addEventListener('pageshow', updateLoop);
    return () => {
      events.forEach(event => document.removeEventListener(event, updateLoop));
      gl.xr.removeEventListener('sessionend', updateLoop);
      window.removeEventListener('camera-intro-finished', updateLoop);
      window.removeEventListener('pagehide', stopLoop);
      window.removeEventListener('pageshow', updateLoop);
    };
  }, [isIdle, showInventory, isCvModalOpen, isPhotoModeOpen, isFisheyeModalOpen, isOrbiting, setFrameloop, invalidate, gl, internal]);

  return null;
}

function ActiveCameraCapture({ onCapture }: { onCapture: (cam: PerspectiveCamera | OrthographicCamera) => void }) {
  const { camera } = useThree();
  useEffect(() => {
    onCapture(camera as PerspectiveCamera | OrthographicCamera);
  }, [camera, onCapture]);
  return null;
}

function LoadingProgress({
  sceneReady,
  onAssetsLoaded,
  onLaunch,
}: {
  sceneReady: boolean;
  onAssetsLoaded: () => void;
  onLaunch: () => void;
}) {
  const assetsDoneRef = useRef(false);
  const hasLaunchedRef = useRef(false);

  // Suivre le gestionnaire directement, avant les rendus React coûteux de la scène.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = ({ active, loaded, total, item, errors }: ReturnType<typeof useProgress.getState>) => {
      clearTimeout(timer);
      if (assetsDoneRef.current) return;
      const bar = document.getElementById('loading-bar');
      const itemEl = document.getElementById('loading-item');

      const pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
      if (bar) {
        bar.style.width = `${pct}%`;
        bar.classList.toggle('is-preparing', !active && loaded > 0 && loaded >= total && !errors.length);
      }
      if (itemEl) {
        const fileName = item.split('/').pop()?.split('?')[0] || item;
        itemEl.textContent = errors.length ? `❌ Échec du chargement : ${errors.join(', ')}`
          : !active && loaded > 0 && loaded >= total ? '🛠️ Préparation de la scène 3D…'
          : `📦 Chargement des fichiers : ${fileName} (${loaded}/${total})`;
        itemEl.title = item;
      }

      if (!active && loaded > 0 && loaded >= total && !errors.length) {
        timer = setTimeout(() => {
          if (!assetsDoneRef.current) {
            assetsDoneRef.current = true;
            onAssetsLoaded();
          }
        }, 60);
      }
    };
    const unsubscribe = useProgress.subscribe(update);
    update(useProgress.getState());
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [onAssetsLoaded]);

  // 2. Lancement dès que les assets sont chargés et l'optimisation GPU terminée
  useEffect(() => {
    if (!assetsDoneRef.current || !sceneReady) return;
    const launch = () => {
      if (document.hidden || hasLaunchedRef.current) return;
      hasLaunchedRef.current = true;
      resetAppIdle();
      onLaunch();
    };
    document.addEventListener('visibilitychange', launch);
    launch();
    return () => document.removeEventListener('visibilitychange', launch);
  }, [sceneReady, onLaunch]);

  return null;
}

function SceneAmbientLight() {
  const currentHdri = useSceneStore(state => state.currentHdri);
  const activeHdri = getHdriById(currentHdri);
  const intensity = activeHdri.ambientIntensity ?? (activeHdri.type === 'jpg' ? 0.95 : 0.6);
  const color = activeHdri.ambientColor ?? (activeHdri.type === 'jpg' ? 0xffba90 : 0x8899bb);
  return <ambientLight ref={(node) => { node?.layers.enableAll(); }} color={color} intensity={intensity} />;
}

const LARA_OUTFIT_NOTICE_DURATION_MS = 12000;

function LaraOutfitToast() {
  const notice = useSceneStore((state) => state.laraOutfitNotice);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => {
      if (useSceneStore.getState().laraOutfitNotice?.id === notice.id) {
        useSceneStore.getState().clearLaraOutfitNotice();
      }
    }, LARA_OUTFIT_NOTICE_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  if (!notice) return null;

  return (
    <div
      role="status"
      className="position-fixed top-0 start-50 translate-middle-x mt-3 pe-none px-2 mw-100"
      style={{ zIndex: 300 }}
    >
      <div className="bg-dark text-light border border-warning rounded-4 shadow px-3 py-2 small text-center">
        <div>
          <i className="bi bi-shuffle text-warning me-1" aria-hidden="true" />
          <strong>{notice.title}</strong>
        </div>
        <div className="opacity-75 small">{notice.details}</div>
      </div>
    </div>
  );
}

export function Studio() {
  // ResizeObserver peut attendre une image visible avant de mesurer les Canvas.
  useEffect(() => { window.dispatchEvent(new Event('resize')); }, []);
  const isMobile = useIsMobile();
  const isHaView = isHaUrl();
  const layers = useSceneStore(state => state.layers);
  const measurementActive = useSceneStore(state => state.measurementActive);
  const cameraMode = useSceneStore(state => state.cameraMode);
  const onToggleLayer = useSceneStore(state => state.toggleLayer);
  const toggleLayer = useCallback((key: keyof LayerState) => {
    const current = useSceneStore.getState().layers;
    if ((key === 'inventoryGrid' || key === 'wigGrid') && (current[key] || !(current.inventoryGrid || current.wigGrid))) {
      document.dispatchEvent(new CustomEvent('camera-mode', { detail: 'toggle-inventory-grid' }));
    }
    onToggleLayer(key);
  }, [onToggleLayer]);

  const initialInvUrl = useRef(parseUrlInventory()).current;
  const [showInventory, setShowInventory] = useState(initialInvUrl.open);
  const [inventoryInitialCat, setInventoryInitialCat] = useState<string>(initialInvUrl.category);
  const [inventoryNavigation, setInventoryNavigation] = useState(0);
  const [showSimsHud, setShowSimsHud] = useState(() => !isHaView && !isMobileViewport(991.98));
  const [studioMode, setStudioMode] = useState<'vie' | 'scene' | 'dev'>('vie');
  const [isPlayingMusic, setIsPlayingMusic] = useState(isHouseMusicPlaying);
  useEffect(() => {
    const onMusic = (e: Event) => setIsPlayingMusic(Boolean((e as CustomEvent<{ playing?: boolean }>).detail?.playing));
    document.addEventListener('npc-life-music', onMusic);
    return () => document.removeEventListener('npc-life-music', onMusic);
  }, []);
  const [simsUi] = useState(createSimsUi);
  const [simsActivities] = useState(() => createStore<SimsActivities>(() => ({})));
  const updateSimActivity = useCallback<SimsActivityListener>((actor, activity) => {
    const previous = simsActivities.getState()[actor];
    const sameCurrent = sameSimsActivity(previous, activity);
    if (sameCurrent && previous?.next?.label === activity.next?.label && previous?.next?.tentative === activity.next?.tentative) return;
    simsActivities.setState({ [actor]: activity });
    // The navigation controller records its own stops and resumptions with extra diagnostics.
    if (!sameCurrent && activity.status !== 'loading' && !activity.navigation) {
      const label = SIMS_ACTIVITY_LABELS[activity.status];
      appLog(actor, activity.reason ? `${label} · ${activity.reason}` : label,
        { category: 'life', action: 'sims_activity', actors: [actor], reason: activity.reason, object: activity.object });
    }
  }, [simsActivities]);
  const [moods] = useState(() => createBuffManager(() => simulationClock.minutes, simsUi.setMoods));
  const [simsNeeds] = useState(() => createStore<Partial<Record<SimId, Motives>>>(() => ({})));
  const [simsFurnitureQueue] = useState(createSimsFurnitureQueue);
  const [simsReservations] = useState(() => ({ queue: simsFurnitureQueue, activitiesStore: simsActivities }));
  const [checkpoint] = useState(() => createDayCheckpoint(window.localStorage, () => simulationClock.minutes, {
    read: () => Object.fromEntries(SIMS_REPLAY_DOORS.map(door => [door, Boolean(getSceneActionValue(door))])),
    restore: states => {
      for (const door of SIMS_REPLAY_DOORS) {
        if (typeof states[door] === 'boolean' && states[door] !== Boolean(getSceneActionValue(door))) {
          useSceneStore.getState().triggerAction(door, states[door]);
        }
      }
    },
  }));
  useEffect(() => {
    const onLog = (event: Event) => {
      const entry = (event as CustomEvent<AppLogEntry>).detail;
      if (checkpoint.reviewing || entry.reason !== 'Trajet abandonné après recalcul') return;
      for (const actor of entry.actors) {
        if (Object.prototype.hasOwnProperty.call(SIMS_LABELS, actor)) moods.set(actor as SimId, 'upset');
      }
    };
    document.addEventListener('app-log', onLog);
    return () => document.removeEventListener('app-log', onLog);
  }, [moods, checkpoint]);
  const [replayEpoch, setReplayEpoch] = useState(0);
  const [simsArrivalStarts] = useState(() => new Map<SimId, number>());
  const restoredClock = useRef(false);
  useLayoutEffect(() => {
    if (restoredClock.current) return;
    restoredClock.current = true;
    const savedTime = checkpoint.resume();
    if (savedTime !== undefined) restoreSimulationClock(savedTime);
  }, [checkpoint]);
  const [simsHousehold] = useState(() => createHousehold(simsUi.setHousehold, window.localStorage));
  const [relationships] = useState(() => createRelationships(simsUi.setRelations, () => simulationClock.minutes));
  const [simsYogaSession] = useState(() => createSimsYogaSession());
  const [simsBathroomQueue] = useState(() => createSimsBathroomQueue());
  const [simsScenes] = useState(() => createSocialScenes(() => false, simsHousehold, relationships, simsUi.setGroup, undefined, simsSeekShelter,
    actors => appLog('system', 'Repas partagé terminé', { category: 'life', action: 'sims_shared_meal', actors }), simsUi.setSocial,
    () => simulationClock.minutes));
  useEffect(() => {
    setActiveJigs(simsScenes.jigs);
    return () => setActiveJigs(undefined);
  }, [simsScenes]);
  const updateActorNeeds = useCallback((actor: SimId, needs: Motives) => simsNeeds.setState({ [actor]: needs }), [simsNeeds]);
  const selectedSim = useSceneStore(state => state.activeSimId);
  const characterCount = useSceneStore(selectCharacterCount);
  const extraCharacters = useSceneStore(state => Boolean(state.layers.extraCharacters));
  const visibleSims = useMemo(
    () => getVisibleSims(characterCount > 0, characterCount, extraCharacters),
    [characterCount, extraCharacters],
  );
  const [preferredGuest, setSelectedGuest] = useState<SimId>(defaultSimsPartner.dinatih);
  const selectedGuest = [preferredGuest, defaultSimsPartner[selectedSim], ...visibleSims]
    .find(id => id !== selectedSim && visibleSims.includes(id));
  const [agenda] = useState(() => createAgenda(window.localStorage, simsUi.setAgendaChanges));
  const [simsCommandQueue] = useState(() => createCommandQueues(simsUi.setCommands, simsFurnitureQueue.cancel, request => {
    if (request.eventId !== undefined) agenda.start(request.eventId);
  }));
  useEffect(() => {
    for (const actor of visibleSims) {
      for (const request of simsCommandQueue.snapshot()[actor] ?? []) {
        if (isSimsMultiActor(request.command) && requestedGuests(actor, request).some(guest => !visibleSims.includes(guest))) {
          simsCommandQueue.remove(actor, request.id);
        }
      }
    }
  }, [visibleSims, simsCommandQueue]);
  const scheduleReason = useCallback((event: SimsAppointment, request?: SimsCommandRequest) => {
    const state = useSceneStore.getState();
    const present = getVisibleSims(state.layers.character, state.characterCount, Boolean(state.layers.extraCharacters));
    const absent = [event.host, event.guest].find(id => !present.includes(id));
    if (absent) return `${SIMS_LABELS[absent]} est absent de la scène`;
    const hostHead = simsCommandQueue.head(event.host);
    if (hostHead && hostHead.id !== request?.id) return `${SIMS_LABELS[event.host]} termine sa file d’actions`;
    const guestHead = simsCommandQueue.head(event.guest);
    if (guestHead && (!request || guestHead.id < request.id || guestHead.phase !== 'waiting')) {
      return `${SIMS_LABELS[event.guest]} termine sa file d’actions`;
    }
    const command = event.kind === 'dinner' ? 'mealTogether' : 'visit';
    return simsMissingStock({ command }, simsHousehold.snapshot(), HOUSEHOLD_SIZE)
      ?? simsScenes.waitForMultiActor(event.host, command, [event.guest], request, true);
  }, [simsCommandQueue, simsHousehold, simsScenes]);
  const scheduledWait = useCallback((request: SimsCommandRequest) => {
    if (request.eventId === undefined) return;
    const event = agenda.get(request.eventId);
    if (event && canEditAppointment(event)) return scheduleReason(event, request);
  }, [agenda, scheduleReason]);
  const clearAppointmentCommand = (event: SimsAppointment) => {
    const head = simsCommandQueue.head(event.host);
    if (head?.eventId === event.id && head.phase === 'waiting') simsCommandQueue.remove(event.host, head.id);
  };
  const saveAppointment = (input: SimsAppointmentInput, id?: number) => {
    const previous = id === undefined ? undefined : agenda.get(id);
    const error = agenda.save(input, simulationClock.minutes, id);
    if (!error && previous) clearAppointmentCommand(previous);
    return error;
  };
  const cancelAppointment = (id: number) => {
    const event = agenda.get(id);
    if (!event || !canEditAppointment(event)) return;
    agenda.cancel(id);
    clearAppointmentCommand(event);
  };
  const agendaClock = useRef({ ...simulationClock });
  const automateSims = (): false | number | void => {
    const limit = sessions.frame();
    if (limit === false || checkpoint.stabilizing) return limit;
    const { minutes, seekRevision, restoreRevision } = simulationClock;
    const previous = agendaClock.current;
    const skipped = previous.seekRevision !== seekRevision && previous.restoreRevision === restoreRevision;
    const elapsedMinutes = Math.max(0, minutes - previous.minutes);
    agendaClock.current = { ...simulationClock };
    if (elapsedMinutes > 0 && !skipped) relationships.decay(elapsedMinutes);
    const homeInventory = simsHousehold.inventory();
    for (const objectId of Object.keys(OBJECT_CHORE_MAP)) {
      const broadcastId = `dirty:${objectId}`;
      if (isObjectDirty(objectId, homeInventory)) {
        const pos = getObjectDefinition(objectId)?.position;
        if (pos) {
          simsScenes.broadcaster.emit({
            id: broadcastId,
            source: 'object',
            kind: 'dirty_fixture',
            position: { x: pos[0], z: pos[2] },
            radiusCm: 250,
            ttlMinutes: 2,
          });
        }
      } else {
        simsScenes.broadcaster.clear(broadcastId);
      }
    }
    simsHousehold.shop(minutes, lifeWakeDay(lifeClock(minutes)));
    agenda.tick(minutes, event => {
      const queued = simsCommandQueue.head(event.host);
      const request = queued?.eventId === event.id ? queued : undefined;
      const reason = scheduleReason(event, request);
      if (reason) return reason;
      if (!request) simsCommandQueue.enqueue(event.host, { command: event.kind === 'dinner' ? 'mealTogether' : 'visit', partner: event.guest, eventId: event.id });
    }, skipped ? previous.minutes : undefined);
    for (const event of agenda.events) if (event.status === 'missed') clearAppointmentCommand(event);
    return limit;
  };
  const sessions = useDaySessions({
    checkpoint, household: simsHousehold, agenda, moods, relationships, commands: simsCommandQueue,
    activities: simsActivities.getState, readHome: readSimsHome, restoreHome: restoreSimsHome,
  }, () => {
    simsUi.resumeFurniture();
    simsUi.resumeHug();
  });
  const currentSimsJob = sessions.currentJob;
  useEffect(() => {
    const save = () => {
      if (!currentSimsJob()) checkpoint.autoSave();
    };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [checkpoint, currentSimsJob]);
  const applySimsCheckpoint = (minutes: number | undefined) => {
    if (minutes === undefined) return;
    restoreSimulationClock(minutes);
    simsUi.resumeFurniture();
    setReplayEpoch(epoch => epoch + 1);
  };
  const [showSims4Catalog, setShowSims4Catalog] = useState(false);
  useEffect(() => {
    cameraState.isInventoryOpen = showInventory;
    return () => { cameraState.isInventoryOpen = false; };
  }, [showInventory]);
  useEffect(() => {
    if (!showInventory && parseUrlInventory().open) updateUrlInventory(false);
  }, [showInventory]);
  useEffect(() => {
    const restore = () => {
      const state = parseUrlInventory();
      setShowInventory(state.open);
      setInventoryInitialCat(state.category);
      setInventoryNavigation(value => value + 1);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  const [showShortcuts, setShowShortcuts] = useState(false);

  useEffect(() => {
    const openShortcuts = () => setShowShortcuts(true);
    window.addEventListener('open-shortcuts-modal', openShortcuts);
    return () => window.removeEventListener('open-shortcuts-modal', openShortcuts);
  }, []);
  const [hideUI, setHideUI] = useState(() => parseUrlHideUI());
  const hideUIRef = useRef(hideUI);
  hideUIRef.current = hideUI;
  const setDemoHideUI = useCallback((hidden: boolean) => {
    setHideUI(hidden);
    updateUrlHideUI(hidden);
  }, []);
  const getDemoHideUI = useCallback(() => hideUIRef.current, []);
  const haEnabled = useHomeAssistant(state => state.enabled);
  const haStatus = useHomeAssistant(state => state.status);
  const [showHaModal, setShowHaModal] = useState(false);
  const checkedInitialHaRef = useRef(false);
  const prevHaStatusRef = useRef(haStatus);

  useEffect(() => {
    if (!isHaView) return;
    if (!checkedInitialHaRef.current) {
      checkedInitialHaRef.current = true;
      if (!haEnabled || haStatus === 'error') {
        setShowHaModal(true);
      }
    } else if (haStatus === 'error') {
      setShowHaModal(true);
    } else if (haStatus === 'connected' && prevHaStatusRef.current !== 'connected') {
      setShowHaModal(false);
    }
    prevHaStatusRef.current = haStatus;
  }, [isHaView, haEnabled, haStatus]);

  const toggleHideUI = useCallback(() => {
    setHideUI(h => {
      const next = !h;
      updateUrlHideUI(next);
      return next;
    });
  }, []);

  const showUI = useCallback(() => {
    setHideUI(false);
    updateUrlHideUI(false);
  }, []);

  const [lidarMode, setLidarMode] = useState<LidarMode>(0);
  const onCycleLidar = useCallback(() => {
    setLidarMode(m => ((m + 1) % 4) as LidarMode);
    cameraState.invalidate?.();
  }, []);

  const [lidarOpacity, setLidarOpacity] = useState(0.55);
  const onToggleLidarOpacity = useCallback(() => {
    setLidarOpacity(o => o < 1 ? 1 : 0.55);
    cameraState.invalidate?.();
  }, []);


  const [planeMode,          setPlaneMode]          = useState(parseUrlFlightMode);
  useEffect(() => { updateUrlFlightMode(planeMode); }, [planeMode]);
  const [planeModel,         setPlaneModel]         = useState<PlaneModelKey>(DEFAULT_PLANE_MODEL);
  const cyclePlaneModel = useCallback(() => {
    const models: PlaneModelKey[] = AIRCRAFT_MODELS.map(entry => entry.key);
    setPlaneModel(current => models[(models.indexOf(current) + 1) % models.length]);
    cameraState.invalidate?.();
  }, []);
  const [autopilotVisible,   setAutopilotVisible]   = useState(false);
  const [showLandingStrips,  setShowLandingStrips]  = useState(false);
  const [planeViewMode,      setPlaneViewMode]      = useState<PlaneViewMode>('prelaunch');
  const [planeLaunched,      setPlaneLaunched]      = useState(false);

  // Alt+V → toggle mode avion (ignoré quand un input/textarea est focus)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'v' && e.key !== 'V') return;
      if (e.repeat) return;
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(input|textarea|select)$/i.test(t.tagName)) return;
      setPlaneMode(p => {
        if (!p) { setPlaneViewMode('prelaunch'); setPlaneLaunched(false); }
        return !p;
      });
      cameraState.invalidate?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;

      if (cameraState.mode === 'plane' && ['w', 'a', 's', 'd'].includes(e.key.toLowerCase()) && !e.altKey && !e.shiftKey) return;

      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        if (e.repeat) return;
        cycleAnimationHeatmap();
        cameraState.invalidate?.();
        return;
      }

      const layerShortcut = matchLayerShortcut(e);
      if (layerShortcut) {
        e.preventDefault();
        if (e.repeat) return;
        toggleLayer(layerShortcut.layerKey);
        cameraState.invalidate?.();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        if (e.repeat) return;
        setInventoryInitialCat(e.shiftKey ? 'animations' : 'all');
        if (e.shiftKey) setShowInventory(true);
        else setShowInventory(prev => !prev);
      } else if (e.key === '5' || e.code === 'Digit5' || e.code === 'Numpad5') {
        const store = useSceneStore.getState();
        const otherHdris = HDRI_LIST.filter(h => h.id !== store.currentHdri);
        const next = otherHdris[Math.floor(Math.random() * otherHdris.length)];
        if (next) {
          store.setHdri(next.id);
        }
      } else if (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') {
        toggleHideUI();
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        document.dispatchEvent(new CustomEvent('toggle-perf'));
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        document.dispatchEvent(new CustomEvent('toggle-minimap'));
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        setShowSimsHud(visible => !visible);
      } else if (e.key === 'F10' || e.code === 'F10') {
        e.preventDefault();
        useSceneStore.getState().setPhotoModeOpen(true);
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onToggleLayer, toggleLayer]);

  useEffect(() => {
    const onOpenInventoryTarget = (e: Event) => {
      const detail = (e as CustomEvent<import('@features/ui/AppConsole').OpenInventoryTargetDetail>).detail;
      setInventoryInitialCat(detail?.type === 'animation' ? 'animations' : 'all');
      setShowInventory(true);
    };
    document.addEventListener('open-inventory-target', onOpenInventoryTarget);
    return () => document.removeEventListener('open-inventory-target', onOpenInventoryTarget);
  }, []);


  const [assetsLoaded,     setAssetsLoaded]     = useState(false);
  const [showLoadingProgress, setShowLoadingProgress] = useState(true);
  const [sceneWarmReady,   setSceneWarmReady]   = useState(false);

  const handleAssetsLoaded = useCallback(() => {
    setAssetsLoaded(true);
  }, []);

  const appIdle = useAppIdle();
  const [isHostHidden, setIsHostHidden] = useState(false);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !event.data || typeof event.data !== 'object') return;
      if ((event.data as { type?: string }).type === 'room3d:host-visibility') {
        setIsHostHidden(!(event.data as { visible?: boolean }).visible);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const isIdle = appIdle || isHostHidden;
  const isCvModalOpen = useSceneStore(state => state.isCvModalOpen);
  const isPhotoModeOpen = useSceneStore(state => state.isPhotoModeOpen);
  const isFisheyeModalOpen = useSceneStore(state => state.isFisheyeModalOpen);
  const cameraMovement = useSceneStore(state => state.cameraMovement);
  const activeSceneRef = useRef<Scene | null>(null);
  const fullscreenRoot = useRef<HTMLDivElement>(null);
  const activeCameraRef = useRef<PerspectiveCamera | OrthographicCamera | null>(null);
  const activeGlRef = useRef<WebGLRenderer | null>(null);
  const handleCaptureCamera = useCallback((cam: PerspectiveCamera | OrthographicCamera) => {
    activeCameraRef.current = cam;
    (window as any).threeCamera = cam;
  }, []);

  const revealScene = useCallback(() => {
    const cover = document.getElementById('loading');
    const card = document.getElementById('loading-card');
    const backdrop = document.getElementById('loading-backdrop');
    if (parseUrlSkipIntro() || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.dispatchEvent(new CustomEvent('start-camera-intro', { detail: { skip: true } }));
      cover?.remove();
      return;
    }

    const startIntro = () => {
      const cleanup = () => {
        window.removeEventListener('camera-intro-finished', cleanup);
        window.clearTimeout(cleanupTimer);
        cameraState.isSceneLaunched = true;
        cover?.remove();
      };

      window.addEventListener('camera-intro-finished', cleanup);
      // Retirer le préchargement si la caméra ne signale pas la fin de son intro.
      const cleanupTimer = window.setTimeout(cleanup, 2200);
      backdrop?.classList.add('exiting');
      document.dispatchEvent(new CustomEvent('start-camera-intro'));
    };

    if (!card) {
      startIntro();
      return;
    }
    card.inert = true;
    card.classList.add('exiting');
    void Promise.allSettled(card.getAnimations().map(animation => animation.finished)).then(startIntro);
  }, []);

  const handleReady = useCallback(() => {
    setSceneWarmReady(true);
  }, []);

  const handleLaunch = useCallback(() => {
    setShowLoadingProgress(false);
    revealScene();
    const raytracingPreset = getRaytracingPreset();
    if (raytracingPreset === 'iso' || raytracingPreset === 'magazine') {
      const store = useSceneStore.getState();
      useSceneStore.setState(state => ({
        furniture: {
          ...state.furniture,
          lampOn: true,
          lampBath: true,
          lampCorridor: true,
          lampKitchen: true,
          lampGardenStrips: true,
          lampWindow: true,
          lampGardenStrip: true,
          lampSink: true,
          socketGarden: true,
        },
      }));
      store.setLayers({
        wallStructure: true,
        structure: true,
        doors: true,
        pillarsOnly: false,
        cutWalls: raytracingPreset === 'magazine',
        ...(raytracingPreset === 'magazine' ? { neighbors: false, bermudaGrass: false } : {}),
      });
      requestAnimationFrame(() => requestAnimationFrame(() => store.setPhotoModeOpen(true)));
    } else if (raytracingPreset === 'debug') {
      useSceneStore.getState().setPhotoModeOpen(true);
    }
  }, [revealScene]);

  return (
    <div ref={fullscreenRoot} style={{ width: '100vw', height: '100vh', position: 'relative' }}>
      {showLoadingProgress && (
        <LoadingProgress sceneReady={sceneWarmReady} onAssetsLoaded={handleAssetsLoaded} onLaunch={handleLaunch} />
      )}
      <Canvas
        style={{ width: '100%', height: '100%' }}
        dpr={isHaView ? 1 : [1, Math.min(typeof window !== 'undefined' ? window.devicePixelRatio : 1, 1.5)]}
        frameloop={cameraState.isXR ? 'always' : document.hidden ? 'never' : cameraState.isIntroRunning ? 'always' : showInventory || isCvModalOpen || isPhotoModeOpen || isIdle ? 'never' : (cameraMovement === 'orbit' ? 'always' : 'demand')}
        /*
         * ── Placement & configuration initiale de la caméra 3D ───────────────
         * - fov: 50° (champ de vision vertical naturel)
         * - near: 5 cm (évite le clipping avec les objets proches)
         * - far: 50 000 cm / 500 m (inclut les étoiles au-delà du dôme)
         * - position initiale calée sur le panorama Ciel de Paris pour assurer la fusion parfaite avec le fond 2D
         */
        camera={{
          fov:  50,
          near: 5,
          far:  50000,
          position: [SKY_START_POS.x, SKY_START_POS.y, SKY_START_POS.z],
        }}
        shadows={{ type: PCFShadowMap }}
        gl={{
          // Forcing high-performance can leave the canvas blank on Chromium/ANGLE.
          powerPreference: 'default',
          antialias:    true,
          alpha:        false,
          toneMapping:  AgXToneMapping,
          toneMappingExposure: 1,
        }}
        onCreated={({ scene, gl, camera }) => {
          (window as any).threeScene = scene;
          (window as any).threeCamera = camera;
          (window as any).threeGl = gl;
          activeSceneRef.current = scene;
          activeCameraRef.current = camera as PerspectiveCamera | OrthographicCamera;
          activeGlRef.current = gl;
          scene.background = new Color(0x02030a);
          gl.shadowMap.enabled = true;
          // Éviter le stall synchrone gl.getProgramInfoLog() sur les compilations de shaders (activer avec ?debugShaders=1).
          gl.debug.checkShaderErrors = new URLSearchParams(window.location.search).has('debugShaders');
          camera.layers.enableAll();
          // LAYER_WALKER_DETAIL réservé aux miroirs (cf. Character FPS hide)
          camera.layers.disable(LAYER_WALKER_DETAIL);
        }}
      >
        <ActiveCameraCapture onCapture={handleCaptureCamera} />
        <SimulationClock paused={checkpoint.reviewing} onFrame={automateSims} />
        <SkySphere />
        <WeatherSystem />
        <SceneAmbientLight />
        {(
          <>
            <SunLight />
            <CategoryLayerGroup layer={LAYER_ENVIRONMENT}>
              <SunSphere />
            </CategoryLayerGroup>
          </>
        )}

        {/* Contrôleur unifié : synchronise camera.layers avec les toggles UI */}
        <SceneLayerController layers={layers} />

        <ShadowWarmup />
        <ShadowController enabled={layers.shadows} />
        <FrameloopController isIdle={isIdle} showInventory={showInventory} isCvModalOpen={isCvModalOpen} isPhotoModeOpen={isPhotoModeOpen} isFisheyeModalOpen={isFisheyeModalOpen} isOrbiting={cameraMovement === 'orbit'} />
        {planeMode    && <PaperPlane
                           onExit={() => setPlaneMode(false)}
                           model={planeModel}
                           onCycleModel={cyclePlaneModel}
                           onViewModeChange={(vm, launched) => {
                             setPlaneViewMode(vm);
                             setPlaneLaunched(launched);
                           }}
                         />}
        {autopilotVisible && <AutopilotPlane model={planeModel} />}
        {showLandingStrips && <LandingStrips />}
        <VRMode />
        <ImmersiveMode fullscreenRoot={fullscreenRoot} />
        <PieMenuPicker showSimsReservations={!isHaView} />
        {!showInventory && <DevToolsCollector />}
        <GlbReveal />
        <PresenceLightController />
        {/* Overlays React (non soumis aux layers Three.js) */}
        {layers.wireframe   && <WireframeLayer />}
        <SceneModelContext.Provider value={true}>
        <Suspense fallback={null}>
          {layers.aiZones && <LotZonesHelper />}
          {(layers.debugNpcCollisions || layers.debugFurnitureCollisions) && <RoutingDebugHelper />}
        </Suspense>
        {layers.wallEdges   && <WallEdgesLayer />}
        {layers.measuredDimensions && <RealMeasurementsLayer />}

        {layers.wallEdges   && <EdgeHoverRaycaster />}
        {layers.grid        && <GridLayer depthTest={layers.gridDepth} />}
        {(layers.inventoryGrid || layers.wigGrid) && (
          <Suspense fallback={null}>
            <InventoryObjectsGrid key={layers.wigGrid ? 'wigs' : 'inventory'} wigs={layers.wigGrid} />
          </Suspense>
        )}
        {layers.lights      && <LightHelpers />}
        {layers.plan        && <FloorPlan />}
        {cameraMode === 'top' && measurementActive && <MeasurementTool />}
        {/* Contenu 3D — masqué en mode Plan */}
        <CameraController planeMode={planeMode} />
        <DemoTourController onSetHideUI={setDemoHideUI} getHideUI={getDemoHideUI} />
        <GpuWarmup active={assetsLoaded} onReady={handleReady} />
        <group visible={!layers.plan}>

          {/*
           * LAYER_WALL_STRUCTURE (24) — murs, cloisons, linteaux, piliers
           * LAYER_DOORS (26) — portes (séjour, SDB, entrée, baie vitrée)
           * LAYER_STRUCTURE (28) — dalle béton, plafonds (géré dans Floor)
           * LAYER_FLOOR_COVERINGS (25) — parquet, carrelage, pvc, plinthes (géré dans Floor)
           */}
          <Suspense fallback={null}>
            <CategoryLayerGroup layer={LAYER_WALL_STRUCTURE} visible={layers.wallStructure} wireframe={layers.wireframe || layers.wireframeWallStructure}>
              <Walls pillarsOnly={layers.pillarsOnly} />
            </CategoryLayerGroup>

            <CategoryLayerGroup layer={LAYER_DOORS} visible={layers.doors} wireframe={layers.wireframe || layers.wireframeDoors}>
              {!layers.pillarsOnly && <DoorsPlacement />}
            </CategoryLayerGroup>

            <CategoryLayerGroup layer={LAYER_FLOOR_COVERINGS} visible={layers.floorCoverings} register={false}>
              {!layers.pillarsOnly && <DoorsPlacement framesOnly />}
            </CategoryLayerGroup>
          </Suspense>
          <Suspense fallback={null}>
            <Floor />
          </Suspense>
          {/* LAYER_WALKER (18) — Personnages 3D */}
          {sessions.mounted && visibleSims.length > 0 && (
            <CategoryLayerGroup layer={LAYER_WALKER} visible={layers.character}>
              <SimsCharacters simsUi={simsUi} visibleSims={visibleSims} replayEpoch={replayEpoch} arrivals={simsArrivalStarts}
                onActivity={updateSimActivity} onActorNeeds={updateActorNeeds}
                commands={simsCommandQueue} scheduledWait={scheduledWait} multiActorScenes={simsScenes} yogaSession={simsYogaSession} bathroomQueue={simsBathroomQueue}
                furnitureQueue={simsFurnitureQueue} household={simsHousehold} checkpoint={checkpoint} moods={moods} />
            </CategoryLayerGroup>
          )}
          {layers.skeleton && <GlobalSkeletonHelpers show={layers.skeleton} />}
          {/*
           * LAYER_EQUIPMENT (1) — équipements sanitaires et cuisine.
           * GLB toggle via React visible (indépendant de camera.layers).
           */}
          <Suspense fallback={null}>
            <CategoryLayerGroup layer={LAYER_EQUIPMENT} visible={layers.equipment}>
              <Equipment />
            </CategoryLayerGroup>
          </Suspense>

          {/*
           * LAYER_FURNITURE (12) — Structure & gros volumes.
           */}
          <Suspense fallback={null}>
            <CategoryLayerGroup layer={LAYER_FURNITURE} visible={layers.furniture}>
              <Furniture />
            </CategoryLayerGroup>
          </Suspense>

          {/*
           * LAYER_FURNISHINGS (21) — Habillage & confort fonctionnel.
           */}
          <Suspense fallback={null}>
            <CategoryLayerGroup layer={LAYER_FURNISHINGS} visible={layers.furnishings}>
              <Furnishings />
              {/* Cadres GLB Nissedal — habillage mural */}
              <MirrorFrames />
            </CategoryLayerGroup>
          </Suspense>

          {/*
           * LAYER_DECOR (22) — Détails & habillage de surface.
           */}
          <Suspense fallback={null}>
            <CategoryLayerGroup layer={LAYER_DECOR} visible={layers.decor}>
              <Decor />
            </CategoryLayerGroup>
          </Suspense>

          {/*
           * LAYER_ANIMALS (20) — Animaux autonomes (Robin, Shiba, poissons, étoiles de mer)
           */}
          <Suspense fallback={null}>
            <CategoryLayerGroup layer={LAYER_ANIMALS} visible={layers.animals}>
              <Animals />
            </CategoryLayerGroup>
          </Suspense>

          {/*
           * LAYER_ROBOTS (30) — Robots autonomes (G1, Go2, H2, As2-W, Jumper, Microduck, Rover)
           */}
          <Suspense fallback={null}>
            <CategoryLayerGroup layer={LAYER_ROBOTS} visible={layers.robots}>
              <Robots />
            </CategoryLayerGroup>
          </Suspense>

          {/* LAYER_MIRRORS (17) — plans de réflexion Reflector ou glaces ambiantes PBR */}
          <Suspense fallback={null}>
            <CategoryLayerGroup layer={LAYER_MIRRORS} visible={layers.mirrorSurfaces}>
              <MirrorReflectors showReflection={layers.mirrors || isFisheyeModalOpen} />
            </CategoryLayerGroup>
          </Suspense>

          {/* LAYER_NEIGHBORS (14) — appartements voisins */}
          {layers.neighbors && (
            <Suspense fallback={null}>
              <CategoryLayerGroup layer={LAYER_NEIGHBORS} visible={layers.neighbors}>
                <Neighbors />
              </CategoryLayerGroup>
            </Suspense>
          )}

          {/* LAYER_LIDAR (6) — monté conditionnellement (point cloud lourd) */}
          {layers.lidar && (
            <Suspense fallback={null}>
              <CategoryLayerGroup layer={LAYER_LIDAR}>
                <LidarScan mode={lidarMode} opacity={lidarOpacity} />
              </CategoryLayerGroup>
            </Suspense>
          )}

          <Suspense fallback={null}>
            <group
              ref={setCeilingCameraGroup}
              position={CEILING_CAMERA_POS}
              userData={{
                skipMerge: true,
                sceneItemRoot: true,
                itemName: 'Caméra de plafond (Reolink FE-W)',
                pieMenu: {
                  label: 'Caméra de plafond (Fisheye)',
                  actions: getObjectActionIds('reolink-fe-w'),
                },
              }}
            >
              <ReolinkFeW />
            </group>
          </Suspense>

          {isFisheyeModalOpen && (
            <FisheyeCameraCapture position={CEILING_CAMERA_CAPTURE_POS} />
          )}


          <MagazineCutController active={Boolean(layers.cutWalls)} assetsLoaded={assetsLoaded} />
        </group>
        </SceneModelContext.Provider>
      </Canvas>

      {/* HTML overlays */}
      <DemoTourHud />
      <EarthTourHud />
      <LaraOutfitToast />
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}
      {isHaView && <PieMenuOverlay />}
      <div className={`ui-fade-overlay ${hideUI ? 'ui-hidden' : ''}`}>
        {planeMode && <PlaneControls model={planeModel} onCycleModel={cyclePlaneModel} viewMode={planeViewMode} launched={planeLaunched} onExit={() => setPlaneMode(false)} />}
        <HornetControls hidden={planeMode || showInventory} />
        {!planeMode && !showInventory && (
          <div
            className={`position-fixed ${TOOLBAR_CLASS}`}
            style={{
              top: isMobile ? 'calc(env(safe-area-inset-top) + 8px)' : 12,
              left: isMobile ? 8 : 12,
              zIndex: 1000,
            }}
            role="tablist"
            aria-label="Mode de l'interface"
          >
            <button
              type="button"
              role="tab"
              aria-selected={studioMode === 'vie'}
              className={`${TOOLBAR_BUTTON_CLASS} ${studioMode === 'vie' ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
              onClick={() => setStudioMode('vie')}
              title="Mode Vie (Sims, suivi, Foyer)"
            >
              <i className="bi bi-diamond-fill d-none d-sm-inline" aria-hidden="true" />
              <span>Vie</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studioMode === 'scene'}
              className={`${TOOLBAR_BUTTON_CLASS} ${studioMode === 'scene' ? 'btn-primary text-white' : 'btn-outline-secondary'}`}
              onClick={() => setStudioMode('scene')}
              title="Mode Scène (caméra, interactions, calques)"
            >
              <i className="bi bi-camera-video-fill d-none d-sm-inline" aria-hidden="true" />
              <span>Scène</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studioMode === 'dev'}
              className={`${TOOLBAR_BUTTON_CLASS} ${studioMode === 'dev' ? 'btn-warning text-dark' : 'btn-outline-secondary'}`}
              onClick={() => setStudioMode('dev')}
              title="Mode Dev (console, perf, grilles, outils)"
            >
              <i className="bi bi-wrench-adjustable d-none d-sm-inline" aria-hidden="true" />
              <span>Dev</span>
            </button>
          </div>
        )}
        <ViewControlBar
          position="bottom-center"
          hidden={planeMode || showInventory}
          showCharacterModes
          hideUI={hideUI}
          onToggleHideUI={toggleHideUI}
          dockSection={studioMode === 'vie' ? 'life' : studioMode}
          directionalControls={<Controller visible={!hideUI && !planeMode && !showInventory} />}
          extraActions={studioMode === 'vie' ? (
            <>
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} ${showSimsHud ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
                onClick={() => setShowSimsHud(visible => !visible)}
                title="Afficher ou masquer le panneau du foyer (N)"
                aria-pressed={showSimsHud}
              >
                <i className="bi bi-diamond-fill" aria-hidden="true" />
                <span>Foyer</span>
              </button>
              <ProfileButton hideUI={hideUI} />
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} ${isPlayingMusic ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
                onClick={() => (isPlayingMusic ? stopHouseMusic() : void playHouseMusic())}
                title={isPlayingMusic ? 'Arrêter la musique' : 'Jouer la musique'}
                aria-label={isPlayingMusic ? 'Arrêter la musique' : 'Jouer la musique'}
              >
                <i className="bi bi-music-note-beamed" aria-hidden="true" />
                <i className={`bi bi-${isPlayingMusic ? 'pause' : 'play'}-fill`} aria-hidden="true" />
              </button>
            </>
          ) : studioMode === 'scene' ? (
            <>
              <PanelPopover
                icon="bi-controller"
                label="Interactions"
                title="Objets interactifs & Domotique"
                hideUI={hideUI || planeMode || (isMobile && showInventory)}
              >
                <InteractiveSection
                  isMobile={isMobile}
                  planeModel={planeModel}
                  onSetPlaneModel={setPlaneModel}
                  autopilotVisible={autopilotVisible}
                  onToggleAutopilot={() => setAutopilotVisible(v => !v)}
                  showLandingStrips={showLandingStrips}
                  onToggleLandingStrips={() => {
                    setShowLandingStrips(v => {
                      cameraState.landingStripsVisible = !v;
                      return !v;
                    });
                  }}
                />
              </PanelPopover>
              <LayersButton
                layers={layers}
                onToggleLayer={toggleLayer}
                lidarMode={lidarMode}
                onCycleLidar={onCycleLidar}
                lidarOpacity={lidarOpacity}
                onToggleLidarOpacity={onToggleLidarOpacity}
                hideUI={hideUI || planeMode || (isMobile && showInventory)}
              />
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary`}
                onClick={() => {
                  setPlaneViewMode('prelaunch');
                  setPlaneLaunched(false);
                  setPlaneMode(true);
                }}
                title="Activer le mode avion (Alt+V)"
                aria-label="Activer le mode avion (Alt+V)"
              >
                <i className="bi bi-airplane-fill" aria-hidden="true" />
                <span>Avion</span>
              </button>
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} ${isPlayingMusic ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
                onClick={() => (isPlayingMusic ? stopHouseMusic() : void playHouseMusic())}
                title={isPlayingMusic ? 'Arrêter la musique' : 'Jouer la musique'}
                aria-label={isPlayingMusic ? 'Arrêter la musique' : 'Jouer la musique'}
              >
                <i className="bi bi-music-note-beamed" aria-hidden="true" />
                <i className={`bi bi-${isPlayingMusic ? 'pause' : 'play'}-fill`} aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary`}
                onClick={() => document.dispatchEvent(new CustomEvent('toggle-console'))}
                title="Ouvrir ou fermer la console (B)"
                aria-label="Ouvrir ou fermer la console (B)"
              >
                <i className="bi bi-terminal" aria-hidden="true" />
                <span>Console</span>
              </button>
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary`}
                onClick={() => document.dispatchEvent(new CustomEvent('toggle-perf'))}
                title="Performances & Stats (H)"
                aria-label="Performances & Stats (H)"
              >
                <i className="bi bi-bar-chart-fill" aria-hidden="true" />
                <span>Perf</span>
              </button>
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} ${layers.inventoryGrid ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
                onClick={() => toggleLayer('inventoryGrid')}
                title="Afficher ou masquer la grille des objets d'inventaire (Alt+I)"
                aria-label="Grille inventaire (Alt+I)"
                aria-pressed={Boolean(layers.inventoryGrid)}
              >
                <i className="bi bi-box-seam" aria-hidden="true" />
                <span>Grille Inv.</span>
              </button>
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} ${layers.wigGrid ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
                onClick={() => toggleLayer('wigGrid')}
                title="Afficher ou masquer toutes les perruques sur les bustes de Lara"
                aria-label="Grille perruques"
                aria-pressed={Boolean(layers.wigGrid)}
              >
                <i className="bi bi-person-bust" aria-hidden="true" />
                <span>Perruques</span>
              </button>
              <PanelPopover
                icon="bi-sliders"
                label="Sims"
                title="Taille & physique des personnages"
                hideUI={hideUI}
              >
                <div className="p-2">
                  <div className="btn-group btn-group-sm w-100 mb-2" role="group" aria-label="Taille des personnages">
                    <button
                      type="button"
                      className={`btn ${!layers.characterRealHeight ? 'btn-primary' : 'btn-outline-secondary'}`}
                      aria-pressed={!layers.characterRealHeight}
                      onClick={() => useSceneStore.getState().setLayers({ characterRealHeight: false })}
                    >
                      Sims 4 (184 cm)
                    </button>
                    <button
                      type="button"
                      className={`btn ${layers.characterRealHeight ? 'btn-primary' : 'btn-outline-secondary'}`}
                      aria-pressed={Boolean(layers.characterRealHeight)}
                      onClick={() => useSceneStore.getState().setLayers({ characterRealHeight: true })}
                    >
                      Taille réelle
                    </button>
                  </div>
                  <Sims4PhysicsControls settings={layers} onChange={useSceneStore.getState().setLayers} />
                </div>
              </PanelPopover>
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} ${showSimsHud ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
                onClick={() => setShowSimsHud(visible => !visible)}
                title="Afficher ou masquer le panneau du foyer (N)"
                aria-pressed={showSimsHud}
              >
                <i className="bi bi-diamond-fill" aria-hidden="true" />
                <span>Foyer</span>
              </button>
              {!isMobile && (
                <>
                  <button
                    type="button"
                    className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary`}
                    onClick={() => useSceneStore.getState().setPhotoModeOpen(true)}
                    title="Ouvrir le mode photo Raytracing (F10)"
                    aria-label="Ouvrir le mode photo Raytracing (F10)"
                  >
                    <i className="bi bi-camera-fill" aria-hidden="true" />
                    <span>Raytracing</span>
                  </button>
                  <a
                    className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary text-decoration-none`}
                    href={getDefaultRaytracingUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Ouvrir la vue raytracing par défaut (?raytracing=debug) dans un nouvel onglet"
                    aria-label="Ouvrir la vue raytracing par défaut (?raytracing=debug)"
                  >
                    <i className="bi bi-box-arrow-up-right" aria-hidden="true" />
                  </a>
                  {import.meta.env.MODE !== 'pages' && (
                    <>
                      <button
                        type="button"
                        className={`${TOOLBAR_BUTTON_CLASS} ${showSims4Catalog ? 'btn-warning text-dark' : 'btn-outline-secondary'}`}
                        onClick={() => setShowSims4Catalog(v => !v)}
                        title="Explorer et lancer les 23 080 animations adultes Les Sims 4 sur nos personnages"
                        aria-pressed={showSims4Catalog}
                      >
                        <i className="bi bi-collection-play" aria-hidden="true" />
                        <span>Catalogue</span>
                      </button>
                      <a
                        className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary text-decoration-none`}
                        href="/sims4-comparison.html"
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Ouvrir le comparateur dédié Sims 4 vs personnages du studio"
                      >
                        <i className="bi bi-people" aria-hidden="true" />
                        <span>Comparateur</span>
                      </a>
                    </>
                  )}
                  <button
                    type="button"
                    className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary`}
                    onClick={() => window.dispatchEvent(new Event('open-shortcuts-modal'))}
                    title="Afficher tous les raccourcis clavier"
                    aria-label="Afficher tous les raccourcis clavier"
                  >
                    <i className="bi bi-keyboard-fill" aria-hidden="true" />
                  </button>
                </>
              )}
            </>
          )}
        />
        {!isHaView && <SimsPieMenuOverlay simsUi={simsUi} reservations={simsReservations} selectedSim={characterCount ? selectedSim : undefined} guest={selectedGuest}
          blocked={checkpoint.reviewing || sessions.busy} commandQueue={simsCommandQueue} />}
        {layers.wallEdges && <EdgeHoverOverlay />}
      </div>
      {showInventory && (
        <Suspense fallback={null}>
          <Inventory
            key={inventoryNavigation}
            visible
            onClose={() => {
              setShowInventory(false);
              updateUrlInventory(false);
            }}
            initialCategory={inventoryInitialCat}
          />
        </Suspense>
      )}
      <AppConsole
        logActor={{
          id: selectedSim,
          label: SIMS_LABELS[selectedSim],
        }}
        hidden={showInventory || planeMode}
        hideUI={hideUI}
        showConsoleBar={studioMode === 'dev'}
        onToggleHideUI={toggleHideUI}
        onOpenInventory={() => {
          setInventoryInitialCat('all');
          setShowInventory(true);
        }}
      />
      {isPhotoModeOpen && activeSceneRef.current && activeCameraRef.current && activeGlRef.current && (
        <Suspense fallback={null}>
          <RaytracingPhotoModal
            gl={activeGlRef.current}
            scene={activeSceneRef.current}
            camera={activeCameraRef.current}
            onClose={() => useSceneStore.getState().setPhotoModeOpen(false)}
          />
        </Suspense>
      )}
      {isFisheyeModalOpen && (
        <FisheyeCameraModal onClose={() => useSceneStore.getState().setFisheyeModalOpen(false)} />
      )}
      {isHaView && !showLoadingProgress && showHaModal && (
        <HomeAssistantModal onClose={() => setShowHaModal(false)} />
      )}
      <SimsHudHost visible={!hideUI && !showInventory && characterCount > 0 && (showSimsHud || studioMode === 'vie')} open={showSimsHud}
        onOpen={() => setShowSimsHud(true)} simsUi={simsUi}
        simsHousehold={simsHousehold} agenda={agenda} scenes={simsScenes} activitiesStore={simsActivities}
        needsStore={simsNeeds} visibleSims={visibleSims} selectedSim={selectedSim} guest={selectedGuest} onGuest={setSelectedGuest}
        commandQueue={simsCommandQueue}
        onSaveAppointment={saveAppointment} onCancelAppointment={cancelAppointment}
        checkpoint={checkpoint} sessions={sessions} onReplay={() => applySimsCheckpoint(checkpoint.replay())}
        onResumeDay={() => applySimsCheckpoint(checkpoint.resume())}
        onClose={() => setShowSimsHud(false)} />
      {import.meta.env.MODE !== 'pages' && showSims4Catalog && !hideUI && (
        <Suspense fallback={null}>
          <Sims4CatalogModal
            onClose={() => setShowSims4Catalog(false)}
          />
        </Suspense>
      )}
      <div className="position-fixed bottom-0 end-0 m-2 d-flex align-items-center gap-1 pe-none" style={{ zIndex: 9999 }}>
        {isHaView && (
          <div className="pe-auto"><HomeAssistantModalButton onClick={() => setShowHaModal(true)} /></div>
        )}
        <button
          onClick={showUI}
          className={`btn btn-dark btn-sm opacity-50 hover-opacity-100 shadow-sm ui-fade-overlay ${hideUI ? 'pe-auto' : 'ui-hidden'}`}
          title="Réafficher l'interface (Touche 0)"
        >
          👁️ Afficher UI
        </button>
      </div>
    </div>
  );
}
