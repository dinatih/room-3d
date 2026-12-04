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

export function ComparisonCanvas({ children, ...props }: Omit<CanvasProps, 'frameloop'>) {
  const visible = usePageVisible();
  return (
    <Canvas {...props} frameloop={visible ? 'always' : 'never'}>
      <ClearHiddenFrames visible={visible} />
      {children}
    </Canvas>
  );
}
