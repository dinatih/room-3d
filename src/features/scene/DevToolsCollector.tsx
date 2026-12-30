/**
 * DevToolsCollector.tsx — collecte les stats Three.js depuis le Canvas.
 * Placer dans <Canvas>. Expose devState.refreshScene et devState.logDiagnostics.
 */
import { useEffect, useRef } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { devState, type TopObjectStat } from './devState';
import { drawFps } from './DevToolsOverlay';
import { isAppIdle } from './idleState';
import { appLog } from '@features/ui/AppConsole';

const FPS_SAMPLES = 80;

/**
 * Trouve l'entité / ancêtre de plus haut niveau pour identifier clairement le composant.
 */
export function resolveEntityKey(obj: THREE.Object3D, rootScene?: THREE.Scene): string {
  let cur: THREE.Object3D | null = obj;
  let semanticAncestor = '';
  let anyAncestor = '';

  while (cur && cur !== rootScene) {
    // 1. Label dans pieMenu (défini par convention sur les items interactifs et portes)
    const label = cur.userData?.pieMenu?.label as string | undefined;
    if (label) return label;

    // 2. Nom explicite via itemName ou name dans userData
    const itemName = (cur.userData?.itemName || cur.userData?.name) as string | undefined;
    if (itemName && !itemName.match(/^(Scene|Group|Scene3D)$/i)) return itemName;

    // 3. gltfPath ou item ID
    const gltfPath = (cur.userData?.gltfPath || cur.userData?.glb) as string | undefined;
    if (gltfPath) {
      const fn = gltfPath.split('/').pop()?.replace(/\.glb$/i, '');
      if (fn && fn !== 'Scene') return fn;
    }

    // 4. Nom d'objet ancêtre non générique
    if (cur.name && cur.name !== 'Scene' && cur.name !== 'Scene3D') {
      if (!anyAncestor && !cur.name.match(/^(Group|primitive|Scene)$/i)) {
        anyAncestor = cur.name;
      }
      if (!cur.name.match(/^(Group|primitive|default|Scene|\d+|polySurface\d*|Mesh\d*|Node\d*|Cube\d*|Object_\d+)$/i)) {
        semanticAncestor = cur.name;
      }
    }

    cur = cur.parent;
  }

  // 1. Meilleur nom sémantique d'un composant parent
  if (semanticAncestor) return semanticAncestor;

  // 2. Nom du matériau Three.js
  const mat = (obj as THREE.Mesh).material;
  if (mat) {
    const matName = Array.isArray(mat) ? mat[0]?.name : mat.name;
    if (matName && matName.trim() !== '') {
      return `Mat: ${matName}`;
    }
  }

  // 3. Nom d'ancêtre / sous-groupe même générique (ex: Object_7, Parachute, etc.)
  if (anyAncestor) return anyAncestor;

  // 4. Nom direct du maillage ou géométrie
  if (obj.name && obj.name.trim() !== '') return obj.name;
  if ((obj as THREE.Mesh).geometry?.name) return (obj as THREE.Mesh).geometry.name;

  return (obj as any).isInstancedMesh ? 'Instanced Mesh' : 'Mesh 3D';
}

