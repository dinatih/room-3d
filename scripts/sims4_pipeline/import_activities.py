"""Index downloaded activity, affection, concert, fashion, and group game animations."""
import json

from export_sims4_mixamo_clips import compute_s4_fk, qmul, qnorm, qrot, vadd, vsub
from import_dance import add_asm_multi_actor_pack, add_solo_pack, clip_ticks
from import_romance import (
    CACHE, RAW_CLIPS, ROOT, ROOT_BIND_HASH, SIMS4, actor, controllers, parse_xml, scan, single_pair, variants, yaw_from_quat,
)
from sims4_formats import DBPFArchive, discover_sims4_dir, fnv32, parse_clip, parse_rig
from sims4_objects import TYPE_OBJD, TYPE_RIG, build_asset_lookup, read_blob
from sims4_scene_contacts import compile_asm_actor_contacts, load_adult_rig, recline_weights
from sims4_ww_props import TWISTER_MAT_GUID, TWISTER_MAT_PACKAGE, TWISTER_MAT_RIG

SOURCES = ROOT / "sources_backup/activities"
EXTRA_SOURCES = ROOT / "sources_backup/extra_mods"
TWISTER_PACKAGE = "[UTOPYA] Twister Mod 0.2.3"


def load_twister_posture_pose():
    def read_resource(package, resource_type, instance):
        with DBPFArchive(package) as archive:
            for entry in archive.entries:
                if (entry.type_id, entry.instance_id) == (resource_type, instance):
                    data = archive.read_entry(entry)
                    if data is not None:
                        return data
                    break
        raise ValueError(f"{package}: missing or unreadable resource {resource_type:08x}:{instance:016x}")

    mod_package = SOURCES / f"{TWISTER_PACKAGE}.package"
    posture = parse_xml(read_resource(mod_package, 0xAD6FDF1F, 0x304DF8406B9E1012))
    tuning = parse_xml(read_resource(mod_package, 0xB61DE6B4, 0x8C992CB523AE3454))
    rig = parse_rig(read_resource(TWISTER_MAT_PACKAGE, TYPE_RIG, TWISTER_MAT_RIG))
    positions, rotations = compute_s4_fk(rig, {}, {})
    subroots = {
        part.findtext("./T[@n='part_definition']"): part.findtext("./V[@n='subroot_index']/T[@n='enabled']")
        for part in tuning.findall("./L[@n='_part_data_map']/U/U[@n='value']")
    }
    # The posture assigns Actor and TargetSim to parts of the mat, which own the role frames.
    slots = {}
    for role, field in (("x", "_actor_required_part_definition"), ("y", "_actor_b_required_part_definition")):
        part = posture.findtext(f"./V[@n='{field}']/T[@n='enabled']")
        bone = f"b__subroot__{subroots.get(part)}"
        if bone not in rig.index_by_name:
            raise ValueError(f"{TWISTER_PACKAGE}: no mat subroot for part {part} (role {role})")
        slots[role] = rig.index_by_name[bone]

    def resolve(lead, partner):
        result = {}
        for role, clip in (("x", lead), ("y", partner)):
            if clip.reference_namespace not in (0, fnv32("twister")) or clip.reference_frame_changes:
                raise ValueError(f"{clip.name}: unsupported Twister reference frame")
            index = slots[role]
            rotation = qmul(rotations[index], qnorm(clip.initial_rotation))
            if rotation[0] or rotation[2]:
                raise ValueError(f"{clip.name}: tilted Twister frame cannot be exported as yaw")
            position = vadd(positions[index], qrot(rotations[index], clip.initial_position))
            result[role] = position, yaw_from_quat(rotation)
        return result

    return resolve


