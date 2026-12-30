/**
 * RingDroneCam.tsx — Ring Drone Cam (Nov 2026) et sa base de charge.
 *
 * Modèle GLB en mètres (scale ×100 pour la scène en cm) contenant :
 *   - RingDock  (27.0 × 7.83 × 23.35 cm) : base posée au fond de la boîte DRONA sur Kallax NE
 *   - RingDrone (17.18 × 3.315 × 13.69 cm) : quadricoptère caréné avec caméra 2K et double projecteur LED
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { glbLocalBBox } from '@features/scene/glbUtils';
import { isAppIdle } from '@features/scene/idleState';
import { updateClipPreview } from '@features/inventory/updateClipPreview';
import { appLog } from '@features/ui/AppConsole';
import { cameraState } from '../cameraState';
import { HornetTour } from '../hornetTour';
import { SubjectDriver } from '../camera/subjectControls';
import { useDroneControlStore } from '../droneControls';
import { setAgentProfile, removeAgentProfile } from '../sims4/routing/obstacles';
import { useSceneStore } from '../store/useSceneStore';
import { BlobShadow } from '../BlobShadow';
import { KALLAX_NE_POSITION, KALLAX_NE_ROTATION } from './kallaxNeDrona';
import { KALLAX_NE_TOP_DRONA_FLOOR_LOCAL } from './KallaxNE';

const GLB_PATH = 'models/ring-drone-cam.glb';
const METERS_TO_CM = 100;
const DOCKED_OFFSET_Y = 1.2; // Hauteur d'assise du drone dans le creux du dock (cm)
const TAKEOFF_ALTITUDE_Y = 178; // Dégagement au-dessus de la boîte DRONA (166.5 cm) et sous la TV murale (199 cm)
const VERTICAL_TAKEOFF_SPEED = 65;
const VERTICAL_LAND_SPEED = 50;
const PATROL_ROUND_SECONDS = 45;
const RECHARGE_PAUSE_SECONDS = 20;
const ROTOR_TAGS = [
  { tag: 'FL', dir: 1 },
  { tag: 'FR', dir: -1 },
  { tag: 'RL', dir: -1 },
  { tag: 'RR', dir: 1 },
] as const;

// Position monde du fond de la boîte DRONA posée sur la VARIERA de la Kallax NE.
const topDronaFloorLocal = new THREE.Vector3(...KALLAX_NE_TOP_DRONA_FLOOR_LOCAL)
  .applyAxisAngle(new THREE.Vector3(0, 1, 0), KALLAX_NE_ROTATION);
export const RING_DOCK_POSITION: [number, number, number] = [
  KALLAX_NE_POSITION[0] + topDronaFloorLocal.x,
  topDronaFloorLocal.y,
  KALLAX_NE_POSITION[2] + topDronaFloorLocal.z,
];
export const RING_DOCK_ROTATION_Y = -Math.PI / 2;

type FlightPhase = 'docked' | 'taking-off' | 'patrol' | 'returning' | 'landing';

export function RingDroneCam({
  isPreview = false,
  previewAnim = 'Drone_Hover',
  onSize,
}: {
  isPreview?: boolean;
  previewAnim?: string;
  onSize?: (size: THREE.Vector3) => void;
}) {
  const { scene } = useGLTFClone(GLB_PATH, true);
  const { invalidate } = useThree();
  const dockMountRef = useRef<THREE.Group>(null);
  const droneRootRef = useRef<THREE.Group>(null);
  const dronePivotRef = useRef<THREE.Group>(null);

  const rotorsRef = useRef<{ mesh: THREE.Object3D; dir: number }[]>([]);
  const spotlightMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const droneObjRef = useRef<THREE.Object3D | null>(null);
  const tourRef = useRef<HornetTour | null>(null);
  const phaseRef = useRef<FlightPhase>('docked');
  const patrolElapsedRef = useRef(0);
  const rechargeRemainingRef = useRef(0);
  const rechargeTimerRef = useRef<number | null>(null);
  const wasInRingViewRef = useRef(false);
  const previewElapsedRef = useRef(0);
  const spotlightsOnRef = useRef<boolean | null>(null);
  const dimensionsRef = useRef(new THREE.Vector3(17.18, 3.315, 13.69));

  const driver = useMemo(() => new SubjectDriver('ring-drone-cam'), []);
  // Légèrement devant la lentille frontale (+7.195 cm) pour ne pas être occulté par la vitre de caméra.
  const cameraMount = useMemo(() => new THREE.Vector3(0, 1.66, 7.5), []);
  const cameraPosition = useMemo(() => new THREE.Vector3(), []);
  const cameraForward = useMemo(() => new THREE.Vector3(), []);
  const dockQuat = useMemo(
    () => new THREE.Quaternion().setFromEuler(new THREE.Euler(0, RING_DOCK_ROTATION_Y, 0)),
    [],
  );
  const previewDummyClip = useMemo(() => new THREE.AnimationClip('RingPreview', 2.0, []), []);
  const previewMixerRef = useRef<THREE.AnimationMixer | null>(null);

  const publishView = useCallback((root: THREE.Group, pivot: THREE.Group) => {
    root.updateMatrixWorld(true);
    pivot.localToWorld(cameraPosition.copy(cameraMount));
    pivot.getWorldDirection(cameraForward);
    const view = (cameraState.subjectViews['ring-drone-cam'] ??= {
      eyes: { x: 0, y: 0, z: 0 },
      forward: { x: 0, y: 0, z: 1 },
      radius: dimensionsRef.current.length() / 2,
    });
    Object.assign(view.eyes, cameraPosition);
    Object.assign(view.forward, cameraForward);
    root.getWorldPosition(cameraPosition);
    const pos = (cameraState.positions['ring-drone-cam'] ??= { x: 0, y: 0, z: 0, yaw: 0 });
    Object.assign(pos, cameraPosition);
    pos.yaw = root.rotation.y;
  }, [cameraMount, cameraPosition, cameraForward]);

  const setSpotlights = (enabled: boolean) => {
    if (spotlightsOnRef.current === enabled) return;
    spotlightsOnRef.current = enabled;
    for (const mat of spotlightMatsRef.current) {
      mat.emissiveIntensity = enabled ? 2.5 : 0;
    }
  };

  useLayoutEffect(() => {
    const dockObj = scene.getObjectByName('RingDock');
    const droneObj = scene.getObjectByName('RingDrone');
    if (!dockObj || !droneObj) {
      throw new Error('RingDroneCam : objets RingDock ou RingDrone absents du GLB');
    }
    droneObjRef.current = droneObj;

    // Remise à zéro idempotente avant mesure (Pattern B)
    scene.scale.set(1, 1, 1);
    scene.position.set(0, 0, 0);
    scene.rotation.set(0, 0, 0);
    if (dockObj.parent !== scene) scene.add(dockObj);
    if (droneObj.parent !== scene) scene.add(droneObj);
    dockObj.position.set(0, 0, 0);
    dockObj.rotation.set(0, 0, 0);
    dockObj.scale.set(1, 1, 1);
    droneObj.position.set(0, DOCKED_OFFSET_Y / METERS_TO_CM, 0);
    droneObj.rotation.set(0, 0, 0);
    droneObj.scale.set(1, 1, 1);

    const rotors: { mesh: THREE.Object3D; dir: number }[] = [];
    for (const { tag, dir } of ROTOR_TAGS) {
      const rotor = droneObj.getObjectByName(`Drone_Rotor_${tag}`);
      if (!rotor) throw new Error(`RingDroneCam : rotor Drone_Rotor_${tag} absent`);
      rotors.push({ mesh: rotor, dir });
    }
    rotorsRef.current = rotors;

    const led = droneObj.getObjectByName('Drone_SpotlightLED') as THREE.Mesh | undefined;
    if (!led?.material || Array.isArray(led.material)) {
      throw new Error('RingDroneCam : mesh/matériau Drone_SpotlightLED absent');
    }
    spotlightMatsRef.current = [led.material as THREE.MeshStandardMaterial];
    spotlightsOnRef.current = null;

    scene.traverse(child => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = isPreview;
      mesh.receiveShadow = true;
    });

    scene.scale.setScalar(METERS_TO_CM);
    const bbox = glbLocalBBox(scene);
    scene.position.set(-bbox.getCenter(new THREE.Vector3()).x, -bbox.min.y, -bbox.getCenter(new THREE.Vector3()).z);
    onSize?.(bbox.getSize(new THREE.Vector3()));

    if (isPreview) {
      previewMixerRef.current = new THREE.AnimationMixer(scene);
      setSpotlights(previewAnim !== 'Drone_Landed');
      invalidate();
      return () => {
        previewMixerRef.current?.stopAllAction();
        previewMixerRef.current?.uncacheRoot(scene);
        previewMixerRef.current = null;
      };
    }

    // Mode scène : sépare RingDock (fixe dans la DRONA) et RingDrone (mobile dans l'appartement)
    scene.position.set(0, 0, 0);
    scene.scale.set(1, 1, 1);

    if (dockMountRef.current && dronePivotRef.current && droneRootRef.current) {
      dockObj.scale.setScalar(METERS_TO_CM);
      dockObj.position.set(0, 0, 0);
      dockObj.rotation.set(0, 0, 0);
      dockMountRef.current.add(dockObj);

      droneObj.scale.setScalar(METERS_TO_CM);
      droneObj.position.set(0, 0, 0);
      droneObj.rotation.set(0, 0, 0);
      dronePivotRef.current.add(droneObj);

      droneRootRef.current.position.set(
        RING_DOCK_POSITION[0],
        RING_DOCK_POSITION[1] + DOCKED_OFFSET_Y,
        RING_DOCK_POSITION[2],
      );
      droneRootRef.current.quaternion.copy(dockQuat);
      publishView(droneRootRef.current, dronePivotRef.current);
    }

    phaseRef.current = 'docked';
    patrolElapsedRef.current = 0;
    rechargeRemainingRef.current = 0;
    wasInRingViewRef.current = false;
    setSpotlights(false);

    const radius = Math.hypot(dimensionsRef.current.x / 2, dimensionsRef.current.y, dimensionsRef.current.z / 2);
    const tour = new HornetTour(radius, message => appLog('drone', `Ring Drone Cam : ${message}`), Math.random, 'ring-drone-cam');
    tourRef.current = tour;
    setAgentProfile('ring-drone-cam', { radius, height: radius * 2 });

    invalidate();

    return () => {
      // The next layout effect measures these objects from the cloned GLB.
      scene.add(dockObj, droneObj);
      if (rechargeTimerRef.current !== null) {
        window.clearTimeout(rechargeTimerRef.current);
        rechargeTimerRef.current = null;
      }
      driver.dispose();
      removeAgentProfile('ring-drone-cam');
      tourRef.current?.release();
      tourRef.current = null;
      delete cameraState.subjectViews['ring-drone-cam'];
      delete cameraState.positions['ring-drone-cam'];
      if (cameraState.subjectTarget === 'ring-drone-cam') {
        cameraState.subjectTarget = null;
        document.dispatchEvent(new CustomEvent('camera-mode', { detail: 'reset-orbit' }));
      }
    };
  }, [scene, isPreview, invalidate, driver, dockQuat, onSize, publishView]);

  useEffect(() => {
    if (isPreview) setSpotlights(previewAnim !== 'Drone_Landed');
  }, [isPreview, previewAnim]);

  useFrame((_, delta) => {
    if (isAppIdle()) return;

    if (isPreview) {
      const droneObj = droneObjRef.current;
      if (!droneObj) return;
      const landed = previewAnim === 'Drone_Landed';
      setSpotlights(!landed);
      if (previewMixerRef.current) {
        updateClipPreview(previewMixerRef.current, previewDummyClip, delta, 'Ring Drone Cam');
      }
      if (landed) {
        droneObj.position.set(0, DOCKED_OFFSET_Y / METERS_TO_CM, 0);
        droneObj.rotation.set(0, 0, 0);
      } else {
        previewElapsedRef.current += delta;
        const t = previewElapsedRef.current;
        const bob = Math.sin(t * 3.0) * 0.005;
        droneObj.position.set(0, 0.13 + bob, 0);
        droneObj.rotation.set(
          previewAnim === 'Drone_Fly' ? 0.10 : Math.sin(t * 1.5) * 0.02,
          previewAnim === 'Drone_Scan' ? Math.sin(t * 1.2) * 0.25 : 0,
          Math.cos(t * 2.0) * 0.02,
        );
        for (const { mesh, dir } of rotorsRef.current) {
          mesh.rotation.y += dir * delta * 48;
        }
      }
      invalidate();
      return;
    }

    const root = droneRootRef.current;
    const pivot = dronePivotRef.current;
    const tour = tourRef.current;
    if (!root || !pivot || !tour) return;

    const inRingView =
      cameraState.subjectTarget === 'ring-drone-cam' &&
      (cameraState.mode === 'fpv' || cameraState.mode === 'follow');
    const inFpv = cameraState.subjectTarget === 'ring-drone-cam' && cameraState.mode === 'fpv';
    const enteredRingView = inRingView && !wasInRingViewRef.current;
    wasInRingViewRef.current = inRingView;
    const patrolEnabled = Boolean(useSceneStore.getState().extraStates['ring-drone-patrol']) || inRingView;
    const [dockX, dockY, dockZ] = RING_DOCK_POSITION;
    const dockedY = dockY + DOCKED_OFFSET_Y;

    const clearRechargeTimer = () => {
      if (rechargeTimerRef.current !== null) {
        window.clearTimeout(rechargeTimerRef.current);
        rechargeTimerRef.current = null;
      }
    };

    const planReturnToDock = (reason: 'recharge' | 'manual') => {
      const hoverAboveDock = new THREE.Vector3(dockX, TAKEOFF_ALTITUDE_Y, dockZ);
      const waypoints: THREE.Vector3[] = [];
      if (tour.space.blocker(root.position, hoverAboveDock) || tour.space.doorsBetween(root.position, hoverAboveDock).length > 0) {
        const approach = tour.observations.find(o => o.id === 'under-tv') ?? tour.observations.find(o => o.id === 'north-east') ?? tour.observations[0];
        const route = tour.route(root.position, approach.position);
        if (route) waypoints.push(...route);
      }
      waypoints.push(hoverAboveDock);
      tour.goTo(waypoints, 'Retour vers la base');
      phaseRef.current = 'returning';
      appLog(
        'drone',
        reason === 'recharge'
          ? 'Ring Drone Cam : fin de ronde, retour pour rechargement.'
          : 'Ring Drone Cam : retour vers la base.',
      );
    };

    driver.step(root, delta, useDroneControlStore.getState().speed, tour.radius);
    if (driver.started) {
      clearRechargeTimer();
      tour.release();
      if (phaseRef.current === 'docked') phaseRef.current = 'patrol';
    }
    if (driver.resumed) {
      if (patrolEnabled) {
        patrolElapsedRef.current = 0;
        tour.reset();
        phaseRef.current = 'patrol';
      } else {
        planReturnToDock('manual');
      }
    }

    if (!driver.active) {
      const phase = phaseRef.current;
      if (phase === 'docked') {
        root.position.set(dockX, dockedY, dockZ);
        root.quaternion.copy(dockQuat);
        pivot.position.set(0, 0, 0);
        pivot.rotation.set(0, 0, 0);
        setSpotlights(false);
        if (!patrolEnabled) {
          clearRechargeTimer();
          rechargeRemainingRef.current = 0;
        } else if (enteredRingView || rechargeRemainingRef.current <= 0) {
          clearRechargeTimer();
          const resumingFromRecharge = !enteredRingView && patrolElapsedRef.current > 0;
          rechargeRemainingRef.current = 0;
          patrolElapsedRef.current = 0;
          phaseRef.current = 'taking-off';
          appLog(
            'drone',
            enteredRingView
              ? 'Ring Drone Cam : décollage en vue Ring Drone.'
              : resumingFromRecharge
                ? 'Ring Drone Cam : batterie rechargée, décollage pour la prochaine ronde.'
                : 'Ring Drone Cam : décollage pour sa ronde.',
          );
        } else {
          rechargeRemainingRef.current = Math.max(0, rechargeRemainingRef.current - delta);
          if (rechargeRemainingRef.current <= 0) invalidate();
        }
      } else if (phase === 'taking-off') {
        setSpotlights(true);
        root.position.y = Math.min(TAKEOFF_ALTITUDE_Y, root.position.y + VERTICAL_TAKEOFF_SPEED * delta);
        if (root.position.y >= TAKEOFF_ALTITUDE_Y) {
          if (patrolEnabled) {
            patrolElapsedRef.current = 0;
            tour.reset();
            phaseRef.current = 'patrol';
            appLog('drone', 'Ring Drone Cam : patrouille autonome.');
          } else {
            phaseRef.current = 'landing';
          }
        }
      } else if (phase === 'patrol') {
        setSpotlights(true);
        if (!patrolEnabled) {
          planReturnToDock('manual');
        } else {
          patrolElapsedRef.current += delta;
          tour.tick(root.position, root.quaternion, delta);
          if (!inFpv && patrolElapsedRef.current >= PATROL_ROUND_SECONDS && tour.state === 'observing') {
            planReturnToDock('recharge');
          }
        }
      } else if (phase === 'returning') {
        setSpotlights(true);
        if (enteredRingView) {
          patrolElapsedRef.current = 0;
          tour.reset();
          phaseRef.current = 'patrol';
          appLog('drone', 'Ring Drone Cam : reprise de patrouille.');
        } else if (tour.observation?.id !== 'return') {
          planReturnToDock(patrolEnabled ? 'recharge' : 'manual');
        } else if (tour.state === 'observing') {
          tour.release();
          phaseRef.current = 'landing';
        } else {
          tour.tick(root.position, root.quaternion, delta);
        }
      } else if (phase === 'landing') {
        setSpotlights(true);
        if (enteredRingView) {
          patrolElapsedRef.current = 0;
          if (root.position.y < TAKEOFF_ALTITUDE_Y) {
            phaseRef.current = 'taking-off';
          } else {
            tour.reset();
            phaseRef.current = 'patrol';
          }
        } else {
          root.quaternion.rotateTowards(dockQuat, Math.PI * delta);
          root.position.y = Math.max(dockedY, root.position.y - VERTICAL_LAND_SPEED * delta);
          if (root.position.y <= dockedY && root.quaternion.angleTo(dockQuat) < 0.02) {
            root.position.set(dockX, dockedY, dockZ);
            root.quaternion.copy(dockQuat);
            phaseRef.current = 'docked';
            setSpotlights(false);
            clearRechargeTimer();
            if (patrolEnabled) {
              rechargeRemainingRef.current = RECHARGE_PAUSE_SECONDS;
              rechargeTimerRef.current = window.setTimeout(() => {
                rechargeTimerRef.current = null;
                invalidate();
              }, RECHARGE_PAUSE_SECONDS * 1000);
              appLog('drone', `Ring Drone Cam : pause de rechargement sur sa base (${RECHARGE_PAUSE_SECONDS} s).`);
            } else {
              rechargeRemainingRef.current = 0;
              appLog('drone', 'Ring Drone Cam : posé sur sa base (confidentialité activée).');
            }
          }
        }
      }
    }

    if (phaseRef.current !== 'docked' || driver.active) {
      for (const { mesh, dir } of rotorsRef.current) {
        mesh.rotation.y += dir * delta * 48;
      }
      if (phaseRef.current === 'patrol' || driver.active) {
        const t = performance.now() * 0.003;
        pivot.position.y = Math.sin(t) * 0.4;
      } else {
        pivot.position.y = 0;
      }
      invalidate();
    }

    publishView(root, pivot);
  }, -1);

  if (isPreview) {
    return <primitive object={scene} />;
  }

  return (
    <>
      <group
        ref={dockMountRef}
        name="ring-dock-mount"
        position={RING_DOCK_POSITION}
        rotation={[0, RING_DOCK_ROTATION_Y, 0]}
      />
      <group ref={droneRootRef} name="ring-drone-root">
        <BlobShadow size={[18, 18]} groundY opacity={0.3} />
        <group ref={dronePivotRef} name="RingDronePivot" />
      </group>
    </>
  );
}

