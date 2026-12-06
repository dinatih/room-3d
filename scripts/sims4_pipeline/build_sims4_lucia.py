#!/usr/bin/env python3
"""Assemble the Lucia Sim preset from local Sims 4 CAS resources."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from build_sims4_clothing_index import TYPE_CASP, package_priority, parse_casp_lod_tgis
from extract_sims4_real_sim import (
    AURIG_INSTANCE,
    DEFAULT_MATERIALS_SPEC,
    MORPH_VARIANTS,
    TYPE_GEOM,
    TYPE_RIG,
    TYPE_RLE2,
    composite_rgba,
    decode_rle2_rgba,
    enhance_breast_rig_weights,
    parse_geom_skinned,
    read_casp_tgis,
    read_from,
    rgba_to_png_bytes,
    write_real_sim_glb,
)
from sims4_formats import DBPFArchive, discover_sims4_dir, parse_rig

ROOT = SCRIPT_DIR.parent.parent
PRESET = ROOT / 'src/features/sims4-comparison/sims4LuciaPreset.json'
OUT_PATH = ROOT / 'public/models/sims4_lucia.glb'


def collect_cas_resources(install: Path, names: Iterable[str]):
    """Scan Sims 4 packages in priority order and resolve requested CASPs, assets, and auRig."""
    want = {name.lower(): name for name in names}
    casps: Dict[str, bytes] = {}
    by_tgi: Dict[Tuple[int, int, int], Tuple[Path, object]] = {}
    by_ti: Dict[Tuple[int, int], Tuple[Path, object]] = {}
    rig_bytes: Optional[bytes] = None

    packages = sorted(
        install.rglob('*.package'),
        key=lambda p: package_priority(p.relative_to(install).as_posix()),
    )
    for pkg_path in packages:
        with DBPFArchive(pkg_path) as archive:
            for entry in archive.entries:
                if entry.type_id in (TYPE_GEOM, TYPE_RLE2):
                    loc = (pkg_path, entry)
                    by_tgi[(entry.type_id, entry.group_id, entry.instance_id)] = loc
                    by_ti[(entry.type_id, entry.instance_id)] = loc
                elif entry.type_id == TYPE_RIG and entry.instance_id == AURIG_INSTANCE:
                    rig_bytes = archive.read_entry(entry)
                elif entry.type_id == TYPE_CASP:
                    data = archive.read_entry(entry)
                    if len(data) < 16:
                        continue
                    nlen = data[12]
                    if nlen <= 2 or 13 + nlen > len(data):
                        continue
                    pname = data[13:13 + nlen].decode('utf-16-be', errors='ignore')
                    low = pname.lower()
                    if low in want:
                        casps[low] = data

    missing = [orig for low, orig in want.items() if low not in casps]
    if missing:
        raise RuntimeError(f'Pièces CAS Lucia introuvables : {", ".join(missing)}')
    if rig_bytes is None:
        raise RuntimeError('Squelette auRig introuvable dans Les Sims 4')
    return casps, by_tgi, by_ti, parse_rig(rig_bytes)


def export_lucia_sim(preset: Dict, out_path: Path, install: Path) -> Tuple[int, float]:
    """Build Lucia Sim GLB from Sims 4 CAS parts and return (bytes_written, max_height_m)."""
    part_names = [
        'yfHead',
        preset['top'],
        preset['bottom'],
        preset['shoes'],
        preset['hair'],
        *preset.get('accessories', []),
        *preset.get('makeup', []),
    ]
    casps, by_tgi, by_ti, rig = collect_cas_resources(install, part_names)
    morph_id = preset.get('morph', 'fit')
    if morph_id not in MORPH_VARIANTS:
        raise ValueError(f'Morphologie inconnue : {morph_id}')
    morph_fn, rig_scale = MORPH_VARIANTS[morph_id]

    pkg_cache: Dict[Path, DBPFArchive] = {}
    try:
        def load_tgi(tgi: Tuple[int, int, int]) -> bytes:
            inst, grp, typ = tgi
            loc = by_tgi.get((typ, grp, inst)) or by_ti.get((typ, inst))
            if loc is None:
                raise KeyError(f'Ressource Sims 4 introuvable : {typ:08x}:{grp:08x}:{inst:016x}')
            return read_from(pkg_cache, loc)

        def load_rle(name: str):
            tgis = read_casp_tgis(casps[name.lower()])
            for tgi in tgis:
                if tgi[2] == TYPE_RLE2 and ((tgi[2], tgi[1], tgi[0]) in by_tgi or (tgi[2], tgi[0]) in by_ti):
                    rgba = decode_rle2_rgba(load_tgi(tgi))
                    if rgba is not None:
                        return rgba
            raise ValueError(f'Texture RLE2 illisible : {name}')

        def load_geoms(name: str):
            lods = parse_casp_lod_tgis(casps[name.lower()])
            if not lods or 0 not in lods:
                raise ValueError(f'LOD0 introuvable : {name}')
            return [parse_geom_skinned(load_tgi(tgi), rig) for tgi in lods[0] if tgi[2] == TYPE_GEOM]

        body_tex = load_rle('yfHead')
        for makeup_name in preset.get('makeup', []):
            body_tex = composite_rgba(body_tex, load_rle(makeup_name))

        shoes_tex = load_rle(preset['shoes'])
        bottom_tex = load_rle(preset['bottom'])
        top_tex = load_rle(preset['top'])
        for overlay in (shoes_tex, bottom_tex, top_tex):
            body_tex = composite_rgba(body_tex, overlay)

        hair_tex = load_rle(preset['hair'])

        head_geoms = [max(load_geoms('yfHead'), key=lambda g: len(g.positions))]
        top_geoms = [enhance_breast_rig_weights(g, rig) for g in load_geoms(preset['top'])]
        shoes_geoms = load_geoms(preset['shoes'])
        boot_top = max(float(g.positions[:, 1].max()) for g in shoes_geoms)
        bottom_geoms = [g for g in load_geoms(preset['bottom']) if float(g.positions[:, 1].max()) > boot_top]
        hair_geoms = [max(load_geoms(preset['hair']), key=lambda g: len(g.positions))]

        primitives: List[Tuple[str, object, int]] = [('Head', g, 0) for g in head_geoms]
        for label, meshes in (('Top', top_geoms), ('Bottom', bottom_geoms), ('Shoes', shoes_geoms)):
            for geom in meshes:
                primitives.append((label, morph_fn(geom, rig) if morph_fn else geom, 0))
        for geom in hair_geoms:
            primitives.append(('Hair', geom, 1))

        images = [body_tex, hair_tex]
        materials = list(DEFAULT_MATERIALS_SPEC)
        for acc_name in preset.get('accessories', []):
            acc_tex = load_rle(acc_name)
            acc_geoms = load_geoms(acc_name)
            mat_idx = len(materials)
            images.append(acc_tex)
            materials.append({
                'name': f'Lucia Sim · {acc_name}',
                'alphaMode': 'MASK',
                'alphaCutoff': 0.4,
                'doubleSided': True,
                'pbrMetallicRoughness': {
                    'baseColorTexture': {'index': len(images) - 1},
                    'roughnessFactor': 0.52,
                    'metallicFactor': 0.12 if 'gold' in acc_name.lower() else 0.0,
                },
            })
            apply_morph = morph_fn is not None and 'wrist' in acc_name.lower()
            for geom in acc_geoms:
                primitives.append((acc_name, morph_fn(geom, rig) if apply_morph else geom, mat_idx))

        max_y = max(float(geom.positions[:, 1].max()) for _, geom, _ in primitives) * rig_scale
        size = write_real_sim_glb(
            out_path,
            rig,
            primitives,
            materials,
            [rgba_to_png_bytes(img, max_dim=1024) for img in images],
            rig_scale=rig_scale,
        )
        return size, max_y
    finally:
        for arc in pkg_cache.values():
            arc.__exit__(None, None, None)


def main() -> int:
    install, _ = discover_sims4_dir()
    if install is None:
        raise RuntimeError('Installation des Sims 4 introuvable')
    preset = json.loads(PRESET.read_text(encoding='utf-8'))
    size, max_y = export_lucia_sim(preset, OUT_PATH, install)
    print(f'{OUT_PATH} ({size / 1024:.1f} KiB, max_y={max_y * 100:.2f} cm)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
