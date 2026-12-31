/**
 * Mirrors.tsx — Miroirs Nissedal et plans de réflexion Three.js Reflector.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getAutoMirrorResolution } from './mirrorResolution';
import { useSceneStore } from '../store/useSceneStore';
import { getLoadedSkyTexture } from '../SkySphere';
import { NissedalFrame, NissedalGlbFrame, GLB_40x150, GLB_65x65 } from '../items/NissedalMirror';
import { MergedStaticGroup } from './MergedStaticGroup';
import { PARTITION_THICKNESS } from '../wallData';
import {
  ROOM_D, WALL_H, KITCHEN_EAST_WALL, DOOR_START, KITCHEN_SOUTH_WALL,
  ROOM_WEST_WALL, ROOM_EAST_WALL,
} from '../wallData';
import {
  LAYER_STRUCTURE, LAYER_WALL_STRUCTURE, LAYER_FLOOR_COVERINGS, LAYER_DOORS, LAYER_GRASS,
  LAYER_WALKER_DETAIL, LAYER_WALKER, LAYER_AI_ZONES, LAYER_LIDAR, LAYER_NEIGHBORS, LAYER_ANIMALS, LAYER_ROBOTS,
  LAYER_ENVIRONMENT, LAYER_AIRCRAFT, LAYER_EQUIPMENT, LAYER_FURNITURE,
  LAYER_FURNISHINGS, LAYER_DECOR,
} from '@config';

const kallaxW1 = 40.5;

// Reflets complets, y compris les personnages et les accessoires masqués en FPV.
const MIRROR_MASK =
  (1 << LAYER_STRUCTURE) |
  (1 << LAYER_WALL_STRUCTURE) |
  (1 << LAYER_FLOOR_COVERINGS) |
  (1 << LAYER_DOORS) |
  (1 << LAYER_GRASS) |
  (1 << LAYER_ENVIRONMENT) |
  (1 << LAYER_AIRCRAFT) |
  (1 << LAYER_EQUIPMENT) |
  (1 << LAYER_FURNITURE) |
  (1 << LAYER_WALKER_DETAIL) |
  (1 << LAYER_WALKER) |
  (1 << LAYER_ANIMALS) |
  (1 << LAYER_ROBOTS) |
  (1 << LAYER_FURNISHINGS) |
  (1 << LAYER_DECOR);

const MIRROR_EXCLUDED_MASK = (1 << LAYER_AI_ZONES) | (1 << LAYER_LIDAR) | (1 << LAYER_NEIGHBORS);

const MIRROR_RESOLUTION = 512;
export const MIRROR_RENDER_MASK = MIRROR_MASK & ~MIRROR_EXCLUDED_MASK;

let _reflectionDepth = 0;
let _mirrorSlotCounter = 0;

function MirrorSurface({ geometry, position, rotationY, useAllLayers = false }: {
  geometry: THREE.BufferGeometry;
  position: [number, number, number];
  rotationY: number;
  useAllLayers?: boolean;
}) {
  const [x, y, z] = position;
  const reflector = useMemo(() => {
    geometry.computeBoundingBox();
    const mir = new Reflector(geometry, { textureWidth: MIRROR_RESOLUTION, textureHeight: MIRROR_RESOLUTION, color: 0xbbbbbb, multisample: 0 });
    mir.position.set(x, y, z);
    mir.rotation.y = rotationY;
    const mirrorSlot = _mirrorSlotCounter++;
    const normalX = Math.sin(rotationY);
    const normalZ = Math.cos(rotationY);
    const cameraPosition = new THREE.Vector3();
    const savedProj = new THREE.Matrix4();
    const lastCamMatrix = new THREE.Matrix4();
    const lastProjMatrix = new THREE.Matrix4();
    let hasRendered = false;
    // Alternate stationary updates across mirrors so multiple mirrors do not all re-render on the same frame.
    let skippedLast = (mirrorSlot & 1) === 1;
    const origOnBeforeRender = mir.onBeforeRender.bind(mir);
    mir.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      if (_reflectionDepth >= 1 || scene.userData._suppressReflections) return;

      const renderCam = (camera as any).isArrayCamera && (camera as any).cameras?.[0]
        ? (camera as any).cameras[0]
        : camera;

      renderCam.getWorldPosition(cameraPosition);
      if (!useAllLayers && (cameraPosition.x - x) * normalX + (cameraPosition.z - z) * normalZ <= 0) return;

      if (!useAllLayers) {
        const cameraMoved = !hasRendered
          || !renderCam.matrixWorld.equals(lastCamMatrix)
          || !renderCam.projectionMatrix.equals(lastProjMatrix);
        if (!cameraMoved && !skippedLast) {
          skippedLast = true;
          return;
        }
      }

      const settings = useSceneStore.getState();
      const resolution = settings.mirrorAutoResolution
        ? getAutoMirrorResolution(mir, cameraPosition)
        : settings.mirrorResolution;
      const rt = mir.getRenderTarget();
      if (rt.width !== resolution || rt.height !== resolution) {
        rt.setSize(resolution, resolution);
      }

      savedProj.copy(renderCam.projectionMatrix);
      const savedRenderTarget = renderer.getRenderTarget();
      const savedCubeFace = renderer.getActiveCubeFace();
      const savedMipmapLevel = renderer.getActiveMipmapLevel();

      _reflectionDepth++;

      const reflectionCamera = (mir as any).getReflectionCamera(renderCam);
      const oldMask = renderCam.layers.mask;
      if (!useAllLayers) {
        if (reflectionCamera) {
          reflectionCamera.layers.mask = MIRROR_RENDER_MASK;
        }
        renderCam.layers.mask = MIRROR_RENDER_MASK;
      } else if (reflectionCamera) {
        reflectionCamera.layers.mask = oldMask;
      }

      const oldBackground = scene.background;
      const worldAutoUpdate = scene.matrixWorldAutoUpdate;
      scene.background = getLoadedSkyTexture() ?? oldBackground;
      // The main render has already updated all world matrices for this frame.
      scene.matrixWorldAutoUpdate = false;
      try {
        origOnBeforeRender(renderer, scene, renderCam, geometry, material, group);
        hasRendered = true;
        skippedLast = false;
        lastCamMatrix.copy(renderCam.matrixWorld);
        lastProjMatrix.copy(savedProj);
      } finally {
        // Reflector.onBeforeRender restaure setRenderTarget sans activeCubeFace/mipmapLevel, ce qui casse CubeCamera (fisheye).
        renderer.setRenderTarget(savedRenderTarget, savedCubeFace, savedMipmapLevel);
        scene.background = oldBackground;
        scene.matrixWorldAutoUpdate = worldAutoUpdate;
        renderCam.projectionMatrix.copy(savedProj);
        renderCam.layers.mask = oldMask;
        _reflectionDepth--;
      }
    };

    return mir;
  }, [geometry, x, y, z, rotationY, useAllLayers]);
  useEffect(() => () => { reflector.dispose(); reflector.geometry.dispose(); }, [reflector]);
  return <primitive object={reflector} />;
}

function ReflectorMirror({ w, h, ...props }: {
  w: number; h: number;
  position: [number, number, number];
  rotationY: number;
}) {
  const geometry = useMemo(() => new THREE.PlaneGeometry(w, h), [w, h]);
  return <MirrorSurface geometry={geometry} {...props} />;
}

function mirrorPlanesGeometry(planes: { w: number; h: number; x: number; y: number }[]) {
  const geometries = planes.map(p => new THREE.PlaneGeometry(p.w, p.h).translate(p.x, p.y, 0));
  const merged = mergeGeometries(geometries, false);
  geometries.forEach(geometry => geometry.dispose());
  if (!merged) throw new Error('Cannot merge mirror planes');
  merged.computeBoundingBox();
  return merged;
}

function MergedReflector({ planes, ...props }: {
  planes: { w: number; h: number; x: number; y: number }[];
  position: [number, number, number];
  rotationY: number;
  useAllLayers?: boolean;
}) {
  const geometry = useMemo(() => mirrorPlanesGeometry(planes), [planes]);
  return <MirrorSurface geometry={geometry} {...props} />;
}

const _mirrorFrustum = new THREE.Frustum();
const _mirrorProjScreen = new THREE.Matrix4();
const _mirrorCamInv = new THREE.Matrix4();
const _mirrorBoxCache = new WeakMap<THREE.Object3D, THREE.Box3>();
const _lastCamMatrix = new THREE.Matrix4();
const _lastProjMatrix = new THREE.Matrix4();
let _lastFrustumCamera: THREE.Camera | null = null;
// Vertical activation angle from the mirror glass center when the camera is above ceiling height.
const MAX_MIRROR_ELEVATION_SLOPE = Math.tan(THREE.MathUtils.degToRad(65));

function getMirrorBox(obj: THREE.Object3D | null): THREE.Box3 | null {
  if (!obj) return null;
  let box = _mirrorBoxCache.get(obj);
  if (!box) {
    box = new THREE.Box3().setFromObject(obj);
    if (!box.isEmpty()) _mirrorBoxCache.set(obj, box);
  }
  return box.isEmpty() ? null : box;
}

function isWithinMirrorVerticalAngle(
  cameraPos: THREE.Vector3,
  obj: THREE.Object3D | null,
  planeX: number,
  planeZ: number,
  normalX: number,
  normalZ: number,
): boolean {
  if (cameraPos.y <= WALL_H + 20) return true;
  const box = getMirrorBox(obj);
  if (!box) return false;
  const distFront = (cameraPos.x - planeX) * normalX + (cameraPos.z - planeZ) * normalZ;
  if (distFront <= 0) return false;
  const centerY = (box.min.y + box.max.y) / 2;
  return (cameraPos.y - centerY) <= distFront * MAX_MIRROR_ELEVATION_SLOPE;
}

function isMirrorInCameraView(camera: THREE.Camera, obj: THREE.Object3D | null): boolean {
  if (!obj) return false;
  camera.updateMatrixWorld();
  if (
    _lastFrustumCamera !== camera ||
    !_lastCamMatrix.equals(camera.matrixWorld) ||
    !_lastProjMatrix.equals(camera.projectionMatrix)
  ) {
    _lastFrustumCamera = camera;
    _lastCamMatrix.copy(camera.matrixWorld);
    _lastProjMatrix.copy(camera.projectionMatrix);
    _mirrorCamInv.copy(camera.matrixWorld).invert();
    _mirrorProjScreen.multiplyMatrices(camera.projectionMatrix, _mirrorCamInv);
    _mirrorFrustum.setFromProjectionMatrix(_mirrorProjScreen);
  }
  const box = getMirrorBox(obj);
  return box !== null && _mirrorFrustum.intersectsBox(box);
}

function updateMirrorVisibility(
  reflector: THREE.Group | null,
  ambient: THREE.Object3D | null,
  isVisible: boolean,
) {
  if (reflector && reflector.visible !== isVisible) {
    reflector.visible = isVisible;
  }
  if (ambient && ambient.visible !== !isVisible) {
    ambient.visible = !isVisible;
  }
}

const silverMirrorMat = new THREE.MeshStandardMaterial({
  color: 0xd0d8e0,
  roughness: 0.05,
  metalness: 0.95,
  envMapIntensity: 1.5,
});

function MergedAmbientMirror({ planes, position, rotationY }: {
  planes: { w: number; h: number; x: number; y: number }[];
  position: [number, number, number];
  rotationY: number;
}) {
  const geo = useMemo(() => mirrorPlanesGeometry(planes), [planes]);
  useEffect(() => () => geo.dispose(), [geo]);

  return (
    <mesh geometry={geo} material={silverMirrorMat} position={position} rotation-y={rotationY} />
  );
}

function AmbientReflectorMirror({ w, h, position, rotationY }: {
  w: number; h: number;
  position: [number, number, number];
  rotationY: number;
}) {
  return (
    <mesh position={position} rotation-y={rotationY} material={silverMirrorMat}>
      <planeGeometry args={[w, h]} />
    </mesh>
  );
}

export function MirrorsD({ showReflection, reflectorOnly = false }: { showReflection: boolean; reflectorOnly?: boolean }) {
  const W_M = 65, H_M = 65;
  const FT = 1.8;
  const cx  = (KITCHEN_EAST_WALL + DOOR_START) / 2;
  const fz  = ROOM_D - 3.5;
  const mirZ = ROOM_D - 5.5;

  const planes = useMemo(() => [0, 1, 2].map(i => {
    const cy = (WALL_H - 3.5) - H_M / 2 - i * (H_M + 0.5);
    return { w: W_M - FT * 2, h: H_M - FT * 2, x: -cx, y: cy };
  }), [cx]);

  const reflectorRef = useRef<THREE.Group | null>(null);
  const ambientRef = useRef<THREE.Group | null>(null);

  useFrame(({ camera }) => {
    if (!showReflection) return;
    const { isFisheyeModalOpen, mirrorDistanceCulling, fpvDisableMirrors, cameraMode } = useSceneStore.getState();
    const blockedByFpv = fpvDisableMirrors && cameraMode === 'fpv' && !isFisheyeModalOpen;
    const mirrorObj = ambientRef.current ?? reflectorRef.current;
    const inView = isMirrorInCameraView(camera, mirrorObj);
    const isBath = camera.position.x >= -30 && camera.position.x <= 200 && camera.position.z >= 450;
    const isVisible = isFisheyeModalOpen
      || (!blockedByFpv && inView && (!mirrorDistanceCulling || (
        !isBath
        && camera.position.x >= ROOM_WEST_WALL
        && camera.position.x <= ROOM_EAST_WALL
        && camera.position.z < (mirZ + 10)
        && camera.position.z >= -200
        && isWithinMirrorVerticalAngle(camera.position, mirrorObj, 0, mirZ, 0, -1)
      )));

    updateMirrorVisibility(reflectorRef.current, ambientRef.current, isVisible);
  });

  return (
    <>
      {showReflection && (
        <>
          <group ref={reflectorRef} visible={false} userData={{ mirrorFrustumGroup: true }}>
            <MergedReflector planes={planes} position={[0, 0, mirZ]} rotationY={Math.PI} />
          </group>
          <group ref={ambientRef} visible={true}>
            <MergedAmbientMirror planes={planes} position={[0, 0, mirZ]} rotationY={Math.PI} />
          </group>
        </>
      )}
      {!reflectorOnly && ([0, 1, 2] as const).map((i) => {
        const cy = (WALL_H - 3.5) - H_M / 2 - i * (H_M + 0.5);
        return (
          <group key={i} userData={{ sceneItemRoot: true }}>
            <group position={[cx, cy - H_M / 2, fz]}>
              <NissedalGlbFrame glb={GLB_65x65} />
            </group>
          </group>
        );
      })}
    </>
  );
}

export function MirrorsA({ showReflection, reflectorOnly = false }: { showReflection: boolean; reflectorOnly?: boolean }) {
  const MA_W = 40, MA_H = 150;
  const M4_W = 70, M4_H = 160;
  const FT = 1.8, FD = 5.0;
  const MA_START_Z  = kallaxW1 + 10;
  const MA_BOTTOM_Y = 6;
  const fx  = 3.5;
  const mirX = 5.5;

  const planes = useMemo(() => {
    const p: { w: number; h: number; x: number; y: number }[] = [];
    for (let i = 0; i < 3; i++) {
      const mz = MA_START_Z + MA_W / 2 + i * MA_W;
      const cy = MA_BOTTOM_Y + MA_H / 2;
      p.push({ w: MA_W - FT * 2, h: MA_H - FT * 2, x: -mz, y: cy });
    }
    const mz4 = MA_START_Z + 3 * MA_W + M4_W / 2;
    const cy4 = MA_BOTTOM_Y + M4_H / 2;
    p.push({ w: M4_W - FT * 2, h: M4_H - FT * 2, x: -mz4, y: cy4 });
    return p;
  }, []);

  const reflectorRef = useRef<THREE.Group | null>(null);
  const ambientRef = useRef<THREE.Group | null>(null);

  useFrame(({ camera }) => {
    if (!showReflection) return;
    const { isFisheyeModalOpen, mirrorDistanceCulling, fpvDisableMirrors, cameraMode } = useSceneStore.getState();
    const blockedByFpv = fpvDisableMirrors && cameraMode === 'fpv' && !isFisheyeModalOpen;
    const mirrorObj = ambientRef.current ?? reflectorRef.current;
    const inView = isMirrorInCameraView(camera, mirrorObj);
    const isBath = camera.position.x >= -30 && camera.position.x <= 200 && camera.position.z >= 450;
    const isVisible = isFisheyeModalOpen
      || (!blockedByFpv && inView && (!mirrorDistanceCulling || (
        !isBath
        && camera.position.x > 0
        && camera.position.x <= 500
        && camera.position.z >= -100
        && camera.position.z <= 420
        && isWithinMirrorVerticalAngle(camera.position, mirrorObj, mirX, 0, 1, 0)
      )));

    updateMirrorVisibility(reflectorRef.current, ambientRef.current, isVisible);
  });

  return (
    <>
      {showReflection && (
        <>
          <group ref={reflectorRef} visible={false} userData={{ mirrorFrustumGroup: true }}>
            <MergedReflector planes={planes} position={[mirX, 0, 0]} rotationY={Math.PI / 2} />
          </group>
          <group ref={ambientRef} visible={true}>
            <MergedAmbientMirror planes={planes} position={[mirX, 0, 0]} rotationY={Math.PI / 2} />
          </group>
        </>
      )}

      {!reflectorOnly && ([0, 1, 2] as const).map((i) => {
        const mz = MA_START_Z + MA_W / 2 + i * MA_W;
        return (
          <group key={i} userData={{ sceneItemRoot: true }}>
            <group position={[fx, MA_BOTTOM_Y, mz]} rotation-y={-Math.PI / 2}>
              <NissedalGlbFrame glb={GLB_40x150} />
            </group>
          </group>
        );
      })}

      {!reflectorOnly && (() => {
        const mz = MA_START_Z + 3 * MA_W + M4_W / 2;
        return (
          <group userData={{ sceneItemRoot: true }}>
            <group position={[fx, MA_BOTTOM_Y, mz]} rotation-y={Math.PI / 2}>
              <NissedalFrame w={M4_W} h={M4_H} ft={FT} fd={FD} />
              <mesh position={[0, M4_H / 2, 0]} material={silverMirrorMat}>
                <planeGeometry args={[M4_W - FT * 2, M4_H - FT * 2]} />
              </mesh>
            </group>
          </group>
        );
      })()}
    </>
  );
}

export function MirrorBath({ showReflection }: { showReflection: boolean }) {
  const VANITY_W    = 60, VANITY_D = 47, VANITY_Y0 = 30, VANITY_H = 50;
  const VANITY_CX   = DOOR_START - 84;
  const VANITY_CZ   = KITCHEN_SOUTH_WALL + PARTITION_THICKNESS + 1 + VANITY_D / 2;
  const counterTopY = VANITY_Y0 + VANITY_H + 4;
  const mirrorW     = VANITY_W + 3;
  const mirrorH     = 90;
  const mirrorY     = counterTopY + mirrorH / 2;
  const mirrorZ     = -VANITY_D / 2 + 0.5;
  const pos: [number, number, number] = [VANITY_CX, mirrorY, VANITY_CZ + mirrorZ + 0.3];

  const reflectorRef = useRef<THREE.Group | null>(null);
  const ambientRef = useRef<THREE.Mesh | null>(null);

  useFrame(({ camera }) => {
    if (!showReflection) return;
    const { isFisheyeModalOpen, mirrorDistanceCulling, fpvDisableMirrors, cameraMode } = useSceneStore.getState();
    const blockedByFpv = fpvDisableMirrors && cameraMode === 'fpv' && !isFisheyeModalOpen;
    const mirrorObj = ambientRef.current ?? reflectorRef.current;
    const inView = isMirrorInCameraView(camera, mirrorObj);
    // La passe de rendu Reflector n'est active que si la caméra est dans la salle de bain ou devant la porte
    const isNearBath =
      !blockedByFpv &&
      inView &&
      (!mirrorDistanceCulling || (
        camera.position.x >= -30 &&
        camera.position.x <= 255 &&
        camera.position.z >= 450 &&
        camera.position.z <= 750 &&
        camera.position.y >= 0 &&
        isWithinMirrorVerticalAngle(camera.position, mirrorObj, pos[0], pos[2], 0, 1)
      ));

    updateMirrorVisibility(reflectorRef.current, ambientRef.current, isNearBath);
  });

  if (!showReflection) return null;

  return (
    <>
      <group ref={reflectorRef} visible={false} userData={{ mirrorFrustumGroup: true }}>
        <ReflectorMirror
          w={mirrorW} h={mirrorH}
          position={pos}
          rotationY={0}
        />
      </group>
      <mesh ref={ambientRef} position={pos} material={silverMirrorMat} visible={true}>
        <planeGeometry args={[mirrorW, mirrorH]} />
      </mesh>
    </>
  );
}


/** Cadres GLB/procéduraux des miroirs — toujours visibles (LAYER_FURNITURE). */
export function MirrorFrames() {
  return (
    <MergedStaticGroup name="merged-mirror-frames">
      <MirrorsD showReflection={false} />
      <MirrorsA showReflection={false} />
    </MergedStaticGroup>
  );
}

