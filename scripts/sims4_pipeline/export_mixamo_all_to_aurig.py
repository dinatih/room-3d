#!/usr/bin/env python3
"""
export_mixamo_all_to_aurig.py — Convert all raw Mixamo FBX animations in
`/home/dinatih/3D Resources/animations/` directly to Sims 4 auRig (.aurig.glb)
inside `public/animations/aurig/mixamo-all/` (gitignored, comparator-only).

Usage:
  blender --background -noaudio --python-exit-code 1 --python scripts/sims4_pipeline/export_mixamo_all_to_aurig.py --
"""

from __future__ import annotations

import argparse
import json
import re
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
    read_blender_armature,
    retarget_deltas_to_aurig,
    write_aurig_glb,
)
from export_yoga_to_aurig import (
    apply_anatomical_clavicle_arm_ik,
    eval_aurig_fk_frames,
)

MIXAMO_SRC_DIR = Path("/home/dinatih/3D Resources/animations")
OUT_DIR = ROOT_DIR / "public/animations/aurig/mixamo-all"
MANIFEST_OUT = ROOT_DIR / "src/features/scene/animations/mixamoAllAurigManifest.json"
TARGET_FPS = 30
MIXAMO_CLAVICLE_SOFT_MAX_DEG = 8.0

# Skip the 32 Mixamo clips already exported as tracked auRig duos in aurig/mixamo/.
MIXAMO_TRACKED_DIR = ROOT_DIR / "public/animations/aurig/mixamo"


def _stem(fbx_name: str) -> str:
    base = Path(fbx_name).stem
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", base).strip("_").lower()
    return f"anim_{slug}"


def _classify(name: str) -> str:
    low = name.lower()
    if any(k in low for k in ("dance", "hip hop", "breakdance", "salsa", "samba", "macarena", "twist", "ymca", "belly", "capoeira", "swing", "twerk", "shuffle", "house", "rumba", "jazz", "bboy", "locking", "popping", "tut", "robot", "hokey")):
        return "dances"
    if any(k in low for k in ("punch", "kick", "fight", "box", "block", "hit", "knock", "slap", "elbow", "knee", "uppercut", "jab", "hook", "cross", "mma", "attack", "sword", "slash", "shoot", "gun", "rifle", "pistol", "reload", "aim", "choke", "takedown", "assassination", "hostage", "throw", "dodge", "parry", "death", "dying")):
        return "combat"
    if any(k in low for k in ("walk", "run", "jog", "sprint", "crawl", "climb", "jump", "sneak", "crouch", "swim", "stairs", "turn", "strafe", "slide", "roll", "fall", "vault", "leap", "hop", "skip", "march", "limp", "strut", "swagger", "catwalk", "tiptoe")):
        return "locomotion"
    if any(k in low for k in ("squat", "push up", "pushup", "situp", "crunch", "plank", "burpee", "curl", "press", "kettlebell", "stretch", "yoga", "bicycle", "sport", "soccer", "football", "golf", "baseball", "tennis", "basket")):
        return "sports_fitness"
    if any(k in low for k in ("idle", "pose", "standing", "sitting", "lay", "sleep", "kneel")):
        return "poses_idles"
    return "emotes_gestures"


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--only-missing", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args(argv)

    tracked_stems = {p.name.replace(".aurig.glb", "") for p in MIXAMO_TRACKED_DIR.glob("*.aurig.glb")} if MIXAMO_TRACKED_DIR.exists() else set()
    fbx_files = sorted(p for p in MIXAMO_SRC_DIR.iterdir() if p.is_file() and p.suffix.lower() == ".fbx")
    if args.limit > 0:
        fbx_files = fbx_files[:args.limit]

    tpl = AuRigTemplate()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    prev_map: Dict[str, Dict] = {}
    if args.only_missing and MANIFEST_OUT.exists():
        for item in json.loads(MANIFEST_OUT.read_text()):
            prev_map[item["path"]] = item

    seen_stems: set[str] = set()
    results: List[Dict] = []
    errors: List[Dict] = []
    t0 = time.time()

    for idx, fbx_path in enumerate(fbx_files, start=1):
        stem = _stem(fbx_path.name)
        if stem in seen_stems or stem in tracked_stems:
            continue
        seen_stems.add(stem)

        cid = f"mixamo-{stem.replace('anim_', '', 1).replace('_', '-')}"
        rel_out = f"animations/aurig/mixamo-all/{stem}.aurig.glb"
        out_path = ROOT_DIR / "public" / rel_out
        category = _classify(fbx_path.stem)
        label = ffbx = fbx_path.stem

        if args.only_missing and out_path.exists():
            prev = prev_map.get(rel_out)
            results.append(prev if prev else {
                "id": cid,
                "category": category,
                "path": rel_out,
                "label": label,
                "tags": ["mixamo", category],
                "duration": 0.0,
            })
            continue

        try:
            times, hips, deltas = read_blender_armature(fbx_path, tpl, target_fps=TARGET_FPS)
            n = len(times)
            tr, rot = retarget_deltas_to_aurig(tpl, times, hips, deltas)
            apply_anatomical_clavicle_arm_ik(
                tpl,
                n,
                tr,
                rot,
                max_clav_deg=MIXAMO_CLAVICLE_SOFT_MAX_DEG,
            )

            r0 = tr[tpl.root_bind_idx][0]
            l_toe = tpl.name_to_idx["b__L_Toe__"]
            r_toe = tpl.name_to_idx["b__R_Toe__"]
            wp = eval_aurig_fk_frames(tpl, tr, rot, n)
            min_y = min(min(w[l_toe][1], w[r_toe][1]) for w in wp)
            tr[tpl.root_bind_idx] = [(x - r0[0], y - min_y, z - r0[2]) for x, y, z in tr[tpl.root_bind_idx]]

            write_aurig_glb(out_path, cid, tpl, times, tr, rot)
            dur = round(times[-1] if times else 0.0, 3)
            results.append({
                "id": cid,
                "category": category,
                "path": rel_out,
                "label": ffbx,
                "tags": ["mixamo", category],
                "duration": dur,
            })
            if idx <= 5 or idx % 50 == 0 or idx == len(fbx_files):
                print(f"[{idx}/{len(fbx_files)}] {stem} ({n}f, {dur:.2f}s) — {idx / (time.time() - t0):.1f} clip/s", flush=True)
        except Exception as exc:
            errors.append({"file": fbx_path.name, "error": str(exc)})
            print(f"[{idx}/{len(fbx_files)}] ERROR {fbx_path.name}: {exc}", flush=True)

    lines = ["["]
    for i, item in enumerate(results):
        suffix = "," if i < len(results) - 1 else ""
        lines.append("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
    lines.append("]")
    MANIFEST_OUT.write_text("\n".join(lines) + "\n")
    print(f"Done! Exported {len(results)} Mixamo clips ({len(errors)} errors) in {time.time() - t0:.1f}s.", flush=True)
    if errors:
        Path("/tmp/mixamo_all_aurig_errors.json").write_text(json.dumps(errors, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
