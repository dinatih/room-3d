import { AIR_PERFORMER_CONTROLS, isAirPerformerAction } from '../../home-assistant/airPerformer';
import { CECOTEC_HEATER_CONTROLS, isCecotecHaAction, isCecotecHeaterAction } from '../../home-assistant/cecotecHeater';
import { APPLIANCES, applianceValue } from '../../home-assistant/appliances';
import { getActionDef, getNextActionValue, toggleObjectAction } from '../objectActionRegistry';
import { create } from 'zustand';
import { setNeighborArchitectureVisible } from '../sims4/routing/architecture';
import { isHomeAssistantLinked, isHomeAssistantAction, requestHomeAssistantAction, useHomeAssistant } from '../../home-assistant/connection';
import { cameraState } from '@features/scene/cameraState';
import type { ArrowControl, CameraMovement, CameraTarget, OrbitMouseMode } from '@features/scene/camera/types';
import { isSimsCameraSubject } from '../camera/cameraSubjects';
import { BASE_SIM_IDS, getVisibleSims, type SimId } from '../sims4/autonomy/simInfo';
import { DEFAULT_SIMS4_PHYSICS } from '../sims4/physics';
import {
  parseUrlCameraMode,
  parseUrlCameraProjection,
  parseUrlCameraElevation,
  updateUrlCameraElevation,
  parseUrlActiveCameraPosKey,
  parseUrlCameraTarget,
  parseUrlCameraMovement,
  parseUrlArrowControl,
  updateUrlArrowControl,
  parseUrlMouseMode,
  updateUrlCameraProjection,
  updateUrlCameraPos,
  updateUrlCameraTarget,
  updateUrlCameraMovement,
  getRaytracingPreset,
  isHaUrl,
} from '@features/scene/camera/cameraUrlParams';
import {
  parseUrlLayerOverrides,
  parseUrlLaraClothing,
  updateUrlLaraClothing,
  updateUrlLayer,
  parseUrlGroundType,
  updateUrlGroundType,
  LAYER_DEFAULTS,
} from './layerUrlParams';
import type { FurnitureState, LayerState, GroundType, LaraClothing, LaraHoodieZip } from '../sidepanel/types';
import {
  LARA_TOP_IDS,
  LARA_BOTTOM_IDS,
  LARA_HOODIE_ZIP_IDS,
  isHoodieTop,
  isOnePieceTop,
  formatLaraOutfitSummary,
  type LaraOutfitSummary,
} from '../character/laraOutfits';
import {
  CHARACTERS,
  parseUrlActiveCharacter,
  updateUrlActiveCharacter,
} from '@features/scene/characterConfig';

import { DEFAULT_HDRI_ID, type HdriResolution } from '@features/scene/hdriConfig';
import type { ScreenVideoQuality } from '../screenVideoConfig';
import { DEFAULT_BNF_COORDS } from '../bnfMarkerConfig';

export const GRASS_TYPES: GroundType[] = ['bermuda', 'medium_01', 'medium_02', 'celandine'];

export function getRandomGrassType(): GroundType {
  const urlGround = parseUrlGroundType();
  if (urlGround.groundType) {
    return urlGround.groundType;
  }
  return GRASS_TYPES[Math.floor(Math.random() * GRASS_TYPES.length)];
}