def get_intimate_seating_frames(graph, clips, game, game_handles):
    """Register the mod's seated entry pose to the native posture on actual sofa anchors."""
    catalog = json.loads((SIMS4 / "catalog.json").read_text())
    base_clips = {row[0]: row for row in catalog["clips"]}
    sofa = json.loads((SIMS4 / "objects_index.json").read_text())["categories"]["sofa"]["rig"]
    rig = parse_rig(read_blob(game_handles, game, (sofa["pkg"], sofa["offset"], sofa["fileSize"], sofa["compression"])))
    positions, rotations = compute_s4_fk(rig, {}, {})
    seats = sorted(
        (b.index for b in rig.bones if b.name.startswith("_IKtarget_butt_")
         and b.name.removeprefix("_IKtarget_butt_").isdigit()),
        key=lambda index: positions[index][0],
    )
    left, right = min(zip(seats, seats[1:]), key=lambda pair: abs(positions[pair[0]][0] + positions[pair[1]][0]))

    def posture_pair(state_name, known):
        branches = graph.findall(f"./State[@name='{state_name}']/PostureSelector/Choice[@value='sitIntimate--FullBody']")
        pair = single_pair(
            controllers(node, known)
            for branch in branches
            for node in [branch, *branch.findall("./ParameterSelector/Choice[@value='false']")]
        )
        if pair is None:
            raise ValueError(f"{graph.attrib['name']}: no unique sitIntimate pair in {state_name}")
        return pair

    reference = posture_pair("Fail", base_clips)
    entry = posture_pair("GetIn", clips)
    frames = []
    for seat, native_name, entry_name in zip((left, right), reference, entry, strict=True):
        row = base_clips[native_name]
        native = parse_clip(read_blob(game_handles, game, (catalog["packages"][row[5]], *row[6:9])), include_ik=True)
        entry_clip = parse_clip(clips[entry_name])
        target, = (ik for ik in native.ik_assignments if ik.chain == 4 and ik.bone == "_IKtarget_butt_"
                   and ik.positions and ik.weights and ik.weights[0][1] == 1)
        # Use the same actor frame through entry and the loops. Their pelvis motion stays in the clips.
        seat_rot = rotations[seat]
        root_delta = vsub(target.positions[0][1], entry_clip.tracks[ROOT_BIND_HASH].positions[0][1])
        origin = vadd(positions[seat], qrot(seat_rot, root_delta))
        frames.append(([round(100 * component, 2) for component in origin], yaw_from_quat(seat_rot)))
    return frames, entry, load_adult_rig(catalog, game, game_handles)


