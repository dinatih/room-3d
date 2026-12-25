"""Build a photorealistic Xiaomi Electric Scooter 5 Pro GLB by adapting the real
Xiaomi Scooter 4 GLB (public/items/xiaomi-scooter4/xiaomi-scooter4.glb).

Key adaptations toward the real Xiaomi Electric Scooter 5 Pro (mi.com/fr):
  - Official unfolded scale: 127.1 cm height, ~119.2 cm length, 58.6 cm handlebar width
  - Stealth matte black/graphite palette (NO visible red springs, NO red/yellow buttons,
    NO red rim stripes — keeps ONLY the signature red brake cable & orange rear reflectors)
  - Dark charcoal ribbed handlebar grips (from light grey)
  - Smoked/black bar-end Winglight turn signals (glow amber ONLY when active)
  - Compact matte-black turn signal switch cluster beside left grip
  - Sleek brushed-silver forged rear swingarm covers around rear axle with orange reflectors
  - Subtle telescopic front suspension shrouds with chrome inner shafts (zero red coils)
  - Curved transparent vertical 'xiaomi' wordmark on the front of the stem
  - Original monolithic Xiaomi dashboard dalle preserved with a flush DashboardScreen UV quad
  - Clean articulated pivots: SteeringPivot, FoldingPivot, FrontWheelPivot, RearWheelPivot,
    TireFront, TireRear, HeadlightLens, TaillightLens, WinglightLeft, WinglightRight

Usage:
  blender --background --python scripts/build_xiaomi_scooter_5_pro.py -- --render-dir <dir>
"""

import bpy
import bmesh
import json
import math
import os
import struct
import sys
from pathlib import Path
from mathutils import Vector, Quaternion, Euler

ROOT = Path(__file__).resolve().parents[1]
SRC_GLB = ROOT / 'public' / 'items' / 'xiaomi-scooter4' / 'xiaomi-scooter4.glb'
OUT_DIR = ROOT / 'public' / 'items' / 'xiaomi-scooter5-pro'
OUT_GLB = OUT_DIR / 'xiaomi-scooter5-pro.glb'
TEX_DIR = Path('/tmp/scooter5pro-v2-tex')
RENDER_DIR = Path('/tmp/scooter5pro-v2-renders')

if '--render-dir' in sys.argv:
    idx = sys.argv.index('--render-dir')
    if idx + 1 < len(sys.argv):
        RENDER_DIR = Path(sys.argv[idx + 1])

# Target official dimensions (meters)
TARGET_HEIGHT = 1.271
TARGET_WIDTH = 0.586


