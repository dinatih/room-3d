import { Suspense, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { type Group, type Object3D } from 'three';
import {
  SIMS4_APPLY_LOTION_CLIPS,
  SIMS4_DRY_TOWEL_CLIPS,
  SIMS4_HOUSEHOLD,
  SIMS4_PHONE_STANDING_CLIPS,
  SIMS4_SHAVE_ROUTINES,
  SIMS4_SHAVE_VARIANTS,
} from '../../../sims4-comparison/sims4HouseholdAnimations';
import { cameraState } from '../../cameraState';
import { FISH_TOILET_BRUSH_GLB } from '../../items/FishToiletBrush';
import { GuerlainHabitRouge, MixaBebe, OneBlade, OralBToothbrush, RedPlate, TowelHangingLargeRed } from '../../items/staticGlbCatalog';
import { SIMS_PHONE_URL } from '../assetPaths';
import { ReservationHandler } from '../reservations/reservationHandler';

import { PLATE_RADIUS, PLATE_TILT, TOOTHBRUSH_HANDLE_Y, TOOTHBRUSH_ROTATION, TOOTHBRUSH_TIP_Z } from './objectContacts';
import { heldSeatedDrink, SIMS_DRINK_GRIP, SIMS_SEATED_DRINKS } from '../postures/seatedDrinks';
import { SimsDrinkVessel } from '../objects/DrinkVessel';
import { SimsCleaningProps } from './CleaningProps';

import type { MealProps } from '../objects/MealProps';

const vessels = [...SIMS_SEATED_DRINKS];

const STANDING_PHONE_CLIPS = new Set<string>(SIMS4_PHONE_STANDING_CLIPS);
const MIRROR_SHAVE_CLIPS = new Set<string>([
  ...SIMS4_SHAVE_ROUTINES.faceMirror,
  SIMS4_SHAVE_VARIANTS.faceMirrorNick,
]);
const COLOGNE_CLIPS = new Set<string>(SIMS4_HOUSEHOLD.cologne);
const LOTION_CLIPS = new Set<string>(SIMS4_APPLY_LOTION_CLIPS);

export const isMirrorShaveClip = (clip?: string) => Boolean(clip && MIRROR_SHAVE_CLIPS.has(clip));
export const isCologneClip = (clip?: string) => Boolean(clip && COLOGNE_CLIPS.has(clip));
export const isLotionClip = (clip?: string) => Boolean(clip && LOTION_CLIPS.has(clip));

export function isHeldRazorActive() {
  return Object.values(cameraState.positions).some(pose => isMirrorShaveClip(pose?.anim));
}

export function isHeldLotionActive() {
  const occupant = ReservationHandler.getOccupant('mixa-bebe', 'apply-lotion');
  return Boolean(occupant && isLotionClip(cameraState.positions[occupant]?.anim));
}

export function isHeldCologneActive() {
  const lotionOccupant = ReservationHandler.getOccupant('mixa-bebe', 'apply-lotion');
  return Object.entries(cameraState.positions).some(([id, pose]) =>
    isCologneClip(pose?.anim) && id !== lotionOccupant,
  );
}

export type InteractionPose = { x: number; y: number; z: number; yaw: number; anim?: string; animTime?: number };

export function SimsInteractionProps({ rig, actorId, meal, poseRef, getActiveSlot }: {
  rig: Object3D;
  actorId: string;
  meal: RefObject<MealProps>;
  poseRef?: RefObject<InteractionPose | undefined>;
  getActiveSlot?: () => { objectId?: string; slotId?: string } | undefined;
}) {
  const grip = useMemo(() => {
    const bone = rig.getObjectByName('b__L_Stigmata');
    if (!bone) throw new Error('Repère de prise auRig introuvable');
    return bone;
  }, [rig]);
  const drinkGrip = useMemo(() => {
    const bone = rig.getObjectByName(SIMS_DRINK_GRIP);
    if (!bone) throw new Error('Repère de prise du verre auRig introuvable');
    return bone;
  }, [rig]);
  const prepBoard = useRef<Group>(null!);
  const drinks = useRef<Group>(null!);
  const brush = useRef<Group>(null!);
  const brushHandle = useRef<Group>(null!);
  const brushLength = useRef(0);
  const toiletBrush = useRef<Group>(null!);
  const plate = useRef<Group>(null!);
  const towel = useRef<Group>(null!);
  const lotion = useRef<Group>(null);
  const lotionModel = useRef<Group>(null);
  const cologne = useRef<Group>(null);
  const razor = useRef<Group>(null);
  const phone = useRef<Group>(null!);
  const lotionActiveRef = useRef(false);
  const cologneActiveRef = useRef(false);
  const razorActiveRef = useRef(false);
  const [showLotion, setShowLotion] = useState(false);
  const [showCologne, setShowCologne] = useState(false);
  const [showRazor, setShowRazor] = useState(false);
  const { scene: toiletBrushScene } = useGLTF(FISH_TOILET_BRUSH_GLB);
  const { scene: phoneScene } = useGLTF(SIMS_PHONE_URL);
  const phoneMesh = useMemo(() => phoneScene.clone(true), [phoneScene]);
  const toiletBrushMesh = useMemo(() => {
    const lift = toiletBrushScene.getObjectByName('BrushLift');
    if (!lift) throw new Error('Nœud BrushLift introuvable dans fish-toilet-brush.glb');
    return lift.clone(true);
  }, [toiletBrushScene]);
  useFrame(() => {
    const pose = poseRef?.current ?? cameraState.positions[actorId];
    const animation = pose?.anim;
    prepBoard.current.visible = animation === SIMS4_HOUSEHOLD.prepare[0];
    if (pose && prepBoard.current.visible) {
      // The counter top is at 93 cm. The clip's work surface is 60 cm ahead.
      prepBoard.current.position.set(pose.x + Math.sin(pose.yaw) * 60, 93, pose.z + Math.cos(pose.yaw) * 60);
      prepBoard.current.rotation.y = pose.yaw;
    }
    const drink = animation && heldSeatedDrink(animation, pose.animTime ?? 0);
    const vesselIndex = drink ? vessels.indexOf(drink) : -1;
    drinks.current.visible = vesselIndex !== -1;
    if (drinks.current.visible) {
      drinks.current.children.forEach((vessel, index) => { vessel.visible = index === vesselIndex; });
      drinkGrip.getWorldPosition(drinks.current.position);
      drinkGrip.getWorldQuaternion(drinks.current.quaternion);
    }
    brush.current.visible = SIMS4_HOUSEHOLD.teeth.some(clip => clip === animation);
    toiletBrush.current.visible = SIMS4_HOUSEHOLD.cleanToilet.some(clip => clip === animation);
    if (toiletBrush.current.visible) {
      drinkGrip.getWorldPosition(toiletBrush.current.position);
      drinkGrip.getWorldQuaternion(toiletBrush.current.quaternion);
    }
    plate.current.visible = !meal.current.plate && SIMS4_HOUSEHOLD.dishes.some(clip => clip === animation);
    const activeSlot = getActiveSlot?.();
    towel.current.visible = activeSlot?.slotId === 'dry-with-towel' && SIMS4_DRY_TOWEL_CLIPS.some(clip => clip === animation);
    if (towel.current.visible) {
      grip.getWorldPosition(towel.current.position);
      grip.getWorldQuaternion(towel.current.quaternion);
    }
    const applyingLotion = activeSlot?.slotId === 'apply-lotion' && isLotionClip(animation);
    if (applyingLotion !== lotionActiveRef.current) {
      lotionActiveRef.current = applyingLotion;
      setShowLotion(applyingLotion);
    }
    if (lotion.current) {
      lotion.current.visible = applyingLotion;
      if (applyingLotion) {
        const sprayingLotion = isCologneClip(animation);
        const lotionHand = animation === 'a2o_bathtub_takeBath_washLeftArm_x' ? drinkGrip : grip;
        lotionHand.getWorldPosition(lotion.current.position);
        lotionHand.getWorldQuaternion(lotion.current.quaternion);
        if (lotionModel.current) {
          if (sprayingLotion) {
            lotionModel.current.position.set(0, -6, 0);
            lotionModel.current.rotation.set(0, 0, 0);
          } else {
            lotionModel.current.position.set(0, 4, 0);
            lotionModel.current.rotation.set(Math.PI, 0, 0);
          }
        }
      }
    }
    const applyingCologne = !applyingLotion && isCologneClip(animation);
    if (applyingCologne !== cologneActiveRef.current) {
      cologneActiveRef.current = applyingCologne;
      setShowCologne(applyingCologne);
    }
    if (cologne.current) {
      cologne.current.visible = applyingCologne;
      if (applyingCologne) {
        grip.getWorldPosition(cologne.current.position);
        grip.getWorldQuaternion(cologne.current.quaternion);
      }
    }
    const shavingMirror = isMirrorShaveClip(animation);
    if (shavingMirror !== razorActiveRef.current) {
      razorActiveRef.current = shavingMirror;
      setShowRazor(shavingMirror);
    }
    if (razor.current) {
      razor.current.visible = shavingMirror;
      if (shavingMirror) {
        drinkGrip.getWorldPosition(razor.current.position);
        drinkGrip.getWorldQuaternion(razor.current.quaternion);
      }
    }
    const usingStandingPhone = Boolean(animation && STANDING_PHONE_CLIPS.has(animation));
    phone.current.visible = usingStandingPhone;
    if (phone.current.visible) {
      drinkGrip.getWorldPosition(phone.current.position);
      drinkGrip.getWorldQuaternion(phone.current.quaternion);
    }
    if (brush.current.visible) brushHandle.current.position.y = TOOTHBRUSH_TIP_Z - brushLength.current;
    const held = brush.current.visible ? brush.current : plate.current.visible ? plate.current : null;
    if (!held) return;
    grip.getWorldPosition(held.position);
    grip.getWorldQuaternion(held.quaternion);
  });
  return <>
    <group ref={prepBoard} visible={false}>
      <mesh position-y={0.75}>
        <boxGeometry args={[26, 1.5, 19]} />
        <meshStandardMaterial color="#a67846" />
      </mesh>

    </group>
    <SimsCleaningProps rig={rig} actorId={actorId} getPose={() => poseRef?.current ?? cameraState.positions[actorId]} />
    <group ref={drinks} name={`${actorId}-seated-drink`} visible={false}>
      {vessels.map(({ name, prop }) => <group key={name}><SimsDrinkVessel prop={prop} /></group>)}
    </group>
    <group ref={brush} name={`${actorId}-toothbrush`} visible={false}>
      <group position-y={TOOTHBRUSH_HANDLE_Y}>
        <group quaternion={TOOTHBRUSH_ROTATION}>
          <group ref={brushHandle}>
            <OralBToothbrush onSize={size => { brushLength.current = size.y; }} />
          </group>
        </group>
      </group>
    </group>
    <group ref={toiletBrush} name={`${actorId}-toilet-brush`} visible={false}>
      <group scale={100} position={[0, 24, 0]} rotation={[Math.PI, 0, 0]}>
        <primitive object={toiletBrushMesh} />
      </group>
    </group>
    <group ref={plate} name={`${actorId}-dish`} visible={false}>
      <group position-y={PLATE_RADIUS} quaternion={PLATE_TILT}><RedPlate /></group>
    </group>
    <group ref={towel} name={`${actorId}-bath-towel`} visible={false}>
      <group scale={0.55}><TowelHangingLargeRed /></group>
    </group>
    {showLotion && (
      <Suspense fallback={null}>
        <group ref={lotion} name={`${actorId}-mixa-bebe`} visible={false}>
          <group ref={lotionModel} position={[0, 4, 0]} rotation={[Math.PI, 0, 0]} scale={0.75}><MixaBebe /></group>
        </group>
      </Suspense>
    )}
    {showCologne && (
      <Suspense fallback={null}>
        <group ref={cologne} name={`${actorId}-habit-rouge`} visible={false}>
          <group position={[0, -1, 0]}><GuerlainHabitRouge /></group>
        </group>
      </Suspense>
    )}
    {showRazor && (
      <Suspense fallback={null}>
        <group ref={razor} name={`${actorId}-oneblade`} visible={false}>
          <group position={[0, 3.0, -1.5]} rotation={[0, 0, Math.PI]}><OneBlade /></group>
        </group>
      </Suspense>
    )}
    <group ref={phone} name={`${actorId}-standing-phone`} visible={false}>
      <primitive object={phoneMesh} scale={100} position={[0, -1.5, 0]} rotation={[Math.PI / 2, 0, Math.PI / 2]} />
    </group>
  </>;
}
