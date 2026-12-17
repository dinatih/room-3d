#!/usr/bin/env python3
"""Assemble the Marissa Sim preset from local Sims 4 CAS resources + tattoos and piercings."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Dict, List, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from build_sims4_clothing_index import parse_casp_lod_tgis
from extract_sims4_real_sim import (
    DEFAULT_MATERIALS_SPEC,
    MORPH_VARIANTS,
    TYPE_GEOM,
    TYPE_RLE2,
    collect_cas_resources,
    composite_rgba,
    decode_rle2_rgba,
    enhance_breast_rig_weights,
    parse_geom_skinned,
    read_casp_tgis,
    read_from,
    rgba_to_png_bytes,
    weld_body_normals,
    write_real_sim_glb,
)
from marissa_tattoos import apply_marissa_tattoos, make_cupid_piercing_geom
from sims4_face_sculpt import sculpt_face
from build_sims4_characters import hair_variants
from sims4_formats import DBPFArchive, discover_sims4_dir
from sims4_textures import FEMALE_FIT_DETAIL, FEMALE_NEUTRAL_DETAIL, FEMALE_SKIN, TEETH_CAS_PART, TEETH_MATERIAL, skin_atlas
import numpy as np

ROOT = SCRIPT_DIR.parent.parent
PRESET = ROOT / 'src/features/sims4-comparison/sims4MarissaPreset.json'
OUT_PATH = ROOT / 'public/models/sims4_marissa.glb'


def export_marissa_sim(preset: Dict, out_path: Path, install: Path) -> Tuple[int, float]:
    """Build Marissa Sim GLB from Sims 4 CAS parts, then apply her tattoos and Cupid's bow piercing."""
    part_names = [
        'yfHead',
        TEETH_CAS_PART,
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

        def tex_by_inst(inst: int):
            loc = by_ti.get((TYPE_RLE2, inst))
            if loc is None:
                raise KeyError(f'Texture Sims 4 introuvable : {inst:016x}')
            rgba = decode_rle2_rgba(read_from(pkg_cache, loc))
            if rgba is None:
                raise ValueError(f'Texture RLE2 illisible : {inst:016x}')
            return rgba

        swatch = np.array(preset['skinSwatch'], dtype=np.float32) / 255.0 if 'skinSwatch' in preset else None
        fit = tex_by_inst(FEMALE_FIT_DETAIL) if morph_id == 'fit' else None
        body_tex = skin_atlas(
            load_rle('yfHead'),
            tex_by_inst(FEMALE_SKIN),
            tex_by_inst(FEMALE_NEUTRAL_DETAIL),
            fit,
            swatch=swatch,
            fit_opacity=0.35,
        )
        for makeup_name in preset.get('makeup', []):
            body_tex = composite_rgba(body_tex, load_rle(makeup_name))

        # Apply Marissa's tattoos onto the skin before compositing clothing.
        body_tex = apply_marissa_tattoos(body_tex)

        shoes_tex = load_rle(preset['shoes'])
        bottom_tex = load_rle(preset['bottom'])
        top_tex = load_rle(preset['top'])
        for overlay in (shoes_tex, top_tex, bottom_tex):
            body_tex = composite_rgba(body_tex, overlay)

        hair_tex = load_rle(preset['hair'])

        head_geoms = load_geoms('yfHead')
        top_geoms = [enhance_breast_rig_weights(g, rig) for g in load_geoms(preset['top'])]
        shoes_geoms = load_geoms(preset['shoes'])
        boot_top = max(float(g.positions[:, 1].max()) for g in shoes_geoms)
        bottom_geoms = [g for g in load_geoms(preset['bottom']) if float(g.positions[:, 1].max()) > boot_top]
        hair_geoms = [max(load_geoms(preset['hair']), key=lambda g: len(g.positions))]

        primitives: List[Tuple[str, object, int]] = [('Head', g, 0) for g in head_geoms]
        for label, meshes in (('Top', top_geoms), ('Bottom', bottom_geoms), ('Shoes', shoes_geoms)):
            for geom in meshes:
                primitives.append((label, morph_fn(geom, rig) if morph_fn else geom, 0))
        if morph_fn is not None:
            primitives = weld_body_normals(primitives)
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
                'name': f'Marissa Sim · {acc_name}',
                'alphaMode': 'MASK',
                'alphaCutoff': 0.4,
                'doubleSided': True,
                'pbrMetallicRoughness': {
                    'baseColorTexture': {'index': len(images) - 1},
                    'roughnessFactor': 0.25 if 'silver' in acc_name.lower() else 0.52,
                    'metallicFactor': 0.85 if 'silver' in acc_name.lower() else 0.0,
                },
            })
            apply_morph = morph_fn is not None and 'wrist' in acc_name.lower()
            for geom in acc_geoms:
                primitives.append((acc_name, morph_fn(geom, rig) if apply_morph else geom, mat_idx))

        cupid_geom, cupid_mat = make_cupid_piercing_geom(rig)
        cupid_mat_idx = len(materials)
        materials.append(cupid_mat)
        primitives.append(('MarissaCupidPiercing', cupid_geom, cupid_mat_idx))

        materials.append(TEETH_MATERIAL)
        teeth_mat_idx = len(materials) - 1
        for geom in load_geoms(TEETH_CAS_PART):
            primitives.append(('Teeth', geom, teeth_mat_idx))

        if 'faceSculpt' in preset:
            primitives = sculpt_face(primitives, rig, preset['faceSculpt'])

        max_y = max(float(geom.positions[:, 1].max()) for _, geom, _ in primitives) * rig_scale
        size = write_real_sim_glb(
            out_path,
            rig,
            primitives,
            materials,
            [rgba_to_png_bytes(img, max_dim=4096 if i == 0 else 1024) for i, img in enumerate(images)],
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
    for variant, out_path in hair_variants(preset, OUT_PATH):
        size, max_y = export_marissa_sim(variant, out_path, install)
        print(f'{out_path} ({size / 1024:.1f} KiB, max_y={max_y * 100:.2f} cm)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
