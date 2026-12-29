/**
 * bathroomRigs.ts — Hiérarchies et repères Sims 4 des équipements de la SDB
 * (`obj_sink.glb`, `obj_shower.glb`, `obj_closet.glb` + ancres `b__ROOT__` des accessoires SDB),
 * alignés sur les dimensions réelles des modèles Studio (1 unité = 1 cm).
 */

export interface Sims4RigBoneSpec {
  name: string;
  position?: [number, number, number];
  quaternion?: [number, number, number, number];
  children?: readonly Sims4RigBoneSpec[];
}

export const sims4BoneName = (objectId: string, boneName: string) => `${objectId}:${boneName}`;

// ── Vasque HAVBÄCK / ORRSJÖN (obj_sink.glb + placement a2o_sink_*) ───────────
// Placement frontal Sims 4 : 0.6 m (rotY = π). La vasque Studio est centrée à Z = 496.7,
// le repère d'usage reste calé à Z = 555 (+58.3 cm devant le centre du meuble).
export const VASQUE_STANDING_OFFSET: [number, number, number] = [0, 0, 58.3];
export const VASQUE_STANDING_ROT_Y = Math.PI;

export const VASQUE_RIG_BONES: readonly Sims4RigBoneSpec[] = [
  {
    name: 'b__ROOT__',
    // Havback49514017 est posé à Y = 14 cm en scène : Y = -14 ramène b__ROOT__ au sol fini.
    position: [0, -14, 0],
    children: [
      {
        name: 'transformBone',
        children: [
          { name: '_FX_strange', position: [0, 72, 0] },
          {
            name: '_FX_water',
            position: [0, 90, -7],
            quaternion: [0.7518397902060584, 0.0, 0.0, 0.6593458347960576],
            children: [{ name: '_FX_water_attract', position: [0, 6.232, 20.233] }],
          },
          {
            name: '_FX_repair',
            position: [-7.979, 84, -19],
            quaternion: [0.7071067811865475, 0.0, 0.0, 0.7071067811865475],
          },
          { name: '_deco_sml_1', position: [-24, 83.2, -19] },
          { name: '_deco_sml_2', position: [24, 83.2, -19] },
        ],
      },
    ],
  },
];

// ── Cabine de douche 71×71×200 cm (obj_shower.glb) ───────────────────────────
export const SHOWER_RIG_BONES: readonly Sims4RigBoneSpec[] = [
  {
    name: 'b__ROOT__',
    children: [
      { name: 'transformBone' },
      {
        name: 'b__subroot__0',
        children: [
          {
            name: '_FX_waterShower_0',
            position: [0, 175, 18],
            quaternion: [0.9762960405710646, 0.21643946304974576, 0.0, 0.0],
          },
          { name: '_IKTarget_0', position: [0, 15, 0] },
          { name: '_FX_repair_0', position: [0, 90, 30] },
          { name: '_FX_strange_0', position: [0, 16, 0] },
          { name: '_bind_door_0', position: [0, 17, -35.5] },
        ],
      },
      {
        name: 'b__subroot__2',
        quaternion: [0.0, -0.2938736366504594, 0.0, 0.9558442789920509],
        children: [{ name: '_FX_woohoo_2', quaternion: [0.0, 0.2923716823862047, 0.0, 0.9563047627919984] }],
      },
      {
        name: 'b__subroot__3',
        quaternion: [0.0, 0.2938736366504594, 0.0, 0.9558442789920509],
        children: [{ name: '_FX_woohoo_3', quaternion: [0.0, -0.2923716823862047, 0.0, 0.9563047627919984] }],
      },
    ],
  },
];

// ── Placard SDB (obj_closet.glb) ─────────────────────────────────────────────
export function sdbClosetRigBones(width: number, height: number): readonly Sims4RigBoneSpec[] {
  const halfPanel = width / 4;
  return [
    {
      name: 'b__ROOT__',
      children: [
        {
          name: 'transformBone',
          children: [
            {
              name: '_noBind_customHolder_E_',
              position: [halfPanel, 100, 0],
              children: [
                {
                  name: '_bind_doorSwing_E_',
                  children: [
                    {
                      name: '_bind_doorbottom_E_',
                      position: [0, -100, 0],
                      children: [
                        {
                          name: '_bind_doortop_E_',
                          position: [0, height - 12, 0],
                          children: [{ name: '_bind_woohooE_', position: [0, -100, 0] }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              name: '_bind_doorbottom_W_',
              position: [-halfPanel, 0, 0],
              children: [
                {
                  name: '_bind_doortop_W_',
                  position: [0, height - 12, 0],
                  children: [{ name: '_bind_woohooW_', position: [0, -100, 0] }],
                },
              ],
            },
            { name: '_FX_' },
            { name: '_FX_plumbob_', position: [0, height, 0] },
          ],
        },
      ],
    },
  ];
}

// ── Porte-serviettes, Mixa Bébé & Dröna SDB ──────────────────────────────────
export const TOWEL_RACK_RIG_BONES: readonly Sims4RigBoneSpec[] = [
  {
    name: 'b__ROOT__',
    children: [
      {
        name: 'transformBone',
        children: [
          { name: '_bind_towel', position: [0, 0, 0] },
          { name: '_FX_', position: [0, -111, -34] },
        ],
      },
    ],
  },
];

export const MIXA_BEBE_RIG_BONES: readonly Sims4RigBoneSpec[] = [
  {
    name: 'b__ROOT__',
    children: [
      {
        name: 'transformBone',
        children: [{ name: '_bind_lotion', position: [0, 0, 0] }],
      },
    ],
  },
];

export const DRONA_BATHROOM_RIG_BONES: readonly Sims4RigBoneSpec[] = [
  {
    name: 'b__ROOT__',
    children: [
      {
        name: 'transformBone',
        children: [
          { name: '_bind_box', position: [0, 0, 0] },
          { name: '_deco_sml_1', position: [0, 16.5, 0] },
        ],
      },
    ],
  },
];
