#!/usr/bin/env python3
"""
ground_contact_ik.py — Baked exact ground-contact solver (Y >= 0) for MOYO yoga
clips targeting Sims 4 auRig (.aurig.glb).

Uses real Linear Blend Skinning on public/models/sims4_real_sim.glb (7,778 verts)
so every body part (hands, fingers, forearms, elbows, head, shoulders, torso,
knees, feet, toes) clears Y = 0 with zero runtime FPS cost:
  1. Support-plane root lift (core when core < 0, otherwise 2nd-deepest limb or
     sole grounded limb) so balanced poses stay flat without floating.
  2. Distal wrist/ankle floor-flattening (hinge upward around horizontal axis
     only when fingers/toes dip below Y = 0 while the wrist/ankle is above).
  3. Analytical 2-bone limb ground IK (arms & legs) for any remaining dipping
     extremity, keeping grounded supports on Y = 0.
  4. Exact final mesh-min-Y safety root lift guaranteeing Y >= 0.0 mm on every
     frame and every vertex.
"""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np

from export_sims4_mixamo_clips import q_from_unit_vectors, qdot, qinv, qmul, qnorm, qrot, qslerp, vadd, vsub
from export_to_aurig import (
    PROCEDURAL_TWIST_SPECS,
    Q_IDENTITY,
    AuRigTemplate,
    extract_signed_twist_angle,
    q_from_axis_angle,
)

ROOT_DIR = Path(__file__).resolve().parents[2]
SIM_MODEL_PATH = ROOT_DIR / "public/models/sims4_real_sim.glb"


def _vlen(v: Tuple[float, float, float]) -> float:
    return math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])


def _vnorm(v: Tuple[float, float, float]) -> Tuple[float, float, float]:
    ln = _vlen(v)
    return (0.0, 0.0, 0.0) if ln < 1e-8 else (v[0] / ln, v[1] / ln, v[2] / ln)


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


def _read_glb(path: Path) -> Tuple[Dict, bytes]:
    data = path.read_bytes()
    jlen, = struct.unpack_from("<I", data, 12)
    return json.loads(data[20:20 + jlen]), data[20 + jlen + 8:]


