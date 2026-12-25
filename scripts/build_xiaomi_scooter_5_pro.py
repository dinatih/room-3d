"""Build the Xiaomi Electric Scooter 5 Pro GLB procedurally in Blender 5.3.

Usage:
  blender --background --python scripts/build_xiaomi_scooter_5_pro.py

Outputs:
  - public/items/xiaomi-scooter5-pro/xiaomi-scooter5-pro.glb
  - Render previews in --render-dir <dir> (default: /tmp/scooter5pro-renders)
"""

import bpy
import bmesh
import json
import math
import os
import struct
import sys
from pathlib import Path
from mathutils import Vector, Matrix, Quaternion, Euler

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / 'public' / 'items' / 'xiaomi-scooter5-pro'
OUT_GLB = OUT_DIR / 'xiaomi-scooter5-pro.glb'
TEX_DIR = Path('/tmp/scooter5pro-tex')
RENDER_DIR = Path('/tmp/scooter5pro-renders')

if '--render-dir' in sys.argv:
    idx = sys.argv.index('--render-dir')
    if idx + 1 < len(sys.argv):
        RENDER_DIR = Path(sys.argv[idx + 1])

# Official Xiaomi Electric Scooter 5 Pro dimensions (meters in Blender, exported to glTF).
# Blender axes: X = left (+X) / right (-X), Y = rear (+Y) / front (-Y), Z = up (+Z).
# Under glTF Y-up export: (x, y, z) -> (x, z, -y), so front = +Z, left = +X, up = +Y.
TOTAL_LENGTH = 1.192
TOTAL_HEIGHT = 1.271
HANDLEBAR_WIDTH = 0.586

TIRE_RADIUS = 0.127           # 10 inch outer diameter (254 mm)
TIRE_WIDTH = 0.060            # 60 mm wide tubeless tire
RIM_RADIUS = 0.082            # ~6.5 inch rim inside 10" tire

FRONT_AXLE_Y = -0.462         # 134 mm from front edge (-0.596)
REAR_AXLE_Y = 0.461           # 1057 mm from front edge (-0.596)
WHEEL_Z = TIRE_RADIUS         # axle center height so tire touches Z = 0

DECK_BOTTOM_Z = 0.117
DECK_TOP_Z = 0.203
DECK_WIDTH = 0.178
DECK_FRONT_Y = -0.255
DECK_REAR_Y = 0.345

# Steering column rake measured from official Xiaomi dimension sheet (~14.0 deg)
STEM_SLOPE = 0.250            # dy/dz
STEM_ANGLE = math.atan(STEM_SLOPE)  # radians tilted backward (+Y) as Z increases
STEM_AXIS = Vector((0.0, math.sin(STEM_ANGLE), math.cos(STEM_ANGLE))).normalized()

# Steering axis line passes through front axle? Slightly behind (trail) for real geometry
# Official diagram: z=0.636 -> y = -0.596 + 0.270 = -0.326
STEM_REF = Vector((0.0, -0.326, 0.636))

def stem_point(z: float) -> Vector:
    t = (z - STEM_REF.z) / STEM_AXIS.z
    return STEM_REF + STEM_AXIS * t

# Exact hinge & cockpit heights along stem axis
NECK_COLLAR_Z = 0.335
FOLD_HINGE_Z = 0.378
STEM_TOP_Z = 1.222
HANDLEBAR_Z = 1.218
HANDLEBAR_Y = stem_point(STEM_TOP_Z).y


# ---------------------------------------------------------------------------
# Procedural Texture Generation (numpy + Blender image API, zero external deps)
# ---------------------------------------------------------------------------
def generate_textures():
    """Generate clean PNG textures via Blender's native Image API + numpy."""
    import numpy as np
    TEX_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Deck rubber grip mat (albedo + bump)
    w, h = 512, 1024
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / (w - 1)
    v = yy / (h - 1)
    border = (u < 0.055) | (u > 0.945) | (v < 0.03) | (v > 0.97)
    # Fine diamond/ribbed Xiaomi anti-slip pattern
    rib_y = np.sin(v * 2.0 * math.pi * 68.0)
    rib_x = np.cos(u * 2.0 * math.pi * 16.0)
    dots = np.clip((rib_y * 0.65 + 0.35) * (0.75 + 0.25 * rib_x), 0.0, 1.0)
    # Subtle outer frame groove
    groove = ((u > 0.055) & (u < 0.072)) | ((u > 0.928) & (u < 0.945)) | ((v > 0.03) & (v < 0.042)) | ((v > 0.958) & (v < 0.97))
    bump = np.where(border, 0.25, np.where(groove, 0.05, 0.30 + 0.65 * dots))
    # Subtle dark charcoal rubber base with slight contrast on raised ribs
    # Center stripe Xiaomi-style micro accent (very dark grey)
    center_stripe = (np.abs(u - 0.5) < 0.08) & (v > 0.12) & (v < 0.88)
    lum = np.where(border, 0.09, np.where(groove, 0.04, 0.08 + 0.045 * dots))
    lum = np.where(center_stripe, lum * 0.86, lum)

    # Subtle red chevron arrow near rear of deck (subtle signature accent)
    albedo_rgb = np.stack([lum, lum, lum * 1.02], axis=-1)
    # Slight red Xiaomi accent stripe near rear edge
    accent = (np.abs(u - 0.5) < 0.16) & (v > 0.895) & (v < 0.912)
    albedo_rgb[accent] = np.array([0.78, 0.09, 0.08], dtype=np.float32)

    mat_alb_path = TEX_DIR / 'deck_albedo.png'
    mat_bmp_path = TEX_DIR / 'deck_bump.png'
    save_rgba_png(mat_alb_path, albedo_rgb)
    save_gray_png(mat_bmp_path, bump)

    # 2. Tire directional tread bump
    tw, th = 256, 1024
    ty, tx = np.mgrid[0:th, 0:tw].astype(np.float32)
    tu = tx / (tw - 1)
    tv = ty / (th - 1)
    # Center channel + diagonal V grooves on shoulders
    dist_c = np.abs(tu - 0.5)
    chevron = np.sin((tv * 32.0 - dist_c * 3.2) * 2.0 * math.pi)
    groove_diag = (dist_c > 0.07) & (dist_c < 0.36) & (chevron > 0.58)
    groove_center = dist_c < 0.025
    groove_edge = (dist_c > 0.38) & (dist_c < 0.41) & (np.sin(tv * 64.0 * 2.0 * math.pi) > 0.25)
    t_bump = np.where(groove_diag | groove_center | groove_edge, 0.15, 0.92).astype(np.float32)
    tire_bmp_path = TEX_DIR / 'tire_bump.png'
    save_gray_png(tire_bmp_path, t_bump)

    # 3. Stem vertical "xiaomi" wordmark decal (rendered with PIL if available, fallback geometric)
    decal_path = TEX_DIR / 'stem_xiaomi.png'
    build_xiaomi_decal_png(decal_path)

    return mat_alb_path, mat_bmp_path, tire_bmp_path, decal_path


