import * as THREE from 'three';
import { MeshBVH, SkinnedMeshBVH } from 'three-mesh-bvh';
import { GARDEN_PANEL_DEFS, DiagWall, pEast, pWest, pNorth } from './wallData';

export const ROBIN_HEIGHT = 15; // cm

export type BirdSupportKind = 'furniture' | 'lid' | 'plant' | 'feeder' | 'fence' | 'ground';
export type BirdSupport = { id: string; kind: BirdSupportKind };
export type BirdPerch = {
  support: THREE.Object3D;
  descriptor: BirdSupport;
  mesh: THREE.Mesh;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  tangent: THREE.Vector3;
  id: string;
  forageWall?: THREE.Object3D;
};
export type BirdFootPose = {
  left: THREE.Vector3;
  right: THREE.Vector3;
  thickness: number;
  height: number;
  radius: number;
};

type CachedObstacle = { root: THREE.Object3D; box: THREE.Box3 };

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
// Standing supports may slope by at most 45 degrees; vertical sides aren't perches.
const MIN_UP_NORMAL = Math.cos(Math.PI / 4);
const raycaster = new THREE.Raycaster();
raycaster.layers.enableAll();

// Reusable scratch math objects to avoid per-raycast / per-candidate GC allocations
const _rayOrigin = new THREE.Vector3();
const _tmpUv = new THREE.Vector2();
const _tmpNormal = new THREE.Vector3();
const _tmpNormalMat = new THREE.Matrix3();
const _tmpTangent = new THREE.Vector3();
const _tmpAcross = new THREE.Vector3();
const _tmpAlignUp = new THREE.Quaternion();
const _tmpInvAlign = new THREE.Quaternion();
const _tmpQuat = new THREE.Quaternion();
const _tmpFootContact = new THREE.Vector3();
const _tmpFootLeft = new THREE.Vector3();
const _tmpFootRight = new THREE.Vector3();
const _tmpActualAcross = new THREE.Vector3();
const _tmpPosedAcross = new THREE.Vector3();
const _tmpPoint = new THREE.Vector3();
const _tmpHeading = new THREE.Vector3();
const _tmpOffset = new THREE.Vector3();
const _tmpCenter = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();
const _tmpBox = new THREE.Box3();
const _tmpBodyBox = new THREE.Box3();
const _tmpVertA = new THREE.Vector3();
const _tmpVertB = new THREE.Vector3();
const _tmpVertC = new THREE.Vector3();
const _tmpEdgeAB = new THREE.Vector3();
const _tmpEdgeBC = new THREE.Vector3();
const _tmpEdgeCA = new THREE.Vector3();
const _tmpTri = new THREE.Triangle();
const _tmpAlong = new THREE.Vector3(DiagWall.sin, 0, DiagWall.cos);
const _tmpTowardGarden = new THREE.Vector3(DiagWall.cos, 0, -DiagWall.sin);

const pixels = new WeakMap<THREE.Texture, ImageData>();

function textureValue(texture: THREE.Texture, uv: THREE.Vector2, channel: number): number {
  let data = pixels.get(texture);
  if (!data) {
    const source = texture.image as CanvasImageSource & { width: number; height: number };
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(source, 0, 0);
    data = context.getImageData(0, 0, canvas.width, canvas.height);
    pixels.set(texture, data);
  }
  texture.updateMatrix();
  const coordinate = texture.transformUv(_tmpUv.copy(uv));
  const x = THREE.MathUtils.clamp(Math.floor(coordinate.x * data.width), 0, data.width - 1);
  const y = THREE.MathUtils.clamp(Math.floor(coordinate.y * data.height), 0, data.height - 1);
  return data.data[(y * data.width + x) * 4 + channel] / 255;
}

/** Three's raycaster doesn't test texture alpha: a transparent leaf corner isn't an appui. */
function solidHit(hit: THREE.Intersection): boolean {
  const mesh = hit.object as THREE.Mesh;
  const material = (Array.isArray(mesh.material)
    ? mesh.material[hit.face!.materialIndex] : mesh.material) as THREE.MeshStandardMaterial;
  if (!material.visible) return false;
  if (material.alphaTest === 0) return true;
  if (!hit.uv) throw new Error('Robin : surface découpée sans coordonnées UV');
  let alpha = material.opacity;
  if (material.map) alpha *= textureValue(material.map, hit.uv, 3);
  if (material.alphaMap) alpha *= textureValue(material.alphaMap, hit.uv, 1);
  return alpha >= material.alphaTest;
}

