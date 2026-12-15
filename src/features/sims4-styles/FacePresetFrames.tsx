import { useFrame, useThree } from '@react-three/fiber';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { OrthographicCamera, Vector4 } from 'three';
import { FACE_PRESETS, withFacePreset } from './facePresets';
import { DEFAULT_FACE_SHAPE, type FaceRegion, type FaceShape } from './faceShape';
import type { prepareStyleFace } from './styleFaceGeometry';

const THUMBNAIL_WIDTH = 144;
const PREVIEW_DELAY_MS = 140;

export function FacePresetFrames({ editor, region, scale, shape, surfaces }: {
  editor: ReturnType<typeof prepareStyleFace>;
  region: FaceRegion;
  scale: number;
  shape: FaceShape;
  surfaces: RefObject<Map<number, HTMLCanvasElement>>;
}) {
  const invalidate = useThree(state => state.invalidate);
  const camera = useRef(new OrthographicCamera());
  const viewport = useRef(new Vector4());
  const batch = useRef<{ index: number; base: FaceShape } | null>(null);
  const baseKey = JSON.stringify(withFacePreset(shape, region, DEFAULT_FACE_SHAPE));

  useLayoutEffect(() => {
    // Let slider edits settle before redrawing the whole row. The main portrait stays live.
    const timer = window.setTimeout(() => {
      batch.current = { index: 0, base: JSON.parse(baseKey) as FaceShape };
      invalidate();
    }, PREVIEW_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      batch.current = null;
    };
  }, [baseKey, editor, invalidate, region]);

  useFrame(({ gl, scene }) => {
    const pending = batch.current;
    if (!pending || gl.getContext().isContextLost()) return;

    const { options } = FACE_PRESETS[region];
    const index = pending.index++;
    const surface = surfaces.current.get(index);
    if (surface) {
      const source = gl.getContext();
      const thumbnailHeight = region === 'face' ? 120 : 82;
      const ratio = Math.min(1, source.drawingBufferWidth / THUMBNAIL_WIDTH, source.drawingBufferHeight / thumbnailHeight);
      const width = Math.floor(ratio * THUMBNAIL_WIDTH);
      const height = Math.floor(ratio * thumbnailHeight);
      if (width > 0 && height > 0) {
        surface.width = width;
        surface.height = height;
        const context = surface.getContext('2d');
        if (!context) throw new Error('Surface de la vignette du visage indisponible');
        const frame = context.createImageData(width, height);
        const crop = editor.crops[region];
        const view = camera.current;
        const halfWidth = crop.width * scale / 2;
        view.left = -halfWidth;
        view.right = halfWidth;
        view.top = halfWidth * height / width;
        view.bottom = -view.top;
        view.position.copy(crop.center).multiplyScalar(scale);
        view.position.z += 60;
        view.updateProjectionMatrix();

        gl.getViewport(viewport.current);
        const pixelRatio = gl.getPixelRatio();
        try {
          editor.apply({ ...pending.base, ...options[index].shape });
          // Use the main renderer's color pipeline. Its next frame paints over this viewport.
          gl.setViewport(0, 0, width / pixelRatio, height / pixelRatio);
          gl.render(scene, view);
          source.readPixels(0, 0, width, height, source.RGBA, source.UNSIGNED_BYTE, new Uint8Array(frame.data.buffer));
          context.putImageData(frame, 0, 0);
        } finally {
          gl.setViewport(viewport.current);
          editor.apply(shape);
        }
      }
    }

    if (pending.index < options.length) invalidate();
    else batch.current = null;
  });

  return null;
}
