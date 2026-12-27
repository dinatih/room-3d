#!/usr/bin/env python3
"""Assemble dinatih from local Sims 4 CAS resources and export an animated-rig GLB."""

from dataclasses import replace
import json
from pathlib import Path

import numpy as np

from build_sims4_clothing_index import parse_casp_lod_tgis
from extract_sims4_real_sim import (
    DEFAULT_MATERIALS_SPEC,
    TYPE_GEOM,
    TYPE_RLE2,
    _apply_limb_radial,
    _compute_body_masks,
    collect_cas_resources,
    parse_geom_skinned,
    read_casp_tgis,
    read_from,
    recompute_smooth_normals,
    write_real_sim_glb,
)
from sims4_formats import discover_sims4_dir
from sims4_textures import (
    FIT_DETAIL,
    NEUTRAL_DETAIL,
    TEETH_CAS_PART,
    TEETH_MATERIAL,
    WARM_SKIN,
    composite_rgba,
    decode_rle2_rgba,
    rgba_to_png_bytes,
    skin_atlas,
)

ROOT = Path(__file__).resolve().parents[2]
PRESET = ROOT / 'src/features/sims4-comparison/sims4DinatihPreset.json'
SLEEP_PRESET = ROOT / 'src/features/sims4-comparison/sims4DinatihSleepPreset.json'
DRESSED_PRESET = ROOT / 'src/features/sims4-comparison/sims4DinatihDressedPreset.json'
BATHING_PRESET = ROOT / 'src/features/sims4-comparison/sims4DinatihBathingPreset.json'
NUDE_PRESET = ROOT / 'src/features/sims4-comparison/sims4DinatihNudePreset.json'
OUT = ROOT / 'public/models/dinatih_underwear.glb'
SLEEP_OUT = ROOT / 'public/models/dinatih_sleep.glb'
DRESSED_OUT = ROOT / 'public/models/dinatih_everyday.glb'
BATHING_OUT = ROOT / 'public/models/dinatih_bathing.glb'
NUDE_OUT = ROOT / 'public/models/dinatih_nude.glb'


