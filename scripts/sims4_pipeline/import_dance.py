"""Index the locally downloaded dance mods (hip-hop, pop/R&B, salsa, bachata, tango, club, etc.)."""
from collections import deque
import hashlib
import json
import math
import struct

from import_romance import (
    CACHE, RAW_CLIPS, ROOT, ROOT_BIND_HASH, SIMS4, actor, center_pose_pair,
    resolve_jig_slots, roles_from_interaction, scan, scan_pack_resources,
    variants, yaw_from_quat,
)
from sims4_formats import discover_sims4_dir, parse_clip
from sims4_objects import TYPE_OBJD, TYPE_RIG, build_asset_lookup
from sims4_scene_contacts import compile_asm_actor_contacts, load_adult_rig

SOURCES = ROOT / "sources_backup/dance"


def clip_ticks(raw: bytes) -> int:
    header = raw.find(b"_pilC3S_")
    if header < 0:
        return 0
    _, ticks = struct.unpack_from("<fI", raw, header + 16)
    return ticks


def add_solo_pack(scenes, filename, title, style, *, prefix_filter=None, sources_dir=SOURCES):
    clips, _ = scan(filename, sources_dir)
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
        digest = hashlib.sha1(f"{filename}\0{name}".encode()).hexdigest()[:10]
        scene_id = f"dance-{digest}"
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


def add_asm_multi_actor_pack(scenes, filename, creator, default_style, game, game_assets, game_handles, jig_cache, *,
                            sources_dir=SOURCES, resolve_posture_pose=None):
    clips, asms, anim_elements, interactions, social_groups, objds, rigs = scan_pack_resources(filename, sources_dir)
    known = set(clips.keys())
    rig = load_adult_rig(json.loads((SIMS4 / "catalog.json").read_text()), game, game_handles)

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
    # Pass 1: direct state bindings (so shared clips like a2a_mfclassic_loop_* aren't shadowed by Ppd1380)
    for asm_iid, graph in asms:
        for state in graph.findall("State"):
            sn = state.attrib["name"]
            pairs = variants(state, known)
            if not pairs:
                continue
            hits = key_to_bindings.get((asm_iid, sn)) or state_to_bindings.get(sn)
            if hits:
                pose_by_role = hits[0][0]
                state_resolved[(asm_iid, sn)] = pose_by_role
                asm_resolved_sets.setdefault(asm_iid, []).append(pose_by_role)
                for pair in pairs:
                    pair_resolved.setdefault(pair, pose_by_role)
                    pair_resolved.setdefault(pair[::-1], {"x": pose_by_role["y"], "y": pose_by_role["x"]})

    # Pass 2: propagate along ASM connections only for states not already bound via pair_resolved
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
                if (asm_iid, sn) in state_resolved:
                    return state_resolved[(asm_iid, sn)]
                for nb in sorted(adj.get(sn, ())):
                    if nb not in visited:
                        visited.add(nb)
                        queue.append(nb)
            return None

        for state in graph.findall("State"):
            sn = state.attrib["name"]
            if (asm_iid, sn) in state_resolved:
                continue
            pairs = variants(state, known)
            if not pairs:
                continue
            if any(p in pair_resolved for p in pairs):
                continue
            # Prefer a connected state that uses the same clip family (avoids Ppd1380 leaking to mfclassic)
            pose_by_role = resolve_via_graph(sn)
            if pose_by_role is not None:
                state_resolved[(asm_iid, sn)] = pose_by_role
                asm_resolved_sets.setdefault(asm_iid, []).append(pose_by_role)

    def world_xz(pos_cm, yaw, root_pos_m):
        rx, _, rz = root_pos_m
        c, s = math.cos(yaw), math.sin(yaw)
        return pos_cm[0] + (rx * c + rz * s) * 100.0, pos_cm[2] + (-rx * s + rz * c) * 100.0

    default_jig_pose = {"x": ((0.0, 0.0, 0.45), math.pi), "y": ((0.0, 0.0, 0.0), 0.0)}
    mf_classic_pose = {"x": ((0.0, 0.0, 0.45), math.pi), "y": ((0.0, 0.0, -0.45), 0.0)}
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
                cx, cy = (
                    parse_clip(raw, include_ik=True, include_events=resolve_posture_pose is not None)
                    for raw in (rx, ry)
                )
                placement_estimated = False
                if resolve_posture_pose is not None:
                    pose_by_role = resolve_posture_pose(cx, cy)
                elif "mfclassic" in nx.lower() or "202112121515494352" in nx:
                    pose_by_role = mf_classic_pose
                    placement_estimated = True
                else:
                    pose_by_role = (
                        pair_resolved.get(pair)
                        or state_resolved.get((asm_iid, sn))
                        or unique_asm_pose
                    )
                    # The CLIP headers can supply a shared origin without a routing jig.
                    # Identity offsets alone give no evidence that the actors were staged together.
                    if pose_by_role is None and all(
                        clip.reference_namespace == 0 and clip.initial_rotation[:3:2] == (0, 0)
                        for clip in (cx, cy)
                    ):
                        frames = [(clip.initial_position, yaw_from_quat(clip.initial_rotation)) for clip in (cx, cy)]
                        if frames[0] != frames[1]:
                            pose_by_role = dict(zip(("x", "y"), frames, strict=True))
                    if pose_by_role is None:
                        pose_by_role = default_jig_pose
                        placement_estimated = True
                if resolve_posture_pose is not None:
                    # Preserve the shared object origin for the mesh and the actors.
                    pose = {role: ([round(value * 100, 2) for value in position], round(yaw, 6))
                            for role, (position, yaw) in pose_by_role.items()}
                else:
                    pose = center_pose_pair(pose_by_role)
                # If the partner turn is already baked into the CLIP root, applying the jig's pi yaw
                # double-rotates the pair apart; detect via end-frame pelvis distance.
                rbx, rby = cx.tracks.get(ROOT_BIND_HASH), cy.tracks.get(ROOT_BIND_HASH)
                if placement_estimated and rbx and rby and rbx.positions and rby.positions:
                    px_end, py_end = rbx.positions[-1][1], rby.positions[-1][1]
                    pos_x, yaw_x = pose["x"]
                    pos_y, yaw_y = pose["y"]
                    d_jig = math.hypot(*[a - b for a, b in zip(world_xz(pos_x, yaw_x, px_end), world_xz(pos_y, yaw_y, py_end))])
                    d_zero = math.hypot(*[a - b for a, b in zip(world_xz(pos_x, 0.0, px_end), world_xz(pos_y, 0.0, py_end))])
                    if d_jig > 150.0 and d_zero < d_jig * 0.5:
                        pose = {"x": (pos_x, 0.0), "y": (pos_y, 0.0)}
                contacts, unresolved = ([], True) if placement_estimated else compile_asm_actor_contacts(
                    graph, state, pair, {nx: cx, ny: cy}, rig,
                )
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
                    placementEstimated=placement_estimated or unresolved,
                    contacts=contacts,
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
        add_asm_multi_actor_pack(scenes, pkg, creator, default_style, game, game_assets, game_handles, jig_cache)

    target = CACHE / "dance.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(scenes, ensure_ascii=False))
    temporary.replace(target)
    print(f"dance: {len(scenes)} entries")


if __name__ == "__main__":
    main()