export function supportIsAvailable(support: THREE.Object3D, world: THREE.Scene): boolean {
  let object: THREE.Object3D | null = support;
  while (object && object !== world) {
    if (!object.visible) return false;
    object = object.parent;
  }
  return object === world;
}

function collectMeshes(support: THREE.Object3D, perchesOnly: boolean, out: THREE.Mesh[]): THREE.Mesh[] {
  out.length = 0;
  support.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && mesh.visible && (!perchesOnly || mesh.userData.birdPerch)) out.push(mesh);
  });
  return out;
}

function perchMeshes(support: THREE.Object3D, out: THREE.Mesh[] = []): THREE.Mesh[] {
  collectMeshes(support, true, out);
  return out.length ? out : collectMeshes(support, false, out);
}

function supportsOf(world: THREE.Scene): THREE.Object3D[] {
  const supports: THREE.Object3D[] = [];
  world.traverseVisible(object => {
    if (object.userData.birdSupport) supports.push(object);
  });
  return supports;
}

type PerchTreeEntry = {
  tree: MeshBVH | SkinnedMeshBVH;
  geometry: THREE.BufferGeometry;
  bindMatrix: THREE.Matrix4;
  bindMatrixInverse: THREE.Matrix4;
  boneWorlds: THREE.Matrix4[];
  boneInverses: THREE.Matrix4[];
  morphs: number[];
  positionVersion: number;
};

const perchTrees = new WeakMap<THREE.Mesh, PerchTreeEntry>();

/** Keep triangle identities and alpha hits; refit animated supports only when their pose changes. */
function castAt(x: number, z: number, top: number, meshes: THREE.Mesh[]): THREE.Intersection | undefined {
  raycaster.set(_rayOrigin.set(x, top, z), DOWN);
  const hits: THREE.Intersection[] = [];
  for (const mesh of meshes) {
    if (!raycaster.layers.test(mesh.layers)) continue;
    const skinned = mesh as THREE.SkinnedMesh;
    const morphs = mesh.morphTargetInfluences ?? [];
    // SkinnedMeshBVH currently treats material arrays as a single double-sided material.
    if ((skinned.isSkinnedMesh || morphs.length) && Array.isArray(mesh.material)) {
      mesh.raycast(raycaster, hits);
      continue;
    }
    const position = mesh.geometry.getAttribute('position');
    const positionVersion = position instanceof THREE.InterleavedBufferAttribute ? position.data.version : position.version;
    let entry = perchTrees.get(mesh);
    if (!entry || entry.geometry !== mesh.geometry) {
      const options = { indirect: true, setBoundingBox: false };
      entry = {
        tree: skinned.isSkinnedMesh || morphs.length
          ? new SkinnedMeshBVH(skinned, options)
          : new MeshBVH(mesh.geometry, options),
        geometry: mesh.geometry,
        bindMatrix: skinned.isSkinnedMesh ? skinned.bindMatrix.clone() : new THREE.Matrix4(),
        bindMatrixInverse: skinned.isSkinnedMesh ? skinned.bindMatrixInverse.clone() : new THREE.Matrix4(),
        boneWorlds: skinned.isSkinnedMesh ? skinned.skeleton.bones.map(b => b.matrixWorld.clone()) : [],
        boneInverses: skinned.isSkinnedMesh ? skinned.skeleton.boneInverses.map(m => m.clone()) : [],
        morphs: morphs.slice(),
        positionVersion,
      };
      perchTrees.set(mesh, entry);
    } else {
      let dirty = positionVersion !== entry.positionVersion || morphs.length !== entry.morphs.length;
      if (!dirty) {
        for (let i = 0; i < morphs.length; i++) {
          if (morphs[i] !== entry.morphs[i]) { dirty = true; break; }
        }
      }
      if (!dirty && skinned.isSkinnedMesh) {
        dirty = !skinned.bindMatrix.equals(entry.bindMatrix)
          || !skinned.bindMatrixInverse.equals(entry.bindMatrixInverse);
        if (!dirty) {
          const bones = skinned.skeleton.bones;
          const inverses = skinned.skeleton.boneInverses;
          for (let i = 0; i < bones.length; i++) {
            if (!bones[i].matrixWorld.equals(entry.boneWorlds[i]) || !inverses[i].equals(entry.boneInverses[i])) {
              dirty = true;
              break;
            }
          }
        }
      }
      if (dirty) {
        entry.tree.refit();
        entry.positionVersion = positionVersion;
        entry.morphs.length = morphs.length;
        for (let i = 0; i < morphs.length; i++) entry.morphs[i] = morphs[i];
        if (skinned.isSkinnedMesh) {
          entry.bindMatrix.copy(skinned.bindMatrix);
          entry.bindMatrixInverse.copy(skinned.bindMatrixInverse);
          const bones = skinned.skeleton.bones;
          const inverses = skinned.skeleton.boneInverses;
          for (let i = 0; i < bones.length; i++) {
            entry.boneWorlds[i].copy(bones[i].matrixWorld);
            entry.boneInverses[i].copy(inverses[i]);
          }
        }
      }
    }
    entry.tree.raycastObject3D(mesh, raycaster, hits);
  }
  if (hits.length === 0) return undefined;
  if (hits.length > 1) hits.sort((a, b) => a.distance - b.distance);
  for (let i = 0; i < hits.length; i++) {
    if (solidHit(hits[i])) return hits[i];
  }
  return undefined;
}

