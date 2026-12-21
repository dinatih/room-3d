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
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, List, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from sims4_asm import TYPE_ASM, decode_packed_xml
from sims4_formats import (
    AU_RIG_INSTANCE,
    DBPFArchive,
    DBPFEntry,
    TYPE_CLIP,
    TYPE_CLIP_HEADER,
    TYPE_RIG,
    discover_sims4_dir,
    parse_rig,
    peek_s3clip_bone_stats,
    peek_s3clip_header,
    peek_s3clip_object_namespaces,
)

ADULT_PREFIXES = ("a", "a2a", "a2o")
MIN_AURIG_BONE_MATCHES = 2
MIN_ANIMATED_TICKS = 6
TEMPLATE_OBJECT_ALIASES: Dict[str, str] = {
    "sittemplate": "sit",
    "surface": "table",
    "couch": "sofa",
    "chair": "sit",
    "loveseat": "sofa",
    "laptop": "computer",
    "television": "tv",
    "bedsleep": "bed",
}
EXCLUDED_NONHUMAN_RE = re.compile(
    r"werewolf|mermaid|gnome|vampire|baby|bassinet|toddler|child|children|scarecrow|fairy|ghost|reaper|alien|plantsim|spellsystem|magic|_animal[a-z]*$",
    re.IGNORECASE,
)
EXCLUDED_CATEGORIES = frozenset({
    "restaurantbooth",
    # Non-dog/cat/bird animals (keep dog, cat, bird)
    "animalpen",
    "beebox",
    "beeswarm",
    "chick",
    "chicken",
    "chickencoop",
    "collectinsect",
    "cow",
    "cowplant",
    "denizenpond",
    "dolphin",
    "dustbunny",
    "goatmini",
    "horseriding",
    "insectfarm",
    "llama",
    "mice",
    "minorpet",
    "minorpetcage",
    "mousehole",
    "rabbit",
    "reactmice",
    "roaches",
    "rodentdisease",
    "rodentmedicine",
    "sheep",
    "wildlifeencounters",
})
EXCLUDED_OTHER_ANIMALS_RE = re.compile(
    r"cowplant|denizenpond|naturaldangers_(?:bees|bloodbats|fireflies|lightningbugs|spider)",
    re.IGNORECASE,
)
EXCLUDED_PACK_RE = re.compile(r"(?:^|/)(?:EP15|SP04)(?:/|$)", re.IGNORECASE)
ASM_CLIP_RE = re.compile(r"@ClipController\(clip=([^,\)]+)")
TRIVIAL_ROLE_SWAPS = (
    (re.compile(r"_x$"), "_y"),
    (re.compile(r"_y$"), "_x"),
    (re.compile(r"_a$"), "_b"),
    (re.compile(r"_b$"), "_a"),
    (re.compile(r"_0$"), "_1"),
    (re.compile(r"_1$"), "_0"),
)


def extract_asm_multi_actor_pairs(
    asm_by_inst: Dict[int, DBPFEntry],
    clip_set: set[str],
    a2a_set: set[str],
) -> Dict[str, str]:
    """Extract asymmetric multi-actor clip pairings from game ASM resources (0x02D5DF13)."""
    by_pkg: Dict[Path, List[DBPFEntry]] = defaultdict(list)
    for entry in asm_by_inst.values():
        by_pkg[entry.package_path].append(entry)

    pairs: Dict[str, str] = {}
    for pkg_path, entries in by_pkg.items():
        with DBPFArchive(pkg_path) as arc:
            for entry in entries:
                payload = arc.read_entry(entry)
                if not payload:
                    continue
                try:
                    root = decode_packed_xml(payload)
                except Exception:
                    continue
                if root.tag != "ASM":
                    continue
                for state in root.findall("State"):
                    containers = state.findall(".//Choice") + state.findall("MakeController") + [state]
                    for box in containers:
                        by_target: Dict[str, str] = {}
                        for ctrl in box.findall("Controller"):
                            target = ctrl.attrib.get("target", "")
                            match = ASM_CLIP_RE.search(ctrl.attrib.get("controller", ""))
                            if match:
                                cname = match.group(1).strip()
                                if cname in clip_set:
                                    by_target[target] = cname
                        if len(by_target) < 2:
                            continue
                        targets = list(by_target.values())
                        for i, c1 in enumerate(targets):
                            if c1 not in a2a_set or c1 in pairs:
                                continue
                            for j, c2 in enumerate(targets):
                                if i == j or c1 == c2:
                                    continue
                                pairs[c1] = c2
                                break

    return {
        k: v
        for k, v in sorted(pairs.items())
        if not any(pat.search(k) and pat.sub(rep, k) == v for pat, rep in TRIVIAL_ROLE_SWAPS)
    }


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


