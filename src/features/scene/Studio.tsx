import './utils/zeroEnergyLights';
import { SimulationClock } from './SimulationClock';
import { SceneModelContext } from './useGLTFClone';
import { WeatherSystem } from './WeatherSystem';
import { SimsHouseholdProps } from './character/SimsHouseholdProps';
import { simsSeekShelter } from './character/simsComfort';
/**
 * Studio.tsx — racine R3F : Canvas, lumières, fog, env map, état UI global.
 */
import { useState, useCallback, useEffect, useLayoutEffect, useRef, Suspense, lazy } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';

import { useProgress } from '@react-three/drei';
import {
  AgXToneMapping, PCFShadowMap, Color,
  PMREMGenerator, Scene, AmbientLight, DirectionalLight,
  Mesh, PlaneGeometry, MeshStandardMaterial, WebGLRenderer,
  PerspectiveCamera, OrthographicCamera, type LightShadow,
} from 'three';
import { CameraController } from '@features/scene/CameraController';
import { cameraState }      from '@features/scene/cameraState';
import { SKY_START_POS }     from '@features/scene/camera';
import { parseUrlHideUI, updateUrlHideUI, parseUrlFlightMode, updateUrlFlightMode, parseUrlSkipIntro, parseUrlCameraSubject, getRaytracingPreset, getDefaultRaytracingUrl, isHaUrl } from '@features/scene/camera/cameraUrlParams';
import { isSimsCameraSubject, selectStudioSim } from './camera/cameraSubjects';
import type { HugControls } from '../sims4-comparison/sims4Hug';
import { parseUrlInventory, updateUrlInventory } from '@features/inventory/inventoryUrlParams';
import type { LidarMode } from './sidepanel/types';
import { ToolbarPanelsRow } from './ToolbarPanelsRow';
import { LayersButton } from './LayersButton';
import { CharacterButton } from './CharacterButton';
import { PanelPopover } from './sidepanel/PanelPopover';
import { TOOLBAR_BUTTON_CLASS } from './toolbarStyles';
import { ShortcutsModal } from './sidepanel/modals/ShortcutsModal';
import { matchLayerShortcut } from './layerShortcuts';
import { Walls, Floor, DoorsPlacement, MirrorFrames, MirrorReflectors } from './Building';
import { MagazineCutController } from './building/MagazineCutController';
import { MAGAZINE_CUT_HEIGHT } from './photo/clipGeometryY';
import { Neighbors }        from '@features/scene/Neighbors';
import { CategoryLayerGroup, SceneLayerController } from '@features/scene/sceneLayer';
import { Equipment, Furniture, Furnishings, Decor, Animals, Robots } from './Placements';
import { CharacterGroup } from './character';
import { AiZonesHelper } from './ai/AiZonesHelper';
import { ZoneAiDebugOverlay } from './ai/ZoneAiDebugOverlay';
import { CollisionDebugHelper } from './ai/CollisionDebugHelper';
import { AnimationHeatmapHelper } from './ai/AnimationHeatmapHelper';
import { AnimationHeatmapOverlay } from './ai/AnimationHeatmapOverlay';
import { WireframeLayer }   from '@features/scene/WireframeLayer';
import { WallEdgesLayer, EdgeHoverRaycaster, EdgeHoverOverlay } from '@features/scene/WallEdgesLayer';
import { GridLayer }        from '@features/scene/Grid';
import { LightHelpers }     from '@features/scene/LightHelpers';
import { HoverRaycaster, HoverOverlay } from '@features/scene/HoverMenu';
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
import { getSceneActionValue, useSceneStore } from '@features/scene/store/useSceneStore';
import type { LayerState } from './sidepanel/types';
import { HDRI_LIST, getHdriById }  from '@features/scene/hdriConfig';
import { resetAppIdle, useAppIdle }    from './idleState';
import { MeasurementTool }            from './MeasurementTool';
import { RealMeasurementsLayer }      from './RealMeasurementsLayer';
import { AppConsole, appLog, type AppLogEntry }                 from '@features/ui/AppConsole';
import { GlobalSkeletonHelpers } from './utils/GlobalSkeletonHelpers';
import { createSimsCommandQueues, simsMissingStock, type SimsActor, type SimsCommandQueues, type SimsCommandRequest } from './character/simsaCommands';
import { canEditAppointment, createSimsAgenda, type SimsAppointment, type SimsAppointmentInput } from './character/simsAgenda';
import { lifeClock, lifeWakeDay } from './ai/laraLife';
import { positionState } from './positionState';
import type { SimsHome } from './character/simsNamedSaves';
import { useSimsDaySessions } from './character/useSimsDaySessions';
import { createSimsMoods, type SimsMoods } from './character/simsMoods';
import { createSimsDayCheckpoint } from './character/simsDayCheckpoint';
import { restoreSimulationClock, simulationClock } from './ai/laraLifeStore';
import { SimsDiningPlacement } from './placements/GardenPlacements';
import type { Needs } from './character/simsaLife';
import { initialFurnitureContacts, saveFurnitureContacts, type FurnitureContacts } from './character/simsFurnitureContacts';
import { ALL_LARA_CHARACTERS } from './characterConfig';
import { EXTRA_SIMS, SIMS_LABELS, type StudioSimId } from './character/simsProfiles';
import { sameSimsActivity, SIMS_ACTIVITY_LABELS, type SimsActivities, type SimsActivityListener } from './character/simsActivity';
import { createSimsDuoScenes, defaultSimsPartner, type SimsGroupSnapshot } from './character/simsDuoScenes';
import { createSimsFurnitureQueue } from './character/simsFurnitureQueue';
import { createSimsHousehold, HOUSEHOLD_SIZE, loadSimsHousehold } from './character/simsHousehold';
import { createSimsRelationships, type SimsRelations } from './character/simsRelationships';
import { createSimsMealService, type ServicePlate } from './character/simsMealService';
import type { SimsaStatus } from './character/Simsa';
import { SIMS4_LARA_DEFAULT_LOOK, SIMS4_LARA_GLB_PATH } from '../sims4-comparison/sims4Lara';
import { InventoryObjectsGrid }  from '@features/scene/InventoryObjectsGrid';
import { frameCharacterGridCamera } from './character/characterGridUtils';
import { useCharacterGridStore } from './character/useCharacterGridStore';
import { isExtraCharacter, ALL_LARA_COUNT } from './characterConfig';
import { ViewControlBar }        from './ViewControlBar';
import { AnimFrameController }   from '@features/inventory/AnimFrameController';
import { useAnimPreviewStore }   from '@features/inventory/useAnimPreviewStore';
import { WALKER_ANIM_OPTIONS }   from '@features/scene/animOptions';
import { resolveAnimationId, resolveAnimationPath }    from './animations/animationResolver';
import { NPC_WALK_ANIMATIONS }   from './ai/agent/agentWalkAnimations';
import { cacheDynamicGLTF }      from './character/useCharacterAnimations';
import { duoSessionManager }     from './ai/duoSessionManager';
import { useIsMobile } from '@shared/hooks/useIsMobile';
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
const RaytracingPhotoModal = lazy(() => import('./photo/RaytracingPhotoModal').then(module => ({ default: module.RaytracingPhotoModal })));
const Simsa = lazy(() => import('./character/Simsa').then(module => ({ default: module.Simsa })));
const SimsStudioActor = lazy(() => import('./character/SimsStudioActor').then(module => ({ default: module.SimsStudioActor })));
const Sims4StudioHud = lazy(() => import('@features/sims4-comparison/Sims4StudioHud').then(module => ({ default: module.Sims4StudioHud })));
const Sims4CatalogModal = lazy(() => import('@features/sims4-comparison/Sims4CatalogModal').then(module => ({ default: module.Sims4CatalogModal })));


