#!/usr/bin/env python3
"""Batch-assemble Rosanna, Delphina, Cha, Sabira, Sara, and Helena from local Sims 4 CAS resources."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from build_sims4_clothing_index import parse_casp_lod_tgis
from character_tattoos import apply_character_tattoos, shape_character_body, shape_character_face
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
from sims4_formats import DBPFArchive, discover_sims4_dir
from sims4_face_sculpt import sculpt_face
from sims4_textures import FEMALE_FIT_DETAIL, FEMALE_NEUTRAL_DETAIL, FEMALE_SKIN, TEETH_CAS_PART, TEETH_MATERIAL, skin_atlas

ROOT = SCRIPT_DIR.parent.parent
PRESETS_DIR = ROOT / 'src/features/sims4-comparison'
OUT_DIR = ROOT / 'public/models'

CHARACTER_PRESETS = {
    'rosanna': ('sims4RosannaPreset.json', 'sims4_rosanna.glb'),
    'delphina': ('sims4DelphinaPreset.json', 'sims4_delphina.glb'),
    'cha': ('sims4ChaPreset.json', 'sims4_cha.glb'),
    'sabira': ('sims4SabiraPreset.json', 'sims4_sabira.glb'),
    'sara': ('sims4SaraPreset.json', 'sims4_sara.glb'),
    'helena': ('sims4HelenaPreset.json', 'sims4_helena.glb'),
    'inyeong': ('sims4InyeongPreset.json', 'sims4_inyeong.glb'),
    'angelina': ('sims4AngelinaPreset.json', 'sims4_angelina.glb'),
    'sandra': ('sims4SandraPreset.json', 'sims4_sandra.glb'),
    'safa': ('sims4SafaPreset.json', 'sims4_safa.glb'),
    'rajaa': ('sims4RajaaPreset.json', 'sims4_rajaa.glb'),
    'lgbta': ('sims4LgbtaPreset.json', 'sims4_lgbta.glb'),
    'romana': ('sims4RomanaPreset.json', 'sims4_romana.glb'),
    'mariea': ('sims4MarieaPreset.json', 'sims4_mariea.glb'),
    'jennya': ('sims4JennyaPreset.json', 'sims4_jennya.glb'),
    'coralia': ('sims4CoraliaPreset.json', 'sims4_coralia.glb'),
    'julia': ('sims4JuliaPreset.json', 'sims4_julia.glb'),
}


def tint_rgba(rgba: np.ndarray, rgb: List[int]) -> np.ndarray:
    """Multiply RGB channels by a normalized target color while preserving shading and alpha."""
    out = rgba.copy()
    factor = np.array(rgb, dtype=np.float32) / 255.0
    out[:, :, :3] = np.clip(out[:, :, :3].astype(np.float32) * factor[None, None, :], 0, 255).astype(np.uint8)
    return out


def customize_top(texture, preset):
    if 'topTint' in preset:
        texture = tint_rgba(texture, preset['topTint'])
    if 'topPrint' in preset:
        height, width = texture.shape[:2]
        with Image.open(SCRIPT_DIR / preset['topPrint']) as print_atlas:
            ink = np.asarray(print_atlas.convert('RGBA').resize((width, height), Image.Resampling.LANCZOS))
        texture = composite_rgba(texture, ink)
    return texture


def hair_variants(preset, out_path):
    yield preset, out_path
    if 'alternateHair' in preset:
        yield {**preset, 'hair': preset['alternateHair']}, out_path.with_stem(out_path.stem + '_hair2')


def export_sim_from_preset(
    preset: Dict,
    out_path: Path,
    install: Path,
    casps: Dict,
    by_tgi: Dict,
    by_ti: Dict,
    rig,
    pkg_cache: Dict[Path, DBPFArchive],
) -> Tuple[int, float]:
    """Build one Sims 4 female character GLB from an already-indexed CAS resource map."""
    morph_id = preset.get('morph', 'fit')
    morph_fn, rig_scale = MORPH_VARIANTS[morph_id]

    def load_tgi(tgi: Tuple[int, int, int]) -> bytes:
        inst, grp, typ = tgi
        loc = by_tgi.get((typ, grp, inst)) or by_ti.get((typ, inst))
        if loc is None:
            raise KeyError(f'Ressource Sims 4 introuvable : {typ:08x}:{grp:08x}:{inst:016x}')
        return read_from(pkg_cache, loc)

    def load_rle(name: str) -> np.ndarray:
        tgis = read_casp_tgis(casps[name.lower()])
        for tgi in tgis:
            if tgi[2] == TYPE_RLE2 and ((tgi[2], tgi[1], tgi[0]) in by_tgi or (tgi[2], tgi[0]) in by_ti):
                rgba = decode_rle2_rgba(load_tgi(tgi))
                if rgba is not None:
                    return rgba
        raise ValueError(f'Texture RLE2 illisible : {name}')

    def load_geoms(name: str, optional: bool = False):
        lods = parse_casp_lod_tgis(casps[name.lower()])
        if not lods or 0 not in lods:
            if optional:
                return []
            raise ValueError(f'LOD0 introuvable : {name}')
        return [parse_geom_skinned(load_tgi(tgi), rig) for tgi in lods[0] if tgi[2] == TYPE_GEOM]

    def tex_by_inst(inst: int) -> np.ndarray:
        loc = by_ti.get((TYPE_RLE2, inst))
        if loc is None:
            raise KeyError(f'Texture Sims 4 introuvable : {inst:016x}')
        rgba = decode_rle2_rgba(read_from(pkg_cache, loc))
        if rgba is None:
            raise ValueError(f'Texture RLE2 illisible : {inst:016x}')
        return rgba

    swatch = np.array(preset['skinSwatch'], dtype=np.float32) / 255.0 if 'skinSwatch' in preset else None
    fit = tex_by_inst(FEMALE_FIT_DETAIL) if morph_id in ('fit', 'slim_athletic') else None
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

    tattoo_style: Optional[str] = preset.get('tattoos')
    if tattoo_style:
        body_tex = apply_character_tattoos(body_tex, tattoo_style)

    shoes_tex = load_rle(preset['shoes'])
    body_overlays = [shoes_tex]
    if 'fullBody' in preset:
        body_overlays.append(load_rle(preset['fullBody']))
    else:
        bottom_tex = load_rle(preset['bottom'])
        if 'bottomTint' in preset:
            bottom_tex = tint_rgba(bottom_tex, preset['bottomTint'])
        top_tex = customize_top(load_rle(preset['top']), preset)
        body_overlays.extend((bottom_tex, top_tex))
    for overlay in body_overlays:
        body_tex = composite_rgba(body_tex, overlay)

    hair_tex = load_rle(preset['hair'])

    head_geoms = load_geoms('yfHead')
    if 'faceStyle' in preset and head_geoms:
        head_geoms = [shape_character_face(g, preset['faceStyle']) for g in head_geoms]
    shoes_geoms = load_geoms(preset['shoes'])
    boot_top = max(float(g.positions[:, 1].max()) for g in shoes_geoms)
    all_hair_geoms = load_geoms(preset['hair'])
    hair_variant = preset.get('hairVariant', 'full')
    if hair_variant == 'hat_low' and len(all_hair_geoms) > 1:
        hair_geoms = [min(all_hair_geoms, key=lambda g: float(g.positions[:, 1].max()))]
    elif hair_variant == 'hat_high' and len(all_hair_geoms) >= 3:
        hair_geoms = [sorted(all_hair_geoms, key=lambda g: float(g.positions[:, 1].max()))[1]]
    elif hair_variant == 'full':
        hair_geoms = [max(all_hair_geoms, key=lambda g: len(g.positions))]
    else:
        raise ValueError(f'Variante de coiffure invalide : {hair_variant}')

    primitives: List[Tuple[str, object, int]] = [('Head', g, 0) for g in head_geoms]
    body_style: Optional[str] = preset.get('bodyStyle')
    if 'fullBody' in preset:
        fb_geoms = [
            enhance_breast_rig_weights(g, rig)
            for g in load_geoms(preset['fullBody'])
            if float(g.positions[:, 1].max()) > boot_top
        ]
        for geom in fb_geoms:
            geom = morph_fn(geom, rig) if morph_fn else geom
            primitives.append(('FullBody', shape_character_body(geom, body_style) if body_style else geom, 0))
    else:
        top_geoms = [enhance_breast_rig_weights(g, rig) for g in load_geoms(preset['top'])]
        bottom_geoms = [g for g in load_geoms(preset['bottom']) if float(g.positions[:, 1].max()) > boot_top]
        for label, meshes in (('Top', top_geoms), ('Bottom', bottom_geoms)):
            for geom in meshes:
                geom = morph_fn(geom, rig) if morph_fn else geom
                primitives.append((label, shape_character_body(geom, body_style) if body_style else geom, 0))
    for geom in shoes_geoms:
        geom = morph_fn(geom, rig) if morph_fn else geom
        primitives.append(('Shoes', shape_character_body(geom, body_style) if body_style else geom, 0))
    if morph_fn is not None:
        primitives = weld_body_normals(primitives)
    for geom in hair_geoms:
        primitives.append(('Hair', geom, 1))

    images = [body_tex, hair_tex]
    materials = list(DEFAULT_MATERIALS_SPEC)
    acc_tints = preset.get('accessoryTints', {})
    for acc_name in preset.get('accessories', []):
        acc_tex = load_rle(acc_name)
        if acc_name in acc_tints:
            acc_tex = tint_rgba(acc_tex, acc_tints[acc_name])
        acc_geoms = load_geoms(acc_name, optional=True)
        if not acc_geoms:
            body_tex = composite_rgba(body_tex, acc_tex)
            images[0] = body_tex
            continue
        mat_idx = len(materials)
        images.append(acc_tex)
        is_glasses = 'glasses' in acc_name.lower()
        materials.append({
            'name': f'{out_path.stem} · {acc_name}',
            'alphaMode': 'BLEND' if is_glasses else 'MASK',
            **({'alphaCutoff': 0.4} if not is_glasses else {}),
            'doubleSided': True,
            'pbrMetallicRoughness': {
                'baseColorTexture': {'index': len(images) - 1},
                'roughnessFactor': 0.35 if is_glasses else 0.52,
                'metallicFactor': 0.1 if is_glasses else 0.0,
            },
        })
        for geom in acc_geoms:
            primitives.append((acc_name, geom, mat_idx))

    materials.append(TEETH_MATERIAL)
    teeth_mat_idx = len(materials) - 1
    for geom in load_geoms(TEETH_CAS_PART):
        primitives.append(('Teeth', geom, teeth_mat_idx))

    if 'faceSculpt' in preset:
        primitives = sculpt_face(primitives, rig, preset['faceSculpt'])

    head_max_y = max(float(geom.positions[:, 1].max()) for name, geom, _ in primitives if name == 'Head') * rig_scale
    max_y = max(float(geom.positions[:, 1].max()) for _, geom, _ in primitives) * rig_scale
    if preset.get('heightFromHead'):
        max_y = head_max_y
    body_max_dim = 4096 if tattoo_style else 2048
    size = write_real_sim_glb(
        out_path,
        rig,
        primitives,
        materials,
        [rgba_to_png_bytes(img, max_dim=body_max_dim if i == 0 else 1024) for i, img in enumerate(images)],
        rig_scale=rig_scale,
    )
    return size, max_y


def main() -> int:
    install, _ = discover_sims4_dir()
    if install is None:
        raise RuntimeError('Installation des Sims 4 introuvable')

    targets = [arg for arg in sys.argv[1:] if arg in CHARACTER_PRESETS] or list(CHARACTER_PRESETS)
    presets = {
        cid: json.loads((PRESETS_DIR / CHARACTER_PRESETS[cid][0]).read_text(encoding='utf-8'))
        for cid in targets
    }
    exports = [
        variant for cid, preset in presets.items()
        for variant in hair_variants(preset, OUT_DIR / CHARACTER_PRESETS[cid][1])
    ]
    all_parts = ['yfHead', TEETH_CAS_PART]
    for p, _ in exports:
        garments = [p['fullBody']] if 'fullBody' in p else [p['top'], p['bottom']]
        all_parts.extend([*garments, p['shoes'], p['hair'], *p.get('accessories', []), *p.get('makeup', [])])
    all_parts = list(dict.fromkeys(all_parts))

    casps, by_tgi, by_ti, rig = collect_cas_resources(install, all_parts)
    pkg_cache: Dict[Path, DBPFArchive] = {}
    try:
        for preset, out_path in exports:
            size, max_y = export_sim_from_preset(preset, out_path, install, casps, by_tgi, by_ti, rig, pkg_cache)
            print(f'{out_path} ({size / 1024:.1f} KiB, max_y={max_y * 100:.2f} cm)')
    finally:
        for arc in pkg_cache.values():
            arc.__exit__(None, None, None)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
