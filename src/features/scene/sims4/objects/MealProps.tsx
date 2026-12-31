import { useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useStore } from 'zustand';
import { Quaternion, Vector3, type Group, type Object3D } from 'three';
import { RedPlate } from '../../items/staticGlbCatalog';
import { PLATE_RADIUS, PLATE_TILT } from '../interactions/objectContacts';
import type { MealMenu } from '../autonomy/life';
import type { SimId } from '../autonomy/simInfo';
import type { SimsUiStore } from '../autonomy/uiStore';
import { FURNITURE_ANCHORS } from '../postures/furnitureContacts';
import { getCachedSceneObject } from '../../utils/sceneAnchorCache';
import { cameraState } from '../../cameraState';
import { isSims4EatAnimation } from '../../../sims4-comparison/sims4HouseholdAnimations';

export type MealProps = {
  ingredient?: 'fridge' | 'hand' | 'board' | 'oven';
  plate?: 'fridge' | 'hand' | 'sink';
  eaten?: boolean;
  menu?: MealMenu;
};

const MENU_FOOD_COLORS: Readonly<Record<MealMenu, { ingredient: string; dish: string }>> = {
  breakfast: { ingredient: '#e8c47a', dish: '#e6b85c' },
  cold: { ingredient: '#78b060', dish: '#5f9e4d' },
  hot: { ingredient: '#c9783e', dish: '#b96b38' },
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
  const ingredientMat = useRef<{ color: { set: (value: string) => void } } | null>(null);
  const plate = useRef<Group>(null!);
  const food = useRef<Group>(null!);
  const foodMat = useRef<{ color: { set: (value: string) => void } } | null>(null);
  const plateRotation = useMemo(() => new Quaternion(), []);
  const plateOffset = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const pose = state.current;
    const palette = MENU_FOOD_COLORS[pose.menu ?? 'hot'];
    ingredientMat.current?.color.set(palette.ingredient);
    foodMat.current?.color.set(palette.dish);
    if (!pose.ingredient && !pose.plate) {
      ingredient.current.visible = plate.current.visible = false;
      return;
    }
    const source = pose.ingredient === 'fridge' || pose.plate === 'fridge' ? getCachedSceneObject(world, 'SimsFridgeIngredient') : undefined;
    const board = pose.ingredient === 'board' ? getCachedSceneObject(world, FURNITURE_ANCHORS.counter) : undefined;
    const oven = pose.ingredient === 'oven' ? getCachedSceneObject(world, FURNITURE_ANCHORS.oven) : undefined;
    const sink = pose.plate === 'sink' ? getCachedSceneObject(world, FURNITURE_ANCHORS.sink) : undefined;
    ingredient.current.visible = Boolean(
      pose.ingredient
      && (pose.ingredient !== 'fridge' || source)
      && (pose.ingredient !== 'board' || board)
      && (pose.ingredient !== 'oven' || oven),
    );
    plate.current.visible = Boolean(pose.plate);
    food.current.visible = !pose.eaten;
    if (pose.ingredient === 'hand') {
      grip.right.getWorldPosition(ingredient.current.position);
      grip.right.getWorldQuaternion(ingredient.current.quaternion);
    } else {
      ingredient.current.quaternion.identity();
      if (pose.ingredient === 'fridge' && source) source.getWorldPosition(ingredient.current.position);
      if (pose.ingredient === 'board' && board) board.getWorldPosition(ingredient.current.position);
      if (pose.ingredient === 'oven' && oven) oven.getWorldPosition(ingredient.current.position);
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
    <group ref={ingredient} visible={false} name={`${actorId}-meal-ingredient`}>
      <mesh>
        <boxGeometry args={[9, 3, 5]} />
        <meshStandardMaterial ref={ingredientMat as never} color={MENU_FOOD_COLORS.hot.ingredient} />
      </mesh>
    </group>
    <group ref={plate} visible={false} name={`${actorId}-meal-plate`}>
      <RedPlate />
      <group ref={food}>
        <mesh position-y={3} scale-y={0.25}>
          <sphereGeometry args={[7, 16, 8]} />
          <meshStandardMaterial ref={foodMat as never} color={MENU_FOOD_COLORS.hot.dish} />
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
  const dishColor = MENU_FOOD_COLORS[servingDish.menu ?? 'hot'].dish;
  return (
    <group ref={groupRef} visible={false} name="sims-serving-platter" scale={1.35}>
      <RedPlate />
      <mesh position-y={3} scale={[fill, 0.25 * fill + 0.08, fill]}>
        <sphereGeometry args={[7, 16, 8]} />
        <meshStandardMaterial color={dishColor} />
      </mesh>
    </group>
  );
}
