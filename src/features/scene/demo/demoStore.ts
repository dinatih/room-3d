import { create } from 'zustand';

export type DemoMode = 'walkthrough' | 'living-day' | 'diorama-drone';

export interface DemoTourMeta {
  id: DemoMode;
  param: '1' | '2' | '3';
  icon: string;
  label: string;
  shortLabel: string;
  durationSec: number;
  durationLabel: string;
  description: string;
}

export const DEMO_TOURS: readonly DemoTourMeta[] = [
  {
    id: 'walkthrough',
    param: '1',
    icon: 'bi-camera-reels',
    label: 'Plan-séquence continu',
    shortLabel: 'Plan-séquence',
    durationSec: 105,
    durationLabel: '1 min 45',
    description: 'Traversée fluide depuis le ciel de Paris jusqu’au jardin, séjour, cuisine, couloir et salle de bain.',
  },
  {
    id: 'living-day',
    param: '2',
    icon: 'bi-sun',
    label: 'Journée vivante',
    shortLabel: 'Journée vivante',
    durationSec: 120,
    durationLabel: '2 min',
    description: 'Réalisateur automatique autour des Sims, d’Ushiro, des robots et des drones, du matin à la nuit sous la pluie ou la neige.',
  },
  {
    id: 'diorama-drone',
    param: '3',
    icon: 'bi-box',
    label: 'Maquette & drone Hornet',
    shortLabel: 'Maquette & Hornet',
    durationSec: 80,
    durationLabel: '1 min 20',
    description: 'Orbite diorama en coupe Magazine 1,35 m, puis immersion embarquée dans la patrouille autonome du Black Hornet.',
  },
] as const;

export function getDemoTourMeta(mode: DemoMode): DemoTourMeta {
  const meta = DEMO_TOURS.find(tour => tour.id === mode);
  if (!meta) throw new Error(`Mode démo inconnu : ${mode}`);
  return meta;
}

export function parseUrlDemoMode(): DemoMode | null {
  if (typeof window === 'undefined') return null;
  let search = window.location.search;
  if (!search && window.location.hash.includes('?')) {
    search = window.location.hash.substring(window.location.hash.indexOf('?'));
  }
  const raw = new URLSearchParams(search).get('demo')?.trim().toLowerCase();
  if (!raw || raw === '0' || raw === 'false') return null;
  const byParam = DEMO_TOURS.find(tour => tour.param === raw || tour.id === raw);
  return byParam ? byParam.id : null;
}

function updateUrlDemoMode(mode: DemoMode | null) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (mode) {
    url.searchParams.set('demo', getDemoTourMeta(mode).param);
  } else {
    url.searchParams.delete('demo');
  }
  window.history.replaceState(window.history.state, '', url.toString());
}

interface DemoStore {
  demoMode: DemoMode | null;
  stepLabel: string;
  progress: number;
  loopCount: number;
  setDemoMode: (mode: DemoMode | null) => void;
  setDemoStatus: (stepLabel: string, progress: number) => void;
  incrementLoop: () => void;
}

export const useDemoStore = create<DemoStore>((set) => ({
  demoMode: parseUrlDemoMode(),
  stepLabel: '',
  progress: 0,
  loopCount: 0,
  setDemoMode: (demoMode) => {
    updateUrlDemoMode(demoMode);
    set({ demoMode, stepLabel: demoMode ? 'Préparation de la visite…' : '', progress: 0, loopCount: 0 });
  },
  setDemoStatus: (stepLabel, progress) => set(state => (
    state.stepLabel === stepLabel && Math.abs(state.progress - progress) < 0.005
      ? state
      : { stepLabel, progress }
  )),
  incrementLoop: () => set(state => ({ loopCount: state.loopCount + 1 })),
}));
