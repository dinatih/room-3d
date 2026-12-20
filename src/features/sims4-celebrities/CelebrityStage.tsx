import { useEffect, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { DoubleSide, SRGBColorSpace, TextureLoader, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STUDIO_PREVIEW_GL, StudioPreviewEnvironment } from '../scene/StudioPreviewEnvironment';

export interface CelebrityItem {
  id: string;
  name: string;
  category: 'french' | 'bi_lesbian' | 'international';
  creator: string;
  fileName: string;
  relativePath: string;
  sizeBytes: number;
  sizeMB: number;
  format: 'sims4_full' | 'sims4_tray_only' | 'cc_only' | 'sims2' | 'unknown';
  trayCount: number;
  householdCount: number;
  packageCount: number;
  sims2PackCount: number;
  nestedArchiveCount: number;
  filesTotal: number;
  thumbnail: string | null;
  glbUrl: string | null;
  ccMatched?: number;
  baseMatched?: number;
  ccMissing?: number;
  glbError?: string;
  error: string | null;
}

function GlbModel({ url }: { url: string }) {
  const [scene, setScene] = useState<Object3D | null>(null);
  const { invalidate } = useThree();

  useEffect(() => {
    let active = true;
    setScene(null);
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        if (!active) return;
        setScene(gltf.scene);
        invalidate();
      },
      undefined,
      (err) => console.error(`Échec du chargement GLB "${url}" :`, err),
    );
    return () => { active = false; };
  }, [url, invalidate]);

  if (!scene) return null;
  return <primitive object={scene} />;
}

function PortraitPlane({ url }: { url: string }) {
  const [texture, setTexture] = useState<Texture | null>(null);

  useEffect(() => {
    let active = true;
    let loaded: Texture | null = null;
    new TextureLoader().load(
      url,
      (tex) => {
        tex.colorSpace = SRGBColorSpace;
        if (!active) {
          tex.dispose();
          return;
        }
        loaded = tex;
        setTexture(tex);
      },
      undefined,
      (err) => console.error(`Échec du chargement portrait "${url}" :`, err),
    );
    return () => {
      active = false;
      loaded?.dispose();
    };
  }, [url]);

  if (!texture) return null;
  return (
    <mesh position={[0, 1.0, 0]}>
      <planeGeometry args={[1.15, 1.45]} />
      <meshStandardMaterial map={texture} side={DoubleSide} roughness={0.65} metalness={0.02} />
    </mesh>
  );
}

export function CelebrityStage({
  item,
  hdriId,
}: {
  item: CelebrityItem;
  hdriId: string;
}) {
  return (
    <div
      className="position-relative rounded-4 overflow-hidden border"
      style={{
        height: 'clamp(22rem, 52vh, 34rem)',
        background: 'linear-gradient(180deg, #7aa4cf 0%, #c8d8e8 58%, #5e6a78 100%)',
      }}
    >
      <Canvas
        frameloop="demand"
        dpr={[1, 1.5]}
        camera={{ position: [0, 1.15, 2.7], fov: 38, near: 0.05, far: 100 }}
        gl={STUDIO_PREVIEW_GL}
      >
        <StudioPreviewEnvironment hdriId={hdriId} />
        {/* Subtle neutral studio ground disc so framing matches the Studio */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
          <circleGeometry args={[1.3, 48]} />
          <meshStandardMaterial color="#d8dde4" roughness={0.92} metalness={0.0} transparent opacity={0.35} />
        </mesh>
        {item.glbUrl ? (
          <GlbModel url={item.glbUrl} />
        ) : item.thumbnail ? (
          <PortraitPlane url={item.thumbnail} />
        ) : null}
        <OrbitControls target={[0, 0.95, 0]} enableDamping dampingFactor={0.08} />
      </Canvas>

      <div
        className="position-absolute top-0 start-0 m-3 px-3 py-2 rounded-3 text-white"
        style={{ background: 'rgba(15, 23, 42, 0.56)', backdropFilter: 'blur(6px)' }}
      >
        <div className="fw-semibold">{item.name}</div>
        <div className="small opacity-75">
          {item.creator} · {item.glbUrl ? 'Modèle 3D GLB' : item.thumbnail ? 'Portrait Tray (en attente de conversion GLB)' : 'Pas encore de portrait ni de GLB'}
        </div>
      </div>

      {!item.glbUrl && !item.thumbnail && (
        <div
          className="position-absolute top-50 start-50 translate-middle text-center px-3 py-2 rounded-3 text-white"
          style={{ background: 'rgba(15, 23, 42, 0.62)', backdropFilter: 'blur(6px)' }}
        >
          <i className="bi bi-box fs-3 d-block mb-1" />
          <div className="small fw-medium">Archive {item.format === 'sims2' ? 'Sims 2' : 'Sims 4'} sans miniature lisible</div>
          <div className="small opacity-75">{item.fileName}</div>
        </div>
      )}

      <div
        className="position-absolute bottom-0 end-0 m-3 px-2 py-1 rounded-2 small text-white"
        style={{ background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(6px)' }}
      >
        Environnement Studio (AgX · HDRI)
      </div>
    </div>
  );
}