import {
  LAYER_EQUIPMENT, LAYER_FURNITURE, LAYER_FURNISHINGS, LAYER_DECOR, LAYER_NEIGHBORS, LAYER_LIDAR,
  LAYER_WALKER_DETAIL, LAYER_MIRRORS, LAYER_WALKER, LAYER_ENVIRONMENT,
  LAYER_WALL_STRUCTURE, LAYER_DOORS, LAYER_FLOOR_COVERINGS, LAYER_ANIMALS, LAYER_ROBOTS,
} from '@config';


/**
 * Génère une env map PMREM à partir d'une scène artificielle (sol/mur/lumières)
 * et l'attache à la scène principale. Donne aux matériaux PBR un reflet ambiant
 * crédible sans avoir à charger de HDRI.
 */
function setupEnvironment(scene: Scene, gl: WebGLRenderer) {
  const pmrem    = new PMREMGenerator(gl);
  const envScene = new Scene();
  envScene.background = new Color(0x889ab5);
  envScene.add(new AmbientLight(0xffffff, 1));

  const dir = new DirectionalLight(0xfff8e8, 2);
  dir.position.set(10, 10, 5);
  envScene.add(dir);

  const floorGeo = new PlaneGeometry(1000, 1000);
  const floorMat = new MeshStandardMaterial({ color: 0xc4a060 });
  const floor = new Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -10;
  envScene.add(floor);

  const wallGeo = new PlaneGeometry(1000, 300);
  const wallMat = new MeshStandardMaterial({ color: 0xccccbb });
  const wall = new Mesh(wallGeo, wallMat);
  wall.position.set(0, 100, -100);
  envScene.add(wall);

  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  scene.userData._initialEnvRT = envRT;
  floorGeo.dispose();
  floorMat.dispose();
  wallGeo.dispose();
  wallMat.dispose();
  pmrem.dispose();
}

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

const WARMUP_ANIM_PATHS = [
  resolveAnimationPath('idle'),
  resolveAnimationPath('pistol-kneel-to-stand'),
  resolveAnimationPath('falling'),
  resolveAnimationPath('falling-idle'),
  ...NPC_WALK_ANIMATIONS.map(animKey => resolveAnimationPath(animKey)),
].filter(Boolean);

