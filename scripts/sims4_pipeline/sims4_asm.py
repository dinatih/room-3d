"""Extract the comparison page's Cuddle interaction from the local game archives."""

from __future__ import annotations

import json
import re
import struct
from dataclasses import asdict
from pathlib import Path
from xml.etree import ElementTree as ET

from export_sims4_mixamo_clips import compute_s4_fk
from sims4_formats import (
    DBPFArchive, TYPE_CLIP, TYPE_CLIP_HEADER, TYPE_RIG, fnv32, fnv64, parse_clip, parse_rig,
)
from sims4_objects import TYPE_OBJD, build_asset_lookup, read_blob

ASM_NAME = "Bed_Cuddle_Asleep_Idle"
TYPE_ASM = 0x02D5DF13
BED_NAME = "bedDoubleC_01_set1"
ROLES = {"x", "y", "bed"}
BED_ROOT = "b__ROOT__"


def decode_packed_xml(data: bytes) -> ET.Element:
    # PackedXmlDocument, nodes, attributes, and the three arrays of relative references.
    # Format: https://github.com/gbataglini/sims4-workspace/blob/main/util/datamining/binary_tuning.py
    if not data.startswith(b"DATA"):
        return ET.fromstring(data)

    def uint(offset):
        return struct.unpack_from("<I", data, offset)[0]

    def ref(offset):
        delta = struct.unpack_from("<i", data, offset)[0]
        if delta == -0x80000000:
            return None
        address = offset + delta
        if not 0 <= address < len(data):
            raise ValueError(f"Packed XML reference outside resource: {address}")
        return address

    if uint(4) not in (0x100, 0x101) or uint(12) != 7:
        raise ValueError("Unsupported Packed XML document layout")

    tables = [ref(ref(8) + i * 28 + 20) for i in range(7)]
    document, _, _, _, _, strings, _ = tables

    def string(index):
        start = ref(strings + index * 4)
        return data[start:data.index(0, start)].decode("utf-8")

    def references(start):
        while start is not None and (target := ref(start)) is not None:
            yield target
            start += 4

    def element(offset):
        node = ET.Element(string(uint(offset)), {
            string(uint(attr)): string(uint(attr + 4)) for attr in references(ref(offset + 4))
        })
        node.extend(element(child) for child in references(ref(offset + 8)))
        return node

    return element(ref(document + 4))


def parse_asm_graph(root: ET.Element) -> dict:
    if root.tag != "ASM" or root.get("name") != ASM_NAME:
        raise ValueError(f"Unexpected animation state machine: {root.attrib}")
    states = {}
    for state in root.findall("State"):
        state_name = state.attrib["name"]
        state_data = states.setdefault(state_name, {"type": state.attrib["type"], "variants": []})
        selector = state.find("MakeController/RandomSelector")
        choices = selector.findall("Choice") if selector is not None else [state]
        for choice in choices:
            controllers = {}
            for entry in choice.findall("Controller"):
                match = re.fullmatch(r"@ClipController\(clip=([^,]+), loop_count=#(\d+)\)", entry.attrib["controller"])
                if not match:
                    raise ValueError(f"Unsupported clip controller: {entry.attrib['controller']}")
                clip, loops = match.groups()
                transition = entry.find("TransitionClassList/Transition")
                controllers[entry.attrib["target"]] = {
                    "clip": clip,
                    "loops": int(loops),
                    "ikConfiguration": entry.attrib["ik_configuration"],
                    "speed": float(entry.attrib["timescale"]),
                    "startFrame": int(entry.attrib["start_frame_offset"]),
                    "endFrame": int(entry.attrib["end_frame_offset"]),
                    "transitionIn": float(transition.attrib["transition_duration_in"]) if transition is not None else None,
                    "transitionOut": float(transition.attrib["transition_duration_out"]) if transition is not None else None,
                }
            if controllers:
                if set(controllers) != ROLES:
                    raise ValueError(f"Incomplete ASM roles for {state_name}: {list(controllers)}")
                state_data["variants"].append({
                    "id": controllers["bed"]["clip"],
                    "weight": int(choice.get("weight", 1)),
                    "avoidRepeat": choice.get("avoidRepeat") == "True",
                    "playFirst": choice.get("playFirst") == "True",
                    "controllers": controllers,
                })
        if selector is not None:
            state_data["repeatWeight"] = int(selector.attrib["repeatweight"])

    param = root.find("State/ParameterSelector")
    mirror_param = param.attrib["parameter"]
    return {
        "name": ASM_NAME,
        "actors": {actor.attrib["name"]: dict(actor.attrib) for actor in root.findall("Actor")},
        "states": states,
        "connections": [dict(connection.attrib) for connection in root.findall("Connection")],
        "mirror": {
            "parameter": mirror_param,
            "default": root.find(f"Parameter[@name='{mirror_param}']").get("default", "").lower() == "true",
            "choices": {
                choice.attrib["value"]: {
                    command.attrib["target"]: command.attrib["mirror"] == "true"
                    for command in choice.findall("SetMirror")
                }
                for choice in param.findall("Choice")
            },
        },
        "namespaces": {
            configuration.attrib["name"]: {
                mapping.attrib["namespace"]: mapping.attrib["actor"]
                for mapping in configuration.findall("SourceFile/MapNamespace")
            }
            for configuration in root.findall("IkConfiguration")
        },
    }


