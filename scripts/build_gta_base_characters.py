#!/usr/bin/env python3
"""Build Mixamo-compatible, T-posed, grounded public/characters/lucia_base and jason_base GLBs."""
import math
import tempfile
import zipfile
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[1]
SCRATCH_DIR = Path('/home/dinatih/.gemini/antigravity-cli/brain/18335d59-9b7c-40df-8a1f-1b027cf0eb2a/scratch')


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def build_core_map(prefix: str, is_lucia: bool) -> dict[str, str]:
    root_name = 'SKEL_ROOT' if is_lucia else 'Root'
    pelvis_name = 'SKEL_Pelvis' if is_lucia else 'Pelvis'
    m = {
        root_name: 'mixamorig:Hips',
        pelvis_name: 'mixamorig:Hips',
        f'{prefix}Spine_Root': 'mixamorig:Hips',
        f'{prefix}Spine0': 'mixamorig:Hips',
        f'{prefix}Spine1': 'mixamorig:Spine',
        f'{prefix}Spine2': 'mixamorig:Spine',
        f'{prefix}Spine3': 'mixamorig:Spine1',
        f'{prefix}Spine4': 'mixamorig:Spine1',
        f'{prefix}Spine5': 'mixamorig:Spine2',
        f'{prefix}Spine6': 'mixamorig:Spine2',
        f'{prefix}Neck0': 'mixamorig:Neck',
        f'{prefix}Neck1': 'mixamorig:Neck',
        f'{prefix}Neck2': 'mixamorig:Neck',
        f'{prefix}Head': 'mixamorig:Head',
    }
    for side_src, side_dst in (('L', 'Left'), ('R', 'Right')):
        m.update({
            f'{prefix}{side_src}_Clavicle': f'mixamorig:{side_dst}Shoulder',
            f'{prefix}{side_src}_UpperArm': f'mixamorig:{side_dst}Arm',
            f'{prefix}{side_src}_Forearm': f'mixamorig:{side_dst}ForeArm',
            f'{prefix}{side_src}_Hand': f'mixamorig:{side_dst}Hand',
            f'{prefix}{side_src}_Thigh': f'mixamorig:{side_dst}UpLeg',
            f'{prefix}{side_src}_Calf': f'mixamorig:{side_dst}Leg',
            f'{prefix}{side_src}_Foot': f'mixamorig:{side_dst}Foot',
            f'{prefix}{side_src}_Toe0': f'mixamorig:{side_dst}ToeBase',
            f'{prefix}{side_src}_Toe10': f'mixamorig:{side_dst}ToeBase',
            f'{prefix}{side_src}_Toe20': f'mixamorig:{side_dst}ToeBase',
            f'{prefix}{side_src}_Finger00': f'mixamorig:{side_dst}HandThumb1',
            f'{prefix}{side_src}_Finger01': f'mixamorig:{side_dst}HandThumb2',
            f'{prefix}{side_src}_Finger02': f'mixamorig:{side_dst}HandThumb3',
            f'{prefix}{side_src}_Finger10': f'mixamorig:{side_dst}HandIndex1',
            f'{prefix}{side_src}_Finger11': f'mixamorig:{side_dst}HandIndex2',
            f'{prefix}{side_src}_Finger12': f'mixamorig:{side_dst}HandIndex3',
            f'{prefix}{side_src}_Finger13': f'mixamorig:{side_dst}HandIndex3',
            f'{prefix}{side_src}_Finger20': f'mixamorig:{side_dst}HandMiddle1',
            f'{prefix}{side_src}_Finger21': f'mixamorig:{side_dst}HandMiddle2',
            f'{prefix}{side_src}_Finger22': f'mixamorig:{side_dst}HandMiddle3',
            f'{prefix}{side_src}_Finger23': f'mixamorig:{side_dst}HandMiddle3',
            f'{prefix}{side_src}_Finger30': f'mixamorig:{side_dst}HandRing1',
            f'{prefix}{side_src}_Finger31': f'mixamorig:{side_dst}HandRing2',
            f'{prefix}{side_src}_Finger32': f'mixamorig:{side_dst}HandRing3',
            f'{prefix}{side_src}_Finger33': f'mixamorig:{side_dst}HandRing3',
            f'{prefix}{side_src}_Finger40': f'mixamorig:{side_dst}HandPinky1',
            f'{prefix}{side_src}_Finger41': f'mixamorig:{side_dst}HandPinky2',
            f'{prefix}{side_src}_Finger42': f'mixamorig:{side_dst}HandPinky3',
            f'{prefix}{side_src}_Finger43': f'mixamorig:{side_dst}HandPinky3',
        })
    return m


