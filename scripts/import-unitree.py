"""Download official Unitree assets, then convert with Blender --background --python.

python3 scripts/import-unitree.py --download
blender --background --python scripts/import-unitree.py
python3 scripts/import-unitree.py --inspect

Single robot: append --robot as2w or --robot go2 (after -- when invoking Blender).
"""
import json
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path('/tmp/room-unitree')
ROS = 'https://raw.githubusercontent.com/unitreerobotics/unitree_ros/master/'
SELECTED = sys.argv[sys.argv.index('--robot') + 1] if '--robot' in sys.argv else None
MUJOCO = 'https://raw.githubusercontent.com/unitreerobotics/unitree_mujoco/main/'

if '--inspect' in sys.argv:
    import struct
    for robot in ([SELECTED] if SELECTED else ('go2', 'as2w')):
        path = ROOT / f'public/items/unitree-{robot}/unitree-{robot}.glb'
        data = path.read_bytes()
        length = struct.unpack_from('<I', data, 12)[0]
        gltf = json.loads(data[20:20 + length])
        nodes = gltf['nodes']
        joints = [n for n in nodes if 'jointAxis' in n.get('extras', {})]
        feet = [n['name'] for n in nodes if n.get('name', '').endswith('calf_foot' if robot == 'go2' else '_foot')]
        print(robot, json.dumps({'joints': len(joints), 'feet': feet,
            'axes': {n['name']: n['extras']['jointAxis'] for n in joints},
            'colors': [m['pbrMetallicRoughness']['baseColorFactor'] for m in gltf['materials']]}))
    sys.exit(0)