function collectGroundObstacles(world: THREE.Scene, ground: THREE.Object3D): CachedObstacle[] {
  const obstacles: CachedObstacle[] = [];
  world.traverseVisible(object => {
    const data = object.userData;
    const support = data.birdSupport as BirdSupport | undefined;
    if (object !== ground &&
        ((support && support.kind !== 'ground') ||
         (data.sceneItemRoot && data.itemName && !data.dynamicActor && !support))) {
      obstacles.push({ root: object, box: new THREE.Box3().setFromObject(object) });
    }
  });
  return obstacles;
}

const forageWallFaces = new WeakMap<THREE.Object3D, number>();

function forageArea(wall: THREE.Object3D, feet: BirdFootPose, centerOut = new THREE.Vector3()) {
  _tmpBox.setFromObject(wall);
  _tmpBox.getCenter(centerOut);
  _tmpBox.getSize(_tmpSize);
  let face = forageWallFaces.get(wall);
  if (face === undefined) {
    face = -Infinity;
    wall.updateWorldMatrix(true, true);
    wall.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const vertices = mesh.geometry.getAttribute('position');
      for (let i = 0; i < vertices.count; i++) {
        _tmpVertA.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld);
        face = Math.max(face!, _tmpVertA.dot(_tmpTowardGarden));
      }
    });
    if (!Number.isFinite(face)) throw new Error('Robin : mur du jardin sans géométrie');
    forageWallFaces.set(wall, face);
  }
  centerOut.addScaledVector(_tmpTowardGarden, face - centerOut.dot(_tmpTowardGarden));
  return {
    center: centerOut,
    along: _tmpAlong,
    towardGarden: _tmpTowardGarden,
    halfWidth: (Math.abs(_tmpAlong.x) * _tmpSize.x + Math.abs(_tmpAlong.z) * _tmpSize.z) / 2 - feet.radius,
    depth: feet.height * 8, // A foraging strip eight bird heights deep, facing the garden.
  };
}

function insideForageArea(position: THREE.Vector3, wall: THREE.Object3D, feet: BirdFootPose): boolean {
  const area = forageArea(wall, feet, _tmpCenter);
  _tmpOffset.subVectors(position, area.center);
  _tmpOffset.y = 0;
  const depth = _tmpOffset.dot(area.towardGarden);
  return Math.abs(_tmpOffset.dot(area.along)) <= area.halfWidth &&
    depth >= feet.radius * (Math.abs(area.towardGarden.x) + Math.abs(area.towardGarden.z)) && depth <= area.depth &&
    position.x >= pEast('corner-nw-ext') + feet.radius && position.x <= pWest('corner-ne-ext') - feet.radius;
}