def pose_bone_align(arm, bone_name: str, current_dir: Vector, target_dir: Vector):
    pb = arm.pose.bones[bone_name]
    q_diff = current_dir.normalized().rotation_difference(target_dir.normalized())
    pivot = pb.head.copy()
    pb.matrix = Matrix.Translation(pivot) @ q_diff.to_matrix().to_4x4() @ Matrix.Translation(-pivot) @ pb.matrix
    bpy.context.view_layer.update()


def pose_into_tpose(arm, meshes, prefix: str):
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')

    for side, target_x in (('L', Vector((1.0, 0.0, 0.0))), ('R', Vector((-1.0, 0.0, 0.0)))):
        ua_name = f'{prefix}{side}_UpperArm'
        fa_name = f'{prefix}{side}_Forearm'
        ha_name = f'{prefix}{side}_Hand'
        f1_name = f'{prefix}{side}_Finger10'
        f2_name = f'{prefix}{side}_Finger20'
        f3_name = f'{prefix}{side}_Finger30'

        # 1. Align UpperArm -> Forearm to ±X
        v_ua = arm.pose.bones[fa_name].head - arm.pose.bones[ua_name].head
        pose_bone_align(arm, ua_name, v_ua, target_x)

        # 2. Align Forearm -> Hand to ±X
        v_fa = arm.pose.bones[ha_name].head - arm.pose.bones[fa_name].head
        pose_bone_align(arm, fa_name, v_fa, target_x)

        # 3. Align Hand so Hand->MiddleKnuckle is ±X and Index->Ring is +Y (palm down -Z)
        pb_hand = arm.pose.bones[ha_name]
        v_fwd = (arm.pose.bones[f2_name].head - pb_hand.head).normalized()
        v_lat = (arm.pose.bones[f3_name].head - arm.pose.bones[f1_name].head).normalized()
        # Orthonormalize current basis
        v_up = v_fwd.cross(v_lat).normalized()
        v_lat = v_up.cross(v_fwd).normalized()
        m_cur = Matrix((v_fwd, v_lat, v_up)).transposed()

        t_fwd = target_x.normalized()
        t_lat = Vector((0.0, 1.0, 0.0))
        t_up = t_fwd.cross(t_lat).normalized()
        m_tgt = Matrix((t_fwd, t_lat, t_up)).transposed()

        q_rot = (m_tgt @ m_cur.inverted()).to_quaternion()
        pivot = pb_hand.head.copy()
        pb_hand.matrix = Matrix.Translation(pivot) @ q_rot.to_matrix().to_4x4() @ Matrix.Translation(-pivot) @ pb_hand.matrix
        bpy.context.view_layer.update()

    bpy.ops.object.mode_set(mode='OBJECT')

    # Bake evaluated T-pose geometry into mesh vertices
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for m in meshes:
        eval_obj = m.evaluated_get(depsgraph)
        eval_mesh = eval_obj.to_mesh()
        coords = np.empty(len(eval_mesh.vertices) * 3, dtype=np.float32)
        eval_mesh.vertices.foreach_get('co', coords)
        m.data.vertices.foreach_set('co', coords)
        m.data.update()
        eval_obj.to_mesh_clear()

    # Apply pose as rest pose on the RAGE armature
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='OBJECT')


