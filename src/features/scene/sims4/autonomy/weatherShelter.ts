import { useWeather } from '../../Weather';
import { roofHeightAt } from '../../building/roofData';
import { useSceneStore } from '../../store/useSceneStore';
import { interactionObjectId } from '../interactions/registry';
import { getObjectDefinition } from '../objects/definitionManager';
import type { SimInstruction } from '../objects/types';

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
export function isOutdoorActivity(activity: string): boolean {
  if (activity === 'garden' || activity === 'zumba' || activity === 'salsa' || activity === 'bath' || activity === 'cleanBathtub') return true;
  const obj = getObjectDefinition(interactionObjectId(activity));
  if (!obj) return false;
  if (obj.category === 'outdoor') return true;
  return Boolean(obj.position && obj.position[1] >= roofHeightAt(obj.position[0], obj.position[2], useSceneStore.getState().layers.neighbors));
}
export const SIMS_SHELTER_REASON = 'Se met à l’abri dans le séjour';
export const SIMS_YOGA_SHELTER_REASON = 'Se met à l’abri dans la salle de yoga (Églantine)';
export const SIMS_DAMIEN_SHELTER_REASON = 'Se met à l’abri dans le studio de Damien';