def download(url, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(url, target)

if '--download' in sys.argv:
    if SELECTED == 'as2w':
        target = ROOT / 'public/items/unitree-as2w'
        source = ROS + 'robots/as2w_description/'
        download(source + 'as2w.urdf', CACHE / 'as2w.urdf')
        target.mkdir(parents=True, exist_ok=True)
        (target / 'as2w.urdf').write_text('\n'.join(line.rstrip() for line in (CACHE / 'as2w.urdf').read_text().splitlines()) + '\n')
        robot = ET.parse(CACHE / 'as2w.urdf').getroot()
        for filename in sorted({m.attrib['filename'] for m in robot.findall('.//visual/geometry/mesh')}):
            download(source + filename, CACHE / 'as2w' / filename)
        download(ROS + 'LICENSE', target / 'LICENSE')
        sys.exit(0)
    download(MUJOCO + 'unitree_robots/go2/go2.xml', CACHE / 'go2.xml')
    go2 = ET.parse(CACHE / 'go2.xml').getroot()
    for mesh in go2.findall('asset/mesh'):
        filename = mesh.attrib['file']
        download(MUJOCO + 'unitree_robots/go2/assets/' + filename, CACHE / filename)
    download(MUJOCO + 'LICENSE', ROOT / 'public/items/unitree-go2/LICENSE')
    print('Official meshes downloaded')
    sys.exit(0)

import bpy
from mathutils import Matrix, Euler, Vector, Quaternion

def numbers(value):
    return tuple(map(float, value.split()))

def origin(element):
    if element is None:
        return Matrix.Identity(4)
    rotation = Euler(numbers(element.get('rpy', '0 0 0')), 'XYZ').to_matrix().to_4x4()
    return Matrix.Translation(numbers(element.get('xyz', '0 0 0'))) @ rotation

def material(name, rgba):
    # Repaint the light body panels, preserving black sensors, rubber and metal.
    if name != 'metal' and min(rgba[:3]) > 0.4:
        rgba = (0.65, 0.012, 0.02, rgba[3])
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = rgba
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = rgba
    shader.inputs['Roughness'].default_value = 0.5
    return mat

def mesh_object(filename, name, matrix, mat, parent):
    before = set(bpy.data.objects)
    path = str(CACHE / filename)
    if filename.lower().endswith('.stl'):
        bpy.ops.wm.stl_import(filepath=path)
    else:
        bpy.ops.wm.obj_import(filepath=path, forward_axis='Y', up_axis='Z')
    objects = set(bpy.data.objects) - before
    if not objects:
        raise ValueError(f'Empty mesh: {filename}')
    for obj in objects:
        obj.name = name
        obj.parent = parent
        obj.matrix_local = matrix
        obj.data.materials.clear()
        obj.data.materials.append(mat)

def pivot(name, parent, matrix, axis=None, rest_angle=0):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.matrix_local = matrix
    if axis is not None:
        # glTF exporter converts local Blender Z-up coordinates to Y-up.
        obj['jointAxis'] = [axis[0], axis[2], -axis[1]]
        obj['restAngle'] = rest_angle
    return obj

def export(robot, source):
    bpy.context.view_layer.update()
    objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    points = [o.matrix_world @ Vector(v) for o in objects for v in o.bound_box]
    lo = Vector(tuple(min(p[i] for p in points) for i in range(3)))
    hi = Vector(tuple(max(p[i] for p in points) for i in range(3)))
    # Blender Z up becomes glTF Y up; Unitree X forward becomes glTF +Z.
    from math import pi
    transform = Matrix.Scale(100, 4) @ Matrix.Rotation(-pi / 2, 4, 'Z') @ Matrix.Translation((-(lo.x+hi.x)/2, -(lo.y+hi.y)/2, -lo.z))
    for obj in list(bpy.context.scene.objects):
        if obj.parent is None:
            obj.matrix_world = transform @ obj.matrix_world
    target = ROOT / f'public/items/unitree-{robot}'
    bpy.ops.export_scene.gltf(filepath=str(target / f'unitree-{robot}.glb'), export_format='GLB', export_animations=False, export_extras=True, export_draco_mesh_compression_enable=robot == 'as2w')
    size = (hi - lo) * 100
    dims = {'w': round(size.y, 2), 'd': round(size.x, 2), 'h': round(size.z, 2)}
    (target / 'dimensions.json').write_text(json.dumps(dims, indent=2) + '\n')
    (target / 'README.md').write_text(f'# Unitree {robot.upper()}\n\nSource: {source}\n\nOfficial visual meshes assembled in Blender with the original joint hierarchy and axes. Light body panels repainted red; dark sensors and rubber preserved. Centimeters, glTF Y up, centered on X/Z and grounded at Y=0.\n\nProcedural visual animations authored for this project in src/features/scene/items/unitreeMotion.ts: idle, trot, paw, bow and dance. These are not recordings or control policies from Unitree. Go2 resting joint angles come from the official MuJoCo home keyframe. No physics or autonomous navigation.\n\nSee LICENSE for upstream redistribution terms. Regenerate using scripts/import-unitree.py.\n')
    print(robot, dims)
    if robot == 'as2w':
        (target / 'README.md').write_text('''# Unitree As2-W

Source: https://github.com/unitreerobotics/unitree_ros/tree/master/robots/as2w_description
License: BSD-3-Clause (see LICENSE). Original description: as2w.urdf.

Official rigid meshes and motor pivots: 12 leg joints and four continuous wheel
joints, plus the fixed JT128 sensor. Leg limits are retained in glTF extras.
The project's reference stance uses thigh=0.9 and calf=-1.8 radians, within the
URDF limits. This is an authored stance, not an official Unitree control policy.
Light panels are red; wheels and sensor are dark. Units: centimeters, Y up,
forward +Z, centered on X/Z, tires grounded at Y=0. Draco-compressed meshes.

Visual animations: idle, rolling, crouching, bowing and dance. Rolling uses the
actual wheel radii and traveled distance, including differential wheel travel
when turning. Legs and wheels rotate as rigid pieces; no mesh deformation.
The shared robot controller provides garden navigation. No physical simulation.

Regenerate:
```sh
python3 scripts/import-unitree.py --download --robot as2w
blender -noaudio --background --python scripts/import-unitree.py -- --robot as2w
```
''')

if SELECTED == 'as2w':
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    as2w = ET.parse(CACHE / 'as2w.urdf').getroot()
    links = {e.attrib['name']: e for e in as2w.findall('link')}
    joints = {j.find('child').attrib['link']: j for j in as2w.findall('joint')}
    rig = {}
    def link_pivot(name):
        if name not in rig:
            joint = joints.get(name)
            if joint is None:
                rig[name] = pivot(name, None, Matrix.Identity(4))
            else:
                axis = numbers(joint.find('axis').attrib['xyz']) if joint.get('type') in ('revolute', 'continuous') else None
                home = 0.9 if name.endswith('_thigh') else -1.8 if name.endswith('_calf') else 0
                matrix = origin(joint.find('origin'))
                if home:
                    matrix = matrix @ Matrix.Rotation(home, 4, Vector(axis))
                rig[name] = pivot(joint.attrib['name'], link_pivot(joint.find('parent').attrib['link']), matrix, axis, home)
                if axis is not None:
                    rig[name]['jointType'] = joint.get('type')
                    limit = joint.find('limit')
                    if joint.get('type') == 'revolute':
                        rig[name]['jointLimits'] = [float(limit.get('lower')), float(limit.get('upper'))]
        return rig[name]
    materials = {m.attrib['name']: numbers(m.find('color').attrib['rgba']) for m in as2w.findall('material')}
    for name, link in links.items():
        for visual in link.findall('visual'):
            mesh = visual.find('geometry/mesh')
            if mesh is None:
                raise ValueError(f'Unsupported As2-W visual: {name}')
            m = visual.find('material')
            color = m.find('color')
            rgba = numbers(color.attrib['rgba']) if color is not None else materials[m.attrib['name']]
            scale = Matrix.Diagonal((*numbers(mesh.get('scale', '1 1 1')), 1))
            if name.endswith('_foot') or name == 'JT128':
                rgba = (0.025, 0.025, 0.03, 1)
            mesh_object('as2w/' + mesh.attrib['filename'], name + '_visual', origin(visual.find('origin')) @ scale, material(name, rgba), link_pivot(name))
            if name.endswith('_foot'):
                wheel = next(o for o in rig[name].children if o.type == 'MESH')
                rig[name]['wheelRadius'] = 100 * max((v.co.x ** 2 + v.co.z ** 2) ** 0.5 for v in wheel.data.vertices)
    export('as2w', ROS + 'robots/as2w_description/as2w.urdf')
    sys.exit(0)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
go2 = ET.parse(CACHE / 'go2.xml').getroot()
materials = {m.attrib['name']: material(m.attrib['name'], numbers(m.attrib['rgba'])) for m in go2.findall('asset/material')}
def mj_transform(element):
    return Matrix.Translation(numbers(element.get('pos', '0 0 0'))) @ Quaternion(numbers(element.get('quat', '1 0 0 0'))).normalized().to_matrix().to_4x4()
def body(element, parent):
    matrix = mj_transform(element)
    joint = element.find('joint')
    if joint is not None:
        # Official home keyframe: each leg uses hip=0, thigh=0.9, calf=-1.8.
        angle = {'abduction': 0, 'front_hip': 0.9, 'back_hip': 0.9, 'knee': -1.8}[joint.attrib['class']]
        axis = numbers(joint.get('axis', '1 0 0' if joint.attrib['class'] == 'abduction' else '0 1 0'))
        matrix = matrix @ Matrix.Rotation(angle, 4, Vector(axis))
    node = pivot(joint.attrib['name'] if joint is not None else element.attrib['name'], parent, matrix,
                 axis if joint is not None else None, angle if joint is not None else 0)
    for geom in element.findall('geom'):
        if geom.get('class') == 'visual':
            mesh_object(geom.attrib['mesh'] + '.obj', element.attrib['name'] + '_' + geom.attrib['mesh'], mj_transform(geom), materials[geom.attrib['material']], node)
    for child in element.findall('body'):
        body(child, node)
for element in go2.findall('worldbody/body'):
    body(element, None)
export('go2', MUJOCO + 'unitree_robots/go2/go2.xml')
