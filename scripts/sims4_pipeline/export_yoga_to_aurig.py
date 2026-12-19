#!/usr/bin/env python3
"""
export_yoga_to_aurig.py — Dedicated MOYO SMPL-H -> Sims 4 auRig (.aurig.glb)
exporter with curated trimming, XZ mat-centering, spike repair, Bharadvaja A
foot-support stabilization, and per-batch validation.

Usage:
  # Export batch 0 (clips 0..4, 5 by 5):
  python3 scripts/sims4_pipeline/export_yoga_to_aurig.py --batch 0 --batch-size 5

  # Render 5-panel visual contact sheet for batch 0 in Blender:
  blender --background -noaudio --python-exit-code 1 --python scripts/sims4_pipeline/export_yoga_to_aurig.py -- --batch 0 --render-only
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_sims4_mixamo_clips import q_from_unit_vectors, qdot, qinv, qmul, qnorm, qrot, qslerp, vadd, vsub
from export_to_aurig import (
    PROCEDURAL_TWIST_SPECS,
    Q_IDENTITY,
    ROOT_CANCEL_ZUP,
    SMPL_BODY_NAMES,
    SMPL_HAND_FINGERS,
    SMPL_PARENTS,
    AuRigTemplate,
    extract_signed_twist_angle,
    q_from_axis_angle,
    retarget_deltas_to_aurig,
    rodrigues_to_quat_xyzw,
    write_aurig_glb,
)

CATALOG_PATH = SCRIPT_DIR / "moyo_yoga_catalog.json"
OUT_DIR = ROOT_DIR / "public/animations/aurig/moyo"
REPORT_PATH = SCRIPT_DIR / "moyo_yoga_export_report.json"
MANIFEST_TS_PATH = ROOT_DIR / "src/features/scene/animations/moyoYogaManifest.ts"

# Calibrated MOYO -> Sims 4 auRig height scale:
# Original calibrated Mixamo factor 1.17 * (auRig hips 1.0122 / Mixamo hips 1.0427).
MOYO_AURIG_SCALE = 1.136
TARGET_FPS = 30
SPIKE_DEG_THRESHOLD = 25.0


def q_angle_deg(a: Tuple[float, float, float, float], b: Tuple[float, float, float, float]) -> float:
    d = min(1.0, abs(qdot(a, b)))
    return math.degrees(2.0 * math.acos(d))


def smooth_isolated_spikes(
    seq: List[Tuple[float, float, float, float]],
    thresh_deg: float = SPIKE_DEG_THRESHOLD,
) -> Tuple[List[Tuple[float, float, float, float]], int]:
    """Repair 1-to-4 frame mocap sensor glitch bursts via spherical interpolation."""
    out = list(seq)
    repaired = 0
    n = len(out)
    if n < 3:
        return out, 0

    for width in range(1, 9):
        f = 0
        while f < n - width - 1:
            a = f
            b = f + width + 1
            d_entry = q_angle_deg(out[a], out[a + 1])
            d_exit = q_angle_deg(out[b - 1], out[b])
            d_span = q_angle_deg(out[a], out[b])
            max_inner = max(q_angle_deg(out[k], out[k + 1]) for k in range(a, b))
            if (d_entry > thresh_deg or d_exit > thresh_deg) and max_inner > thresh_deg and d_span < min(thresh_deg, 0.75 * max_inner):
                for k in range(1, width + 1):
                    out[a + k] = qslerp(out[a], out[b], k / float(width + 1))
                repaired += width
                f = b
            else:
                f += 1
    return out, repaired


def eval_aurig_fk_frames(
    tpl: AuRigTemplate,
    trans_tracks: Dict[int, List[Tuple[float, float, float]]],
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
    n_frames: int,
) -> List[List[Tuple[float, float, float]]]:
    n_nodes = len(tpl.nodes)
    frames_wp: List[List[Tuple[float, float, float]]] = []
    for f in range(n_frames):
        wp = [(0.0, 0.0, 0.0)] * n_nodes
        wr = [Q_IDENTITY] * n_nodes
        for i in range(n_nodes):
            lp = trans_tracks[i][f] if i in trans_tracks else tpl.rest_lp[i]
            lr = rot_tracks[i][f] if i in rot_tracks else tpl.rest_lr[i]
            p = tpl.parent[i]
            if p < 0:
                wp[i], wr[i] = lp, lr
            else:
                wp[i] = vadd(wp[p], qrot(wr[p], lp))
                wr[i] = qnorm(qmul(wr[p], lr))
        frames_wp.append(wp)
    return frames_wp


# Smooth C-infinity anatomical clavicle soft-limit (degrees) for MOYO SMPL-H.
# Prevents MoSh++ fitting artifacts (60-95 deg clavicle collapse) while keeping
# small natural tilts near 1:1 and solving 2-bone arm IK to preserve wrist targets.
CLAVICLE_SOFT_MAX_DEG = 25.0


def _vlen(v: Tuple[float, float, float]) -> float:
    return math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])


def _vnorm(v: Tuple[float, float, float]) -> Tuple[float, float, float]:
    ln = _vlen(v)
    if ln < 1e-8:
        return (0.0, 0.0, 0.0)
    return (v[0] / ln, v[1] / ln, v[2] / ln)


def _vdot(a: Tuple[float, float, float], b: Tuple[float, float, float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _vcross(a: Tuple[float, float, float], b: Tuple[float, float, float]) -> Tuple[float, float, float]:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _vscale(v: Tuple[float, float, float], s: float) -> Tuple[float, float, float]:
    return (v[0] * s, v[1] * s, v[2] * s)


def _soft_limit_quat_angle(
    q_delta: Tuple[float, float, float, float],
    max_rad: float,
) -> Tuple[float, float, float, float]:
    """Compress a rotation delta angle smoothly with C-infinity tanh soft-limit."""
    x, y, z, w = q_delta
    if w < 0.0:
        x, y, z, w = -x, -y, -z, -w
    v_norm = math.sqrt(x * x + y * y + z * z)
    if v_norm < 1e-8:
        return Q_IDENTITY
    ang = 2.0 * math.atan2(v_norm, w)
    ang_new = max_rad * math.tanh(ang / max_rad)
    s = math.sin(ang_new * 0.5) / v_norm
    return qnorm((x * s, y * s, z * s, math.cos(ang_new * 0.5)))


def apply_anatomical_clavicle_arm_ik(
    tpl: AuRigTemplate,
    n_frames: int,
    trans_tracks: Dict[int, List[Tuple[float, float, float]]],
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
    max_clav_deg: float = CLAVICLE_SOFT_MAX_DEG,
) -> Dict[str, float]:
    """
    Replace extreme SMPL-H clavicle rotations with smooth anatomical clavicle
    motion and solve analytical 2-bone arm IK (UpperArm + Forearm) to keep the
    original world wrist position, elbow bend plane, and hand orientation.
    """
    max_rad = math.radians(max_clav_deg)
    n_nodes = len(tpl.nodes)
    side_specs = [
        (
            "L",
            tpl.name_to_idx["b__Spine2__"],
            tpl.name_to_idx["b__L_Clavicle__"],
            tpl.name_to_idx["b__L_UpperArm__"],
            tpl.name_to_idx["b__L_Forearm__"],
            tpl.name_to_idx["b__L_Hand__"],
        ),
        (
            "R",
            tpl.name_to_idx["b__Spine2__"],
            tpl.name_to_idx["b__R_Clavicle__"],
            tpl.name_to_idx["b__R_UpperArm__"],
            tpl.name_to_idx["b__R_Forearm__"],
            tpl.name_to_idx["b__R_Hand__"],
        ),
    ]

    twist_specs = [
        (tpl.name_to_idx[tw], tpl.name_to_idx[drv], ratio, tw)
        for tw, drv, ratio in PROCEDURAL_TWIST_SPECS
        if tw in ("b__L_ShoulderTwist__", "b__R_ShoulderTwist__", "b__L_ForearmTwist__", "b__R_ForearmTwist__")
    ]
    prev_twist_ang: Dict[str, float] = {tw: 0.0 for _, _, _, tw in twist_specs}
    prev_u_perp: Dict[str, Tuple[float, float, float]] = {}
    max_hand_err = 0.0
    max_clav_after = 0.0

    for f in range(n_frames):
        # Evaluate original FK for frame f
        wp: List[Tuple[float, float, float]] = [(0.0, 0.0, 0.0)] * n_nodes
        wr: List[Tuple[float, float, float, float]] = [Q_IDENTITY] * n_nodes
        for i in range(n_nodes):
            lp = trans_tracks[i][f] if i in trans_tracks else tpl.rest_lp[i]
            lr = rot_tracks[i][f] if i in rot_tracks else tpl.rest_lr[i]
            p = tpl.parent[i]
            if p < 0:
                wp[i], wr[i] = lp, lr
            else:
                wp[i] = vadd(wp[p], qrot(wr[p], lp))
                wr[i] = qnorm(qmul(wr[p], lr))

        for side, sp_idx, clav_idx, ua_idx, fa_idx, hand_idx in side_specs:
            # Original world targets from MOYO mocap
            p_sh_orig = wp[ua_idx]
            p_el_orig = wp[fa_idx]
            p_wr_orig = wp[hand_idx]
            wr_ua_orig = wr[ua_idx]
            wr_fa_orig = wr[fa_idx]
            wr_hand_orig = wr[hand_idx]

            L1 = _vlen(vsub(p_el_orig, p_sh_orig))
            L2 = _vlen(vsub(p_wr_orig, p_el_orig))

            # Smooth anatomical clavicle rotation
            lr_clav_rest = tpl.rest_lr[clav_idx]
            q_delta_orig = qnorm(qmul(qinv(lr_clav_rest), rot_tracks[clav_idx][f]))
            q_delta_new = _soft_limit_quat_angle(q_delta_orig, max_rad)
            ang_after = q_angle_deg(q_delta_new, Q_IDENTITY)
            if ang_after > max_clav_after:
                max_clav_after = ang_after
            lr_clav_new = qnorm(qmul(lr_clav_rest, q_delta_new))
            if f > 0 and qdot(rot_tracks[clav_idx][f - 1], lr_clav_new) < 0.0:
                lr_clav_new = (-lr_clav_new[0], -lr_clav_new[1], -lr_clav_new[2], -lr_clav_new[3])
            rot_tracks[clav_idx][f] = lr_clav_new

            # New clavicle world transform & grounded shoulder socket
            wr_clav_new = qnorm(qmul(wr[sp_idx], lr_clav_new))
            p_clav_new = vadd(wp[sp_idx], qrot(wr[sp_idx], tpl.rest_lp[clav_idx]))
            p_sh_new = vadd(p_clav_new, qrot(wr_clav_new, tpl.rest_lp[ua_idx]))

            # 2-bone analytical IK from p_sh_new -> p_wr_orig
            v_sw = vsub(p_wr_orig, p_sh_new)
            d_raw = _vlen(v_sw)
            if d_raw < 1e-6:
                continue
            u_sw = _vscale(v_sw, 1.0 / d_raw)
            d_min = abs(L1 - L2) + 1e-4
            d_max = (L1 + L2) - 1e-4
            d_eff = max(d_min, min(d_max, d_raw))

            cos_a = (L1 * L1 + d_eff * d_eff - L2 * L2) / (2.0 * L1 * d_eff)
            cos_a = max(-1.0, min(1.0, cos_a))
            sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))

            # Bend-plane axis from original mocap elbow
            v_se = vsub(p_el_orig, p_sh_new)
            v_pole = vsub(v_se, _vscale(u_sw, _vdot(v_se, u_sw)))
            if _vlen(v_pole) > 1e-5:
                u_perp = _vnorm(v_pole)
            elif side in prev_u_perp:
                vp2 = vsub(prev_u_perp[side], _vscale(u_sw, _vdot(prev_u_perp[side], u_sw)))
                u_perp = _vnorm(vp2) if _vlen(vp2) > 1e-5 else _vnorm(_vcross(u_sw, (0.0, 1.0, 0.0)))
            else:
                fb = _vcross(u_sw, (0.0, 1.0, 0.0))
                if _vlen(fb) < 1e-5:
                    fb = _vcross(u_sw, (0.0, 0.0, 1.0))
                u_perp = _vnorm(fb)
            if side in prev_u_perp and _vdot(prev_u_perp[side], u_perp) < 0.0 and _vlen(v_pole) <= 1e-5:
                u_perp = _vscale(u_perp, -1.0)
            prev_u_perp[side] = u_perp

            p_el_new = vadd(
                p_sh_new,
                vadd(_vscale(u_sw, L1 * cos_a), _vscale(u_perp, L1 * sin_a)),
            )
            p_wr_eff = vadd(p_sh_new, _vscale(u_sw, d_eff))
            hand_err = _vlen(vsub(p_wr_eff, p_wr_orig))
            if hand_err > max_hand_err:
                max_hand_err = hand_err

            # Swing-minimal orientations preserving original roll/twist & hand orientation
            u_ua_orig = _vnorm(vsub(p_el_orig, p_sh_orig))
            u_ua_new = _vnorm(vsub(p_el_new, p_sh_new))
            wr_ua_new = qnorm(qmul(q_from_unit_vectors(u_ua_orig, u_ua_new), wr_ua_orig))
            lr_ua_new = qnorm(qmul(qinv(wr_clav_new), wr_ua_new))

            u_fa_orig = _vnorm(vsub(p_wr_orig, p_el_orig))
            u_fa_new = _vnorm(vsub(p_wr_eff, p_el_new))
            wr_fa_new = qnorm(qmul(q_from_unit_vectors(u_fa_orig, u_fa_new), wr_fa_orig))
            lr_fa_new = qnorm(qmul(qinv(wr_ua_new), wr_fa_new))

            lr_hand_new = qnorm(qmul(qinv(wr_fa_new), wr_hand_orig))

            for idx, q_new in ((ua_idx, lr_ua_new), (fa_idx, lr_fa_new), (hand_idx, lr_hand_new)):
                if f > 0 and qdot(rot_tracks[idx][f - 1], q_new) < 0.0:
                    q_new = (-q_new[0], -q_new[1], -q_new[2], -q_new[3])
                rot_tracks[idx][f] = q_new

        # Recompute arm procedural twist bones to match IK-adjusted UpperArm/Hand
        for t_idx, d_idx, ratio, tw_name in twist_specs:
            q_driver = rot_tracks[d_idx][f]
            q_delta = qnorm(qmul(qinv(tpl.rest_lr[d_idx]), q_driver))
            signed = extract_signed_twist_angle(q_delta, (1.0, 0.0, 0.0))
            prev_ang = prev_twist_ang[tw_name]
            unwrapped = signed + 2.0 * math.pi * round((prev_ang - signed) / (2.0 * math.pi))
            prev_twist_ang[tw_name] = unwrapped
            q_tw = qnorm(qmul(tpl.rest_lr[t_idx], q_from_axis_angle((1.0, 0.0, 0.0), unwrapped * ratio)))
            if f > 0 and qdot(rot_tracks[t_idx][f - 1], q_tw) < 0.0:
                q_tw = (-q_tw[0], -q_tw[1], -q_tw[2], -q_tw[3])
            rot_tracks[t_idx][f] = q_tw

    return {
        "maxClavDegAfter": round(max_clav_after, 2),
        "maxHandErrCm": round(max_hand_err * 100.0, 2),
    }


def stabilize_bharadvaja_toe_support(
    tpl: AuRigTemplate,
    times: List[float],
    trans_tracks: Dict[int, List[Tuple[float, float, float]]],
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
) -> float:
    """Match the calibrated Bharadvaja A initial right-toe horizontal support."""
    hold_s = 42.0 / 30.0
    release_s = 52.0 / 30.0
    r_toe_idx = tpl.name_to_idx["b__R_Toe__"]
    frames_wp = eval_aurig_fk_frames(tpl, trans_tracks, rot_tracks, len(times))
    anchor_x, _, anchor_z = frames_wp[0][r_toe_idx]

    hold_frame = min(len(times) - 1, round(hold_s * TARGET_FPS))
    end_dx = anchor_x - frames_wp[hold_frame][r_toe_idx][0]
    end_dz = anchor_z - frames_wp[hold_frame][r_toe_idx][2]

    hips_seq = trans_tracks[tpl.root_bind_idx]
    for f, t in enumerate(times):
        if t >= release_s:
            break
        if t <= hold_s:
            dx = anchor_x - frames_wp[f][r_toe_idx][0]
            dz = anchor_z - frames_wp[f][r_toe_idx][2]
        else:
            alpha = (t - hold_s) / (release_s - hold_s)
            fade = 1.0 - alpha * alpha * (3.0 - 2.0 * alpha)
            dx = end_dx * fade
            dz = end_dz * fade
        hx, hy, hz = hips_seq[f]
        hips_seq[f] = (hx + dx, hy, hz + dz)

    # Measure residual toe drift during [0, hold_s]
    frames_after = eval_aurig_fk_frames(tpl, trans_tracks, rot_tracks, hold_frame + 1)
    max_drift = max(
        math.hypot(frames_after[f][r_toe_idx][0] - anchor_x, frames_after[f][r_toe_idx][2] - anchor_z)
        for f in range(hold_frame + 1)
    )
    return max_drift


def export_yoga_entry(entry: Dict, tpl: AuRigTemplate) -> Dict:
    npz_path = Path(entry["npz"])
    with np.load(npz_path, allow_pickle=True) as data:
        poses = np.asarray(data["poses"], dtype=np.float64)
        trans = np.asarray(data["trans"], dtype=np.float64)
        fps = float(data["mocap_frame_rate"]) if "mocap_frame_rate" in data else 60.0

    if not np.isfinite(poses).all() or not np.isfinite(trans).all():
        raise ValueError(f"Non-finite values in {npz_path}")

    n_src = len(poses)
    if "startS" in entry and "endS" in entry:
        f_start = max(0, min(n_src - 2, round(float(entry["startS"]) * fps)))
        f_end = max(f_start + 2, min(n_src, round(float(entry["endS"]) * fps) + 1))
    else:
        cut_start = float(entry.get("cutStartS", 0.0))
        cut_end = float(entry.get("cutEndS", 0.0))
        f_start = max(0, min(n_src - 2, round(cut_start * fps)))
        f_end = max(f_start + 2, n_src - round(cut_end * fps))

    step = max(1, round(fps / TARGET_FPS))
    if abs((fps / step) - TARGET_FPS) > 0.1:
        raise ValueError(f"Unexpected MOYO fps {fps} in {npz_path}")

    frame_indices = list(range(f_start, f_end, step))
    if len(frame_indices) < 2:
        raise ValueError(f"Clip too short after trim: {entry['id']}")

    dt = step / fps
    times = [i * dt for i in range(len(frame_indices))]

    n_joints = poses.shape[1] // 3
    body_poses = poses.reshape(n_src, n_joints, 3)

    # First collect local SMPL-H quaternions per sampled frame & smooth isolated spikes
    repaired_spikes = 0
    joint_seqs: List[List[Tuple[float, float, float, float]]] = []
    for j in range(min(52, n_joints)):
        seq = []
        for sf in frame_indices:
            q = rodrigues_to_quat_xyzw(body_poses[sf, j])
            if j == 0:
                q = qnorm(qmul(ROOT_CANCEL_ZUP, q))
            seq.append(q)
        if j < 22:
            seq, rep = smooth_isolated_spikes(seq)
            repaired_spikes += rep
        joint_seqs.append(seq)

    deltas_per_frame: List[Dict[str, Tuple[float, float, float, float]]] = []
    hips_positions: List[Tuple[float, float, float]] = []

    raw_t0 = trans[frame_indices[0]]
    x0 = float(raw_t0[0]) * MOYO_AURIG_SCALE
    z0 = float(-raw_t0[1]) * MOYO_AURIG_SCALE

    for i, sf in enumerate(frame_indices):
        world_q: List[Tuple[float, float, float, float]] = [Q_IDENTITY] * 22
        world_q[0] = joint_seqs[0][i]
        for j in range(1, 22):
            world_q[j] = qnorm(qmul(world_q[SMPL_PARENTS[j]], joint_seqs[j][i]))

        dmap: Dict[str, Tuple[float, float, float, float]] = {
            SMPL_BODY_NAMES[j]: world_q[j] for j in range(22)
        }
        if len(joint_seqs) >= 52:
            for side, wrist_j, offset in (("Left", 20, 22), ("Right", 21, 37)):
                idx = offset
                for finger in SMPL_HAND_FINGERS:
                    parent_q = world_q[wrist_j]
                    for seg in (1, 2, 3):
                        w_f = qnorm(qmul(parent_q, joint_seqs[idx][i]))
                        idx += 1
                        dmap[f"{side}Hand{finger}{seg}"] = w_f
                        parent_q = w_f
        deltas_per_frame.append(dmap)

        t = trans[sf]
        px = float(t[0]) * MOYO_AURIG_SCALE - x0
        py = float(t[2]) * MOYO_AURIG_SCALE
        pz = float(-t[1]) * MOYO_AURIG_SCALE - z0
        hips_positions.append((px, py, pz))

    trans_tracks, rot_tracks = retarget_deltas_to_aurig(tpl, times, hips_positions, deltas_per_frame)

    ik_stats = apply_anatomical_clavicle_arm_ik(tpl, len(times), trans_tracks, rot_tracks)
    extra_note = f"clavMax={ik_stats['maxClavDegAfter']:.1f}° handErr={ik_stats['maxHandErrCm']:.2f}cm"
    if entry["stem"] == "anim_yoga_bharadvajas_twist_pose_or_bharadvajasana_i_a":
        drift = stabilize_bharadvaja_toe_support(tpl, times, trans_tracks, rot_tracks)
        extra_note = f"{extra_note} bharadvaja_rtoe_drift={drift*100:.3f}cm"

    # Measure remaining rotation jumps > 25 deg on body auRig joints
    body_aurig_indices = [
        tpl.name_to_idx[name]
        for name in (
            "b__ROOT_bind__", "b__Spine0__", "b__Spine1__", "b__Spine2__", "b__Neck__", "b__Head__",
            "b__L_Clavicle__", "b__L_UpperArm__", "b__L_Forearm__", "b__L_Hand__",
            "b__R_Clavicle__", "b__R_UpperArm__", "b__R_Forearm__", "b__R_Hand__",
            "b__L_Thigh__", "b__L_Calf__", "b__L_Foot__", "b__L_Toe__",
            "b__R_Thigh__", "b__R_Calf__", "b__R_Foot__", "b__R_Toe__",
        )
    ]
    remaining_jumps = 0
    max_jump_deg = 0.0
    for idx in body_aurig_indices:
        seq = rot_tracks[idx]
        for f in range(1, len(seq)):
            ang = q_angle_deg(seq[f - 1], seq[f])
            if ang > max_jump_deg:
                max_jump_deg = ang
            if ang > SPIKE_DEG_THRESHOLD:
                remaining_jumps += 1

    # Validate FK bounds across sampled frames (step 5 for speed, plus frame 0 & mid)
    l_toe = tpl.name_to_idx["b__L_Toe__"]
    r_toe = tpl.name_to_idx["b__R_Toe__"]
    l_hand = tpl.name_to_idx["b__L_Hand__"]
    r_hand = tpl.name_to_idx["b__R_Hand__"]
    head = tpl.name_to_idx["b__Head__"]

    frames_wp = eval_aurig_fk_frames(tpl, trans_tracks, rot_tracks, len(times))
    min_toe_y = min(min(wp[l_toe][1], wp[r_toe][1]) for wp in frames_wp)
    min_hand_y = min(min(wp[l_hand][1], wp[r_hand][1]) for wp in frames_wp)
    min_pelvis_y = min(wp[tpl.root_bind_idx][1] for wp in frames_wp)
    max_head_y = max(wp[head][1] for wp in frames_wp)
    start_y = frames_wp[0][tpl.root_bind_idx][1]

    out_path = OUT_DIR / f"{entry['stem']}.aurig.glb"
    nbytes = write_aurig_glb(out_path, entry["id"], tpl, times, trans_tracks, rot_tracks)

    return {
        "id": entry["id"],
        "stem": entry["stem"],
        "label": entry["label"],
        "path": f"animations/aurig/moyo/{entry['stem']}.aurig.glb",
        "tags": entry["tags"],
        "frames": len(times),
        "duration": round(times[-1], 3),
        "sizeBytes": nbytes,
        "repairedSpikes": repaired_spikes,
        "remainingJumpsGt25": remaining_jumps,
        "maxStepDeg": round(max_jump_deg, 2),
        "startPelvisY": round(start_y, 3),
        "minPelvisY": round(min_pelvis_y, 3),
        "minToeY": round(min_toe_y, 3),
        "minHandY": round(min_hand_y, 3),
        "maxHeadY": round(max_head_y, 3),
        "note": extra_note,
    }


def render_batch_sheet(entries: List[Dict], batch_idx: int) -> Path:
    """Render a 5-panel contact sheet of the batch at each clip's midpoint frame."""
    import bpy
    from mathutils import Quaternion, Vector

    sim_model = ROOT_DIR / "public/models/sims4_real_sim.glb"
    out_dir = Path("/tmp/yoga_batches")
    out_dir.mkdir(parents=True, exist_ok=True)
    panel_paths: List[Path] = []

    for idx, entry in enumerate(entries):
        anim_glb = OUT_DIR / f"{entry['stem']}.aurig.glb"
        data = anim_glb.read_bytes()
        jlen, = struct.unpack_from("<I", data, 12)
        g = json.loads(data[20:20 + jlen])
        b = data[20 + jlen + 8:]
        accs, bvs, nodes = g["accessors"], g["bufferViews"], g["nodes"]
        anim = g["animations"][0]

        def read_acc(aidx):
            a = accs[aidx]
            bv = bvs[a["bufferView"]]
            off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
            comps = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
            vals = struct.unpack_from(f"<{a['count'] * comps}f", b, off)
            return [vals[k * comps:(k + 1) * comps] for k in range(a["count"])]

        n_frames = accs[anim["samplers"][0]["input"]]["count"]
        mid_f = n_frames // 2

        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.display.shading.light = "STUDIO"
        scene.display.shading.color_type = "MATERIAL"
        scene.render.resolution_x = 420
        scene.render.resolution_y = 420

        bpy.ops.mesh.primitive_plane_add(size=4.0, location=(0, 0, 0))
        bpy.ops.import_scene.gltf(filepath=str(sim_model))
        arm = next(o for o in bpy.context.selected_objects if o.type == "ARMATURE")
        for pb in arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.location = (0, 0, 0)
            pb.rotation_quaternion = (1, 0, 0, 0)

        for ch in anim["channels"]:
            ni = ch["target"]["node"]
            pb = arm.pose.bones.get(nodes[ni]["name"])
            if pb is None:
                continue
            vals = read_acc(anim["samplers"][ch["sampler"]]["output"])
            val = vals[min(mid_f, len(vals) - 1)]
            rt = Vector(nodes[ni].get("translation", [0, 0, 0]))
            rq_xyzw = nodes[ni].get("rotation", [0, 0, 0, 1])
            rq = Quaternion((rq_xyzw[3], rq_xyzw[0], rq_xyzw[1], rq_xyzw[2]))
            if ch["target"]["path"] == "translation":
                pb.location = rq.inverted() @ (Vector(val) - rt)
            else:
                ar = Quaternion((val[3], val[0], val[1], val[2]))
                pb.rotation_quaternion = rq.inverted() @ ar

        bpy.context.view_layer.update()
        w = arm.matrix_world @ arm.pose.bones["b__ROOT_bind__"].head
        cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
        scene.collection.objects.link(cam)
        scene.camera = cam
        target = Vector((w.x, w.y, max(0.35, min(0.95, w.z * 0.85))))
        cam.location = target + Vector((1.7, -2.1, 0.75))
        cam.rotation_euler = (target - cam.location).normalized().to_track_quat("-Z", "Y").to_euler()

        p_out = out_dir / f"b{batch_idx:02d}_p{idx}.png"
        scene.render.filepath = str(p_out)
        bpy.ops.render.render(write_still=True)
        panel_paths.append(p_out)

    # Compose horizontal 5-panel strip using Blender's image API
    imgs = [bpy.data.images.load(str(p)) for p in panel_paths]
    w, h = imgs[0].size[0], imgs[0].size[1]
    sheet = bpy.data.images.new("Sheet", width=w * len(imgs), height=h)
    dst = np.zeros((h, w * len(imgs), 4), dtype=np.float32)
    for k, img in enumerate(imgs):
        arr = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))
        dst[:, k * w:(k + 1) * w, :] = arr
    sheet.pixels[:] = dst.ravel().tolist()
    sheet_path = out_dir / f"batch_{batch_idx:02d}.png"
    sheet.filepath_raw = str(sheet_path)
    sheet.file_format = "PNG"
    sheet.save()
    return sheet_path


