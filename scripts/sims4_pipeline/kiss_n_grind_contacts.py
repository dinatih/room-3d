"""Transfer the authored hand trajectories of the two standing partner holds."""
from math import cos, sin

from export_sims4_mixamo_clips import compute_s4_fk, qinv, qmul, qrot, sample_quat_track, sample_vec_track, vadd, vsub
from sims4_formats import parse_clip


# In/out ticks delimit the holds in the original 30 Hz clips. The wrist follows
# its authored trajectory throughout the hold, including slides along the torso.
HOLDS = {
    "clubdance": {
        "Dance_1_M": (
            ("Spine0", (70, 90, 735, 750)),
            ("Spine0", (70, 90, 735, 750)),
        ),
        "Dance_1_F": (
            ("Neck", (90, 110, 730, 750)),
            ("Neck", (85, 95, 765, 775)),
        ),
    },
    "Dance 6 F": {
        "Dance_6_F": (
            ("R_Clavicle", (55, 75, 1825, 1845)),
            ("L_Clavicle", (85, 100, 1815, 1835)),
        ),
        "Dance_6_M": (
            ("Spine1", (40, 50, 1755, 1855)),
            ("Spine0", (30, 45, 1835, 1845)),
        ),
    },
}


def compile_hand_holds(state, actors, raw_pair, rig):
    holds = HOLDS.get(state)
    if holds is None:
        return []
    clips = [parse_clip(raw) for raw in raw_pair]
    tracks = [
        [(rig.index_by_hash[h], t) for h, t in clip.tracks.items() if h in rig.index_by_hash]
        for clip in clips
    ]
    # Native GLB coordinates are in metres, catalogue actor marks in centimetres.
    frames = [
        (tuple(component / 100 for component in actor["position"]),
         (0.0, sin(actor["yaw"] / 2), 0.0, cos(actor["yaw"] / 2)))
        for actor in actors
    ]
    contacts = []
    for role, clip in enumerate(clips):
        for chain, (anchor, window) in enumerate(holds[clip.name]):
            bone = f"b__{anchor}__"
            wrist = f"b__{'LR'[chain]}_Hand__"
            contacts.append(dict(
                kind="ik", actor=role, targetActor=1 - role, bone=bone, chain=chain,
                tickDuration=clip.tick_duration,
                weights=list(zip(window, (0, 1, 1, 0), strict=True)),
                wrist=rig.index_by_name[wrist], anchor=rig.index_by_name[bone], positions=[], rotations=[],
            ))
    for tick in range(min(c["weights"][0][0] for c in contacts), max(c["weights"][-1][0] for c in contacts) + 1):
        poses = [
            compute_s4_fk(rig, {i: sample_vec_track(t.positions, tick) for i, t in track if t.positions},
                          {i: sample_quat_track(t.rotations, tick) for i, t in track if t.rotations})
            for track in tracks
        ]
        for contact in contacts:
            if not contact["weights"][0][0] <= tick <= contact["weights"][-1][0]:
                continue
            a, b = contact["actor"], contact["targetActor"]
            wrist, anchor = contact["wrist"], contact["anchor"]
            source_pos, source_rot = frames[a]
            target_pos, target_rot = frames[b]
            world_wrist = vadd(source_pos, qrot(source_rot, poses[a][0][wrist]))
            world_anchor = vadd(target_pos, qrot(target_rot, poses[b][0][anchor]))
            inverse_anchor = qinv(qmul(target_rot, poses[b][1][anchor]))
            local_pos = qrot(inverse_anchor, vsub(world_wrist, world_anchor))
            local_rot = qmul(inverse_anchor, qmul(source_rot, poses[a][1][wrist]))
            contact["positions"].append((tick, tuple(round(v, 5) for v in local_pos)))
            contact["rotations"].append((tick, tuple(round(v, 6) for v in local_rot)))
    for contact in contacts:
        del contact["wrist"], contact["anchor"]
    return contacts
