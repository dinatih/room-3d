#!/usr/bin/env python3
"""Generate and apply UV tattoo overlays for Delphina, Cha, and Sara on Sims 4 female meshes."""

from __future__ import annotations

from functools import lru_cache
import math
from pathlib import Path
import sys
from typing import Dict, Tuple

import numpy as np
from PIL import Image, ImageDraw

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parent.parent
ASSETS_DIR = ROOT / 'src/features/scene/assets'

ATLAS_W = 2048
ATLAS_H = 4096
LARA_HEIGHT_CM = 173.4


def _draw_delphina_flower_stamp(size: int = 512) -> np.ndarray:
    """Draw Delphina's 9-petal pink bloom with green leaves on a transparent RGBA canvas."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = size * 0.48, size * 0.44
    s = size / 512.0

    # Green leaves descending onto upper chest
    for lx, ly, ang in ((50, 142, -0.55), (97, 170, 0.5)):
        pts = []
        for t in np.linspace(0, 1, 20):
            # Leaf silhouette
            w = math.sin(t * math.pi) * 44 * s
            h = t * 95 * s
            for side in (-1, 1):
                px = (side * w) * math.cos(ang) - h * math.sin(ang) + cx + lx * s
                py = (side * w) * math.sin(ang) + h * math.cos(ang) + cy + ly * s
                pts.append((px, py) if side == -1 else None)
        left_pts = []
        right_pts = []
        for t in np.linspace(0, 1, 16):
            w = math.sin(t * math.pi) * 42 * s
            h = t * 95 * s
            for side, lst in ((-1, left_pts), (1, right_pts)):
                px = (side * w) * math.cos(ang) - h * math.sin(ang) + cx + lx * s
                py = (side * w) * math.sin(ang) + h * math.cos(ang) + cy + ly * s
                lst.append((px, py))
        draw.polygon(left_pts + right_pts[::-1], fill=(65, 111, 81, 245), outline=(37, 27, 41, 255))

    # 9 pink petals
    for i in range(9):
        ang = i * 2.0 * math.pi / 9.0 + 0.2
        ca, sa = math.cos(ang), math.sin(ang)
        left_p, right_p = [], []
        for t in np.linspace(0.14, 1.0, 16):
            w = math.sin((t - 0.1) * math.pi / 0.9) * 56 * s
            y_loc = -t * 175 * s
            for side, lst in ((-1, left_p), (1, right_p)):
                x_loc = side * w
                lst.append((cx + x_loc * ca - y_loc * sa, cy + x_loc * sa + y_loc * ca))
        draw.polygon(left_p + right_p[::-1], fill=(225, 106, 148, 245), outline=(37, 27, 41, 255))

    r_c = 44 * s
    draw.ellipse((cx - r_c, cy - r_c, cx + r_c, cy + r_c), fill=(57, 35, 51, 255), outline=(37, 27, 41, 255))
    for i in range(20):
        a = i * 2.0 * math.pi / 20.0
        px, py = cx + math.cos(a) * 30 * s, cy + math.sin(a) * 30 * s
        draw.ellipse((px - 4 * s, py - 4 * s, px + 4 * s, py + 4 * s), fill=(233, 183, 92, 255))
    r_in = 17 * s
    draw.ellipse((cx - r_in, cy - r_in, cx + r_in, cy + r_in), fill=(187, 118, 67, 255))
    return np.asarray(img)


def _draw_delphina_floral_limb_stamp(size: int = 512) -> np.ndarray:
    """Draw Delphina's dark floral vine & blossoms for right leg / right forearm."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    ink = (12, 14, 20, 242)
    # Central curving stem
    stem = [(size * 0.5 + math.sin(t * 4.5) * size * 0.08, t * size * 0.9 + size * 0.05) for t in np.linspace(0, 1, 24)]
    draw.line(stem, fill=ink, width=max(3, size // 90))
    for frac, r_frac in ((0.2, 0.13), (0.45, 0.16), (0.72, 0.14), (0.88, 0.10)):
        idx = min(len(stem) - 1, int(frac * (len(stem) - 1)))
        fx, fy = stem[idx]
        r = size * r_frac
        for p in range(6):
            a = p * math.pi / 3.0
            px = fx + math.cos(a) * r * 0.65
            py = fy + math.sin(a) * r * 0.65
            pr = r * 0.42
            draw.ellipse((px - pr, py - pr, px + pr, py + pr), outline=ink, width=max(2, size // 120))
        draw.ellipse((fx - r * 0.25, fy - r * 0.25, fx + r * 0.25, fy + r * 0.25), fill=ink)
    return np.asarray(img)


def _cha_back_canvas() -> np.ndarray:
    """Build Cha's split tribal butterfly wings back canvas (1024x768 RGBA)."""
    ref = Image.open(ASSETS_DIR / 'cha-back-reference.png').convert('RGBA')
    canvas = Image.new('RGBA', (1024, 768), (0, 0, 0, 0))
    # Crop the two halves of the 624x328 reference without margins
    w_cm = 11.0
    h_cm = w_cm * 260.0 / 288.0
    for src_x, x_cm in ((24, -12.0), (312, 1.0)):
        half = ref.crop((src_x, 36, src_x + 288, 296)).resize(
            (int(round(w_cm * 32)), int(round(h_cm * 32))),
            Image.Resampling.LANCZOS,
        )
        px = int(round(((x_cm + 16.0) / 32.0) * 1024))
        py = int(round(((152.0 - 146.0) / 24.0) * 768))
        canvas.alpha_composite(half, (px, py))
    arr = np.asarray(canvas).copy()
    arr[:, :, 3] = np.clip(arr[:, :, 3].astype(np.float32) * (1.0 - arr[:, :, 0].astype(np.float32) / 255.0), 0, 255).astype(np.uint8)
    arr[:, :, :3] = 8
    return arr


def _sara_nape_stamp() -> np.ndarray:
    """Draw a crisp tribal nape/upper-back wing/lotus emblem for Sara."""
    size = 512
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    ink = (12, 14, 18, 240)
    cx, cy = size * 0.5, size * 0.45
    # Central vertical diamond & crescent + symmetrical wings
    draw.polygon([(cx, cy - 110), (cx + 22, cy), (cx, cy + 120), (cx - 22, cy)], fill=ink)
    for side in (-1, 1):
        draw.polygon([
            (cx + side * 26, cy - 30),
            (cx + side * 185, cy - 95),
            (cx + side * 145, cy - 15),
            (cx + side * 165, cy + 15),
            (cx + side * 32, cy + 10),
        ], fill=ink)
        draw.polygon([
            (cx + side * 24, cy + 20),
            (cx + side * 130, cy + 45),
            (cx + side * 95, cy + 85),
            (cx + side * 24, cy + 55),
        ], fill=ink)
    return np.asarray(img)


def _rasterize_character_overlay(style: str) -> np.ndarray:
    """Bake UV-space tattoo overlay (2048x4096 RGBA) for 'delphina', 'cha', or 'sara'."""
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

        max_y = max(float(g.positions[:, 1].max()) for g in load_geoms('yfHead'))
        cm_scale = LARA_HEIGHT_CM / max_y
        body_geoms = [
            morph_fn(g, rig) if morph_fn else g
            for pname in ('yfTop_Nude', 'yfBottom_Nude', 'yfShoes_Nude')
            for g in load_geoms(pname)
        ]
    finally:
        for arc in archives.values():
            arc.__exit__(None, None, None)

    out = np.zeros((ATLAS_H, ATLAS_W, 4), dtype=np.uint8)
    flower_rgba = _draw_delphina_flower_stamp() if style == 'delphina' else None
    vine_rgba = _draw_delphina_floral_limb_stamp() if style == 'delphina' else None
    cha_rgba = _cha_back_canvas() if style == 'cha' else None
    sara_rgba = _sara_nape_stamp() if style == 'sara' else None

    for geom in body_geoms:
        pos = geom.positions
        uv = geom.uvs
        tris = geom.indices.reshape(-1, 3)

        r_arm_pts = pos[(pos[:, 0] < -0.37) & (pos[:, 0] > -0.52)]
        r_arm_fit = None
        if len(r_arm_pts) > 10:
            my, by = np.polyfit(r_arm_pts[:, 0], r_arm_pts[:, 1], 1)
            mz, bz = np.polyfit(r_arm_pts[:, 0], r_arm_pts[:, 2], 1)
            r_arm_fit = (float(my), float(by), float(mz), float(bz))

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
            ink_alpha = np.zeros_like(px, dtype=np.float32)
            ink_rgb = np.zeros((*px.shape, 3), dtype=np.uint8)

            if style == 'delphina':
                # 1. Right shoulder / upper chest pink flower (anatomical right: px < -0.04)
                sh_mask = inside & (px < -0.04) & (px > -0.25) & (py > 1.24) & (py < 1.50) & (pz > -0.04)
                if np.any(sh_mask):
                    su = (px + 0.21) / 0.16
                    sv = 1.0 - (py - 1.26) / 0.20
                    in_fl = sh_mask & (su >= 0.0) & (su < 1.0) & (sv >= 0.0) & (sv < 1.0)
                    if np.any(in_fl):
                        fh, fw = flower_rgba.shape[:2]
                        fu = np.clip((su * (fw - 1)).astype(np.int32), 0, fw - 1)
                        fv = np.clip((sv * (fh - 1)).astype(np.int32), 0, fh - 1)
                        fs = flower_rgba[fv, fu]
                        fa = np.where(in_fl, fs[:, :, 3].astype(np.float32) / 255.0, 0.0)
                        ink_alpha = np.maximum(ink_alpha, fa)
                        ink_rgb = np.where(fa[:, :, None] > 0.05, fs[:, :, :3], ink_rgb)

                # 2. Right thigh floral vine
                leg_mask = inside & (px < -0.02) & (py > 0.45) & (py < 0.90) & (pz > -0.01)
                if np.any(leg_mask):
                    vu = (px + 0.15) / 0.12
                    vv = 1.0 - (py - 0.50) / 0.36
                    in_v = leg_mask & (vu >= 0.0) & (vu < 1.0) & (vv >= 0.0) & (vv < 1.0)
                    if np.any(in_v):
                        vh, vw = vine_rgba.shape[:2]
                        su = np.clip((vu * (vw - 1)).astype(np.int32), 0, vw - 1)
                        sv = np.clip((vv * (vh - 1)).astype(np.int32), 0, vh - 1)
                        vs = vine_rgba[sv, su]
                        va = np.where(in_v, vs[:, :, 3].astype(np.float32) / 255.0, 0.0)
                        ink_alpha = np.maximum(ink_alpha, va)
                        ink_rgb = np.where(va[:, :, None] > 0.05, vs[:, :, :3], ink_rgb)

                # 3. Right forearm floral vine (outer side)
                arm_mask = inside & (r_arm_fit is not None) & (px < -0.37) & (px > -0.52)
                if r_arm_fit is not None and np.any(arm_mask):
                    my, by, mz, bz = r_arm_fit
                    dy = py - (my * px + by)
                    dz = pz - (mz * px + bz)
                    angle = np.arctan2(dz, dy)
                    au = (-px - 0.38) / 0.12
                    av = 0.5 + angle / 2.2
                    in_a = arm_mask & (dy > -0.01) & (au >= 0.0) & (au < 1.0) & (av >= 0.0) & (av < 1.0)
                    if np.any(in_a):
                        vh, vw = vine_rgba.shape[:2]
                        su = np.clip((av * (vw - 1)).astype(np.int32), 0, vw - 1)
                        sv = np.clip((au * (vh - 1)).astype(np.int32), 0, vh - 1)
                        vs = vine_rgba[sv, su]
                        va = np.where(in_a, vs[:, :, 3].astype(np.float32) / 255.0, 0.0)
                        ink_alpha = np.maximum(ink_alpha, va)
                        ink_rgb = np.where(va[:, :, None] > 0.05, vs[:, :, :3], ink_rgb)

            elif style == 'cha':
                back_mask = inside & (pz < -0.03) & (np.abs(x_cm) < 16.0) & (h_cm > 120.0) & (h_cm < 152.0)
                if np.any(back_mask):
                    ch, cw = cha_rgba.shape[:2]
                    iu = np.clip(np.round(((x_cm + 16.0) / 32.0) * (cw - 1)).astype(np.int32), 0, cw - 1)
                    iv = np.clip(np.round(((152.0 - h_cm) / 24.0) * (ch - 1)).astype(np.int32), 0, ch - 1)
                    cs = cha_rgba[iv, iu]
                    ca = np.where(back_mask, cs[:, :, 3].astype(np.float32) / 255.0, 0.0)
                    ink_alpha = np.maximum(ink_alpha, ca)
                    ink_rgb = np.where(ca[:, :, None] > 0.05, cs[:, :, :3], ink_rgb)

            elif style == 'sara':
                nape_mask = inside & (pz < -0.02) & (np.abs(px) < 0.07) & (py > 1.38) & (py < 1.54)
                if np.any(nape_mask):
                    sh, sw = sara_rgba.shape[:2]
                    su = (px + 0.065) / 0.13
                    sv = 1.0 - (py - 1.39) / 0.13
                    in_s = nape_mask & (su >= 0.0) & (su < 1.0) & (sv >= 0.0) & (sv < 1.0)
                    if np.any(in_s):
                        iu = np.clip((su * (sw - 1)).astype(np.int32), 0, sw - 1)
                        iv = np.clip((sv * (sh - 1)).astype(np.int32), 0, sh - 1)
                        ss = sara_rgba[iv, iu]
                        sa = np.where(in_s, ss[:, :, 3].astype(np.float32) / 255.0, 0.0)
                        ink_alpha = np.maximum(ink_alpha, sa)
                        ink_rgb = np.where(sa[:, :, None] > 0.05, ss[:, :, :3], ink_rgb)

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


@lru_cache(maxsize=4)
def get_character_tattoo_overlay(style: str) -> np.ndarray:
    """Load cached UV tattoo overlay for 'delphina', 'cha', or 'sara'."""
    path = SCRIPT_DIR / f'{style}_tattoos_uv.png'
    if path.is_file():
        return np.asarray(Image.open(path).convert('RGBA'))
    overlay = _rasterize_character_overlay(style)
    Image.fromarray(overlay, mode='RGBA').save(path, format='PNG', optimize=True)
    return overlay


def apply_character_tattoos(body_rgba: np.ndarray, style: str) -> np.ndarray:
    """Composite high-res tattoos onto a Sims 4 female body atlas."""
    if style == 'marissa':
        from marissa_tattoos import apply_marissa_tattoos
        return apply_marissa_tattoos(body_rgba)
    from sims4_textures import composite_rgba
    overlay = get_character_tattoo_overlay(style)
    if body_rgba.shape[:2] != overlay.shape[:2]:
        body_img = Image.fromarray(body_rgba, mode='RGBA').resize(
            (overlay.shape[1], overlay.shape[0]),
            Image.Resampling.BILINEAR,
        )
        body_rgba = np.asarray(body_img)
    return composite_rgba(body_rgba, overlay)


if __name__ == '__main__':
    for name in ('delphina', 'cha', 'sara'):
        ov = _rasterize_character_overlay(name)
        out_path = SCRIPT_DIR / f'{name}_tattoos_uv.png'
        Image.fromarray(ov, mode='RGBA').save(out_path, format='PNG', optimize=True)
        print(f'Saved {out_path} ({out_path.stat().st_size / 1024:.1f} KiB)')
