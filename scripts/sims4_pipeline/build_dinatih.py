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
from sims4_textures import composite_rgba, decode_rle2_rgba, rgba_to_png_bytes

ROOT = Path(__file__).resolve().parents[2]
PRESET = ROOT / 'src/features/sims4-comparison/sims4DinatihPreset.json'
OUT = ROOT / 'public/models/dinatih.glb'

# Base-game warm TONE 0x2F6A, plus male young-adult neutral and muscular overlays.
WARM_SKIN = 0x9DAE380C85D28E27
WARM_SKIN_SWATCH = np.array([154, 108, 90], dtype=np.float32) / 255
NEUTRAL_DETAIL = 0x58F8275474E1AE00
FIT_DETAIL = 0xF5A23C00099ADF1C
# Base-game light-warm TONE 0x2F5A and female young-adult neutral/muscular overlays.
FEMALE_SKIN = 0xF4350416521A932F
FEMALE_NEUTRAL_DETAIL = 0x59093C1074E2C911
FEMALE_FIT_DETAIL = 0x3A8BC2ABBFEA0DCF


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


def skin_atlas(base, tone, neutral, fit=None, swatch=WARM_SKIN_SWATCH, body_only=False, fit_opacity=.64):
    """Replace the default head atlas's baked underwear with bare TONE skin and detail shading."""
    # The skin swatch is linear. The GLB base color atlas is sRGB.
    linear = tone[:, :, :3].astype(np.float32) / 255
    color = np.where(linear <= .0031308, linear * 12.92, 1.055 * linear**(1/2.4) - .055)
    torso_sample = color[color.shape[0]*3//5, color.shape[1]//5]
    if swatch is None:
        # Match the base head texture's clean torso tone, compensating for the .92 body shading factor.
        swatch = base[base.shape[0]*5//8, base.shape[1]//8, :3].astype(np.float32) / (255 * .92)
    color *= swatch / torso_sample
    if fit is not None:
        fit = fit.copy()
        fit[:, :, 3] = fit[:, :, 3] * fit_opacity
        details = composite_rgba(neutral, fit)
    else:
        details = neutral
    brightness = np.mean(details[:, :, :3], axis=2, keepdims=True) / 255
    weight = details[:, :, 3:4].astype(np.float32) / 255
    # Keep the CAS face shading. The skin detail atlas supplies the body's shading,
    # since the default head texture has underwear painted onto the upper thighs.
    original = base[:, :, :3].astype(np.float32)
    light = original @ np.array([.2126, .7152, .0722], dtype=np.float32)
    face_shading = .60 + .32 * light[:, :, None] / 156
    face_shading[light.shape[0]//2:] = .92
    detail_shading = 1 + (brightness - .73) * .65 * weight
    skin = color * face_shading * detail_shading
    # The atlas reserves separate, untinted islands for eyes and the inside of the mouth.
    skin_mask = tone[:, :, 3] != 0
    height, width = skin_mask.shape
    if body_only:
        skin_mask[:height//2, :] = False
    else:
        skin_mask[:height//4, :] = False
        skin_mask[height//4:int(height*.300), :int(width*.098)] = False
        skin_mask[int(height*.307):int(height*.318), :int(width*.057)] = False
        y0, y1 = height // 4, int(height * .305)
        x0, x1 = int(width * .885), int(width * .943)
        # The mouth interior island sits above-right of a diagonal seam; an axis-aligned box clips the back of the scalp.
        v_mouth, u_mouth = np.ogrid[y0:y1, x0:x1]
        skin_mask[y0:y1, x0:x1] &= (u_mouth / width - (4 / 3) * (v_mouth / height) < 0.510)
    result = base.copy()
    result[skin_mask, :3] = np.clip(skin[skin_mask] * 255, 0, 255).astype(np.uint8)
    return result


def build(install, preset, out):
    geometry_parts = {part: preset[part] for part in ('head', 'top', 'bottom', 'shoes')}
    visible_overlays = [preset[part] for part in ('hair', 'eyebrows', 'eyes', 'beard')]
    casps, by_tgi, by_ti, rig = collect_cas_resources(
        install, [*geometry_parts.values(), *visible_overlays],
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

    def texture(name):
        for tgi in read_casp_tgis(casp(name)):
            if tgi[2] == TYPE_RLE2 and (locator := resource(tgi)) is not None:
                return read_texture(locator, name)
        raise ValueError(f'Texture RLE2 absente de la pièce CAS : {name}')

    try:
        # The bald CAS part has a transparent overlay and uses the original scalp.
        atlas = skin_atlas(
            texture(preset['head']),
            read_texture(by_ti[TYPE_RLE2, WARM_SKIN], 'TONE 0x2F6A'),
            read_texture(by_ti[TYPE_RLE2, NEUTRAL_DETAIL], 'peau masculine neutre'),
            read_texture(by_ti[TYPE_RLE2, FIT_DETAIL], 'détails musculaires masculins'),
        )
        for name in [preset['bottom'], *visible_overlays]:
            atlas = composite_rgba(atlas, texture(name))

        primitives = []
        for part, name in geometry_parts.items():
            lods = parse_casp_lod_tgis(casp(name))
            if lods is None:
                raise ValueError(f'LOD0 absent de la pièce CAS : {name}')
            geoms = [parse_geom_skinned(read_from(archives, resource(tgi)), rig)
                     for tgi in lods[0] if tgi[2] == TYPE_GEOM]
            if not geoms:
                raise ValueError(f'Maillage absent de la pièce CAS : {name}')
            for geom in geoms:
                if part == 'head':
                    # The second mesh is the teeth and interior of the mouth.
                    geom = shape_face(geom) if geom is geoms[0] else geom
                else:
                    geom = shape_body(geom, rig)
                primitives.append((part, geom, 0))

        height = max(geom.positions[:, 1].max() for _, geom, _ in primitives)
        size = write_real_sim_glb(
            out, rig, primitives, DEFAULT_MATERIALS_SPEC[:1], [rgba_to_png_bytes(atlas, max_dim=2048)],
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
