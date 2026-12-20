import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@features/scene/store/useSceneStore';

const _hipsWorldPos = new THREE.Vector3();

export interface GroundPointProps {
  color?: string;
  scale?: number;
  hipsBone?: THREE.Object3D | null;
}

export function GroundPoint({ color = '#0058a3', scale = 1, hipsBone }: GroundPointProps) {
  const visible = useSceneStore(state => state.layers.groundPoint ?? true);
  const groupRef = useRef<THREE.Group>(null);
  const hipMarkerRef = useRef<THREE.Group>(null);
  const lineRef = useRef<THREE.LineSegments>(null);

  const arrowShape = useMemo(() => {
    const s = new THREE.Shape();
    // Dessiné dans le plan XY local de la Shape :
    // Y+ correspond à +Z dans la scène après rotation X = -PI/2
    // X=0 est l'axe de symétrie pour un centrage parfait
    // Y- correspond à l'avant face au personnage (-Z) une fois le mesh incliné à plat
    s.moveTo(0, -8.5);       // Pointe avant
    s.lineTo(2.4, -4.6);     // Aile droite
    s.lineTo(1.1, -5.0);     // Encoche droite
    s.lineTo(1.1, -2.5);     // Pied droit
    s.lineTo(-1.1, -2.5);    // Pied gauche
    s.lineTo(-1.1, -5.0);    // Encoche gauche
    s.lineTo(-2.4, -4.6);    // Aile gauche
    s.closePath();
    return s;
  }, []);

  const dashedLineMat = useMemo(() => {
    return new THREE.LineDashedMaterial({
      color,
      dashSize: 1.5,
      gapSize: 1,
      transparent: true,
      opacity: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
  }, [color]);

  const lineBuffers = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(6);
    const distances = new Float32Array(2);
    const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
    const distAttr = new THREE.BufferAttribute(distances, 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', posAttr);
    geometry.setAttribute('lineDistance', distAttr);
    return { geometry, positions, distances, posAttr, distAttr };
  }, []);

  useEffect(() => () => dashedLineMat.dispose(), [dashedLineMat]);
  useEffect(() => () => lineBuffers.geometry.dispose(), [lineBuffers]);

  useFrame(({ camera }) => {
    if (!visible || !groupRef.current) return;
    // Si la caméra regarde depuis le dessous (vue de dessous, Y < 0),
    // positionner le marqueur à -0.05 pour être au premier plan par rapport à la face inférieure (Y=0)
    const sign = camera.position.y < 0 ? -1 : 1;
    const yGround = 0.05 * scale * sign;
    groupRef.current.position.y = yGround;

    if (hipsBone && hipMarkerRef.current) {
      // Calcul de la projection de l'os des hanches (root_hip) dans le repère local du personnage (XZ avec Y=0)
      const parentObj = groupRef.current.parent;
      if (parentObj) {
        hipsBone.getWorldPosition(_hipsWorldPos);
        const hipsLocal = parentObj.worldToLocal(_hipsWorldPos);

        const hx = hipsLocal.x;
        const hz = hipsLocal.z;

        // Positionnement du ground point root_hip
        hipMarkerRef.current.position.set(hx, yGround, hz);
        hipMarkerRef.current.visible = true;

        // Mise à jour in-place sans recréer de VBO GPU ni appeler computeLineDistances()
        const { positions, distances, posAttr, distAttr } = lineBuffers;
        if (
          Math.abs(positions[1] - yGround) > 1e-4 ||
          Math.abs(positions[3] - hx) > 1e-4 ||
          Math.abs(positions[5] - hz) > 1e-4
        ) {
          positions[0] = 0;
          positions[1] = yGround;
          positions[2] = 0;
          positions[3] = hx;
          positions[4] = yGround;
          positions[5] = hz;
          posAttr.needsUpdate = true;
          distances[0] = 0;
          distances[1] = Math.hypot(hx, hz);
          distAttr.needsUpdate = true;
        }
        if (lineRef.current) lineRef.current.visible = true;
      }
    } else {
      if (hipMarkerRef.current) hipMarkerRef.current.visible = false;
      if (lineRef.current) lineRef.current.visible = false;
    }
  });

  return (
    <group visible={visible}>
      {/* Ground Point root_joint (origine locale du personnage) */}
      <group ref={groupRef} position={[0, 0.05 * scale, 0]} scale={scale} name="GroundPoint">
        {/* Anneau extérieur - visible sur les 2 faces */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
          <ringGeometry args={[4, 5, 48]} />
          <meshBasicMaterial color={color} transparent opacity={0.6} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
        </mesh>
        {/* Disque central - visible sur les 2 faces */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
          <circleGeometry args={[1.2, 32]} />
          <meshBasicMaterial color={color} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
        </mesh>
        {/* Flèche d'orientation 2D dirigée vers l'avant (-Z) - visible sur les 2 faces */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
          <shapeGeometry args={[arrowShape]} />
          <meshBasicMaterial color={color} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
        </mesh>
      </group>

      {/* Ligne pointillée reliant root_joint et root_hip */}
      {hipsBone && (
        <lineSegments ref={lineRef} geometry={lineBuffers.geometry} material={dashedLineMat} frustumCulled={false} renderOrder={3} />
      )}

      {/* Ground Point root_hip (projection XZ des hanches à Y=0) */}
      {hipsBone && (
        <group ref={hipMarkerRef} scale={scale * 0.85} name="GroundPointHips">
          <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
            <ringGeometry args={[2.5, 3.5, 36]} />
            <meshBasicMaterial color={color} transparent opacity={0.6} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
            <circleGeometry args={[1.0, 24]} />
            <meshBasicMaterial color={color} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
          </mesh>
        </group>
      )}
    </group>
  );
}