def find_asm_resources(game_dir: Path, keys: set[tuple[int, int]]) -> dict:
    """Search keyed CLIP and CLHD resources directly, including packs outside the adult catalog."""
    paths = sorted(game_dir.rglob("*.package"), key=lambda path: ("Delta" in path.name, path))
    resources = {}
    for path in paths:
        archive = DBPFArchive(path)
        for entry in archive.entries:
            key = (entry.type_id, entry.instance_id)
            if key in keys:
                resources[key] = (archive, entry)
    return {key: archive.read_entry(entry) for key, (archive, entry) in resources.items()}


def load_bed_rig(game_dir: Path, handles: dict):
    assets = build_asset_lookup(game_dir, (TYPE_OBJD, TYPE_RIG))
    for (resource_type, _), location in assets.items():
        if resource_type != TYPE_OBJD:
            continue
        definition = read_blob(handles, game_dir, location)
        name_length, = struct.unpack_from("<I", definition, 6)
        if definition[10:10 + name_length].lower() != BED_NAME.lower().encode():
            continue
        rig_keys = set()
        rig_type = struct.pack("<I", TYPE_RIG)
        for offset in range(10 + name_length, len(definition) - 15):
            if definition[offset + 8:offset + 12] == rig_type:
                high, low = struct.unpack_from("<II", definition, offset)
                key = (TYPE_RIG, high << 32 | low)
                if key in assets:
                    rig_keys.add(key)
        if len(rig_keys) != 1:
            raise ValueError(f"Référence RIG non résolue pour {BED_NAME}: {rig_keys}")
        key, = rig_keys
        return f"{key[1]:016x}", parse_rig(read_blob(handles, game_dir, assets[key]))
    raise ValueError(f"OBJD introuvable pour {BED_NAME}")


def clip_asset(name, resources, bed_rig):
    key = fnv64(name)
    if (TYPE_CLIP, key) in resources:
        clip = parse_clip(resources[TYPE_CLIP, key])
        if clip.name != name:
            raise ValueError(f"Unexpected CLIP {clip.name} for {name}")
        tracks = {
            bed_rig.name_by_hash[h]: asdict(track)
            for h, track in clip.tracks.items() if h in bed_rig.name_by_hash
        }
        if tracks:
            return {"status": "available", "duration": (clip.tick_count - 1) * clip.tick_duration,
                    "tickDuration": clip.tick_duration, "tracks": tracks}

    if (TYPE_CLIP_HEADER, key) in resources:
        data = resources[TYPE_CLIP_HEADER, key]
        # CLHD stores the outer CLIP's playback duration even without the codec block.
        duration, = struct.unpack_from("<f", data, 8)
        return {"status": "header-only", "duration": duration}

    return {"status": "missing", "duration": None}


def resolve_contacts(clip, namespace_map, rigs):
    contacts = []
    unresolved = []
    for assignment in clip.ik_assignments:
        actor = namespace_map.get(assignment.namespace)
        target_rig = rigs.get(actor)
        if target_rig is None or assignment.bone not in target_rig.index_by_name:
            unresolved.append(f"{clip.name}: {assignment.namespace}:{assignment.bone}")
            continue
        if not assignment.weights or not assignment.positions or not assignment.rotations:
            unresolved.append(f"{clip.name}: cible IK incomplète {assignment.chain}/{assignment.slot}")
            continue
        contacts.append({**asdict(assignment), "actor": actor})
    return contacts, unresolved


