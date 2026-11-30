#!/usr/bin/env python3
"""Measure and crop the 68 'Lucia · Capture du guide' screenshots from lara-lucia-coiffure boards."""
import json
from pathlib import Path
from PIL import Image
import numpy as np

ROOT = Path('/home/dinatih/Projects/room-3d')
INDEX_PATH = ROOT / 'src/lara-lucia-hair-index.json'
BOARDS_DIR = ROOT / 'public/lara-lucia-coiffure/boards'
OUT_DIR = ROOT / 'public/lara-lucia-coiffure/captures'

BG_CREAM = np.array([250, 247, 239], dtype=np.int16)


def detect_capture_bbox(board_arr: np.ndarray, crop: list[int], thumb: list[int]) -> tuple[int, int, int, int]:
    cx, cy, cw, ch = crop
    tx, ty, tw, th = thumb
    # The Lucia guide photo sits strictly to the left of the Lara thumbnail (x in [cx+4, tx-4])
    # and between the subtitle line (cy+54) and the bottom caption "Lucia · Capture du guide" (cy+316).
    x0_search = cx + 4
    x1_search = tx - 4
    y0_search = cy + 54
    y1_search = cy + 316
    region = board_arr[y0_search:y1_search, x0_search:x1_search]
    diff = np.abs(region.astype(np.int16) - BG_CREAM).max(axis=2)
    mask = diff > 15
    # Require rows/cols with sufficient non-cream pixels to ignore any stray JPEG/anti-aliasing speck
    row_counts = mask.sum(axis=1)
    col_counts = mask.sum(axis=0)
    ys = np.where(row_counts >= 10)[0]
    xs = np.where(col_counts >= 10)[0]
    if len(xs) == 0 or len(ys) == 0:
        raise RuntimeError(f"Could not detect capture bbox in crop={crop}")
    px0 = int(xs[0]) + x0_search
    px1 = int(xs[-1]) + x0_search + 1
    py0 = int(ys[0]) + y0_search
    py1 = int(ys[-1]) + y0_search + 1
    return px0, py0, px1, py1


def main():
    index = json.loads(INDEX_PATH.read_text(encoding='utf-8'))
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    boards: dict[str, tuple[Image.Image, np.ndarray]] = {}

    for item in index:
        if item['origin'] != 'lucia':
            continue
        bname = item['board']
        if bname not in boards:
            im = Image.open(BOARDS_DIR / f'{bname}.png').convert('RGB')
            boards[bname] = (im, np.array(im))
        im, arr = boards[bname]
        px0, py0, px1, py1 = detect_capture_bbox(arr, item['crop'], item['thumbnail'])
        w, h = px1 - px0, py1 - py0
        cropped = im.crop((px0, py0, px1, py1))
        out_name = f"lucia-{item['number']}.webp"
        out_path = OUT_DIR / out_name
        cropped.save(out_path, 'WEBP', quality=92, method=6)
        item['captureImage'] = f"captures/{out_name}"
        print(f"{item['id']:16s} -> {out_name} ({w}x{h}) from [{px0},{py0},{px1},{py1}]")

    INDEX_PATH.write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print("Done! Updated lara-lucia-hair-index.json")


if __name__ == '__main__':
    main()
