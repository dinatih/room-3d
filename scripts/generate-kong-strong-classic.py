"""Generate the Kong Strong Urban Classic 250 ml can from the Lidl product photo.

Run: blender -b -t 6 --python-exit-code 1 --python scripts/generate-kong-strong-classic.py
"""
from math import cos, pi, sin
from pathlib import Path
import tempfile

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parents[1] / 'public/items/kong-strong-classic'
SEGMENTS = 96


def make_label(path):
    photo = Image.open(OUT / 'product.jpg').convert('RGB')
    pixels = np.asarray(photo, dtype=float)
    width, height = 1536, 1024
    rear = Image.new('RGB', (width, height), '#1b191e')
    draw = ImageDraw.Draw(rear)
    draw.rectangle((0, 0, width, 54), fill='#a6462c')
    draw.rectangle((0, height - 52, width, height), fill='#a6462c')
    for xy, label, size, color in [
        ((width * .11, 350), 'KONG STRONG', 44, '#e5e3e1'),
        ((width * .11, 426), 'URBAN CLASSIC', 35, '#d97150'),
        ((width * .11, 520), 'ENERGY DRINK', 26, '#e5e3e1'),
        ((width * .11, 575), '250 ml', 30, '#e5e3e1'),
    ]:
        draw.text(xy, label, anchor='mm', fill=color, font=ImageFont.load_default(size=size))

    angle = np.linspace(-pi, pi, width, endpoint=False)
    arc = 1 - np.maximum(0, np.cos(angle))
    # Unwrap the visible cylinder. The front rim and bottom arc in the photo
    # are elliptical because the camera is above the can.
    v = np.linspace(0, 1, height)[:, None]
    top = 274 - 64 * arc
    bottom = 2888 - 109 * arc
    x = (594 + 519 * np.sin(angle)) * photo.width / 1194
    y = (top * (1 - v) + bottom * v) * photo.height / 3000
    front = pixels[np.rint(y).astype(int), np.rint(x).astype(int)]
    blend = np.clip((np.deg2rad(87) - np.abs(angle)) / np.deg2rad(12), 0, 1)
    label = front * blend[None, :, None] + np.asarray(rear) * (1 - blend[None, :, None])
    Image.fromarray(label.astype(np.uint8)).save(path, quality=92)


def material(name, color, metallic, roughness, image=None):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Metallic'].default_value = metallic
    shader.inputs['Roughness'].default_value = roughness
    if image:
        texture = mat.node_tree.nodes.new('ShaderNodeTexImage')
        texture.image = bpy.data.images.load(str(image))
        mat.node_tree.links.new(texture.outputs['Color'], shader.inputs['Base Color'])
    return mat


def lathe(name, profile, mat):
    vertices = []
    faces = []
    for z, radius in profile:
        for i in range(SEGMENTS):
            theta = (i / SEGMENTS - .5) * 2 * pi
            vertices.append((radius * sin(theta), -radius * cos(theta), z))
    for j in range(len(profile) - 1):
        for i in range(SEGMENTS):
            a = j * SEGMENTS + i
            b = j * SEGMENTS + (i + 1) % SEGMENTS
            faces.append((a, b, b + SEGMENTS, a + SEGMENTS))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    uv = mesh.uv_layers.new()
    low, high = profile[0][0], profile[-1][0]
    for face in mesh.polygons:
        j, i = divmod(face.index, SEGMENTS)
        v0 = (profile[j][0] - low) / (high - low)
        v1 = (profile[j + 1][0] - low) / (high - low)
        u0, u1 = i / SEGMENTS, (i + 1) / SEGMENTS
        for loop, co in zip(face.loop_indices, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
            uv.data[loop].uv = co
        face.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)


def rolled_ring(name, radius, thickness, center, mat, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(
        major_segments=64, minor_segments=10,
        major_radius=radius, minor_radius=thickness, location=center,
    )
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = True


def render_previews():
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (.35, .35, .35)
    scene.render.resolution_x = 420
    scene.render.resolution_y = 500
    scene.render.resolution_percentage = 100
    target = Vector((0, 0, .066))
    for position, energy, size in [((.16, -.22, .25), 6, .18), ((-.17, .08, .20), 8, .14)]:
        bpy.ops.object.light_add(type='AREA', location=position)
        light = bpy.context.object
        light.rotation_euler = (target - light.location).to_track_quat('-Z', 'Y').to_euler()
        light.data.energy = energy
        light.data.shape = 'DISK'
        light.data.size = size
    bpy.ops.object.camera_add()
    scene.camera = bpy.context.object
    scene.camera.data.type = 'ORTHO'
    scene.camera.data.ortho_scale = .164
    for name, position in [
        ('front', (0, -.40, .12)),
        ('three-quarter', (.18, -.35, .19)),
        ('back', (0, .40, .12)),
    ]:
        scene.camera.location = position
        scene.camera.rotation_euler = (target - scene.camera.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(OUT / f'preview-{name}.png')
        bpy.ops.render.render(write_still=True)


with tempfile.TemporaryDirectory() as working_dir:
    label = Path(working_dir) / 'Kong-Strong-label.jpg'
    make_label(label)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    lacquer = material('Kong Strong Urban Classic print', (.24, .12, .09), .22, .43, label)
    aluminium = material('Brushed aluminium', (.59, .63, .67), .80, .30)
    score = material('Recessed score line', (.22, .24, .27), .62, .39)

    # Real-scale slim can, 53 mm across and 134 mm tall.
    lathe('Printed can body', [
        (.003, .0238), (.004, .0251), (.0065, .0262), (.009, .0265),
        (.124, .0265), (.127, .0260), (.1305, .0242), (.132, .0240),
    ], lacquer)
    lathe('Recessed bottom', [
        (.007, .00001), (.006, .012), (.003, .019), (.001, .0215),
        (.0005, .0232), (.0014, .0244), (.0032, .0248), (.0040, .0245),
    ], aluminium)
    lathe('Pressed lid', [
        (.132, .0240), (.1310, .0234), (.1294, .0223), (.1294, .0193),
        (.1302, .0182), (.1302, .00001),
    ], aluminium)
    rolled_ring('Rolled top seam', .0238, .0012, (0, 0, .1328), aluminium)
    rolled_ring('Bottom standing ring', .0225, .0005, (0, 0, .0005), aluminium)
    rolled_ring('Scored opening', .0050, .00020, (0, -.0082, .1303), score, (.83, 1.18, 1))
    rolled_ring('Stay-on pull tab', .0050, .0010, (0, .004, .1315), aluminium, (.80, 1.33, .65))
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.0019, location=(0, -.0015, .1312))
    bpy.context.object.name = 'Tab rivet'
    bpy.context.object.scale.z = .38
    bpy.context.object.data.materials.append(aluminium)

    bpy.ops.export_scene.gltf(
        filepath=str(OUT / 'KongStrongClassic.glb'),
        export_format='GLB', export_image_format='JPEG', export_jpeg_quality=92,
    )
    render_previews()