def _read_acc(g: Dict, b: bytes, idx: int) -> np.ndarray:
    a = g["accessors"][idx]
    bv = g["bufferViews"][a["bufferView"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    comps = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    dtype = {5126: np.float32, 5123: np.uint16, 5121: np.uint8, 5125: np.uint32}[a["componentType"]]
    return np.frombuffer(b, dtype=dtype, count=a["count"] * comps, offset=off).reshape(a["count"], comps)


def _quat_xyzw_to_mat_batch(q: np.ndarray) -> np.ndarray:
    x, y, z, w = q[..., 0], q[..., 1], q[..., 2], q[..., 3]
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    m = np.empty(q.shape[:-1] + (3, 3), dtype=np.float32)
    m[..., 0, 0] = 1.0 - 2.0 * (yy + zz)
    m[..., 0, 1] = 2.0 * (xy - wz)
    m[..., 0, 2] = 2.0 * (xz + wy)
    m[..., 1, 0] = 2.0 * (xy + wz)
    m[..., 1, 1] = 1.0 - 2.0 * (xx + zz)
    m[..., 1, 2] = 2.0 * (yz - wx)
    m[..., 2, 0] = 2.0 * (xz - wy)
    m[..., 2, 1] = 2.0 * (yz + wx)
    m[..., 2, 2] = 1.0 - 2.0 * (xx + yy)
    return m


def _group_of_joint(name: str) -> str:
    if name.startswith("b__L_") and any(k in name for k in ("Elbow", "Forearm", "Hand", "Thumb", "Index", "Mid", "Ring", "Pinky")):
        return "L_arm"
    if name.startswith("b__R_") and any(k in name for k in ("Elbow", "Forearm", "Hand", "Thumb", "Index", "Mid", "Ring", "Pinky")):
        return "R_arm"
    if name.startswith("b__L_") and any(k in name for k in ("Knee", "Calf", "Foot", "Toe")):
        return "L_leg"
    if name.startswith("b__R_") and any(k in name for k in ("Knee", "Calf", "Foot", "Toe")):
        return "R_leg"
    return "core"


def _is_hand_joint(name: str, prefix: str) -> bool:
    return name.startswith(prefix) and any(k in name for k in ("Hand", "Thumb", "Index", "Mid", "Ring", "Pinky"))


def _is_foot_joint(name: str, prefix: str) -> bool:
    return name.startswith(prefix) and any(k in name for k in ("Foot", "Toe"))


class SimGroundSkin:
    """Cached Sims 4 real mesh skinning data for fast per-frame Y evaluation."""

    def __init__(self, tpl: AuRigTemplate, glb_path: Path = SIM_MODEL_PATH) -> None:
        g, b = _read_glb(glb_path)
        nodes = g["nodes"]
        self.n_nodes = len(nodes)
        self.parent = [-1] * self.n_nodes
        for i, n in enumerate(nodes):
            for ch in n.get("children", []):
                self.parent[ch] = i

        order: List[int] = []
        visited = [False] * self.n_nodes

        def visit(i: int) -> None:
            if visited[i]:
                return
            if self.parent[i] >= 0:
                visit(self.parent[i])
            visited[i] = True
            order.append(i)

        for i in range(self.n_nodes):
            visit(i)
        self.order = order

        skin = g["skins"][0]
        self.joints = np.asarray(skin["joints"], dtype=np.int32)
        ibm = _read_acc(g, b, skin["inverseBindMatrices"]).reshape(-1, 4, 4)
        self.ibm = np.transpose(ibm, (0, 2, 1)).astype(np.float32)

        all_pos, all_j, all_w = [], [], []
        for mesh in g["meshes"]:
            for prim in mesh["primitives"]:
                attrs = prim["attributes"]
                all_pos.append(_read_acc(g, b, attrs["POSITION"]).astype(np.float32))
                all_j.append(_read_acc(g, b, attrs["JOINTS_0"]).astype(np.int32))
                all_w.append(_read_acc(g, b, attrs["WEIGHTS_0"]).astype(np.float32))
        pos = np.concatenate(all_pos, axis=0)
        self.pos_h = np.concatenate([pos, np.ones((len(pos), 1), dtype=np.float32)], axis=1)
        self.ji = np.concatenate(all_j, axis=0)
        self.jw = np.concatenate(all_w, axis=0)
        self.n_verts = len(pos)

        self.rest_t = np.zeros((self.n_nodes, 3), dtype=np.float32)
        self.rest_r = np.zeros((self.n_nodes, 4), dtype=np.float32)
        self.rest_r[:, 3] = 1.0
        self.name_to_sim: Dict[str, int] = {}
        for i, n in enumerate(nodes):
            if "name" in n:
                self.name_to_sim[n["name"]] = i
            if "translation" in n:
                self.rest_t[i] = n["translation"]
            if "rotation" in n:
                self.rest_r[i] = n["rotation"]

        # Map auRig node index -> sim node index
        self.tpl_to_sim: List[Tuple[int, int]] = []
        for ti, tn in enumerate(tpl.nodes):
            nm = tn.get("name")
            if nm in self.name_to_sim:
                self.tpl_to_sim.append((ti, self.name_to_sim[nm]))

        # Vertex region & distal masks
        jnames = [nodes[j].get("name", "") for j in self.joints]
        dom_j = self.ji[np.arange(self.n_verts), np.argmax(self.jw, axis=1)]
        dom_names = [jnames[j] for j in dom_j]
        groups = [_group_of_joint(nm) for nm in dom_names]
        self.group_masks: Dict[str, np.ndarray] = {
            gname: np.array([g == gname for g in groups], dtype=bool)
            for gname in ("core", "L_arm", "R_arm", "L_leg", "R_leg")
        }
        self.distal_masks: Dict[str, np.ndarray] = {
            "L_hand": np.array([_is_hand_joint(nm, "b__L_") for nm in dom_names], dtype=bool),
            "R_hand": np.array([_is_hand_joint(nm, "b__R_") for nm in dom_names], dtype=bool),
            "L_foot": np.array([_is_foot_joint(nm, "b__L_") for nm in dom_names], dtype=bool),
            "R_foot": np.array([_is_foot_joint(nm, "b__R_") for nm in dom_names], dtype=bool),
        }

        # Precompute compact active weight-term arrays for fast single-frame & batch skinning
        self.terms = []
        for k in range(4):
            mask = self.jw[:, k] > 0.0
            self.terms.append((
                np.nonzero(mask)[0].astype(np.int32),
                self.ji[mask, k].astype(np.int32),
                self.pos_h[mask],
                self.jw[mask, k],
            ))

    def eval_wmat_batch(
        self,
        frame_indices: List[int],
        trans_tracks: Dict[int, List[Tuple[float, float, float]]],
        rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
    ) -> np.ndarray:
        F = len(frame_indices)
        lt = np.broadcast_to(self.rest_t, (F, self.n_nodes, 3)).copy()
        lr = np.broadcast_to(self.rest_r, (F, self.n_nodes, 4)).copy()
        for ti, si in self.tpl_to_sim:
            if ti in trans_tracks:
                arr = trans_tracks[ti]
                lt[:, si] = np.asarray([arr[f] for f in frame_indices], dtype=np.float32)
            if ti in rot_tracks:
                arr = rot_tracks[ti]
                lr[:, si] = np.asarray([arr[f] for f in frame_indices], dtype=np.float32)
        lm = _quat_xyzw_to_mat_batch(lr)
        wmat = np.zeros((F, self.n_nodes, 4, 4), dtype=np.float32)
        wmat[:, :, 3, 3] = 1.0
        for i in self.order:
            p = self.parent[i]
            if p < 0:
                wmat[:, i, :3, :3] = lm[:, i]
                wmat[:, i, :3, 3] = lt[:, i]
            else:
                wmat[:, i, :3, :3] = wmat[:, p, :3, :3] @ lm[:, i]
                wmat[:, i, :3, 3] = wmat[:, p, :3, 3] + np.einsum("fij,fj->fi", wmat[:, p, :3, :3], lt[:, i])
        return wmat

    def eval_vy_batch(self, wmat: np.ndarray) -> np.ndarray:
        F = wmat.shape[0]
        skin_y = np.einsum("fjk,jkl->fjl", wmat[:, self.joints, 1, :], self.ibm)
        vy = np.zeros((F, self.n_verts), dtype=np.float32)
        for vidx, jidx, pk, wk in self.terms:
            vy[:, vidx] += np.einsum("fmj,mj->fm", skin_y[:, jidx, :], pk) * wk
        return vy

    def eval_single_frame_xyz(
        self,
        f: int,
        trans_tracks: Dict[int, List[Tuple[float, float, float]]],
        rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
    ) -> Tuple[np.ndarray, np.ndarray]:
        """Return (wmat[N,4,4], verts[V,3]) for a single frame f."""
        lt = self.rest_t.copy()
        lr = self.rest_r.copy()
        for ti, si in self.tpl_to_sim:
            if ti in trans_tracks:
                lt[si] = trans_tracks[ti][f]
            if ti in rot_tracks:
                lr[si] = rot_tracks[ti][f]
        lm = _quat_xyzw_to_mat_batch(lr)
        wmat = np.broadcast_to(np.eye(4, dtype=np.float32), (self.n_nodes, 4, 4)).copy()
        for i in self.order:
            p = self.parent[i]
            if p < 0:
                wmat[i, :3, :3] = lm[i]
                wmat[i, :3, 3] = lt[i]
            else:
                wmat[i, :3, :3] = wmat[p, :3, :3] @ lm[i]
                wmat[i, :3, 3] = wmat[p, :3, 3] + wmat[p, :3, :3] @ lt[i]
        skin = np.einsum("jkl,jlm->jkm", wmat[self.joints, :3, :], self.ibm)  # (J, 3, 4)
        verts = np.zeros((self.n_verts, 3), dtype=np.float32)
        for vidx, jidx, pk, wk in self.terms:
            verts[vidx] += np.einsum("mck,mk->mc", skin[jidx], pk) * wk[:, None]
        return wmat, verts

    def eval_single_frame_vy(
        self,
        f: int,
        trans_tracks: Dict[int, List[Tuple[float, float, float]]],
        rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
    ) -> np.ndarray:
        wmat = self.eval_wmat_batch([f], trans_tracks, rot_tracks)
        return self.eval_vy_batch(wmat)[0]


def _eval_tpl_fk_frame(
    tpl: AuRigTemplate,
    f: int,
    trans_tracks: Dict[int, List[Tuple[float, float, float]]],
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
) -> Tuple[List[Tuple[float, float, float]], List[Tuple[float, float, float, float]]]:
    n = len(tpl.nodes)
    wp = [(0.0, 0.0, 0.0)] * n
    wr = [Q_IDENTITY] * n
    for i in range(n):
        lp = trans_tracks[i][f] if i in trans_tracks else tpl.rest_lp[i]
        lr = rot_tracks[i][f] if i in rot_tracks else tpl.rest_lr[i]
        p = tpl.parent[i]
        if p < 0:
            wp[i], wr[i] = lp, lr
        else:
            wp[i] = vadd(wp[p], qrot(wr[p], lp))
            wr[i] = qnorm(qmul(wr[p], lr))
    return wp, wr


def _shift_root_world_y(
    tpl: AuRigTemplate,
    f: int,
    dy: float,
    trans_tracks: Dict[int, List[Tuple[float, float, float]]],
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
) -> None:
    if dy <= 0.0:
        return
    r_idx = tpl.root_bind_idx
    p_idx = tpl.parent[r_idx]
    if p_idx < 0:
        delta_local = (0.0, dy, 0.0)
    else:
        _, wr = _eval_tpl_fk_frame(tpl, f, trans_tracks, rot_tracks)
        delta_local = qrot(qinv(wr[p_idx]), (0.0, dy, 0.0))
    trans_tracks[r_idx][f] = vadd(trans_tracks[r_idx][f], delta_local)


def _solve_2bone_lift(
    tpl: AuRigTemplate,
    f: int,
    upper_idx: int,
    mid_idx: int,
    eff_idx: int,
    dy_lift: float,
    trans_tracks: Dict[int, List[Tuple[float, float, float]]],
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
    keep_eff_world_rot: bool = True,
) -> bool:
    """Lift effector (Hand or Foot) upward in world +Y via analytical 2-bone IK."""
    if dy_lift <= 1e-4:
        return False
    wp, wr = _eval_tpl_fk_frame(tpl, f, trans_tracks, rot_tracks)
    p_sh = wp[upper_idx]
    p_el = wp[mid_idx]
    p_wr = wp[eff_idx]
    wr_up_orig = wr[upper_idx]
    wr_mid_orig = wr[mid_idx]
    wr_eff_orig = wr[eff_idx]

    L1 = _vlen(vsub(p_el, p_sh))
    L2 = _vlen(vsub(p_wr, p_el))
    target = (p_wr[0], p_wr[1] + dy_lift, p_wr[2])
    v_sw = vsub(target, p_sh)
    d_raw = _vlen(v_sw)
    if d_raw < 1e-6:
        return False
    u_sw = _vscale(v_sw, 1.0 / d_raw)
    d_min = abs(L1 - L2) + 1e-4
    d_max = (L1 + L2) - 1e-4
    d_eff = max(d_min, min(d_max, d_raw))

    cos_a = max(-1.0, min(1.0, (L1 * L1 + d_eff * d_eff - L2 * L2) / (2.0 * L1 * d_eff)))
    sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))

    v_se = vsub(p_el, p_sh)
    v_pole = vsub(v_se, _vscale(u_sw, _vdot(v_se, u_sw)))
    if _vlen(v_pole) > 1e-5:
        u_perp = _vnorm(v_pole)
    else:
        fb = _vcross(u_sw, (0.0, 0.0, 1.0))
        if _vlen(fb) < 1e-5:
            fb = _vcross(u_sw, (1.0, 0.0, 0.0))
        u_perp = _vnorm(fb)

    p_el_new = vadd(p_sh, vadd(_vscale(u_sw, L1 * cos_a), _vscale(u_perp, L1 * sin_a)))
    p_wr_eff = vadd(p_sh, _vscale(u_sw, d_eff))

    # Only accept if the IK actually raised the effector toward the target.
    if p_wr_eff[1] <= p_wr[1] + 1e-4:
        return False

    u_up_orig = _vnorm(vsub(p_el, p_sh))
    u_up_new = _vnorm(vsub(p_el_new, p_sh))
    wr_up_new = qnorm(qmul(q_from_unit_vectors(u_up_orig, u_up_new), wr_up_orig))
    lr_up_new = qnorm(qmul(qinv(wr[tpl.parent[upper_idx]]), wr_up_new))

    u_mid_orig = _vnorm(vsub(p_wr, p_el))
    u_mid_new = _vnorm(vsub(p_wr_eff, p_el_new))
    wr_mid_new = qnorm(qmul(q_from_unit_vectors(u_mid_orig, u_mid_new), wr_mid_orig))
    lr_mid_new = qnorm(qmul(qinv(wr_up_new), wr_mid_new))

    updates = [(upper_idx, lr_up_new), (mid_idx, lr_mid_new)]
    if keep_eff_world_rot:
        lr_eff_new = qnorm(qmul(qinv(wr_mid_new), wr_eff_orig))
        updates.append((eff_idx, lr_eff_new))

    for idx, q_new in updates:
        if f > 0 and qdot(rot_tracks[idx][f - 1], q_new) < 0.0:
            q_new = (-q_new[0], -q_new[1], -q_new[2], -q_new[3])
        rot_tracks[idx][f] = q_new
    return True


