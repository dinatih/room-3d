#!/usr/bin/env python3
"""
export_sims4_mixamo_clips.py — Pure-Python retargeter & glTF 2.0 (.glb) exporter
converting extracted The Sims 4 RIG (auRig) + CLIP animations into canonical
Mixamo T-pose per-clip `.glb` files playable on ALL room-3d characters
(Lara Native, MakeHuman, Xbot, Y Bot, Mannequin, David, Ivy, Lucia, Jason, H2, etc.)
via the existing `retargetClip.ts` / Web Worker pipeline.

Math summary (coordinate-frame independent, zero Euler angles):
  1. Compute exact Y-up world rest transforms of every Sims 4 auRig bone.
  2. Compute exact A-pose -> T-pose arm rotations from auRig UpperArm->Forearm vectors
     so the canonical rest pose has horizontal arms (+X left, -X right).
  3. At each animation tick t, evaluate full 165-bone auRig FK to obtain world
     orientations Q_anim_world[b](t) (automatically folding b__Pelvis__ into thighs
     and b__ROOT__ into b__ROOT_bind__).
  4. Compute world delta from T-pose:
       Delta_world[b](t) = Q_anim_world[b](t) * Q_tpose_world[b]^-1
  5. Express each Mixamo bone's local rotation in the canonical identity-rest T-pose:
       Q_mixamo_local[b](t) = Delta_world[mixamo_parent(b)](t)^-1 * Delta_world[b](t)
     with hemisphere continuity across consecutive frames.
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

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

# Canonical 52-bone Mixamo hierarchy mapped from Sims 4 auRig bones:
# (mixamo_name, mixamo_parent_or_None, sims4_bone_name, arm_side_for_A_to_T)
MIXAMO_TO_SIMS4: List[Tuple[str, Optional[str], str, Optional[str]]] = [
    ("mixamorig:Hips", None, "b__ROOT_bind__", None),
    ("mixamorig:Spine", "mixamorig:Hips", "b__Spine0__", None),
    ("mixamorig:Spine1", "mixamorig:Spine", "b__Spine1__", None),
    ("mixamorig:Spine2", "mixamorig:Spine1", "b__Spine2__", None),
    ("mixamorig:Neck", "mixamorig:Spine2", "b__Neck__", None),
    ("mixamorig:Head", "mixamorig:Neck", "b__Head__", None),
    # Left arm & hand
    ("mixamorig:LeftShoulder", "mixamorig:Spine2", "b__L_Clavicle__", None),
    ("mixamorig:LeftArm", "mixamorig:LeftShoulder", "b__L_UpperArm__", "L"),
    ("mixamorig:LeftForeArm", "mixamorig:LeftArm", "b__L_Forearm__", "L"),
    ("mixamorig:LeftHand", "mixamorig:LeftForeArm", "b__L_Hand__", "L"),
    ("mixamorig:LeftHandThumb1", "mixamorig:LeftHand", "b__L_Thumb0__", "L"),
    ("mixamorig:LeftHandThumb2", "mixamorig:LeftHandThumb1", "b__L_Thumb1__", "L"),
    ("mixamorig:LeftHandThumb3", "mixamorig:LeftHandThumb2", "b__L_Thumb2__", "L"),
    ("mixamorig:LeftHandIndex1", "mixamorig:LeftHand", "b__L_Index0__", "L"),
    ("mixamorig:LeftHandIndex2", "mixamorig:LeftHandIndex1", "b__L_Index1__", "L"),
    ("mixamorig:LeftHandIndex3", "mixamorig:LeftHandIndex2", "b__L_Index2__", "L"),
    ("mixamorig:LeftHandMiddle1", "mixamorig:LeftHand", "b__L_Mid0__", "L"),
    ("mixamorig:LeftHandMiddle2", "mixamorig:LeftHandMiddle1", "b__L_Mid1__", "L"),
    ("mixamorig:LeftHandMiddle3", "mixamorig:LeftHandMiddle2", "b__L_Mid2__", "L"),
    ("mixamorig:LeftHandRing1", "mixamorig:LeftHand", "b__L_Ring0__", "L"),
    ("mixamorig:LeftHandRing2", "mixamorig:LeftHandRing1", "b__L_Ring1__", "L"),
    ("mixamorig:LeftHandRing3", "mixamorig:LeftHandRing2", "b__L_Ring2__", "L"),
    ("mixamorig:LeftHandPinky1", "mixamorig:LeftHand", "b__L_Pinky0__", "L"),
    ("mixamorig:LeftHandPinky2", "mixamorig:LeftHandPinky1", "b__L_Pinky1__", "L"),
    ("mixamorig:LeftHandPinky3", "mixamorig:LeftHandPinky2", "b__L_Pinky2__", "L"),
    # Right arm & hand
    ("mixamorig:RightShoulder", "mixamorig:Spine2", "b__R_Clavicle__", None),
    ("mixamorig:RightArm", "mixamorig:RightShoulder", "b__R_UpperArm__", "R"),
    ("mixamorig:RightForeArm", "mixamorig:RightArm", "b__R_Forearm__", "R"),
    ("mixamorig:RightHand", "mixamorig:RightForeArm", "b__R_Hand__", "R"),
    ("mixamorig:RightHandThumb1", "mixamorig:RightHand", "b__R_Thumb0__", "R"),
    ("mixamorig:RightHandThumb2", "mixamorig:RightHandThumb1", "b__R_Thumb1__", "R"),
    ("mixamorig:RightHandThumb3", "mixamorig:RightHandThumb2", "b__R_Thumb2__", "R"),
    ("mixamorig:RightHandIndex1", "mixamorig:RightHand", "b__R_Index0__", "R"),
    ("mixamorig:RightHandIndex2", "mixamorig:RightHandIndex1", "b__R_Index1__", "R"),
    ("mixamorig:RightHandIndex3", "mixamorig:RightHandIndex2", "b__R_Index2__", "R"),
    ("mixamorig:RightHandMiddle1", "mixamorig:RightHand", "b__R_Mid0__", "R"),
    ("mixamorig:RightHandMiddle2", "mixamorig:RightHandMiddle1", "b__R_Mid1__", "R"),
    ("mixamorig:RightHandMiddle3", "mixamorig:RightHandMiddle2", "b__R_Mid2__", "R"),
    ("mixamorig:RightHandRing1", "mixamorig:RightHand", "b__R_Ring0__", "R"),
    ("mixamorig:RightHandRing2", "mixamorig:RightHandRing1", "b__R_Ring1__", "R"),
    ("mixamorig:RightHandRing3", "mixamorig:RightHandRing2", "b__R_Ring2__", "R"),
    ("mixamorig:RightHandPinky1", "mixamorig:RightHand", "b__R_Pinky0__", "R"),
    ("mixamorig:RightHandPinky2", "mixamorig:RightHandPinky1", "b__R_Pinky1__", "R"),
    ("mixamorig:RightHandPinky3", "mixamorig:RightHandPinky2", "b__R_Pinky2__", "R"),
    # Left leg (b__Pelvis__ is automatically composed via world-space FK)
    ("mixamorig:LeftUpLeg", "mixamorig:Hips", "b__L_Thigh__", None),
    ("mixamorig:LeftLeg", "mixamorig:LeftUpLeg", "b__L_Calf__", None),
    ("mixamorig:LeftFoot", "mixamorig:LeftLeg", "b__L_Foot__", None),
    ("mixamorig:LeftToeBase", "mixamorig:LeftFoot", "b__L_Toe__", None),
    # Right leg
    ("mixamorig:RightUpLeg", "mixamorig:Hips", "b__R_Thigh__", None),
    ("mixamorig:RightLeg", "mixamorig:RightUpLeg", "b__R_Calf__", None),
    ("mixamorig:RightFoot", "mixamorig:RightLeg", "b__R_Foot__", None),
    ("mixamorig:RightToeBase", "mixamorig:RightFoot", "b__R_Toe__", None),
    # Anatomical twist bones (6) — shoulder, forearm & thigh
    ("mixamorig:LeftArmTwist", "mixamorig:LeftArm", "b__L_ShoulderTwist__", "L"),
    ("mixamorig:RightArmTwist", "mixamorig:RightArm", "b__R_ShoulderTwist__", "R"),
    ("mixamorig:LeftForeArmTwist", "mixamorig:LeftForeArm", "b__L_ForearmTwist__", "L"),
    ("mixamorig:RightForeArmTwist", "mixamorig:RightForeArm", "b__R_ForearmTwist__", "R"),
    ("mixamorig:LeftUpLegTwist", "mixamorig:LeftUpLeg", "b__L_ThighTwist__", None),
    ("mixamorig:RightUpLegTwist", "mixamorig:RightUpLeg", "b__R_ThighTwist__", None),
    # Facial expression bones (25) — rotational (jaw, eyes, eyelids) + translational (brows, cheeks, lips)
    ("mixamorig:FaceJaw", "mixamorig:Head", "b__Jaw__", None),
    ("mixamorig:FaceLeftEye", "mixamorig:Head", "b__L_Eye__", None),
    ("mixamorig:FaceRightEye", "mixamorig:Head", "b__R_Eye__", None),
    ("mixamorig:FaceLeftUpLid", "mixamorig:Head", "b__L_UpLid__", None),
    ("mixamorig:FaceLeftLoLid", "mixamorig:Head", "b__L_LoLid__", None),
    ("mixamorig:FaceRightUpLid", "mixamorig:Head", "b__R_UpLid__", None),
    ("mixamorig:FaceRightLoLid", "mixamorig:Head", "b__R_LoLid__", None),
    ("mixamorig:FaceLeftInBrow", "mixamorig:Head", "b__L_InBrow__", None),
    ("mixamorig:FaceLeftMidBrow", "mixamorig:Head", "b__L_MidBrow__", None),
    ("mixamorig:FaceLeftOutBrow", "mixamorig:Head", "b__L_OutBrow__", None),
    ("mixamorig:FaceRightInBrow", "mixamorig:Head", "b__R_InBrow__", None),
    ("mixamorig:FaceRightMidBrow", "mixamorig:Head", "b__R_MidBrow__", None),
    ("mixamorig:FaceRightOutBrow", "mixamorig:Head", "b__R_OutBrow__", None),
    ("mixamorig:FaceLeftCheek", "mixamorig:Head", "b__L_Cheek__", None),
    ("mixamorig:FaceRightCheek", "mixamorig:Head", "b__R_Cheek__", None),
    ("mixamorig:FaceLeftSquint", "mixamorig:Head", "b__L_Squint__", None),
    ("mixamorig:FaceRightSquint", "mixamorig:Head", "b__R_Squint__", None),
    ("mixamorig:FaceUpLip", "mixamorig:Head", "b__UpLip__", None),
    ("mixamorig:FaceLeftUpLip", "mixamorig:Head", "b__L_UpLip__", None),
    ("mixamorig:FaceRightUpLip", "mixamorig:Head", "b__R_UpLip__", None),
    ("mixamorig:FaceLeftMouth", "mixamorig:Head", "b__L_Mouth__", None),
    ("mixamorig:FaceRightMouth", "mixamorig:Head", "b__R_Mouth__", None),
    ("mixamorig:FaceLoLip", "mixamorig:FaceJaw", "b__LoLip__", None),
    ("mixamorig:FaceLeftLoLip", "mixamorig:FaceJaw", "b__L_LoLip__", None),
    ("mixamorig:FaceRightLoLip", "mixamorig:FaceJaw", "b__R_LoLip__", None),
]

FACIAL_BONE_NAMES = frozenset(
    mix_name for mix_name, _, _, _ in MIXAMO_TO_SIMS4 if mix_name.startswith("mixamorig:Face")
)

CATEGORY_TO_REGISTRY: Dict[str, str] = {
    "idle": "poses_idles",
    "walk": "locomotion",
    "run": "locomotion",
    "dance": "dances",
    "wave": "emotes_gestures",
    "talk": "emotes_gestures",
    "custom": "emotes_gestures",
}


# ── Quaternion / Vector math (XYZW convention) ───────────────────────────────

def qnorm(q: Tuple[float, float, float, float]) -> Tuple[float, float, float, float]:
    n = math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3])
    return (q[0] / n, q[1] / n, q[2] / n, q[3] / n) if n > 1e-12 else (0.0, 0.0, 0.0, 1.0)


def qinv(q: Tuple[float, float, float, float]) -> Tuple[float, float, float, float]:
    return (-q[0], -q[1], -q[2], q[3])


def qmul(a: Tuple[float, float, float, float], b: Tuple[float, float, float, float]) -> Tuple[float, float, float, float]:
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    )


def qdot(a: Tuple[float, float, float, float], b: Tuple[float, float, float, float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]


def qslerp(a: Tuple[float, float, float, float], b: Tuple[float, float, float, float], t: float) -> Tuple[float, float, float, float]:
    d = qdot(a, b)
    if d < 0.0:
        b = (-b[0], -b[1], -b[2], -b[3])
        d = -d
    if d > 0.9995:
        return qnorm((
            a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            a[2] + (b[2] - a[2]) * t,
            a[3] + (b[3] - a[3]) * t,
        ))
    theta = math.acos(min(1.0, max(-1.0, d)))
    sin_t = math.sin(theta)
    w0 = math.sin((1.0 - t) * theta) / sin_t
    w1 = math.sin(t * theta) / sin_t
    return qnorm((
        a[0] * w0 + b[0] * w1,
        a[1] * w0 + b[1] * w1,
        a[2] * w0 + b[2] * w1,
        a[3] * w0 + b[3] * w1,
    ))


def qrot(q: Tuple[float, float, float, float], v: Tuple[float, float, float]) -> Tuple[float, float, float]:
    qx, qy, qz, qw = q
    vx, vy, vz = v
    cx = qy * vz - qz * vy + qw * vx
    cy = qz * vx - qx * vz + qw * vy
    cz = qx * vy - qy * vx + qw * vz
    return (
        vx + 2.0 * (qy * cz - qz * cy),
        vy + 2.0 * (qz * cx - qx * cz),
        vz + 2.0 * (qx * cy - qy * cx),
    )


def vsub(a: Tuple[float, float, float], b: Tuple[float, float, float]) -> Tuple[float, float, float]:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def vadd(a: Tuple[float, float, float], b: Tuple[float, float, float]) -> Tuple[float, float, float]:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def vnorm(v: Tuple[float, float, float]) -> Tuple[float, float, float]:
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return (v[0] / l, v[1] / l, v[2] / l) if l > 1e-12 else (0.0, 1.0, 0.0)


def q_from_unit_vectors(u: Tuple[float, float, float], v: Tuple[float, float, float]) -> Tuple[float, float, float, float]:
    u = vnorm(u)
    v = vnorm(v)
    dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
    if dot > 0.999999:
        return (0.0, 0.0, 0.0, 1.0)
    if dot < -0.999999:
        return (0.0, 0.0, 1.0, 0.0)
    cx = u[1] * v[2] - u[2] * v[1]
    cy = u[2] * v[0] - u[0] * v[2]
    cz = u[0] * v[1] - u[1] * v[0]
    return qnorm((cx, cy, cz, 1.0 + dot))


# ── Sims 4 FK & Retargeting to Canonical Mixamo T-Pose ───────────────────────

def compute_s4_fk(
    rig: Sims4Rig,
    pos_override: Optional[Dict[int, Tuple[float, float, float]]] = None,
    rot_override: Optional[Dict[int, Tuple[float, float, float, float]]] = None,
) -> Tuple[List[Tuple[float, float, float]], List[Tuple[float, float, float, float]]]:
    n = len(rig.bones)
    wp: List[Tuple[float, float, float]] = [(0.0, 0.0, 0.0)] * n
    wr: List[Tuple[float, float, float, float]] = [(0.0, 0.0, 0.0, 1.0)] * n
    po = pos_override or {}
    ro = rot_override or {}

    for i, b in enumerate(rig.bones):
        lp = po.get(i, b.pos)
        lr = ro.get(i, b.quat)
        if b.parent < 0:
            wp[i] = lp
            wr[i] = lr
        else:
            rp = qrot(wr[b.parent], lp)
            wp[i] = vadd(wp[b.parent], rp)
            wr[i] = qnorm(qmul(wr[b.parent], lr))
    return wp, wr


def sample_vec_track(keys: Sequence[Tuple[int, Tuple[float, float, float]]], tick: int) -> Optional[Tuple[float, float, float]]:
    if not keys:
        return None
    if tick <= keys[0][0]:
        return keys[0][1]
    if tick >= keys[-1][0]:
        return keys[-1][1]
    lo = 0
    hi = len(keys) - 1
    while lo + 1 < hi:
        mid = (lo + hi) // 2
        if keys[mid][0] <= tick:
            lo = mid
        else:
            hi = mid
    t0, v0 = keys[lo]
    t1, v1 = keys[hi]
    if t1 == t0:
        return v0
    a = (tick - t0) / float(t1 - t0)
    return (v0[0] + (v1[0] - v0[0]) * a, v0[1] + (v1[1] - v0[1]) * a, v0[2] + (v1[2] - v0[2]) * a)


def sample_quat_track(keys: Sequence[Tuple[int, Tuple[float, float, float, float]]], tick: int) -> Optional[Tuple[float, float, float, float]]:
    if not keys:
        return None
    if tick <= keys[0][0]:
        return keys[0][1]
    if tick >= keys[-1][0]:
        return keys[-1][1]
    lo = 0
    hi = len(keys) - 1
    while lo + 1 < hi:
        mid = (lo + hi) // 2
        if keys[mid][0] <= tick:
            lo = mid
        else:
            hi = mid
    t0, q0 = keys[lo]
    t1, q1 = keys[hi]
    if t1 == t0:
        return q0
    a = (tick - t0) / float(t1 - t0)
    return qslerp(q0, q1, a)


def build_canonical_mixamo_rest(rig: Sims4Rig, hips_source: str = "b__ROOT_bind__") -> Tuple[
    List[Tuple[float, float, float]],  # local translations in canonical T-pose (meters)
    Dict[str, Tuple[float, float, float, float]],  # Q_s4_tpose_world per Mixamo bone
    Dict[str, Tuple[float, float, float, float]],  # A_to_T rotations
]:
    rest_wp, rest_wr = compute_s4_fk(rig)

    # Exact A-pose -> T-pose rotation from UpperArm -> Forearm vectors in auRig
    l_ua = rig.index_by_name["b__L_UpperArm__"]
    l_fa = rig.index_by_name["b__L_Forearm__"]
    r_ua = rig.index_by_name["b__R_UpperArm__"]
    r_fa = rig.index_by_name["b__R_Forearm__"]

    a_to_t = {
        "L": q_from_unit_vectors(vsub(rest_wp[l_fa], rest_wp[l_ua]), (1.0, 0.0, 0.0)),
        "R": q_from_unit_vectors(vsub(rest_wp[r_fa], rest_wp[r_ua]), (-1.0, 0.0, 0.0)),
    }

    # Compute T-pose world positions for canonical Mixamo rest skeleton (all rotations = Identity!)
    tpose_world_pos: Dict[str, Tuple[float, float, float]] = {}
    tpose_world_rot: Dict[str, Tuple[float, float, float, float]] = {}
    arm_pivot = {
        "L": rest_wp[l_ua],
        "R": rest_wp[r_ua],
    }

    for mix_name, _parent_name, s4_name, arm_side in MIXAMO_TO_SIMS4:
        if mix_name == "mixamorig:Hips":
            s4_name = hips_source
        bi = rig.index_by_name[s4_name]
        p = rest_wp[bi]
        r = rest_wr[bi]
        if arm_side is not None:
            pivot = arm_pivot[arm_side]
            q_corr = a_to_t[arm_side]
            p = vadd(pivot, qrot(q_corr, vsub(p, pivot)))
            r = qnorm(qmul(q_corr, r))
        tpose_world_pos[mix_name] = p
        tpose_world_rot[mix_name] = r

    local_translations: List[Tuple[float, float, float]] = []
    for mix_name, parent_name, _s4_name, _arm_side in MIXAMO_TO_SIMS4:
        if parent_name is None:
            local_translations.append(tpose_world_pos[mix_name])
        else:
            local_translations.append(vsub(tpose_world_pos[mix_name], tpose_world_pos[parent_name]))

    return local_translations, tpose_world_rot, a_to_t


def retarget_clip_to_mixamo(
    rig: Sims4Rig,
    clip: Sims4Clip,
    tpose_world_rot: Dict[str, Tuple[float, float, float, float]],
    hips_source: str = "b__ROOT_bind__",
) -> Tuple[
    List[float],
    List[Tuple[float, float, float]],
    Dict[str, List[Tuple[float, float, float, float]]],
    Dict[str, List[Tuple[float, float, float]]],
]:
    """
    Evaluate Sims4Clip across all ticks and produce:
      - times: [0.0, tick_dur, 2*tick_dur, ...]
      - hips_positions: world-space meters for mixamorig:Hips
      - bone_rotations: {mixamo_name: [(x,y,z,w), ...]} local rotations in canonical T-pose
      - bone_positions: {face_mixamo_name: [(x,y,z), ...]} local positions in canonical parent frame (meters)
    """
    tick_count = max(2, clip.tick_count)
    times = [t * clip.tick_duration for t in range(tick_count)]

    # Pre-index clip tracks by rig bone index
    pos_tracks: Dict[int, List[Tuple[int, Tuple[float, float, float]]]] = {}
    rot_tracks: Dict[int, List[Tuple[int, Tuple[float, float, float, float]]]] = {}
    for bh, tr in clip.tracks.items():
        b_idx = rig.index_by_hash.get(bh)
        if b_idx is None:
            continue
        if tr.positions:
            pos_tracks[b_idx] = sorted(tr.positions, key=lambda x: x[0])
        if tr.rotations:
            rot_tracks[b_idx] = sorted(tr.rotations, key=lambda x: x[0])

    tpose_rot_inv = {name: qinv(q) for name, q in tpose_world_rot.items()}
    s4_idx_by_mix = {mix_name: rig.index_by_name[s4_name] for mix_name, _, s4_name, _ in MIXAMO_TO_SIMS4}
    hips_idx = rig.index_by_name[hips_source]
    s4_idx_by_mix["mixamorig:Hips"] = hips_idx

    # Rest local translations of facial bones in canonical parent frame (for motion threshold filtering)
    rest_wp, _ = compute_s4_fk(rig)
    face_rest_rel: Dict[str, Tuple[float, float, float]] = {}
    for mix_name, parent_name, s4_name, _ in MIXAMO_TO_SIMS4:
        if mix_name in FACIAL_BONE_NAMES and parent_name is not None:
            face_rest_rel[mix_name] = vsub(rest_wp[s4_idx_by_mix[mix_name]], rest_wp[s4_idx_by_mix[parent_name]])

    hips_positions: List[Tuple[float, float, float]] = []
    bone_rotations: Dict[str, List[Tuple[float, float, float, float]]] = {
        mix_name: [] for mix_name, _, _, _ in MIXAMO_TO_SIMS4
    }
    raw_face_positions: Dict[str, List[Tuple[float, float, float]]] = {
        mix_name: [] for mix_name in face_rest_rel
    }
    prev_local: Dict[str, Tuple[float, float, float, float]] = {}

    for tick in range(tick_count):
        pos_ov: Dict[int, Tuple[float, float, float]] = {}
        rot_ov: Dict[int, Tuple[float, float, float, float]] = {}
        for bi, keys in pos_tracks.items():
            v = sample_vec_track(keys, tick)
            if v is not None:
                pos_ov[bi] = v
        for bi, keys in rot_tracks.items():
            q = sample_quat_track(keys, tick)
            if q is not None:
                rot_ov[bi] = q

        anim_wp, anim_wr = compute_s4_fk(rig, pos_ov, rot_ov)
        hips_positions.append(anim_wp[hips_idx])

        delta_world: Dict[str, Tuple[float, float, float, float]] = {}
        for mix_name, _parent_name, _s4_name, _arm_side in MIXAMO_TO_SIMS4:
            bi = s4_idx_by_mix[mix_name]
            delta_world[mix_name] = qnorm(qmul(anim_wr[bi], tpose_rot_inv[mix_name]))

        for mix_name, parent_name, _s4_name, _arm_side in MIXAMO_TO_SIMS4:
            if parent_name is None:
                q_loc = delta_world[mix_name]
            else:
                q_loc = qnorm(qmul(qinv(delta_world[parent_name]), delta_world[mix_name]))
            prev = prev_local.get(mix_name)
            if prev is not None and qdot(prev, q_loc) < 0.0:
                q_loc = (-q_loc[0], -q_loc[1], -q_loc[2], -q_loc[3])
            prev_local[mix_name] = q_loc
            bone_rotations[mix_name].append(q_loc)

            if mix_name in raw_face_positions and parent_name is not None:
                bi = s4_idx_by_mix[mix_name]
                pi = s4_idx_by_mix[parent_name]
                rel_world = vsub(anim_wp[bi], anim_wp[pi])
                rel_local = qrot(qinv(delta_world[parent_name]), rel_world)
                raw_face_positions[mix_name].append(rel_local)

    # Keep only facial position tracks that actually move (> 0.01 mm) and facial rotation tracks that rotate (> 0.01°)
    bone_positions: Dict[str, List[Tuple[float, float, float]]] = {}
    for mix_name, seq in raw_face_positions.items():
        rx, ry, rz = face_rest_rel[mix_name]
        max_d2 = max((p[0] - rx) ** 2 + (p[1] - ry) ** 2 + (p[2] - rz) ** 2 for p in seq)
        if max_d2 > 1e-10:
            bone_positions[mix_name] = seq

    for mix_name in FACIAL_BONE_NAMES:
        rot_seq = bone_rotations[mix_name]
        max_sin_half = max(math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]) for q in rot_seq)
        if max_sin_half < 1e-4:
            del bone_rotations[mix_name]

    return times, hips_positions, bone_rotations, bone_positions


# ── Minimal, Spec-Compliant Binary glTF 2.0 (.glb) Writer ────────────────────

def write_mixamo_animation_glb(
    out_path: Path,
    anim_name: str,
    local_translations: List[Tuple[float, float, float]],
    times: List[float],
    hips_positions: List[Tuple[float, float, float]],
    bone_rotations: Dict[str, List[Tuple[float, float, float, float]]],
    bone_positions: Optional[Dict[str, List[Tuple[float, float, float]]]] = None,
) -> int:
    """
    Write a self-contained binary glTF 2.0 (.glb) with:
      - Node 0: Armature root
      - Nodes 1..52: canonical Mixamo T-pose joints (identity rotations, meters)
      - Node 53: minimal 1-triangle skinned mesh referencing skin 0 so Three.js
                 GLTFLoader always instantiates joints as THREE.Bone
      - Animation 0: mixamorig:Hips.translation + all 52 bone rotation channels
    """
    bin_buf = bytearray()
    buffer_views: List[Dict] = []
    accessors: List[Dict] = []

    def append_bytes(raw: bytes, target: Optional[int] = None) -> int:
        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        offset = len(bin_buf)
        bin_buf.extend(raw)
        bv = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        buffer_views.append(bv)
        return len(buffer_views) - 1

    def add_float_accessor(
        values: Sequence[float],
        acc_type: str,
        components: int,
        include_minmax: bool = False,
        target: Optional[int] = None,
    ) -> int:
        raw = struct.pack(f"<{len(values)}f", *values)
        bv_idx = append_bytes(raw, target=target)
        count = len(values) // components
        acc: Dict = {
            "bufferView": bv_idx,
            "componentType": 5126,  # FLOAT
            "count": count,
            "type": acc_type,
        }
        if include_minmax and count > 0:
            mins = [min(values[c::components]) for c in range(components)]
            maxs = [max(values[c::components]) for c in range(components)]
            acc["min"] = mins
            acc["max"] = maxs
        accessors.append(acc)
        return len(accessors) - 1

    # Build node hierarchy: node 0 = Armature, nodes 1..N = Mixamo bones
    name_to_node: Dict[str, int] = {}
    for idx, (mix_name, _, _, _) in enumerate(MIXAMO_TO_SIMS4):
        name_to_node[mix_name] = idx + 1

    children_of: Dict[int, List[int]] = {0: []}
    for idx, (mix_name, parent_name, _, _) in enumerate(MIXAMO_TO_SIMS4):
        n_idx = idx + 1
        p_idx = 0 if parent_name is None else name_to_node[parent_name]
        children_of.setdefault(p_idx, []).append(n_idx)

    mesh_node_idx = len(MIXAMO_TO_SIMS4) + 1
    children_of[0].append(mesh_node_idx)

    nodes: List[Dict] = [{"name": "Armature", "children": children_of[0]}]
    for idx, (mix_name, _, _, _) in enumerate(MIXAMO_TO_SIMS4):
        n_idx = idx + 1
        t = local_translations[idx]
        node: Dict = {
            "name": mix_name,
            "translation": [float(t[0]), float(t[1]), float(t[2])],
            "rotation": [0.0, 0.0, 0.0, 1.0],
        }
        if n_idx in children_of:
            node["children"] = children_of[n_idx]
        nodes.append(node)

    # Minimal 1-triangle skinned mesh (skipped by animationSourcePlugin, ensures skin joints become THREE.Bone)
    pos_acc = add_float_accessor([0.0, 0.0, 0.0, 0.001, 0.0, 0.0, 0.0, 0.001, 0.0], "VEC3", 3, include_minmax=True, target=34962)
    joints_raw = struct.pack("<12B", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
    joints_bv = append_bytes(joints_raw, target=34962)
    accessors.append({"bufferView": joints_bv, "componentType": 5121, "count": 3, "type": "VEC4"})
    joints_acc = len(accessors) - 1
    weights_acc = add_float_accessor([1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0], "VEC4", 4, target=34962)

    # Inverse bind matrices (identity translations inverted for each joint)
    world_pos: List[Tuple[float, float, float]] = [(0.0, 0.0, 0.0)] * len(MIXAMO_TO_SIMS4)
    for idx, (_mix, parent_name, _, _) in enumerate(MIXAMO_TO_SIMS4):
        t = local_translations[idx]
        if parent_name is None:
            world_pos[idx] = t
        else:
            p_i = name_to_node[parent_name] - 1
            world_pos[idx] = vadd(world_pos[p_i], t)

    ibm_floats: List[float] = []
    for wx, wy, wz in world_pos:
        # Column-major 4x4 translation(-wx, -wy, -wz)
        ibm_floats.extend([
            1.0, 0.0, 0.0, 0.0,
            0.0, 1.0, 0.0, 0.0,
            0.0, 0.0, 1.0, 0.0,
            -wx, -wy, -wz, 1.0,
        ])
    ibm_acc = add_float_accessor(ibm_floats, "MAT4", 16)

    nodes.append({"name": "Sims4MixamoProxy", "mesh": 0, "skin": 0})

    # Animation accessors, samplers, channels
    time_acc = add_float_accessor(times, "SCALAR", 1, include_minmax=True)
    samplers: List[Dict] = []
    channels: List[Dict] = []

    # Hips translation track
    hips_flat = [c for v in hips_positions for c in v]
    hips_pos_acc = add_float_accessor(hips_flat, "VEC3", 3)
    samplers.append({"input": time_acc, "interpolation": "LINEAR", "output": hips_pos_acc})
    channels.append({"sampler": len(samplers) - 1, "target": {"node": name_to_node["mixamorig:Hips"], "path": "translation"}})

    # Bone rotation tracks (52 core + 6 twist + animated facial rotational bones)
    for mix_name, _, _, _ in MIXAMO_TO_SIMS4:
        rot_seq = bone_rotations.get(mix_name)
        if not rot_seq:
            continue
        rot_flat = [c for q in rot_seq for c in q]
        rot_acc = add_float_accessor(rot_flat, "VEC4", 4)
        samplers.append({"input": time_acc, "interpolation": "LINEAR", "output": rot_acc})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": name_to_node[mix_name], "path": "rotation"}})

    # Animated facial translation tracks (canonical parent frame, meters)
    if bone_positions:
        for mix_name, _, _, _ in MIXAMO_TO_SIMS4:
            pos_seq = bone_positions.get(mix_name)
            if not pos_seq:
                continue
            pos_flat = [c for v in pos_seq for c in v]
            pos_acc_f = add_float_accessor(pos_flat, "VEC3", 3)
            samplers.append({"input": time_acc, "interpolation": "LINEAR", "output": pos_acc_f})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": name_to_node[mix_name], "path": "translation"}})

    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)

    gltf_json = {
        "asset": {"version": "2.0", "generator": "room-3d Sims4-to-Mixamo exporter"},
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": [0]}],
        "nodes": nodes,
        "meshes": [{
            "name": "Sims4MixamoProxy",
            "primitives": [{
                "attributes": {"POSITION": pos_acc, "JOINTS_0": joints_acc, "WEIGHTS_0": weights_acc},
            }],
        }],
        "skins": [{
            "name": "MixamoRig",
            "inverseBindMatrices": ibm_acc,
            "joints": [i + 1 for i in range(len(MIXAMO_TO_SIMS4))],
            "skeleton": 1,
        }],
        "animations": [{
            "name": anim_name,
            "channels": channels,
            "samplers": samplers,
        }],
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
    out_path.write_bytes(header + json_chunk + bin_chunk)
    return total_len


def to_kebab(s: str) -> str:
    return s.replace("_", "-").lower()


def main() -> int:
    p = argparse.ArgumentParser(description="Retarget extracted Sims 4 clips to canonical Mixamo T-pose GLBs.")
    p.add_argument("--input", required=True, help="Dossier contenant manifest.json, .rig et clips/*.clip")
    p.add_argument("--out-dir", default="public/animations/sims4", help="Dossier de sortie des GLB par animation")
    p.add_argument(
        "--manifest-ts",
        default="src/features/scene/animations/sims4Manifest.ts",
        help="Fichier TypeScript manifest généré pour animationRegistry.ts",
    )
    args = p.parse_args()

    in_dir = Path(args.input).resolve()
    manifest = json.loads((in_dir / "manifest.json").read_text(encoding="utf-8"))
    rig = parse_rig((in_dir / manifest["rig"]["file"]).read_bytes())
    local_translations, tpose_world_rot, _a_to_t = build_canonical_mixamo_rest(rig)

    # Parse clips and stitch LF+RF pairs identically to convert_sims4_to_glb.py
    parsed_entries: List[Tuple[Dict, Sims4Clip]] = []
    pair_buckets: Dict[str, Dict[str, Tuple[Dict, Sims4Clip]]] = {}
    pair_order: List[str] = []

    for item in manifest["clips"]:
        cpath = in_dir / item["file"]
        if not cpath.is_file():
            continue
        clip_obj = parse_clip(cpath.read_bytes())
        pid = item.get("stitch_pair")
        if pid:
            if pid not in pair_buckets:
                pair_buckets[pid] = {}
                pair_order.append(pid)
            pair_buckets[pid][item.get("stitch_role", "L")] = (item, clip_obj)
        else:
            parsed_entries.append((item, clip_obj))

    final_anims: List[Tuple[str, str, str, str, Sims4Clip]] = []
    idle_entries = [(it, cl) for it, cl in parsed_entries if it.get("category") == "idle"]
    other_entries = [(it, cl) for it, cl in parsed_entries if it.get("category") != "idle"]

    for it, cl in idle_entries:
        final_anims.append((it["id"], it["label"], it["category"], it["clip"], cl))
    for pid in pair_order:
        bucket = pair_buckets[pid]
        if "L" in bucket and "R" in bucket:
            ml, cl = bucket["L"]
            mr, cr = bucket["R"]
            stitched = stitch_locomotion_pair(cl, cr, pid)
            final_anims.append((pid, ml.get("stitch_label", pid), ml.get("category", "walk"), f"{ml['clip']} + {mr['clip']}", stitched))
        else:
            for rit, rcl in bucket.values():
                final_anims.append((rit["id"], rit["label"], rit["category"], rit["clip"], rcl))
    for it, cl in other_entries:
        final_anims.append((it["id"], it["label"], it["category"], it["clip"], cl))

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    definitions: List[Dict] = []
    total_bytes = 0
    for anim_id, label, category, source_name, clip_obj in final_anims:
        kebab_id = f"sims4-{to_kebab(anim_id)}"
        glb_name = f"{kebab_id}.glb"
        glb_path = out_dir / glb_name

        times, hips_pos, bone_rots, bone_pos = retarget_clip_to_mixamo(rig, clip_obj, tpose_world_rot)
        nbytes = write_mixamo_animation_glb(glb_path, kebab_id, local_translations, times, hips_pos, bone_rots, bone_pos)
        total_bytes += nbytes

        reg_cat = CATEGORY_TO_REGISTRY.get(category, "emotes_gestures")
        tags = sorted(set(["sims4", category, *to_kebab(anim_id).split("-")]))
        definitions.append({
            "id": kebab_id,
            "path": f"animations/sims4/{glb_name}",
            "category": reg_cat,
            "label": f"Sims 4 · {label}",
            "tags": tags,
            "duration": round(clip_obj.duration, 4),
        })
        print(f"  + {kebab_id:28s} ({clip_obj.duration:.2f}s, {nbytes / 1024:.1f} Ko) <- {source_name}")

    # Write sims4Manifest.ts
    manifest_ts = Path(args.manifest_ts).resolve()
    manifest_ts.parent.mkdir(parents=True, exist_ok=True)
    ts_body = (
        "import type { AnimationDefinition } from './animationRegistry';\n\n"
        "/** Generated by scripts/sims4_pipeline/export_sims4_mixamo_clips.py. */\n"
        f"export const SIMS4_ANIMATION_DEFINITIONS: AnimationDefinition[] = {json.dumps(definitions, indent=2, ensure_ascii=False)};\n"
    )
    manifest_ts.write_text(ts_body, encoding="utf-8")
    print(f"[sims4-mixamo] {len(definitions)} GLB exportés ({total_bytes / 1024:.1f} Ko) -> {out_dir}")
    print(f"[sims4-mixamo] Manifest généré -> {manifest_ts}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
