import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTFClone } from '../useGLTFClone';
import { GLB_DOUBLE_VENUS_PENDANT } from '../items/DoubleVenusPendant';

export interface Sims4PendantHandle {
  update: (delta: number, reset?: boolean) => void;
}

interface Props {
  rig: THREE.Object3D;
  visible: boolean;
  shadows: boolean;
  cordColor?: string;
}

const SIMS4_LARA_PENDANT_COLORS: Record<string, string> = {
  'marissa-sim': '#555555',
  'rosanna-sim': '#d91e18',
  'delphina-sim': '#e8e8e8',
  'cha-sim': '#181818',
  'sabira-sim': '#e0b800',
  'sara-sim': '#b80719',
  'helena-sim': '#e8e8e8',
  'angelina-sim': '#181818',
  'sandra-sim': '#444444',
  'safa-sim': '#d8ccb4',
  'rajaa-sim': '#4b5320',
  'lgbta-sim': '#ff0055',
};

export function hasSims4LaraPendant(actorId: string): boolean {
  return Object.prototype.hasOwnProperty.call(SIMS4_LARA_PENDANT_COLORS, actorId);
}

export function sims4LaraPendantCordColor(actorId: string): string {
  return SIMS4_LARA_PENDANT_COLORS[actorId] ?? '#b80719';
}

export function sims4LaraPendantColorForGlb(glbPath: string | undefined): string | undefined {
  if (!glbPath) return undefined;
  const match = glbPath.match(/sims4_([a-z0-9]+)(?:_hair\d+)?\.glb$/i);
  if (!match) return undefined;
  return SIMS4_LARA_PENDANT_COLORS[`${match[1].toLowerCase()}-sim`];
}

// Sims 4 auRig bind pose is in metres (neck bone y=1.6066m, z=-0.0361m).
// Cord hugs the base of the neck, sloping slightly forward onto the upper chest.
const CORD_RADIUS = 0.0007;
const BAIL_Y = 3.86;
const COM_Y = 1.96;
const LENGTH = BAIL_Y - COM_Y;
const DOWN = new THREE.Vector3(0, -1, 0);

const ANCHOR_LOCAL = new THREE.Vector3(0, -0.018, 0.062);

export const Sims4Pendant = forwardRef<Sims4PendantHandle, Props>(function Sims4Pendant(
  { rig, visible, shadows, cordColor = '#b80719' }, ref,
) {
  const { scene: pendantScene } = useGLTFClone(GLB_DOUBLE_VENUS_PENDANT);

  const built = useMemo(() => {
    const neck = rig.getObjectByName('b__Neck__') as THREE.Bone | null;
    if (!neck) throw new Error('Sims4Pendant requires b__Neck__ bone');

    rig.updateMatrixWorld(true);
    const restWorld = new THREE.Quaternion();
    neck.getWorldQuaternion(restWorld);
    const rigWorld = new THREE.Quaternion();
    rig.getWorldQuaternion(rigWorld);
    // Express neck's orientation relative to rig root so the necklace stays level in rig space.
    const neckInRig = rigWorld.clone().invert().multiply(restWorld);

    const root = new THREE.Group();
    root.name = 'sims4_lara_necklace';
    root.quaternion.copy(neckInRig).invert();

    // Elliptical cord hugging the base of the Sims 4 neck (sloped slightly down in front).
    const points = Array.from({ length: 65 }, (_, i) => {
      const a = (i / 64) * Math.PI * 2;
      const cos = Math.cos(a);
      const x = 0.052 * Math.sin(a);
      const z = 0.014 + 0.048 * cos;
      const y = -0.005 - 0.013 * cos;
      return new THREE.Vector3(x, y, z);
    });
    const cordGeometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 64, CORD_RADIUS, 6, true);
    const cordMaterial = new THREE.MeshStandardMaterial({ color: cordColor, roughness: 0.75, metalness: 0.05 });
    const cord = new THREE.Mesh(cordGeometry, cordMaterial);
    cord.name = 'sims4_lara_elastic_cord';
    cord.userData.isNecklaceCord = true;
    root.add(cord);

    const pendant = new THREE.Group();
    pendant.name = 'sims4_lara_double_venus_pendant';
    pendantScene.scale.set(1, 1, 1);
    pendantScene.position.set(0, -BAIL_Y * 0.01, 0);
    pendantScene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.userData.isPendant = true;
      }
    });
    pendant.add(pendantScene);
    root.add(pendant);

    const anchor = new THREE.Vector3();
    const centre = new THREE.Vector3();
    const velocity = new THREE.Vector3();
    const lastAnchor = new THREE.Vector3();
    const forward = new THREE.Vector3();
    const side = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const localCentre = new THREE.Vector3();
    const frame = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    let initialized = false;

    function update(delta: number, reset = false) {
      root.updateWorldMatrix(true, false);
      root.localToWorld(anchor.copy(ANCHOR_LOCAL));
      root.getWorldScale(scale);
      const worldLength = LENGTH * 0.01 * scale.x;
      if (initialized && !reset && delta === 0 && anchor.equals(lastAnchor)) return;

      const teleported = initialized && anchor.distanceTo(lastAnchor) > 1.8 * scale.x;
      if (!initialized || reset || teleported) {
        centre.copy(anchor).addScaledVector(DOWN, worldLength);
        velocity.set(0, 0, 0);
        initialized = true;
      } else if (delta > 0) {
        const steps = Math.ceil(delta / (1 / 120));
        const dt = delta / steps;
        for (let i = 0; i < steps; i++) {
          velocity.y -= 9.81 * scale.x * dt;
          velocity.multiplyScalar(Math.exp(-5 * dt));
          centre.addScaledVector(velocity, dt);
          direction.subVectors(centre, anchor).normalize();
          centre.copy(anchor).addScaledVector(direction, worldLength);
          velocity.addScaledVector(direction, -velocity.dot(direction));
        }
      } else if (!anchor.equals(lastAnchor)) {
        centre.copy(anchor).addScaledVector(DOWN, worldLength);
        velocity.set(0, 0, 0);
      }

      direction.subVectors(centre, anchor).normalize();
      root.worldToLocal(localCentre.copy(anchor));
      pendant.position.copy(localCentre);
      tmp.copy(anchor).add(direction);
      root.worldToLocal(tmp).sub(localCentre).normalize().negate();
      // Keep the Double Venus symbol facing forward while swinging gently around its bail.
      const x = side.set(1, 0, 0).cross(tmp).cross(tmp).negate().normalize();
      const z = forward.crossVectors(x, tmp).normalize();
      frame.makeBasis(x, tmp, z);
      pendant.quaternion.setFromRotationMatrix(frame);
      lastAnchor.copy(anchor);
    }

    return {
      neck,
      root,
      cordGeometry,
      cordMaterial,
      update,
      reset: () => { initialized = false; },
    };
  }, [rig, pendantScene]);

  useImperativeHandle(ref, () => ({ update: built.update }), [built]);

  useLayoutEffect(() => {
    built.cordMaterial.color.set(cordColor);
  }, [built, cordColor]);

  useLayoutEffect(() => {
    built.neck.add(built.root);
    built.reset();
    return () => {
      built.neck.remove(built.root);
    };
  }, [built]);

  useLayoutEffect(() => {
    built.root.visible = visible;
    built.reset();
    built.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = obj.receiveShadow = shadows;
      }
    });
  }, [built, visible, shadows]);

  useLayoutEffect(() => () => {
    built.cordGeometry.dispose();
    built.cordMaterial.dispose();
  }, [built]);

  return null;
});