/** Resolve against live geometry, including moving armrests and loaded/replaced ground. */
export function resolveBirdPerch(
  perch: BirdPerch,
  world: THREE.Scene,
  feet: BirdFootPose,
  position: THREE.Vector3,
  rotation: THREE.Quaternion,
  obstacleCache?: CachedObstacle[],
  meshScratch?: THREE.Mesh[],
): boolean {
  if (!supportIsAvailable(perch.support, world)) return false;
  if (perch.forageWall && !supportIsAvailable(perch.forageWall, world)) return false;
  perch.mesh.updateWorldMatrix(true, false);
  position.copy(perch.point).applyMatrix4(perch.mesh.matrixWorld);
  _tmpNormalMat.getNormalMatrix(perch.mesh.matrixWorld);
  _tmpNormal.copy(perch.normal).applyNormalMatrix(_tmpNormalMat);
  if (_tmpNormal.y < MIN_UP_NORMAL) return false;
  _tmpTangent.copy(perch.tangent).transformDirection(perch.mesh.matrixWorld);
  _tmpAcross.subVectors(feet.right, feet.left);
  _tmpAlignUp.setFromUnitVectors(UP, _tmpNormal);
  _tmpInvAlign.copy(_tmpAlignUp).invert();
  _tmpTangent.applyQuaternion(_tmpInvAlign);
  const yaw = Math.atan2(_tmpAcross.x, _tmpAcross.z) - Math.atan2(_tmpTangent.x, _tmpTangent.z);
  rotation.copy(_tmpAlignUp).multiply(_tmpQuat.setFromAxisAngle(UP, -yaw));

  const targets = perchMeshes(perch.support, meshScratch);
  const top = perch.descriptor.kind === 'feeder'
    ? position.y + feet.height
    : _tmpBox.setFromObject(perch.support).max.y + feet.height;

  const sampleFeet = (): [THREE.Intersection, THREE.Intersection] | null => {
    _tmpFootContact.copy(feet.left).applyQuaternion(rotation).add(position);
    const hitL = castAt(_tmpFootContact.x, _tmpFootContact.z, top, targets);
    if (!hitL || Math.abs(hitL.point.y - _tmpFootContact.y) > feet.thickness) return null;
    _tmpFootLeft.copy(hitL.point);

    _tmpFootContact.copy(feet.right).applyQuaternion(rotation).add(position);
    const hitR = castAt(_tmpFootContact.x, _tmpFootContact.z, top, targets);
    if (!hitR || Math.abs(hitR.point.y - _tmpFootContact.y) > feet.thickness) return null;
    _tmpFootRight.copy(hitR.point);
    return [hitL, hitR];
  };

  if (!sampleFeet()) return false;
  // Fit the stance to both contacts, including rounded rims and gently curved leaves.
  _tmpActualAcross.subVectors(_tmpFootRight, _tmpFootLeft).normalize();
  _tmpPosedAcross.copy(_tmpAcross).applyQuaternion(rotation).normalize();
  rotation.premultiply(_tmpQuat.setFromUnitVectors(_tmpPosedAcross, _tmpActualAcross));
  if (!sampleFeet()) return false;

  _tmpFootContact.copy(feet.left).applyQuaternion(rotation).add(position);
  const dyL = _tmpFootLeft.y - _tmpFootContact.y;
  _tmpFootContact.copy(feet.right).applyQuaternion(rotation).add(position);
  const dyR = _tmpFootRight.y - _tmpFootContact.y;
  position.y += Math.max(dyL, dyR);

  if (perch.descriptor.kind === 'ground') {
    _tmpCenter.copy(position).addScaledVector(UP, feet.height / 2);
    _tmpSize.set(feet.radius * 2, feet.height, feet.radius * 2);
    _tmpBodyBox.setFromCenterAndSize(_tmpCenter, _tmpSize);
    const obstacles = obstacleCache ?? collectGroundObstacles(world, perch.support);
    for (let i = 0; i < obstacles.length; i++) {
      if (_tmpBodyBox.intersectsBox(obstacles[i].box)) return false;
    }
    if (perch.forageWall && !insideForageArea(position, perch.forageWall, feet)) return false;
  }
  return true;
}

type TriangleSample = {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  tangent: THREE.Vector3;
  index: number;
};

const triangleCache = new WeakMap<THREE.BufferGeometry, TriangleSample[]>();

