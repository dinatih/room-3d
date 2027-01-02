#!/usr/bin/env python3
"""
sims4_objects.py — Sims 4 object catalog matcher and on-demand MODL/MLOD -> GLB extractor.
Used strictly by `/sims4-comparison.html` (via `sims4_ondemand_worker.py`) to display the
interactive prop alongside `a2o_<category>_...` object animations. Never touches the main
apartment scene.
"""

from __future__ import annotations

import gzip
import json
import os
import re
import struct
import sys
import zlib
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from sims4_formats import COMP_NONE, COMP_ZLIB, DBPFArchive, Sims4Rig, TYPE_CLIP, TYPE_CLIP_HEADER, TYPE_RIG, discover_sims4_dir, peek_s3clip_header
from sims4_textures import decode_dst_rgba, rgba_to_png_bytes
from export_sims4_mixamo_clips import compute_s4_fk

TYPE_OBJD = 0xC0DB5AE7
TYPE_MODL = 0x01661233
TYPE_MLOD = 0x01D10F34
TYPE_DST  = 0x00B2D882

OBJD_PROP_NAME = 0xE7F07786
OBJD_PROP_TUNING = 0x790FA4BC
OBJD_PROP_TUNING_ID = 0xB994039B
OBJD_PROP_RIG = 0xE206AE4F
OBJD_PROP_MODEL = 0x8D20ACC6

PARAM_DIFFUSE_MAP = 0x6CC0FD85
PARAM_UV_SCALES   = 0x420520E9
PARAM_UV_SCALE2   = 0xB95C43EB
PARAM_DIFFUSE_COL = 0x637DAA05

# Clean semantic hints mapping Sims 4 animation category names -> OBJD name prefixes/keywords
CATEGORY_OBJD_HINTS: Dict[str, Tuple[str, ...]] = {
    "bathtub": ("bathtub", "tub"),
    "showertub": ("showertub", "bathtub", "shower"),
    "shower": ("shower",),
    "bed": ("beddouble", "bedsingle", "bed"),
    "singlebed": ("bedsingle",),
    "bedsleep": ("beddouble", "bed"),
    "book": ("bookthin", "book", "bookshelf"),
    "bookthin": ("bookthin", "book"),
    "bowl": ("bowl", "mixingbowl"),
    "mixingbowl": ("mixingbowl", "bowl"),
    "cuttingboard": ("cuttingboard", "counter"),
    "chair": ("sitliving", "sitdining"),
    "sit": ("sitliving", "sitdining"),
    "loungechair": ("sitlounge", "loungechair"),
    "sofa": ("sitsofa", "sofa"),
    "couch": ("sitsofa", "sofa"),
    "loveseat": ("sitloveseat", "sitsofa"),
    "toilet": ("toilet",),
    "sink": ("sinkped", "sinkpedestal", "sinkcounter", "sink"),
    "computer": ("computerdesktop", "computerlaptop", "computer"),
    "laptop": ("computerlaptop", "computer"),
    "tv": ("television", "tv"),
    "television": ("television", "tv"),
    "stereo": ("audio", "stereo"),
    "guitar": ("musicguitar", "guitar"),
    "violin": ("musicviolin", "violin"),
    "piano": ("musicpiano", "piano"),
    "keyboard": ("musickeyboard", "piano"),
    "microphone": ("microphone", "mic"),
    "easel": ("paintingeasel", "easel"),
    "podium": ("podium", "lectern"),
    "bar": ("bardrink", "bar"),
    "fridge": ("appliancefridge", "fridge"),
    "stove": ("appliancestove", "stove"),
    "microwave": ("appliancemicrowave", "microwave"),
    "coffee": ("appliancetea", "appliancecoffee", "coffee"),
    "grill": ("appliancegrill", "grill"),
    "mirror": ("mirror",),
    "dresser": ("dresser",),
    "desk": ("desk",),
    "table": ("tabledining", "tablecoffee", "table"),
    "surface": ("tabledining", "tablecoffee", "desk", "table"),
    "counter": ("counter",),
    "trash": ("trash", "dumpster"),
    "dumpster": ("dumpster", "trash"),
    "treadmill": ("athletictreadmill", "treadmill"),
    "treadmillrockclimbingwall": ("rockclimbing", "athletictreadmill"),
    "workoutmachine": ("athleticweight", "workout", "punchingbag"),
    "punchingbag": ("punchingbag", "athletic"),
    "floatlounger": ("floatlounger", "poolfloat"),
    "chess": ("tablechess", "chess"),
    "phone": ("cellphone", "phone"),
    "toothbrush": ("toothbrush",),
    "plate": ("foodplate", "plate"),
    "pottedplants": ("sculptplant", "plant"),
    "gardening": ("gardenplanter", "planter", "plant"),
    "fabricator": ("fabricator",),
    "workbench": ("workbench",),
    "gaming": ("videogame", "motiongaming", "arcade"),
    "motiongaming": ("motiongaming", "videogame"),
    "rocket": ("rocketship", "rocket"),
    "telescope": ("observatory", "telescope"),
    "microscope": ("microscope",),
    "piano": ("musicpiano",),
    "mailbox": ("mailbox",),
    "fountain": ("fountainpark", "fountain"),
    "baby": ("bassinet", "babycrib", "crib"),
    "bunkbed": ("beddouble", "bed"),
    "murphybed": ("bedMurphy_SP16GEN_set1",),
    "coffeemaker": ("coffeemachine", "coffee"),
    "marketstall": ("marketstand", "marketstall"),
    "vipropedoor": ("door",),
    "campfire": ("campfire", "bonfire"),
    "fireplace": ("fireplace",),
    "hottub": ("hottub",),
    "swing": ("swing",),
    "dollhouse": ("dollhouse",),
    "tent": ("tent",),
    "fishinghole": ("fishing",),
    "fishingspot": ("fishing",),
    "pond": ("pond",),
    "islandcanoe": ("canoe",),
}


def _package_priority_key(rel_path: str) -> Tuple[int, str]:
    """Order packages from lowest precedence (base FullBuild) to highest (pack DeltaBuild)."""
    low = rel_path.lower()
    if low.startswith("data/") and "fullbuild" in low:
        return (0, low)
    if low.startswith("data/") and "deltabuild" in low:
        return (1, low)
    if "fullbuild" in low:
        return (2, low)
    return (3, low)