interface SceneStore {
  nightLighting: boolean;
  wigGridHairColor: string;
  furniture: FurnitureState;
  layers: LayerState;
  extraStates: Record<string, any>;
  activeCharacterId: string;
  activeSimId: SimId;
  characterCount: number;
  setCharacterCount: (count: number) => void;
  currentHdri: string;
  hdriResolution: HdriResolution;
  mirrorResolution: number;
  setMirrorResolution: (resolution: number) => void;
  mirrorAutoResolution: boolean;
  setMirrorAutoResolution: (enabled: boolean) => void;
  mirrorDistanceCulling: boolean;
  setMirrorDistanceCulling: (enabled: boolean) => void;
  fpvDisableMirrors: boolean;
  setFpvDisableMirrors: (enabled: boolean) => void;
  screenVideosEnabled: boolean;
  screenVideoQuality: ScreenVideoQuality;
  setScreenVideosEnabled: (enabled: boolean) => void;
  setScreenVideoQuality: (quality: ScreenVideoQuality) => void;
  setHdriResolution: (resolution: HdriResolution) => void;
  bnfAzimuth: number;
  bnfElevation: number;
  bnfRadius: number;
  measurementActive: boolean;
  cameraMode: 'orbit' | 'follow' | 'fpv' | 'top' | 'plane' | 'iso';
  cameraProjection: 'persp' | 'ortho';
  cameraTarget: CameraTarget;
  arrowControl: ArrowControl;
  setArrowControl: (control: ArrowControl) => void;
  selectArrowControl: (target: 'studio' | 'character', control: ArrowControl) => void;
  setCameraTarget: (target: CameraTarget) => void;
  cameraMovement: CameraMovement;
  setCameraMovement: (movement: CameraMovement) => void;
  orbitMouseMode: OrbitMouseMode;
  setOrbitMouseMode: (mode: OrbitMouseMode) => void;
  activeCameraPos: string | null;
  setActiveCameraPos: (pos: string | null) => void;
  cameraElevation: number;
  setCameraElevation: (elev: number) => void;
  isCvModalOpen: boolean;
  isPhotoModeOpen: boolean;
  isFisheyeModalOpen: boolean;
  setCvModalOpen: (open: boolean) => void;
  setPhotoModeOpen: (open: boolean) => void;
  setFisheyeModalOpen: (open: boolean) => void;
  setMeasurementActive: (active: boolean) => void;
  setCameraProjection: (proj: 'persp' | 'ortho') => void;
  toggleCameraProjection: () => void;
  setHdri: (id: string) => void;
  toggleFurniture: (key: keyof FurnitureState) => void;
  laraOutfitNotice: (LaraOutfitSummary & { id: number }) | null;
  clearLaraOutfitNotice: () => void;
  setLaraClothing: (key: 'laraTop' | 'laraBottom' | 'laraHoodieZip', value: LaraClothing | LaraHoodieZip) => void;
  randomizeLaraOutfit: () => void;
  toggleLayer: (key: keyof LayerState) => void;
  setLayers: (partial: Partial<LayerState>) => void;
  setGroundType: (type: GroundType) => void;
  triggerAction: (key: string, targetState?: boolean, source?: 'user') => void;
  setActiveCharacterId: (id: string) => void;
  desk2ScreenActive: boolean;
  setDesk2SmartActionActive: (active: boolean) => void;
}

const raytracingPreset = getRaytracingPreset();
const raytracingStudioLights = raytracingPreset === 'iso' || raytracingPreset === 'magazine';

const initialFurniture: FurnitureState = {
  corrDoors: false,
  sdbClosetL: false,
  sdbClosetR: false,
  cbnWest: false,
  cbnEast: false,
  cabinet: false,
  bedDouble: false,
  lampOn: raytracingStudioLights,
  lampBath: raytracingStudioLights,
  lampCorridor: raytracingStudioLights,
  lampKitchen: raytracingStudioLights,
  lampGardenStrips: raytracingStudioLights,
  lampWindow: raytracingStudioLights,
  socketGarden: raytracingStudioLights,
  lampGardenStrip: true,
  lampSink: raytracingStudioLights,
  freezerOpen: false,
  fridge: false,
  tvOn: false,
  glassDoorV2ShutterPos: 0,
  sofaArmLeft: true,
  sofaArmRight: false,
  mackaparDoors: true,
};

const initialLayers: LayerState = {
  ...DEFAULT_SIMS4_PHYSICS,
  // Booléens depuis LAYER_DEFAULTS (source unique de vérité)
  ...(LAYER_DEFAULTS as unknown as LayerState),
  ...(raytracingStudioLights ? {
    wallStructure: true,
    structure: true,
    doors: true,
    pillarsOnly: false,
    cutWalls: raytracingPreset === 'magazine',
    ...(raytracingPreset === 'magazine' ? { neighbors: false, bermudaGrass: false } : {}),
  } : {}),
  // Valeurs non-booléennes (pas dans LAYER_DEFAULTS)
  ...parseUrlLaraClothing(),
  groundType: getRandomGrassType(),
  // Réglages du buste de Lara
  braElasticity: 3.0,
  braElasticityXZ: 0.5,
  breastLagDelay: 1.0,
  maxBreastAngle: 25,
  maxBreastAngleXZ: 5,
  breastTranslation: 0.15,
  breastMaxTravel: 0.5,
  breastSquash: 0.25,
  // Physique perruque
  wigStiffness: 1.0,
  wigDamping: 0.80,
  wigGravity: 1.0,
  wigInertia: 1.0,
  wigWind: 0.0,
  wigTipWeight: 1.2,
  wigMaxAngle: 15,
  wigHeadCollisionRadius: 13.0,
  // FPV
  fpvStabilizationFactor: 0.7,
};