function useLivingRoomMirrorPlanes() {
  const W_M = 65, H_M = 65;
  const FT = 1.8;
  const cx = (KITCHEN_EAST_WALL + DOOR_START) / 2;
  const mirZ = ROOM_D - 5.5;

  const planesD = useMemo(() => [0, 1, 2].map(i => {
    const cy = (WALL_H - 3.5) - H_M / 2 - i * (H_M + 0.5);
    return { w: W_M - FT * 2, h: H_M - FT * 2, x: -cx, y: cy };
  }), [cx]);

  const MA_W = 40, MA_H = 150;
  const M4_W = 70, M4_H = 160;
  const MA_START_Z = kallaxW1 + 10;
  const MA_BOTTOM_Y = 6;
  const mirX = 5.5;

  const planesA = useMemo(() => {
    const p: { w: number; h: number; x: number; y: number }[] = [];
    for (let i = 0; i < 3; i++) {
      const mz = MA_START_Z + MA_W / 2 + i * MA_W;
      const cy = MA_BOTTOM_Y + MA_H / 2;
      p.push({ w: MA_W - FT * 2, h: MA_H - FT * 2, x: -mz, y: cy });
    }
    const mz4 = MA_START_Z + 3 * MA_W + M4_W / 2;
    const cy4 = MA_BOTTOM_Y + M4_H / 2;
    p.push({ w: M4_W - FT * 2, h: M4_H - FT * 2, x: -mz4, y: cy4 });
    return p;
  }, []);

  return { planesD, mirZ, planesA, mirX };
}

