import { useWeather } from '../../Weather';
import { roofHeightAt } from '../../building/roofData';
import { useSceneStore } from '../../store/useSceneStore';
import type { SimInstruction } from '../objects/types';
import { EAST_SOFA, isShelteredSeat } from '../postures/seating';

export function simsSeekShelter() {
  const { enabled, rain, snow } = useWeather.getState();
  return enabled && (rain > 0 || snow > 0);
}

export function simsShelterRoute(position: { x: number; y: number; z: number }, targetZoneId: 'living' | 'east_neighbor' = 'living'): SimInstruction[] {
  return simsNeedsShelter(position)
    ? [{ type: 'MOVE_TO', targetZoneId }] : [];
}

export const simsNeedsShelter = (position: { x: number; y: number; z: number }) =>
  simsSeekShelter() && position.y >= roofHeightAt(position.x, position.z, useSceneStore.getState().layers.neighbors);
export const simsOutdoorLeisure = (activity: string) => ['garden', 'bath', 'cleanBathtub', 'dance'].includes(activity)
  || activity === 'lounge' && !isShelteredSeat(EAST_SOFA, 'lounge');
export const SIMS_SHELTER_REASON = 'Se met à l’abri dans le séjour';
export const SIMS_YOGA_SHELTER_REASON = 'Se met à l’abri dans la salle de yoga (Églantine)';
export const SIMS_DAMIEN_SHELTER_REASON = 'Se met à l’abri dans le studio de Damien';
