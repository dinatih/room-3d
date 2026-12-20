#!/usr/bin/env python3
"""
convert_celebrities_to_glb.py — Convert downloaded Sims 4 celebrity archives
(Tray .householdbinary + bundled CC .package files) into real rigged 3D .glb
models in public/celebrities/models/<id>.glb using the local Sims 4 install
for base-game CASP/GEOM/RLE2 fallbacks.

Usage:
  python3 scripts/sims4_pipeline/convert_celebrities_to_glb.py --limit 2
  python3 scripts/sims4_pipeline/convert_celebrities_to_glb.py --only billie_eilish eva_green
  python3 scripts/sims4_pipeline/convert_celebrities_to_glb.py
"""

from __future__ import annotations

import argparse
import json
import struct
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Set, Tuple

import numpy as np
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from build_sims4_clothing_index import package_priority, parse_casp_lod_tgis
from extract_sims4_real_sim import (
    AURIG_INSTANCE,
    DEFAULT_MATERIALS_SPEC,
    STANDARD_CAS_PARTS,
    TYPE_CASP,
    TYPE_GEOM,
    TYPE_RIG,
    TYPE_RLE2,
    GeomMesh,
    collect_cas_resources,
    enhance_breast_rig_weights,
    parse_geom_skinned,
    read_casp_tgis,
    read_from,
    weld_body_normals,
    write_real_sim_glb,
)
from sims4_formats import DBPFArchive, Sims4Rig, discover_sims4_dir, parse_rig
from sims4_textures import apply_female_skin_atlas, composite_rgba, decode_rle2_rgba, rgba_to_png_bytes

ROOT = SCRIPT_DIR.parent.parent
MANIFEST_PATH = ROOT / "public" / "celebrities" / "manifest.json"
MODELS_DIR = ROOT / "public" / "celebrities" / "models"

# Sims 4 BodyType enum values we assemble into the GLB
BT_HAIR = 2
BT_HEAD = 3
BT_TEETH = 4
BT_FULL_BODY = 5
BT_TOP = 6
BT_BOTTOM = 7
BT_SHOES = 8
BT_EARRINGS = 10
BT_GLASSES = 11
BT_NECKLACE = 12
BT_EYE_COLOR = 34
BT_MAKEUP_FACE = (35, 36, 37, 38, 39, 40)  # eyeliner, eyeshadow, blush, lipstick, etc.

# ── Minimal pure-Python protobuf decoder for .householdbinary ──────────────────

def _read_varint(buf: bytes, pos: int) -> Tuple[int, int]:
    val = 0
    shift = 0
    while True:
        b = buf[pos]
        pos += 1
        val |= (b & 0x7F) << shift
        if not (b & 0x80):
            return val, pos
        shift += 7


def _parse_pb_fields(buf: bytes) -> List[Tuple[int, int, object]]:
    pos = 0
    end = len(buf)
    out: List[Tuple[int, int, object]] = []
    while pos < end:
        tag, pos = _read_varint(buf, pos)
        fnum = tag >> 3
        wire = tag & 7
        if wire == 0:
            v, pos = _read_varint(buf, pos)
            out.append((fnum, wire, v))
        elif wire == 1:
            if pos + 8 > end:
                break
            v = struct.unpack_from("<Q", buf, pos)[0]
            pos += 8
            out.append((fnum, wire, v))
        elif wire == 2:
            ln, pos = _read_varint(buf, pos)
            if pos + ln > end:
                break
            v = buf[pos : pos + ln]
            pos += ln
            out.append((fnum, wire, v))
        elif wire == 5:
            if pos + 4 > end:
                break
            v = struct.unpack_from("<I", buf, pos)[0]
            pos += 4
            out.append((fnum, wire, v))
        else:
            break
    return out


def _unpack_varints(buf: bytes) -> List[int]:
    out: List[int] = []
    pos = 0
    while pos < len(buf):
        v, pos = _read_varint(buf, pos)
        out.append(v)
    return out


