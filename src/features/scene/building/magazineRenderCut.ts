import * as THREE from 'three';
import { clipGeometryWorldY, isMagazineCutObject, MAGAZINE_CUT_HEIGHT } from '../photo/clipGeometryY';
import { WALL_H } from '../wallData';

const cutAttributes = new Set(['position', 'normal', 'uv']);

function canCutGeometry(mesh: THREE.Mesh, materials: THREE.Material[]) {
  const { attributes, morphAttributes, drawRange } = mesh.geometry;
  return mesh.type === 'Mesh'
    && !(mesh as THREE.InstancedMesh).isInstancedMesh
    && !(mesh as THREE.BatchedMesh).isBatchedMesh
    && Boolean(attributes.position)
    && Object.keys(attributes).every(name => cutAttributes.has(name))
    && Object.keys(morphAttributes).length === 0
    && drawRange.start === 0 && drawRange.count === Infinity
    && !materials.some(material => 'wireframe' in material && material.wireframe);
}

export function applyMagazineRenderCut(scene: THREE.Scene, gl: THREE.WebGLRenderer, plane: THREE.Plane, settled: boolean) {
  const originalClipping = gl.localClippingEnabled;
  const restoreMeshes: (() => void)[] = [];
  const bounds = new THREE.Box3();
  let fullHeight = WALL_H;

  const restore = () => {
    for (const restoreMesh of restoreMeshes.splice(0).reverse()) restoreMesh();
    gl.localClippingEnabled = originalClipping;
    gl.shadowMap.needsUpdate = true;
  };

  scene.updateMatrixWorld(true);
  try {
    scene.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || !isMagazineCutObject(mesh)) return;
      const instanced = Boolean((mesh as THREE.InstancedMesh).isInstancedMesh);
      bounds.setFromObject(mesh);
      // The shutter can reveal more instances after the cut has settled.
      if (!instanced && bounds.max.y <= MAGAZINE_CUT_HEIGHT + 0.5) return;
      fullHeight = Math.max(fullHeight, bounds.max.y);

      const originalMaterial = mesh.material;
      const materials = Array.isArray(originalMaterial) ? originalMaterial : [originalMaterial];
      if (settled && canCutGeometry(mesh, materials)) {
        const originalGeometry = mesh.geometry;
        const cut = clipGeometryWorldY(mesh, MAGAZINE_CUT_HEIGHT);
        if (cut) {
          mesh.geometry = cut;
          restoreMeshes.push(() => {
            if (mesh.geometry === cut) mesh.geometry = originalGeometry;
            cut.dispose();
          });
          return;
        }
        if (mesh.children.length === 0) {
          mesh.visible = false;
          restoreMeshes.push(() => { mesh.visible = true; });
          return;
        }
      }

      const clippedMaterials = materials.map(material => {
        const clone = material.clone();
        clone.onBeforeCompile = material.onBeforeCompile;
        clone.customProgramCacheKey = material.customProgramCacheKey;
        clone.clippingPlanes = [plane];
        clone.clipShadows = true;
        return clone;
      });
      const clippedMaterial = Array.isArray(originalMaterial) ? clippedMaterials : clippedMaterials[0];
      mesh.material = clippedMaterial;
      gl.localClippingEnabled = true;
      restoreMeshes.push(() => {
        if (mesh.material === clippedMaterial) mesh.material = originalMaterial;
        clippedMaterials.forEach(material => material.dispose());
      });
    });
  } catch (error) {
    restore();
    throw error;
  }

  gl.shadowMap.needsUpdate = true;
  return { fullHeight, restore };
}
