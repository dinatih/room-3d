import { memo, useMemo } from 'react';
import { Vector2 } from 'three';
import { Kejserlig90511501 } from '../../items/staticGlbCatalog';

type ProceduralVessel = { shape: 'bottle' | 'stemmed' | 'glass' | 'straw'; radius: number; height: number; gripHeight: number; color: string };
type Vessel = ProceduralVessel | { shape: 'kejserlig' };

// Measured centre of the model's outer handle bar, in model centimetres.
const HANDLE_CENTER = { x: 5.8, y: 5.63 };
// Midpoint of thumb and index in right Stigmata space during the native tea sip.
const TEA_GRASP = { x: 0.37, y: 3.94, z: 7.02 };

export function HeldKejserligMug() {
  // The model's handle points along +X and the fingers approach along grip +Z.
  return <group
    position={[TEA_GRASP.x, TEA_GRASP.y - HANDLE_CENTER.y, TEA_GRASP.z - HANDLE_CENTER.x]}
    rotation-y={-Math.PI / 2}
  >
    <Kejserlig90511501 />
  </group>;
}

export const SimsDrinkVessel = memo(function SimsDrinkVessel({ prop }: { prop: Vessel }) {
  return prop.shape === 'kejserlig' ? <HeldKejserligMug /> : <ProceduralDrinkVessel prop={prop} />;
});

function ProceduralDrinkVessel({ prop }: { prop: ProceduralVessel }) {
  const { shape, height, radius, gripHeight, color } = prop;
  const profile = useMemo(() => {
    const points = shape === 'bottle'
      ? [[0, 0], [1, 0], [1, 0.72], [0.36, 0.86], [0.36, 1]]
      : shape === 'stemmed'
        ? [[0, 0], [0.7, 0], [0.7, 0.04], [0.13, 0.05], [0.13, 0.42], [0.57, 0.46], [1, 0.68], [0.9, 1], [0.85, 1]]
        : [[0, 0], [0.72, 0], [1, 1], [0.94, 1], [0.72, 0.08], [0, 0.08]];
    return points.map(([x, y]) => new Vector2(x * radius, y * height));
  }, [shape, height, radius]);
  return <group position-y={-gripHeight}>
    <mesh>
      <latheGeometry args={[profile, 16]} />
      <meshStandardMaterial color={color} roughness={0.25} />
    </mesh>
    {shape === 'straw' && <mesh position={[radius / 2, height, 0]}>
      <cylinderGeometry args={[0.25, 0.25, height * 0.8, 8]} />
      <meshStandardMaterial color="#f4ead8" />
    </mesh>}
  </group>;
}
