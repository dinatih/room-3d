"""Extract the cup's parenting events and the stand/sleep transitions for the Studio."""

import json
import re
from dataclasses import asdict

from sims4_asm import TYPE_ASM, decode_packed_xml
from sims4_formats import DBPFArchive, fnv32, fnv64, parse_clip

SLEEP_ASM = "Bed_Sleep_Posture"
PICK_UP = "a2o_drinkCupTeaHandle_carry_pickUp_low_x"
DRINK = "a2o_drinkCupTeaHandle_sip_normal_x"
PUT_DOWN = "a2o_drinkCupTeaHandle_carry_putDown_low_x"
SLEEP_IDLES = (
    "a2o_bed_sleep_idle_breathe_x",
    "a2o_bed_sleep_idle_breathe_short_x",
    "a2o_bed_sleep_idle_breathe_happy_x",
    "a2o_bed_sleep_giggle_silly_x",
    "a2o_bed_sleep_idle_breathe_bored_x",
    "a2o_bed_sleep_idle_breathe_dazed_x",
    "a2o_bed_sleep_idle_breathe_embarrassed_x",
    "a2o_bed_sleep_idle_breathe_sad_x",
    "a2o_bed_sleep_laugh_playful_x",
    "a2o_bed_sleep_hmm_flirty_x",
)


def sleep_states(game_dir):
    for package in ("ClientDeltaBuild0.package", "ClientFullBuild0.package"):
        with DBPFArchive(game_dir / "Data" / "Client" / package) as archive:
            entry = next((entry for entry in archive.entries
                          if (entry.type_id, entry.instance_id) == (TYPE_ASM, fnv64(SLEEP_ASM))), None)
            if entry:
                root = decode_packed_xml(archive.read_entry(entry))
                break
    else:
        raise ValueError(f"ASM introuvable : {SLEEP_ASM}")

    links = {(link.attrib["from"], link.attrib["to"]) for link in root.findall("Connection")}
    if ("get_in", SLEEP_ASM) not in links or (SLEEP_ASM, "mirror_0") not in links or ("mirror_0", "get_out") not in links:
        raise ValueError(f"Transitions de sommeil inconnues dans {SLEEP_ASM}")
    for state, expected in (("get_in", "a2o_bed_trans_stand_to_sleep_x"),
                            (SLEEP_ASM, "a2o_bed_sleep_posture_x"),
                            ("get_out", "a2o_bed_trans_sleep_to_stand_x")):
        for node in root.findall(f"State[@name='{state}']"):
            for controller in node.iter("Controller"):
                expression = controller.attrib["controller"]
                match = re.fullmatch(r"@ClipController\(clip=([^,]+), loop_count=#(\d+)\)", expression)
                if controller.get("target") != "x" or not match or match[1] != expected:
                    continue
                transition = controller.find(".//Transition")
                yield state, match[1], float(transition.get("transition_duration_in", 0)) if transition is not None else 0
                break
            else:
                continue
            break
        else:
            raise ValueError(f"Contrôleur introuvable pour {state}")


def extract_domestic(game_dir, read_sim_clip, sim_rig, out_path):
    events = []
    for name in (PICK_UP, PUT_DOWN):
        clip = parse_clip(read_sim_clip(name), include_events=True)
        event, = clip.parent_events
        events.append(event)
    (attach, cup, parent, bone_hash), (release, released_cup, released_parent, _) = events
    grip = sim_rig.name_by_hash.get(bone_hash)
    if not grip or parent != fnv32("x") or cup != released_cup or released_parent:
        raise ValueError("Événements d’attache de la tasse incompatibles")

    def sleep_contact(name, blend):
        clip = parse_clip(read_sim_clip(name), include_ik=True)
        contacts = [assignment for assignment in clip.ik_assignments if assignment.chain == 4]
        if not contacts or any(a.namespace not in ("bed", "x") or a.bone != "b__ROOT__"
                               or not (a.weights and a.positions and a.rotations) for a in contacts):
            raise ValueError(f"Repères de sommeil incomplets pour {name}")
        return {"clip": name, "blend": blend, "tickDuration": clip.tick_duration,
                "offsetPosition": clip.initial_position, "offsetRotation": clip.initial_rotation,
                "rootContacts": [asdict(contact) for contact in contacts]}

    (_, enter, enter_blend), (_, _, idle_blend), (_, exit_, exit_blend) = sleep_states(game_dir)
    sleep = {"enter": sleep_contact(enter, enter_blend),
             "idle": [sleep_contact(name, idle_blend) for name in SLEEP_IDLES],
             "exit": sleep_contact(exit_, exit_blend)}
    data = {"cup": {"clips": [PICK_UP, DRINK, PUT_DOWN], "attach": attach, "release": release, "grip": grip},
            "sleep": sleep}
    payload = json.dumps(data, separators=(",", ":"), allow_nan=False).encode()
    temporary = out_path.with_suffix(".json.tmp")
    temporary.write_bytes(payload)
    temporary.replace(out_path)
    return len(payload)
