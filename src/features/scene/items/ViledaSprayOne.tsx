import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Group, Quaternion, Vector3 } from 'three';
import { glbLocalBBox } from '../glbUtils';
import { useGLTFClone } from '../useGLTFClone';
import { createStaticGlbItem } from './createStaticGlbItem';

const MODEL_PATH = '/items/vileda-spray-one/ViledaSprayOne.glb';
const HEAD_PARTS = [
  'Thick washable microfibre pad',
  'Red perimeter backing',
  'Graphite pivoting head',
  'Red pad release clip',
  'Clip black fastener',
  'Red scrubbing weave',
  'Swivel axle',
  'Vileda head branding',
];

/** Photo reconstruction; 136.5 cm height, estimated 40 × 14 cm pad. */
export const VILEDA_SPRAY_ONE_SIZE = { width: 40, depth: 14, height: 136.5 };
export const ViledaSprayOne = createStaticGlbItem(MODEL_PATH);

/** Aligns the handle with the native mop frame and swivels the pad at its axle. */
export function HeldViledaSprayOne() {
  const { scene } = useGLTFClone(MODEL_PATH);
  const { model, head, parentRotation, widthAxis, up, levelRotation } = useMemo(() => {
    const model = scene.clone();
    // GLTFLoader sanitizes Object3D.name for animation tracks.
    const headParts = model.children.filter(part => HEAD_PARTS.includes(part.userData.name?.split('.')[0]));
    const axle = headParts.find(part => part.userData.name === 'Swivel axle');
    if (!axle) throw new Error('Vileda Spray One is missing its swivel axle');

    const head = new Group();
    head.position.copy(axle.position);
    for (const part of headParts) {
      part.position.sub(head.position);
      head.add(part);
    }
    model.add(head);
    model.scale.setScalar(100);
    const box = glbLocalBBox(model);
    model.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    return {
      model,
      head,
      parentRotation: new Quaternion(),
      widthAxis: new Vector3(),
      up: new Vector3(0, 1, 0),
      levelRotation: new Quaternion(),
    };
  }, [scene]);

  useFrame(() => {
    model.getWorldQuaternion(parentRotation);
    widthAxis.set(1, 0, 0).applyQuaternion(parentRotation);
    // Keep the pad horizontal while following the heading of the handle.
    levelRotation.setFromAxisAngle(up, Math.atan2(-widthAxis.z, widthAxis.x));
    head.quaternion.copy(parentRotation.invert()).multiply(levelRotation);
  });

  return (
    <group position-z={87} rotation-x={-Math.PI / 2}>
      <primitive object={model} />
    </group>
  );
}
