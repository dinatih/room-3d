"""Bellarom Chicorée Café (Lidl) & Bellarom Cappuccino Goût Chocolat 250g.
Photo-matched cylindrical canister GLBs in Blender metres (+Z up, front -Y).
Run: blender -b -t 4 --python-exit-code 1 --python scripts/generate-bellarom-tins.py
"""
from pathlib import Path
import math
import os
import bpy
from mathutils import Vector
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def prepare_chicoree_textures(out):
    im0 = Image.open('/home/dinatih/.gemini/antigravity-cli/brain/7715d93c-b579-45f3-aff1-e88cc2c34de9/.user_uploaded/uploaded_media_0_1795978911610.jpg').convert('RGB')
    im0.crop((145, 50, 395, 455)).save(out / 'product-1.jpg', quality=95)
    arr0 = np.array(im0, dtype=np.float32)
    fw, fh = 512, 512
    front = np.zeros((fh, fw, 3), dtype=np.uint8)
    for j in range(fh):
        v = j / (fh - 1)
        for i in range(fw):
            u = i / (fw - 1)
            arch = 5.0 * (1.0 - (2.0 * u - 1.0) ** 2)
            y_top = 92.0 + arch
            y_bot = 415.0 + arch
            py = y_top + v * (y_bot - y_top)
            lx = 181.0 + v * (194.0 - 181.0)
            rx = 361.0 + v * (355.0 - 361.0)
            px = lx + u * (rx - lx)
            front[j, i] = np.clip(arr0[int(round(py)), int(round(px))], 0, 255).astype(np.uint8)
    Image.fromarray(front).save(out / 'front-label.png')

    # Build clean yellow-to-cocoa-brown back texture without Nutri-Score / frog edge stripes
    # Upper yellow band: ~62% height, lower cocoa-brown band: ~38% height
    back = np.zeros((fh, fw, 3), dtype=np.uint8)
    u_g = np.linspace(0.0, 1.0, fw)[None, :, None]
    sheen = np.exp(-((u_g - 0.5) / 0.25) ** 2) * 10.0
    col = np.zeros((fh, 1, 3), dtype=np.float32)
    split = int(fh * 0.62)
    # Sample clean upper yellow from top-left (x=25..45) and lower brown from mid-left (x=55..85)
    for j in range(fh):
        if j < split:
            t = j / max(1, split - 1)
            # Soft warm gold at top edge -> creamy pale yellow in middle
            col[j, 0] = np.array([232, 198, 60]) * (1 - t) + np.array([242, 228, 155]) * t
        else:
            t = (j - split) / max(1, fh - 1 - split)
            col[j, 0] = np.array([124, 72, 54]) * (1 - t) + np.array([96, 62, 56]) * t
    back = np.clip(col + sheen, 0, 255).astype(np.uint8)
    Image.fromarray(back).save(out / 'back-label.png')


def prepare_cappuccino_textures(out):
    im2 = Image.open('/home/dinatih/.gemini/antigravity-cli/brain/7715d93c-b579-45f3-aff1-e88cc2c34de9/.user_uploaded/uploaded_media_2_1795978911610.jpg').convert('RGB')
    im2.save(out / 'product-1.jpg', quality=95)
    arr2 = np.array(im2, dtype=np.float32)
    fw, fh = 512, 512
    front = np.zeros((fh, fw, 3), dtype=np.uint8)
    for j in range(fh):
        v = j / (fh - 1)
        for i in range(fw):
            u = i / (fw - 1)
            arch = 4.0 * (1.0 - (2.0 * u - 1.0) ** 2)
            y_top = 270.0 + arch * 0.2
            y_bot = 813.0 + arch * 1.4
            py = y_top + v * (y_bot - y_top)
            lx = 333.0 + v * (347.0 - 333.0)
            rx = 723.0 + v * (705.0 - 723.0)
            px = lx + u * (rx - lx)
            front[j, i] = np.clip(arr2[int(round(py)), int(round(px))], 0, 255).astype(np.uint8)
    Image.fromarray(front).save(out / 'front-label.png')

    # Build clean champagne-gold / terracotta-red back texture without badge stripes
    u_g = np.linspace(0.0, 1.0, fw)[None, :, None]
    sheen = np.exp(-((u_g - 0.5) / 0.25) ** 2) * 10.0
    col = np.zeros((fh, 1, 3), dtype=np.float32)
    split = int(fh * 0.70)
    for j in range(fh):
        if j < split:
            t = j / max(1, split - 1)
            col[j, 0] = np.array([164, 142, 118]) * (1 - t) + np.array([150, 128, 102]) * t
        else:
            t = (j - split) / max(1, fh - 1 - split)
            col[j, 0] = np.array([186, 48, 22]) * (1 - t) + np.array([162, 34, 14]) * t
    back = np.clip(col + sheen, 0, 255).astype(np.uint8)
    Image.fromarray(back).save(out / 'back-label.png')


def make_material(name, color, rough=0.30, metal=0.0, image_path=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1.0)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    if image_path is not None:
        img = bpy.data.images.load(str(image_path))
        img.pack()
        tex = m.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = img
        tex.extension = 'EXTEND'
        uvnode = m.node_tree.nodes.new('ShaderNodeUVMap')
        uvnode.uv_map = 'UVMap'
        m.node_tree.links.new(uvnode.outputs['UV'], tex.inputs['Vector'])
        m.node_tree.links.new(tex.outputs['Color'], p.inputs['Base Color'])
    return m


def build_lathe(name, profile, material, n=96):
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
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    mesh.uv_layers.new(name='UVMap')
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    for p in mesh.polygons:
        p.use_smooth = len(p.vertices) == 4
    return obj