def build_xiaomi_decal_png(path: Path):
    """Crisp vertical white 'xiaomi' lettering on transparent background."""
    import numpy as np
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    w, h = 128, 768
    try:
        from PIL import Image, ImageDraw, ImageFont
        im = Image.new('RGBA', (h, w), (0, 0, 0, 0))
        draw = ImageDraw.Draw(im)
        font = None
        for fp in (
            '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
            '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
            '/usr/share/fonts/liberation/LiberationSans-Bold.ttf',
        ):
            if os.path.exists(fp):
                font = ImageFont.truetype(fp, 74)
                break
        if font is None:
            font = ImageFont.load_default()
        text = 'xiaomi'
        bbox = draw.textbbox((0, 0), text, font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        draw.text(((h - tw) // 2, (w - th) // 2 - bbox[1]), text, fill=(215, 218, 224, 255), font=font)
        im_rot = im.rotate(90, expand=True)
        arr = np.asarray(im_rot, dtype=np.float32) / 255.0
        img = bpy.data.images.new(path.stem, width=arr.shape[1], height=arr.shape[0], alpha=True)
        img.pixels.foreach_set(arr[::-1].ravel())
        img.filepath_raw = str(path)
        img.file_format = 'PNG'
        img.save()
        bpy.data.images.remove(img)
    except Exception:
        rgba = np.zeros((h, w, 4), dtype=np.float32)
        for i in range(6):
            y0 = 160 + i * 74
            rgba[y0:y0 + 28, 36:92] = [0.85, 0.86, 0.88, 1.0]
        img = bpy.data.images.new(path.stem, width=w, height=h, alpha=True)
        img.pixels.foreach_set(rgba[::-1].ravel())
        img.filepath_raw = str(path)
        img.file_format = 'PNG'
        img.save()
        bpy.data.images.remove(img)


def make_pbr(name, color, metallic=0.0, roughness=0.42, clearcoat=0.0,
             emission=None, emission_strength=0.0, albedo_path=None, use_alpha=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if 'Coat Weight' in bsdf.inputs:
        bsdf.inputs['Coat Weight'].default_value = clearcoat
    if emission is not None and 'Emission Color' in bsdf.inputs:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1.0)
        bsdf.inputs['Emission Strength'].default_value = emission_strength
    if albedo_path is not None:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(str(albedo_path))
        tex.image.pack()
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if use_alpha:
            nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
            if hasattr(mat, 'blend_method'):
                mat.blend_method = 'CLIP'
    return mat


def world_pts(obj):
    return [obj.matrix_world @ v.co for v in obj.data.vertices]


def bbox(pts):
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def mat_world_pts(obj, mat_name):
    idx_set = {i for i, m in enumerate(obj.data.materials) if m and m.name == mat_name}
    pts = []
    for p in obj.data.polygons:
        if p.material_index in idx_set:
            for vi in p.vertices:
                pts.append(obj.matrix_world @ obj.data.vertices[vi].co)
    return pts


def ensure_mat_slot(obj, mat):
    for i, m in enumerate(obj.data.materials):
        if m == mat:
            return i
    obj.data.materials.append(mat)
    return len(obj.data.materials) - 1


def separate_material_mesh(obj, mat_name, new_name, keep_in_parent=None):
    """Extract polygons with mat_name from obj into a separate mesh object."""
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    target_idx = next((i for i, m in enumerate(obj.data.materials) if m and m.name == mat_name), None)
    if target_idx is None:
        return None
    count = 0
    for poly in obj.data.polygons:
        if poly.material_index == target_idx:
            poly.select = True
            count += 1
    if count == 0:
        return None
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.separate(type='SELECTED')
    bpy.ops.object.mode_set(mode='OBJECT')
    new_obj = next(o for o in bpy.context.selected_objects if o != obj)
    new_obj.name = new_name
    if keep_in_parent is not None:
        w = new_obj.matrix_world.copy()
        new_obj.parent = keep_in_parent
        new_obj.matrix_world = w
    bpy.context.view_layer.update()
    return new_obj


def make_empty(name, loc=(0, 0, 0), rot_quat=None, parent=None):
    emp = bpy.data.objects.new(name, None)
    emp.location = Vector(loc)
    emp.rotation_mode = 'QUATERNION'
    if rot_quat is not None:
        emp.rotation_quaternion = rot_quat
    emp.empty_display_size = 0.08
    bpy.context.collection.objects.link(emp)
    bpy.context.view_layer.update()
    if parent is not None:
        w = emp.matrix_world.copy()
        emp.parent = parent
        emp.matrix_world = w
        bpy.context.view_layer.update()
    return emp


def new_mesh_obj(name, bm, mat, parent=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    if smooth:
        mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
        mesh.update()
    if parent is not None:
        w = obj.matrix_world.copy()
        obj.parent = parent
        obj.matrix_world = w
        bpy.context.view_layer.update()
    return obj


def make_rounded_box(name, size, center, mat, bevel=0.005, segs=3, rot_euler=(0, 0, 0), parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segs, affect='EDGES', clamp_overlap=True)
    obj = new_mesh_obj(name, bm, mat, smooth=True)
    obj.location = Vector(center)
    obj.rotation_euler = Euler(rot_euler)
    bpy.context.view_layer.update()
    if parent is not None:
        w = obj.matrix_world.copy()
        obj.parent = parent
        obj.matrix_world = w
        bpy.context.view_layer.update()
    return obj


def make_cylinder_between(name, p0, p1, radius, mat, radius_end=None, verts=28, parent=None):
    v0, v1 = Vector(p0), Vector(p1)
    diff = v1 - v0
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts,
                          radius1=radius, radius2=(radius if radius_end is None else radius_end), depth=diff.length)
    obj = new_mesh_obj(name, bm, mat, smooth=True)
    obj.location = (v0 + v1) * 0.5
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    bpy.context.view_layer.update()
    if parent is not None:
        w = obj.matrix_world.copy()
        obj.parent = parent
        obj.matrix_world = w
        bpy.context.view_layer.update()
    return obj


def make_uv_plane(name, corners, mat, parent=None):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    verts = [bm.verts.new(Vector(c)) for c in corners]
    f = bm.faces.new(verts)
    for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_layer].uv = uv
    bm.normal_update()
    return new_mesh_obj(name, bm, mat, parent=parent, smooth=False)


def set_mat_color(mat, color, metallic=None, roughness=None):
    if not mat or not mat.use_nodes:
        return
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if not bsdf:
        return
    # Remove any base color image link so color tint applies cleanly
    inp = bsdf.inputs['Base Color']
    for lk in list(inp.links):
        mat.node_tree.links.remove(lk)
    inp.default_value = (*color, 1.0)
    if metallic is not None:
        bsdf.inputs['Metallic'].default_value = metallic
    if roughness is not None:
        bsdf.inputs['Roughness'].default_value = roughness


def build():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)

    # Import real Xiaomi Scooter 4 GLB as the authentic high-realism base
    bpy.ops.import_scene.gltf(filepath=str(SRC_GLB))
    bpy.context.view_layer.update()

    root = bpy.data.objects['Scooter']
    body = bpy.data.objects['ScooterBody']
    steer_pivot = bpy.data.objects['SteeringPivot']
    steer_asm = bpy.data.objects['SteeringAssembly']

    # Scale whole scooter uniformly to exact official 5 Pro height (1.271 m)
    all_pts = world_pts(body) + world_pts(steer_asm)
    lo, hi = bbox(all_pts)
    raw_h = hi.z - lo.z
    scale_f = TARGET_HEIGHT / raw_h
    root.scale = Vector((scale_f, scale_f, scale_f))
    bpy.context.view_layer.update()
    # Ground bottom to Z = 0
    all_pts = world_pts(body) + world_pts(steer_asm)
    lo, hi = bbox(all_pts)
    root.location.z -= lo.z
    bpy.context.view_layer.update()

    print(f'BASE SCALED: scale={scale_f:.4f} size={tuple(round(x, 4) for x in (hi - lo))}')

    # Measure key landmarks from the real Xiaomi 4 geometry
    front_tire_lo, front_tire_hi = bbox(mat_world_pts(steer_asm, 'Black.001'))
    rear_tire_lo, rear_tire_hi = bbox(mat_world_pts(body, 'Black.001'))
    front_axle = (front_tire_lo + front_tire_hi) * 0.5
    rear_axle = (rear_tire_lo + rear_tire_hi) * 0.5
    grips_lo, grips_hi = bbox(mat_world_pts(steer_asm, 'Grey.001'))
    grip_z = (grips_lo.z + grips_hi.z) * 0.5
    grip_y = (grips_lo.y + grips_hi.y) * 0.5
    refl_lo, refl_hi = bbox(mat_world_pts(body, 'Orange_Reflector'))
    disp_lo, disp_hi = bbox(mat_world_pts(steer_asm, 'Xiaomi.001'))
    white_refl_lo, white_refl_hi = bbox(mat_world_pts(steer_asm, 'White_Reflector'))
    print(f'FRONT AXLE: {tuple(round(x, 4) for x in front_axle)}  REAR AXLE: {tuple(round(x, 4) for x in rear_axle)}')
    print(f'GRIPS: lo={tuple(round(x, 4) for x in grips_lo)} hi={tuple(round(x, 4) for x in grips_hi)}')
    print(f'DISPLAY Xiaomi.001: lo={tuple(round(x, 4) for x in disp_lo)} hi={tuple(round(x, 4) for x in disp_hi)}')
    print(f'WHITE REFL: lo={tuple(round(x, 4) for x in white_refl_lo)} hi={tuple(round(x, 4) for x in white_refl_hi)}')

    # ------------------------------------------------------------------
    # 1. Stealth Xiaomi 5 Pro Color Palette (NO red springs, NO red rims,
    #    NO red fork strips, NO red/yellow buttons!)
    # ------------------------------------------------------------------
    m_stealth_dark = make_pbr('StealthGraphite', (0.040, 0.042, 0.046), metallic=0.35, roughness=0.40)
    m_grip_black = make_pbr('GripRubberBlack', (0.052, 0.054, 0.058), metallic=0.0, roughness=0.80)
    m_silver_arm = make_pbr('SilverSwingarm5Pro', (0.60, 0.62, 0.66), metallic=0.78, roughness=0.28)
    m_chrome_piston = make_pbr('ForkChromePiston', (0.86, 0.88, 0.90), metallic=0.96, roughness=0.14)
    m_wing_l = make_pbr('WinglightLeftMat', (0.06, 0.06, 0.065), metallic=0.1, roughness=0.20,
                        clearcoat=0.85, emission=(1.0, 0.56, 0.02), emission_strength=0.0)
    m_wing_r = make_pbr('WinglightRightMat', (0.06, 0.06, 0.065), metallic=0.1, roughness=0.20,
                        clearcoat=0.85, emission=(1.0, 0.56, 0.02), emission_strength=0.0)
    m_amber = make_pbr('AmberReflector5Pro', (0.94, 0.40, 0.02), metallic=0.15, roughness=0.22,
                       clearcoat=0.75, emission=(0.95, 0.35, 0.02), emission_strength=0.18)
    m_headlight = make_pbr('HeadlightLens', (0.95, 0.97, 1.0), metallic=0.0, roughness=0.12,
                           clearcoat=0.9, emission=(0.95, 0.97, 1.0), emission_strength=0.0)
    m_taillight = make_pbr('TaillightLens', (0.80, 0.03, 0.03), metallic=0.0, roughness=0.18,
                           clearcoat=0.8, emission=(1.0, 0.06, 0.04), emission_strength=0.20)
    m_screen = make_pbr('DashboardScreenMat', (0.015, 0.017, 0.020), metallic=0.0, roughness=0.10,
                        clearcoat=0.95, emission=(0.0, 0.0, 0.0), emission_strength=0.0)

    # Darken handlebar grips (Grey.001 -> authentic stealth black rubber)
    set_mat_color(bpy.data.materials.get('Grey.001'), (0.052, 0.054, 0.058), metallic=0.0, roughness=0.80)
    # Slightly enrich frame dark grey to match real matte obsidian 5 Pro carbon steel
    set_mat_color(bpy.data.materials.get('Dakgrey.001'), (0.046, 0.048, 0.053), metallic=0.32, roughness=0.40)

    # Recolor RED wheel rims & neck side badge -> stealth graphite,
    # keeping ONLY the actual red brake cable red!
    stealth_body_idx = ensure_mat_slot(body, m_stealth_dark)
    mat_body_red_idx = next((i for i, m in enumerate(body.data.materials) if m and m.name == 'material'), None)
    if mat_body_red_idx is not None:
        for p in body.data.polygons:
            if p.material_index == mat_body_red_idx:
                c = body.matrix_world @ p.center
                # Rear wheel rim rings (y > 0.25) and flat deck side sticker (abs(x) > 0.03) -> stealth dark
                if c.y > 0.25 or (c.y < -0.20 and abs(c.x) > 0.032):
                    p.material_index = stealth_body_idx

    stealth_steer_idx = ensure_mat_slot(steer_asm, m_stealth_dark)
    mat_steer_red_idx = next((i for i, m in enumerate(steer_asm.data.materials) if m and m.name == 'material'), None)
    if mat_steer_red_idx is not None:
        for p in steer_asm.data.polygons:
            if p.material_index == mat_steer_red_idx:
                c = steer_asm.matrix_world @ p.center
                # Front wheel rim ring (z < 0.34) -> stealth dark; keep ONLY the upper brake cable (z > 0.42) red!
                if c.z < 0.34:
                    p.material_index = stealth_steer_idx

    # Recolor SteeringAssembly 'Red_Light' (those are the bright red fork side strips on Xiaomi 4!) -> stealth black
    fork_red_idx = next((i for i, m in enumerate(steer_asm.data.materials) if m and m.name == 'Red_Light'), None)
    if fork_red_idx is not None:
        for p in steer_asm.data.polygons:
            if p.material_index == fork_red_idx:
                p.material_index = stealth_steer_idx

    # ------------------------------------------------------------------
    # 2. Separate real TireFront / TireRear, HeadlightLens & TaillightLens
    # ------------------------------------------------------------------
    rear_wheel_pivot = make_empty('RearWheelPivot', loc=rear_axle, parent=body)
    tire_rear = separate_material_mesh(body, 'Black.001', 'TireRear', keep_in_parent=rear_wheel_pivot)
    taillight = separate_material_mesh(body, 'Red_Light', 'TaillightLens', keep_in_parent=body)
    if taillight:
        taillight.data.materials.clear()
        taillight.data.materials.append(m_taillight)

    front_wheel_pivot = make_empty('FrontWheelPivot', loc=front_axle, parent=steer_pivot)
    tire_front = separate_material_mesh(steer_asm, 'Black.001', 'TireFront', keep_in_parent=front_wheel_pivot)
    headlight = separate_material_mesh(steer_asm, 'Light_White', 'HeadlightLens', keep_in_parent=steer_asm)
    if headlight:
        headlight.data.materials.clear()
        headlight.data.materials.append(m_headlight)

    # ------------------------------------------------------------------
    # 3. Sleek brushed-silver forged rear swingarm covers (5 Pro hallmark!)
    #    with elongated orange horizontal side reflectors
    # ------------------------------------------------------------------
    arm_y = rear_axle.y - 0.042
    arm_z = rear_axle.z + 0.008
    for sx, side in [(1, 'L'), (-1, 'R')]:
        ax = sx * (max(abs(refl_lo.x), abs(refl_hi.x)) + 0.004)
        make_rounded_box(
            f'RearSwingArm5Pro_{side}', (0.015, 0.165, 0.046),
            (ax, arm_y, arm_z), m_silver_arm, bevel=0.008, segs=3,
            rot_euler=(0.10, 0, 0), parent=body
        )
        make_rounded_box(
            f'RearSwingReflector5Pro_{side}', (0.006, 0.088, 0.016),
            (ax + sx * 0.007, rear_axle.y - 0.022, rear_axle.z + 0.004), m_amber,
            bevel=0.003, segs=2, rot_euler=(0.10, 0, 0), parent=body
        )

    # ------------------------------------------------------------------
    # 4. Subtle telescopic front suspension struts (matching official 5 Pro!)
    #    Clean chrome stanchion pistons tucked seamlessly between the upper
    #    neck collar bridge and the sculpted original fork legs (ZERO clipping!)
    # ------------------------------------------------------------------
    fork_top_z = white_refl_lo.z - 0.014
    fork_mid_z = front_axle.z + 0.148
    # Compact stealth matte-black fork crown clamping the two stanchions cleanly to the neck
    make_rounded_box(
        'FrontForkCrown5Pro', (0.114, 0.038, 0.020),
        (0.0, front_axle.y + 0.044, fork_top_z - 0.002), m_stealth_dark,
        bevel=0.006, segs=3, rot_euler=(0.14, 0, 0), parent=steer_asm
    )
    for sx, side in [(1, 'L'), (-1, 'R')]:
        fx = sx * 0.044
        fy_top = front_axle.y + 0.044
        fy_bot = front_axle.y + 0.031
        # Exposed chrome telescopic stanchion piston connecting cleanly into crown & lower seal
        make_cylinder_between(
            f'FrontForkPiston_{side}',
            (fx, fy_bot, fork_mid_z - 0.004),
            (fx, fy_top, fork_top_z),
            0.0095, m_chrome_piston, verts=24, parent=steer_asm
        )
        # Matte-black dust seal collar seated flush on top of the original fork leg
        make_cylinder_between(
            f'FrontForkSeal_{side}',
            (fx, fy_bot - 0.002, fork_mid_z - 0.012),
            (fx, fy_bot + 0.001, fork_mid_z + 0.008),
            0.0135, m_stealth_dark, verts=24, parent=steer_asm
        )

    # ------------------------------------------------------------------
    # 5. Extend handlebar to official 58.6 cm width with stealth black
    #    grips matching exact original radius + smoked Winglight end-caps
    #    + matte-black turn signal switch pod (ZERO yellow/red buttons!)
    # ------------------------------------------------------------------
    cur_half_w = max(abs(grips_lo.x), abs(grips_hi.x))
    target_half_w = TARGET_WIDTH * 0.5
    grip_r = (grips_hi.z - grips_lo.z) * 0.41  # match original fluted grip outer radius seamlessly
    for sx, side, wl_mat, wl_name in [(1, 'L', m_wing_l, 'WinglightLeft'), (-1, 'R', m_wing_r, 'WinglightRight')]:
        x_start = sx * (cur_half_w - 0.008)
        x_end = sx * (target_half_w - 0.016)
        make_cylinder_between(
            f'GripExtension_{side}', (x_start, grip_y, grip_z), (x_end, grip_y, grip_z),
            grip_r, m_grip_black, verts=28, parent=steer_asm
        )
        # Flush smoked-black Winglight bar-end pod (same radius as grip!)
        make_cylinder_between(
            wl_name, (x_end, grip_y, grip_z), (sx * target_half_w, grip_y, grip_z),
            grip_r * 0.98, wl_mat, radius_end=grip_r * 0.88, verts=28, parent=steer_asm
        )

    # Compact matte-black turn signal button housing seated cleanly on handlebar tube (+X)
    make_rounded_box(
        'TurnSignalPod5Pro', (0.022, 0.028, 0.026),
        (0.112, grip_y + 0.004, grip_z - 0.002), m_stealth_dark, bevel=0.005, segs=2, parent=steer_asm
    )
    make_rounded_box(
        'TurnBtnL5Pro', (0.007, 0.005, 0.008),
        (0.117, grip_y + 0.018, grip_z - 0.002), m_grip_black, bevel=0.0015, segs=1, parent=steer_asm
    )
    make_rounded_box(
        'TurnBtnR5Pro', (0.007, 0.005, 0.008),
        (0.107, grip_y + 0.018, grip_z - 0.002), m_grip_black, bevel=0.0015, segs=1, parent=steer_asm
    )

    # ------------------------------------------------------------------
    # 6. Curved transparent vertical 'xiaomi' stem wordmark (proud of tube!)
    # ------------------------------------------------------------------
    decal_png = TEX_DIR / 'stem_xiaomi.png'
    build_xiaomi_decal_png(decal_png)
    m_decal = make_pbr('XiaomiStemDecal', (0.94, 0.95, 0.97), metallic=0.08, roughness=0.35,
                       albedo_path=decal_png, use_alpha=True)
    stem_pts = [p for p in mat_world_pts(steer_asm, 'Dakgrey.001') if 0.65 < p.z < 1.02 and abs(p.x) < 0.032]
    if stem_pts:
        z_lo, z_hi = 0.72, 1.00
        lo_band = [p for p in stem_pts if abs(p.z - z_lo) < 0.035]
        hi_band = [p for p in stem_pts if abs(p.z - z_hi) < 0.035]
        y_lo = min(p.y for p in lo_band) - 0.0038
        y_hi = min(p.y for p in hi_band) - 0.0038
        w_half = 0.016
        make_uv_plane(
            'StemXiaomiDecal',
            [(-w_half, y_lo, z_lo), (w_half, y_lo, z_lo),
             (w_half, y_hi, z_hi), (-w_half, y_hi, z_hi)],
            m_decal, parent=steer_asm
        )

    # ------------------------------------------------------------------
    # 7. Exact flush DashboardScreen UV quad matching Xiaomi.001 dalle!
    # ------------------------------------------------------------------
    # Compute exact top plane of the original Xiaomi.001 display face (excluding round button area)
    d_pts = mat_world_pts(steer_asm, 'Xiaomi.001')
    # Screen slopes gently toward rider (+Y). Fit top & bottom edge along Y!
    scr_y_front = disp_lo.y + 0.006   # near headlight (top of screen)
    scr_y_rear = disp_hi.y - 0.042    # above round power button (bottom of screen)
    front_pts = [p for p in d_pts if abs(p.y - scr_y_front) < 0.012]
    rear_pts = [p for p in d_pts if abs(p.y - scr_y_rear) < 0.015]
    z_front = max(p.z for p in front_pts) + 0.0012
    z_rear = max(p.z for p in rear_pts) + 0.0012
    hw = min(abs(disp_lo.x), abs(disp_hi.x)) * 0.96
    # UV mapping: rider stands at +Y looking toward -Y (+X = left, -X = right)
    # UV (0,0) = bottom-left (rider side, left), (1,0) = bottom-right, (1,1) = top-right (headlight side), (0,1) = top-left
    make_uv_plane(
        'DashboardScreen',
        [(hw, scr_y_rear, z_rear),
         (-hw, scr_y_rear, z_rear),
         (-hw, scr_y_front, z_front),
         (hw, scr_y_front, z_front)],
        m_screen, parent=steer_asm
    )

    # ------------------------------------------------------------------
    # 7b. Split upper folding stem + handlebar + cockpit cleanly into
    #     FoldingPivot at the exact physical hinge seam (z ≈ 0.524 m)!
    #     Keeps lower fork, front wheel, fender, white reflector & pistons
    #     stationary on SteeringPivot when folded.
    # ------------------------------------------------------------------
    # Compute exact world hinge point along the rear edge of the stem collar
    stem_base_pts = [p for p in mat_world_pts(steer_asm, 'Dakgrey.001') if 0.515 < p.z < 0.535]
    hinge_y = sum(p.y for p in stem_base_pts) / len(stem_base_pts) if stem_base_pts else -0.395
    hinge_pos = Vector((0.0, hinge_y, 0.524))
    folding_pivot = make_empty('FoldingPivot', loc=hinge_pos, rot_quat=Quaternion((1, 0, 0, 0)), parent=steer_pivot)

    # Separate upper polygons of SteeringAssembly into FoldingStemAssembly
    bpy.ops.object.select_all(action='DESELECT')
    steer_asm.select_set(True)
    bpy.context.view_layer.objects.active = steer_asm
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for poly in steer_asm.data.polygons:
        c = steer_asm.matrix_world @ poly.center
        if c.z >= 0.510 or (c.z >= 0.460 and c.y < -0.435):
            # Include the vertical folding lever & red safety tip cleanly on the stem
            if c.z >= 0.510 or steer_asm.data.materials[poly.material_index].name in ('material', 'Black_Shine'):
                poly.select = True
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.separate(type='SELECTED')
    bpy.ops.object.mode_set(mode='OBJECT')
    folding_stem = next(o for o in bpy.context.selected_objects if o != steer_asm)
    folding_stem.name = 'FoldingStemAssembly'

    # Parent all upper cockpit/handlebar/decal/winglight objects under FoldingPivot
    upper_names = {
        'FoldingStemAssembly', 'HeadlightLens', 'DashboardScreen', 'StemXiaomiDecal',
        'GripExtension_L', 'GripExtension_R', 'WinglightLeft', 'WinglightRight',
        'TurnSignalPod5Pro', 'TurnBtnL5Pro', 'TurnBtnR5Pro',
    }
    for name in upper_names:
        obj = bpy.data.objects.get(name)
        if obj:
            w = obj.matrix_world.copy()
            obj.parent = folding_pivot
            obj.matrix_world = w
    bpy.context.view_layer.update()

    # ------------------------------------------------------------------
    # 8. Export final GLB (preserving original SteeringPivot axis!)
    # ------------------------------------------------------------------
    bpy.context.view_layer.update()
    final_pts = []
    for o in bpy.data.objects:
        if o.type == 'MESH':
            final_pts.extend(world_pts(o))
    flo, fhi = bbox(final_pts)
    print(f'FINAL DIMS: {tuple(round(x, 4) for x in (fhi - flo))} m  lo={tuple(round(x, 4) for x in flo)} hi={tuple(round(x, 4) for x in fhi)}')

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_extras=True,
        export_apply=False,
    )
    print(f'EXPORTED: {OUT_GLB} ({OUT_GLB.stat().st_size / 1024:.1f} KiB)')

    # Render comparison inspection views
    if '--no-render' not in sys.argv:
        render_views(flo, fhi, folding_pivot)


