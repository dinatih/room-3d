#!/usr/bin/env python3
"""
export_dancedb_to_aurig.py — Convert all DanceDB SMPL-H .npz clips directly
to Sims 4 auRig (.aurig.glb) in pure Python (no Blender required), with
XZ centering and FK toe grounding at Y=0.

Usage:
  python3 scripts/sims4_pipeline/export_dancedb_to_aurig.py --workers 8
"""

from __future__ import annotations

import argparse
import json
import re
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
from export_yoga_to_aurig import MOYO_AURIG_SCALE, eval_aurig_fk_frames

DANCEDB_ROOT = Path("/home/dinatih/3D Resources/animations/DanceDB/DanceDB")
OUT_DIR = ROOT_DIR / "public/animations/aurig/dancedb"
MANIFEST_OUT = ROOT_DIR / "src/features/scene/animations/dancedbAurigManifest.json"
TARGET_FPS = 30

_WORKER_TPL: AuRigTemplate | None = None


def _init_worker() -> None:
    global _WORKER_TPL
    _WORKER_TPL = AuRigTemplate()


def _slug(text: str) -> str:
    s = re.sub(r"_poses$", "", text, flags=re.I)
    s = re.sub(r"_C3D$", "", s, flags=re.I)
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s


def _pretty_label(stem: str, performer: str) -> str:
    base = re.sub(r"_poses$", "", stem, flags=re.I)
    base = re.sub(r"_C3D$", "", base, flags=re.I)
    base = base.replace("_", " ").strip()
    return f"{base} ({performer})" if performer else base


def _classify(name: str) -> Tuple[str, List[str]]:
    low = name.lower()
    if any(k in low for k in ("angry", "sad", "happy", "curiosity", "nervous", "scary", "afraid", "annoyed", "bored", "excited", "miserable", "pleased", "relaxed", "satisfied", "tired", "proud", "shy", "surprised", "disgust", "confused", "mix")):
        return "emotes_gestures", ["dancedb", "emotion"]
    if any(k in low for k in ("capoeira", "martial", "kick", "punch", "fight")):
        return "combat", ["dancedb", "dance", "martial"]
    return "dances", ["dancedb", "dance"]


def _convert_one(task: Dict) -> Dict:
    tpl = _WORKER_TPL
    assert tpl is not None

    src_path = Path(task["source"])
    stem = task["stem"]
    clip_id = task["id"]
    out_path = OUT_DIR / f"{stem}.aurig.glb"

    times, hips, deltas = read_smpl_npz(
        src_path,
        tpl,
        target_fps=TARGET_FPS,
        translation_scale=MOYO_AURIG_SCALE,
        z_up_override=True,
        ground_to_floor=False,
    )
    n = len(times)
    tr, rot = retarget_deltas_to_aurig(tpl, times, hips, deltas)

    # Center initial XZ at (0, 0) and ground lowest FK toes to Y=0 using the 5th percentile
    # (matches export_to_aurig.py so a brief crouch/floorwork outlier doesn't lift the whole clip).
    import numpy as np
    r0 = tr[tpl.root_bind_idx][0]
    l_toe = tpl.name_to_idx["b__L_Toe__"]
    r_toe = tpl.name_to_idx["b__R_Toe__"]
    wp = eval_aurig_fk_frames(tpl, tr, rot, n)
    min_ys = [min(w[l_toe][1], w[r_toe][1]) for w in wp]
    floor_y = float(np.percentile(min_ys, 5))
    tr[tpl.root_bind_idx] = [(x - r0[0], y - floor_y, z - r0[2]) for x, y, z in tr[tpl.root_bind_idx]]

    write_aurig_glb(out_path, clip_id, tpl, times, tr, rot)

    return {
        "id": clip_id,
        "category": task["category"],
        "path": f"animations/aurig/dancedb/{stem}.aurig.glb",
        "label": task["label"],
        "tags": task["tags"],
        "duration": round(times[-1] if times else 0.0, 3),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()

    if not DANCEDB_ROOT.exists():
        raise FileNotFoundError(f"DanceDB root not found: {DANCEDB_ROOT}")

    files = sorted(p for p in DANCEDB_ROOT.rglob("*.npz") if p.name != "shape.npz")
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    seen_ids: set[str] = set()
    tasks: List[Dict] = []
    for p in files:
        folder = p.parent.name
        performer = folder.split("_", 1)[1] if "_" in folder else folder
        raw_stem = p.stem
        stem = re.sub(r"[^a-zA-Z0-9_]+", "_", raw_stem).strip("_").lower()
        cid = f"dancedb-{_slug(raw_stem)}"
        if cid in seen_ids:
            suffix = _slug(folder)
            stem = f"{stem}_{suffix}"
            cid = f"{cid}-{suffix}"
        seen_ids.add(cid)
        cat, tags = _classify(raw_stem)
        tasks.append({
            "id": cid,
            "stem": stem,
            "source": str(p),
            "label": _pretty_label(raw_stem, performer),
            "category": cat,
            "tags": tags,
        })

    t0 = time.time()
    results_by_id: Dict[str, Dict] = {}
    done = 0
    total = len(tasks)
    print(f"Converting {total} DanceDB clips from NPZ -> auRig using {args.workers} workers...", flush=True)

    with ProcessPoolExecutor(max_workers=args.workers, initializer=_init_worker) as pool:
        futures = {pool.submit(_convert_one, t): t["id"] for t in tasks}
        for fut in as_completed(futures):
            res = fut.result()
            results_by_id[res["id"]] = res
            done += 1
            if done % 25 == 0 or done == total or done <= 3:
                elapsed = time.time() - t0
                print(f"[{done}/{total}] {res['id']} ({res['duration']:.1f}s) — {done / elapsed:.1f} clip/s", flush=True)

    ordered = [results_by_id[t["id"]] for t in tasks]
    lines = ["["]
    for i, item in enumerate(ordered):
        suffix = "," if i < len(ordered) - 1 else ""
        lines.append("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
    lines.append("]")
    MANIFEST_OUT.write_text("\n".join(lines) + "\n")
    print(f"Done! Wrote {MANIFEST_OUT} ({len(ordered)} clips) in {time.time() - t0:.1f}s.", flush=True)


if __name__ == "__main__":
    main()
