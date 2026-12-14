#!/usr/bin/env python3
"""
build_sims4_clothing_index.py — Index all adult female (yf*) Sims 4 clothing &
hair CASP items (Top, Bottom, FullBody, Shoes, Hair) plus their referenced
GEOM / RLE2 DBPF byte offsets for instant on-demand outfit GLB generation inside
`/sims4-comparison.html`.

Usage:
  python3 scripts/sims4_pipeline/build_sims4_clothing_index.py
"""

from __future__ import annotations

import json
import os
import struct
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from sims4_formats import DBPFArchive, discover_sims4_dir

TYPE_CASP = 0x034AEECB
TYPE_GEOM = 0x015A1849
TYPE_RLE2 = 0x3453CF95

CATEGORIES = ("top", "bottom", "fullBody", "shoes", "hair")
PREFIX_MAP = (
    ("yftop_", "top"),
    ("yfbottom_", "bottom"),
    ("yfbody_", "fullBody"),
    ("yfshoes_", "shoes"),
    ("yfhair_", "hair"),
)
NUDE_NAMES = {"yftop_nude": "top", "yfbottom_nude": "bottom", "yfshoes_nude": "shoes"}
SKIP_TOKENS = (
    "_acc", "earring", "ring", "bracelet", "necklace", "glasses",
    "makeup", "lip", "eye", "eyebrow", "blush", "tattoo", "nail",
    "sock", "tights", "hat", "bald", "_nude", "noshoes",
)


def read_casp_tgis(buf: bytes) -> List[Tuple[int, int, int]]:
    if len(buf) < 12:
        return []
    _, off_tgi, _ = struct.unpack_from("<III", buf, 0)
    pos = off_tgi + 8
    if pos >= len(buf):
        return []
    cnt = buf[pos]
    pos += 1
    if pos + cnt * 16 > len(buf):
        return []
    return [struct.unpack_from("<QII", buf, pos + i * 16) for i in range(cnt)]


def parse_casp_lod_tgis(buf: bytes) -> Optional[Dict[int, List[Tuple[int, int, int]]]]:
    """Decode EA CASP LOD table (v26..v55+) and return {lod_level: [(inst, grp, typ), ...]}."""
    if len(buf) < 16:
        return None
    _, off_tgi, _ = struct.unpack_from("<III", buf, 0)
    tgis = read_casp_tgis(buf)
    max_tgi = len(tgis)
    if max_tgi == 0 or off_tgi <= 16 or off_tgi >= len(buf):
        return None

    for tail_pad in (2, 10, 8, 6, 4, 12, 0):
        end_lod = off_tgi - tail_pad
        if end_lod <= 20:
            continue
        for start in range(max(20, end_lod - 280), end_lod - 10):
            num_lods = buf[start]
            if not (1 <= num_lods <= 4):
                continue
            p = start + 1
            ok = True
            lods: Dict[int, List[Tuple[int, int, int]]] = {}
            seen_lvls = set()
            for _ in range(num_lods):
                if p + 6 > end_lod:
                    ok = False
                    break
                lvl = buf[p]
                p += 1
                if lvl > 3 or lvl in seen_lvls:
                    ok = False
                    break
                seen_lvls.add(lvl)
                p += 4
                n_assets = buf[p]
                p += 1
                if n_assets == 0 or n_assets > 12 or p + n_assets * 12 + 1 > end_lod:
                    ok = False
                    break
                p += n_assets * 12
                n_keys = buf[p]
                p += 1
                if n_keys > 32 or p + n_keys > end_lod:
                    ok = False
                    break
                keys = list(buf[p : p + n_keys])
                p += n_keys
                if any(k >= max_tgi for k in keys):
                    ok = False
                    break
                lods[lvl] = [tgis[k] for k in keys]
            if ok and p == end_lod and 0 in lods:
                return lods
    return None


def package_priority(rel: str) -> Tuple[int, str]:
    low = rel.lower()
    if low.startswith("data/") and "fullbuild" in low:
        return (0, low)
    if low.startswith("data/") and "deltabuild" in low:
        return (1, low)
    if "fullbuild" in low:
        return (2, low)
    return (3, low)


