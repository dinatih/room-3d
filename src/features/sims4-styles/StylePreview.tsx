import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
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
const INITIAL_CAMERA = { position: [...VIEWS.front.position] as [number, number, number], fov: 34, near: 1, far: 1000 };
type View = keyof typeof VIEWS;

function PreviewFrame({ surface }: { surface: RefObject<HTMLCanvasElement | null> }) {
  const buffer = useRef<{ image: ImageData; pixels: Uint8Array<ArrayBuffer> } | null>(null);

  // Chrome's Vulkan compositor can display an empty WebGL canvas even when the framebuffer
  // contains the Sim. Present the on-demand render through a Canvas 2D surface.
  useFrame(({ gl, scene, camera }) => {
    const source = gl.getContext();
    const canvas = surface.current;
    if (!canvas || source.isContextLost()) return;

    const destination = canvas.getContext('2d', { willReadFrequently: true });
    if (!destination) throw new Error('Surface d’affichage de l’aperçu indisponible');
    const { drawingBufferWidth: width, drawingBufferHeight: height } = source;
    if (!buffer.current || canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      const image = destination.createImageData(width, height);
      buffer.current = { image, pixels: new Uint8Array(image.data.buffer) };
    }

    gl.render(scene, camera);
    const { image, pixels } = buffer.current;
    source.readPixels(0, 0, width, height, source.RGBA, source.UNSIGNED_BYTE, pixels);
    destination.putImageData(image, 0, 0);
  }, 1);

  return null;
}

function Camera({ view, revision, onContextLoss }: { view: View; revision: number; onContextLoss: (lost: boolean) => void }) {
  const controls = useRef<OrbitControlsType>(null);
  const { camera, gl, invalidate, size } = useThree();
  const aspect = size.width / size.height;
  useLayoutEffect(() => {
    const { position: [x, y, z], target: [targetX, targetY, targetZ] } = VIEWS[view];
    camera.position.set(x, y, z);
    // Keep the entire figure in frame on a narrow phone.
    if (aspect < 0.65 && Number.isFinite(aspect) && aspect > 0) {
      camera.position.x *= 0.65 / aspect;
      camera.position.z *= 0.65 / aspect;
    }
    camera.lookAt(targetX, targetY, targetZ);
    controls.current?.target.set(targetX, targetY, targetZ);
    controls.current?.update();
    invalidate();
  }, [aspect, camera, invalidate, revision, view]);

  useEffect(() => {
    const canvas = gl.domElement;
    const lost = () => onContextLoss(true);
    const restored = () => {
      onContextLoss(false);
      invalidate();
    };
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') invalidate();
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [gl, invalidate, onContextLoss]);

  return <OrbitControls key={revision} ref={controls} enablePan enableDamping={false} minDistance={60} maxDistance={650} />;
}

class PreviewErrorBoundary extends Component<{
  children: ReactNode;
  fallback: (error: Error) => ReactNode;
}, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children;
  }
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
  const surface = useRef<HTMLCanvasElement | null>(null);
  const [camera, setCamera] = useState<{ name: string; view: View; revision: number }>({ name, view: 'front', revision: 0 });
  const [model, setModel] = useState<{ name: string; path: string; scale: number; scene: Group }>();
  const [failure, setFailure] = useState<{ path: string; message: string }>();
  const [contextLost, setContextLost] = useState(false);
  const [rendererRevision, setRendererRevision] = useState(0);
  const [loadRevision, setLoadRevision] = useState(0);
  const error = failure?.path === path ? failure.message : null;
  const loading = model?.path !== path && !error;
  const displayedName = model?.name ?? name;
  const view = camera.name === displayedName ? camera.view : 'front';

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
        else setModel({ name, path, scale, scene });
      } catch (reason) {
        if (!request.signal.aborted) {
          setFailure({ path, message: reason instanceof Error ? reason.message : String(reason) });
        }
      }
    })();
    return () => request.abort();
  }, [loadRevision, name, path, scale]);

  useEffect(() => () => { if (model) disposeScene(model.scene); }, [model]);

  function retryRenderer() {
    setContextLost(false);
    setRendererRevision(current => current + 1);
  }

  return (
    <section id="style-preview" className="style-stage" aria-label={`Aperçu 3D de ${name}`}>
      <div className="style-stage-canvas" aria-busy={loading}>
        {model && <PreviewErrorBoundary key={rendererRevision} fallback={failure => (
          <div className="position-absolute top-50 start-50 translate-middle w-100 px-3 text-center" role="alert">
            <span className="style-stage-feedback">Aperçu WebGL indisponible · {failure.message}</span>
            <button type="button" className="btn btn-sm style-view-button d-block mx-auto mt-2" onClick={retryRenderer}>
              Réessayer l’aperçu
            </button>
          </div>
        )}>
          <Canvas
            frameloop="demand"
            camera={INITIAL_CAMERA}
            dpr={[1, 1.5]}
          >
            <hemisphereLight args={['#fff2fd', '#77658f', 2]} />
            <directionalLight position={[250, 300, 240]} intensity={2.2} />
            <directionalLight position={[-180, 95, 55]} intensity={0.85} color="#c6d3ff" />
            <directionalLight position={[0, 290, -200]} intensity={1.6} color="#eec9ff" />
            <group scale={model.scale} dispose={null}><primitive key={model.path} object={model.scene} /></group>
            <Camera key={model.name} view={view} revision={camera.revision} onContextLoss={setContextLost} />
            <PreviewFrame surface={surface} />
          </Canvas>
          <canvas className="style-stage-screen" ref={surface} aria-hidden="true" />
        </PreviewErrorBoundary>}
      </div>
      <div className="style-stage-header">
        <h2 className="h5 mb-0">{displayedName}</h2>
        <span className="small">Aperçu 3D</span>
      </div>
      <div className="style-stage-footer d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div className="d-flex flex-wrap gap-1" role="group" aria-label="Angle de vue">
          {(Object.keys(VIEWS) as View[]).map(angle => (
            <button type="button" className="btn btn-sm style-view-button" key={angle}
              aria-pressed={view === angle}
              onClick={() => setCamera(current => ({ name: displayedName, view: angle, revision: current.revision + 1 }))}>
              {VIEWS[angle].label}
            </button>
          ))}
        </div>
        <span className="style-stage-hint small">Glisser pour tourner · molette pour zoomer</span>
      </div>
      <div className="style-stage-status" aria-live="polite">
        {contextLost && <div role="alert">
          <span className="style-stage-feedback">Le rendu 3D a été interrompu.</span>
          <button type="button" className="btn btn-sm style-view-button ms-2 pe-auto" onClick={retryRenderer}>
            Réessayer l’aperçu
          </button>
        </div>}
        {!contextLost && loading && <span className="style-stage-feedback" role="status">Essayage de {name}…</span>}
        {!contextLost && error && <div role="alert">
          <span className="style-stage-feedback">Aperçu indisponible · {error}</span>
          <button type="button" className="btn btn-sm style-view-button ms-2 pe-auto"
            onClick={() => setLoadRevision(current => current + 1)}>Réessayer l’essayage</button>
        </div>}
      </div>
    </section>
  );
}