def resolve_clip_objects(namespaces: List[str], available_categories: set[str]) -> List[str]:
    """Map native Sims 4 CLIP object namespaces to indexed objects_index.json category keys."""
    resolved: List[str] = []
    for ns in namespaces:
        base = re.sub(r"\d+$", "", ns.lower())
        cat = TEMPLATE_OBJECT_ALIASES.get(base, base)
        if cat in available_categories and cat not in resolved:
            resolved.append(cat)
    return resolved


def build_catalog(sims4_dir: Path, out_path: Path) -> Dict:
    t0 = time.monotonic()
    objs_idx_path = out_path.parent / "objects_index.json"
    available_object_categories: set[str] = set()
    if objs_idx_path.is_file():
        available_object_categories = set(
            json.loads(objs_idx_path.read_text(encoding="utf-8")).get("categories", {}).keys()
        )
    pkgs = sorted(sims4_dir.rglob("*.package"), key=lambda p: package_priority_key(p.relative_to(sims4_dir).as_posix()))

    clip_by_inst: Dict[int, DBPFEntry] = {}
    hdr_by_inst: Dict[int, DBPFEntry] = {}
    asm_by_inst: Dict[int, DBPFEntry] = {}
    rig_entry: DBPFEntry | None = None

    for p in pkgs:
        arc = DBPFArchive(p)
        for e in arc.entries:
            if e.type_id == TYPE_CLIP:
                clip_by_inst[e.instance_id] = e
            elif e.type_id == TYPE_CLIP_HEADER:
                hdr_by_inst[e.instance_id] = e
            elif e.type_id == TYPE_ASM:
                asm_by_inst[e.instance_id] = e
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
                if info.tick_count < MIN_ANIMATED_TICKS:
                    continue
                if EXCLUDED_NONHUMAN_RE.search(info.name) or EXCLUDED_OTHER_ANIMALS_RE.search(info.name):
                    continue
                parts = info.name.split("_")
                pref = parts[0]
                if pref not in ADULT_PREFIXES:
                    continue
                cat = parts[1].lower() if len(parts) >= 2 and parts[1] else "other"
                if cat in EXCLUDED_CATEGORIES:
                    continue
                ce = clip_by_inst[h.instance_id]
                rel_pkg = ce.package_path.relative_to(sims4_dir).as_posix()
                if EXCLUDED_PACK_RE.search(rel_pkg):
                    continue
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
    clip_objects: Dict[str, List[str]] = {}
    skipped_non_aurig = 0
    skipped_static = 0
    for pkg_path, pkg_items in by_clip_pkg.items():
        with DBPFArchive(pkg_path) as arc:
            for ce, row in pkg_items:
                clip_bytes = arc.read_entry(ce)
                if not clip_bytes:
                    skipped_non_aurig += 1
                    continue
                bone_hashes, is_static = peek_s3clip_bone_stats(clip_bytes, rig_hashes=rig_hashes)
                if sum(1 for bh in bone_hashes if bh in rig_hashes) < MIN_AURIG_BONE_MATCHES:
                    skipped_non_aurig += 1
                    continue
                if is_static:
                    skipped_static += 1
                    continue
                if available_object_categories:
                    objs = resolve_clip_objects(peek_s3clip_object_namespaces(clip_bytes), available_object_categories)
                    if objs:
                        clip_objects[row[0]] = objs
                raw_items.append(row)

    raw_items.sort(key=lambda r: r[0].lower())
    clip_set = {r[0] for r in raw_items}
    a2a_set = {r[0] for r in raw_items if r[1] == "a2a"}
    multi_actor_pairs = extract_asm_multi_actor_pairs(asm_by_inst, clip_set, a2a_set)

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
        "multiActorPairs": multi_actor_pairs,
        "clipObjects": dict(sorted(clip_objects.items())),
        "clips": compact_clips,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(catalog, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    elapsed = time.monotonic() - t0
    size_kb = out_path.stat().st_size / 1024.0
    print(f"[sims4-catalog] {len(compact_clips)} animations adultes ({skipped_non_aurig} clips objets/non-auRig exclus), {len(clip_objects)} clips avec objet(s) natif(s), {len(multi_actor_pairs)} paires ASM asymétriques, {len(categories)} catégories, {len(packages)} archives -> {out_path} ({size_kb:.1f} Ko en {elapsed:.2f}s)")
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
