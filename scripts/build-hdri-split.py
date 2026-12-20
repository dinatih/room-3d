"""Generate 4K/2K WebP sky domes + compact 512x256 HDR IBL maps from 4K Radiance .hdr files.

Preserves full 4K visual sharpness on CombinedSkyDome while shrinking cold-start sky downloads
from ~25 MB to ~0.7 MB (WebP dome + 512x256 HDR IBL, since Three.js PMREMGenerator downsamples
environment maps to 256px cubemap faces internally).
"""
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = ROOT / 'public/environment/hdri/4k'
OUT_4K_WEBP = ROOT / 'public/environment/hdri/4k-webp'
OUT_2K_WEBP = ROOT / 'public/environment/hdri/2k-webp'
OUT_IBL_HDR = ROOT / 'public/environment/hdri/ibl'


def read_hdr(path: Path) -> np.ndarray:
    data = path.read_bytes()
    pos = 0
    # Parse header until empty line
    while True:
        nl = data.index(b'\n', pos)
        line = data[pos:nl].decode('ascii', errors='ignore').strip()
        pos = nl + 1
        if line == '':
            break
    # Resolution line, e.g. "-Y 2048 +X 4096"
    nl = data.index(b'\n', pos)
    res_line = data[pos:nl].decode('ascii').strip().split()
    pos = nl + 1
    height = int(res_line[1])
    width = int(res_line[3])

    raw = memoryview(data)[pos:]
    rgbe = np.empty((height, width, 4), dtype=np.uint8)
    idx = 0
    for y in range(height):
        b0, b1, b2, b3 = raw[idx], raw[idx + 1], raw[idx + 2], raw[idx + 3]
        if b0 == 2 and b1 == 2 and ((b2 << 8) | b3) == width:
            idx += 4
            for ch in range(4):
                x = 0
                while x < width:
                    code = raw[idx]
                    idx += 1
                    if code > 128:
                        count = code - 128
                        val = raw[idx]
                        idx += 1
                        rgbe[y, x:x + count, ch] = val
                        x += count
                    else:
                        count = code
                        rgbe[y, x:x + count, ch] = raw[idx:idx + count]
                        idx += count
                        x += count
        else:
            row_bytes = width * 4
            rgbe[y] = np.frombuffer(raw[idx:idx + row_bytes], dtype=np.uint8).reshape(width, 4)
            idx += row_bytes

    rgb = np.zeros((height, width, 3), dtype=np.float32)
    e = rgbe[:, :, 3].astype(np.int32)
    mask = e > 0
    scale = np.ldexp(np.ones_like(e[mask], dtype=np.float32), e[mask] - 136)
    rgb[mask] = (rgbe[:, :, :3][mask].astype(np.float32) + 0.5) * scale[:, None]
    return rgb


def write_hdr_uncompressed(path: Path, rgb: np.ndarray) -> None:
    h, w, _ = rgb.shape
    v = np.max(rgb, axis=2)
    rgbe = np.zeros((h, w, 4), dtype=np.uint8)
    mask = v >= 1e-32
    m, e = np.frexp(v[mask])
    scale = (m * 256.0 / v[mask])[:, None]
    rgbe[mask, :3] = np.clip(rgb[mask] * scale, 0, 255).astype(np.uint8)
    rgbe[mask, 3] = np.clip(e + 128, 0, 255).astype(np.uint8)

    header = f'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {h} +X {w}\n'.encode('ascii')
    # Write standard RLE scanlines for compact size
    out = bytearray(header)
    for y in range(h):
        out.extend((2, 2, (w >> 8) & 0xFF, w & 0xFF))
        row = rgbe[y]
        for ch in range(4):
            col = row[:, ch].tobytes()
            x = 0
            while x < w:
                # Find run
                run_val = col[x]
                run_end = x + 1
                while run_end < w and run_end - x < 127 and col[run_end] == run_val:
                    run_end += 1
                if run_end - x >= 4:
                    out.append(128 + (run_end - x))
                    out.append(run_val)
                    x = run_end
                else:
                    lit_start = x
                    x = run_end
                    while x < w and x - lit_start < 128:
                        if x + 3 < w and col[x] == col[x + 1] == col[x + 2] == col[x + 3]:
                            break
                        x += 1
                    out.append(x - lit_start)
                    out.extend(col[lit_start:x])
    path.write_bytes(bytes(out))


def hdr_to_srgb_uint8(rgb: np.ndarray) -> np.ndarray:
    # Preserve linear values <= 0.8 identically so Three.js AgXToneMapping sees identical midtones,
    # with a smooth C1 highlight rolloff into [0.8, 1.0] so bright sun/clouds don't hard-clip.
    x = np.maximum(rgb, 0.0)
    mapped = np.where(x <= 0.8, x, 0.8 + 0.2 * (x - 0.8) / (0.2 + (x - 0.8)))
    srgb = np.where(mapped <= 0.0031308, mapped * 12.92, 1.055 * np.power(np.maximum(mapped, 1e-12), 1.0 / 2.4) - 0.055)
    return np.clip(srgb * 255.0 + 0.5, 0, 255).astype(np.uint8)


def main() -> None:
    OUT_4K_WEBP.mkdir(parents=True, exist_ok=True)
    OUT_2K_WEBP.mkdir(parents=True, exist_ok=True)
    OUT_IBL_HDR.mkdir(parents=True, exist_ok=True)

    for src in sorted(SRC_DIR.glob('*.hdr')):
        stem = src.stem
        rgb = read_hdr(src)
        h, w, _ = rgb.shape

        # 1. 512x256 energy-preserving box-filtered HDR IBL
        fh, fw = h // 256, w // 512
        ibl = rgb[:fh * 256, :fw * 512].reshape(256, fh, 512, fw, 3).mean(axis=(1, 3))
        ibl_path = OUT_IBL_HDR / f'{stem}.hdr'
        write_hdr_uncompressed(ibl_path, ibl)

        # 2. 4K WebP sky dome (full 4096x2048 sharpness)
        img4k = Image.fromarray(hdr_to_srgb_uint8(rgb), mode='RGB')
        p4k = OUT_4K_WEBP / f'{stem}.webp'
        img4k.save(p4k, format='WEBP', quality=92, method=4)

        # 3. 2K WebP sky dome
        img2k = img4k.resize((w // 2, h // 2), Image.Resampling.LANCZOS)
        p2k = OUT_2K_WEBP / f'{stem}.webp'
        img2k.save(p2k, format='WEBP', quality=90, method=4)

        print(f'{stem}: {src.stat().st_size / 1e6:.2f} MB -> 4K WebP {p4k.stat().st_size / 1e3:.0f} KB + 2K WebP {p2k.stat().st_size / 1e3:.0f} KB + IBL HDR {ibl_path.stat().st_size / 1e3:.0f} KB', flush=True)


if __name__ == '__main__':
    main()
