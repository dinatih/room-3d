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

// useGLTF keeps its loader cached. Keep the decoder pool only while it has work.
const draco = Object.assign(new DreiDRACOLoader(), {
  decodeDracoFile(...args: Parameters<DecodeDracoFile>) {
    decoder ??= new DRACOLoader().setDecoderPath('/draco/') as NonNullable<typeof decoder>;
    activeDecodes++;
    return decoder.decodeDracoFile(...args).finally(() => {
      if (--activeDecodes === 0) {
        decoder?.dispose();
        decoder = undefined;
      }
    });
  },
});

export function configureSceneDraco(loader: GLTFLoader) {
  loader.setDRACOLoader(draco);
}