function trianglesOf(mesh: THREE.Mesh): TriangleSample[] {
  let triangles = triangleCache.get(mesh.geometry);
  if (triangles) return triangles;
  triangles = [];
  const geometry = mesh.geometry;
  const attribute = geometry.getAttribute('position');
  const index = geometry.index;
  const total = index ? index.count : attribute.count;
  for (let i = 0; i < total; i += 3) {
    _tmpVertA.fromBufferAttribute(attribute, index ? index.getX(i) : i);
    _tmpVertB.fromBufferAttribute(attribute, index ? index.getX(i + 1) : i + 1);
    _tmpVertC.fromBufferAttribute(attribute, index ? index.getX(i + 2) : i + 2);
    _tmpTri.set(_tmpVertA, _tmpVertB, _tmpVertC);
    const normal = _tmpTri.getNormal(new THREE.Vector3());
    _tmpEdgeAB.subVectors(_tmpVertB, _tmpVertA);
    _tmpEdgeBC.subVectors(_tmpVertC, _tmpVertB);
    _tmpEdgeCA.subVectors(_tmpVertA, _tmpVertC);
    const lenAB = _tmpEdgeAB.lengthSq();
    const lenBC = _tmpEdgeBC.lengthSq();
    const lenCA = _tmpEdgeCA.lengthSq();
    const tangent = (lenAB >= lenBC && lenAB >= lenCA
      ? _tmpEdgeAB.clone()
      : lenBC >= lenCA ? _tmpEdgeBC.clone() : _tmpEdgeCA.clone()).normalize();
    const point = new THREE.Vector3().add(_tmpVertA).add(_tmpVertB).add(_tmpVertC).divideScalar(3);
    triangles.push({ point, normal, tangent, index: i / 3 });
  }
  triangleCache.set(geometry, triangles);
  return triangles;
}

function candidatesOf(support: THREE.Object3D, feet: BirdFootPose): BirdPerch[] {
  const descriptor = support.userData.birdSupport as BirdSupport;
  const candidates: BirdPerch[] = [];
  if (descriptor.kind === 'ground') {
    const mesh = support as THREE.Mesh;
    mesh.updateWorldMatrix(true, false);
    const height = _tmpBox.setFromObject(mesh).max.y;
    // Bounds of our garden, from the existing pillars and the end of the palissade.
    const xMin = pEast('corner-nw-ext'), xMax = pWest('corner-ne-ext');
    const zMin = Math.min(...GARDEN_PANEL_DEFS.map(panel => panel.cz - panel.d / 2));
    const zMax = pNorth('corner-nw-ext');
    // Sample at bird-sized intervals; exclude occupied locations through geometry checks.
    for (let x = xMin + feet.height; x < xMax - feet.height; x += feet.height) {
      for (let z = zMin + feet.height; z < zMax - feet.height; z += feet.height) {
        candidates.push({
          support,
          descriptor,
          mesh,
          point: mesh.worldToLocal(new THREE.Vector3(x, height, z)),
          normal: new THREE.Vector3(0, 0, 1),
          tangent: new THREE.Vector3(1, 0, 0),
          id: `${descriptor.id}:${x}:${z}`,
        });
      }
    }
    let root: THREE.Object3D | null = support.parent;
    while (root?.parent) root = root.parent;
    root?.traverse(wall => {
      if (!wall.userData.isGardenFrontWallScan || !supportIsAvailable(wall, root as THREE.Scene)) return;
      const areaCenter = new THREE.Vector3();
      const area = forageArea(wall, feet, areaCenter);
      for (let along = -area.halfWidth; along <= area.halfWidth; along += feet.height) {
        for (let depth = feet.radius; depth <= area.depth; depth += feet.height) {
          const position = new THREE.Vector3()
            .copy(area.center)
            .addScaledVector(area.along, along)
            .addScaledVector(area.towardGarden, depth);
          position.y = height;
          if (!insideForageArea(position, wall, feet)) continue;
          candidates.push({
            support,
            descriptor,
            mesh,
            forageWall: wall,
            point: mesh.worldToLocal(position),
            normal: new THREE.Vector3(0, 0, 1),
            tangent: new THREE.Vector3(1, 0, 0),
            id: `forage:${along}:${depth}`,
          });
        }
      }
    });
  } else {
    const supportBox = new THREE.Box3().setFromObject(support);
    const meshes = perchMeshes(support);
    for (const mesh of meshes) {
      mesh.updateWorldMatrix(true, false);
      _tmpNormalMat.getNormalMatrix(mesh.matrixWorld);
      for (const triangle of trianglesOf(mesh)) {
        if (_tmpNormal.copy(triangle.normal).applyNormalMatrix(_tmpNormalMat).y < MIN_UP_NORMAL) continue;
        if (descriptor.kind === 'lid' && _tmpPoint.copy(triangle.point).applyMatrix4(mesh.matrixWorld).y < supportBox.max.y - feet.thickness) continue;
        // The feeder's feeding tray is below the roof, in the lower half of the model.
        if (descriptor.kind === 'feeder' && _tmpPoint.copy(triangle.point).applyMatrix4(mesh.matrixWorld).y >= (supportBox.min.y + supportBox.max.y) / 2) continue;
        candidates.push({ support, descriptor, mesh, ...triangle, id: `${descriptor.id}:${mesh.uuid}:${triangle.index}` });
      }
    }
  }
  return candidates;
}

