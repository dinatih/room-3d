"""Generate a high-fidelity animated Sony SRS-XB33 (Fusion Red) GLB in Blender.

Run:
  blender -b -t 4 --python-exit-code 1 --python scripts/generate-sony-srs-xb33.py

Optional env vars:
  XB33_RENDER=1          Render Cycles verification views (front, 3/4, rear, top, cap, flap-open, anim strip).
  XB33_SAVE_PREVIEW=1    Write public/items/sony-srs-xb33/sony-srs-xb33_3d_preview.png.
  XB33_SAMPLES=24        Cycles sample count for verification renders.

Dimensions (official Sony SRS-XB33 specs):
  Width  (X): 24.6 cm (0.246 m)
  Depth  (Y): 10.6 cm (0.106 m)  -- front grille faces -Y, rear port bay faces +Y
  Height (Z):  9.7 cm (0.097 m)  -- bottom of rubber feet rests exactly at Z = 0.0
"""

from __future__ import annotations

import math
import os
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "public" / "items" / "sony-srs-xb33"
GLB_PATH = OUT_DIR / "sony-srs-xb33.glb"
PREVIEW_PATH = OUT_DIR / "sony-srs-xb33_3d_preview.png"
TEX_DIR = Path("/tmp/sony-srs-xb33-textures")
RENDER_DIR = Path(os.environ.get("XB33_RENDER_DIR", "/tmp/sony-srs-xb33-renders"))

# Official dimensions in meters (Blender Z-up, 1 unit = 1 m)
SPEAKER_W = 0.246
SPEAKER_D = 0.106
SPEAKER_H = 0.097

# Feet raise the shell bottom slightly so feet touch Z = 0.0 cleanly
FOOT_DROP = 0.0016
BODY_Z_MIN = FOOT_DROP
BODY_Z_MAX = SPEAKER_H
BODY_H = BODY_Z_MAX - BODY_Z_MIN
BODY_Z_MID = 0.5 * (BODY_Z_MIN + BODY_Z_MAX)

HALF_W = SPEAKER_W * 0.5      # 0.123
HALF_D = SPEAKER_D * 0.5      # 0.053
HALF_H = BODY_H * 0.5         # 0.0477

# Axial breakpoints measured from sony-srs-xb33-3.jpg (rear ortho)
# At mid-height (rear), LED ring occupies x = 3.66..4.11 cm from edge -> centered 8.415 cm from center.
RING_X_BASE = 0.0842
RING_HALF_WIDTH = 0.00235     # total band width = 4.7 mm
RING_TOP_FLARE = 0.0052       # gentle outward curve at top matching rear ortho photo

# Top control pad exact physical dimensions (12.50 x 2.30 cm sleek pill strip)
TOP_PAD_HALF_W = 0.0625
TOP_PAD_HALF_D = 0.0115

# Colors (sRGB hex tuned for rich Fusion Red under AgX & Three.js ACESFilmic)
COL_CAP_RED = 0xC61214
COL_RAD_RED = 0xB81012
COL_RAD_LOGO_RED = 0x62080A
COL_PAD_RED = 0xC41214
COL_FOOT_RED = 0x7A0F11
COL_MESH_RED = 0xD81616
COL_PORT_GREY = 0x626C70
COL_RING_REAR_DARK = 0x16171A
COL_SURROUND_BLACK = 0x0F1012
COL_BAFFLE_DARK = 0x0A0A0C
COL_WOOFER_CONE = 0x222428

FONT_SERIF_BOLD = "/usr/share/fonts/liberation/LiberationSerif-Bold.ttf"
FONT_SANS_BOLD = "/usr/share/fonts/liberation/LiberationSans-Bold.ttf"
FONT_SANS_REG = "/usr/share/fonts/liberation/LiberationSans-Regular.ttf"