def save_rgba_png(path: Path, rgb):
    import numpy as np
    h, w, _ = rgb.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    img = bpy.data.images.new(path.stem, width=w, height=h, alpha=False)
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.filepath_raw = str(path)
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def save_gray_png(path: Path, gray):
    import numpy as np
    h, w = gray.shape
    g = np.clip(gray, 0.0, 1.0)
    rgba = np.stack([g, g, g, np.ones_like(g)], axis=-1).astype(np.float32)
    img = bpy.data.images.new(path.stem, width=w, height=h, alpha=False)
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.filepath_raw = str(path)
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def build_xiaomi_decal_png(path: Path):
    """Create crisp vertical 'xiaomi' lettering with transparent background."""
    import numpy as np
    w, h = 128, 768
    try:
        from PIL import Image, ImageDraw, ImageFont
        im = Image.new('RGBA', (h, w), (0, 0, 0, 0))
        draw = ImageDraw.Draw(im)
        font_candidates = [
            '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
            '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
            '/usr/share/fonts/liberation/LiberationSans-Bold.ttf',
        ]
        font = None
        for fp in font_candidates:
            if os.path.exists(fp):
                font = ImageFont.truetype(fp, 74)
                break
        if font is None:
            font = ImageFont.load_default()
        text = 'xiaomi'
        bbox = draw.textbbox((0, 0), text, font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        draw.text(((h - tw) // 2, (w - th) // 2 - bbox[1]), text, fill=(224, 226, 232, 255), font=font)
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


# ---------------------------------------------------------------------------
# Material Helpers
# ---------------------------------------------------------------------------
def make_pbr(name, color, metallic=0.0, roughness=0.45, clearcoat=0.0,
             emission=None, emission_strength=0.0, transmission=0.0,
             ior=1.45, alpha=1.0, albedo_path=None, bump_path=None, bump_strength=0.35):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if 'Coat Weight' in bsdf.inputs:
        bsdf.inputs['Coat Weight'].default_value = clearcoat
    if 'IOR' in bsdf.inputs:
        bsdf.inputs['IOR'].default_value = ior
    if 'Transmission Weight' in bsdf.inputs and transmission > 0:
        bsdf.inputs['Transmission Weight'].default_value = transmission
    if 'Alpha' in bsdf.inputs and alpha < 1.0:
        bsdf.inputs['Alpha'].default_value = alpha
    if emission is not None and 'Emission Color' in bsdf.inputs:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1.0)
        bsdf.inputs['Emission Strength'].default_value = emission_strength

    if albedo_path is not None:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(str(albedo_path))
        tex.image.pack()
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if alpha < 0:
            # Sentinel: bind image alpha directly (transparent decal)
            nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
            mat.blend_method = 'CLIP' if hasattr(mat, 'blend_method') else 'CLIP'

    if bump_path is not None:
        tex_b = nt.nodes.new('ShaderNodeTexImage')
        tex_b.image = bpy.data.images.load(str(bump_path))
        tex_b.image.colorspace_settings.name = 'Non-Color'
        tex_b.image.pack()
        bump = nt.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = bump_strength
        bump.inputs['Distance'].default_value = 0.004
        nt.links.new(tex_b.outputs['Color'], bump.inputs['Height'])
        nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

    return mat


# ---------------------------------------------------------------------------
# Geometry Primitives
# ---------------------------------------------------------------------------
def link_obj(obj, parent=None):
    if obj.name not in bpy.context.collection.objects:
        bpy.context.collection.objects.link(obj)
    if parent is not None:
        world = obj.matrix_world.copy()
        obj.parent = parent
        obj.matrix_world = world
    return obj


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
        world = emp.matrix_world.copy()
        emp.parent = parent
        emp.matrix_world = world
        bpy.context.view_layer.update()
    return emp


def set_smooth(obj):
    if obj.type != 'MESH':
        return
    mesh = obj.data
    mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    mesh.update()


def add_bevel_and_apply(obj, width=0.004, segments=2):
    mod = obj.modifiers.new('Bevel', 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = math.radians(28)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def new_mesh_obj(name, bm, mat, parent=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    if smooth:
        set_smooth(obj)
    if parent is not None:
        world = obj.matrix_world.copy()
        obj.parent = parent
        obj.matrix_world = world
    return obj


def make_rounded_box(name, size, center, mat, bevel=0.006, segs=3, rot_euler=(0, 0, 0), parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segs, affect='EDGES', clamp_overlap=True)
    obj = new_mesh_obj(name, bm, mat, parent=None, smooth=True)
    obj.location = Vector(center)
    obj.rotation_euler = Euler(rot_euler)
    bpy.context.view_layer.update()
    if parent is not None:
        world = obj.matrix_world.copy()
        obj.parent = parent
        obj.matrix_world = world
    return obj


def make_cylinder(name, radius, depth, center, mat, verts=32, rot_euler=(0, 0, 0), bevel=0.0, parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=verts,
        radius1=radius, radius2=radius, depth=depth
    )
    if bevel > 0:
        cap_edges = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4]
        bmesh.ops.bevel(bm, geom=cap_edges, offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)
    obj = new_mesh_obj(name, bm, mat, smooth=True)
    obj.location = Vector(center)
    obj.rotation_euler = Euler(rot_euler)
    bpy.context.view_layer.update()
    if parent is not None:
        world = obj.matrix_world.copy()
        obj.parent = parent
        obj.matrix_world = world
    return obj


def make_tube_between(name, p0, p1, radius, mat, radius_end=None, verts=24, parent=None):
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-6:
        raise ValueError(f'Zero-length tube {name}')
    r2 = radius if radius_end is None else radius_end
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=radius, radius2=r2, depth=length)
    obj = new_mesh_obj(name, bm, mat, smooth=True)
    obj.location = (v0 + v1) * 0.5
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    bpy.context.view_layer.update()
    if parent is not None:
        world = obj.matrix_world.copy()
        obj.parent = parent
        obj.matrix_world = world
    return obj


def make_helical_spring(name, p_bot, p_top, coil_radius, wire_radius, turns, mat, steps_per_turn=14, parent=None):
    """Build a crisp 3D helical coil spring between p_bot and p_top."""
    v0 = Vector(p_bot)
    v1 = Vector(p_top)
    axis = v1 - v0
    length = axis.length
    n_dir = axis.normalized()
    up_ref = Vector((1, 0, 0)) if abs(n_dir.x) < 0.8 else Vector((0, 1, 0))
    u = n_dir.cross(up_ref).normalized()
    v = n_dir.cross(u).normalized()

    total_steps = int(turns * steps_per_turn) + 1
    ring_segs = 10
    bm = bmesh.new()
    rings = []
    for i in range(total_steps):
        t = i / (total_steps - 1)
        theta = t * turns * 2.0 * math.pi
        center = v0 + axis * t + (u * math.cos(theta) + v * math.sin(theta)) * coil_radius
        tangent = (axis * (1.0 / (turns * 2.0 * math.pi)) + (-u * math.sin(theta) + v * math.cos(theta)) * coil_radius).normalized()
        normal = (u * math.cos(theta) + v * math.sin(theta)).normalized()
        binorm = tangent.cross(normal).normalized()
        ring = []
        for j in range(ring_segs):
            phi = j / ring_segs * 2.0 * math.pi
            pt = center + (normal * math.cos(phi) + binorm * math.sin(phi)) * wire_radius
            ring.append(bm.verts.new(pt))
        rings.append(ring)

    for i in range(total_steps - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(ring_segs):
            jn = (j + 1) % ring_segs
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    obj = new_mesh_obj(name, bm, mat, parent=parent, smooth=True)
    return obj


def make_fender_arc(name, center_yz, inner_r, thickness, width, angle_start, angle_end, mat, segs=28, parent=None):
    """Build a curved mudguard shell around the X axis."""
    cy, cz = center_yz
    hw = width * 0.5
    bm = bmesh.new()
    rings = []
    for i in range(segs + 1):
        t = i / segs
        ang = angle_start + (angle_end - angle_start) * t
        # Angle measured from +Z toward +Y (rear)
        sin_a = math.sin(ang)
        cos_a = math.cos(ang)
        # Slight side skirt wrap downward
        r_out = inner_r + thickness
        r_skirt = inner_r - 0.012
        # Cross section profile (left skirt, left top, center top, right top, right skirt, inner right, inner center, inner left)
        crown = 0.006
        pts = [
            (-hw, sin_a * r_skirt, cos_a * r_skirt),
            (-hw, sin_a * r_out, cos_a * r_out),
            (-hw * 0.45, sin_a * (r_out + crown), cos_a * (r_out + crown)),
            (hw * 0.45, sin_a * (r_out + crown), cos_a * (r_out + crown)),
            (hw, sin_a * r_out, cos_a * r_out),
            (hw, sin_a * r_skirt, cos_a * r_skirt),
            (hw - thickness, sin_a * (r_skirt + 0.002), cos_a * (r_skirt + 0.002)),
            (hw - thickness, sin_a * inner_r, cos_a * inner_r),
            (-(hw - thickness), sin_a * inner_r, cos_a * inner_r),
            (-(hw - thickness), sin_a * (r_skirt + 0.002), cos_a * (r_skirt + 0.002)),
        ]
        rings.append([bm.verts.new((px, cy + py, cz + pz)) for px, py, pz in pts])

    m = len(rings[0])
    for i in range(segs):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(m):
            jn = (j + 1) % m
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_mesh_obj(name, bm, mat, parent=parent, smooth=True)


def make_tire(name, center_yz, outer_r, inner_r, width, mat, u_segs=56, v_segs=20, parent=None):
    """Build a realistic wide 10\" tubeless pneumatic tire with clean UV mapping."""
    cy, cz = center_yz
    hw = width * 0.5
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')

    # Cross-section profile in (x, r) for tire (flat-ish crown, rounded shoulders, bead)
    profile = []
    for j in range(v_segs):
        phi = (j / v_segs) * 2.0 * math.pi
        # Superellipse-like profile for authentic wide tubeless scooter tire
        cx = math.cos(phi)
        cr = math.sin(phi)
        sx = math.copysign(abs(cx) ** 0.72, cx) * hw
        # Flat crown near top (cr > 0), tighter bead inside
        sr_mid = (outer_r + inner_r) * 0.5
        sr_amp = (outer_r - inner_r) * 0.5
        sr = sr_mid + math.copysign(abs(cr) ** 0.85, cr) * sr_amp
        profile.append((sx, sr))

    rings = []
    for i in range(u_segs):
        theta = (i / u_segs) * 2.0 * math.pi
        sin_t = math.sin(theta)
        cos_t = math.cos(theta)
        ring = []
        for sx, sr in profile:
            ring.append(bm.verts.new((sx, cy + sin_t * sr, cz + cos_t * sr)))
        rings.append(ring)

    for i in range(u_segs):
        inext = (i + 1) % u_segs
        u0 = i / u_segs
        u1 = (i + 1) / u_segs
        for j in range(v_segs):
            jnext = (j + 1) % v_segs
            v0 = j / v_segs
            v1 = (j + 1) / v_segs
            f = bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jnext], rings[i][jnext]))
            for loop, uv in zip(f.loops, [(v0, u0), (v0, u1), (v1, u1), (v1, u0)]):
                loop[uv_layer].uv = uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_mesh_obj(name, bm, mat, parent=parent, smooth=True)


