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


def _load_delphina_floral_image() -> np.ndarray:
    """Load the botanical pink-and-green floral tattoo flash with white background keyed out."""
    img = Image.open(ASSETS_DIR / 'delphina-floral-tattoo.png').convert('RGBA')
    arr = np.asarray(img).copy()
    # Softly key out near-white paper while preserving pink petals, green leaves, and black ink
    min_ch = arr[:, :, :3].min(axis=2).astype(np.float32)
    alpha = np.clip((248.0 - min_ch) / 28.0, 0.0, 1.0) * 245.0
    arr[:, :, 3] = alpha.astype(np.uint8)
    return arr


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
    """Draw a wrap-around ornamental neck tattoo (throat, sides, and nape) for Sara."""
    w, h = 1024, 512
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    ink = (12, 14, 18, 240)

    # Repeating ornamental collar/vine motifs across the full neck circumference (0..w)
    # Center (x = w/2) is the front throat; x=0 and x=w are the nape.
    for k in range(8):
        cx = (k + 0.5) * (w / 8.0)
        cy = h * 0.52
        # Vertical petal / diamond
        draw.polygon([(cx, cy - 115), (cx + 22, cy - 20), (cx, cy + 125), (cx - 22, cy - 20)], fill=ink)
        # Side filigree arcs
        for side in (-1, 1):
            draw.polygon([
                (cx + side * 20, cy - 30),
                (cx + side * 56, cy - 85),
                (cx + side * 44, cy - 5),
                (cx + side * 54, cy + 45),
                (cx + side * 20, cy + 18),
            ], fill=ink)
            draw.ellipse((cx + side * 38 - 10, cy - 110, cx + side * 38 + 10, cy - 90), fill=ink)
        # Connecting garland curve
        draw.arc((cx - 64, cy - 55, cx + 64, cy + 55), start=20, end=160, fill=ink, width=8)
    return np.asarray(img)


def shape_character_face(geom, style: str):
    """Apply subtle facial sculpting for 'maghrebi' or 'spanish' presets."""
    from dataclasses import replace
    from extract_sims4_real_sim import recompute_smooth_normals

    x, y, z = geom.positions.T
    pos = geom.positions.copy()
    front = np.clip((z - 0.060) / 0.030, 0.0, 1.0)

    def gauss(val, center, width):
        return np.exp(-((val - center) / width) ** 2)

    def smoothstep(val, edge0, edge1):
        t = np.clip((val - edge0) / (edge1 - edge0), 0.0, 1.0)
        return t * t * (3.0 - 2.0 * t)

    def falloff(dist, radius):
        return 1.0 - smoothstep(np.abs(dist), 0.0, radius)

    if style == 'maghrebi':
        # Sculpted cheekbones, slightly fuller lips, refined nose bridge, almond eyes ("En amande")
        cheeks = gauss(y, 1.720, 0.018) * gauss(np.abs(x), 0.042, 0.018) * front
        pos[:, 2] += 0.0035 * cheeks
        lips = gauss(x, 0.0, 0.024) * gauss(y, 1.674, 0.014) * front
        pos[:, 1] += 0.22 * (y - 1.674) * lips
        pos[:, 2] += 0.0025 * lips
        jaw = gauss(y, 1.652, 0.022) * gauss(np.abs(x), 0.044, 0.018) * front
        pos[:, 0] -= 0.06 * x * jaw

        # Almond eyes (eyeWidth: +42, eyeOpening: -12, eyeTilt: +18, eyeRoundness: -58)
        cm = 0.01
        eye_x = np.abs(x) - 0.036
        eye_y = y - 1.745116
        eye_front = smoothstep(z, 0.070985 - cm, 0.070985 + cm)
        eye_area = falloff(eye_x, 3.35 * cm) * falloff(eye_y, 2.5 * cm) * eye_front
        pos[:, 0] += np.sign(x) * (0.24 * 0.42 * eye_x * eye_area)
        pos[:, 1] += (
            (0.55 * (-0.12) + (-0.58) * (0.42 * falloff(eye_x, 1.9 * cm) - 0.16)) * eye_y
            + 0.38 * 0.18 * eye_x
        ) * eye_area
    elif style == 'spanish':
        # Defined cheekbones, slightly narrower jawline, fuller lips
        cheeks = gauss(y, 1.722, 0.017) * gauss(np.abs(x), 0.040, 0.017) * front
        pos[:, 2] += 0.0030 * cheeks
        jaw = gauss(y, 1.650, 0.022) * gauss(np.abs(x), 0.042, 0.018) * front
        pos[:, 0] -= 0.07 * x * jaw
        lips = gauss(x, 0.0, 0.024) * gauss(y, 1.674, 0.014) * front
        pos[:, 1] += 0.18 * (y - 1.674) * lips
        pos[:, 2] += 0.0020 * lips
    elif style == 'korean':
        # Slender V-line jawline, delicate cheekbones, soft refined chin (28yo Korean look)
        jaw = gauss(y, 1.652, 0.024) * gauss(np.abs(x), 0.038, 0.020) * front
        pos[:, 0] -= 0.12 * x * jaw
        cheeks = gauss(y, 1.724, 0.016) * gauss(np.abs(x), 0.042, 0.016) * front
        pos[:, 2] += 0.0022 * cheeks
        pos[:, 0] -= 0.04 * x * cheeks
        chin = gauss(y, 1.638, 0.012) * gauss(x, 0.0, 0.018) * front
        pos[:, 0] -= 0.10 * x * chin

    return replace(geom, positions=pos, normals=recompute_smooth_normals(pos, geom.indices, geom.normals))


