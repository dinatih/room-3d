"""Index the locally downloaded romance mods for the Astra multi_actor preview."""
import argparse
from collections import deque
import hashlib
import json
import math
from pathlib import Path
import re
import struct
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from export_sims4_mixamo_clips import qnorm, qrot
from kiss_n_grind_contacts import compile_hand_holds, HOLDS
from sims4_asm import TYPE_ASM, decode_packed_xml
from sims4_formats import DBPFArchive, TYPE_CLIP, discover_sims4_dir, fnv32, parse_clip, parse_rig
from sims4_objects import TYPE_OBJD, TYPE_RIG, build_asset_lookup, read_blob
from sims4_ondemand_worker import read_dbpf_blob
from sims4_scene_contacts import load_adult_rig

ROOT = Path(__file__).resolve().parents[2]
SOURCES = ROOT / "sources_backup/romance"
SIMS4 = ROOT / "public/animations/sims4"
CACHE = SIMS4 / "cache/ww"
RAW_CLIPS = ROOT / "sources_backup/wickedwhims/clips"
CONTROLLER = re.compile(r"@ClipController\(clip=([^,)]+)")
PACKS = (
    "Display of Affection", "Romantic Extensions", "New Romantic Hugs",
    "Kiss-n-Grind", "Passionate Gifts", "Mistletoe Kiss", "Romantic Complaints",
    "More Kisses", "Passionate Romance",
)

TYPE_INTERACTION = 0xE882D22F
TYPE_ANIMATION_ELEMENT = 0xEE17C6AD
TYPE_SOCIAL_GROUP = 0x2E47A104

# Base-game JigGroups (group_Romance, group_Platonic, group_KissQuick) all use jig_Social_1x2 (19509).
BASE_SOCIAL_GROUPS = {
    16397: (19509, {"Actor": 1, "TargetSim": 0}, 360.0),
    74849: (19509, {"Actor": 1, "TargetSim": 0}, 360.0),
    120574: (19509, {"Actor": 1, "TargetSim": 0}, 360.0),
}
ROOT_BIND_HASH = fnv32("b__ROOT_bind__")
PELVIS_HASH = fnv32("b__Pelvis__")
SEATED_ROOT_MIN_M = 0.48
SEATED_ROOT_MAX_M = 0.65
LOVESEAT_HALF_SPAN_M = 0.30
# The mod's sitIntimateBooth branch references this EA IK configuration.
INTIMATE_HUG_BOOTH_REFERENCE = "a2a_restaurantBooth_seated_intimate_tickle_succeed"
INTIMATE_HUG_CLIPS = frozenset((
    "Error404Phillips:PosePack_202411052319230647_set_3",
    "Error404Phillips:PosePack_202411052319230647_set_4",
))


def parse_xml(raw: bytes) -> ET.Element:
    try:
        return decode_packed_xml(raw)
    except Exception:
        return ET.fromstring(raw.decode("utf-8", errors="replace"))


def yaw_from_quat(quat) -> float:
    fwd = qrot(qnorm(quat), (0.0, 0.0, 1.0))
    return math.atan2(fwd[0], fwd[2])


def packages(title, source):
    package = source / f"{title}.package"
    if package.is_file():
        return [package]
    with ZipFile(source / f"{title}.zip") as archive:
        directory = source / title
        directory.mkdir(exist_ok=True)
        paths = []
        for name in archive.namelist():
            if name.endswith(".package"):
                path = directory / Path(name).name
                path.write_bytes(archive.read(name))
                paths.append(path)
        return paths


def scan(title, source=SOURCES):
    clips, graphs = {}, []
    for path in packages(title, source):
        with DBPFArchive(path) as archive:
            for entry in archive.entries:
                if entry.type_id == TYPE_CLIP:
                    data = archive.read_entry(entry)
                    length, = struct.unpack_from("<I", data, 56)
                    name = data[60:60 + length].decode()
                    if name in clips and clips[name] != data:
                        raise ValueError(f"{title}: conflicting clip {name}")
                    clips[name] = data
                elif entry.type_id == TYPE_ASM:
                    graphs.append(decode_packed_xml(archive.read_entry(entry)))
    return clips, graphs


