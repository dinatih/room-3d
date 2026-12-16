"""Index the locally downloaded dance mods (hip-hop, pop/R&B, salsa, bachata, tango, club, etc.)."""
from collections import deque
import json
import math
import struct

from import_romance import (
    CACHE, RAW_CLIPS, ROOT, actor, center_pose_pair, resolve_jig_slots,
    roles_from_interaction, scan, scan_pack_resources, variants,
)
from sims4_formats import discover_sims4_dir
from sims4_objects import TYPE_OBJD, TYPE_RIG, build_asset_lookup

SOURCES = ROOT / "sources_backup/dance"


def clip_ticks(raw: bytes) -> int:
    header = raw.find(b"_pilC3S_")
    if header < 0:
        return 0
    _, ticks = struct.unpack_from("<fI", raw, header + 16)
    return ticks


def add_solo_pack(scenes, filename, title, style, *, prefix_filter=None):
    clips, _ = scan(filename, SOURCES)
    ordered = sorted(clips)
    idx = 0
    for name in ordered:
        if name.startswith("c2o_") or name.startswith("c_"):
            continue
        if prefix_filter and not any(name.startswith(p) for p in prefix_filter):
            continue
        raw = clips[name]
        if clip_ticks(raw) <= 2:
            continue
        idx += 1
        slug = filename.lower().replace(" ", "-").replace("(", "").replace(")", "")[:20]
        scene_id = f"dance-{slug}-{idx}"
        if prefix_filter:
            suffix = name.split("_", 2)[-1].replace("_x", "").replace("_", " ").title()
            label = f"{title} · {suffix}"
        else:
            label = title if len(ordered) == 1 else f"{title} {idx}"
        track = actor(name, raw, scene_id, 0)
        scenes.append(dict(
            id=scene_id,
            label=label,
            sourcePackage=filename,
            duration=track["duration"],
            actors=[track],
            locations=[style],
            objectClip=None,
            props=[],
        ))


def add_asm_duo_pack(scenes, filename, creator, default_style, game, game_assets, game_handles, jig_cache):
    clips, asms, anim_elements, interactions, social_groups, objds, rigs = scan_pack_resources(filename, SOURCES)
    known = set(clips.keys())

    def jig_resolver(jig_id):
        return resolve_jig_slots(jig_id, objds, rigs, game_assets, game_handles, game, jig_cache)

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
                    return hits[0][0], hits[0][1]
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
            pose_by_role, _ = resolve_via_graph(sn)
            if pose_by_role is not None:
                state_resolved[(asm_iid, sn)] = pose_by_role
                asm_resolved_sets.setdefault(asm_iid, []).append(pose_by_role)
                for pair in pairs:
                    pair_resolved.setdefault(pair, pose_by_role)
                    pair_resolved.setdefault(pair[::-1], {"x": pose_by_role["y"], "y": pose_by_role["x"]})

    default_jig_pose = {"x": ((0.0, 0.0, 0.45), math.pi), "y": ((0.0, 0.0, 0.0), 0.0)}
    used = set()
    for asm_iid, graph in asms:
        asm_poses = asm_resolved_sets.get(asm_iid, ())
        unique_asm_pose = asm_poses[0] if asm_poses and all(p == asm_poses[0] for p in asm_poses) else None
        for state in graph.findall("State"):
            sn = state.attrib["name"]
            for pair in variants(state, known):
                if pair in used:
                    continue
                nx, ny = pair
                rx, ry = clips[nx], clips[ny]
                if clip_ticks(rx) <= 2 and clip_ticks(ry) <= 2:
                    continue
                used.add(pair)
                pose_by_role = (
                    state_resolved.get((asm_iid, sn))
                    or pair_resolved.get(pair)
                    or unique_asm_pose
                    or default_jig_pose
                )
                pose = center_pose_pair(pose_by_role)
                lower = (sn + " " + nx).lower()
                if "bachata" in lower:
                    style = "Bachata"
                elif "salsa" in lower:
                    style = "Salsa"
                elif "tango" in lower:
                    style = "Tango"
                else:
                    style = default_style
                scene_id = f"dance-{creator.lower()}-{sn.lower()}-{len(scenes) + 1}"
                tx = actor(nx, rx, scene_id, 0, *pose["x"])
                ty = actor(ny, ry, scene_id, 1, *pose["y"])
                scenes.append(dict(
                    id=scene_id,
                    label=f"{creator} · {sn}",
                    sourcePackage=filename,
                    duration=max(tx["duration"], ty["duration"]),
                    actors=[tx, ty],
                    locations=[style],
                    objectClip=None,
                    props=[],
                ))


