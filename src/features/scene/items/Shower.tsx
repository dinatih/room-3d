import { useRoutingEnabled } from '../sims4/routing/RoutingContext';
import { doorRequested } from '../sims4/routing/doorRequests';
import { getObjectActionIds } from '../objectActions';
/**
 * Shower.tsx — Receveur de douche + équipements VALLAMOSSE IKEA.
 *
 * Ensemble 71×71 cm centré en X/Z dans son repère local :
 * - Bac : shower.glb mis à l'échelle (71×71 cm), centré et posé au sol
 * - Robinetterie VALLAMOSSE : mitigeur thermostatique + barre réglable chromés
 * - Porte CADA (shower-door.glb) : cadre blanc double feuillure, verre dépoli,
 *   poignée verticale intégrée côté Est, joint magnétique et pivot déporté
 *   à 10,5 cm du bord intérieur de l'ouverture côté Ouest
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import * as THREE from 'three';
import { removeGlbLines, glbLocalBBox, mergeGlbByMaterial } from '@features/scene/glbUtils';
import type { SceneItemProps } from '@shared/types';
import { getDefinedObject } from '../sims4/objects/definitionManager';
import { createCondensationMaterial, ShowerEffects } from './ShowerEffects';
import { DOOR_CONFIGS, computeDoorDynamics, doorCollisionState } from '../doorObstacles';
import { useDoorOpen } from './useDoorOpen';
import { useDoorSpring } from './useDoorSpring';
import { FURNITURE_ANCHORS } from '../sims4/postures/furnitureContacts';
import { Sims4RigBones } from './Sims4RigBones';
import { SHOWER_RIG_BONES } from './bathroomRigs';


const GLB_TRAY   = 'items/shower/shower.glb';
const GLB_DOOR   = 'items/shower-door/shower-door.glb';
const GLB_BAR    = 'items/vallamosse barre avec douchette haut réglable chromé/VALLAMOSSE Barre avec douchette haut réglable chromé.glb';
const GLB_FAUCET = 'items/vallamosse mitigeur thermostatique pour douche chromé 150 mm/VALLAMOSSE Mitigeur thermostatique pour douche chromé 150 mm.glb';

// Dimensions de l'ensemble de douche
export const SHOWER_W = 71;
export const SHOWER_D = 71;
export const SHOWER_H = 200;

// Bac GLB recentré (script Python) : bbox ±0.34m → scale normalisé à 71×71cm centré à l'origine.
const TRAY_CM   = SHOWER_W;
const TRAY_HALF = SHOWER_D / 2;  // 35.5
const TRAY_BODY_Y = 6;            // Dessous du corps du bac (au-dessus des pieds), mesuré sur le GLB (cm)
const TRAY_TOP_Y = 0.16268815 * 100 * (TRAY_CM / 68); // Rebord supérieur du bac (≈ 17 cm)

// Position de la buée (en m, repère local de ShowerDoorLeaf dans shower-door.glb)
const LEAF_GLASS_W = 0.520;
const LEAF_GLASS_H = 1.849;
const LEAF_GLASS_CX = 0.178;
const LEAF_GLASS_CY = 0.9915;
const LEAF_GLASS_INSIDE_Z = 0.003;

/** Applique une rotation aux sommets sans modifier les géométries partagées. */
function applyGeomRotation(scene: THREE.Group, matrix: THREE.Matrix4) {
  scene.traverse(c => {
    const mesh = c as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    mesh.geometry = mesh.geometry.clone();
    mesh.geometry.applyMatrix4(matrix);
  });
}

function setupScene(scene: THREE.Group, scale = 100) {
  scene.scale.set(1, 1, 1);
  removeGlbLines(scene);
  scene.scale.setScalar(scale);
  mergeGlbByMaterial(scene);
  const box = glbLocalBBox(scene);
  scene.position.set(
    -(box.min.x + box.max.x) / 2,
    -box.min.y,
    -(box.min.z + box.max.z) / 2,
  );
}

