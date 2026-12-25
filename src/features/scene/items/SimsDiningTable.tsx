import { CHAIR_SEAT_HEIGHT, SIMS_TABLES, TABLE_SEATS, TABLE_SIZE, type SimsTableId } from '../simsDining';
import { RedPlate } from './staticGlbCatalog';
import { SeatSlotBones } from './SeatSlotBones';
import type { ServicePlate } from '../sims4/interactions/simsMealService';
import { getObjectActionIds } from '../objectActions';

export function SimsDiningTable({ id }: { id: SimsTableId }) {
  const [width, height, depth] = TABLE_SIZE;
  const topThickness = 4;
  const { label } = SIMS_TABLES[id];
  return <group name={label} userData={{ hoverAction: { label, actions: [`sims-reservations:::${id}`, ...getObjectActionIds(id)] } }}>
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
        <SeatSlotBones name={`${id}-${slotId}`} seatY={CHAIR_SEAT_HEIGHT} approachZ={45} />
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

export function SimsDiningServicePlates({ id, plates }: { id: SimsTableId; plates: ServicePlate[] }) {
  const [, height, depth] = TABLE_SIZE;
  return <>{plates.filter(plate => plate.table === id).map((plate, index) => (
    <group key={`${plate.seat}:${index}`} position={[0, height, (plate.seat === 'south' ? 1 : -1) * (depth / 2 - 12)]}>
      <RedPlate />
      {plate.dirty && <mesh position-y={1}>
        <sphereGeometry args={[3, 10, 6]} /><meshStandardMaterial color="#9d643e" />
      </mesh>}
    </group>
  ))}</>;
}