def add_consecutive_multi_actor_pack(scenes, filename, title, style, game, game_handles, *, lap_contact=False):
    clips, graphs = scan(filename, SOURCES)
    if graphs:
        graph, = graphs
        if graph.find(".//Support[@name='sitIntimate']") is None:
            raise ValueError(f"{filename}: unsupported pose pack ASM")
        frames, entry, rig = get_intimate_seating_frames(graph, clips, game, game_handles)
        locations = [style, "sofa"]
        bound_pairs = {pair: state for state in graph.findall("State") for pair in variants(state, clips)}
    else:
        bound_pairs = {}
        locations = [style]
    ordered = sorted(
        (n for n in clips if clip_ticks(clips[n]) > 2 and not n.startswith("c_") and not n.startswith("c2")),
        key=lambda n: int(n.rsplit("_", 1)[1]) if n.rsplit("_", 1)[1].isdigit() else 0,
    )
    for idx in range(0, len(ordered) - 1, 2):
        nx, ny = ordered[idx], ordered[idx + 1]
        if (ny, nx) in bound_pairs and (nx, ny) not in bound_pairs:
            nx, ny = ny, nx
        if graphs and (nx, ny) not in bound_pairs:
            continue
        pair_num = idx // 2 + 1
        slug = filename.lower().replace(" ", "-").replace("[", "").replace("]", "")[:18]
        scene_id = f"act-{slug}-{pair_num}"
        if not graphs:
            # Pose Player starts both actors in one frame. Their spacing and facing are in the CLIPs.
            frames = []
            for name in (nx, ny):
                clip = parse_clip(clips[name], include_events=True)
                if clip.reference_namespace:
                    raise ValueError(f"{name}: pose requires a reference frame")
                frames.append(([100 * value for value in clip.initial_position], yaw_from_quat(clip.initial_rotation)))
        tx = actor(nx, clips[nx], scene_id, 0, *frames[0])
        ty = actor(ny, clips[ny], scene_id, 1, *frames[1])
        contacts = []
        unresolved = False
        state = bound_pairs.get((nx, ny))
        if state is not None:
            parsed = {name: parse_clip(clips[name], include_ik=True) for name in (nx, ny)}
            contacts, unresolved = compile_asm_actor_contacts(graph, state, (nx, ny), parsed, rig)
        if lap_contact and not any(contact["actor"] == 1 and contact["chain"] == 4 for contact in contacts):
            weights = recline_weights(clips[ny], rig) if (nx, ny) == entry else [(0, 1)]
            contacts.append(dict(
                kind="axis", actor=1, sourceAnchors=("b__L_Eye__", "b__R_Eye__"), targetActor=0,
                anchors=("b__L_Thigh__", "b__R_Thigh__"), axis=(1, 0, 0), weights=weights,
            ))
        scenes.append(dict(
            id=scene_id,
            label=f"{title} {pair_num}",
            sourcePackage=filename,
            duration=max(tx["duration"], ty["duration"]),
            actors=[tx, ty],
            locations=locations,
            contacts=contacts,
            placementEstimated=unresolved,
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
        ("Mercuryfoam_Hopscotch_v1.2.1", "Mercuryfoam · Marelle", "Jeu", None),
        ("Mercuryfoam_Roundog_MusicFestivalConcert_Mod_v1.11", "Mercuryfoam · Concert & Festival", "Fête / Concert", None),
        ("Mercuryfoam_TRMA_CapoeiraMod_v1.2", "Mercuryfoam · Arts Martiaux & Capoeira", "Fitness / Arts Martiaux", None),
        ("[UTOPYA]Animation_RunwayCatwalk", "Utopya · Défilé Catwalk", "Mode / Défilé", None),
        ("[UTOPYA]Animation_RunwayCrowd", "Utopya · Public Défilé", "Mode / Défilé", None),
    )
    for filename, title, style, prefix_filter in solo_packs:
        add_solo_pack(scenes, filename, title, style, prefix_filter=prefix_filter, sources_dir=SOURCES)

    add_consecutive_multi_actor_pack(scenes, "Mercuryfoam_LieOnLap_v2", "Mercuryfoam · Allongé sur les genoux",
                             "Affection", game, game_handles, lap_contact=True)
    for filename, title, style in (
        ("[Utopya] More Kiss Animation Pack", "Utopya · More Kiss", "Affection / Bisous"),
        ("[Utopya]Romantic Kiss_Animation", "Utopya · Romantic Kiss", "Affection / Bisous"),
    ):
        add_consecutive_multi_actor_pack(scenes, filename, title, style, game, game_handles)

    for pkg, creator, default_style in (
        ("Mercuryfoam_RomanticSurpriseProposalMod_(Beta)", "Mercuryfoam", "Romance / Demande"),
        (TWISTER_PACKAGE, "Utopya", "Jeu / Twister"),
        ("[UTOPYA] Volleyball Mod a0.2.4", "Utopya", "Sport / Volleyball"),
    ):
        add_asm_multi_actor_pack(
            scenes, pkg, creator, default_style, game, game_assets, game_handles, jig_cache, sources_dir=SOURCES,
            resolve_posture_pose=load_twister_posture_pose() if pkg == TWISTER_PACKAGE else None,
        )

    for scene in scenes:
        if scene["sourcePackage"] == TWISTER_PACKAGE:
            scene["props"] = [{"prop_id": "Tapis Twister", "prop_guids": str(TWISTER_MAT_GUID)}]

    if (EXTRA_SOURCES / "Zulf_SoccerFootballGoal.package").is_file():
        add_solo_pack(
            scenes, "Zulf_SoccerFootballGoal", "Cepzid · Foot", "Sport / Foot",
            prefix_filter=("Cepzid_a2o_SoccerBall_Loop1_x", "Cepzid_a2o_SoccerBall_Loop2_x"),
            sources_dir=EXTRA_SOURCES,
        )
    target = CACHE / "activities.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(scenes, ensure_ascii=False))
    temporary.replace(target)
    print(f"activities: {len(scenes)} entries")


if __name__ == "__main__":
    main()
