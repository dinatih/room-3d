#!/usr/bin/env python3
"""
build_sims4_pet_interactions.py — Build `public/animations/sims4/pet_interactions.json`
from native Sims 4 `.package` archives + `dog_catalog.json` + `catalog.json`.

Groups EVERY dog/pet interaction clip (a2al, al2a, al2al, al2o, a2cd, cd2o, and
adult Sim-side pet clips from catalog.json) into declarative multi-phase Sims 4
interaction specs with exact native `initial_position`, `initial_rotation`,
`duration`, roles, and context metadata (no hardcoded distances or durations).

Usage:
  python3 scripts/sims4_pipeline/build_sims4_pet_interactions.py
"""

from __future__ import annotations

import json
import math
import re
import sys
import time
from collections import defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from sims4_formats import DBPFArchive, discover_sims4_dir, fnv32, parse_clip, parse_rig
from sims4_ondemand_worker import read_dbpf_blob

# Adult Sim-side pet categories in catalog.json
SIM_SOLO_PET_CATEGORIES = {
    "sim2animal",
    "encouragepet",
    "petfoodbowl",
    "toyball",
    "catwand",
    "catwandfuzz",
    "pettreat",
    "petleash",
    "walkdog",
}

PHASE_ORDER = {
    "start": 0,
    "getin": 0,
    "getIn": 0,
    "pickup": 0,
    "trans_idle2pamper": 1,
    "posture": 2,
    "posture_idle": 2,
    "softposture": 2,
    "breathe": 2,
    "loop": 3,
    "loop1": 3,
    "loop01": 3,
    "loop2": 4,
    "loop02": 4,
    "loop3": 5,
    "succeed": 6,
    "fail": 6,
    "stop": 8,
    "getout": 9,
    "getOut": 9,
    "putdown": 9,
    "trans_pamper2idle": 9,
}

# Known French labels for major interaction families & clips (fallback: clean humanized name)
LABEL_MAP = {
    "a2al_soc_T_Pet": "Caresser",
    "a2al_soc_T_giveTreat": "Donner une friandise",
    "a2al_soc_T_friendly_sniffHand": "Renifler la main (amical)",
    "a2al_soc_T_cautious_sniffHand": "Renifler la main (prudent)",
    "a2al_soc_T_sniffHand_fail": "Renifler la main (échec)",
    "a2al_soc_T_playWrestle": "Lutter / Jouer au sol",
    "a2al_soc_friendly_T_brush": "Brosser le pelage",
    "a2al_soc_T_pamper": "Chouchouter (séance)",
    "a2al_soc_T_pamper_petSide": "Caresser le flanc",
    "a2al_soc_T_pamper_rubBelly": "Gratter le ventre",
    "a2al_soc_T_pamper_scratchHead": "Gratter la tête",
    "a2al_soc_T_pamper_posture_idle": "Chouchouter (pause)",
    "a2al_soc_T_pamper_softPosture": "Chouchouter (douceur)",
    "a2al_soc_T_hug_stand2carriedSim": "Câlin (porté)",
    "a2al_soc_T_kiss_stand2carriedSim": "Bisou (porté)",
    "a2al_soc_T_pet_stand2carriedSim": "Caresser (porté)",
    "a2al_soc_T_sitIntimate_Pet_seated2LayOnSofa": "Caresser sur le canapé",
    "a2al_soc_NT_bathTub_shakeOff": "Secouage post-bain",
    "al2a_soc_T_Nuzzle": "Câlin / Museau",
    "al2a_soc_friendly_T_jumpOn": "Sauter sur le Sim",
    "al2a_soc_T_attackSim": "Attaquer le Sim",
    "a2al_tricksAndTraining_shake": "Donner la patte",
    "a2al_tricksAndTraining_shake_succeed": "Donner la patte (réussite)",
    "a2al_tricksAndTraining_shake_fail": "Donner la patte (échec)",
    "a2al_tricksAndTraining_command": "Donner un ordre",
    "a2al_tricksAndTraining_command_02": "Donner un ordre (variante)",
    "a2al_tricksAndTraining_Demo_sit": "Tour — Assis (démo)",
    "a2al_tricksAndTraining_Demo_lieDown": "Tour — Couché (démo)",
    "a2al_tricksAndTraining_Demo_rollOver": "Tour — Roulade (démo)",
    "a2al_tricksAndTraining_Demo_playDead": "Tour — Faire le mort (démo)",
    "a2al_tricksAndTraining_Demo_shake": "Tour — Patte (démo)",
    "a2al_tricksAndTraining_Demo_speak": "Tour — Aboyer (démo)",
    "a2al_smallDog_carry_pickup_low": "Prendre dans les bras",
    "a2al_smallDog_catchCarry_pickup_low": "Attraper dans les bras",
    "a2al_smallDog_carry_putDown_low": "Poser au sol",
    "a2al_smallDog_carry": "Porter dans les bras (boucle)",
    "a2al_walkDog_clipLeash": "Attacher la laisse",
    "a2al_toyBall_getBall": "Prendre la balle au chien",
    "al2a_toyBall_giveBall": "Donner la balle au Sim",
    "a2al_bathtub_giveBath": "Donner un bain",
    "a2al_bathtub_giveBath_mirrored": "Donner un bain (miroir)",
    "a2al_sitIntimate_posture": "Assis câlin (canapé)",
    "a2al_sitIntimate_softposture": "Assis câlin doux (canapé)",
    "a2al_sitIntimateSocial": "Câlin canapé (entrée/sortie)",
    "al2al_soc_T_play": "Jouer ensemble (chiens)",
    "al2al_soc_T_fight": "Se battre (chiens)",
    "al2al_soc_T_fight_fail": "Bagarre (échec)",
    "al2al_soc_T_fight_succeed": "Bagarre (victoire)",
    "al2al_soc_T_nuzzle": "Câlin museau (chiens)",
    "al2al_soc_T_nuzzleWoohoo": "Accouplement / Câlin intense",
    "al2al_soc_T_sniffButt": "Renifler l’arrière-train",
}


