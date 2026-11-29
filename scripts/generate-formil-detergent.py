"""Formil Lessive pour linge délicat (2,2 L / 55 lavages) — Lidl Suisse 217088.
Photo-matched 3D reconstruction in Blender metres (+Z up, front -Y).
Run: blender -b -t 4 --python-exit-code 1 --python scripts/generate-formil-detergent.py
"""
from pathlib import Path
import math
import os
import bpy
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/items/formil-lessive-linge-delicat'
SRC_IMAGE = OUT / 'product-1.jpg'

# Reference pixel geometry measured from the 680x510 Lidl packshot.
CX = 339.5
Y_BOT = 507.0
Y_TOP = 7.0
TOTAL_H = 0.295  # 29.5 cm for a 2.2 L detergent jug
SCALE = TOTAL_H / (Y_BOT - Y_TOP)  # 0.00059 m/px
CROP_BOX = (228, 174, 398, 454)


def prepare_label():
    """Extract clean RGBA front sticker from product-1.jpg."""
    im = Image.open(SRC_IMAGE).convert('RGBA')
    w, h = im.size
    mask = Image.new('L', (w, h), 0)
    draw = ImageDraw.Draw(mask)
    pts = [
        (315, 179), (352, 178), (382, 185), (387, 205),
        (386, 245), (380, 285), (373, 335), (366, 385),
        (360, 424), (344, 447), (305, 452), (271, 447),
        (253, 423), (242, 385), (235, 340), (233, 290),
        (237, 245), (249, 210), (274, 188),
    ]
    draw.polygon(pts, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(radius=2.2))
    bx0, by0, bx1, by1 = CROP_BOX
    cropped = im.crop((bx0, by0, bx1, by1))
    cropped.putalpha(mask.crop((bx0, by0, bx1, by1)))
    cropped.save(OUT / 'label.png')


def make_material(name, color, rough=0.32, metal=0.0, image_path=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1.0)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    if image_path is not None:
        m.surface_render_method = 'DITHERED'
        img = bpy.data.images.load(str(image_path))
        img.pack()
        tex = m.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = img
        tex.extension = 'CLIP'
        uvnode = m.node_tree.nodes.new('ShaderNodeUVMap')
        uvnode.uv_map = 'UVMap'
        m.node_tree.links.new(uvnode.outputs['UV'], tex.inputs['Vector'])
        m.node_tree.links.new(tex.outputs['Color'], p.inputs['Base Color'])
        m.node_tree.links.new(tex.outputs['Alpha'], p.inputs['Alpha'])
    return m


def eval_asym_profile(z):
    """Return (x_left, x_right, ry) in metres at height z in [0, 0.256]."""
    # Measured directly from 217088_Color_PSXX.jpg pixel rows converted by SCALE
    # (y_px -> z = (Y_BOT - y_px) * SCALE, x_px -> x = (x_px - CX) * SCALE)
    pts = [
        (0.000, -0.044, 0.036, 0.028),
        (0.008, -0.056, 0.052, 0.036),
        (0.020, -0.065, 0.061, 0.040),
        (0.038, -0.068, 0.066, 0.042),
        (0.065, -0.071, 0.069, 0.0435),
        (0.100, -0.073, 0.0725, 0.0445),
        (0.135, -0.074, 0.074, 0.0445),
        (0.165, -0.072, 0.073, 0.043),
        (0.190, -0.066, 0.068, 0.040),
        (0.212, -0.058, 0.060, 0.0365),
        (0.230, -0.048, 0.051, 0.0325),
        (0.244, -0.037, 0.040, 0.0285),
        (0.253, -0.026, 0.028, 0.0250),
        (0.256, -0.023, 0.023, 0.0230),
    ]
    for (z0, xl0, xr0, ry0), (z1, xl1, xr1, ry1) in zip(pts, pts[1:]):
        if z <= z1:
            f = (z - z0) / (z1 - z0)
            return xl0 + (xl1 - xl0) * f, xr0 + (xr1 - xr0) * f, ry0 + (ry1 - ry0) * f
    return pts[-1][1], pts[-1][2], pts[-1][3]