function isVisibleInHierarchy(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

export function DevToolsCollector() {
  const { gl, scene } = useThree();
  const lastFrameTime = useRef(performance.now());
  const lowFpsCount = useRef(0);
  const lastAutoDiagTime = useRef(0);

  useEffect(() => {
    devState.fpsSamples = [];
    devState.frameMsSamples = [];
    lastFrameTime.current = performance.now();
    (window as any).__DEV_STATE__ = devState;
    (window as any).__THREE_SCENE__ = scene;
    (window as any).__THREE_GL__ = gl;
    const refreshScene = () => {
      let meshes = 0, instances = 0, lights = 0, verts = 0, tris = 0;
      const objectStats = new Map<string, { meshes: number; instances: number; tris: number; verts: number }>();
      const materialStats = new Map<string, { materials: Set<THREE.Material>; meshes: number }>();
      const allUniqueMaterials = new Set<THREE.Material>();

      scene.traverse(obj => {
        const renderable = obj as any;
        if (renderable.material) {
          const mats: THREE.Material[] = Array.isArray(renderable.material) ? renderable.material : [renderable.material];
          const key = resolveEntityKey(obj, scene);
          const matGroup = materialStats.get(key) ?? { materials: new Set(), meshes: 0 };
          matGroup.meshes += 1;
          for (const mat of mats) {
            allUniqueMaterials.add(mat);
            matGroup.materials.add(mat);
          }
          materialStats.set(key, matGroup);
        }
        const m = obj as THREE.Mesh;
        if (!m.isMesh) {
          if ((obj as THREE.Light).isLight) lights++;
          return;
        }

        // Ignore hidden meshes (originals before merge, toggled off, or under a hidden ancestor)
        if (!isVisibleInHierarchy(m)) return;

        const isInst = (obj as THREE.InstancedMesh).isInstancedMesh;
        const instCount = isInst ? (obj as THREE.InstancedMesh).count : 1;

        if (isInst) instances++;
        else meshes++;

        let objVerts = 0;
        let objTris = 0;

        if (m.geometry) {
          const pos = m.geometry.attributes?.position;
          if (pos) {
            const count = m.geometry.index ? m.geometry.index.count : pos.count;
            const t = count / 3;
            objVerts = pos.count * instCount;
            objTris = t * instCount;
            verts += objVerts;
            tris  += objTris;
          }
        }

        const key = resolveEntityKey(obj, scene);
        const existing = objectStats.get(key) ?? { meshes: 0, instances: 0, tris: 0, verts: 0 };
        if (isInst) existing.instances += instCount;
        else existing.meshes += 1;
        existing.tris += objTris;
        existing.verts += objVerts;
        objectStats.set(key, existing);
      });

      devState.meshes    = meshes;
      devState.instances = instances;
      devState.lights    = lights;
      devState.verts     = Math.round(verts);
      devState.tris      = Math.round(tris);
      devState.materials = allUniqueMaterials.size;
      devState.programs  = (gl as any).info?.programs?.length ?? 0;
      devState.topMaterials = Array.from(materialStats.entries())
        .map(([source, s]) => ({ source, materials: s.materials.size, meshes: s.meshes }))
        .sort((a, b) => b.materials - a.materials);

      const topObjectsList: TopObjectStat[] = Array.from(objectStats.entries()).map(([name, s]) => ({
        name,
        tris: Math.round(s.tris),
        verts: Math.round(s.verts),
        meshes: s.meshes,
        instances: s.instances,
      }));

      devState.topObjects = topObjectsList.sort((a, b) => b.tris - a.tris);
      devState.topMeshes  = [...topObjectsList]
        .sort((a, b) => (b.meshes + b.instances) - (a.meshes + a.instances))
        .map(o => [o.name, o.meshes + o.instances]);

      devState.onUpdate?.();
    };
    devState.refreshScene = refreshScene;

    const logDiagnostics = () => {
      refreshScene();

      const samples = devState.fpsSamples;
      const curFps = samples.length ? samples[samples.length - 1] : 0;
      const dc = devState.drawCalls;
      const trisK = (devState.triangles / 1000).toFixed(1);

      const topTris = devState.topObjects.slice(0, 3);
      const topSummary = topTris.map(t => `${t.name}: ${(t.tris / 1000).toFixed(1)}k`).join(', ');

      appLog('perf', `🔍 Perf : ${curFps} FPS | ${dc} DC | ${trisK}k tris [${topSummary}]`);
      const topMatSummary = devState.topMaterials.slice(0, 3).map(m => `${m.source}: ${m.materials} mat`).join(', ');
      appLog('perf', `🎨 Matériaux : ${devState.materials} (${devState.programs} shaders GPU) [${topMatSummary}]`);

      // Affichage détaillé dans la console développeur du navigateur
      console.group('%c[PERF DIAGNOSTIC] Analyse de la scène 3D', 'color: #ffaa00; font-weight: bold; font-size: 12px;');
      console.log(`FPS: ${curFps} | Draw calls: ${dc} | Triangles rendus: ${devState.triangles}`);
      console.log(`Matériaux uniques : ${devState.materials} | Programmes shaders GPU : ${devState.programs}`);
      console.table(devState.topObjects);
      console.group('%cTop ressources créatrices de matériaux', 'color: #38bdf8; font-weight: bold;');
      console.table(devState.topMaterials);
      console.groupEnd();
      console.groupEnd();
    };

    devState.logDiagnostics = logDiagnostics;
    refreshScene();

    // Auto-refresh stats every 4s only if DevTools panel is open
    const id = setInterval(() => {
      if (devState.onUpdate) {
        devState.refreshScene?.();
      }
    }, 4000);
    gl.info.autoReset = false;
    return () => {
      if (devState.refreshScene === refreshScene) devState.refreshScene = null;
      if (devState.logDiagnostics === logDiagnostics) devState.logDiagnostics = null;
      clearInterval(id);
      gl.info.autoReset = true;
      if ((window as any).__THREE_SCENE__ === scene) delete (window as any).__THREE_SCENE__;
      if ((window as any).__THREE_GL__ === gl) delete (window as any).__THREE_GL__;
    };
  }, [scene, gl]);

  useFrame(() => {
    if (isAppIdle()) {
      lastFrameTime.current = performance.now();
      gl.info.reset();
      devState.drawCalls = 0;
      devState.triangles = 0;
      return;
    }

    // Renderer stats — mis à jour dans devState à chaque frame (pas de React)
    // autoReset étant false, info.render accumule toutes les passes (réflecteurs miroirs + caméra principale + ombres)
    const info = gl.info;
    devState.drawCalls  = info.render.calls;
    devState.triangles  = info.render.triangles;
    devState.geometries = info.memory.geometries;
    devState.textures   = info.memory.textures;
    info.reset();

    // FPS — temps entre deux frames rendus
    const now = performance.now();
    const dt  = now - lastFrameTime.current;
    lastFrameTime.current = now;
    const fps = Math.round(1000 / dt);
    devState.fpsSamples.push(fps);
    devState.frameMsSamples.push(dt);
    if (devState.fpsSamples.length > FPS_SAMPLES) devState.fpsSamples.shift();
    if (devState.frameMsSamples.length > FPS_SAMPLES) devState.frameMsSamples.shift();

    // Détection de chute de FPS (< 12 FPS persistant) uniquement lorsque le panneau DevTools est ouvert
    if (devState.onUpdate && fps < 12) {
      lowFpsCount.current += 1;
      if (lowFpsCount.current > 40 && now - lastAutoDiagTime.current > 15000) {
        lastAutoDiagTime.current = now;
        lowFpsCount.current = 0;
        devState.logDiagnostics?.();
      }
    } else {
      lowFpsCount.current = Math.max(0, lowFpsCount.current - 1);
    }

    // Dessiner le graphe à chaque frame pour un défilement fluide.
    if (devState.fpsCanvas && devState.fpsSamples.length > 0) {
      drawFps(devState.fpsCanvas, devState.fpsSamples);
    }

    // Throttle React updates to 4fps (250ms) only when DevTools panel is open
    if (devState.onUpdate && (now - (devState as any).lastReactUpdate > 250 || !(devState as any).lastReactUpdate)) {
      (devState as any).lastReactUpdate = now;
      devState.onUpdate();
    }
  });

  return null;
}