def scan_pack_resources(title, source=SOURCES):
    clips = {}
    asms = []
    anim_elements = {}
    interactions = {}
    social_groups = {}
    objds = {}
    rigs = {}
    for path in packages(title, source):
        with DBPFArchive(path) as archive:
            for entry in archive.entries:
                if entry.type_id == TYPE_CLIP:
                    data = archive.read_entry(entry)
                    length, = struct.unpack_from("<I", data, 56)
                    name = data[60:60 + length].decode()
                    if name in clips and clips[name] != data:
                        raise ValueError(f"{title}: conflicting clip {name}")
                    clips[name] = data
                elif entry.type_id == TYPE_ASM:
                    asms.append((entry.instance_id, parse_xml(archive.read_entry(entry))))
                elif entry.type_id == TYPE_ANIMATION_ELEMENT:
                    root = parse_xml(archive.read_entry(entry))
                    anim_elements[int(root.attrib["s"])] = root
                elif entry.type_id == TYPE_INTERACTION:
                    root = parse_xml(archive.read_entry(entry))
                    interactions[int(root.attrib["s"])] = root
                elif entry.type_id == TYPE_SOCIAL_GROUP:
                    root = parse_xml(archive.read_entry(entry))
                    social_groups[int(root.attrib["s"])] = root
                elif entry.type_id == TYPE_OBJD:
                    objds[entry.instance_id] = archive.read_entry(entry)
                elif entry.type_id == TYPE_RIG:
                    rigs[entry.instance_id] = parse_rig(archive.read_entry(entry))
    return clips, asms, anim_elements, interactions, social_groups, objds, rigs


def controllers(node, known):
    result = {}
    for entry in node.findall("Controller"):
        role = entry.get("target")
        match = CONTROLLER.match(entry.get("controller", ""))
        if role in ("x", "y") and match and match[1] in known:
            result[role] = match[1]
    return result


def single_pair(groups):
    groups = list(groups)
    x = {group["x"] for group in groups if "x" in group}
    y = {group["y"] for group in groups if "y" in group}
    if len(x) == len(y) == 1:
        return next(iter(x)), next(iter(y))
    return None


def variants(state, known):
    # A branch may play both actors directly or select their postures separately.
    pairs = set()
    for branch in state.iter():
        direct = controllers(branch, known)
        if len(direct) == 2:
            pairs.add((direct["x"], direct["y"]))
        if branch.tag in ("State", "Choice"):
            pair = single_pair(controllers(node, known) for node in branch.iter())
            if pair:
                pairs.add(pair)
    return sorted(pairs)


def resolve_jig_slots(jig_id, local_objds, local_rigs, game_assets, game_handles, game_dir, cache):
    if jig_id in cache:
        return cache[jig_id]
    objd = local_objds.get(jig_id)
    if objd is None and (TYPE_OBJD, jig_id) in game_assets:
        objd = read_blob(game_handles, game_dir, game_assets[(TYPE_OBJD, jig_id)])
    if objd is None:
        cache[jig_id] = None
        return None
    name_len, = struct.unpack_from("<I", objd, 6)
    slots = {}
    for off in range(10 + name_len, len(objd) - 15):
        lo, hi, rtype = struct.unpack_from("<III", objd, off)
        cand = (lo << 32) | hi
        if rtype != TYPE_RIG:
            continue
        rig = local_rigs.get(cand)
        if rig is None and (TYPE_RIG, cand) in game_assets:
            rig = parse_rig(read_blob(game_handles, game_dir, game_assets[(TYPE_RIG, cand)]))
        if rig is None:
            continue
        for bone in rig.bones:
            if bone.name.startswith("_route_"):
                suffix = bone.name[len("_route_"):]
                if suffix.isdigit():
                    slots[int(suffix)] = (tuple(float(v) for v in bone.pos), yaw_from_quat(bone.quat))
        if slots:
            break
    cache[jig_id] = slots or None
    return cache[jig_id]


