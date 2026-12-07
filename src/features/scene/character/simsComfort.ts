import { useWeather } from '../Weather';
import { roofHeightAt } from '../building/roofData';
import type { AgentInstruction } from '../ai/aiTypes';

export function simsSeekShelter() {
  const { enabled, rain, snow } = useWeather.getState();
  return enabled && (rain > 0 || snow > 0);
}

export function simsShelterRoute(position: { x: number; y: number; z: number }): AgentInstruction[] {
  return simsNeedsShelter(position)
    ? [{ type: 'MOVE_TO', targetZoneId: 'living' }] : [];
}

export const simsNeedsShelter = (position: { x: number; y: number; z: number }) =>
  simsSeekShelter() && position.y >= roofHeightAt(position.x, position.z);
export const simsOutdoorLeisure = (activity: string) => ['garden', 'social', 'bath', 'lounge'].includes(activity);
export const SIMS_SHELTER_REASON = 'Se met à l’abri dans le séjour';