def make_cable_curve(name, points, radius, mat, parent=None, bevel_res=5):
    curve_data = bpy.data.curves.new(name + '_Curve', type='CURVE')
    curve_data.dimensions = '3D'
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = bevel_res
    spline = curve_data.splines.new('NURBS')
    spline.points.add(len(points) - 1)
    for idx, p in enumerate(points):
        spline.points[idx].co = (p[0], p[1], p[2], 1.0)
    spline.use_endpoint_u = True
    spline.resolution_u = 16
    obj = bpy.data.objects.new(name, curve_data)
    bpy.context.collection.objects.link(obj)
    # Convert to mesh for clean glTF export
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target='MESH')
    mesh_obj = bpy.context.object
    mesh_obj.name = name
    mesh_obj.data.materials.append(mat)
    set_smooth(mesh_obj)
    if parent is not None:
        world = mesh_obj.matrix_world.copy()
        mesh_obj.parent = parent
        mesh_obj.matrix_world = world
    return mesh_obj


def make_rim_ring(name, center_yz, outer_r, inner_r, width, mat, segs=48, parent=None):
    """Build a thin hollow circular rim lip ring around the X axis (authentic alloy wheel accent)."""
    cy, cz = center_yz
    hw = width * 0.5
    bm = bmesh.new()
    rings = []
    for i in range(segs):
        theta = (i / segs) * 2.0 * math.pi
        st, ct = math.sin(theta), math.cos(theta)
        pts = [
            (-hw, cy + st * inner_r, cz + ct * inner_r),
            (-hw, cy + st * outer_r, cz + ct * outer_r),
            (hw, cy + st * outer_r, cz + ct * outer_r),
            (hw, cy + st * inner_r, cz + ct * inner_r),
        ]
        rings.append([bm.verts.new(p) for p in pts])
    for i in range(segs):
        r0, r1 = rings[i], rings[(i + 1) % segs]
        for j in range(4):
            jn = (j + 1) % 4
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_mesh_obj(name, bm, mat, parent=parent, smooth=True)


def make_curved_decal(name, z_lo, z_hi, radius, arc_half_rad, mat, segs=12, parent=None):
    """Wrap a transparent UV decal tightly along the front (-Y) face of the inclined stem tube."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    p_bot = stem_point(z_lo)
    p_top = stem_point(z_hi)
    n_front = Vector((0.0, -math.cos(STEM_ANGLE), math.sin(STEM_ANGLE)))
    x_dir = Vector((1.0, 0.0, 0.0))
    row_b, row_t = [], []
    for i in range(segs + 1):
        u = i / segs
        ang = -arc_half_rad + 2.0 * arc_half_rad * u
        offset = (x_dir * math.sin(ang) + n_front * math.cos(ang)) * radius
        row_b.append(bm.verts.new(p_bot + offset))
        row_t.append(bm.verts.new(p_top + offset))
    for i in range(segs):
        u0, u1 = i / segs, (i + 1) / segs
        f = bm.faces.new((row_b[i], row_b[i + 1], row_t[i + 1], row_t[i]))
        for loop, uv in zip(f.loops, [(u0, 0.0), (u1, 0.0), (u1, 1.0), (u0, 1.0)]):
            loop[uv_layer].uv = uv
    bm.normal_update()
    return new_mesh_obj(name, bm, mat, parent=parent, smooth=True)


def make_uv_plane(name, corners, mat, parent=None):
    """Create a quad mesh with explicit 0..1 UVs from 4 ordered corners [BL, BR, TR, TL]."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    verts = [bm.verts.new(Vector(c)) for c in corners]
    f = bm.faces.new(verts)
    for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_layer].uv = uv
    bm.normal_update()
    return new_mesh_obj(name, bm, mat, parent=parent, smooth=False)


