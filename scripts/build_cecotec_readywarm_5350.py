"""Build a realistic Cecotec ReadyWarm 5350 Power Box Ceramic Connected GLB.

Reference:
  Model: Cecotec ReadyWarm 5350 Power Box Ceramic Connected (Ref. 05822 / ASIN B09KC8Z2Z3)
  Official dimensions: 56.0 x 19.4 x 12.0 cm (aspect ratio 2.896 from official front PNG)

Coordinate system in Blender (Z-up, meters; exported with export_yup=True):
  X: width [-0.280, +0.280] m  (-X = left / LED display, +X = right / power switch)
  Y: depth [-0.060, +0.060] m  (-Y = front glass -> glTF +Z, +Y = wall back -> glTF -Z)
  Z: height [0.000, +0.194] m  (0 = bottom outlet louver, +0.194 = top intake grille)

Usage:
  blender -b -t 4 --python-exit-code 1 --python scripts/build_cecotec_readywarm_5350.py -- --render-dir /tmp/cecotec5350_renders
"""

import math
import os
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix
from PIL import Image, ImageDraw, ImageFont, ImageFilter

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.path.join(REPO_ROOT, "public/items/cecotec-readywarm-5350")
OUT_GLB = os.path.join(OUT_DIR, "cecotec-readywarm-5350.glb")
TEX_DIR = "/tmp/cecotec5350_tex"

RENDER_DIR = None
if "--" in sys.argv:
    args = sys.argv[sys.argv.index("--") + 1:]
    if "--render-dir" in args:
        idx = args.index("--render-dir")
        if idx + 1 < len(args):
            RENDER_DIR = args[idx + 1]

os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)

# ── Exact physical dimensions (meters) ────────────────────────────────────────
W = 0.560
H = 0.194
D = 0.120

HALF_W = W / 2.0
HALF_D = D / 2.0

# Measured from official Cecotec front image (1955 x 675 px = 56.0 x 19.4 cm)
BEZEL_W = 0.0115          # Total chrome bezel border on each side
OUTER_R = 0.0200          # Outer rounded corner radius
GLASS_R = 0.0120          # Inner glass rounded corner radius

GLASS_W = W - 2.0 * BEZEL_W
GLASS_H = H - 2.0 * BEZEL_W
GLASS_FRONT_Y = -HALF_D + 0.0032  # Slight 3.2 mm recess inside front chrome lip
BODY_JOIN_Y = -HALF_D + 0.0145    # Seam where satin-chrome bezel meets white ABS shell


def find_font(bold=False, size=24):
    candidates = (
        [
            "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/noto/NotoSans-Bold.ttf",
            "/usr/share/fonts/liberation/LiberationSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/TTF/DejaVuSans.ttf",
            "/usr/share/fonts/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/noto/NotoSans-Regular.ttf",
            "/usr/share/fonts/liberation/LiberationSans-Regular.ttf",
        ]
    )
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


# ── Texture generation ────────────────────────────────────────────────────────
def draw_7seg_digit(draw, x, y, w, h, t, digit, color_on, color_off=None, gap=None):
    """Draw a crisp beveled 7-segment digit."""
    if gap is None:
        gap = max(2, t * 0.28)
    segs = {
        "0": "abcedf",
        "1": "bc",
        "2": "abdeg",
        "3": "abcdg",
        "4": "bcfg",
        "5": "acdfg",
        "6": "acdefg",
        "7": "abc",
        "8": "abcdefg",
        "9": "abcdfg",
        "-": "g",
    }.get(digit, "")

    half_h = h / 2.0
    ht = t / 2.0

    polys = {
        "a": [
            (x + gap, y),
            (x + w - gap, y),
            (x + w - gap - t * 0.65, y + t),
            (x + gap + t * 0.65, y + t),
        ],
        "g": [
            (x + gap + t * 0.55, y + half_h - ht),
            (x + w - gap - t * 0.55, y + half_h - ht),
            (x + w - gap, y + half_h),
            (x + w - gap - t * 0.55, y + half_h + ht),
            (x + gap + t * 0.55, y + half_h + ht),
            (x + gap, y + half_h),
        ],
        "d": [
            (x + gap + t * 0.65, y + h - t),
            (x + w - gap - t * 0.65, y + h - t),
            (x + w - gap, y + h),
            (x + gap, y + h),
        ],
        "f": [
            (x, y + gap),
            (x + t, y + gap + t * 0.65),
            (x + t, y + half_h - gap * 0.6 - t * 0.35),
            (x + ht, y + half_h - gap * 0.3),
            (x, y + half_h - gap * 0.6),
        ],
        "e": [
            (x, y + half_h + gap * 0.6),
            (x + ht, y + half_h + gap * 0.3),
            (x + t, y + half_h + gap * 0.6 + t * 0.35),
            (x + t, y + h - gap - t * 0.65),
            (x, y + h - gap),
        ],
        "b": [
            (x + w, y + gap),
            (x + w, y + half_h - gap * 0.6),
            (x + w - ht, y + half_h - gap * 0.3),
            (x + w - t, y + half_h - gap * 0.6 - t * 0.35),
            (x + w - t, y + gap + t * 0.65),
        ],
        "c": [
            (x + w, y + half_h + gap * 0.6),
            (x + w, y + h - gap),
            (x + w - t, y + h - gap - t * 0.65),
            (x + w - t, y + half_h + gap * 0.6 + t * 0.35),
            (x + w - ht, y + half_h + gap * 0.3),
        ],
    }

    for k, pts in polys.items():
        if k in segs:
            draw.polygon(pts, fill=color_on)
        elif color_off is not None:
            draw.polygon(pts, fill=color_off)


def draw_sun_icon(draw, cx, cy, r_in, r_out, color, width=3, symbol=None):
    draw.ellipse((cx - r_in, cy - r_in, cx + r_in, cy + r_in), outline=color, width=width)
    for i in range(8):
        ang = i * math.pi / 4.0
        x0 = cx + math.cos(ang) * (r_in + width * 1.1)
        y0 = cy + math.sin(ang) * (r_in + width * 1.1)
        x1 = cx + math.cos(ang) * r_out
        y1 = cy + math.sin(ang) * r_out
        draw.line((x0, y0, x1, y1), fill=color, width=width)
    if symbol == "-":
        draw.line((cx - r_in * 0.5, cy, cx + r_in * 0.5, cy), fill=color, width=max(2, width - 1))
    elif symbol == "+":
        draw.line((cx - r_in * 0.5, cy, cx + r_in * 0.5, cy), fill=color, width=max(2, width - 1))
        draw.line((cx, cy - r_in * 0.5, cx, cy + r_in * 0.5), fill=color, width=max(2, width - 1))