def parse_household_everyday_parts(hb: bytes) -> List[Tuple[int, int]]:
    """Return list of (body_type, casp_instance_id) for the first Sim's Everyday outfit."""
    if len(hb) < 8:
        return []
    _ver, ln = struct.unpack_from("<II", hb, 0)
    root = _parse_pb_fields(hb[8 : 8 + ln])
    hh = next((v for f, w, v in root if f == 1 and w == 2), None)
    if not isinstance(hh, bytes):
        return []
    sim = next((v for f, w, v in _parse_pb_fields(hh) if f == 6 and w == 2), None)
    if not isinstance(sim, bytes):
        return []
    outfits_blob = next((v for f, w, v in _parse_pb_fields(sim) if f == 21 and w == 2), None)
    if not isinstance(outfits_blob, bytes):
        return []

    parsed_outfits: List[Tuple[int, List[Tuple[int, int]]]] = []
    for of, ow, ov in _parse_pb_fields(outfits_blob):
        if of != 1 or ow != 2 or not isinstance(ov, bytes):
            continue
        df_map = {f: (w, v) for f, w, v in _parse_pb_fields(ov)}
        cat = df_map.get(2, (0, -1))[1]
        if 5 not in df_map or 7 not in df_map:
            continue
        f5_sub = _parse_pb_fields(df_map[5][1])  # type: ignore[arg-type]
        raw_ids = next((sv for sf, sw, sv in f5_sub if sf == 1 and sw == 2), b"")
        if not isinstance(raw_ids, bytes) or len(raw_ids) % 8 != 0:
            continue
        part_ids = struct.unpack(f"<{len(raw_ids) // 8}Q", raw_ids)

        f7_sub = _parse_pb_fields(df_map[7][1])  # type: ignore[arg-type]
        btypes_raw = next((sv for sf, sw, sv in f7_sub if sf == 1 and sw == 2), None)
        if isinstance(btypes_raw, bytes):
            btypes = _unpack_varints(btypes_raw)
        else:
            btypes = [int(sv) for sf, sw, sv in f7_sub if sf == 1 and sw == 0]

        pairs = list(zip(btypes, part_ids))
        parsed_outfits.append((int(cat), pairs))

    # Prefer Everyday (cat == 0), else first outfit with clothes (5 or 6+7)
    for cat, pairs in parsed_outfits:
        if cat == 0 and pairs:
            return pairs
    for _cat, pairs in parsed_outfits:
        bts = {bt for bt, _ in pairs}
        if BT_FULL_BODY in bts or (BT_TOP in bts and BT_BOTTOM in bts):
            return pairs
    return parsed_outfits[0][1] if parsed_outfits else []


# ── Base-game DBPF index (by instance ID) ─────────────────────────────────────

class BaseGameIndex:
    def __init__(self, install: Path) -> None:
        self.install = install
        self.by_tgi: Dict[Tuple[int, int, int], Tuple[Path, object]] = {}
        self.by_ti: Dict[Tuple[int, int], Tuple[Path, object]] = {}
        self.pkg_cache: Dict[Path, DBPFArchive] = {}
        self._build()

    def _build(self) -> None:
        pkgs = [
            p for p in self.install.rglob("*.package")
            if p.name.startswith(("ClientFullBuild", "ClientDeltaBuild", "SimulationFullBuild", "SimulationDeltaBuild"))
            or "Data/Client/" in str(p).replace("\\", "/")
        ]
        # Prefer Data/Client packages, sorted by priority
        client_pkgs = [p for p in pkgs if "Client" in p.name or "Client" in str(p)]
        client_pkgs.sort(key=lambda p: package_priority(str(p)))
        for pkg in client_pkgs:
            try:
                with DBPFArchive(pkg) as arc:
                    for e in arc.entries:
                        if e.type_id not in (TYPE_CASP, TYPE_GEOM, TYPE_RLE2):
                            continue
                        self.by_tgi.setdefault((e.type_id, e.group_id, e.instance_id), (pkg, e))
                        self.by_ti.setdefault((e.type_id, e.instance_id), (pkg, e))
            except Exception:
                continue
        print(f"[base] Indexed {len(self.by_ti)} base-game CASP/GEOM/RLE2 resources from {len(client_pkgs)} packages.")

    def close(self) -> None:
        for arc in self.pkg_cache.values():
            arc.__exit__(None, None, None)
        self.pkg_cache.clear()


