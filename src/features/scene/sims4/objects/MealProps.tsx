import { useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useStore } from 'zustand';
import { Quaternion, Vector3, type Group, type Object3D } from 'three';
import { RedPlate, Kejserlig90511501 } from '../../items/staticGlbCatalog';
import { getObjectDefinition } from './definitionManager';
import { PLATE_RADIUS, PLATE_TILT } from '../interactions/objectContacts';
import type { TableSeat } from '../autonomy/life';
import type { SimId } from '../autonomy/simInfo';
import type { SimsUiStore } from '../autonomy/uiStore';
import { FURNITURE_ANCHORS } from '../postures/furnitureContacts';
import { getCachedSceneObject } from '../../utils/sceneAnchorCache';
import { cameraState } from '../../cameraState';
import { isSims4EatAnimation } from '../../../sims4-comparison/sims4HouseholdAnimations';

export type MealProps = {
  ingredient?: 'fridge' | 'hand' | 'board' | 'oven';
  plate?: 'fridge' | 'hand' | 'sink';
  cup?: 'hand' | 'sink';
  eaten?: boolean;
  seat?: TableSeat;
};

export function SimsaMealProps({ world, rig, actorId, state }: {
  world: Object3D; rig: Object3D; actorId: SimId; state: RefObject<MealProps>;
}) {
  const grip = useMemo(() => {
    const left = rig.getObjectByName('b__L_Stigmata');
    const right = rig.getObjectByName('b__R_Stigmata');
    if (!left || !right) throw new Error('Repères de prise du repas auRig introuvables');
    return { left, right };
  }, [rig]);
  const ingredient = useRef<Group>(null!);
  const plate = useRef<Group>(null!);
  const food = useRef<Group>(null!);
  const cup = useRef<Group>(null!);
  const plateRotation = useMemo(() => new Quaternion(), []);
  const plateOffset = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const pose = state.current;
    cup.current.visible = Boolean(pose.cup);
    if (pose.cup === 'hand') {
      grip.right.getWorldPosition(cup.current.position);
      grip.right.getWorldQuaternion(cup.current.quaternion);
    } else if (pose.cup === 'sink') {
      const sink = getCachedSceneObject(world, FURNITURE_ANCHORS.sink);
      cup.current.visible = Boolean(sink);
      sink?.getWorldPosition(cup.current.position);
      cup.current.quaternion.identity();
    }
    if (!pose.ingredient && !pose.plate) {
      ingredient.current.visible = plate.current.visible = false;
      return;
    }
    const source = pose.ingredient === 'fridge' || pose.plate === 'fridge' ? getCachedSceneObject(world, 'SimsFridgeIngredient') : undefined;
    const needsKitchenAnchor = pose.ingredient === 'board' || pose.ingredient === 'oven';
    const slots = needsKitchenAnchor ? getObjectDefinition('cuisine-group')?.slots : undefined;
    const board = slots?.find(slot => slot.slotId === 'clean-counter')?.offset;
    const oven = slots?.find(slot => slot.slotId === 'cook-oven')?.offset;
    const sink = pose.plate === 'sink' ? getCachedSceneObject(world, FURNITURE_ANCHORS.sink) : undefined;
    ingredient.current.visible = Boolean(pose.ingredient && (pose.ingredient !== 'fridge' || source));
    plate.current.visible = Boolean(pose.plate);
    food.current.visible = !pose.eaten;
    if (pose.ingredient === 'hand') {
      grip.right.getWorldPosition(ingredient.current.position);
      grip.right.getWorldQuaternion(ingredient.current.quaternion);
    } else {
      ingredient.current.quaternion.identity();
      if (pose.ingredient === 'fridge' && source) source.getWorldPosition(ingredient.current.position);
      if (pose.ingredient === 'board' && board) ingredient.current.position.set(board[0], 95.5, board[2] + 60);
      if (pose.ingredient === 'oven' && oven) ingredient.current.position.set(oven[0] - 25, 85, oven[2]);
    }
    if (pose.plate === 'hand') {
      if (isSims4EatAnimation(cameraState.positions[actorId]?.anim ?? '')) {
        // Seated without a table, Sims 4 holds the plate level directly on b__R_Stigmata.
        grip.right.getWorldPosition(plate.current.position);
        grip.right.getWorldQuaternion(plate.current.quaternion);
      } else {
        grip.left.getWorldPosition(plate.current.position);
        grip.left.getWorldQuaternion(plateRotation);
        plate.current.position.add(plateOffset.set(0, PLATE_RADIUS, 0).applyQuaternion(plateRotation));
        plate.current.quaternion.copy(plateRotation).multiply(PLATE_TILT);
      }
    } else {
      plate.current.quaternion.identity();
      if (pose.plate === 'fridge') {
        if (source) source.getWorldPosition(plate.current.position);
        else plate.current.visible = false;
      }
      if (pose.plate === 'sink') {
        if (sink) sink.getWorldPosition(plate.current.position);
        else plate.current.visible = false;
      }
    }
  });
  return <>
    <group ref={cup} visible={false} name={`${actorId}-visit-cup`}>
      <Kejserlig90511501 />
    </group>
    <group ref={ingredient} visible={false} name={`${actorId}-meal-ingredient`}>
      <mesh>
        <boxGeometry args={[9, 3, 5]} />
        <meshStandardMaterial color="#d58c43" />
      </mesh>
    </group>
    <group ref={plate} visible={false} name={`${actorId}-meal-plate`}>
      <RedPlate />
      <group ref={food}>
        <mesh position-y={3} scale-y={0.25}>
          <sphereGeometry args={[7, 16, 8]} />
          <meshStandardMaterial color="#b98446" />
        </mesh>
      </group>
    </group>
  </>;
}

/** Shared Call to Meal serving platter resting on the real kitchen counter anchor while portions remain. */
export function ServingPlatter({ simsUi }: { simsUi: SimsUiStore }) {
  const servingDish = useStore(simsUi, state => state.servingDish);
  const { scene } = useThree();
  const groupRef = useRef<Group>(null!);
  useFrame(() => {
    const group = groupRef.current;
    if (!group || !servingDish || servingDish.remaining <= 0) return;
    const counter = getCachedSceneObject(scene, FURNITURE_ANCHORS.counter);
    if (!counter) {
      group.visible = false;
      return;
    }
    group.visible = true;
    counter.getWorldPosition(group.position);
  });
  if (!servingDish || servingDish.remaining <= 0) return null;
  const fill = Math.max(0.25, servingDish.remaining / Math.max(1, servingDish.total));
  return (
    <group ref={groupRef} visible={false} name="sims-serving-platter" scale={1.35}>
      <RedPlate />
      <mesh position-y={3} scale={[fill, 0.25 * fill + 0.08, fill]}>
        <sphereGeometry args={[7, 16, 8]} />
        <meshStandardMaterial color="#b98446" />
      </mesh>
    </group>
  );
}
