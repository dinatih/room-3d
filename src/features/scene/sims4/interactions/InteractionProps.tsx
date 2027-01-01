import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { AnimationMixer, type Group, type Object3D } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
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
import { GuerlainHabitRouge, Kejserlig90511501, MASSAGE_BOTTLE_GRIP_SCALE, MixaBebe, OneBlade, OralBToothbrush, RedPlate, TowelHangingLargeRed } from '../../items/staticGlbCatalog';
import {
  resolveSims4PropBone,
  resolveSims4PropVisible,
  type Sims4ClipPlacement,
  type Sims4PropAttachment,
} from '../../../sims4-comparison/sims4Types';
import { getPlacementAssetUrl, SIMS_PHONE_URL } from '../assetPaths';
import { ReservationHandler } from '../reservations/reservationHandler';

import { PLATE_RADIUS, PLATE_TILT, TOOTHBRUSH_HANDLE_Y, TOOTHBRUSH_ROTATION, TOOTHBRUSH_TIP_Z } from './objectContacts';
import { heldSeatedDrink, SIMS_DRINK_GRIP, SIMS_SEATED_DRINKS } from '../postures/seatedDrinks';
import { SimsDrinkVessel } from '../objects/DrinkVessel';
import { SimsCleaningProps } from './CleaningProps';
import { HAIR_SALON_SCISSORS_CLIP, HAIR_SALON_SCISSORS_GLB } from './hairSalon';

import type { MealProps } from '../objects/MealProps';

const vessels = [...SIMS_SEATED_DRINKS];

const STANDING_PHONE_CLIPS = new Set<string>(SIMS4_PHONE_STANDING_CLIPS);
const MIRROR_SHAVE_CLIPS = new Set<string>([
  ...SIMS4_SHAVE_ROUTINES.faceMirror,
  SIMS4_SHAVE_VARIANTS.faceMirrorNick,
]);
const COLOGNE_CLIPS = new Set<string>(SIMS4_HOUSEHOLD.cologne);
const LOTION_CLIPS = new Set<string>(SIMS4_APPLY_LOTION_CLIPS);

const placementCache = new Map<string, Sims4PropAttachment | null>();
const placementLoads = new Map<string, Promise<Sims4PropAttachment | null>>();

function loadPropAttachment(clip: string): Promise<Sims4PropAttachment | null> {
  const existing = placementLoads.get(clip);
  if (existing) return existing;
  const promise = fetch(getPlacementAssetUrl(clip))
    .then(async response => {
      if (response.status === 404) {
        placementCache.set(clip, null);
        return null;
      }
      if (!response.ok) throw new Error(`Placement indisponible (${response.status})`);
      const data = await response.json() as Sims4ClipPlacement;
      const attachment = data.propAttachment ?? null;
      placementCache.set(clip, attachment);
      return attachment;
    })
    .catch(error => {
      placementLoads.delete(clip);
      throw error;
    });
  placementLoads.set(clip, promise);
  return promise;
}

function getPropAttachment(clip?: string): Sims4PropAttachment | null | undefined {
  if (!clip) return undefined;
  return placementCache.get(clip);
}

export const isMirrorShaveClip = (clip?: string) => Boolean(clip && MIRROR_SHAVE_CLIPS.has(clip));
export const isCologneClip = (clip?: string) => Boolean(clip && COLOGNE_CLIPS.has(clip));
export const isLotionClip = (clip?: string) => Boolean(clip && LOTION_CLIPS.has(clip));

function isDynamicPropVisible(clip: string | undefined, child: string, time: number, defaultVisible = true): boolean {
  const attachment = getPropAttachment(clip);
  if (!attachment) return false;
  return resolveSims4PropVisible(child, attachment, time, defaultVisible);
}

function isShavingCreamVisible(clip: string | undefined, time: number): boolean {
  const attachment = getPropAttachment(clip);
  if (!attachment?.visibilityEvents?.some(event => event.child.toLowerCase() === 'shavingcream')) return false;
  return resolveSims4PropVisible('shavingCream', attachment, time, false);
}

