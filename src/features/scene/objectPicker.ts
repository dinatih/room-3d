import * as THREE from 'three';

export interface PickTarget {
  label: string;
  actionIds: string[];
}

export interface ObjectPicker {
  pick: (
    scene: THREE.Scene,
    camera: THREE.Camera,
    clientX: number,
    clientY: number,
    rect: DOMRect,
    layerMask: number,
    resolveRootAction: (obj: THREE.Object3D) => PickTarget | null,
  ) => PickTarget | null;
  pickAsync: (
    scene: THREE.Scene,
    camera: THREE.Camera,
    clientX: number,
    clientY: number,
    rect: DOMRect,
    layerMask: number,
    resolveRootAction: (obj: THREE.Object3D) => PickTarget | null,
    onResult: (target: PickTarget | null) => void,
  ) => boolean;
  dispose: () => void;
}

function isSingleMaterialTransparent(m: THREE.Material | undefined): boolean {
  if (!m || !m.visible) return true;
  if (m.transparent && m.opacity < 0.3) return true;
  return (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial === true && (m as THREE.MeshPhysicalMaterial).transmission > 0;
}

function isMeshTransparent(mesh: THREE.Mesh): boolean {
  const mat = mesh.material;
  return Array.isArray(mat) ? mat.every(isSingleMaterialTransparent) : isSingleMaterialTransparent(mat);
}

function shouldHideObject(obj: THREE.Object3D): boolean {
  const data = obj.userData;
  if (data?.brickType === 'ceiling' || data?.brickType === 'ground') return true;
  if (data?.isHelper || obj.name?.includes('helper') || obj.name?.includes('Helper')) return true;
  const anyObj = obj as unknown as { isLine?: boolean; isSprite?: boolean; isPoints?: boolean; isText?: boolean; _derivedMaterial?: unknown; _baseMaterial?: unknown; text?: unknown };
  if (anyObj.isLine || anyObj.isSprite || anyObj.isPoints || anyObj.isText) return true;
  // Skip troika-three-text / derived-material meshes whose material getter mutates internal listeners.
  return '_derivedMaterial' in obj || '_baseMaterial' in obj || typeof anyObj.text === 'string';
}

/**
 * 1×1 GPU ID Picker (Sims 4 style):
 * Renders a single-pixel frustum directly under the cursor with flat RGB ID colors
 * for interactive roots and black (0) for opaque occluders (walls, doors, furniture).
 * - Zero CPU triangle raycasting.
 * - Zero CPU skinning for animated SkinnedMesh characters.
 * - Exact hardware depth occlusion across walls, doors, furniture and Sims.
 */
export function createObjectPicker(gl: THREE.WebGLRenderer): ObjectPicker {
  const syncTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  const asyncTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  const syncPixel = new Uint8Array(4);
  const asyncPixel = new Uint8Array(4);
  const perspCamera = new THREE.PerspectiveCamera();
  const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  const pickFrustum = new THREE.Frustum();
  const projScreenMatrix = new THREE.Matrix4();
  const clearColorTmp = new THREE.Color();
  const occluderMaterials = {
    [THREE.FrontSide]: new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.FrontSide, fog: false, toneMapped: false }),
    [THREE.BackSide]: new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, fog: false, toneMapped: false }),
    [THREE.DoubleSide]: new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, fog: false, toneMapped: false }),
  };
  const invisibleMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, fog: false, toneMapped: false });
  const materialCache = new Map<number, THREE.MeshBasicMaterial>();
  const savedMaterials: Array<{ mesh: THREE.Mesh; material: THREE.Material | THREE.Material[]; instanceColor: THREE.InstancedBufferAttribute | null }> = [];
  const savedVisibility: Array<{ obj: THREE.Object3D; visible: boolean }> = [];
  const multiMatPool: THREE.Material[][] = [];
  let multiMatPoolIndex = 0;
  const idToAction: Array<PickTarget | null> = [null];
  const rootActionCache = new Map<THREE.Object3D, number>();
  let hasInteractiveCandidate = false;
  let asyncInFlight = false;
  let disposed = false;

  function rentMaterialArray(length: number): THREE.Material[] {
    let arr = multiMatPool[multiMatPoolIndex++];
    if (!arr) {
      arr = new Array<THREE.Material>(length);
      multiMatPool.push(arr);
    } else {
      arr.length = length;
    }
    return arr;
  }

  function getIdMaterial(id: number, side: THREE.Side): THREE.MeshBasicMaterial {
    const key = (id << 2) | side;
    let mat = materialCache.get(key);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        side,
        fog: false,
        toneMapped: false,
      });
      // Write raw integer ID bytes without sRGB conversion.
      mat.color.setRGB(((id >> 16) & 255) / 255, ((id >> 8) & 255) / 255, (id & 255) / 255, THREE.LinearSRGBColorSpace);
      materialCache.set(key, mat);
    }
    return mat;
  }

  function prepareSubtree(
    obj: THREE.Object3D,
    inheritedId: number,
    layerMask: number,
    resolveRootAction: (obj: THREE.Object3D) => PickTarget | null,
  ): void {
    if (!obj.visible) return;
    if (shouldHideObject(obj)) {
      savedVisibility.push({ obj, visible: true });
      obj.visible = false;
      return;
    }

    let currentId = inheritedId;
    if (obj.userData?.pieMenu) {
      const action = resolveRootAction(obj);
      if (action) {
        const cached = rootActionCache.get(obj);
        if (cached !== undefined) {
          currentId = cached;
        } else {
          currentId = idToAction.length;
          idToAction.push(action);
          rootActionCache.set(obj, currentId);
        }
      }
    }

    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      if ((mesh.layers.mask & layerMask) === 0) return;
      if (!mesh.userData?.isHoverProxy && isMeshTransparent(mesh)) {
        savedVisibility.push({ obj: mesh, visible: true });
        mesh.visible = false;
        return;
      }
      const instanced = mesh as THREE.InstancedMesh;
      // Skip swapping materials on meshes outside the 1x1 pick frustum.
      if (mesh.frustumCulled && !instanced.isInstancedMesh && !pickFrustum.intersectsObject(mesh)) {
        if (mesh.children.length === 0) {
          savedVisibility.push({ obj: mesh, visible: true });
          mesh.visible = false;
          return;
        }
      }
      if (currentId > 0) hasInteractiveCandidate = true;
      savedMaterials.push({
        mesh,
        material: mesh.material,
        instanceColor: instanced.isInstancedMesh ? instanced.instanceColor : null,
      });
      const originalMaterial = mesh.material;
      if (Array.isArray(originalMaterial)) {
        const mapped = rentMaterialArray(originalMaterial.length);
        for (let i = 0; i < originalMaterial.length; i++) {
          const m = originalMaterial[i];
          mapped[i] = !mesh.userData?.isHoverProxy && isSingleMaterialTransparent(m)
            ? invisibleMaterial
            : (currentId > 0 ? getIdMaterial(currentId, m.side) : occluderMaterials[m.side]);
        }
        mesh.material = mapped;
      } else {
        const side = originalMaterial?.side ?? THREE.FrontSide;
        mesh.material = currentId > 0 ? getIdMaterial(currentId, side) : occluderMaterials[side];
      }
      if (instanced.isInstancedMesh && instanced.instanceColor) {
        instanced.instanceColor = null;
      }
      // A Mesh itself rarely has interactive child meshes, but traverse children if any.
    }

    const children = obj.children;
    for (let i = 0; i < children.length; i++) {
      prepareSubtree(children[i], currentId, layerMask, resolveRootAction);
    }
  }

  function setupPickCamera(camera: THREE.Camera, width: number, height: number, px: number, py: number, layerMask: number): THREE.Camera {
    let pickCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const src = camera as THREE.PerspectiveCamera;
      perspCamera.fov = src.fov;
      perspCamera.aspect = src.aspect;
      perspCamera.near = src.near;
      perspCamera.far = src.far;
      perspCamera.zoom = src.zoom;
      pickCamera = perspCamera;
    } else {
      const src = camera as THREE.OrthographicCamera;
      orthoCamera.left = src.left;
      orthoCamera.right = src.right;
      orthoCamera.top = src.top;
      orthoCamera.bottom = src.bottom;
      orthoCamera.near = src.near;
      orthoCamera.far = src.far;
      orthoCamera.zoom = src.zoom;
      pickCamera = orthoCamera;
    }
    pickCamera.layers.mask = layerMask;
    pickCamera.position.copy(camera.position);
    pickCamera.quaternion.copy(camera.quaternion);
    pickCamera.scale.copy(camera.scale);
    pickCamera.matrixWorld.copy(camera.matrixWorld);
    pickCamera.matrixWorldInverse.copy(camera.matrixWorldInverse);
    pickCamera.setViewOffset(width, height, px, py, 1, 1);
    pickCamera.updateProjectionMatrix();
    return pickCamera;
  }

  function decodePixel(data: Uint8Array, lookup: Array<PickTarget | null>): PickTarget | null {
    if (data[3] === 0) return null;
    const id = (data[0] << 16) | (data[1] << 8) | data[2];
    return id > 0 && id < lookup.length ? lookup[id] : null;
  }

  function renderAndRead<T>(
    target: THREE.WebGLRenderTarget,
    scene: THREE.Scene,
    camera: THREE.Camera,
    clientX: number,
    clientY: number,
    rect: DOMRect,
    layerMask: number,
    resolveRootAction: (obj: THREE.Object3D) => PickTarget | null,
    skipMatrixUpdate: boolean,
    read: () => T,
    empty: T,
  ): T {
    if (gl.xr.isPresenting || rect.width <= 0 || rect.height <= 0 || !scene.visible) return empty;
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    if (px < 0 || py < 0 || px >= rect.width || py >= rect.height) return empty;

    idToAction.length = 1;
    rootActionCache.clear();
    savedMaterials.length = 0;
    savedVisibility.length = 0;
    multiMatPoolIndex = 0;
    hasInteractiveCandidate = false;

    const prevTarget = gl.getRenderTarget();
    const prevShadowAutoUpdate = gl.shadowMap.autoUpdate;
    const prevToneMapping = gl.toneMapping;
    const prevAutoClear = gl.autoClear;
    const prevScissorTest = gl.getScissorTest();
    const prevXrEnabled = gl.xr.enabled;
    const prevClearAlpha = gl.getClearAlpha();
    gl.getClearColor(clearColorTmp);
    const prevBackground = scene.background;
    const prevFog = scene.fog;
    const prevOverride = scene.overrideMaterial;
    const prevMatrixWorldAutoUpdate = scene.matrixWorldAutoUpdate;
    const prevSuppressReflections = scene.userData._suppressReflections;

    try {
      const pickCamera = setupPickCamera(camera, rect.width, rect.height, px, py, layerMask);
      projScreenMatrix.multiplyMatrices(pickCamera.projectionMatrix, pickCamera.matrixWorldInverse);
      pickFrustum.setFromProjectionMatrix(projScreenMatrix);
      prepareSubtree(scene, 0, layerMask, resolveRootAction);
      if (!hasInteractiveCandidate) return empty;

      scene.background = null;
      scene.fog = null;
      scene.overrideMaterial = null;
      scene.userData._suppressReflections = true;
      if (skipMatrixUpdate) scene.matrixWorldAutoUpdate = false;
      gl.xr.enabled = false;
      gl.shadowMap.autoUpdate = false;
      gl.toneMapping = THREE.NoToneMapping;
      gl.autoClear = true;
      gl.setScissorTest(false);
      gl.setRenderTarget(target);
      gl.setClearColor(0x000000, 1);
      gl.clear();
      gl.render(scene, pickCamera);
      return read();
    } finally {
      for (let i = savedMaterials.length - 1; i >= 0; i--) {
        const entry = savedMaterials[i];
        entry.mesh.material = entry.material;
        if (entry.instanceColor !== null) {
          (entry.mesh as THREE.InstancedMesh).instanceColor = entry.instanceColor;
        }
      }
      for (let i = savedVisibility.length - 1; i >= 0; i--) {
        savedVisibility[i].obj.visible = savedVisibility[i].visible;
      }
      savedMaterials.length = 0;
      savedVisibility.length = 0;
      scene.background = prevBackground;
      scene.fog = prevFog;
      scene.overrideMaterial = prevOverride;
      scene.matrixWorldAutoUpdate = prevMatrixWorldAutoUpdate;
      scene.userData._suppressReflections = prevSuppressReflections;
      gl.xr.enabled = prevXrEnabled;
      gl.shadowMap.autoUpdate = prevShadowAutoUpdate;
      gl.toneMapping = prevToneMapping;
      gl.autoClear = prevAutoClear;
      gl.setScissorTest(prevScissorTest);
      gl.setClearColor(clearColorTmp, prevClearAlpha);
      gl.setRenderTarget(prevTarget);
    }
  }

  function pick(
    scene: THREE.Scene,
    camera: THREE.Camera,
    clientX: number,
    clientY: number,
    rect: DOMRect,
    layerMask: number,
    resolveRootAction: (obj: THREE.Object3D) => PickTarget | null,
  ): PickTarget | null {
    return renderAndRead(
      syncTarget, scene, camera, clientX, clientY, rect, layerMask, resolveRootAction, false,
      () => {
        gl.readRenderTargetPixels(syncTarget, 0, 0, 1, 1, syncPixel);
        return decodePixel(syncPixel, idToAction);
      },
      null,
    );
  }

  function pickAsync(
    scene: THREE.Scene,
    camera: THREE.Camera,
    clientX: number,
    clientY: number,
    rect: DOMRect,
    layerMask: number,
    resolveRootAction: (obj: THREE.Object3D) => PickTarget | null,
    onResult: (target: PickTarget | null) => void,
  ): boolean {
    if (asyncInFlight || disposed) return false;
    let started = false;
    renderAndRead(
      asyncTarget, scene, camera, clientX, clientY, rect, layerMask, resolveRootAction, true,
      () => {
        started = true;
        asyncInFlight = true;
        const lookup = idToAction.slice();
        void gl.readRenderTargetPixelsAsync(asyncTarget, 0, 0, 1, 1, asyncPixel)
          .then(data => {
            if (!disposed) onResult(decodePixel(data as Uint8Array, lookup));
          })
          .finally(() => {
            asyncInFlight = false;
          });
      },
      undefined,
    );
    if (!started && !disposed) onResult(null);
    return true;
  }

  function dispose(): void {
    disposed = true;
    syncTarget.dispose();
    asyncTarget.dispose();
    invisibleMaterial.dispose();
    occluderMaterials[THREE.FrontSide].dispose();
    occluderMaterials[THREE.BackSide].dispose();
    occluderMaterials[THREE.DoubleSide].dispose();
    for (const mat of materialCache.values()) mat.dispose();
    materialCache.clear();
  }

  return { pick, pickAsync, dispose };
}