const initialExtraStates: Record<string, any> = {
  entryDoor: false,
  livingDoor: false,
  bathroomDoor: false,
  showerDoor: false,
  eastGlassDoor: false,
  glassDoorV2LeftOpen: false,
  'drona-kitchen-diy-slide': false,
  'drona-kitchen-old-it-slide': false,
  'drona-kitchen-main-slide': false,
  'drona-kitchen-electronics-slide': false,
  'drona-ne-catchall-slide': false,
  'drona-se-pyjama-slide': false,
  'drona-se-linen-slide': false,
  'drona-se-care-slide': false,
  'drona-nw-trousers-slide': false,
  'drona-nw-upper-slide': false,
  'drona-ne-catchall2-slide': false,
  'ring-drone-patrol': true,
  'fridge-crisper-toggle': false,
  ninja: false,
  'ninja-rack': false,
  'ninja-light': false,
  utdrag: false,
  'bin-toggle': false,
  'wc-lid-toggle': false,
  'wc-seat-toggle': false,
  'vihals-toggle': false,
  'chest-bench-open': false,
  'vacuum-detach-tube': false,
  'vatterso-open': false,
  'character-meshes': false,
  aiGoToilet: false,
  aiSitDesk1: false,
  aiSitOfficeChair: false,
  aiSitDesk2: false,
  aiBedWest: false,
  aiBedEast: false,
  aiBathtub: false,
  aiShower: false,
  aiGardenSofaEast: false,
  aiGardenSofaWest: false,
  aiCooking: false,
  aiKallaxNE: false,
  aiFreshAir: false,
  aiFullTour: false,
  desk2Screen: false,
  tvClip: false,
  'earth-sync-scene-time': false,
  'scooter-version': '5pro',
  'scooter-power': false,
  'scooter-mode': 'standard',
  'scooter-lights': false,
  'scooter-turn-signal': 'off',
  'scooter-brake': false,
  'scooter-bell': false,
  'scooter-fold': false,
  'scooter-steering-toggle': true,
  'scooter-throttle': false,
  'scooter-auto-lights': false,
  'scooter-lock': false,
  'scooter-tcs': true,
  'scooter-charging': false,
  'scooter-audio-mute': false,
  bonfireLit: true,
};

const FURNITURE_KEY_SET = new Set(Object.keys(initialFurniture));
const LAYER_KEY_SET = new Set(Object.keys(initialLayers));
const EXTRA_KEY_SET = new Set(Object.keys(initialExtraStates));
const STORE_KEY_ALIASES: Record<string, string> = {
  freezer: 'freezerOpen',
  tv: 'tvOn',
  'tv-toggle': 'tvOn',
  'tv-clip': 'tvClip',
  'tv-clip-toggle': 'tvClip',
  'desk2-screen-toggle': 'desk2Screen',
  'desk2-screen': 'desk2Screen',
  'desk-video': 'desk2Screen',
  'desk-video-toggle': 'desk2Screen',
  'lamp-toggle': 'lampOn',
  'lamp-bath-toggle': 'lampBath',
  'lamp-corridor-toggle': 'lampCorridor',
  'lamp-kitchen-toggle': 'lampKitchen',
  'kolvatten-toggle': 'lampKitchen',
  'lamp-window-toggle': 'lampWindow',
  'lamp-garden-toggle': 'lampGardenStrip',
  'socket-garden-toggle': 'socketGarden',
  'lamp-sink-toggle': 'lampSink',
  'lamp-sdb-toggle': 'lampBath',
  'lamp-couloir-toggle': 'lampCorridor',
  'bed-double': 'bedDouble',
  'sofa-arm-left': 'sofaArmLeft',
  'sofa-arm-right': 'sofaArmRight',
  'bermuda-grass': 'bermudaGrass',
  'bermuda-grass-toggle': 'bermudaGrass',
  'environment-toggle': 'environment',
  'sky-grass-toggle': 'environment',
  'bonfire-toggle': 'bonfireLit',
};
const RESOLVED_STORE_KEY_CACHE = new Map<string, { type: 'furniture' | 'layer' | 'extra' | 'transient'; name: string }>();

export function resolveStoreKey(key: string): { type: 'furniture' | 'layer' | 'extra' | 'transient'; name: string } {
  const cached = RESOLVED_STORE_KEY_CACHE.get(key);
  if (cached) return cached;

  let resolved: { type: 'furniture' | 'layer' | 'extra' | 'transient'; name: string };
  if (FURNITURE_KEY_SET.has(key)) {
    resolved = { type: 'furniture', name: key };
  } else if (LAYER_KEY_SET.has(key)) {
    resolved = { type: 'layer', name: key };
  } else if (key in STORE_KEY_ALIASES) {
    const mapped = STORE_KEY_ALIASES[key];
    resolved = FURNITURE_KEY_SET.has(mapped)
      ? { type: 'furniture', name: mapped }
      : LAYER_KEY_SET.has(mapped)
        ? { type: 'layer', name: mapped }
        : { type: 'extra', name: mapped };
  } else if (EXTRA_KEY_SET.has(key)) {
    resolved = { type: 'extra', name: key };
  } else {
    resolved = { type: 'transient', name: key };
  }
  RESOLVED_STORE_KEY_CACHE.set(key, resolved);
  return resolved;
}

