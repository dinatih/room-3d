"""Read local CAS resources for the style fitting room."""

from dataclasses import dataclass
from functools import cached_property, lru_cache
from io import BytesIO
import json
from pathlib import Path
import re
import struct
from PIL import Image

from build_dinatih import shape_body, shape_face
from build_sims4_clothing_index import package_priority, read_casp_tgis
from extract_sims4_real_sim import (
    DEFAULT_MATERIALS_SPEC, MORPH_VARIANTS, STANDARD_CAS_PARTS, TYPE_CASP, TYPE_GEOM, TYPE_RLE2,
    parse_geom_skinned, weld_body_normals, write_real_sim_glb,
)
from sims4_formats import DBPFArchive, DBPFEntry
from sims4_face_sculpt import sculpt_face
from sims4_textures import (
    FEMALE_FIT_DETAIL, FEMALE_NEUTRAL_DETAIL, FEMALE_SKIN, FIT_DETAIL, NEUTRAL_DETAIL,
    TEETH_CAS_PART, TEETH_MATERIAL, WARM_SKIN,
    composite_rgba, decode_rle2_rgba, rgba_to_png_bytes, skin_atlas,
)

TYPE_THUMBNAIL = 0x3C1AF1F2
# Portrait-sized CAS thumbnails have separate groups for the two model frames.
PORTRAIT_GROUPS = {'female': 0x02, 'male': 0x102}
YOUNG_ADULT_OR_ADULT = 0x30
MALE, FEMALE = 0x1000, 0x2000
HUMAN = 1

HAT, HAIR, HEAD = 1, 2, 3
FULL_BODY, TOP, BOTTOM, SHOES = 5, 6, 7, 8
EYEGLASSES = 11
# CAS body type is also the equipment slot. Left and right jewelry can coexist.
SLOTS = {
    HAT: 'hat', HAIR: 'hair',
    FULL_BODY: 'fullBody', TOP: 'top', BOTTOM: 'bottom', SHOES: 'shoes',
    9: 'accessory', 10: 'earrings', EYEGLASSES: 'glasses', 12: 'necklace', 13: 'gloves',
    14: 'braceletLeft', 15: 'braceletRight', 16: 'lipRingLeft', 17: 'lipRingRight',
    18: 'noseRingLeft', 19: 'noseRingRight', 20: 'browRingLeft', 21: 'browRingRight',
    22: 'indexRingLeft', 23: 'indexRingRight', 24: 'thirdRingLeft', 25: 'thirdRingRight',
    26: 'middleRingLeft', 27: 'middleRingRight', 28: 'beard', 29: 'lipstick',
    30: 'eyeshadow', 31: 'eyeliner', 32: 'blush', 33: 'facePaint', 34: 'eyebrows',
    35: 'eyes', 36: 'socks', 37: 'eyelashes', 38: 'forehead', 39: 'freckles',
    40: 'dimpleLeft', 41: 'dimpleRight', 42: 'tights', 43: 'lipMoleLeft', 44: 'lipMoleRight',
    45: 'tattooForearmLeft', 46: 'tattooArmLeft', 47: 'tattooForearmRight', 48: 'tattooArmRight',
    49: 'tattooLegLeft', 50: 'tattooLegRight', 51: 'tattooLowerBack', 52: 'tattooUpperBack',
    53: 'tattooAbdomen', 54: 'tattooChest', 55: 'cheekMoleLeft', 56: 'cheekMoleRight',
    57: 'mouthCrease', 58: 'skinDetail', 62: 'noseColor', 63: 'eyesSecondary',
    71: 'forearmScar', 72: 'acne', 73: 'fingernails', 74: 'toenails', 75: 'hairColor',
    76: 'bite', 77: 'bodyFreckles', 78: 'bodyHairArm', 79: 'bodyHairLeg',
    80: 'bodyHairChest', 81: 'bodyHairBack', 82: 'armScarLeft', 83: 'armScarRight',
    84: 'chestScar', 85: 'backScar', 86: 'legScarLeft', 87: 'legScarRight', 88: 'backAttachment',
    89: 'pubertyAcne', 90: 'faceScar', 91: 'faceBirthmark', 92: 'backBirthmark',
    93: 'chestBirthmark', 94: 'armBirthmark', 95: 'faceMole', 96: 'chestMole',
    97: 'backMole', 98: 'legBirthmark', 99: 'chestStretchmarks', 100: 'backStretchmarks',
}
PARTS_REQUIRING_GEOMETRY = {HAT, FULL_BODY, TOP, BOTTOM, SHOES}
FILTER_TAG_CATEGORIES = {0x51, 0x52, 0x53, 0x54, 0x60, 0x63, 0x64}
PACK_DIRECTORY = re.compile(r'^(?:EP|GP|SP|FP)\d+$')