def build_jug(red_mat):
    n_ang = 128
    n_rings = 56
    z_max = 0.256

    verts = []
    for j in range(n_rings):
        z = z_max * j / (n_rings - 1)
        xl, xr, ry = eval_asym_profile(z)
        cx = 0.5 * (xl + xr)
        rx = 0.5 * (xr - xl)

        # Subtle sculpted horizontal shoulder ribs on upper dome (z in 0.195..0.236)
        rib = 0.0
        for rz in (0.203, 0.215, 0.227):
            d = (z - rz) / 0.0042
            rib += 0.0012 * math.exp(-d * d)

        for i in range(n_ang):
            a = 2.0 * math.pi * i / n_ang
            sx = math.sin(a)
            sy = -math.cos(a)
            # Taper bottle depth slightly toward the outer handle bar on +X
            handle_zone = max(0.0, min(1.0, (sx - 0.35) / 0.65)) * math.exp(-((z - 0.105) / 0.055) ** 2)
            ry_local = ry * (1.0 - 0.48 * handle_zone)
            # Shoulder ribs fade out on the handle side and deep back
            rib_local = rib * (0.4 + 0.6 * abs(sy)) * (1.0 - 0.5 * max(0.0, sx))
            px = cx + (rx + rib_local) * math.copysign(abs(sx) ** 0.94, sx)
            py = (ry_local + rib_local) * math.copysign(abs(sy) ** 0.90, sy)
            verts.append((px, py, z))

    faces = []
    for j in range(n_rings - 1):
        for i in range(n_ang):
            ni = (i + 1) % n_ang
            a = j * n_ang + i
            faces.append((a, j * n_ang + ni, (j + 1) * n_ang + ni, (j + 1) * n_ang + i))
    faces.append(tuple(reversed(range(n_ang))))
    faces.append(tuple((n_rings - 1) * n_ang + i for i in range(n_ang)))

    mesh = bpy.data.meshes.new('Formil crimson HDPE jug')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    jug = bpy.data.objects.new('Formil crimson HDPE jug', mesh)
    bpy.context.collection.objects.link(jug)
    jug.data.materials.append(red_mat)
    for p in mesh.polygons:
        p.use_smooth = True

    # Cut real through-handle hole on the +X side (x in [0.039..0.056], z in [0.068..0.144])
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0475, 0.0, 0.106))
    cutter = bpy.context.object
    cutter.name = 'Handle cutout cutter'
    cutter.dimensions = (0.0170, 0.120, 0.075)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bev = cutter.modifiers.new('Handle arch rounding', 'BEVEL')
    bev.width = 0.0078
    bev.segments = 12
    bev.affect = 'EDGES'
    bpy.context.view_layer.objects.active = cutter
    bpy.ops.object.modifier_apply(modifier=bev.name)

    bpy.context.view_layer.objects.active = jug
    bool_mod = jug.modifiers.new('Handle opening', 'BOOLEAN')
    bool_mod.operation = 'DIFFERENCE'
    bool_mod.solver = 'EXACT'
    bool_mod.object = cutter
    bpy.ops.object.modifier_apply(modifier=bool_mod.name)
    bpy.data.objects.remove(cutter, do_unlink=True)

    # Smooth edges inside the cut handle with bevel + weighted normals
    wn = jug.modifiers.new('Weighted normals', 'WEIGHTED_NORMAL')
    bpy.ops.object.modifier_apply(modifier=wn.name)
    for p in jug.data.polygons:
        p.use_smooth = True

    # Subtle ergonomic finger-grip bumps along inner edge of the handle bar
    for k in range(5):
        gz = 0.084 + k * 0.011
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.0032, depth=0.013, location=(0.0565, 0.0, gz), rotation=(math.pi / 2, 0.0, 0.0))
        bump = bpy.context.object
        bump.name = f'Handle finger grip {k}'
        bump.data.materials.append(red_mat)
        for p in bump.data.polygons:
            p.use_smooth = True

    return jug


def build_cap(white_mat):
    """Build white screw-on measuring cap at z=0.254..0.295."""
    profile = [
        (0.254, 0.0250),
        (0.256, 0.0252),
        (0.265, 0.0242),
        (0.268, 0.0230),
        (0.269, 0.0195),
        (0.289, 0.0185),
        (0.293, 0.0165),
        (0.2945, 0.0110),
        (0.295, 0.0030),
    ]
    n = 96
    verts, faces = [], []
    for z, r in profile:
        verts.extend((r * math.sin(2.0 * math.pi * i / n), -r * math.cos(2.0 * math.pi * i / n), z) for i in range(n))
    for j in range(len(profile) - 1):
        for i in range(n):
            ni = (i + 1) % n
            a = j * n + i
            faces.append((a, j * n + ni, (j + 1) * n + ni, (j + 1) * n + i))
    faces.append(tuple(reversed(range(n))))
    faces.append(tuple((len(profile) - 1) * n + i for i in range(n)))
    mesh = bpy.data.meshes.new('White measuring cap')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    cap = bpy.data.objects.new('White measuring cap', mesh)
    bpy.context.collection.objects.link(cap)
    cap.data.materials.append(white_mat)
    for p in mesh.polygons:
        p.use_smooth = len(p.vertices) == 4

    # Subtle vertical grip ribs on the lower cap collar
    for i in range(32):
        a = 2.0 * math.pi * i / 32
        r = 0.0248
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=6,
            radius=0.00045,
            depth=0.0095,
            location=(r * math.sin(a), -r * math.cos(a), 0.2605),
        )
        rib = bpy.context.object
        rib.name = 'Cap grip rib'
        rib.data.materials.append(white_mat)


