import '../../../src/dracoSetup';
import { Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas } from '@react-three/fiber';
import { CharacterGroup } from '../../../src/features/scene/character';
import { RoutingEnabledContext } from '../../../src/features/scene/sims4/routing/RoutingContext';
import { cameraState } from '../../../src/features/scene/cameraState';
import { useSceneStore } from '../../../src/features/scene/store/useSceneStore';

useSceneStore.getState().setLayers({ character: true });
cameraState.positions[useSceneStore.getState().activeCharacterId] = { x: 0, y: 0, z: 0, yaw: 0, anim: 'idle' };

function Fixture() {
  const [paused, setPaused] = useState(true);
  Object.assign(window, { setCharacterPaused: setPaused });
  return <Canvas camera={{ position: [250, 100, 250] }} onCreated={({ scene, camera }) => {
    camera.layers.enableAll();
    camera.lookAt(0, 90, 0);
    Object.assign(window, { characterScene: scene });
  }}>
    <ambientLight intensity={1} onUpdate={light => light.layers.enableAll()} />
    <RoutingEnabledContext.Provider value={false}>
      <Suspense fallback={null}><CharacterGroup isPaused={paused} /></Suspense>
    </RoutingEnabledContext.Provider>
  </Canvas>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