def tint_rgba_preserve_shading(rgba, hex_color):
    """Recolor an opaque/semi-opaque garment overlay while preserving fabric shading."""
    rgb = np.array([int(hex_color[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32) / 255.0
    out = rgba.astype(np.float32).copy()
    alpha = out[..., 3] > 0
    if not np.any(alpha):
        return rgba
    lum = (0.299 * out[..., 0] + 0.587 * out[..., 1] + 0.114 * out[..., 2]) / 255.0
    median_lum = float(np.median(lum[alpha])) or 0.5
    shade = np.clip(lum / median_lum, 0.35, 1.35)
    for c in range(3):
        out[..., c] = np.where(alpha, np.clip(rgb[c] * shade * 255.0, 0, 255), out[..., c])
    return out.astype(np.uint8)


def gauss(value, center, width):
    return np.exp(-((value - center) / width)**2)


def morphed(geom, positions):
    return replace(geom, positions=positions,
                   normals=recompute_smooth_normals(positions, geom.indices, geom.normals))


def shape_face(geom):
    x, y, z = geom.positions.T
    positions = geom.positions.copy()
    front = np.clip((z - .065) / .028, 0, 1)
    wings = gauss(y, 1.704, .015) * gauss(np.abs(x), .015, .020) * front
    positions[:, 0] += .37*x*wings
    positions[:, 2] -= .004 * gauss(x, 0, .020) * gauss(y, 1.709, .014) * front

    # Grow both lips around the closed mouth line, leaving the corners in place.
    lip_center = 1.674
    lips = gauss(x, 0, .026) * gauss(y, lip_center, .018) * front
    positions[:, 1] += .40*(y - lip_center)*lips
    positions[:, 2] += .004*lips
    return morphed(geom, positions)


def shape_body(geom, rig):
    x, y, z = geom.positions.T
    torso, arms, _ = _compute_body_masks(geom, rig)
    shoulders = gauss(y, 1.46, .11)
    waist = gauss(y, 1.19, .12)
    dx = x * (.09 * shoulders - .04 * waist) * torso
    dy = np.zeros_like(y)
    dz = z * (.06 * shoulders - .04 * waist) * torso
    thighs = .11 * gauss(y, .70, .17)
    calves = .10 * gauss(y, .38, .11)
    _apply_limb_radial(geom.positions, dx, dy, dz, thighs + calves, np.full_like(x, .08), arms)
    # The game's source normals are shared at the neck, waist and ankle cuts.
    return replace(geom, positions=geom.positions + np.column_stack((dx, dy, dz)))


def build(install, preset, out):
    geometry_parts = {part: preset[part] for part in ('head', 'top', 'bottom', 'shoes')}
    if 'hat' in preset:
        geometry_parts['hat'] = preset['hat']
    visible_overlays = [preset[part] for part in ('hair', 'eyebrows', 'eyes', 'beard')]
    casps, by_tgi, by_ti, rig = collect_cas_resources(
        install, [*geometry_parts.values(), *visible_overlays, TEETH_CAS_PART],
    )
    archives = {}

    def read_texture(locator, label):
        texture = decode_rle2_rgba(read_from(archives, locator))
        if texture is None:
            raise ValueError(f'Texture CAS illisible : {label}')
        return texture

    def resource(tgi):
        instance, group, kind = tgi
        return by_tgi.get((kind, group, instance)) or by_ti.get((kind, instance))

    def casp(name):
        return casps[name.lower()]

    def optional_texture(name):
        for tgi in read_casp_tgis(casp(name)):
            if tgi[2] == TYPE_RLE2 and (locator := resource(tgi)) is not None:
                return read_texture(locator, name)
        return None

    def texture(name):
        tex = optional_texture(name)
        if tex is None:
            raise ValueError(f'Texture RLE2 absente de la pièce CAS : {name}')
        return tex

    def load_geoms(name):
        lods = parse_casp_lod_tgis(casp(name))
        if lods is None:
            raise ValueError(f'LOD0 absent de la pièce CAS : {name}')
        geoms = [parse_geom_skinned(read_from(archives, resource(tgi)), rig)
                 for tgi in lods[0] if tgi[2] == TYPE_GEOM]
        if not geoms:
            raise ValueError(f'Maillage absent de la pièce CAS : {name}')
        return geoms

    try:
        # The bald CAS part has a transparent overlay and uses the original scalp.
        atlas = skin_atlas(
            texture(preset['head']),
            read_texture(by_ti[TYPE_RLE2, WARM_SKIN], 'TONE 0x2F6A'),
            read_texture(by_ti[TYPE_RLE2, NEUTRAL_DETAIL], 'peau masculine neutre'),
            read_texture(by_ti[TYPE_RLE2, FIT_DETAIL], 'détails musculaires masculins'),
        )
        for name in [preset['shoes'], preset['bottom'], preset['top'], *visible_overlays]:
            overlay = optional_texture(name)
            if overlay is not None:
                if name == preset['bottom'] and 'bottomTintHex' in preset:
                    overlay = tint_rgba_preserve_shading(overlay, preset['bottomTintHex'])
                atlas = composite_rgba(atlas, overlay)

        shoes_geoms = load_geoms(preset['shoes'])
        shoe_top = max(float(geom.positions[:, 1].max()) for geom in shoes_geoms)

        primitives = []
        materials = [*DEFAULT_MATERIALS_SPEC[:1], TEETH_MATERIAL]
        images = [rgba_to_png_bytes(atlas, max_dim=2048)]
        for part, name in geometry_parts.items():
            geoms = shoes_geoms if part == 'shoes' else load_geoms(name)
            if part == 'bottom':
                geoms = [geom for geom in geoms if float(geom.positions[:, 1].max()) > shoe_top]
            mat_index = 0
            if part == 'hat':
                hat_tex = optional_texture(name)
                if hat_tex is not None:
                    mat_index = len(materials)
                    materials.append({**DEFAULT_MATERIALS_SPEC[0], 'name': 'Sims4_Hat_Mat', 'pbrMetallicRoughness': {**DEFAULT_MATERIALS_SPEC[0]['pbrMetallicRoughness'], 'baseColorTexture': {'index': len(images)}}})
                    images.append(rgba_to_png_bytes(hat_tex, max_dim=1024))
            for geom in geoms:
                if part == 'head':
                    # The second mesh is the teeth and interior of the mouth.
                    geom = shape_face(geom) if geom is geoms[0] else geom
                elif part != 'hat':
                    geom = shape_body(geom, rig)
                primitives.append((part, geom, mat_index))

        for geom in load_geoms(TEETH_CAS_PART):
            primitives.append(('teeth', geom, 1))

        # Keep dinatih's preset stature irrespective of the selected hat.
        height = max(geom.positions[:, 1].max() for part, geom, _ in primitives if part == 'head')
        size = write_real_sim_glb(
            out, rig, primitives, materials, images,
            rig_scale=preset['heightCm'] / (100 * float(height)),
        )
        print(f'{out} ({size / 1024:.0f} Kio, {preset["heightCm"]} cm)')
    finally:
        for archive in archives.values():
            archive.__exit__(None, None, None)


if __name__ == '__main__':
    install, _ = discover_sims4_dir()
    if install is None:
        raise RuntimeError('Installation des Sims 4 introuvable')
    build(install, json.loads(PRESET.read_text(encoding='utf-8')), OUT)
    build(install, json.loads(SLEEP_PRESET.read_text(encoding='utf-8')), SLEEP_OUT)
    build(install, json.loads(DRESSED_PRESET.read_text(encoding='utf-8')), DRESSED_OUT)
    build(install, json.loads(BATHING_PRESET.read_text(encoding='utf-8')), BATHING_OUT)
    build(install, json.loads(NUDE_PRESET.read_text(encoding='utf-8')), NUDE_OUT)