const initialActiveChar = parseUrlActiveCharacter();
const initialActiveCharacterId = initialActiveChar ? initialActiveChar.id : CHARACTERS[0].id;

const { characterCount: urlCharacterCount, ...layerOverrides } = parseUrlLayerOverrides();
const initialCharacterCount = urlCharacterCount || BASE_SIM_IDS.length;
Object.assign(initialLayers, layerOverrides);

const urlGround = parseUrlGroundType();
if (urlGround.groundType) {
  initialLayers.groundType = urlGround.groundType;
}
if (urlGround.active !== undefined) {
  initialLayers.bermudaGrass = urlGround.active;
}

const requestedMode = parseUrlCameraMode();
const requestedTarget = parseUrlCameraTarget() ?? (requestedMode === 'fpv' || requestedMode === 'follow' ? 'dinatih' : 'studio');
const initialVisibleSims = getVisibleSims(initialLayers.character, initialCharacterCount, Boolean(initialLayers.extraCharacters));
const initialTarget = (isSimsCameraSubject(requestedTarget) && !initialVisibleSims.includes(requestedTarget)
  || requestedTarget === 'character' && !initialVisibleSims.length) ? 'studio' : requestedTarget;
if (initialTarget === 'inventoryObjectGrid') {
  initialLayers.inventoryGrid = !initialLayers.wigGrid;
}

if (!initialLayers.character) {
  cameraState.characterHidden = true;
}

let laraOutfitNoticeCounter = 0;

export const selectCharacterCount = (state: SceneStore) => state.layers.character ? state.characterCount : 0;

function updateCharacters(state: SceneStore, enabled: boolean, count: number, extraCharacters: boolean): Partial<SceneStore> {
  const present = getVisibleSims(enabled, count, extraCharacters);
  const target = state.cameraTarget;
  cameraState.characterHidden = !enabled;
  updateUrlLayer('character', enabled, count);
  return {
    characterCount: count,
    activeSimId: present.includes(state.activeSimId) ? state.activeSimId : 'dinatih',
    cameraTarget: (isSimsCameraSubject(target) && !present.includes(target)
      || target === 'character' && !enabled) ? 'studio' : target,
  };
}