def extract_friendly_hug(read_sim_clip, sim_rig, out_path):
    roles = ("x", "y")
    manifest = {}
    for role in roles:
        name = f"a2a_friendly_T_hug_succeed_{role}"
        clip = parse_clip(read_sim_clip(name), include_ik=True)
        contacts, unresolved = resolve_contacts(clip, {key: key for key in roles}, {key: sim_rig for key in roles})
        if unresolved:
            raise ValueError("; ".join(unresolved))
        arm_contacts = [contact for contact in contacts if contact["chain"] in (0, 1)]
        if {contact["chain"] for contact in arm_contacts if contact["actor"] != role} != {0, 1}:
            raise ValueError(f"{name}: cibles de contact entre les deux rôles incomplètes")
        if clip.reference_namespace != 0:
            raise ValueError(f"{name}: origine de scène inattendue")
        manifest[role] = {
            "clip": name,
            "tickDuration": clip.tick_duration,
            "offsetPosition": clip.initial_position,
            "offsetRotation": clip.initial_rotation,
            "contacts": arm_contacts,
        }

    variants = []
    for prefix in (
        "a2a_friendly_T_broHug_succeed",
        "a2a_romantic_T_hug_succeed", "a2a_soc_celebrityInteractions_T_hug_succeed",
        "a2a_soc_T_hugItOut_succeed", "a2a_soc_T_lovingHug_succeed",
        "a2a_actingGig_hug_safeSuccess",
    ):
        pair = {}
        for role in roles:
            name = f"{prefix}_{role}"
            clip = parse_clip(read_sim_clip(name), include_ik=True)
            if clip.reference_namespace != 0:
                raise ValueError(f"{name}: origine de scène inattendue")
            pair[role] = {"clip": name, "tickDuration": clip.tick_duration,
                          "offsetPosition": clip.initial_position, "offsetRotation": clip.initial_rotation,
                          "contacts": []}
        variants.append(pair)
    manifest["variants"] = variants

    payload = json.dumps(manifest, separators=(",", ":"), allow_nan=False).encode()
    temporary = out_path.with_suffix(".json.tmp")
    temporary.write_bytes(payload)
    temporary.replace(out_path)
    return len(payload)


def extract_cuddle(game_dir, handles, read_sim_clip, sim_rig, out_path):
    asm_key = (TYPE_ASM, fnv64(ASM_NAME))
    asm_bytes = find_asm_resources(game_dir, {asm_key})[asm_key]
    manifest = parse_asm_graph(decode_packed_xml(asm_bytes))
    rig_id, bed_rig = load_bed_rig(game_dir, handles)
    positions, rotations = compute_s4_fk(bed_rig)
    manifest["bed"] = {
        "name": BED_NAME, "rig": rig_id,
        "bones": [asdict(bone) for bone in bed_rig.bones],
        "markers": {bone.name: {"position": positions[bone.index], "rotation": rotations[bone.index]}
                    for bone in bed_rig.bones},
    }
    if BED_ROOT not in bed_rig.index_by_name or manifest["actors"]["bedIKRef"]["virtual"] != "true":
        raise ValueError(f"Repère bedIKRef introuvable sur {BED_NAME}")
    # The posture tuning identifies the virtual actor but does not supply its runtime
    # transform. Resolve the clip's named bed-root target on the extracted model.
    manifest["bedIKRef"] = {"actor": "bed", "bone": BED_ROOT, "binding": "model-root"}
    variants = [variant for state in manifest["states"].values() for variant in state["variants"]]
    keys = {(resource_type, fnv64(variant["id"])) for variant in variants
            for resource_type in (TYPE_CLIP, TYPE_CLIP_HEADER)}
    resources = find_asm_resources(game_dir, keys)
    rigs = {"x": sim_rig, "y": sim_rig, "bedIKRef": bed_rig}
    for variant in variants:
        variant["bedTrack"] = clip_asset(variant["id"], resources, bed_rig)
        unresolved = []
        for role in ("x", "y"):
            controller = variant["controllers"][role]
            clip = parse_clip(read_sim_clip(controller["clip"]), include_ik=True)
            contacts, problems = resolve_contacts(clip, manifest["namespaces"][controller["ikConfiguration"]], rigs)
            if clip.reference_namespace != fnv32("bed"):
                problems.append(f"{clip.name}: référence d'origine 0x{clip.reference_namespace:08x}")
            controller.update({
                "duration": clip.clip_duration, "tickDuration": clip.tick_duration,
                "contacts": contacts, "offsetPosition": clip.initial_position, "offsetRotation": clip.initial_rotation,
            })
            unresolved.extend(problems)
        variant["controllers"]["bed"]["tickDuration"] = variant["bedTrack"].get(
            "tickDuration", variant["controllers"]["x"]["tickDuration"],
        )
        variant["unresolved"] = unresolved
    payload = json.dumps(manifest, separators=(",", ":"), allow_nan=False).encode()
    temporary = out_path.with_suffix(".json.tmp")
    temporary.write_bytes(payload)
    temporary.replace(out_path)
    return len(payload)