def draw_power_icon(draw, cx, cy, r, color, width=3):
    bbox = (cx - r, cy - r, cx + r, cy + r)
    draw.arc(bbox, start=-55, end=235, fill=color, width=width)
    draw.line((cx, cy - r - 2, cx, cy), fill=color, width=width)


def draw_osc_icon(draw, cx, cy, r, color, width=3):
    bbox = (cx - r, cy - r, cx + r, cy + r)
    draw.arc(bbox, start=-45, end=220, fill=color, width=width)
    # Arrow head
    ax = cx + r * math.cos(math.radians(-45))
    ay = cy + r * math.sin(math.radians(-45))
    draw.polygon([(ax - 6, ay - 2), (ax + 4, ay - 5), (ax + 3, ay + 6)], fill=color)


def draw_thermometer_icon(draw, cx, cy, h, color, width=3):
    bulb_r = h * 0.19
    stem_w = h * 0.16
    top_y = cy - h * 0.45
    bot_y = cy + h * 0.25
    draw.rounded_rectangle(
        (cx - stem_w / 2, top_y, cx + stem_w / 2, bot_y + bulb_r * 0.5),
        radius=stem_w / 2,
        outline=color,
        width=width,
    )
    draw.ellipse((cx - bulb_r, bot_y - bulb_r * 0.2, cx + bulb_r, bot_y + bulb_r * 1.8), fill=color)
    draw.line((cx, cy - h * 0.08, cx, bot_y + bulb_r * 0.4), fill=color, width=max(2, width))


def draw_clock_icon(draw, cx, cy, r, color, width=3):
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=color, width=width)
    draw.line((cx, cy, cx, cy - r * 0.55), fill=color, width=width)
    draw.line((cx, cy, cx + r * 0.45, cy - r * 0.1), fill=color, width=width)


def draw_window_icon(draw, cx, cy, w, h, color, width=3):
    x0, y0 = cx - w / 2, cy - h / 2
    x1, y1 = cx + w / 2, cy + h / 2
    draw.rectangle((x0, y0, x1, y1), outline=color, width=width)
    draw.line((cx, y0, cx, y1), fill=color, width=width)
    draw.polygon(
        [(x0, y0), (x0 + w * 0.34, y0 + h * 0.16), (x0 + w * 0.34, y1 - h * 0.16), (x0, y1)],
        outline=color,
    )


def draw_wifi_icon(draw, cx, cy, r, color, width=3):
    for frac in (1.0, 0.66, 0.36):
        rr = r * frac
        draw.arc((cx - rr, cy - rr + r * 0.35, cx + rr, cy + rr + r * 0.35), start=220, end=320, fill=color, width=width)
    dot_r = max(2, width * 0.95)
    draw.ellipse((cx - dot_r, cy + r * 0.32 - dot_r, cx + dot_r, cy + r * 0.32 + dot_r), fill=color)


def draw_cecotec_logo(draw, cx, cy, height, color):
    """Draw the authentic lowercase 'cecotec' logo with the power-symbol 'o'."""
    r = height * 0.42
    stroke = max(3, int(round(height * 0.165)))
    gap = height * 0.14
    letters = ["c", "e", "c", "o", "t", "e", "c"]
    widths = [r * 1.95, r * 2.0, r * 1.95, r * 2.05, r * 1.4, r * 2.0, r * 1.95]
    total_w = sum(widths) + gap * (len(letters) - 1)
    x = cx - total_w / 2.0
    yc = cy

    for ch, lw in zip(letters, widths):
        lcx = x + lw / 2.0
        bbox = (lcx - r, yc - r, lcx + r, yc + r)
        if ch == "c":
            draw.arc(bbox, start=42, end=318, fill=color, width=stroke)
        elif ch == "e":
            draw.arc(bbox, start=28, end=360, fill=color, width=stroke)
            draw.line((lcx - r + stroke * 0.4, yc - stroke * 0.05, lcx + r - stroke * 0.1, yc - stroke * 0.05), fill=color, width=stroke)
        elif ch == "o":
            # Iconic Cecotec power-symbol 'o'
            draw.arc(bbox, start=-58, end=238, fill=color, width=stroke)
            draw.line((lcx, yc - r - height * 0.24, lcx, yc - r * 0.05), fill=color, width=stroke)
        elif ch == "t":
            stem_x = lcx - r * 0.22
            draw.line((stem_x, yc - r - height * 0.18, stem_x, yc + r * 0.35), fill=color, width=stroke)
            draw.arc((stem_x, yc - r * 0.35, stem_x + r * 1.15, yc + r), start=90, end=195, fill=color, width=stroke)
            draw.line((stem_x - stroke * 0.4, yc - r * 0.38, stem_x + r * 0.85, yc - r * 0.38), fill=color, width=stroke)
        x += lw + gap


