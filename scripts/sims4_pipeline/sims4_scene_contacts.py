"""Compile reusable actor contact constraints for the Sims 4 comparator."""
from dataclasses import asdict

from export_sims4_mixamo_clips import compute_s4_fk, sample_quat_track, sample_vec_track, vsub
from sims4_formats import parse_clip, parse_rig
from sims4_objects import read_blob


def load_adult_rig(catalog, game, game_handles):
    rig = catalog["rig"]
    return parse_rig(read_blob(game_handles, game, (rig["pkg"], rig["offset"], rig["fileSize"], rig["compression"])))


def compile_asm_actor_contacts(graph, state, pair, clips, rig):
    """Use a binding only when the ASM gives the namespace one unambiguous meaning."""
    roles = {"x": 0, "y": 1}
    configs = {}
    for node in graph.findall(".//IkConfiguration"):
        configs.setdefault(node.get("name"), []).append(node)
    contacts = []
    unresolved = False
    for role, name in zip(roles, pair, strict=True):
        candidates = [
            config
            for node in state.findall(f".//Controller[@target='{role}']")
            if node.get("controller", "").startswith((f"@ClipController(clip={name},", f"@ClipController(clip={name})"))
            for config in configs.get(node.get("ik_configuration"), [None])
        ]
        for assignment in clips[name].ik_assignments:
            if not any(weight > 0 for _, weight in assignment.weights):
                continue
            targets = set()
            for config in candidates:
                aliases = [] if config is None else config.findall(f".//MapNamespace[@namespace='{assignment.namespace}']")
                targets.update(node.get("actor") for node in aliases)
                if not aliases:
                    targets.add(assignment.namespace)
            if len(targets) != 1 or not targets.issubset(roles) or assignment.bone not in rig.index_by_name:
                unresolved = True
                continue
            if not assignment.positions or not assignment.rotations:
                unresolved = True
                continue
            contact = asdict(assignment)
            del contact["namespace"], contact["slot"]
            contacts.append(dict(
                **contact, kind="ik", actor=roles[role], targetActor=roles[targets.pop()],
                tickDuration=clips[name].tick_duration,
            ))
    return contacts, unresolved


def recline_weights(raw, rig):
    """Drive the approach from the authored transition's head height relative to its pelvis."""
    clip = parse_clip(raw)
    tracks = [(rig.index_by_hash[h], t) for h, t in clip.tracks.items() if h in rig.index_by_hash]
    head = rig.index_by_name["b__Head__"]
    pelvis = rig.index_by_name["b__Pelvis__"]
    heights = []
    for tick in range(clip.tick_count):
        translations = {i: sample_vec_track(t.positions, tick) for i, t in tracks if t.positions}
        rotations = {i: sample_quat_track(t.rotations, tick) for i, t in tracks if t.rotations}
        positions, _ = compute_s4_fk(rig, translations, rotations)
        heights.append(vsub(positions[head], positions[pelvis])[1])
    descent = heights[0] - heights[-1]
    if descent <= 0:
        raise ValueError(f"{clip.name}: the entry pose does not recline")
    return [(tick * clip.tick_duration, min(1.0, max(0.0, (heights[0] - height) / descent)))
            for tick, height in enumerate(heights)]
