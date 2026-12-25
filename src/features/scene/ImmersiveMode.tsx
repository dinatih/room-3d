import { useEffect, useRef, type RefObject } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import { Euler, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { cameraState } from './cameraState';
import { advanceWalkView, placeWalkView, WALK_VIEW_NEAR_CM } from './camera/walkView';

const Q_SCREEN = new Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
const SCREEN_AXIS = new Vector3(0, 0, 1);
const SWIPE_DEGREES_PER_PIXEL = 0.5;

type Orientation = { alpha: number; beta: number; gamma: number };

export function ImmersiveMode({ fullscreenRoot }: { fullscreenRoot: RefObject<HTMLDivElement | null> }) {
  const { gl, get, set, invalidate } = useThree();
  const camera = useRef<PerspectiveCamera | null>(null);
  const moving = useRef(false);
  const orientation = useRef<Orientation | null>(null);
  const alphaOffset = useRef<number | null>(null);
  const heading = useRef(0);
  const swipeYaw = useRef(0);
  const rotation = useRef(new Euler(0, 0, 0, 'YXZ'));
  const screenRotation = useRef(new Quaternion());
  const direction = useRef(new Vector3());

  useEffect(() => {
    const canvas = gl.domElement;
    let previousCamera: ReturnType<typeof get>['camera'] | null = null;
    let fullscreen: HTMLDivElement | null = null;
    let touchStartX = 0;
    let touchStartYaw = 0;

    const onOrient = (event: DeviceOrientationEvent) => {
      if (!camera.current || event.alpha === null || event.beta === null || event.gamma === null) return;
      alphaOffset.current ??= event.alpha;
      orientation.current = { alpha: event.alpha, beta: event.beta, gamma: event.gamma };
    };
    const stopWalking = () => { moving.current = false; };
    const onTouchStart = (event: TouchEvent) => {
      if (!camera.current) return;
      moving.current = event.touches.length === 1;
      if (event.touches.length === 2) {
        touchStartX = event.touches[0].clientX;
        touchStartYaw = swipeYaw.current;
      }
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!camera.current || event.touches.length !== 2) return;
      swipeYaw.current = touchStartYaw - MathUtils.degToRad((event.touches[0].clientX - touchStartX) * SWIPE_DEGREES_PER_PIXEL);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!camera.current || event.pointerType === 'touch' || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      moving.current = true;
    };
    const onVisibilityChange = () => { if (document.hidden) stopWalking(); };

    const exit = () => {
      if (!camera.current) return;
      camera.current = null;
      stopWalking();
      window.removeEventListener('deviceorientation', onOrient);
      cameraState.isXR = false;
      if (previousCamera) set({ camera: previousCamera });
      previousCamera = null;
      if (fullscreen && document.fullscreenElement === fullscreen) void document.exitFullscreen().catch(console.error);
      fullscreen = null;
      document.dispatchEvent(new CustomEvent('immersive-state-change', { detail: { active: false } }));
      invalidate();
    };

    const enter = () => {
      if (cameraState.isXR || cameraState.isIntroRunning) return;
      const { camera: current, size } = get();
      previousCamera = current;
      const view = new PerspectiveCamera(50, size.width / size.height, WALK_VIEW_NEAR_CM, current.far);
      view.layers.mask = current.layers.mask;
      heading.current = placeWalkView(view.position);
      view.rotation.y = heading.current;
      orientation.current = null;
      alphaOffset.current = null;
      swipeYaw.current = 0;
      camera.current = view;
      cameraState.isXR = true;
      set({ camera: view });
      document.dispatchEvent(new CustomEvent('immersive-state-change', { detail: { active: true } }));

      const sensor = window.DeviceOrientationEvent as (typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<PermissionState>;
      }) | undefined;
      if (sensor?.requestPermission) {
        // iOS requires the permission request to run during the initiating click.
        void sensor.requestPermission().then(state => {
          if (state === 'granted' && camera.current === view) window.addEventListener('deviceorientation', onOrient);
        }).catch(console.error);
      } else if (sensor) {
        window.addEventListener('deviceorientation', onOrient);
      }

      const root = fullscreenRoot.current;
      if (root?.requestFullscreen) {
        fullscreen = root;
        void root.requestFullscreen().then(() => {
          if (!camera.current && document.fullscreenElement === root) return document.exitFullscreen();
        }).catch(() => {
          // The immersive view remains usable without the Fullscreen API.
          if (camera.current === view) fullscreen = null;
        });
      }
      invalidate();
    };
    const onToggle = () => { if (camera.current) exit(); else enter(); };
    const onFullscreenChange = () => { if (fullscreen && !document.fullscreenElement) exit(); };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !camera.current) return;
      event.preventDefault();
      exit();
    };

    document.addEventListener('toggle-immersive', onToggle);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', stopWalking);
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', stopWalking, { passive: true });
    window.addEventListener('touchcancel', stopWalking, { passive: true });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('lostpointercapture', stopWalking);

    return () => {
      exit();
      document.removeEventListener('toggle-immersive', onToggle);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', stopWalking);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', stopWalking);
      window.removeEventListener('touchcancel', stopWalking);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('lostpointercapture', stopWalking);
    };
  }, [fullscreenRoot, get, gl, invalidate, set]);

  useFrame((_, delta) => {
    const view = camera.current;
    if (!view) return;
    const yaw = heading.current + swipeYaw.current;
    const sensor = orientation.current;
    if (sensor) {
      rotation.current.set(
        MathUtils.degToRad(sensor.beta),
        yaw + MathUtils.degToRad(sensor.alpha - alphaOffset.current!),
        MathUtils.degToRad(-sensor.gamma),
      );
      view.quaternion.setFromEuler(rotation.current).multiply(Q_SCREEN);
      const screenAngle = screen.orientation?.angle ?? 0;
      view.quaternion.multiply(screenRotation.current.setFromAxisAngle(SCREEN_AXIS, -MathUtils.degToRad(screenAngle)));
    } else {
      view.rotation.set(0, yaw, 0);
    }
    if (moving.current) {
      view.getWorldDirection(direction.current);
      advanceWalkView(view.position, direction.current, delta);
    }
  });

  return null;
}