def extract_archive_contents(archive_path: Path, dest_dir: Path, depth: int = 0) -> Tuple[Optional[bytes], List[Path]]:
    """Extract .householdbinary bytes and all .package files (recursing 1 level into nested zips/rars)."""
    hb_bytes: Optional[bytes] = None
    packages: List[Path] = []
    ext = archive_path.suffix.lower()

    extract_dir = dest_dir / f"ex_{depth}_{abs(hash(str(archive_path))) % 100000}"
    extract_dir.mkdir(parents=True, exist_ok=True)

    if ext == ".zip":
        with zipfile.ZipFile(archive_path, "r") as zf:
            zf.extractall(extract_dir)
    elif ext == ".rar":
        proc = subprocess.run(["bsdtar", "-xf", str(archive_path), "-C", str(extract_dir)], capture_output=True, text=True, timeout=60)
        if proc.returncode != 0:
            subprocess.run(["unrar", "x", "-y", "-idq", str(archive_path), str(extract_dir) + "/"], capture_output=True, text=True, timeout=60)

    for p in extract_dir.rglob("*"):
        if not p.is_file():
            continue
        low = p.name.lower()
        if low.endswith(".householdbinary") and hb_bytes is None:
            hb_bytes = p.read_bytes()
        elif low.endswith(".package"):
            packages.append(p)
        elif low.endswith((".zip", ".rar")) and depth < 1:
            sub_hb, sub_pkgs = extract_archive_contents(p, dest_dir, depth=depth + 1)
            if hb_bytes is None and sub_hb is not None:
                hb_bytes = sub_hb
            packages.extend(sub_pkgs)

    return hb_bytes, packages


def index_cc_packages(packages: Sequence[Path]) -> Tuple[Dict[Tuple[int, int, int], Tuple[Path, object]], Dict[Tuple[int, int], Tuple[Path, object]]]:
    by_tgi: Dict[Tuple[int, int, int], Tuple[Path, object]] = {}
    by_ti: Dict[Tuple[int, int], Tuple[Path, object]] = {}
    for pkg in packages:
        try:
            with DBPFArchive(pkg) as arc:
                for e in arc.entries:
                    if e.type_id not in (TYPE_CASP, TYPE_GEOM, TYPE_RLE2):
                        continue
                    by_tgi[(e.type_id, e.group_id, e.instance_id)] = (pkg, e)
                    by_ti[(e.type_id, e.instance_id)] = (pkg, e)
        except Exception:
            continue
    return by_tgi, by_ti


def resolve_entry(
    typ: int,
    grp: int,
    inst: int,
    cc_tgi: Dict,
    cc_ti: Dict,
    base_tgi: Dict,
    base_ti: Dict,
):
    for d, k in (
        (cc_tgi, (typ, grp, inst)),
        (cc_ti, (typ, inst)),
        (base_tgi, (typ, grp, inst)),
        (base_ti, (typ, inst)),
    ):
        if k in d:
            return d[k]
    return None


def safe_decode_rle(buf: bytes) -> Optional[np.ndarray]:
    try:
        arr = decode_rle2_rgba(buf)
        if arr is not None and arr.size > 0:
            return arr
    except Exception:
        pass
    return None


def ensure_size(rgba: np.ndarray, size: Tuple[int, int]) -> np.ndarray:
    h, w = rgba.shape[:2]
    tw, th = size
    if w == tw and h == th:
        return rgba
    return np.array(Image.fromarray(rgba, "RGBA").resize((tw, th), Image.Resampling.LANCZOS), dtype=np.uint8)