def _flatten_distal_joint(
    skin: SimGroundSkin,
    tpl: AuRigTemplate,
    f: int,
    joint_idx: int,
    mask_key: str,
    max_deg: float,
    trans_tracks: Dict[int, List[Tuple[float, float, float]]],
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
) -> bool:
    """Rotate a wrist or ankle upward around a horizontal axis to lift vertices above Y = 0."""
    sim_j = skin.name_to_sim[tpl.nodes[joint_idx]["name"]]
    wmat, verts = skin.eval_single_frame_xyz(f, trans_tracks, rot_tracks)
    m = skin.distal_masks[mask_key]
    v_sub = verts[m]
    min_y = float(v_sub[:, 1].min())
    if min_y >= -0.0001:
        return False

    pj = wmat[sim_j, :3, 3]
    if float(pj[1]) <= min_y + 0.005:
        return False

    # Use weighted horizontal centroid of below-ground distal verts for a stable hinge axis
    # (prevents 1-frame axis flips when adjacent fingertips swap lowest Y).
    rel = v_sub - pj[None, :]
    below = rel[v_sub[:, 1] < 0.0]
    weights = np.maximum(1e-4, -(pj[1] + below[:, 1]))
    centroid_rel = np.sum(below * weights[:, None], axis=0) / np.sum(weights)
    horiz = np.array([float(centroid_rel[0]), 0.0, float(centroid_rel[2])], dtype=np.float64)
    if np.linalg.norm(horiz) < 1e-4:
        return False
    # In right-handed Y-up: rotating by +theta around axis = cross(horiz, +Y) lifts +horiz toward +Y!
    axis = np.cross(horiz, np.array([0.0, 1.0, 0.0]))
    axis = axis / np.linalg.norm(axis)

    def min_y_at(ang_rad: float) -> float:
        c = math.cos(ang_rad)
        s = math.sin(ang_rad)
        # Only Y component of Rodrigues rotation of rel around unit horizontal axis (axis[1] == 0)
        # rot_y(v) = v_y * c + (axis x v)_y * s  (since axis_y = 0, dot(axis, v)*axis_y = 0!)
        cross_y = axis[2] * rel[:, 0] - axis[0] * rel[:, 2]
        ry = float(pj[1]) + (rel[:, 1] * c + cross_y * s)
        return float(ry.min())

    # Pick direction sign that raises min_y
    eps = 0.05
    if min_y_at(eps) < min_y_at(-eps):
        axis = -axis

    max_rad = math.radians(max_deg)
    if min_y_at(max_rad) < 0.0:
        best_a = max(np.linspace(0.0, max_rad, 16), key=min_y_at)
        if min_y_at(best_a) <= min_y + 0.0005:
            return False
    else:
        lo, hi = 0.0, max_rad
        for _ in range(12):
            mid = 0.5 * (lo + hi)
            if min_y_at(mid) >= 0.0:
                hi = mid
            else:
                lo = mid
        best_a = hi

    if best_a < 1e-3:
        return False

    _, wr = _eval_tpl_fk_frame(tpl, f, trans_tracks, rot_tracks)
    p_idx = tpl.parent[joint_idx]
    q_delta_w = q_from_axis_angle((float(axis[0]), float(axis[1]), float(axis[2])), float(best_a))
    wr_new = qnorm(qmul(q_delta_w, wr[joint_idx]))
    lr_new = qnorm(qmul(qinv(wr[p_idx]), wr_new))
    if f > 0 and qdot(rot_tracks[joint_idx][f - 1], lr_new) < 0.0:
        lr_new = (-lr_new[0], -lr_new[1], -lr_new[2], -lr_new[3])
    rot_tracks[joint_idx][f] = lr_new
    return True


