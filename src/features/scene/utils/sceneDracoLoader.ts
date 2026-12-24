import type { BufferGeometry } from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { DRACOLoader as DreiDRACOLoader, type GLTFLoader } from 'three-stdlib';

type DecodeDracoFile = (
  buffer: ArrayBuffer,
  onLoad: (geometry: BufferGeometry) => void,
  attributes: Record<string, number>,
  types: Record<string, string>,
  colorSpace: string,
  onError: (error: unknown) => void,
) => Promise<void>;

let decoder: (DRACOLoader & { decodeDracoFile: DecodeDracoFile }) | undefined;
let activeDecodes = 0;
let disposeTimer: ReturnType<typeof setTimeout> | undefined;

function getDecoder() {
  if (disposeTimer !== undefined) {
    clearTimeout(disposeTimer);
    disposeTimer = undefined;
  }
  return decoder ??= new DRACOLoader().setDecoderPath('/draco/') as NonNullable<typeof decoder>;
}

// useGLTF keeps its loader cached. Keep the decoder pool briefly across sequential loads, then dispose when idle.
const draco = Object.assign(new DreiDRACOLoader(), {
  preload() {
    getDecoder().preload();
    return this;
  },
  decodeDracoFile(...args: Parameters<DecodeDracoFile>) {
    const activeDecoder = getDecoder();
    activeDecodes++;
    return activeDecoder.decodeDracoFile(...args).finally(() => {
      if (--activeDecodes === 0) {
        disposeTimer = setTimeout(() => {
          disposeTimer = undefined;
          if (activeDecodes === 0 && decoder) {
            decoder.dispose();
            decoder = undefined;
          }
        }, 8000);
      }
    });
  },
});

export function configureSceneDraco(loader: GLTFLoader) {
  loader.setDRACOLoader(draco);
}
