#!/usr/bin/env python3
"""
export_accad_ssm_to_aurig.py — Convert the curated ACCAD actions and SSM
soccer-dribble-kick clip directly from raw SMPL-H .npz sources to Sims 4
auRig (.aurig.glb) in pure Python (no Blender required), with XZ centering
and FK toe grounding at Y=0.

Usage:
  python3 scripts/sims4_pipeline/export_accad_ssm_to_aurig.py
"""

from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List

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

ACCAD_ROOT = Path("/home/dinatih/3D Resources/animations/ACCAD/ACCAD")
SSM_SOCCER_SRC = Path("/home/dinatih/3D Resources/animations/SSM/20160930_50032/dribble_kick_sync_stageii.npz")
ACCAD_META_REF = "97483605~1:public/animations/npz/_metadata/accad_actions.json"

ACCAD_OUT_DIR = ROOT_DIR / "public/animations/aurig/accad"
SSM_OUT_DIR = ROOT_DIR / "public/animations/aurig/ssm"
MANIFEST_OUT = ROOT_DIR / "src/features/scene/animations/accadSsmAurigManifest.json"
TARGET_FPS = 30


def _export_npz(tpl: AuRigTemplate, src_path: Path, out_path: Path, clip_id: str) -> float:
    if not src_path.exists():
        raise FileNotFoundError(f"Missing raw NPZ source: {src_path}")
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
    r0 = tr[tpl.root_bind_idx][0]
    l_toe = tpl.name_to_idx["b__L_Toe__"]
    r_toe = tpl.name_to_idx["b__R_Toe__"]
    wp = eval_aurig_fk_frames(tpl, tr, rot, n)
    min_y = min(min(w[l_toe][1], w[r_toe][1]) for w in wp)
    tr[tpl.root_bind_idx] = [(x - r0[0], y - min_y, z - r0[2]) for x, y, z in tr[tpl.root_bind_idx]]
    write_aurig_glb(out_path, clip_id, tpl, times, tr, rot)
    return round(times[-1] if times else 0.0, 3)


def main() -> None:
    tpl = AuRigTemplate()
    ACCAD_OUT_DIR.mkdir(parents=True, exist_ok=True)
    SSM_OUT_DIR.mkdir(parents=True, exist_ok=True)

    raw_meta = subprocess.check_output(["git", "show", ACCAD_META_REF], cwd=ROOT_DIR)
    accad_entries = json.loads(raw_meta)

    results: List[Dict] = []
    t0 = time.time()

    for idx, entry in enumerate(accad_entries, start=1):
        cid = entry["id"]
        src_path = ACCAD_ROOT / entry["source"]
        out_path = ACCAD_OUT_DIR / f"{cid}.aurig.glb"
        dur = _export_npz(tpl, src_path, out_path, cid)
        results.append({
            "id": cid,
            "category": entry.get("category", "emotes_gestures"),
            "path": f"animations/aurig/accad/{cid}.aurig.glb",
            "label": entry["label"],
            "tags": entry.get("tags", ["accad"]),
            "duration": dur,
        })
        print(f"[{idx}/{len(accad_entries)}] {cid} ({dur:.2f}s)", flush=True)

    # SSM Football : Conduite & Frappe
    ssm_out = SSM_OUT_DIR / "anim_soccer_dribble_kick.aurig.glb"
    ssm_dur = _export_npz(tpl, SSM_SOCCER_SRC, ssm_out, "soccer-dribble-kick")
    results.append({
        "id": "soccer-dribble-kick",
        "category": "sports_fitness",
        "path": "animations/aurig/ssm/anim_soccer_dribble_kick.aurig.glb",
        "label": "Football : Conduite & Frappe (SSM)",
        "tags": ["ssm", "soccer", "football", "kick", "dribble", "sport"],
        "duration": ssm_dur,
    })
    print(f"[SSM] soccer-dribble-kick ({ssm_dur:.2f}s)", flush=True)

    lines = ["["]
    for i, item in enumerate(results):
        suffix = "," if i < len(results) - 1 else ""
        lines.append("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
    lines.append("]")
    MANIFEST_OUT.write_text("\n".join(lines) + "\n")
    print(f"Done! Wrote {MANIFEST_OUT} ({len(results)} clips) in {time.time() - t0:.1f}s.", flush=True)


if __name__ == "__main__":
    main()