def _recompute_twist_bones(
    tpl: AuRigTemplate,
    n_frames: int,
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
) -> None:
    twist_specs = [
        (tpl.name_to_idx[tw], tpl.name_to_idx[drv], ratio, tw)
        for tw, drv, ratio in PROCEDURAL_TWIST_SPECS
    ]
    prev_ang: Dict[str, float] = {tw: 0.0 for _, _, _, tw in twist_specs}
    for f in range(n_frames):
        for t_idx, d_idx, ratio, tw_name in twist_specs:
            q_driver = rot_tracks[d_idx][f]
            q_delta = qnorm(qmul(qinv(tpl.rest_lr[d_idx]), q_driver))
            signed = extract_signed_twist_angle(q_delta, (1.0, 0.0, 0.0))
            pa = prev_ang[tw_name]
            unwrapped = signed + 2.0 * math.pi * round((pa - signed) / (2.0 * math.pi))
            prev_ang[tw_name] = unwrapped
            q_tw = qnorm(qmul(tpl.rest_lr[t_idx], q_from_axis_angle((1.0, 0.0, 0.0), unwrapped * ratio)))
            if f > 0 and qdot(rot_tracks[t_idx][f - 1], q_tw) < 0.0:
                q_tw = (-q_tw[0], -q_tw[1], -q_tw[2], -q_tw[3])
            rot_tracks[t_idx][f] = q_tw