def resolve_group_info(group_id, social_groups):
    if group_id in social_groups:
        root = social_groups[group_id]
        jig_el = root.find(".//T[@n='jig_definition']")
        if jig_el is None or not jig_el.text:
            return None
        jig_id = int(jig_el.text.strip())
        slots = {}
        for entry in root.findall("./L[@n='participant_slot_map']/U"):
            key_el = entry.find("./E[@n='key']")
            val_el = entry.find("./T[@n='value']")
            if key_el is not None and key_el.text and val_el is not None and val_el.text:
                slots[key_el.text.strip()] = int(val_el.text.strip())
        facing_el = root.find("./U[@n='facing_restriction']/T[@n='range']")
        facing_range = float(facing_el.text.strip()) if facing_el is not None and facing_el.text else 360.0
        return jig_id, slots, facing_range
    return BASE_SOCIAL_GROUPS.get(group_id)


def roles_from_interaction(interaction_root, actor_name, target_name, social_groups, jig_resolver):
    # 1. Explicit relative_position constraint (e.g. More Kisses MO1/MO2, Passionate Gifts)
    constrained_pos = None
    constrained_participant = "Actor"
    has_facing = False
    ideal_circle_radius = None
    for block in interaction_root.findall(".//L[@n='_constraints']/U"):
        who_el = block.find("./E[@n='constrained_participant']")
        who = who_el.text.strip() if who_el is not None and who_el.text else "Actor"
        rp = block.find(".//U[@n='relative_position']")
        if rp is not None:
            vec = {child.attrib["n"]: float(child.text or 0.0) for child in rp if child.attrib.get("n") in ("x", "y", "z")}
            constrained_pos = (vec.get("x", 0.0), vec.get("y", 0.0), vec.get("z", 0.0))
            constrained_participant = who
        if block.find(".//U[@n='facing']") is not None:
            has_facing = True
        rc = block.find(".//U[@n='relative_circle']")
        if rc is not None:
            ideal_el = rc.find("./V[@n='relative_ideal_radius']//T[@n='radius']")
            rel_el = rc.find("./T[@n='relative_radius']")
            if ideal_el is not None and ideal_el.text:
                ideal_circle_radius = float(ideal_el.text.strip())
            elif rel_el is not None and rel_el.text:
                ideal_circle_radius = float(rel_el.text.strip())

    if constrained_pos is not None:
        other = "TargetSim" if constrained_participant == "Actor" else "Actor"
        yaw = math.atan2(-constrained_pos[0], -constrained_pos[2]) if has_facing else 0.0
        by_sim_role = {
            other: ((0.0, 0.0, 0.0), 0.0),
            constrained_participant: (constrained_pos, yaw),
        }
        return {actor_name: by_sim_role["Actor"], target_name: by_sim_role["TargetSim"]}, "constraint_pos"

    # 2. SocialGroup / JigGroup -> jig_definition RIG (_route_0, _route_1)
    for tag in interaction_root.iter("T"):
        if tag.attrib.get("n") != "_social_group_type" or not tag.text:
            continue
        group_id = int(tag.text.strip())
        info = resolve_group_info(group_id, social_groups)
        if info is None:
            continue
        jig_id, slot_map, facing_range = info
        jig_slots = jig_resolver(jig_id)
        if not jig_slots or "Actor" not in slot_map or "TargetSim" not in slot_map:
            continue
        a_slot = jig_slots.get(slot_map["Actor"])
        t_slot = jig_slots.get(slot_map["TargetSim"])
        if a_slot is None or t_slot is None:
            continue
        # facing_restriction range == 0 keeps both actors facing forward along the jig (+Z)
        a_yaw = 0.0 if facing_range == 0.0 else a_slot[1]
        t_yaw = 0.0 if facing_range == 0.0 else t_slot[1]
        return {actor_name: (a_slot[0], a_yaw), target_name: (t_slot[0], t_yaw)}, "jig"

    # 3. Relative circle fallback (e.g. Passionate Gifts universal_gift)
    if ideal_circle_radius is not None:
        return {
            actor_name: ((0.0, 0.0, ideal_circle_radius), math.pi),
            target_name: ((0.0, 0.0, 0.0), 0.0),
        }, "constraint_circle"

    return None, None


