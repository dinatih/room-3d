#!/usr/bin/env python3
"""
sims4_textures.py — Pure Python + NumPy decoders for The Sims 4 texture formats:
  - RLE2 (0x3453CF95): DXT5 run-length encoded mipmap atlas -> RGBA
  - DST  (0x00B2D882): Sims 4 block-stream shuffled DDS (DST1 / DST5 / raw DXT) -> RGBA
"""

from __future__ import annotations

from functools import lru_cache
import io
from pathlib import Path
import struct
from typing import Optional, Tuple

import numpy as np
from PIL import Image


def _dxt1_blocks_to_rgba(w: int, h: int, raw: bytes) -> np.ndarray:
    bw, bh = max(1, (w + 3) // 4), max(1, (h + 3) // 4)
    arr = np.frombuffer(raw[: bw * bh * 8], dtype=np.uint8).reshape(bh, bw, 8)

    c0 = arr[:, :, 0].astype(np.uint16) | (arr[:, :, 1].astype(np.uint16) << 8)
    c1 = arr[:, :, 2].astype(np.uint16) | (arr[:, :, 3].astype(np.uint16) << 8)

    r0 = ((c0 >> 11) & 31).astype(np.int32) * 255 // 31
    g0 = ((c0 >> 5) & 63).astype(np.int32) * 255 // 63
    b0 = (c0 & 31).astype(np.int32) * 255 // 31
    r1 = ((c1 >> 11) & 31).astype(np.int32) * 255 // 31
    g1 = ((c1 >> 5) & 63).astype(np.int32) * 255 // 63
    b1 = (c1 & 31).astype(np.int32) * 255 // 31

    gt = c0 > c1
    pal = np.zeros((bh, bw, 4, 4), dtype=np.uint8)
    pal[:, :, 0] = np.stack([r0, g0, b0, np.full_like(r0, 255)], axis=-1)
    pal[:, :, 1] = np.stack([r1, g1, b1, np.full_like(r1, 255)], axis=-1)
    pal[:, :, 2] = np.stack([
        np.where(gt, (2 * r0 + r1) // 3, (r0 + r1) // 2),
        np.where(gt, (2 * g0 + g1) // 3, (g0 + g1) // 2),
        np.where(gt, (2 * b0 + b1) // 3, (b0 + b1) // 2),
        np.full_like(r0, 255),
    ], axis=-1)
    pal[:, :, 3] = np.stack([
        np.where(gt, (r0 + 2 * r1) // 3, 0),
        np.where(gt, (g0 + 2 * g1) // 3, 0),
        np.where(gt, (b0 + 2 * b1) // 3, 0),
        np.where(gt, 255, 0),
    ], axis=-1)

    cbits = (
        arr[:, :, 4].astype(np.uint32)
        | (arr[:, :, 5].astype(np.uint32) << 8)
        | (arr[:, :, 6].astype(np.uint32) << 16)
        | (arr[:, :, 7].astype(np.uint32) << 24)
    )

    rgba = np.zeros((bh, bw, 4, 4, 4), dtype=np.uint8)
    by_idx = np.arange(bh)[:, None]
    bx_idx = np.arange(bw)[None, :]
    for py in range(4):
        for px in range(4):
            p = py * 4 + px
            c_idx = ((cbits >> (2 * p)) & 3).astype(np.intp)
            rgba[:, :, py, px] = pal[by_idx, bx_idx, c_idx]

    return rgba.transpose(0, 2, 1, 3, 4).reshape(bh * 4, bw * 4, 4)[:h, :w]


def _dxt5_blocks_to_rgba(w: int, h: int, raw: bytes) -> np.ndarray:
    bw, bh = max(1, (w + 3) // 4), max(1, (h + 3) // 4)
    arr = np.frombuffer(raw[: bw * bh * 16], dtype=np.uint8).reshape(bh, bw, 16)

    a0 = arr[:, :, 0].astype(np.int32)
    a1 = arr[:, :, 1].astype(np.int32)
    abits = np.zeros((bh, bw), dtype=np.uint64)
    for k in range(6):
        abits |= arr[:, :, 2 + k].astype(np.uint64) << (8 * k)

    pal_a = np.zeros((bh, bw, 8), dtype=np.uint8)
    pal_a[:, :, 0] = a0
    pal_a[:, :, 1] = a1
    gt = a0 > a1
    for i in range(6):
        c_gt = ((6 - i) * a0 + (1 + i) * a1) // 7
        c_le = ((4 - i) * a0 + (1 + i) * a1) // 5 if i < 4 else (0 if i == 4 else 255)
        pal_a[:, :, 2 + i] = np.where(gt, c_gt, c_le)

    c0 = arr[:, :, 8].astype(np.uint16) | (arr[:, :, 9].astype(np.uint16) << 8)
    c1 = arr[:, :, 10].astype(np.uint16) | (arr[:, :, 11].astype(np.uint16) << 8)
    r0 = ((c0 >> 11) & 31).astype(np.int32) * 255 // 31
    g0 = ((c0 >> 5) & 63).astype(np.int32) * 255 // 63
    b0 = (c0 & 31).astype(np.int32) * 255 // 31
    r1 = ((c1 >> 11) & 31).astype(np.int32) * 255 // 31
    g1 = ((c1 >> 5) & 63).astype(np.int32) * 255 // 63
    b1 = (c1 & 31).astype(np.int32) * 255 // 31

    pal_rgb = np.zeros((bh, bw, 4, 3), dtype=np.uint8)
    pal_rgb[:, :, 0] = np.stack([r0, g0, b0], axis=-1)
    pal_rgb[:, :, 1] = np.stack([r1, g1, b1], axis=-1)
    pal_rgb[:, :, 2] = np.stack([(2 * r0 + r1) // 3, (2 * g0 + g1) // 3, (2 * b0 + b1) // 3], axis=-1)
    pal_rgb[:, :, 3] = np.stack([(r0 + 2 * r1) // 3, (g0 + 2 * g1) // 3, (b0 + 2 * b1) // 3], axis=-1)

    cbits = (
        arr[:, :, 12].astype(np.uint32)
        | (arr[:, :, 13].astype(np.uint32) << 8)
        | (arr[:, :, 14].astype(np.uint32) << 16)
        | (arr[:, :, 15].astype(np.uint32) << 24)
    )

    rgba = np.zeros((bh, bw, 4, 4, 4), dtype=np.uint8)
    by_idx = np.arange(bh)[:, None]
    bx_idx = np.arange(bw)[None, :]
    for py in range(4):
        for px in range(4):
            p = py * 4 + px
            a_idx = ((abits >> (3 * p)) & 7).astype(np.intp)
            c_idx = ((cbits >> (2 * p)) & 3).astype(np.intp)
            rgba[:, :, py, px, :3] = pal_rgb[by_idx, bx_idx, c_idx]
            rgba[:, :, py, px, 3] = pal_a[by_idx, bx_idx, a_idx]

    return rgba.transpose(0, 2, 1, 3, 4).reshape(bh * 4, bw * 4, 4)[:h, :w]


def decode_rle2_rgba(buf: bytes) -> Optional[np.ndarray]:
    if len(buf) < 36:
        return None
    magic, rle, w, h, mips, _ = struct.unpack_from("<4s4sHHHH", buf, 0)
    if rle != b"RLE2" or magic != b"DXT5":
        return None
    cmd_off, b2_off, b3_off, b0_off, b1_off = struct.unpack_from("<5I", buf, 16)
    bw, bh = max(1, (w + 3) // 4), max(1, (h + 3) // 4)
    total_blocks = bw * bh
    out = bytearray()
    cp = cmd_off
    p0, p1, p2, p3 = b0_off, b1_off, b2_off, b3_off
    done = 0
    while done < total_blocks and cp + 2 <= b2_off:
        token, = struct.unpack_from("<H", buf, cp)
        cp += 2
        op = token & 3
        cnt = token >> 2
        if op == 0:
            out.extend(b"\x00" * (16 * cnt))
        elif op == 1:
            for _ in range(cnt):
                out.extend(buf[p0 : p0 + 2]); p0 += 2
                out.extend(buf[p1 : p1 + 6]); p1 += 6
                out.extend(buf[p2 : p2 + 4]); p2 += 4
                out.extend(buf[p3 : p3 + 4]); p3 += 4
        elif op == 2:
            for _ in range(cnt):
                out.extend(b"\xff\xff\x00\x00\x00\x00\x00\x00")
                out.extend(buf[p2 : p2 + 4]); p2 += 4
                out.extend(buf[p3 : p3 + 4]); p3 += 4
        else:
            return None
        done += cnt
    if len(out) < total_blocks * 16:
        out.extend(b"\x00" * (total_blocks * 16 - len(out)))
    return _dxt5_blocks_to_rgba(w, h, bytes(out))


def decode_dst_rgba(buf: bytes) -> Optional[np.ndarray]:
    if len(buf) < 128 or buf[:4] != b"DDS ":
        return None
    h, w = struct.unpack_from("<II", buf, 12)
    fourcc = buf[84:88]
    data = buf[128:]
    bw, bh = max(1, (w + 3) // 4), max(1, (h + 3) // 4)
    n0 = bw * bh

    if fourcc == b"DST1":
        total_all = len(data) // 8
        b2 = np.frombuffer(data[: total_all * 4], dtype=np.uint8).reshape(total_all, 4)[:n0]
        b3 = np.frombuffer(data[total_all * 4 : total_all * 8], dtype=np.uint8).reshape(total_all, 4)[:n0]
        blocks = np.concatenate([b2, b3], axis=1).tobytes()
        return _dxt1_blocks_to_rgba(w, h, blocks)
    if fourcc == b"DXT1":
        return _dxt1_blocks_to_rgba(w, h, data[: n0 * 8])
    if fourcc == b"DST5":
        total_all = len(data) // 16
        b0 = np.frombuffer(data[0 : total_all * 2], dtype=np.uint8).reshape(total_all, 2)[:n0]
        # The two endpoint planes precede both selector planes across all mips.
        b2 = np.frombuffer(data[total_all * 2 : total_all * 6], dtype=np.uint8).reshape(total_all, 4)[:n0]
        b1 = np.frombuffer(data[total_all * 6 : total_all * 12], dtype=np.uint8).reshape(total_all, 6)[:n0]
        b3 = np.frombuffer(data[total_all * 12 : total_all * 16], dtype=np.uint8).reshape(total_all, 4)[:n0]
        blocks = np.concatenate([b0, b1, b2, b3], axis=1).tobytes()
        return _dxt5_blocks_to_rgba(w, h, blocks)
    if fourcc == b"DXT5":
        return _dxt5_blocks_to_rgba(w, h, data[: n0 * 16])
    return None


def rgba_to_png_bytes(rgba: np.ndarray, max_dim: Optional[int] = None, *, optimize: bool = True) -> bytes:
    img = Image.fromarray(rgba, mode="RGBA")
    if max_dim is not None and max(img.size) > max_dim:
        scale = max_dim / max(img.size)
        img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))), Image.Resampling.LANCZOS)
    bio = io.BytesIO()
    img.save(bio, format="PNG", optimize=optimize)
    return bio.getvalue()


def composite_rgba(base: np.ndarray, overlay: np.ndarray) -> np.ndarray:
    """Alpha-composite overlay RGBA over base RGBA in straight alpha."""
    if overlay.shape[:2] != base.shape[:2]:
        ov_img = Image.fromarray(overlay, mode="RGBA").resize((base.shape[1], base.shape[0]), Image.Resampling.BILINEAR)
        overlay = np.asarray(ov_img)
    src_a = overlay[:, :, 3:4].astype(np.float32) / 255.0
    dst_a = base[:, :, 3:4].astype(np.float32) / 255.0
    out_a = src_a + dst_a * (1.0 - src_a)
    safe_a = np.where(out_a > 1e-6, out_a, 1.0)
    out_rgb = (
        overlay[:, :, :3].astype(np.float32) * src_a
        + base[:, :, :3].astype(np.float32) * dst_a * (1.0 - src_a)
    ) / safe_a
    res = np.empty_like(base)
    res[:, :, :3] = np.clip(out_rgb, 0, 255).astype(np.uint8)
    res[:, :, 3:4] = np.clip(out_a * 255.0, 0, 255).astype(np.uint8)
    return res


# Base-game warm TONE 0x2F6A, plus male young-adult neutral and muscular overlays.
WARM_SKIN = 0x9DAE380C85D28E27
WARM_SKIN_SWATCH = np.array([132, 90, 72], dtype=np.float32) / 255
NEUTRAL_DETAIL = 0x58F8275474E1AE00
FIT_DETAIL = 0xF5A23C00099ADF1C
# Base-game light-warm TONE 0x2F5A and female young-adult neutral/muscular overlays.
FEMALE_SKIN = 0xF4350416521A932F
FEMALE_NEUTRAL_DETAIL = 0x59093C1074E2C911
FEMALE_FIT_DETAIL = 0x3A8BC2ABBFEA0DCF

TEETH_CAS_PART = "yuTeeth"
TEETH_MATERIAL = {
    "name": "Sims4_Teeth_Mat",
    "doubleSided": False,
    "pbrMetallicRoughness": {
        "baseColorFactor": [0.94, 0.92, 0.88, 1.0],
        "metallicFactor": 0.0,
        "roughnessFactor": 0.25,
    },
}


def skin_atlas(
    base: np.ndarray,
    tone: np.ndarray,
    neutral: np.ndarray,
    fit: Optional[np.ndarray] = None,
    swatch: Optional[np.ndarray] = WARM_SKIN_SWATCH,
    fit_opacity: float = 0.64,
) -> np.ndarray:
    """Replace the default head atlas's baked underwear with bare TONE skin and detail shading."""
    # The skin swatch is linear. The GLB base color atlas is sRGB.
    linear = tone[:, :, :3].astype(np.float32) / 255
    color = np.where(linear <= .0031308, linear * 12.92, 1.055 * linear**(1/2.4) - .055)
    torso_sample = color[color.shape[0]*3//5, color.shape[1]//5]
    preserve_face_contrast = swatch is None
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
    face_l = light[:, :, None] / 156
    if preserve_face_contrast:
        # Keep dark brows, lashes, and lip creases crisp instead of lifting them to the .60 floor.
        face_shading = np.where(face_l >= .72, .60 + .32 * face_l, face_l * (.60 / .72 + .32))
    else:
        face_shading = .60 + .32 * face_l
    # The adult head UVs place the lower neck between V=.465 and .495.
    # Reach the body's lighting just above the seam to leave room for filtering.
    neck_blend_start, neck_blend_end = .465, .492
    v = (np.arange(light.shape[0], dtype=np.float32) + .5) / light.shape[0]
    neck_blend = np.clip((v - neck_blend_start) / (neck_blend_end - neck_blend_start), 0, 1)
    neck_blend = neck_blend * neck_blend * (3 - 2 * neck_blend)
    face_shading += (.92 - face_shading) * neck_blend[:, None, None]
    detail_shading = 1 + (brightness - .73) * .65 * weight
    skin = color * face_shading * detail_shading
    # The atlas reserves separate, untinted islands for eyes and the inside of the mouth.
    skin_mask = tone[:, :, 3] != 0
    height, width = skin_mask.shape
    skin_mask[:height//4, :] = False
    skin_mask[height//4:int(height*.300), :int(width*.098)] = False
    skin_mask[int(height*.307):int(height*.318), :int(width*.057)] = False
    skin_mask[height//4:int(height*.322), int(width*.943):] = False
    y0, y1 = height // 4, int(height * .305)
    x0, x1 = int(width * .885), int(width * .943)
    # The mouth interior island sits above-right of a diagonal seam; an axis-aligned box clips the back of the scalp.
    v_mouth, u_mouth = np.ogrid[y0:y1, x0:x1]
    skin_mask[y0:y1, x0:x1] &= (u_mouth / width - (4 / 3) * (v_mouth / height) < 0.510)
    result = base.copy()
    result[skin_mask, :3] = np.clip(skin[skin_mask] * 255, 0, 255).astype(np.uint8)
    return result


@lru_cache(maxsize=2)
def _load_female_skin_textures(sims4_dir: Path) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    from sims4_formats import DBPFArchive

    targets = (FEMALE_SKIN, FEMALE_NEUTRAL_DETAIL, FEMALE_FIT_DETAIL)
    found: dict[int, np.ndarray] = {}
    for pkg in sorted((sims4_dir / "Data/Client").glob("ClientFullBuild*.package")):
        with DBPFArchive(pkg) as archive:
            for entry in archive.entries:
                if entry.type_id == 0x3453CF95 and entry.instance_id in targets and entry.instance_id not in found:
                    rgba = decode_rle2_rgba(archive.read_entry(entry))
                    if rgba is None:
                        raise ValueError(f"Texture RLE2 illisible : 0x{entry.instance_id:016x}")
                    found[entry.instance_id] = rgba
        if len(found) == len(targets):
            break
    missing = [f"0x{iid:016x}" for iid in targets if iid not in found]
    if missing:
        raise FileNotFoundError(f"Textures de peau féminines absentes de {sims4_dir} : {', '.join(missing)}")
    return found[FEMALE_SKIN], found[FEMALE_NEUTRAL_DETAIL], found[FEMALE_FIT_DETAIL]


def apply_female_skin_atlas(base: np.ndarray, sims4_dir: Path, fit_opacity: float = 0.0) -> np.ndarray:
    """Apply the base-game female skin tone and anatomy shading across head and body."""
    tone, neutral, fit = _load_female_skin_textures(Path(sims4_dir).resolve())
    return skin_atlas(
        base,
        tone,
        neutral,
        fit if fit_opacity > 0 else None,
        swatch=None,
        fit_opacity=fit_opacity,
    )
