#!/usr/bin/env python3
"""
export_aloneimation_to_aurig.py — Convert the 160 Aloneimation (Free Fire)
clips from their Mixamo-rigged GLB sources in git history directly to Sims 4
auRig (.aurig.glb) via Blender CLI, with XZ centering and FK toe grounding.

Usage:
  blender --background -noaudio --python-exit-code 1 --python scripts/sims4_pipeline/export_aloneimation_to_aurig.py --
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Dict, List

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_to_aurig import (
    AuRigTemplate,
    read_blender_armature,
    retarget_deltas_to_aurig,
    write_aurig_glb,
)
from export_yoga_to_aurig import eval_aurig_fk_frames

GIT_TREE_REF = "97483605~1:public/animations/aloneimation"
OLD_REG_REF = "d892cdbc~1:src/features/scene/animations/animationRegistry.ts"
OUT_DIR = ROOT_DIR / "public/animations/aurig/aloneimation"
MANIFEST_OUT = ROOT_DIR / "src/features/scene/animations/aloneimationAurigManifest.json"
TARGET_FPS = 30


def _load_old_meta() -> Dict[str, Dict]:
    raw = subprocess.check_output(["git", "show", OLD_REG_REF], cwd=ROOT_DIR, text=True)
    meta: Dict[str, Dict] = {}
    for m in re.finditer(r"\{[^{}]*animations/aloneimation/([^'\"`]+\.glb)[^{}]*\}", raw):
        block = m.group(0)
        fname = m.group(1)
        m_id = re.search(r"id:\s*'([^']+)'", block)
        m_cat = re.search(r"category:\s*'([^']+)'", block)
        m_lbl = re.search(r"label:\s*'([^']*)'", block)
        m_tags = re.search(r"tags:\s*\[([^\]]*)\]", block)
        tags = [t.strip().strip("'\"") for t in m_tags.group(1).split(",") if t.strip()] if m_tags else []
        meta[fname] = {
            "id": m_id.group(1) if m_id else fname.replace(".glb", "").replace("_", "-"),
            "category": m_cat.group(1) if m_cat else "emotes_gestures",
            "label": m_lbl.group(1) if m_lbl else fname.replace(".glb", ""),
            "tags": tags or ["aloneimation", "freefire"],
        }
    return meta


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--only-missing", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args(argv)

    names = subprocess.check_output(["git", "ls-tree", "--name-only", GIT_TREE_REF], cwd=ROOT_DIR, text=True).splitlines()
    names = sorted(n for n in names if n.endswith(".glb"))
    if args.limit > 0:
        names = names[:args.limit]

    meta_map = _load_old_meta()
    tpl = AuRigTemplate()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    results: List[Dict] = []
    errors: List[Dict] = []
    t0 = time.time()

    with tempfile.TemporaryDirectory(prefix="aloneimation_src_") as tmp:
        tmp_dir = Path(tmp)
        for idx, fname in enumerate(names, start=1):
            stem = Path(fname).stem
            rel_out = f"animations/aurig/aloneimation/{stem}.aurig.glb"
            out_path = ROOT_DIR / "public" / rel_out
            m = meta_map.get(fname, {
                "id": stem.replace("_", "-"),
                "category": "emotes_gestures",
                "label": stem.replace("anim_ff_", "").replace("_", " ").title(),
                "tags": ["aloneimation", "freefire"],
            })

            if args.only_missing and out_path.exists():
                results.append({
                    "id": m["id"],
                    "category": m["category"],
                    "path": rel_out,
                    "label": m["label"],
                    "tags": m["tags"],
                    "duration": 0.0,
                })
                continue

            try:
                src_path = tmp_dir / fname
                src_path.write_bytes(subprocess.check_output(["git", "show", f"{GIT_TREE_REF}/{fname}"], cwd=ROOT_DIR))
                times, hips, deltas = read_blender_armature(src_path, tpl, target_fps=TARGET_FPS)
                n = len(times)
                tr, rot = retarget_deltas_to_aurig(tpl, times, hips, deltas)

                r0 = tr[tpl.root_bind_idx][0]
                l_toe = tpl.name_to_idx["b__L_Toe__"]
                r_toe = tpl.name_to_idx["b__R_Toe__"]
                wp = eval_aurig_fk_frames(tpl, tr, rot, n)
                min_y = min(min(w[l_toe][1], w[r_toe][1]) for w in wp)
                tr[tpl.root_bind_idx] = [(x - r0[0], y - min_y, z - r0[2]) for x, y, z in tr[tpl.root_bind_idx]]

                write_aurig_glb(out_path, m["id"], tpl, times, tr, rot)
                dur = round(times[-1] if times else 0.0, 3)
                results.append({
                    "id": m["id"],
                    "category": m["category"],
                    "path": rel_out,
                    "label": m["label"],
                    "tags": m["tags"],
                    "duration": dur,
                })
                if idx <= 3 or idx % 25 == 0 or idx == len(names):
                    print(f"[{idx}/{len(names)}] {stem} ({n}f, {dur:.2f}s) — {idx / (time.time() - t0):.1f} clip/s", flush=True)
            except Exception as exc:
                errors.append({"file": fname, "error": str(exc)})
                print(f"[{idx}/{len(names)}] ERROR {fname}: {exc}", flush=True)

    lines = ["["]
    for i, item in enumerate(results):
        suffix = "," if i < len(results) - 1 else ""
        lines.append("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
    lines.append("]")
    MANIFEST_OUT.write_text("\n".join(lines) + "\n")
    print(f"Done! Exported {len(results)}/{len(names)} aloneimation clips ({len(errors)} errors) in {time.time() - t0:.1f}s.", flush=True)


if __name__ == "__main__":
    main()