def shape_character_body(geom, style: str):
    """Apply subtle body sculpting (e.g. fuller glutes & bust with athletic tone for 'inyeong')."""
    if style != 'inyeong':
        return geom
    from dataclasses import replace

    x, y, z = geom.positions.T
    pos = geom.positions.copy()

    def gauss(val, center, width):
        return np.exp(-((val - center) / width) ** 2)

    # Fuller bust (y ~ 1.24..1.38, z > 0.02)
    bust_front = np.clip((z - 0.02) / 0.06, 0.0, 1.0)
    bust = gauss(y, 1.31, 0.06) * gauss(np.abs(x), 0.065, 0.055) * bust_front
    pos[:, 2] += 0.014 * bust
    pos[:, 0] += 0.004 * np.sign(x) * bust

    # Fuller glutes (y ~ 0.88..1.05, z < -0.02)
    glute_back = np.clip((-z - 0.02) / 0.06, 0.0, 1.0)
    glutes = gauss(y, 0.96, 0.075) * gauss(np.abs(x), 0.07, 0.065) * glute_back
    pos[:, 2] -= 0.016 * glutes
    pos[:, 0] += 0.005 * np.sign(x) * glutes

    # Slight athletic waist taper
    waist = gauss(y, 1.12, 0.07) * (np.abs(x) < 0.16)
    pos[:, 0] -= 0.04 * x * waist

    return replace(geom, positions=pos)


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
    delphina_rgba = _load_delphina_floral_image() if style in ('delphina', 'sabira') else None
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

        l_arm_pts = pos[(pos[:, 0] > 0.35) & (pos[:, 0] < 0.54)]
        l_arm_fit = None
        if len(l_arm_pts) > 10:
            my, by = np.polyfit(l_arm_pts[:, 0], l_arm_pts[:, 1], 1)
            mz, bz = np.polyfit(l_arm_pts[:, 0], l_arm_pts[:, 2], 1)
            l_arm_fit = (float(my), float(by), float(mz), float(bz))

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
                dh, dw = delphina_rgba.shape[:2]
                # 1. Continuous floral sleeve from right upper chest (-0.01) across shoulder (-0.17) down right arm (-0.43)
                arm_chest_mask = inside & (px < -0.01) & (px > -0.44) & (py > 1.18) & (py < 1.56) & (pz > np.where(px > -0.17, 0.01, -0.04))
                if np.any(arm_chest_mask):
                    # Centerline y flows across upper chest/collarbone (1.44) over shoulder (1.48), then down A-pose arm
                    cy = np.where(px > -0.17, 1.44 + (-px - 0.01) * 0.25, 1.48 - (-px - 0.17) * 0.82)
                    # Map diagonal floral image (top-left = chest, bottom-right = mid-arm)
                    t_along = (-px - 0.01) / 0.41
                    t_perp = (py - cy) / 0.16
                    su = 0.12 + t_along * 0.76 - t_perp * 0.18
                    sv = 0.12 + t_along * 0.76 + t_perp * 0.45
                    in_fl = arm_chest_mask & (su >= 0.0) & (su < 1.0) & (sv >= 0.0) & (sv < 1.0)
                    if np.any(in_fl):
                        fu = np.clip((su * (dw - 1)).astype(np.int32), 0, dw - 1)
                        fv = np.clip((sv * (dh - 1)).astype(np.int32), 0, dh - 1)
                        fs = delphina_rgba[fv, fu]
                        fa = np.where(in_fl, fs[:, :, 3].astype(np.float32) / 255.0, 0.0)
                        ink_alpha = np.maximum(ink_alpha, fa)
                        ink_rgb = np.where(fa[:, :, None] > 0.05, fs[:, :, :3], ink_rgb)

                # 2. Right thigh floral branch
                leg_mask = inside & (px < -0.02) & (py > 0.46) & (py < 0.90) & (pz > -0.01)
                if np.any(leg_mask):
                    vu = (px + 0.16) / 0.14
                    vv = 1.0 - (py - 0.48) / 0.38
                    in_v = leg_mask & (vu >= 0.0) & (vu < 1.0) & (vv >= 0.0) & (vv < 1.0)
                    if np.any(in_v):
                        su = np.clip((vu * (dw - 1)).astype(np.int32), 0, dw - 1)
                        sv = np.clip((vv * (dh - 1)).astype(np.int32), 0, dh - 1)
                        vs = delphina_rgba[sv, su]
                        va = np.where(in_v, vs[:, :, 3].astype(np.float32) / 255.0, 0.0)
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

            elif style == 'sabira':
                # Large floral tattoo on the left forearm (outer/front)
                arm_mask = inside & (l_arm_fit is not None) & (px > 0.35) & (px < 0.54)
                if l_arm_fit is not None and np.any(arm_mask):
                    my, by, mz, bz = l_arm_fit
                    dy = py - (my * px + by)
                    dz = pz - (mz * px + bz)
                    angle = np.arctan2(dz, dy)
                    au = (px - 0.36) / 0.16
                    av = 0.5 + angle / 2.6
                    in_fl = arm_mask & (dy > -0.02) & (au >= 0.0) & (au < 1.0) & (av >= 0.0) & (av < 1.0)
                    if np.any(in_fl):
                        fh, fw = delphina_rgba.shape[:2]
                        fu = np.clip((av * (fw - 1)).astype(np.int32), 0, fw - 1)
                        fv = np.clip((au * (fh - 1)).astype(np.int32), 0, fh - 1)
                        fs = delphina_rgba[fv, fu]
                        fa = np.where(in_fl, fs[:, :, 3].astype(np.float32) / 255.0, 0.0)
                        ink_alpha = np.maximum(ink_alpha, fa)
                        ink_rgb = np.where(fa[:, :, None] > 0.05, fs[:, :, :3], ink_rgb)

            elif style == 'sara':
                # Full wrap-around neck tattoo (front throat, sides, and nape)
                neck_mask = inside & (np.abs(px) < 0.068) & (np.abs(pz) < 0.068) & (py > 1.49) & (py < 1.62)
                if np.any(neck_mask):
                    sh, sw = sara_rgba.shape[:2]
                    # Map angle around neck: front (+Z) -> 0.5, sides -> 0.25/0.75, back (-Z) -> 0/1
                    ang = np.arctan2(px, pz)  # -pi..pi, 0 at front +Z
                    su = (ang / (2.0 * math.pi)) + 0.5
                    sv = 1.0 - (py - 1.495) / 0.115
                    in_s = neck_mask & (sv >= 0.0) & (sv < 1.0)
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
    for name in ('delphina', 'cha', 'sara', 'sabira'):
        ov = _rasterize_character_overlay(name)
        out_path = SCRIPT_DIR / f'{name}_tattoos_uv.png'
        Image.fromarray(ov, mode='RGBA').save(out_path, format='PNG', optimize=True)
        print(f'Saved {out_path} ({out_path.stat().st_size / 1024:.1f} KiB)')
