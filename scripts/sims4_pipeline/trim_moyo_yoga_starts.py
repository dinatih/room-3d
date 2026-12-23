#!/usr/bin/env python3
"""
trim_moyo_yoga_starts.py — Compute and apply symmetric MOYO yoga `cutStartS` and
`cutEndS` values to scripts/sims4_pipeline/moyo_yoga_catalog.json so clips begin
and end on the mat (X ≈ 0) without the off-mat calibration pose or side-step
(X ≈ +0.65 <-> 0.0).

Usage:
  python3 scripts/sims4_pipeline/trim_moyo_yoga_starts.py
  python3 scripts/sims4_pipeline/trim_moyo_yoga_starts.py --apply
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Dict, Optional, Tuple

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
CATALOG_PATH = SCRIPT_DIR / "moyo_yoga_catalog.json"

SKIP_IDS = {
    "yoga-front-back-walking",
    "yoga-circle-around",
    "yoga-random-movements-jumps",
    "yoga-random-movements-squats",
}


def rodrigues_batch(rvecs: np.ndarray) -> np.ndarray:
    theta = np.linalg.norm(rvecs, axis=1, keepdims=True)
    safe_t = np.where(theta < 1e-8, 1.0, theta)
    k = rvecs / safe_t
    kx, ky, kz = k[:, 0], k[:, 1], k[:, 2]
    z = np.zeros_like(kx)
    K = np.stack([
        np.stack([z, -kz, ky], axis=-1),
        np.stack([kz, z, -kx], axis=-1),
        np.stack([-ky, kx, z], axis=-1),
    ], axis=-2)
    s = np.sin(theta)[:, :, None]
    c = np.cos(theta)[:, :, None]
    eye = np.broadcast_to(np.eye(3), K.shape)
    return np.where(theta[:, :, None] < 1e-8, eye, eye + s * K + (1.0 - c) * (K @ K))


def compute_ankle_positions(poses: np.ndarray, trans: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    p = poses.reshape(len(poses), -1, 3)
    R0 = rodrigues_batch(p[:, 0])
    RL1 = R0 @ rodrigues_batch(p[:, 1])
    RL4 = RL1 @ rodrigues_batch(p[:, 4])
    RR2 = R0 @ rodrigues_batch(p[:, 2])
    RR5 = RR2 @ rodrigues_batch(p[:, 5])
    l_hip = trans + (R0 @ np.array([0.09, -0.09, 0.0]))
    r_hip = trans + (R0 @ np.array([-0.09, -0.09, 0.0]))
    l_ank = l_hip + (RL1 @ np.array([0.0, -0.39, 0.0])) + (RL4 @ np.array([0.0, -0.39, 0.0]))
    r_ank = r_hip + (RR2 @ np.array([0.0, -0.39, 0.0])) + (RR5 @ np.array([0.0, -0.39, 0.0]))
    return l_ank, r_ank


def smooth_1d(arr: np.ndarray, fps: float, win_s: float = 0.15) -> np.ndarray:
    w = max(1, round(win_s * fps))
    if w <= 1:
        return arr
    pad_l = w // 2
    pad_r = w - 1 - pad_l
    return np.convolve(np.pad(arr, (pad_l, pad_r), mode="edge"), np.ones(w) / w, mode="valid")


def detect_trim_from_start(
    poses: np.ndarray,
    trans: np.ndarray,
    fps: float,
    max_search_s: float = 7.0,
    max_search_frac: float = 0.40,
    calib_peak_max_s: float = 2.5,
) -> Tuple[float, Dict]:
    """Detect trim duration (seconds) from frame 0 to mat arrival / post-calibration settle."""
    n = len(trans)
    x = trans[:, 0]
    z = trans[:, 2]

    # Clips that already begin/end on the MOYO mat (X ≈ 0): handstand, tortoise, yogic-sleep.
    # Trim to right after the arms finish lowering from the calibration pose.
    if float(x[0]) < 0.35:
        p = poses.reshape(n, -1, 3)
        sh_norm = smooth_1d(np.linalg.norm(p[:, 16], axis=1) + np.linalg.norm(p[:, 17], axis=1), fps, 0.12)
        s0, s1 = round(0.3 * fps), min(n - 1, round(calib_peak_max_s * fps))
        peak_f = s0 + int(np.argmax(sh_norm[s0:s1]))
        end_f = min(n - 1, peak_f + round(1.0 * fps))
        cut_f = peak_f + int(np.argmin(sh_norm[peak_f:end_f]))
        cut_s = round(cut_f / fps, 3)
        return cut_s, {
            "mode": "on_mat_calib",
            "x0": round(float(x[0]), 3),
            "cutS": cut_s,
            "x_cut": round(float(x[cut_f]), 3),
            "dz_drop": round(float(z[0] - z[cut_f]), 3),
        }

    x_s = smooth_1d(x, fps, 0.15)
    z_s = smooth_1d(z, fps, 0.15)
    dx_dt = np.gradient(x_s) * fps

    l_ank, r_ank = compute_ankle_positions(poses, trans)
    v_l = smooth_1d(np.linalg.norm(np.gradient(l_ank[:, :2], axis=0) * fps, axis=1), fps, 0.12)
    v_r = smooth_1d(np.linalg.norm(np.gradient(r_ank[:, :2], axis=0) * fps, axis=1), fps, 0.12)
    max_foot_v = np.maximum(v_l, v_r)
    max_foot_x = np.maximum(l_ank[:, 0], r_ank[:, 0])
    search_end = min(int(n * max_search_frac), int(max_search_s * fps))
    z0 = float(z_s[0])

    arr_f: Optional[int] = None
    arr_mode = ""
    for f in range(search_end):
        f_chk = min(n, f + round(0.5 * fps))
        med_next = float(np.median(x_s[f:f_chk]))
        if x_s[f] <= 0.10 and med_next < 0.25:
            arr_f = f
            arr_mode = "x_center"
            break
        # Fast-crouch clips: pelvis & feet already on the mat (half-width ~0.36m)
        # as the yogi lowers straight down / stands straight up on the mat.
        if x_s[f] <= 0.24 and max_foot_x[f] <= 0.36 and (z0 - z_s[f]) >= 0.12 and med_next < 0.25:
            arr_f = f
            arr_mode = "crouch_on_mat"
            break

    if arr_f is None:
        for f in range(search_end):
            f_chk = min(n, f + round(0.5 * fps))
            if x_s[f] <= 0.15 and float(np.median(x_s[f:f_chk])) < 0.28:
                arr_f = f
                arr_mode = "x_fallback"
                break

    if arr_f is None:
        raise RuntimeError(f"Could not detect mat transition (x0={x[0]:.3f})")

    # If still standing, advance up to 0.9s for the trailing foot to finish planting.
    cut_f = arr_f
    if arr_mode != "crouch_on_mat" and (z0 - z_s[arr_f]) < 0.15:
        best_f = arr_f
        best_score = float("inf")
        adv_end = min(search_end, arr_f + round(0.9 * fps))
        for f in range(arr_f, adv_end):
            if (z0 - z_s[f]) > 0.15:
                break
            foot_off = max(0.0, max_foot_x[f] - 0.18)
            score = max_foot_v[f] + 1.5 * foot_off + 0.5 * abs(dx_dt[f])
            if max_foot_x[f] <= 0.22 and max_foot_v[f] <= 0.22 and abs(dx_dt[f]) <= 0.12:
                best_f = f
                break
            if score < best_score:
                best_score = score
                best_f = f
        cut_f = best_f

    cut_s = round(cut_f / fps, 3)
    return cut_s, {
        "mode": arr_mode,
        "x0": round(float(x[0]), 3),
        "cutS": cut_s,
        "x_cut": round(float(x[cut_f]), 3),
        "dz_drop": round(float(z0 - z[cut_f]), 3),
        "max_foot_x": round(float(max_foot_x[cut_f]), 3),
        "max_foot_v": round(float(max_foot_v[cut_f]), 3),
    }


def detect_trims(entry: Dict) -> Tuple[Optional[float], Optional[float], Optional[Dict], Optional[Dict]]:
    if entry["id"] in SKIP_IDS or "startS" in entry:
        return None, None, None, None

    with np.load(entry["npz"], allow_pickle=True) as d:
        poses = np.asarray(d["poses"], dtype=np.float64)
        trans = np.asarray(d["trans"], dtype=np.float64)
        fps = float(d["mocap_frame_rate"]) if "mocap_frame_rate" in d else 60.0

    try:
        cut_start, start_info = detect_trim_from_start(
            poses,
            trans,
            fps,
            max_search_s=7.0,
            max_search_frac=0.40,
            calib_peak_max_s=2.5,
        )
        cut_end, end_info = detect_trim_from_start(
            poses[::-1].copy(),
            trans[::-1].copy(),
            fps,
            max_search_s=8.0,
            max_search_frac=0.45,
            calib_peak_max_s=4.0,
        )
    except RuntimeError as exc:
        raise RuntimeError(f"{entry['id']}: {exc}") from exc

    dur_after = round((len(trans) - 1) / fps - cut_start - cut_end, 2)
    start_info["dur_after"] = dur_after
    end_info["dur_after"] = dur_after
    return cut_start, cut_end, start_info, end_info


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Write updated cutStartS/cutEndS values to moyo_yoga_catalog.json")
    args = parser.parse_args()

    catalog = json.loads(CATALOG_PATH.read_text())
    start_counts: Dict[str, int] = {}
    end_counts: Dict[str, int] = {}
    updated = 0
    s_cuts, e_cuts, durs = [], [], []
    s_xs, e_xs = [], []

    for entry in catalog:
        cs, ce, s_info, e_info = detect_trims(entry)
        if cs is None or ce is None or s_info is None or e_info is None:
            start_counts["skip_special"] = start_counts.get("skip_special", 0) + 1
            end_counts["skip_special"] = end_counts.get("skip_special", 0) + 1
            continue
        start_counts[s_info["mode"]] = start_counts.get(s_info["mode"], 0) + 1
        end_counts[e_info["mode"]] = end_counts.get(e_info["mode"], 0) + 1
        s_cuts.append(cs)
        e_cuts.append(ce)
        s_xs.append(s_info["x_cut"])
        e_xs.append(e_info["x_cut"])
        durs.append(s_info["dur_after"])
        if args.apply:
            entry["cutStartS"] = cs
            entry["cutEndS"] = ce
            updated += 1

    print(f"Start modes: {start_counts}")
    print(f"End   modes: {end_counts}")
    print(f"cutStartS: min={min(s_cuts):.2f}s p10={np.percentile(s_cuts,10):.2f}s med={np.median(s_cuts):.2f}s p90={np.percentile(s_cuts,90):.2f}s max={max(s_cuts):.2f}s (x med={np.median(s_xs):+.3f}m)")
    print(f"cutEndS:   min={min(e_cuts):.2f}s p10={np.percentile(e_cuts,10):.2f}s med={np.median(e_cuts):.2f}s p90={np.percentile(e_cuts,90):.2f}s max={max(e_cuts):.2f}s (x med={np.median(e_xs):+.3f}m)")
    print(f"dur_after: min={min(durs):.2f}s p10={np.percentile(durs,10):.2f}s med={np.median(durs):.2f}s max={max(durs):.2f}s")

    if args.apply:
        CATALOG_PATH.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n")
        print(f"Updated {updated} entries in {CATALOG_PATH}")


if __name__ == "__main__":
    main()
