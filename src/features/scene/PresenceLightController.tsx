import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { cameraState } from './cameraState';
import { getRaytracingPreset } from './camera/cameraUrlParams';
import { useSceneStore } from './store/useSceneStore';
import { isHomeAssistantLinked, isHomeAssistantLight, useHomeAssistant } from '../home-assistant/connection';
import { isAgentInBathroom, isAgentInCorridor, isAgentInKitchen, SpatialZoneManager } from './sims4/objects/SpatialZone';

const SHUTOFF_DELAY_MS = 4000;
const PRESENCE_CHECK_INTERVAL_MS = 250;

const isAgentInGarden = (pos: { x: number; y?: number; z: number }) => pos.z < 0 && SpatialZoneManager.getZone('garden')!.contains(pos);

const LIGHT_ZONES = [
  { key: 'lampBath', check: isAgentInBathroom },
  { key: 'lampCorridor', check: isAgentInCorridor },
  { key: 'lampKitchen', check: isAgentInKitchen },
  { key: 'socketGarden', check: isAgentInGarden },
  { key: 'lampWindow', check: isAgentInGarden },
] as const;

function getActivePositions() {
  const positions = Object.values(cameraState.positions);
  if (
    cameraState.characterX !== undefined &&
    cameraState.characterZ !== undefined &&
    !cameraState.characterHidden &&
    !positions.some(p => p.x === cameraState.characterX && p.z === cameraState.characterZ)
  ) {
    positions.push({ x: cameraState.characterX, y: 0, z: cameraState.characterZ, yaw: 0 });
  }
  return positions;
}

/**
 * PresenceLightController — Contrôle automatique des lampes et bandes du jardin
 * par capteurs de présence.
 */
export function PresenceLightController() {
  const timersRef = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});
  const raytracingPresetRef = useRef(getRaytracingPreset());
  const lastCheckMsRef = useRef(-Infinity);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      Object.values(timers).forEach(t => { if (t !== null) clearTimeout(t); });
    };
  }, []);

  useFrame(() => {
    const now = performance.now();
    if (now - lastCheckMsRef.current < PRESENCE_CHECK_INTERVAL_MS) return;
    lastCheckMsRef.current = now;
    const preset = raytracingPresetRef.current;
    if (preset === 'iso' || preset === 'magazine' || useSceneStore.getState().isPhotoModeOpen) {
      for (const { key } of LIGHT_ZONES) {
        if (timersRef.current[key]) {
          clearTimeout(timersRef.current[key]!);
          timersRef.current[key] = null;
        }
      }
      return;
    }
    const positions = getActivePositions();
    const { furniture } = useSceneStore.getState();

    for (const { key, check } of LIGHT_ZONES) {
      if (isHomeAssistantLight(key) && isHomeAssistantLinked(useHomeAssistant.getState())) {
        if (timersRef.current[key]) clearTimeout(timersRef.current[key]!);
        timersRef.current[key] = null;
        continue;
      }
      const occupied = positions.some(check);

      if (occupied) {
        if (timersRef.current[key]) {
          clearTimeout(timersRef.current[key]!);
          timersRef.current[key] = null;
        }
        if (!furniture[key]) {
          useSceneStore.setState(s => ({
            furniture: { ...s.furniture, [key]: true },
          }));
          cameraState.invalidate?.();
        }
      } else {
        if (!furniture[key] && timersRef.current[key]) {
          clearTimeout(timersRef.current[key]!);
          timersRef.current[key] = null;
        } else if (furniture[key] && !timersRef.current[key]) {
          timersRef.current[key] = setTimeout(() => {
            timersRef.current[key] = null;
            if (!(isHomeAssistantLight(key) && isHomeAssistantLinked(useHomeAssistant.getState())) && !getActivePositions().some(check) && useSceneStore.getState().furniture[key]) {
              useSceneStore.setState(s => ({
                furniture: { ...s.furniture, [key]: false },
              }));
              cameraState.invalidate?.();
            }
          }, SHUTOFF_DELAY_MS);
        }
      }
    }
  });

  return null;
}
