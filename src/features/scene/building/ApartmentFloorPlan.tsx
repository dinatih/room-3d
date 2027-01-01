import { useEffect, useMemo } from 'react';
import { CanvasTexture, SRGBColorSpace } from 'three';
import {
  createApartmentPlanCanvas, PLAN_CENTER_X, PLAN_CENTER_Z, PLAN_DEPTH_CM, PLAN_WIDTH_CM,
} from './apartmentPlanDraw';

export function ApartmentFloorPlan() {
  const texture = useMemo(() => {
    const map = new CanvasTexture(createApartmentPlanCanvas());
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    return map;
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <mesh
      name="damien-apartment-floor-plan"
      position={[PLAN_CENTER_X, 0.1, PLAN_CENTER_Z]}
      rotation-x={-Math.PI / 2}
      raycast={() => {}}
    >
      <planeGeometry args={[PLAN_WIDTH_CM, PLAN_DEPTH_CM]} />
      {/* Un cran devant la dalle, même si les deux profondeurs sont quantifiées ensemble. */}
      <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} polygonOffset polygonOffsetUnits={-1} />
    </mesh>
  );
}