ROOT = Path(__file__).resolve().parents[2]
PRESETS = ROOT / 'src/features/sims4-comparison'


def resource_key(link):
    instance, group, kind = link
    return kind, group, instance


def key(tgi):
    kind, group, instance = tgi
    return f'{kind:08x}:{group:08x}:{instance:016x}'


def casp_header(data):
    # BinaryWriter's 7-bit string length precedes the UTF-16BE CAS name.
    version, tgi_offset = struct.unpack_from('<II', data)
    cursor = 12
    length = shift = 0
    while True:
        byte = data[cursor]
        cursor += 1
        length |= (byte & 0x7f) << shift
        if not byte & 0x80:
            break
        shift += 7
    name = data[cursor:cursor + length].decode('utf-16-be')
    cursor += length + 15  # Sort priority, swatch order, outfit ID, material hash, flags.
    cursor += int(version >= 39) + 2 * int(version >= 50)
    if version >= 51:
        cursor += 4 + 8 * struct.unpack_from('<I', data, cursor)[0]
    else:
        cursor += 16 if version >= 41 else 8
    cursor += 8 if version >= 37 else 4  # Excluded modifier regions.
    tag_count = struct.unpack_from('<I', data, cursor)[0]
    tag_format = '<HI' if version >= 37 else '<HH'
    tags_start = cursor + 4
    cursor = tags_start + struct.calcsize(tag_format) * tag_count
    tags = sorted({value for category, value in struct.iter_unpack(tag_format, data[tags_start:cursor])
                   if category in FILTER_TAG_CATEGORIES})
    cursor += 12 + 4 * int(version >= 43) + 1  # Price, title, description, unknown, texture space.
    body_type, _, age_gender = struct.unpack_from('<III', data, cursor)
    cursor += 12
    species = struct.unpack_from('<I', data, cursor)[0] if version >= 32 else HUMAN
    cursor += 4 * int(version >= 32)
    pack_id = struct.unpack_from('<H', data, cursor)[0] if version >= 34 else 0
    cursor += 12 if version >= 34 else 1 + int(bool(data[cursor]))
    color_count = data[cursor]
    colors = [f'#{color & 0xffffff:06x}' for color, in struct.iter_unpack(
        '<I', data[cursor + 1:cursor + 1 + color_count * 4],
    )]
    cursor += 1 + color_count * 4 + 2  # Buff and swatch keys.
    cursor += 8 * int(version >= 28)  # Voice effect.
    if version >= 30:
        cursor += 1 + 4 * data[cursor]  # Material-set hashes.
    cursor += 4 * int(version >= 31) + 8 * int(version >= 46)
    cursor += 8 * int(version >= 38) + 8 * int(version >= 39)  # Opposite and fallback parts.
    cursor += 44 * int(version >= 44)  # Opacity and three colour sliders.
    if version >= 46:
        cursor += 1 + data[cursor]
    cursor += 2  # Naked and parent keys.
    layer = struct.unpack_from('<i', data, cursor)[0]
    cursor += 4
    return name, body_type, age_gender, species, pack_id, colors, tags, layer, cursor, tgi_offset + 8


