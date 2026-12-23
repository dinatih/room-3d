#!/usr/bin/env python3
"""
trim_dance_starts.py — Trim useless T-pose calibration poses and dead standing
pauses from the start (and T-pose end) of DanceDB mocap clips and flagged
static-start FAB/CMU dances, directly inside the exported .aurig.glb files, and
update the corresponding manifest JSON durations.

Usage:
  python3 scripts/sims4_pipeline/trim_dance_starts.py
  python3 scripts/sims4_pipeline/trim_dance_starts.py --apply
"""

from __future__ import annotations

import argparse
import json
import struct
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np

ROOT_DIR = Path(__file__).resolve().parents[2]
SIM_MODEL_PATH = ROOT_DIR / "public/models/sims4_real_sim.glb"
MANIFEST_DIR = ROOT_DIR / "src/features/scene/animations"

# Non-DanceDB dances confirmed to start with a static standing idle before dancing.
STATIC_START_DANCES: List[Tuple[str, str]] = [
    ("fabAurigManifest.json", "fab-emotes-dance-simple-groove"),
    ("cmuAurigManifest.json", "cmu-everyday-dance-boxing-04"),
    ("cmuAurigManifest.json", "cmu-everyday-dance-boxing-05"),
]


def _read_glb(path: Path) -> Tuple[Dict, bytes]:
    data = path.read_bytes()
    jlen, = struct.unpack_from("<I", data, 12)
    return json.loads(data[20:20 + jlen]), data[20 + jlen + 8:]


