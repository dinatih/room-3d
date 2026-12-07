import { Canvas, useThree, type CanvasProps } from '@react-three/fiber';
import { useLayoutEffect } from 'react';
import { usePageVisible } from '../../hooks/pageVisibility';

function ClearHiddenFrames({ visible }: { visible: boolean }) {
  const internal = useThree(state => state.internal);
  useLayoutEffect(() => {
    if (!visible) internal.frames = 0;
  }, [internal, visible]);
  return null;
}

export function ComparisonCanvas({ children, gl, ...props }: Omit<CanvasProps, 'frameloop'>) {
  const visible = usePageVisible();
  // Forcing high-performance can leave the canvas blank on Chromium/ANGLE.
  const mergedGl = typeof gl === 'function' ? gl : { powerPreference: 'default' as const, ...gl };
  return (
    <Canvas {...props} gl={mergedGl} frameloop={visible ? 'always' : 'never'}>
      <ClearHiddenFrames visible={visible} />
      {children}
    </Canvas>
  );
}