/** Courbe la partie libre du flexible CAD jusqu'à la sortie inférieure du mitigeur. */
function connectShowerHose(bar: THREE.Group, faucet: THREE.Group) {
  const hose = bar.children.find(child =>
    (child as THREE.Mesh).isMesh &&
    ((child as THREE.Mesh).material as THREE.Material).name === 'SimplygonCastMaterial'
  ) as THREE.Mesh;
  const tap = faucet.children.find(child =>
    ((child as THREE.Mesh).material as THREE.Material).name === 'SimplygonCastMaterial_6'
  ) as THREE.Mesh;
  const tapPositions = tap.geometry.getAttribute('position');
  tap.geometry.computeBoundingBox();
  const outlet = new THREE.Box3();
  // Dans le GLB du mitigeur, la sortie du flexible est la face à Z maximal.
  for (let i = 0; i < tapPositions.count; i++) {
    if (tapPositions.getZ(i) === tap.geometry.boundingBox!.max.z) {
      outlet.expandByPoint(new THREE.Vector3().fromBufferAttribute(tapPositions, i));
    }
  }
  const end = bar.worldToLocal(tap.localToWorld(outlet.getCenter(new THREE.Vector3())));
  hose.geometry.computeBoundingBox();
  const box = hose.geometry.boundingBox!;
  const hoseRadius = 0.55; // Flexible de douche de diamètre 11 mm (repère en cm).
  const topRing = new THREE.Box3();
  const positions = hose.geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    if (positions.getY(i) === box.max.y) {
      topRing.expandByPoint(new THREE.Vector3().fromBufferAttribute(positions, i));
    }
  }
  const start = topRing.getCenter(new THREE.Vector3());
  const tapToBar = new THREE.Matrix4().copy(bar.matrixWorld).invert().multiply(tap.matrixWorld);
  const tapBox = tap.geometry.boundingBox!.clone().applyMatrix4(tapToBar);
  // La descente reste devant la face avant du robinet avec un diamètre de jeu.
  const frontZ = tapBox.min.z - 3 * hoseRadius;
  const loopRadius = tapBox.getSize(new THREE.Vector3()).x / 4;
  const hoseLength = box.max.y - box.min.y;
  const loopY = (start.y + end.y + Math.PI * loopRadius - hoseLength) / 2;
  const left = new THREE.Vector3(end.x - 2 * loopRadius, loopY, frontZ);
  const bottom = new THREE.Vector3(end.x - loopRadius, loopY - loopRadius, frontZ);
  const right = new THREE.Vector3(end.x, loopY, frontZ);
  const quarterCircleHandle = loopRadius * 4 / 3 * Math.tan(Math.PI / 8);
  const curve = new THREE.CurvePath<THREE.Vector3>();
  const descentHandle = (start.y - loopY) / 3;
  curve.add(new THREE.CubicBezierCurve3(
    start,
    start.clone().add(new THREE.Vector3(0, -descentHandle, 0)),
    left.clone().add(new THREE.Vector3(0, descentHandle, 0)),
    left,
  ));
  // Deux quarts de cercle forment un U large, avec des tangentes continues.
  curve.add(new THREE.CubicBezierCurve3(
    left,
    left.clone().add(new THREE.Vector3(0, -quarterCircleHandle, 0)),
    bottom.clone().add(new THREE.Vector3(-quarterCircleHandle, 0, 0)),
    bottom,
  ));
  curve.add(new THREE.CubicBezierCurve3(
    bottom,
    bottom.clone().add(new THREE.Vector3(quarterCircleHandle, 0, 0)),
    right.clone().add(new THREE.Vector3(0, -quarterCircleHandle, 0)),
    right,
  ));
  const returnHandle = (end.y - loopY) / 3;
  curve.add(new THREE.CubicBezierCurve3(
    right,
    right.clone().add(new THREE.Vector3(0, returnHandle, 0)),
    end.clone().add(new THREE.Vector3(0, -returnHandle, 0)),
    end,
  ));
  // Reconstruire le tube évite les angles dus aux rares sommets du flexible CAD.
  hose.geometry = new THREE.TubeGeometry(curve, Math.ceil(curve.getLength() / hoseRadius), hoseRadius, 12, false);
  hose.material = hoseChromeMat;
  hose.name = 'shower-hose';

}

// Matériaux porte (module-level, partagés entre instances)
const hoseChromeMat = new THREE.MeshStandardMaterial({
  color: 0xd8d8d8,
  metalness: 0.85,
  roughness: 0.15,
});
const coffrageMat = new THREE.MeshStandardMaterial({
  color: 0xf5f5f5,
  roughness: 0.2,
  metalness: 0.05,
});

