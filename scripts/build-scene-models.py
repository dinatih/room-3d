"""Build scene-only GLBs with 512px textures; keep original models for previews.

Requires Pillow. Only embedded image payloads change; geometry, animation,
materials and samplers retain their original indices and values.
"""
import io
import argparse
import json
from pathlib import Path
import struct
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'src/features/scene/scene-models.json'
TEXTURE_SIZE = 512  # Scene tier: full-resolution originals remain available in previews.


def unpack(data):
    magic, version, length = struct.unpack_from('<III', data)
    if magic != 0x46546C67 or version != 2 or length != len(data):
        raise ValueError('Invalid GLB')
    size, kind = struct.unpack_from('<II', data, 12)
    if kind != 0x4E4F534A:
        raise ValueError('Missing GLB JSON')
    document = json.loads(data[20:20 + size])
    bin_size, bin_kind = struct.unpack_from('<II', data, 20 + size)
    if bin_kind != 0x004E4942 or 28 + size + bin_size != length:
        raise ValueError('Expected one GLB binary chunk')
    return document, data[28 + size:]


def build_model(data, max_size=TEXTURE_SIZE):
    document, original = unpack(data)
    payloads = []
    for view in document['bufferViews']:
        if view.get('buffer', 0) != 0:
            raise ValueError('External GLB buffer')
        start = view.get('byteOffset', 0)
        payloads.append(original[start:start + view['byteLength']])
    changed = []
    used_webp = False
    webp_image_indices = set()
    for index, image in enumerate(document.get('images', [])):
        if 'bufferView' not in image:
            raise ValueError('Expected embedded GLB image')
        orig_bytes = payloads[image['bufferView']]
        with Image.open(io.BytesIO(orig_bytes)) as source:
            rgba = source.convert('RGBA')
            size = source.size
            extrema = rgba.getextrema()
            uniform = all(low == high for low, high in extrema)
            opaque = extrema[3] == (255, 255)
            if uniform:
                result = Image.new('RGB' if opaque else 'RGBA', (1, 1), rgba.getpixel((0, 0))[:3 if opaque else 4])
            elif max(size) > max_size:
                result = rgba.convert('RGB') if opaque else rgba.copy()
                result.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
            else:
                # Re-compress bloated PNGs inside scene models to WebP even when <= 512px
                if image.get('mimeType') == 'image/png' and len(orig_bytes) > 8192:
                    result = rgba.convert('RGB') if opaque else rgba.copy()
                else:
                    continue
            icc = source.info.get('icc_profile')
            # Encode WebP (compact) and compare with PNG for tiny images (e.g. 1x1)
            webp_out = io.BytesIO()
            result.save(webp_out, format='WEBP', quality=86, method=6, icc_profile=icc)
            webp_bytes = webp_out.getvalue()
            if uniform or max(result.size) <= 16:
                png_out = io.BytesIO()
                result.save(png_out, format='PNG', optimize=True, icc_profile=icc)
                png_bytes = png_out.getvalue()
                if len(png_bytes) <= len(webp_bytes):
                    chosen_bytes, chosen_mime = png_bytes, 'image/png'
                else:
                    chosen_bytes, chosen_mime = webp_bytes, 'image/webp'
            else:
                chosen_bytes, chosen_mime = webp_bytes, 'image/webp'
            if result.size == size and len(chosen_bytes) >= len(orig_bytes):
                continue
            payloads[image['bufferView']] = chosen_bytes
            image['mimeType'] = chosen_mime
            if chosen_mime == 'image/webp':
                used_webp = True
                webp_image_indices.add(index)
            changed.append({'image': index, 'before': list(size), 'after': list(result.size), 'mime': chosen_mime})
    if used_webp:
        ext_used = document.setdefault('extensionsUsed', [])
        if 'EXT_texture_webp' not in ext_used:
            ext_used.append('EXT_texture_webp')
        for tex in document.get('textures', []):
            src_idx = tex.get('source')
            if src_idx is None:
                src_idx = tex.get('extensions', {}).get('EXT_texture_webp', {}).get('source')
            if src_idx in webp_image_indices:
                tex.setdefault('extensions', {})['EXT_texture_webp'] = {'source': src_idx}
                tex.pop('source', None)
    # Clean unused EXT_texture_webp if no texture actually uses it
    else:
        still_webp = any(img.get('mimeType') == 'image/webp' for img in document.get('images', []))
        if not still_webp and 'extensionsUsed' in document and 'EXT_texture_webp' in document['extensionsUsed']:
            document['extensionsUsed'].remove('EXT_texture_webp')
            if not document['extensionsUsed']:
                del document['extensionsUsed']
    binary = bytearray()
    for view, payload in zip(document['bufferViews'], payloads):
        binary.extend(b'\0' * (-len(binary) % 4))
        view['byteOffset'] = len(binary)
        view['byteLength'] = len(payload)
        binary.extend(payload)
    document['buffers'][0]['byteLength'] = len(binary)
    encoded = json.dumps(document, separators=(',', ':'), ensure_ascii=False).encode()
    encoded += b' ' * (-len(encoded) % 4)
    binary.extend(b'\0' * (-len(binary) % 4))
    total = 28 + len(encoded) + len(binary)
    output = struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(encoded), 0x4E4F534A) + encoded + struct.pack('<II', len(binary), 0x004E4942) + binary
    return output, changed


if __name__ == '__main__':
    models = json.loads(MANIFEST.read_text())
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', nargs='*', help='Manifest source URLs to rebuild (default: all)')
    args = parser.parse_args()
    for source in args.sources:
        if source not in models:
            parser.error(f'Unknown scene model: {source}')
    total_before = 0
    total_after = 0
    for source in args.sources or models:
        target = models[source]
        src_path = ROOT / 'public' / source.lstrip('/')
        if not src_path.exists():
            print(json.dumps({'source': source, 'skipped': 'missing-source'}), flush=True)
            continue
        data = src_path.read_bytes()
        output, changes = build_model(data)
        destination = ROOT / 'public' / target.lstrip('/')
        # Never write a scene variant larger than its source
        if len(output) > len(data):
            output = data
            changes = []
        destination.write_bytes(output)
        total_before += len(data)
        total_after += len(output)
        print(json.dumps({'source': source, 'target': target, 'bytesBefore': len(data), 'bytesAfter': len(output), 'images': len(changes)}), flush=True)
    print(f'TOTAL: {total_before / 1e6:.2f} MB -> {total_after / 1e6:.2f} MB (saved {(total_before - total_after) / 1e6:.2f} MB)', flush=True)