def center_pose_pair(pose_by_role):
    px, py, pz = pose_by_role["x"][0]
    qx, qy, qz = pose_by_role["y"][0]
    cx = 0.5 * (px + qx)
    cz = 0.5 * (pz + qz)
    return {
        "x": ([round(100.0 * (px - cx), 2), round(100.0 * py, 2), round(100.0 * (pz - cz), 2)], round(pose_by_role["x"][1], 6)),
        "y": ([round(100.0 * (qx - cx), 2), round(100.0 * qy, 2), round(100.0 * (qz - cz), 2)], round(pose_by_role["y"][1], 6)),
    }


def is_seated_pair(raw_x, raw_y):
    for raw in (raw_x, raw_y):
        clip = parse_clip(raw)
        rb = clip.tracks.get(ROOT_BIND_HASH)
        if not rb or not rb.positions:
            return False
        y = rb.positions[0][1][1]
        if not (SEATED_ROOT_MIN_M <= y <= SEATED_ROOT_MAX_M):
            return False
    return True


def has_embedded_root_offset(raw_x, raw_y):
    cx, cy = parse_clip(raw_x), parse_clip(raw_y)
    rx, ry = cx.tracks.get(ROOT_BIND_HASH), cy.tracks.get(ROOT_BIND_HASH)
    if not rx or not ry or not rx.positions or not ry.positions:
        return False
    px, py = rx.positions[0][1], ry.positions[0][1]
    return math.hypot(px[0] - py[0], px[2] - py[2]) > 0.15


def initial_pelvis_x(raw):
    clip = parse_clip(raw)
    root = clip.tracks[ROOT_BIND_HASH]
    pelvis = clip.tracks[PELVIS_HASH]
    return root.positions[0][1][0] + qrot(qnorm(root.rotations[0][1]), pelvis.positions[0][1])[0]


def initial_root_x(raw):
    return parse_clip(raw).tracks[ROOT_BIND_HASH].positions[0][1][0]


def actor(name, raw, scene_id, role, position=None, yaw=0):
    header = raw.find(b"_pilC3S_")
    if header < 0:
        raise ValueError(f"Missing clip header: {name}")
    tick_duration, ticks = struct.unpack_from("<fI", raw, header + 16)
    asset = "ww-" + hashlib.sha256(scene_id.encode() + bytes([role]) + raw).hexdigest()[:24]
    path = RAW_CLIPS / f"{asset}.clip"
    if not path.exists():
        temp = path.with_suffix(".tmp")
        temp.write_bytes(raw)
        temp.replace(path)
    return dict(id=role, asset=asset, clip=name, duration=(max(2, ticks) - 1) * tick_duration,
                ticks=ticks, position=list(position) if position is not None else [0, 0, 0], yaw=yaw)


def write_catalog(scenes):
    temp = CACHE / "romance.json.tmp"
    temp.write_text(json.dumps(scenes, ensure_ascii=False, allow_nan=False, separators=(",", ":")))
    temp.replace(CACHE / "romance.json")


def refresh_hand_contacts():
    scenes = json.loads((CACHE / "romance.json").read_text())
    catalog = json.loads((SIMS4 / "catalog.json").read_text())
    game, _ = discover_sims4_dir()
    rig = load_adult_rig(catalog, game, {})
    updated = set()
    for scene in scenes:
        pack, _, state = scene["label"].partition(" · ")
        if pack != "Kiss-n-Grind" or state not in HOLDS:
            continue
        tracks = scene["actors"]
        raw_pair = [(RAW_CLIPS / (track["asset"] + ".clip")).read_bytes() for track in tracks]
        scene["contacts"] = compile_hand_holds(state, tracks, raw_pair, rig)
        updated.add(state)
    if updated != HOLDS.keys():
        raise ValueError(f"Scènes Kiss-n-Grind manquantes : {', '.join(sorted(HOLDS.keys() - updated))}")
    write_catalog(scenes)
    print(f"Kiss-n-Grind: {len(updated)} scenes with hand contacts")


