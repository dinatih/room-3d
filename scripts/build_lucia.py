#!/usr/bin/env python3
"""Build rigged, grounded, Mixamo-compatible public/characters/lucia/lucia.glb from Sketchfab source."""
import math
import tempfile
import zipfile
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
SOURCE_ZIP = Path('/home/dinatih/3D Resources/humans/lara_croft/lucia-caminos-gta-vi.zip')
OUT_DIR = ROOT / 'public/characters/lucia'
OUT_GLB = OUT_DIR / 'lucia.glb'
OUT_PREVIEW = OUT_DIR / 'lucia_3d_preview.png'
OUT_BLEND = ROOT / 'sources_backup/artifacts/lucia/lucia.blend'

TARGET_HEIGHT_M = 1.70


def remove_stray_objects(keep_names):
    for obj in list(bpy.data.objects):
        if obj.name not in keep_names:
            bpy.data.objects.remove(obj, do_unlink=True)


def build_armature():
    arm_data = bpy.data.armatures.new('Armature')
    arm = bpy.data.objects.new('Armature', arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones

    # Coordinates in Blender meters (Z-up, -Y front, +X character-left), height 1.70m
    specs = [
        ('mixamorig:Hips',          None,                       (0.0,   0.005, 0.90), (0.0,   0.005, 0.99),  0.0),
        ('mixamorig:Spine',         'mixamorig:Hips',           (0.0,   0.005, 0.99), (0.0,   0.015, 1.10),  0.0),
        ('mixamorig:Spine1',        'mixamorig:Spine',          (0.0,   0.015, 1.10), (0.0,   0.020, 1.22),  0.0),
        ('mixamorig:Spine2',        'mixamorig:Spine1',         (0.0,   0.020, 1.22), (0.0,   0.020, 1.37),  0.0),
        ('mixamorig:Neck',          'mixamorig:Spine2',         (0.0,   0.020, 1.37), (0.0,   0.015, 1.45),  0.0),
        ('mixamorig:Head',          'mixamorig:Neck',           (0.0,   0.015, 1.45), (0.0,   0.005, 1.65),  0.0),
        ('mixamorig:HeadTop_End',   'mixamorig:Head',           (0.0,   0.005, 1.65), (0.0,   0.005, 1.70),  0.0),

        ('mixamorig:LeftShoulder',  'mixamorig:Spine2',         (0.04,  0.020, 1.34), (0.145, 0.025, 1.335), -3.02),
        ('mixamorig:LeftArm',       'mixamorig:LeftShoulder',   (0.145, 0.025, 1.335),(0.365, 0.022, 1.300),  3.11),
        ('mixamorig:LeftForeArm',   'mixamorig:LeftArm',        (0.365, 0.022, 1.300),(0.555,-0.015, 1.258),  2.98),
        ('mixamorig:LeftHand',      'mixamorig:LeftForeArm',    (0.555,-0.015, 1.258),(0.640,-0.025, 1.235), -2.93),

        ('mixamorig:RightShoulder', 'mixamorig:Spine2',         (-0.04, 0.020, 1.34), (-0.145,0.025, 1.335),  3.02),
        ('mixamorig:RightArm',      'mixamorig:RightShoulder',  (-0.145,0.025, 1.335),(-0.365,0.022, 1.300), -3.11),
        ('mixamorig:RightForeArm',  'mixamorig:RightArm',       (-0.365,0.022, 1.300),(-0.555,-0.015,1.258), -2.98),
        ('mixamorig:RightHand',     'mixamorig:RightForeArm',   (-0.555,-0.015,1.258),(-0.640,-0.025,1.235),  2.93),

        ('mixamorig:LeftUpLeg',     'mixamorig:Hips',           (0.095, 0.005, 0.87), (0.108,-0.012, 0.47),  -3.12),
        ('mixamorig:LeftLeg',       'mixamorig:LeftUpLeg',      (0.108,-0.012, 0.47), (0.140, 0.005, 0.09),  -3.09),
        ('mixamorig:LeftFoot',      'mixamorig:LeftLeg',        (0.140, 0.005, 0.09), (0.145,-0.105, 0.015), -3.06),
        ('mixamorig:LeftToeBase',   'mixamorig:LeftFoot',       (0.145,-0.105, 0.015),(0.148,-0.175, 0.015), -1.48),
        ('mixamorig:LeftToe_End',   'mixamorig:LeftToeBase',    (0.148,-0.175, 0.015),(0.150,-0.210, 0.015), -1.48),

        ('mixamorig:RightUpLeg',    'mixamorig:Hips',           (-0.095,0.005, 0.87), (-0.108,-0.012,0.47),   3.12),
        ('mixamorig:RightLeg',      'mixamorig:RightUpLeg',     (-0.108,-0.012,0.47), (-0.140, 0.005,0.09),   3.09),
        ('mixamorig:RightFoot',     'mixamorig:RightLeg',       (-0.140,0.005, 0.09), (-0.145,-0.105,0.015),  3.06),
        ('mixamorig:RightToeBase',  'mixamorig:RightFoot',      (-0.145,-0.105,0.015),(-0.148,-0.175,0.015),  1.48),
        ('mixamorig:RightToe_End',  'mixamorig:RightToeBase',   (-0.148,-0.175,0.015),(-0.150,-0.210,0.015),  1.48),
    ]

    created = {}
    for name, parent, head, tail, roll in specs:
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.roll = roll
        if parent:
            b.parent = created[parent]
        created[name] = b

    for end_name in ('mixamorig:HeadTop_End', 'mixamorig:LeftToe_End', 'mixamorig:RightToe_End'):
        created[end_name].use_deform = False

    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def segment_distances(pts, heads, tails):
    ab = tails - heads
    ab_len_sq = np.sum(ab ** 2, axis=1) + 1e-9
    ap = pts[:, None, :] - heads[None, :, :]
    t = np.clip(np.sum(ap * ab[None, :, :], axis=2) / ab_len_sq[None, :], 0.0, 1.0)
    closest = heads[None, :, :] + t[:, :, None] * ab[None, :, :]
    return np.linalg.norm(pts[:, None, :] - closest, axis=2)


def skin_mesh_anatomical(mesh, arm, is_head_mesh):
    bones = [b for b in arm.data.bones if b.use_deform]
    bone_names = [b.name for b in bones]
    bone_idx = {n: i for i, n in enumerate(bone_names)}

    mesh.vertex_groups.clear()
    vgroups = [mesh.vertex_groups.new(name=n) for n in bone_names]

    heads = np.array([(arm.matrix_world @ b.head_local)[:] for b in bones], dtype=np.float32)
    tails = np.array([(arm.matrix_world @ b.tail_local)[:] for b in bones], dtype=np.float32)

    n_verts = len(mesh.data.vertices)
    coords = np.empty(n_verts * 3, dtype=np.float32)
    mesh.data.vertices.foreach_get('co', coords)
    pts = coords.reshape(-1, 3)

    x, y, z = pts[:, 0], pts[:, 1], pts[:, 2]

    if is_head_mesh:
        head_i = bone_idx['mixamorig:Head']
        neck_i = bone_idx['mixamorig:Neck']
        s2_i = bone_idx['mixamorig:Spine2']
        for vi in range(n_verts):
            vz = float(z[vi])
            vy = float(y[vi])
            if vz >= 1.45 or vy > 0.045:
                vgroups[head_i].add([vi], 1.0, 'REPLACE')
            elif vz >= 1.38:
                t = (vz - 1.38) / (1.45 - 1.38)
                t = t * t * (3.0 - 2.0 * t)
                vgroups[head_i].add([vi], t, 'REPLACE')
                vgroups[neck_i].add([vi], 1.0 - t, 'REPLACE')
            else:
                t = max(0.0, min(1.0, (vz - 1.34) / (1.38 - 1.34)))
                t = t * t * (3.0 - 2.0 * t)
                vgroups[neck_i].add([vi], t, 'REPLACE')
                vgroups[s2_i].add([vi], 1.0 - t, 'REPLACE')
    else:
        dists = segment_distances(pts, heads, tails)
        BIG = 5.0

        left_arm_bones = ['mixamorig:LeftShoulder', 'mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand']
        right_arm_bones = ['mixamorig:RightShoulder', 'mixamorig:RightArm', 'mixamorig:RightForeArm', 'mixamorig:RightHand']
        left_leg_bones = ['mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot', 'mixamorig:LeftToeBase']
        right_leg_bones = ['mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot', 'mixamorig:RightToeBase']
        torso_bones = ['mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Spine2', 'mixamorig:Neck']

        dists[:, bone_idx['mixamorig:Head']] += 100.0

        # Smooth anatomical gating so joints never pop or tear across boundaries
        leg_gate = 1.0 - smoothstep(0.84, 0.94, z)
        for bname in left_arm_bones + right_arm_bones + ['mixamorig:Spine1', 'mixamorig:Spine2', 'mixamorig:Neck']:
            dists[:, bone_idx[bname]] += BIG * leg_gate

        # Strict left/right leg isolation across inner thighs
        for bname in left_leg_bones:
            dists[:, bone_idx[bname]] += BIG * smoothstep(0.01, -0.02, x) + BIG * smoothstep(0.89, 0.96, z)
        for bname in right_leg_bones:
            dists[:, bone_idx[bname]] += BIG * smoothstep(-0.01, 0.02, x) + BIG * smoothstep(0.89, 0.96, z)

        # Smooth arm/torso transition across sleeve/shoulder (x in 0.10..0.23, z > 1.12)
        arm_z_gate = smoothstep(1.10, 1.22, z)
        left_arm_gate = smoothstep(0.11, 0.23, x) * arm_z_gate
        right_arm_gate = smoothstep(-0.11, -0.23, x) * arm_z_gate

        for bname in torso_bones + left_leg_bones + right_leg_bones + right_arm_bones:
            dists[:, bone_idx[bname]] += BIG * left_arm_gate
        for bname in torso_bones + left_leg_bones + right_leg_bones + left_arm_bones:
            dists[:, bone_idx[bname]] += BIG * right_arm_gate

        # Prevent arm bones from affecting core torso (|x| < 0.10) or hips/legs (z < 1.15)
        core_l = 1.0 - smoothstep(0.09, 0.17, x) * arm_z_gate
        core_r = 1.0 - smoothstep(-0.09, -0.17, x) * arm_z_gate
        for bname in ['mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand']:
            dists[:, bone_idx[bname]] += BIG * core_l
        for bname in ['mixamorig:RightArm', 'mixamorig:RightForeArm', 'mixamorig:RightHand']:
            dists[:, bone_idx[bname]] += BIG * core_r

        # Keep shoulders localized to upper torso side
        dists[:, bone_idx['mixamorig:LeftShoulder']] += BIG * (1.0 - smoothstep(1.20, 1.27, z) * smoothstep(-0.01, 0.04, x))
        dists[:, bone_idx['mixamorig:RightShoulder']] += BIG * (1.0 - smoothstep(1.20, 1.27, z) * smoothstep(0.01, -0.04, x))

        # Keep Neck localized to top collar
        dists[:, bone_idx['mixamorig:Neck']] += BIG * (1.0 - smoothstep(1.32, 1.38, z))

        # Smooth Gaussian-like power weights over top 4 closest bones
        top_idx = np.argsort(dists, axis=1)[:, :4]
        top_d = np.take_along_axis(dists, top_idx, axis=1)
        w = 1.0 / (np.maximum(top_d, 0.02) ** 4.0)
        w /= np.sum(w, axis=1, keepdims=True)

        for vi in range(n_verts):
            for k in range(4):
                val = float(w[vi, k])
                if val > 0.005:
                    vgroups[int(top_idx[vi, k])].add([vi], val, 'REPLACE')

        bpy.ops.object.select_all(action='DESELECT')
        mesh.select_set(True)
        bpy.context.view_layer.objects.active = mesh
        bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
        bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
        bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
        bpy.ops.object.mode_set(mode='OBJECT')

    mesh.parent = arm
    mod = mesh.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm


def render_preview(glb_path, out_png):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'

    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    remove_stray_objects({'Armature', 'Lucia_Body', 'Lucia_Head'})
    meshes = [o for o in scene.objects if o.type == 'MESH']
    min_c = Vector((1e9, 1e9, 1e9))
    max_c = Vector((-1e9, -1e9, -1e9))
    for obj in meshes:
        for v in obj.bound_box:
            w = obj.matrix_world @ Vector(v)
            for i in range(3):
                min_c[i] = min(min_c[i], w[i])
                max_c[i] = max(max_c[i], w[i])
    center = (min_c + max_c) / 2
    size = max_c - min_c
    dist = max(size.x, size.y, size.z) * 1.25

    cam_data = bpy.data.cameras.new('Camera')
    cam = bpy.data.objects.new('Camera', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = center + Vector((dist * 0.25, -dist * 1.1, dist * 0.08))
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()

    for name, energy, rot in [
        ('LightKey', 3.5, (math.radians(45), math.radians(30), math.radians(45))),
        ('LightFill', 2.0, (math.radians(-30), math.radians(-45), 0)),
    ]:
        ld = bpy.data.lights.new(name, 'SUN')
        ld.energy = energy
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.rotation_euler = rot

    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT_BLEND.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    with tempfile.TemporaryDirectory() as tmp:
        with zipfile.ZipFile(SOURCE_ZIP) as zf:
            src_glb = Path(tmp) / 'LUCIAV4.glb'
            src_glb.write_bytes(zf.read('source/LUCIAV4.glb'))
        bpy.ops.import_scene.gltf(filepath=str(src_glb))

    body = bpy.data.objects['Mesh_0.002']
    head = bpy.data.objects['Mesh_0.003']
    body.name = 'Lucia_Body'
    body.data.name = 'Lucia_Body'
    head.name = 'Lucia_Head'
    head.data.name = 'Lucia_Head'
    remove_stray_objects({'Lucia_Body', 'Lucia_Head'})

    for m in (body, head):
        bpy.ops.object.select_all(action='DESELECT')
        m.select_set(True)
        bpy.context.view_layer.objects.active = m
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    pts = [v.co.copy() for m in (body, head) for v in m.data.vertices]
    min_c = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    max_c = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    cx = (min_c.x + max_c.x) / 2
    cy = (min_c.y + max_c.y) / 2
    scale = TARGET_HEIGHT_M / (max_c.z - min_c.z)

    for m in (body, head):
        for v in m.data.vertices:
            v.co.x = (v.co.x - cx) * scale
            v.co.y = (v.co.y - cy) * scale
            v.co.z = (v.co.z - min_c.z) * scale
        m.data.update()

    # Downscale 7680x7680 textures to 2048x2048 for web performance
    for img in bpy.data.images:
        if img.size[0] > 2048 or img.size[1] > 2048:
            img.scale(2048, 2048)

    arm = build_armature()
    skin_mesh_anatomical(body, arm, is_head_mesh=False)
    skin_mesh_anatomical(head, arm, is_head_mesh=True)

    for mat in bpy.data.materials:
        if mat.use_nodes:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if bsdf:
                bsdf.inputs['Metallic'].default_value = 0.0
                bsdf.inputs['Roughness'].default_value = 0.90

    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND), compress=True)

    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format='GLB',
        use_selection=True,
        export_animations=False,
        export_skins=True,
        export_yup=True,
        export_image_format='WEBP',
        export_draco_mesh_compression_enable=True,
    )
    print(f'Exported {OUT_GLB} ({OUT_GLB.stat().st_size} bytes)')
    render_preview(OUT_GLB, OUT_PREVIEW)
    print(f'Rendered preview {OUT_PREVIEW} ({OUT_PREVIEW.stat().st_size} bytes)')


if __name__ == '__main__':
    main()
