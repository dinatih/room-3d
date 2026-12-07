#!/usr/bin/env python3
"""
rebuild_dogs_sims4_rig.py — Rebuild Ushiro (Shiba Inu) and Ulotte HD (Teckel noir)
directly onto the native 178-bone Sims 4 `alRig` skeleton, preserving their existing
high-res geometry, materials, textures, and clean anatomical skin weights.

Usage:
  blender -b -noaudio -t 2 --python-exit-code 1 --python scripts/sims4_pipeline/rebuild_dogs_sims4_rig.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Dict, List

import bpy
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree
import shutil
import tempfile
import zipfile

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from convert_sims4_to_glb import compute_rig_matrices
from sims4_formats import AL_RIG_INSTANCE, DBPFArchive, TYPE_RIG, discover_sims4_dir, parse_rig


DOGS = [
    {
        "id": "ushiro",
        "in_glb": REPO_ROOT / "public/characters/ushiro/ushiro.glb",
        "out_glb": REPO_ROOT / "public/characters/ushiro/ushiro_alrig.glb",
        "ears": "up",
        "fixed_tail": True,
        "shibaa_zip": Path.home() / "3D Resources/animals/shiba-inu-texture-updated.zip",
    },
    {
        "id": "dachshund-sculpt",
        "in_glb": REPO_ROOT / "public/characters/dachshund-sculpt/dog.glb",
        "out_glb": REPO_ROOT / "public/characters/dachshund-sculpt/dog_alrig.glb",
        "ears": "down",
        "fixed_tail": False,
    },
]


def load_shibaa_standing_tail_lookup(zip_path: Path):
    """Evaluate Shibaa.blend's original standing_skeletal.3 tail curl with CorrectiveSmooth."""
    tmp = Path(tempfile.mkdtemp(prefix="shibaa-tail-"))
    with zipfile.ZipFile(zip_path) as archive:
        archive.extractall(tmp)
    bpy.ops.wm.open_mainfile(filepath=str(tmp / "source/Shibaa.blend"))
    sh_arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    if sh_arm.animation_data:
        for tr in list(sh_arm.animation_data.nla_tracks):
            sh_arm.animation_data.nla_tracks.remove(tr)
        st = bpy.data.actions["standing_skeletal.3"]
        sh_arm.animation_data.action = st
        sh_arm.animation_data.action_slot = st.slots[0]
        bpy.context.scene.frame_set(0)
        bpy.context.view_layer.update()

    tail_basis = {
        pb.name: pb.matrix_basis.copy()
        for pb in sh_arm.pose.bones
        if pb.name.rsplit(".", 1)[0].startswith("tail_")
    }

    sh_body = bpy.data.objects["shiba_inu.2"]
    sh_arm.animation_data.action = None
    for pb in sh_arm.pose.bones:
        pb.matrix_basis.identity()
    bpy.context.view_layer.update()
    sh_min_z = min((sh_body.matrix_world @ v.co).z for v in sh_body.data.vertices)

    for pb in sh_arm.pose.bones:
        pb.matrix_basis = tail_basis[pb.name] if pb.name in tail_basis else Matrix.Identity(4)
    bpy.context.view_layer.update()

    deps = bpy.context.evaluated_depsgraph_get()
    ev = sh_body.evaluated_get(deps)
    me = ev.to_mesh()
    uv_layer = me.uv_layers.active.data
    tail_grp_idxs = {
        g.index for g in sh_body.vertex_groups if g.name.rsplit(".", 1)[0].startswith("tail_")
    }
    tail_vert_idxs = {
        v.index
        for v in sh_body.data.vertices
        if any(g.group in tail_grp_idxs and g.weight > 0.0 for g in v.groups)
    }
    entries = []
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            if vi not in tail_vert_idxs:
                continue
            uv = uv_layer[li].uv
            co = (sh_body.matrix_world @ me.vertices[vi].co).copy()
            co.z -= sh_min_z
            entries.append(((uv.x, uv.y), co))
    ev.to_mesh_clear()

    kd = KDTree(len(entries))
    for i, (uv, _) in enumerate(entries):
        kd.insert((uv[0], uv[1], 0.0), i)
    kd.balance()
    shutil.rmtree(tmp, ignore_errors=True)
    return kd, entries


