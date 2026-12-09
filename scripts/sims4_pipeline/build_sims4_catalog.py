#!/usr/bin/env python3
"""
build_sims4_catalog.py — Scan all The Sims 4 `.package` archives (base game +
all Delta EP/GP/SP packs) and generate a compact, fast-loading catalog JSON
(`public/animations/sims4/catalog.json`) covering all ~23,080 adult animations
with exact DBPF byte offsets for sub-10ms on-demand extraction.

Usage:
  python3 scripts/sims4_pipeline/build_sims4_catalog.py
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, List, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from sims4_formats import (
    AU_RIG_INSTANCE,
    DBPFArchive,
    DBPFEntry,
    TYPE_CLIP,
    TYPE_CLIP_HEADER,
    TYPE_RIG,
    discover_sims4_dir,
    parse_rig,
    peek_s3clip_bone_hashes,
    peek_s3clip_header,
)

ADULT_PREFIXES = ("a", "a2a", "a2o")
MIN_AURIG_BONE_MATCHES = 2


def package_priority_key(rel_path: str) -> Tuple[int, str]:
    """
    Order packages from lowest precedence (FullBuild) to highest precedence
    (DeltaBuild / EP / GP / SP) so overriding instances keep the latest patch.
    """
    low = rel_path.lower()
    if low.startswith("data/") and "fullbuild" in low:
        return (0, low)
    if low.startswith("data/") and "deltabuild" in low:
        return (1, low)
    if "fullbuild" in low:
        return (2, low)
    return (3, low)


def build_catalog(sims4_dir: Path, out_path: Path) -> Dict:
    t0 = time.monotonic()
    pkgs = sorted(sims4_dir.rglob("*.package"), key=lambda p: package_priority_key(p.relative_to(sims4_dir).as_posix()))

    clip_by_inst: Dict[int, DBPFEntry] = {}
    hdr_by_inst: Dict[int, DBPFEntry] = {}
    rig_entry: DBPFEntry | None = None

    for p in pkgs:
        arc = DBPFArchive(p)
        for e in arc.entries:
            if e.type_id == TYPE_CLIP:
                clip_by_inst[e.instance_id] = e
            elif e.type_id == TYPE_CLIP_HEADER:
                hdr_by_inst[e.instance_id] = e
            elif e.type_id == TYPE_RIG and e.instance_id == AU_RIG_INSTANCE:
                rig_entry = e

    if rig_entry is None:
        raise RuntimeError(f"auRig (0x{AU_RIG_INSTANCE:016x}) introuvable dans {sims4_dir}")

    with DBPFArchive(rig_entry.package_path) as rig_arc:
        rig_bytes = rig_arc.read_entry(rig_entry)
    if not rig_bytes:
        raise RuntimeError(f"Impossible de lire auRig depuis {rig_entry.package_path}")
    rig_hashes = set(parse_rig(rig_bytes).index_by_hash.keys())

    headers_by_pkg: Dict[Path, List[DBPFEntry]] = defaultdict(list)
    for inst, h in hdr_by_inst.items():
        if inst in clip_by_inst:
            headers_by_pkg[h.package_path].append(h)

    candidates: List[Tuple[DBPFEntry, Tuple[str, str, str, int, float, str, int, int, int]]] = []
    seen_names: Dict[str, int] = {}

    for pkg_path, entries in headers_by_pkg.items():
        with DBPFArchive(pkg_path) as arc:
            for h in entries:
                payload = arc.read_entry(h)
                if not payload:
                    continue
                info = peek_s3clip_header(payload)
                if not info or not info.name:
                    continue
                parts = info.name.split("_")
                pref = parts[0]
                if pref not in ADULT_PREFIXES:
                    continue
                cat = parts[1].lower() if len(parts) >= 2 and parts[1] else "other"
                ce = clip_by_inst[h.instance_id]
                rel_pkg = ce.package_path.relative_to(sims4_dir).as_posix()
                row = (
                    info.name,
                    pref,
                    cat,
                    info.tick_count,
                    round(info.duration, 3),
                    rel_pkg,
                    ce.offset,
                    ce.file_size,
                    ce.compression,
                )
                if info.name in seen_names:
                    candidates[seen_names[info.name]] = (ce, row)
                else:
                    seen_names[info.name] = len(candidates)
                    candidates.append((ce, row))

    # Exclude object/prop/animal clips (0-1 auRig bones) that leave Sims in A-pose.
    by_clip_pkg: Dict[Path, List[Tuple[DBPFEntry, Tuple[str, str, str, int, float, str, int, int, int]]]] = defaultdict(list)
    for ce, row in candidates:
        by_clip_pkg[ce.package_path].append((ce, row))

    raw_items: List[Tuple[str, str, str, int, float, str, int, int, int]] = []
    skipped_non_aurig = 0
    for pkg_path, pkg_items in by_clip_pkg.items():
        with DBPFArchive(pkg_path) as arc:
            for ce, row in pkg_items:
                clip_bytes = arc.read_entry(ce)
                if not clip_bytes:
                    skipped_non_aurig += 1
                    continue
                bone_hashes = peek_s3clip_bone_hashes(clip_bytes)
                if sum(1 for bh in bone_hashes if bh in rig_hashes) < MIN_AURIG_BONE_MATCHES:
                    skipped_non_aurig += 1
                    continue
                raw_items.append(row)

    raw_items.sort(key=lambda r: r[0].lower())

    prefixes = list(ADULT_PREFIXES)
    prefix_idx = {p: i for i, p in enumerate(prefixes)}
    cat_counts = Counter(r[2] for r in raw_items)
    categories = [c for c, _ in cat_counts.most_common()]
    cat_idx = {c: i for i, c in enumerate(categories)}

    packages = sorted({r[5] for r in raw_items})
    pkg_idx = {p: i for i, p in enumerate(packages)}

    # Compact tuple layout per clip:
    # [name, prefixIdx, catIdx, ticks, durationSec, pkgIdx, offset, fileSize, compression]
    compact_clips = [
        [
            name,
            prefix_idx[pref],
            cat_idx[cat],
            ticks,
            dur,
            pkg_idx[rel_pkg],
            off,
            fsize,
            comp,
        ]
        for (name, pref, cat, ticks, dur, rel_pkg, off, fsize, comp) in raw_items
    ]

    catalog = {
        "schemaVersion": 1,
        "rig": {
            "name": "auRig",
            "instanceHex": f"0x{AU_RIG_INSTANCE:016x}",
            "pkg": rig_entry.package_path.relative_to(sims4_dir).as_posix(),
            "offset": rig_entry.offset,
            "fileSize": rig_entry.file_size,
            "compression": rig_entry.compression,
        },
        "prefixes": prefixes,
        "categories": categories,
        "categoryCounts": [cat_counts[c] for c in categories],
        "packages": packages,
        "clips": compact_clips,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(catalog, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    elapsed = time.monotonic() - t0
    size_kb = out_path.stat().st_size / 1024.0
    print(f"[sims4-catalog] {len(compact_clips)} animations adultes ({skipped_non_aurig} clips objets/non-auRig exclus), {len(categories)} catégories, {len(packages)} archives -> {out_path} ({size_kb:.1f} Ko en {elapsed:.2f}s)")
    return catalog


def main() -> int:
    p = argparse.ArgumentParser(description="Build compact JSON catalog for all adult Sims 4 animations.")
    p.add_argument("--sims4-dir", default=None, help="Chemin explicite vers The Sims 4")
    p.add_argument("--out", default=str(REPO_ROOT / "public/animations/sims4/catalog.json"), help="Fichier catalog.json de sortie")
    args = p.parse_args()

    sims4_dir, status = discover_sims4_dir(args.sims4_dir)
    if sims4_dir is None:
        print("[sims4-catalog] Dossier The Sims 4 introuvable.", file=sys.stderr)
        return 2
    print(f"[sims4-catalog] Dossier détecté ({status}) : {sims4_dir}")
    build_catalog(sims4_dir, Path(args.out).resolve())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