def _iter_all_packages(s4_dir: Path) -> List[Path]:
    """Return every `.package` across base game and all EP/GP/SP/FP packs in precedence order."""
    return sorted(s4_dir.rglob("*.package"), key=lambda p: _package_priority_key(p.relative_to(s4_dir).as_posix()))


def build_asset_lookup(s4_dir: Path, types: Sequence[int]) -> Dict[Tuple[int, int], Tuple[str, int, int, int]]:
    """Scan all base + EP/GP/SP/FP DBPF headers for `(type_id, instance_id) -> (rel_pkg, off, sz, comp)`."""
    want_types = set(types)
    lookup: Dict[Tuple[int, int], Tuple[str, int, int, int]] = {}
    for p in _iter_all_packages(s4_dir):
        rel = p.relative_to(s4_dir).as_posix()
        with DBPFArchive(p) as arc:
            for e in arc.entries:
                if e.type_id in want_types:
                    lookup[(e.type_id, e.instance_id)] = (rel, e.offset, e.file_size, e.compression)
    return lookup


def read_blob(pkg_handles: Dict[str, object], s4_dir: Path, loc: Tuple[str, int, int, int]) -> bytes:
    rel_pkg, off, sz, comp = loc
    fh = pkg_handles.get(rel_pkg)
    if fh is None:
        fh = (s4_dir / rel_pkg).open("rb")
        pkg_handles[rel_pkg] = fh
    fh.seek(off)
    raw = fh.read(sz)
    if comp == COMP_NONE:
        return raw
    if comp == COMP_ZLIB:
        return zlib.decompress(raw)
    raise ValueError(f"Unsupported DBPF compression 0x{comp:04x} in {rel_pkg}")


EXCLUDED_OBJD_TERMS = ("debug", "fx", "vfx", "spawn", "jig", "marker", "placeholder", "missing")
DEPRIORITIZED_OBJD_TERMS = ("infant", "toddler", "prop_")


def _tokenize_objd(name: str) -> Tuple[str, ...]:
    return tuple(t.lower() for t in re.findall(r"[A-Z]+(?=[A-Z][a-z]|\d|_|$)|[A-Z]?[a-z]+|\d+", name))


def _objd_score(name: str) -> Tuple[int, int, int, str]:
    low = name.lower()
    is_catalog_or_prop = 0 if ("_set1" in low or low.endswith("_prop")) else 1
    deprioritized = 1 if any(term in low for term in DEPRIORITIZED_OBJD_TERMS) else 0
    return (deprioritized, is_catalog_or_prop, len(name), low)


def _match_hint_tokens(tokens: Tuple[str, ...], hint: str, hint_tokens: Tuple[str, ...]) -> Optional[int]:
    """Match hint only on CamelCase/snake_case word boundaries (never arbitrary substrings)."""
    if not tokens:
        return None
    if tokens[:len(hint_tokens)] == hint_tokens or tokens[0] == hint or "".join(tokens[:2]) == hint:
        return 0
    for idx in range(1, len(tokens)):
        if (
            tokens[idx:idx + len(hint_tokens)] == hint_tokens
            or tokens[idx] == hint
            or (idx + 1 < len(tokens) and tokens[idx] + tokens[idx + 1] == hint)
        ):
            return 1
    return None


_CLIP_CONTROLLER_RE = re.compile(r"clip=([A-Za-z0-9_]+)")


def _extract_asm_subroots(s4_dir: Path) -> Tuple[Dict[str, int], Dict[str, Dict[str, int]]]:
    """Read default and explicitly selected object subroots from Sims 4 ASM XML."""
    from sims4_asm import TYPE_ASM, decode_packed_xml

    asms: Dict[int, object] = {}
    for p in _iter_all_packages(s4_dir):
        with DBPFArchive(p) as arc:
            for e in arc.entries:
                if e.type_id != TYPE_ASM:
                    continue
                try:
                    asms[e.instance_id] = decode_packed_xml(arc.read_entry(e))
                except Exception:
                    continue

    actor_subroots: Dict[str, int] = {}
    clip_subroots: Dict[str, Dict[str, int]] = {}
    selected_subroots: Dict[Tuple[str, str], set[int]] = {}
    ignore_actors = {"sittemplate", "surface", "carryobject"}
    for root in asms.values():
        obj_actors = {
            (actor.attrib.get("name") or "").lower()
            for actor in root.iter("Actor")
            if actor.attrib.get("type") == "Object"
        } - ignore_actors
        obj_actors.discard("")
        if not obj_actors:
            continue

        x_subroot = None
        actor_param_subroots: Dict[str, int] = {}
        for el in root.iter("Parameter"):
            pname = el.attrib.get("name") or ""
            default = el.attrib.get("default")
            if not (default and default.isdigit()):
                continue
            slot_idx = int(default)
            if pname == "x:subroot" and slot_idx > 0 and x_subroot is None:
                x_subroot = slot_idx
            elif pname.endswith(":subroot"):
                aname = pname.split(":", 1)[0].lower()
                if aname in obj_actors:
                    actor_param_subroots[aname] = slot_idx

        if x_subroot is not None:
            for aname in obj_actors:
                actor_subroots[aname] = x_subroot

        if actor_param_subroots:
            for el in root.iter("Controller"):
                if el.attrib.get("target") not in ("x", "y"):
                    continue
                match = _CLIP_CONTROLLER_RE.search(el.attrib.get("controller") or "")
                if not match:
                    continue
                clip_name = match.group(1)
                entry = clip_subroots.setdefault(clip_name, {})
                for aname, slot_idx in actor_param_subroots.items():
                    entry[aname] = slot_idx

        # A controller can reference the object by its CLIP namespace rather than
        # its ASM actor name (e.g. shower maps to hygieneObject).
        ik_namespaces = {
            config.get("name"): [
                (mapping.get("actor", "").lower(), mapping.get("namespace", "").lower())
                for mapping in config.iter("MapNamespace")
            ]
            for config in root.iter("IkConfiguration")
        }
        for selector in root.iter("ParameterSelector"):
            actor, _, param = selector.get("parameter", "").lower().rpartition(":")
            if param != "subroot" or actor not in obj_actors:
                continue
            for choice in selector.findall("Choice"):
                slot = choice.get("value", "")
                if not slot.isdigit():
                    continue
                for el in choice.iter("Controller"):
                    if el.get("target") not in ("x", "y"):
                        continue
                    match = _CLIP_CONTROLLER_RE.search(el.get("controller", ""))
                    if not match:
                        continue
                    mappings = ik_namespaces.get(el.get("ik_configuration"), [])
                    for target, namespace in mappings:
                        if target == actor and namespace and namespace != actor:
                            selected_subroots.setdefault((match.group(1), namespace), set()).add(int(slot))

    # A standalone preview can apply the selection when every use of a clip
    # under that selector agrees on the slot.
    for (clip_name, namespace), choices in selected_subroots.items():
        if len(choices) == 1:
            clip_subroots.setdefault(clip_name, {})[namespace] = choices.pop()
    return actor_subroots, clip_subroots


