import {
  SIMS4_PETITE_HEIGHT_RATIO,
  SIMS4_REAL_SIM_CURVY_GLB_PATH,
  SIMS4_REAL_SIM_FIT_GLB_PATH,
  SIMS4_REAL_SIM_GLB_PATH,
  SIMS4_REAL_SIM_PETITE_GLB_PATH,
  SIMS4_REAL_SIM_THIN_GLB_PATH,
  type Sims4MorphId,
} from './sims4Types';

export const SIMS4_REAL_VARIANTS: readonly {
  id: Sims4MorphId;
  title: string;
  badge: string;
  badgeClass: string;
  glbPath: string;
  fileName: string;
  heightRatio: number;
  breastIntensity: number;
}[] = [
  {
    id: 'standard',
    title: 'Sims 4 · Vrai Sim Texturé',
    badge: 'Standard',
    badgeClass: 'text-bg-success',
    glbPath: SIMS4_REAL_SIM_GLB_PATH,
    fileName: 'sims4_real_sim.glb',
    heightRatio: 1,
    breastIntensity: 1,
  },
  {
    id: 'curvy',
    title: 'Sims 4 · Vrai Sim Volumineux',
    badge: 'Curvy Max',
    badgeClass: 'text-bg-danger',
    glbPath: SIMS4_REAL_SIM_CURVY_GLB_PATH,
    fileName: 'sims4_real_sim_curvy.glb',
    heightRatio: 1,
    breastIntensity: 1.65,
  },
  {
    id: 'thin',
    title: 'Sims 4 · Femme la plus maigre',
    badge: 'Maigre Max',
    badgeClass: 'text-bg-secondary',
    glbPath: SIMS4_REAL_SIM_THIN_GLB_PATH,
    fileName: 'sims4_real_sim_thin.glb',
    heightRatio: 1,
    breastIntensity: 0.65,
  },
  {
    id: 'fit',
    title: 'Sims 4 · Femme Fit / Sportive',
    badge: 'Fit / Sport',
    badgeClass: 'text-bg-primary',
    glbPath: SIMS4_REAL_SIM_FIT_GLB_PATH,
    fileName: 'sims4_real_sim_fit.glb',
    heightRatio: 1,
    breastIntensity: 0.95,
  },
  {
    id: 'petite',
    title: 'Sims 4 · Plus Petite Adulte',
    badge: 'Petite ~154 cm',
    badgeClass: 'text-bg-warning text-dark',
    glbPath: SIMS4_REAL_SIM_PETITE_GLB_PATH,
    fileName: 'sims4_real_sim_petite.glb',
    heightRatio: SIMS4_PETITE_HEIGHT_RATIO,
    breastIntensity: 0.85,
  },
];