def main():
    RAW_CLIPS.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    game, _ = discover_sims4_dir()
    game_handles = {}
    game_assets = build_asset_lookup(game, (TYPE_OBJD, TYPE_RIG))
    jig_cache = {}
    scenes = []

    solo_packs = (
        ("(Steven Studios) Hip Hop Swag Dance", "Steven Studios · Hip Hop Swag", "Hip-Hop", None),
        ("(Steven Studios) APT Dance", "Steven Studios · APT Dance (Rosé & Bruno Mars)", "Chorégraphie · Pop", None),
        ("(Steven Studios) Doja Style", "Steven Studios · Doja Style 1", "Chorégraphie · Pop/R&B", None),
        ("(Steven Studios) Doja Style2", "Steven Studios · Doja Style 2", "Chorégraphie · Pop/R&B", None),
        ("(Steven Studios) Pop Swag", "Steven Studios · Pop Swag", "Pop", None),
        ("(Steven Studios) Work it", "Steven Studios · Work It", "R&B / Pop", None),
        ("(Steven Studios) Party Dances Loops 3", "Steven Studios · Party Dance", "Hip-Hop / Club", None),
        ("Mercuryfoam_GroupDanceMod_Pack3_v1.1", "Mercuryfoam · Hip Hop Pack 3", "Hip-Hop", None),
        ("GroupDanceMod_Pack1_compiledby_Mercuryfoam_v1.3.1", "Mercuryfoam · Group Dance Pack 1", "Pop / Club", None),
        ("Mercuryfoam_Tango_AnimationOnly", "Mercuryfoam · Tango", "Tango", None),
        ("Mercuryfoam_Capoeira_Solo_Animations", "Mercuryfoam · Capoeira", "Capoeira · Afro-Latin", None),
        ("[Utopya]Animation_BreakDance", "Utopya · BreakDance", "Breakdance · Hip-Hop", None),
        ("[Utopya]Animation_NightClub Dance", "Utopya · NightClub Dance", "NightClub / Reggaeton", None),
        ("Mercuryfoam_Ballet_Barre_v2.1.1", "Mercuryfoam · Ballet Barre", "Ballet", ("a2o_mfballetbarre_",)),
        ("Mercuryfoam_SumbaFitnessWorkoutClass", "Mercuryfoam · Zumba Fitness", "Zumba · Latin", ("a2o_mfsumbadanceclass_", "a_mfsumba_")),
    )
    for filename, title, style, prefix_filter in solo_packs:
        add_solo_pack(scenes, filename, title, style, prefix_filter=prefix_filter)

    for pkg, creator, default_style in (
        ("Mercuryfoam_ModRevivor_BallroomDanceMod_v2.6", "Mercuryfoam", "Ballroom"),
        ("Mercuryfoam_Salsa_v1.5.3", "Mercuryfoam", "Salsa"),
        ("[UTOPYA] Wave-n-Grind Mod a0.1", "Utopya", "Dancehall / Club"),
    ):
        add_asm_duo_pack(scenes, pkg, creator, default_style, game, game_assets, game_handles, jig_cache)

    target = CACHE / "dance.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(scenes, ensure_ascii=False))
    temporary.replace(target)
    print(f"dance: {len(scenes)} entries")


if __name__ == "__main__":
    main()