def generate_front_textures():
    """Generate 2048x652 front glass albedo + emissive textures matching official refs."""
    tw, th = 2048, 652  # Exact aspect of glass panel (0.537 / 0.171 = 3.140)
    # Pearl-white back-painted tempered glass base
    yy = np.linspace(0.0, 1.0, th)[:, None]
    xx = np.linspace(0.0, 1.0, tw)[None, :]
    # 1. Pearl-white cool silver-tinted back-painted tempered glass base
    # Matches official front photo luminance so white backlit LEDs pop cleanly.
    base_l = 207.0 - 7.0 * yy + 3.0 * np.sin(xx * math.pi)
    rgb = np.zeros((th, tw, 3), dtype=np.uint8)
    rgb[:, :, 0] = np.clip(base_l - 3.0, 0, 255)
    rgb[:, :, 1] = np.clip(base_l, 0, 255)
    rgb[:, :, 2] = np.clip(base_l + 3.0, 0, 255)

    albedo = Image.fromarray(rgb, mode="RGB")
    emissive = Image.new("RGB", (tw, th), (0, 0, 0))
    da = ImageDraw.Draw(albedo)
    de = ImageDraw.Draw(emissive)

    # LED panel coordinates mapped directly from official front image:
    # Full unit was 56.0 x 19.4; bezel subtracted 1.15 cm each side.
    def norm_to_glass(nx, ny):
        ux = nx * W - BEZEL_W
        uy = ny * H - BEZEL_W
        return ux / GLASS_W * tw, uy / GLASS_H * th

    # Soft LED tint behind cool pearl glass
    led_on_albedo = (255, 255, 255)
    led_on_emit = (238, 248, 255)
    led_ghost = (188, 194, 200)  # Subtle unlit segment/icon silhouette behind glass

    # 1. Top icon row (ny ≈ 0.235)
    y_top = norm_to_glass(0.0, 0.242)[1]
    x_p = norm_to_glass(0.088, 0.0)[0]
    x_s1 = norm_to_glass(0.130, 0.0)[0]
    x_s2 = norm_to_glass(0.172, 0.0)[0]
    x_osc = norm_to_glass(0.214, 0.0)[0]

    draw_power_icon(da, x_p, y_top, 14, led_on_albedo, width=4)
    draw_power_icon(de, x_p, y_top, 14, led_on_emit, width=4)

    draw_sun_icon(da, x_s1, y_top, 9, 17, led_ghost, width=3, symbol="-")

    draw_sun_icon(da, x_s2, y_top, 9, 17, led_on_albedo, width=3, symbol="+")
    draw_sun_icon(de, x_s2, y_top, 9, 17, led_on_emit, width=3, symbol="+")

    draw_osc_icon(da, x_osc, y_top, 13, led_on_albedo, width=4)
    draw_osc_icon(de, x_osc, y_top, 13, led_on_emit, width=4)

    # 2. Days column (left of digits, nx ≈ 0.085)
    day_font = find_font(bold=True, size=18)
    days = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]
    for i, day in enumerate(days):
        ny = 0.315 + i * 0.072
        dx, dy = norm_to_glass(0.085, ny)
        is_active = (day == "SA")
        col = led_on_albedo if is_active else led_ghost
        da.text((dx, dy), day, fill=col, font=day_font, anchor="mm")
        if is_active:
            de.text((dx, dy), day, fill=led_on_emit, font=day_font, anchor="mm")

    # 3. Main 2-digit temperature display ("22")
    tx0, ty0 = norm_to_glass(0.118, 0.295)
    tx1, ty1 = norm_to_glass(0.194, 0.482)
    digit_h = ty1 - ty0
    digit_w = (tx1 - tx0) * 0.455
    seg_t = digit_w * 0.21
    gap_d = (tx1 - tx0) - 2.0 * digit_w
    for idx_d, ch in enumerate("22"):
        ox = tx0 + idx_d * (digit_w + gap_d)
        draw_7seg_digit(da, ox, ty0, digit_w, digit_h, seg_t, ch, led_on_albedo, color_off=led_ghost)
        draw_7seg_digit(de, ox, ty0, digit_w, digit_h, seg_t, ch, led_on_emit, color_off=None)

    # 4. Right temperature indicators (thermometer, RT, ST)
    rx, ry_therm = norm_to_glass(0.214, 0.332)
    draw_thermometer_icon(da, rx, ry_therm, 30, led_on_albedo, width=3)
    draw_thermometer_icon(de, rx, ry_therm, 30, led_on_emit, width=3)

    rt_font = find_font(bold=True, size=17)
    _, ry_rt = norm_to_glass(0.0, 0.398)
    _, ry_st = norm_to_glass(0.0, 0.458)
    da.text((rx, ry_rt), "RT", fill=led_on_albedo, font=rt_font, anchor="mm")
    de.text((rx, ry_rt), "RT", fill=led_on_emit, font=rt_font, anchor="mm")
    da.text((rx, ry_st), "ST", fill=led_ghost, font=rt_font, anchor="mm")

    # 5. Clock 4-digit readout ("18:25")
    cx0, cy0 = norm_to_glass(0.105, 0.525)
    cx1, cy1 = norm_to_glass(0.228, 0.668)
    ch_h = cy1 - cy0
    colon_space = 22.0
    cw = (cx1 - cx0 - colon_space - 3.0 * 10.0) / 4.0
    ct = cw * 0.215
    clock_str = "1825"
    ox = cx0
    for i, ch in enumerate(clock_str):
        draw_7seg_digit(da, ox, cy0, cw, ch_h, ct, ch, led_on_albedo, color_off=led_ghost)
        draw_7seg_digit(de, ox, cy0, cw, ch_h, ct, ch, led_on_emit, color_off=None)
        ox += cw + 10.0
        if i == 1:
            col_x = ox + colon_space * 0.5 - 5.0
            dot_r = max(4.0, ct * 0.55)
            for dy_f in (0.31, 0.69):
                cy_dot = cy0 + ch_h * dy_f
                da.ellipse((col_x - dot_r, cy_dot - dot_r, col_x + dot_r, cy_dot + dot_r), fill=led_on_albedo)
                de.ellipse((col_x - dot_r, cy_dot - dot_r, col_x + dot_r, cy_dot + dot_r), fill=led_on_emit)
            ox += colon_space

    # 6. Bottom indicator row: ON / OFF timer clocks, open window, Wi-Fi
    lbl_font = find_font(bold=True, size=14)
    ox_on, oy_lbl = norm_to_glass(0.130, 0.706)
    ox_off, _ = norm_to_glass(0.168, 0.706)
    da.text((ox_on, oy_lbl), "ON", fill=led_ghost, font=lbl_font, anchor="mm")
    da.text((ox_off, oy_lbl), "OFF", fill=led_ghost, font=lbl_font, anchor="mm")

    _, oy_bot = norm_to_glass(0.0, 0.768)
    draw_clock_icon(da, ox_on, oy_bot, 14, led_ghost, width=3)
    draw_clock_icon(da, ox_off, oy_bot, 14, led_ghost, width=3)

    ox_win, _ = norm_to_glass(0.204, 0.768)
    draw_window_icon(da, ox_win, oy_bot, 26, 22, led_ghost, width=3)

    ox_wifi, _ = norm_to_glass(0.233, 0.768)
    draw_wifi_icon(da, ox_wifi, oy_bot - 2, 16, led_on_albedo, width=3)
    draw_wifi_icon(de, ox_wifi, oy_bot - 2, 16, led_on_emit, width=3)

    # 7. Crisp 'cecotec' lowercase logo centered near bottom edge of glass
    logo_cx, logo_cy = norm_to_glass(0.500, 0.875)
    draw_cecotec_logo(da, logo_cx, logo_cy, height=35, color=(86, 92, 98))

    # Subtle optical bloom around active LEDs through tempered glass
    glow = emissive.filter(ImageFilter.GaussianBlur(radius=4.0))
    emissive_np = np.clip(np.array(emissive, dtype=np.float32) * 1.00 + np.array(glow, dtype=np.float32) * 0.42, 0, 255).astype(np.uint8)
    emissive_final = Image.fromarray(emissive_np, mode="RGB")

    # Gentle glow bleed onto white glass albedo too
    alb_glow = Image.fromarray((emissive_np * 0.14).astype(np.uint8), mode="RGB")
    albedo_np = np.clip(np.array(albedo, dtype=np.float32) + np.array(alb_glow, dtype=np.float32), 0, 255).astype(np.uint8)
    albedo_final = Image.fromarray(albedo_np, mode="RGB")

    albedo_path = os.path.join(TEX_DIR, "front_albedo.png")
    emissive_path = os.path.join(TEX_DIR, "front_emissive.png")
    albedo_final.save(albedo_path)
    emissive_final.save(emissive_path)
    return albedo_path, emissive_path


