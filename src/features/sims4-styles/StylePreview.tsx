import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useEffect, useRef, useState } from 'react';
import { Group, Mesh, MeshStandardMaterial, SkinnedMesh, Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { fetchStyle } from './stylesCatalog';

const VIEWS = {
  front: { label: 'Face', position: [0, 100, 355], target: [0, 94, 0] },
  angle: { label: '¾', position: [178, 107, 308], target: [0, 94, 0] },
  back: { label: 'Dos', position: [0, 100, -355], target: [0, 94, 0] },
  portrait: { label: 'Portrait', position: [0, 169, 120], target: [0, 164, 0] },
} as const;

type View = keyof typeof VIEWS;

function Camera({ view, revision }: { view: View; revision: number }) {
  const controls = useRef<OrbitControlsType>(null);
  const { camera, invalidate, size } = useThree();
  const aspect = size.width / size.height;
  useEffect(() => {
    const { position: [x, y, z], target: [targetX, targetY, targetZ] } = VIEWS[view];
    camera.position.set(x, y, z);
    // Keep the entire figure in frame on a narrow phone.
    if (aspect < 0.65 && Number.isFinite(aspect) && aspect > 0) {
      camera.position.x *= 0.65 / aspect;
      camera.position.z *= 0.65 / aspect;
    }
    controls.current?.target.set(targetX, targetY, targetZ);
    controls.current?.update();
    invalidate();
  }, [aspect, camera, invalidate, revision, view]);

  return <OrbitControls ref={controls} enablePan enableDamping={false} minDistance={60} maxDistance={650} />;
}

function disposeScene(scene: Group) {
  const textures = new Set<Texture>();
  scene.traverse(object => {
    if (!(object instanceof Mesh)) return;
    if (object instanceof SkinnedMesh) object.skeleton.dispose();
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material instanceof MeshStandardMaterial && material.map) textures.add(material.map);
      material.dispose();
    }
  });
  for (const texture of textures) texture.dispose();
}

export function StylePreview({ name, path, scale }: { name: string; path: string; scale: number }) {
  const [camera, setCamera] = useState<{ view: View; revision: number }>({ view: 'front', revision: 0 });
  const [model, setModel] = useState<{ path: string; scene: Group }>();
  const [failure, setFailure] = useState<{ path: string; message: string }>();
  const error = failure?.path === path ? failure.message : null;
  const loading = model?.path !== path && !error;

  useEffect(() => {
    const request = new AbortController();
    setFailure(undefined);
    void (async () => {
      try {
        const response = await fetchStyle(path, request.signal);
        const data = await response.arrayBuffer();
        if (request.signal.aborted) return;
        const { scene } = await new GLTFLoader().parseAsync(data, '');
        if (request.signal.aborted) disposeScene(scene);
        else setModel({ path, scene });
      } catch (reason) {
        if (!request.signal.aborted) {
          setFailure({ path, message: reason instanceof Error ? reason.message : String(reason) });
        }
      }
    })();
    return () => request.abort();
  }, [path]);

  useEffect(() => () => { if (model) disposeScene(model.scene); }, [model]);

  return (
    <section id="style-preview" className="style-stage" aria-label={`Aperçu 3D de ${name}`}>
      <div className="style-stage-canvas" aria-busy={loading}>
        {model && <Canvas
          frameloop="demand"
          camera={{ position: [...VIEWS.front.position], fov: 34, near: 1, far: 1000 }}
          dpr={[1, 1.5]}
          fallback={<div className="p-3 text-white">WebGL indisponible sur ce navigateur.</div>}
        >
          <hemisphereLight args={['#fff2fd', '#77658f', 2]} />
          <directionalLight position={[250, 300, 240]} intensity={2.2} />
          <directionalLight position={[-180, 95, 55]} intensity={0.85} color="#c6d3ff" />
          <directionalLight position={[0, 290, -200]} intensity={1.6} color="#eec9ff" />
          <group scale={scale} dispose={null}><primitive object={model.scene} /></group>
          <Camera {...camera} />
        </Canvas>}
      </div>
      <div className="style-stage-header">
        <h2 className="h5 mb-0">{name}</h2>
        <span className="small">Aperçu 3D</span>
      </div>
      <div className="style-stage-footer d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div className="d-flex flex-wrap gap-1" role="group" aria-label="Angle de vue">
          {(Object.keys(VIEWS) as View[]).map(view => (
            <button type="button" className="btn btn-sm style-view-button" key={view}
              aria-pressed={camera.view === view}
              onClick={() => setCamera(current => ({ view, revision: current.revision + 1 }))}>
              {VIEWS[view].label}
            </button>
          ))}
        </div>
        <span className="style-stage-hint small">Glisser pour tourner · molette pour zoomer</span>
      </div>
      <div className="style-stage-status" aria-live="polite">
        {loading && <span className="style-stage-feedback" role="status">Essayage en cours…</span>}
        {error && <span className="style-stage-feedback" role="alert">Aperçu indisponible · {error}</span>}
      </div>
    </section>
  );
}
