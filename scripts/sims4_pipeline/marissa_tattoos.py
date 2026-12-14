#!/usr/bin/env python3
"""Generate and apply Marissa's tattoos and Cupid's bow piercing onto Sims 4 female meshes."""

from __future__ import annotations

from functools import lru_cache
import math
from pathlib import Path
import sys
from typing import Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parent.parent
ASSETS_DIR = ROOT / 'src/features/scene/assets'
TATTOO_OVERLAY_PATH = SCRIPT_DIR / 'marissa_tattoos_uv.png'
FONT_PATH = '/usr/share/fonts/noto/NotoSerif-ExtraBold.ttf'

ATLAS_W = 1024
ATLAS_H = 2048
REF_W = 1024
REF_H = 2048
LARA_HEIGHT_CM = 173.4


def _ink_from_greyscale_image(path: Path, alpha_scale: float = 1.0, rgb: Tuple[int, int, int] = (9, 10, 12)) -> Image.Image:
    img = Image.open(path).convert('RGBA')
    arr = np.asarray(img).copy()
    grey = arr[:, :, :3].mean(axis=2)
    arr[:, :, 3] = np.clip(arr[:, :, 3].astype(np.float32) * (1.0 - grey / 255.0) * alpha_scale, 0, 255).astype(np.uint8)
    arr[:, :, 0] = rgb[0]
    arr[:, :, 1] = rgb[1]
    arr[:, :, 2] = rgb[2]
    return Image.fromarray(arr, mode='RGBA')


