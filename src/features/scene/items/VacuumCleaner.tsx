/** Rowenta X-Force Flex : modèle officiel Amazon AR, rallonge détachable. */
import { useLayoutEffect } from 'react';
import { useGLTFClone } from '../useGLTFClone';
import { useSceneGlass } from '../utils/useSceneGlass';
import { createAnimatedGlbItem } from './createAnimatedGlbItem';

const VACUUM_GLB = 'items/rowenta-rh2079wo/rowenta-rh2079wo.glb';

export const VacuumCleaner = createAnimatedGlbItem(VACUUM_GLB, 'vacuum-cleaner', 'Aspirateur Rowenta X-Force Flex', { clipNames: ['detach_tube'] });

/** Version tenue en main : tête de brosse à l'origine locale (0, 0, 0) en cm pour garder la brosse au sol et VacuumHandGrip dans la main. */
export function HeldVacuumCleaner() {
  const { scene } = useGLTFClone(`/${VACUUM_GLB}`);
  useSceneGlass(scene);

  useLayoutEffect(() => {
    scene.position.set(0, 0, 0);
    scene.rotation.set(0, 0, 0);
    scene.scale.setScalar(100);
  }, [scene]);

  return <primitive object={scene} />;
}