def parse_objd_definition(data: bytes) -> Dict:
    """Parse Sims 4 ObjectDefinition (0xC0DB5AE7 v2) property table."""
    if len(data) < 8:
        raise ValueError(f"Truncated OBJD resource ({len(data)} bytes)")
    ver, tbl_off = struct.unpack_from("<HI", data, 0)
    if ver != 2:
        raise ValueError(f"Unsupported OBJD version: {ver}")
    if tbl_off + 2 > len(data):
        raise ValueError("OBJD property table outside resource")
    count, = struct.unpack_from("<H", data, tbl_off)
    if tbl_off + 2 + count * 8 > len(data):
        raise ValueError("Truncated OBJD property table")
    props = {
        pid: off
        for pid, off in (struct.unpack_from("<II", data, tbl_off + 2 + i * 8) for i in range(count))
    }

    def read_str(pid: int) -> str:
        off = props.get(pid)
        if off is None or off + 4 > len(data):
            return ""
        slen, = struct.unpack_from("<I", data, off)
        if off + 4 + slen > len(data):
            raise ValueError("Truncated OBJD string property")
        return data[off + 4 : off + 4 + slen].decode("utf-8", errors="replace")

    def read_u64(pid: int) -> int:
        off = props.get(pid)
        if off is None or off + 8 > len(data):
            return 0
        return struct.unpack_from("<Q", data, off)[0]

    def read_tgi_inst(pid: int, expected_type: int) -> Optional[int]:
        off = props.get(pid)
        if off is None or off + 4 > len(data):
            return None
        cnt, = struct.unpack_from("<I", data, off)
        if cnt != 4 or off + 20 > len(data):
            return None
        hi, lo, rtype, _grp = struct.unpack_from("<IIII", data, off + 4)
        return (hi << 32) | lo if rtype == expected_type else None

    return {
        "name": read_str(OBJD_PROP_NAME),
        "tuning": read_str(OBJD_PROP_TUNING),
        "tuning_id": read_u64(OBJD_PROP_TUNING_ID),
        "rig_inst": read_tgi_inst(OBJD_PROP_RIG, TYPE_RIG),
        "modl_inst": read_tgi_inst(OBJD_PROP_MODEL, TYPE_MODL),
    }


def _make_object_entry(
    asset_lookup: Dict[Tuple[int, int], Tuple[str, int, int, int]],
    name: str,
    modl_inst: int,
    rig_inst: Optional[int],
    tuning: Optional[str] = None,
) -> Dict:
    rel, off, sz, comp = asset_lookup[(TYPE_MODL, modl_inst)]
    entry: Dict = {
        "name": name,
        "inst": f"0x{modl_inst:016x}",
        "pkg": rel,
        "offset": off,
        "fileSize": sz,
        "compression": comp,
    }
    if tuning:
        entry["tuning"] = tuning
    if rig_inst is not None and (TYPE_RIG, rig_inst) in asset_lookup:
        r_rel, r_off, r_sz, r_comp = asset_lookup[(TYPE_RIG, rig_inst)]
        entry["rig"] = {
            "inst": f"0x{rig_inst:016x}",
            "pkg": r_rel,
            "offset": r_off,
            "fileSize": r_sz,
            "compression": r_comp,
        }
    return entry


