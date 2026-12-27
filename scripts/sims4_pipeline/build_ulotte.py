"""Bind Grab3D's CC0 Dachshund to alRig and export Ulotte.

blender -b -t 2 --python-exit-code 1 --python scripts/sims4_pipeline/build_ulotte.py -- source.glb
Source: https://grab3d.com/models/animals/dachshund/ (rigged GLB)
"""

import argparse
import sys
from collections import defaultdict
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

PROJECT = Path(__file__).resolve().parents[2]
REFERENCE = PROJECT / 'public/models/sims4_dog_al_reference.glb'
OUTPUT = PROJECT / 'public/characters/ulotte/ulotte_alrig.glb'


def smoothstep(low, high, value):
    proportion = np.clip((value - low) / (high - low), 0, 1)
    return proportion * proportion * (3 - 2 * proportion)


def paint_coat(mesh):
    """Use a linear vertex tint over the original fur, nose and eye texture."""
    coords = np.empty((len(mesh.vertices), 3), dtype=np.float32)
    mesh.vertices.foreach_get('co', coords.ravel())
    x, y, z = coords.T
    legs = 1 - smoothstep(0.047, 0.079, z)
    cheeks = smoothstep(0.267, 0.302, -y) * (1 - smoothstep(0.292, 0.322, z))
    cheeks *= 1 - smoothstep(0.028, 0.048, np.abs(x))
    brows = np.zeros_like(z)
    for eye_x, eye_y in ((0.027, -0.302), (-0.033, -0.298)):
        distance = ((x - eye_x) / 0.019) ** 2 + ((y - eye_y) / 0.023) ** 2 + ((z - 0.350) / 0.016) ** 2
        brows = np.maximum(brows, 1 - smoothstep(0.38, 1, distance))
    breast = (1 - smoothstep(0.4, 1, ((x + 0.015) / 0.054) ** 2 + ((z - 0.156) / 0.064) ** 2))
    breast *= smoothstep(0.175, 0.223, -y)
    tan = np.maximum.reduce((legs, cheeks, brows, breast))
    black = np.array([0.035, 0.085, 0.20], dtype=np.float32)
    brown = np.array([0.51, 0.57, 0.68], dtype=np.float32)
    rgba = np.ones((len(x), 4), dtype=np.float32)
    rgba[:, :3] = black + tan[:, None] * (brown - black)
    color = mesh.color_attributes.new(name='Black and tan coat', type='BYTE_COLOR', domain='POINT')
    color.data.foreach_set('color', rgba.ravel())
    mesh.color_attributes.active_color = color