def srgb_to_linear_channel(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(h: int) -> tuple[float, float, float]:
    r = ((h >> 16) & 0xFF) / 255.0
    g = ((h >> 8) & 0xFF) / 255.0
    b = (h & 0xFF) / 255.0
    return (srgb_to_linear_channel(r), srgb_to_linear_channel(g), srgb_to_linear_channel(b))


def rgb_to_linear(rgb: tuple[float, float, float]) -> tuple[float, float, float]:
    return tuple(srgb_to_linear_channel(max(0.0, min(1.0, c))) for c in rgb)


def load_font(path: str, size: int) -> ImageFont.FreeTypeFont:
    if Path(path).exists():
        return ImageFont.truetype(path, size)
    return ImageFont.load_default()


# ---------------------------------------------------------------------------
# Parametric Cross-Section & Shared Surface Math
# ---------------------------------------------------------------------------

def cross_section_yz(theta: float, x_abs: float = 0.0, radial_offset: float = 0.0) -> tuple[float, float]:
    """Return (y, z) on the Sony SRS-XB33 cross-section profile.

    theta = 0       -> front center (-Y, z=mid)
    theta = pi/2    -> top center   (y=0, +Z)
    theta = pi      -> rear center  (+Y, z=mid)
    theta = 3*pi/2  -> bottom center(y=0, -Z)

    Shaped to match the SRS-XB33's rounded trapezoidal / D-squircle wedge:
      - Flatter, slightly backward-tilted front face (aiming drivers slightly upward)
      - Slightly broader flat bottom, softly arched top
      - Rounder rear curve
      - Gentle barrel taper toward the outer end caps
    """
    ct = math.cos(theta)  # +1 front (-Y), -1 rear (+Y)
    st = math.sin(theta)  # +1 top (+Z),   -1 bottom (-Z)

    # Asymmetric superellipse exponent: crisper rounded-rect front, softer rounded rear
    front_mix = 0.5 + 0.5 * ct
    n_y = 2.95 + 0.95 * front_mix     # front face flatter vertically
    n_z = 3.15 + 0.65 * (0.5 - 0.5 * st)  # bottom slightly flatter than top

    # Blend exponent smoothly around the perimeter
    # Superellipse coordinates in unit box [-1, 1]
    sx = -math.copysign(abs(ct) ** (2.0 / n_y), ct)  # y normalized (-1 front, +1 rear)
    sz = math.copysign(abs(st) ** (2.0 / n_z), st)   # z normalized (-1 bottom, +1 top)

    # Slight vertical wedge narrowing on rear side (authentic XB33 side silhouette)
    if sx > 0.0:
        sz *= 1.0 - 0.055 * (sx ** 1.6)
    # Slight upward tilt on front baffle (drivers angle subtly upward ~3 deg)
    if sx < 0.0:
        sx -= 0.045 * max(0.0, sz) * (-sx)

    # Gentle barrel bow along X (wider in center, tapering gracefully near outer caps)
    xn = min(1.0, abs(x_abs) / HALF_W)
    taper = 1.0 - 0.052 * (max(0.0, xn - 0.42) / 0.58) ** 1.85
    # Subtle soft rounding at the very outer edge of the end caps
    if xn > 0.92:
        edge_t = (xn - 0.92) / 0.08
        taper *= 1.0 - 0.045 * (edge_t ** 2.0)

    y = sx * (HALF_D * taper + radial_offset)
    z = BODY_Z_MID + sz * (HALF_H * taper + radial_offset)
    return y, z


def ring_center_x(side: int, theta: float) -> float:
    """X coordinate of the curved LED ring seam center on side (-1 left, +1 right)."""
    st = math.sin(theta)
    # Subtle outward flare near the top matching the rear ortho reference photo
    flare = RING_TOP_FLARE * (max(0.0, st) ** 1.55)
    # Slight forward tuck at mid-front so the ring curves dynamically around the grille
    return side * (RING_X_BASE + flare)


# ---------------------------------------------------------------------------
# Procedural Texture Generation (numpy + PIL)
# ---------------------------------------------------------------------------

def height_to_normal_png(height: np.ndarray, strength: float, out_path: Path) -> None:
    """Convert a float32 height map [0..1] into a tangent-space RGB normal map PNG."""
    # Periodic wrap horizontally/vertically for seamless tiling
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = dy   # image Y points down, tangent Y points up
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([
        (nx * inv_len * 0.5 + 0.5),
        (ny * inv_len * 0.5 + 0.5),
        (nz * inv_len * 0.5 + 0.5),
    ], axis=-1)
    Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(out_path)


def generate_textures() -> dict[str, Path]:
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}

    # 1. Woven Fabric Grille Mesh (2048 x 2048 covering full 360° barrel)
    # Physical circumference of central barrel ~ 32.5 cm, width ~ 17.2 cm (aspect ~ 1 : 1.89).
    # Keep holes physically round/hex-honeycomb (zero vertical slit stretching!).
    # Slightly tighter honeycomb match with true arc-length UV (aspect ~ 17.2 : 31.8 = 1 : 1.85)
    # 78 x 144 -> 100% circular-round uniform holes across every curve & flat face!
    mw, mh = 2048, 2048
    nx_cells = 78
    ny_cells = 144
    u = np.linspace(0.0, 1.0, mw, endpoint=False, dtype=np.float32)[None, :]
    v = np.linspace(0.0, 1.0, mh, endpoint=False, dtype=np.float32)[:, None]

    # Staggered honeycomb weave (isotropic physical pitch)
    gu = u * nx_cells
    gv = v * ny_cells
    # Shift odd rows horizontally by 0.5 pitch; equilateral hex-like row factor ~1.0
    d_a = np.hypot((np.mod(gu + 0.5, 1.0) - 0.5), (np.mod(gv + 0.5, 1.0) - 0.5))
    d_b = np.hypot((np.mod(gu, 1.0) - 0.5), (np.mod(gv, 1.0) - 0.5))
    dist = np.minimum(d_a, d_b)

    # Thick vivid red woven strands with crisp round-oval dark holes matching sony-srs-xb33-3.jpg
    r_hole = 0.215
    r_rim = 0.365
    ridge = np.clip((dist - r_hole) / (r_rim - r_hole), 0.0, 1.0)
    height = ridge * ridge * (3.0 - 2.0 * ridge)

    # Subtle woven cross-thread micro-variation
    thread = 0.5 + 0.5 * np.sin((gu + gv) * math.pi * 4.0) * np.sin((gu - gv) * math.pi * 4.0)
    height = np.clip(height * (0.90 + 0.10 * thread), 0.0, 1.0)

    # Saturated Sony Fusion Red on strands, rich dark crimson inside holes (never muddy brown!)
    strand_rgb = np.array([228.0, 20.0, 20.0], dtype=np.float32)
    ao_rgb = np.array([128.0, 8.0, 8.0], dtype=np.float32)
    hole_rgb = np.array([28.0, 3.0, 3.0], dtype=np.float32)

    albedo = (
        hole_rgb[None, None, :] * (1.0 - height[:, :, None])
        + (ao_rgb[None, None, :] * (1.0 - 0.72 * ridge[:, :, None]) + strand_rgb[None, None, :] * (0.72 * ridge[:, :, None]))
        * height[:, :, None]
    )
    albedo = np.clip(albedo + (thread[:, :, None] - 0.5) * 14.0 * ridge[:, :, None], 0, 255)

    # Alpha-open holes softly around the ENTIRE front face so no rectangular cutout edge ever shows!
    v_front_dist = np.abs(v - 0.5)
    front_zone = (v_front_dist < 0.155)
    hole_open = (dist < r_hole * 1.08)
    alpha = np.where(front_zone & hole_open, 0, 255).astype(np.uint8)

    mesh_rgba = np.dstack([np.clip(albedo, 0, 255).astype(np.uint8), alpha])
    mesh_img = Image.fromarray(mesh_rgba, mode="RGBA")

    # Draw crisp white "SONY" logo onto the top-left of the front grille!
    logo_layer = Image.new("RGBA", (mw, mh), (0, 0, 0, 0))
    ld = ImageDraw.Draw(logo_layer)
    font_sony = load_font(FONT_SERIF_BOLD, 78)
    sony_text = "SONY"
    lx = int(mw * 0.064)
    ly = int(mh * 0.358)
    for ch in sony_text:
        ld.text((lx, ly), ch, font=font_sony, fill=(248, 246, 245, 255))
        bbox = ld.textbbox((0, 0), ch, font=font_sony)
        lx += (bbox[2] - bbox[0]) + 13
    mesh_img = Image.alpha_composite(mesh_img, logo_layer)
    logo_a = np.array(logo_layer, dtype=np.uint8)[:, :, 3]
    mesh_arr = np.array(mesh_img, dtype=np.uint8)
    mesh_arr[:, :, 3] = np.maximum(mesh_arr[:, :, 3], logo_a)
    # Also check optimized PNG save for mesh albedo
    Image.fromarray(mesh_arr, mode="RGBA").save(TEX_DIR / "mesh_albedo.png", optimize=True)
    paths["mesh_albedo"] = TEX_DIR / "mesh_albedo.png"

    # Softer normal map resized to 1024x1024 (reduces GLB weight ~4x & avoids grazing specular aliasing!)
    normal_path = TEX_DIR / "mesh_normal.png"
    height_to_normal_png(height, strength=2.6, out_path=normal_path)
    Image.open(normal_path).resize((1024, 1024), Image.Resampling.LANCZOS).save(normal_path, optimize=True)
    paths["mesh_normal"] = normal_path

    # Roughness map resized to 1024x1024 (fabric strands satin-matte ~0.62, crevices rougher ~0.90)
    rough = np.clip(0.90 - 0.28 * ridge + (0.04 * (thread - 0.5)), 0.52, 0.94)
    rough_path = TEX_DIR / "mesh_roughness.png"
    Image.fromarray((rough * 255.0).astype(np.uint8), mode="L").resize((1024, 1024), Image.Resampling.LANCZOS).save(rough_path, optimize=True)
    paths["mesh_roughness"] = rough_path

    # 2. End-cap inner flared rim concentric micro-dimple normal & subtle albedo map
    dw, dh = 1024, 1024
    cx, cy = dw * 0.5, dh * 0.5
    yy, xx = np.mgrid[0:dh, 0:dw].astype(np.float32)
    nx_p = (xx - cx) / (dw * 0.44)
    ny_p = (yy - cy) / (dh * 0.40)
    rr = (np.abs(nx_p) ** 3.2 + np.abs(ny_p) ** 3.2) ** (1.0 / 3.2)
    ang = np.arctan2(ny_p, nx_p)
    dimple_h = np.ones((dh, dw), dtype=np.float32)
    dimple_shade = np.ones((dh, dw), dtype=np.float32)
    for r_idx, r_ring in enumerate((0.68, 0.74, 0.80, 0.86, 0.92)):
        n_dots = 46 + r_idx * 6
        phase_shift = (r_idx % 2) * (math.pi / n_dots)
        a_step = (2.0 * math.pi) / n_dots
        a_local = np.mod(ang + phase_shift + 0.5 * a_step, a_step) - 0.5 * a_step
        d_rad = (rr - r_ring)
        d_tan = a_local * r_ring * 0.88
        d_dot = np.hypot(d_rad, d_tan)
        dot_mask = np.clip((0.0145 - d_dot) / 0.0055, 0.0, 1.0)
        dimple_h -= dot_mask * 0.72
        dimple_shade -= dot_mask * 0.36

    dimple_h = np.clip(dimple_h, 0.0, 1.0)
    cap_rgb = np.zeros((dh, dw, 3), dtype=np.float32)
    cap_rgb[:, :, 0] = 200.0 * dimple_shade
    cap_rgb[:, :, 1] = 18.0 * dimple_shade
    cap_rgb[:, :, 2] = 20.0 * dimple_shade
    Image.fromarray(np.clip(cap_rgb, 0, 255).astype(np.uint8), mode="RGB").save(TEX_DIR / "cap_dimple_albedo.png")
    height_to_normal_png(dimple_h, strength=4.6, out_path=TEX_DIR / "cap_dimple_normal.png")
    paths["cap_dimple_albedo"] = TEX_DIR / "cap_dimple_albedo.png"
    paths["cap_dimple_normal"] = TEX_DIR / "cap_dimple_normal.png"

    # 3. Passive radiator debossed "SONY" logo (albedo + normal) — larger & zero wrap!
    rw, rh = 1024, 1024
    rad_base = Image.new("RGB", (rw, rh), (186, 16, 18))
    rad_h_img = Image.new("L", (rw, rh), 220)
    rd = ImageDraw.Draw(rad_base)
    rh_d = ImageDraw.Draw(rad_h_img)
    font_rad = load_font(FONT_SERIF_BOLD, 198)
    tracking = 16
    widths = [rd.textbbox((0, 0), ch, font=font_rad)[2] - rd.textbbox((0, 0), ch, font=font_rad)[0] for ch in "SONY"]
    total_w = sum(widths) + tracking * 3
    tx = (rw - total_w) // 2
    ty = rh // 2 - 112
    for ch, cw in zip("SONY", widths):
        rd.text((tx, ty), ch, font=font_rad, fill=(98, 9, 10))
        rh_d.text((tx, ty), ch, font=font_rad, fill=35)
        tx += cw + tracking
    rad_h_img = rad_h_img.filter(ImageFilter.GaussianBlur(radius=1.6))
    rad_base.save(TEX_DIR / "radiator_albedo.png")
    height_to_normal_png(np.array(rad_h_img, dtype=np.float32) / 255.0, strength=4.8, out_path=TEX_DIR / "radiator_normal.png")
    paths["radiator_albedo"] = TEX_DIR / "radiator_albedo.png"
    paths["radiator_normal"] = TEX_DIR / "radiator_normal.png"

    # 3b. Soft diffused woofer LED halo ring texture (realistic diffused glow behind woven mesh!)
    ww, wh = 512, 512
    wy, wx = np.mgrid[0:wh, 0:ww].astype(np.float32)
    wnx = (wx - ww * 0.5) / (ww * 0.42)
    wny = (wy - wh * 0.5) / (wh * 0.44)
    w_rr = (np.abs(wnx) ** 2.75 + np.abs(wny) ** 2.75) ** (1.0 / 2.75)
    w_ang = np.arctan2(wny, wnx)
    ring_band = np.exp(-((w_rr - 0.80) / 0.115) ** 2.0)
    dot_mod = 0.58 + 0.42 * (0.5 + 0.5 * np.cos(w_ang * 10.0)) ** 1.3
    glow_val = np.clip(ring_band * dot_mod * 1.05, 0.0, 1.0)
    w_rgba = np.zeros((wh, ww, 4), dtype=np.uint8)
    w_rgba[:, :, 0] = 255
    w_rgba[:, :, 1] = 248
    w_rgba[:, :, 2] = 240
    w_rgba[:, :, 3] = np.clip(glow_val * 205.0, 0, 255).astype(np.uint8)
    Image.fromarray(w_rgba, mode="RGBA").save(TEX_DIR / "woofer_glow.png")
    paths["woofer_glow"] = TEX_DIR / "woofer_glow.png"

    # 3c. Crisp bright center strobe LED hotspot texture (matching sony-srs-xb33-1/2!)
    sw_t, sh_t = 256, 256
    sy, sx = np.mgrid[0:sh_t, 0:sw_t].astype(np.float32)
    snx = (sx - sw_t * 0.5) / (sw_t * 0.28)
    sny = (sy - sh_t * 0.5) / (sh_t * 0.36)
    sr = np.hypot(snx, sny)
    st_core = np.exp(-(sr / 0.28) ** 2.0)
    st_halo = np.exp(-(sr / 0.72) ** 2.0) * 0.42
    st_a = np.clip((st_core + st_halo) * 255.0, 0, 255).astype(np.uint8)
    s_rgba = np.zeros((sh_t, sw_t, 4), dtype=np.uint8)
    s_rgba[:, :, 0] = 255
    s_rgba[:, :, 1] = 253
    s_rgba[:, :, 2] = 248
    s_rgba[:, :, 3] = st_a
    Image.fromarray(s_rgba, mode="RGBA").save(TEX_DIR / "strobe_glow.png")
    paths["strobe_glow"] = TEX_DIR / "strobe_glow.png"

    # 4. Ribbed / fluted LED diffuser normal map (vertical flutes matching img 1, 2, 4, 5!)
    lw, lh = 256, 1024
    yv = np.linspace(0.0, 1.0, lh, endpoint=False, dtype=np.float32)[:, None]
    flutes = 0.5 + 0.5 * np.sin(yv * 2.0 * math.pi * 116.0)
    flutes = np.broadcast_to(flutes, (lh, lw)).copy()
    height_to_normal_png(flutes, strength=6.5, out_path=TEX_DIR / "led_rib_normal.png")
    paths["led_rib_normal"] = TEX_DIR / "led_rib_normal.png"

    # 5. Top Control Panel (exact physical aspect ratio measured from curved top surface -> 1.000x!)
    # Draw at 2x supersampling for razor-sharp anti-aliased curves, rounded stroke ends & crisp text.
    theta_top_samples = [math.pi * 0.5 + (k / 200.0 - 0.5) * 0.90 for k in range(201)]
    def _top_pt(x_abs: float, y_target: float, radial_offset: float) -> tuple[float, float]:
        best_th = math.pi * 0.5
        best_err = 999.0
        for th in theta_top_samples:
            yy, _ = cross_section_yz(th, x_abs=x_abs)
            err = abs(yy - y_target)
            if err < best_err:
                best_err = err
                best_th = th
        return cross_section_yz(best_th, x_abs=x_abs, radial_offset=radial_offset)

    # Measure true curved arc depth along center (x=0) so texture matches curved surface 1:1
    arc_d = 0.0
    prev_yz = _top_pt(0.0, -TOP_PAD_HALF_D, 0.0010)
    for k in range(1, 33):
        yt = -TOP_PAD_HALF_D + (2.0 * TOP_PAD_HALF_D) * (k / 32.0)
        cur_yz = _top_pt(0.0, yt, 0.0010)
        arc_d += math.hypot(cur_yz[0] - prev_yz[0], cur_yz[1] - prev_yz[1])
        prev_yz = cur_yz

    ss = 2
    pw_out = 2048
    ph_out = int(round(pw_out * (arc_d / (2.0 * TOP_PAD_HALF_W))))
    pw, ph = pw_out * ss, ph_out * ss
    pad_im = Image.new("RGB", (pw, ph), (198, 18, 20))
    pad_h = Image.new("L", (pw, ph), 170)
    pd = ImageDraw.Draw(pad_im)
    phd = ImageDraw.Draw(pad_h)
    ink = (118, 12, 14)
    h_ink = 235

    def rline(dr, p0, p1, width, color):
        """Draw a line with crisp rounded end-caps (zero jagged corners)."""
        dr.line([p0, p1], fill=color, width=width)
        r = width * 0.5
        for px, py in (p0, p1):
            dr.ellipse([px - r, py - r, px + r, py + r], fill=color)

    # Pad icon centers from left (-X) to right (+X) when viewing speaker from front (-Y)
    xs = [int(v * ss) for v in (225, 500, 775, 1030, 1280, 1555, 1825)]
    cy_i = int(ph * 0.56)
    sw_i = 10 * ss

    def draw_dual(fn):
        fn(pd, ink)
        fn(phd, h_ink)

    # 1. Power icon (true mathematical circle!) + "CHARGE" label above
    f_tiny = load_font(FONT_SANS_BOLD, 28 * ss)
    def d_power(dr, c):
        cx0 = xs[0]
        r_p = 36 * ss
        # Draw crisp true circular arc with rounded end-caps
        dr.arc([cx0 - r_p, cy_i - r_p, cx0 + r_p, cy_i + r_p], start=-50, end=230, fill=c, width=sw_i)
        for ang_deg in (-50, 230):
            ang = math.radians(ang_deg)
            rc = r_p - sw_i * 0.5
            ex = cx0 + rc * math.cos(ang)
            ey = cy_i + rc * math.sin(ang)
            er = sw_i * 0.5
            dr.ellipse([ex - er, ey - er, ex + er, ey + er], fill=c)
        rline(dr, (cx0, cy_i - r_p - 10 * ss), (cx0, cy_i - 4 * ss), sw_i, c)
        dr.text((cx0 - 58 * ss, 36 * ss), "CHARGE", font=f_tiny, fill=c)
    draw_dual(d_power)

    # 2. Bluetooth icon (crisp rounded strokes)
    def d_bt(dr, c):
        cx0 = xs[1]
        rline(dr, (cx0, cy_i - 40 * ss), (cx0, cy_i + 40 * ss), sw_i, c)
        rline(dr, (cx0, cy_i - 40 * ss), (cx0 + 23 * ss, cy_i - 19 * ss), sw_i, c)
        rline(dr, (cx0 + 23 * ss, cy_i - 19 * ss), (cx0 - 21 * ss, cy_i + 19 * ss), sw_i, c)
        rline(dr, (cx0, cy_i + 40 * ss), (cx0 + 23 * ss, cy_i + 19 * ss), sw_i, c)
        rline(dr, (cx0 + 23 * ss, cy_i + 19 * ss), (cx0 - 21 * ss, cy_i - 19 * ss), sw_i, c)
    draw_dual(d_bt)

    # 3. Play / Pause icon (balanced triangle + rounded pause bars)
    def d_play(dr, c):
        cx0 = xs[2]
        dr.polygon([(cx0 - 40 * ss, cy_i - 28 * ss), (cx0 - 40 * ss, cy_i + 28 * ss), (cx0 - 4 * ss, cy_i)], fill=c)
        dr.rounded_rectangle([cx0 + 10 * ss, cy_i - 26 * ss, cx0 + 22 * ss, cy_i + 26 * ss], radius=3 * ss, fill=c)
        dr.rounded_rectangle([cx0 + 32 * ss, cy_i - 26 * ss, cx0 + 44 * ss, cy_i + 26 * ss], radius=3 * ss, fill=c)
    draw_dual(d_play)

    # 4. Volume Down (−)
    def d_minus(dr, c):
        cx0 = xs[3]
        rline(dr, (cx0 - 34 * ss, cy_i), (cx0 + 34 * ss, cy_i), sw_i + 2 * ss, c)
    draw_dual(d_minus)

    # 5. Volume Up (+) — true symmetric cross with rounded caps!
    def d_plus(dr, c):
        cx0 = xs[4]
        arm = 34 * ss
        rline(dr, (cx0 - arm, cy_i), (cx0 + arm, cy_i), sw_i + 2 * ss, c)
        rline(dr, (cx0, cy_i - arm), (cx0, cy_i + arm), sw_i + 2 * ss, c)
    draw_dual(d_plus)

    # 6. LIVE / STAMINA
    f_live = load_font(FONT_SANS_BOLD, 48 * ss)
    f_stam = load_font(FONT_SANS_BOLD, 24 * ss)
    def d_live(dr, c):
        cx0 = xs[5]
        dr.text((cx0 - 54 * ss, cy_i - 27 * ss), "LIVE", font=f_live, fill=c)
        dr.text((cx0 - 62 * ss, 38 * ss), "— STAMINA", font=f_stam, fill=c)
    draw_dual(d_live)

    # 7. NFC N-mark (clean inner N separated clearly from outer rounded square!)
    def d_nfc(dr, c):
        cx0 = xs[6]
        bs = 36 * ss
        ns = 15 * ss
        dr.rounded_rectangle([cx0 - bs, cy_i - bs, cx0 + bs, cy_i + bs], radius=10 * ss, outline=c, width=8 * ss)
        rline(dr, (cx0 - ns, cy_i + ns), (cx0 - ns, cy_i - ns), 7 * ss, c)
        rline(dr, (cx0 - ns, cy_i - ns), (cx0 + ns, cy_i + ns), 7 * ss, c)
        rline(dr, (cx0 + ns, cy_i + ns), (cx0 + ns, cy_i - ns), 7 * ss, c)
    draw_dual(d_nfc)

    pad_im = pad_im.resize((pw_out, ph_out), Image.Resampling.LANCZOS)
    pad_h = pad_h.resize((pw_out, ph_out), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(radius=1.0))
    pad_im.save(TEX_DIR / "top_panel_albedo.png")
    height_to_normal_png(np.array(pad_h, dtype=np.float32) / 255.0, strength=2.6, out_path=TEX_DIR / "top_panel_normal.png")
    paths["top_panel_albedo"] = TEX_DIR / "top_panel_albedo.png"
    paths["top_panel_normal"] = TEX_DIR / "top_panel_normal.png"

    # 6. Rear Recessed Port Bay Legend Texture (1536 x 420)
    # Viewed from behind (+Y looking toward -Y): left = USB-A, USB-C, BATT/LIGHT, PARTY, ST PAIR
    bw, bh = 1536, 420
    bay_im = Image.new("RGB", (bw, bh), (104, 114, 118))
    bd = ImageDraw.Draw(bay_im)
    dark_txt = (24, 28, 30)
    f_lbl = load_font(FONT_SANS_BOLD, 34)
    f_sml = load_font(FONT_SANS_BOLD, 28)

    # Outer subtle dark border groove
    bd.rounded_rectangle([14, 14, bw - 14, bh - 14], radius=76, outline=(52, 58, 62), width=12)

    # USB-A legend (left ~ x=220)
    bd.text((100, 326), "DC OUT ONLY", font=f_lbl, fill=dark_txt)
    bd.rectangle([168, 56, 272, 100], outline=dark_txt, width=4)
    bd.line([180, 78, 260, 78], fill=dark_txt, width=3)
    bd.ellipse([186, 112, 212, 138], outline=dark_txt, width=3)
    bd.ellipse([232, 112, 258, 138], outline=dark_txt, width=3)
    bd.text((193, 110), "+", font=f_sml, fill=dark_txt)
    bd.text((240, 108), "-", font=f_sml, fill=dark_txt)

    # USB-C legend (~ x=530)
    bd.text((466, 326), "DC IN 5V", font=f_lbl, fill=dark_txt)
    # Small indicator hole dot above USB-C
    bd.ellipse([524, 118, 550, 144], fill=(16, 18, 20))

    # BATT / -LIGHT (~ x=865)
    bd.text((775, 42), "— LIGHT", font=f_lbl, fill=dark_txt)
    bd.text((826, 284), "BATT", font=f_lbl, fill=dark_txt)

    # PARTY (~ x=1110)
    bd.ellipse([1096, 52, 1124, 80], fill=(42, 46, 48))
    bd.text((1058, 284), "PARTY", font=f_lbl, fill=dark_txt)

    # ST PAIR (~ x=1355)
    bd.ellipse([1342, 52, 1370, 80], fill=(42, 46, 48))
    bd.text((1290, 284), "ST PAIR", font=f_lbl, fill=dark_txt)

    bay_im.save(TEX_DIR / "rear_bay_albedo.png")
    paths["rear_bay_albedo"] = TEX_DIR / "rear_bay_albedo.png"

    return paths