def restore_tail_shape_from_shibaa(meshes: List[bpy.types.Object], kd: KDTree, entries) -> None:
    for obj in meshes:
        tail_grp_idxs = {g.index for g in obj.vertex_groups if g.name.startswith("Tail")}
        if not tail_grp_idxs or not obj.data.uv_layers.active:
            continue
        uv_layer = obj.data.uv_layers.active.data
        v_to_uv = {}
        for poly in obj.data.polygons:
            for li in poly.loop_indices:
                vi = obj.data.loops[li].vertex_index
                if vi not in v_to_uv:
                    u = uv_layer[li].uv
                    v_to_uv[vi] = (u.x, u.y)
        updated = 0
        for v in obj.data.vertices:
            tw = sum(g.weight for g in v.groups if g.group in tail_grp_idxs)
            if tw <= 0.0:
                continue
            u = v_to_uv.get(v.index)
            if u is None:
                continue
            _, idx, dist = kd.find((u[0], u[1], 0.0))
            if dist > 0.01:
                continue
            blend = min(1.0, tw / 0.15)
            v.co = v.co.lerp(entries[idx][1], blend)
            updated += 1
        obj.data.update()
        print(f"[rebuild-dogs-alrig] Restored original standing tail curl on {updated} vertices of {obj.name}")


def build_group_mapping(ears: str, fixed_tail: bool) -> Dict[str, str]:
    ear_prefix = "UpEar" if ears == "up" else "Ear"
    m: Dict[str, str] = {
        "Reference": "b__ROOT_bind__",
        "Hips": "b__Pelvis__",
        "Spine": "b__Spine0__",
        "Spine1": "b__Spine1__",
        "Spine2": "b__Spine2__",
        "Spine3": "b__Spine3__",
        "Spine4": "b__Spine4__",
        "Neck01": "b__Neck0__",
        "Neck02": "b__Neck1__",
        "Neck03": "b__Neck2__",
        "Head": "b__Head__",
        "Muzzle": "b__Head__",
        "head_attach": "b__Head__",
        "UpperJaw": "b__Head__",
        "UpperLip": "b__UpFrontLip__",
        "NoseBridge1": "b__Head__",
        "NoseBridge2": "b__Head__",
        "Jaw": "b__Jaw__",
        "Tongue1": "b__Tongue0__",
        "Tongue2": "b__Tongue1__",
        "Tongue3": "b__Tongue2__",
        "Tongue4": "b__Tongue2__",
        "LeftTongueSide": "b__Tongue1__",
        "RightTongueSide": "b__Tongue1__",
        "breathe l": "b__Chest__",
        "breathe r": "b__Chest__",
        "breathe crotch": "b__Stomach0__",
        "TargetRef1": "b__ROOT_bind__",
        "TargetRef2": "b__ROOT_bind__",
        "l_BackLeg_FootIKTargetSHJnt": "b__L_Toe0__",
        "r_BackLeg_FootIKTargetSHJnt": "b__R_Toe0__",
        "l_FrontLeg_FootIKTargetSHJnt": "b__L_Mid0__",
        "r_FrontLeg_FootIKTargetSHJnt": "b__R_Mid0__",
    }
    for i in range(7):
        m[f"Tail{i + 1:02d}"] = "b__Pelvis__" if fixed_tail else f"b__Tail{i}__"
    for side, s in (("Left", "L"), ("Right", "R")):
        m.update({
            f"{side}Shoulder": f"b__{s}_Clavicle__",
            f"{side}Shoulder01": f"b__{s}_UpperArm__",
            f"{side}Arm": f"b__{s}_Forearm__",
            f"{side}ForeArm": f"b__{s}_Hand__",
            f"{side}Hand": f"b__{s}_Mid0__",
            f"{side}HandMiddle1": f"b__{s}_Mid1__",
            f"{side}HandIndex1": f"b__{s}_Index1__",
            f"{side}HandIndex2": f"b__{s}_Index1__",
            f"{side}HandPinky1": f"b__{s}_Pinky1__",
            f"{side}HandRing1": f"b__{s}_Mid0__",
            f"{side}Pelvis": f"b__{s}_Thigh__",
            f"{side}UpLeg": f"b__{s}_Calf__",
            f"{side}Leg": f"b__{s}_Foot__",
            f"{side}Foot": f"b__{s}_Toe0__",
            f"{side}ToeBase": f"b__{s}_Toe1__",
            f"{side}FootIndex1": f"b__{s}_Toe0__",
            f"{side}FootMiddle1": f"b__{s}_Toe0__",
            f"{side}FootPinky1": f"b__{s}_Toe0__",
            f"{side}FootRing1": f"b__{s}_Toe0__",
            f"{side}Ear": f"b__{s}_{ear_prefix}0__",
            f"{side}Ear2": f"b__{s}_{ear_prefix}1__",
            f"{side}Ear3": f"b__{s}_{ear_prefix}2__",
            f"{side}Eye": f"b__{s}_Eye__",
            f"{side}UpperEyeLid": f"b__{s}_UpLid__",
            f"{side}BottomEyeLid": f"b__{s}_LowLid__",
            f"{side}CornerLip": f"b__{s}_CornerLip__",
            f"{side}Eyebrow1": f"b__{s}_InBrow__",
            f"{side}Eyebrow2": f"b__{s}_MidBrow__",
            f"{side}Eyebrow3": f"b__{s}_OutBrow__",
            f"{side}Nose": "b__NoseTip__",
            f"{side}UpperNose": "b__Head__",
            f"{side}Cheek": "b__Head__",
            f"{side}UpperCheeks": "b__Head__",
            f"{side}UpperLip1": f"b__{s}_UpMidLip__",
            f"{side}UpperLip2": f"b__{s}_UpMidLip__",
            f"{side}UpperLip3": f"b__{s}_UpBackLip__",
            f"{side}UpperTopLip1": "b__Head__",
            f"{side}UpperTopLip2": "b__Head__",
            f"{side}UpperTopLip3": "b__Head__",
        })
    return m