def generate_brushed_chrome_roughness():
    """Horizontal brushed satin-chrome roughness map (values ~0.18..0.28)."""
    rng = np.random.default_rng(42)
    h, w = 512, 512
    # Long horizontal streaks
    streaks = rng.normal(0.0, 1.0, (h, 32)).astype(np.float32)
    streaks_img = Image.fromarray(np.clip(128 + streaks * 40, 0, 255).astype(np.uint8), mode="L")
    streaks_img = streaks_img.resize((w, h), resample=Image.Resampling.BILINEAR)
    fine = rng.normal(0.0, 3.0, (h, w)).astype(np.float32)
    arr = np.clip(56.0 + (np.array(streaks_img, dtype=np.float32) - 128.0) * 0.20 + fine, 40, 78).astype(np.uint8)
    path = os.path.join(TEX_DIR, "chrome_roughness.png")
    Image.fromarray(arr, mode="L").save(path)
    return path


def generate_abs_roughness():
    """Subtle fine-grain satin white ABS plastic roughness map (values ~0.30..0.38)."""
    rng = np.random.default_rng(7)
    arr = np.clip(rng.normal(86.0, 6.0, (256, 256)), 70, 102).astype(np.uint8)
    path = os.path.join(TEX_DIR, "abs_roughness.png")
    Image.fromarray(arr, mode="L").save(path)
    return path


def generate_rear_label():
    """Regulatory rating sticker for the rear casing."""
    w, h = 1024, 512
    img = Image.new("RGB", (w, h), (235, 237, 239))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((14, 14, w - 14, h - 14), radius=24, outline=(52, 56, 62), width=6)
    d.rectangle((14, 14, w - 14, 104), fill=(36, 40, 46))

    draw_cecotec_logo(d, 165, 62, height=40, color=(238, 241, 244))
    f_title = find_font(bold=True, size=27)
    f_body = find_font(bold=True, size=22)
    f_bold = find_font(bold=True, size=25)
    f_sm = find_font(bold=True, size=19)

    d.text((310, 60), "ReadyWarm 5350 Power Box Ceramic Connected", fill=(238, 241, 244), font=f_title, anchor="lm")

    y = 140
    lines = [
        ("Ref.: 05822    |    Type: PTC Wall Ceramic Heater", f_bold),
        ("220–240 V ~  50 Hz    1000 W / 2000 W    Class II", f_body),
        ("Protection: IP22    Wi-Fi 2.4 GHz    Remote CR2025", f_body),
        ("Cecotec Innovaciones S.L. — Valencia, Spain", f_sm),
        ("Made in China  |  Do not cover  |  Ne pas couvrir", f_sm),
    ]
    for txt, font in lines:
        d.text((44, y), txt, fill=(20, 23, 28), font=font, anchor="lm")
        y += 46

    # CE mark + IP22 badge + Double insulated square-in-square
    d.text((860, 175), "CE", fill=(32, 36, 42), font=find_font(bold=True, size=62), anchor="mm")
    d.rounded_rectangle((795, 226, 925, 276), radius=8, outline=(38, 42, 48), width=4)
    d.text((860, 251), "IP22", fill=(38, 42, 48), font=find_font(bold=True, size=28), anchor="mm")
    d.rectangle((940, 226, 990, 276), outline=(38, 42, 48), width=4)
    d.rectangle((952, 238, 978, 264), outline=(38, 42, 48), width=3)

    # Barcode strip (EAN 8435484058223)
    bx = 52
    by0, by1 = 384, 456
    rng = np.random.default_rng(5822)
    while bx < 520:
        bw = int(rng.choice([3, 4, 6, 9]))
        gap = int(rng.choice([3, 4, 6, 8]))
        d.rectangle((bx, by0, bx + bw, by1), fill=(26, 28, 32))
        bx += bw + gap
    d.text((286, 474), "8 435484 058223", fill=(36, 40, 46), font=find_font(bold=False, size=20), anchor="mm")

    path = os.path.join(TEX_DIR, "rear_label.png")
    img.save(path)
    return path


# ── Rounded-rectangle geometry helpers ────────────────────────────────────────
def rounded_rect_loop(w, h, r, segs=16):
    """CCW 2D points in (x, z) centered at (0, 0)."""
    r = min(r, w * 0.49, h * 0.49)
    hw, hh = w / 2.0, h / 2.0
    corners = [
        (hw - r, hh - r, 0.0, math.pi * 0.5),
        (-hw + r, hh - r, math.pi * 0.5, math.pi),
        (-hw + r, -hh + r, math.pi, math.pi * 1.5),
        (hw - r, -hh + r, math.pi * 1.5, math.pi * 2.0),
    ]
    pts = []
    for cx, cz, a0, a1 in corners:
        for i in range(segs + 1):
            a = a0 + (a1 - a0) * (i / segs)
            pts.append((cx + math.cos(a) * r, cz + math.sin(a) * r))
    return pts


def offset_rounded_loop(base_pts, w_out, h_out, r_out, w_in, h_in, r_in, segs=16):
    return rounded_rect_loop(w_in, h_in, r_in, segs=segs)


def make_object(name, mesh, mat=None, collection=None):
    obj = bpy.data.objects.new(name, mesh)
    (collection or bpy.context.collection).objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def set_smooth(obj):
    mesh = obj.data
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def add_weighted_normal(obj, angle_deg=35.0):
    set_smooth(obj)
    mod = obj.modifiers.new("EdgeSplit", "EDGE_SPLIT")
    mod.split_angle = math.radians(angle_deg)
    mod.use_edge_angle = True
    mod.use_edge_sharp = True


# ── Material builders ─────────────────────────────────────────────────────────
def load_image(path, colorspace="sRGB"):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    return img