# ---------------------------------------------------------------------------
# Blender Scene & Material Helpers
# ---------------------------------------------------------------------------

def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30
    scene.frame_start = 1
    scene.frame_end = 120  # exact 4.0-second seamless loop


def load_packed_image(path: Path, colorspace: str = "sRGB") -> bpy.types.Image:
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def make_pbr_mat(
    name: str,
    hex_color: int,
    *,
    roughness: float = 0.5,
    metallic: float = 0.0,
    coat_weight: float = 0.0,
    albedo_path: Path | None = None,
    normal_path: Path | None = None,
    normal_strength: float = 1.0,
    rough_path: Path | None = None,
    use_alpha_mask: bool = False,
    double_sided: bool = False,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*hex_to_linear(hex_color), 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat_weight > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
        bsdf.inputs["Coat Roughness"].default_value = 0.35

    uv = nt.nodes.new("ShaderNodeUVMap")
    uv.uv_map = "UVMap"

    if albedo_path is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = load_packed_image(albedo_path, "sRGB")
        tex.extension = "EXTEND" if not use_alpha_mask else "REPEAT"
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if use_alpha_mask:
            # Greater-than threshold gives crisp glTF MASK alpha with zero sorting issues
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
            mat.alpha_threshold = 0.45 if hasattr(mat, "alpha_threshold") else 0.45
            if hasattr(mat, "blend_method"):
                mat.blend_method = "CLIP"

    if rough_path is not None:
        rtex = nt.nodes.new("ShaderNodeTexImage")
        rtex.image = load_packed_image(rough_path, "Non-Color")
        nt.links.new(uv.outputs["UV"], rtex.inputs["Vector"])
        nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])

    if normal_path is not None:
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = load_packed_image(normal_path, "Non-Color")
        nt.links.new(uv.outputs["UV"], ntex.inputs["Vector"])
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(ntex.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def make_emissive_led_mat(
    name: str,
    base_rgb: tuple[float, float, float],
    emission_rgb: tuple[float, float, float],
    strength: float,
    *,
    roughness: float = 0.18,
    normal_path: Path | None = None,
    normal_strength: float = 0.85,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb_to_linear(base_rgb), 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.05
    bsdf.inputs["Emission Color"].default_value = (*rgb_to_linear(emission_rgb), 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    if normal_path is not None:
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "UVMap"
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = load_packed_image(normal_path, "Non-Color")
        nt.links.new(uv.outputs["UV"], ntex.inputs["Vector"])
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(ntex.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def finalize_mesh(name: str, bm: bmesh.types.BMesh, mat: bpy.types.Material | None, parent=None, smooth: bool = True) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    return obj


# ---------------------------------------------------------------------------
# Geometry Builders
# ---------------------------------------------------------------------------

def build_mesh_grille(tex: dict[str, Path], parent) -> bpy.types.Object:
    """Central woven red fabric grille barrel with clean wrap UV (no front seam!)."""
    mat_mesh = make_pbr_mat(
        "Mat_Fabric_Mesh_Red",
        COL_MESH_RED,
        roughness=0.68,
        albedo_path=tex["mesh_albedo"],
        normal_path=tex["mesh_normal"],
        normal_strength=0.72,
        rough_path=tex["mesh_roughness"],
        use_alpha_mask=True,
        double_sided=True,
    )

    n_theta = 128
    n_x = 40
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Compute cumulative arc-length around cross-section (theta in [-pi, +pi]) so EVERY mesh hole
    # stays uniformly round/hexagonal from top to bottom on BOTH front and rear (zero vertical stretching!).
    thetas = [(j / n_theta - 0.5) * 2.0 * math.pi for j in range(n_theta + 1)]
    pts_mid = [cross_section_yz(th, x_abs=0.0) for th in thetas]
    arc = [0.0]
    for j in range(1, n_theta + 1):
        dy = pts_mid[j][0] - pts_mid[j - 1][0]
        dz = pts_mid[j][1] - pts_mid[j - 1][1]
        arc.append(arc[-1] + math.hypot(dy, dz))
    total_arc = arc[-1]
    # Shift so theta=0 (front center) sits cleanly at V = 0.5!
    v_at_front = arc[n_theta // 2] / total_arc
    v_coords = [0.5 + (a / total_arc - v_at_front) for a in arc]

    rings = []
    for j, theta in enumerate(thetas):
        xl_in = ring_center_x(-1, theta) + RING_HALF_WIDTH
        xr_in = ring_center_x(+1, theta) - RING_HALF_WIDTH
        row = []
        for i in range(n_x + 1):
            u_frac = i / n_x
            x = xl_in + u_frac * (xr_in - xl_in)
            y, z = cross_section_yz(theta, x_abs=abs(x))
            row.append(bm.verts.new((x, y, z)))
        rings.append(row)

    for j in range(n_theta):
        v0 = v_coords[j]
        v1 = v_coords[j + 1]
        for i in range(n_x):
            u0 = i / n_x
            u1 = (i + 1) / n_x
            f = bm.faces.new((rings[j][i], rings[j][i + 1], rings[j + 1][i + 1], rings[j + 1][i]))
            f.smooth = True
            uvs = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
            for loop, uv_co in zip(f.loops, uvs):
                loop[uv_layer].uv = uv_co

    # Flip outward if needed so normals face away from center axis
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finalize_mesh("Grille_Mesh", bm, mat_mesh, parent=parent, smooth=True)


def build_inner_acoustic_core(parent) -> bpy.types.Object:
    """Dark internal baffle sitting recessed behind the perforated fabric grille.

    Leaves two oval-rectangular cutouts on the front face around the X-Balanced woofers
    and center strobe so they sit cleanly behind the open mesh holes.
    """
    mat_baffle = make_pbr_mat("Mat_Inner_Baffle", COL_BAFFLE_DARK, roughness=0.90)
    n_theta = 96
    n_x = 32
    bm = bmesh.new()
    rings = []
    for j in range(n_theta):
        theta = (j / n_theta - 0.5) * 2.0 * math.pi
        xl_in = ring_center_x(-1, theta) + RING_HALF_WIDTH - 0.002
        xr_in = ring_center_x(+1, theta) - RING_HALF_WIDTH + 0.002
        row = []
        for i in range(n_x + 1):
            u = i / n_x
            x = xl_in + u * (xr_in - xl_in)
            # Recessed deeper on front (-Y) to give real parallax cavity for woofers + LEDs
            recess = -0.0068 if math.cos(theta) > 0.35 else -0.0022
            y, z = cross_section_yz(theta, x_abs=abs(x), radial_offset=recess)
            row.append(bm.verts.new((x, y, z)))
        rings.append(row)

    for j in range(n_theta):
        jn = (j + 1) % n_theta
        for i in range(n_x):
            bm.faces.new((rings[j][i], rings[j][i + 1], rings[jn][i + 1], rings[jn][i])).smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finalize_mesh("Inner_Acoustic_Core", bm, mat_baffle, parent=parent, smooth=True)


def build_led_rings(tex: dict[str, Path], parent) -> tuple[bpy.types.Material, bpy.types.Material]:
    """Build Left & Right wrap-around LED line light strips.

    Front/top/bottom segment: fluted translucent glowing diffuser (animated RGB!).
    Rear segment: glossy smoked dark charcoal strip matching sony-srs-xb33-3.jpg!
    """
    mat_left = make_emissive_led_mat(
        "LED_Line_Left",
        base_rgb=(1.0, 0.72, 0.0),
        emission_rgb=(1.0, 0.62, 0.0),
        strength=3.4,
        roughness=0.14,
        normal_path=tex["led_rib_normal"],
        normal_strength=1.25,
    )
    mat_right = make_emissive_led_mat(
        "LED_Line_Right",
        base_rgb=(1.0, 0.72, 0.0),
        emission_rgb=(1.0, 0.62, 0.0),
        strength=3.4,
        roughness=0.14,
        normal_path=tex["led_rib_normal"],
        normal_strength=1.25,
    )
    mat_rear = make_pbr_mat("Mat_LED_Rear_Smoked", COL_RING_REAR_DARK, roughness=0.14, metallic=0.18, coat_weight=0.7)

    for side, name, mat_glow in ((-1, "LED_Line_Left", mat_left), (1, "LED_Line_Right", mat_right)):
        bm_glow = bmesh.new()
        uv_g = bm_glow.loops.layers.uv.new("UVMap")
        bm_dark = bmesh.new()
        uv_d = bm_dark.loops.layers.uv.new("UVMap")

        n_theta = 128
        # Active diffuser spans front + top + bottom (theta in [-1.96, +1.96] rad, ~225°!)
        # Rear smoked plastic spans the back (matching img 3 cleanly!).
        def make_arc(bm, uvl, theta_list, r_off):
            rows = []
            for k, theta in enumerate(theta_list):
                xc = ring_center_x(side, theta)
                x0 = xc - RING_HALF_WIDTH - 0.00015
                x1 = xc + RING_HALF_WIDTH + 0.00015
                # Slight chamfered protrusion for authentic flush diffuser look
                y0, z0 = cross_section_yz(theta, x_abs=abs(x0), radial_offset=r_off - 0.0003)
                ym, zm = cross_section_yz(theta, x_abs=abs(xc), radial_offset=r_off + 0.00035)
                y1, z1 = cross_section_yz(theta, x_abs=abs(x1), radial_offset=r_off - 0.0003)
                rows.append((
                    bm.verts.new((x0, y0, z0)),
                    bm.verts.new((xc, ym, zm)),
                    bm.verts.new((x1, y1, z1)),
                ))
            for k in range(len(theta_list) - 1):
                v0 = k / max(1, len(theta_list) - 1)
                v1 = (k + 1) / max(1, len(theta_list) - 1)
                for c in range(2):
                    f = bm.faces.new((rows[k][c], rows[k][c + 1], rows[k + 1][c + 1], rows[k + 1][c]))
                    f.smooth = True
                    u0 = c * 0.5
                    u1 = (c + 1) * 0.5
                    for loop, uv_co in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                        loop[uvl].uv = uv_co
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

        glow_lim = 1.80  # rad from front center (-Y) -> clean front/top/bottom diffuser, clean dark rear!
        thetas_glow = [-glow_lim + (2.0 * glow_lim) * k / 80 for k in range(81)]
        thetas_rear = [glow_lim + (2.0 * math.pi - 2.0 * glow_lim) * k / 48 for k in range(49)]

        make_arc(bm_glow, uv_g, thetas_glow, 0.00055)
        make_arc(bm_dark, uv_d, thetas_rear, 0.00025)

        finalize_mesh(name, bm_glow, mat_glow, parent=parent, smooth=True)
        finalize_mesh(f"LED_Rear_Strip_{'Left' if side < 0 else 'Right'}", bm_dark, mat_rear, parent=parent, smooth=True)

    return mat_left, mat_right


def build_end_caps_and_radiators(tex: dict[str, Path], parent) -> tuple[bpy.types.Object, bpy.types.Object]:
    """Build Left & Right red rubberized end caps with micro-dimpled funnel recess,
    black rubber surround, and passive radiator plates with debossed SONY logos.
    """
    mat_cap = make_pbr_mat("Mat_EndCap_Red", COL_CAP_RED, roughness=0.46, coat_weight=0.18)
    mat_cap_dimple = make_pbr_mat(
        "Mat_EndCap_Dimple_Red",
        COL_CAP_RED,
        roughness=0.52,
        coat_weight=0.10,
        albedo_path=tex["cap_dimple_albedo"],
        normal_path=tex["cap_dimple_normal"],
        normal_strength=1.25,
    )
    mat_surround = make_pbr_mat("Mat_Radiator_Surround", COL_SURROUND_BLACK, roughness=0.62)
    mat_radiator = make_pbr_mat(
        "Mat_Passive_Radiator_Red",
        COL_RAD_RED,
        roughness=0.48,
        coat_weight=0.14,
        albedo_path=tex["radiator_albedo"],
        normal_path=tex["radiator_normal"],
        normal_strength=1.15,
    )

    radiators = []
    n_theta = 112

    for side in (-1, 1):
        label = "Left" if side < 0 else "Right"
        bm_cap = bmesh.new()
        bm_dim = bmesh.new()
        uv_dim = bm_dim.loops.layers.uv.new("UVMap")
        bm_sur = bmesh.new()

        # Outer shell rings from LED ring edge out to end face rim
        cap_stations = []
        n_outer = 10
        for s in range(n_outer + 1):
            t = s / n_outer
            ring = []
            for j in range(n_theta):
                theta = (j / n_theta) * 2.0 * math.pi
                x_in = ring_center_x(side, theta) + side * (RING_HALF_WIDTH + 0.0001)
                x_out = side * (HALF_W - 0.0052)
                x = x_in + (x_out - x_in) * t
                y, z = cross_section_yz(theta, x_abs=abs(x), radial_offset=0.0003 * (1.0 - t))
                ring.append(bm_cap.verts.new((x, y, z)))
            cap_stations.append(ring)

        # Rounded front corner rounding onto end face lip
        lip_steps = 8
        for s in range(1, lip_steps + 1):
            ang = (s / lip_steps) * (math.pi * 0.52)
            ring = []
            for j in range(n_theta):
                theta = (j / n_theta) * 2.0 * math.pi
                x_edge = side * (HALF_W - 0.0052 + 0.0052 * math.sin(ang))
                y0, z0 = cross_section_yz(theta, x_abs=HALF_W - 0.0052)
                # Pull smoothly inward from outer edge toward funnel lip
                shrink = 1.0 - 0.145 * (1.0 - math.cos(ang))
                y = y0 * shrink
                z = BODY_Z_MID + (z0 - BODY_Z_MID) * shrink
                ring.append(bm_cap.verts.new((x_edge, y, z)))
            cap_stations.append(ring)

        for s in range(len(cap_stations) - 1):
            for j in range(n_theta):
                jn = (j + 1) % n_theta
                f = bm_cap.faces.new((cap_stations[s][j], cap_stations[s][jn], cap_stations[s + 1][jn], cap_stations[s + 1][j]))
                f.smooth = True
        bmesh.ops.recalc_face_normals(bm_cap, faces=bm_cap.faces)
        finalize_mesh(f"EndCap_{label}", bm_cap, mat_cap, parent=parent, smooth=True)

        # Inner flared funnel rim with concentric micro-dimple pattern!
        # Starts right where cap outer lip ends (shrink = 0.855) and curves down inward to surround (shrink = 0.62)
        funnel_rings = []
        n_fun = 9
        for s in range(n_fun + 1):
            t = s / n_fun
            ring = []
            for j in range(n_theta):
                theta = (j / n_theta) * 2.0 * math.pi
                y0, z0 = cross_section_yz(theta, x_abs=HALF_W - 0.0052)
                shrink = 0.865 - 0.245 * (t ** 0.82)
                depth = 0.0155 * (t ** 1.15)
                x = side * (HALF_W - 0.0001 - depth)
                y = y0 * shrink
                z = BODY_Z_MID + (z0 - BODY_Z_MID) * shrink
                ring.append(bm_dim.verts.new((x, y, z)))
            funnel_rings.append(ring)

        for s in range(n_fun):
            for j in range(n_theta):
                jn = (j + 1) % n_theta
                verts_f = (funnel_rings[s][j], funnel_rings[s][jn], funnel_rings[s + 1][jn], funnel_rings[s + 1][j])
                f = bm_dim.faces.new(verts_f)
                f.smooth = True
                for loop in f.loops:
                    # Planar projection UV centered on end cap face so concentric rings map flawlessly!
                    vy = loop.vert.co.y / (HALF_D * 0.90)
                    vz = (loop.vert.co.z - BODY_Z_MID) / (HALF_H * 0.90)
                    loop[uv_dim].uv = (0.5 + vy * 0.44, 0.5 + vz * 0.40)

        # Ensure funnel normals point outward toward the camera viewing the end cap
        bm_dim.normal_update()
        for f in bm_dim.faces:
            c = f.calc_center_median()
            radial = Vector((0.0, c.y, c.z - BODY_Z_MID)).normalized()
            desired = Vector((side * 0.65, -radial.y * 0.75, -radial.z * 0.75))
            if f.normal.dot(desired) < 0:
                f.normal_flip()
        finalize_mesh(f"EndCap_Funnel_{label}", bm_dim, mat_cap_dimple, parent=parent, smooth=True)

        # Recessed black rubber surround roll around the passive radiator
        sur_rings = []
        for s in range(10):
            t = s / 9.0
            ang = t * math.pi
            ring = []
            for j in range(n_theta):
                theta = (j / n_theta) * 2.0 * math.pi
                y0, z0 = cross_section_yz(theta, x_abs=HALF_W - 0.0052)
                shrink = 0.64 - 0.145 * t
                # Roll profile bulges slightly outward inside the recess
                x = side * (HALF_W - 0.0155 + 0.0038 * math.sin(ang) - 0.0020 * t)
                y = y0 * shrink
                z = BODY_Z_MID + (z0 - BODY_Z_MID) * shrink
                ring.append(bm_sur.verts.new((x, y, z)))
            sur_rings.append(ring)

        for s in range(len(sur_rings) - 1):
            for j in range(n_theta):
                jn = (j + 1) % n_theta
                f = bm_sur.faces.new((sur_rings[s][j], sur_rings[s][jn], sur_rings[s + 1][jn], sur_rings[s + 1][j]))
                f.smooth = True
        bm_sur.normal_update()
        for f in bm_sur.faces:
            if f.normal.dot(Vector((side, 0, 0))) < 0:
                f.normal_flip()
        finalize_mesh(f"Radiator_Surround_{label}", bm_sur, mat_surround, parent=parent, smooth=True)

        # Flat-ish matte red Passive Radiator diaphragm plate (pivot at center for pump animation!)
        bm_rad = bmesh.new()
        uv_rad = bm_rad.loops.layers.uv.new("UVMap")
        rad_x = side * (HALF_W - 0.0168)
        outer_v = []
        mid_v = []
        center_v = bm_rad.verts.new((side * 0.0014, 0.0, 0.0))
        for j in range(n_theta):
            theta = (j / n_theta) * 2.0 * math.pi
            y0, z0 = cross_section_yz(theta, x_abs=HALF_W - 0.0052)
            outer_v.append(bm_rad.verts.new((0.0, y0 * 0.51, (z0 - BODY_Z_MID) * 0.51)))
            mid_v.append(bm_rad.verts.new((side * 0.0012, y0 * 0.44, (z0 - BODY_Z_MID) * 0.44)))

        for j in range(n_theta):
            jn = (j + 1) % n_theta
            f1 = bm_rad.faces.new((outer_v[j], outer_v[jn], mid_v[jn], mid_v[j]))
            f2 = bm_rad.faces.new((mid_v[j], mid_v[jn], center_v))
            for f in (f1, f2):
                f.smooth = True
        bm_rad.normal_update()
        for f in bm_rad.faces:
            if f.normal.dot(Vector((side, 0, 0))) < 0:
                f.normal_flip()
            for loop in f.loops:
                # Orient SONY text upright, centered, and strictly within [0.06, 0.94] (ZERO tiling wrap!)
                uy = loop.vert.co.y * (1.0 if side > 0 else -1.0)
                uz = loop.vert.co.z
                loop[uv_rad].uv = (0.5 + uy / (HALF_D * 1.15), 0.5 + uz / (HALF_H * 1.15))

        rad_obj = finalize_mesh(f"Radiator_{label}", bm_rad, mat_radiator, parent=parent, smooth=True)
        rad_obj.location = (rad_x, 0.0, BODY_Z_MID)
        radiators.append(rad_obj)

    return radiators[0], radiators[1]


def build_internal_drivers_and_lights(tex: dict[str, Path], parent) -> tuple[
    bpy.types.Object, bpy.types.Object, bpy.types.Object,
    bpy.types.Material, bpy.types.Material, bpy.types.Material,
]:
    """Two X-Balanced Speaker cones + soft diffused halo glow cards + soft center strobe."""
    mat_cone = make_pbr_mat("Mat_Woofer_Cone", COL_WOOFER_CONE, roughness=0.40, metallic=0.18)

    def make_glow_card_mat(name: str, img_path: Path, emission_rgb: tuple[float, float, float], strength: float) -> bpy.types.Material:
        mat = bpy.data.materials.new(name=name)
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (*rgb_to_linear(emission_rgb), 1.0)
        bsdf.inputs["Roughness"].default_value = 0.2
        bsdf.inputs["Emission Color"].default_value = (*rgb_to_linear(emission_rgb), 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "UVMap"
        itex = nt.nodes.new("ShaderNodeTexImage")
        itex.image = load_packed_image(img_path, "sRGB")
        itex.extension = "CLIP"
        nt.links.new(uv.outputs["UV"], itex.inputs["Vector"])
        nt.links.new(itex.outputs["Alpha"], bsdf.inputs["Alpha"])
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
        return mat

    mat_wl = make_glow_card_mat("LED_Woofer_Left", tex["woofer_glow"], (1.0, 0.94, 0.88), 3.4)
    mat_wr = make_glow_card_mat("LED_Woofer_Right", tex["woofer_glow"], (1.0, 0.94, 0.88), 3.4)
    mat_strobe = make_glow_card_mat("LED_Strobe_Center", tex["strobe_glow"], (1.0, 0.98, 0.95), 5.8)

    cones = []
    driver_xs = (-0.0375, 0.0375)
    front_y = -HALF_D + 0.0056

    for side, x_drv, mat_w in ((-1, driver_xs[0], mat_wl), (1, driver_xs[1], mat_wr)):
        label = "Left" if side < 0 else "Right"
        bm_c = bmesh.new()
        n_ang = 48
        rx, rz = 0.022, 0.026
        def sq_pt(ang, sx, sz):
            ca, sa = math.cos(ang), math.sin(ang)
            p = 2.75
            px = math.copysign(abs(ca) ** (2.0 / p), ca) * sx
            pz = math.copysign(abs(sa) ** (2.0 / p), sa) * sz
            return px, pz

        r_outer = [bm_c.verts.new((sq_pt(a, rx, rz)[0], 0.0, sq_pt(a, rx, rz)[1])) for a in (2*math.pi*k/n_ang for k in range(n_ang))]
        r_mid = [bm_c.verts.new((sq_pt(a, rx*0.64, rz*0.62)[0], 0.0052, sq_pt(a, rx*0.64, rz*0.62)[1])) for a in (2*math.pi*k/n_ang for k in range(n_ang))]
        r_cap = [bm_c.verts.new((sq_pt(a, rx*0.34, rz*0.30)[0], 0.0036, sq_pt(a, rx*0.34, rz*0.30)[1])) for a in (2*math.pi*k/n_ang for k in range(n_ang))]
        v_ctr = bm_c.verts.new((0.0, 0.0022, 0.0))

        for k in range(n_ang):
            kn = (k + 1) % n_ang
            bm_c.faces.new((r_outer[k], r_mid[k], r_mid[kn], r_outer[kn])).smooth = True
            bm_c.faces.new((r_mid[k], r_cap[k], r_cap[kn], r_mid[kn])).smooth = True
            bm_c.faces.new((r_cap[k], v_ctr, r_cap[kn])).smooth = True

        bm_c.normal_update()
        for f in bm_c.faces:
            if f.normal.dot(Vector((0, -1, 0))) < 0:
                f.normal_flip()
        cone_obj = finalize_mesh(f"Woofer_Cone_{label}", bm_c, mat_cone, parent=parent, smooth=True)
        cone_obj.location = (x_drv, front_y, BODY_Z_MID + 0.001)
        cones.append(cone_obj)

        # Soft diffused glowing woofer halo quad seated cleanly behind the perforated front mesh
        bm_led = bmesh.new()
        uv_l = bm_led.loops.layers.uv.new("UVMap")
        hw_l, hh_l = 0.0305, 0.0335
        v0 = bm_led.verts.new((x_drv - hw_l, front_y - 0.0020, BODY_Z_MID + 0.001 - hh_l))
        v1 = bm_led.verts.new((x_drv + hw_l, front_y - 0.0020, BODY_Z_MID + 0.001 - hh_l))
        v2 = bm_led.verts.new((x_drv + hw_l, front_y - 0.0020, BODY_Z_MID + 0.001 + hh_l))
        v3 = bm_led.verts.new((x_drv - hw_l, front_y - 0.0020, BODY_Z_MID + 0.001 + hh_l))
        f = bm_led.faces.new((v0, v1, v2, v3))
        bm_led.normal_update()
        if f.normal.dot(Vector((0, -1, 0))) < 0:
            f.normal_flip()
        for loop, uvc in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop[uv_l].uv = uvc
        finalize_mesh(f"LED_Woofer_{label}", bm_led, mat_w, parent=parent, smooth=False)

    # Soft diffused center white strobe glow quad (pivoted at center for subtle beat scale pulse!)
    bm_st = bmesh.new()
    uv_s = bm_st.loops.layers.uv.new("UVMap")
    sw_q, sh_q = 0.0155, 0.0215
    v0 = bm_st.verts.new((-sw_q, 0.0, -sh_q))
    v1 = bm_st.verts.new((+sw_q, 0.0, -sh_q))
    v2 = bm_st.verts.new((+sw_q, 0.0, +sh_q))
    v3 = bm_st.verts.new((-sw_q, 0.0, +sh_q))
    fs = bm_st.faces.new((v0, v1, v2, v3))
    bm_st.normal_update()
    if fs.normal.dot(Vector((0, -1, 0))) < 0:
        fs.normal_flip()
    for loop, uvc in zip(fs.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv_s].uv = uvc
    strobe_obj = finalize_mesh("LED_Strobe_Center", bm_st, mat_strobe, parent=parent, smooth=False)
    strobe_obj.location = (0.0, front_y - 0.0025, BODY_Z_MID + 0.001)

    return cones[0], cones[1], strobe_obj, mat_wl, mat_wr, mat_strobe


def build_top_control_panel(tex: dict[str, Path], parent) -> None:
    """Flush pill-shaped red rubber button pad with clean stadium topology:
    - Exact binary-search projection onto the curved top spine (zero LUT stepping)
    - Pure-quad straight center strip (100% linear UV interpolation across all 7 icons!)
    - Clean centered semicircle fans at both ends (zero n-gons, zero dimples!)
    - Smooth 4-step rounded bevel skirt (zero corner pinching, zero grey specular streaks!)
    """
    mat_pad = make_pbr_mat(
        "Mat_Top_Panel_Red",
        COL_PAD_RED,
        roughness=0.50,
        coat_weight=0.04,
        albedo_path=tex["top_panel_albedo"],
        normal_path=tex["top_panel_normal"],
        normal_strength=0.65,
    )
    pad_half_w = TOP_PAD_HALF_W         # 6.25 cm -> 12.50 cm wide
    pad_half_d = TOP_PAD_HALF_D         # 1.15 cm ->  2.30 cm deep
    lim_x = pad_half_w - pad_half_d     # straight center half-length (5.10 cm)

    def top_point_at_y(x_abs: float, y_target: float, radial_offset: float) -> tuple[float, float]:
        """Exact bisection lookup: cross_section_yz(theta).y decreases monotonically with theta near pi/2."""
        lo = math.pi * 0.5 - 0.45
        hi = math.pi * 0.5 + 0.45
        for _ in range(28):
            mid = 0.5 * (lo + hi)
            yy, _ = cross_section_yz(mid, x_abs=x_abs)
            # y = -cos(theta) INCREASES monotonically with theta near pi/2
            if yy < y_target:
                lo = mid
            else:
                hi = mid
        return cross_section_yz(0.5 * (lo + hi), x_abs=x_abs, radial_offset=radial_offset)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    def make_v(ix: float, iy: float, h_off: float):
        ys, zs = top_point_at_y(abs(ix), iy, h_off)
        uv = (0.5 + ix / (2.0 * pad_half_w), 0.5 + iy / (2.0 * pad_half_d))
        return bm.verts.new((ix, ys, zs)), uv

    def add_face(items, smooth=True):
        f = bm.faces.new([v for v, _ in items])
        f.smooth = smooth
        for loop, (_, uv_co) in zip(f.loops, items):
            loop[uv_layer].uv = uv_co
        return f

    # Build stadium perimeter ordered CCW as exact matching points:
    # Top straight (+y): right->left (n_str+1 verts, indices 0..n_str)
    # Left semicircle:   top->bottom (n_arc-1 interior verts + bottom endpoint)
    # Bottom straight:   left->right
    # Right semicircle:  bottom->top
    n_str = 24
    n_arc = 24
    flat_s = 0.86
    flat_h = 0.00105

    # 1. Pure-quad center strip across [-lim_x, +lim_x] x [-r_flat, +r_flat] (ny_c = 2 -> exact manifold join!)
    r_flat = flat_s * pad_half_d
    ny_c = 2
    grid_c = []
    for j in range(ny_c + 1):
        iy = (-1.0 + 2.0 * j / ny_c) * r_flat
        row = [make_v(-lim_x + (2.0 * lim_x) * i / n_str, iy, flat_h) for i in range(n_str + 1)]
        grid_c.append(row)
    # Build faces with guaranteed outward/upward normals (no fragile recalc on open shell!)
    flat_faces = []
    for j in range(ny_c):
        for i in range(n_str):
            flat_faces.append(add_face((grid_c[j][i], grid_c[j][i + 1], grid_c[j + 1][i + 1], grid_c[j + 1][i])))

    ctr_l = grid_c[1][0]
    ctr_r = grid_c[1][n_str]

    left_arc = [grid_c[2][0]]
    for k in range(1, n_arc):
        ang = math.pi * 0.5 + math.pi * (k / n_arc)
        left_arc.append(make_v(-lim_x + r_flat * math.cos(ang), r_flat * math.sin(ang), flat_h))
    left_arc.append(grid_c[0][0])
    for k in range(n_arc):
        flat_faces.append(add_face((ctr_l, left_arc[k], left_arc[k + 1])))

    right_arc = [grid_c[0][n_str]]
    for k in range(1, n_arc):
        ang = -math.pi * 0.5 + math.pi * (k / n_arc)
        right_arc.append(make_v(+lim_x + r_flat * math.cos(ang), r_flat * math.sin(ang), flat_h))
    right_arc.append(grid_c[2][n_str])
    for k in range(n_arc):
        flat_faces.append(add_face((ctr_r, right_arc[k], right_arc[k + 1])))

    top_loop_pts = []
    for i in range(n_str, -1, -1):
        top_loop_pts.append((grid_c[ny_c][i], -lim_x + (2.0 * lim_x) * i / n_str, r_flat))
    for k in range(1, n_arc):
        ang = math.pi * 0.5 + math.pi * (k / n_arc)
        top_loop_pts.append((left_arc[k], -lim_x + r_flat * math.cos(ang), r_flat * math.sin(ang)))
    for i in range(n_str + 1):
        top_loop_pts.append((grid_c[0][i], -lim_x + (2.0 * lim_x) * i / n_str, -r_flat))
    for k in range(1, n_arc):
        ang = -math.pi * 0.5 + math.pi * (k / n_arc)
        top_loop_pts.append((right_arc[k], +lim_x + r_flat * math.cos(ang), r_flat * math.sin(ang)))

    def expand_pt(ix: float, iy: float, s: float) -> tuple[float, float]:
        ratio = s / flat_s
        if abs(ix) <= lim_x + 1e-6:
            return (ix, iy * ratio)
        cx = math.copysign(lim_x, ix)
        return (cx + (ix - cx) * ratio, iy * ratio)

    bevel_specs = [
        (0.92, 0.00095),
        (0.96, 0.00072),
        (0.99, 0.00040),
        (1.00, 0.00005),
        (1.00, -0.00075),
    ]
    prev_ring = [item for item, _, _ in top_loop_pts]
    n_p = len(top_loop_pts)
    bevel_faces = []
    for s, h_off in bevel_specs:
        cur_ring = []
        for _, ix, iy in top_loop_pts:
            ex, ey = expand_pt(ix, iy, s)
            cur_ring.append(make_v(ex, ey, h_off))
        for k in range(n_p):
            kn = (k + 1) % n_p
            bevel_faces.append(add_face((prev_ring[k], cur_ring[k], cur_ring[kn], prev_ring[kn])))
        prev_ring = cur_ring

    bm.normal_update()
    for f in flat_faces:
        if f.normal.z < 0:
            f.normal_flip()
    for f in bevel_faces:
        c = f.calc_center_median()
        out_x = 0.0 if abs(c.x) <= lim_x else (c.x - math.copysign(lim_x, c.x))
        out_v = Vector((out_x, c.y, 0.001))
        if f.normal.dot(out_v) < 0:
            f.normal_flip()

    finalize_mesh("Top_Control_Panel", bm, mat_pad, parent=parent, smooth=True)

    # Tiny Power LED indicator dot aligned cleanly with the Power icon & CHARGE label (x = 225/2048)
    mat_pwr = make_emissive_led_mat("LED_Status_Power", (0.12, 0.90, 0.25), (0.10, 0.95, 0.25), 1.8, roughness=0.2)
    bm_led = bmesh.new()
    bmesh.ops.create_uvsphere(bm_led, u_segments=10, v_segments=8, radius=0.00080)
    px = (225 / 2048.0 - 0.5) * 2.0 * pad_half_w
    py_target = (0.74 - 0.5) * 2.0 * pad_half_d  # centered cleanly between CHARGE and power circle
    py, pz = top_point_at_y(abs(px), py_target, 0.00112)
    led_obj = finalize_mesh("LED_Status_Power", bm_led, mat_pwr, parent=parent, smooth=True)
    led_obj.location = (px, py, pz)


def build_rear_port_bay_and_flap(tex: dict[str, Path], parent) -> bpy.types.Object:
    """Rear recessed slate-grey port bay (USB-A, USB-C, BATT/LIGHT, PARTY, ST PAIR)
    plus separate red rubber sealing flap (PortFlap) pivoted at its bottom hinge.
    """
    mat_bay = make_pbr_mat(
        "Mat_Rear_Bay_Grey",
        COL_PORT_GREY,
        roughness=0.40,
        albedo_path=tex["rear_bay_albedo"],
    )
    mat_bay_rim = make_pbr_mat("Mat_Rear_Bay_Rim", 0x454C4F, roughness=0.48)
    mat_btn = make_pbr_mat("Mat_Rear_Button_Grey", 0x566064, roughness=0.45)
    mat_dark = make_pbr_mat("Mat_Port_Interior", 0x0B0C0E, roughness=0.75)
    mat_metal = make_pbr_mat("Mat_Port_Metal", 0xA8B0B5, roughness=0.28, metallic=0.92)
    mat_flap = make_pbr_mat("Mat_Port_Flap_Red", COL_CAP_RED, roughness=0.46, coat_weight=0.14)

    # Measured exact location from sony-srs-xb33-3.jpg (rear view -> left/right mirrored along X!)
    # Rear view img 3: x = 12.12..19.36 cm out of 24.6 cm -> Blender centered X = -0.0706 .. +0.0018 m
    bx0, bx1 = -0.0706, 0.0018
    bx_c = 0.5 * (bx0 + bx1)
    bw = bx1 - bx0  # 0.0724 m
    bz0, bz1 = 0.0237, 0.0428
    bz_c = 0.5 * (bz0 + bz1)
    bh = bz1 - bz0  # 0.0191 m

    # Find rear surface Y coordinate at bay vertical center
    def rear_y_at_z(z_val: float) -> float:
        zn = max(-0.98, min(0.98, (z_val - BODY_Z_MID) / HALF_H))
        theta = math.pi + math.asin(zn) * 0.88 if zn >= 0 else math.pi - math.asin(-zn) * 0.88
        # Solve approximately with simple angle search for exact z match
        best_y = HALF_D
        best_err = 999.0
        for k in range(80):
            th = math.pi * 0.55 + (math.pi * 0.90) * k / 79.0
            yy, zz = cross_section_yz(th, x_abs=abs(bx_c))
            err = abs(zz - z_val)
            if err < best_err:
                best_err = err
                best_y = yy
        return best_y

    # Tilt the rear bay slightly to match local surface tangent
    y_bot = rear_y_at_z(bz0)
    y_top = rear_y_at_z(bz1)
    tilt_x = math.atan2(y_bot - y_top, bz1 - bz0)  # positive leans top forward (-Y)
    bay_y_c = 0.5 * (y_bot + y_top) + 0.0005

    bay_root = bpy.data.objects.new("Rear_Port_Bay_Root", None)
    bpy.context.collection.objects.link(bay_root)
    bay_root.parent = parent
    bay_root.location = (bx_c, bay_y_c, bz_c)
    bay_root.rotation_euler = (tilt_x, 0.0, 0.0)

    # Rounded rectangle slate-grey face plate (with rear-facing UV so legend reads left->right from +Y!)
    bm_plate = bmesh.new()
    uv_p = bm_plate.loops.layers.uv.new("UVMap")
    hw, hh = bw * 0.5, bh * 0.5
    rad = 0.0036
    nx, ny = 24, 10
    front_v, back_v = [], []
    for j in range(ny + 1):
        vf = j / ny
        rf, rb = [], []
        for i in range(nx + 1):
            uf = i / nx
            lx = (uf - 0.5) * bw
            lz = (vf - 0.5) * bh
            dx = max(0.0, abs(lx) - (hw - rad))
            dz = max(0.0, abs(lz) - (hh - rad))
            rr = math.hypot(dx, dz)
            if rr > rad:
                sc = rad / rr
                lx = math.copysign(hw - rad + dx * sc, lx)
                lz = math.copysign(hh - rad + dz * sc, lz)
            rf.append(bm_plate.verts.new((lx, 0.0010, lz)))
            rb.append(bm_plate.verts.new((lx, -0.0020, lz)))
        front_v.append(rf)
        back_v.append(rb)

    for j in range(ny):
        for i in range(nx):
            f = bm_plate.faces.new((front_v[j][i], front_v[j + 1][i], front_v[j + 1][i + 1], front_v[j][i + 1]))
            f.smooth = True
    bm_plate.normal_update()
    for f in bm_plate.faces:
        if f.normal.dot(Vector((0, 1, 0))) < 0:
            f.normal_flip()
        for loop in f.loops:
            # Viewed from +Y looking toward -Y: left = +X, right = -X!
            u_l = 0.5 - loop.vert.co.x / bw
            v_l = 0.5 + loop.vert.co.z / bh
            loop[uv_p].uv = (u_l, v_l)
    # Bezel side frame
    for i in range(nx):
        bm_plate.faces.new((back_v[0][i], back_v[0][i + 1], front_v[0][i + 1], front_v[0][i])).smooth = True
        bm_plate.faces.new((front_v[ny][i], front_v[ny][i + 1], back_v[ny][i + 1], back_v[ny][i])).smooth = True
    for j in range(ny):
        bm_plate.faces.new((front_v[j][0], back_v[j][0], back_v[j + 1][0], front_v[j + 1][0])).smooth = True
        bm_plate.faces.new((back_v[j][nx], front_v[j][nx], front_v[j + 1][nx], back_v[j + 1][nx])).smooth = True

    finalize_mesh("Rear_Port_Bay_Plate", bm_plate, mat_bay, parent=bay_root, smooth=True)

    # Helper to add small boxes in bay_root local frame (+Y outward)
    def add_bay_box(name, sx, sy, sz, lx, ly, lz, mat, bevel=0.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
        bmesh.ops.translate(bm, vec=(lx, ly, lz), verts=bm.verts)
        return finalize_mesh(name, bm, mat, parent=bay_root, smooth=(bevel > 0))

    # USB-A Port (left side when viewed from +Y -> local +X!)
    ux_a = bw * (0.5 - 220 / 1536)
    add_bay_box("Port_USBA_Shell", 0.0138, 0.0020, 0.0060, ux_a, 0.0010, -0.0012, mat_metal, bevel=0.0003)
    add_bay_box("Port_USBA_Cavity", 0.0124, 0.0024, 0.0046, ux_a, 0.0011, -0.0012, mat_dark)
    add_bay_box("Port_USBA_Tongue", 0.0108, 0.0018, 0.0012, ux_a, 0.0014, -0.0002, mat_metal)

    # USB-C Port (center-left from +Y)
    ux_c = bw * (0.5 - 536 / 1536)
    add_bay_box("Port_USBC_Shell", 0.0094, 0.0020, 0.0036, ux_c, 0.0010, -0.0012, mat_metal, bevel=0.0011)
    add_bay_box("Port_USBC_Cavity", 0.0082, 0.0024, 0.0026, ux_c, 0.0011, -0.0012, mat_dark, bevel=0.0009)
    add_bay_box("Port_USBC_Tongue", 0.0062, 0.0018, 0.0008, ux_c, 0.0014, -0.0012, mat_metal)

    # Three round rubberized buttons: BATT/LIGHT, PARTY, ST PAIR
    for btn_name, px in (("BATT", 865), ("PARTY", 1110), ("ST_PAIR", 1355)):
        bx_l = bw * (0.5 - px / 1536)
        bm_r = bmesh.new()
        bmesh.ops.create_cone(bm_r, cap_ends=True, cap_tris=False, segments=24, radius1=0.0029, radius2=0.0029, depth=0.0016)
        bmesh.ops.rotate(bm_r, cent=(0, 0, 0), matrix=Vector((0, 1, 0)).rotation_difference(Vector((0, 0, 1))).to_matrix(), verts=bm_r.verts)
        bmesh.ops.translate(bm_r, vec=(bx_l, 0.0012, 0.0008), verts=bm_r.verts)
        finalize_mesh(f"Rear_Btn_Ring_{btn_name}", bm_r, mat_bay_rim, parent=bay_root, smooth=True)

        bm_b = bmesh.new()
        bmesh.ops.create_cone(bm_b, cap_ends=True, cap_tris=False, segments=24, radius1=0.0024, radius2=0.0022, depth=0.0018)
        bmesh.ops.rotate(bm_b, cent=(0, 0, 0), matrix=Vector((0, 1, 0)).rotation_difference(Vector((0, 0, 1))).to_matrix(), verts=bm_b.verts)
        bmesh.ops.translate(bm_b, vec=(bx_l, 0.0015, 0.0008), verts=bm_b.verts)
        finalize_mesh(f"Rear_Btn_{btn_name}", bm_b, mat_btn, parent=bay_root, smooth=True)

    # Red waterproof sealing flap (separate node pivoted at bottom hinge for easy open/close!)
    flap_pivot = bpy.data.objects.new("PortFlap", None)
    bpy.context.collection.objects.link(flap_pivot)
    flap_pivot.parent = bay_root
    flap_pivot.location = (0.0, 0.0020, -hh)  # hinge right at bottom edge of bay!

    # Rounded-corner flap slab shifted up so bottom edge sits cleanly at pivot Z=0 (no sharp corner notches!)
    bm_fl = bmesh.new()
    fw_h = bw * 0.506
    fh = bh * 1.02
    frad = 0.0036
    fnx, fny = 20, 8
    f_front, f_back = [], []
    for j in range(fny + 1):
        vf = j / fny
        rf, rb = [], []
        for i in range(fnx + 1):
            uf = i / fnx
            lx = (uf - 0.5) * 2.0 * fw_h
            lz = vf * fh
            dx = max(0.0, abs(lx) - (fw_h - frad))
            dz = max(0.0, abs(lz - fh * 0.5) - (fh * 0.5 - frad))
            rr = math.hypot(dx, dz)
            if rr > frad:
                sc = frad / rr
                lx = math.copysign(fw_h - frad + dx * sc, lx)
                lz = fh * 0.5 + math.copysign(fh * 0.5 - frad + dz * sc, lz - fh * 0.5)
            rf.append(bm_fl.verts.new((lx, 0.0016, lz)))
            rb.append(bm_fl.verts.new((lx, -0.0008, lz)))
        f_front.append(rf)
        f_back.append(rb)
    for j in range(fny):
        for i in range(fnx):
            bm_fl.faces.new((f_front[j][i], f_front[j + 1][i], f_front[j + 1][i + 1], f_front[j][i + 1])).smooth = True
            bm_fl.faces.new((f_back[j][i], f_back[j][i + 1], f_back[j + 1][i + 1], f_back[j + 1][i])).smooth = True
    for i in range(fnx):
        bm_fl.faces.new((f_back[0][i], f_back[0][i + 1], f_front[0][i + 1], f_front[0][i])).smooth = True
        bm_fl.faces.new((f_front[fny][i], f_front[fny][i + 1], f_back[fny][i + 1], f_back[fny][i])).smooth = True
    for j in range(fny):
        bm_fl.faces.new((f_front[j][0], f_back[j][0], f_back[j + 1][0], f_front[j + 1][0])).smooth = True
        bm_fl.faces.new((f_back[j][fnx], f_front[j][fnx], f_front[j + 1][fnx], f_back[j + 1][fnx])).smooth = True
    bmesh.ops.recalc_face_normals(bm_fl, faces=bm_fl.faces)
    finalize_mesh("PortFlap_Cover", bm_fl, mat_flap, parent=flap_pivot, smooth=True)

    # Small recessed hinge strap tab tucked cleanly at bottom edge
    bm_st = bmesh.new()
    bmesh.ops.create_cube(bm_st, size=1.0)
    bmesh.ops.scale(bm_st, vec=(0.010, 0.0020, 0.0040), verts=bm_st.verts)
    bmesh.ops.bevel(bm_st, geom=list(bm_st.edges), offset=0.0007, segments=2, affect="EDGES", clamp_overlap=True)
    bmesh.ops.translate(bm_st, vec=(-0.007, 0.0004, 0.0008), verts=bm_st.verts)
    finalize_mesh("PortFlap_Hinge", bm_st, mat_flap, parent=flap_pivot, smooth=True)

    return flap_pivot


def build_rubber_feet(parent) -> None:
    """Two sleek low rounded rubber feet resting exactly at Z = 0.0."""
    mat_foot = make_pbr_mat("Mat_Rubber_Foot_Red", COL_FOOT_RED, roughness=0.84)
    for side in (-1, 1):
        label = "Left" if side < 0 else "Right"
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=1.0)
        bmesh.ops.scale(bm, vec=(0.0068, 0.024, 0.0024), verts=bm.verts)
        # Flatten bottom cleanly at Z = 0.0000
        for v in bm.verts:
            if v.co.z < -0.0018:
                v.co.z = -0.0018
        bmesh.ops.translate(bm, vec=(side * 0.079, 0.0, 0.0018), verts=bm.verts)
        finalize_mesh(f"Rubber_Foot_{label}", bm, mat_foot, parent=parent, smooth=True)


# ---------------------------------------------------------------------------
# Party Lights & Bass Excursion Animation (4.0 s @ 30fps loop)
# ---------------------------------------------------------------------------

def build_party_animation(
    mat_line_l: bpy.types.Material,
    mat_line_r: bpy.types.Material,
    mat_w_l: bpy.types.Material,
    mat_w_r: bpy.types.Material,
    mat_strobe: bpy.types.Material,
    cone_l: bpy.types.Object,
    cone_r: bpy.types.Object,
    rad_l: bpy.types.Object,
    rad_r: bpy.types.Object,
    strobe_obj: bpy.types.Object,
) -> None:
    """Keyframe 120-frame seamless looping Sony PartyLights + bass pump animation."""
    frames = [1, 16, 31, 46, 61, 76, 91, 106, 120]

    # Rich saturated Sony SRS-XB33 rainbow cycle starting at iconic Golden Yellow!
    # Tuned chroma + strength so AgX & ACESFilmic preserve vivid glowing hue (never pastel white!)
    palette_srgb = [
        (1.00, 0.62, 0.00),  # Vivid Golden Yellow (hero ref photo!)
        (1.00, 0.16, 0.00),  # Deep Coral Orange
        (1.00, 0.00, 0.42),  # Vivid Hot Magenta
        (0.42, 0.00, 1.00),  # Electric Violet
        (0.02, 0.28, 1.00),  # Deep Royal Blue
        (0.00, 0.86, 0.94),  # Rich Cyan
        (0.06, 0.94, 0.12),  # Punchy Lime Green
        (1.00, 0.40, 0.00),  # Warm Amber
        (1.00, 0.62, 0.00),  # Loop back to Golden Yellow
    ]

    def kf_mat(mat: bpy.types.Material, frame: int, rgb_srgb: tuple[float, float, float], strength: float):
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        lin = rgb_to_linear(rgb_srgb)
        bsdf.inputs["Emission Color"].default_value = (*lin, 1.0)
        bsdf.inputs["Emission Color"].keyframe_insert(data_path="default_value", frame=frame)
        bsdf.inputs["Emission Strength"].default_value = strength
        bsdf.inputs["Emission Strength"].keyframe_insert(data_path="default_value", frame=frame)

    for idx, f in enumerate(frames):
        col_l = palette_srgb[idx]
        # Start frame 1 & loop frame 120 in matching iconic Sony Golden Yellow (ref photo!),
        # then smoothly drift out-of-phase into multi-color sweeping party lights mid-cycle!
        if idx in (0, len(frames) - 1):
            col_r = palette_srgb[0]
        else:
            col_r = palette_srgb[(idx + 2) % (len(palette_srgb) - 1)]
        pulse = 4.2 if idx % 2 == 0 else 2.4
        kf_mat(mat_line_l, f, col_l, pulse)
        kf_mat(mat_line_r, f, col_r, pulse)

        w_tint_l = tuple(0.84 + 0.16 * c for c in col_l)
        w_tint_r = tuple(0.84 + 0.16 * c for c in col_r)
        kf_mat(mat_w_l, f, w_tint_l, 4.4 if idx % 2 == 0 else 2.0)
        kf_mat(mat_w_r, f, w_tint_r, 4.4 if idx % 2 == 0 else 2.0)

    # Strobe flashes briskly on quarter-beats (8 beats over 4 seconds = 120 BPM!)
    for f in range(1, 121, 5):
        beat_phase = ((f - 1) % 15) / 15.0
        flash = 8.5 if beat_phase < 0.22 else (2.4 if beat_phase < 0.45 else 0.5)
        kf_mat(mat_strobe, f, (1.0, 0.98, 0.94), flash)

        # Subtle bass pump TRS motion (visible in ANY standard glTF viewer!)
        exc = math.sin(2.0 * math.pi * (f - 1) / 15.0)
        amp = 0.0014 * (0.5 + 0.5 * exc)
        # Woofers pump toward -Y (front)
        cone_l.location.y = (-HALF_D + 0.0056) - amp
        cone_r.location.y = (-HALF_D + 0.0056) - amp
        cone_l.keyframe_insert(data_path="location", index=1, frame=f)
        cone_r.keyframe_insert(data_path="location", index=1, frame=f)
        # Passive radiators pump symmetrically outward along +-X
        rad_l.location.x = -(HALF_W - 0.0168) - amp * 1.15
        rad_r.location.x = +(HALF_W - 0.0168) + amp * 1.15
        rad_l.keyframe_insert(data_path="location", index=0, frame=f)
        rad_r.keyframe_insert(data_path="location", index=0, frame=f)
        # Strobe gentle scale pulse
        sc = 1.0 + 0.14 * max(0.0, exc)
        strobe_obj.scale = (sc, sc, sc)
        strobe_obj.keyframe_insert(data_path="scale", frame=f)

    # Name all actions clearly if created
    for act in bpy.data.actions:
        if act.name == "Action":
            act.name = "PartyLights"

    bpy.context.scene.frame_set(1)


# ---------------------------------------------------------------------------
# Cycles Verification Renderer
# ---------------------------------------------------------------------------

def render_verification_views(flap_pivot: bpy.types.Object) -> None:
    RENDER_DIR.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = int(os.environ.get("XB33_SAMPLES", "28"))
    scene.cycles.use_denoising = False
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    # Clean bright studio backdrop matching reference photos
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.94, 0.94, 0.95, 1.0)
    bg.inputs["Strength"].default_value = 0.60

    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -0.25

    # Three-point studio softboxes
    def add_area(name, loc, target, energy, size, color=(1, 1, 1)):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        direction = Vector(target) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    center = (0.0, 0.0, BODY_Z_MID)
    add_area("Key", (-0.36, -0.45, 0.34), center, 6.5, 0.45)
    add_area("Fill", (0.42, -0.35, 0.22), center, 3.2, 0.55)
    add_area("Rim", (0.0, 0.48, 0.32), center, 4.2, 0.55)
    add_area("BackFill", (-0.25, 0.42, 0.14), center, 2.2, 0.45)

    cam_d = bpy.data.cameras.new("Cam")
    cam_d.clip_start = 0.005
    cam = bpy.data.objects.new("Cam", cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam

    def shoot(out_file: Path, loc, target, lens=55, w=960, h=540, frame=1):
        scene.frame_set(frame)
        scene.render.resolution_x = w
        scene.render.resolution_y = h
        cam.data.lens = lens
        cam.location = loc
        cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(out_file)
        bpy.ops.render.render(write_still=True)

    # 1. Hero 3/4 view (matching reference img 1!)
    shoot(RENDER_DIR / "hero_3q.png", (0.29, -0.34, 0.115), (0.01, 0.0, BODY_Z_MID), lens=58, w=1100, h=640, frame=1)
    # 2. Front orthographic-ish view
    shoot(RENDER_DIR / "front.png", (0.0, -0.44, 0.055), (0.0, 0.0, BODY_Z_MID), lens=58, w=1000, h=520, frame=1)
    # 3. Rear closed flap view (matching reference img 3!)
    flap_pivot.rotation_euler.x = 0.0
    shoot(RENDER_DIR / "rear_closed.png", (0.0, 0.44, 0.055), (0.0, 0.0, BODY_Z_MID), lens=58, w=1000, h=520, frame=1)
    # 4. Rear open flap close-up (verify USB-A, USB-C, BATT/LIGHT, PARTY, ST PAIR!)
    flap_pivot.rotation_euler.x = math.radians(-105.0)
    shoot(RENDER_DIR / "rear_open_closeup.png", (-0.032, 0.24, 0.038), (-0.034, 0.045, 0.033), lens=65, w=960, h=480, frame=1)
    flap_pivot.rotation_euler.x = 0.0
    # 5. Top control panel view
    shoot(RENDER_DIR / "top.png", (0.0, -0.04, 0.36), (0.0, 0.0, BODY_Z_MAX - 0.005), lens=58, w=1000, h=500, frame=1)
    # 6. Right end cap & passive radiator close-up
    shoot(RENDER_DIR / "cap_right.png", (0.31, -0.10, 0.065), (0.105, 0.0, BODY_Z_MID), lens=62, w=720, h=640, frame=1)

    # 7. Animation contact sheet (4 keyframes showing vibrant party color cycle!)
    anim_frames = (1, 31, 61, 91)
    tiles = []
    # Slightly dimmer studio so RGB LED glow pops dramatically!
    bg.inputs["Strength"].default_value = 0.26
    for fr in anim_frames:
        tf = RENDER_DIR / f"anim_f{fr:03d}.png"
        shoot(tf, (0.28, -0.33, 0.11), (0.01, 0.0, BODY_Z_MID), lens=56, w=640, h=380, frame=fr)
        tiles.append(Image.open(tf).convert("RGB"))
    strip = Image.new("RGB", (640 * 2, 380 * 2))
    strip.paste(tiles[0], (0, 0))
    strip.paste(tiles[1], (640, 0))
    strip.paste(tiles[2], (0, 380))
    strip.paste(tiles[3], (640, 380))
    strip.save(RENDER_DIR / "anim_strip.png")

    if os.environ.get("XB33_SAVE_PREVIEW") == "1":
        # Save clean hero preview directly in public/items/sony-srs-xb33/
        Image.open(RENDER_DIR / "hero_3q.png").save(PREVIEW_PATH)

    scene.frame_set(1)


# ---------------------------------------------------------------------------
# Main Build & GLB Export
# ---------------------------------------------------------------------------

def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    reset_scene()
    tex = generate_textures()

    root = bpy.data.objects.new("Sony_SRS_XB33", None)
    bpy.context.collection.objects.link(root)

    build_inner_acoustic_core(root)
    build_mesh_grille(tex, root)
    mat_line_l, mat_line_r = build_led_rings(tex, root)
    rad_l, rad_r = build_end_caps_and_radiators(tex, root)
    cone_l, cone_r, strobe_obj, mat_w_l, mat_w_r, mat_strobe = build_internal_drivers_and_lights(tex, root)
    build_top_control_panel(tex, root)
    flap_pivot = build_rear_port_bay_and_flap(tex, root)
    build_rubber_feet(root)

    build_party_animation(
        mat_line_l, mat_line_r, mat_w_l, mat_w_r, mat_strobe,
        cone_l, cone_r, rad_l, rad_r, strobe_obj,
    )

    # Export GLB with packed textures, KHR_animation_pointer emissive lights & TRS bass animations!
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_animations=True,
        export_animation_mode="SCENE",
        export_frame_range=True,
        export_pointer_animation=True,
        export_convert_animation_pointer=True,
        export_extras=True,
    )
    print(f"Exported GLB: {GLB_PATH} ({GLB_PATH.stat().st_size / 1024:.1f} KiB)")

    if os.environ.get("XB33_RENDER") == "1":
        render_verification_views(flap_pivot)
        print(f"Rendered verification views in: {RENDER_DIR}")


if __name__ == "__main__":
    main()
