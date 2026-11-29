"""Vergers Gourmands Pomme sans sucres ajoutés (4x100 g) & Saladier Rouge en Plastique (20x8 cm, socle 9 cm).
Blender metres (+Z up, front -Y).
Run: blender -b -t 4 --python-exit-code 1 --python scripts/generate-compote-and-bowl.py
"""
from pathlib import Path
import math
import os
import bpy
from mathutils import Vector
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def prepare_compote_texture(out):
    out.mkdir(parents=True, exist_ok=True)
    src = Path('/home/dinatih/.gemini/antigravity-cli/brain/7715d93c-b579-45f3-aff1-e88cc2c34de9/.user_uploaded/uploaded_media_1795982419595.jpg')
    im = Image.open(src).convert('RGB')
    im.save(out / 'product-1.jpg', quality=95)
    # Perspective-rectify the sleeve quad (TL, BL, BR, TR) -> 512x512
    # TL=(106,30), BL=(84,724), BR=(796,728), TR=(792,30)
    rect = im.transform(
        (512, 512),
        Image.Transform.QUAD,
        (106, 30, 84, 724, 796, 728, 792, 30),
        resample=Image.Resampling.BICUBIC,
    )
    rect.save(out / 'sleeve-top.png')


def make_material(name, color, rough=0.32, metal=0.0, image_path=None):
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


def build_lathe(name, profile, material, n=96, loc=(0, 0, 0), cap_bottom=True, cap_top=True):
    verts, faces = [], []
    for z, r in profile:
        verts.extend((loc[0] + r * math.sin(2.0 * math.pi * i / n), loc[1] - r * math.cos(2.0 * math.pi * i / n), loc[2] + z) for i in range(n))
    for j in range(len(profile) - 1):
        for i in range(n):
            ni = (i + 1) % n
            a = j * n + i
            faces.append((a, j * n + ni, (j + 1) * n + ni, (j + 1) * n + i))
    if cap_bottom:
        faces.append(tuple(reversed(range(n))))
    if cap_top:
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


def build_compote_4pack():
    out = ROOT / 'public/items/compote-vergers-gourmands'
    prepare_compote_texture(out)
    bpy.ops.wm.read_factory_settings(use_empty=True)

    cup_mat = make_material('White PP compote cup', (0.88, 0.89, 0.86), rough=0.35)
    foil_mat = make_material('Foil seal lid', (0.82, 0.84, 0.80), rough=0.25, metal=0.25)
    card_green = make_material('Cardboard meadow green', (0.18, 0.34, 0.08), rough=0.58)
    top_mat = make_material('Vergers Gourmands top sleeve', (1.0, 1.0, 1.0), rough=0.45, image_path=out / 'sleeve-top.png')

    # 4 individual 100 g compote cups in a 2x2 grid
    cup_profile = [
        (0.001, 0.024),
        (0.004, 0.026),
        (0.052, 0.034),
        (0.056, 0.0365),
        (0.057, 0.0365),
    ]
    for cx in (-0.0365, 0.0365):
        for cy in (-0.0365, 0.0365):
            build_lathe('Compote cup', cup_profile, cup_mat, n=48, loc=(cx, cy, 0.0))
            build_lathe('Cup foil lid', [(0.057, 0.035), (0.0578, 0.035)], foil_mat, n=48, loc=(cx, cy, 0.0))

    # Cardboard wrap-around sleeve (15 x 15 x 5.95 cm), open on +-X sides
    hw, hd, h = 0.075, 0.075, 0.0595
    # Wrap profile in (y, z) around the 4 cups
    pts = [
        (-hd, 0.0005),
        (hd, 0.0005),
        (hd, h),
        (-hd, h),
    ]
    # Build solid cardboard wrap with top face UV-mapped to sleeve-top.png
    verts = [
        (-hw, -hd, 0.0005), (hw, -hd, 0.0005), (hw, hd, 0.0005), (-hw, hd, 0.0005),
        (-hw, -hd, h),      (hw, -hd, h),      (hw, hd, h),      (-hw, hd, h),
    ]
    faces = [
        (4, 5, 6, 7),  # Top face (mat 1 = top_mat)
        (0, 1, 5, 4),  # Front flap -Y (mat 0)
        (2, 3, 7, 6),  # Back flap +Y (mat 0)
        (3, 2, 1, 0),  # Bottom strap (mat 0)
    ]
    mesh = bpy.data.meshes.new('Cardboard wrap sleeve')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    uv_layer = mesh.uv_layers.new(name='UVMap')
    # Top face (poly 0): (-hw, -hd) is bottom-left of image (0,0), (+hw, +hd) is top-right (1,1)
    top_uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for idx, loop_idx in enumerate(mesh.polygons[0].loop_indices):
        uv_layer.data[loop_idx].uv = top_uvs[idx]
    mesh.polygons[0].material_index = 1
    for p in mesh.polygons[1:]:
        p.material_index = 0
    sleeve = bpy.data.objects.new('Cardboard wrap sleeve', mesh)
    bpy.context.collection.objects.link(sleeve)
    sleeve.data.materials.append(card_green)
    sleeve.data.materials.append(top_mat)

    export_and_render(out, 'CompoteVergersGourmands.glb', 'compote-vergers-gourmands')


