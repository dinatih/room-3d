import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Quaternion, Vector3, type Group, type Object3D } from 'three';
import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';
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

export function SimsaHygieneProps({ rig, actorId }: { rig: Object3D; actorId: string }) {
  const grip = useMemo(() => {
    const bone = rig.getObjectByName('b__L_Stigmata');
    if (!bone) throw new Error('Repère de prise auRig introuvable pour Simsa');
    return bone;
  }, [rig]);
  const brush = useRef<Group>(null!);
  const brushHandle = useRef<Group>(null!);
  const brushLength = useRef(0);
  const plate = useRef<Group>(null!);
  useFrame(() => {
    const animation = cameraState.positions[actorId]?.anim;
    brush.current.visible = SIMS4_HOUSEHOLD.teeth.some(clip => clip === animation);
    plate.current.visible = SIMS4_HOUSEHOLD.dishes.some(clip => clip === animation);
    if (brush.current.visible) brushHandle.current.position.y = BRUSH_REACH - brushLength.current;
    const held = brush.current.visible ? brush.current : plate.current.visible ? plate.current : null;
    if (!held) return;
    grip.getWorldPosition(held.position);
    grip.getWorldQuaternion(held.quaternion);
  });
  return <>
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
