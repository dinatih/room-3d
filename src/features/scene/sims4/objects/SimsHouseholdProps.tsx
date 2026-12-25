import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Quaternion, type Group } from 'three';
import { RedPlate } from '../../items/staticGlbCatalog';
import { FURNITURE_ANCHORS } from '../postures/simsFurnitureContacts';
import { FRIDGE_CAPACITY, type SimsHouseholdState } from '../autonomy/simsHousehold';
import { getCachedSceneObject } from '../../utils/sceneAnchorCache';

// Three shelves with four groceries per shelf. Coordinates are relative to the pickup anchor.
const SHELVES = [0, -19, -38];
const ROW = [-29, -17, -5, 7];
const upright = new Quaternion();

export function SimsHouseholdProps({ stock, dirtyOnTables }: { stock: SimsHouseholdState; dirtyOnTables: number }) {
  const world = useThree(state => state.scene);
  const fridge = useRef<Group>(null!);
  const sink = useRef<Group>(null!);
  useFrame(() => {
    const source = getCachedSceneObject(world, 'SimsFridgeIngredient');
    const basin = getCachedSceneObject(world, FURNITURE_ANCHORS.sink);
    fridge.current.visible = Boolean(source);
    sink.current.visible = Boolean(basin);
    source?.getWorldPosition(fridge.current.position);
    source?.getWorldQuaternion(fridge.current.quaternion);
    basin?.getWorldPosition(sink.current.position);
    sink.current.quaternion.copy(upright);
  });
  const dirty = Math.max(0, stock.dishes - dirtyOnTables);
  return <>
    <group ref={fridge} visible={false}>
      {SHELVES.flatMap((y, shelf) => ROW.map((x, column) => {
        const index = shelf * ROW.length + column;
        if (index >= Math.min(FRIDGE_CAPACITY, stock.ingredients + stock.portions)) return null;
        return <mesh key={index} position={[x, y + 3, 0]}>
          <boxGeometry args={[9, 6, 12]} />
          <meshStandardMaterial color={index < stock.portions ? '#c15840' : '#d58c43'} />
        </mesh>;
      }))}
    </group>
    <group ref={sink} visible={false}>
      {Array.from({ length: Math.min(dirty, FRIDGE_CAPACITY) }, (_, index) =>
        <group key={index} position-y={index * 1.4}><RedPlate /></group>)}
    </group>
  </>;
}
