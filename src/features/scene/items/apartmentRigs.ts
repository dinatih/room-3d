/**
 * apartmentRigs.ts — Hiérarchies et repères Sims 4 pour les équipements hors SDB
 * (`obj_sit.glb`, `obj_sofa.glb`, `obj_bathtub.glb`, `obj_counter.glb`, `obj_closet.glb`, `obj_mirror.glb`),
 * alignés sur les dimensions réelles des modèles Studio (1 unité = 1 cm).
 */
import type { Sims4RigBoneSpec } from './bathroomRigs';

// ── Chaise de bureau SMÖRKULL / tabouret salon (obj_sit.glb) ─────────────────
export function sitChairRigBones(seatY: number): readonly Sims4RigBoneSpec[] {
  return [
    {
      name: 'b__ROOT__',
      children: [
        {
          name: 'transformBone',
          children: [
            { name: '_IKtarget_butt_', position: [0, seatY, -2.5] },
            { name: '_IKtarget_L_foot_', position: [9.9, 0, 49.0] },
            { name: '_IKtarget_R_foot_', position: [-9.9, 0, 49.0] },
          ],
        },
      ],
    },
  ];
}

// ── Canapés de jardin (obj_sofa.glb) ─────────────────────────────────────────
function sofaSeatSubroot(index: number, x: number, seatY: number, z: number): Sims4RigBoneSpec {
  return {
    name: `b__subroot__${index}`,
    position: [x, 0, z],
    children: [
      {
        name: `transformBone_${index}`,
        children: [
          { name: `_IKtarget_butt_${index}`, position: [0, seatY, 0] },
          {
            name: `_IKtarget_L_foot_${index}`,
            position: [8.9, 0, 42.5],
            quaternion: [0.0, 0.08715563158536799, 0.0, 0.9961947078171794],
          },
          {
            name: `_IKtarget_R_foot_${index}`,
            position: [-8.9, 0, 42.5],
            quaternion: [0.0, -0.08715563158536799, 0.0, 0.9961947078171794],
          },
        ],
      },
    ],
  };
}

export function sofaEastRigBones(seatY: number): readonly Sims4RigBoneSpec[] {
  return [
    {
      name: 'b__ROOT__',
      children: [
        {
          name: 'transformBone',
          children: [
            sofaSeatSubroot(0, 30, seatY, -6),
            sofaSeatSubroot(1, 0, seatY, -2),
            sofaSeatSubroot(2, -30, seatY, -6),
          ],
        },
      ],
    },
  ];
}

export function sofaWestRigBones(seatY: number): readonly Sims4RigBoneSpec[] {
  return [
    {
      name: 'b__ROOT__',
      children: [
        {
          name: 'transformBone',
          children: [
            sofaSeatSubroot(0, -25, seatY, 0),
            sofaSeatSubroot(1, 25, seatY, 0),
          ],
        },
      ],
    },
  ];
}

// ── Baignoire jardin (obj_bathtub.glb) ───────────────────────────────────────
export function bathtubRigBones(floorHeight: number): readonly Sims4RigBoneSpec[] {
  return [
    {
      name: 'b__ROOT__',
      children: [
        { name: 'transformBone', position: [-50, 0, 0] },
        {
          name: 'b__subroot__0',
          position: [-50, 0, 0],
          children: [
            { name: '_IKTarget_0', position: [0, floorHeight, 0] },
            { name: '_FX_repair_0', position: [-32.013, 53.576, 14.753] },
            { name: '_FX_strange_0', position: [0.071, floorHeight, -0.078] },
            { name: '_bind_water_0', position: [44.5, floorHeight, 0] },
            { name: '_FX_waterPlane_0', position: [8.537, floorHeight, 0] },
            { name: '_FX_water_attract_0', position: [-15.253, floorHeight + 2.4, -0.078] },
            { name: '_FX_water_0', position: [0, 44.347, 0], quaternion: [0, 0, 1, 0] },
          ],
        },
        { name: '_deco_sml_1', position: [-81.6, 52.7, 32.4], quaternion: [0, 0.7071067811865475, 0, 0.7071067811865475] },
        { name: '_deco_sml_2', position: [-81.6, 52.7, -32.4], quaternion: [0, 0.7071067811865475, 0, 0.7071067811865475] },
        { name: '_deco_sml_3', position: [81.6, 52.7, 32.4], quaternion: [0, -0.7071067811865475, 0, 0.7071067811865475] },
        { name: '_deco_sml_4', position: [81.6, 52.7, -32.4], quaternion: [0, -0.7071067811865475, 0, 0.7071067811865475] },
      ],
    },
  ];
}

// ── Placards / rangements / électroménager / miroir ──────────────────────────
export const GENERIC_OBJECT_RIG_BONES: readonly Sims4RigBoneSpec[] = [
  {
    name: 'b__ROOT__',
    children: [
      {
        name: 'transformBone',
        children: [{ name: '_FX_', position: [0, 0, 0] }],
      },
    ],
  },
];

export const MIRROR_RIG_BONES: readonly Sims4RigBoneSpec[] = [
  {
    name: 'b__ROOT__',
    children: [
      {
        name: 'transformBone',
        children: [{ name: '_focus_', position: [0, 150, 0] }],
      },
    ],
  },
];