def build_canister_body(name, r, z0, z1, front_mat, back_mat, n_ang=128, n_z=24):
    """Build cylindrical label sleeve with exact sin(a) front photo projection."""
    verts, uvs = [], []
    for j in range(n_z):
        v = j / (n_z - 1)
        z = z0 + v * (z1 - z0)
        for i in range(n_ang):
            a = 2.0 * math.pi * i / n_ang
            sx = math.sin(a)
            sy = -math.cos(a)
            verts.append((r * sx, r * sy, z))
            if sy <= 0.0:
                u = 0.5 + 0.5 * sx
            else:
                # Back runs +X -> -X from left edge to right edge seamlessly
                u = 0.5 + 0.5 * sx
            uvs.append((u, v))
    faces, face_mats = [], []
    for j in range(n_z - 1):
        for i in range(n_ang):
            ni = (i + 1) % n_ang
            a = j * n_ang + i
            b = j * n_ang + ni
            c = (j + 1) * n_ang + ni
            d = (j + 1) * n_ang + i
            faces.append((a, b, c, d))
            avg_y = 0.25 * (verts[a][1] + verts[b][1] + verts[c][1] + verts[d][1])
            face_mats.append(0 if avg_y <= 0.0001 else 1)

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    uv_layer = mesh.uv_layers.new(name='UVMap')
    for poly_idx, poly in enumerate(mesh.polygons):
        poly.material_index = face_mats[poly_idx]
        poly.use_smooth = True
        for loop_idx in poly.loop_indices:
            uv_layer.data[loop_idx].uv = uvs[mesh.loops[loop_idx].vertex_index]
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(front_mat)
    obj.data.materials.append(back_mat)
    return obj


def build_tin(spec):
    out = ROOT / 'public/items' / spec['slug']
    spec['prep'](out)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    r_body = spec['diameter'] / 2.0
    r_lid = r_body + 0.0022
    h = spec['height']
    z_rim = 0.0040
    z_lid = h - spec['lid_h']

    front_mat = make_material(spec['slug'] + ' front', (1, 1, 1), rough=spec['body_rough'], metal=spec['body_metal'], image_path=out / 'front-label.png')
    back_mat = make_material(spec['slug'] + ' back', (1, 1, 1), rough=spec['body_rough'], metal=spec['body_metal'], image_path=out / 'back-label.png')
    metal_mat = make_material('Rolled tin rim steel', (0.68, 0.70, 0.72), rough=0.26, metal=0.88)
    lid_mat = make_material(spec['slug'] + ' snap lid', spec['lid_color'], rough=0.34, metal=0.0)

    # Bottom rolled metal rim & closed base
    build_lathe('Bottom steel rim', [
        (0.0, r_body - 0.0020),
        (0.0008, r_body + 0.0006),
        (z_rim - 0.0005, r_body + 0.0006),
        (z_rim, r_body),
    ], metal_mat)

    # Printed canister body
    build_canister_body(spec['slug'] + ' body', r_body, z_rim, z_lid, front_mat, back_mat)

    # Snap-on plastic lid with subtle lip & recessed top
    build_lathe('Plastic snap-on lid', [
        (z_lid - 0.001, r_body - 0.001),
        (z_lid, r_lid),
        (h - 0.0025, r_lid),
        (h - 0.0005, r_lid - 0.0015),
        (h, r_lid - 0.0045),
        (h, r_lid - 0.0085),
        (h - 0.0022, r_lid - 0.0095),
        (h - 0.0022, 0.002),
    ], lid_mat)

    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    bpy.context.object.name = spec['slug']

    glb_path = out / spec['glb_name']
    bpy.ops.export_scene.gltf(filepath=str(glb_path), export_format='GLB', use_selection=True)

    obj = bpy.context.object
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    dims = {k: round(v * 100, 2) for k, v in zip(('w', 'd', 'h'), hi - lo)}
    print('EXPORTED:', glb_path, 'DIMS_CM:', dims, flush=True)

    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 16
    scene.render.resolution_x = 500
    scene.render.resolution_y = 600
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (0.30, 0.30, 0.30)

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
    scene.camera.data.ortho_scale = h * 1.32

    for view, direction in [('front', (0, -3.0, 0.35)), ('three-quarter', (1.6, -2.8, 0.9)), ('back', (-1.0, 3.0, 0.8))]:
        scene.camera.location = target + Vector(direction) * h
        scene.camera.rotation_euler = (target - scene.camera.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(out / f'preview-{view}.png')
        bpy.ops.render.render(write_still=True)


def main():
    specs = [
        {
            'slug': 'bellarom-chicoree-cafe',
            'glb_name': 'BellaromChicoreeCafe.glb',
            'prep': prepare_chicoree_textures,
            'diameter': 0.088,  # 8.8 cm
            'height': 0.148,    # 14.8 cm
            'lid_h': 0.011,
            'lid_color': (0.18, 0.032, 0.018),  # Dark warm cocoa-brown lid (linear RGB)
            'body_rough': 0.34,
            'body_metal': 0.04,
        },
        {
            'slug': 'bellarom-cappuccino-chocolat',
            'glb_name': 'BellaromCappuccinoChocolat.glb',
            'prep': prepare_cappuccino_textures,
            'diameter': 0.102,  # 10.2 cm
            'height': 0.150,    # 15.0 cm
            'lid_h': 0.011,
            'lid_color': (0.38, 0.045, 0.015),  # Terracotta rust-red lid (linear RGB)
            'body_rough': 0.28,
            'body_metal': 0.10,
        },
    ]
    for spec in specs:
        build_tin(spec)
    os._exit(0)


if __name__ == '__main__':
    main()