function shuffle<T>(values: T[]): T[] {
  for (let i = values.length - 1; i > 0; i--) {
    const other = Math.floor(Math.random() * (i + 1));
    [values[i], values[other]] = [values[other], values[i]];
  }
  return values;
}

export function chooseBirdPerch(world: THREE.Scene, feet: BirdFootPose, current?: BirdPerch | null, preferredId?: string): BirdPerch | null {
  const supports = shuffle(supportsOf(world));
  // Try the current support last if every other support is unusable.
  supports.sort((a, b) => Number(a === current?.support) - Number(b === current?.support));
  if (preferredId) {
    supports.sort((a, b) => Number(b.userData.birdSupport.id === preferredId) - Number(a.userData.birdSupport.id === preferredId));
  }
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const meshScratch: THREE.Mesh[] = [];
  for (const support of supports) {
    const descriptor = support.userData.birdSupport as BirdSupport;
    const obstacleCache = descriptor.kind === 'ground' ? collectGroundObstacles(world, support) : undefined;
    // Give other supports the first choice, instead of weighting by triangle count.
    for (const perch of shuffle(candidatesOf(support, feet))) {
      if (perch.id !== current?.id && resolveBirdPerch(perch, world, feet, position, rotation, obstacleCache, meshScratch)) {
        return perch;
      }
    }
  }
  return null; // All supports may legitimately be hidden or still loading.
}

export function chooseBirdForagePerch(world: THREE.Scene, feet: BirdFootPose): BirdPerch | null {
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const meshScratch: THREE.Mesh[] = [];
  for (const ground of supportsOf(world).filter(root => root.userData.birdSupport.kind === 'ground')) {
    const obstacleCache = collectGroundObstacles(world, ground);
    for (const perch of shuffle(candidatesOf(ground, feet).filter(candidate => candidate.forageWall))) {
      if (resolveBirdPerch(perch, world, feet, position, rotation, obstacleCache, meshScratch)) return perch;
    }
  }
  return null;
}

/** Check the whole short ground route with body-sized clearance, not just its destination. */
export function birdGroundStep(
  perch: BirdPerch,
  world: THREE.Scene,
  feet: BirdFootPose,
  from: THREE.Vector3,
  direction: THREE.Vector3,
  distance: number,
): BirdPerch | null {
  const obstacleCache = perch.descriptor.kind === 'ground' ? collectGroundObstacles(world, perch.support) : undefined;
  const meshScratch: THREE.Mesh[] = [];
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const samples = Math.ceil(distance / feet.radius);
  for (const turn of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    _tmpHeading.copy(direction).applyAxisAngle(UP, turn);
    let destination: BirdPerch | null = null;
    let clear = true;
    for (let sample = 1; sample <= samples; sample++) {
      const point = _tmpPoint.copy(from).addScaledVector(_tmpHeading, distance * sample / samples);
      const localPoint = perch.mesh.worldToLocal(point.clone());
      const next: BirdPerch = { ...perch, point: localPoint, id: `${perch.descriptor.id}:step:${point.x}:${point.z}` };
      if (!resolveBirdPerch(next, world, feet, position, rotation, obstacleCache, meshScratch)) {
        clear = false;
        break;
      }
      destination = next;
    }
    if (clear && destination) return destination;
  }
  return null;
}

