import * as THREE from 'three';
import { GARDEN_PANEL_DEFS } from '../wallData';
import { MergedStaticGroup } from './MergedStaticGroup';

const FENCE_Z_MIN = Math.min(...GARDEN_PANEL_DEFS.map(p => p.cz - p.d / 2));
const FENCE_Z_MAX = Math.max(...GARDEN_PANEL_DEFS.map(p => p.cz + p.d / 2));
const FENCE_X = GARDEN_PANEL_DEFS[0].cx;
const FENCE_THICKNESS = GARDEN_PANEL_DEFS[0].w;
const FENCE_PANEL_COUNT = 2;
const FENCE_PANEL_GAP = 0.8;

const fenceWoodMat = new THREE.MeshStandardMaterial({
  color: 0x7b5233,
  roughness: 0.82,
  metalness: 0,
});

export function ModernSlattedFence({ height }: { height: number }) {
  const totalLength = FENCE_Z_MAX - FENCE_Z_MIN;
  const panelLength = (totalLength - FENCE_PANEL_GAP * (FENCE_PANEL_COUNT - 1)) / FENCE_PANEL_COUNT;

  return (
    <MergedStaticGroup key={`modern-fence-${height}`} name="merged-modern-fence">
      <group name="modern-slatted-fence">
        {Array.from({ length: FENCE_PANEL_COUNT }, (_, i) => {
          const pz = FENCE_Z_MIN + panelLength / 2 + i * (panelLength + FENCE_PANEL_GAP);
          return (
            <mesh
              key={`panel-${i}`}
              position={[FENCE_X, height / 2, pz]}
              material={fenceWoodMat}
              castShadow
              receiveShadow
              userData={{ brickType: 'wall' }}
            >
              <boxGeometry args={[FENCE_THICKNESS, height, panelLength]} />
            </mesh>
          );
        })}
      </group>
    </MergedStaticGroup>
  );
}