def make_materials(albedo_path, emissive_path, chrome_rough_path, abs_rough_path, label_path):
    mats = {}

    # 1. Satin brushed chrome bezel
    m = bpy.data.materials.new("Mat_Bezel_Chrome")
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.62, 0.65, 0.68, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.92
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = load_image(chrome_rough_path, "Non-Color")
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Roughness"])
    mats["chrome"] = m

    # 2. Inner dark gasket shadow lip
    m = bpy.data.materials.new("Mat_Bezel_Gasket")
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.04, 0.045, 0.05, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.15
    bsdf.inputs["Roughness"].default_value = 0.42
    mats["gasket"] = m

    # 3. Back-painted pearl-white tempered glass front panel + glowing LED matrix
    m = bpy.data.materials.new("Mat_Front_GlassPanel")
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.image = load_image(albedo_path, "sRGB")
    nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

    tex_em = nt.nodes.new("ShaderNodeTexImage")
    tex_em.image = load_image(emissive_path, "sRGB")
    nt.links.new(tex_em.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 2.40

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.07
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.58
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 1.0
        bsdf.inputs["Coat Roughness"].default_value = 0.025
    mats["front_glass"] = m

    # 4. White ABS housing body & oscillating flap
    m = bpy.data.materials.new("Mat_Housing_ABS")
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.87, 0.88, 0.89, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = load_image(abs_rough_path, "Non-Color")
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Roughness"])
    mats["abs_white"] = m

    # 5. Dark cavity interior / baffle
    m = bpy.data.materials.new("Mat_Cavity_Dark")
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.045, 0.048, 0.052, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.72
    mats["cavity"] = m

    # 6. Internal PTC ceramic/aluminum fin stack
    m = bpy.data.materials.new("Mat_PTC_Core")
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.34, 0.36, 0.38, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.82
    bsdf.inputs["Roughness"].default_value = 0.38
    mats["ptc_metal"] = m

    # 7. Side power switch (dark charcoal housing + matte black rocker)
    m = bpy.data.materials.new("Mat_Switch_Dark")
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.06, 0.065, 0.072, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.38
    mats["switch"] = m

    # 8. Rear rubber bumpers & cord grommet
    m = bpy.data.materials.new("Mat_Rubber_Grey")
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.18, 0.19, 0.20, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.78
    mats["rubber"] = m

    # 9. Rear metal keyhole brackets
    m = bpy.data.materials.new("Mat_Keyhole_Steel")
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.48, 0.50, 0.52, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.85
    bsdf.inputs["Roughness"].default_value = 0.40
    mats["steel"] = m

    # 10. Rear regulatory sticker
    m = bpy.data.materials.new("Mat_Rear_Label")
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex_lbl = nt.nodes.new("ShaderNodeTexImage")
    tex_lbl.image = load_image(label_path, "sRGB")
    nt.links.new(tex_lbl.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.48
    mats["label"] = m

    return mats


# ── Mesh builders ─────────────────────────────────────────────────────────────
def build_chrome_bezel(mat):
    """Lofted satin-chrome rounded-rectangle front frame matching corner_crop.png."""
    segs = 18
    # Cross-section stations: (inset_from_outer, corner_r, y_pos)
    stations = [
        (0.0000, OUTER_R, BODY_JOIN_Y + 0.0010),         # Back lip seating into ABS body
        (0.0000, OUTER_R, -HALF_D + 0.0055),             # Straight outer brushed edge
        (0.0005, OUTER_R - 0.0004, -HALF_D + 0.0030),    # Outer roll start
        (0.0015, OUTER_R - 0.0012, -HALF_D + 0.0009),    # Outer rim highlight curve
        (0.0029, OUTER_R - 0.0024, -HALF_D + 0.0000),    # Front-most rim crest
        (0.0044, OUTER_R - 0.0038, -HALF_D + 0.0008),    # Roll inward into bezel dish
        (0.0068, OUTER_R - 0.0060, -HALF_D + 0.0032),    # Concave brushed silver slope
        (0.0094, OUTER_R - 0.0082, -HALF_D + 0.0039),    # Inner flat shoulder
        (0.0106, GLASS_R + 0.0008, -HALF_D + 0.0032),    # Slight raised inner lip before gasket
        (0.0110, GLASS_R + 0.0004, GLASS_FRONT_Y + 0.0020),  # Drop down into glass pocket
    ]

    bm = bmesh.new()
    rings = []
    for inset, cr, yy in stations:
        pts = rounded_rect_loop(W - 2.0 * inset, H - 2.0 * inset, cr, segs=segs)
        ring = [bm.verts.new((px, yy, pz + H / 2.0)) for (px, pz) in pts]
        rings.append(ring)

    n = len(rings[0])
    for s in range(len(rings) - 1):
        r0 = rings[s]
        r1 = rings[s + 1]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))

    # Box-like cylindrical UV projection for horizontal brushed streaks
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        for loop in face.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (co.x * 2.5 + co.z * 2.5, co.y * 8.0 + co.z * 1.2)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Bezel_Chrome_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = make_object("Bezel_Chrome", mesh, mat)
    set_smooth(obj)
    return obj


def build_gasket_ring(mat):
    """Thin dark inner gasket step separating chrome bezel and front tempered glass."""
    segs = 18
    stations = [
        (0.0108, GLASS_R + 0.0006, GLASS_FRONT_Y - 0.0002),
        (0.0118, GLASS_R + 0.0000, GLASS_FRONT_Y - 0.0002),
        (0.0118, GLASS_R + 0.0000, GLASS_FRONT_Y + 0.0028),
        (0.0108, GLASS_R + 0.0006, GLASS_FRONT_Y + 0.0028),
    ]
    bm = bmesh.new()
    rings = []
    for inset, cr, yy in stations:
        pts = rounded_rect_loop(W - 2.0 * inset, H - 2.0 * inset, cr, segs=segs)
        rings.append([bm.verts.new((px, yy, pz + H / 2.0)) for (px, pz) in pts])

    n = len(rings[0])
    for s in range(len(rings) - 1):
        r0, r1 = rings[s], rings[s + 1]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Bezel_Gasket_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = make_object("Bezel_Gasket", mesh, mat)
    set_smooth(obj)
    return obj