/** Réflecteurs temps réel des miroirs du séjour (D sud + A ouest), compatibles avec tous les calques (comparateur). */
export function LivingRoomMirrorReflectors() {
  const { planesD, mirZ, planesA, mirX } = useLivingRoomMirrorPlanes();
  return (
    <>
      <MergedReflector planes={planesD} position={[0, 0, mirZ]} rotationY={Math.PI} useAllLayers />
      <MergedReflector planes={planesA} position={[mirX, 0, 0]} rotationY={Math.PI / 2} useAllLayers />
    </>
  );
}

/** Glaces passives des miroirs du séjour (D sud + A ouest), sans la salle de bain. */
export function LivingRoomAmbientMirrors() {
  const { planesD, mirZ, planesA, mirX } = useLivingRoomMirrorPlanes();
  return (
    <>
      <MergedAmbientMirror planes={planesD} position={[0, 0, mirZ]} rotationY={Math.PI} />
      <MergedAmbientMirror planes={planesA} position={[mirX, 0, 0]} rotationY={Math.PI / 2} />
    </>
  );
}

/** Glace de miroir PBR passive sans Reflector (reflet de l'environnement HDRI) */
export function AmbientMirrorPlanes() {
  const VANITY_W = 60, VANITY_D = 47, VANITY_Y0 = 30, VANITY_H = 50;
  const VANITY_CX = DOOR_START - 84;
  const VANITY_CZ = KITCHEN_SOUTH_WALL + PARTITION_THICKNESS + 1 + VANITY_D / 2;
  const counterTopY = VANITY_Y0 + VANITY_H + 4;
  const mirrorW = VANITY_W + 3;
  const mirrorH = 90;
  const mirrorY = counterTopY + mirrorH / 2;
  const mirrorZ = -VANITY_D / 2 + 0.5;

  return (
    <>
      <LivingRoomAmbientMirrors />
      <AmbientReflectorMirror
        w={mirrorW} h={mirrorH}
        position={[VANITY_CX, mirrorY, VANITY_CZ + mirrorZ + 0.3]}
        rotationY={0}
      />
    </>
  );
}

/** Plans de réflexion Reflector uniquement — pas de cadres GLB (déjà dans MirrorFrames).
 * Si showReflection est false, affiche la glace de miroir PBR passive (reflet ambiance HDRI).
 */
export function MirrorReflectors({ showReflection = true }: { showReflection?: boolean }) {
  if (!showReflection) {
    return <AmbientMirrorPlanes />;
  }
  return (
    <>
      <MirrorsD showReflection={true} reflectorOnly={true} />
      <MirrorsA showReflection={true} reflectorOnly={true} />
      <MirrorBath showReflection={true} />
    </>
  );
}