def casp_render_links(data, cursor, table_offset):
    links = read_casp_tgis(data)
    lod0 = []
    lod_count = data[cursor]
    cursor += 1
    for _ in range(lod_count):
        level = data[cursor]
        cursor += 6 + 12 * data[cursor + 5]
        count = data[cursor]
        cursor += 1
        if level == 0:
            lod0 = [links[index] for index in data[cursor:cursor + count]]
        cursor += count
    cursor += 1 + data[cursor]  # Slot keys.
    if cursor >= table_offset:
        raise ValueError('Table LOD CASP invalide')
    diffuse = data[cursor]
    geometry = [resource_key(link) for link in lod0 if link[2] == TYPE_GEOM]
    texture = resource_key(links[diffuse]) if diffuse < len(links) and any(links[diffuse]) else None
    return geometry, texture


@dataclass
class Part:
    entry: DBPFEntry
    name: str
    body_type: int
    age_gender: int
    pack_id: int
    colors: list
    tags: list
    layer: int
    geometry: list
    texture: tuple | None

    @cached_property
    def id(self):
        return key(self.entry.tgi)

    def matches_cut(self, frame):
        # CAS availability can include adaptations of a mesh made for the other frame.
        prefix = self.name[:2].lower()
        if prefix in ('yf', 'ym'):
            return prefix == ('ym' if frame == 'male' else 'yf')
        return bool(self.age_gender & (MALE if frame == 'male' else FEMALE))


