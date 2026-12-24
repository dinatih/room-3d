import * as THREE from 'three';

const configuredMeshes = new WeakMap<THREE.SkinnedMesh, { box: THREE.Box3; geometry: THREE.BufferGeometry; skeleton: THREE.Skeleton; bindMatrix: THREE.Matrix4 }>();

interface MorphBoneDelta {
  bone: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

interface CachedBoneBoxes {
  posVersion: number;
  idxVersion: number;
  weightVersion: number;
  morphVersions: number[] | null;
  morphWeights: number[];
  bindMatrix: THREE.Matrix4;
  activeBones: number[];
  boneBoxes: THREE.Box3[];
  boneInverses: THREE.Matrix4[];
  morphTargetDeltas: MorphBoneDelta[][] | null;
}
const geometryBoneBoxCache = new WeakMap<THREE.BufferGeometry, CachedBoneBoxes[]>();

function attrVersion(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): number {
  return 'isInterleavedBufferAttribute' in attr && attr.isInterleavedBufferAttribute
    ? attr.data.version
    : (attr as THREE.BufferAttribute).version;
}

function getMorphVersions(geometry: THREE.BufferGeometry): number[] | null {
  const morphPositions = geometry.morphAttributes?.position;
  if (!geometry.morphTargetsRelative || !morphPositions?.length) return null;
  return morphPositions.map(attrVersion);
}

function versionsEqual(a: number[] | null, b: number[] | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function computeMorphTargetDeltas(
  geometry: THREE.BufferGeometry,
  indices: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  weights: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  bindTransforms: THREE.Matrix4[],
  boneInfluenceCounts: number[],
): MorphBoneDelta[][] | null {
  const morphPositions = geometry.morphAttributes?.position;
  if (!geometry.morphTargetsRelative || !morphPositions?.length) return null;
  const vertexCount = geometry.getAttribute('position').count;
  const itemSize = weights.itemSize;
  const deltas: MorphBoneDelta[][] = new Array(morphPositions.length);
  for (let t = 0; t < morphPositions.length; t++) {
    const attr = morphPositions[t];
    const perBone = new Map<number, MorphBoneDelta & { count: number }>();
    for (let vertex = 0; vertex < vertexCount; vertex++) {
      const dx = attr.getX(vertex);
      const dy = attr.getY(vertex);
      const dz = attr.getZ(vertex);
      if (dx === 0 && dy === 0 && dz === 0) continue;
      for (let influence = 0; influence < itemSize; influence++) {
        const weight = weights.getComponent(vertex, influence);
        if (weight === 0) continue;
        const bone = indices.getComponent(vertex, influence);
        const te = bindTransforms[bone].elements;
        const bx = te[0] * dx + te[4] * dy + te[8] * dz;
        const by = te[1] * dx + te[5] * dy + te[9] * dz;
        const bz = te[2] * dx + te[6] * dy + te[10] * dz;
        const entry = perBone.get(bone);
        if (!entry) {
          perBone.set(bone, { bone, minX: bx, minY: by, minZ: bz, maxX: bx, maxY: by, maxZ: bz, count: 1 });
        } else {
          if (bx < entry.minX) entry.minX = bx;
          if (bx > entry.maxX) entry.maxX = bx;
          if (by < entry.minY) entry.minY = by;
          if (by > entry.maxY) entry.maxY = by;
          if (bz < entry.minZ) entry.minZ = bz;
          if (bz > entry.maxZ) entry.maxZ = bz;
          entry.count++;
        }
      }
    }
    const list: MorphBoneDelta[] = [];
    for (const entry of perBone.values()) {
      // If any vertex influencing this bone had a zero delta in this target, include 0 in the interval.
      if (entry.count < (boneInfluenceCounts[entry.bone] ?? 0)) {
        if (0 < entry.minX) entry.minX = 0;
        if (0 > entry.maxX) entry.maxX = 0;
        if (0 < entry.minY) entry.minY = 0;
        if (0 > entry.maxY) entry.maxY = 0;
        if (0 < entry.minZ) entry.minZ = 0;
        if (0 > entry.maxZ) entry.maxZ = 0;
      }
      list.push({ bone: entry.bone, minX: entry.minX, minY: entry.minY, minZ: entry.minZ, maxX: entry.maxX, maxY: entry.maxY, maxZ: entry.maxZ });
    }
    deltas[t] = list;
  }
  return deltas;
}

function mat4Equal(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  return a[12] === b[12] && a[13] === b[13] && a[14] === b[14]
    && a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]
    && a[4] === b[4] && a[5] === b[5] && a[6] === b[6] && a[7] === b[7]
    && a[8] === b[8] && a[9] === b[9] && a[10] === b[10] && a[11] === b[11]
    && a[15] === b[15];
}

function isIdentityElements(e: ArrayLike<number>): boolean {
  return e[0] === 1 && e[5] === 1 && e[10] === 1 && e[15] === 1
    && e[1] === 0 && e[2] === 0 && e[3] === 0
    && e[4] === 0 && e[6] === 0 && e[7] === 0
    && e[8] === 0 && e[9] === 0 && e[11] === 0
    && e[12] === 0 && e[13] === 0 && e[14] === 0;
}

function morphsEqual(current: number[] | undefined, cached: number[]): boolean {
  const len = current?.length ?? 0;
  if (len === 0 && cached.length === 0) return true;
  const maxLen = Math.max(len, cached.length);
  for (let i = 0; i < maxLen; i++) {
    if ((current?.[i] ?? 0) !== (cached[i] ?? 0)) return false;
  }
  return true;
}

/** Bounds follow the current skeleton without skinning every vertex each frame. */
export function enableAnimatedFrustumCulling(mesh: THREE.Mesh) {
  mesh.frustumCulled = true;
  const skinned = mesh as THREE.SkinnedMesh;
  if (!skinned.isSkinnedMesh) return;
  const existing = configuredMeshes.get(skinned);
  if (existing && existing.geometry === skinned.geometry && existing.skeleton === skinned.skeleton && existing.bindMatrix.equals(skinned.bindMatrix)) return;

  const { geometry, skeleton, bindMatrix } = skinned;
  let activeGeometry: THREE.BufferGeometry | null = null;
  let neutralBoneBoxes: THREE.Box3[] = [];
  let boneBoxes: THREE.Box3[] = [];
  const effectiveBoneBoxes: THREE.Box3[] = [];
  let morphTargetDeltas: MorphBoneDelta[][] | null = null;
  let dirtyMorphBones: number[] = [];
  const bindTransforms: THREE.Matrix4[] = [];
  const point = new THREE.Vector3();
  const bonePoint = new THREE.Vector3();
  const posedBox = new THREE.Box3();
  const transform = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  const morphWeights: number[] = [];
  const boneMatrices: THREE.Matrix4[] = [];
  const lastBindInverse = new THREE.Matrix4();
  let bindIsIdentity = false;
  let hasBounds = false;
  let activeBones: number[] = [];

  const copyMorphWeights = (influences: number[] | undefined) => {
    const len = influences?.length ?? 0;
    morphWeights.length = len;
    for (let i = 0; i < len; i++) morphWeights[i] = influences![i] ?? 0;
  };

  const applyMorphDeltas = (influences: number[] | undefined) => {
    for (let i = 0; i < dirtyMorphBones.length; i++) {
      const bone = dirtyMorphBones[i];
      boneBoxes[bone] = neutralBoneBoxes[bone];
    }
    dirtyMorphBones.length = 0;
    if (!influences?.length || !morphTargetDeltas) {
      return;
    }
    // Keep neutralBoneBoxes immutable (it may be shared in geometryBoneBoxCache).
    for (let t = 0; t < influences.length && t < morphTargetDeltas.length; t++) {
      const w = influences[t];
      if (!w) continue;
      const list = morphTargetDeltas[t];
      for (let j = 0; j < list.length; j++) {
        const d = list[j];
        const bone = d.bone;
        let box = effectiveBoneBoxes[bone];
        if (!box) {
          box = new THREE.Box3();
          effectiveBoneBoxes[bone] = box;
        }
        if (boneBoxes[bone] === neutralBoneBoxes[bone]) {
          box.copy(neutralBoneBoxes[bone]);
          boneBoxes[bone] = box;
          dirtyMorphBones.push(bone);
        }
        if (w > 0) {
          box.min.x += w * d.minX;
          box.max.x += w * d.maxX;
          box.min.y += w * d.minY;
          box.max.y += w * d.maxY;
          box.min.z += w * d.minZ;
          box.max.z += w * d.maxZ;
        } else {
          box.min.x += w * d.maxX;
          box.max.x += w * d.minX;
          box.min.y += w * d.maxY;
          box.max.y += w * d.minY;
          box.min.z += w * d.maxZ;
          box.max.z += w * d.minZ;
        }
      }
    }
  };

  const computeOrReuseBoneBoxes = () => {
    const currentGeometry = skinned.geometry;
    const currentPositions = currentGeometry.getAttribute('position');
    const currentIndices = currentGeometry.getAttribute('skinIndex');
    const currentWeights = currentGeometry.getAttribute('skinWeight');
    const influences = skinned.morphTargetInfluences;
    const posVer = attrVersion(currentPositions);
    const idxVer = attrVersion(currentIndices);
    const weightVer = attrVersion(currentWeights);
    const morphVersions = getMorphVersions(currentGeometry);
    const useRelativeDeltas = morphVersions !== null;
    const entries = geometryBoneBoxCache.get(currentGeometry);
    if (entries) {
      for (const entry of entries) {
        if (entry.posVersion !== posVer || entry.idxVersion !== idxVer || entry.weightVersion !== weightVer) continue;
        if (!versionsEqual(entry.morphVersions, morphVersions)) continue;
        if (!useRelativeDeltas && !morphsEqual(influences, entry.morphWeights)) continue;
        if (!mat4Equal(bindMatrix.elements, entry.bindMatrix.elements)) continue;
        let inversesMatch = true;
        for (let i = 0; i < entry.activeBones.length; i++) {
          const bone = entry.activeBones[i];
          const curInv = skeleton.boneInverses[bone];
          const cachedInv = entry.boneInverses[bone];
          if (!curInv || !cachedInv || !mat4Equal(curInv.elements, cachedInv.elements)) {
            inversesMatch = false;
            break;
          }
        }
        if (!inversesMatch) continue;
        activeGeometry = currentGeometry;
        neutralBoneBoxes = entry.boneBoxes;
        boneBoxes = neutralBoneBoxes.slice();
        dirtyMorphBones.length = 0;
        morphTargetDeltas = entry.morphTargetDeltas;
        activeBones = entry.activeBones;
        copyMorphWeights(influences);
        for (const bone of activeBones) boneMatrices[bone] ??= new THREE.Matrix4();
        if (useRelativeDeltas) applyMorphDeltas(influences);
        return;
      }
    }

    const boxes: THREE.Box3[] = [];
    const boneInfluenceCounts: number[] = [];
    for (let vertex = 0; vertex < currentPositions.count; vertex++) {
      if (useRelativeDeltas) {
        point.fromBufferAttribute(currentPositions, vertex);
      } else {
        // Mesh's implementation applies morph targets, before SkinnedMesh's skinning.
        THREE.Mesh.prototype.getVertexPosition.call(skinned, vertex, point);
      }
      for (let influence = 0; influence < currentWeights.itemSize; influence++) {
        const weight = currentWeights.getComponent(vertex, influence);
        if (weight === 0) continue;
        if (weight < 0) throw new Error(`Negative skin weight in ${mesh.name}`);
        const bone = currentIndices.getComponent(vertex, influence);
        bindTransforms[bone] ??= new THREE.Matrix4().multiplyMatrices(skeleton.boneInverses[bone], bindMatrix);
        boxes[bone] ??= new THREE.Box3();
        bonePoint.copy(point).applyMatrix4(bindTransforms[bone]);
        boxes[bone].expandByPoint(bonePoint);
        if (useRelativeDeltas) boneInfluenceCounts[bone] = (boneInfluenceCounts[bone] ?? 0) + 1;
      }
    }
    activeGeometry = currentGeometry;
    neutralBoneBoxes = boxes;
    boneBoxes = neutralBoneBoxes.slice();
    dirtyMorphBones.length = 0;
    morphTargetDeltas = useRelativeDeltas
      ? computeMorphTargetDeltas(currentGeometry, currentIndices, currentWeights, bindTransforms, boneInfluenceCounts)
      : null;
    copyMorphWeights(influences);
    activeBones = neutralBoneBoxes.flatMap((bounds, bone) => bounds.isEmpty() ? [] : [bone]);
    for (const bone of activeBones) {
      boneMatrices[bone] ??= new THREE.Matrix4();
    }
    // Non-relative animated morph weights can take a new value every frame.
    // Keep their current boxes on this mesh only; the shared cache retains neutral poses.
    if (useRelativeDeltas || !influences?.some(weight => weight !== 0)) {
      const boneInverses: THREE.Matrix4[] = [];
      for (const bone of activeBones) boneInverses[bone] = skeleton.boneInverses[bone].clone();
      const list = entries ?? [];
      list.push({
        posVersion: posVer,
        idxVersion: idxVer,
        weightVersion: weightVer,
        morphVersions,
        morphWeights: useRelativeDeltas ? (currentGeometry.morphAttributes.position?.map(() => 0) ?? []) : [...morphWeights],
        bindMatrix: bindMatrix.clone(),
        activeBones,
        boneBoxes: neutralBoneBoxes,
        boneInverses,
        morphTargetDeltas,
      });
      if (!entries) geometryBoneBoxCache.set(currentGeometry, list);
    }
    if (useRelativeDeltas) applyMorphDeltas(influences);
  };
  computeOrReuseBoneBoxes();

  skinned.computeBoundingSphere = () => {
    if (activeGeometry !== skinned.geometry) {
      computeOrReuseBoneBoxes();
      hasBounds = false;
    } else if (!morphsEqual(skinned.morphTargetInfluences, morphWeights)) {
      if (morphTargetDeltas !== null) {
        copyMorphWeights(skinned.morphTargetInfluences);
        applyMorphDeltas(skinned.morphTargetInfluences);
      } else {
        computeOrReuseBoneBoxes();
      }
      hasBounds = false;
    }
    const bindEl = skinned.bindMatrixInverse.elements;
    const boneList = skeleton.bones;
    // Frustum tests and shadow receivers read the same pose several times in
    // one render. Reuse bounds only while every contributing bone matrix and
    // the bind transform are identical; explicit bone edits invalidate it too.
    if (hasBounds && mat4Equal(bindEl, lastBindInverse.elements)) {
      let allMatch = true;
      for (let i = 0; i < activeBones.length; i++) {
        const bone = activeBones[i];
        if (!mat4Equal(boneList[bone].matrixWorld.elements, boneMatrices[bone].elements)) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) return;
    }

    lastBindInverse.copy(skinned.bindMatrixInverse);
    bindIsIdentity = isIdentityElements(bindEl);

    if (activeBones.length === 0) {
      posedBox.makeEmpty();
      posedBox.getBoundingSphere(sphere);
      hasBounds = true;
      return;
    }

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const tEl = transform.elements;
    for (let i = 0; i < activeBones.length; i++) {
      const bone = activeBones[i];
      const worldMat = boneList[bone].matrixWorld;
      boneMatrices[bone].copy(worldMat);
      const m = bindIsIdentity ? worldMat.elements : (transform.multiplyMatrices(skinned.bindMatrixInverse, worldMat), tEl);
      const b = boneBoxes[bone];
      const bMinX = b.min.x, bMinY = b.min.y, bMinZ = b.min.z;
      const bMaxX = b.max.x, bMaxY = b.max.y, bMaxZ = b.max.z;

      const m0 = m[0], m4 = m[4], m8 = m[8];
      const m1 = m[1], m5 = m[5], m9 = m[9];
      const m2 = m[2], m6 = m[6], m10 = m[10];

      const x0 = (m0 >= 0 ? m0 * bMinX : m0 * bMaxX) + (m4 >= 0 ? m4 * bMinY : m4 * bMaxY) + (m8 >= 0 ? m8 * bMinZ : m8 * bMaxZ) + m[12];
      const x1 = (m0 >= 0 ? m0 * bMaxX : m0 * bMinX) + (m4 >= 0 ? m4 * bMaxY : m4 * bMinY) + (m8 >= 0 ? m8 * bMaxZ : m8 * bMinZ) + m[12];
      const y0 = (m1 >= 0 ? m1 * bMinX : m1 * bMaxX) + (m5 >= 0 ? m5 * bMinY : m5 * bMaxY) + (m9 >= 0 ? m9 * bMinZ : m9 * bMaxZ) + m[13];
      const y1 = (m1 >= 0 ? m1 * bMaxX : m1 * bMinX) + (m5 >= 0 ? m5 * bMaxY : m5 * bMinY) + (m9 >= 0 ? m9 * bMaxZ : m9 * bMinZ) + m[13];
      const z0 = (m2 >= 0 ? m2 * bMinX : m2 * bMaxX) + (m6 >= 0 ? m6 * bMinY : m6 * bMaxY) + (m10 >= 0 ? m10 * bMinZ : m10 * bMaxZ) + m[14];
      const z1 = (m2 >= 0 ? m2 * bMaxX : m2 * bMinX) + (m6 >= 0 ? m6 * bMaxY : m6 * bMinY) + (m10 >= 0 ? m10 * bMaxZ : m10 * bMinZ) + m[14];

      if (x0 < minX) minX = x0;
      if (x1 > maxX) maxX = x1;
      if (y0 < minY) minY = y0;
      if (y1 > maxY) maxY = y1;
      if (z0 < minZ) minZ = z0;
      if (z1 > maxZ) maxZ = z1;
    }
    posedBox.min.set(minX, minY, minZ);
    posedBox.max.set(maxX, maxY, maxZ);
    // Normalized skin weights form a convex combination of the transformed boxes.
    posedBox.getBoundingSphere(sphere);
    hasBounds = true;
  };

  // Three.js tests the frustum after updating world matrices but before mesh
  // onBeforeRender. A lazy sphere stays current for main, shadow and mirror cameras,
  // even when the previous frame culled the mesh or FPV temporarily hides its head.
  Object.defineProperty(skinned, 'boundingSphere', {
    configurable: true,
    enumerable: true,
    get() {
      skinned.computeBoundingSphere();
      return sphere;
    },
  });
  configuredMeshes.set(skinned, { box: posedBox, geometry, skeleton, bindMatrix: bindMatrix.clone() });
}

/** Current world bounds for shadow receivers, including skeletal deformation. */
export function meshWorldBounds(mesh: THREE.Mesh, target: THREE.Box3) {
  const skinned = mesh as THREE.SkinnedMesh;
  const instanced = mesh as THREE.InstancedMesh;
  if (skinned.isSkinnedMesh) {
    const entry = configuredMeshes.get(skinned);
    if (entry) {
      skinned.computeBoundingSphere();
      target.copy(entry.box);
    } else {
      skinned.computeBoundingBox();
      target.copy(skinned.boundingBox!);
    }
  } else if (instanced.isInstancedMesh) {
    instanced.computeBoundingBox();
    target.copy(instanced.boundingBox!);
  } else {
    if (mesh.geometry.boundingBox === null) mesh.geometry.computeBoundingBox();
    target.copy(mesh.geometry.boundingBox!);
  }
  return target.applyMatrix4(mesh.matrixWorld);
}
