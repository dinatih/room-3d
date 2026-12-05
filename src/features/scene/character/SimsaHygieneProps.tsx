import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Quaternion, Vector2, Vector3, type Group, type Object3D } from 'three';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
import { LOUNGE_DRINK_SEQUENCES } from '../../sims4-comparison/sims4LoungeDrinks';
import { cameraState } from '../cameraState';
import { OralBToothbrush } from '../items/OralBToothbrush';
import { RedPlate } from '../items/RedPlate';

const UP = new Vector3(0, 1, 0);
// The start clips parent both objects to the left stigmata. In the brushing
// loop the lip is about 9 cm ahead of that grip in its local frame.
const BRUSH_REACH = 9;
const BRUSH_TILT = new Quaternion().setFromUnitVectors(UP, new Vector3(0, 2, BRUSH_REACH).normalize());
const PLATE_TILT = new Quaternion().setFromUnitVectors(UP, new Vector3(-1, 0, -1).normalize());
const PLATE_RADIUS = 10.5;

const vessels = LOUNGE_DRINK_SEQUENCES.map(drink => {
  const { shape, height, radius } = drink.prop;
  const profile = shape === 'bottle'
    ? [[0, 0], [1, 0], [1, 0.72], [0.36, 0.86], [0.36, 1]]
    : shape === 'stemmed'
      ? [[0, 0], [0.7, 0], [0.7, 0.04], [0.13, 0.05], [0.13, 0.42], [0.57, 0.46], [1, 0.68], [0.9, 1], [0.85, 1]]
      : [[0, 0], [0.72, 0], [1, 1], [0.94, 1], [0.72, 0.08], [0, 0.08]];
  return { ...drink, profile: profile.map(([x, y]) => new Vector2(x * radius, y * height)) };
});

export function SimsaHygieneProps({ rig, actorId }: { rig: Object3D; actorId: string }) {
  const grip = useMemo(() => {
    const bone = rig.getObjectByName('b__L_Stigmata');
    if (!bone) throw new Error('Repère de prise auRig introuvable pour Simsa');
    return bone;
  }, [rig]);
  const drinkGrip = useMemo(() => {
    const bone = rig.getObjectByName('b__R_Stigmata');
    if (!bone) throw new Error('Repère de prise du verre auRig introuvable');
    return bone;
  }, [rig]);
  const sponge = useRef<Group>(null!);
  const drinks = useRef<Group>(null!);
  const brush = useRef<Group>(null!);
  const brushHandle = useRef<Group>(null!);
  const brushLength = useRef(0);
  const plate = useRef<Group>(null!);
  useFrame(() => {
    const animation = cameraState.positions[actorId]?.anim;
    const vesselIndex = vessels.findIndex(vessel => animation && vessel.clips.includes(animation));
    drinks.current.visible = vesselIndex !== -1;
    if (drinks.current.visible) {
      drinks.current.children.forEach((vessel, index) => { vessel.visible = index === vesselIndex; });
      drinkGrip.getWorldPosition(drinks.current.position);
      drinkGrip.getWorldQuaternion(drinks.current.quaternion);
    }
    const cleaningSink = SIMS4_HOUSEHOLD.cleanSink.some(clip => clip === animation);
    const cleaningCounter = SIMS4_HOUSEHOLD.cleanCounter.some(clip => clip === animation);
    sponge.current.visible = cleaningSink || cleaningCounter;
    if (sponge.current.visible) {
      const hand = cleaningSink ? grip : drinkGrip;
      hand.getWorldPosition(sponge.current.position);
      hand.getWorldQuaternion(sponge.current.quaternion);
    }
    brush.current.visible = SIMS4_HOUSEHOLD.teeth.some(clip => clip === animation);
    plate.current.visible = SIMS4_HOUSEHOLD.dishes.some(clip => clip === animation);
    if (brush.current.visible) brushHandle.current.position.y = BRUSH_REACH - brushLength.current;
    const held = brush.current.visible ? brush.current : plate.current.visible ? plate.current : null;
    if (!held) return;
    grip.getWorldPosition(held.position);
    grip.getWorldQuaternion(held.quaternion);
  });
  return <>
    <group ref={sponge} name={`${actorId}-cleaning-sponge`} visible={false}>
      <mesh>
        <boxGeometry args={[7, 2, 4]} />
        <meshStandardMaterial color="#e5c25b" roughness={0.9} />
      </mesh>
    </group>
    <group ref={drinks} name={`${actorId}-lounge-drink`} visible={false}>
      {vessels.map(({ name, prop, profile }) => (
        <group key={name} position-y={-prop.gripHeight}>
          <mesh>
            <latheGeometry args={[profile, 16]} />
            <meshStandardMaterial color={prop.color} roughness={0.25} />
          </mesh>
          {prop.shape === 'straw' && <mesh position={[prop.radius / 2, prop.height, 0]}>
            <cylinderGeometry args={[0.25, 0.25, prop.height * 0.8, 8]} />
            <meshStandardMaterial color="#f4ead8" />
          </mesh>}
        </group>
      ))}
    </group>
    <group ref={brush} name={`${actorId}-toothbrush`} visible={false}>
      <group quaternion={BRUSH_TILT}>
        <group ref={brushHandle}>
          <OralBToothbrush onSize={size => { brushLength.current = size.y; }} />
        </group>
      </group>
    </group>
    <group ref={plate} name={`${actorId}-dish`} visible={false}>
      <group position-y={PLATE_RADIUS} quaternion={PLATE_TILT}><RedPlate /></group>
    </group>
  </>;
}