def blend_face_overlay(base: np.ndarray, overlay: np.ndarray) -> np.ndarray:
    """
    Properly apply a Sims 4 face/makeup RLE2 overlay over the skin atlas:
    - Colored makeup (lipstick, blush, eyeliner, eyeshadow) -> straight-alpha composite.
    - Broad monochrome/greyscale RLE2 overlays (luminosity/skin-detail masks like CC
      face-masks meant to be tinted by the Sim's skin tone in-game) -> multiply/shading
      blend weighted by alpha so pore/contour detail is kept without turning the face grey.
    """
    ov = ensure_size(overlay, (base.shape[1], base.shape[0]))
    opaque = ov[:, :, 3] > 64
    frac = float(opaque.mean())
    if frac > 0.03:
        rgb = ov[opaque, :3].astype(np.float32)
        chroma = float(np.mean(np.max(rgb, axis=1) - np.min(rgb, axis=1)))
        mean_lum = float(np.mean(rgb))
        # Broad bright/neutral monochrome mask (e.g. Sims4Imagination bt=38 rgb=[206,206,206])
        if chroma < 10.0 and mean_lum > 110.0:
            src_a = (ov[:, :, 3:4].astype(np.float32) / 255.0)
            lum = (ov[:, :, :3].astype(np.float32).mean(axis=2, keepdims=True)) / max(mean_lum, 1.0)
            # Soft shading modulation around 1.0 so real skin tone is preserved while keeping RLE2 detail
            factor = np.clip(1.0 + (lum - 1.0) * 0.85, 0.45, 1.25)
            base_rgb = base[:, :, :3].astype(np.float32)
            out_rgb = base_rgb * (1.0 - src_a + src_a * factor)
            res = base.copy()
            res[:, :, :3] = np.clip(out_rgb, 0, 255).astype(np.uint8)
            return res
    return composite_rgba(base, ov)


