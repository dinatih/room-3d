#!/usr/bin/env python3
"""
export_fab_to_aurig.py — Convert all 321 Fab / ActorCore animations directly
from their raw FBX sources in `/home/dinatih/3D Resources/fab.com/` to
Sims 4 auRig (.aurig.glb) via Blender CLI (without passing through lara-native).

Usage:
  blender --background -noaudio --python-exit-code 1 --python scripts/sims4_pipeline/export_fab_to_aurig.py
"""

from __future__ import annotations

import argparse
from bisect import bisect_right
import json
import math
import re
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_sims4_mixamo_clips import q_from_unit_vectors, qinv, qmul, qnorm, qrot, qslerp, vadd, vsub
from export_to_aurig import (
    CANON_TO_AURIG,
    Q_IDENTITY,
    AuRigTemplate,
    retarget_deltas_to_aurig,
    write_aurig_glb,
)
from export_yoga_to_aurig import eval_aurig_fk_frames

FAB_DIR = Path("/home/dinatih/3D Resources/fab.com")
OUT_DIR = ROOT_DIR / "public/animations/aurig/fab"
MANIFEST_OUT = ROOT_DIR / "src/features/scene/animations/fabAurigManifest.json"
REPORT_REF = "d931a914~1:scripts/fab-import-report.json"
OLD_MANIFEST_REF = "d892cdbc~1:src/features/scene/animations/fabManifest.ts"
TARGET_FPS = 30
EXCLUDED_IDS = {"fab-daily-life-brush-teeth", "fab-daily-life-wash-hands"}


def _fab_bone_map(arm) -> Dict[str, str]:
    """Resolve canonical bone name -> source armature bone name for all Fab packs."""
    original_names = set(arm.data.bones.keys())
    names = {name.split(":")[-1] for name in original_names}
    mapping: Dict[str, Optional[str]] = {}
    if "CC_Base_Hip" in names:
        mapping = dict(
            Hips="CC_Base_Hip",
            Spine="CC_Base_Waist",
            Spine1="CC_Base_Spine01",
            Spine2="CC_Base_Spine02",
            Head="CC_Base_Head",
        )
        for side, short in [("Left", "L"), ("Right", "R")]:
            for target, source in [
                ("Shoulder", "Clavicle"), ("Arm", "Upperarm"), ("ForeArm", "Forearm"),
                ("Hand", "Hand"), ("UpLeg", "Thigh"), ("Leg", "Calf"),
                ("Foot", "Foot"), ("ToeBase", "ToeBase"),
            ]:
                mapping[side + target] = f"CC_Base_{short}_{source}"
            for finger in ["Thumb", "Index", "Middle", "Ring", "Pinky"]:
                for segment in range(1, 4):
                    source = "Mid" if finger == "Middle" else finger
                    mapping[f"{side}Hand{finger}{segment}"] = f"CC_Base_{short}_{source}{segment}"
    elif "pelvis" in names:
        spine_count = max(int(n.split("_")[1]) for n in names if re.fullmatch(r"spine_\d+", n))
        mapping = dict(
            Hips="pelvis",
            Spine="spine_01",
            Spine1="spine_02",
            Spine2=f"spine_{spine_count:02}",
            Head="head",
        )
        for side, short in [("Left", "l"), ("Right", "r")]:
            for target, source in [
                ("Shoulder", "clavicle"), ("Arm", "upperarm"), ("ForeArm", "lowerarm"),
                ("Hand", "hand"), ("UpLeg", "thigh"), ("Leg", "calf"),
                ("Foot", "foot"), ("ToeBase", "ball"),
            ]:
                mapping[side + target] = f"{source}_{short}"
            for finger in ["Thumb", "Index", "Middle", "Ring", "Pinky"]:
                for segment in range(1, 4):
                    mapping[f"{side}Hand{finger}{segment}"] = f"{finger.lower()}_{segment:02}_{short}"
    else:
        two_spines = "Chest" in names and "Spine" in names and "Spine1" not in names
        motifect = "LeftShin" in names
        mapping = dict(
            Hips=None if motifect else "Hips",
            Spine="Spine1" if motifect else "Spine",
            Spine1="Spine2" if motifect else "Spine1",
            Spine2="Chest" if motifect or two_spines else ("Spine3" if "Spine3" in names else "Spine2"),
            Head="Head",
        )
        for side in ["Left", "Right"]:
            for target in ["Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase"]:
                source = (
                    "Leg" if motifect and target == "UpLeg"
                    else "Shin" if motifect and target == "Leg"
                    else "Toes" if "LeftToes" in names and target == "ToeBase"
                    else target
                )
                mapping[side + target] = side + source
            for finger in ["Thumb", "Index", "Middle", "Ring", "Pinky"]:
                for segment in range(1, 4):
                    mapping[f"{side}Hand{finger}{segment}"] = f"{side}Hand{finger}{segment}"
    if "Chest" in names and "Spine" in names and "Spine1" not in names:
        mapping.pop("Spine1", None)
    spelling = {name.split(":")[-1].lower(): name for name in original_names}
    resolved: Dict[str, str] = {}
    for target, source in mapping.items():
        if source is None:
            continue
        actual = spelling.get(source.lower())
        if actual:
            resolved[target] = actual
    return resolved


