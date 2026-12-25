import * as THREE from 'three';
import { GARDEN_PANEL_DEFS } from '../wallData';
import { MergedStaticGroup } from './MergedStaticGroup';

const FENCE_Z_MIN = Math.min(...GARDEN_PANEL_DEFS.map(p => p.cz - p.d / 2));
const FENCE_Z_MAX = Math.max(...GARDEN_PANEL_DEFS.map(p => p.cz + p.d / 2));
const FENCE_X = GARDEN_PANEL_DEFS[0].cx;
const FENCE_BAY_COUNT = 3;
const FENCE_POST_SIZE = 7;
const FENCE_SLAT_THICKNESS = 2.8;
const FENCE_SLAT_HEIGHT = 11;
const FENCE_SLAT_GAP = 3;

const fencePostMat = new THREE.MeshStandardMaterial({
  color: 0x2f3338,
  roughness: 0.45,
  metalness: 0.65,
});

const fenceSlatLightMat = new THREE.MeshStandardMaterial({
  color: 0xb88454,
  roughness: 0.72,
  metalness: 0.02,
});

const fenceSlatDarkMat = new THREE.MeshStandardMaterial({
  color: 0xa47144,
  roughness: 0.75,
  metalness: 0.02,
});

export function ModernSlattedFence({ height }: { height: number }) {
  const totalLength = FENCE_Z_MAX - FENCE_Z_MIN;
  const bayLength = (totalLength - FENCE_POST_SIZE * (FENCE_BAY_COUNT + 1)) / FENCE_BAY_COUNT;
  const railH = 3.5;
  const slatStep = FENCE_SLAT_HEIGHT + FENCE_SLAT_GAP;
  const bottomMargin = 4;
  const usableH = Math.max(0, height - railH - bottomMargin);
  const slatCount = Math.floor(usableH / slatStep);
  const postPositions = Array.from({ length: FENCE_BAY_COUNT + 1 }, (_, i) =>
    FENCE_Z_MIN + FENCE_POST_SIZE / 2 + i * (bayLength + FENCE_POST_SIZE));

  return (
    <MergedStaticGroup key={`modern-fence-${height}`} name="merged-modern-fence">
      <group name="modern-slatted-fence">
        {/* Poteaux anthracite */}
        {postPositions.map((pz, i) => (
          <mesh
            key={`post-${i}`}
            position={[FENCE_X, height / 2, pz]}
            material={fencePostMat}
            castShadow
            receiveShadow
            userData={{ brickType: 'wall' }}
          >
            <boxGeometry args={[FENCE_POST_SIZE, height, FENCE_POST_SIZE]} />
          </mesh>
        ))}

        {/* Lisse haute anthracite */}
        <mesh
          position={[FENCE_X, height - railH / 2, (FENCE_Z_MIN + FENCE_Z_MAX) / 2]}
          material={fencePostMat}
          castShadow
          receiveShadow
          userData={{ brickType: 'wall' }}
        >
          <boxGeometry args={[FENCE_POST_SIZE, railH, totalLength]} />
        </mesh>

        {/* Lames horizontales en bois chaleureux avec jours fins */}
        {Array.from({ length: FENCE_BAY_COUNT }, (_, bay) => {
          const bayZ = FENCE_Z_MIN + FENCE_POST_SIZE + bayLength / 2 + bay * (bayLength + FENCE_POST_SIZE);
          return Array.from({ length: slatCount }, (_, row) => {
            const sy = bottomMargin + FENCE_SLAT_HEIGHT / 2 + row * slatStep;
            const mat = (row + bay) % 2 === 0 ? fenceSlatLightMat : fenceSlatDarkMat;
            return (
              <mesh
                key={`slat-${bay}-${row}`}
                position={[FENCE_X, sy, bayZ]}
                material={mat}
                castShadow
                receiveShadow
                userData={{ brickType: 'wall' }}
              >
                <boxGeometry args={[FENCE_SLAT_THICKNESS, FENCE_SLAT_HEIGHT, bayLength]} />
              </mesh>
            );
          });
        })}
      </group>
    </MergedStaticGroup>
  );
}
