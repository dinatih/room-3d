"""Decimate high-poly scene GLBs into *-scene-512.glb variants using Blender.

Keeps originals untouched for previews and unit tests, preserves exact node names,
hierarchy, animations, and glTF node `extras` (robotJoint, footBounds, humanoidBone, etc.),
and compresses textures to WebP (<=512px) + Draco geometry.
"""
import json
import struct
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'src/features/scene/scene-models.json'

# (source public URL, target triangle budget)
TARGETS = [
    ('/items/jumper/jumper.glb', 35000),
    ('/models/microduck.glb', 35000),
    ('/items/unitree-as2w/unitree-as2w.glb', 40000),
    ('/items/unitree-go2/unitree-go2.glb', 35000),
    ('/items/unitree-g1/unitree-g1.glb', 35000),
    ('/items/unitree-h2/unitree-h2.glb', 40000),
    ('/items/raph-rover/raph-rover.glb', 35000),
    ('/items/clip-hanger-16/ClipHanger16Loaded.glb', 18000),
    ('/items/temu-sock-dryer-20/SockDryer20Loaded.glb', 35000),
    ('/items/jordan-hex-mule/JordanHexMule.glb', 15000),
    ('/items/korea-2022-inyeong/Korea2022Inyeong.glb', 18000),
    ('/items/household-showcase/chips.glb', 12000),
    ('/items/framework-laptop13/framework-laptop13.glb', 22000),
    ('/items/toilet-plunger/ToiletPlunger.glb', 10000),
    ('/items/rowenta-rh2079wo/rowenta-rh2079wo.glb', 20000),
    ('/items/plastic-water-bottle/PlasticWaterBottle.glb', 10000),
    ('/items/philips-amf870/philips-amf870.glb', 20000),
    ('/items/aircraft/delorean.glb', 35000),
]


def read_glb_json(path: Path):
    data = path.read_bytes()
    json_len = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + json_len])
    bin_chunk = data[20 + json_len:]
    return doc, bin_chunk


def write_glb(path: Path, doc: dict, bin_chunk: bytes):
    encoded = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    encoded += b' ' * (-len(encoded) % 4)
    total = 20 + len(encoded) + len(bin_chunk)
    header = struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(encoded), 0x4E4F534A)
    path.write_bytes(header + encoded + bin_chunk)


def restore_node_extras(src_path: Path, dst_path: Path):
    src_doc, _ = read_glb_json(src_path)
    dst_doc, bin_chunk = read_glb_json(dst_path)
    src_extras = {n['name']: n['extras'] for n in src_doc.get('nodes', []) if n.get('name') and 'extras' in n}
    if not src_extras:
        return
    restored = 0
    for node in dst_doc.get('nodes', []):
        name = node.get('name')
        if name in src_extras:
            node['extras'] = src_extras[name]
            restored += 1
    write_glb(dst_path, dst_doc, bin_chunk)
    if restored != len(src_extras):
        print(f'  WARNING: restored {restored}/{len(src_extras)} node extras for {dst_path.name}', flush=True)


def decimate_one(source_url: str, target_tris: int):
    src_path = ROOT / 'public' / source_url.lstrip('/')
    dst_url = source_url[:-4] + '-scene-512.glb'
    dst_path = ROOT / 'public' / dst_url.lstrip('/')
    if not src_path.exists():
        print(f'SKIP missing {source_url}', flush=True)
        return None

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src_path))

    mesh_objs = [obj for obj in bpy.data.objects if obj.type == 'MESH' and obj.data]
    # Deduplicate shared mesh datablocks
    seen_meshes = set()
    total_before = 0
    for obj in mesh_objs:
        total_before += sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)

    if total_before <= target_tris:
        print(f'SKIP already low-poly {source_url}: {total_before} tris', flush=True)
        return None

    ratio = max(0.04, min(0.95, target_tris / total_before))

    for obj in mesh_objs:
        mesh = obj.data
        if mesh.name in seen_meshes:
            continue
        seen_meshes.add(mesh.name)
        tris = sum(max(0, len(p.vertices) - 2) for p in mesh.polygons)
        if tris < 300:
            continue
        # Only decimate larger meshes proportionally; keep tiny meshes intact
        mesh_ratio = max(ratio, 200.0 / tris)
        if mesh_ratio >= 0.98:
            continue
        bpy.context.view_layer.objects.active = obj
        mod = obj.modifiers.new(name='SceneDecimate', type='DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = mesh_ratio
        mod.use_collapse_triangulate = True
        if mesh.users > 1:
            old_name = mesh.name
            depsgraph = bpy.context.evaluated_depsgraph_get()
            decimated = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
            obj.modifiers.remove(mod)
            for user in mesh_objs:
                if user.data is mesh:
                    user.data = decimated
            bpy.data.meshes.remove(mesh)
            decimated.name = old_name
            seen_meshes.add(decimated.name)
        else:
            try:
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception as exc:
                print(f'  Modifier apply fallback on {obj.name}: {exc}', flush=True)
                obj.modifiers.remove(mod)

    # Downscale oversized embedded images to <=512px
    for img in bpy.data.images:
        w, h = img.size
        if max(w, h) > 512:
            scale = 512.0 / max(w, h)
            img.scale(max(1, int(round(w * scale))), max(1, int(round(h * scale))))

    total_after = sum(sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons) for obj in mesh_objs)

    bpy.ops.export_scene.gltf(
        filepath=str(dst_path),
        export_format='GLB',
        export_extras=True,
        export_animations=True,
        export_skins=True,
        export_image_format='WEBP',
        export_image_quality=85,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    restore_node_extras(src_path, dst_path)
    print(
        f'DECIMATED {source_url}: {total_before:,} -> {total_after:,} tris | '
        f'{src_path.stat().st_size / 1e6:.2f} MB -> {dst_path.stat().st_size / 1e6:.2f} MB',
        flush=True,
    )
    return dst_url


def main():
    manifest = json.loads(MANIFEST.read_text())
    changed = 0
    for source_url, budget in TARGETS:
        dst_url = decimate_one(source_url, budget)
        if dst_url:
            manifest[source_url] = dst_url
            changed += 1
    if changed:
        sorted_manifest = dict(sorted(manifest.items()))
        MANIFEST.write_text(json.dumps(sorted_manifest, indent=2, ensure_ascii=False) + '\n')
        print(f'Updated {MANIFEST} ({changed} entries)', flush=True)


if __name__ == '__main__':
    main()