_FINGER_RE = re.compile(r"^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([123])$")


def _compute_aurig_tpose_wp(tpl: AuRigTemplate) -> List[Tuple[float, float, float]]:
    n = len(tpl.nodes)
    tpose_wp: List[Tuple[float, float, float]] = [(0.0, 0.0, 0.0)] * n
    for i in range(n):
        p = tpl.parent[i]
        if p < 0:
            tpose_wp[i] = tpl.rest_lp[i]
        else:
            tpose_wp[i] = vadd(tpose_wp[p], qrot(tpl.tpose_wr[p], tpl.rest_lp[i]))
    return tpose_wp


def _vec_len(v: Tuple[float, float, float]) -> float:
    return math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])


def _neck_chain(arm, chest_name: str, head_name: str):
    """Source joints from the base of the neck to the joint below the head."""
    chest = arm.data.bones[chest_name]
    joint = arm.data.bones[head_name].parent
    chain = []
    while joint is not None and joint != chest:
        chain.append(joint)
        joint = joint.parent
    if joint is None or not chain:
        raise ValueError(f"No neck chain between {chest_name} and {head_name}")
    return list(reversed(chain))


def _read_fab_fbx(fbx_path: Path, tpl: AuRigTemplate, target_fps: int = TARGET_FPS):
    import bpy
    from mathutils import Matrix, Quaternion, Vector

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(fbx_path))

    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not armatures:
        raise RuntimeError(f"No armature in {fbx_path}")
    arm = max(armatures, key=lambda o: len(o.data.bones))
    canon_to_src = _fab_bone_map(arm)
    neck_chain = _neck_chain(arm, canon_to_src["Spine2"], canon_to_src["Head"])
    has_hips = "Hips" in canon_to_src

    scene = bpy.context.scene
    fps_src = scene.render.fps / max(1e-6, scene.render.fps_base)
    act = arm.animation_data.action if arm.animation_data else None
    f_start, f_end = act.frame_range if act is not None else (scene.frame_start, scene.frame_end)
    duration = max(0.0, (int(round(f_end)) - int(round(f_start))) / fps_src)
    n_out = max(2, int(round(duration * target_fps)) + 1)
    times = [i * (1.0 / target_fps) for i in range(n_out)]

    # Remove meshes/helpers so depsgraph only evaluates the skeleton during sampling.
    retained = {arm}
    parent_obj = arm.parent
    while parent_obj:
        retained.add(parent_obj)
        parent_obj = parent_obj.parent
    for obj in list(bpy.data.objects):
        if obj not in retained:
            bpy.data.objects.remove(obj, do_unlink=True)

    # Derive the clean un-animated bind frame from the armature's own bone axes,
    # never from frame 1's animated matrix_world (Motifect stores animated Hips
    # on the armature object, and UE4/trendy FBXs can start rotated or lying flat).
    scales = arm.matrix_world.to_scale()
    if max(scales) - min(scales) > 1e-5:
        raise RuntimeError(f"Nonuniform armature scale in {fbx_path}: {tuple(scales)}")
    s = float(scales[0])

    q_z2y = Quaternion((1.0, 0.0, 0.0), -math.pi / 2.0)

    def to_yup_pos(vec) -> Tuple[float, float, float]:
        return (float(vec.x), float(vec.y), float(vec.z))

    def to_yup_quat(q_bl) -> Tuple[float, float, float, float]:
        q = q_bl.normalized()
        return (float(q.x), float(q.y), float(q.z), float(q.w))

    if not has_hips:
        # Motifect: Hips IS the armature object; its bind pose is FBX Y-up -> Blender Z-up.
        arm_rest = Matrix.Rotation(math.pi / 2.0, 4, "X") @ Matrix.Diagonal((s, s, s, 1.0))
        alignment = q_z2y
    else:
        head_local = arm.data.bones[canon_to_src["Head"]].head_local
        hip_local = arm.data.bones[canon_to_src["Hips"]].head_local
        local_up = head_local - hip_local
        if abs(local_up.z) >= abs(local_up.y):
            arm_rest = Matrix.Diagonal((s, s, s, 1.0))
        else:
            arm_rest = Matrix.Rotation(math.pi / 2.0, 4, "X") @ Matrix.Diagonal((s, s, s, 1.0))

        # Compensate for static 90°/180° yaw offsets authored into the FBX root (e.g. lit-moves),
        # but never cancel an animated root rotation (e.g. trendy XENO dances).
        sample_frames = (float(f_start), 0.5 * float(f_start + f_end), float(f_end))
        arm_quats = []
        for sf in sample_frames:
            scene.frame_set(int(math.floor(sf)), subframe=sf - math.floor(sf))
            arm_quats.append(arm.evaluated_get(bpy.context.evaluated_depsgraph_get()).matrix_world.to_quaternion().copy())
        arm_max_rot = max(arm_quats[0].rotation_difference(q).angle for q in arm_quats)
        yaw_step = round(arm_quats[0].to_euler().z / (math.pi / 2.0)) if arm_max_rot < math.radians(1.0) else 0
        alignment = q_z2y @ Quaternion((0.0, 0.0, 1.0), -yaw_step * (math.pi / 2.0))
        if yaw_step != 0:
            # Apply the static yaw offset to rest so `alignment @ arm_rest` matches `alignment @ anim`.
            arm_rest = Matrix.Rotation(yaw_step * (math.pi / 2.0), 4, "Z") @ arm_rest

    def rest_point_bl(canon: str) -> Vector:
        src_b = canon_to_src.get(canon)
        if src_b is None:
            return arm_rest.translation.copy()
        return arm_rest @ arm.data.bones[src_b].head_local

    # Compute source hip rest height from feet so Motifect (no Hips bone) and lying-down clips calibrate cleanly.
    hip_bl = rest_point_bl("Hips")
    up_bl = Vector((0.0, 0.0, 1.0))
    toe_heights = [
        (hip_bl - rest_point_bl(side + "ToeBase")).dot(up_bl)
        for side in ("Left", "Right")
        if (side + "ToeBase") in canon_to_src
    ]
    hip_height_m = min(toe_heights) if toe_heights else tpl.hips_rest_y
    if not has_hips:
        arm_rest.translation = Vector((0.0, 0.0, hip_height_m))

    # Build source bind pose in glTF Y-up space.
    # For static-yaw rigs (yaw_step != 0), arm_rest already includes yaw_step, so alignment cancels it on both.
    source_points: Dict[str, Tuple[float, float, float]] = {
        c: to_yup_pos(alignment @ rest_point_bl(c)) for c in canon_to_src
    }
    source_points["Hips"] = to_yup_pos(alignment @ rest_point_bl("Hips"))

    source_rest: Dict[str, Tuple[float, float, float, float]] = {}
    for canon, src_b in canon_to_src.items():
        q_bl = alignment @ (arm_rest @ arm.data.bones[src_b].matrix_local).to_quaternion()
        source_rest[canon] = to_yup_quat(q_bl)
    if not has_hips:
        source_rest["Hips"] = to_yup_quat(alignment @ arm_rest.to_quaternion())

    head = arm.data.bones[canon_to_src["Head"]]
    neck_base, neck_top = neck_chain[0], neck_chain[-1]
    rest_neck_span = alignment @ (arm_rest.to_3x3() @ (head.head_local - neck_base.head_local))
    inv_neck_top_rest = (alignment @ (arm_rest @ neck_top.matrix_local).to_quaternion()).inverted()

    spine_samples = {}
    if not has_hips:
        # Motifect's Chest starts lower on the torso than auRig's Spine2.
        # Sample its rotations from pelvis to neck at the auRig joint heights
        # so the rib cage (including the bust, attached to Spine1) follows Chest.
        names = ("Hips", "Spine", "Spine1", "Spine2")
        src_hips = Vector(source_points["Hips"])
        src_axis = alignment @ (arm_rest @ neck_base.head_local) - src_hips
        knots = [(Vector(source_points[name]) - src_hips).dot(src_axis) / src_axis.length_squared for name in names]
        if any(a >= b for a, b in zip(knots, knots[1:])):
            raise ValueError(f"Unordered Motifect spine joints in {fbx_path}")
        tgt_hips = Vector(tpl.rest_wp[tpl.root_bind_idx])
        tgt_axis = Vector(tpl.rest_wp[tpl.name_to_idx["b__Neck__"]]) - tgt_hips
        for name in ("Spine", "Spine1"):
            point = Vector(tpl.rest_wp[tpl.name_to_idx[CANON_TO_AURIG[name]]])
            fraction = (point - tgt_hips).dot(tgt_axis) / tgt_axis.length_squared
            upper = bisect_right(knots, fraction)
            if upper == len(knots):
                spine_samples[name] = (names[-1], names[-1], 0.0)
            else:
                lower = upper - 1
                blend = (fraction - knots[lower]) / (knots[upper] - knots[lower])
                spine_samples[name] = (names[lower], names[upper], blend)

    # Calibrate limb directions using child head positions (never FBX bone
    # tails) to transfer A/T poses. The spine and head use the true rest frame:
    # the source's joint offsets describe its proportions, not extra bending.
    # Foot/ToeBase also keep their true rest frame.
    tpose_wp = _compute_aurig_tpose_wp(tpl)
    canon_to_idx = {c: tpl.name_to_idx[s4] for c, s4 in CANON_TO_AURIG.items() if s4 in tpl.name_to_idx}

    children_map: Dict[str, str] = {
        "Hips": "Spine" if "Spine" in canon_to_src else "Spine2",
    }
    for side in ("Left", "Right"):
        for a, b in (
            ("Shoulder", "Arm"), ("Arm", "ForeArm"), ("ForeArm", "Hand"),
            ("Hand", "HandMiddle1"), ("UpLeg", "Leg"), ("Leg", "Foot"),
        ):
            children_map[side + a] = side + b
        for finger in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
            for seg in (1, 2):
                children_map[f"{side}Hand{finger}{seg}"] = f"{side}Hand{finger}{seg + 1}"

    for canon, child in children_map.items():
        if canon not in source_rest or canon not in source_points or child not in source_points:
            continue
        if canon not in canon_to_idx or child not in canon_to_idx:
            continue
        src_dir = vsub(source_points[child], source_points[canon])
        tgt_dir = vsub(tpose_wp[canon_to_idx[child]], tpose_wp[canon_to_idx[canon]])
        if _vec_len(src_dir) > 1e-6 and _vec_len(tgt_dir) > 1e-6:
            align_q = q_from_unit_vectors(src_dir, tgt_dir)
            source_rest[canon] = qnorm(qmul(align_q, source_rest[canon]))

    # Terminal finger phalanges use the incoming segment direction.
    incoming_map: Dict[str, str] = {}
    for side in ("Left", "Right"):
        for finger in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
            incoming_map[f"{side}Hand{finger}3"] = f"{side}Hand{finger}2"
    for canon, prev in incoming_map.items():
        if canon not in source_rest or canon not in source_points or prev not in source_points:
            continue
        if canon not in canon_to_idx or prev not in canon_to_idx:
            continue
        src_dir = vsub(source_points[canon], source_points[prev])
        tgt_dir = vsub(tpose_wp[canon_to_idx[canon]], tpose_wp[canon_to_idx[prev]])
        if _vec_len(src_dir) > 1e-6 and _vec_len(tgt_dir) > 1e-6:
            align_q = q_from_unit_vectors(src_dir, tgt_dir)
            source_rest[canon] = qnorm(qmul(align_q, source_rest[canon]))

    tpose_wr_inv = {c: qinv(q) for c, q in source_rest.items()}

    # Precompute finger local rest quaternions and joint frames so finger curls transfer
    # without double-compensating independently calibrated parent/child bind frames.
    finger_meta: Dict[str, Tuple[Quaternion, Tuple[float, float, float, float], int]] = {}
    for canon, src_b in canon_to_src.items():
        if not _FINGER_RE.match(canon) or canon not in canon_to_idx:
            continue
        s_bone = arm.data.bones[src_b]
        rest_local = s_bone.parent.matrix_local.inverted() @ s_bone.matrix_local if s_bone.parent else s_bone.matrix_local
        s4_idx = canon_to_idx[canon]
        joint_frame = qnorm(qmul(qinv(source_rest[canon]), tpl.tpose_wr[s4_idx]))
        finger_meta[canon] = (rest_local.to_quaternion().inverted(), joint_frame, s4_idx)

    # Scale root translation by thigh+calf leg length ratio (independent of first-frame posture).
    def leg_len(pts: Dict[str, Tuple[float, float, float]], u: str, l: str, f: str) -> float:
        return _vec_len(vsub(pts[u], pts[l])) + _vec_len(vsub(pts[l], pts[f]))

    if all(k in source_points for k in ("LeftUpLeg", "LeftLeg", "LeftFoot")):
        src_leg = leg_len(source_points, "LeftUpLeg", "LeftLeg", "LeftFoot")
        tgt_leg = (
            _vec_len(vsub(tpl.rest_wp[tpl.name_to_idx["b__L_Thigh__"]], tpl.rest_wp[tpl.name_to_idx["b__L_Calf__"]]))
            + _vec_len(vsub(tpl.rest_wp[tpl.name_to_idx["b__L_Calf__"]], tpl.rest_wp[tpl.name_to_idx["b__L_Foot__"]]))
        )
        hips_scale = tgt_leg / src_leg if src_leg > 0.2 else 1.0
    else:
        hips_scale = tpl.hips_rest_y / hip_height_m if hip_height_m > 0.2 else 1.0

    src_hip_ref = (source_points["Hips"][0], hip_height_m, source_points["Hips"][2])

    # Sort canonical joints parent-first for local finger delta reconstruction.
    ordered_fingers = sorted(finger_meta.keys(), key=lambda c: canon_to_idx[c])

    hips_positions: List[Tuple[float, float, float]] = []
    deltas_per_frame: List[Dict[str, Tuple[float, float, float, float]]] = []

    for t in times:
        src_frame_f = min(float(f_end), max(float(f_start), f_start + t * fps_src))
        scene.frame_set(int(math.floor(src_frame_f)), subframe=src_frame_f - math.floor(src_frame_f))
        evaluated = arm.evaluated_get(bpy.context.evaluated_depsgraph_get())

        dmap: Dict[str, Tuple[float, float, float, float]] = {}
        for canon, src_b in canon_to_src.items():
            if canon in finger_meta:
                continue
            m_world = evaluated.matrix_world @ evaluated.pose.bones[src_b].matrix
            q_anim = to_yup_quat(alignment @ m_world.to_quaternion())
            dmap[canon] = qnorm(qmul(q_anim, tpose_wr_inv[canon]))

        # auRig has one neck joint. Its swing follows the entire base-to-head
        # segment, and its twist follows the source joint that supports the head.
        pose_neck_top = evaluated.matrix_world @ evaluated.pose.bones[neck_top.name].matrix
        neck_delta = alignment @ pose_neck_top.to_quaternion() @ inv_neck_top_rest
        pose_neck_span = evaluated.pose.bones[head.name].head - evaluated.pose.bones[neck_base.name].head
        pose_neck_span = alignment @ (evaluated.matrix_world.to_3x3() @ pose_neck_span)
        neck_swing = (neck_delta @ rest_neck_span).rotation_difference(pose_neck_span)
        dmap["Neck"] = to_yup_quat(neck_swing @ neck_delta)

        if has_hips:
            m_h = evaluated.matrix_world @ evaluated.pose.bones[canon_to_src["Hips"]].matrix
        else:
            m_h = evaluated.matrix_world
            dmap["Hips"] = qnorm(qmul(to_yup_quat(alignment @ m_h.to_quaternion()), tpose_wr_inv["Hips"]))
            dmap.update({
                name: qslerp(dmap[lower], dmap[upper], blend)
                for name, (lower, upper, blend) in spine_samples.items()
            })

        hp = alignment @ m_h.to_translation()
        hips_positions.append((
            (float(hp.x) - src_hip_ref[0]) * hips_scale,
            tpl.hips_rest_y + (float(hp.y) - src_hip_ref[1]) * hips_scale,
            (float(hp.z) - src_hip_ref[2]) * hips_scale,
        ))

        # Reconstruct finger world deltas from source local joint deformations.
        # Compute parent animated world rotations for wrist + phalanges in order.
        anim_wr_cache: Dict[int, Tuple[float, float, float, float]] = {}
        for canon in ordered_fingers:
            rest_loc_inv, joint_frame, s4_idx = finger_meta[canon]
            p_idx = tpl.parent[s4_idx]
            if p_idx not in anim_wr_cache:
                # Parent is the wrist (LeftHand / RightHand)
                wrist_canon = canon[:canon.index("Hand") + 4]
                if wrist_canon in dmap:
                    anim_wr_cache[p_idx] = qnorm(qmul(dmap[wrist_canon], tpl.tpose_wr[canon_to_idx[wrist_canon]]))
                else:
                    anim_wr_cache[p_idx] = tpl.tpose_wr[p_idx]
            src_b = canon_to_src[canon]
            p_bone = evaluated.pose.bones[src_b]
            pose_local = p_bone.parent.matrix.inverted() @ p_bone.matrix if p_bone.parent else p_bone.matrix
            q_delta_local = to_yup_quat(rest_loc_inv @ pose_local.to_quaternion())
            target_delta = qnorm(qmul(qinv(joint_frame), qmul(q_delta_local, joint_frame)))
            q_loc = qnorm(qmul(tpl.rest_lr[s4_idx], target_delta))
            target_wr = qnorm(qmul(anim_wr_cache[p_idx], q_loc))
            anim_wr_cache[s4_idx] = target_wr
            dmap[canon] = qnorm(qmul(target_wr, qinv(tpl.tpose_wr[s4_idx])))

        deltas_per_frame.append(dmap)

    return times, hips_positions, deltas_per_frame