def render_views(lo, hi, folding_pivot=None):
    RENDER_DIR.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (0.36, 0.38, 0.42, 1.0)
        bg.inputs['Strength'].default_value = 1.0
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900

    bpy.ops.mesh.primitive_plane_add(size=6.0, location=(0, 0, lo.z))
    floor = bpy.context.object
    floor.data.materials.append(make_pbr('Floor', (0.32, 0.33, 0.36), roughness=0.85))

    mid = (lo + hi) * 0.5
    for loc, energy, size in [
        ((2.2, -2.4, 2.4), 260, 2.5),
        ((-2.4, -0.6, 1.8), 140, 2.2),
        ((0.4, 2.6, 2.0), 180, 2.5),
    ]:
        bpy.ops.object.light_add(type='AREA', location=loc)
        l = bpy.context.object
        l.data.energy = energy
        l.data.size = size
        l.rotation_euler = (mid - l.location).to_track_quat('-Z', 'Y').to_euler()

    bpy.ops.object.camera_add()
    cam = bpy.context.object
    scene.camera = cam

    def shoot(name, loc, target, lens=44):
        cam.location = Vector(loc)
        cam.data.lens = lens
        cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(RENDER_DIR / name)
        bpy.ops.render.render(write_still=True)

    shoot('01_three_quarter.png', (1.75, -1.65, 1.15), (0.0, 0.0, 0.58), 44)
    shoot('02_side.png', (2.35, 0.0, 0.62), (0.0, 0.0, 0.58), 46)
    shoot('03_front.png', (0.0, -2.15, 0.72), (0.0, -0.15, 0.58), 46)
    shoot('04_rear.png', (-1.15, 1.85, 0.85), (0.0, 0.15, 0.45), 46)
    shoot('05_cockpit.png', (0.16, 0.14, 1.56), (0.0, -0.26, 1.24), 44)
    shoot('06_front_susp.png', (0.58, -0.82, 0.30), (0.0, -0.45, 0.22), 48)
    if folding_pivot is not None:
        rest = folding_pivot.rotation_quaternion.copy()
        folding_pivot.rotation_quaternion = rest @ Quaternion((1, 0, 0), math.radians(-92))
        bpy.context.view_layer.update()
        shoot('07_folded.png', (2.25, 0.0, 0.48), (0.0, 0.0, 0.30), 46)
        folding_pivot.rotation_quaternion = rest


if __name__ == '__main__':
    build()