class StyleCatalog:
    def __init__(self, install, mods_dir=None):
        self.install = install
        root = Path(__file__).resolve().parents[2]
        self.mods_dirs = (
            [Path(mods_dir)] if mods_dir is not None
            else [root / 'sources_backup' / 'hair_cc', root / 'sources_backup' / 'mods_cc']
        )
        self.archives = {}
        self.parts = {}
        self.textures = {}
        self.geometry = {}
        self.thumbnails = {}
        self.pack_codes = {}
        public_body_types = {*SLOTS, HEAD}

        packages = sorted(install.rglob('*.package'),
                          key=lambda pkg: package_priority(pkg.relative_to(install).as_posix()))
        for mdir in self.mods_dirs:
            if mdir.is_dir():
                packages.extend(sorted(mdir.rglob('*.package')))
        for pkg in packages:
            is_base = pkg.is_relative_to(install)
            relative = pkg.relative_to(install) if is_base else None
            pack = next((name for name in relative.parts if PACK_DIRECTORY.fullmatch(name)), None) if relative else 'MODS'
            with DBPFArchive(pkg) as archive:
                for entry in archive.entries:
                    if entry.type_id == TYPE_RLE2:
                        self.textures[entry.tgi] = entry
                    elif entry.type_id == TYPE_GEOM:
                        self.geometry[entry.tgi] = entry
                    elif entry.type_id == TYPE_THUMBNAIL and entry.group_id in PORTRAIT_GROUPS.values():
                        self.thumbnails[entry.instance_id, entry.group_id] = entry
                    elif entry.type_id == TYPE_CASP:
                        data = archive.read_entry(entry)
                        if not data:
                            continue
                        name, body, age, species, pack_id, colors, tags, layer, cursor, table = casp_header(data)
                        if pack and pack_id:
                            self.pack_codes[pack_id] = pack
                        if species != HUMAN or not age & YOUNG_ADULT_OR_ADULT or body not in public_body_types:
                            continue
                        geometry, diffuse = casp_render_links(data, cursor, table)
                        self.parts[key(entry.tgi)] = Part(entry, name, body, age, pack_id, colors, tags, layer,
                                                          geometry, diffuse)

        self.parts = {part_id: part for part_id, part in self.parts.items()
                      if (part.texture is None or part.texture in self.textures)
                      and (part.body_type not in PARTS_REQUIRING_GEOMETRY or part.geometry)
                      and all(tgi in self.geometry for tgi in part.geometry)}
        self.by_name = {}
        for part in self.parts.values():
            self.by_name.setdefault(part.name.lower(), []).append(part)

    def preset_part(self, name, actor):
        frame_flag = MALE if actor == 'dinatih' else FEMALE
        return min(self.by_name[name.lower()], key=lambda part: not part.age_gender & frame_flag)

    def close(self):
        for archive in self.archives.values():
            archive.__exit__(None, None, None)

    def read(self, entry):
        if entry.package_path not in self.archives:
            self.archives[entry.package_path] = DBPFArchive(entry.package_path).__enter__()
        return self.archives[entry.package_path].read_entry(entry)

    def texture(self, tgi):
        rgba = decode_rle2_rgba(self.read(self.textures[tgi]))
        if rgba is None:
            raise ValueError(f'Texture RLE2 illisible · {key(tgi)}')
        return rgba

    def thumbnail(self, frame, part_id, out):
        entry = self.thumbnails[self.parts[part_id].entry.instance_id, PORTRAIT_GROUPS[frame]]
        with Image.open(BytesIO(self.read(entry))) as source:
            portrait = source.convert('RGBA')
            # EA stores the foreground mask as a PNG in the JPEG's ALFA marker.
            chunks = [payload[8:] for _, payload in getattr(source, 'applist', ()) if payload.startswith(b'ALFA')]
            if chunks:
                with Image.open(BytesIO(b''.join(chunks))) as mask:
                    portrait.putalpha(mask.convert('L'))
            portrait.save(out, format='PNG')
        return out.stat().st_size

    @cached_property
    def presets(self):
        lucia = json.loads((PRESETS / 'sims4LuciaPreset.json').read_text())
        marissa = json.loads((PRESETS / 'sims4MarissaPreset.json').read_text())
        dinatih = json.loads((PRESETS / 'sims4DinatihPreset.json').read_text())
        extra = {
            cid: {**json.loads((PRESETS / f'sims4{cid.capitalize()}Preset.json').read_text()), 'head': 'yfHead'}
            for cid in ('rosanna', 'delphina', 'cha', 'sabira', 'sara', 'helena', 'inyeong')
        }
        return {
            'standard': {**STANDARD_CAS_PARTS, 'morph': 'standard'},
            'curvy': {
                'head': STANDARD_CAS_PARTS['head'],
                'morph': 'curvy',
                'top': 'yfTop_BraSports_Black',
                'bottom': 'yfBottom_ShortShorts_Black',
                'shoes': 'yfShoes_CrossTrainersAthletic_White',
                'hair': 'yfHair_PonyTailTight_Red',
            },
            'lucia': {**lucia, 'head': 'yfHead'},
            'marissa': {**marissa, 'head': 'yfHead'},
            **extra,
            'dinatih': dinatih,
        }

    def write_catalog(self, out):
        presets = {}
        ignored = {'head', 'morph', 'heightCm', 'accessories', 'makeup', 'tattoos', 'skinSwatch',
                   'faceStyle', 'faceSculpt', 'bodyStyle', 'topTint', 'topPrint', 'bottomTint',
                   'accessoryTints', 'alternateHair'}
        for actor, preset in self.presets.items():
            names = [name for slot, name in preset.items() if slot not in ignored]
            names += preset.get('accessories', []) + preset.get('makeup', [])
            presets[actor] = [self.preset_part(name, actor).id for name in names]
        entries = [
            {
                'id': part.id, 'name': part.name, 'slot': SLOTS[part.body_type],
                'male': part.matches_cut('male'), 'female': part.matches_cut('female'),
                'package': part.entry.package_path.relative_to(self.install).as_posix()
                if part.entry.package_path.is_relative_to(self.install)
                else f'Mods/{part.entry.package_path.name}',
                'pack': ('MODS' if not part.entry.package_path.is_relative_to(self.install)
                         else self.pack_codes.get(part.pack_id, str(part.pack_id) if part.pack_id else 'BASE')),
                'colors': part.colors, 'tags': part.tags,
                'thumbnails': [frame for frame, group in PORTRAIT_GROUPS.items()
                               if (part.entry.instance_id, group) in self.thumbnails],
            }
            for part in sorted(self.parts.values(), key=lambda item: (item.name.lower(), item.id))
            if part.body_type in SLOTS
        ]
        return out.write_text(json.dumps({'items': entries, 'presets': presets}, separators=(',', ':')))

    # Keep the last actor's atlas in memory while fitting successive garments.
    @lru_cache(maxsize=1)
    def skin_for_actor(self, actor):
        preset = self.presets[actor]
        head = self.preset_part(preset['head'], actor)
        male = actor == 'dinatih'
        body = self.part_texture(head)
        if male:
            body = skin_atlas(
                body,
                self.texture_by_instance(WARM_SKIN),
                self.texture_by_instance(NEUTRAL_DETAIL),
                self.texture_by_instance(FIT_DETAIL),
            )
        else:
            fit = self.texture_by_instance(FEMALE_FIT_DETAIL) if preset['morph'] == 'fit' else None
            swatch = None
            if 'skinSwatch' in preset:
                import numpy as np
                swatch = np.array(preset['skinSwatch'], dtype=np.float32) / 255.0
            body = skin_atlas(
                body,
                self.texture_by_instance(FEMALE_SKIN),
                self.texture_by_instance(FEMALE_NEUTRAL_DETAIL),
                fit,
                swatch=swatch,
                fit_opacity=.35,
            )
            if actor == 'marissa':
                from marissa_tattoos import apply_marissa_tattoos
                body = apply_marissa_tattoos(body)
            elif preset.get('tattoos'):
                from character_tattoos import apply_character_tattoos
                body = apply_character_tattoos(body, preset['tattoos'])
        return body

    def export(self, actor, ids, rig, out):
        preset = self.presets[actor]
        head = self.preset_part(preset['head'], actor)
        parts = [self.parts[part_id] for part_id in ids]
        selected = {part.body_type: part for part in parts}
        if len(selected) != len(parts) or HEAD in selected:
            raise ValueError('Sélection CAS invalide · une variante par emplacement')
        if ((FULL_BODY in selected and (TOP in selected or BOTTOM in selected))
                or (FULL_BODY not in selected and not {TOP, BOTTOM}.issubset(selected))
                or SHOES not in selected):
            raise ValueError('Sélection CAS invalide · choisir un haut et un bas ou une tenue complète, et des chaussures')

        male = actor == 'dinatih'
        body_morph, scale = (shape_body, 1) if male else MORPH_VARIANTS[preset['morph']]
        body = self.skin_for_actor(actor)

        shoe_geoms = self.meshes(selected[SHOES], rig)
        shoe_top = max(float(mesh.positions[:, 1].max()) for mesh in shoe_geoms)
        head_meshes = self.meshes(head, rig)
        if not male and 'faceStyle' in preset and head_meshes:
            from character_tattoos import shape_character_face
            head_meshes[0] = shape_character_face(head_meshes[0], preset['faceStyle'])
        primitives = [(head.name, shape_face(mesh) if male and i == 0 else mesh, 0)
                      for i, mesh in enumerate(head_meshes)]
        materials = [DEFAULT_MATERIALS_SPEC[0]]
        images = [None]
        # CAS sort layer determines composition order for parts sharing the body atlas.
        def sort_key(value):
            if actor == 'marissa' and value.body_type == TOP and value.name.lower() == 'yftop_sdx037bodysuit_tankblack':
                return -1
            return value.layer
        for part in sorted(parts, key=sort_key):
            slot = part.body_type
            texture = self.part_texture(part)
            if texture is not None:
                from build_sims4_characters import customize_top, tint_rgba
                if slot == TOP and part.name.lower() == preset.get('top', '').lower():
                    texture = customize_top(texture, preset)
                elif slot == BOTTOM and 'bottomTint' in preset and part.name.lower() == preset.get('bottom', '').lower():
                    texture = tint_rgba(texture, preset['bottomTint'])
                elif part.name in preset.get('accessoryTints', {}):
                    texture = tint_rgba(texture, preset['accessoryTints'][part.name])
            if male and part.name == preset['beard']:
                # The original dinatih bakes his stubble onto the reshaped face.
                body = composite_rgba(body, texture)
                continue
            meshes = shoe_geoms if slot == SHOES else self.meshes(part, rig)
            if slot in (BOTTOM, FULL_BODY):
                # Shoe meshes replace the leg sections ending below the tops of the shoes.
                meshes = [mesh for mesh in meshes if float(mesh.positions[:, 1].max()) > shoe_top]
            if slot == HAIR and meshes:
                # The LOD also contains variants chopped for different hat shapes.
                meshes = [max(meshes, key=lambda mesh: len(mesh.positions))]
            material = 0
            if meshes and slot not in (TOP, BOTTOM, FULL_BODY, SHOES) and texture is not None:
                material = len(images)
                images.append(rgba_to_png_bytes(texture, max_dim=1024, optimize=False))
                materials.append({
                    **DEFAULT_MATERIALS_SPEC[1], 'name': part.name,
                    'alphaMode': 'BLEND' if slot == EYEGLASSES else 'MASK',
                    'pbrMetallicRoughness': {
                        **DEFAULT_MATERIALS_SPEC[1]['pbrMetallicRoughness'],
                        'baseColorTexture': {'index': material},
                    },
                })
            elif texture is not None:
                body = composite_rgba(body, texture)

            if body_morph and slot in (TOP, BOTTOM, FULL_BODY, SHOES, 14, 15):
                meshes = [body_morph(mesh, rig) for mesh in meshes]
            if not male and 'bodyStyle' in preset and slot in (TOP, BOTTOM, FULL_BODY, SHOES):
                from character_tattoos import shape_character_body
                meshes = [shape_character_body(mesh, preset['bodyStyle']) for mesh in meshes]
            primitives.extend((part.name, mesh, material) for mesh in meshes)

        if male:
            # Keep dinatih's preset stature irrespective of the selected hairstyle or hat.
            height = max(mesh.positions[:, 1].max() for mesh in self.meshes(head, rig))
            scale = preset['heightCm'] / (100 * float(height))
        elif body_morph:
            primitives = weld_body_normals(primitives, head_name=head.name)
        if actor == 'marissa':
            from marissa_tattoos import make_cupid_piercing_geom
            cupid_geom, cupid_mat = make_cupid_piercing_geom(rig)
            cupid_mat_idx = len(materials)
            materials.append(cupid_mat)
            primitives.append(('MarissaCupidPiercing', cupid_geom, cupid_mat_idx))
        if TEETH_CAS_PART.lower() in self.by_name:
            teeth = self.by_name[TEETH_CAS_PART.lower()][0]
            teeth_mat = len(materials)
            materials.append(TEETH_MATERIAL)
            primitives.extend(('Teeth', mesh, teeth_mat) for mesh in self.meshes(teeth, rig))
        if 'faceSculpt' in preset:
            primitives = sculpt_face(primitives, rig, preset['faceSculpt'])
        images[0] = rgba_to_png_bytes(
            body, max_dim=4096 if (actor == 'marissa' or preset.get('tattoos')) else 1024,
            optimize=False,
        )
        return write_real_sim_glb(out, rig, primitives, materials, images, rig_scale=scale)

    def texture_by_instance(self, instance):
        return self.texture(next(tgi for tgi in self.textures if tgi[2] == instance))

    def part_texture(self, part):
        return None if part.texture is None else self.texture(part.texture)

    def meshes(self, part, rig):
        return [parse_geom_skinned(self.read(self.geometry[tgi]), rig) for tgi in part.geometry]