def _read_acc_raw(g: Dict, b: bytes, idx: int) -> np.ndarray:
    a = g["accessors"][idx]
    bv = g["bufferViews"][a["bufferView"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    comps = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    return np.frombuffer(b, dtype=np.float32, count=a["count"] * comps, offset=off).reshape(a["count"], comps).copy()


def _quat_xyzw_to_mat_batch(q: np.ndarray) -> np.ndarray:
    x, y, z, w = q[..., 0], q[..., 1], q[..., 2], q[..., 3]
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    m = np.empty(q.shape[:-1] + (3, 3), dtype=np.float32)
    m[..., 0, 0] = 1 - 2 * (yy + zz)
    m[..., 0, 1] = 2 * (xy - wz)
    m[..., 0, 2] = 2 * (xz + wy)
    m[..., 1, 0] = 2 * (xy + wz)
    m[..., 1, 1] = 1 - 2 * (xx + zz)
    m[..., 1, 2] = 2 * (yz - wx)
    m[..., 2, 0] = 2 * (xz - wy)
    m[..., 2, 1] = 2 * (yz + wx)
    m[..., 2, 2] = 1 - 2 * (xx + yy)
    return m


def _load_sim_skeleton() -> Tuple[List[int], List[int], np.ndarray, np.ndarray, Dict[str, int]]:
    g, _ = _read_glb(SIM_MODEL_PATH)
    nodes = g["nodes"]
    parent = [-1] * len(nodes)
    for i, n in enumerate(nodes):
        for ch in n.get("children", []):
            parent[ch] = i
    order: List[int] = []
    vis = [False] * len(nodes)

    def visit(i: int) -> None:
        if vis[i]:
            return
        if parent[i] >= 0:
            visit(parent[i])
        vis[i] = True
        order.append(i)

    for i in range(len(nodes)):
        visit(i)
    rest_t = np.array([n.get("translation", [0, 0, 0]) for n in nodes], dtype=np.float32)
    rest_r = np.array([n.get("rotation", [0, 0, 0, 1]) for n in nodes], dtype=np.float32)
    name_to_i = {n["name"]: i for i, n in enumerate(nodes) if "name" in n}
    return parent, order, rest_t, rest_r, name_to_i


def _smooth_1d(arr: np.ndarray, fps: float, win_s: float = 0.35) -> np.ndarray:
    w = max(1, round(win_s * fps))
    if w <= 1:
        return arr
    pad_l = w // 2
    pad_r = w - 1 - pad_l
    return np.convolve(np.pad(arr, (pad_l, pad_r), mode="edge"), np.ones(w) / w, mode="valid")


def _compute_window_metrics(
    ag: Dict,
    ab: bytes,
    frame_indices: List[int],
    fps: float,
    parent: List[int],
    order: List[int],
    rest_t: np.ndarray,
    rest_r: np.ndarray,
    name_to_i: Dict[str, int],
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    anodes = ag["nodes"]
    anim = ag["animations"][0]
    F = len(frame_indices)
    lt = np.broadcast_to(rest_t, (F, len(parent), 3)).copy()
    lr = np.broadcast_to(rest_r, (F, len(parent), 4)).copy()
    ang_vel = np.zeros(F, dtype=np.float32)

    for ch in anim["channels"]:
        nm = anodes[ch["target"]["node"]].get("name")
        if nm not in name_to_i:
            continue
        si = name_to_i[nm]
        arr = _read_acc_raw(ag, ab, anim["samplers"][ch["sampler"]]["output"])
        sub = arr[frame_indices]
        if ch["target"]["path"] == "translation":
            lt[:, si] = sub
        elif ch["target"]["path"] == "rotation":
            lr[:, si] = sub
            if any(k in nm for k in ("Spine", "UpperArm", "Forearm", "Thigh", "Calf", "ROOT_bind")):
                dots = np.clip(np.abs(np.sum(sub[:-1] * sub[1:], axis=1)), 0.0, 1.0)
                av = 2.0 * np.arccos(dots) * fps
                ang_vel[1:] += av
                ang_vel[0] += av[0]

    lm = _quat_xyzw_to_mat_batch(lr)
    wp = np.zeros((F, len(parent), 3), dtype=np.float32)
    wr = np.zeros((F, len(parent), 3, 3), dtype=np.float32)
    for i in order:
        p = parent[i]
        if p < 0:
            wr[:, i] = lm[:, i]
            wp[:, i] = lt[:, i]
        else:
            wr[:, i] = wr[:, p] @ lm[:, i]
            wp[:, i] = wp[:, p] + np.einsum("fij,fj->fi", wr[:, p], lt[:, i])

    l_sh = wp[:, name_to_i["b__L_UpperArm__"]]
    r_sh = wp[:, name_to_i["b__R_UpperArm__"]]
    l_el = wp[:, name_to_i["b__L_Forearm__"]]
    r_el = wp[:, name_to_i["b__R_Forearm__"]]
    l_ha = wp[:, name_to_i["b__L_Hand__"]]
    r_ha = wp[:, name_to_i["b__R_Hand__"]]

    wrist_dist = np.linalg.norm(l_ha[:, [0, 2]] - r_ha[:, [0, 2]], axis=1)
    l_dy = l_ha[:, 1] - l_sh[:, 1]
    r_dy = r_ha[:, 1] - r_sh[:, 1]
    l_len = float(np.linalg.norm(l_el[0] - l_sh[0]) + np.linalg.norm(l_ha[0] - l_el[0]))
    r_len = float(np.linalg.norm(r_el[0] - r_sh[0]) + np.linalg.norm(r_ha[0] - r_el[0]))
    l_str = np.linalg.norm(l_ha - l_sh, axis=1) / max(1e-4, l_len)
    r_str = np.linalg.norm(r_ha - r_sh, axis=1) / max(1e-4, r_len)

    is_tpose = (wrist_dist > 0.95) & (np.abs(l_dy) < 0.22) & (np.abs(r_dy) < 0.22) & (l_str > 0.85) & (r_str > 0.85)
    avg_dy = 0.5 * (l_dy + r_dy)
    return is_tpose, avg_dy, _smooth_1d(ang_vel, fps, 0.35)


def detect_dance_trims(
    glb_path: Path,
    parent: List[int],
    order: List[int],
    rest_t: np.ndarray,
    rest_r: np.ndarray,
    name_to_i: Dict[str, int],
    check_tpose: bool,
) -> Tuple[int, int, str]:
    ag, ab = _read_glb(glb_path)
    anim = ag["animations"][0]
    times = _read_acc_raw(ag, ab, anim["samplers"][0]["input"]).ravel()
    n = len(times)
    fps = (n - 1) / float(times[-1]) if times[-1] > 0 else 30.0
    win = min(n, round(20.0 * fps))

    # --- START ---
    is_t, avg_dy, av = _compute_window_metrics(ag, ab, list(range(win)), fps, parent, order, rest_t, rest_r, name_to_i)
    f_start = 0
    note = ""
    if check_tpose and bool(is_t[0]):
        t_end = int(np.argmax(~is_t)) if (~is_t).any() else 0
        # 1. Wait until arms finish lowering out of T-pose (avg_dy <= -0.50m within +1.8s).
        cut = t_end
        lim = min(win - 1, t_end + round(1.8 * fps))
        for f in range(t_end, lim):
            if float(avg_dy[f]) <= -0.50:
                cut = f
                break
        else:
            for f in range(t_end, lim):
                if float(avg_dy[f]) <= -0.35:
                    cut = f
                    break
            else:
                cut = min(win - 1, t_end + round(0.2 * fps))
        # 2. If the dancer then stands idle waiting to start (e.g. zumba, bellydance2,
        #    bachata-v2, zorbas), skip that dead standing pause until real motion begins.
        pause_check_end = min(win, cut + round(4.0 * fps))
        if pause_check_end > cut + round(0.5 * fps):
            quiet = av[cut:pause_check_end] < 3.5
            if int(quiet.sum()) >= round(1.0 * fps):
                first_q = cut + int(np.argmax(quiet))
                # Advance from first_q until sustained dancing (av >= 5.5 rad/s over 0.6s) starts.
                hold = round(0.6 * fps)
                for f in range(first_q, win - hold):
                    if float(av[f]) >= 4.5 and float(av[f:f + hold].mean()) >= 5.5:
                        cut = max(cut, f - round(0.15 * fps))
                        break
                note = "tpose+pause"
            else:
                note = "tpose"
        f_start = cut
    else:
        # Static standing idle at start (no T-pose)
        for f in range(win - round(0.3 * fps)):
            if float(av[f]) >= 4.5 and float(av[f:f + round(0.3 * fps)].mean()) >= 4.5:
                f_start = max(0, f - round(0.15 * fps))
                break
        note = "static"

    # --- END (only trim if clip ends in an arms-out T-pose) ---
    f_end = n
    if check_tpose:
        ewin = min(n, round(10.0 * fps))
        e_idxs = list(range(n - 1, n - 1 - ewin, -1))
        is_te, avg_dye, _ = _compute_window_metrics(ag, ab, e_idxs, fps, parent, order, rest_t, rest_r, name_to_i)
        if bool(is_te[0]) and (~is_te).any():
            te = int(np.argmax(~is_te))
            ecut = te
            lim = min(ewin - 1, te + round(1.8 * fps))
            for f in range(te, lim):
                if float(avg_dye[f]) <= -0.35:
                    ecut = f
                    break
            else:
                ecut = min(ewin - 1, te + round(0.2 * fps))
            f_end = n - ecut
            note = f"{note}+end_tpose"

    f_start = max(0, min(n - 2, f_start))
    f_end = max(f_start + 2, min(n, f_end))
    return f_start, f_end, note


def trim_aurig_glb_in_place(glb_path: Path, f_start: int, f_end: int) -> float:
    """Slice all animation channels to [f_start, f_end), rebase time to 0, re-center root XZ."""
    g, b = _read_glb(glb_path)
    anim = g["animations"][0]
    nodes = g["nodes"]
    root_ni = next(i for i, n in enumerate(nodes) if n.get("name") == "b__ROOT_bind__")

    # Identify unique accessors used by inputs and outputs so shared inputs are sliced once.
    input_accs = {s["input"] for s in anim["samplers"]}
    output_accs: Dict[int, Tuple[int, str]] = {}
    for ch in anim["channels"]:
        s = anim["samplers"][ch["sampler"]]
        output_accs[s["output"]] = (ch["target"]["node"], ch["target"]["path"])

    # Compute root XZ offset at new frame 0
    root_x0 = 0.0
    root_z0 = 0.0
    for ch in anim["channels"]:
        if ch["target"]["node"] == root_ni and ch["target"]["path"] == "translation":
            out_a = anim["samplers"][ch["sampler"]]["output"]
            r_arr = _read_acc_raw(g, b, out_a)
            root_x0 = float(r_arr[f_start, 0])
            root_z0 = float(r_arr[f_start, 2])
            break

    # Rebuild compact binary buffer preserving exact accessor order and 4-byte alignment.
    new_chunks: List[bytes] = []
    new_offset = 0
    new_bvs: List[Dict] = []
    new_accs: List[Dict] = []
    duration = 0.0

    for idx, acc in enumerate(g["accessors"]):
        raw = _read_acc_raw(g, b, idx)
        if idx in input_accs:
            sliced = raw[f_start:f_end].copy()
            t0 = float(sliced[0, 0])
            sliced[:, 0] -= t0
            sliced[0, 0] = 0.0
            duration = float(sliced[-1, 0])
        elif idx in output_accs:
            ni, path = output_accs[idx]
            sliced = raw[f_start:f_end].copy()
            if ni == root_ni and path == "translation":
                sliced[:, 0] -= root_x0
                sliced[:, 2] -= root_z0
        else:
            sliced = raw

        data_bytes = sliced.astype(np.float32).tobytes()
        pad = (-len(data_bytes)) % 4
        new_bvs.append({"buffer": 0, "byteOffset": new_offset, "byteLength": len(data_bytes)})
        new_chunks.append(data_bytes + (b"\x00" * pad))
        new_offset += len(data_bytes) + pad

        na = dict(acc)
        na["bufferView"] = idx
        na["byteOffset"] = 0
        na["count"] = int(sliced.shape[0])
        if idx in input_accs or idx in output_accs:
            na["min"] = [float(v) for v in sliced.min(axis=0)]
            na["max"] = [float(v) for v in sliced.max(axis=0)]
        new_accs.append(na)

    g["bufferViews"] = new_bvs
    g["accessors"] = new_accs
    bin_blob = b"".join(new_chunks)
    g["buffers"] = [{"byteLength": len(bin_blob)}]

    json_bytes = json.dumps(g, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    jpad = (-len(json_bytes)) % 4
    json_bytes += b" " * jpad
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_blob)
    out = (
        struct.pack("<III", 0x46546C67, 2, total_len)
        + struct.pack("<II", len(json_bytes), 0x4E4F534A)
        + json_bytes
        + struct.pack("<II", len(bin_blob), 0x004E4942)
        + bin_blob
    )
    glb_path.write_bytes(out)
    return round(duration, 3)


def _write_compact_manifest(path: Path, entries: List[Dict]) -> None:
    lines = ["["]
    for i, item in enumerate(entries):
        suffix = "," if i < len(entries) - 1 else ""
        lines.append("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
    lines.append("]")
    path.write_text("\n".join(lines) + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Rewrite trimmed .aurig.glb files and update manifests")
    args = parser.parse_args()

    parent, order, rest_t, rest_r, name_to_i = _load_sim_skeleton()
    targets: List[Tuple[str, str, bool]] = []

    dancedb_manifest = json.loads((MANIFEST_DIR / "dancedbAurigManifest.json").read_text())
    for item in dancedb_manifest:
        targets.append(("dancedbAurigManifest.json", item["id"], True))
    for mf, cid in STATIC_START_DANCES:
        targets.append((mf, cid, False))

    manifest_cache: Dict[str, List[Dict]] = {}
    dirty_manifests: set[str] = set()

    for mf, cid, check_tpose in targets:
        if mf not in manifest_cache:
            manifest_cache[mf] = json.loads((MANIFEST_DIR / mf).read_text())
        entry = next(x for x in manifest_cache[mf] if x["id"] == cid)
        glb_path = ROOT_DIR / "public" / entry["path"]
        ag, ab = _read_glb(glb_path)
        times = _read_acc_raw(ag, ab, ag["animations"][0]["samplers"][0]["input"]).ravel()
        n = len(times)
        fps = (n - 1) / float(times[-1]) if times[-1] > 0 else 30.0

        f_start, f_end, note = detect_dance_trims(glb_path, parent, order, rest_t, rest_r, name_to_i, check_tpose)
        cut_s = round(f_start / fps, 2)
        cut_e = round((n - f_end) / fps, 2)
        new_dur = round((f_end - 1 - f_start) / fps, 2)

        print(
            f"  {cid:40s} [{note:17s}] {times[-1]:6.2f}s -> {new_dur:6.2f}s  "
            f"(cutStart={cut_s:5.2f}s, cutEnd={cut_e:4.2f}s)"
        )
        if args.apply and (f_start > 0 or f_end < n):
            actual_dur = trim_aurig_glb_in_place(glb_path, f_start, f_end)
            entry["duration"] = actual_dur
            dirty_manifests.add(mf)

    if args.apply:
        for mf in sorted(dirty_manifests):
            _write_compact_manifest(MANIFEST_DIR / mf, manifest_cache[mf])
            print(f"Updated {MANIFEST_DIR / mf}")


if __name__ == "__main__":
    main()