export function isMirrorRazorVisible(clip?: string, time = 0) {
  return isMirrorShaveClip(clip) && isDynamicPropVisible(clip, 'razor', time);
}

export function isHeldRazorActive() {
  return Object.values(cameraState.positions).some(pose => isMirrorRazorVisible(pose?.anim, pose?.animTime ?? 0));
}

export function isHeldLotionActive() {
  const occupant = ReservationHandler.getOccupant('mixa-bebe', 'apply-lotion');
  const lotionBusy = Boolean(occupant && isLotionClip(cameraState.positions[occupant]?.anim));
  if (lotionBusy) return true;
  return Object.values(cameraState.positions).some(pose => isShavingCreamVisible(pose?.anim, pose?.animTime ?? 0));
}

export function isHeldCologneActive() {
  const lotionOccupant = ReservationHandler.getOccupant('mixa-bebe', 'apply-lotion');
  return Object.entries(cameraState.positions).some(([id, pose]) =>
    isCologneClip(pose?.anim)
    && id !== lotionOccupant
    && isDynamicPropVisible(pose?.anim, 'cologne', pose?.animTime ?? 0),
  );
}

function ToiletBrushProp() {
  const { scene } = useGLTF(FISH_TOILET_BRUSH_GLB);
  const mesh = useMemo(() => {
    const lift = scene.getObjectByName('BrushLift');
    if (!lift) throw new Error('Nœud BrushLift introuvable dans fish-toilet-brush.glb');
    return lift.clone(true);
  }, [scene]);
  return <primitive object={mesh} />;
}

function StandingPhoneProp() {
  const { scene } = useGLTF(SIMS_PHONE_URL);
  const mesh = useMemo(() => scene.clone(true), [scene]);
  return <primitive object={mesh} scale={100} position={[0, -1.5, 0]} rotation={[Math.PI / 2, 0, Math.PI / 2]} />;
}

function syncFlag(ref: RefObject<boolean>, next: boolean, set: (value: boolean) => void) {
  if (next !== ref.current) {
    ref.current = next;
    set(next);
  }
}

let interactionPropsPreloaded = false;

function preloadInteractionProps() {
  if (interactionPropsPreloaded) return;
  interactionPropsPreloaded = true;
  useGLTF.preload(FISH_TOILET_BRUSH_GLB);
  useGLTF.preload(SIMS_PHONE_URL);
  OralBToothbrush.preload();
  RedPlate.preload();
  Kejserlig90511501.preload();
  TowelHangingLargeRed.preload();
  MixaBebe.preload();
  GuerlainHabitRouge.preload();
  OneBlade.preload();
  for (const clip of [...MIRROR_SHAVE_CLIPS, ...COLOGNE_CLIPS]) {
    void loadPropAttachment(clip);
  }
}

export type InteractionPose = { x: number; y: number; z: number; yaw: number; anim?: string; animTime?: number };
export type SpaBottlePose = { attachment: Sims4PropAttachment; time: number };
export type HairScissorsPose = { time: number; duration: number };

