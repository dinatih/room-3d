#!/usr/bin/env python3
"""Assemble the Lara Sim preset or a selected outfit using the indexed Sims 4 CAS resources."""

import json
from pathlib import Path

from build_sims4_clothing_index import parse_casp_lod_tgis
from extract_sims4_real_sim import (
    AURIG_INSTANCE, DEFAULT_MATERIALS_SPEC, MORPH_VARIANTS, TYPE_GEOM, TYPE_RIG, TYPE_RLE2,
    composite_rgba, decode_rle2_rgba, find_casps, parse_geom_skinned, read_casp_tgis, read_from,
    rgba_to_png_bytes, weld_body_normals, write_real_sim_glb,
)
from sims4_formats import DBPFArchive, discover_sims4_dir, parse_rig
from sims4_textures import apply_female_skin_atlas

ROOT = Path(__file__).resolve().parents[2]
PRESET = ROOT / 'src/features/sims4-comparison/sims4LaraPreset.json'
INDEX = ROOT / 'public/animations/sims4/clothing_worker_index.json'
GLASSES = 'yuAcc_GlassesAviators_goldYellow'
GLOVES = 'yuAcc_GlovesEF12Fingerless_Black'
GLASSES_MATERIAL = {
    'name': 'Lara Sim · lunettes',
    'alphaMode': 'BLEND',
    'doubleSided': True,
    'pbrMetallicRoughness': {
        'baseColorTexture': {'index': 2}, 'roughnessFactor': 0.38, 'metallicFactor': 0,
    },
}


def client_packages(install):
    return sorted((install / 'Data/Client').glob('Client*Build*.package'))


def read_accessories(install, rig):
    found, by_tgi, by_ti, _ = find_casps(client_packages(install), (GLASSES, GLOVES))
    archives = {}

    def load(tgi):
        inst, group, kind = tgi
        entry = by_tgi.get((kind, group, inst)) or by_ti[kind, inst]
        return read_from(archives, entry)

    glasses, gloves = (found[name][1] for name in (GLASSES, GLOVES))
    lods = parse_casp_lod_tgis(glasses)
    if lods is None:
        raise ValueError(f'LOD de la pièce CAS introuvable : {GLASSES}')
    meshes = [parse_geom_skinned(load(tgi), rig) for tgi in lods[0] if tgi[2] == TYPE_GEOM]
    textures = [decode_rle2_rgba(load(next(tgi for tgi in read_casp_tgis(part) if tgi[2] == TYPE_RLE2)))
                for part in (glasses, gloves)]
    if any(tex is None for tex in textures):
        raise ValueError('Texture des accessoires de Lara Sim illisible')
    return meshes, *textures


def export_lara_sim(rig, index, spec, out_path, read_blob, accessories, sims4_dir=None):
    morph_id, main, bottom, shoes, hair, use_glasses, use_gloves = spec.split('_')
    morph, rig_scale = MORPH_VARIANTS[morph_id]
    main_type, main_index = main[0], int(main[1:])
    items = index['items']
    is_full_body = main_type == 'f'
    outfit = [(('FullBody' if is_full_body else 'Tank'), items['fullBody' if is_full_body else 'top'][main_index])]
    if not is_full_body:
        outfit.append(('Bottom', items['bottom'][int(bottom)]))
    outfit.append(('Shoes', items['shoes'][int(shoes)]))
    groups = [('Head', index['head']), *outfit, ('Hair', items['hair'][int(hair)])]

    def load(key):
        pkg, offset, size, compression = index['assets'][key]
        return read_blob(index['packages'][pkg], offset, size, compression)

    primitives = []
    textures = {}
    geoms = {}
    for name, row in groups:
        textures[name] = decode_rle2_rgba(load(row[5]))
        if textures[name] is None:
            raise ValueError(f'Texture CAS illisible : {row[0]}')
        geoms[name] = [parse_geom_skinned(load(key), rig) for key in row[6]]
    boot_top = max(float(geom.positions[:, 1].max()) for geom in geoms['Shoes'])
    for name, meshes in geoms.items():
        if name == 'Hair':
            meshes = [max(meshes, key=lambda geom: len(geom.positions))]
        if name in ('Bottom', 'FullBody'):
            # The shoe GEOM replaces the leg sections it covers (including tall boots).
            meshes = [geom for geom in meshes if float(geom.positions[:, 1].max()) > boot_top]
        for geom in meshes:
            if morph is not None and name not in ('Head', 'Hair'):
                geom = morph(geom, rig)
            primitives.append((name, geom, int(name == 'Hair')))
    if morph is not None:
        primitives = weld_body_normals(primitives)

    if sims4_dir is None:
        sims4_dir, _ = discover_sims4_dir()
    if sims4_dir is None:
        raise RuntimeError('Installation des Sims 4 introuvable')
    body = apply_female_skin_atlas(textures['Head'], sims4_dir)
    for name, _ in reversed(outfit):
        body = composite_rgba(body, textures[name])
    images = [body, textures['Hair']]
    materials = list(DEFAULT_MATERIALS_SPEC)
    if use_glasses == '1' or use_gloves == '1':
        glasses_meshes, glasses_rgba, gloves_rgba = accessories()
        if use_gloves == '1':
            images[0] = composite_rgba(body, gloves_rgba)
        if use_glasses == '1':
            primitives.extend(('Glasses', geom, 2) for geom in glasses_meshes)
            images.append(glasses_rgba)
            materials.append(GLASSES_MATERIAL)
    return write_real_sim_glb(out_path, rig, primitives, materials,
                              [rgba_to_png_bytes(rgba, max_dim=1024) for rgba in images], rig_scale=rig_scale)


def main():
    from functools import partial
    from sims4_ondemand_worker import read_dbpf_blob

    install, _ = discover_sims4_dir()
    if install is None:
        raise RuntimeError('Installation des Sims 4 introuvable')
    with DBPFArchive(install / 'Data/Client/ClientFullBuild0.package') as archive:
        rig = parse_rig(archive.read_entry(next(entry for entry in archive.entries
                        if entry.type_id == TYPE_RIG and entry.instance_id == AURIG_INSTANCE)))
    index = json.loads(INDEX.read_text())
    preset = json.loads(PRESET.read_text())
    ids = {category: next(i for i, row in enumerate(index['items'][category]) if row[0] == name)
           for category, name in preset.items()}
    spec = f"standard_t{ids['top']}_{ids['bottom']}_{ids['shoes']}_{ids['hair']}_1_1"
    path = ROOT / 'public/models/sims4_lara.glb'
    handles = {}
    try:
        export_lara_sim(rig, index, spec, path, partial(read_dbpf_blob, handles, install),
                        partial(read_accessories, install, rig), sims4_dir=install)
    finally:
        for handle in handles.values():
            handle.close()
    print(path)


if __name__ == '__main__':
    main()