def quat_to_yaw(q: Tuple[float, float, float, float]) -> float:
    qx, qy, qz, qw = q
    siny_cosp = 2.0 * (qw * qy + qx * qz)
    cosy_cosp = 1.0 - 2.0 * (qy * qy + qx * qx)
    return round(math.atan2(siny_cosp, cosy_cosp), 5)


def humanize(base: str) -> str:
    if base in LABEL_MAP:
        return LABEL_MAP[base]
    # Strip prefix
    s = re.sub(r"^(a2al|al2a|al2al|a2cd|al2o|cd2o|a2o|a)_", "", base)
    s = re.sub(r"^(soc_T_|soc_NT_|soc_friendly_T_|friendly_T_|sim2animal_soc_NT_)", "", s)
    s = s.replace("_", " ")
    s = re.sub(r"([a-z])([A-Z])", r"\1 \2", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s[:1].upper() + s[1:] if s else base


def classify_pair(prefix: str, category: str, base: str) -> Tuple[str, str, bool]:
    """Return (interaction_category, context, scene_ready)."""
    low = base.lower()
    if category in ("portraitthumbnail", "travelthumbnail", "cameratripod", "clotheschange"):
        return "thumbnail", "thumbnail", False
    if category in ("petexam", "petscan"):
        return "vet", "vet", False
    if category in ("bathtub", "showertub"):
        return "care", "bathtub", category == "bathtub" and prefix == "a2al"
    if category in ("sitintimate", "sitintimatesocial") or "sitintimate" in low or "sofa" in low:
        return "affection", "sofa", prefix == "a2al"
    if prefix == "a2cd":
        return "puppy", "ground", False
    if "carriedsim" in low or category in ("smalldog", "puppy"):
        return "carry", "carry", "carriedsim" not in low
    if prefix == "al2al":
        return "dog2dog", "ground", True
    if category == "tricksandtraining":
        return "training", "ground", True
    if category == "toyball":
        return "play", "ball", True
    if category == "walkdog":
        return "walk", "ground", True
    if "attack" in low or "fight" in low:
        return "play", "ground", True
    if "wrestle" in low or "jumpon" in low:
        return "play", "ground", True
    if "brush" in low or "bath" in low:
        return "care", "ground", True
    return "affection", "ground", True


def sequence_base_and_phase(base: str) -> Tuple[str, Optional[str]]:
    """Collapse start/loop/stop/getIn/getOut variants into a single logical sequence."""
    m = re.match(
        r"^(.*)_(start|stop|getin|getout|loop\d*|posture|posture_idle|softposture|breathe|trans_idle2pamper|trans_pamper2idle)$",
        base,
        re.IGNORECASE,
    )
    if not m:
        return base, None
    stem, phase = m.group(1), m.group(2)
    # Keep pamper individual actions directly selectable as well (handled separately)
    return stem, phase.lower()


def main() -> int:
    t0 = time.monotonic()
    sims4_dir, status = discover_sims4_dir()
    if sims4_dir is None:
        print("[pet-interactions] Sims 4 installation not found.", file=sys.stderr)
        return 2

    dog_cat_path = REPO_ROOT / "public/animations/sims4/dog_catalog.json"
    adult_cat_path = REPO_ROOT / "public/animations/sims4/catalog.json"
    dcat = json.loads(dog_cat_path.read_text(encoding="utf-8"))
    acat = json.loads(adult_cat_path.read_text(encoding="utf-8"))

    pkg_handles: Dict[str, object] = {}
    d_pkgs: List[str] = dcat["packages"]
    d_prefixes: List[str] = dcat["prefixes"]
    d_cats: List[str] = dcat["categories"]

    a_pkgs: List[str] = acat["packages"]
    a_prefixes: List[str] = acat["prefixes"]
    a_cats: List[str] = acat["categories"]

    d_lookup = {
        r[0]: (d_prefixes[r[1]], d_cats[r[2]], r[3], r[4], d_pkgs[r[5]], r[6], r[7], r[8])
        for r in dcat["clips"]
    }

    def read_header_meta(rel_pkg: str, off: int, sz: int, comp: int, bone_names: Dict[int, str]) -> Dict:
        raw = read_dbpf_blob(pkg_handles, sims4_dir, rel_pkg, off, sz, comp)
        clip = parse_clip(raw, include_ik=False, include_events=True)
        ip = clip.initial_position
        ir = clip.initial_rotation
        carry_events = []
        # Only track parent_events whose child is actor 'y' (the pet itself),
        # never prop attachments like treatPet, brush, ball, or leash.
        y_hash = fnv32("y")
        for t, child_h, parent_h, bone_h in clip.parent_events:
            if child_h != y_hash:
                continue
            carry_events.append({
                "time": round(float(t), 4),
                "action": "detach" if parent_h == 0 else "attach",
                "bone": bone_names.get(bone_h, f"0x{bone_h:08x}") if parent_h != 0 else None,
            })
        return {
            "initPos": [round(ip[0], 4), round(ip[1], 4), round(ip[2], 4)],
            "initRot": [round(ir[0], 4), round(ir[1], 4), round(ir[2], 4), round(ir[3], 4)],
            "initYaw": quat_to_yaw(ir),
            "duration": round(clip.tick_duration * clip.tick_count, 4),
            "ticks": clip.tick_count,
            "refNs": f"0x{clip.reference_namespace:08x}",
            "parentEvents": carry_events,
        }

    au_meta = acat["rig"]
    au_rig = parse_rig(read_dbpf_blob(pkg_handles, sims4_dir, au_meta["pkg"], au_meta["offset"], au_meta["fileSize"], au_meta["compression"]))
    au_bones = au_rig.name_by_hash

    # 1. Group paired clips (a2al, al2a, al2al, a2cd)
    raw_pairs: Dict[Tuple[str, str, str], Dict[str, str]] = defaultdict(dict)
    solo_pet_clips: List[Dict] = []
    object_pet_clips: List[Dict] = []

    for name, (pref, cat, ticks, dur, rel_pkg, off, sz, comp) in d_lookup.items():
        if pref in ("a2al", "al2a", "al2al", "a2cd"):
            if pref == "al2a" and cat == "react":
                if "carryAudio" not in name:
                    solo_pet_clips.append({
                        "id": name,
                        "label": humanize(name),
                        "clip": name,
                        "category": "react",
                        "duration": dur,
                        "rig": "alRig",
                    })
                continue
            m = re.match(r"^(.*)_(x|y)$", name)
            if m:
                raw_pairs[(pref, cat, m.group(1))][m.group(2)] = name
        elif pref == "al2o":
            object_pet_clips.append({
                "id": name,
                "label": humanize(name),
                "clip": name,
                "objectCategory": cat,
                "duration": dur,
                "rig": "alRig",
            })

    # Inspect metadata for every complete x/y pair (a2al, al2a, al2al, a2cd)
    interactions: List[Dict] = []
    pair_records: Dict[str, Dict] = {}

    for (pref, cat, base), roles in sorted(raw_pairs.items()):
        if set(roles.keys()) != {"x", "y"}:
            continue
        nx, ny = roles["x"], roles["y"]
        mx = read_header_meta(*d_lookup[nx][4:], au_bones)
        my = read_header_meta(*d_lookup[ny][4:], au_bones)
        icategory, context, scene_ready = classify_pair(pref, cat, base)
        rig_x = "auRig" if pref in ("a2al", "a2cd") else "alRig"
        rig_y = "alRig" if pref in ("a2al", "al2al") else ("cdRig" if pref == "a2cd" else "auRig")

        # Exact native distance/offset in centimetres (Sims 4 uses meters)
        # Note: in paired clips, actor X & Y face each other along Z when |initYaw| ~= pi.
        # When both initPos differ (e.g. jumpOn / attackSim), keep both exact headers and
        # derive spacing from X's native initial_position (the initiating slot).
        spacing_cm = round(math.hypot(mx["initPos"][0], mx["initPos"][2]) * 100.0, 2)
        rec = {
            "id": base,
            "label": humanize(base),
            "prefix": pref,
            "sourceCategory": cat,
            "category": icategory,
            "context": context,
            "sceneReady": scene_ready,
            "rigX": rig_x,
            "rigY": rig_y,
            "clipX": nx,
            "clipY": ny,
            "duration": mx["duration"],
            "spacingCm": spacing_cm,
            "initPosX": mx["initPos"],
            "initYawX": mx["initYaw"],
            "initPosY": my["initPos"],
            "initYawY": my["initYaw"],
            **({"parentEvents": mx["parentEvents"]} if mx["parentEvents"] else {}),
        }
        pair_records[base] = rec
        interactions.append(rec)

    # 2. Build multi-phase sequences automatically (e.g. playWrestle, brush, pamper, giveBath, al2al play/fight)
    seq_groups: Dict[str, List[Tuple[str, Dict]]] = defaultdict(list)
    for base, rec in pair_records.items():
        if rec["context"] in ("thumbnail", "vet"):
            continue
        stem, phase = sequence_base_and_phase(base)
        if phase is not None:
            seq_groups[stem].append((phase, rec))

    sequences: List[Dict] = []
    for stem, entries in sorted(seq_groups.items()):
        if len(entries) < 2:
            continue
        # Only form sequences when there's actually a start/getIn/stop/getOut or multiple loops
        phase_names = {p for p, _ in entries}
        has_structure = bool(phase_names & {"start", "getin", "stop", "getout"}) or len([p for p in phase_names if p.startswith("loop")]) >= 2
        if not has_structure:
            continue
        ordered = sorted(entries, key=lambda kv: (PHASE_ORDER.get(kv[0], 5), kv[0]))
        first = ordered[0][1]
        # Prefer loop/active clip's spacing when start has zero offset
        non_zero = [r for _, r in ordered if r["spacingCm"] > 0]
        primary = non_zero[0] if non_zero else first
        enter = [r["id"] for p, r in ordered if p in ("start", "getin", "trans_idle2pamper")]
        loops = [r["id"] for p, r in ordered if p.startswith("loop") or p in ("posture", "posture_idle", "softposture", "breathe")]
        exit_steps = [r["id"] for p, r in ordered if p in ("stop", "getout", "trans_pamper2idle")]
        sequences.append({
            "id": f"seq:{stem}",
            "label": humanize(stem),
            "prefix": first["prefix"],
            "category": first["category"],
            "context": first["context"],
            "sceneReady": first["sceneReady"],
            "rigX": first["rigX"],
            "rigY": first["rigY"],
            "spacingCm": primary["spacingCm"],
            "enter": enter,
            "loops": loops,
            "exit": exit_steps,
            "steps": [r["id"] for _, r in ordered],
        })

    # Add curated pamper full sequence (uses native pamper clips in exact order)
    pamper_steps = [
        ("enter", ["a2al_soc_T_pamper_getIn", "a2al_soc_T_pamper_trans_idle2Pamper"]),
        ("loops", ["a2al_soc_T_pamper_petSide", "a2al_soc_T_pamper_rubBelly", "a2al_soc_T_pamper_scratchHead"]),
        ("exit", ["a2al_soc_T_pamper_trans_pamper2Idle", "a2al_soc_T_pamper_getOut"]),
    ]
    if all(s in pair_records for _, ids in pamper_steps for s in ids):
        sequences = [sq for sq in sequences if sq["id"] != "seq:a2al_soc_T_pamper"]
        sequences.append({
            "id": "seq:a2al_soc_T_pamper",
            "label": LABEL_MAP["a2al_soc_T_pamper"],
            "prefix": "a2al",
            "category": "affection",
            "context": "ground",
            "sceneReady": True,
            "rigX": "auRig",
            "rigY": "alRig",
            "spacingCm": pair_records["a2al_soc_T_pamper_getIn"]["spacingCm"],
            "enter": pamper_steps[0][1],
            "loops": pamper_steps[1][1],
            "exit": pamper_steps[2][1],
            "steps": pamper_steps[0][1] + pamper_steps[1][1] + pamper_steps[2][1],
        })

    # Add curated dog-fight full sequence (fight_start -> fight_Loop1 -> fight_succeed)
    fight_steps = {
        "enter": ["al2al_soc_T_fight_start"],
        "loops": ["al2al_soc_T_fight_Loop1"],
        "exit": ["al2al_soc_T_fight_succeed"],
    }
    if all(s in pair_records for ids in fight_steps.values() for s in ids):
        sequences = [sq for sq in sequences if sq["id"] != "seq:al2al_soc_T_fight"]
        sequences.append({
            "id": "seq:al2al_soc_T_fight",
            "label": LABEL_MAP["al2al_soc_T_fight"],
            "prefix": "al2al",
            "category": "dog2dog",
            "context": "ground",
            "sceneReady": True,
            "rigX": "alRig",
            "rigY": "alRig",
            "spacingCm": pair_records["al2al_soc_T_fight_Loop1"]["spacingCm"],
            "enter": fight_steps["enter"],
            "loops": fight_steps["loops"],
            "exit": fight_steps["exit"],
            "steps": fight_steps["enter"] + fight_steps["loops"] + fight_steps["exit"],
        })

    # Add curated carry full sequence (pickup_low -> putDown_low)
    # Note: smallDog_carry is a Sim-only loop while dog rides in carry bone
    carry_steps = {
        "enter": ["a2al_smallDog_carry_pickup_low"],
        "loops": [],
        "exit": ["a2al_smallDog_carry_putDown_low"],
    }
    if all(s in pair_records for ids in carry_steps.values() for s in ids):
        sequences.append({
            "id": "seq:a2al_smallDog_carry",
            "label": "Prendre & reposer dans les bras",
            "prefix": "a2al",
            "category": "carry",
            "context": "carry",
            "sceneReady": True,
            "rigX": "auRig",
            "rigY": "alRig",
            "spacingCm": pair_records["a2al_smallDog_carry_pickup_low"]["spacingCm"] or pair_records["a2al_smallDog_carry_putDown_low"]["spacingCm"],
            "enter": carry_steps["enter"],
            "loops": carry_steps["loops"],
            "exit": carry_steps["exit"],
            "steps": carry_steps["enter"] + carry_steps["exit"],
        })

    # 3. Adult Sim solo pet clips from catalog.json (sim2animal, encouragepet, toyball, catwand, etc.)
    sim_solo_pet: List[Dict] = []
    for row in acat["clips"]:
        name, pi, ci, ticks, dur = row[0], row[1], row[2], row[3], row[4]
        cat = a_cats[ci]
        if cat not in SIM_SOLO_PET_CATEGORIES:
            continue
        # Skip seated duplicates from main ground picker? Keep them tagged with posture!
        posture = "seated" if "_seated_" in name else "standing"
        sim_solo_pet.append({
            "id": name,
            "label": humanize(name),
            "clip": name,
            "sourceCategory": cat,
            "prefix": a_prefixes[pi],
            "posture": posture,
            "duration": dur,
            "rig": "auRig",
        })

    # 4. Summarize all-species catalog counts if pet_catalog.json exists
    all_species_counts: Dict[str, int] = {}
    pet_cat_path = REPO_ROOT / "public/animations/sims4/pet_catalog.json"
    if pet_cat_path.is_file():
        pcat = json.loads(pet_cat_path.read_text(encoding="utf-8"))
        all_species_counts = {
            "totalClips": len(pcat["clips"]),
            "rigs": len(pcat.get("rigs", {})),
            "prefixCounts": pcat.get("prefixCounts", {}),
        }

    payload = {
        "schemaVersion": 2,
        "generatedBy": "scripts/sims4_pipeline/build_sims4_pet_interactions.py",
        "stats": {
            "pairs": len(interactions),
            "sequences": len(sequences),
            "dogReactSolo": len(solo_pet_clips),
            "dogObjectClips": len(object_pet_clips),
            "simSoloPetClips": len(sim_solo_pet),
            "sceneReadyPairs": sum(1 for r in interactions if r["sceneReady"]),
            "dog2dogPairs": sum(1 for r in interactions if r["prefix"] == "al2al"),
        },
        "allSpecies": all_species_counts,
        "interactions": interactions,
        "sequences": sequences,
        "dogReactSolo": solo_pet_clips,
        "dogObjectClips": object_pet_clips,
        "simSoloPetClips": sim_solo_pet,
    }

    out_path = REPO_ROOT / "public/animations/sims4/pet_interactions.json"
    out_path.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    elapsed = time.monotonic() - t0
    print(f"[pet-interactions] {out_path} ({out_path.stat().st_size / 1024:.1f} Ko en {elapsed:.2f}s)")
    print(f"  stats: {payload['stats']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