def build_celebrity_glb(
    archive_path: Path,
    out_glb: Path,
    base: BaseGameIndex,
    rig: Sims4Rig,
    std_casps: Dict[str, bytes],
    std_by_tgi: Dict,
    std_by_ti: Dict,
) -> Dict:
    with tempfile.TemporaryDirectory() as td:
        hb_bytes, cc_pkgs = extract_archive_contents(archive_path, Path(td))
        if not hb_bytes:
            raise RuntimeError("Aucun .householdbinary trouvé dans l'archive")

        parts = parse_household_everyday_parts(hb_bytes)
        if not parts:
            raise RuntimeError("Aucune tenue trouvée dans le protobuf .householdbinary")

        cc_tgi, cc_ti = index_cc_packages(cc_pkgs)
        cc_pkg_cache: Dict[Path, DBPFArchive] = {}

        def load_loc(loc) -> bytes:
            pkg_path = loc[0]
            cache = cc_pkg_cache if pkg_path in {p for p in cc_pkgs} else base.pkg_cache
            return read_from(cache, loc)

        def load_casp_buf(inst: int) -> Tuple[Optional[bytes], str]:
            if (TYPE_CASP, inst) in cc_ti:
                return load_loc(cc_ti[(TYPE_CASP, inst)]), "cc"
            if (TYPE_CASP, inst) in base.by_ti:
                return load_loc(base.by_ti[(TYPE_CASP, inst)]), "base"
            return None, "missing"

        def load_geoms_from_casp(buf: bytes) -> List[GeomMesh]:
            lods = parse_casp_lod_tgis(buf)
            tgis = lods.get(0, []) if lods else read_casp_tgis(buf)
            out: List[GeomMesh] = []
            for inst, grp, typ in tgis:
                if typ != TYPE_GEOM:
                    continue
                loc = resolve_entry(typ, grp, inst, cc_tgi, cc_ti, base.by_tgi, base.by_ti)
                if not loc:
                    continue
                try:
                    out.append(parse_geom_skinned(load_loc(loc), rig))
                except Exception:
                    continue
            return out

        def load_rle_from_casp(buf: bytes) -> Optional[np.ndarray]:
            for inst, grp, typ in read_casp_tgis(buf):
                if typ != TYPE_RLE2:
                    continue
                loc = resolve_entry(typ, grp, inst, cc_tgi, cc_ti, base.by_tgi, base.by_ti)
                if not loc:
                    continue
                img = safe_decode_rle(load_loc(loc))
                if img is not None:
                    return img
            return None

        try:
            by_bt: Dict[int, List[int]] = {}
            for bt, pid in parts:
                by_bt.setdefault(bt, []).append(pid)

            matched_cc = 0
            matched_base = 0
            missing = 0

            def get_part_geoms_and_tex(bt: int, fallback_key: Optional[str]) -> Tuple[List[GeomMesh], Optional[np.ndarray], str]:
                nonlocal matched_cc, matched_base, missing
                pids = by_bt.get(bt, [])
                for pid in pids:
                    buf, src = load_casp_buf(pid)
                    if buf is not None:
                        geoms = load_geoms_from_casp(buf)
                        tex = load_rle_from_casp(buf)
                        if geoms:
                            if src == "cc":
                                matched_cc += 1
                            else:
                                matched_base += 1
                            return geoms, tex, src
                        else:
                            missing += 1
                    else:
                        missing += 1
                if fallback_key and fallback_key in std_casps:
                    sbuf = std_casps[fallback_key]
                    lods = parse_casp_lod_tgis(sbuf)
                    tgis = lods.get(0, []) if lods else read_casp_tgis(sbuf)
                    geoms: List[GeomMesh] = []
                    tex: Optional[np.ndarray] = None
                    for inst, grp, typ in tgis:
                        loc = std_by_tgi.get((typ, grp, inst)) or std_by_ti.get((typ, inst))
                        if not loc:
                            continue
                        if typ == TYPE_GEOM:
                            try:
                                geoms.append(parse_geom_skinned(read_from(base.pkg_cache, loc), rig))
                            except Exception:
                                pass
                    for inst, grp, typ in read_casp_tgis(sbuf):
                        if typ == TYPE_RLE2:
                            loc = std_by_tgi.get((typ, grp, inst)) or std_by_ti.get((typ, inst))
                            if loc:
                                tex = safe_decode_rle(read_from(base.pkg_cache, loc))
                                if tex is not None:
                                    break
                    return geoms, tex, "fallback"
                return [], None, "missing"

            # Resolve body parts (prefer full body if present, else top + bottom)
            head_geoms, head_tex, _ = get_part_geoms_and_tex(BT_HEAD, "head")
            full_geoms, full_tex, _ = get_part_geoms_and_tex(BT_FULL_BODY, None)
            if full_geoms:
                garment_geoms = full_geoms
                garment_texs = [full_tex] if full_tex is not None else []
            else:
                top_geoms, top_tex, _ = get_part_geoms_and_tex(BT_TOP, "top")
                bot_geoms, bot_tex, _ = get_part_geoms_and_tex(BT_BOTTOM, "bottom")
                garment_geoms = [*top_geoms, *bot_geoms]
                garment_texs = [t for t in (top_tex, bot_tex) if t is not None]

            shoes_geoms, shoes_tex, _ = get_part_geoms_and_tex(BT_SHOES, "shoes")
            hair_geoms, hair_tex, _ = get_part_geoms_and_tex(BT_HAIR, "hair")

            # Composite body atlas (1024x2048) using real Sims 4 female skin tone & anatomy shading
            # to replace the base-game baked modesty bra/underwear on torso & thighs.
            if head_tex is not None:
                base_head = ensure_size(head_tex, (1024, 2048))
                atlas = apply_female_skin_atlas(base_head, base.install, fit_opacity=0.0)
            else:
                atlas = np.full((2048, 1024, 4), [216, 176, 152, 255], dtype=np.uint8)
            # Eyes + makeup layers (colored alpha composite or luminosity shading for greyscale RLE2 masks)
            for bt_m in (BT_EYE_COLOR, *BT_MAKEUP_FACE):
                for pid in by_bt.get(bt_m, []):
                    mbuf, _ = load_casp_buf(pid)
                    if mbuf is not None:
                        mtex = load_rle_from_casp(mbuf)
                        if mtex is not None:
                            atlas = blend_face_overlay(atlas, mtex)
            for gtex in garment_texs:
                atlas = composite_rgba(atlas, ensure_size(gtex, (1024, 2048)))
            if shoes_tex is not None:
                atlas = composite_rgba(atlas, ensure_size(shoes_tex, (1024, 2048)))

            # Build material 0 (body/garments/shoes) and material 1 (hair)
            images_png = [rgba_to_png_bytes(atlas)]
            materials_spec = [
                {
                    "name": "Body",
                    "pbrMetallicRoughness": {
                        "baseColorTexture": {"index": 0},
                        "roughnessFactor": 0.62,
                        "metallicFactor": 0.0,
                    },
                }
            ]
            hair_mat_idx = 0
            if hair_tex is not None:
                images_png.append(rgba_to_png_bytes(hair_tex))
                materials_spec.append(
                    {
                        "name": "Hair",
                        "pbrMetallicRoughness": {
                            "baseColorTexture": {"index": 1},
                            "roughnessFactor": 0.55,
                            "metallicFactor": 0.0,
                        },
                        "alphaMode": "MASK",
                        "alphaCutoff": 0.35,
                        "doubleSided": True,
                    }
                )
                hair_mat_idx = 1

            primitives: List[Tuple[str, GeomMesh, int]] = []
            for i, g in enumerate(head_geoms):
                primitives.append((f"head_{i}", g, 0))
            for i, g in enumerate(garment_geoms):
                primitives.append((f"body_{i}", enhance_breast_rig_weights(g, rig), 0))
            for i, g in enumerate(shoes_geoms):
                primitives.append((f"shoes_{i}", g, 0))
            for i, g in enumerate(hair_geoms):
                primitives.append((f"hair_{i}", g, hair_mat_idx))

            if not primitives:
                raise RuntimeError("Aucun maillage GEOM exploitable trouvé")

            # Smooth normals across body seams (head + body + shoes)
            primitives = weld_body_normals(primitives)

            out_glb.parent.mkdir(parents=True, exist_ok=True)
            size = write_real_sim_glb(out_glb, rig, primitives, materials_spec, images_png, rig_scale=1.0)
            return {
                "sizeBytes": size,
                "ccMatched": matched_cc,
                "baseMatched": matched_base,
                "missing": missing,
                "primitives": len(primitives),
            }
        finally:
            for arc in cc_pkg_cache.values():
                arc.__exit__(None, None, None)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0, help="Max celebrities to convert (0 = all)")
    ap.add_argument("--only", nargs="*", default=[], help="Specific celebrity IDs to convert")
    args = ap.parse_args()

    install, _ = discover_sims4_dir()
    if install is None:
        raise RuntimeError("Installation locale des Sims 4 introuvable")

    data = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    targets = [
        it for it in data["items"]
        if it["format"] in ("sims4_full", "sims4_tray_only")
        and (not args.only or it["id"] in args.only)
    ]
    if args.limit > 0:
        targets = targets[: args.limit]
    if not targets:
        print("Aucune cible à convertir.")
        return 0

    print(f"[init] Collecting standard base-game fallback parts for {len(targets)} target(s)...")
    std_casps, std_by_tgi, std_by_ti, rig = collect_cas_resources(install, list(STANDARD_CAS_PARTS.values()))
    # Map logical key -> raw CASP buffer
    std_by_key = {k: std_casps[v] for k, v in STANDARD_CAS_PARTS.items() if v in std_casps}
    base = BaseGameIndex(install)
    # Seed base.pkg_cache from standard fallback lookups
    try:
        ok = 0
        fail = 0
        for it in targets:
            archive_path = ROOT / it["relativePath"]
            out_glb = MODELS_DIR / f"{it['id']}.glb"
            try:
                res = build_celebrity_glb(archive_path, out_glb, base, rig, std_by_key, std_by_tgi, std_by_ti)
                it["glbUrl"] = f"/celebrities/models/{it['id']}.glb"
                it["ccMatched"] = res["ccMatched"]
                it["baseMatched"] = res["baseMatched"]
                it["ccMissing"] = res["missing"]
                it.pop("glbError", None)
                ok += 1
                print(
                    f"[OK] {it['id']:24s} -> {res['sizeBytes']/1024/1024:5.2f} MB "
                    f"(prims={res['primitives']}, cc={res['ccMatched']}, base={res['baseMatched']}, miss={res['missing']})"
                )
            except Exception as e:
                fail += 1
                it["glbError"] = str(e)[:180]
                print(f"[ERR] {it['id']:24s}: {e}")
    finally:
        base.close()

    MANIFEST_PATH.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nDone: {ok} converted, {fail} failed. Updated {MANIFEST_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