export const useSceneStore = create<SceneStore>((set, get) => ({
  nightLighting: false,
  wigGridHairColor: '',
  furniture: initialFurniture,
  layers: initialLayers,
  extraStates: initialExtraStates,
  activeCharacterId: initialActiveCharacterId,
  activeSimId: isSimsCameraSubject(initialTarget) ? initialTarget : 'dinatih',
  characterCount: initialCharacterCount,
  setCharacterCount: (count) => {
    if (!Number.isInteger(count) || count < 0 || count > BASE_SIM_IDS.length) throw new RangeError(`Nombre de personnages invalide : ${count}`);
    set(state => ({
      ...updateCharacters(state, count > 0, count || state.characterCount, Boolean(state.layers.extraCharacters)),
      layers: { ...state.layers, character: count > 0 },
    }));
    cameraState.invalidate?.();
  },
  currentHdri: DEFAULT_HDRI_ID,
  hdriResolution: isHaUrl() ? '2k' : '4k',
  mirrorResolution: 512,
  setMirrorResolution: (resolution) => {
    set({ mirrorResolution: resolution });
    cameraState.invalidate?.();
  },
  mirrorAutoResolution: true,
  setMirrorAutoResolution: (enabled) => {
    set({ mirrorAutoResolution: enabled });
    cameraState.invalidate?.();
  },
  mirrorDistanceCulling: false,
  setMirrorDistanceCulling: (enabled) => {
    set({ mirrorDistanceCulling: enabled });
    cameraState.invalidate?.();
  },
  fpvDisableMirrors: false,
  setFpvDisableMirrors: (enabled) => {
    set({ fpvDisableMirrors: enabled });
    cameraState.invalidate?.();
  },
  screenVideosEnabled: true,
  screenVideoQuality: 'hd',
  setScreenVideosEnabled: (enabled) => {
    set({ screenVideosEnabled: enabled });
    cameraState.invalidate?.();
  },
  setScreenVideoQuality: (quality) => {
    set({ screenVideoQuality: quality });
    cameraState.invalidate?.();
  },
  setHdriResolution: (resolution) => {
    set({ hdriResolution: resolution });
    cameraState.invalidate?.();
  },
  bnfAzimuth: DEFAULT_BNF_COORDS.azimuth,
  bnfElevation: DEFAULT_BNF_COORDS.elevation,
  bnfRadius: DEFAULT_BNF_COORDS.radius,
  measurementActive: false,
  cameraMode: initialTarget !== requestedTarget && (requestedMode === 'fpv' || requestedMode === 'follow') ? 'orbit' : requestedMode,
  arrowControl: parseUrlArrowControl(),
  setArrowControl: (control) => {
    set({ arrowControl: control });
    updateUrlArrowControl(control);
    cameraState.invalidate?.();
  },
  selectArrowControl: (target, control) => {
    updateUrlCameraTarget(target);
    updateUrlArrowControl(control);
    updateUrlCameraMovement('fix');
    set({ cameraTarget: target, arrowControl: control, cameraMovement: 'fix' });
    document.dispatchEvent(new CustomEvent('camera-arrow-control', { detail: { target, control } }));
    cameraState.invalidate?.();
  },
  cameraProjection: parseUrlCameraProjection(),
  cameraTarget: initialTarget,
  setCameraTarget: (target) => {
    updateUrlCameraTarget(target);
    const updates: Partial<SceneStore> = { cameraTarget: target };
    if (target === 'inventoryObjectGrid') {
      const layers = useSceneStore.getState().layers;
      updates.layers = { ...layers, inventoryGrid: !layers.wigGrid };
    }
    const currentMode = useSceneStore.getState().cameraMode;
    if (currentMode !== 'orbit') {
      updates.cameraMode = 'orbit';
    }
    set(updates);
    cameraState.invalidate?.();
  },
  cameraMovement: parseUrlCameraMovement(),
  setCameraMovement: (movement) => {
    updateUrlCameraMovement(movement);
    set({ cameraMovement: movement });
    cameraState.invalidate?.();
  },
  orbitMouseMode: parseUrlMouseMode() ?? (parseUrlCameraProjection() === 'ortho' ? 'translate' : 'rotate'),
  setOrbitMouseMode: (mode) => set({ orbitMouseMode: mode }),
  activeCameraPos: parseUrlActiveCameraPosKey() ?? (parseUrlCameraElevation() === 90 ? 'west' : 'north-west'),
  setActiveCameraPos: (pos) => {
    set({ activeCameraPos: pos });
    updateUrlCameraPos(pos);
  },
  cameraElevation: parseUrlCameraElevation(),
  setCameraElevation: (elev) => {
    set({ cameraElevation: elev });
    updateUrlCameraElevation(elev);
  },
  isCvModalOpen: false,
  isPhotoModeOpen: false,
  isFisheyeModalOpen: false,
  laraOutfitNotice: null,
  clearLaraOutfitNotice: () => set({ laraOutfitNotice: null }),
  desk2ScreenActive: false,
  setDesk2SmartActionActive: (active: boolean) => {
    set(state => {
      if (state.desk2ScreenActive === active) return state;
      cameraState.invalidate?.();
      return { desk2ScreenActive: active };
    });
  },
  setCvModalOpen: (open: boolean) => {
    set({ isCvModalOpen: open });
  },
  setPhotoModeOpen: (open: boolean) => {
    set({ isPhotoModeOpen: open });
    cameraState.invalidate?.();
  },
  setFisheyeModalOpen: (open: boolean) => {
    set({ isFisheyeModalOpen: open });
    cameraState.invalidate?.();
  },
  setMeasurementActive: (active: boolean) => {
    set({ measurementActive: active });
    cameraState.invalidate?.();
  },
  setCameraProjection: (proj) => {
    set({ cameraProjection: proj, orbitMouseMode: proj === 'ortho' ? (parseUrlMouseMode() ?? 'translate') : 'rotate' });
    updateUrlCameraProjection(proj);
    cameraState.invalidate?.();
  },
  toggleCameraProjection: () => {
    const projection = useSceneStore.getState().cameraProjection === 'ortho' ? 'persp' : 'ortho';
    set({ cameraProjection: projection, orbitMouseMode: projection === 'ortho' ? (parseUrlMouseMode() ?? 'translate') : 'rotate' });
    updateUrlCameraProjection(projection);
    cameraState.invalidate?.();
  },
  setHdri: (id: string) => {
    set({ currentHdri: id });
    document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: 'hdri-change', value: id } }));
    cameraState.invalidate?.();
  },

  toggleFurniture: (key) => {
    if (isAirPerformerAction(key)) return useSceneStore.getState().triggerAction(key, undefined, 'user');
    if (isCecotecHeaterAction(key)) return useSceneStore.getState().triggerAction(key, undefined, 'user');
    if (isHomeAssistantAction(key) && isHomeAssistantLinked(useHomeAssistant.getState())) {
      const value = key === 'glassDoorV2ShutterPos' ? getNextActionValue(key, useSceneStore.getState().furniture[key]) : undefined;
      void requestHomeAssistantAction(key, value);
      return;
    }
    if (key === 'fridge' || key === 'tvOn') {
      useSceneStore.getState().triggerAction(key);
      return;
    }
    set((state) => {
      let nextFurniture: FurnitureState;
      if (key === 'glassDoorV2ShutterPos') {
        const cur = state.furniture.glassDoorV2ShutterPos;
        const next = getNextActionValue('glassDoorV2ShutterPos', cur);
        nextFurniture = { ...state.furniture, glassDoorV2ShutterPos: next };
        document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key, value: next } }));
      } else {
        const val = !state.furniture[key];
        nextFurniture = { ...state.furniture, [key]: val };
        document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key, value: val } }));
      }

      if (key === 'lampOn') {
        document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: 'lamp-toggle' } }));
      } else if (key === 'lampBath') {
        document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: 'lamp-bath-toggle' } }));
      } else if (key === 'lampCorridor') {
        document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: 'lamp-corridor-toggle' } }));
      } else if (key === 'lampKitchen') {
        document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: 'lamp-kitchen-toggle' } }));
      } else if (key === 'bedDouble') {
        document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: 'bed-double', value: nextFurniture.bedDouble } }));
      }

      cameraState.invalidate?.();
      return { furniture: nextFurniture };
    });
  },

  setLaraClothing: (key, value) => {
    set((state) => {
      const nextLayers: LayerState = { ...state.layers, [key]: value };
      if (key === 'laraTop' && isOnePieceTop(value as LaraClothing) && value !== 'body-native-red' && (state.layers.laraBottom === 'native' || state.layers.laraBottom === 'bikini')) {
        nextLayers.laraBottom = 'none';
        updateUrlLaraClothing('laraBottom', 'none');
      }
      return { layers: nextLayers };
    });
    updateUrlLaraClothing(key, value);
    cameraState.invalidate?.();
  },

  randomizeLaraOutfit: () => {
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];
    const coin = () => Math.random() < 0.5;
    set((state) => {
      const topCandidates = LARA_TOP_IDS.filter((id) => id !== 'none' && id !== state.layers.laraTop);
      const nextTop = pick(topCandidates.length > 0 ? topCandidates : LARA_TOP_IDS.filter((id) => id !== 'none'));
      const bottomCandidates = LARA_BOTTOM_IDS.filter((id) => id !== 'none');
      const nextBottom = isOnePieceTop(nextTop) ? 'none' : pick(bottomCandidates);
      const nextZip = isHoodieTop(nextTop) ? pick(LARA_HOODIE_ZIP_IDS) : (state.layers.laraHoodieZip ?? 'closed');

      const footwear = pick(['barefoot', 'socks', 'sneakers'] as const);
      const nextBoolLayers = {
        laraSocks: footwear === 'socks' || (footwear === 'sneakers' && coin()),
        laraSneakers: footwear === 'sneakers',
        accessories: coin(),
        laraNeckBandana: coin(),
        laraWristBandana: coin(),
      };

      const nextLayers: LayerState = {
        ...state.layers,
        laraTop: nextTop,
        laraBottom: nextBottom,
        laraHoodieZip: nextZip,
        ...nextBoolLayers,
      };

      updateUrlLaraClothing('laraTop', nextTop);
      updateUrlLaraClothing('laraBottom', nextBottom);
      updateUrlLaraClothing('laraHoodieZip', nextZip);
      for (const [layerKey, val] of Object.entries(nextBoolLayers) as Array<[keyof LayerState, boolean]>) {
        updateUrlLayer(layerKey, val);
      }

      return {
        layers: nextLayers,
        laraOutfitNotice: {
          id: ++laraOutfitNoticeCounter,
          ...formatLaraOutfitSummary(nextLayers),
        },
      };
    });
    cameraState.invalidate?.();
  },

  toggleLayer: (key) => {
    if (key === 'character') {
      const state = get();
      state.setCharacterCount(state.layers.character ? 0 : state.characterCount);
      return;
    }
    set((state) => {
      const isActivating = !state.layers[key];
      const nextLayers = { ...state.layers, [key]: isActivating };
      updateUrlLayer(key, isActivating);
      const gridLayers = ['inventoryGrid', 'wigGrid'] as const;
      if (gridLayers.some(grid => grid === key) && isActivating) {
        for (const other of gridLayers) if (other !== key) {
          nextLayers[other] = false;
          updateUrlLayer(other, false);
        }
      }
      if (key === 'cutWalls' && isActivating) {
        nextLayers.wallStructure = true;
        nextLayers.doors = true;
        nextLayers.pillarsOnly = false;
        updateUrlLayer('wallStructure', true);
        updateUrlLayer('doors', true);
        updateUrlLayer('pillarsOnly', false);
      }
      if (key === 'extraCharacters') {
        const characters = updateCharacters(state, state.layers.character, state.characterCount, isActivating);
        cameraState.invalidate?.();
        return { ...characters, layers: nextLayers };
      }
      cameraState.invalidate?.();
      return { layers: nextLayers };
    });
  },

  setLayers: (partial) => {
    set((state) => {
      const nextLayers = { ...state.layers, ...partial };
      for (const [key, value] of Object.entries(partial)) {
        if (key !== 'character' && typeof value === 'boolean') {
          updateUrlLayer(key as keyof LayerState, value);
        }
      }
      const characters = partial.character === undefined && partial.extraCharacters === undefined
        ? undefined
        : updateCharacters(state, nextLayers.character, state.characterCount, Boolean(nextLayers.extraCharacters));
      cameraState.invalidate?.();
      return { ...characters, layers: nextLayers };
    });
  },

  setGroundType: (type) => {
    updateUrlGroundType(type);
    set((state) => {
      cameraState.invalidate?.();
      return {
        layers: {
          ...state.layers,
          groundType: type,
          bermudaGrass: true,
        },
      };
    });
  },

  triggerAction: (key, targetState, source) => {
    if (key.startsWith('select-character-')) {
      const id = key.slice('select-character-'.length);
      if (!id) throw new Error('Identifiant de personnage manquant');
      document.dispatchEvent(new CustomEvent('camera-subject', { detail: id }));
      return;
    }
    if (key === 'ceiling-camera-fisheye') {
      set({ isFisheyeModalOpen: targetState ?? true });
      cameraState.invalidate?.();
      return;
    }
    const lightKey = resolveStoreKey(key).name;
    if (isHomeAssistantAction(lightKey) && isHomeAssistantLinked(useHomeAssistant.getState())) {
      if (source === 'user') {
        const value = lightKey === 'glassDoorV2ShutterPos' ? getNextActionValue(lightKey, useSceneStore.getState().furniture[lightKey]) : targetState;
        void requestHomeAssistantAction(lightKey, value);
      }
      return;
    }
    if (key === 'fridge' || key === 'fridge-crisper-toggle') {
      set(state => {
        const next = toggleObjectAction(key, { fridge: state.furniture.fridge, 'fridge-crisper-toggle': state.extraStates['fridge-crisper-toggle'] }, targetState);
        return {
          furniture: { ...state.furniture, fridge: next.fridge },
          extraStates: { ...state.extraStates, 'fridge-crisper-toggle': next['fridge-crisper-toggle'] },
        };
      });
      cameraState.invalidate?.();
      document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key, value: targetState } }));
      return;
    }
    if (key === 'bermuda-grass-toggle' || key === 'ground-type-cycle') {
      const order: GroundType[] = ['bermuda', 'medium_01', 'medium_02', 'celandine'];
      set((state) => {
        const cur = state.layers.groundType ?? 'bermuda';
        const nextIdx = (order.indexOf(cur) + 1) % order.length;
        const next = order[nextIdx];
        updateUrlGroundType(next);
        cameraState.invalidate?.();
        return {
          layers: {
            ...state.layers,
            groundType: next,
            bermudaGrass: true,
          },
        };
      });
      document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key } }));
      return;
    }

    if (isAirPerformerAction(key)) {
      set(state => ({ extraStates: toggleObjectAction(key, state.extraStates, targetState ?? getNextActionValue(key, getSceneActionValue(key, state))) }));
      cameraState.invalidate?.();
      return;
    }
    if (isCecotecHeaterAction(key) || key === 'cecotec-remote-ui') {
      set(state => ({ extraStates: toggleObjectAction(key, state.extraStates, targetState ?? getNextActionValue(key, getSceneActionValue(key, state))) }));
      cameraState.invalidate?.();
      return;
    }
    const resolved = resolveStoreKey(key);
    if (resolved.type === 'furniture') {
      const fKey = resolved.name as keyof FurnitureState;
      set((state) => {
        let nextFurniture: FurnitureState;
        let nextExtraStates: Record<string, boolean> | undefined;
        if (fKey === 'glassDoorV2ShutterPos') {
          const cur = state.furniture.glassDoorV2ShutterPos;
          const next = getNextActionValue('glassDoorV2ShutterPos', cur);
          nextFurniture = { ...state.furniture, glassDoorV2ShutterPos: next };
        } else {
          const nextVal = targetState !== undefined ? targetState : !state.furniture[fKey];
          nextFurniture = { ...state.furniture, [fKey]: nextVal as any };
          if (fKey === 'tvOn' && !nextVal && state.extraStates.tvClip) {
            nextExtraStates = { ...state.extraStates, tvClip: false };
          }
        }
        cameraState.invalidate?.();
        return nextExtraStates ? { furniture: nextFurniture, extraStates: nextExtraStates } : { furniture: nextFurniture };
      });
    } else if (resolved.type === 'layer') {
      const lKey = resolved.name as keyof LayerState;
      set((state) => {
        const nextVal = targetState !== undefined ? targetState : !state.layers[lKey];
        updateUrlLayer(lKey, nextVal);
        const nextLayers = { ...state.layers, [lKey]: nextVal };
        cameraState.invalidate?.();
        return {
          layers: nextLayers,
        };
      });
    } else if (resolved.type === 'extra') {
      set((state) => {
        const nextVal = targetState !== undefined
          ? targetState
          : getActionDef(resolved.name)
            ? getNextActionValue(resolved.name, getSceneActionValue(resolved.name, state))
            : !state.extraStates[resolved.name];
        const nextExtra = toggleObjectAction(resolved.name, state.extraStates, nextVal);
        cameraState.invalidate?.();
        if (resolved.name === 'tvClip' && nextVal && !state.furniture.tvOn) {
          return { extraStates: nextExtra, furniture: { ...state.furniture, tvOn: true } };
        }
        return { extraStates: nextExtra };
      });
    }

    // Always dispatch custom events for compatibility
    document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key, value: targetState } }));
    if (resolved.type === 'furniture' && resolved.name !== key) {
      document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: resolved.name, value: targetState } }));
    }
  },

  setActiveCharacterId: (id) => {
    updateUrlActiveCharacter(id);
    set({ activeCharacterId: id });
    cameraState.invalidate?.();
  },
}));