interface FootVertex {
  index: number;
  bindPosition: THREE.Vector3;
  influences: { matrix: THREE.Matrix4; weight: number }[];
}

/** Read the actual animated toe geometry, rather than the bind-pose body bounding box. */
export class RobinFootContact {
  private vertices: {
    mesh: THREE.SkinnedMesh;
    left: FootVertex[];
    right: FootVertex[];
    boneMatrices: Map<number, THREE.Matrix4>;
    poseMatrices: Map<number, THREE.Matrix4>;
    prevMorphs: number[];
    hasMorphs: boolean;
  }[] = [];
  private left = new THREE.Box3();
  private right = new THREE.Box3();
  private vertex = new THREE.Vector3();
  private baseVertex = new THREE.Vector3();
  private weightedVertex = new THREE.Vector3();
  private inverse = new THREE.Matrix4();
  private transform = new THREE.Matrix4();
  private candidateMatrix = new THREE.Matrix4();
  private boneCombined = new THREE.Matrix4();
  private cachedPose: BirdFootPose | null = null;
  private cachedGroundCenter = new THREE.Vector3();
  private radius: number;

  constructor(model: THREE.Object3D) {
    model.updateWorldMatrix(true, false);
    // SkinnedMesh.updateMatrixWorld also updates bindMatrixInverse after the bird moves.
    model.updateMatrixWorld(true);
    const size = _tmpBox.setFromObject(model, true).getSize(_tmpSize);
    this.radius = Math.hypot(size.x, size.z) / 2;
    model.traverse(object => {
      const mesh = object as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const indices = mesh.geometry.getAttribute('skinIndex');
      const weights = mesh.geometry.getAttribute('skinWeight');
      const left: number[] = [], right: number[] = [];
      for (let i = 0; i < indices.count; i++) {
        let leftWeight = 0, rightWeight = 0;
        for (let channel = 0; channel < 4; channel++) {
          const bone = mesh.skeleton.bones[indices.getComponent(i, channel)].name;
          const weight = weights.getComponent(i, channel);
          if (/^L_Digit/.test(bone)) leftWeight += weight;
          if (/^R_Digit/.test(bone)) rightWeight += weight;
        }
        if (leftWeight > 0.5) left.push(i);
        if (rightWeight > 0.5) right.push(i);
      }
      if (left.length || right.length) {
        const boneMatrices = new Map<number, THREE.Matrix4>();
        const poseMatrices = new Map<number, THREE.Matrix4>();
        for (const vertex of [...left, ...right]) {
          for (let channel = 0; channel < 4; channel++) {
            if (weights.getComponent(vertex, channel) !== 0) {
              const boneIdx = indices.getComponent(vertex, channel);
              if (!boneMatrices.has(boneIdx)) {
                boneMatrices.set(boneIdx, new THREE.Matrix4());
                poseMatrices.set(boneIdx, new THREE.Matrix4());
              }
            }
          }
        }
        const hasMorphs = Boolean(mesh.geometry.morphAttributes.position?.length);
        // Skin weights and rest positions are static; only bone matrices and
        // optional morph positions need updating while the bird animates.
        const prepareVertex = (index: number): FootVertex => {
          const influences: FootVertex['influences'] = [];
          for (let channel = 0; channel < weights.itemSize; channel++) {
            const weight = weights.getComponent(index, channel);
            if (weight !== 0) {
              influences.push({ matrix: boneMatrices.get(indices.getComponent(index, channel))!, weight });
            }
          }
          return {
            index,
            influences,
            bindPosition: new THREE.Vector3()
              .fromBufferAttribute(mesh.geometry.getAttribute('position'), index)
              .applyMatrix4(mesh.bindMatrix),
          };
        };
        this.vertices.push({
          mesh,
          left: left.map(prepareVertex),
          right: right.map(prepareVertex),
          boneMatrices,
          poseMatrices,
          prevMorphs: [],
          hasMorphs,
        });
      }
    });
    if (!this.vertices.length) throw new Error('Robin : géométrie des pattes introuvable');
  }

