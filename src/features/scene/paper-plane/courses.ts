/**
 * courses.ts — 3 circuits d'avion en papier calibrés sur le studio réel (1 unité = 1 cm).
 *
 * Repères clés :
 *   - Séjour : X ∈ [0, 316], Z ∈ [0, 396.6], Plafond : Y = 249.
 *   - Baie vitrée Nord : X ∈ [100, 255], Z = 0, Y ∈ [25, 210].
 *   - Piste 0 (E-O séjour) : cx=158, cz=202.5, length=300, angleY=π/2.
 *   - Piste 1 (N-S séjour+jardin) : cx=158, cz=30, length=400, angleY=0.
 *   - Piste 2 (diagonale jardin) : cx=200, cz=-100, length=240, angleY=π/5.
 */
import type { CourseDef } from './types';

export const PAPER_PLANE_COURSES: readonly CourseDef[] = [
  {
    id: 'garden-dash',
    name: 'Échappée Jardin',
    difficulty: 'Facile',
    description: 'Traverse la baie vitrée, boucle au-dessus du jardin et pose-toi sur la piste N-S.',
    parTimeSec: 18,
    spawnPos: [178, 148, 325],
    spawnYaw: 0, // regarde -Z (vers la baie vitrée Nord)
    spawnPitch: -0.02,
    recommendedStripIndex: 1,
    rings: [
      { id: 'gd-1', pos: [178, 144, 132], normal: [0, 0, -1], radius: 46 },
      { id: 'gd-2', pos: [178, 132, -8], normal: [0, 0, -1], radius: 48, requiresGlassDoor: true },
      { id: 'gd-3', pos: [135, 145, -185], normal: [-0.7, 0.1, -0.7], radius: 52 },
      { id: 'gd-4', pos: [158, 128, -260], normal: [0.3, -0.1, 0.95], radius: 55 },
      { id: 'gd-5', pos: [158, 72, -135], normal: [0, -0.25, 0.97], radius: 52 },
    ],
    targets: [
      { id: 'gd-t1', pos: [178, 172, 72], radius: 22, points: 150 },
      { id: 'gd-t2', pos: [88, 168, -125], radius: 24, points: 200 },
      { id: 'gd-t3', pos: [208, 148, -210], radius: 24, points: 200 },
    ],
    outdoorThermals: [
      {
        id: 'gd-th1',
        kind: 'thermal',
        label: 'Thermique jardin',
        origin: [95, 10, -230],
        dir: [0, 1, 0],
        length: 300,
        radius: 115,
        strength: 45,
        updraft: 88,
      },
    ],
  },
  {
    id: 'studio-slalom',
    name: 'Slalom Appartement',
    difficulty: 'Moyen',
    description: 'Enchaîne les virages dans le séjour, file dehors puis reviens sur la piste E-O.',
    parTimeSec: 24,
    spawnPos: [62, 165, 295],
    spawnYaw: -0.45,
    spawnPitch: 0.0,
    recommendedStripIndex: 0,
    rings: [
      { id: 'ss-1', pos: [135, 160, 195], normal: [0.65, -0.05, -0.76], radius: 42 },
      { id: 'ss-2', pos: [225, 152, 132], normal: [0.35, -0.05, -0.94], radius: 42 },
      { id: 'ss-3', pos: [195, 138, -8], normal: [-0.25, -0.05, -0.97], radius: 44, requiresGlassDoor: true },
      { id: 'ss-4', pos: [145, 148, -165], normal: [-0.35, 0.05, 0.94], radius: 50 },
      { id: 'ss-5', pos: [165, 128, -5], normal: [0.1, -0.1, 0.99], radius: 44, requiresGlassDoor: true },
      { id: 'ss-6', pos: [132, 78, 202], normal: [0.95, -0.25, 0.15], radius: 46 },
    ],
    targets: [
      { id: 'ss-t1', pos: [248, 138, 175], radius: 22, points: 200 },
      { id: 'ss-t2', pos: [245, 178, 68], radius: 22, points: 200 },
      { id: 'ss-t3', pos: [108, 176, -110], radius: 24, points: 250 },
      { id: 'ss-t4', pos: [70, 118, 202], radius: 22, points: 250 },
    ],
    outdoorThermals: [
      {
        id: 'ss-th1',
        kind: 'thermal',
        label: 'Thermique pelouse',
        origin: [160, 10, -205],
        dir: [0, 1, 0],
        length: 280,
        radius: 120,
        strength: 52,
        updraft: 92,
      },
    ],
  },
  {
    id: 'grand-tour',
    name: 'Grand Tour & Pistes',
    difficulty: 'Difficile',
    description: 'Sors du studio, prends de la hauteur sur le toit, et vise la piste diagonale.',
    parTimeSec: 32,
    spawnPos: [175, 155, 315],
    spawnYaw: 0,
    spawnPitch: 0.02,
    recommendedStripIndex: 2,
    rings: [
      { id: 'gt-1', pos: [175, 148, 150], normal: [0, -0.04, -1], radius: 44 },
      { id: 'gt-2', pos: [178, 135, -8], normal: [0, 0.05, -1], radius: 44, requiresGlassDoor: true },
      { id: 'gt-3', pos: [195, 182, -210], normal: [0.35, 0.25, -0.9], radius: 48 },
      { id: 'gt-4', pos: [275, 295, -135], normal: [0.7, 0.18, 0.7], radius: 55 },
      { id: 'gt-5', pos: [165, 332, 95], normal: [-0.8, 0, 0.6], radius: 58 },
      { id: 'gt-6', pos: [55, 265, -85], normal: [0.2, -0.25, -0.95], radius: 55 },
      { id: 'gt-7', pos: [115, 155, -235], normal: [0.75, -0.2, 0.63], radius: 52 },
      { id: 'gt-8', pos: [168, 72, -145], normal: [0.59, -0.22, 0.77], radius: 48 },
    ],
    targets: [
      { id: 'gt-t1', pos: [120, 178, -95], radius: 24, points: 200 },
      { id: 'gt-t2', pos: [265, 260, -225], radius: 26, points: 250 },
      { id: 'gt-t3', pos: [215, 345, 25], radius: 26, points: 300 },
      { id: 'gt-t4', pos: [30, 305, 5], radius: 26, points: 300 },
      { id: 'gt-t5', pos: [232, 92, -62], radius: 24, points: 250 },
    ],
    outdoorThermals: [
      {
        id: 'gt-th1',
        kind: 'thermal',
        label: 'Thermique Est',
        origin: [260, 10, -210],
        dir: [0, 1, 0],
        length: 390,
        radius: 135,
        strength: 65,
        updraft: 118,
      },
      {
        id: 'gt-th2',
        kind: 'thermal',
        label: 'Thermique Ouest',
        origin: [35, 10, -165],
        dir: [0, 1, 0],
        length: 360,
        radius: 125,
        strength: 58,
        updraft: 105,
      },
    ],
  },
] as const;

export function getCourseById(id: string): CourseDef {
  return PAPER_PLANE_COURSES.find(course => course.id === id) ?? PAPER_PLANE_COURSES[0];
}