def anatomical_mapping(points):
    # The source bones provide the actual pivots and existing skin weights.
    links = {
        'ROOT_bind': 'hips', 'Spine0': 'spine_02', 'Spine2': 'spine2',
        'Spine3': 'spine_04', 'Spine4': 'spine_05', 'Spine5': 'chest',
        'Neck0': 'neck_01', 'Neck1': 'neck1', 'Neck2': 'neck_03',
        'Neck3': 'neck2', 'Head': 'head',
    }
    links.update({f'Tail{index}': source for index, source in enumerate((
        'tail1', 'tail_02', 'tail2', 'tail_04', 'tail3', 'tail_06', 'tail4', 'tail_08', 'tail_09',
    ))})
    for side in ('L', 'R'):
        links.update({f'{side}_{target}': source.format(s=side) for target, source in {
            'Clavicle': 'clavicle.{s}', 'UpperArm': 'frontUpr.{s}',
            'Forearm': 'frontLwr.{s}', 'Hand': 'frontHorselink.{s}',
            'Mid0': 'frontLeg.{s}_05', 'Mid1': 'frontToe.{s}',
            'Thigh': 'rearLeg.{s}_01', 'Calf': 'rearLwr.{s}',
            'Foot': 'rearHorselink.{s}', 'Toe0': 'rearLeg.{s}_04', 'Toe1': 'rearLeg.{s}_05',
            'Ear0': 'ear.{s}_01', 'Ear1': 'ear.{s}_02', 'Ear2': 'ear.{s}_03',
        }.items()})
    positions = {f'b__{target}__': points[source] for target, source in links.items()}
    positions['b__ROOT__'] = Vector((0, 0, 0))
    positions['b__Pelvis__'] = points['hips']
    positions['b__Spine1__'] = points['spine_02'].lerp(points['spine2'], 0.5)
    for side in ('L', 'R'):
        # The source toe bones spread sideways across the pads. alRig bends
        # the toes forwards from the ball of the foot.
        wrist = points[f'frontHorselink.{side}']
        toe = points[f'frontLeg.{side}_05']
        positions[f'b__{side}_Mid0__'] = wrist.lerp(toe, 0.5)
        positions[f'b__{side}_Mid1__'] = toe.copy()
        positions[f'b__{side}_Clavicle__'].y = points['chest'].y
    # Eye and nose centres are measured on the source mesh, which has no facial bones.
    for side, eye in (('L', (0.026, -0.304, 0.334)), ('R', (-0.038, -0.299, 0.335))):
        positions[f'b__CAS_{side}_Eye__'] = positions[f'b__{side}_Eye__'] = Vector(eye)
        positions[f'b__CAS_{side}_Ear__'] = points[f'ear.{side}_01']
    positions['b__CAS_NoseTip__'] = positions['b__NoseTip__'] = Vector((0.003, -0.369, 0.294))

    groups = {source: f'b__{target}__' for target, source in links.items()}
    groups.update({
        'root': 'b__ROOT_bind__', 'head_01': 'b__Head__', 'head_02': 'b__Head__', 'tail_10': 'b__Tail8__',
        'ear.L': 'b__L_Ear2__', 'ear.R': 'b__R_Ear2__',
    })
    for side in ('L', 'R'):
        groups[f'frontToe.{side}'] = f'b__{side}_Mid0__'
        groups[f'rearToe.{side}'] = groups[f'rearLeg.{side}_05'] = f'b__{side}_Toe0__'
    return positions, groups


def align_stance(mesh, positions):
    """Use the front and rear feet to establish alRig's straight walking axis."""
    front = positions['b__L_Mid0__'].lerp(positions['b__R_Mid0__'], 0.5)
    hind = positions['b__L_Toe0__'].lerp(positions['b__R_Toe0__'], 0.5)
    center = front.lerp(hind, 0.5)
    forward = (front - hind).to_2d().to_3d()
    rotation = forward.rotation_difference(Vector((0, -1, 0))).to_matrix().to_4x4()
    transform = rotation @ Matrix.Translation(Vector((-center.x, -center.y, 0)))
    mesh.transform(transform)
    for name in positions:
        positions[name] = transform @ positions[name]
    positions['b__ROOT__'] = Vector((0, 0, 0))
    for name in ('ROOT_bind', 'Pelvis', *(f'Spine{i}' for i in range(6))):
        positions[f'b__{name}__'].x = 0

    # Keep the limb pivots mirrored while leaving the sculpted asymmetry in the skin.
    for name in ('Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Mid0', 'Mid1', 'Thigh', 'Calf', 'Foot', 'Toe0', 'Toe1'):
        left, right = positions[f'b__L_{name}__'], positions[f'b__R_{name}__']
        middle = left.lerp(right, 0.5)
        half_width = (left.x - right.x) / 2
        left.xyz = (half_width, middle.y, middle.z)
        right.xyz = (-half_width, middle.y, middle.z)