def merge_and_rename_vertex_groups(mesh_obj: bpy.types.Object, mapping: Dict[str, str]) -> None:
    src_names = {g.index: g.name for g in mesh_obj.vertex_groups}
    per_vert: List[Dict[str, float]] = []
    for v in mesh_obj.data.vertices:
        combined: Dict[str, float] = {}
        for g in v.groups:
            if g.weight <= 0.0:
                continue
            old = src_names[g.group]
            target = mapping.get(old, "b__Head__")
            combined[target] = combined.get(target, 0.0) + g.weight
        tot = sum(combined.values())
        if tot > 0.0:
            for k in combined:
                combined[k] /= tot
        per_vert.append(combined)

    mesh_obj.vertex_groups.clear()
    needed = sorted({k for d in per_vert for k in d})
    vg_map = {name: mesh_obj.vertex_groups.new(name=name) for name in needed}
    for vi, weights in enumerate(per_vert):
        for name, w in weights.items():
            if w > 1e-6:
                vg_map[name].add([vi], w, "REPLACE")


def rebuild_dog(spec: Dict, al_rig, rest_arm_bl: List[Matrix]) -> None:
    in_glb: Path = spec["in_glb"]
    out_glb: Path = spec["out_glb"]
    ears: str = spec["ears"]

    shibaa_tail = None
    if spec.get("shibaa_zip") and Path(spec["shibaa_zip"]).is_file():
        shibaa_tail = load_shibaa_standing_tail_lookup(Path(spec["shibaa_zip"]))

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(in_glb))

    old_arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    if old_arm.animation_data:
        for tr in list(old_arm.animation_data.nla_tracks):
            old_arm.animation_data.nla_tracks.remove(tr)
        old_arm.animation_data.action = None
    for pb in old_arm.pose.bones:
        pb.matrix_basis.identity()
    bpy.context.view_layer.update()

    # Capture Studio bind-pose joint coordinates in Blender world space (Z-up, meters)
    studio_pts = {b.name: (old_arm.matrix_world @ b.matrix_local).translation.copy() for b in old_arm.data.bones}

    meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.parent == old_arm]
    for obj in meshes:
        world = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = world
        obj.modifiers.clear()
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Remove old armature, helper empties, and all Pitbull actions
    for obj in list(bpy.data.objects):
        if obj not in meshes:
            bpy.data.objects.remove(obj, do_unlink=True)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)

    # Ground mesh accurately at Z = 0 in Blender
    min_z = min((o.matrix_world @ v.co).z for o in meshes for v in o.data.vertices)
    if abs(min_z) > 1e-6:
        for o in meshes:
            for v in o.data.vertices:
                v.co.z -= min_z
        for k in studio_pts:
            studio_pts[k].z -= min_z

    if shibaa_tail is not None:
        restore_tail_shape_from_shibaa(meshes, *shibaa_tail)

    # Map alRig bone world positions onto the Studio dog's true anatomical pivots
    al_pts = {b.name: rest_arm_bl[b.index].translation.copy() for b in al_rig.bones}
    torso_scale = (studio_pts["Spine4"] - studio_pts["Hips"]).length / max(
        1e-6, (al_pts["b__Spine4__"] - al_pts["b__ROOT_bind__"]).length
    )
    hip_scale = studio_pts["Hips"].z / max(1e-6, al_pts["b__ROOT_bind__"].z)
    head_scale = (studio_pts["Head"] - studio_pts["Neck03"]).length / max(
        1e-6, (al_pts["b__Head__"] - al_pts["b__Neck2__"]).length
    )

    ear_prefix = "UpEar" if ears == "up" else "Ear"
    pos_map: Dict[str, Vector] = {
        "b__ROOT__": Vector((0.0, 0.0, 0.0)),
        "b__ROOT_bind__": studio_pts["Hips"].copy(),
        "b__Pelvis__": studio_pts["Hips"].copy(),
        "b__Spine0__": studio_pts["Spine"].copy(),
        "b__Spine1__": studio_pts["Spine1"].copy(),
        "b__Spine2__": studio_pts["Spine2"].copy(),
        "b__Spine3__": studio_pts["Spine3"].copy(),
        "b__Spine4__": studio_pts["Spine4"].copy(),
        "b__Spine5__": studio_pts["Spine4"].copy(),
        "b__Neck0__": studio_pts["Neck01"].copy(),
        "b__Neck1__": studio_pts["Neck02"].copy(),
        "b__Neck2__": studio_pts["Neck03"].copy(),
        "b__Neck3__": studio_pts["Neck03"].lerp(studio_pts["Head"], 0.5),
        "b__Head__": studio_pts["Head"].copy(),
    }
    if not spec.get("fixed_tail"):
        for i in range(7):
            pos_map[f"b__Tail{i}__"] = studio_pts[f"Tail{i + 1:02d}"].copy()
        tail_step = studio_pts["Tail07"] - studio_pts["Tail06"]
        pos_map["b__Tail7__"] = studio_pts["Tail07"] + tail_step
        pos_map["b__Tail8__"] = studio_pts["Tail07"] + tail_step * 2.0

    for side, s in (("Left", "L"), ("Right", "R")):
        pos_map[f"b__{s}_Clavicle__"] = studio_pts[f"{side}Shoulder"].copy()
        pos_map[f"b__{s}_UpperArm__"] = studio_pts[f"{side}Shoulder01"].copy()
        pos_map[f"b__{s}_Forearm__"] = studio_pts[f"{side}Arm"].copy()
        pos_map[f"b__{s}_Hand__"] = studio_pts[f"{side}ForeArm"].copy()
        pos_map[f"b__{s}_Mid0__"] = studio_pts[f"{side}Hand"].copy()
        pos_map[f"b__{s}_Mid1__"] = studio_pts[f"{side}HandMiddle1"].copy()

        hip_pt = studio_pts[f"{side}Pelvis"]
        pos_map[f"b__{s}_Thigh_Socket__"] = Vector((hip_pt.x, hip_pt.y, 0.5 * (studio_pts["Hips"].z + hip_pt.z)))
        pos_map[f"b__{s}_Thigh__"] = hip_pt.copy()
        pos_map[f"b__{s}_Calf__"] = studio_pts[f"{side}UpLeg"].copy()
        pos_map[f"b__{s}_Foot__"] = studio_pts[f"{side}Leg"].copy()
        pos_map[f"b__{s}_Toe0__"] = studio_pts[f"{side}Foot"].copy()
        pos_map[f"b__{s}_Toe1__"] = studio_pts[f"{side}ToeBase"].copy()

        pos_map[f"b__CAS_{s}_Ear__"] = studio_pts[f"{side}Ear"].copy()
        pos_map[f"b__{s}_{ear_prefix}0__"] = studio_pts[f"{side}Ear"].copy()
        pos_map[f"b__{s}_{ear_prefix}1__"] = studio_pts[f"{side}Ear2"].copy()
        pos_map[f"b__{s}_{ear_prefix}2__"] = studio_pts[f"{side}Ear3"].copy()

        if f"{side}Eye" in studio_pts:
            pos_map[f"b__CAS_{s}_Eye__"] = studio_pts[f"{side}Eye"].copy()
            pos_map[f"b__{s}_Eye__"] = studio_pts[f"{side}Eye"].copy()
            pos_map[f"b__{s}_UpLid__"] = studio_pts[f"{side}Eye"].copy()
            pos_map[f"b__{s}_LowLid__"] = studio_pts[f"{side}Eye"].copy()

    if "Jaw" in studio_pts:
        pos_map["b__Jaw__"] = studio_pts["Jaw"].copy()
    if "Tongue1" in studio_pts:
        pos_map["b__Tongue0__"] = studio_pts["Tongue1"].copy()
        pos_map["b__Tongue1__"] = studio_pts["Tongue2"].copy()
        pos_map["b__Tongue2__"] = studio_pts["Tongue3"].copy()

    # Fill all remaining secondary/facial/slot bones in parent-first order
    head_descendants = {"b__Head__"}
    for b in al_rig.bones:
        if b.parent >= 0 and al_rig.bones[b.parent].name in head_descendants:
            head_descendants.add(b.name)
        if b.name in pos_map:
            continue
        pname = al_rig.bones[b.parent].name
        s = head_scale if b.name in head_descendants else torso_scale
        pos_map[b.name] = pos_map[pname] + (al_pts[b.name] - al_pts[pname]) * s

    # Build the 178-bone Sims4_alRig Armature using alRig's exact world rest orientations
    arm_data = bpy.data.armatures.new("Sims4_alRig")
    arm_data.display_type = "STICK"
    arm_obj = bpy.data.objects.new("Sims4_alRig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    children_map: Dict[int, List[int]] = {}
    for b in al_rig.bones:
        if b.parent >= 0:
            children_map.setdefault(b.parent, []).append(b.index)

    edit_bones: List[bpy.types.EditBone] = []
    for i, b in enumerate(al_rig.bones):
        eb = arm_data.edit_bones.new(b.name)
        head = pos_map[b.name]
        kids = children_map.get(i, [])
        length = 0.03
        if kids:
            dists = [(pos_map[al_rig.bones[k].name] - head).length for k in kids]
            non_zero = [d for d in dists if d > 0.008]
            if non_zero:
                length = min(max(min(non_zero), 0.015), 0.15)
        eb.head = Vector((0.0, 0.0, 0.0))
        eb.tail = Vector((0.0, length, 0.0))
        rot4 = rest_arm_bl[i].to_3x3().to_4x4()
        eb.matrix = Matrix.Translation(head) @ rot4
        eb.use_connect = False
        edit_bones.append(eb)

    for i, b in enumerate(al_rig.bones):
        if b.parent >= 0:
            edit_bones[i].parent = edit_bones[b.parent]

    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"

    # Re-map vertex groups onto alRig bone names and bind meshes
    mapping = build_group_mapping(ears, bool(spec.get("fixed_tail")))
    for obj in meshes:
        merge_and_rename_vertex_groups(obj, mapping)
        obj.parent = arm_obj
        mod = obj.modifiers.new("Skin", "ARMATURE")
        mod.object = arm_obj

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_all_influences=False,
        export_animations=False,
    )
    print(f"[rebuild-dogs-alrig] Exported {spec['id']} -> {out_glb} ({len(al_rig.bones)} bones, {len(meshes)} meshes)")


def main() -> int:
    sims4_dir, _ = discover_sims4_dir()
    if sims4_dir is None:
        raise RuntimeError("The Sims 4 introuvable")
    with DBPFArchive(sims4_dir / "Data/Simulation/SimulationPreload.package") as arc:
        al_entry = next(e for e in arc.entries if e.type_id == TYPE_RIG and e.instance_id == AL_RIG_INSTANCE)
        al_rig = parse_rig(arc.read_entry(al_entry))
    _, _, rest_arm_bl = compute_rig_matrices(al_rig)

    for spec in DOGS:
        rebuild_dog(spec, al_rig, rest_arm_bl)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