/** Compilation asynchrone de la scène éclairée, animations et premières ombres. */
function GpuWarmup({ active, onReady, preloadAnimations = true }: { active: boolean; onReady: () => void; preloadAnimations?: boolean }) {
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
      const animsPromise = preloadAnimations
        ? Promise.all(WARMUP_ANIM_PATHS.map(path => cacheDynamicGLTF(path)))
        : Promise.resolve([]);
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
      await Promise.all([gl.compileAsync(scene, camera), animsPromise]);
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
  }, [active, gl, scene, camera, invalidate, onReady, preloadAnimations]);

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
  const [showSimsa, setShowSimsa] = useState(() => new URLSearchParams(window.location.search).get('sims4') === '1'
    || isSimsCameraSubject(parseUrlCameraSubject()));
  const [laraSim, setLaraSim] = useState({ look: SIMS4_LARA_DEFAULT_LOOK, path: SIMS4_LARA_GLB_PATH });
  const [laraAurigId, setLaraAurigId] = useState<string>(() => {
    const param = new URLSearchParams(window.location.search).get('laraAurig');
    return ALL_LARA_CHARACTERS.some(c => c.id === param) ? param! : 'native';
  });
  const [simsaStatus, setSimsaStatus] = useState<SimsaStatus>('loading');
  const observedSim = useSceneStore(selectStudioSim);
  const [simsActivities, setSimsActivities] = useState<SimsActivities>({});
  const reportedActivities = useRef<SimsActivities>({});
  const updateSimActivity = useCallback<SimsActivityListener>((actor, activity) => {
    const previous = reportedActivities.current[actor];
    const sameCurrent = sameSimsActivity(previous, activity);
    if (sameCurrent && previous?.next?.label === activity.next?.label && previous?.next?.tentative === activity.next?.tentative) return;
    reportedActivities.current = { ...reportedActivities.current, [actor]: activity };
    setSimsActivities(reportedActivities.current);
    // The navigation controller records its own stops and resumptions with extra diagnostics.
    if (!sameCurrent && activity.status !== 'loading' && !activity.navigation) {
      const label = SIMS_ACTIVITY_LABELS[activity.status];
      appLog(actor, activity.reason ? `${label} · ${activity.reason}` : label,
        { category: 'life', action: 'sims_activity', actors: [actor], reason: activity.reason, object: activity.object });
    }
  }, []);
  const [simsMoods, setSimsMoods] = useState<SimsMoods>({});
  const [moods] = useState(() => createSimsMoods(() => simulationClock.minutes, setSimsMoods));
  const [simsNeeds, setSimsNeeds] = useState<Partial<Record<StudioSimId, Needs>>>({});
  const [simsFurnitureQueue] = useState(createSimsFurnitureQueue);
  const [checkpoint] = useState(() => createSimsDayCheckpoint(window.localStorage, () => simulationClock.minutes, {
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
    if (!showSimsa) return;
    const onLog = (event: Event) => {
      const entry = (event as CustomEvent<AppLogEntry>).detail;
      if (checkpoint.reviewing || entry.reason !== 'Trajet abandonné après recalcul') return;
      for (const actor of entry.actors) {
        if (Object.prototype.hasOwnProperty.call(SIMS_LABELS, actor)) moods.set(actor as StudioSimId, 'upset');
      }
    };
    document.addEventListener('app-log', onLog);
    return () => document.removeEventListener('app-log', onLog);
  }, [showSimsa, moods, checkpoint]);
  const [replayEpoch, setReplayEpoch] = useState(0);
  const restoredClock = useRef(false);
  useLayoutEffect(() => {
    if (!showSimsa || restoredClock.current) return;
    restoredClock.current = true;
    const savedTime = checkpoint.resume();
    if (savedTime !== undefined) restoreSimulationClock(savedTime);
  }, [showSimsa, checkpoint]);
  const [householdState, setHouseholdState] = useState(() => loadSimsHousehold(window.localStorage));
  const [simsHousehold] = useState(() => createSimsHousehold(setHouseholdState, window.localStorage));
  const [simsRelations, setSimsRelations] = useState<SimsRelations>({});
  const [relationships] = useState(() => createSimsRelationships(setSimsRelations, () => simulationClock.minutes));
  const [servicePlates, setServicePlates] = useState<ServicePlate[]>([]);
  const [mealService] = useState(() => createSimsMealService(setServicePlates, () => simsHousehold.snapshot().dishes > 0));
  const [simsGroup, setSimsGroup] = useState<SimsGroupSnapshot>();
  const [simsScenes] = useState(() => createSimsDuoScenes(table =>
    simsFurnitureQueue.reservations().some(({ target, waiting }) => target.id === table && !waiting), simsHousehold, relationships, setSimsGroup, mealService, simsSeekShelter,
    actors => appLog('system', 'Repas partagé terminé', { category: 'life', action: 'sims_shared_meal', actors })));
  const updatePairNeeds = useCallback((values: Record<SimsActor, Needs>) => setSimsNeeds(current => ({ ...current, ...values })), []);
  const updateActorNeeds = useCallback((actor: StudioSimId, needs: Needs) => setSimsNeeds(current => ({ ...current, [actor]: needs })), []);
  const [selectedSim, setSelectedSim] = useState<StudioSimId>('simsa');
  const [selectedGuest, setSelectedGuest] = useState<StudioSimId>(defaultSimsPartner.simsa);
  const [agendaChanges, setAgendaChanges] = useState<SimsAppointment[]>();
  const [agenda] = useState(() => createSimsAgenda(window.localStorage, setAgendaChanges));
  const [simsCommands, setSimsCommands] = useState<SimsCommandQueues>({});
  const [simsCommandQueue] = useState(() => createSimsCommandQueues(setSimsCommands, simsFurnitureQueue.cancel, request => {
    if (request.eventId !== undefined) agenda.start(request.eventId);
  }));
  const scheduleReason = useCallback((event: SimsAppointment, request?: SimsCommandRequest) => {
    const hostHead = simsCommandQueue.head(event.host);
    if (hostHead && hostHead.id !== request?.id) return `${SIMS_LABELS[event.host]} termine sa file d’actions`;
    const guestHead = simsCommandQueue.head(event.guest);
    if (guestHead && (!request || guestHead.id < request.id || guestHead.phase !== 'waiting')) {
      return `${SIMS_LABELS[event.guest]} termine sa file d’actions`;
    }
    const command = event.kind === 'dinner' ? 'mealTogether' : 'visit';
    return simsMissingStock({ command }, simsHousehold.snapshot(), HOUSEHOLD_SIZE)
      ?? simsScenes.waitForDuo(event.host, command, [event.guest], request, true);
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
    agendaClock.current = { ...simulationClock };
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
  const [furnitureContacts, setFurnitureContacts] = useState<FurnitureContacts>(initialFurnitureContacts);
  useEffect(() => saveFurnitureContacts(furnitureContacts.calibrations), [furnitureContacts.calibrations]);
  const [hugControls, setHugControls] = useState<HugControls>({ showContacts: false, paused: false, ik: true });
  const sessions = useSimsDaySessions({
    checkpoint, household: simsHousehold, agenda, moods, relationships, commands: simsCommandQueue, mealService,
    activities: () => reportedActivities.current, readHome: readSimsHome, restoreHome: restoreSimsHome,
  }, () => {
    setFurnitureContacts(current => ({ ...current, paused: false }));
    setHugControls(current => ({ ...current, paused: false }));
  });
  const currentSimsJob = sessions.currentJob;
  useEffect(() => {
    if (!showSimsa) return;
    const save = () => {
      if (!currentSimsJob()) checkpoint.autoSave();
    };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [showSimsa, checkpoint, currentSimsJob]);
  const applySimsCheckpoint = (minutes: number | undefined) => {
    if (minutes === undefined) return;
    restoreSimulationClock(minutes);
    setFurnitureContacts(current => ({ ...current, paused: false }));
    setReplayEpoch(epoch => epoch + 1);
  };
  const anySimHugging = Object.values(simsActivities).some(activity => activity.status === 'hugging');
  useEffect(() => {
    if (!anySimHugging && hugControls.paused) setHugControls(controls => ({ ...controls, paused: false }));
  }, [anySimHugging, hugControls.paused]);
  const updateSimsaStatus = useCallback((status: SimsaStatus) => {
    setSimsaStatus(status);
  }, []);
  const hideSims = useCallback(() => {
    if (sessions.busy) return;
    if (isSimsCameraSubject(useSceneStore.getState().cameraTarget)) {
      document.dispatchEvent(new CustomEvent('camera-mode', { detail: 'reset-orbit' }));
    }
    updateSimsaStatus('loading');
    setSimsNeeds({});
    reportedActivities.current = {};
    setSimsActivities({});
    setFurnitureContacts(current => ({ ...current, paused: false }));
    setShowSimsa(false);
  }, [updateSimsaStatus, sessions.busy]);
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

  // Recadrage dynamique de la caméra sur la grille de comparaison (centrée sur tous les PNJ de la scène)
  const characterGridActive = useSceneStore(state => state.layers.characterGrid);
  const gridActiveCharacterId = useSceneStore(state => state.activeCharacterId);
  const laraCount = useSceneStore(state => state.layers.laraCount);
  const extraCharacters = useSceneStore(state => state.layers.extraCharacters);
  const activeExtraIds = useSceneStore(state => state.activeExtraIds);
  const activeMainIds = useSceneStore(state => state.activeMainIds);

  const characterGridAnim = useCharacterGridStore(state => state.animation);
  const characterGridDuo = useCharacterGridStore(state => state.duo);
  const characterGridPartner = useCharacterGridStore(state => state.partnerId);
  const firstGridFrame = useRef(true);
  const setCharacterGridAnim = useCallback((animation: string) => {
    useCharacterGridStore.setState({ animation, duo: undefined });
  }, []);

  useEffect(() => {
    if (characterGridActive) {
      useCharacterGridStore.setState({ animation: 'idle', duo: undefined });
      useAnimPreviewStore.getState().reset();
      duoSessionManager.leaveAllSessions();
    } else {
      useCharacterGridStore.setState({ duo: undefined });
    }
  }, [characterGridActive]);

  useEffect(() => {
    if (firstGridFrame.current) {
      firstGridFrame.current = false;
      if (characterGridActive) return;
    }
    if (characterGridActive && !showInventory) {
      frameCharacterGridCamera(undefined, useSceneStore.getState().cameraProjection === 'ortho' ? 'ortho' : 'persp');
    }
  }, [characterGridActive, gridActiveCharacterId, laraCount, extraCharacters, activeExtraIds, activeMainIds, characterGridDuo, characterGridPartner, showInventory]);

  useEffect(() => {
    if (!extraCharacters && isExtraCharacter(characterGridPartner)) {
      useCharacterGridStore.setState({ partnerId: 'native' });
    }
  }, [extraCharacters, characterGridPartner]);

  // Synchronisation avec les changements d'animation de Lara
  useEffect(() => {
    const handleToggle = (e: any) => {
      if (e.detail?.key === 'character-anim-lara' && e.detail?.value) {
        setCharacterGridAnim(e.detail.value);
      }
    };
    document.addEventListener('furniture-toggle', handleToggle);
    return () => document.removeEventListener('furniture-toggle', handleToggle);
  }, [setCharacterGridAnim]);

  const currentLaraAnimOpt = WALKER_ANIM_OPTIONS.find(a => a.value === characterGridAnim || a.value === resolveAnimationId(characterGridAnim));
  const currentLaraAnimLabel = characterGridAnim === 't-pose'
    ? 'T-Pose'
    : (currentLaraAnimOpt ? currentLaraAnimOpt.label : characterGridAnim);

  // G → toggle mode grille de personnages (ignoré quand un input/textarea est focus)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;

      if (cameraState.mode === 'plane' && ['w', 'a', 's', 'd'].includes(e.key.toLowerCase()) && !e.altKey && !e.shiftKey) return;

      const layerShortcut = matchLayerShortcut(e);
      if (layerShortcut) {
        e.preventDefault();
        if (e.repeat) return;
        toggleLayer(layerShortcut.layerKey);
        cameraState.invalidate?.();
        return;
      }

      // Alt+<key> → actions non-calques
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'k') {
          e.preventDefault();
          if (e.repeat) return;
          const store = useSceneStore.getState();
          store.setLaraCount(store.layers.laraCount === ALL_LARA_COUNT ? 4 : ALL_LARA_COUNT);
          return;
        }
        if (k === 'p' && !e.shiftKey) {
          e.preventDefault();
          setInventoryInitialCat('characters');
          setShowInventory(true);
          return;
        }
        if (k === 'z') { e.preventDefault(); useSceneStore.getState().setLaraClothing('laraTop', useSceneStore.getState().layers.laraTop === 'none' ? 'native' : 'none'); cameraState.invalidate?.(); return; }
        if (k === 'c') { e.preventDefault(); useSceneStore.getState().setLaraClothing('laraBottom', useSceneStore.getState().layers.laraBottom === 'none' ? 'native' : 'none'); cameraState.invalidate?.(); return; }
        if (k === 'x') { e.preventDefault(); const store = useSceneStore.getState(); const value = store.layers.laraTop === 'none' && store.layers.laraBottom === 'none' ? 'native' : 'none'; store.setLaraClothing('laraTop', value); store.setLaraClothing('laraBottom', value); cameraState.invalidate?.(); return; }
        if (k === 'r') { e.preventDefault(); if (!e.repeat) useSceneStore.getState().randomizeLaraOutfit(); return; }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.shiftKey) {
        const k = e.key.toLowerCase();
        if (k === 'z' || e.code === 'KeyZ') {
          e.preventDefault();
          if (e.repeat) return;
          const store = useSceneStore.getState();
          store.setLaraClothing('laraTop', store.layers.laraTop === 'bikini' ? 'native' : 'bikini');
          cameraState.invalidate?.();
          return;
        }
        if (k === 'c' || e.code === 'KeyC') {
          e.preventDefault();
          if (e.repeat) return;
          const store = useSceneStore.getState();
          store.setLaraClothing('laraBottom', store.layers.laraBottom === 'bikini' ? 'native' : 'bikini');
          cameraState.invalidate?.();
          return;
        }
        if (k === 'x' || e.code === 'KeyX') {
          e.preventDefault();
          if (e.repeat) return;
          const store = useSceneStore.getState();
          const value = store.layers.laraTop === 'bikini' && store.layers.laraBottom === 'bikini' ? 'native' : 'bikini';
          store.setLaraClothing('laraTop', value);
          store.setLaraClothing('laraBottom', value);
          cameraState.invalidate?.();
          return;
        }
      }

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
        document.dispatchEvent(new CustomEvent('toggle-life'));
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
  const activeCameraRef = useRef<PerspectiveCamera | OrthographicCamera | null>(null);
  const activeGlRef = useRef<WebGLRenderer | null>(null);
  const handleCaptureCamera = useCallback((cam: PerspectiveCamera | OrthographicCamera) => {
    activeCameraRef.current = cam;
    (window as any).threeCamera = cam;
  }, []);

  const revealScene = useCallback(() => {
    const cover = document.getElementById('loading');
    const card = document.getElementById('loading-card');
    const envelope = document.getElementById('loading-envelope');
    const backdrop = document.getElementById('loading-backdrop');
    if (parseUrlSkipIntro()) {
      document.dispatchEvent(new CustomEvent('start-camera-intro', { detail: { skip:true } }));
      cover?.remove();
      return;
    }

    // Le vol caméra attend que la carte soit rentrée et la toile refermée.
    const startIntro = () => {
      envelope?.removeEventListener('animationend', onEnvelopeExit);
      if (backdrop) {
        backdrop.classList.add('exiting');
      }
      document.dispatchEvent(new CustomEvent('start-camera-intro'));
      // Sécurité si aucun événement de fin du vol caméra n'est reçu.
      setTimeout(cleanup, 2200);
    };
    const onEnvelopeExit = (event: AnimationEvent) => {
      if (event.animationName === 'loading-canvas-close') startIntro();
    };

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      envelope?.removeEventListener('animationend', onEnvelopeExit);
      cameraState.isSceneLaunched = true;
      cover?.remove();
    };

    const onIntroFinish = () => {
      window.removeEventListener('camera-intro-finished', onIntroFinish);
      cleanup();
    };

    window.addEventListener('camera-intro-finished', onIntroFinish);

    envelope?.addEventListener('animationend', onEnvelopeExit);
    card?.classList.add('exiting');
    envelope?.classList.add('exiting');
    if (!envelope || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      startIntro();
    }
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
    <div style={{ width: '100vw', height: '100vh', position: 'relative' }}>
      {showLoadingProgress && (
        <LoadingProgress sceneReady={sceneWarmReady} onAssetsLoaded={handleAssetsLoaded} onLaunch={handleLaunch} />
      )}
      <Canvas
        style={{ width: '100%', height: '100%' }}
        dpr={isHaView ? 1 : [1, Math.min(typeof window !== 'undefined' ? window.devicePixelRatio : 1, 1.5)]}
        frameloop={cameraState.isXR ? 'always' : document.hidden ? 'never' : cameraState.isIntroRunning ? 'always' : showInventory || isCvModalOpen || isPhotoModeOpen || isIdle ? 'never' : (cameraMovement === 'orbit' || isFisheyeModalOpen ? 'always' : 'demand')}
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
          camera.layers.enableAll();
          // LAYER_WALKER_DETAIL réservé aux miroirs (cf. Character FPS hide)
          camera.layers.disable(LAYER_WALKER_DETAIL);
          setupEnvironment(scene, gl);
        }}
      >
        <ActiveCameraCapture onCapture={handleCaptureCamera} />
        <SimulationClock paused={showSimsa && checkpoint.reviewing} onFrame={showSimsa ? automateSims : undefined} />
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
        <ImmersiveMode />
        <HoverRaycaster showSimsReservations={showSimsa && !isHaView} />
        {!showInventory && <DevToolsCollector />}
        <GlbReveal />
        <PresenceLightController />
        {/* Overlays React (non soumis aux layers Three.js) */}
        {layers.wireframe   && <WireframeLayer />}
        <SceneModelContext.Provider value={true}>
        <Suspense fallback={null}>
          {layers.aiZones && <AiZonesHelper />}
          {(layers.debugNpcCollisions || layers.debugFurnitureCollisions) && <CollisionDebugHelper />}
          {layers.debugAnimationHeatmap && <AnimationHeatmapHelper />}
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
        <Suspense fallback={null}>
        <CameraController planeMode={planeMode} />
        <GpuWarmup active={assetsLoaded} onReady={handleReady} preloadAnimations={Boolean(layers.character && layers.laraCount !== 0)} />
        <group visible={!layers.plan}>

          {/*
           * LAYER_WALL_STRUCTURE (24) — murs, cloisons, linteaux, piliers
           * LAYER_DOORS (26) — portes (séjour, SDB, entrée, baie vitrée)
           * LAYER_STRUCTURE (28) — dalle béton, plafonds (géré dans Floor)
           * LAYER_FLOOR_COVERINGS (25) — parquet, carrelage, pvc, plinthes (géré dans Floor)
           */}
          <CategoryLayerGroup layer={LAYER_WALL_STRUCTURE} visible={layers.wallStructure} wireframe={layers.wireframe || layers.wireframeWallStructure}>
            <Walls pillarsOnly={layers.pillarsOnly} cutHeight={layers.cutWalls ? MAGAZINE_CUT_HEIGHT : undefined} />
          </CategoryLayerGroup>

          <CategoryLayerGroup layer={LAYER_DOORS} visible={layers.doors} wireframe={layers.wireframe || layers.wireframeDoors}>
            {!layers.pillarsOnly && <DoorsPlacement />}
          </CategoryLayerGroup>

          <CategoryLayerGroup layer={LAYER_FLOOR_COVERINGS} visible={layers.floorCoverings} register={false}>
            {!layers.pillarsOnly && <DoorsPlacement framesOnly />}
          </CategoryLayerGroup>
          <Floor />
          {/* LAYER_WALKER (18) — Personnages 3D */}
          <CategoryLayerGroup layer={LAYER_WALKER} visible={layers.character}>
            <CharacterGroup characterAnim={characterGridActive ? characterGridAnim : undefined} duoAnimDef={characterGridActive ? characterGridDuo : undefined} duoPartnerId={characterGridPartner} />
          </CategoryLayerGroup>
          {showSimsa && sessions.mounted && (
            <CategoryLayerGroup layer={LAYER_WALKER} register={false}>
              <Suspense fallback={null}><SimsHouseholdProps stock={simsHousehold.inventory()} dirtyOnTables={servicePlates.filter(plate => plate.dirty).length} /><SimsDiningPlacement plates={servicePlates} trayTables={simsGroup?.trayTables} /><Simsa key={replayEpoch} laraPath={laraSim.path} laraMorph={laraSim.look.morph} onStatus={updateSimsaStatus} onActivity={updateSimActivity} hugControls={hugControls} furnitureContacts={furnitureContacts} commands={simsCommandQueue} scheduledWait={scheduledWait} onNeeds={updatePairNeeds} duoScenes={simsScenes} furnitureQueue={simsFurnitureQueue} household={simsHousehold} checkpoint={checkpoint} moods={moods} mealService={mealService} /></Suspense>
              {EXTRA_SIMS.map(actor => <Suspense key={`${actor.id}:${replayEpoch}`} fallback={null}>
                <SimsStudioActor actor={actor} modelId={actor.id === 'sims-native' ? laraAurigId : actor.model} furnitureContacts={furnitureContacts} commands={simsCommandQueue} scheduledWait={scheduledWait}
                  onNeeds={updateActorNeeds} onActivity={updateSimActivity} duoScenes={simsScenes} furnitureQueue={simsFurnitureQueue} household={simsHousehold} checkpoint={checkpoint} moods={moods} mealService={mealService} />
              </Suspense>)}
            </CategoryLayerGroup>
          )}
          <GlobalSkeletonHelpers show={layers.skeleton} />
          {/*
           * LAYER_EQUIPMENT (1) — équipements sanitaires et cuisine.
           * GLB toggle via React visible (indépendant de camera.layers).
           */}
          <CategoryLayerGroup layer={LAYER_EQUIPMENT} visible={layers.equipment}>
            <Equipment />
          </CategoryLayerGroup>

          {/*
           * LAYER_FURNITURE (12) — Structure & gros volumes.
           */}
          <CategoryLayerGroup layer={LAYER_FURNITURE} visible={layers.furniture}>
            <Furniture />
          </CategoryLayerGroup>

          {/*
           * LAYER_FURNISHINGS (21) — Habillage & confort fonctionnel.
           */}
          <CategoryLayerGroup layer={LAYER_FURNISHINGS} visible={layers.furnishings}>
            <Furnishings />
            {/* Cadres GLB Nissedal — habillage mural */}
            <MirrorFrames />
          </CategoryLayerGroup>

          {/*
           * LAYER_DECOR (22) — Détails & habillage de surface.
           */}
          <CategoryLayerGroup layer={LAYER_DECOR} visible={layers.decor}>
            <Decor />
          </CategoryLayerGroup>

          {/* LAYER_ANIMALS (20) — Animaux autonomes (Robin, Shiba, poissons, étoiles de mer) */}
          <CategoryLayerGroup layer={LAYER_ANIMALS} visible={layers.animals}>
            <Animals />
          </CategoryLayerGroup>

          {/* LAYER_ROBOTS (30) — Robots autonomes (G1, Go2, H2, As2-W, Jumper, Microduck, Rover) */}
          <CategoryLayerGroup layer={LAYER_ROBOTS} visible={layers.robots}>
            <Robots />
          </CategoryLayerGroup>

          {/* LAYER_MIRRORS (17) — plans de réflexion Reflector ou glaces ambiantes PBR */}
          <CategoryLayerGroup layer={LAYER_MIRRORS} visible={layers.mirrorSurfaces}>
            <MirrorReflectors showReflection={layers.mirrors || isFisheyeModalOpen} />
          </CategoryLayerGroup>

          {/* LAYER_NEIGHBORS (14) — appartements voisins */}
          {layers.neighbors && (
            <CategoryLayerGroup layer={LAYER_NEIGHBORS} visible={layers.neighbors}>
              <Neighbors />
            </CategoryLayerGroup>
          )}

          {/* LAYER_LIDAR (6) — monté conditionnellement (point cloud lourd) */}
          {layers.lidar && (
            <CategoryLayerGroup layer={LAYER_LIDAR}>
              <LidarScan mode={lidarMode} opacity={lidarOpacity} />
            </CategoryLayerGroup>
          )}

          <Suspense fallback={null}>
            <group
              ref={node => { ceilingCameraFeed.cameraGroup = node; }}
              position={CEILING_CAMERA_POS}
              userData={{
                skipMerge: true,
                sceneItemRoot: true,
                itemName: 'Caméra de plafond (Reolink FE-W)',
                hoverAction: {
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
        </Suspense>
        </SceneModelContext.Provider>
      </Canvas>

      {/* HTML overlays */}
      <LaraOutfitToast />
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}
      {isHaView && <HoverOverlay />}
      <div className={`ui-fade-overlay ${hideUI ? 'ui-hidden' : ''}`}>
        {planeMode && <PlaneControls model={planeModel} onCycleModel={cyclePlaneModel} viewMode={planeViewMode} launched={planeLaunched} onExit={() => setPlaneMode(false)} />}
        <HornetControls hidden={planeMode || showInventory} />
        <ViewControlBar
          hidden={planeMode || showInventory}
          showCharacterModes
          hideUI={hideUI}
          onToggleHideUI={toggleHideUI}
          directionalControls={<Controller visible={!hideUI && !planeMode && !showInventory && !characterGridActive} />}
        >
          {characterGridActive && (
            <AnimFrameController
              compact
              className="mw-100 scene-anim-controller"
              keyboardEnabled={!showInventory && !planeMode}
              isHumanCharacter
              allowSamePartner
              duoAnimDef={characterGridDuo}
              duoPartnerId={characterGridPartner}
              onSelectDuoAnim={(duo) => {
                useCharacterGridStore.setState({ duo });
                useAnimPreviewStore.getState().seekToTime(0);
                useAnimPreviewStore.getState().play();
              }}
              onSelectDuoPartner={(partnerId) => useCharacterGridStore.setState({ partnerId })}
              animName={characterGridDuo?.label ?? currentLaraAnimLabel}
              animKey={characterGridAnim}
              onSelectAnim={(nextVal) => {
                setCharacterGridAnim(nextVal);
                document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: 'character-anim-lara', value: nextVal } }));
                useAnimPreviewStore.getState().play();
              }}
              style={{
                position: 'relative',
                inset: 'auto',
                width: 'fit-content',
                margin: 0,
                zIndex: 96,
              }}
            />
          )}
        </ViewControlBar>
        {!isHaView && <HoverOverlay simsReservations={showSimsa ? { queue: simsFurnitureQueue, activities: simsActivities } : undefined}
          simsActions={showSimsa ? {
            label: SIMS_LABELS[selectedSim],
            disabled: simsaStatus === 'loading' || checkpoint.reviewing || sessions.busy,
            reason: input => simsMissingStock(input, householdState, HOUSEHOLD_SIZE),
            run: input => simsCommandQueue.enqueue(selectedSim, input.command === 'table' ? { ...input, partner: selectedGuest } : input),
          } : undefined} />}
        {layers.aiZones && <ZoneAiDebugOverlay />}
        {layers.debugAnimationHeatmap && <AnimationHeatmapOverlay />}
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
        logActor={showSimsa ? {
          id: observedSim,
          label: observedSim === 'sims-native'
            ? `${ALL_LARA_CHARACTERS.find(c => c.id === laraAurigId)?.name ?? 'Lara Native'} auRig`
            : SIMS_LABELS[observedSim],
        } : undefined}
        hidden={showInventory || planeMode}
        hideUI={hideUI}
        onToggleHideUI={toggleHideUI}
        onOpenInventory={() => {
          setInventoryInitialCat('all');
          setShowInventory(true);
        }}
        layersMenu={
          <LayersButton
            layers={layers}
            onToggleLayer={toggleLayer}
            lidarMode={lidarMode}
            onCycleLidar={onCycleLidar}
            lidarOpacity={lidarOpacity}
            onToggleLidarOpacity={onToggleLidarOpacity}
            hideUI={hideUI || planeMode || (isMobile && showInventory)}
          />
        }
        characterMenu={
          <CharacterButton
            layers={layers}
            onToggleLayer={toggleLayer}
            hideUI={hideUI || planeMode || (isMobile && showInventory)}
          />
        }
        actionsMenu={
          <PanelPopover
            icon="bi-plus-lg"
            chevron
            title="Outils & Actions"
            noHeader
            hideUI={hideUI}
          >
            <div className="d-flex flex-column gap-1 p-1">
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary d-flex align-items-center gap-2 text-start w-100`}
                onClick={() => {
                  setPlaneViewMode('prelaunch');
                  setPlaneLaunched(false);
                  setPlaneMode(true);
                }}
                title="Activer le mode avion (Alt+V)"
                aria-label="Activer le mode avion (Alt+V)"
              >
                <i className="bi bi-airplane-fill" aria-hidden="true" />
                <span className="fw-semibold">Avion</span>
              </button>
              <ToolbarPanelsRow
                layers={layers} onToggleLayer={toggleLayer}
                lidarMode={lidarMode} onCycleLidar={onCycleLidar}
                lidarOpacity={lidarOpacity} onToggleLidarOpacity={onToggleLidarOpacity}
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
                hideUI={hideUI || planeMode || (isMobile && showInventory)}
                asVerticalList
              />
              <button
                type="button"
                className={`${TOOLBAR_BUTTON_CLASS} ${showSimsa ? 'btn-success text-white' : 'btn-outline-secondary'} d-flex align-items-center gap-2 text-start w-100`}
                onClick={() => showSimsa ? hideSims() : setShowSimsa(true)}
                title="Afficher ou masquer Simsa et Lara Sim"
                aria-pressed={showSimsa}
              >
                <i className="bi bi-diamond-fill" aria-hidden="true" />
                <span className="fw-semibold">Simsa et Lara Sim en scène</span>
              </button>
              {!isMobile && (
                <>
                  <button
                    type="button"
                    className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary d-flex align-items-center gap-2 text-start w-100`}
                    onClick={() => useSceneStore.getState().setPhotoModeOpen(true)}
                    title="Ouvrir le mode photo Raytracing (F10)"
                    aria-label="Ouvrir le mode photo Raytracing (F10)"
                  >
                    <i className="bi bi-camera-fill" aria-hidden="true" />
                    <span className="fw-semibold">Raytracing (F10)</span>
                  </button>
                  <a
                    className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary d-flex align-items-center gap-2 text-start w-100 text-decoration-none`}
                    href={getDefaultRaytracingUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Ouvrir la vue raytracing par défaut (?raytracing=debug) dans un nouvel onglet"
                    aria-label="Ouvrir la vue raytracing par défaut (?raytracing=debug)"
                  >
                    <i className="bi bi-box-arrow-up-right" aria-hidden="true" />
                    <span className="fw-semibold">Raytracing par défaut</span>
                  </a>
                  <button
                    type="button"
                    className={`${TOOLBAR_BUTTON_CLASS} ${showSims4Catalog ? 'btn-warning text-dark' : 'btn-outline-secondary'} d-flex align-items-center gap-2 text-start w-100`}
                    onClick={() => setShowSims4Catalog(v => !v)}
                    title="Explorer et lancer les 23 080 animations adultes Les Sims 4 sur nos personnages"
                    aria-pressed={showSims4Catalog}
                  >
                    <i className="bi bi-collection-play" aria-hidden="true" />
                    <span className="fw-semibold">Catalogue Sims 4 (23 080)</span>
                  </button>
                  <a
                    className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary d-flex align-items-center gap-2 text-start w-100 text-decoration-none`}
                    href="/sims4-comparison.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Ouvrir le comparateur dédié Sims 4 vs personnages du studio"
                  >
                    <i className="bi bi-people" aria-hidden="true" />
                    <span className="fw-semibold">Comparateur Sims 4</span>
                  </a>
                  <button
                    type="button"
                    className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary d-flex align-items-center gap-2 text-start w-100`}
                    onClick={() => window.dispatchEvent(new Event('open-shortcuts-modal'))}
                    title="Afficher tous les raccourcis clavier"
                    aria-label="Afficher tous les raccourcis clavier"
                  >
                    <i className="bi bi-keyboard-fill" aria-hidden="true" />
                    <span className="fw-semibold">Raccourcis</span>
                  </button>
                </>
              )}
            </div>
          </PanelPopover>
        }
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
      {showSimsa && !hideUI && (
        <Suspense fallback={null}>
          <Sims4StudioHud status={simsaStatus} observedSim={observedSim} activities={simsActivities} laraLook={laraSim.look}
            laraAurigId={laraAurigId} onLaraAurigChange={setLaraAurigId}
            hugControls={hugControls} onHugControls={setHugControls}
            furnitureContacts={furnitureContacts} onFurnitureContacts={setFurnitureContacts}
            needs={simsNeeds} moods={simsMoods} commands={simsCommands} household={householdState} inventory={simsHousehold.inventory()} relations={simsRelations}
            selectedSim={selectedSim} onSelectSim={id => {
              setSelectedSim(id);
              if (id === selectedGuest) setSelectedGuest(defaultSimsPartner[id]);
            }} guest={selectedGuest} onGuest={setSelectedGuest}
            commandQueue={simsCommandQueue}
            appointments={agendaChanges ?? agenda.events} onSaveAppointment={saveAppointment} onCancelAppointment={cancelAppointment}
            group={simsGroup} onGroupJoin={simsScenes.requestJoin} onGroupLeave={simsScenes.requestLeave}
            checkpoint={checkpoint} sessions={sessions} onReplay={() => applySimsCheckpoint(checkpoint.replay())}
            onResumeDay={() => applySimsCheckpoint(checkpoint.resume())}
            onLaraLook={(look, path) => setLaraSim({ look, path })} onClose={hideSims} />
        </Suspense>
      )}
      {showSims4Catalog && !hideUI && (
        <Suspense fallback={null}>
          <Sims4CatalogModal
            onSelectClip={(_, mixamoPath) => {
              const gridWasOff = !useSceneStore.getState().layers.characterGrid;
              if (gridWasOff) {
                useSceneStore.getState().toggleLayer('characterGrid');
              }
              const apply = () => {
                setCharacterGridAnim(mixamoPath);
                document.dispatchEvent(new CustomEvent('furniture-toggle', {
                  detail: { key: 'character-anim-lara', value: mixamoPath },
                }));
              };
              if (gridWasOff) window.setTimeout(apply, 60);
              else apply();
            }}
            onClose={() => setShowSims4Catalog(false)}
          />
        </Suspense>
      )}
      <div className="position-fixed bottom-0 end-0 m-2 d-flex align-items-center gap-1" style={{ zIndex: 9999 }}>
        {isHaView && (
          <HomeAssistantModalButton onClick={() => setShowHaModal(true)} />
        )}
        <button
          onClick={showUI}
          className={`btn btn-dark btn-sm opacity-50 hover-opacity-100 shadow-sm ui-fade-overlay ${!hideUI ? 'ui-hidden' : ''}`}
          title="Réafficher l'interface (Touche 0)"
        >
          👁️ Afficher UI
        </button>
      </div>
    </div>
  );
}
