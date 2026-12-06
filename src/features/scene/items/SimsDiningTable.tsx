import { CHAIR_SEAT_HEIGHT, TABLE_SEATS, TABLE_SIZE } from '../simsDining';
import { SimsTableMeal } from './SimsTableMeals';

export function SimsDiningTable() {
  const [width, height, depth] = TABLE_SIZE;
  const topThickness = 4;
  return <group name="Table des Sims">
    <SimsTableMeal actorId="simsa" side={1} />
    <SimsTableMeal actorId="lara-sim" side={-1} />
    <mesh position-y={height - topThickness / 2} castShadow receiveShadow>
      <boxGeometry args={[width, topThickness, depth]} />
      <meshStandardMaterial color="#936e50" />
    </mesh>
    {[-1, 1].flatMap(x => [-1, 1].map(z => (
      <mesh key={`${x}:${z}`} position={[x * (width / 2 - 5), (height - topThickness) / 2, z * (depth / 2 - 5)]} castShadow>
        <boxGeometry args={[4, height - topThickness, 4]} />
        <meshStandardMaterial color="#34332e" />
      </mesh>
    )))}
    {TABLE_SEATS.map(({ slotId, offset, rotY }) => (
      <group key={slotId} position={offset} rotation-y={rotY}>
        <mesh position-y={CHAIR_SEAT_HEIGHT / 2} castShadow>
          <boxGeometry args={[40, CHAIR_SEAT_HEIGHT, 40]} />
          <meshStandardMaterial color="#4b5553" />
        </mesh>
        <mesh position={[0, CHAIR_SEAT_HEIGHT + 22, -18]} castShadow>
          <boxGeometry args={[40, 44, 4]} />
          <meshStandardMaterial color="#4b5553" />
        </mesh>
      </group>
    ))}
  </group>;
}
