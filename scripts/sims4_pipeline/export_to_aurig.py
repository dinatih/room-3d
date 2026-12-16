#!/usr/bin/env python3
"""
export_to_aurig.py — Convert SMPL-H/SMPL-X (.npz), Mixamo (.fbx/.glb), and
Character Creator / Miley (.glb) animations directly into Sims 4 auRig (.aurig.glb).

Usage:
  # SMPL-H / SMPL-X .npz (pure Python, no Blender required):
  python3 scripts/sims4_pipeline/export_to_aurig.py --input path/to/clip.npz --output path/to/out.aurig.glb

  # Mixamo .fbx/.glb or Miley CC3 .glb (via Blender CLI):
  blender --background -noaudio --python-exit-code 1 --python scripts/sims4_pipeline/export_to_aurig.py -- \
    --input path/to/clip.fbx --output path/to/out.aurig.glb
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import struct
import sys
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_sims4_mixamo_clips import (
    MIXAMO_TO_SIMS4,
    qdot,
    qinv,
    qmul,
    qnorm,
    qrot,
    q_from_unit_vectors,
    vadd,
    vnorm,
    vsub,
)

DEFAULT_AURIG_MODEL = ROOT_DIR / "public/models/sims4_real_sim.glb"

# Canonical bone name -> Sims 4 auRig bone name (body + fingers, excluding twists & facial)
CANON_TO_AURIG: Dict[str, str] = {
    mix_name.split(":", 1)[1]: s4_name
    for mix_name, _parent, s4_name, _arm in MIXAMO_TO_SIMS4
    if not mix_name.startswith("mixamorig:Face") and not mix_name.endswith("Twist")
}
# Note: Hips drives b__ROOT_bind__ (translation) AND b__Pelvis__ (rotation), or b__ROOT_bind__ (rot+trans).
# See build_aurig_tracks_from_deltas for the exact root/pelvis decomposition.

ARM_SIDES_BY_AURIG: Dict[str, str] = {
    s4_name: arm_side
    for mix_name, _parent, s4_name, arm_side in MIXAMO_TO_SIMS4
    if arm_side is not None
}

# SMPL-H / SMPL-X 22 body joints -> canonical bone names
SMPL_BODY_NAMES: List[str] = [
    "Hips",         # 0: Pelvis
    "LeftUpLeg",    # 1
    "RightUpLeg",   # 2
    "Spine",        # 3: Spine1
    "LeftLeg",      # 4: L_Knee
    "RightLeg",     # 5: R_Knee
    "Spine1",       # 6: Spine2
    "LeftFoot",     # 7: L_Ankle
    "RightFoot",    # 8: R_Ankle
    "Spine2",       # 9: Spine3
    "LeftToeBase",  # 10: L_Foot
    "RightToeBase", # 11: R_Foot
    "Neck",         # 12
    "LeftShoulder", # 13: L_Collar
    "RightShoulder",# 14: R_Collar
    "Head",         # 15
    "LeftArm",      # 16: L_Shoulder
    "RightArm",     # 17: R_Shoulder
    "LeftForeArm",  # 18: L_Elbow
    "RightForeArm", # 19: R_Elbow
    "LeftHand",     # 20: L_Wrist
    "RightHand",    # 21: R_Wrist
]
SMPL_PARENTS: List[int] = [
    -1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19
]
SMPL_HAND_FINGERS = ("Index", "Middle", "Pinky", "Ring", "Thumb")

# CC3 / Miley bone mapping -> canonical bone names
CC3_TO_CANON: Dict[str, str] = {
    "CC_Base_Hip": "Hips",
    "CC_Base_Waist": "Spine",
    "CC_Base_Spine01": "Spine1",
    "CC_Base_Spine02": "Spine2",
    "CC_Base_NeckTwist02": "Neck",
    "CC_Base_Head": "Head",
    "CC_Base_L_Clavicle": "LeftShoulder",
    "CC_Base_L_Upperarm": "LeftArm",
    "CC_Base_L_Forearm": "LeftForeArm",
    "CC_Base_L_Hand": "LeftHand",
    "CC_Base_R_Clavicle": "RightShoulder",
    "CC_Base_R_Upperarm": "RightArm",
    "CC_Base_R_Forearm": "RightForeArm",
    "CC_Base_R_Hand": "RightHand",
    "CC_Base_L_Thigh": "LeftUpLeg",
    "CC_Base_L_Calf": "LeftLeg",
    "CC_Base_L_Foot": "LeftFoot",
    "CC_Base_L_ToeBase": "LeftToeBase",
    "CC_Base_R_Thigh": "RightUpLeg",
    "CC_Base_R_Calf": "RightLeg",
    "CC_Base_R_Foot": "RightFoot",
    "CC_Base_R_ToeBase": "RightToeBase",
    "CC_Base_L_Thumb1": "LeftHandThumb1",
    "CC_Base_L_Thumb2": "LeftHandThumb2",
    "CC_Base_L_Thumb3": "LeftHandThumb3",
    "CC_Base_L_Index1": "LeftHandIndex1",
    "CC_Base_L_Index2": "LeftHandIndex2",
    "CC_Base_L_Index3": "LeftHandIndex3",
    "CC_Base_L_Mid1": "LeftHandMiddle1",
    "CC_Base_L_Mid2": "LeftHandMiddle2",
    "CC_Base_L_Mid3": "LeftHandMiddle3",
    "CC_Base_L_Ring1": "LeftHandRing1",
    "CC_Base_L_Ring2": "LeftHandRing2",
    "CC_Base_L_Ring3": "LeftHandRing3",
    "CC_Base_L_Pinky1": "LeftHandPinky1",
    "CC_Base_L_Pinky2": "LeftHandPinky2",
    "CC_Base_L_Pinky3": "LeftHandPinky3",
    "CC_Base_R_Thumb1": "RightHandThumb1",
    "CC_Base_R_Thumb2": "RightHandThumb2",
    "CC_Base_R_Thumb3": "RightHandThumb3",
    "CC_Base_R_Index1": "RightHandIndex1",
    "CC_Base_R_Index2": "RightHandIndex2",
    "CC_Base_R_Index3": "RightHandIndex3",
    "CC_Base_R_Mid1": "RightHandMiddle1",
    "CC_Base_R_Mid2": "RightHandMiddle2",
    "CC_Base_R_Mid3": "RightHandMiddle3",
    "CC_Base_R_Ring1": "RightHandRing1",
    "CC_Base_R_Ring2": "RightHandRing2",
    "CC_Base_R_Ring3": "RightHandRing3",
    "CC_Base_R_Pinky1": "RightHandPinky1",
    "CC_Base_R_Pinky2": "RightHandPinky2",
    "CC_Base_R_Pinky3": "RightHandPinky3",
}

PROCEDURAL_TWIST_SPECS = (
    ("b__L_ShoulderTwist__", "b__L_UpperArm__", -0.65),
    ("b__R_ShoulderTwist__", "b__R_UpperArm__", -0.65),
    ("b__L_ForearmTwist__", "b__L_Hand__", 0.50),
    ("b__R_ForearmTwist__", "b__R_Hand__", 0.50),
    ("b__L_ThighTwist__", "b__L_Thigh__", -0.75),
    ("b__R_ThighTwist__", "b__R_Thigh__", -0.75),
)

Q_IDENTITY = (0.0, 0.0, 0.0, 1.0)
ROOT_CANCEL_ZUP = (math.sin(-math.pi / 4.0), 0.0, 0.0, math.cos(-math.pi / 4.0))


class AuRigTemplate:
    """165-bone Sims 4 auRig template extracted from sims4_real_sim.glb."""

    def __init__(self, glb_path: Path = DEFAULT_AURIG_MODEL):
        data = glb_path.read_bytes()
        jlen, = struct.unpack_from("<I", data, 12)
        gltf = json.loads(data[20:20 + jlen])
        all_nodes = gltf["nodes"]
        root_orig = next(i for i, n in enumerate(all_nodes) if n.get("name") == "b__ROOT__")

        self.nodes: List[Dict] = []
        self.parent: List[int] = []
        self.name_to_idx: Dict[str, int] = {}

        def clone_tree(orig_idx: int, p_new: int) -> int:
            src = all_nodes[orig_idx]
            new_idx = len(self.nodes)
            node: Dict = {
                "name": src["name"],
                "translation": list(src.get("translation", [0.0, 0.0, 0.0])),
                "rotation": list(src.get("rotation", [0.0, 0.0, 0.0, 1.0])),
            }
            self.nodes.append(node)
            self.parent.append(p_new)
            self.name_to_idx[node["name"]] = new_idx
            children_new: List[int] = []
            for c_orig in src.get("children", []):
                children_new.append(clone_tree(c_orig, new_idx))
            if children_new:
                node["children"] = children_new
            return new_idx

        clone_tree(root_orig, -1)

        n = len(self.nodes)
        self.rest_lp: List[Tuple[float, float, float]] = [tuple(nd["translation"]) for nd in self.nodes]
        self.rest_lr: List[Tuple[float, float, float, float]] = [qnorm(tuple(nd["rotation"])) for nd in self.nodes]
        self.rest_wp: List[Tuple[float, float, float]] = [(0.0, 0.0, 0.0)] * n
        self.rest_wr: List[Tuple[float, float, float, float]] = [Q_IDENTITY] * n

        for i in range(n):
            p = self.parent[i]
            if p < 0:
                self.rest_wp[i] = self.rest_lp[i]
                self.rest_wr[i] = self.rest_lr[i]
            else:
                self.rest_wp[i] = vadd(self.rest_wp[p], qrot(self.rest_wr[p], self.rest_lp[i]))
                self.rest_wr[i] = qnorm(qmul(self.rest_wr[p], self.rest_lr[i]))

        l_ua = self.name_to_idx["b__L_UpperArm__"]
        l_fa = self.name_to_idx["b__L_Forearm__"]
        r_ua = self.name_to_idx["b__R_UpperArm__"]
        r_fa = self.name_to_idx["b__R_Forearm__"]

        self.a_to_t = {
            "L": q_from_unit_vectors(vsub(self.rest_wp[l_fa], self.rest_wp[l_ua]), (1.0, 0.0, 0.0)),
            "R": q_from_unit_vectors(vsub(self.rest_wp[r_fa], self.rest_wp[r_ua]), (-1.0, 0.0, 0.0)),
        }

        self.tpose_wr: List[Tuple[float, float, float, float]] = list(self.rest_wr)
        for idx, nd in enumerate(self.nodes):
            side = ARM_SIDES_BY_AURIG.get(nd["name"])
            if side is not None:
                self.tpose_wr[idx] = qnorm(qmul(self.a_to_t[side], self.rest_wr[idx]))

        self.root_bind_idx = self.name_to_idx["b__ROOT_bind__"]
        self.pelvis_idx = self.name_to_idx["b__Pelvis__"]
        self.hips_rest_y = self.rest_wp[self.root_bind_idx][1]
        l_toe = self.name_to_idx["b__L_Toe__"]
        self.sole_rest_y = self.rest_wp[l_toe][1]


def rodrigues_to_quat_xyzw(vec: np.ndarray) -> Tuple[float, float, float, float]:
    angle = float(np.linalg.norm(vec))
    if angle < 1e-8:
        return Q_IDENTITY
    ax = vec / angle
    s = math.sin(angle * 0.5)
    return (float(ax[0] * s), float(ax[1] * s), float(ax[2] * s), float(math.cos(angle * 0.5)))


def extract_signed_twist_angle(q_delta: Tuple[float, float, float, float], axis: Tuple[float, float, float] = (1.0, 0.0, 0.0)) -> float:
    proj = q_delta[0] * axis[0] + q_delta[1] * axis[1] + q_delta[2] * axis[2]
    w = q_delta[3]
    norm = math.hypot(proj, w)
    if norm < 1e-8:
        return 0.0
    ang = 2.0 * math.atan2(proj / norm, w / norm)
    if ang > math.pi:
        ang -= 2.0 * math.pi
    elif ang < -math.pi:
        ang += 2.0 * math.pi
    return ang


def q_from_axis_angle(axis: Tuple[float, float, float], angle: float) -> Tuple[float, float, float, float]:
    s = math.sin(angle * 0.5)
    return qnorm((axis[0] * s, axis[1] * s, axis[2] * s, math.cos(angle * 0.5)))


def retarget_deltas_to_aurig(
    tpl: AuRigTemplate,
    times: List[float],
    hips_positions: List[Tuple[float, float, float]],
    deltas_per_frame: List[Dict[str, Tuple[float, float, float, float]]],
) -> Tuple[Dict[int, List[Tuple[float, float, float]]], Dict[int, List[Tuple[float, float, float, float]]]]:
    """
    Convert canonical Y-up T-pose world deltas + world hips positions into
    local translation/rotation tracks on Sims4_auRig.

    b__ROOT_bind__ carries the world translation and Hips rotation, while
    b__Pelvis__ stays at rest local rotation so thighs and spine pivot cleanly
    at the hip center (b__ROOT_bind__, y = 1.0122 m).
    """
    n_frames = len(times)
    trans_tracks: Dict[int, List[Tuple[float, float, float]]] = {
        tpl.root_bind_idx: list(hips_positions)
    }

    # Build ordered list of auRig joints driven by canonical deltas (parent-first order in template)
    driven: List[Tuple[int, str]] = [(tpl.root_bind_idx, "Hips")]
    for canon_name, s4_name in CANON_TO_AURIG.items():
        if canon_name == "Hips":
            continue
        if s4_name in tpl.name_to_idx:
            driven.append((tpl.name_to_idx[s4_name], canon_name))
    # Sort by node index so parent precedes child
    driven.sort(key=lambda item: item[0])

    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]] = {
        idx: [] for idx, _ in driven
    }
    for twist_name, _, _ in PROCEDURAL_TWIST_SPECS:
        rot_tracks[tpl.name_to_idx[twist_name]] = []

    prev_rot: Dict[int, Tuple[float, float, float, float]] = {}
    prev_twist_ang: Dict[str, float] = {tw: 0.0 for tw, _, _ in PROCEDURAL_TWIST_SPECS}

    for f in range(n_frames):
        dmap = deltas_per_frame[f]
        anim_wr: List[Tuple[float, float, float, float]] = list(tpl.rest_wr)

        # Evaluate b__ROOT_bind__ first
        d_hips = dmap.get("Hips", Q_IDENTITY)
        anim_wr[tpl.root_bind_idx] = qnorm(qmul(d_hips, tpl.tpose_wr[tpl.root_bind_idx]))
        q_root_local = qnorm(qmul(qinv(tpl.rest_wr[0]), anim_wr[tpl.root_bind_idx]))
        if tpl.root_bind_idx in prev_rot and qdot(prev_rot[tpl.root_bind_idx], q_root_local) < 0.0:
            q_root_local = (-q_root_local[0], -q_root_local[1], -q_root_local[2], -q_root_local[3])
        prev_rot[tpl.root_bind_idx] = q_root_local
        rot_tracks[tpl.root_bind_idx].append(q_root_local)

        # b__Pelvis__ inherits b__ROOT_bind__ at rest local rotation
        anim_wr[tpl.pelvis_idx] = qnorm(qmul(anim_wr[tpl.root_bind_idx], tpl.rest_lr[tpl.pelvis_idx]))

        for s4_idx, canon_name in driven:
            if s4_idx == tpl.root_bind_idx:
                continue
            d = dmap.get(canon_name)
            p_idx = tpl.parent[s4_idx]
            if d is None:
                # Preserve rest local rotation when source lacks this bone (e.g. missing finger)
                q_loc = tpl.rest_lr[s4_idx]
                anim_wr[s4_idx] = qnorm(qmul(anim_wr[p_idx], q_loc))
            else:
                target_wr = qnorm(qmul(d, tpl.tpose_wr[s4_idx]))
                anim_wr[s4_idx] = target_wr
                q_loc = qnorm(qmul(qinv(anim_wr[p_idx]), target_wr))
            prev = prev_rot.get(s4_idx)
            if prev is not None and qdot(prev, q_loc) < 0.0:
                q_loc = (-q_loc[0], -q_loc[1], -q_loc[2], -q_loc[3])
            prev_rot[s4_idx] = q_loc
            rot_tracks[s4_idx].append(q_loc)

        # Procedural anti-candy-wrapper twist bones along local +X
        for twist_name, driver_name, ratio in PROCEDURAL_TWIST_SPECS:
            t_idx = tpl.name_to_idx[twist_name]
            d_idx = tpl.name_to_idx[driver_name]
            q_driver = rot_tracks[d_idx][-1]
            q_delta = qnorm(qmul(qinv(tpl.rest_lr[d_idx]), q_driver))
            signed = extract_signed_twist_angle(q_delta, (1.0, 0.0, 0.0))
            prev_ang = prev_twist_ang[twist_name]
            unwrapped = signed + 2.0 * math.pi * round((prev_ang - signed) / (2.0 * math.pi))
            prev_twist_ang[twist_name] = unwrapped
            q_axial = q_from_axis_angle((1.0, 0.0, 0.0), unwrapped * ratio)
            q_tw = qnorm(qmul(tpl.rest_lr[t_idx], q_axial))
            prev = prev_rot.get(t_idx)
            if prev is not None and qdot(prev, q_tw) < 0.0:
                q_tw = (-q_tw[0], -q_tw[1], -q_tw[2], -q_tw[3])
            prev_rot[t_idx] = q_tw
            rot_tracks[t_idx].append(q_tw)

    return trans_tracks, rot_tracks


def write_aurig_glb(
    out_path: Path,
    clip_name: str,
    tpl: AuRigTemplate,
    times: List[float],
    trans_tracks: Dict[int, List[Tuple[float, float, float]]],
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
) -> int:
    bin_buf = bytearray()
    buffer_views: List[Dict] = []
    accessors: List[Dict] = []

    def append_bytes(raw: bytes) -> int:
        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        off = len(bin_buf)
        bin_buf.extend(raw)
        buffer_views.append({"buffer": 0, "byteOffset": off, "byteLength": len(raw)})
        return len(buffer_views) - 1

    def add_float_acc(values: Sequence[float], acc_type: str, comps: int, minmax: bool = False) -> int:
        raw = struct.pack(f"<{len(values)}f", *values)
        bv = append_bytes(raw)
        count = len(values) // comps
        acc: Dict = {"bufferView": bv, "componentType": 5126, "count": count, "type": acc_type}
        if minmax and count > 0:
            acc["min"] = [min(values[c::comps]) for c in range(comps)]
            acc["max"] = [max(values[c::comps]) for c in range(comps)]
        accessors.append(acc)
        return len(accessors) - 1

    t_acc = add_float_acc(times, "SCALAR", 1, minmax=True)
    samplers: List[Dict] = []
    channels: List[Dict] = []

    for node_idx, vals in sorted(trans_tracks.items()):
        v_flat = [float(c) for v in vals for c in v]
        v_acc = add_float_acc(v_flat, "VEC3", 3)
        samplers.append({"input": t_acc, "interpolation": "LINEAR", "output": v_acc})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": node_idx, "path": "translation"}})

    for node_idx, vals in sorted(rot_tracks.items()):
        q_flat = [float(c) for q in vals for c in q]
        q_acc = add_float_acc(q_flat, "VEC4", 4)
        samplers.append({"input": t_acc, "interpolation": "LINEAR", "output": q_acc})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": node_idx, "path": "rotation"}})

    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)

    gltf_json = {
        "asset": {"version": "2.0", "generator": "room-3d source-to-auRig exporter"},
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": [0]}],
        "nodes": tpl.nodes,
        "animations": [{"name": clip_name, "channels": channels, "samplers": samplers}],
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }
    json_bytes = json.dumps(gltf_json, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    header = struct.pack("<4sII", b"glTF", 2, total_len)
    json_chunk = struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
    bin_chunk = struct.pack("<I4s", len(bin_buf), b"BIN\x00") + bytes(bin_buf)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(".glb.tmp")
    tmp_path.write_bytes(header + json_chunk + bin_chunk)
    os.replace(tmp_path, out_path)
    return total_len


# ── SMPL-H / SMPL-X (.npz) Reader ────────────────────────────────────────────

def _smpl_joints_rest(smpl_model_path: Optional[Path], betas: Optional[np.ndarray]) -> Optional[np.ndarray]:
    if smpl_model_path is None or not smpl_model_path.exists():
        return None
    with np.load(smpl_model_path, allow_pickle=False) as m:
        v_template = m["v_template"]
        shapedirs = m["shapedirs"]
        j_reg = m["J_regressor"]
    if betas is not None:
        b = betas.reshape(-1)
        n_b = min(len(b), shapedirs.shape[-1])
        shaped = v_template + np.einsum("vck,k->vc", shapedirs[:, :, :n_b], b[:n_b])
    else:
        shaped = v_template
    return j_reg @ shaped


def read_smpl_npz(
    npz_path: Path,
    tpl: AuRigTemplate,
    target_fps: int = 30,
    smpl_model_path: Optional[Path] = None,
    translation_scale: Optional[float] = None,
    z_up_override: Optional[bool] = None,
    ground_to_floor: bool = False,
) -> Tuple[List[float], List[Tuple[float, float, float]], List[Dict[str, Tuple[float, float, float, float]]]]:
    with np.load(npz_path, allow_pickle=True) as data:
        keys = set(data.keys())
        if "poses" in keys:
            poses = np.asarray(data["poses"], dtype=np.float64)
            n_src = len(poses)
            n_joints = poses.shape[1] // 3
            body_poses = poses.reshape(n_src, n_joints, 3)
            root_orient = body_poses[:, 0, :]
            pose_body = body_poses[:, 1:22, :]
            pose_lhand = body_poses[:, 22:37, :] if n_joints >= 52 else None
            pose_rhand = body_poses[:, 37:52, :] if n_joints >= 52 else None
            fps_raw = float(data["mocap_frame_rate"]) if "mocap_frame_rate" in keys else (
                float(data["mocap_framerate"]) if "mocap_framerate" in keys else 60.0
            )
            is_z_up = True if z_up_override is None else z_up_override
        elif "pose_body" in keys and "root_orient" in keys:
            root_orient = np.asarray(data["root_orient"], dtype=np.float64)
            pose_body = np.asarray(data["pose_body"], dtype=np.float64).reshape(len(root_orient), 21, 3)
            pose_lhand = np.asarray(data["pose_lhand"], dtype=np.float64).reshape(len(root_orient), 15, 3) if "pose_lhand" in keys else None
            pose_rhand = np.asarray(data["pose_rhand"], dtype=np.float64).reshape(len(root_orient), 15, 3) if "pose_rhand" in keys else None
            fps_raw = float(data["mocap_frame_rate"]) if "mocap_frame_rate" in keys else 120.0
            is_z_up = False if z_up_override is None else z_up_override
        else:
            raise ValueError(f"Unsupported NPZ structure in {npz_path}: {sorted(keys)}")

        trans = np.asarray(data["trans"], dtype=np.float64)
        betas = np.asarray(data["betas"], dtype=np.float64) if "betas" in keys else None

    if not np.isfinite(trans).all() or not np.isfinite(pose_body).all() or not np.isfinite(root_orient).all():
        raise ValueError(f"Non-finite motion data in {npz_path}")

    step = max(1, round(fps_raw / target_fps))
    dt = step / fps_raw
    frame_indices = list(range(0, len(trans), step))
    times = [i * dt for i in range(len(frame_indices))]

    # Compute source rest pelvis height and scale factor if SMPL model provided
    scale = translation_scale
    rest_joints = _smpl_joints_rest(smpl_model_path, betas)
    pelvis_rest_offset = np.zeros(3)
    if rest_joints is not None:
        pelvis_rest_offset = rest_joints[0]  # SMPL pelvis rest pos in Y-up (if SMPLX) or Z-up? Note SMPLX is Y-up!
        if scale is None:
            # SMPLX rest[0] is pelvis, rest[10]/rest[11] are feet
            toe_y = 0.5 * (rest_joints[10, 1] + rest_joints[11, 1])
            src_leg_h = rest_joints[0, 1] - toe_y
            au_leg_h = tpl.hips_rest_y - tpl.sole_rest_y
            if src_leg_h > 0.2:
                scale = au_leg_h / src_leg_h
    if scale is None:
        scale = 1.17 if is_z_up else 1.0

    hips_positions: List[Tuple[float, float, float]] = []
    deltas_per_frame: List[Dict[str, Tuple[float, float, float, float]]] = []

    for sf in frame_indices:
        # World delta rotations (in canonical Y-up T-pose)
        world_q: List[Tuple[float, float, float, float]] = [Q_IDENTITY] * 22
        q_root = rodrigues_to_quat_xyzw(root_orient[sf])
        if is_z_up:
            q_root = qnorm(qmul(ROOT_CANCEL_ZUP, q_root))
        world_q[0] = q_root
        for j in range(1, 22):
            q_loc = rodrigues_to_quat_xyzw(pose_body[sf, j - 1])
            world_q[j] = qnorm(qmul(world_q[SMPL_PARENTS[j]], q_loc))

        dmap: Dict[str, Tuple[float, float, float, float]] = {
            SMPL_BODY_NAMES[j]: world_q[j] for j in range(22)
        }

        if pose_lhand is not None and pose_rhand is not None:
            for side, wrist_j, h_arr in (("Left", 20, pose_lhand[sf]), ("Right", 21, pose_rhand[sf])):
                idx = 0
                for finger in SMPL_HAND_FINGERS:
                    parent_q = world_q[wrist_j]
                    for seg in (1, 2, 3):
                        q_f = rodrigues_to_quat_xyzw(h_arr[idx])
                        idx += 1
                        w_f = qnorm(qmul(parent_q, q_f))
                        dmap[f"{side}Hand{finger}{seg}"] = w_f
                        parent_q = w_f

        deltas_per_frame.append(dmap)

        t = trans[sf]
        if is_z_up:
            # MOYO Z-up -> Y-up: (x, z, -y)
            pos_yup = (float(t[0] * scale), float(t[2] * scale), float(-t[1] * scale))
        else:
            # Inter-X is already Y-up; if rest_joints is available, add rest pelvis offset
            px = (t[0] + pelvis_rest_offset[0]) * scale
            py = (t[1] + pelvis_rest_offset[1]) * scale
            pz = (t[2] + pelvis_rest_offset[2]) * scale
            pos_yup = (float(px), float(py), float(pz))
        hips_positions.append(pos_yup)

    # Optional: shift vertical floor so the lowest foot/toe across the clip touches Y=0
    if ground_to_floor and hips_positions:
        # Compute approximate FK toe Y using auRig leg lengths & source deltas
        l_thigh_v = vsub(tpl.rest_wp[tpl.name_to_idx["b__L_Calf__"]], tpl.rest_wp[tpl.name_to_idx["b__L_Thigh__"]])
        l_calf_v = vsub(tpl.rest_wp[tpl.name_to_idx["b__L_Foot__"]], tpl.rest_wp[tpl.name_to_idx["b__L_Calf__"]])
        l_foot_v = vsub(tpl.rest_wp[tpl.name_to_idx["b__L_Toe__"]], tpl.rest_wp[tpl.name_to_idx["b__L_Foot__"]])
        r_thigh_v = vsub(tpl.rest_wp[tpl.name_to_idx["b__R_Calf__"]], tpl.rest_wp[tpl.name_to_idx["b__R_Thigh__"]])
        r_calf_v = vsub(tpl.rest_wp[tpl.name_to_idx["b__R_Foot__"]], tpl.rest_wp[tpl.name_to_idx["b__R_Calf__"]])
        r_foot_v = vsub(tpl.rest_wp[tpl.name_to_idx["b__R_Toe__"]], tpl.rest_wp[tpl.name_to_idx["b__R_Foot__"]])
        l_hip_off = vsub(tpl.rest_wp[tpl.name_to_idx["b__L_Thigh__"]], tpl.rest_wp[tpl.root_bind_idx])
        r_hip_off = vsub(tpl.rest_wp[tpl.name_to_idx["b__R_Thigh__"]], tpl.rest_wp[tpl.root_bind_idx])

        min_y_samples = []
        for f in range(len(times)):
            hp = hips_positions[f]
            dm = deltas_per_frame[f]
            ys = []
            for hip_off, tv, cv, fv, s_up, s_lo, s_ft in (
                (l_hip_off, l_thigh_v, l_calf_v, l_foot_v, "LeftUpLeg", "LeftLeg", "LeftFoot"),
                (r_hip_off, r_thigh_v, r_calf_v, r_foot_v, "RightUpLeg", "RightLeg", "RightFoot"),
            ):
                p_th = vadd(hp, qrot(dm["Hips"], hip_off))
                p_kn = vadd(p_th, qrot(dm[s_up], tv))
                p_an = vadd(p_kn, qrot(dm[s_lo], cv))
                p_to = vadd(p_an, qrot(dm[s_ft], fv))
                ys.extend((p_an[1] - 0.05, p_to[1]))
            min_y_samples.append(min(ys))
        floor_y = float(np.percentile(min_y_samples, 5))
        hips_positions = [(p[0], p[1] - floor_y, p[2]) for p in hips_positions]

    return times, hips_positions, deltas_per_frame


# ── Blender Armature (.fbx / .glb) Reader ────────────────────────────────────

def _resolve_blender_canon_map(arm) -> Dict[str, str]:
    """Map source armature bone names -> canonical Mixamo bone names."""
    mapping: Dict[str, str] = {}
    bone_names = {b.name for b in arm.data.bones}
    valid_canon = set(CANON_TO_AURIG.keys())

    # 1. Exact CC3 / Miley mapping
    for cc_name, canon in CC3_TO_CANON.items():
        if cc_name in bone_names:
            mapping[cc_name] = canon

    # 2. Mixamo / generic mixamorig: prefix
    for bname in bone_names:
        if bname in mapping:
            continue
        stripped = re.sub(r"^mixamorig[:_]?", "", bname, flags=re.IGNORECASE)
        if stripped in valid_canon:
            mapping[bname] = stripped
    return mapping


def read_blender_armature(
    src_path: Path,
    tpl: AuRigTemplate,
    target_fps: int = 30,
) -> Tuple[List[float], List[Tuple[float, float, float]], List[Dict[str, Tuple[float, float, float, float]]]]:
    import bpy
    from mathutils import Quaternion

    bpy.ops.wm.read_factory_settings(use_empty=True)
    ext = src_path.suffix.lower()
    if ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(src_path))
    elif ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(src_path))
    else:
        raise ValueError(f"Unsupported Blender import format: {src_path}")

    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not armatures:
        raise RuntimeError(f"No armature found in {src_path}")
    arm = armatures[0]
    src_to_canon = _resolve_blender_canon_map(arm)
    canon_to_src = {v: k for k, v in src_to_canon.items()}
    if "Hips" not in canon_to_src:
        raise RuntimeError(f"Hips bone not found in {src_path}: {list(arm.data.bones)[:10]}")

    # Blender Z-up -> glTF Y-up rotation
    q_z2y = Quaternion((1.0, 0.0, 0.0), -math.pi / 2.0)

    def to_yup_pos(vec) -> Tuple[float, float, float]:
        return (float(vec.x), float(vec.z), float(-vec.y))

    def to_yup_quat(q_bl) -> Tuple[float, float, float, float]:
        q = (q_z2y @ q_bl).normalized()
        return (float(q.x), float(q.y), float(q.z), float(q.w))

    # Capture rest world pose (clear animation temporarily or use edit/rest matrix_local)
    rest_world_mat = {
        canon: arm.matrix_world @ arm.data.bones[src_b].matrix_local
        for canon, src_b in canon_to_src.items()
    }
    rest_wp = {c: to_yup_pos(m.to_translation()) for c, m in rest_world_mat.items()}
    rest_wr = {c: to_yup_quat(m.to_quaternion()) for c, m in rest_world_mat.items()}

    # Auto A-pose -> T-pose alignment if source arms point downward (e.g. Miley CC3)
    src_a_to_t = {"L": Q_IDENTITY, "R": Q_IDENTITY}
    for side, ua, fa, target_vec in (
        ("L", "LeftArm", "LeftForeArm", (1.0, 0.0, 0.0)),
        ("R", "RightArm", "RightForeArm", (-1.0, 0.0, 0.0)),
    ):
        if ua in rest_wp and fa in rest_wp:
            arm_dir = vsub(rest_wp[fa], rest_wp[ua])
            if arm_dir[1] / max(1e-6, math.sqrt(sum(c * c for c in arm_dir))) < -0.1:
                src_a_to_t[side] = q_from_unit_vectors(arm_dir, target_vec)

    tpose_wr: Dict[str, Tuple[float, float, float, float]] = {}
    for canon, q in rest_wr.items():
        if canon.startswith("Left") and canon not in ("LeftShoulder", "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase"):
            tpose_wr[canon] = qnorm(qmul(src_a_to_t["L"], q))
        elif canon.startswith("Right") and canon not in ("RightShoulder", "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase"):
            tpose_wr[canon] = qnorm(qmul(src_a_to_t["R"], q))
        else:
            tpose_wr[canon] = q
    tpose_wr_inv = {c: qinv(q) for c, q in tpose_wr.items()}

    src_hips_rest_y = rest_wp["Hips"][1]
    hips_scale = tpl.hips_rest_y / src_hips_rest_y if src_hips_rest_y > 0.2 else 1.0

    # Determine action frame range and source FPS
    scene = bpy.context.scene
    fps_src = scene.render.fps / max(1e-6, scene.render.fps_base)
    act = arm.animation_data.action if arm.animation_data else None
    if act is not None:
        f_start, f_end = act.frame_range
    else:
        f_start, f_end = scene.frame_start, scene.frame_end
    f_start_i = int(round(f_start))
    f_end_i = int(round(f_end))
    duration = max(0.0, (f_end_i - f_start_i) / fps_src)
    n_out = max(2, int(round(duration * target_fps)) + 1)
    times = [i * (1.0 / target_fps) for i in range(n_out)]

    hips_positions: List[Tuple[float, float, float]] = []
    deltas_per_frame: List[Dict[str, Tuple[float, float, float, float]]] = []

    for i, t in enumerate(times):
        src_frame_f = f_start + t * fps_src
        src_frame_f = min(float(f_end), max(float(f_start), src_frame_f))
        scene.frame_set(int(math.floor(src_frame_f)), subframe=src_frame_f - math.floor(src_frame_f))

        dmap: Dict[str, Tuple[float, float, float, float]] = {}
        for canon, src_b in canon_to_src.items():
            pb = arm.pose.bones[src_b]
            m_world = arm.matrix_world @ pb.matrix
            q_anim = to_yup_quat(m_world.to_quaternion())
            dmap[canon] = qnorm(qmul(q_anim, tpose_wr_inv[canon]))
            if canon == "Hips":
                hp = to_yup_pos(m_world.to_translation())
                hips_positions.append((hp[0] * hips_scale, hp[1] * hips_scale, hp[2] * hips_scale))
        deltas_per_frame.append(dmap)

    return times, hips_positions, deltas_per_frame


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--name", type=str, default=None)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--smpl-model", type=Path, default=None)
    parser.add_argument("--translation-scale", type=float, default=None)
    parser.add_argument("--ground-to-floor", action="store_true")
    args = parser.parse_args(argv)

    tpl = AuRigTemplate()
    ext = args.input.suffix.lower()
    if ext == ".npz":
        times, hips_pos, deltas = read_smpl_npz(
            args.input,
            tpl,
            target_fps=args.fps,
            smpl_model_path=args.smpl_model,
            translation_scale=args.translation_scale,
            ground_to_floor=args.ground_to_floor,
        )
    else:
        if "bpy" not in sys.modules:
            raise RuntimeError("FBX/GLB input requires Blender CLI")
        times, hips_pos, deltas = read_blender_armature(args.input, tpl, target_fps=args.fps)

    trans_tracks, rot_tracks = retarget_deltas_to_aurig(tpl, times, hips_pos, deltas)
    clip_name = args.name or args.output.name.removesuffix(".aurig.glb").removesuffix(".glb")
    nbytes = write_aurig_glb(args.output, clip_name, tpl, times, trans_tracks, rot_tracks)
    print(f"Exported {args.output} ({len(times)} frames, {times[-1]:.3f}s, {nbytes} bytes)", flush=True)


if __name__ == "__main__":
    main()
