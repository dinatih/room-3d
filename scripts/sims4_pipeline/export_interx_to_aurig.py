#!/usr/bin/env python3
"""
export_interx_to_aurig.py — Convert the 763 curated Inter-X multi_actors directly from
raw SMPL-X .npz source files into Sims 4 auRig (.aurig.glb) in pure Python
(no Blender required), preserving exact relative P1/P2 placement and shared
floor grounding at Y=0.

Usage:
  python3 scripts/sims4_pipeline/export_interx_to_aurig.py
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Dict, List, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_to_aurig import (
    AuRigTemplate,
    read_smpl_npz,
    retarget_deltas_to_aurig,
    write_aurig_glb,
)
from export_yoga_to_aurig import eval_aurig_fk_frames

INTERX_ROOT = Path("/home/dinatih/3D Resources/animations/Inter-X_Dataset-motions/motions")
OUT_DIR = ROOT_DIR / "public/animations/aurig/interx"
MANIFEST_OUT = ROOT_DIR / "src/features/scene/animations/interxAurigManifest.json"
DEFAULT_OLD_MANIFEST_REF = "d892cdbc~1:src/features/scene/animations/interx_manifest.json"
TARGET_FPS = 30

_WORKER_TPL: AuRigTemplate | None = None


def _init_worker() -> None:
    global _WORKER_TPL
    _WORKER_TPL = AuRigTemplate()


def _shift_root_track(
    trans_tracks: Dict[int, List[Tuple[float, float, float]]],
    root_idx: int,
    dx: float,
    dy: float,
    dz: float,
) -> None:
    seq = trans_tracks[root_idx]
    trans_tracks[root_idx] = [(x + dx, y + dy, z + dz) for x, y, z in seq]


def _convert_multi_actor(task: Dict) -> Dict:
    tpl = _WORKER_TPL
    assert tpl is not None

    multi_actor_id: str = task["id"]
    recording: str = task["recording"]
    action_code: str = task["actionCode"]
    variation: str = task["variation"]
    tags: List[str] = task["tags"]
    only_missing: bool = task["onlyMissing"]

    rec_dir = INTERX_ROOT / recording
    p1_src = rec_dir / "P1.npz"
    p2_src = rec_dir / "P2.npz"
    if not p1_src.exists() or not p2_src.exists():
        raise FileNotFoundError(f"Missing Inter-X NPZ sources for {recording} in {rec_dir}")

    stem = recording.lower()
    p1_out = OUT_DIR / f"{stem}_p1.aurig.glb"
    p2_out = OUT_DIR / f"{stem}_p2.aurig.glb"

    if only_missing and p1_out.exists() and p2_out.exists():
        return {
            "id": multi_actor_id,
            "actionCode": action_code,
            "variation": variation,
            "recording": recording,
            "p1Path": f"animations/aurig/interx/{stem}_p1.aurig.glb",
            "p2Path": f"animations/aurig/interx/{stem}_p2.aurig.glb",
            "duration": task.get("duration", 0.0),
            "frames": task.get("frames", 0),
            "tags": tags,
            "skipped": True,
        }

    times1, hips1, deltas1 = read_smpl_npz(
        p1_src, tpl, target_fps=TARGET_FPS, z_up_override=False, ground_to_floor=False
    )
    times2, hips2, deltas2 = read_smpl_npz(
        p2_src, tpl, target_fps=TARGET_FPS, z_up_override=False, ground_to_floor=False
    )

    n = min(len(times1), len(times2))
    times = times1[:n]
    hips1 = hips1[:n]
    hips2 = hips2[:n]
    deltas1 = deltas1[:n]
    deltas2 = deltas2[:n]

    tr1, rot1 = retarget_deltas_to_aurig(tpl, times, hips1, deltas1)
    tr2, rot2 = retarget_deltas_to_aurig(tpl, times, hips2, deltas2)

    # Center the pair's initial XZ midpoint at (0, 0) while preserving exact P1/P2 spacing.
    r1_0 = tr1[tpl.root_bind_idx][0]
    r2_0 = tr2[tpl.root_bind_idx][0]
    mid_x = 0.5 * (r1_0[0] + r2_0[0])
    mid_z = 0.5 * (r1_0[2] + r2_0[2])

    # Compute exact auRig FK toe Y for each actor so both stand on the floor at Y=0.
    # Preserves full clip motion (jumps, lifts, carries) since min is over the whole sequence.
    l_toe = tpl.name_to_idx["b__L_Toe__"]
    r_toe = tpl.name_to_idx["b__R_Toe__"]
    wp1 = eval_aurig_fk_frames(tpl, tr1, rot1, n)
    wp2 = eval_aurig_fk_frames(tpl, tr2, rot2, n)
    min_y1 = min(min(wp[l_toe][1], wp[r_toe][1]) for wp in wp1)
    min_y2 = min(min(wp[l_toe][1], wp[r_toe][1]) for wp in wp2)

    _shift_root_track(tr1, tpl.root_bind_idx, -mid_x, -min_y1, -mid_z)
    _shift_root_track(tr2, tpl.root_bind_idx, -mid_x, -min_y2, -mid_z)

    write_aurig_glb(p1_out, f"{multi_actor_id}-p1", tpl, times, tr1, rot1)
    write_aurig_glb(p2_out, f"{multi_actor_id}-p2", tpl, times, tr2, rot2)

    duration = round(times[-1] if times else 0.0, 3)
    return {
        "id": multi_actor_id,
        "actionCode": action_code,
        "variation": variation,
        "recording": recording,
        "p1Path": f"animations/aurig/interx/{stem}_p1.aurig.glb",
        "p2Path": f"animations/aurig/interx/{stem}_p2.aurig.glb",
        "duration": duration,
        "frames": n,
        "tags": tags,
        "skipped": False,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--only-missing", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()

    if not INTERX_ROOT.exists():
        raise FileNotFoundError(f"Inter-X source directory missing: {INTERX_ROOT}")

    raw_old = subprocess.check_output(
        ["git", "show", DEFAULT_OLD_MANIFEST_REF],
        cwd=ROOT_DIR,
    )
    old_manifest = json.loads(raw_old)
    actions = old_manifest["actions"]
    multi_actors = old_manifest["multiActors"]
    if args.limit > 0:
        multi_actors = multi_actors[:args.limit]

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    prev_map: Dict[str, Dict] = {}
    if args.only_missing and MANIFEST_OUT.exists():
        for d in json.loads(MANIFEST_OUT.read_text()).get("multiActors", []):
            prev_map[d["id"]] = d

    tasks = []
    for d in multi_actors:
        prev = prev_map.get(d["id"])
        tasks.append({
            "id": d["id"],
            "actionCode": d["actionCode"],
            "variation": d["variation"],
            "recording": d["source"]["recording"],
            "tags": d.get("tags", []),
            "onlyMissing": args.only_missing,
            "duration": prev.get("duration", 0.0) if prev else 0.0,
            "frames": prev.get("frames", 0) if prev else 0,
        })

    t0 = time.time()
    results_by_id: Dict[str, Dict] = {}
    done = 0
    total = len(tasks)
    print(f"Converting {total} Inter-X multi_actors from NPZ -> auRig using {args.workers} workers...", flush=True)

    with ProcessPoolExecutor(max_workers=args.workers, initializer=_init_worker) as pool:
        futures = {pool.submit(_convert_multi_actor, t): t["id"] for t in tasks}
        for fut in as_completed(futures):
            res = fut.result()
            skipped = res.pop("skipped", False)
            results_by_id[res["id"]] = res
            done += 1
            if done % 50 == 0 or done == total or (done <= 5 and not skipped):
                elapsed = time.time() - t0
                rate = done / elapsed if elapsed > 0 else 0
                print(f"[{done}/{total}] {res['recording']} ({res['frames']}f, {res['duration']:.2f}s) {'skip' if skipped else 'ok'} — {rate:.1f} multi-actor/s", flush=True)

    ordered = [results_by_id[t["id"]] for t in tasks]
    payload = {
        "schemaVersion": 1,
        "dataset": "inter-x-aurig",
        "actions": actions,
        "multiActors": ordered,
    }
    lines = [
        "{",
        f'  "schemaVersion": 1,',
        f'  "dataset": "inter-x-aurig",',
        f'  "actions": {json.dumps(actions, ensure_ascii=False)},',
        '  "multiActors": [',
    ]
    for i, item in enumerate(ordered):
        suffix = "," if i < len(ordered) - 1 else ""
        lines.append("    " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
    lines.append("  ]")
    lines.append("}")
    MANIFEST_OUT.write_text("\n".join(lines) + "\n")
    elapsed = time.time() - t0
    print(f"Done! Wrote {MANIFEST_OUT} with {len(ordered)} multi_actors in {elapsed:.1f}s.", flush=True)


if __name__ == "__main__":
    main()
