import { useEffect, useRef } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { cameraState } from './cameraState';
import { advanceWalkView, placeWalkView, WALK_VIEW_NEAR_CM } from './camera/walkView';
import { resetAppIdle } from './idleState';

const CM_PER_METRE = 100;

export function VRMode() {
  const { gl, scene, get, set, invalidate } = useThree();
  const rigRef = useRef<Group | null>(null);
  const walking = useRef(false);
  const direction = useRef(new Vector3());

  useEffect(() => {
    gl.xr.enabled = true;
    gl.xr.setReferenceSpaceType('local');
    const rig = new Group();
    rig.scale.setScalar(CM_PER_METRE);
    rigRef.current = rig;
    scene.add(rig);
    rig.add(gl.xr.getController(0), gl.xr.getController(1));

    let disposed = false;
    let pending = false;
    let currentSession: XRSession | null = null;
    let previousCamera: ReturnType<typeof get>['camera'] | null = null;
    const camera = new PerspectiveCamera();
    const selecting = new Set<XRInputSource>();
    let pointerWalking = false;

    const updateWalking = () => { walking.current = pointerWalking || selecting.size > 0; };
    const stopWalking = () => {
      pointerWalking = false;
      selecting.clear();
      updateWalking();
    };
    const onSelectStart = (event: XRInputSourceEvent) => {
      selecting.add(event.inputSource);
      updateWalking();
      resetAppIdle();
    };
    const onSelectEnd = (event: XRInputSourceEvent) => {
      selecting.delete(event.inputSource);
      updateWalking();
    };
    const onSourcesChange = (event: XRInputSourcesChangeEvent) => {
      event.removed.forEach(source => selecting.delete(source));
      updateWalking();
    };
    const onVisibilityChange = () => {
      if (currentSession?.visibilityState !== 'visible') stopWalking();
    };

    const finish = () => {
      const session = currentSession;
      session?.removeEventListener('end', finish);
      session?.removeEventListener('selectstart', onSelectStart);
      session?.removeEventListener('selectend', onSelectEnd);
      session?.removeEventListener('inputsourceschange', onSourcesChange);
      session?.removeEventListener('visibilitychange', onVisibilityChange);
      currentSession = null;
      pending = false;
      stopWalking();
      rig.remove(camera);
      cameraState.isXR = false;
      if (previousCamera) {
        set({ camera: previousCamera });
        previousCamera = null;
      }
      document.dispatchEvent(new CustomEvent('vr-state-change', { detail: { active: false } }));
      invalidate();
    };

    const onToggleVR = async () => {
      if (pending) return;
      if (currentSession) {
        await currentSession.end().catch(error => console.error('Impossible de quitter le mode VR', error));
        return;
      }
      if (!navigator.xr || cameraState.isXR || cameraState.isIntroRunning) return;

      pending = true;
      cameraState.isXR = true;
      try {
        const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['layers'] });
        if (disposed) {
          await session.end();
          return;
        }
        currentSession = session;
        session.addEventListener('end', finish);
        await gl.xr.setSession(session);
        if (disposed || currentSession !== session) return;

        previousCamera = get().camera;
        camera.near = WALK_VIEW_NEAR_CM / CM_PER_METRE;
        camera.far = previousCamera.far / CM_PER_METRE;
        camera.layers.mask = previousCamera.layers.mask;
        camera.position.set(0, 0, 0);
        camera.quaternion.identity();
        camera.updateProjectionMatrix();
        rig.rotation.y = placeWalkView(rig.position);
        rig.add(camera);
        set({ camera });
        session.addEventListener('selectstart', onSelectStart);
        session.addEventListener('selectend', onSelectEnd);
        session.addEventListener('inputsourceschange', onSourcesChange);
        session.addEventListener('visibilitychange', onVisibilityChange);
        pending = false;
        document.dispatchEvent(new CustomEvent('vr-state-change', { detail: { active: true } }));
        resetAppIdle();
        invalidate();
      } catch (error) {
        console.error('Impossible de démarrer le mode VR', error);
        const session = currentSession;
        if (!disposed && (pending || session)) finish();
        if (session) await session.end().catch(console.error);
      }
    };

    const canvas = gl.domElement;
    const onPointerDown = (event: PointerEvent) => {
      if (!currentSession || pending || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      pointerWalking = true;
      updateWalking();
    };
    const onPointerEnd = () => {
      pointerWalking = false;
      updateWalking();
    };
    document.addEventListener('toggle-vr', onToggleVR);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('lostpointercapture', onPointerEnd);
    window.addEventListener('blur', stopWalking);

    return () => {
      disposed = true;
      const session = currentSession;
      if (pending || session) finish();
      if (session) void session.end().catch(console.error);
      document.removeEventListener('toggle-vr', onToggleVR);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('lostpointercapture', onPointerEnd);
      window.removeEventListener('blur', stopWalking);
      gl.xr.enabled = false;
      scene.remove(rig);
      rigRef.current = null;
    };
  }, [get, gl, invalidate, scene, set]);

  useFrame((_, delta) => {
    const rig = rigRef.current;
    if (!gl.xr.isPresenting || !walking.current || !rig) return;
    direction.current.set(0, 0, -1).applyQuaternion(gl.xr.getCamera().quaternion).applyQuaternion(rig.quaternion);
    advanceWalkView(rig.position, direction.current, delta);
  });

  return null;
}