def main() -> int:
    t0 = time.monotonic()
    s4_dir, mode = discover_sims4_dir()
    if s4_dir is None:
        print("The Sims 4 introuvable", file=sys.stderr)
        return 2

    pkgs = sorted(
        s4_dir.rglob("*.package"),
        key=lambda p: package_priority(p.relative_to(s4_dir).as_posix()),
    )

    asset_tgi_loc: Dict[Tuple[int, int, int], Tuple[str, int, int, int]] = {}
    asset_ti_loc: Dict[Tuple[int, int], Tuple[str, int, int, int]] = {}
    # Store raw candidate CASPs keyed by lower name so newer patch packages win cleanly
    casp_nude: Dict[str, Tuple[str, str, str, int, int, int, bytes]] = {}
    casp_raw: Dict[str, Tuple[str, str, str, int, int, int, bytes]] = {}
    head_casp: Optional[Tuple[str, str, int, int, int, bytes]] = None

    for p in pkgs:
        rel = p.relative_to(s4_dir).as_posix()
        with DBPFArchive(p) as arc:
            for e in arc.entries:
                if e.type_id in (TYPE_GEOM, TYPE_RLE2):
                    loc = (rel, e.offset, e.file_size, e.compression)
                    asset_tgi_loc[(e.type_id, e.group_id, e.instance_id)] = loc
                    asset_ti_loc[(e.type_id, e.instance_id)] = loc
                elif e.type_id == TYPE_CASP:
                    d = arc.read_entry(e)
                    if len(d) < 16:
                        continue
                    nlen = d[12]
                    if nlen <= 2 or 13 + nlen > len(d):
                        continue
                    nm = d[13 : 13 + nlen].decode("utf-16-be", errors="ignore")
                    low = nm.lower()
                    if low == "yfhead":
                        head_casp = (nm, rel, e.offset, e.file_size, e.compression, d)
                        continue
                    if low in NUDE_NAMES:
                        casp_nude[low] = (NUDE_NAMES[low], nm, rel, e.offset, e.file_size, e.compression, d)
                        continue
                    if not low.startswith("yf") or any(tok in low for tok in SKIP_TOKENS):
                        continue
                    for pfx, cat in PREFIX_MAP:
                        if low.startswith(pfx):
                            casp_raw[low] = (cat, nm, rel, e.offset, e.file_size, e.compression, d)
                            break

    pkg_list: List[str] = []
    pkg_to_idx: Dict[str, int] = {}

    def get_pkg_idx(rel: str) -> int:
        idx = pkg_to_idx.get(rel)
        if idx is None:
            idx = len(pkg_list)
            pkg_list.append(rel)
            pkg_to_idx[rel] = idx
        return idx

    # Verify each candidate has resolvable LOD0 GEOM(s) and diffuse RLE2, and record needed asset locs
    items_by_cat: Dict[str, List[List]] = {c: [] for c in CATEGORIES}
    referenced_assets: Dict[str, List] = {}

    def resolve_tgi(inst: int, grp: int, typ: int) -> Optional[str]:
        loc = asset_tgi_loc.get((typ, grp, inst)) or asset_ti_loc.get((typ, inst))
        if loc is None:
            return None
        key = f"{typ:08x}:{grp:08x}:{inst:016x}"
        if key not in referenced_assets:
            referenced_assets[key] = [get_pkg_idx(loc[0]), loc[1], loc[2], loc[3]]
        return key

    if head_casp is None:
        raise RuntimeError("Missing yfHead CASP")

    # Record head asset entries too so custom outfit builder works completely self-contained
    _, h_rel, h_off, h_sz, h_comp, h_buf = head_casp
    h_lods = parse_casp_lod_tgis(h_buf)
    h_tgis = read_casp_tgis(h_buf)
    h_geom_keys = [gk for inst, grp, typ in (h_lods.get(0, []) if h_lods else h_tgis) if typ == TYPE_GEOM and (gk := resolve_tgi(inst, grp, typ))]
    h_rle_key = next((resolve_tgi(inst, grp, typ) for inst, grp, typ in h_tgis if typ == TYPE_RLE2), None)

    def build_row(nm: str, rel: str, off: int, sz: int, comp: int, buf: bytes) -> Optional[List]:
        lods = parse_casp_lod_tgis(buf)
        if not lods:
            return None
        lod0_geoms = [t for t in lods[0] if t[2] == TYPE_GEOM]
        if not lod0_geoms:
            return None
        rles = [t for t in read_casp_tgis(buf) if t[2] == TYPE_RLE2]
        if not rles:
            return None
        rle_key = resolve_tgi(rles[0][0], rles[0][1], rles[0][2])
        if rle_key is None:
            return None
        geom_keys: List[str] = []
        for inst, grp, typ in lod0_geoms:
            gk = resolve_tgi(inst, grp, typ)
            if gk is None:
                return None
            geom_keys.append(gk)
        return [nm, get_pkg_idx(rel), off, sz, comp, rle_key, geom_keys]

    for _, (cat, nm, rel, off, sz, comp, buf) in sorted(casp_raw.items()):
        row = build_row(nm, rel, off, sz, comp, buf)
        if row is not None:
            items_by_cat[cat].append(row)

    nude_rows: Dict[str, List] = {}
    for _, (cat, nm, rel, off, sz, comp, buf) in casp_nude.items():
        row = build_row(nm, rel, off, sz, comp, buf)
        if row is not None:
            nude_rows[cat] = row
    if set(nude_rows) != {"top", "bottom", "shoes"}:
        raise RuntimeError(f"Missing nude body parts, found: {sorted(nude_rows)}")

    counts = {cat: len(items_by_cat[cat]) for cat in CATEGORIES}
    counts["total"] = sum(counts.values())

    # Public lightweight UI index (only item names + counts, ~500 KiB instead of full byte offsets)
    public_index = {
        "counts": counts,
        "categories": {cat: [row[0] for row in items_by_cat[cat]] for cat in CATEGORIES},
    }
    # Worker lookup index (exact DBPF offsets for instant <150ms extraction)
    worker_index = {
        "counts": counts,
        "packages": pkg_list,
        "head": [head_casp[0], get_pkg_idx(h_rel), h_off, h_sz, h_comp, h_rle_key, h_geom_keys],
        "assets": referenced_assets,
        "items": items_by_cat,
        "nude": nude_rows,
    }

    out_dir = REPO_ROOT / "public/animations/sims4"
    out_dir.mkdir(parents=True, exist_ok=True)
    for out_path, payload in (
        (out_dir / "clothing_index.json", public_index),
        (out_dir / "clothing_worker_index.json", worker_index),
    ):
        tmp = out_path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp, out_path)

    print(
        f"Indexed {counts['total']} adult female CASPs in {time.monotonic() - t0:.2f}s ({mode}): "
        + ", ".join(f"{k}={counts[k]}" for k in CATEGORIES)
        + f" (assets={len(referenced_assets)})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
