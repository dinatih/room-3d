import { memo, useMemo } from 'react';
import { Vector2 } from 'three';

type Vessel = { shape: 'bottle' | 'stemmed' | 'glass' | 'straw' | 'cup'; radius: number; height: number; gripHeight: number; color: string };

export const SimsDrinkVessel = memo(function SimsDrinkVessel({ prop }: { prop: Vessel }) {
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
    <group position-x={shape === 'cup' ? -radius : 0}>
      <mesh>
        <latheGeometry args={[profile, 16]} />
        <meshStandardMaterial color={color} roughness={0.25} />
      </mesh>
      {shape === 'cup' && <mesh position={[radius * 0.83, height / 2, 0]}>
        <torusGeometry args={[height / 4, height / 16, 8, 16]} />
        <meshStandardMaterial color={color} roughness={0.25} />
      </mesh>}
      {shape === 'straw' && <mesh position={[radius / 2, height, 0]}>
        <cylinderGeometry args={[0.25, 0.25, height * 0.8, 8]} />
        <meshStandardMaterial color="#f4ead8" />
      </mesh>}
    </group>
  </group>;
});
