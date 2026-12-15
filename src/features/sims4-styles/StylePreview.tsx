import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AnimationMixer, Bone, Group, Mesh, MeshStandardMaterial, SkinnedMesh, Texture, type AnimationClip, type Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { adaptClipToRootScale, computeAurigRootPosScale, loadSims4ReferenceClips } from '../scene/character/sims4AurigRuntime';
import { SIMS4_META_PATH, type Sims4ReferenceMeta } from '../sims4-comparison/sims4Types';
import { fetchStyle } from './stylesCatalog';
import { FacePresetFrames } from './FacePresetFrames';
import type { FaceRegion, FaceShape } from './faceShape';
import { prepareStyleFace } from './styleFaceGeometry';

const VIEWS = {
  front: { label: 'Face', position: [0, 100, 355], target: [0, 94, 0] },
  angle: { label: '¾', position: [178, 107, 308], target: [0, 94, 0] },
  back: { label: 'Dos', position: [0, 100, -355], target: [0, 94, 0] },
  portrait: { label: 'Portrait', position: [0, 4, 55], target: [0, 0, 0] },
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

function Camera({ view, revision, portraitTarget, onContextLoss }: {
  view: View;
  revision: number;
  portraitTarget: Vector3;
  onContextLoss: (lost: boolean) => void;
}) {
  const controls = useRef<OrbitControlsType>(null);
  const { camera, gl, invalidate, size } = useThree();
  const aspect = size.width / size.height;
  useLayoutEffect(() => {
    const { position, target } = VIEWS[view];
    const focus = view === 'portrait' ? portraitTarget.toArray() : target;
    camera.position.fromArray(position);
    // Keep the subject in frame on a narrow phone.
    if (aspect < 0.65 && Number.isFinite(aspect) && aspect > 0) {
      camera.position.x *= 0.65 / aspect;
      camera.position.z *= 0.65 / aspect;
    }
    if (view === 'portrait') camera.position.add(portraitTarget);
    camera.lookAt(focus[0], focus[1], focus[2]);
    controls.current?.target.fromArray(focus);
    controls.current?.update();
    invalidate();
  }, [aspect, camera, invalidate, portraitTarget, revision, view]);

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

  return <OrbitControls key={revision} ref={controls} enablePan enableDamping={false}
    minDistance={view === 'portrait' ? 28 : 60} maxDistance={650} />;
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

function StyleMotion({ model, clip, playing }: { model: Group; clip?: AnimationClip; playing: boolean }) {
  const mixer = useRef<AnimationMixer | null>(null);
  const firstFrame = useRef(true);
  const invalidate = useThree(state => state.invalidate);

  useLayoutEffect(() => {
    if (!clip) return;
    const bones: Bone[] = [];
    model.traverse(object => { if (object instanceof Bone) bones.push(object); });
    const player = new AnimationMixer(model);
    player.clipAction(adaptClipToRootScale(clip, computeAurigRootPosScale(bones))).play();
    player.update(0);
    mixer.current = player;
    invalidate();
    return () => {
      player.stopAllAction();
      player.uncacheRoot(model);
      mixer.current = null;
      invalidate();
    };
  }, [clip, invalidate, model]);

  useLayoutEffect(() => {
    firstFrame.current = true;
    invalidate();
  }, [invalidate, playing]);
  useFrame(({ invalidate }, delta) => {
    if (!playing || !mixer.current) return;
    if (!firstFrame.current) mixer.current.update(delta);
    firstFrame.current = false;
    invalidate();
  });
  return null;
}

function StyleFace({ editor, shape }: { editor: ReturnType<typeof prepareStyleFace>; shape?: FaceShape }) {
  const invalidate = useThree(state => state.invalidate);
  useLayoutEffect(() => {
    if (shape) editor.apply(shape);
    invalidate();
  }, [editor, invalidate, shape]);
  return null;
}

export function StylePreview({ name, path, scale, faceEditing, faceShape, presetRegion, presetSurfaces }: {
  name: string;
  path: string;
  scale: number;
  faceEditing: boolean;
  faceShape: FaceShape;
  presetRegion?: FaceRegion;
  presetSurfaces: RefObject<Map<number, HTMLCanvasElement>>;
}) {
  const surface = useRef<HTMLCanvasElement | null>(null);
  const [camera, setCamera] = useState<{ name: string; faceEditing: boolean; view: View; revision: number }>({
    name, faceEditing, view: faceEditing ? 'portrait' : 'front', revision: 0,
  });
  const [model, setModel] = useState<{
    name: string; path: string; scale: number; scene: Group;
    face: ReturnType<typeof prepareStyleFace>; portraitTarget: Vector3;
  }>();
  const [failure, setFailure] = useState<{ path: string; message: string }>();
  const [contextLost, setContextLost] = useState(false);
  const [rendererRevision, setRendererRevision] = useState(0);
  const [loadRevision, setLoadRevision] = useState(0);
  const [animationList, setAnimationList] = useState<Sims4ReferenceMeta['clips']>([]);
  const [animation, setAnimation] = useState('');
  const [clip, setClip] = useState<AnimationClip>();
  const [playing, setPlaying] = useState(false);
  const [animationError, setAnimationError] = useState('');
  const error = failure?.path === path ? failure.message : null;
  const loading = model?.path !== path && !error;
  const displayedName = model?.name ?? name;
  const view = camera.view;
  if (camera.name !== displayedName || camera.faceEditing !== faceEditing) {
    setCamera({ name: displayedName, faceEditing, view: faceEditing ? 'portrait' : 'front', revision: camera.revision + 1 });
  }

  useEffect(() => {
    const request = new AbortController();
    void fetchStyle(SIMS4_META_PATH, request.signal)
      .then(response => response.json() as Promise<Sims4ReferenceMeta>)
      .then(meta => { if (!request.signal.aborted) setAnimationList(meta.clips); })
      .catch(error => { if (!request.signal.aborted) setAnimationError(String(error)); });
    return () => request.abort();
  }, []);

  useEffect(() => {
    if (!animation) return;
    let active = true;
    void loadSims4ReferenceClips().then(clips => {
      const selected = clips.find(item => item.name === animation);
      if (!selected) throw new Error('Animation introuvable');
      if (active) setClip(selected);
    }).catch(error => { if (active) setAnimationError(String(error)); });
    return () => { active = false; };
  }, [animation]);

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
        else {
          try {
            const face = prepareStyleFace(scene);
            setModel({ name, path, scale, scene, face, portraitTarget: face.target.clone().multiplyScalar(scale) });
          } catch (reason) {
            disposeScene(scene);
            throw reason;
          }
        }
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
    <section id="style-preview" aria-label={`Aperçu 3D de ${name}`}>
      <div className="style-stage">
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
            <StyleFace editor={model.face} shape={model.name === name ? faceShape : undefined} />
            <StyleMotion model={model.scene} clip={faceEditing ? undefined : clip} playing={playing && !contextLost} />
            <Camera key={model.name} view={view} revision={camera.revision}
              portraitTarget={model.portraitTarget} onContextLoss={setContextLost} />
            {presetRegion && model.path === path && !contextLost && (
              <FacePresetFrames editor={model.face} region={presetRegion} scale={model.scale}
                shape={faceShape} surfaces={presetSurfaces} />
            )}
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
              onClick={() => setCamera(current => ({ ...current, view: angle, revision: current.revision + 1 }))}>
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
      </div>
      {!faceEditing && <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
        <label className="visually-hidden" htmlFor="style-animation">Animation</label>
        <select id="style-animation" className="form-select form-select-sm w-auto mw-100"
          value={animation} disabled={!animationList.length}
          onChange={event => {
            const selected = event.target.value;
            setAnimation(selected);
            setClip(undefined);
            setPlaying(Boolean(selected));
            setAnimationError('');
          }}>
          <option value="">Pose fixe</option>
          {animationList.map(item => <option key={item.name} value={item.name}>{item.label}</option>)}
        </select>
        {animation && <button type="button" className="btn btn-sm btn-outline-primary"
          disabled={!clip} onClick={() => setPlaying(current => !current)}>
          {playing ? 'Pause' : 'Lire'}
        </button>}
        {animation && !clip && !animationError && <span className="small" role="status">Chargement de l’animation…</span>}
        {animationError && <span className="small text-danger" role="alert">Animation indisponible · {animationError}</span>}
      </div>}
    </section>
  );
}