def collapse_vertex_groups(arm, meshes, core_map: dict[str, str]):
    bone_to_mixamo: dict[str, str] = {}
    for b in arm.data.bones:
        cur = b
        mapped = None
        while cur is not None:
            if cur.name in core_map:
                mapped = core_map[cur.name]
                break
            cur = cur.parent
        bone_to_mixamo[b.name] = mapped or 'mixamorig:Hips'

    for m in meshes:
        vg_idx_to_mixamo = {vg.index: bone_to_mixamo.get(vg.name, 'mixamorig:Hips') for vg in m.vertex_groups}
        agg: dict[str, dict[int, float]] = {}
        for v in m.data.vertices:
            for g in v.groups:
                if g.weight <= 1e-5:
                    continue
                target_name = vg_idx_to_mixamo[g.group]
                bucket = agg.setdefault(target_name, {})
                bucket[v.index] = bucket.get(v.index, 0.0) + g.weight

        m.vertex_groups.clear()
        for target_name, weights in agg.items():
            vg = m.vertex_groups.new(name=target_name)
            for vi, w in weights.items():
                vg.add([vi], w, 'REPLACE')

        bpy.ops.object.select_all(action='DESELECT')
        m.select_set(True)
        bpy.context.view_layer.objects.active = m
        bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
        bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
        bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
        bpy.ops.object.mode_set(mode='OBJECT')