def apply_ground_contact_ik(
    skin: SimGroundSkin,
    tpl: AuRigTemplate,
    n_frames: int,
    trans_tracks: Dict[int, List[Tuple[float, float, float]]],
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]],
) -> Dict[str, float]:
    """Solve exact ground contact (Y >= 0) across all frames of one auRig clip."""
    limb_specs = {
        "L_arm": (
            tpl.name_to_idx["b__L_UpperArm__"],
            tpl.name_to_idx["b__L_Forearm__"],
            tpl.name_to_idx["b__L_Hand__"],
            "L_hand",
            75.0,
        ),
        "R_arm": (
            tpl.name_to_idx["b__R_UpperArm__"],
            tpl.name_to_idx["b__R_Forearm__"],
            tpl.name_to_idx["b__R_Hand__"],
            "R_hand",
            75.0,
        ),
        "L_leg": (
            tpl.name_to_idx["b__L_Thigh__"],
            tpl.name_to_idx["b__L_Calf__"],
            tpl.name_to_idx["b__L_Foot__"],
            "L_foot",
            55.0,
        ),
        "R_leg": (
            tpl.name_to_idx["b__R_Thigh__"],
            tpl.name_to_idx["b__R_Calf__"],
            tpl.name_to_idx["b__R_Foot__"],
            "R_foot",
            55.0,
        ),
    }

    # Snapshot pre-IK rotations for the 12 limb joints so IK deltas can be smoothed cleanly.
    ik_joint_indices = [
        idx
        for u_idx, m_idx, e_idx, _, _ in limb_specs.values()
        for idx in (u_idx, m_idx, e_idx)
    ]
    orig_rots = {idx: list(rot_tracks[idx]) for idx in ik_joint_indices}

    # Initial fast batched Y evaluation to skip clean frames immediately
    wmat0 = skin.eval_wmat_batch(list(range(n_frames)), trans_tracks, rot_tracks)
    vy0 = skin.eval_vy_batch(wmat0)
    min_y_before = float(vy0.min())
    max_root_lift = 0.0
    ik_adjusted_frames = 0
    flatten_hits = 0

    for f in range(n_frames):
        vy = vy0[f]
        if float(vy.min()) >= -0.0005:
            continue

        # 1. Support-plane root lift
        core_need = max(0.0, float(-vy[skin.group_masks["core"]].min()))
        limb_needs = {
            k: max(0.0, float(-vy[skin.group_masks[k]].min()))
            for k in ("L_arm", "R_arm", "L_leg", "R_leg")
        }
        active = sorted([v for v in limb_needs.values() if v > 0.0005], reverse=True)
        if core_need > 0.0005:
            root_lift = core_need
        elif len(active) >= 2:
            root_lift = active[1]
        elif len(active) == 1:
            root_lift = active[0]
        else:
            root_lift = 0.0

        total_lift_f = 0.0
        if root_lift > 0.0:
            _shift_root_world_y(tpl, f, root_lift, trans_tracks, rot_tracks)
            total_lift_f += root_lift

        # 2. Wrist / Ankle floor-flattening & 3. Analytical 2-bone limb ground IK
        vy_cur = skin.eval_single_frame_vy(f, trans_tracks, rot_tracks)
        did_ik = False
        for lname, (u_idx, m_idx, e_idx, dkey, max_deg) in limb_specs.items():
            if float(vy_cur[skin.group_masks[lname]].min()) >= -0.001:
                continue
            if _flatten_distal_joint(skin, tpl, f, e_idx, dkey, max_deg, trans_tracks, rot_tracks):
                flatten_hits += 1
                did_ik = True
                vy_cur = skin.eval_single_frame_vy(f, trans_tracks, rot_tracks)
            rem = float(-vy_cur[skin.group_masks[lname]].min())
            if rem > 0.001:
                if _solve_2bone_lift(tpl, f, u_idx, m_idx, e_idx, rem, trans_tracks, rot_tracks):
                    did_ik = True
                    vy_cur = skin.eval_single_frame_vy(f, trans_tracks, rot_tracks)
        if did_ik:
            ik_adjusted_frames += 1

        # 4. Exact final mesh-min-Y safety root lift
        final_min = float(vy_cur.min())
        if final_min < 0.0:
            _shift_root_world_y(tpl, f, -final_min, trans_tracks, rot_tracks)
            total_lift_f += -final_min

        if total_lift_f > max_root_lift:
            max_root_lift = total_lift_f

    if ik_adjusted_frames > 0:
        # Smooth the per-frame IK rotation deltas (5-tap Gaussian) to eliminate any 1-frame snaps
        # at ground-contact boundaries, then recompute twist bones and apply exact final root lift.
        if n_frames >= 5:
            for idx in ik_joint_indices:
                deltas = [
                    qnorm(qmul(qinv(orig_rots[idx][f]), rot_tracks[idx][f]))
                    for f in range(n_frames)
                ]
                # Enforce hemisphere continuity on deltas
                for f in range(1, n_frames):
                    if qdot(deltas[f - 1], deltas[f]) < 0.0:
                        d = deltas[f]
                        deltas[f] = (-d[0], -d[1], -d[2], -d[3])
                # Two passes of [0.25, 0.5, 0.25] ~= 5-tap Gaussian [0.0625, 0.25, 0.375, 0.25, 0.0625]
                for _ in range(2):
                    nxt = [deltas[0]]
                    for f in range(1, n_frames - 1):
                        a = qslerp(deltas[f - 1], deltas[f + 1], 0.5)
                        nxt.append(qslerp(a, deltas[f], 0.5))
                    nxt.append(deltas[-1])
                    deltas = nxt
                for f in range(n_frames):
                    q_new = qnorm(qmul(orig_rots[idx][f], deltas[f]))
                    if f > 0 and qdot(rot_tracks[idx][f - 1], q_new) < 0.0:
                        q_new = (-q_new[0], -q_new[1], -q_new[2], -q_new[3])
                    rot_tracks[idx][f] = q_new

        _recompute_twist_bones(tpl, n_frames, rot_tracks)

    # Exact final mesh-min-Y safety root lift (with +0.1mm margin for float32 GLB storage)
    wmat_t = skin.eval_wmat_batch(list(range(n_frames)), trans_tracks, rot_tracks)
    vy_t = skin.eval_vy_batch(wmat_t)
    f_mins = vy_t.min(axis=1)
    for f in range(n_frames):
        if float(f_mins[f]) < 0.0:
            dy_fix = float(-f_mins[f]) + 0.0001
            _shift_root_world_y(tpl, f, dy_fix, trans_tracks, rot_tracks)
            max_root_lift = max(max_root_lift, dy_fix)

    # Final verification pass (post-twist & final safety lift)
    wmat_f = skin.eval_wmat_batch(list(range(n_frames)), trans_tracks, rot_tracks)
    min_y_after = float(skin.eval_vy_batch(wmat_f).min())
    return {
        "minYBeforeCm": round(min_y_before * 100.0, 2),
        "minYAfterCm": round(min_y_after * 100.0, 2),
        "maxRootLiftCm": round(max_root_lift * 100.0, 2),
        "ikFrames": ik_adjusted_frames,
        "flattenHits": flatten_hits,
    }
