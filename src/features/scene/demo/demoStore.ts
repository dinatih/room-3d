import { create } from 'zustand';

export type DemoMode =
  | 'walkthrough'
  | 'living-day'
  | 'diorama-drone'
  | 'iso-ortho'
  | 'dinatih-life';

export type DemoLighting = 'auto' | 'day' | 'night';

export interface DemoTourMeta {
  id: DemoMode;
  param: '1' | '2' | '3' | '4' | '5';
  icon: string;
  label: string;
  shortLabel: string;
  defaultLighting: DemoLighting;
  badge: string;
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
    defaultLighting: 'day',
    badge: 'Jour',
    durationSec: 115,
    durationLabel: '1 min 55',
    description: 'Ciel de Paris, panorama Tour Eiffel, jardin, baie vitrée, séjour, cuisine, couloir et salle de bain.',
  },
  {
    id: 'living-day',
    param: '2',
    icon: 'bi-sun',
    label: 'Journée vivante',
    shortLabel: 'Journée vivante',
    defaultLighting: 'auto',
    badge: 'Cycle',
    durationSec: 120,
    durationLabel: '2 min',
    description: 'Du matin à la nuit : Sims, Ushiro, 6 robots, Black Hornet, Tour Eiffel scintillante et pluie/neige.',
  },
  {
    id: 'diorama-drone',
    param: '3',
    icon: 'bi-box',
    label: 'Maquette & drone Hornet',
    shortLabel: 'Maquette & Hornet',
    defaultLighting: 'day',
    badge: 'Ortho + FPV',
    durationSec: 85,
    durationLabel: '1 min 25',
    description: 'Orbite isométrique en coupe Magazine 1,35 m, patrouille embarquée du Black Hornet et sortie sur la Tour Eiffel.',
  },
  {
    id: 'iso-ortho',
    param: '4',
    icon: 'bi-easel2',
    label: 'Architecture Isométrique (Ortho)',
    shortLabel: 'Iso / Ortho',
    defaultLighting: 'day',
    badge: 'Ortho',
    durationSec: 80,
    durationLabel: '1 min 20',
    description: 'Vues orthographiques pures : rotation cardinale 45°, coupe Magazine 1,35 m, plongée 60° et plan du dessus.',
  },
  {
    id: 'dinatih-life',
    param: '5',
    icon: 'bi-person-bounding-box',
    label: 'Vie de Dinatih (Ortho)',
    shortLabel: 'Vie de Dinatih',
    defaultLighting: 'day',
    badge: 'Ortho',
    durationSec: 90,
    durationLabel: '1 min 30',
    description: 'Suivi isométrique et orthographique en direct de la vie de Dinatih : rotation 45°, coupe Magazine auto, plongée 60° et plan Top.',
  },
] as const;

export function getDemoTourMeta(mode: DemoMode): DemoTourMeta {
  const meta = DEMO_TOURS.find(tour => tour.id === mode);
  if (!meta) throw new Error(`Mode démo inconnu : ${mode}`);
  return meta;
}

function readRawSearch(): URLSearchParams {
  if (typeof window === 'undefined') return new URLSearchParams();
  let search = window.location.search;
  if (!search && window.location.hash.includes('?')) {
    search = window.location.hash.substring(window.location.hash.indexOf('?'));
  }
  return new URLSearchParams(search);
}

export function parseUrlDemoMode(): DemoMode | null {
  if (typeof window === 'undefined') return null;
  const raw = readRawSearch().get('demo')?.trim().toLowerCase();
  if (!raw || raw === '0' || raw === 'false') return null;
  const byParam = DEMO_TOURS.find(tour => tour.param === raw || tour.id === raw);
  return byParam ? byParam.id : null;
}

export function parseUrlDemoLighting(mode: DemoMode | null): DemoLighting {
  const raw = readRawSearch().get('demoTime')?.trim().toLowerCase();
  if (raw === 'day' || raw === 'night' || raw === 'auto') return raw;
  return mode ? getDemoTourMeta(mode).defaultLighting : 'auto';
}

function updateUrlDemoParams(mode: DemoMode | null, lighting: DemoLighting) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (mode) {
    url.searchParams.set('demo', getDemoTourMeta(mode).param);
    if (lighting !== getDemoTourMeta(mode).defaultLighting) {
      url.searchParams.set('demoTime', lighting);
    } else {
      url.searchParams.delete('demoTime');
    }
  } else {
    url.searchParams.delete('demo');
    url.searchParams.delete('demoTime');
  }
  window.history.replaceState(window.history.state, '', url.toString());
}

const initialDemoMode = parseUrlDemoMode();

interface DemoStore {
  demoMode: DemoMode | null;
  demoLighting: DemoLighting;
  stepLabel: string;
  progress: number;
  loopCount: number;
  setDemoMode: (mode: DemoMode | null, lighting?: DemoLighting) => void;
  setDemoLighting: (lighting: DemoLighting) => void;
  setDemoStatus: (stepLabel: string, progress: number) => void;
  incrementLoop: () => void;
}

export const useDemoStore = create<DemoStore>((set, get) => ({
  demoMode: initialDemoMode,
  demoLighting: parseUrlDemoLighting(initialDemoMode),
  stepLabel: '',
  progress: 0,
  loopCount: 0,
  setDemoMode: (demoMode, lighting) => {
    const nextLighting = demoMode ? (lighting ?? getDemoTourMeta(demoMode).defaultLighting) : 'auto';
    updateUrlDemoParams(demoMode, nextLighting);
    set({
      demoMode,
      demoLighting: nextLighting,
      stepLabel: demoMode ? 'Préparation de la visite…' : '',
      progress: 0,
      loopCount: 0,
    });
  },
  setDemoLighting: (demoLighting) => {
    const { demoMode } = get();
    updateUrlDemoParams(demoMode, demoLighting);
    set({ demoLighting });
  },
  setDemoStatus: (stepLabel, progress) => set(state => (
    state.stepLabel === stepLabel && Math.abs(state.progress - progress) < 0.005
      ? state
      : { stepLabel, progress }
  )),
  incrementLoop: () => set(state => ({ loopCount: state.loopCount + 1 })),
}));
