#!/usr/bin/env python3
"""
convert_sims4_to_glb.py — Headless Blender CLI script that imports extracted
The Sims 4 RIG (0x8EAF13DE) and CLIP (0x6B20C4F3 / _pilC3S_) assets, builds
an articulated Sims 4 reference mannequin + full 165-bone armature, attaches
each animation as a distinct Blender NLA track (stitching L/R locomotion pairs
into seamless looping cycles), and exports `public/models/sims4_reference_animations.glb`.

Usage:
  blender --background --python scripts/sims4_pipeline/convert_sims4_to_glb.py -- \
    --input scratch/sims4_extracted \
    --output public/models/sims4_reference_animations.glb
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import bpy
import bmesh
from mathutils import Euler, Matrix, Quaternion, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from sims4_formats import (
    Sims4Clip,
    Sims4Rig,
    parse_clip,
    parse_rig,
    stitch_locomotion_pair,
)

# Sims 4 is Y-up (+Z forward, +X character left, meters).
# Blender is Z-up (-Y forward, +X character left, meters).
# Rx(+90°) maps S4 (x, y, z) -> Blender (x, -z, y), and Blender's glTF exporter
# (export_yup=True, Rx(-90°)) maps it cleanly back to glTF Y-up (+Z forward).
S4_TO_BLENDER = Matrix.Rotation(math.radians(90.0), 4, "X")


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def s4_quat_to_blender(q_xyzw: Tuple[float, float, float, float]) -> Quaternion:
    """Convert Sims 4 (x, y, z, w) tuple to Blender mathutils.Quaternion(w, x, y, z)."""
    q = Quaternion((q_xyzw[3], q_xyzw[0], q_xyzw[1], q_xyzw[2]))
    if q.magnitude > 1e-12:
        q.normalize()
    else:
        q = Quaternion((1.0, 0.0, 0.0, 0.0))
    return q


def s4_local_matrix(
    pos: Tuple[float, float, float],
    quat_xyzw: Tuple[float, float, float, float],
    scale: Tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> Matrix:
    t = Matrix.Translation(Vector(pos))
    r = s4_quat_to_blender(quat_xyzw).to_matrix().to_4x4()
    s = Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    return t @ r @ s


def compute_rig_matrices(rig: Sims4Rig) -> Tuple[List[Matrix], List[Matrix], List[Matrix]]:
    """
    Compute per-bone:
      - rest_local_s4[i]: local-to-parent rest matrix in S4 space
      - rest_arm_s4[i]:   armature-space rest matrix in S4 space
      - rest_arm_bl[i]:   armature-space rest matrix in Blender Z-up space
    """
    n = len(rig.bones)
    rest_local_s4: List[Matrix] = [Matrix.Identity(4)] * n
    rest_arm_s4: List[Matrix] = [Matrix.Identity(4)] * n
    rest_arm_bl: List[Matrix] = [Matrix.Identity(4)] * n

    for i, bone in enumerate(rig.bones):
        ml = s4_local_matrix(bone.pos, bone.quat, bone.scale)
        rest_local_s4[i] = ml
        if bone.parent < 0:
            ma = ml
        else:
            ma = rest_arm_s4[bone.parent] @ ml
        rest_arm_s4[i] = ma
        rest_arm_bl[i] = S4_TO_BLENDER @ ma

    return rest_local_s4, rest_arm_s4, rest_arm_bl


def build_armature(rig: Sims4Rig, rest_arm_bl: List[Matrix]) -> bpy.types.Object:
    """Create the Blender Armature matching auRig exact joint frames."""
    arm_data = bpy.data.armatures.new("Sims4_auRig")
    arm_data.display_type = "STICK"
    arm_obj = bpy.data.objects.new("Sims4_auRig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    # Compute visual bone lengths from distance to first direct child (fallback 0.04m)
    children_map: Dict[int, List[int]] = {}
    for b in rig.bones:
        if b.parent >= 0:
            children_map.setdefault(b.parent, []).append(b.index)

    edit_bones: List[bpy.types.EditBone] = []
    for i, b in enumerate(rig.bones):
        eb = arm_data.edit_bones.new(b.name)
        m = rest_arm_bl[i]
        head = m.translation
        kids = children_map.get(i, [])
        length = 0.04
        if kids:
            dists = [(rest_arm_bl[k].translation - head).length for k in kids]
            non_zero = [d for d in dists if d > 0.015]
            if non_zero:
                length = min(max(min(non_zero), 0.03), 0.25)
        eb.head = Vector((0.0, 0.0, 0.0))
        eb.tail = Vector((0.0, length, 0.0))
        eb.matrix = m
        eb.use_connect = False
        edit_bones.append(eb)

    for i, b in enumerate(rig.bones):
        if b.parent >= 0:
            edit_bones[i].parent = edit_bones[b.parent]

    bpy.ops.object.mode_set(mode="OBJECT")

    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"

    return arm_obj


def make_material(
    name: str,
    rgba: Tuple[float, float, float, float],
    roughness: float = 0.45,
    metallic: float = 0.05,
    emission: Optional[Tuple[float, float, float]] = None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.diffuse_color = rgba
    if mat.node_tree is None:
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.node_tree else None
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def _add_tapered_limb(
    bm: bmesh.types.BMesh,
    p0: Vector,
    p1: Vector,
    r0: float,
    r1: float,
    mat_idx: int,
    bone_idx: int,
    dvert_layer,
    segments: int = 12,
    squash_y: float = 1.0,
) -> None:
    """Create a smooth tapered cylinder/capsule segment between p0 and p1 weighted to bone_idx."""
    axis = p1 - p0
    length = axis.length
    if length < 1e-4:
        return
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(axis.normalized())
    mid = (p0 + p1) * 0.5
    xf = Matrix.Translation(mid) @ quat.to_matrix().to_4x4() @ Matrix.Diagonal((1.0, squash_y, 1.0, 1.0))

    res = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r1,
        depth=length,
        matrix=xf,
    )
    verts = res["verts"]
    for v in verts:
        v[dvert_layer][bone_idx] = 1.0
    vert_set = set(verts)
    for f in bm.faces:
        if all(v in vert_set for v in f.verts):
            f.material_index = mat_idx
            f.smooth = True


def _add_ellipsoid(
    bm: bmesh.types.BMesh,
    center: Vector,
    radii: Tuple[float, float, float],
    mat_idx: int,
    bone_idx: int,
    dvert_layer,
    segments: int = 14,
    ring_count: int = 10,
) -> None:
    xf = Matrix.Translation(center) @ Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
    res = bmesh.ops.create_uvsphere(
        bm,
        u_segments=segments,
        v_segments=ring_count,
        radius=1.0,
        matrix=xf,
    )
    verts = res["verts"]
    for v in verts:
        v[dvert_layer][bone_idx] = 1.0
    vert_set = set(verts)
    for f in bm.faces:
        if all(v in vert_set for v in f.verts):
            f.material_index = mat_idx
            f.smooth = True


def _add_plumbob(
    bm: bmesh.types.BMesh,
    center: Vector,
    radius: float,
    half_height: float,
    mat_idx: int,
    bone_idx: int,
    dvert_layer,
) -> None:
    """Create a classic faceted diamond plumbob above the head."""
    ring = []
    for k in range(6):
        ang = k * (2.0 * math.pi / 6.0)
        v = bm.verts.new(center + Vector((math.cos(ang) * radius, math.sin(ang) * radius, 0.0)))
        v[dvert_layer][bone_idx] = 1.0
        ring.append(v)
    top = bm.verts.new(center + Vector((0.0, 0.0, half_height)))
    bot = bm.verts.new(center + Vector((0.0, 0.0, -half_height)))
    top[dvert_layer][bone_idx] = 1.0
    bot[dvert_layer][bone_idx] = 1.0

    for k in range(6):
        v1 = ring[k]
        v2 = ring[(k + 1) % 6]
        f1 = bm.faces.new((v1, v2, top))
        f1.material_index = mat_idx
        f1.smooth = False
        f2 = bm.faces.new((v2, v1, bot))
        f2.material_index = mat_idx
        f2.smooth = False


def build_reference_mannequin(
    rig: Sims4Rig,
    rest_arm_bl: List[Matrix],
    arm_obj: bpy.types.Object,
) -> Tuple[bpy.types.Object, float]:
    """
    Build an articulated, skinned reference mannequin mesh bound to the auRig
    armature so scale, facing direction, foot grounding, and limb fluidity can
    be directly compared against other characters in Three.js.

    Returns (mesh_obj, measured_height_meters).
    """
    mesh_data = bpy.data.meshes.new("Sims4_ReferenceMannequin")
    mesh_obj = bpy.data.objects.new("Sims4_ReferenceMannequin", mesh_data)
    bpy.context.scene.collection.objects.link(mesh_obj)

    mat_body = make_material("Sims4_Mannequin_Body", (0.24, 0.56, 0.72, 1.0), roughness=0.42, metallic=0.08)
    mat_joint = make_material("Sims4_Mannequin_Joint", (0.14, 0.22, 0.30, 1.0), roughness=0.35, metallic=0.25)
    mat_visor = make_material("Sims4_Mannequin_Visor", (0.92, 0.96, 1.0, 1.0), roughness=0.2, metallic=0.1)
    mat_plumbob = make_material(
        "Sims4_Plumbob",
        (0.12, 0.88, 0.34, 1.0),
        roughness=0.15,
        metallic=0.05,
        emission=(0.15, 0.95, 0.38),
        emission_strength=0.45,
    )
    for m in (mat_body, mat_joint, mat_visor, mat_plumbob):
        mesh_data.materials.append(m)

    # Create vertex groups matching bone indices
    for b in rig.bones:
        mesh_obj.vertex_groups.new(name=b.name)

    def bpos(name: str) -> Optional[Vector]:
        idx = rig.index_by_name.get(name)
        return rest_arm_bl[idx].translation.copy() if idx is not None else None

    def bidx(name: str) -> Optional[int]:
        return rig.index_by_name.get(name)

    bm = bmesh.new()
    dvert_layer = bm.verts.layers.deform.new()

    # Limb segments: (start_bone, end_bone, weight_bone, r0, r1, squash_y)
    segments = [
        ("b__Spine0__", "b__Spine1__", "b__Spine0__", 0.118, 0.120, 0.72),
        ("b__Spine1__", "b__Spine2__", "b__Spine1__", 0.122, 0.145, 0.72),
        ("b__Spine2__", "b__Neck__", "b__Spine2__", 0.142, 0.068, 0.72),
        ("b__Neck__", "b__Head__", "b__Neck__", 0.052, 0.048, 1.0),
        ("b__L_Clavicle__", "b__L_UpperArm__", "b__L_Clavicle__", 0.058, 0.050, 1.0),
        ("b__R_Clavicle__", "b__R_UpperArm__", "b__R_Clavicle__", 0.058, 0.050, 1.0),
        ("b__L_UpperArm__", "b__L_Forearm__", "b__L_UpperArm__", 0.048, 0.040, 1.0),
        ("b__R_UpperArm__", "b__R_Forearm__", "b__R_UpperArm__", 0.048, 0.040, 1.0),
        ("b__L_Forearm__", "b__L_Hand__", "b__L_Forearm__", 0.038, 0.028, 1.0),
        ("b__R_Forearm__", "b__R_Hand__", "b__R_Forearm__", 0.038, 0.028, 1.0),
        ("b__L_Hand__", "b__L_Mid1__", "b__L_Hand__", 0.032, 0.026, 0.55),
        ("b__R_Hand__", "b__R_Mid1__", "b__R_Hand__", 0.032, 0.026, 0.55),
        ("b__L_Thigh__", "b__L_Calf__", "b__L_Thigh__", 0.076, 0.054, 1.0),
        ("b__R_Thigh__", "b__R_Calf__", "b__R_Thigh__", 0.076, 0.054, 1.0),
        ("b__L_Calf__", "b__L_Foot__", "b__L_Calf__", 0.052, 0.036, 1.0),
        ("b__R_Calf__", "b__R_Foot__", "b__R_Calf__", 0.052, 0.036, 1.0),
        ("b__L_Foot__", "b__L_Toe__", "b__L_Foot__", 0.042, 0.036, 0.65),
        ("b__R_Foot__", "b__R_Toe__", "b__R_Foot__", 0.042, 0.036, 0.65),
    ]

    for a_name, b_name, w_name, r0, r1, squash in segments:
        pa, pb, wi = bpos(a_name), bpos(b_name), bidx(w_name)
        if pa is not None and pb is not None and wi is not None:
            _add_tapered_limb(bm, pa, pb, r0, r1, 0, wi, dvert_layer, squash_y=squash)

    # Hip block & shoulder/elbow/knee/ankle joint spheres
    pelvis_p = bpos("b__Pelvis__")
    pelvis_i = bidx("b__Pelvis__")
    if pelvis_p is not None and pelvis_i is not None:
        _add_ellipsoid(bm, pelvis_p - Vector((0.0, 0.0, 0.08)), (0.145, 0.095, 0.095), 0, pelvis_i, dvert_layer)

    joints = [
        ("b__L_UpperArm__", 0.052),
        ("b__R_UpperArm__", 0.052),
        ("b__L_Forearm__", 0.042),
        ("b__R_Forearm__", 0.042),
        ("b__L_Hand__", 0.030),
        ("b__R_Hand__", 0.030),
        ("b__L_Thigh__", 0.072),
        ("b__R_Thigh__", 0.072),
        ("b__L_Calf__", 0.054),
        ("b__R_Calf__", 0.054),
        ("b__L_Foot__", 0.038),
        ("b__R_Foot__", 0.038),
    ]
    for jname, r in joints:
        jp, ji = bpos(jname), bidx(jname)
        if jp is not None and ji is not None:
            _add_ellipsoid(bm, jp, (r, r, r), 1, ji, dvert_layer, segments=10, ring_count=8)

    # Flat sole pads under feet/toes resting precisely at Z = 0 in Blender (Y = 0 in glTF)
    for side in ("L", "R"):
        foot_p = bpos(f"b__"+side+"_Foot__")
        toe_p = bpos(f"b__"+side+"_Toe__")
        foot_i = bidx(f"b__"+side+"_Foot__")
        toe_i = bidx(f"b__"+side+"_Toe__")
        if foot_p is not None and toe_p is not None and foot_i is not None:
            sole_center = Vector((foot_p.x, (foot_p.y + toe_p.y) * 0.5, 0.022))
            _add_ellipsoid(bm, sole_center, (0.046, 0.115, 0.022), 1, foot_i, dvert_layer, segments=10, ring_count=8)
        if toe_p is not None and toe_i is not None:
            toe_tip = Vector((toe_p.x, toe_p.y - 0.035, 0.018))
            _add_ellipsoid(bm, toe_tip, (0.040, 0.045, 0.018), 0, toe_i, dvert_layer, segments=10, ring_count=8)

    # Hand paddles
    for side in ("L", "R"):
        hand_p = bpos(f"b__{side}_Hand__")
        mid_p = bpos(f"b__{side}_Mid1__")
        hand_i = bidx(f"b__{side}_Hand__")
        if hand_p is not None and mid_p is not None and hand_i is not None:
            direction = (mid_p - hand_p).normalized()
            palm_center = hand_p + direction * 0.065
            _add_ellipsoid(bm, palm_center, (0.038, 0.022, 0.045), 0, hand_i, dvert_layer, segments=10, ring_count=8)

    # Head aligned to auRig real eye height (b__L_Eye__ at Z=1.745m in Blender)
    # Real adult Sims 4 mesh crown sits ~10cm above eye line (~1.843m).
    head_p = bpos("b__Head__")
    eye_p = bpos("b__L_Eye__")
    head_i = bidx("b__Head__")
    crown_z = 1.843
    if head_p is not None and head_i is not None:
        eye_z = eye_p.z if eye_p is not None else (head_p.z + 0.071)
        head_center = Vector((head_p.x, head_p.y - 0.01, eye_z))
        head_rz = 0.098
        _add_ellipsoid(bm, head_center, (0.078, 0.092, head_rz), 0, head_i, dvert_layer, segments=16, ring_count=12)
        crown_z = head_center.z + head_rz
        # Forward visor strip right on the real Sims 4 eye line (-Y in Blender = +Z in glTF)
        visor_center = Vector((head_center.x, head_center.y - 0.080, eye_z))
        _add_ellipsoid(bm, visor_center, (0.058, 0.022, 0.018), 2, head_i, dvert_layer, segments=12, ring_count=8)

    bm.to_mesh(mesh_data)
    bm.free()

    # Bind body mannequin mesh to Armature
    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    # Build floating Sims Plumbob as a separate skinned mesh so body bounding-box
    # height measurements exclude the floating diamond marker.
    if head_p is not None and head_i is not None:
        pb_data = bpy.data.meshes.new("Sims4_Plumbob")
        pb_obj = bpy.data.objects.new("Sims4_Plumbob", pb_data)
        bpy.context.scene.collection.objects.link(pb_obj)
        pb_data.materials.append(mat_plumbob)
        for b in rig.bones:
            pb_obj.vertex_groups.new(name=b.name)
        pbm = bmesh.new()
        p_dvert = pbm.verts.layers.deform.new()
        plumbob_center = Vector((head_p.x, head_p.y - 0.01, crown_z + 0.24))
        _add_plumbob(pbm, plumbob_center, radius=0.052, half_height=0.11, mat_idx=0, bone_idx=head_i, dvert_layer=p_dvert)
        pbm.to_mesh(pb_data)
        pbm.free()
        pb_obj.parent = arm_obj
        pb_mod = pb_obj.modifiers.new(name="Armature", type="ARMATURE")
        pb_mod.object = arm_obj

    return mesh_obj, crown_z


def create_action_for_clip(
    arm_obj: bpy.types.Object,
    rig: Sims4Rig,
    rest_local_s4: List[Matrix],
    clip: Sims4Clip,
    action_name: str,
) -> bpy.types.Action:
    """
    Create a Blender 5.x slotted Action + F-curves for a decoded Sims4Clip
    and push it onto a dedicated NLA track on arm_obj.
    """
    act = bpy.data.actions.new(name=action_name)
    act.use_fake_user = True
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    slot = act.slots.new(id_type="OBJECT", name=arm_obj.name)
    layer = act.layers.new(name="Sims4Layer")
    strip = layer.strips.new(type="KEYFRAME")
    cbag = strip.channelbag(slot, ensure=True)

    rest_inv = [m.inverted() for m in rest_local_s4]

    for bone_hash, track in clip.tracks.items():
        b_idx = rig.index_by_hash.get(bone_hash)
        if b_idx is None:
            continue
        bone = rig.bones[b_idx]
        if bone.name not in arm_obj.pose.bones:
            continue

        # Collect all ticks touched by pos / rot / scale for this bone
        pos_map = {t: v for t, v in track.positions}
        rot_map = {t: q for t, q in track.rotations}
        sca_map = {t: s for t, s in track.scales}
        ticks = sorted(set(pos_map.keys()) | set(rot_map.keys()) | set(sca_map.keys()))
        if not ticks:
            continue

        def sample_map(m: Dict[int, Tuple], tick: int, sorted_keys: List[int], default: Tuple, is_quat: bool = False) -> Tuple:
            if not sorted_keys:
                return default
            if tick in m:
                return m[tick]
            if tick <= sorted_keys[0]:
                return m[sorted_keys[0]]
            if tick >= sorted_keys[-1]:
                return m[sorted_keys[-1]]
            # Find bracketing keys
            lo = sorted_keys[0]
            hi = sorted_keys[-1]
            for k in sorted_keys:
                if k < tick:
                    lo = k
                elif k > tick:
                    hi = k
                    break
            t = (tick - lo) / float(hi - lo)
            va, vb = m[lo], m[hi]
            if is_quat:
                qa = s4_quat_to_blender(va)
                qb = s4_quat_to_blender(vb)
                qm = qa.slerp(qb, t)
                return (qm.x, qm.y, qm.z, qm.w)
            return tuple(va[k] + (vb[k] - va[k]) * t for k in range(len(va)))

        pos_keys = sorted(pos_map.keys())
        rot_keys = sorted(rot_map.keys())
        sca_keys = sorted(sca_map.keys())

        has_pos = bool(pos_keys)
        has_rot = bool(rot_keys)
        has_sca = bool(sca_keys)

        loc_samples: List[Tuple[int, Vector]] = []
        rot_samples: List[Tuple[int, Quaternion]] = []
        sca_samples: List[Tuple[int, Vector]] = []
        prev_q: Optional[Quaternion] = None
        m_rest_inv = rest_inv[b_idx]

        for tk in ticks:
            p = sample_map(pos_map, tk, pos_keys, bone.pos, is_quat=False) if has_pos else bone.pos
            q = sample_map(rot_map, tk, rot_keys, bone.quat, is_quat=True) if has_rot else bone.quat
            s = sample_map(sca_map, tk, sca_keys, bone.scale, is_quat=False) if has_sca else bone.scale

            m_clip = s4_local_matrix(p, q, s)
            m_basis = m_rest_inv @ m_clip
            loc, rot, sca = m_basis.decompose()
            rot.normalize()
            if prev_q is not None and rot.dot(prev_q) < 0.0:
                rot = -rot
            prev_q = rot

            frame = tk + 1  # Blender frames are 1-based
            if has_pos:
                loc_samples.append((frame, loc))
            if has_rot:
                rot_samples.append((frame, rot))
            if has_sca:
                sca_samples.append((frame, sca))

        escaped = bone.name.replace('"', '\\"')
        base_path = f'pose.bones["{escaped}"]'

        if loc_samples:
            for ci in range(3):
                fc = cbag.fcurves.new(f"{base_path}.location", index=ci)
                fc.keyframe_points.add(len(loc_samples))
                coords = []
                for fr, v in loc_samples:
                    coords.extend((float(fr), float(v[ci])))
                fc.keyframe_points.foreach_set("co", coords)
                for kp in fc.keyframe_points:
                    kp.interpolation = "LINEAR"
                fc.update()

        if rot_samples:
            for ci in range(4):
                fc = cbag.fcurves.new(f"{base_path}.rotation_quaternion", index=ci)
                fc.keyframe_points.add(len(rot_samples))
                coords = []
                for fr, qv in rot_samples:
                    coords.extend((float(fr), float(qv[ci])))
                fc.keyframe_points.foreach_set("co", coords)
                for kp in fc.keyframe_points:
                    kp.interpolation = "LINEAR"
                fc.update()

        if sca_samples:
            for ci in range(3):
                fc = cbag.fcurves.new(f"{base_path}.scale", index=ci)
                fc.keyframe_points.add(len(sca_samples))
                coords = []
                for fr, sv in sca_samples:
                    coords.extend((float(fr), float(sv[ci])))
                fc.keyframe_points.foreach_set("co", coords)
                for kp in fc.keyframe_points:
                    kp.interpolation = "LINEAR"
                fc.update()

    # Push onto a dedicated NLA track so glTF exporter outputs every clip cleanly
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = action_name
    nla_strip = track.strips.new(action_name, 1, act)
    nla_strip.action_slot = slot
    nla_strip.frame_start = 1
    nla_strip.frame_end = max(2, clip.tick_count)
    return act


def render_preview_image(arm_obj: bpy.types.Object, out_png: Path, sample_action: Optional[bpy.types.Action] = None) -> None:
    """Fast headless EEVEE/Workbench render of the rigged Sims 4 mannequin for visual verification."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = 960
    scene.render.resolution_y = 720
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(out_png)
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_shadows = True

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    # 3/4 front view (character faces -Y in Blender)
    cam_obj.location = Vector((1.8, -3.1, 1.35))
    direction = Vector((0.0, 0.0, 0.98)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    if sample_action is not None:
        arm_obj.animation_data.action = sample_action
        if sample_action.slots:
            arm_obj.animation_data.action_slot = sample_action.slots[0]
        scene.frame_set(min(15, int(sample_action.frame_range[1])))
        bpy.context.view_layer.update()

    out_png.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.render.render(write_still=True)

    # Clean up preview camera and active action before glTF export
    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.cameras.remove(cam_data, do_unlink=True)
    arm_obj.animation_data.action = None


def parse_blender_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    p = argparse.ArgumentParser(description="Convert extracted Sims 4 RIG + CLIPs to glTF/GLB via Blender CLI.")
    p.add_argument("--input", required=True, help="Dossier contenant manifest.json, .rig et clips/*.clip")
    p.add_argument("--output", default="public/models/sims4_reference_animations.glb", help="Chemin du fichier GLB unique")
    p.add_argument("--split-clips", default=None, help="Optionnel : dossier pour exporter aussi un GLB séparé par animation")
    p.add_argument("--render-preview", default=None, help="Optionnel : chemin PNG d'un rendu rapide de contrôle")
    p.add_argument("--keep-half-steps", action="store_true", help="Conserver aussi les demi-pas L/R bruts en plus des cycles assemblés")
    return p.parse_args(argv)


def main() -> int:
    args = parse_blender_args()
    in_dir = Path(args.input).resolve()
    manifest_path = in_dir / "manifest.json"
    if not manifest_path.is_file():
        print(f"[sims4-blender] manifest.json introuvable : {manifest_path}", file=sys.stderr)
        return 2

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    rig_path = in_dir / manifest["rig"]["file"]
    rig = parse_rig(rig_path.read_bytes())
    print(f"[sims4-blender] RIG chargé : {rig_path.name} ({len(rig.bones)} os)")

    clear_scene()
    bpy.context.scene.render.fps = 30
    bpy.context.scene.render.fps_base = 1.0

    rest_local_s4, _rest_arm_s4, rest_arm_bl = compute_rig_matrices(rig)
    arm_obj = build_armature(rig, rest_arm_bl)
    _mesh_obj, crown_height_m = build_reference_mannequin(rig, rest_arm_bl, arm_obj)

    # Parse all extracted clips and group any stitch_pair locomotion halves
    parsed_entries: List[Tuple[Dict, Sims4Clip]] = []
    pair_buckets: Dict[str, Dict[str, Tuple[Dict, Sims4Clip]]] = {}
    pair_order: List[str] = []

    for item in manifest["clips"]:
        clip_file = in_dir / item["file"]
        if not clip_file.is_file():
            print(f"[sims4-blender] CLIP manquant ignoré : {clip_file}", file=sys.stderr)
            continue
        clip_obj = parse_clip(clip_file.read_bytes())
        pair_id = item.get("stitch_pair")
        if pair_id:
            if pair_id not in pair_buckets:
                pair_buckets[pair_id] = {}
                pair_order.append(pair_id)
            pair_buckets[pair_id][item.get("stitch_role", "L")] = (item, clip_obj)
            if args.keep_half_steps:
                parsed_entries.append((item, clip_obj))
        else:
            parsed_entries.append((item, clip_obj))

    # Build final ordered animation list (stitched walk/jog cycles + individual clips)
    final_anims: List[Tuple[str, str, str, str, Sims4Clip]] = []
    # (anim_id, label, category, source_clip_name, Sims4Clip)

    # Insert idle clips first, then stitched locomotion, then dance/wave/talk/custom
    idle_entries = [(it, cl) for it, cl in parsed_entries if it.get("category") == "idle"]
    other_entries = [(it, cl) for it, cl in parsed_entries if it.get("category") != "idle"]

    for it, cl in idle_entries:
        final_anims.append((it["id"], it["label"], it["category"], it["clip"], cl))

    for pid in pair_order:
        bucket = pair_buckets[pid]
        if "L" in bucket and "R" in bucket:
            meta_l, clip_l = bucket["L"]
            meta_r, clip_r = bucket["R"]
            stitched = stitch_locomotion_pair(clip_l, clip_r, pid)
            label = meta_l.get("stitch_label", pid)
            category = meta_l.get("category", "walk")
            final_anims.append((pid, label, category, f"{meta_l['clip']} + {meta_r['clip']}", stitched))
        else:
            for role_item, role_clip in bucket.values():
                final_anims.append((role_item["id"], role_item["label"], role_item["category"], role_item["clip"], role_clip))

    for it, cl in other_entries:
        final_anims.append((it["id"], it["label"], it["category"], it["clip"], cl))

    print(f"[sims4-blender] Création de {len(final_anims)} pistes NLA sur {arm_obj.name}...")
    exported_meta_clips: List[Dict] = []
    preview_action: Optional[bpy.types.Action] = None

    for anim_id, label, category, source_name, clip_obj in final_anims:
        act = create_action_for_clip(arm_obj, rig, rest_local_s4, clip_obj, anim_id)
        if preview_action is None and category in ("dance", "wave", "walk"):
            preview_action = act
        exported_meta_clips.append({
            "id": anim_id,
            "name": anim_id,
            "label": label,
            "category": category,
            "sourceClip": source_name,
            "ticks": clip_obj.tick_count,
            "fps": round(clip_obj.fps, 2),
            "duration": round(clip_obj.duration, 3),
            "animatedBones": len(clip_obj.tracks),
        })
        print(f"  + {anim_id:24s} [{category:6s}] {clip_obj.tick_count:3d} ticks ({clip_obj.duration:.2f}s, {len(clip_obj.tracks)} os)")

    # Ensure no active action overrides NLA tracks during export
    arm_obj.animation_data.action = None
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()

    if args.render_preview:
        render_preview_image(arm_obj, Path(args.render_preview).resolve(), preview_action)
        print(f"[sims4-blender] Aperçu rendu : {args.render_preview}")

    out_glb = Path(args.output).resolve()
    out_glb.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_nla_strips_merged_animation_name="",
        export_frame_range=False,
        export_frame_step=1,
        export_force_sampling=False,
        export_optimize_animation_size=True,
        export_skins=True,
        export_all_influences=False,
        export_materials="EXPORT",
    )

    glb_size = out_glb.stat().st_size
    print(f"[sims4-blender] GLB exporté : {out_glb} ({glb_size / 1024:.1f} Ko, {len(exported_meta_clips)} animations)")

    # Write companion metadata JSON for the Three.js UI
    meta_path = out_glb.with_suffix(".meta.json")
    meta_payload = {
        "rigName": "auRig",
        "rigInstance": manifest["rig"]["instance_hex"],
        "boneCount": len(rig.bones),
        "restHeightMeters": round(crown_height_m, 4),
        "restHeightCm": round(crown_height_m * 100.0, 1),
        "coordinateSystem": "glTF Y-up, +Z forward, meters (scale x100 for room-3d cm)",
        "glbSizeBytes": glb_size,
        "clips": exported_meta_clips,
    }
    meta_path.write_text(json.dumps(meta_payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[sims4-blender] Métadonnées : {meta_path}")

    # Optional: export individual per-clip GLB files
    if args.split_clips:
        split_dir = Path(args.split_clips).resolve()
        split_dir.mkdir(parents=True, exist_ok=True)
        tracks = list(arm_obj.animation_data.nla_tracks)
        for tr in tracks:
            tr.mute = True
        for tr in tracks:
            tr.mute = False
            per_glb = split_dir / f"sims4_{tr.name}.glb"
            bpy.ops.export_scene.gltf(
                filepath=str(per_glb),
                export_format="GLB",
                export_yup=True,
                export_animations=True,
                export_animation_mode="NLA_TRACKS",
                export_nla_strips=True,
                export_force_sampling=True,
                export_optimize_animation_size=True,
                export_skins=True,
                export_materials="EXPORT",
            )
            tr.mute = True
        print(f"[sims4-blender] {len(tracks)} GLB séparés exportés dans {split_dir}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