def build_front_glass_panel(mat):
    """Flat rounded-rectangle back-painted pearl-white tempered glass panel."""
    segs = 18
    pts = rounded_rect_loop(GLASS_W + 0.0006, GLASS_H + 0.0006, GLASS_R, segs=segs)
    bm = bmesh.new()
    front_verts = [bm.verts.new((px, GLASS_FRONT_Y, pz + H / 2.0)) for (px, pz) in pts]
    back_verts = [bm.verts.new((px, GLASS_FRONT_Y + 0.0040, pz + H / 2.0)) for (px, pz) in pts]

    front_face = bm.faces.new(front_verts)
    back_face = bm.faces.new(list(reversed(back_verts)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front_verts[j], front_verts[i], back_verts[i], back_verts[j]))

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        for loop in face.loops:
            co = loop.vert.co
            u = (co.x + GLASS_W / 2.0) / GLASS_W
            v = (co.z - BEZEL_W) / GLASS_H
            loop[uv_layer].uv = (u, v)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Front_Panel_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = make_object("Front_Panel", mesh, mat)
    add_weighted_normal(obj, 30.0)
    return obj


def build_housing_body(mat):
    """Smooth rounded-rectangle white ABS rear enclosure behind the chrome bezel."""
    segs = 18
    stations = [
        (0.0006, OUTER_R - 0.0005, BODY_JOIN_Y - 0.0020),  # Slight tuck under chrome bezel
        (0.0002, OUTER_R - 0.0002, BODY_JOIN_Y + 0.0005),  # Shadow groove line at seam
        (0.0000, OUTER_R, BODY_JOIN_Y + 0.0025),
        (0.0000, OUTER_R, HALF_D - 0.0110),                # Main side walls
        (0.0012, OUTER_R - 0.0010, HALF_D - 0.0055),       # Gentle rear chamfer curve
        (0.0042, OUTER_R - 0.0036, HALF_D - 0.0015),
        (0.0082, OUTER_R - 0.0068, HALF_D),                # Flat rear wall face
    ]
    bm = bmesh.new()
    rings = []
    for inset, cr, yy in stations:
        pts = rounded_rect_loop(W - 2.0 * inset, H - 2.0 * inset, cr, segs=segs)
        rings.append([bm.verts.new((px, yy, pz + H / 2.0)) for (px, pz) in pts])

    n = len(rings[0])
    for s in range(len(rings) - 1):
        r0, r1 = rings[s], rings[s + 1]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))

    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    # Planar/box UVs for subtle ABS micro-grain texture
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        for loop in face.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (co.x * 4.0 + co.y * 4.0, co.z * 4.0 + co.y * 2.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Housing_Body_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = make_object("Housing_Body", mesh, mat)
    add_weighted_normal(obj, 38.0)
    return obj


def add_box(bm, center, size):
    mat = Matrix.Translation(center) @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=mat)


def build_top_intake_grille(mats):
    """Recessed top air intake vent with dark backing plenum and molded ABS fins."""
    vent_w = 0.436
    vent_d = 0.044
    vent_y = 0.008  # Centered cleanly on the ABS top surface (behind bezel seam)
    vent_z_top = H + 0.0002

    # Dark recessed backing plate (sealed completely inside trim frame)
    bm_cav = bmesh.new()
    add_box(bm_cav, (0.0, vent_y, vent_z_top - 0.0014), (vent_w - 0.002, vent_d - 0.002, 0.0032))
    mesh_cav = bpy.data.meshes.new("Top_Intake_Cavity_Mesh")
    bm_cav.to_mesh(mesh_cav)
    bm_cav.free()
    make_object("Top_Intake_Cavity", mesh_cav, mats["cavity"])

    # Outer trim frame + vertical louvers + 2 horizontal divider ribs (flush with top surface)
    bm = bmesh.new()
    rail_t = 0.0040
    rail_h = 0.0018
    vent_z_rail = H - 0.0002
    # Front/back frame rails
    add_box(bm, (0.0, vent_y - vent_d / 2 + rail_t / 2, vent_z_rail), (vent_w, rail_t, rail_h))
    add_box(bm, (0.0, vent_y + vent_d / 2 - rail_t / 2, vent_z_rail), (vent_w, rail_t, rail_h))
    # Left/right end caps
    add_box(bm, (-vent_w / 2 + rail_t / 2, vent_y, vent_z_rail), (rail_t, vent_d, rail_h))
    add_box(bm, (vent_w / 2 - rail_t / 2, vent_y, vent_z_rail), (rail_t, vent_d, rail_h))
    # 2 longitudinal crossbars
    for ry in (vent_y - vent_d * 0.16, vent_y + vent_d * 0.16):
        add_box(bm, (0.0, ry, vent_z_rail), (vent_w - rail_t, 0.0028, rail_h * 0.92))
    # 26 vertical ABS fins
    num_fins = 26
    span = vent_w - 2.0 * rail_t - 0.012
    for i in range(num_fins):
        fx = -span / 2.0 + i * (span / (num_fins - 1))
        add_box(bm, (fx, vent_y, vent_z_rail), (0.0024, vent_d - rail_t * 1.4, rail_h * 0.95))

    bmesh.ops.bevel(bm, geom=bm.edges, offset=0.0005, segments=1, affect="EDGES", clamp_overlap=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Top_Intake_Grille_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = make_object("Top_Intake_Grille", mesh, mats["abs_white"])
    add_weighted_normal(obj, 40.0)


def build_bottom_outlet_assembly(mats):
    """Recessed bottom air-outlet plenum, internal PTC ceramic fins, grille, and oscillating louver flap."""
    out_w = 0.448
    out_d = 0.044
    out_y = -0.006  # Near front bottom edge right behind the chrome bezel

    # 1. Dark recessed mouth surround
    bm_cav = bmesh.new()
    add_box(bm_cav, (0.0, out_y, 0.0012), (out_w, out_d, 0.0032))
    mesh_cav = bpy.data.meshes.new("Bottom_Outlet_Cavity_Mesh")
    bm_cav.to_mesh(mesh_cav)
    bm_cav.free()
    make_object("Bottom_Outlet_Cavity", mesh_cav, mats["cavity"])

    # 2. Internal metallic PTC ceramic heater fin array + safety ribs
    bm_ptc = bmesh.new()
    num_slats = 36
    span = out_w - 0.022
    for i in range(num_slats):
        fx = -span / 2.0 + i * (span / (num_slats - 1))
        add_box(bm_ptc, (fx, out_y + 0.004, 0.0001), (0.0016, out_d * 0.72, 0.0022))
    for ry in (out_y - 0.008, out_y + 0.004, out_y + 0.015):
        add_box(bm_ptc, (0.0, ry, -0.0002), (out_w - 0.012, 0.0018, 0.0020))
    mesh_ptc = bpy.data.meshes.new("Bottom_PTC_Core_Mesh")
    bm_ptc.to_mesh(mesh_ptc)
    bm_ptc.free()
    make_object("Bottom_PTC_Core", mesh_ptc, mats["ptc_metal"])

    # 3. White ABS outlet collar/trim frame
    bm_trim = bmesh.new()
    rt = 0.0042
    rh = 0.0032
    add_box(bm_trim, (0.0, out_y - out_d / 2 + rt / 2, 0.0008), (out_w + 0.008, rt, rh))
    add_box(bm_trim, (0.0, out_y + out_d / 2 - rt / 2, 0.0008), (out_w + 0.008, rt, rh))
    add_box(bm_trim, (-out_w / 2 - 0.0015, out_y, 0.0008), (rt + 0.003, out_d, rh))
    add_box(bm_trim, (out_w / 2 + 0.0015, out_y, 0.0008), (rt + 0.003, out_d, rh))
    # Small center pivot support lug for the motorized flap
    for px in (-0.19, 0.0, 0.19):
        add_box(bm_trim, (px, out_y + out_d * 0.25, -0.0014), (0.008, 0.010, 0.0055))
    bmesh.ops.bevel(bm_trim, geom=bm_trim.edges, offset=0.0006, segments=1, affect="EDGES", clamp_overlap=True)
    mesh_trim = bpy.data.meshes.new("Bottom_Outlet_Trim_Mesh")
    bm_trim.to_mesh(mesh_trim)
    bm_trim.free()
    obj_trim = make_object("Bottom_Outlet_Trim", mesh_trim, mats["abs_white"])
    add_weighted_normal(obj_trim, 40.0)

    # 4. Oscillating white ABS curved airfoil louver flap (tilted open forward/down ~25 deg)
    flap_w = out_w - 0.006
    flap_d = 0.029
    flap_t = 0.0034
    bm_flap = bmesh.new()
    # Slight curved airfoil cross-section extruded along X
    n_x = 12
    prof = [
        (0.000, -flap_t * 0.45),
        (flap_d * 0.35, -flap_t * 0.65),
        (flap_d * 0.72, -flap_t * 0.55),
        (flap_d, -flap_t * 0.15),
        (flap_d, flap_t * 0.28),
        (flap_d * 0.70, flap_t * 0.45),
        (flap_d * 0.32, flap_t * 0.50),
        (0.000, flap_t * 0.45),
    ]
    rings = []
    for ix in range(n_x + 1):
        t = ix / n_x
        xx = -flap_w / 2.0 + t * flap_w
        rings.append([bm_flap.verts.new((xx, -py, pz)) for (py, pz) in prof])
    np_ = len(prof)
    for ix in range(n_x):
        r0, r1 = rings[ix], rings[ix + 1]
        for k in range(np_):
            kn = (k + 1) % np_
            bm_flap.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    bm_flap.faces.new(list(reversed(rings[0])))
    bm_flap.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm_flap, faces=bm_flap.faces)

    # Build flap in local hinge space (origin at rear hinge edge, closed at 0 deg)
    # so Three.js can animate rotation.x smoothly between 0 deg (closed) and +46 deg (oscillating).
    hinge_y = out_y + 0.014
    hinge_z = 0.0005

    mesh_flap = bpy.data.meshes.new("Bottom_Outlet_Flap_Mesh")
    bm_flap.to_mesh(mesh_flap)
    bm_flap.free()
    obj_flap = make_object("Bottom_Outlet_Flap", mesh_flap, mats["abs_white"])
    obj_flap.location = Vector((0.0, hinge_y, hinge_z))
    add_weighted_normal(obj_flap, 40.0)