def build_clean_mixamo_armature(old_arm, meshes, prefix: str, is_lucia: bool):
    def joint(name: str) -> Vector:
        return (old_arm.matrix_world @ old_arm.data.bones[name].head_local).copy()

    def tail(name: str) -> Vector:
        return (old_arm.matrix_world @ old_arm.data.bones[name].tail_local).copy()

    max_z = max((m.matrix_world @ v.co).z for m in meshes for v in m.data.vertices)
    pelvis_name = 'SKEL_Pelvis' if is_lucia else 'Pelvis'

    hips_h = joint(pelvis_name)
    spine_h = joint(f'{prefix}Spine1')
    spine1_h = joint(f'{prefix}Spine3')
    spine2_h = joint(f'{prefix}Spine5')
    neck_h = joint(f'{prefix}Neck0')
    head_h = joint(f'{prefix}Head')
    head_top = Vector((head_h.x, head_h.y, max_z - 0.035))
    head_end = Vector((head_h.x, head_h.y, max_z))

    specs = [
        ('mixamorig:Hips', None, hips_h, spine_h),
        ('mixamorig:Spine', 'mixamorig:Hips', spine_h, spine1_h),
        ('mixamorig:Spine1', 'mixamorig:Spine', spine1_h, spine2_h),
        ('mixamorig:Spine2', 'mixamorig:Spine1', spine2_h, neck_h),
        ('mixamorig:Neck', 'mixamorig:Spine2', neck_h, head_h),
        ('mixamorig:Head', 'mixamorig:Neck', head_h, head_top),
        ('mixamorig:HeadTop_End', 'mixamorig:Head', head_top, head_end),
    ]

    for side_src, side_dst in (('L', 'Left'), ('R', 'Right')):
        clav_h = joint(f'{prefix}{side_src}_Clavicle')
        ua_h = joint(f'{prefix}{side_src}_UpperArm')
        fa_h = joint(f'{prefix}{side_src}_Forearm')
        ha_h = joint(f'{prefix}{side_src}_Hand')
        f20_h = joint(f'{prefix}{side_src}_Finger20')
        specs.extend([
            (f'mixamorig:{side_dst}Shoulder', 'mixamorig:Spine2', clav_h, ua_h),
            (f'mixamorig:{side_dst}Arm', f'mixamorig:{side_dst}Shoulder', ua_h, fa_h),
            (f'mixamorig:{side_dst}ForeArm', f'mixamorig:{side_dst}Arm', fa_h, ha_h),
            (f'mixamorig:{side_dst}Hand', f'mixamorig:{side_dst}ForeArm', ha_h, f20_h),
        ])

        for r_idx, m_finger in ((0, 'Thumb'), (1, 'Index'), (2, 'Middle'), (3, 'Ring'), (4, 'Pinky')):
            j0 = joint(f'{prefix}{side_src}_Finger{r_idx}0')
            j1 = joint(f'{prefix}{side_src}_Finger{r_idx}1')
            j2 = joint(f'{prefix}{side_src}_Finger{r_idx}2')
            if r_idx == 0:
                j3 = j2 + (j2 - j1).normalized() * 0.025
            else:
                j3 = joint(f'{prefix}{side_src}_Finger{r_idx}3')
            specs.extend([
                (f'mixamorig:{side_dst}Hand{m_finger}1', f'mixamorig:{side_dst}Hand', j0, j1),
                (f'mixamorig:{side_dst}Hand{m_finger}2', f'mixamorig:{side_dst}Hand{m_finger}1', j1, j2),
                (f'mixamorig:{side_dst}Hand{m_finger}3', f'mixamorig:{side_dst}Hand{m_finger}2', j2, j3),
            ])

        th_h = joint(f'{prefix}{side_src}_Thigh')
        ca_h = joint(f'{prefix}{side_src}_Calf')
        fo_h = joint(f'{prefix}{side_src}_Foot')
        to_h = joint(f'{prefix}{side_src}_Toe0')
        to_tip = Vector((to_h.x, to_h.y - 0.055, to_h.z))
        to_end = Vector((to_h.x, to_h.y - 0.095, to_h.z))
        specs.extend([
            (f'mixamorig:{side_dst}UpLeg', 'mixamorig:Hips', th_h, ca_h),
            (f'mixamorig:{side_dst}Leg', f'mixamorig:{side_dst}UpLeg', ca_h, fo_h),
            (f'mixamorig:{side_dst}Foot', f'mixamorig:{side_dst}Leg', fo_h, to_h),
            (f'mixamorig:{side_dst}ToeBase', f'mixamorig:{side_dst}Foot', to_h, to_tip),
            (f'mixamorig:{side_dst}Toe_End', f'mixamorig:{side_dst}ToeBase', to_tip, to_end),
        ])

    bpy.data.objects.remove(old_arm, do_unlink=True)

    arm_data = bpy.data.armatures.new('Armature')
    arm = bpy.data.objects.new('Armature', arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones

    created = {}
    for name, parent_name, h, t in specs:
        b = eb.new(name)
        b.head = h
        b.tail = t if (t - h).length > 1e-4 else h + Vector((0.0, 0.0, 0.05))
        if parent_name:
            b.parent = created[parent_name]
        # Clean consistent roll: align bone +Z toward -Y (front) for vertical bones, +Z (up) for horizontal arm bones
        if any(k in name for k in ('Shoulder', 'Arm', 'ForeArm', 'Hand')):
            b.align_roll(Vector((0.0, 0.0, 1.0)))
        else:
            b.align_roll(Vector((0.0, -1.0, 0.0)))
        created[name] = b

    for end_name in ('mixamorig:HeadTop_End', 'mixamorig:LeftToe_End', 'mixamorig:RightToe_End'):
        created[end_name].use_deform = False

    bpy.ops.object.mode_set(mode='OBJECT')

    for m in meshes:
        m.modifiers.clear()
        mod = m.modifiers.new('Armature', 'ARMATURE')
        mod.object = arm

    return arm


def smooth_split_normals(meshes):
    """Average normals across split-vertex seams (preserving UV seams/topology) for silky smooth skin."""
    for m in meshes:
        me = m.data
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        with bpy.context.temp_override(object=m, active_object=m):
            if me.has_custom_normals:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        me.update()

        # Group vertices by quantized 3D position and average their vertex normals
        # when they point in compatible directions (prevents darkening across thin mouth/eye flaps).
        buckets: dict[tuple[int, int, int], list[int]] = {}
        for v in me.vertices:
            key = (round(v.co.x * 100000), round(v.co.y * 100000), round(v.co.z * 100000))
            buckets.setdefault(key, []).append(v.index)

        vert_normals = [v.normal.copy() for v in me.vertices]
        loop_normals = []
        for l in me.loops:
            vi = l.vertex_index
            v = me.vertices[vi]
            key = (round(v.co.x * 100000), round(v.co.y * 100000), round(v.co.z * 100000))
            mates = buckets[key]
            if len(mates) == 1:
                loop_normals.append(vert_normals[vi])
            else:
                n_ref = vert_normals[vi]
                acc = Vector((0.0, 0.0, 0.0))
                for mi in mates:
                    nm = vert_normals[mi]
                    if n_ref.dot(nm) > 0.25:
                        acc += nm
                loop_normals.append(acc.normalized() if acc.length_squared > 1e-8 else n_ref)

        me.normals_split_custom_set(loop_normals)
        me.update()


def render_views(glb_path: Path, preview_png: Path, diag_prefix: str):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'

    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    for obj in list(scene.objects):
        if 'icosphere' in obj.name.lower():
            bpy.data.objects.remove(obj, do_unlink=True)
    meshes = [o for o in scene.objects if o.type == 'MESH']
    min_c = Vector((1e9, 1e9, 1e9))
    max_c = Vector((-1e9, -1e9, -1e9))
    for obj in meshes:
        for v in obj.data.vertices:
            w = obj.matrix_world @ v.co
            for i in range(3):
                min_c[i] = min(min_c[i], w[i])
                max_c[i] = max(max_c[i], w[i])
    center = (min_c + max_c) / 2
    size = max_c - min_c
    dist = max(size.x, size.y, size.z) * 1.55

    cam_data = bpy.data.cameras.new('Camera')
    cam = bpy.data.objects.new('Camera', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    for name, energy, rot in [
        ('LightKey', 3.2, (math.radians(45), math.radians(30), math.radians(45))),
        ('LightFill', 1.8, (math.radians(-30), math.radians(-45), 0)),
        ('LightRim', 1.5, (math.radians(-45), 0, math.radians(180))),
    ]:
        ld = bpy.data.lights.new(name, 'SUN')
        ld.energy = energy
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.rotation_euler = rot

    # 1. Official 3D preview (3/4 front)
    cam.location = center + Vector((dist * 0.25, -dist * 1.1, dist * 0.08))
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = str(preview_png)
    bpy.ops.render.render(write_still=True)

    # 2. Diagnostic Front + Back
    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)
    for tag, offset in [
        ('front', Vector((0.0, -dist * 1.15, dist * 0.05))),
        ('back', Vector((0.0, dist * 1.15, dist * 0.05))),
    ]:
        cam.location = center + offset
        cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(SCRATCH_DIR / f'{diag_prefix}_{tag}.png')
        bpy.ops.render.render(write_still=True)


def build_character(char_id: str, zip_path: Path, glb_member: str, is_lucia: bool):
    print(f"\n================ Building {char_id} ================")
    out_dir = ROOT / f'public/characters/{char_id}'
    out_dir.mkdir(parents=True, exist_ok=True)
    out_glb = out_dir / f'{char_id}.glb'
    out_preview = out_dir / f'{char_id}_3d_preview.png'
    out_blend = ROOT / f'sources_backup/artifacts/{char_id}/{char_id}.blend'
    out_blend.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    with tempfile.TemporaryDirectory() as tmp:
        with zipfile.ZipFile(zip_path) as zf:
            zf.extractall(tmp)
        bpy.ops.import_scene.gltf(filepath=str(Path(tmp) / glb_member))

    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)
    for o in bpy.data.objects:
        o.animation_data_clear()

    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()

    # Keep only meshes belonging to the character armature
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm]
    keep = {arm.name} | {m.name for m in meshes}
    for o in list(bpy.data.objects):
        if o.name not in keep:
            bpy.data.objects.remove(o, do_unlink=True)

    # Unparent meshes preserving world matrix, then apply -90X armature rotation
    for m in meshes:
        mat = m.matrix_world.copy()
        m.parent = None
        m.matrix_world = mat

    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    prefix = 'SKEL_' if is_lucia else 'Bone_'
    pose_into_tpose(arm, meshes, prefix)

    core_map = build_core_map(prefix, is_lucia)
    collapse_vertex_groups(arm, meshes, core_map)

    arm = build_clean_mixamo_armature(arm, meshes, prefix, is_lucia)
    smooth_split_normals(meshes)

    # Ground Z=0 and center X/Y at Hips (before parenting meshes to arm)
    hips_b = arm.data.bones['mixamorig:Hips']
    hips_world = arm.matrix_world @ hips_b.head_local
    min_z = min((m.matrix_world @ v.co).z for m in meshes for v in m.data.vertices)
    shift = Vector((-hips_world.x, -hips_world.y, -min_z))
    arm.location += shift
    for m in meshes:
        m.location += shift

    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    for m in meshes:
        m.parent = arm
        m.matrix_parent_inverse = Matrix.Identity(4)

    final_min_z = min((m.matrix_world @ v.co).z for m in meshes for v in m.data.vertices)
    final_max_z = max((m.matrix_world @ v.co).z for m in meshes for v in m.data.vertices)
    print(f"Grounded Z=[{final_min_z:.4f}, {final_max_z:.4f}] -> height={(final_max_z - final_min_z)*100:.2f} cm")

    # Rename meshes cleanly so isHeadMesh matches only Head & Eyes
    rename_map = (
        {
            'eyes_0': 'LuciaBase_Eyes',
            'head_0': 'LuciaBase_Head',
            'upper_0': 'LuciaBase_Upper',
            'lower_0': 'LuciaBase_Lower',
            'genitals_0': 'LuciaBase_Genitals',
        }
        if is_lucia else
        {
            'Eye_0': 'JasonBase_Eyes',
            'Head': 'JasonBase_Head',
            'Body': 'JasonBase_Body',
            'Legs': 'JasonBase_Legs',
            'Genitals': 'JasonBase_Genitals',
        }
    )
    for m in meshes:
        new_name = rename_map.get(m.name, m.name)
        m.name = new_name
        m.data.name = new_name

    # Normalize materials
    jason_body_color = None
    if not is_lucia:
        face_img = next((i for i in bpy.data.images if 'face_alb' in i.name), None)
        if face_img and face_img.size[0] > 0:
            w, h = face_img.size
            px = np.array(face_img.pixels[:]).reshape(h, w, 4)
            patch = px[0:h // 8, w // 3:2 * w // 3, :3]
            med = np.median(patch.reshape(-1, 3), axis=0)
            jason_body_color = (
                srgb_to_linear(float(med[0])),
                srgb_to_linear(float(med[1])),
                srgb_to_linear(float(med[2])),
                1.0,
            )
            print(f"Jason Mat_Body linear color from neck patch: {tuple(round(x, 4) for x in jason_body_color[:3])}")

    for mat in bpy.data.materials:
        if mat.node_tree:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if bsdf:
                is_eye = 'eye' in mat.name.lower()
                bsdf.inputs['Metallic'].default_value = 0.0
                bsdf.inputs['Roughness'].default_value = 0.20 if is_eye else 0.82
                if 'Specular IOR Level' in bsdf.inputs:
                    bsdf.inputs['Specular IOR Level'].default_value = 0.5 if is_eye else 0.15
                if jason_body_color and mat.name == 'Mat_Body':
                    bsdf.inputs['Base Color'].default_value = jason_body_color

    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(out_blend), compress=True)

    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format='GLB',
        use_selection=True,
        export_animations=False,
        export_skins=True,
        export_yup=True,
        export_image_format='WEBP',
        export_draco_mesh_compression_enable=True,
    )
    print(f"Exported {out_glb} ({out_glb.stat().st_size} bytes)")
    render_views(out_glb, out_preview, char_id)
    print(f"Rendered {out_preview} ({out_preview.stat().st_size} bytes)")


def main():
    build_character(
        'lucia_base',
        ROOT / 'sources_backup/lucia-from-gta-6-rip.zip',
        'source/FemaleCharacter.glb',
        is_lucia=True,
    )
    build_character(
        'jason_base',
        ROOT / 'sources_backup/jason-gta-6.zip',
        'source/jason_nude_gameanims.glb',
        is_lucia=False,
    )


if __name__ == '__main__':
    main()
