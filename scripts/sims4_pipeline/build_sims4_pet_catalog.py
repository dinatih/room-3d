#!/usr/bin/env python3
"""
build_sims4_pet_catalog.py — Scan all The Sims 4 `.package` archives and build
`public/animations/sims4/pet_catalog.json` indexing ALL dog & cat CLIP
animations across all 5 native 178-bone quadruped rigs:
  - alRig (small dog, adult)     0x0d5a13c5576b847c
  - adRig (large dog, adult)     0x52385bc57e4db284
  - acRig (cat, adult)           0x26e972c565c68fc1
  - cdRig (puppy)                0xa38013b37167e55a
  - ccRig (kitten)               0xe0fc2eb394790fe3

Usage:
  python3 scripts/sims4_pipeline/build_sims4_pet_catalog.py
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

from build_sims4_catalog import package_priority_key
from sims4_formats import (
    DBPFArchive,
    DBPFEntry,
    TYPE_CLIP,
    TYPE_CLIP_HEADER,
    TYPE_RIG,
    discover_sims4_dir,
    peek_s3clip_header,
)

PET_RIG_INSTANCES = {
    "alRig": 0x0D5A13C5576B847C,
    "adRig": 0x52385BC57E4DB284,
    "acRig": 0x26E972C565C68FC1,
    "cdRig": 0xA38013B37167E55A,
    "ccRig": 0xE0FC2EB394790FE3,
}

PET_PREFIXES = (
    # Solo & object
    "al", "ad", "ac", "cd", "cc",
    "al2o", "ad2o", "ac2o", "cd2o", "cc2o",
    # Sim <-> pet
    "a2al", "a2ad", "a2ac", "a2cd", "a2cc",
    "al2a", "ad2a", "ac2a", "cd2a", "cc2a",
    # Pet <-> pet
    "al2al", "ad2ad", "ac2ac", "al2ad", "ad2al", "ac2cc", "cc2ac",
)


def build_pet_catalog(sims4_dir: Path, out_path: Path) -> Dict:
    t0 = time.monotonic()
    pkgs = sorted(
        sims4_dir.rglob("*.package"),
        key=lambda p: package_priority_key(p.relative_to(sims4_dir).as_posix()),
    )

    clip_by_inst: Dict[int, DBPFEntry] = {}
    hdr_by_inst: Dict[int, DBPFEntry] = {}
    rig_entries: Dict[int, DBPFEntry] = {}
    wanted_rigs = set(PET_RIG_INSTANCES.values())

    for p in pkgs:
        arc = DBPFArchive(p)
        for e in arc.entries:
            if e.type_id == TYPE_CLIP:
                clip_by_inst[e.instance_id] = e
            elif e.type_id == TYPE_CLIP_HEADER:
                hdr_by_inst[e.instance_id] = e
            elif e.type_id == TYPE_RIG and e.instance_id in wanted_rigs:
                rig_entries[e.instance_id] = e

    for name, inst in PET_RIG_INSTANCES.items():
        if inst not in rig_entries:
            raise RuntimeError(f"{name} (0x{inst:016x}) introuvable dans {sims4_dir}")

    headers_by_pkg: Dict[Path, List[DBPFEntry]] = defaultdict(list)
    for inst, h in hdr_by_inst.items():
        if inst in clip_by_inst:
            headers_by_pkg[h.package_path].append(h)

    raw_items: List[Tuple[str, str, str, int, float, str, int, int, int]] = []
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
                if pref not in PET_PREFIXES:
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
                    raw_items[seen_names[info.name]] = row
                else:
                    seen_names[info.name] = len(raw_items)
                    raw_items.append(row)

    raw_items.sort(key=lambda r: r[0].lower())

    prefixes = list(PET_PREFIXES)
    prefix_idx = {p: i for i, p in enumerate(prefixes)}
    pref_counts = Counter(r[1] for r in raw_items)
    cat_counts = Counter(r[2] for r in raw_items)
    categories = [c for c, _ in cat_counts.most_common()]
    cat_idx = {c: i for i, c in enumerate(categories)}
    packages = sorted({r[5] for r in raw_items})
    pkg_idx = {p: i for i, p in enumerate(packages)}

    compact_clips = [
        [name, prefix_idx[pref], cat_idx[cat], ticks, dur, pkg_idx[rel_pkg], off, fsize, comp]
        for (name, pref, cat, ticks, dur, rel_pkg, off, fsize, comp) in raw_items
    ]

    rigs_meta = {
        name: {
            "name": name,
            "instanceHex": f"0x{inst:016x}",
            "pkg": rig_entries[inst].package_path.relative_to(sims4_dir).as_posix(),
            "offset": rig_entries[inst].offset,
            "fileSize": rig_entries[inst].file_size,
            "compression": rig_entries[inst].compression,
        }
        for name, inst in PET_RIG_INSTANCES.items()
    }

    catalog = {
        "schemaVersion": 1,
        "rigs": rigs_meta,
        "prefixes": prefixes,
        "prefixCounts": dict(pref_counts),
        "categories": categories,
        "categoryCounts": [cat_counts[c] for c in categories],
        "packages": packages,
        "clips": compact_clips,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(catalog, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    elapsed = time.monotonic() - t0
    print(
        f"[sims4-pet-catalog] {len(compact_clips)} animations chien/chat (5 rigs), "
        f"{len(categories)} catégories, {len(packages)} archives -> {out_path} ({out_path.stat().st_size / 1024:.1f} Ko en {elapsed:.2f}s)"
    )
    print("  prefixes:", dict(pref_counts.most_common(18)))
    return catalog


def main() -> int:
    p = argparse.ArgumentParser(description="Build compact JSON catalog for all Sims 4 dog & cat animations.")
    p.add_argument("--sims4-dir", default=None)
    p.add_argument("--out", default=str(REPO_ROOT / "public/animations/sims4/pet_catalog.json"))
    args = p.parse_args()

    sims4_dir, status = discover_sims4_dir(args.sims4_dir)
    if sims4_dir is None:
        print("[sims4-pet-catalog] Dossier The Sims 4 introuvable.", file=sys.stderr)
        return 2
    print(f"[sims4-pet-catalog] Dossier détecté ({status}) : {sims4_dir}")
    build_pet_catalog(sims4_dir, Path(args.out).resolve())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
