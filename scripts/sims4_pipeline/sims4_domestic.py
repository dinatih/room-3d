"""Extract the cup's parenting events and the stand/sleep transitions for the Studio."""

import json
import re
from dataclasses import asdict
from pathlib import Path

from sims4_asm import TYPE_ASM, decode_packed_xml
from sims4_formats import DBPFArchive, fnv32, fnv64, parse_clip

SLEEP_ASM = "Bed_Sleep_Posture"
CLIP_SOURCE = Path(__file__).resolve().parents[2] / "src/features/sims4-comparison/sims4DomesticClips.json"


def sleep_states(game_dir, sleep):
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
    for state, expected in (("get_in", sleep["enter"]),
                            (SLEEP_ASM, "a2o_bed_sleep_posture_x"),
                            ("get_out", sleep["exit"])):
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
    catalog = json.loads(CLIP_SOURCE.read_text())
    pick_up, drink, put_down = catalog["cup"]
    events = []
    for name in (pick_up, put_down):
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

    (_, enter, enter_blend), (_, _, idle_blend), (_, exit_, exit_blend) = sleep_states(game_dir, catalog["sleep"])
    sleep = {"enter": sleep_contact(enter, enter_blend),
             "idle": [sleep_contact(name, idle_blend) for name in catalog["sleep"]["idle"]],
             "exit": sleep_contact(exit_, exit_blend)}
    data = {"cup": {"clips": [pick_up, drink, put_down], "attach": attach, "release": release, "grip": grip},
            "sleep": sleep}
    payload = json.dumps(data, separators=(",", ":"), allow_nan=False).encode()
    temporary = out_path.with_suffix(".json.tmp")
    temporary.write_bytes(payload)
    temporary.replace(out_path)
    return len(payload)
