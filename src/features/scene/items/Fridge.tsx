import { getObjectActionIds } from '../objectActions';
import { getDefinedObject } from '../sims4/objects/definitionManager';
/** LAGAN: right-hand door, sliding crisper and automatic interior bulb. */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import * as THREE from 'three';
import { removeGlbLines, glbLocalBBox } from '@features/scene/glbUtils';
import type { SceneItemProps } from '@shared/types';
import { FURNITURE_ANCHORS } from '../sims4/postures/furnitureContacts';

export const FRIDGE_GLB = 'items/lagan30578801/lagan-animated.glb';
const GLB = FRIDGE_GLB;

export const FRIDGE_LOCAL_POSITION: [number, number, number] = [70, 0, 30];
// Le clip d'origine ouvre la porte jusqu'à ~131.85° en 1 s. 90° correspond à (PI / 2) / (131.85° en rad).
export const FRIDGE_DOOR_DURATION = (Math.PI / 2) / (2 * Math.atan2(0.9130040407180786, 0.40795058012008667));
export const FRIDGE_CRISPER_DURATION = 1;

export function Fridge({ actionState = {}, onSize, isPreview = false }: Partial<Omit<SceneItemProps, 'item'>>) {
  const { scene, animations } = useGLTFClone(GLB, true);
  const lightsHD = useSceneStore(state => !isPreview && state.layers.lightsHD);
  const sceneOpen = useSceneStore(s => s.furniture.fridge);
  const sceneCrisper = useSceneStore(s => s.extraStates['fridge-crisper-toggle']);
  const wantCrisper = isPreview ? !!actionState['fridge-crisper-toggle'] : sceneCrisper;
  const wantDoor = (isPreview ? !!actionState['fridge'] : sceneOpen) || wantCrisper;
  const runtime = useRef<{
    size: THREE.Vector3;
    mixer: THREE.AnimationMixer;
    door: THREE.AnimationAction;
    crisper: THREE.AnimationAction;
    bulb: THREE.PointLight;
    intensity: number;
  } | null>(null);
  const { invalidate } = useThree();

  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    scene.position.set(0, 0, 0);
    removeGlbLines(scene);
    const mixer = new THREE.AnimationMixer(scene);
    const action = (name: string) => {
      const clip = animations.find(c => c.name === name);
      if (!clip) throw new Error(`LAGAN: missing animation ${name}`);
      const result = mixer.clipAction(clip);
      result.play();
      // Sample both clips explicitly for sequencing and reversal at endpoints.
      result.paused = true;
      return result;
    };
    const door = action('door_open');
    const crisper = action('crisper_slide');
    mixer.update(0);
    scene.scale.setScalar(100);
    scene.rotation.y = Math.PI;
    const box = glbLocalBBox(scene);
    scene.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    scene.userData.skipMerge = true;
    scene.userData.pieMenu = {
      label: 'Réfrigérateur LAGAN',
      actions: [
        ...getObjectActionIds('fridge'),
        ...(!isPreview ? getDefinedObject('fridge')!.slots.map(slot => `smart-object:::fridge:::${slot.slotId}`) : []),
      ],
    };
    // The recessed pull is at the top corner opposite the hinge.
    const surface = scene.getObjectByName('door_surface');
    if (!(surface instanceof THREE.Mesh)) throw new Error('LAGAN: missing door surface');
    surface.geometry.computeBoundingBox();
    const doorBounds = surface.geometry.boundingBox!;
    const grip = new THREE.Object3D();
    grip.name = FURNITURE_ANCHORS.fridge;
    grip.position.set(doorBounds.min.x + 0.06, doorBounds.max.y - 0.035, doorBounds.max.z);
    surface.add(grip);
    const anchor = scene.getObjectByName('LampAnchor');
    if (!anchor) throw new Error('LAGAN: missing interior light anchor');
    const ingredient = new THREE.Object3D();
    ingredient.name = 'SimsFridgeIngredient';
    ingredient.position.set(0, -0.07, 0);
    anchor.add(ingredient);
    // Modest 20 lm interior LED, converted to centimetre scene units.
    const intensity = 20 / (4 * Math.PI) * 100 ** 2;
    const bulb = new THREE.PointLight('#fff1d6', 0, 100, 2);
    bulb.name = 'FridgeInteriorLight';
    bulb.castShadow = false;
    bulb.layers.enableAll();
    bulb.shadow.camera.layers.enableAll();
    bulb.shadow.camera.near = 0.1;
    // Shadows stay local to the appliance.
    bulb.shadow.camera.far = 150;
    bulb.shadow.mapSize.set(512, 512);
    bulb.shadow.normalBias = 0.05; // Half a millimetre in scene centimetres.
    bulb.shadow.bias = -0.1 / bulb.shadow.camera.far; // 1 mm depth offset prevents self-shadow acne.
    scene.traverse(o => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    anchor.add(bulb);
    runtime.current = { size: box.getSize(new THREE.Vector3()), mixer, door, crisper, bulb, intensity };
    invalidate();
    return () => {
      runtime.current = null;
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
      anchor.remove(bulb);
      anchor.remove(ingredient);
      surface.remove(grip);
      bulb.dispose();
    };
  }, [scene, animations, invalidate, isPreview]);

  useLayoutEffect(() => {
    onSize?.(runtime.current!.size.clone());
  }, [scene, animations, onSize]);

  useLayoutEffect(() => { runtime.current!.bulb.castShadow = lightsHD; }, [scene, animations, isPreview, invalidate, lightsHD]);

  useEffect(() => { invalidate(); }, [wantDoor, wantCrisper, invalidate]);

  useFrame((_, delta) => {
    const r = runtime.current;
    if (!r || (isPreview && actionState.previewPaused)) return;
    r.bulb.intensity = wantDoor || r.door.time > 0 ? r.intensity * (lightsHD ? 1 : 0.25) : 0;
    const doorEnd = wantDoor ? FRIDGE_DOOR_DURATION : 0;
    const drawerEnd = wantCrisper ? r.crisper.getClip().duration : 0;
    if (r.door.time === doorEnd && r.crisper.time === drawerEnd) return;
    const move = (a: THREE.AnimationAction, end: number) => {
      a.time = a.time < end ? Math.min(end, a.time + delta) : Math.max(end, a.time - delta);
    };
    if (!wantCrisper && r.crisper.time > 0) move(r.crisper, 0);
    else if (r.door.time !== doorEnd) move(r.door, doorEnd);
    else if (r.crisper.time !== drawerEnd) move(r.crisper, drawerEnd);
    r.mixer.update(0);
    const lit = wantDoor || r.door.time > 0;
    r.bulb.intensity = lit ? r.intensity * (lightsHD ? 1 : 0.25) : 0;
    if (r.door.time !== doorEnd || r.crisper.time !== drawerEnd) invalidate();
  }, -2);

  return <primitive object={scene} />;
}