setNeighborArchitectureVisible(useSceneStore.getState().layers.neighbors);
useSceneStore.subscribe((state, previous) => {
  if (state.layers.neighbors !== previous.layers.neighbors) setNeighborArchitectureVisible(state.layers.neighbors);
});

export function toggleNavigationDebug(): void {
  const { layers, setLayers } = useSceneStore.getState();
  const enabled = !(layers.debugNpcCollisions && layers.debugFurnitureCollisions);
  setLayers({ debugNpcCollisions: enabled, debugFurnitureCollisions: enabled });
}

export function cycleAnimationHeatmap(): void {
  const { layers, setLayers } = useSceneStore.getState();
  if (layers.debugAnimationHeatmap && !layers.debugAnimationHeatmap3D) {
    setLayers({ debugAnimationHeatmap: false, debugAnimationHeatmap3D: true });
  } else if (layers.debugAnimationHeatmap3D) {
    setLayers({ debugAnimationHeatmap: false, debugAnimationHeatmap3D: false });
  } else {
    setLayers({ debugAnimationHeatmap: true, debugAnimationHeatmap3D: false });
  }
}

if (typeof window !== 'undefined') {
  (window as any).useSceneStore = useSceneStore;
}

/** Read the scene's value using the same action ID as components and previews. */
export function getSceneActionValue(id: string, state = useSceneStore.getState()): any {
  if (isAirPerformerAction(id)) {
    const ha = useHomeAssistant.getState();
    return isHomeAssistantLinked(ha) ? applianceValue(id, ha.entities[APPLIANCES[id].entity]) : state.extraStates[id] ?? AIR_PERFORMER_CONTROLS[id].initialValue;
  }
  if (isCecotecHeaterAction(id)) {
    const ha = useHomeAssistant.getState();
    if (isHomeAssistantLinked(ha) && isCecotecHaAction(id)) {
      return applianceValue(id, ha.entities[APPLIANCES[id].entity]) ?? state.extraStates[id] ?? CECOTEC_HEATER_CONTROLS[id].initialValue;
    }
    return state.extraStates[id] ?? CECOTEC_HEATER_CONTROLS[id].initialValue;
  }
  if (id === 'cecotec-remote-ui') return !!state.extraStates['cecotec-remote-ui'];
  if (id === 'desk2-screen-toggle') return state.desk2ScreenActive || state.extraStates.desk2Screen;
  const key = resolveStoreKey(id);
  if (key.type === 'furniture') return state.furniture[key.name as keyof FurnitureState];
  if (key.type === 'extra') return state.extraStates[key.name];
  if (key.type === 'layer') return state.layers[key.name as keyof LayerState];
}
