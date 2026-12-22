export function Sims4OpenShower({ wireframe = false }: { wireframe?: boolean }) {
  return (
    <group name="sims4-open-shower">
      {/* Wall tile panel (front face at Z = 0, facing +Z into the room) */}
      <mesh position={[0, 110, -2]} receiveShadow>
        <boxGeometry args={[100, 220, 4]} />
        <meshStandardMaterial color="#cfd8dc" roughness={0.55} metalness={0.05} wireframe={wireframe} />
      </mesh>
      {/* Subtle floor tray / drain marker directly under the showerhead */}
      <mesh position={[0, 0.2, 36]} receiveShadow>
        <boxGeometry args={[90, 0.4, 72]} />
        <meshStandardMaterial color="#b0bec5" roughness={0.6} metalness={0.1} wireframe={wireframe} />
      </mesh>
      <mesh position={[0, 0.5, 36]}>
        <cylinderGeometry args={[4, 4, 0.4, 16]} />
        <meshStandardMaterial color="#546e7a" roughness={0.35} metalness={0.8} wireframe={wireframe} />
      </mesh>
      {/* Mixer rosette & valve */}
      <mesh position={[0, 110, 0.8]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[7, 7, 1.6, 20]} />
        <meshStandardMaterial color="#90a4ae" roughness={0.25} metalness={0.9} wireframe={wireframe} />
      </mesh>
      <mesh position={[0, 110, 3.8]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[1.6, 1.6, 5, 16]} />
        <meshStandardMaterial color="#b0bec5" roughness={0.2} metalness={0.92} wireframe={wireframe} />
      </mesh>
      {/* Vertical riser pipe */}
      <mesh position={[0, 158, 4]}>
        <cylinderGeometry args={[1.2, 1.2, 96, 16]} />
        <meshStandardMaterial color="#b0bec5" roughness={0.2} metalness={0.92} wireframe={wireframe} />
      </mesh>
      {/* Horizontal shower arm extending forward toward Z = +36 cm */}
      <mesh position={[0, 206, 20]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[1.2, 1.2, 32, 16]} />
        <meshStandardMaterial color="#b0bec5" roughness={0.2} metalness={0.92} wireframe={wireframe} />
      </mesh>
      {/* Wall mounting flange */}
      <mesh position={[0, 206, 0.6]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[3.2, 3.2, 1.2, 16]} />
        <meshStandardMaterial color="#90a4ae" roughness={0.25} metalness={0.9} wireframe={wireframe} />
      </mesh>
      {/* Overhead showerhead disc centered directly over Z = +36 cm */}
      <mesh position={[0, 202, 36]}>
        <cylinderGeometry args={[1.4, 1.4, 8, 16]} />
        <meshStandardMaterial color="#b0bec5" roughness={0.2} metalness={0.92} wireframe={wireframe} />
      </mesh>
      <mesh position={[0, 198, 36]}>
        <cylinderGeometry args={[11, 12, 1.8, 24]} />
        <meshStandardMaterial color="#cfd8dc" roughness={0.2} metalness={0.9} wireframe={wireframe} />
      </mesh>
    </group>
  );
}