def _load_old_manifest_meta() -> Dict[str, Dict]:
    raw_ts = subprocess.check_output(["git", "show", OLD_MANIFEST_REF], cwd=ROOT_DIR, text=True)
    idx = raw_ts.index("= [")
    json_str = raw_ts[idx + 2:].strip().rstrip(";")
    items = json.loads(json_str)
    return {item["id"]: item for item in items}


def _resolve_fbx(source_name: str, entry_file: str, zip_cache: Dict[str, zipfile.ZipFile], tmp_dir: Path) -> Path:
    src_path = FAB_DIR / source_name
    if src_path.suffix.lower() == ".fbx":
        if not src_path.exists():
            raise FileNotFoundError(f"Missing FBX source: {src_path}")
        return src_path

    if src_path.suffix.lower() == ".zip":
        zf = zip_cache.get(source_name)
        if zf is None:
            zf = zipfile.ZipFile(src_path, "r")
            zip_cache[source_name] = zf
        names = zf.namelist()
        # Match by full relative path inside zip, or trailing path after top folder, or basename
        rel_after_top = entry_file.split("/", 1)[1] if "/" in entry_file else entry_file
        target = None
        for candidate in (entry_file, rel_after_top):
            for n in names:
                if n == candidate or n.endswith("/" + candidate):
                    target = n
                    break
            if target:
                break
        if target is None:
            base = Path(entry_file).name.lower()
            for n in names:
                if Path(n).name.lower() == base:
                    target = n
                    break
        if target is None:
            # Handle nested zip archives (e.g. source/AnimUE4_GettingUp_UP.zip inside anim-ue4--gettingup-up.zip)
            base = Path(entry_file).name.lower()
            for n in names:
                if n.lower().endswith(".zip"):
                    import io
                    with zipfile.ZipFile(io.BytesIO(zf.read(n))) as inner_zf:
                        for inner_n in inner_zf.namelist():
                            if Path(inner_n).name.lower() == base:
                                dest = tmp_dir / Path(source_name).stem / inner_n
                                if not dest.exists():
                                    dest.parent.mkdir(parents=True, exist_ok=True)
                                    dest.write_bytes(inner_zf.read(inner_n))
                                return dest
            raise FileNotFoundError(f"Could not find {entry_file} inside {source_name}")
        dest = tmp_dir / Path(source_name).stem / target
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(zf.read(target))
        return dest

    # Extracted directory source
    direct = FAB_DIR / entry_file
    if direct.exists():
        return direct
    raise FileNotFoundError(f"Unsupported or missing Fab source: {source_name} / {entry_file}")


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--only-missing", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--ids", nargs="*", default=None)
    args = parser.parse_args(argv)

    rep = json.loads(subprocess.check_output(["git", "show", REPORT_REF], cwd=ROOT_DIR))
    meta_map = _load_old_manifest_meta()
    entries = [e for e in rep["imported"] if e["id"] not in EXCLUDED_IDS]
    if args.ids:
        wanted = set(args.ids)
        entries = [e for e in entries if e["id"] in wanted]
    elif args.limit > 0:
        entries = entries[:args.limit]

    tpl = AuRigTemplate()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    zip_cache: Dict[str, zipfile.ZipFile] = {}
    results: List[Dict] = []
    errors: List[Dict] = []
    t0 = time.time()

    with tempfile.TemporaryDirectory(prefix="fab_aurig_") as tmp:
        tmp_dir = Path(tmp)
        for idx, entry in enumerate(entries, start=1):
            cid = entry["id"]
            old_path = entry["path"]  # e.g. animations/fab/combat/back-kick.glb
            parts = old_path.split("/")
            pack = parts[2]
            stem = Path(parts[-1]).stem
            rel_out = f"animations/aurig/fab/{pack}/{stem}.aurig.glb"
            out_path = ROOT_DIR / "public" / rel_out

            old_meta = meta_map.get(cid, {})
            if args.only_missing and out_path.exists():
                results.append({
                    "id": cid,
                    "category": old_meta.get("category", "emotes_gestures"),
                    "path": rel_out,
                    "label": old_meta.get("label", stem),
                    "tags": old_meta.get("tags", ["fab", f"fab-{pack}"]),
                    "duration": old_meta.get("duration", 0.0),
                })
                continue

            try:
                fbx_path = _resolve_fbx(entry["source"], entry["file"], zip_cache, tmp_dir)
                times, hips, deltas = _read_fab_fbx(fbx_path, tpl, target_fps=TARGET_FPS)
                n = len(times)
                tr, rot = retarget_deltas_to_aurig(tpl, times, hips, deltas)

                # Center initial XZ at (0, 0) and ground lowest FK toe to Y=0.
                r0 = tr[tpl.root_bind_idx][0]
                l_toe = tpl.name_to_idx["b__L_Toe__"]
                r_toe = tpl.name_to_idx["b__R_Toe__"]
                wp = eval_aurig_fk_frames(tpl, tr, rot, n)
                min_y = min(min(w[l_toe][1], w[r_toe][1]) for w in wp)
                tr[tpl.root_bind_idx] = [(x - r0[0], y - min_y, z - r0[2]) for x, y, z in tr[tpl.root_bind_idx]]

                write_aurig_glb(out_path, cid, tpl, times, tr, rot)
                dur = round(times[-1] if times else 0.0, 3)
                results.append({
                    "id": cid,
                    "category": old_meta.get("category", "emotes_gestures"),
                    "path": rel_out,
                    "label": old_meta.get("label", stem),
                    "tags": old_meta.get("tags", ["fab", f"fab-{pack}"]),
                    "duration": dur,
                })
                if idx <= 5 or idx % 25 == 0 or idx == len(entries):
                    print(f"[{idx}/{len(entries)}] {pack}/{stem} ({n}f, {dur:.2f}s) — {idx / (time.time() - t0):.1f} clip/s", flush=True)
            except Exception as exc:
                errors.append({"id": cid, "source": entry["source"], "file": entry["file"], "error": str(exc)})
                print(f"[{idx}/{len(entries)}] ERROR {cid}: {exc}", flush=True)

    for zf in zip_cache.values():
        zf.close()

    if not args.ids and args.limit == 0:
        lines = ["["]
        for i, item in enumerate(results):
            suffix = "," if i < len(results) - 1 else ""
            lines.append("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
        lines.append("]")
        MANIFEST_OUT.write_text("\n".join(lines) + "\n")
    print(f"Done! Exported {len(results)}/{len(entries)} Fab clips ({len(errors)} errors) in {time.time() - t0:.1f}s.", flush=True)
    if errors:
        err_path = Path("/tmp/fab_aurig_errors.json")
        err_path.write_text(json.dumps(errors, indent=2, ensure_ascii=False) + "\n")
        print(f"Errors written to {err_path}", flush=True)


if __name__ == "__main__":
    main()