def build_objects_index(s4_dir: Path, catalog_path: Path, out_path: Path, tuning_out_path: Optional[Path] = None) -> Dict:
    cat = json.loads(catalog_path.read_text(encoding="utf-8"))
    cats: List[str] = cat["categories"]
    a2o_cat_indices = {row[2] for row in cat["clips"] if row[1] == 2}
    a2o_categories = {cats[i] for i in a2o_cat_indices}
    # Dynamically include every object namespace declared in CLIP metadata (not just a2o clip categories).
    for objects in cat.get("clipObjects", {}).values():
        a2o_categories.update(objects)
    a2o_categories.add("singlebed")
    a2o_categories.add("desk")

    asset_lookup = build_asset_lookup(s4_dir, (TYPE_MODL, TYPE_RIG))

    # Collect OBJD -> (MODL, optional RIG, TuningId) from all base + EP/GP/SP/FP packages in precedence order
    objd_pkgs = _iter_all_packages(s4_dir)
    objds_by_name: Dict[str, Tuple[str, int, Optional[int], Tuple[str, ...], Tuple[int, int, int, str]]] = {}
    tuning_best: Dict[str, Tuple[Tuple[int, int, int, int, str], str, str, int, Optional[int]]] = {}
    for p in objd_pkgs:
        if not p.is_file():
            continue
        with DBPFArchive(p) as arc:
            for e in arc.entries:
                if e.type_id != TYPE_OBJD:
                    continue
                info = parse_objd_definition(arc.read_entry(e))
                nm = info["name"]
                modl_inst = info["modl_inst"]
                rig_inst = info["rig_inst"]
                if not nm or modl_inst is None or (TYPE_MODL, modl_inst) not in asset_lookup:
                    continue
                has_rig = rig_inst is not None and (TYPE_RIG, rig_inst) in asset_lookup
                valid_rig = rig_inst if has_rig else None
                low = nm.lower()
                base_score = _objd_score(nm)
                tid = info["tuning_id"]
                if tid and "tuning" not in low:
                    tkey = str(tid)
                    trank = (0 if has_rig else 1, *base_score)
                    prev = tuning_best.get(tkey)
                    if prev is None or trank < prev[0]:
                        tuning_best[tkey] = (trank, nm, info["tuning"], modl_inst, valid_rig)
                if "tuning" in low or any(term in low for term in EXCLUDED_OBJD_TERMS):
                    continue
                objds_by_name[nm] = (nm, modl_inst, valid_rig, _tokenize_objd(nm), base_score)
    objds = list(objds_by_name.values())

    cat_map: Dict[str, Dict] = {}
    for c in sorted(a2o_categories):
        clow = c.lower()
        hints = CATEGORY_OBJD_HINTS.get(clow, (clow,))
        best: Optional[Tuple[Tuple[int, int, int, int, int, int, str], str, int, Optional[int]]] = None
        for hint_idx, hint in enumerate(hints):
            hint_tokens = _tokenize_objd(hint)
            for nm, inst, rig_inst, tokens, base_score in objds:
                pos = _match_hint_tokens(tokens, hint, hint_tokens)
                if pos is None:
                    continue
                rank = (base_score[0], hint_idx, pos, base_score[1], base_score[2], base_score[3])
                if best is None or rank < best[0]:
                    best = (rank, nm, inst, rig_inst)

        if best:
            _, nm, inst, rig_inst = best
            cat_map[c] = _make_object_entry(asset_lookup, nm, inst, rig_inst)

    if tuning_out_path is not None:
        tuning_objects = {
            tkey: _make_object_entry(asset_lookup, nm, modl_inst, rig_inst, tuning=tname)
            for tkey, (_, nm, tname, modl_inst, rig_inst) in sorted(tuning_best.items())
        }
        tuning_payload = {
            "schemaVersion": 1,
            "totalObjects": len(tuning_objects),
            "objects": tuning_objects,
        }
        tuning_out_path.parent.mkdir(parents=True, exist_ok=True)
        raw_tuning = json.dumps(tuning_payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        tmp_tuning = tuning_out_path.with_suffix(".gz.tmp")
        tmp_tuning.write_bytes(gzip.compress(raw_tuning, compresslevel=6, mtime=0))
        os.replace(tmp_tuning, tuning_out_path)

    actor_subroots, clip_subroots = _extract_asm_subroots(s4_dir)
    payload = {
        "totalA2oCategories": len(a2o_categories),
        "matchedCategories": len(cat_map),
        "categories": cat_map,
        "actorSubroots": actor_subroots,
        "clipSubroots": clip_subroots,
        "totalTuningObjects": len(tuning_best),
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, out_path)
    return payload


def _read_rcol(buf: bytes) -> Tuple[List[Tuple[int, int, int]], List[Tuple[int, int, int]], List[bytes]]:
    _, _, _, ext_cnt, int_cnt = struct.unpack_from("<IIIII", buf, 0)
    pos = 20
    int_tgis = [struct.unpack_from("<QII", buf, pos + i * 16) for i in range(int_cnt)]
    pos += int_cnt * 16
    ext_tgis = [struct.unpack_from("<QII", buf, pos + i * 16) for i in range(ext_cnt)]
    pos += ext_cnt * 16
    chunks = [buf[o : o + s] for o, s in (struct.unpack_from("<II", buf, pos + i * 8) for i in range(int_cnt))]
    return int_tgis, ext_tgis, chunks


def _resolve_chunk(chunks: List[bytes], ref: int, is_modl_root: bool) -> Optional[bytes]:
    if ref < 0x10000000:
        return None
    idx = ref & 0x0FFFFFFF
    if is_modl_root:
        idx += 1
    return chunks[idx] if 0 <= idx < len(chunks) else None


def _parse_matd_info(matd: bytes) -> Tuple[Optional[int], Tuple[float, float, float, float], Tuple[float, float, float, float]]:
    """Return (diffuse_dst_inst, uv_scales_xyoff, diffuse_rgba)."""
    uv_scales = (1.0 / 32767.0, 1.0 / 32767.0, 0.0, 0.0)
    diffuse_col = (0.85, 0.85, 0.85, 1.0)
    diffuse_inst: Optional[int] = None

    m_off = matd.find(b"MTRL")
    if m_off < 0:
        return diffuse_inst, uv_scales, diffuse_col
    _, _, cnt = struct.unpack_from("<III", matd, m_off + 4)
    for i in range(cnt):
        ph, dt, dc, p_off = struct.unpack_from("<IIII", matd, m_off + 16 + i * 16)
        voff = m_off + p_off
        if ph == PARAM_DIFFUSE_MAP and dt in (4, 65540) and dc >= 4 and voff + 12 <= len(matd):
            inst, typ = struct.unpack_from("<QI", matd, voff)
            if typ == TYPE_DST and inst != 0:
                diffuse_inst = inst
        elif ph == PARAM_UV_SCALES and dt == 1 and dc >= 2 and voff + dc * 4 <= len(matd):
            vals = struct.unpack_from(f"<{dc}f", matd, voff)
            uv_scales = (
                vals[0] if len(vals) > 0 and abs(vals[0]) > 1e-8 else uv_scales[0],
                vals[1] if len(vals) > 1 and abs(vals[1]) > 1e-8 else uv_scales[1],
                vals[2] if len(vals) > 2 else 0.0,
                vals[3] if len(vals) > 3 else 0.0,
            )
        elif ph == PARAM_DIFFUSE_COL and dt == 1 and dc >= 3 and voff + dc * 4 <= len(matd):
            vals = struct.unpack_from(f"<{dc}f", matd, voff)
            diffuse_col = (
                float(vals[0]),
                float(vals[1]),
                float(vals[2]),
                float(vals[3]) if len(vals) > 3 else 1.0,
            )
    return diffuse_inst, uv_scales, diffuse_col


def _decode_ibuf(ib: bytes) -> np.ndarray:
    _, ver, flags, _ = struct.unpack_from("<4sIII", ib, 0)
    if (flags & 1) != 0:
        raw = np.frombuffer(ib[16:], dtype="<i2")
        return np.cumsum(raw, dtype=np.int64).astype(np.uint32)
    stride = 2 if ver <= 2 else 4
    dt = "<u2" if stride == 2 else "<u4"
    return np.frombuffer(ib[16:], dtype=dt).astype(np.uint32)


def _extract_rig_anchors(anchor_rig: Sims4Rig) -> Dict[str, Dict[str, List[float]]]:
    wp, wr = compute_s4_fk(anchor_rig)
    anchors: Dict[str, Dict[str, List[float]]] = {}
    for bone in anchor_rig.bones:
        low = bone.name.lower()
        if (
            low in ("b__root__", "transformbone")
            or "subroot" in low
            or "transformbone" in low
            or "iktarget" in low
            or "bind_seat" in low
            or low.startswith("_ctnm_eat_")
        ):
            anchors[bone.name] = {
                "pos": [round(float(v), 5) for v in wp[bone.index]],
                "rot": [round(float(v), 5) for v in wr[bone.index]],
            }
    return anchors


def export_modl_to_glb(
    s4_dir: Path,
    pkg_handles: Dict[str, object],
    asset_lookup: Dict[Tuple[int, int], Tuple[str, int, int, int]],
    modl_loc: Tuple[str, int, int, int],
    out_path: Path,
    rig: Optional[Sims4Rig] = None,
    anchor_rig: Optional[Sims4Rig] = None,
) -> int:
    modl_buf = read_blob(pkg_handles, s4_dir, modl_loc)
    _, ext_tgis, chunks = _read_rcol(modl_buf)
    is_modl_root = chunks[0][:4] == b"MODL"

    mlod = next((c for c in chunks if c[:4] == b"MLOD"), None)
    if mlod is None:
        # Fallback to external LOD0 MLOD
        for inst, grp, u2 in ext_tgis:
            if (TYPE_MLOD, inst) in asset_lookup:
                mlod_buf = read_blob(pkg_handles, s4_dir, asset_lookup[(TYPE_MLOD, inst)])
                _, _, chunks = _read_rcol(mlod_buf)
                is_modl_root = chunks[0][:4] == b"MODL"
                mlod = next((c for c in chunks if c[:4] == b"MLOD"), None)
                if mlod is not None:
                    break
    if mlod is None:
        raise ValueError("MODL has no MLOD mesh chunk")

    _, mesh_count = struct.unpack_from("<II", mlod, 4)
    off = 12

    decoded_ibufs: Dict[int, np.ndarray] = {}
    primitives_data: List[Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, Optional[int], Tuple[float, float, float, float], bool]] = []
    skin_chunks = [chunk for chunk in chunks if chunk[:4] == b"SKIN"]
    skin_rig = rig if (rig is not None and skin_chunks) else None
    skin_data = []
    # Keep track of unique diffuse DST textures
    png_cache: Dict[int, int] = {}
    images_png: List[bytes] = []

    def get_image_idx(dst_inst: Optional[int]) -> Optional[int]:
        if dst_inst is None:
            return None
        if dst_inst in png_cache:
            return png_cache[dst_inst]
        loc = asset_lookup.get((TYPE_DST, dst_inst))
        if loc is None:
            return None
        rgba = decode_dst_rgba(read_blob(pkg_handles, s4_dir, loc))
        if rgba is None:
            return None
        idx = len(images_png)
        images_png.append(rgba_to_png_bytes(rgba, max_dim=512))
        png_cache[dst_inst] = idx
        return idx

    for _ in range(mesh_count):
        subset = off + 4
        sl, = struct.unpack_from("<I", mlod, off)
        _, mat_ref, vr_ref, vb_ref, ib_ref, flg, strm, _sv_u, sidx, _mvi, vc, pc = struct.unpack_from("<12I", mlod, off + 4)
        off += 4 + sl

        if vc == 0 or pc == 0:
            continue

        vr = _resolve_chunk(chunks, vr_ref, is_modl_root)
        vb = _resolve_chunk(chunks, vb_ref, is_modl_root)
        ib = _resolve_chunk(chunks, ib_ref, is_modl_root)
        mat_chunk = _resolve_chunk(chunks, mat_ref, is_modl_root)
        if vr is None or vb is None or ib is None or vr[:4] != b"VRTF":
            continue

        matd: Optional[bytes] = None
        if mat_chunk is not None:
            if mat_chunk[:4] == b"MTST":
                # Prefer the default material unless its diffuse texture is missing.
                count, = struct.unpack_from("<I", mat_chunk, 16)
                for index in range(count):
                    var_ref, = struct.unpack_from("<I", mat_chunk, 20 + 12 * index)
                    cand_mat = _resolve_chunk(chunks, var_ref, is_modl_root)
                    if cand_mat is None or cand_mat[:4] != b"MATD":
                        continue
                    diffuse, _, _ = _parse_matd_info(cand_mat)
                    if matd is None:
                        matd = cand_mat
                        if diffuse is None:
                            break
                    if (TYPE_DST, diffuse) in asset_lookup:
                        matd = cand_mat
                        break
            elif mat_chunk[:4] == b"MATD":
                matd = mat_chunk

        shader = struct.unpack_from("<I", matd, 12)[0] if matd is not None else None
        # Rugs (FloorDecal) and some props (e.g. coolers using Phong) omit bit 0x1000.
        if (flg & 0x1000) == 0 and shader not in (0x2A72B9A1, 0xB9105A6D):
            continue
        diffuse_inst, uv_scales, diffuse_col = _parse_matd_info(matd) if matd else (None, (1.0 / 32767.0, 1.0 / 32767.0, 0.0, 0.0), (0.85, 0.85, 0.85, 1.0))

        stride, fcnt = struct.unpack_from("<II", vr, 8)
        if 16 + strm + vc * stride > len(vb):
            continue

        fields = [struct.unpack_from("<BBBB", vr, 16 + k * 4) for k in range(fcnt)]
        vraw = np.frombuffer(vb[16 + strm : 16 + strm + vc * stride], dtype=np.uint8).reshape(vc, stride)

        pos = np.zeros((vc, 3), dtype=np.float32)
        nrm = np.tile(np.array([[0.0, 1.0, 0.0]], dtype=np.float32), (vc, 1))
        uv0 = np.zeros((vc, 2), dtype=np.float32)

        pos_done = False
        uv_done = False
        for usage, _uidx, fmt, foff in fields:
            if usage == 0 and fmt == 7 and not pos_done and foff + 8 <= stride:
                p4 = np.frombuffer(np.ascontiguousarray(vraw[:, foff : foff + 8]).tobytes(), dtype="<i2").reshape(vc, 4)
                pw = np.where(p4[:, 3:4] > 0, p4[:, 3:4].astype(np.float32) + 1.0, 32768.0)
                pos = p4[:, :3].astype(np.float32) / pw
                pos_done = True
            elif usage == 0 and fmt == 2 and not pos_done and foff + 12 <= stride:
                pos = np.frombuffer(np.ascontiguousarray(vraw[:, foff : foff + 12]).tobytes(), dtype="<f4").reshape(vc, 3).copy()
                pos_done = True
            elif usage == 1 and fmt == 8 and foff + 4 <= stride:
                n_u8 = vraw[:, foff : foff + 3].astype(np.float32)
                n_vec = (n_u8 - 127.5) / 127.5
                n_len = np.linalg.norm(n_vec, axis=1, keepdims=True)
                nrm = np.where(n_len > 1e-6, n_vec / np.maximum(n_len, 1e-6), nrm)
            elif usage == 2 and fmt == 6 and not uv_done and foff + 4 <= stride:
                uv_i16 = np.frombuffer(np.ascontiguousarray(vraw[:, foff : foff + 4]).tobytes(), dtype="<i2").reshape(vc, 2).astype(np.float32)
                uv0[:, 0] = uv_i16[:, 0] * uv_scales[0] + uv_scales[2]
                uv0[:, 1] = uv_i16[:, 1] * uv_scales[1] + uv_scales[3]
                uv_done = True

        if not pos_done:
            continue

        if ib_ref not in decoded_ibufs:
            decoded_ibufs[ib_ref] = _decode_ibuf(ib)
        full_idx = decoded_ibufs[ib_ref]
        n_idx = pc * 3
        if sidx + n_idx > len(full_idx):
            continue
        sub_idx = full_idx[sidx : sidx + n_idx]
        if len(sub_idx) == 0 or int(sub_idx.max()) >= vc:
            continue

        img_idx = get_image_idx(diffuse_inst)
        # MATD stores the shader identifier at byte 12. The shower pane uses
        # this translucent shader while the frame uses ordinary Phong.
        translucent = shader == 0xFC5FC212
        primitives_data.append((pos, nrm, uv0, sub_idx.copy(), img_idx, diffuse_col, translucent))
        if skin_rig is not None:
            joint_count, = struct.unpack_from("<I", mlod, subset + 76)
            if joint_count:
                # The MLOD subset stores its own palette of RIG bone hashes.
                hashes = struct.unpack_from(f"<{joint_count}I", mlod, subset + 80)
                idx_offs = [foff for usage, _, fmt, foff in fields if usage == 3 and fmt == 4]
                wgt_offs = [foff for usage, _, fmt, foff in fields if usage == 4 and fmt == 8]
                if idx_offs and wgt_offs:
                    palette = np.array([skin_rig.index_by_hash[h] for h in hashes], dtype="<u2")
                    weights = vraw[:, wgt_offs[0]:wgt_offs[0] + 4].astype(np.float32)
                    joints = palette[vraw[:, idx_offs[0]:idx_offs[0] + 4]]
                    totals = weights.sum(axis=1, keepdims=True)
                    if np.any(totals == 0):
                        raise ValueError("MLOD skin vertex has no joint weight")
                    weights /= totals
                else:
                    joints = np.full((vc, 4), skin_rig.index_by_hash[hashes[0]], dtype="<u2")
                    weights = np.zeros((vc, 4), dtype=np.float32)
                    weights[:, 0] = 1
            else:
                joints = np.full((vc, 4), skin_rig.index_by_name["b__ROOT__"], dtype="<u2")
                weights = np.zeros((vc, 4), dtype=np.float32)
                weights[:, 0] = 1
            skin_data.append((joints, weights))

    if not primitives_data:
        raise ValueError("MODL yielded 0 visible mesh primitives")

    # Assemble glTF 2.0 binary
    bin_buf = bytearray()
    buffer_views: List[Dict] = []
    accessors: List[Dict] = []
    materials: List[Dict] = []
    primitives: List[Dict] = []

    def append_bytes(raw: bytes, target: Optional[int] = None) -> int:
        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        boff = len(bin_buf)
        bin_buf.extend(raw)
        bv: Dict = {"buffer": 0, "byteOffset": boff, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        buffer_views.append(bv)
        return len(buffer_views) - 1

    gltf_images = [{"bufferView": append_bytes(png), "mimeType": "image/png"} for png in images_png]

    for primitive_index, (pos, nrm, uv0, sub_idx, img_idx, diff_col, translucent) in enumerate(primitives_data):
        p_acc = len(accessors)
        accessors.append({
            "bufferView": append_bytes(pos.astype("<f4").tobytes(), 34962),
            "componentType": 5126,
            "count": len(pos),
            "type": "VEC3",
            "min": pos.min(axis=0).astype(float).tolist(),
            "max": pos.max(axis=0).astype(float).tolist(),
        })
        n_acc = len(accessors)
        accessors.append({
            "bufferView": append_bytes(nrm.astype("<f4").tobytes(), 34962),
            "componentType": 5126,
            "count": len(nrm),
            "type": "VEC3",
        })
        u_acc = len(accessors)
        accessors.append({
            "bufferView": append_bytes(uv0.astype("<f4").tobytes(), 34962),
            "componentType": 5126,
            "count": len(uv0),
            "type": "VEC2",
        })
        if int(sub_idx.max()) < 65536:
            ib_bytes, ic_type = sub_idx.astype("<u2").tobytes(), 5123
        else:
            ib_bytes, ic_type = sub_idx.astype("<u4").tobytes(), 5125
        i_acc = len(accessors)
        accessors.append({
            "bufferView": append_bytes(ib_bytes, 34963),
            "componentType": ic_type,
            "count": len(sub_idx),
            "type": "SCALAR",
        })

        mat_idx = len(materials)
        pbr: Dict = {"metallicFactor": 0.05, "roughnessFactor": 0.65}
        if img_idx is not None:
            pbr["baseColorTexture"] = {"index": img_idx}
        else:
            pbr["baseColorFactor"] = list(diff_col)
        material = {"name": f"ObjMat_{mat_idx}", "pbrMetallicRoughness": pbr}
        if translucent:
            material["alphaMode"] = "BLEND"
        materials.append(material)

        primitives.append({
            "attributes": {"POSITION": p_acc, "NORMAL": n_acc, "TEXCOORD_0": u_acc},
            "indices": i_acc,
            "material": mat_idx,
            "mode": 4,
        })
        if skin_rig is not None:
            joints, weights = skin_data[primitive_index]
            for name, array, component in (("JOINTS_0", joints, 5123), ("WEIGHTS_0", weights, 5126)):
                primitives[-1]["attributes"][name] = len(accessors)
                accessors.append({"bufferView": append_bytes(array.tobytes(), 34962),
                                  "componentType": component, "count": len(pos), "type": "VEC4"})

    nodes = [{"name": "Sims4_Object", "mesh": 0}]
    roots = [0]
    skins = []
    if skin_rig is not None:
        # SKIN contains inverse bind matrices as three rows of four floats (one chunk per submesh).
        inverse_binds = np.repeat(np.eye(4, dtype="<f4")[None, :, :], len(skin_rig.bones), axis=0)
        for skin_chunk in skin_chunks:
            count, = struct.unpack_from("<I", skin_chunk, 8)
            hashes = struct.unpack_from(f"<{count}I", skin_chunk, 12)
            for i, bone_hash in enumerate(hashes):
                bone_index = skin_rig.index_by_hash.get(bone_hash)
                if bone_index is None:
                    # The shared SKIN table contains slots unused by this model's vertex palettes.
                    continue
                inverse_binds[bone_index, :3] = np.frombuffer(
                    skin_chunk, dtype="<f4", count=12, offset=12 + count * 4 + i * 48,
                ).reshape(3, 4)
        for bone in skin_rig.bones:
            nodes.append({"name": bone.name, "translation": bone.pos, "rotation": bone.quat, "scale": bone.scale})
            if bone.parent == -1:
                roots.append(bone.index + 1)
            else:
                nodes[bone.parent + 1].setdefault("children", []).append(bone.index + 1)
        skins.append({"joints": list(range(1, len(nodes))), "inverseBindMatrices": len(accessors)})
        nodes[0]["skin"] = 0
        accessors.append({"bufferView": append_bytes(inverse_binds.transpose(0, 2, 1).tobytes()),
                          "componentType": 5126, "count": len(skin_rig.bones), "type": "MAT4"})

    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)

    all_pos = np.concatenate([p[0] for p in primitives_data], axis=0)
    scene_extras: Dict = {
        "bbox": {
            "min": [round(float(v), 5) for v in all_pos.min(axis=0)],
            "max": [round(float(v), 5) for v in all_pos.max(axis=0)],
        }
    }
    resolved_anchor_rig = anchor_rig or rig
    if resolved_anchor_rig is not None:
        scene_extras["rigAnchors"] = _extract_rig_anchors(resolved_anchor_rig)

    gltf_json: Dict = {
        "asset": {"version": "2.0", "generator": "room-3d Sims4 object extractor"},
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": roots, "extras": scene_extras}],
        "nodes": nodes,
        "meshes": [{"name": "Sims4_Object", "primitives": primitives}],
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }
    if skins:
        gltf_json["skins"] = skins
    if gltf_images:
        gltf_json["images"] = gltf_images
        gltf_json["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]
        gltf_json["textures"] = [{"sampler": 0, "source": i} for i in range(len(gltf_images))]

    json_bytes = json.dumps(gltf_json, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    header = struct.pack("<4sII", b"glTF", 2, total_len)
    json_chunk = struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
    bin_chunk = struct.pack("<I4s", len(bin_buf), b"BIN\x00") + bytes(bin_buf)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".glb.tmp")
    tmp.write_bytes(header + json_chunk + bin_chunk)
    os.replace(tmp, out_path)
    return total_len


def build_object_clips_index(s4_dir: Path, catalog_path: Path, out_path: Path) -> Dict:
    """Index companion object animation CLIPs from ASM graphs and stem matches."""
    from collections import defaultdict
    cat = json.loads(catalog_path.read_text(encoding="utf-8"))
    sim_clip_names = {row[0] for row in cat["clips"] if row[1] in (1, 2)}
    sim_stems = {re.sub(r"_(x|y|a|b|0|1)$", "", name) for name in sim_clip_names}

    asm_object_clips: set[str] = set()
    sources_path = catalog_path.with_name(f"{catalog_path.stem}-sources.json.gz")
    if sources_path.is_file():
        with gzip.open(sources_path, "rt", encoding="utf-8") as sf:
            sources = json.load(sf)
        for graph in sources.get("graphs", {}).values():
            for group in graph.get("groups", []):
                for ctrl in group.get("controllers", []):
                    target = (ctrl.get("target") or "").lower()
                    if target in ("x", "y", "carryobject"):
                        continue
                    match = _CLIP_CONTROLLER_RE.search(ctrl.get("controller") or "")
                    if not match:
                        continue
                    cname = match.group(1)
                    if "{" not in cname and cname not in sim_clip_names:
                        asm_object_clips.add(cname.lower())

    pkgs = sorted(s4_dir.rglob("*.package"), key=lambda p: ("delta" in p.name.lower(), p.as_posix()))
    clip_by_inst: Dict[int, object] = {}
    hdr_by_pkg: Dict[Path, List[object]] = defaultdict(list)
    for p in pkgs:
        arc = DBPFArchive(p)
        for e in arc.entries:
            if e.type_id == TYPE_CLIP:
                clip_by_inst[e.instance_id] = e
            elif e.type_id == TYPE_CLIP_HEADER:
                hdr_by_pkg[p].append(e)

    matched: Dict[str, Tuple[str, str, int, int, int]] = {}
    for p, entries in hdr_by_pkg.items():
        with DBPFArchive(p) as arc:
            for e in entries:
                if e.instance_id not in clip_by_inst:
                    continue
                d = arc.read_entry(e)
                if not d:
                    continue
                info = peek_s3clip_header(d)
                if not info or not info.name:
                    continue
                nm = info.name
                if "_" not in nm or nm in sim_clip_names:
                    continue
                is_asm_obj_clip = nm.lower() in asm_object_clips
                if not is_asm_obj_clip:
                    if not (nm.startswith("a2o_") or nm.startswith("a2a_")):
                        continue
                    if re.search(r"_(x|y|a|b|0|1|carryObject|prop)$", nm, re.I):
                        continue
                    stem = nm.rsplit("_", 1)[0]
                    if stem not in sim_stems:
                        continue
                stem = nm.rsplit("_", 1)[0]
                ce = clip_by_inst[e.instance_id]
                rel = ce.package_path.relative_to(s4_dir).as_posix()
                matched[nm] = (stem, rel, ce.offset, ce.file_size, ce.compression)

    packages = sorted({v[1] for v in matched.values()})
    pkg_idx = {p: i for i, p in enumerate(packages)}
    clips_by_stem: Dict[str, Dict[str, List]] = defaultdict(dict)
    for nm, (stem, rel, off, sz, comp) in sorted(matched.items()):
        suffix = nm.rsplit("_", 1)[1]
        clips_by_stem[stem][suffix] = [nm, pkg_idx[rel], off, sz, comp]

    payload = {
        "totalObjectClips": len(matched),
        "totalMatchedStems": len(clips_by_stem),
        "packages": packages,
        "clipsByStem": dict(clips_by_stem),
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, out_path)
    return payload


def build_asm_objects_index(
    s4_dir: Path,
    catalog_path: Path,
    tuning_objects_path: Path,
    object_clips_path: Path,
    out_path: Path,
) -> Dict:
    """Resolve rig-verified (ASM, role, objectClip) -> TuningId objects using native game data."""
    from sims4_formats import parse_rig, peek_s3clip_bone_hashes

    sources_path = catalog_path.with_name(f"{catalog_path.stem}-sources.json.gz")
    tuning_path = catalog_path.with_name(f"{catalog_path.stem}-tuning.json.gz")
    with gzip.open(sources_path, "rt", encoding="utf-8") as sf:
        sources = json.load(sf)
    with gzip.open(tuning_path, "rt", encoding="utf-8") as tf:
        tuning = json.load(tf)
    with gzip.open(tuning_objects_path, "rt", encoding="utf-8") as tof:
        tuning_objs = json.load(tof)["objects"]
    obj_clips = json.loads(object_clips_path.read_text(encoding="utf-8"))
    by_name = {row[0]: row for smap in obj_clips["clipsByStem"].values() for row in smap.values()}
    pkgs = obj_clips["packages"]

    handles: Dict[Path, object] = {}

    def read_blob(pkg_rel: str, off: int, sz: int, comp: int) -> bytes:
        p = s4_dir / pkg_rel
        fh = handles.get(p)
        if fh is None:
            fh = p.open("rb")
            handles[p] = fh
        fh.seek(off)
        raw = fh.read(sz)
        if comp == COMP_NONE:
            return raw
        if comp == COMP_ZLIB:
            return zlib.decompress(raw)
        raise ValueError(f"Unsupported compression 0x{comp:x} in {pkg_rel}")

    rig_hashes_cache: Dict[str, set[int]] = {}
    clip_hashes_cache: Dict[str, set[int]] = {}
    non_fixture_roles = {"x", "y", "carryobject", "sittemplate"}
    bindings: Dict[str, Dict] = {}

    try:
        for asm_id, graph in sources["graphs"].items():
            anim_ids = tuning["asmAnimations"].get(asm_id) or []
            if not anim_ids:
                continue
            for group in graph["groups"]:
                for ctrl in group["controllers"]:
                    role = (ctrl.get("target") or "").strip()
                    rlow = role.lower()
                    if not role or rlow in non_fixture_roles:
                        continue
                    match = _CLIP_CONTROLLER_RE.search(ctrl.get("controller") or "")
                    cname = match.group(1).strip() if match else ""
                    if not cname or "{" in cname or cname not in by_name:
                        continue
                    key = f"{asm_id}:{rlow}:{cname}"
                    if key in bindings:
                        continue
                    targeted = [
                        tuning["animations"][aid]
                        for aid in anim_ids
                        if (tuning["animations"][aid].get("target_name") or "").lower() == rlow
                    ]
                    candidates = targeted or [tuning["animations"][aid] for aid in anim_ids]
                    oids: set[str] = set()
                    for anim in candidates:
                        oids.update(anim["objects"])
                        for iid in anim["interactions"]:
                            oids.update(tuning["interactions"][iid]["objects"])
                    if cname not in clip_hashes_cache:
                        row = by_name[cname]
                        clip_hashes_cache[cname] = peek_s3clip_bone_hashes(
                            read_blob(pkgs[row[1]], row[2], row[3], row[4])
                        )
                    chashes = clip_hashes_cache[cname]
                    if not chashes:
                        continue
                    scored: List[Tuple[int, str, str]] = []
                    for oid in oids:
                        obj = tuning_objs.get(oid)
                        if not obj or not obj.get("rig"):
                            continue
                        rm = obj["rig"]
                        rkey = rm["inst"]
                        if rkey not in rig_hashes_cache:
                            rig_obj = parse_rig(read_blob(rm["pkg"], rm["offset"], rm["fileSize"], rm["compression"]))
                            rig_hashes_cache[rkey] = set(rig_obj.index_by_hash.keys())
                        overlap = len(chashes & rig_hashes_cache[rkey])
                        if overlap > 0:
                            scored.append((overlap, oid, obj["name"]))
                    if not scored:
                        continue
                    best_overlap = max(ov for ov, _, _ in scored)
                    best_oids = [
                        oid for _, oid, _ in sorted(
                            ((ov, oid, nm) for ov, oid, nm in scored if ov == best_overlap),
                            key=lambda item: (item[2], item[1]),
                        )
                    ]
                    bindings[key] = {
                        "asmId": asm_id,
                        "role": role,
                        "objectClip": cname,
                        "matchedBones": best_overlap,
                        "totalBones": len(chashes),
                        "objects": best_oids,
                    }
    finally:
        for fh in handles.values():
            fh.close()

    payload = {
        "schemaVersion": 1,
        "totalBindings": len(bindings),
        "bindings": dict(sorted(bindings.items())),
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    tmp = out_path.with_suffix(".gz.tmp")
    tmp.write_bytes(gzip.compress(raw, compresslevel=6, mtime=0))
    os.replace(tmp, out_path)
    return payload


def main() -> int:
    s4_dir, _ = discover_sims4_dir()
    if s4_dir is None:
        print("The Sims 4 installation not found", file=sys.stderr)
        return 2
    cat_path = Path("public/animations/sims4/catalog.json")
    out_idx = Path("public/animations/sims4/objects_index.json")
    out_tuning = Path("public/animations/sims4/objects_by_tuning.json.gz")
    payload = build_objects_index(s4_dir, cat_path, out_idx, tuning_out_path=out_tuning)
    print(f"Indexed {payload['matchedCategories']}/{payload['totalA2oCategories']} a2o categories -> {out_idx}")
    print(f"Indexed {payload['totalTuningObjects']} tuned 3D objects -> {out_tuning} ({out_tuning.stat().st_size / 1024:.1f} KiB)")
    out_clips = Path("public/animations/sims4/object_clips_index.json")
    clip_payload = build_object_clips_index(s4_dir, cat_path, out_clips)
    print(f"Indexed {clip_payload['totalObjectClips']} object clips across {clip_payload['totalMatchedStems']} stems -> {out_clips}")
    out_asm_objs = Path("public/animations/sims4/asm_objects.json.gz")
    asm_obj_payload = build_asm_objects_index(s4_dir, cat_path, out_tuning, out_clips, out_asm_objs)
    print(f"Indexed {asm_obj_payload['totalBindings']} rig-verified ASM object bindings -> {out_asm_objs} ({out_asm_objs.stat().st_size / 1024:.1f} KiB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