/** Porte de douche CADA chargée depuis shower-door.glb (pivot déporté côté Ouest à 10,5 cm, ouverture côté Est vers -Z). */
function ShowerDoor({ isPreview, condensation, actionState, objectId }: { isPreview: boolean; condensation: THREE.ShaderMaterial; actionState: SceneItemProps['actionState']; objectId: string }) {
  const { scene: door } = useGLTFClone(GLB_DOOR);
  const isEglantine = objectId === 'eglantine-shower';
  const doorKey = isEglantine ? 'eglantineShower' : 'shower';
  const navigationEnabled = useRoutingEnabled() && !isPreview;
  const leafRef = useRef<THREE.Object3D | null>(null);
  const { invalidate } = useThree();

  const spring = useDoorSpring();
  const open = useDoorOpen('showerDoor', isPreview || isEglantine, actionState);

  useLayoutEffect(() => {
    door.scale.set(1, 1, 1);
    door.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const isGlass = mat.name === 'CadaFrostedGlass';
      const isSticker = mat.name === 'CadaSticker';
      mesh.castShadow = !isGlass && !isSticker;
      mesh.receiveShadow = !isGlass;
      if (isGlass) {
        mat.transparent = true;
        mat.depthWrite = false;
        mat.side = THREE.DoubleSide;
      } else if (isSticker) {
        mat.transparent = true;
        mat.depthWrite = false;
      }
    });

    const leaf = door.getObjectByName('ShowerDoorLeaf');
    if (!leaf) throw new Error('ShowerDoorLeaf introuvable dans items/shower-door/shower-door.glb');
    leafRef.current = leaf;

    const existing = leaf.getObjectByName('shower-condensation-door');
    if (existing) leaf.remove(existing);
    const geom = new THREE.PlaneGeometry(LEAF_GLASS_W, LEAF_GLASS_H);
    const mesh = new THREE.Mesh(geom, condensation);
    mesh.name = 'shower-condensation-door';
    mesh.position.set(LEAF_GLASS_CX, LEAF_GLASS_CY, LEAF_GLASS_INSIDE_Z);
    mesh.raycast = () => {};
    leaf.add(mesh);

    return () => {
      leaf.remove(mesh);
      geom.dispose();
    };
  }, [door, condensation]);

  useFrame((_, delta) => {
    const leaf = leafRef.current;
    if (!leaf) return;
    // Dans le repère local glTF, rotation.y positive ouvre le battant principal (+X) vers -Z (salle de bain)
    // et rentre le petit talon Ouest (-X) vers +Z (intérieur douche).
    const current = leaf.rotation.y;
    const { allowed, push, minimum } = !navigationEnabled
      ? { allowed: DOOR_CONFIGS[doorKey].maxAngle, push: 0, minimum: 0 }
      : computeDoorDynamics(DOOR_CONFIGS[doorKey], current);
    const targetAngle = Math.min(allowed, Math.max(minimum, push, open ? allowed : 0, navigationEnabled && doorRequested(doorKey) ? allowed : 0));
    const next = spring(current, targetAngle, delta, minimum, allowed);
    leaf.rotation.y = next;
    if (next !== current) invalidate();
    if (navigationEnabled) doorCollisionState[doorKey].angle = next;
  });

  return (
    <group scale={100}>
      <primitive object={door} />
    </group>
  );
}