def bind(mesh, armature, positions, mapping):
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.mode_set(mode='EDIT')
    bones = armature.data.edit_bones
    rest = {bone.name: bone.head.copy() for bone in bones}
    spine = 'b__Spine5__'
    pelvis = 'b__ROOT_bind__'
    torso_scale = (positions[spine] - positions[pelvis]).length / (rest[spine] - rest[pelvis]).length
    for bone in bones:
        bone.use_connect = False
    for bone in bones:
        if bone.name not in positions:
            parent = bone.parent.name
            positions[bone.name] = positions[parent] + (rest[bone.name] - rest[parent]) * torso_scale
        bone.translate(positions[bone.name] - bone.head)
    bpy.ops.object.mode_set(mode='OBJECT')

    groups = {group.index: mapping[group.name] for group in mesh.vertex_groups}
    paw_joints = {}
    for side in ('L', 'R'):
        for chain, paw in ((('Forearm', 'Hand'), 'Mid0'), (('Calf', 'Foot'), 'Toe0')):
            paw_name = f'b__{side}_{paw}__'
            ankle = positions[f'b__{side}_{chain[-1]}__'].z
            sole = positions[paw_name].z
            for name in chain:
                paw_joints[f'b__{side}_{name}__'] = (paw_name, ankle, sole)
    weights = defaultdict(list)
    for vertex in mesh.data.vertices:
        merged = defaultdict(float)
        for influence in vertex.groups:
            joint = groups[influence.group]
            weight = influence.weight
            if joint in paw_joints:
                paw, ankle, sole = paw_joints[joint]
                # The pad follows a single bone. Above the ball of the foot,
                # blend into the wrist or hock so the leg can still flex.
                paw_share = float(smoothstep(sole, ankle, ankle + sole - vertex.co.z))
                merged[paw] += weight * paw_share
                weight *= 1 - paw_share
            merged[joint] += weight
        strongest = sorted(merged.items(), key=lambda item: item[1], reverse=True)[:4]
        total = sum(weight for _, weight in strongest)
        if not total:
            raise ValueError(f'Unweighted Ulotte vertex {vertex.index}')
        for name, weight in strongest:
            weights[name].append((vertex.index, weight / total))
    mesh.vertex_groups.clear()
    for name, values in weights.items():
        group = mesh.vertex_groups.new(name=name)
        for index, weight in values:
            group.add([index], weight, 'REPLACE')
    mesh.parent = armature
    modifier = mesh.modifiers.new('alRig skin', 'ARMATURE')
    modifier.object = armature


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--output', type=Path, default=OUTPUT)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(args.source))
    source_rig = next(obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE')
    mesh = next(obj for obj in source_rig.children if obj.type == 'MESH')
    points = {bone.name: source_rig.matrix_world @ bone.head_local for bone in source_rig.data.bones}
    mesh.parent = None
    mesh.modifiers.clear()
    for obj in list(bpy.context.scene.objects):
        if obj != mesh:
            bpy.data.objects.remove(obj, do_unlink=True)
    mesh.name = 'Ulotte'
    mesh['source'] = 'Grab3D Dachshund · CC0 1.0 · https://grab3d.com/models/animals/dachshund/'

    # Keep the original UVs and weights while reducing the 300,000-triangle source for the live scene.
    bpy.context.view_layer.objects.active = mesh
    decimate = mesh.modifiers.new('Studio mesh', 'DECIMATE')
    decimate.ratio = 0.26
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    paint_coat(mesh.data)
    material = mesh.data.materials[0]
    material.name = 'Ulotte black and tan'
    shader = next(node for node in material.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    for channel, value in (('Metallic', 0), ('Roughness', 0.61), ('Specular IOR Level', 0.28)):
        socket = shader.inputs[channel]
        for link in list(socket.links):
            material.node_tree.links.remove(link)
        socket.default_value = value

    bpy.ops.import_scene.gltf(filepath=str(REFERENCE))
    armature = next(obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE')
    armature.name = 'Sims4_alRig'
    for obj in list(bpy.context.scene.objects):
        if obj not in (armature, mesh):
            bpy.data.objects.remove(obj, do_unlink=True)
    positions, mapping = anatomical_mapping(points)
    align_stance(mesh.data, positions)
    bind(mesh, armature, positions, mapping)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(args.output), export_animations=False, export_extras=True,
        export_vertex_color='ACTIVE', export_draco_mesh_compression_enable=True,
    )


if __name__ == '__main__':
    main()