function HairScissorsProp({ poseRef }: { poseRef: RefObject<HairScissorsPose | undefined> }) {
  const { scene } = useGLTF(`/${HAIR_SALON_SCISSORS_GLB}`);
  const { animations } = useGLTF(`/${HAIR_SALON_SCISSORS_CLIP}`);
  const cloned = useMemo(() => {
    const root = clone(scene);
    root.scale.setScalar(100);
    root.traverse(obj => {
      if ((obj as { isMesh?: boolean }).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    return root;
  }, [scene]);
  const animRef = useRef<{ mixer: AnimationMixer; action: NonNullable<ReturnType<AnimationMixer['clipAction']>> } | null>(null);
  useLayoutEffect(() => {
    const clip = animations[0];
    if (!clip) return;
    const mixer = new AnimationMixer(cloned);
    const action = mixer.clipAction(clip);
    if (!action) return;
    action.play();
    action.paused = true;
    animRef.current = { mixer, action };
    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(cloned);
      animRef.current = null;
    };
  }, [cloned, animations]);
  useFrame(() => {
    const rt = animRef.current;
    const pose = poseRef.current;
    if (!rt || !pose) return;
    const dur = rt.action.getClip().duration;
    rt.action.time = Math.max(0, Math.min(dur, pose.time));
    rt.mixer.update(0);
  });
  return <primitive object={cloned} />;
}

export function SimsInteractionProps({ rig, actorId, meal, poseRef, spaBottle, hairScissors, getActiveSlot }: {
  rig: Object3D;
  actorId: string;
  meal: RefObject<MealProps>;
  poseRef?: RefObject<InteractionPose | undefined>;
  spaBottle?: RefObject<SpaBottlePose | undefined>;
  hairScissors?: RefObject<HairScissorsPose | undefined>;
  getActiveSlot?: () => { objectId?: string; slotId?: string } | undefined;
}) {
  useEffect(preloadInteractionProps, []);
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

  const prepBoard = useRef<Group>(null);
  const drinks = useRef<Group>(null);
  const brush = useRef<Group>(null);
  const brushHandle = useRef<Group>(null);
  const brushLength = useRef(0);
  const toiletBrush = useRef<Group>(null);
  const plate = useRef<Group>(null);
  const towel = useRef<Group>(null);
  const lotion = useRef<Group>(null);
  const lotionModel = useRef<Group>(null);
  const cologne = useRef<Group>(null);
  const razor = useRef<Group>(null);
  const phone = useRef<Group>(null);
  const scissors = useRef<Group>(null);

  const prepBoardActiveRef = useRef(false);
  const drinkIndexRef = useRef(-1);
  const brushActiveRef = useRef(false);
  const toiletBrushActiveRef = useRef(false);
  const plateActiveRef = useRef(false);
  const towelActiveRef = useRef(false);
  const lotionActiveRef = useRef(false);
  const cologneActiveRef = useRef(false);
  const razorActiveRef = useRef(false);
  const phoneActiveRef = useRef(false);
  const scissorsActiveRef = useRef(false);

  const [showPrepBoard, setShowPrepBoard] = useState(false);
  const [activeDrinkIndex, setActiveDrinkIndex] = useState(-1);
  const [showBrush, setShowBrush] = useState(false);
  const [showToiletBrush, setShowToiletBrush] = useState(false);
  const [showPlate, setShowPlate] = useState(false);
  const [showTowel, setShowTowel] = useState(false);
  const [showLotion, setShowLotion] = useState(false);
  const [showCologne, setShowCologne] = useState(false);
  const [showRazor, setShowRazor] = useState(false);
  const [showPhone, setShowPhone] = useState(false);
  const [showScissors, setShowScissors] = useState(false);

  useFrame(() => {
    const pose = poseRef?.current ?? cameraState.positions[actorId];
    const animation = pose?.anim;

    const preparing = animation === SIMS4_HOUSEHOLD.prepare[0];
    syncFlag(prepBoardActiveRef, preparing, setShowPrepBoard);
    if (prepBoard.current) {
      prepBoard.current.visible = preparing;
      if (pose && preparing) {
        // The counter top is at 93 cm. The clip's work surface is 60 cm ahead.
        prepBoard.current.position.set(pose.x + Math.sin(pose.yaw) * 60, 93, pose.z + Math.cos(pose.yaw) * 60);
        prepBoard.current.rotation.y = pose.yaw;
      }
    }

    const drink = animation && heldSeatedDrink(animation, pose.animTime ?? 0);
    const vesselIndex = drink ? vessels.indexOf(drink) : -1;
    if (vesselIndex !== drinkIndexRef.current) {
      drinkIndexRef.current = vesselIndex;
      setActiveDrinkIndex(vesselIndex);
    }
    if (drinks.current) {
      drinks.current.visible = vesselIndex !== -1;
      if (vesselIndex !== -1) {
        drinkGrip.getWorldPosition(drinks.current.position);
        drinkGrip.getWorldQuaternion(drinks.current.quaternion);
      }
    }

    const brushingTeeth = SIMS4_HOUSEHOLD.teeth.some(clip => clip === animation);
    syncFlag(brushActiveRef, brushingTeeth, setShowBrush);
    if (brush.current) {
      brush.current.visible = brushingTeeth;
      if (brushingTeeth) {
        if (brushHandle.current) brushHandle.current.position.y = TOOTHBRUSH_TIP_Z - brushLength.current;
        grip.getWorldPosition(brush.current.position);
        grip.getWorldQuaternion(brush.current.quaternion);
      }
    }

    const cleaningToilet = SIMS4_HOUSEHOLD.cleanToilet.some(clip => clip === animation);
    syncFlag(toiletBrushActiveRef, cleaningToilet, setShowToiletBrush);
    if (toiletBrush.current) {
      toiletBrush.current.visible = cleaningToilet;
      if (cleaningToilet) {
        drinkGrip.getWorldPosition(toiletBrush.current.position);
        drinkGrip.getWorldQuaternion(toiletBrush.current.quaternion);
      }
    }

    const holdingPlate = !meal.current.plate && SIMS4_HOUSEHOLD.dishes.some(clip => clip === animation);
    syncFlag(plateActiveRef, holdingPlate, setShowPlate);
    if (plate.current) {
      plate.current.visible = holdingPlate;
      if (holdingPlate) {
        grip.getWorldPosition(plate.current.position);
        grip.getWorldQuaternion(plate.current.quaternion);
      }
    }

    const activeSlot = getActiveSlot?.();
    const dryingWithTowel = activeSlot?.slotId === 'dry-with-towel' && SIMS4_DRY_TOWEL_CLIPS.some(clip => clip === animation);
    syncFlag(towelActiveRef, dryingWithTowel, setShowTowel);
    if (towel.current) {
      towel.current.visible = dryingWithTowel;
      if (dryingWithTowel) {
        grip.getWorldPosition(towel.current.position);
        grip.getWorldQuaternion(towel.current.quaternion);
      }
    }

    const animTime = pose?.animTime ?? 0;
    const attachment = getPropAttachment(animation);
    const handFor = (child: string, fallback: 'b__R_Stigmata' | 'b__L_Stigmata') =>
      (resolveSims4PropBone(child, attachment, animTime) ?? fallback) === 'b__L_Stigmata' ? grip : drinkGrip;

    const applyingShavingCream = isShavingCreamVisible(animation, animTime);
    const spa = spaBottle?.current;
    const pouringMassageOil = spa && resolveSims4PropVisible('bottlemassage', spa.attachment, spa.time, false);
    const applyingLotion = Boolean(pouringMassageOil) || (activeSlot?.slotId === 'apply-lotion' && isLotionClip(animation)) || applyingShavingCream;
    syncFlag(lotionActiveRef, applyingLotion, setShowLotion);
    if (lotion.current) {
      lotion.current.visible = applyingLotion;
      if (applyingLotion) {
        const uprightLotion = applyingShavingCream || isCologneClip(animation);
        const massageGrip = pouringMassageOil && resolveSims4PropBone('bottlemassage', spa.attachment, spa.time);
        const lotionHand = massageGrip
          ? rig.getObjectByName(massageGrip)!
          : applyingShavingCream
          ? handFor('shavingCream', 'b__R_Stigmata')
          : animation === 'a2o_bathtub_takeBath_washLeftArm_x' ? drinkGrip : grip;
        lotionHand.getWorldPosition(lotion.current.position);
        lotionHand.getWorldQuaternion(lotion.current.quaternion);
        if (lotionModel.current) {
          lotionModel.current.scale.setScalar(massageGrip ? MASSAGE_BOTTLE_GRIP_SCALE : 0.75);
          if (massageGrip) {
            lotionModel.current.position.set(0, 0, 0);
            lotionModel.current.rotation.set(0, 0, 0);
          } else if (uprightLotion) {
            lotionModel.current.position.set(0, -6, 0);
            lotionModel.current.rotation.set(0, 0, 0);
          } else {
            lotionModel.current.position.set(0, 4, 0);
            lotionModel.current.rotation.set(Math.PI, 0, 0);
          }
        }
      }
    }

    const applyingCologne = !applyingLotion && isCologneClip(animation) && isDynamicPropVisible(animation, 'cologne', animTime);
    syncFlag(cologneActiveRef, applyingCologne, setShowCologne);
    if (cologne.current) {
      cologne.current.visible = applyingCologne;
      if (applyingCologne) {
        const cologneHand = handFor('cologne', 'b__L_Stigmata');
        cologneHand.getWorldPosition(cologne.current.position);
        cologneHand.getWorldQuaternion(cologne.current.quaternion);
      }
    }

    const shavingMirror = isMirrorRazorVisible(animation, animTime);
    syncFlag(razorActiveRef, shavingMirror, setShowRazor);
    if (razor.current) {
      razor.current.visible = shavingMirror;
      if (shavingMirror) {
        const razorHand = handFor('razor', 'b__R_Stigmata');
        razorHand.getWorldPosition(razor.current.position);
        razorHand.getWorldQuaternion(razor.current.quaternion);
      }
    }

    const usingStandingPhone = Boolean(animation && STANDING_PHONE_CLIPS.has(animation));
    syncFlag(phoneActiveRef, usingStandingPhone, setShowPhone);
    if (phone.current) {
      phone.current.visible = usingStandingPhone;
      if (usingStandingPhone) {
        drinkGrip.getWorldPosition(phone.current.position);
        drinkGrip.getWorldQuaternion(phone.current.quaternion);
      }
    }

    const cuttingHair = Boolean(hairScissors?.current);
    syncFlag(scissorsActiveRef, cuttingHair, setShowScissors);
    if (scissors.current) {
      scissors.current.visible = cuttingHair;
      if (cuttingHair) {
        drinkGrip.getWorldPosition(scissors.current.position);
        drinkGrip.getWorldQuaternion(scissors.current.quaternion);
      }
    }
  });

  return <>
    {showPrepBoard && (
      <group ref={prepBoard} visible={false}>
        <mesh position-y={0.75}>
          <boxGeometry args={[26, 1.5, 19]} />
          <meshStandardMaterial color="#a67846" />
        </mesh>
      </group>
    )}
    <SimsCleaningProps rig={rig} actorId={actorId} getPose={() => poseRef?.current ?? cameraState.positions[actorId]} />
    {activeDrinkIndex !== -1 && (
      <Suspense fallback={null}>
        <group ref={drinks} name={`${actorId}-seated-drink`} visible={false}>
          <SimsDrinkVessel prop={vessels[activeDrinkIndex].prop} />
        </group>
      </Suspense>
    )}
    {showBrush && (
      <Suspense fallback={null}>
        <group ref={brush} name={`${actorId}-toothbrush`} visible={false}>
          <group position-y={TOOTHBRUSH_HANDLE_Y}>
            <group quaternion={TOOTHBRUSH_ROTATION}>
              <group ref={brushHandle}>
                <OralBToothbrush onSize={size => { brushLength.current = size.y; }} />
              </group>
            </group>
          </group>
        </group>
      </Suspense>
    )}
    {showToiletBrush && (
      <Suspense fallback={null}>
        <group ref={toiletBrush} name={`${actorId}-toilet-brush`} visible={false}>
          <group scale={100} position={[0, 24, 0]} rotation={[Math.PI, 0, 0]}>
            <ToiletBrushProp />
          </group>
        </group>
      </Suspense>
    )}
    {showPlate && (
      <Suspense fallback={null}>
        <group ref={plate} name={`${actorId}-dish`} visible={false}>
          <group position-y={PLATE_RADIUS} quaternion={PLATE_TILT}><RedPlate /></group>
        </group>
      </Suspense>
    )}
    {showTowel && (
      <Suspense fallback={null}>
        <group ref={towel} name={`${actorId}-bath-towel`} visible={false}>
          <group scale={0.55}><TowelHangingLargeRed /></group>
        </group>
      </Suspense>
    )}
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
    {showPhone && (
      <Suspense fallback={null}>
        <group ref={phone} name={`${actorId}-standing-phone`} visible={false}>
          <StandingPhoneProp />
        </group>
      </Suspense>
    )}
    {showScissors && hairScissors && (
      <Suspense fallback={null}>
        <group ref={scissors} name={`${actorId}-hair-scissors`} visible={false}>
          <HairScissorsProp poseRef={hairScissors} />
        </group>
      </Suspense>
    )}
  </>;
}
