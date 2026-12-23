#!/usr/bin/env python3
"""
fix_mixamo_clavicles.py — Apply smooth anatomical clavicle soft-limit +
2-bone arm IK (preserving hand targets, elbow planes, and hand orientations)
in-place to existing Mixamo .aurig.glb files without re-importing FBX.

Usage:
  python3 scripts/sims4_pipeline/fix_mixamo_clavicles.py [--max-deg 8.0] [dir ...]
"""

from __future__ import annotations

import argparse
import json
import struct
import sys
import time
from pathlib import Path
from typing import Dict, List, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_mixamo_all_to_aurig import MIXAMO_CLAVICLE_SOFT_MAX_DEG
from export_to_aurig import AuRigTemplate, write_aurig_glb
from export_yoga_to_aurig import apply_anatomical_clavicle_arm_ik

DEFAULT_DIRS = (
    ROOT_DIR / "public/animations/aurig/mixamo-all",
    ROOT_DIR / "public/animations/aurig/mixamo",
)


def read_aurig_glb(
    glb_path: Path,
) -> Tuple[
    str,
    List[float],
    Dict[int, List[Tuple[float, float, float]]],
    Dict[int, List[Tuple[float, float, float, float]]],
]:
    data = glb_path.read_bytes()
    jlen, = struct.unpack_from("<I", data, 12)
    gltf = json.loads(data[20:20 + jlen])
    bin_data = data[20 + jlen + 8:]
    anim = gltf["animations"][0]
    clip_name = anim.get("name", glb_path.name.removesuffix(".aurig.glb"))

    def read_acc(idx: int) -> List[Tuple[float, ...]]:
        acc = gltf["accessors"][idx]
        bv = gltf["bufferViews"][acc["bufferView"]]
        off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        comps = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[acc["type"]]
        cnt = acc["count"]
        vals = struct.unpack_from(f"<{cnt * comps}f", bin_data, off)
        return [vals[i * comps:(i + 1) * comps] for i in range(cnt)]

    times_acc = anim["samplers"][0]["input"]
    times = [float(v[0]) for v in read_acc(times_acc)]
    trans_tracks: Dict[int, List[Tuple[float, float, float]]] = {}
    rot_tracks: Dict[int, List[Tuple[float, float, float, float]]] = {}
    for ch in anim["channels"]:
        ni = ch["target"]["node"]
        path = ch["target"]["path"]
        arr = read_acc(anim["samplers"][ch["sampler"]]["output"])
        if path == "translation":
            trans_tracks[ni] = [(float(v[0]), float(v[1]), float(v[2])) for v in arr]
        elif path == "rotation":
            rot_tracks[ni] = [(float(v[0]), float(v[1]), float(v[2]), float(v[3])) for v in arr]
    return clip_name, times, trans_tracks, rot_tracks


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--max-deg", type=float, default=MIXAMO_CLAVICLE_SOFT_MAX_DEG)
    parser.add_argument("dirs", nargs="*", type=Path)
    args = parser.parse_args()

    target_dirs = args.dirs if args.dirs else list(DEFAULT_DIRS)
    tpl = AuRigTemplate()
    t0 = time.time()
    total = 0

    for d in target_dirs:
        files = sorted(d.glob("*.aurig.glb"))
        max_after = 0.0
        for p in files:
            clip_name, times, tr, rot = read_aurig_glb(p)
            stats = apply_anatomical_clavicle_arm_ik(
                tpl,
                len(times),
                tr,
                rot,
                max_clav_deg=args.max_deg,
            )
            max_after = max(max_after, stats["maxClavDegAfter"])
            write_aurig_glb(p, clip_name, tpl, times, tr, rot)
            total += 1
        print(
            f"{d.relative_to(ROOT_DIR)}: patched {len(files)} clips "
            f"(max_clav_after={max_after:.2f} deg)",
            flush=True,
        )

    print(f"Done: {total} clips patched in {time.time() - t0:.1f}s.", flush=True)


if __name__ == "__main__":
    main()