  measure(model: THREE.Object3D): BirdFootPose {
    model.updateWorldMatrix(true, false);
    // SkinnedMesh.updateMatrixWorld also updates bindMatrixInverse after the bird moves.
    model.updateMatrixWorld(true);
    this.inverse.copy(model.matrixWorld).invert();
    let changed = this.cachedPose === null;
    for (const entry of this.vertices) {
      const { mesh, boneMatrices, poseMatrices, prevMorphs } = entry;
      this.transform.multiplyMatrices(this.inverse, mesh.matrixWorld).multiply(mesh.bindMatrixInverse);
      const morphs = mesh.morphTargetInfluences ?? [];
      if (morphs.length !== prevMorphs.length) changed = true;
      else {
        for (let i = 0; i < morphs.length; i++) {
          if (morphs[i] !== prevMorphs[i]) { changed = true; break; }
        }
      }
      for (const [bone, matrix] of boneMatrices) {
        this.boneCombined.multiplyMatrices(mesh.skeleton.bones[bone].matrixWorld, mesh.skeleton.boneInverses[bone]);
        this.candidateMatrix.multiplyMatrices(this.transform, this.boneCombined).multiply(mesh.bindMatrix);
        if (!changed && !this.candidateMatrix.equals(poseMatrices.get(bone)!)) changed = true;
        matrix.copy(this.boneCombined);
      }
    }
    if (!changed && this.cachedPose) return this.cachedPose;

    this.left.makeEmpty();
    this.right.makeEmpty();
    for (const entry of this.vertices) {
      const { mesh, left, right, boneMatrices, poseMatrices, hasMorphs } = entry;
      this.transform.multiplyMatrices(this.inverse, mesh.matrixWorld).multiply(mesh.bindMatrixInverse);
      const morphs = mesh.morphTargetInfluences ?? [];
      entry.prevMorphs.length = morphs.length;
      for (let i = 0; i < morphs.length; i++) entry.prevMorphs[i] = morphs[i];
      for (const [bone, matrix] of boneMatrices) {
        poseMatrices.get(bone)!.multiplyMatrices(this.transform, matrix).multiply(mesh.bindMatrix);
      }
      for (const [indices, box] of [[left, this.left], [right, this.right]] as const) {
        for (const vertex of indices) {
          if (hasMorphs) {
            THREE.Mesh.prototype.getVertexPosition.call(mesh, vertex.index, this.baseVertex);
            this.baseVertex.applyMatrix4(mesh.bindMatrix);
          } else {
            this.baseVertex.copy(vertex.bindPosition);
          }
          this.vertex.set(0, 0, 0);
          for (const { matrix, weight } of vertex.influences) {
            this.weightedVertex.copy(this.baseVertex).applyMatrix4(matrix);
            this.vertex.addScaledVector(this.weightedVertex, weight);
          }
          this.vertex.applyMatrix4(this.transform);
          box.expandByPoint(this.vertex);
        }
      }
    }
    if (this.left.isEmpty() || this.right.isEmpty()) throw new Error('Robin : une patte manque');
    const left = this.cachedPose ? this.left.getCenter(this.cachedPose.left) : this.left.getCenter(new THREE.Vector3());
    left.y = this.left.min.y;
    const right = this.cachedPose ? this.right.getCenter(this.cachedPose.right) : this.right.getCenter(new THREE.Vector3());
    right.y = this.right.min.y;
    this.cachedGroundCenter.addVectors(left, right).multiplyScalar(0.5);
    this.cachedGroundCenter.y = Math.min(left.y, right.y);
    left.sub(this.cachedGroundCenter);
    right.sub(this.cachedGroundCenter);
    const thickness = Math.min(this.left.max.y - this.left.min.y, this.right.max.y - this.right.min.y);
    if (this.cachedPose) {
      this.cachedPose.thickness = thickness;
      this.cachedPose.height = ROBIN_HEIGHT;
      this.cachedPose.radius = this.radius;
    } else {
      this.cachedPose = { left, right, thickness, height: ROBIN_HEIGHT, radius: this.radius };
    }
    return this.cachedPose;
  }

  ground(model: THREE.Object3D, content: THREE.Object3D): BirdFootPose {
    content.position.set(0, 0, 0);
    const pose = this.measure(model);
    // content is scaled but its translation is expressed in the parent/model coordinate space.
    content.position.copy(this.cachedGroundCenter).negate();
    return pose;
  }
}