# ---------------------------------------------------------------------------
# Main Build
# ---------------------------------------------------------------------------
def build():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)

    deck_alb, deck_bmp, tire_bmp, decal_png = generate_textures()

    # Materials (rich dark graphite-obsidian anodized finish matching real Xiaomi 5 Pro)
    m_frame = make_pbr('CarbonSteelMatte', (0.032, 0.034, 0.038), metallic=0.42, roughness=0.38)
    m_frame_dark = make_pbr('FrameDarkTrim', (0.018, 0.020, 0.023), metallic=0.22, roughness=0.48)
    m_swingarm = make_pbr('SilverSwingarm', (0.60, 0.62, 0.65), metallic=0.76, roughness=0.28)
    m_chrome = make_pbr('ChromeHardware', (0.84, 0.86, 0.89), metallic=0.95, roughness=0.16)
    m_red_accent = make_pbr('XiaomiRed', (0.82, 0.06, 0.05), metallic=0.25, roughness=0.30, clearcoat=0.40)
    m_red_cable = make_pbr('RedBrakeCable', (0.86, 0.07, 0.05), metallic=0.05, roughness=0.36)
    m_rubber_tire = make_pbr('TireRubber', (0.034, 0.035, 0.038), metallic=0.0, roughness=0.78,
                             bump_path=tire_bmp, bump_strength=0.48)
    m_rubber_grip = make_pbr('GripRubber', (0.048, 0.050, 0.054), metallic=0.0, roughness=0.82)
    m_deck_mat = make_pbr('DeckGripMat', (0.055, 0.055, 0.060), metallic=0.0, roughness=0.84,
                          albedo_path=deck_alb, bump_path=deck_bmp, bump_strength=0.58)
    m_amber_refl = make_pbr('AmberReflector', (0.96, 0.42, 0.02), metallic=0.2, roughness=0.18,
                            clearcoat=0.8, emission=(0.95, 0.35, 0.02), emission_strength=0.25)
    m_headlight = make_pbr('HeadlightLens', (0.96, 0.98, 1.0), metallic=0.0, roughness=0.10,
                           clearcoat=0.9, emission=(0.95, 0.97, 1.0), emission_strength=0.0)
    m_taillight = make_pbr('TaillightLens', (0.85, 0.03, 0.03), metallic=0.0, roughness=0.15,
                           clearcoat=0.8, emission=(1.0, 0.06, 0.04), emission_strength=0.25)
    m_wing_left = make_pbr('WinglightLeftMat', (0.76, 0.42, 0.05), metallic=0.0, roughness=0.18,
                           clearcoat=0.7, emission=(1.0, 0.56, 0.02), emission_strength=0.0)
    m_wing_right = make_pbr('WinglightRightMat', (0.76, 0.42, 0.05), metallic=0.0, roughness=0.18,
                            clearcoat=0.7, emission=(1.0, 0.56, 0.02), emission_strength=0.0)
    m_screen = make_pbr('DashboardScreenMat', (0.012, 0.014, 0.018), metallic=0.0, roughness=0.10,
                        clearcoat=0.95, emission=(0.0, 0.0, 0.0), emission_strength=0.0)
    m_decal = make_pbr('XiaomiStemDecal', (0.95, 0.95, 0.97), metallic=0.12, roughness=0.35,
                       alpha=-1.0, albedo_path=decal_png)
    m_rim = make_pbr('WheelRimBlack', (0.042, 0.045, 0.050), metallic=0.58, roughness=0.32)
    m_drum = make_pbr('FrontDrumBrake', (0.10, 0.105, 0.115), metallic=0.72, roughness=0.34)

    # Root Hierarchy
    root = make_empty('Scooter')
    body_grp = make_empty('ScooterBody', parent=root)

    # ------------------------------------------------------------------
    # 1. DECK & CHASSIS (carbon steel battery enclosure + rubber mat)
    # ------------------------------------------------------------------
    deck_len = DECK_REAR_Y - DECK_FRONT_Y  # 0.600 m
    deck_mid_y = (DECK_FRONT_Y + DECK_REAR_Y) * 0.5
    deck_h = DECK_TOP_Z - DECK_BOTTOM_Z    # 0.086 m
    deck_mid_z = (DECK_BOTTOM_Z + DECK_TOP_Z) * 0.5

    # Main battery box / lower deck
    make_rounded_box(
        'DeckBody', (DECK_WIDTH, deck_len, deck_h),
        (0.0, deck_mid_y, deck_mid_z), m_frame, bevel=0.016, segs=4, parent=body_grp
    )
    # Top beveled rim deck cap
    make_rounded_box(
        'DeckTopPlate', (DECK_WIDTH + 0.008, deck_len + 0.016, 0.016),
        (0.0, deck_mid_y + 0.002, DECK_TOP_Z - 0.004), m_frame_dark, bevel=0.005, segs=3, parent=body_grp
    )
    # Bottom reinforced skid plate
    make_rounded_box(
        'DeckBottomPlate', (DECK_WIDTH - 0.022, deck_len - 0.030, 0.010),
        (0.0, deck_mid_y, DECK_BOTTOM_Z + 0.002), m_frame_dark, bevel=0.003, segs=2, parent=body_grp
    )
    # Charging port bezel & weather flap on left-front deck side (+X)
    make_rounded_box(
        'ChargingPortBezel', (0.014, 0.034, 0.026),
        (DECK_WIDTH * 0.5 - 0.002, -0.175, DECK_BOTTOM_Z + 0.044), m_frame_dark, bevel=0.003, segs=2, parent=body_grp
    )
    flap_pivot = make_empty('ChargingFlapPivot', loc=(DECK_WIDTH * 0.5 + 0.004, -0.175, DECK_BOTTOM_Z + 0.056), parent=body_grp)
    make_rounded_box(
        'ChargingPortFlap', (0.006, 0.026, 0.020),
        (DECK_WIDTH * 0.5 + 0.005, -0.175, DECK_BOTTOM_Z + 0.044), m_rubber_grip, bevel=0.002, segs=2, parent=flap_pivot
    )

    # Anti-slip rubber mat on top of deck with UV map
    mat_z = DECK_TOP_Z + 0.005
    mw = DECK_WIDTH * 0.455
    make_uv_plane(
        'DeckGripMatMesh',
        [(-mw, DECK_FRONT_Y + 0.022, mat_z),
         (mw, DECK_FRONT_Y + 0.022, mat_z),
         (mw, DECK_REAR_Y - 0.018, mat_z),
         (-mw, DECK_REAR_Y - 0.018, mat_z)],
        m_deck_mat, parent=body_grp
    )

    # Angled swan-neck connecting deck front to steering head tube
    neck_top = stem_point(NECK_COLLAR_Z)
    neck_bot = Vector((0.0, DECK_FRONT_Y + 0.045, DECK_TOP_Z - 0.038))
    # Dual side gusset frame plates
    for sx in (-1, 1):
        make_tube_between(
            f'NeckStrut_{"L" if sx > 0 else "R"}',
            (sx * 0.028, neck_bot.y, neck_bot.z),
            (sx * 0.018, neck_top.y, neck_top.z - 0.025),
            0.030, m_frame, radius_end=0.026, verts=20, parent=body_grp
        )
    # Center reinforced neck weldment
    make_tube_between(
        'NeckCore',
        (0.0, neck_bot.y - 0.01, neck_bot.z - 0.008),
        (0.0, neck_top.y, neck_top.z - 0.005),
        0.036, m_frame, radius_end=0.032, verts=24, parent=body_grp
    )
    # Steering head collar cylinder (aligned with STEM_AXIS)
    p_col_bot = stem_point(NECK_COLLAR_Z - 0.075)
    p_col_top = stem_point(NECK_COLLAR_Z + 0.028)
    make_tube_between('HeadTubeCollar', p_col_bot, p_col_top, 0.032, m_frame_dark, verts=28, parent=body_grp)
    # Red anodized bearing ring accent at neck top
    make_tube_between(
        'HeadTubeRedRing',
        stem_point(NECK_COLLAR_Z + 0.022),
        stem_point(NECK_COLLAR_Z + 0.030),
        0.030, m_red_accent, verts=28, parent=body_grp
    )

    # ------------------------------------------------------------------
    # 2. REAR FENDER, TAILLIGHT & FOLDING BUCKLE (rigid with ScooterBody)
    # ------------------------------------------------------------------
    make_fender_arc(
        'RearFender', (REAR_AXLE_Y, WHEEL_Z),
        inner_r=TIRE_RADIUS + 0.015, thickness=0.009, width=0.088,
        angle_start=math.radians(-68), angle_end=math.radians(68),
        mat=m_frame, segs=32, parent=body_grp
    )
    # Fender rear mounting bridge connecting to deck rear
    make_rounded_box(
        'RearFenderMount', (0.096, 0.085, 0.048),
        (0.0, DECK_REAR_Y + 0.012, DECK_BOTTOM_Z + 0.056), m_frame, bevel=0.010, segs=3, parent=body_grp
    )
    # Rear brake / tail light housing & emissive red lens
    tl_ang = math.radians(62)
    tl_r = TIRE_RADIUS + 0.031
    tl_y = REAR_AXLE_Y + math.sin(tl_ang) * tl_r
    tl_z = WHEEL_Z + math.cos(tl_ang) * tl_r
    make_rounded_box(
        'RearTaillightHousing', (0.058, 0.020, 0.024),
        (0.0, tl_y, tl_z), m_frame_dark, bevel=0.004, segs=2,
        rot_euler=(-tl_ang + math.pi * 0.5, 0, 0), parent=body_grp
    )
    make_rounded_box(
        'RearTaillightLens', (0.046, 0.010, 0.014),
        (0.0, tl_y + math.sin(tl_ang) * 0.008, tl_z + math.cos(tl_ang) * 0.008), m_taillight,
        bevel=0.002, segs=2, rot_euler=(-tl_ang + math.pi * 0.5, 0, 0), parent=body_grp
    )
    # Rear folding hook buckle (top of rear fender)
    buckle_y = REAR_AXLE_Y - 0.036
    buckle_z = WHEEL_Z + TIRE_RADIUS + 0.034
    make_rounded_box(
        'RearFoldingBuckle', (0.038, 0.034, 0.022),
        (0.0, buckle_y, buckle_z), m_frame_dark, bevel=0.004, segs=2, parent=body_grp
    )
    make_rounded_box(
        'RearFoldingBuckleTab', (0.022, 0.014, 0.028),
        (0.0, buckle_y - 0.008, buckle_z + 0.016), m_red_accent, bevel=0.003, segs=2, parent=body_grp
    )

    # Rear suspension upper mounting bracket (attaches to deck underside rear)
    make_rounded_box(
        'RearShockUpperBracket', (0.058, 0.068, 0.040),
        (0.0, DECK_REAR_Y - 0.042, DECK_BOTTOM_Z + 0.018), m_frame_dark, bevel=0.006, segs=2, parent=body_grp
    )

    # ------------------------------------------------------------------
    # 3. REAR SWINGARM, SINGLE-SPRING SHOCK ABSORBER & HUB MOTOR WHEEL
    # ------------------------------------------------------------------
    swing_pivot_pos = Vector((0.0, DECK_REAR_Y - 0.012, DECK_BOTTOM_Z + 0.038))
    rear_swing_pivot = make_empty('RearSwingPivot', loc=swing_pivot_pos, parent=body_grp)

    # Silver forged aluminum swingarm side plates (iconic Xiaomi 5 Pro visual!)
    for sx in (-1, 1):
        px = sx * 0.064
        make_rounded_box(
            f'RearSwingArm_{"L" if sx > 0 else "R"}', (0.016, 0.168, 0.042),
            (px, (swing_pivot_pos.y + REAR_AXLE_Y) * 0.5 + 0.015, (swing_pivot_pos.z + WHEEL_Z) * 0.5 - 0.008),
            m_swingarm, bevel=0.006, segs=3, rot_euler=(0.14, 0, 0), parent=rear_swing_pivot
        )
        # Elongated amber/orange safety side reflectors (cleanly ahead of axle nut!)
        make_rounded_box(
            f'RearReflector_{"L" if sx > 0 else "R"}', (0.006, 0.076, 0.016),
            (px + sx * 0.009, REAR_AXLE_Y - 0.050, WHEEL_Z - 0.002),
            m_amber_refl, bevel=0.003, segs=2, rot_euler=(0.12, 0, 0), parent=rear_swing_pivot
        )
        # Rear axle chrome hex nut cap
        make_cylinder(
            f'RearAxleNut_{"L" if sx > 0 else "R"}', 0.014, 0.016,
            (sx * 0.074, REAR_AXLE_Y, WHEEL_Z), m_chrome, verts=6, rot_euler=(0, math.pi * 0.5, 0),
            parent=rear_swing_pivot
        )
    # Cross bridge connecting rear swingarm arms
    make_rounded_box(
        'RearSwingBridge', (0.128, 0.036, 0.028),
        (0.0, DECK_REAR_Y + 0.018, DECK_BOTTOM_Z + 0.008), m_swingarm, bevel=0.005, segs=2, parent=rear_swing_pivot
    )

    # Single-spring rear shock absorber (visible between deck underside and swingarm!)
    shock_top = Vector((0.0, DECK_REAR_Y - 0.055, DECK_BOTTOM_Z + 0.010))
    shock_bot = Vector((0.0, DECK_REAR_Y + 0.028, WHEEL_Z - 0.012))
    make_tube_between('RearShockDamperRod', shock_bot, shock_top, 0.010, m_chrome, verts=20, parent=rear_swing_pivot)
    make_tube_between('RearShockBody', shock_top, shock_top.lerp(shock_bot, 0.45), 0.016, m_frame_dark, verts=20, parent=rear_swing_pivot)
    make_helical_spring(
        'RearShockSpring',
        shock_bot.lerp(shock_top, 0.14), shock_top.lerp(shock_bot, 0.14),
        coil_radius=0.021, wire_radius=0.0046, turns=5.5, mat=m_red_accent, parent=rear_swing_pivot
    )

    # Rear Wheel Pivot (rotates around X axis when riding)
    rear_wheel_pivot = make_empty('RearWheelPivot', loc=(0.0, REAR_AXLE_Y, WHEEL_Z), parent=rear_swing_pivot)
    make_tire('TireRear', (REAR_AXLE_Y, WHEEL_Z), TIRE_RADIUS, RIM_RADIUS - 0.003, TIRE_WIDTH, m_rubber_tire, parent=rear_wheel_pivot)
    # Matte black alloy wheel + thin concentric silver rim lip ring
    make_cylinder('RearWheelRim', RIM_RADIUS, 0.052, (0.0, REAR_AXLE_Y, WHEEL_Z), m_rim, verts=48, rot_euler=(0, math.pi * 0.5, 0), bevel=0.004, parent=rear_wheel_pivot)
    make_rim_ring('RearRimAccent', (REAR_AXLE_Y, WHEEL_Z), RIM_RADIUS - 0.001, RIM_RADIUS - 0.008, 0.054, m_swingarm, parent=rear_wheel_pivot)
    # 400W / 1000W brushless rear hub motor housing
    make_cylinder('RearHubMotor', RIM_RADIUS - 0.012, 0.062, (0.0, REAR_AXLE_Y, WHEEL_Z), m_frame_dark, verts=40, rot_euler=(0, math.pi * 0.5, 0), bevel=0.005, parent=rear_wheel_pivot)
    # Subtle red ring around hub center cap
    make_cylinder('RearHubRedRing', 0.036, 0.065, (0.0, REAR_AXLE_Y, WHEEL_Z), m_red_accent, verts=32, rot_euler=(0, math.pi * 0.5, 0), parent=rear_wheel_pivot)
    make_cylinder('RearHubCap', 0.028, 0.068, (0.0, REAR_AXLE_Y, WHEEL_Z), m_frame_dark, verts=28, rot_euler=(0, math.pi * 0.5, 0), parent=rear_wheel_pivot)

    # ------------------------------------------------------------------
    # 4. KICKSTAND (left side +X, rests flush at Z=0 when deployed)
    # ------------------------------------------------------------------
    ks_hinge = Vector((DECK_WIDTH * 0.5 - 0.010, DECK_REAR_Y - 0.145, DECK_BOTTOM_Z + 0.006))
    ks_pivot = make_empty('KickstandPivot', loc=ks_hinge, parent=body_grp)
    # Deployed angle: drops outward slightly (+X), backward (+Y), down to Z = 0.008 (foot bottom at Z=0)
    ks_foot = Vector((DECK_WIDTH * 0.5 + 0.036, DECK_REAR_Y - 0.095, 0.008))
    make_rounded_box('KickstandMount', (0.024, 0.032, 0.022), ks_hinge + Vector((0.0, 0.0, 0.004)), m_frame_dark, bevel=0.003, segs=2, parent=ks_pivot)
    make_tube_between('KickstandLeg', ks_hinge, ks_foot, 0.0075, m_frame_dark, radius_end=0.0065, verts=16, parent=ks_pivot)
    make_rounded_box('KickstandFoot', (0.022, 0.030, 0.016), (ks_foot.x, ks_foot.y, 0.008), m_rubber_grip, bevel=0.004, segs=2, parent=ks_pivot)

    # ------------------------------------------------------------------
    # 5. STEERING PIVOT (aligned with exact 14° inclined steering column)
    # ------------------------------------------------------------------
    steer_q = Vector((0, 0, 1)).rotation_difference(STEM_AXIS)
    steer_origin = stem_point(NECK_COLLAR_Z)
    steering_pivot = make_empty('SteeringPivot', loc=steer_origin, rot_quat=steer_q, parent=root)

    # Upper fork crown below neck collar (tucked cleanly above dual fork springs)
    crown_pos = stem_point(NECK_COLLAR_Z - 0.072)
    make_rounded_box('FrontForkCrown', (0.132, 0.044, 0.024), crown_pos, m_frame_dark, bevel=0.007, segs=3, rot_euler=(STEM_ANGLE, 0, 0), parent=steering_pivot)

    # Front dual-spring telescopic fork suspension assembly
    front_susp_pivot = make_empty('FrontSuspPivot', loc=crown_pos, rot_quat=steer_q, parent=steering_pivot)

    for sx in (-1, 1):
        side = 'L' if sx > 0 else 'R'
        top_pt = Vector((sx * 0.054, crown_pos.y, crown_pos.z))
        # Lower axle leg tracks along vertical-ish fork straight to front axle
        bot_pt = Vector((sx * 0.054, FRONT_AXLE_Y, WHEEL_Z))
        mid_pt = top_pt.lerp(bot_pt, 0.56)
        # Upper stanchion tube (matte dark)
        make_tube_between(f'FrontForkUpper_{side}', top_pt, top_pt.lerp(bot_pt, 0.48), 0.016, m_frame, verts=22, parent=front_susp_pivot)
        # Red shock coil springs (visible around upper-mid fork!)
        make_helical_spring(
            f'FrontForkSpring_{side}',
            top_pt.lerp(bot_pt, 0.52), top_pt.lerp(bot_pt, 0.12),
            coil_radius=0.020, wire_radius=0.0040, turns=6.0, mat=m_red_accent, parent=front_susp_pivot
        )
        # Lower telescopic outer slider casing
        make_tube_between(f'FrontForkLower_{side}', mid_pt, bot_pt + Vector((0, 0, -0.012)), 0.021, m_frame_dark, radius_end=0.019, verts=24, parent=front_susp_pivot)
        # Fork red lower accent collar
        make_tube_between(
            f'FrontForkCollar_{side}',
            top_pt.lerp(bot_pt, 0.54), top_pt.lerp(bot_pt, 0.59),
            0.0225, m_red_accent, verts=24, parent=front_susp_pivot
        )
        # Axle nut
        make_cylinder(
            f'FrontAxleNut_{side}', 0.013, 0.016,
            (sx * 0.068, FRONT_AXLE_Y, WHEEL_Z), m_chrome, verts=6, rot_euler=(0, math.pi * 0.5, 0),
            parent=front_susp_pivot
        )

    # Front mudguard / fender
    make_fender_arc(
        'FrontFender', (FRONT_AXLE_Y, WHEEL_Z),
        inner_r=TIRE_RADIUS + 0.014, thickness=0.008, width=0.082,
        angle_start=math.radians(-42), angle_end=math.radians(74),
        mat=m_frame, segs=26, parent=front_susp_pivot
    )

    # Front Drum Brake housing (iconic on Xiaomi 5 Pro, right side -X!)
    make_cylinder(
        'FrontDrumBrakeBody', 0.056, 0.028,
        (-0.036, FRONT_AXLE_Y, WHEEL_Z), m_drum, verts=32, rot_euler=(0, math.pi * 0.5, 0),
        bevel=0.004, parent=front_susp_pivot
    )
    make_rounded_box(
        'FrontDrumBrakeArm', (0.010, 0.014, 0.052),
        (-0.046, FRONT_AXLE_Y + 0.028, WHEEL_Z + 0.028), m_chrome, bevel=0.002, segs=2,
        rot_euler=(-0.55, 0, 0), parent=front_susp_pivot
    )

    # Front Wheel Pivot (rotates around X axis)
    front_wheel_pivot = make_empty('FrontWheelPivot', loc=(0.0, FRONT_AXLE_Y, WHEEL_Z), parent=front_susp_pivot)
    make_tire('TireFront', (FRONT_AXLE_Y, WHEEL_Z), TIRE_RADIUS, RIM_RADIUS - 0.003, TIRE_WIDTH, m_rubber_tire, parent=front_wheel_pivot)
    make_cylinder('FrontWheelRim', RIM_RADIUS, 0.048, (0.0, FRONT_AXLE_Y, WHEEL_Z), m_rim, verts=48, rot_euler=(0, math.pi * 0.5, 0), bevel=0.004, parent=front_wheel_pivot)
    make_rim_ring('FrontRimAccent', (FRONT_AXLE_Y, WHEEL_Z), RIM_RADIUS - 0.001, RIM_RADIUS - 0.008, 0.050, m_swingarm, parent=front_wheel_pivot)
    make_cylinder('FrontWheelHub', 0.036, 0.056, (0.0, FRONT_AXLE_Y, WHEEL_Z), m_frame_dark, verts=32, rot_euler=(0, math.pi * 0.5, 0), bevel=0.004, parent=front_wheel_pivot)

    # ------------------------------------------------------------------
    # 6. FOLDING PIVOT, STEM, LOGO, HOOK & LEVER
    # ------------------------------------------------------------------
    fold_origin = stem_point(FOLD_HINGE_Z)
    folding_pivot = make_empty('FoldingPivot', loc=fold_origin, parent=steering_pivot)

    # Base folding hinge collar block
    make_rounded_box(
        'FoldingCollarBase', (0.054, 0.068, 0.062),
        fold_origin + Vector((0.0, 0.0, 0.012)), m_frame_dark, bevel=0.008, segs=3,
        rot_euler=(STEM_ANGLE, 0, 0), parent=steering_pivot
    )
    # Quick-release folding lever (flips forward when unlatched)
    fold_lever_pivot = make_empty('FoldingLeverPivot', loc=fold_origin + Vector((0.0, -0.028, 0.022)), parent=folding_pivot)
    make_rounded_box(
        'FoldingLever', (0.032, 0.022, 0.118),
        fold_origin + Vector((0.0, -0.024, 0.088)), m_frame_dark, bevel=0.005, segs=2,
        rot_euler=(STEM_ANGLE - 0.06, 0, 0), parent=fold_lever_pivot
    )
    # Red safety lock button ring near top of folding lever
    make_rounded_box(
        'FoldingSafetyLatch', (0.038, 0.026, 0.022),
        fold_origin + Vector((0.0, -0.018, 0.128)), m_red_accent, bevel=0.004, segs=2,
        rot_euler=(STEM_ANGLE, 0, 0), parent=fold_lever_pivot
    )

    # Main vertical oval carbon steel stem (from fold hinge to top cockpit neck)
    p_stem_bot = stem_point(FOLD_HINGE_Z + 0.015)
    p_stem_top = stem_point(STEM_TOP_Z - 0.010)
    make_tube_between('StemTube', p_stem_bot, p_stem_top, 0.0245, m_frame, radius_end=0.0235, verts=32, parent=folding_pivot)

    # Crisp curved transparent "xiaomi" wordmark decal wrapped onto the front (-Y) face of the stem
    make_curved_decal('StemXiaomiDecal', 0.62, 0.89, 0.0246, 0.68, m_decal, segs=12, parent=folding_pivot)

    # Mid-stem folding hook (rear side +Y) — positioned so it aligns directly with RearFoldingBuckle when folded!
    hook_p = stem_point(1.135)
    make_rounded_box(
        'StemFoldingHookBase', (0.026, 0.032, 0.034),
        hook_p + Vector((0.0, 0.026, 0.0)), m_frame_dark, bevel=0.004, segs=2,
        rot_euler=(STEM_ANGLE, 0, 0), parent=folding_pivot
    )
    make_rounded_box(
        'StemFoldingHookTip', (0.018, 0.022, 0.030),
        hook_p + Vector((0.0, 0.042, -0.014)), m_frame_dark, bevel=0.003, segs=2,
        rot_euler=(STEM_ANGLE + 0.55, 0, 0), parent=folding_pivot
    )

    # Red brake cable routed neatly from left brake lever housing down along stem front into head collar
    make_cable_curve(
        'RedBrakeCableStem',
        [
            (0.118, HANDLEBAR_Y - 0.010, HANDLEBAR_Z - 0.008),
            (0.068, HANDLEBAR_Y - 0.026, HANDLEBAR_Z - 0.040),
            (0.024, stem_point(1.06).y - 0.030, 1.06),
            (0.018, stem_point(0.72).y - 0.030, 0.72),
            (0.006, stem_point(0.39).y - 0.032, 0.39),
        ],
        0.0032, m_red_cable, parent=folding_pivot
    )
    # Lower fork brake cable segment routed from neck collar grommet straight into front drum brake lever arm
    make_cable_curve(
        'RedBrakeCableFork',
        [
            (-0.006, stem_point(0.34).y - 0.030, 0.34),
            (-0.032, stem_point(0.28).y - 0.032, 0.28),
            (-0.046, FRONT_AXLE_Y + 0.014, 0.215),
            (-0.046, FRONT_AXLE_Y + 0.036, WHEEL_Z + 0.048),
        ],
        0.0032, m_red_cable, parent=front_susp_pivot
    )

    # ------------------------------------------------------------------
    # 7. HANDLEBAR, COCKPIT DISPLAY, HEADLIGHT, WINGLIGHTS & CONTROLS
    # ------------------------------------------------------------------
    # Upper T-stem gooseneck block housing dashboard & headlight (flush cohesive angle toward rider)
    top_p = stem_point(STEM_TOP_Z)
    disp_tilt = -0.32  # negative X rot tilts top surface (+Z) toward rider (+Y)
    make_rounded_box(
        'CockpitStemBlock', (0.064, 0.122, 0.052),
        (0.0, top_p.y + 0.012, top_p.z + 0.002), m_frame, bevel=0.012, segs=3,
        rot_euler=(disp_tilt, 0, 0), parent=folding_pivot
    )
    # Flush glossy display bezel seated cleanly atop the sloped cockpit block
    rot_m = Euler((disp_tilt, 0, 0)).to_matrix()
    disp_center = Vector((0.0, top_p.y + 0.012, top_p.z + 0.002)) + rot_m @ Vector((0.0, 0.0, 0.024))
    make_rounded_box(
        'DashboardBezel', (0.050, 0.104, 0.009),
        disp_center, m_frame_dark, bevel=0.003, segs=2,
        rot_euler=(disp_tilt, 0, 0), parent=folding_pivot
    )
    # Dedicated flat UV quad for dynamic CanvasTexture dashboard (facing rider +Y / +Z!)
    sw, sl = 0.042, 0.090
    scr_offset = disp_center + rot_m @ Vector((0.0, 0.0, 0.0052))
    scr_corners = [
        scr_offset + rot_m @ Vector((sw * 0.5, sl * 0.5, 0.0)),   # bottom-left (from rider POV: +X is left)
        scr_offset + rot_m @ Vector((-sw * 0.5, sl * 0.5, 0.0)),  # bottom-right (-X is right)
        scr_offset + rot_m @ Vector((-sw * 0.5, -sl * 0.5, 0.0)), # top-right
        scr_offset + rot_m @ Vector((sw * 0.5, -sl * 0.5, 0.0)),  # top-left
    ]
    make_uv_plane('DashboardScreen', scr_corners, m_screen, parent=folding_pivot)

    # Physical oval multifunction power button below screen
    btn_pos = scr_offset + rot_m @ Vector((0.0, sl * 0.42, 0.0018))
    make_cylinder(
        'PowerButton', 0.0070, 0.004, btn_pos, m_chrome, verts=20,
        rot_euler=(disp_tilt, 0, 0), parent=folding_pivot
    )

    # Front E-Mark high-brightness headlight pod + glass lens
    hl_center = Vector((0.0, top_p.y - 0.042, top_p.z - 0.002))
    make_rounded_box(
        'HeadlightHousing', (0.048, 0.036, 0.032),
        hl_center, m_frame_dark, bevel=0.006, segs=3, rot_euler=(0.08, 0, 0), parent=folding_pivot
    )
    make_rounded_box(
        'HeadlightLens', (0.038, 0.010, 0.022),
        hl_center + Vector((0.0, -0.017, -0.001)), m_headlight, bevel=0.003, segs=2,
        rot_euler=(0.08, 0, 0), parent=folding_pivot
    )

    # Wide 586 mm handlebar main tube (slight ergonomic backsweep)
    hb_inner = HANDLEBAR_WIDTH * 0.5 - 0.020
    make_tube_between(
        'HandlebarTube',
        (-hb_inner, HANDLEBAR_Y + 0.008, HANDLEBAR_Z),
        (hb_inner, HANDLEBAR_Y + 0.008, HANDLEBAR_Z),
        0.0135, m_frame, verts=28, parent=folding_pivot
    )

    # Ergonomic ribbed grips (left +X and right -X) + integrated Winglight turn signals at bar ends!
    for sx, side, wl_mat, wl_name in [(1, 'L', m_wing_left, 'WinglightLeft'), (-1, 'R', m_wing_right, 'WinglightRight')]:
        gx0 = sx * (hb_inner - 0.132)
        gx1 = sx * (hb_inner - 0.016)
        make_tube_between(
            f'HandlebarGrip_{side}',
            (gx0, HANDLEBAR_Y + 0.008, HANDLEBAR_Z),
            (gx1, HANDLEBAR_Y + 0.008, HANDLEBAR_Z),
            0.0172, m_rubber_grip, verts=28, parent=folding_pivot
        )
        # Subtle grip rib rings for tactile look
        for r_idx in range(6):
            rx = gx0 + (gx1 - gx0) * ((r_idx + 1) / 7.0)
            make_cylinder(
                f'GripRing_{side}_{r_idx}', 0.0182, 0.004,
                (rx, HANDLEBAR_Y + 0.008, HANDLEBAR_Z), m_frame_dark, verts=24,
                rot_euler=(0, math.pi * 0.5, 0), parent=folding_pivot
            )
        # Bar-end Winglight turn signal pod (bright amber LED wrapped around bar end!)
        pod_x = sx * (HANDLEBAR_WIDTH * 0.5 - 0.012)
        make_cylinder(
            f'{wl_name}_Housing', 0.019, 0.024,
            (pod_x - sx * 0.006, HANDLEBAR_Y + 0.008, HANDLEBAR_Z), m_frame_dark, verts=24,
            rot_euler=(0, math.pi * 0.5, 0), bevel=0.003, parent=folding_pivot
        )
        make_cylinder(
            wl_name, 0.0185, 0.016,
            (pod_x + sx * 0.008, HANDLEBAR_Y + 0.008, HANDLEBAR_Z), wl_mat, verts=24,
            rot_euler=(0, math.pi * 0.5, 0), bevel=0.005, parent=folding_pivot
        )

    # Left side (+X): Brake lever, turn signal switch cluster, mechanical bell
    # Brake lever clamp + articulated lever
    make_cylinder(
        'BrakeClamp', 0.020, 0.022,
        (0.116, HANDLEBAR_Y + 0.008, HANDLEBAR_Z), m_frame_dark, verts=20,
        rot_euler=(0, math.pi * 0.5, 0), parent=folding_pivot
    )
    brake_pivot = make_empty('BrakeLeverPivot', loc=(0.118, HANDLEBAR_Y - 0.016, HANDLEBAR_Z - 0.004), parent=folding_pivot)
    make_rounded_box(
        'BrakeLever', (0.098, 0.012, 0.016),
        (0.168, HANDLEBAR_Y - 0.036, HANDLEBAR_Z - 0.006), m_frame_dark, bevel=0.004, segs=2,
        rot_euler=(0, 0, 0.24), parent=brake_pivot
    )
    make_cylinder(
        'BrakeLeverBall', 0.009, 0.016,
        (0.214, HANDLEBAR_Y - 0.048, HANDLEBAR_Z - 0.006), m_frame_dark, verts=16, parent=brake_pivot
    )

    # Turn signal button cluster (left thumb reach, +X)
    make_rounded_box(
        'TurnSignalPod', (0.034, 0.036, 0.034),
        (0.144, HANDLEBAR_Y + 0.018, HANDLEBAR_Z - 0.006), m_frame_dark, bevel=0.006, segs=2, parent=folding_pivot
    )
    make_rounded_box('TurnBtnL', (0.010, 0.008, 0.010), (0.151, HANDLEBAR_Y + 0.036, HANDLEBAR_Z - 0.006), m_amber_refl, bevel=0.002, segs=1, parent=folding_pivot)
    make_rounded_box('TurnBtnR', (0.010, 0.008, 0.010), (0.137, HANDLEBAR_Y + 0.036, HANDLEBAR_Z - 0.006), m_amber_refl, bevel=0.002, segs=1, parent=folding_pivot)

    # Integrated bell dome + articulated striker lever (left inner side +X)
    bell_pos = Vector((0.088, HANDLEBAR_Y + 0.010, HANDLEBAR_Z + 0.024))
    make_cylinder('BellDome', 0.021, 0.014, bell_pos, m_frame_dark, verts=28, bevel=0.005, parent=folding_pivot)
    bell_lever_pivot = make_empty('BellLeverPivot', loc=(0.088, HANDLEBAR_Y + 0.024, HANDLEBAR_Z + 0.024), parent=folding_pivot)
    make_rounded_box(
        'BellStriker', (0.010, 0.032, 0.008),
        (0.088, HANDLEBAR_Y + 0.038, HANDLEBAR_Z + 0.024), m_chrome, bevel=0.002, segs=2, parent=bell_lever_pivot
    )

    # Right side (-X): Thumb throttle lever & red accent ring
    make_cylinder(
        'ThrottleHousing', 0.021, 0.026,
        (-0.122, HANDLEBAR_Y + 0.008, HANDLEBAR_Z), m_frame_dark, verts=24,
        rot_euler=(0, math.pi * 0.5, 0), bevel=0.003, parent=folding_pivot
    )
    throttle_pivot = make_empty('ThrottlePivot', loc=(-0.122, HANDLEBAR_Y + 0.008, HANDLEBAR_Z), parent=folding_pivot)
    make_rounded_box(
        'ThrottleLever', (0.018, 0.016, 0.044),
        (-0.122, HANDLEBAR_Y + 0.026, HANDLEBAR_Z - 0.016), m_frame_dark, bevel=0.004, segs=2,
        rot_euler=(-0.55, 0, 0), parent=throttle_pivot
    )
    make_rounded_box(
        'ThrottleAccent', (0.014, 0.005, 0.020),
        (-0.122, HANDLEBAR_Y + 0.038, HANDLEBAR_Z - 0.022), m_red_accent, bevel=0.001, segs=1,
        rot_euler=(-0.55, 0, 0), parent=throttle_pivot
    )

    bpy.context.view_layer.update()

    # Validate exact overall dimensions in Blender
    all_meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    xs = [o.matrix_world @ v.co for o in all_meshes for v in o.data.vertices]
    min_v = Vector((min(p.x for p in xs), min(p.y for p in xs), min(p.z for p in xs)))
    max_v = Vector((max(p.x for p in xs), max(p.y for p in xs), max(p.z for p in xs)))
    dims = max_v - min_v
    print(f'RAW DIMS (X width, Y length, Z height): {dims.x:.4f} x {dims.y:.4f} x {dims.z:.4f} m')
    print(f'MIN: ({min_v.x:.4f}, {min_v.y:.4f}, {min_v.z:.4f})  MAX: ({max_v.x:.4f}, {max_v.y:.4f}, {max_v.z:.4f})')

    # Save exact GLB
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

    # Verify exported glTF steering axis mathematically
    glb = OUT_GLB.read_bytes()
    json_len = struct.unpack_from('<I', glb, 12)[0]
    gltf = json.loads(glb[20:20 + json_len])
    sp = next(n for n in gltf['nodes'] if n['name'] == 'SteeringPivot')
    qx, qy, qz, qw = sp['rotation']
    exported_axis = Quaternion((qw, qx, qy, qz)) @ Vector((0, 1, 0))
    expected_axis = Vector((STEM_AXIS.x, STEM_AXIS.z, -STEM_AXIS.y))
    err = (exported_axis - expected_axis).length
    print(f'STEERING AXIS ERROR: {err:.2e}')
    assert err < 1e-5, f'Steering axis mismatch: {err}'

    # Quick Cycles verification renders (unfolded 3/4, side, front, rear, folded, cockpit)
    if '--no-render' not in sys.argv:
        render_views(folding_pivot, ks_pivot, steering_pivot)