def _build_reference_canvas() -> np.ndarray:
    """Build Marissa's front/limb tattoo artwork in centimeter coordinates (10 px/cm, y=0 at bottom)."""
    canvas = Image.new('RGBA', (REF_W, REF_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    ink = (9, 10, 12, 248)

    def to_px(x_cm: float, y_cm: float) -> Tuple[float, float]:
        return 512.0 + x_cm * 10.0, 2048.0 - y_cm * 10.0

    def draw_text_lines(x_cm: float, y_cm: float, lines: list[str], size_cm: float) -> None:
        font = ImageFont.truetype(FONT_PATH, max(8, int(round(size_cm * 10.0))))
        for i, line in enumerate(lines):
            px, py = to_px(x_cm, y_cm - i * size_cm * 1.2)
            draw.text((px, py), line, fill=ink, font=font, anchor='ms')

    # Right thigh above knee band (x < 0 is anatomical right in Sims 4 & Three.js)
    draw_text_lines(-9.0, 83.0, ['Beauty', 'has', 'beauty', 'does'], 2.6)
    # Left shin
    draw_text_lines(7.3, 35.0, ['Destroy what', 'destroy you'], 1.4)

    # Diamond on lower abdomen
    diamond_pts = [(-3.0, 110.0), (0.0, 107.0), (3.0, 110.0), (1.7, 112.0), (-1.7, 112.0), (-3.0, 110.0)]
    draw.line([to_px(x, y) for x, y in diamond_pts], fill=ink, width=3)
    diamond_inner = [(-3.0, 110.0), (3.0, 110.0), (0.0, 107.0), (-1.7, 112.0), (1.7, 112.0), (0.0, 107.0)]
    draw.line([to_px(x, y) for x, y in diamond_inner], fill=ink, width=3)

    # Feathered wings beside diamond
    wings_img = _ink_from_greyscale_image(ASSETS_DIR / 'marissa-wings.png', alpha_scale=0.82, rgb=(30, 30, 30))
    wings_img = wings_img.crop((0, 0, wings_img.width, wings_img.height - 2))
    half = wings_img.width // 2
    left_w = wings_img.crop((0, 0, half, wings_img.height)).resize((100, 100), Image.Resampling.LANCZOS)
    right_w = wings_img.crop((half, 0, wings_img.width, wings_img.height)).resize((100, 100), Image.Resampling.LANCZOS)
    canvas.alpha_composite(left_w, (int(512 - 130), int(2048 - 1170)))
    canvas.alpha_composite(right_w, (int(512 + 30), int(2048 - 1170)))

    # Skull and roses on left hip/abdomen
    skull_img = _ink_from_greyscale_image(ASSETS_DIR / 'marissa-skull-roses.png', alpha_scale=1.0, rgb=(9, 10, 12))
    skull_img = skull_img.resize((130, 280), Image.Resampling.LANCZOS)
    canvas.alpha_composite(skull_img, (int(512 + 25), int(2048 - 890)))

    # Left foot anchor and rope
    for seg in (
        [(9.0, 8.0), (9.0, 2.0), (6.0, 4.0), (6.0, 5.0)],
        [(9.0, 2.0), (12.0, 4.0), (12.0, 5.0)],
        [(7.2, 6.0), (10.8, 6.0)],
    ):
        draw.line([to_px(x, y) for x, y in seg], fill=ink, width=4)
    cx, cy = to_px(9.0, 8.8)
    draw.ellipse((cx - 7.5, cy - 7.5, cx + 7.5, cy + 7.5), outline=ink, width=4)

    return np.asarray(canvas)


def _rasterize_marissa_uv_overlay() -> np.ndarray:
    """Bake Marissa's tattoos onto the Sims 4 female body UV atlas (1024x2048 RGBA)."""
    if str(SCRIPT_DIR) not in sys.path:
        sys.path.insert(0, str(SCRIPT_DIR))
    from build_sims4_clothing_index import parse_casp_lod_tgis
    from extract_sims4_real_sim import (
        MORPH_VARIANTS, TYPE_GEOM, collect_cas_resources, parse_geom_skinned, read_from,
    )
    from sims4_formats import discover_sims4_dir

    install, _ = discover_sims4_dir()
    if install is None:
        raise RuntimeError('Installation des Sims 4 introuvable')

    parts = ['yfHead', 'yfTop_Nude', 'yfBottom_Nude', 'yfShoes_Nude']
    casps, by_tgi, by_ti, rig = collect_cas_resources(install, parts)
    morph_fn, _ = MORPH_VARIANTS['fit']
    archives = {}
    try:
        def load_geoms(name: str):
            lods = parse_casp_lod_tgis(casps[name.lower()])
            out = []
            for tgi in lods[0]:
                if tgi[2] == TYPE_GEOM:
                    inst, grp, kind = tgi
                    loc = by_tgi.get((kind, grp, inst)) or by_ti.get((kind, inst))
                    out.append(parse_geom_skinned(read_from(archives, loc), rig))
            return out

        head_geoms = load_geoms('yfHead')
        max_y = max(float(g.positions[:, 1].max()) for g in head_geoms)
        cm_scale = LARA_HEIGHT_CM / max_y

        body_geoms = []
        for pname in ('yfTop_Nude', 'yfBottom_Nude', 'yfShoes_Nude'):
            for g in load_geoms(pname):
                body_geoms.append(morph_fn(g, rig) if morph_fn else g)
    finally:
        for arc in archives.values():
            arc.__exit__(None, None, None)

    ref_rgba = _build_reference_canvas()
    lion_img = _ink_from_greyscale_image(ASSETS_DIR / 'marissa-lion.png', alpha_scale=1.0, rgb=(9, 10, 12))
    lion_rgba = np.asarray(lion_img)
    lh, lw = lion_rgba.shape[:2]

    out = np.zeros((ATLAS_H, ATLAS_W, 4), dtype=np.uint8)

    for geom in body_geoms:
        pos = geom.positions
        uv = geom.uvs
        tris = geom.indices.reshape(-1, 3)

        # In glTF/Sims 4, UV v=0 is top of image or bottom? Let's check extract_sims4_real_sim:
        # Sims 4 GEOM UVs use v=0 at top (DirectX / PIL top-left convention).
        u_px = uv[:, 0] * (ATLAS_W - 1)
        v_px = uv[:, 1] * (ATLAS_H - 1)

        for i0, i1, i2 in tris:
            x0, y0 = u_px[i0], v_px[i0]
            x1, y1 = u_px[i1], v_px[i1]
            x2, y2 = u_px[i2], v_px[i2]
            area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0)
            if abs(area) < 1e-4:
                continue

            min_x = max(0, int(math.floor(min(x0, x1, x2))))
            max_x = min(ATLAS_W - 1, int(math.ceil(max(x0, x1, x2))))
            min_y = max(0, int(math.floor(min(y0, y1, y2))))
            max_y_i = min(ATLAS_H - 1, int(math.ceil(max(y0, y1, y2))))
            if min_x > max_x or min_y > max_y_i:
                continue

            xs = np.arange(min_x, max_x + 1, dtype=np.float32)[None, :] + 0.5
            ys = np.arange(min_y, max_y_i + 1, dtype=np.float32)[:, None] + 0.5
            w0 = ((x1 - xs) * (y2 - ys) - (y1 - ys) * (x2 - xs)) / area
            w1 = ((x2 - xs) * (y0 - ys) - (y2 - ys) * (x0 - xs)) / area
            w2 = 1.0 - w0 - w1
            inside = (w0 >= -0.01) & (w1 >= -0.01) & (w2 >= -0.01)
            if not np.any(inside):
                continue

            p0, p1, p2 = pos[i0], pos[i1], pos[i2]
            px = w0 * p0[0] + w1 * p1[0] + w2 * p2[0]
            py = w0 * p0[1] + w1 * p1[1] + w2 * p2[1]
            pz = w0 * p0[2] + w1 * p1[2] + w2 * p2[2]

            h_cm = py * cm_scale
            x_cm = px * cm_scale
            z_cm = pz * cm_scale

            # Sample front/leg/torso reference tattoos
            ink_alpha = np.zeros_like(px, dtype=np.float32)
            ink_rgb = np.full((*px.shape, 3), 10, dtype=np.uint8)

            # Unwrap torso & thighs around anatomical axis for frontal tattoos
            rx = x_cm.copy()
            rz = z_cm.copy()

            # Shin unwrapping (10..55 cm)
            shin_mask = (h_cm > 10.0) & (h_cm < 55.0)
            if np.any(shin_mask):
                axis_x = np.where(px > 0, 7.3, -7.3)
                dx = x_cm - axis_x
                rx = np.where(shin_mask, axis_x + np.arctan2(dx, z_cm) * np.hypot(dx, z_cm), rx)

            # Thigh unwrapping (55..95 cm)
            thigh_mask = (h_cm >= 55.0) & (h_cm < 95.0)
            if np.any(thigh_mask):
                axis_x = np.where(px > 0, 9.5, -9.5)
                dx = x_cm - axis_x
                rx = np.where(thigh_mask, axis_x + np.arctan2(dx, z_cm) * np.hypot(dx, z_cm), rx)

            # Torso/abdomen unwrapping (> 95 cm, |x| < 18 cm)
            torso_mask = (h_cm >= 95.0) & (np.abs(x_cm) < 18.0)
            if np.any(torso_mask):
                rx = np.where(torso_mask, np.arctan2(x_cm, z_cm) * np.hypot(x_cm, z_cm), rx)

            front_mask = inside & (rz > 0.0) & (np.abs(x_cm) < 20.0)
            if np.any(front_mask):
                iu = np.clip(np.round(512.0 + rx * 10.0).astype(np.int32), 0, REF_W - 1)
                iv = np.clip(np.round(2048.0 - h_cm * 10.0).astype(np.int32), 0, REF_H - 1)
                sampled = ref_rgba[iv, iu]
                a = np.where(front_mask, sampled[:, :, 3].astype(np.float32) / 255.0, 0.0)
                ink_alpha = np.maximum(ink_alpha, a)
                ink_rgb = np.where(a[:, :, None] > 0.05, sampled[:, :, :3], ink_rgb)

            # Circumferential bands: right thigh band (61..65 cm) and ankle chains (9..10 cm)
            band_mask = inside & (((x_cm < 0.0) & (h_cm > 61.0) & (h_cm < 65.0)) | ((h_cm > 9.0) & (h_cm < 10.0)))
            ink_alpha = np.where(band_mask, np.maximum(ink_alpha, 0.92), ink_alpha)

            # Left forearm lion tattoo (anatomical left: px in [0.36, 0.54] m, front/top pz > -0.02)
            arm_mask = inside & (px > 0.36) & (px < 0.54) & (pz > -0.02)
            if np.any(arm_mask):
                # Map along forearm: u from elbow (0.37) to wrist (0.51), v across forearm thickness
                au = (px - 0.38) / 0.12
                # Forearm center y slopes slightly from ~1.24 at elbow to ~1.13 at wrist
                cy = 1.24 - (px - 0.37) * 0.72
                av = 0.5 - (py - cy) / 0.075
                in_lion = arm_mask & (au >= 0.0) & (au < 1.0) & (av >= 0.0) & (av < 1.0)
                if np.any(in_lion):
                    lu = np.clip((au * (lw - 1)).astype(np.int32), 0, lw - 1)
                    lv = np.clip((av * (lh - 1)).astype(np.int32), 0, lh - 1)
                    ls = lion_rgba[lv, lu]
                    la = np.where(in_lion, ls[:, :, 3].astype(np.float32) / 255.0, 0.0)
                    ink_alpha = np.maximum(ink_alpha, la)
                    ink_rgb = np.where(la[:, :, None] > 0.05, ls[:, :, :3], ink_rgb)

            write_mask = inside & (ink_alpha > 0.01)
            if np.any(write_mask):
                ys_i, xs_i = np.where(write_mask)
                out_y = min_y + ys_i
                out_x = min_x + xs_i
                new_a = np.clip(ink_alpha[ys_i, xs_i] * 255.0, 0, 255).astype(np.uint8)
                prev_a = out[out_y, out_x, 3]
                better = new_a > prev_a
                out[out_y[better], out_x[better], :3] = ink_rgb[ys_i[better], xs_i[better]]
                out[out_y[better], out_x[better], 3] = new_a[better]

    return out


@lru_cache(maxsize=1)
def get_marissa_tattoo_overlay() -> np.ndarray:
    """Load cached Marissa UV tattoo overlay, generating it on disk if missing."""
    if TATTOO_OVERLAY_PATH.is_file():
        return np.asarray(Image.open(TATTOO_OVERLAY_PATH).convert('RGBA'))
    overlay = _rasterize_marissa_uv_overlay()
    Image.fromarray(overlay, mode='RGBA').save(TATTOO_OVERLAY_PATH, format='PNG', optimize=True)
    return overlay


def apply_marissa_tattoos(body_rgba: np.ndarray) -> np.ndarray:
    """Composite Marissa's tattoos onto a Sims 4 female body atlas."""
    from sims4_textures import composite_rgba
    return composite_rgba(body_rgba, get_marissa_tattoo_overlay())


def make_cupid_piercing_geom(rig, center: Tuple[float, float, float] = (0.0, 1.6875, 0.1115), radius: float = 0.0022):
    """Create a 3D silver Cupid's bow stud skinned to b__Head__."""
    from extract_sims4_real_sim import GeomMesh
    head_idx = rig.index_by_name['b__Head__']
    rings, segs = 10, 16
    verts = []
    norms = []
    uvs = []
    for i in range(rings + 1):
        phi = math.pi * i / rings
        sp, cp = math.sin(phi), math.cos(phi)
        for j in range(segs + 1):
            theta = 2.0 * math.pi * j / segs
            nx = sp * math.cos(theta)
            ny = cp
            nz = sp * math.sin(theta)
            verts.append((center[0] + radius * nx, center[1] + radius * ny, center[2] + radius * nz))
            norms.append((nx, ny, nz))
            uvs.append((j / segs, i / rings))
    tris = []
    stride = segs + 1
    for i in range(rings):
        for j in range(segs):
            a = i * stride + j
            b = a + stride
            tris.extend((a, b, a + 1, b, b + 1, a + 1))

    n = len(verts)
    joints = np.zeros((n, 4), dtype=np.uint16)
    joints[:, 0] = head_idx
    weights = np.zeros((n, 4), dtype=np.float32)
    weights[:, 0] = 1.0
    geom = GeomMesh(
        positions=np.asarray(verts, dtype=np.float32),
        normals=np.asarray(norms, dtype=np.float32),
        uvs=np.asarray(uvs, dtype=np.float32),
        joints=joints,
        weights=weights,
        indices=np.asarray(tris, dtype=np.uint16),
    )
    material = {
        'name': 'Marissa Sim · Cupid Piercing',
        'doubleSided': False,
        'pbrMetallicRoughness': {
            'baseColorFactor': [0.92, 0.93, 0.96, 1.0],
            'metallicFactor': 0.95,
            'roughnessFactor': 0.08,
        },
    }
    return geom, material


if __name__ == '__main__':
    overlay = _rasterize_marissa_uv_overlay()
    Image.fromarray(overlay, mode='RGBA').save(TATTOO_OVERLAY_PATH, format='PNG', optimize=True)
    print(f'Saved {TATTOO_OVERLAY_PATH} ({TATTOO_OVERLAY_PATH.stat().st_size / 1024:.1f} KiB)')