def build_red_salad_bowl():
    out = ROOT / 'public/items/saladier-rouge'
    out.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Glossy/satin red polypropylene plastic
    red_mat = make_material('Red polypropylene salad bowl', (0.48, 0.015, 0.020), rough=0.22)

    # Exact user dimensions: 20 cm top diameter (r=0.100), 8 cm height (z=0.080), 9 cm base ring (r=0.045)
    profile = [
        # Center bottom slightly recessed inside 9 cm foot ring
        (0.0020, 0.0000),
        (0.0020, 0.0405),
        # 9 cm circular base foot-ring touching Z=0
        (0.0000, 0.0425),
        (0.0000, 0.0450),
        (0.0030, 0.0458),
        # Smooth outward curve of outer wall up to 20 cm diameter (r=0.100)
        (0.0140, 0.0560),
        (0.0300, 0.0725),
        (0.0480, 0.0865),
        (0.0640, 0.0955),
        (0.0760, 0.0995),
        # Rounded rolled top lip at z=0.080
        (0.0792, 0.1000),
        (0.0800, 0.0985),
        (0.0792, 0.0968),
        # Inner wall curving smoothly down to inner basin
        (0.0750, 0.0958),
        (0.0630, 0.0918),
        (0.0470, 0.0828),
        (0.0290, 0.0688),
        (0.0140, 0.0525),
        (0.0055, 0.0410),
        (0.0045, 0.0000),
    ]
    build_lathe('Saladier rouge en plastique', profile, red_mat, n=96, cap_bottom=False, cap_top=False)
    export_and_render(out, 'SaladierRouge.glb', 'saladier-rouge')


def export_and_render(out, glb_name, obj_name):
    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    bpy.context.object.name = obj_name

    glb_path = out / glb_name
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
    scene.render.resolution_x = 520
    scene.render.resolution_y = 460
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (0.30, 0.30, 0.30)

    span = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
    target = Vector((0, 0, hi.z / 2))
    for direction, power in [((-1.5, -2.0, 3.0), 280), ((2.0, 1.2, 2.2), 180)]:
        bpy.ops.object.light_add(type='AREA', location=Vector(direction) * span)
        light = bpy.context.object
        light.data.energy = power * span * span
        light.data.size = span * 1.6
        light.rotation_euler = (target - light.location).to_track_quat('-Z', 'Y').to_euler()

    bpy.ops.object.camera_add()
    scene.camera = bpy.context.object
    scene.camera.data.type = 'ORTHO'
    scene.camera.data.ortho_scale = span * 1.25

    for view, direction in [('front', (0, -2.5, 1.2)), ('three-quarter', (1.6, -2.4, 1.5)), ('back', (-1.0, 2.5, 1.3))]:
        scene.camera.location = target + Vector(direction) * span
        scene.camera.rotation_euler = (target - scene.camera.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(out / f'preview-{view}.png')
        bpy.ops.render.render(write_still=True)


def main():
    build_compote_4pack()
    build_red_salad_bowl()
    os._exit(0)


if __name__ == '__main__':
    main()
