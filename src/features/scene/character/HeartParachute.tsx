import { useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from 'react';
import { Group, MathUtils, Mesh, Raycaster, Vector3 } from 'three';
import { glbLocalBBox } from '../glbUtils';
import { useGLTFClone } from '../useGLTFClone';

export const HEART_PARACHUTE_MODEL = '/items/famnig27470460/Famnig27470460.glb';
const SUSPENSION_HEIGHT = 120; // cm au-dessus de l’attache dans le dos
const OPEN_SECONDS = 0.65;
const SWAY_SECONDS = 3;
const SWAY_ANGLE = MathUtils.degToRad(6);
const RISE_SECONDS = 2.4;
const RISE_HEIGHT = 500; // cm
const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);

export interface HeartParachuteHandle {
  follow(attachment: Vector3, elapsed: number): void;
  rise(elapsed: number): boolean;
  hide(): void;
}

export function HeartParachute({ ref }: { ref: Ref<HeartParachuteHandle> }) {
  const { scene } = useGLTFClone(HEART_PARACHUTE_MODEL);
  const root = useRef<Group>(null!);
  const heart = useRef<Group>(null!);
  const cord = useRef<Mesh>(null!);
  const vectors = useMemo(() => ({
    anchor: new Vector3(), back: new Vector3(), knot: new Vector3(),
    end: new Vector3(), direction: new Vector3(), release: new Vector3(), tail: new Vector3(),
  }), []);

  useLayoutEffect(() => {
    scene.scale.setScalar(1);
    const box = glbLocalBBox(scene);
    scene.scale.setScalar(100);
    scene.position.copy(box.getCenter(new Vector3())).multiplyScalar(-100);
    // Intersecte le tissu centré dans le repère du coussin, avant sa rotation.
    const surface = scene.clone();
    surface.updateMatrixWorld(true);
    const ray = new Raycaster(new Vector3(0, 0, box.getSize(new Vector3()).z * 100), new Vector3(0, 0, -1));
    ray.layers.enableAll();
    const hit = ray.intersectObject(surface, true)[0];
    if (!hit) throw new Error('Point d’attache introuvable sur le coussin cœur');
    vectors.anchor.copy(hit.point);
  }, [scene, vectors]);

  useImperativeHandle(ref, () => {
    let pitch = 0, roll = 0;
    const locateKnot = () => {
      heart.current.updateWorldMatrix(true, false);
      heart.current.localToWorld(vectors.knot.copy(vectors.anchor));
      root.current.worldToLocal(vectors.knot);
    };
    const drawCord = (end: Vector3) => {
      const mesh = cord.current;
      vectors.direction.subVectors(vectors.knot, end);
      mesh.position.addVectors(vectors.knot, end).multiplyScalar(0.5);
      mesh.scale.y = vectors.direction.length();
      mesh.quaternion.setFromUnitVectors(UP, vectors.direction.normalize());
    };
    return {
      follow(attachment, elapsed) {
        root.current.visible = true;
        const opening = MathUtils.smoothstep(elapsed, 0, OPEN_SECONDS);
        const phase = elapsed * Math.PI * 2 / SWAY_SECONDS;
        roll = Math.sin(phase) * SWAY_ANGLE * opening;
        pitch = Math.sin(phase / 2) * SWAY_ANGLE * opening / 2;
        root.current.worldToLocal(vectors.back.copy(attachment));
        vectors.release.copy(vectors.back);
        vectors.release.x += Math.sin(roll) * SUSPENSION_HEIGHT;
        vectors.release.y += SUSPENSION_HEIGHT * MathUtils.lerp(0.6, 1, opening);
        vectors.release.z += Math.sin(pitch) * SUSPENSION_HEIGHT;
        heart.current.position.copy(vectors.release);
        heart.current.rotation.set(Math.PI / 2 + pitch, 0, roll);
        heart.current.scale.setScalar(MathUtils.lerp(0.3, 1, opening));
        locateKnot();
        vectors.tail.subVectors(vectors.back, vectors.knot);
        drawCord(vectors.back);
      },
      rise(elapsed) {
        if (elapsed >= RISE_SECONDS) {
          root.current.visible = false;
          return false;
        }
        const progress = elapsed / RISE_SECONDS;
        const recoil = MathUtils.smoothstep(elapsed, 0, OPEN_SECONDS / 2);
        const scale = 1 - MathUtils.smoothstep(progress, 0.75, 1);
        heart.current.position.copy(vectors.release);
        heart.current.position.y += RISE_HEIGHT * progress * progress;
        heart.current.position.x += SUSPENSION_HEIGHT * progress * Math.sin(progress * Math.PI / 2);
        heart.current.rotation.set(Math.PI / 2 + pitch - progress * Math.PI / 4, 0, roll + SWAY_ANGLE * Math.sin(progress * Math.PI * 2));
        heart.current.scale.setScalar(scale);
        locateKnot();
        // Le bout libre se rétracte, puis pend sous le cœur pendant la remontée.
        vectors.end.copy(DOWN).multiplyScalar(vectors.tail.length() / 2);
        vectors.end.lerp(vectors.tail, 1 - recoil).multiplyScalar(scale).add(vectors.knot);
        drawCord(vectors.end);
        return true;
      },
      hide() { root.current.visible = false; },
    };
  }, [vectors]);

  return (
    <group ref={root} name="Parachute cœur" visible={false}>
      <mesh ref={cord} name="Ficelle du parachute">
        <cylinderGeometry args={[0.25, 0.25, 1, 8]} />
        <meshStandardMaterial color="#eeeeee" roughness={0.9} />
      </mesh>
      <group ref={heart}>
        <primitive object={scene} />
      </group>
    </group>
  );
}