def build_front_label(jug, label_mat):
    """Project RGBA sticker onto the curved front of the crimson jug."""
    bx0, by0, bx1, by1 = CROP_BOX
    nx, nz = 48, 56
    verts = []
    uvs = []
    for j in range(nz + 1):
        v = j / nz
        py = by1 - v * (by1 - by0)
        z = (Y_BOT - py) * SCALE
        xl, xr, _ = eval_asym_profile(z)
        cx_z = 0.5 * (xl + xr)
        for i in range(nx + 1):
            u = i / nx
            px = bx0 + u * (bx1 - bx0)
            x = (px - CX) * SCALE
            # Keep transparent rectangular corners inside the curved shoulder silhouette
            x_ray = max(xl + 0.003, min(xr - 0.003, x))
            hit, point, normal, _ = jug.ray_cast(Vector((x_ray, -1.0, z)), Vector((0.0, 1.0, 0.0)))
            if not hit:
                hit, point, normal, _ = jug.ray_cast(Vector((cx_z, -1.0, z)), Vector((0.0, 1.0, 0.0)))
            if not hit:
                raise ValueError(f'Label ray_cast missed jug at x={x:.4f}, z={z:.4f}')
            pos = point + normal.normalized() * 0.00035
            verts.append((pos.x, pos.y, pos.z))
            uvs.append((u, v))

    faces = []
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))

    mesh = bpy.data.meshes.new('Formil front sticker')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    uv_layer = mesh.uv_layers.new(name='UVMap')
    for loop in mesh.loops:
        uv_layer.data[loop.index].uv = uvs[loop.vertex_index]
    obj = bpy.data.objects.new('Formil front label', mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(label_mat)
    for p in mesh.polygons:
        p.use_smooth = True


def main():
    prepare_label()
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Deep cherry-crimson HDPE matching 217088_Color_PSXX.jpg in linear RGB
    red_mat = make_material('Crimson red HDPE', (0.25, 0.006, 0.017), rough=0.30)
    white_mat = make_material('White measuring cap PP', (0.88, 0.89, 0.90), rough=0.28)
    label_mat = make_material('Formil printed front sticker', (1.0, 1.0, 1.0), rough=0.32, image_path=OUT / 'label.png')

    jug = build_jug(red_mat)
    build_cap(white_mat)
    build_front_label(jug, label_mat)

    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = jug
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    bpy.context.object.name = 'formil-lessive-linge-delicat'

    glb_path = OUT / 'FormilLessive.glb'
    bpy.ops.export_scene.gltf(filepath=str(glb_path), export_format='GLB', use_selection=True)

    obj = bpy.context.object
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    dims = {k: round(v * 100, 2) for k, v in zip(('w', 'd', 'h'), hi - lo)}
    print('EXPORTED GLB:', glb_path, 'DIMS_CM:', dims, flush=True)

    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 16
    scene.render.resolution_x = 520
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (0.30, 0.30, 0.30)

    h = hi.z
    target = Vector((0, 0, h / 2))
    for direction, power in [((-1.5, -2.0, 2.8), 260), ((2.0, 1.2, 2.0), 180)]:
        bpy.ops.object.light_add(type='AREA', location=Vector(direction) * h)
        light = bpy.context.object
        light.data.energy = power * h * h
        light.data.size = h * 1.6
        light.rotation_euler = (target - light.location).to_track_quat('-Z', 'Y').to_euler()

    bpy.ops.object.camera_add()
    scene.camera = bpy.context.object
    scene.camera.data.type = 'ORTHO'
    scene.camera.data.ortho_scale = h * 1.22

    for view, direction in [('front', (0, -3.0, 0.4)), ('three-quarter', (1.6, -2.8, 0.9)), ('back', (-1.0, 3.0, 0.8))]:
        scene.camera.location = target + Vector(direction) * h
        scene.camera.rotation_euler = (target - scene.camera.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(OUT / f'preview-{view}.png')
        bpy.ops.render.render(write_still=True)

    os._exit(0)


if __name__ == '__main__':
    main()