def build_side_power_switch(mats):
    """Physical IP-rated rocker power switch on the right (+X) side of the heater."""
    sx = HALF_W
    sy = 0.012
    sz = 0.068

    bm = bmesh.new()
    # Recessed dark bezel surround
    add_box(bm, (sx + 0.0008, sy, sz), (0.0030, 0.022, 0.032))
    bmesh.ops.bevel(bm, geom=bm.edges, offset=0.0008, segments=2, affect="EDGES", clamp_overlap=True)
    # Rocker button tilted slightly in ON position
    bm_rock = bmesh.new()
    add_box(bm_rock, (0.0, 0.0, 0.0), (0.0046, 0.0135, 0.022))
    bmesh.ops.bevel(bm_rock, geom=bm_rock.edges, offset=0.0007, segments=2, affect="EDGES", clamp_overlap=True)
    rock_mat = Matrix.Translation((sx + 0.0018, sy, sz)) @ Matrix.Rotation(math.radians(-10.0), 4, "Y")
    bmesh.ops.transform(bm_rock, matrix=rock_mat, verts=bm_rock.verts)
    for f in bm_rock.faces:
        bm.faces.new([bm.verts.new(v.co) for v in f.verts])
    bm_rock.free()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new("Side_PowerSwitch_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = make_object("Side_PowerSwitch", mesh, mats["switch"])
    set_smooth(obj)


def build_rear_details(mats):
    """Keyhole wall-mount plates, corner rubber bumpers, regulatory sticker, power cord stub."""
    # 1. Two steel keyhole wall-mount plates
    bm_kh = bmesh.new()
    for kx in (-0.215, 0.215):
        add_box(bm_kh, (kx, HALF_D + 0.0004, 0.158), (0.022, 0.0016, 0.036))
    bmesh.ops.bevel(bm_kh, geom=bm_kh.edges, offset=0.0004, segments=1, affect="EDGES", clamp_overlap=True)
    mesh_kh = bpy.data.meshes.new("Rear_Keyholes_Mesh")
    bm_kh.to_mesh(mesh_kh)
    bm_kh.free()
    make_object("Rear_Keyholes", mesh_kh, mats["steel"])

    # Keyhole dark recessed slot cutouts
    bm_slot = bmesh.new()
    for kx in (-0.215, 0.215):
        add_box(bm_slot, (kx, HALF_D + 0.0011, 0.163), (0.0055, 0.0008, 0.015))
        bmesh.ops.create_cone(
            bm_slot,
            cap_ends=True,
            cap_tris=False,
            segments=16,
            radius1=0.006,
            radius2=0.006,
            depth=0.0009,
            matrix=Matrix.Translation((kx, HALF_D + 0.0011, 0.152)) @ Matrix.Rotation(math.pi / 2.0, 4, "X"),
        )
    mesh_slot = bpy.data.meshes.new("Rear_KeyholeSlots_Mesh")
    bm_slot.to_mesh(mesh_slot)
    bm_slot.free()
    make_object("Rear_KeyholeSlots", mesh_slot, mats["cavity"])

    # 2. Corner rubber standoff bumpers + power cord grommet & stub cable
    bm_rub = bmesh.new()
    for bx in (-0.220, 0.220):
        bmesh.ops.create_cone(
            bm_rub,
            cap_ends=True,
            cap_tris=False,
            segments=16,
            radius1=0.0085,
            radius2=0.0072,
            depth=0.0032,
            matrix=Matrix.Translation((bx, HALF_D + 0.0012, 0.024)) @ Matrix.Rotation(math.pi / 2.0, 4, "X"),
        )
    # Cord strain-relief grommet tucked neatly on rear-right bottom edge
    bmesh.ops.create_cone(
        bm_rub,
        cap_ends=True,
        cap_tris=False,
        segments=14,
        radius1=0.0070,
        radius2=0.0050,
        depth=0.012,
        matrix=Matrix.Translation((0.180, HALF_D - 0.008, 0.016)) @ Matrix.Rotation(math.pi / 2.0, 4, "X"),
    )
    mesh_rub = bpy.data.meshes.new("Rear_Rubber_Mesh")
    bm_rub.to_mesh(mesh_rub)
    bm_rub.free()
    obj_rub = make_object("Rear_Rubber", mesh_rub, mats["rubber"])
    set_smooth(obj_rub)

    # 3. Regulatory rating plate sticker (facing +Y -> glTF -Z)
    lw, lh = 0.120, 0.060
    lcx, lcz = 0.0, 0.088
    ly = HALF_D + 0.0007
    bm_lbl = bmesh.new()
    v0 = bm_lbl.verts.new((lcx + lw / 2, ly, lcz - lh / 2))
    v1 = bm_lbl.verts.new((lcx - lw / 2, ly, lcz - lh / 2))
    v2 = bm_lbl.verts.new((lcx - lw / 2, ly, lcz + lh / 2))
    v3 = bm_lbl.verts.new((lcx + lw / 2, ly, lcz + lh / 2))
    face_lbl = bm_lbl.faces.new((v0, v1, v2, v3))
    uv_layer = bm_lbl.loops.layers.uv.new("UVMap")
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv in zip(face_lbl.loops, uvs):
        loop[uv_layer].uv = uv
    mesh_lbl = bpy.data.meshes.new("Rear_RatingLabel_Mesh")
    bm_lbl.to_mesh(mesh_lbl)
    bm_lbl.free()
    make_object("Rear_RatingLabel", mesh_lbl, mats["label"])


# ── Grounding & export ────────────────────────────────────────────────────────
def normalize_bounds():
    """Ensure exact centering in X/Y and exact Z_min = 0."""
    bpy.context.view_layer.update()
    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    pts = [o.matrix_world @ Vector(c) for o in mesh_objs for c in o.bound_box]
    min_x = min(p.x for p in pts)
    max_x = max(p.x for p in pts)
    min_y = min(p.y for p in pts)
    max_y = max(p.y for p in pts)
    min_z = min(p.z for p in pts)
    max_z = max(p.z for p in pts)
    print(f"Raw bounds (m): X=[{min_x:.4f}, {max_x:.4f}] ({max_x-min_x:.4f})  "
          f"Y=[{min_y:.4f}, {max_y:.4f}] ({max_y-min_y:.4f})  "
          f"Z=[{min_z:.4f}, {max_z:.4f}] ({max_z-min_z:.4f})")

    shift = Vector((-(min_x + max_x) / 2.0, -(min_y + max_y) / 2.0, -min_z))
    for o in mesh_objs:
        o.location += shift
    bpy.context.view_layer.update()


def export_glb():
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        use_selection=False,
    )
    size_kb = os.path.getsize(OUT_GLB) / 1024.0
    print(f"Exported: {OUT_GLB} ({size_kb:.1f} KiB)")