export function Shower({
  onSize,
  isPreview = false,
  actionState = {},
  objectId = 'shower',
  showSlotBones = true,
}: Partial<Omit<SceneItemProps, 'item'>> & { objectId?: string; showSlotBones?: boolean }) {
  const { scene: tray   } = useGLTFClone(GLB_TRAY);
  const { scene: bar    } = useGLTFClone(GLB_BAR);
  const { scene: faucet } = useGLTFClone(GLB_FAUCET);
  const groupRef = useRef<THREE.Group>(null!);
  const { invalidate } = useThree();
  const waterOrigin = useMemo(() => new THREE.Vector3(), []);
  const humidity = useMemo(() => ({ amount: 0 }), []);
  const condensation = useMemo(createCondensationMaterial, []);
  useEffect(() => () => condensation.dispose(), [condensation]);

  useLayoutEffect(() => {
    setupScene(tray, 100 * (TRAY_CM / 68));

    // Bar : Z→Y, puis flip sens avant/arrière, une seule fois par clone.
    const prepareHose = !bar.userData.merged;
    if (prepareHose) {
      applyGeomRotation(bar, new THREE.Matrix4().makeRotationX(Math.PI / 2));
      applyGeomRotation(bar, new THREE.Matrix4().makeRotationY(Math.PI));
      setupScene(bar);
    }

    setupScene(faucet);

    groupRef.current.updateMatrixWorld(true);
    if (prepareHose) connectShowerHose(bar, faucet);
    const hose = bar.getObjectByName('shower-hose') as THREE.Mesh<THREE.TubeGeometry>;
    const fitting = bar.children.find(child => child !== hose) as THREE.Mesh;
    const headBox = new THREE.Box3();
    const vertices = fitting.geometry.getAttribute('position');
    const handleTop = hose.geometry.parameters.path.getPoint(0).y;
    const frontHalf = fitting.geometry.boundingBox!.getCenter(new THREE.Vector3()).z;
    // Isoler la tête au-dessus du raccord, sur la face avant de la barre.
    for (let i = 0; i < vertices.count; i++) {
      if (vertices.getY(i) > handleTop && vertices.getZ(i) < frontHalf) {
        headBox.expandByPoint(new THREE.Vector3().fromBufferAttribute(vertices, i));
      }
    }
    headBox.getCenter(waterOrigin);
    // La tête est circulaire : son centre est un rayon sous son sommet.
    waterOrigin.y = headBox.max.y - headBox.getSize(new THREE.Vector3()).x / 2;
    waterOrigin.z = headBox.min.z;
    groupRef.current.worldToLocal(fitting.localToWorld(waterOrigin));
    onSize?.(new THREE.Box3().setFromObject(groupRef.current).getSize(new THREE.Vector3()));
    invalidate();
  }, [tray, bar, faucet, invalidate]);

  const isEglantine = objectId === 'eglantine-shower';

  return (
    <group ref={groupRef} userData={{ pieMenu: { label: isEglantine ? 'Cabine de Douche (Églantine)' : 'Cabine de Douche', actions: [...(isEglantine ? [] : getObjectActionIds(objectId)), ...getDefinedObject(objectId)!.slots.map(slot => `smart-object:::${objectId}:::${slot.slotId}`)] } }}>
      {/* Receveur — setupScene centre et pose au sol (détaché parent pendant calcul). */}
      <primitive object={tray} />
      {!isPreview && !isEglantine && <group name={FURNITURE_ANCHORS.shower} position-y={getDefinedObject('shower')!.slots[0].offset![1]} />}

      {/* Planche de coffrage sous le bac côté SDB : du sol jusqu'à 1 cm dans le bac, légèrement en retrait pour éviter tout z-fighting */}
      <mesh position={[0, (TRAY_BODY_Y + 1) / 2, -TRAY_HALF + 0.9]} material={coffrageMat} castShadow receiveShadow>
        <boxGeometry args={[SHOWER_W, TRAY_BODY_Y + 1, 1.5]} />
      </mesh>

      {/* Barre douchette — platines murales au ras du mur Sud */}
      <group position={[0, 40, TRAY_HALF - 8.6]}>
        <primitive object={bar} />
      </group>

      {/* Mitigeur thermostatique — rosaces coniques au ras du mur Sud */}
      <group position={[0, 90, TRAY_HALF]} rotation-x={-Math.PI / 2} rotation-y={Math.PI}>
        <primitive object={faucet} />
      </group>

      {/* Porte — centrée en X, au niveau du nez nord du bac (local Z=−TRAY_HALF) */}
      <group position={[0, TRAY_TOP_Y, -TRAY_HALF]}>
        <ShowerDoor actionState={actionState} isPreview={isPreview} condensation={condensation} objectId={objectId} />
      </group>
      <ShowerEffects origin={waterOrigin} humidity={humidity} condensation={condensation} isPreview={isPreview} objectId={objectId} />
      {showSlotBones && <Sims4RigBones objectId={objectId} bones={SHOWER_RIG_BONES} />}
    </group>
  );
}