def main():
    RAW_CLIPS.mkdir(parents=True, exist_ok=True)
    catalog = json.loads((SIMS4 / "catalog.json").read_text())
    base_clips = {row[0]: row for row in catalog["clips"]}
    game, _ = discover_sims4_dir()
    game_handles = {}
    adult_rig = load_adult_rig(catalog, game, game_handles)
    game_assets = build_asset_lookup(game, (TYPE_OBJD, TYPE_RIG))
    jig_cache = {}
    ww = json.loads((CACHE / "scenes.json").read_text())
    seen = {tuple(a["clip"] for a in scene["actors"]) for scene in ww}
    output = []
    source_totals = {}

    for title in PACKS:
        clips, asms, anim_elements, interactions, social_groups, objds, rigs = scan_pack_resources(title)
        known = clips.keys() if clips else base_clips.keys()
        if title == "New Romantic Hugs":
            graph = ET.Element("ASM")
            state = ET.SubElement(graph, "State", name="Leap Into Arms")
            for role in ("x", "y"):
                ET.SubElement(state, "Controller", target=role,
                              controller=f"@ClipController(clip=a2a_react_leapIntoArms_succeed_{role})")
            asms.append((0, graph))

        def jig_resolver(jig_id):
            return resolve_jig_slots(jig_id, objds, rigs, game_assets, game_handles, game, jig_cache)

        # Map AnimationElement -> Interaction list -> (asm_iid, state_name)
        anim_to_ints = {}
        for root in interactions.values():
            for tag in root.iter("T"):
                if tag.attrib.get("n") == "factory" and tag.text:
                    try:
                        anim_to_ints.setdefault(int(tag.text.strip()), []).append(root)
                    except ValueError:
                        pass

        key_to_bindings = {}
        state_to_bindings = {}
        for aid, root in anim_elements.items():
            asm_el = root.find("./T[@n='asm_key']")
            asm_iid = int(asm_el.text.strip().split(":")[-1], 16) if asm_el is not None and asm_el.text else None
            actor_name = (root.find("./T[@n='actor_name']").text or "x").strip() if root.find("./T[@n='actor_name']") is not None else "x"
            target_name = (root.find("./T[@n='target_name']").text or "y").strip() if root.find("./T[@n='target_name']") is not None else "y"
            if actor_name not in ("x", "y") or target_name not in ("x", "y") or actor_name == target_name:
                continue
            for it in anim_to_ints.get(aid, ()):
                pose_by_role, source = roles_from_interaction(it, actor_name, target_name, social_groups, jig_resolver)
                if pose_by_role is None:
                    continue
                for st in root.findall("./L[@n='begin_states']/T"):
                    if st.text:
                        sn = st.text.strip()
                        key_to_bindings.setdefault((asm_iid, sn), []).append((pose_by_role, source))
                        state_to_bindings.setdefault(sn, []).append((pose_by_role, source))

        # Pass 1: resolve states directly or via ASM <Connection> propagation
        state_resolved = {}
        pair_resolved = {}
        asm_resolved_sets = {}

        for asm_iid, graph in asms:
            adj = {}
            for conn in graph.findall("Connection"):
                src, dst = conn.get("from"), conn.get("to")
                if src and dst and src not in ("entry", "exit") and dst not in ("entry", "exit"):
                    adj.setdefault(src, set()).add(dst)
                    adj.setdefault(dst, set()).add(src)

            def resolve_via_graph(start_state):
                queue = deque([start_state])
                visited = {start_state}
                while queue:
                    sn = queue.popleft()
                    hits = key_to_bindings.get((asm_iid, sn)) or state_to_bindings.get(sn)
                    if hits:
                        return hits[0][0], (hits[0][1] if sn == start_state else "asm_connection")
                    for nb in sorted(adj.get(sn, ())):
                        if nb not in visited:
                            visited.add(nb)
                            queue.append(nb)
                return None, None

            for state in graph.findall("State"):
                sn = state.attrib["name"]
                pairs = variants(state, known)
                if not pairs:
                    continue
                pose_by_role, source = resolve_via_graph(sn)
                if pose_by_role is not None:
                    state_resolved[(asm_iid, sn)] = (pose_by_role, source)
                    asm_resolved_sets.setdefault(asm_iid, []).append(pose_by_role)
                    for pair in pairs:
                        pair_resolved.setdefault(pair, pose_by_role)
                        pair_resolved.setdefault(pair[::-1], {"x": pose_by_role["y"], "y": pose_by_role["x"]})

        default_jig_pose = {
            "x": ((0.0, 0.0, 0.7), math.pi),
            "y": ((0.0, 0.0, 0.0), 0.0),
        }

        start = len(output)
        used = set()
        for asm_iid, graph in asms:
            asm_poses = asm_resolved_sets.get(asm_iid, ())
            unique_asm_pose = asm_poses[0] if asm_poses and all(p == asm_poses[0] for p in asm_poses) else None
            for state in graph.findall("State"):
                label = state.attrib["name"]
                pairs = variants(state, known)
                for index, pair in enumerate(pairs, 1):
                    used.update(pair)
                    if pair in seen or pair[::-1] in seen:
                        continue
                    seen.add(pair)
                    raw_pair = []
                    for name in pair:
                        raw = clips.get(name)
                        if raw is None:
                            row = base_clips[name]
                            raw = read_dbpf_blob(game_handles, game, catalog["packages"][row[5]], *row[6:9])
                        raw_pair.append(raw)

                    if title == "Romantic Extensions" and frozenset(pair) == INTIMATE_HUG_CLIPS:
                        booth_roots = []
                        for role in ("x", "y"):
                            row = base_clips[f"{INTIMATE_HUG_BOOTH_REFERENCE}_{role}"]
                            raw = read_dbpf_blob(game_handles, game, catalog["packages"][row[5]], *row[6:9])
                            booth_roots.append(initial_root_x(raw))
                        half_span = abs(booth_roots[0] - booth_roots[1]) / 2
                        lead_x = -half_span if pair[0].endswith("_set_3") else half_span
                        pose_by_role, source = {
                            "x": ((lead_x - initial_pelvis_x(raw_pair[0]), 0.0, 0.0), 0.0),
                            "y": ((-lead_x - initial_pelvis_x(raw_pair[1]), 0.0, 0.0), 0.0),
                        }, "intimate_booth_reference"
                    elif (asm_iid, label) in state_resolved:
                        pose_by_role, source = state_resolved[(asm_iid, label)]
                    elif pair in pair_resolved:
                        pose_by_role, source = pair_resolved[pair], "shared_clip"
                    elif unique_asm_pose is not None:
                        pose_by_role, source = unique_asm_pose, "asm_sibling"
                    elif is_seated_pair(raw_pair[0], raw_pair[1]):
                        pose_by_role, source = {
                            "x": ((-LOVESEAT_HALF_SPAN_M, 0.0, 0.0), 0.0),
                            "y": ((LOVESEAT_HALF_SPAN_M, 0.0, 0.0), 0.0),
                        }, "seated_loveseat"
                    elif has_embedded_root_offset(raw_pair[0], raw_pair[1]):
                        pose_by_role, source = {
                            "x": ((0.0, 0.0, 0.0), 0.0),
                            "y": ((0.0, 0.0, 0.0), 0.0),
                        }, "embedded_root"
                    else:
                        pose_by_role, source = default_jig_pose, "default_social_jig"

                    source_totals[source] = source_totals.get(source, 0) + 1
                    centered = center_pose_pair(pose_by_role)
                    key = "romance-" + hashlib.sha256((title + "\0" + "\0".join(pair)).encode()).hexdigest()[:24]
                    tracks = [
                        actor(name, raw_pair[role], key, role, *centered["x" if role == 0 else "y"])
                        for role, name in enumerate(pair)
                    ]
                    variant = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", label.replace("_", " "))
                    if title == "More Kisses" and label == "Utopya6":
                        variant = "Soothing Snuggle"
                    if len(pairs) > 1:
                        variant = f"{variant} {index}"
                    scene = dict(id=key, label=f"{title} · {variant}", actors=tracks,
                                 duration=max(a["duration"] for a in tracks), locations=[],
                                 objectClip=None, props=[])
                    if title == "Kiss-n-Grind" and variant in HOLDS:
                        scene["contacts"] = compile_hand_holds(variant, tracks, raw_pair, adult_rig)
                    output.append(scene)
        print(f"{title}: {len(output) - start} unique multi_actors, {len(clips.keys() - used)} custom tracks outside identified pairs")
    print(f"Placement sources: {source_totals}")
    write_catalog(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh-hand-contacts", action="store_true",
                        help="Update the extracted Kiss-n-Grind hand contacts in the existing romance catalogue.")
    if parser.parse_args().refresh_hand_contacts:
        refresh_hand_contacts()
    else:
        main()