def write_manifest(entries: List[Dict], report_map: Dict[str, Dict]) -> None:
    defs = []
    for entry in entries:
        rep = report_map.get(entry["id"])
        if not rep:
            continue
        defs.append({
            "id": entry["id"],
            "path": rep["path"],
            "category": "yoga",
            "label": entry["label"],
            "tags": entry["tags"],
            "duration": rep["duration"],
        })
    ts = (
        "import type { AnimationDefinition } from './animationRegistry';\n\n"
        "/** Generated by scripts/sims4_pipeline/export_yoga_to_aurig.py. */\n"
        f"export const MOYO_YOGA_DEFINITIONS: AnimationDefinition[] = {json.dumps(defs, indent=2, ensure_ascii=False)};\n"
    )
    MANIFEST_TS_PATH.write_text(ts)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--batch", type=int, default=0, help="0-based batch index")
    parser.add_argument("--batch-size", type=int, default=5)
    parser.add_argument("--all", action="store_true", help="Export all entries")
    parser.add_argument("--render-only", action="store_true", help="Only render contact sheet inside Blender")
    parser.add_argument("--write-manifest", action="store_true", help="Update moyoYogaManifest.ts from exported report")
    args = parser.parse_args(argv)

    catalog = json.loads(CATALOG_PATH.read_text())
    if args.all:
        batch_entries = catalog
    else:
        s = args.batch * args.batch_size
        e = s + args.batch_size
        batch_entries = catalog[s:e]

    if not batch_entries:
        print(f"No entries in batch {args.batch} (total {len(catalog)})")
        return

    if args.render_only:
        if "bpy" not in sys.modules:
            raise RuntimeError("--render-only requires Blender CLI")
        sheet = render_batch_sheet(batch_entries, args.batch)
        print(f"Rendered contact sheet: {sheet}")
        return

    tpl = AuRigTemplate()
    report_map: Dict[str, Dict] = {}
    if REPORT_PATH.exists():
        for item in json.loads(REPORT_PATH.read_text()):
            report_map[item["id"]] = item

    for idx, entry in enumerate(batch_entries, start=1):
        res = export_yoga_entry(entry, tpl)
        report_map[res["id"]] = res
        flag = " [SPIKE_WARN]" if res["remainingJumpsGt25"] > 0 or res["minToeY"] < -0.05 else ""
        print(
            f"[{idx}/{len(batch_entries)}] {res['stem']}: {res['frames']}f {res['duration']:.2f}s "
            f"rep={res['repairedSpikes']} rem={res['remainingJumpsGt25']} maxStep={res['maxStepDeg']}° "
            f"startY={res['startPelvisY']} minToeY={res['minToeY']} minHandY={res['minHandY']}"
            f"{' ' + res['note'] if res['note'] else ''}{flag}",
            flush=True,
        )

    ordered_report = [report_map[e["id"]] for e in catalog if e["id"] in report_map]
    REPORT_PATH.write_text(json.dumps(ordered_report, indent=2, ensure_ascii=False) + "\n")

    if args.write_manifest:
        write_manifest(catalog, report_map)
        print(f"Updated {MANIFEST_TS_PATH} ({len(ordered_report)} yoga clips)")


if __name__ == "__main__":
    main()