def render_previews(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False

    world = bpy.data.worlds.new("StudioWorld")
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.78, 0.80, 0.83, 1.0)
    bg.inputs["Strength"].default_value = 0.72
    scene.world = world

    # Soft studio lighting setup
    lights = [
        ("KeyLight", (0.85, -1.15, 0.78), 65.0, 0.9, (1.0, 0.98, 0.95)),
        ("FillLight", (-0.95, -0.85, 0.45), 32.0, 1.2, (0.90, 0.95, 1.0)),
        ("RimLight", (0.25, 0.95, 0.72), 45.0, 1.0, (0.98, 0.99, 1.0)),
        ("BottomFill", (0.0, -0.55, -0.45), 14.0, 0.8, (0.95, 0.96, 0.98)),
    ]
    target = Vector((0.0, 0.0, H * 0.5))
    for name, loc, energy, size, color in lights:
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        scene.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = (target - lobj.location).to_track_quat("-Z", "Y").to_euler()

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 50
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    # Temporarily open the louver flap for studio beauty preview renders
    flap = bpy.data.objects.get("Bottom_Outlet_Flap")
    if flap is not None:
        flap.rotation_euler = (math.radians(32.0), 0.0, 0.0)

    views = [
        ("preview-front.png", (0.0, -0.92, H * 0.5)),
        ("preview-three-quarter.png", (0.58, -0.78, H * 0.5 + 0.14)),
        ("preview-bottom-angle.png", (0.46, -0.68, -0.22)),
        ("preview-top-angle.png", (-0.48, -0.60, H + 0.36)),
        ("preview-back.png", (-0.36, 0.84, H * 0.5 + 0.08)),
    ]
    for fname, loc in views:
        cam.location = loc
        cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(out_dir, fname)
        bpy.ops.render.render(write_still=True)
        print(f"Rendered: {scene.render.filepath}")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    albedo_path, emissive_path = generate_front_textures()
    chrome_rough_path = generate_brushed_chrome_roughness()
    abs_rough_path = generate_abs_roughness()
    label_path = generate_rear_label()
    mats = make_materials(albedo_path, emissive_path, chrome_rough_path, abs_rough_path, label_path)

    build_chrome_bezel(mats["chrome"])
    build_gasket_ring(mats["gasket"])
    build_front_glass_panel(mats["front_glass"])
    build_housing_body(mats["abs_white"])
    build_top_intake_grille(mats)
    build_bottom_outlet_assembly(mats)
    build_side_power_switch(mats)
    build_rear_details(mats)

    normalize_bounds()
    export_glb()

    if RENDER_DIR:
        render_previews(RENDER_DIR)


if __name__ == "__main__":
    main()