def render_views(folding_pivot, ks_pivot, steering_pivot):
    RENDER_DIR.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 14
    scene.cycles.use_denoising = True
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (0.36, 0.38, 0.42, 1.0)
        bg.inputs['Strength'].default_value = 1.0
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900

    # Studio ground plane (subtle matte grey)
    bpy.ops.mesh.primitive_plane_add(size=6.0, location=(0, 0, 0))
    floor = bpy.context.object
    floor.data.materials.append(make_pbr('Floor', (0.28, 0.29, 0.32), roughness=0.85))

    # Three-point studio lighting
    for loc, energy, size in [
        ((2.4, -2.6, 2.8), 260, 2.5),
        ((-2.6, -0.8, 2.0), 140, 2.2),
        ((0.4, 2.8, 2.2), 180, 2.5),
    ]:
        bpy.ops.object.light_add(type='AREA', location=loc)
        l = bpy.context.object
        l.data.energy = energy
        l.data.size = size
        l.rotation_euler = (Vector((0, 0, 0.6)) - l.location).to_track_quat('-Z', 'Y').to_euler()

    bpy.ops.object.camera_add()
    cam = bpy.context.object
    scene.camera = cam

    def shoot(name, loc, target, lens=42):
        cam.location = Vector(loc)
        cam.data.lens = lens
        cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(RENDER_DIR / name)
        bpy.ops.render.render(write_still=True)

    shoot('01_three_quarter.png', (1.75, -1.65, 1.15), (0.0, 0.0, 0.56), 44)
    shoot('02_side.png', (2.35, 0.0, 0.62), (0.0, 0.0, 0.58), 46)
    shoot('03_front.png', (0.0, -2.15, 0.72), (0.0, -0.15, 0.58), 46)
    shoot('04_rear.png', (-1.15, 1.85, 0.85), (0.0, 0.15, 0.45), 46)
    shoot('05_cockpit.png', (0.28, 0.24, 1.48), (0.0, -0.18, 1.22), 45)
    shoot('06_front_susp.png', (0.55, -0.82, 0.26), (0.0, -0.45, 0.20), 48)

    # Folded view (-72° latches hook toward rear fender buckle)
    fold_rest = folding_pivot.rotation_quaternion.copy()
    folding_pivot.rotation_quaternion = fold_rest @ Quaternion((1, 0, 0), math.radians(-72))
    bpy.context.view_layer.update()
    shoot('07_folded.png', (2.15, 0.0, 0.48), (0.0, 0.0, 0.30), 48)
    folding_pivot.rotation_quaternion = fold_rest


if __name__ == '__main__':
    build()
