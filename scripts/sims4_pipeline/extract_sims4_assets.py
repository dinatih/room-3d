#!/usr/bin/env python3
"""
extract_sims4_assets.py — Extract The Sims 4 adult reference RIG (0x8EAF13DE)
and curated or filtered CLIP (0x6B20C4F3) animation resources directly from
native Linux Steam `.package` DBPF 2.1 archives.

Usage examples:
  python3 scripts/sims4_pipeline/extract_sims4_assets.py --list --filter "dance|walk"
  python3 scripts/sims4_pipeline/extract_sims4_assets.py --preset essential
  python3 scripts/sims4_pipeline/extract_sims4_assets.py --filter "^a_dance_" --max-clips 15
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from sims4_formats import (
    AU_RIG_INSTANCE,
    DBPFArchive,
    DBPFEntry,
    TYPE_CLIP,
    TYPE_CLIP_HEADER,
    TYPE_RIG,
    discover_sims4_dir,
    parse_rig,
    peek_s3clip_header,
)

# Curated essential adult animations (15 clips -> 13 final animations after stitching
# walk/jog LF+RF half-stride pairs into seamless full-stride looping cycles).
ESSENTIAL_PRESET: List[Dict[str, str]] = [
    # Idle / Attente
    {"clip": "a_CAS_idle_female_01_x", "id": "idle_standing", "label": "Attente debout (CAS Idle)", "category": "idle"},
    {"clip": "a_idle_lookAround_female_x", "id": "idle_look_around", "label": "Attente — Regarder autour", "category": "idle"},
    {"clip": "a_idle_waiting_loop_4_x", "id": "idle_waiting", "label": "Attente décontractée", "category": "idle"},
    # Walk / Marche (half-step pairs stitched automatically into full cycles in Blender)
    {"clip": "a_loco_default_walk_LFoot_medium_x", "id": "walk_default_L", "label": "Marche neutre (pas G)", "category": "walk", "stitch_pair": "walk_default", "stitch_label": "Marche neutre (cycle complet)", "stitch_role": "L"},
    {"clip": "a_loco_default_walk_RFoot_medium_x", "id": "walk_default_R", "label": "Marche neutre (pas D)", "category": "walk", "stitch_pair": "walk_default", "stitch_label": "Marche neutre (cycle complet)", "stitch_role": "R"},
    {"clip": "a_loco_female_walk_LFoot_x", "id": "walk_female_L", "label": "Marche féminine (pas G)", "category": "walk", "stitch_pair": "walk_female", "stitch_label": "Marche féminine (cycle complet)", "stitch_role": "L"},
    {"clip": "a_loco_female_walk_RFoot_x", "id": "walk_female_R", "label": "Marche féminine (pas D)", "category": "walk", "stitch_pair": "walk_female", "stitch_label": "Marche féminine (cycle complet)", "stitch_role": "R"},
    # Run / Course
    {"clip": "a_loco_jog_LFoot_x", "id": "jog_default_L", "label": "Course / Jogging (pas G)", "category": "run", "stitch_pair": "jog_default", "stitch_label": "Course / Jogging (cycle complet)", "stitch_role": "L"},
    {"clip": "a_loco_jog_RFoot_x", "id": "jog_default_R", "label": "Course / Jogging (pas D)", "category": "run", "stitch_pair": "jog_default", "stitch_label": "Course / Jogging (cycle complet)", "stitch_role": "R"},
    {"clip": "a_loco_jog_female_LFoot_x", "id": "jog_female_L", "label": "Course féminine (pas G)", "category": "run", "stitch_pair": "jog_female", "stitch_label": "Course féminine (cycle complet)", "stitch_role": "L"},
    {"clip": "a_loco_jog_female_RFoot_x", "id": "jog_female_R", "label": "Course féminine (pas D)", "category": "run", "stitch_pair": "jog_female", "stitch_label": "Course féminine (cycle complet)", "stitch_role": "R"},
    # Dance / Danse
    {"clip": "a_dance_armSwing_x", "id": "dance_arm_swing", "label": "Danse — Arm Swing", "category": "dance"},
    {"clip": "a_dance_groovySnap_x", "id": "dance_groovy_snap", "label": "Danse — Groovy Snap", "category": "dance"},
    {"clip": "a_dance_stepSpin_x", "id": "dance_step_spin", "label": "Danse — Step Spin", "category": "dance"},
    {"clip": "a_dance_robot_x", "id": "dance_robot", "label": "Danse — Robot", "category": "dance"},
    # Wave / Salut
    {"clip": "a2a_friendly_NT_wave_succeed_x", "id": "wave_friendly", "label": "Salut amical (Wave)", "category": "wave"},
    {"clip": "a2a_romantic_NT_flirt_cuteWave_succeed_x", "id": "wave_cute", "label": "Petit salut de la main", "category": "wave"},
    # Talk / Discussion
    {"clip": "a2a_soc_chat_neutral_loop1_x", "id": "talk_neutral", "label": "Discussion neutre", "category": "talk"},
    {"clip": "a2a_soc_chat_happy_loop1_x", "id": "talk_happy", "label": "Discussion joyeuse", "category": "talk"},
]


def find_base_packages(sims4_dir: Path) -> List[Path]:
    """
    Return base-game Client/Simulation `.package` files ordered from lowest
    precedence (Full) to highest precedence (Delta) so Delta overrides Full.
    """
    candidates = [
        sims4_dir / "Data" / "Client" / "ClientFullBuild0.package",
        sims4_dir / "Data" / "Simulation" / "SimulationFullBuild0.package",
        sims4_dir / "Data" / "Client" / "ClientDeltaBuild0.package",
        sims4_dir / "Data" / "Simulation" / "SimulationDeltaBuild0.package",
    ]
    return [p for p in candidates if p.is_file()]


def index_packages(package_paths: List[Path]) -> Tuple[Dict[int, DBPFEntry], Dict[int, DBPFEntry], Dict[str, Tuple[int, float, int]]]:
    """
    Scan DBPF2 indices across package_paths (Delta overriding Full).
    Returns:
      - rig_by_inst: {instance_id: DBPFEntry}
      - clip_by_inst: {instance_id: DBPFEntry}
      - clip_catalog: {clip_name: (instance_id, duration_sec, tick_count)}
    """
    rig_by_inst: Dict[int, DBPFEntry] = {}
    clip_by_inst: Dict[int, DBPFEntry] = {}
    clip_hdr_by_inst: Dict[int, DBPFEntry] = {}

    for pkg_path in package_paths:
        archive = DBPFArchive(pkg_path)
        for entry in archive.entries:
            if entry.type_id == TYPE_RIG:
                rig_by_inst[entry.instance_id] = entry
            elif entry.type_id == TYPE_CLIP:
                clip_by_inst[entry.instance_id] = entry
            elif entry.type_id == TYPE_CLIP_HEADER:
                clip_hdr_by_inst[entry.instance_id] = entry

    # Read tiny CLIP_HEADER resources grouped by package for high-speed naming
    headers_by_pkg: Dict[Path, List[DBPFEntry]] = {}
    for inst, hdr_entry in clip_hdr_by_inst.items():
        if inst in clip_by_inst:
            headers_by_pkg.setdefault(hdr_entry.package_path, []).append(hdr_entry)

    clip_catalog: Dict[str, Tuple[int, float, int]] = {}
    for pkg_path, entries in headers_by_pkg.items():
        with DBPFArchive(pkg_path) as arc:
            for entry in entries:
                payload = arc.read_entry(entry)
                if not payload:
                    continue
                info = peek_s3clip_header(payload)
                if info and info.name:
                    clip_catalog[info.name] = (entry.instance_id, info.duration, info.tick_count)

    return rig_by_inst, clip_by_inst, clip_catalog


def extract_assets(args: argparse.Namespace) -> int:
    sims4_dir, status = discover_sims4_dir(args.sims4_dir)
    if sims4_dir is None:
        print(
            "[sims4] The Sims 4 introuvable dans ~/.steam/steam/steamapps/common/The Sims 4 "
            "(ni dans les bibliothèques Steam / téléchargements en cours).",
            file=sys.stderr,
        )
        print(
            "[sims4] Relancez ce script dès que le téléchargement Steam sera terminé, "
            "ou passez --sims4-dir <chemin>.",
            file=sys.stderr,
        )
        return 2

    print(f"[sims4] Dossier détecté ({status}) : {sims4_dir}")
    pkgs = find_base_packages(sims4_dir)
    if not pkgs:
        print(f"[sims4] Aucune archive .package trouvée dans {sims4_dir}/Data/Client", file=sys.stderr)
        return 2

    print(f"[sims4] Indexation de {len(pkgs)} archive(s) DBPF2 : {[p.name for p in pkgs]}")
    rig_by_inst, clip_by_inst, clip_catalog = index_packages(pkgs)
    print(f"[sims4] {len(rig_by_inst)} RIGs et {len(clip_catalog)} CLIPs nommés indexés.")

    if args.list:
        pattern = re.compile(args.filter, re.IGNORECASE) if args.filter else re.compile(r"^(a_|a2o_|a2a_)")
        matches = [
            (name, inst, dur, ticks)
            for name, (inst, dur, ticks) in clip_catalog.items()
            if pattern.search(name)
        ]
        matches.sort(key=lambda x: x[0])
        print(f"\n=== {len(matches)} CLIPs correspondants (affichage limité à {args.max_clips}) ===")
        for name, inst, dur, ticks in matches[: args.max_clips]:
            print(f"  {name:56s} inst=0x{inst:016x} ticks={ticks:3d} ({dur:.2f}s)")
        return 0

    # Select RIG (auRig adult unisex skeleton)
    rig_inst = int(args.rig_instance, 16) if args.rig_instance else AU_RIG_INSTANCE
    if rig_inst not in rig_by_inst:
        print(f"[sims4] RIG 0x{rig_inst:016x} introuvable dans les archives.", file=sys.stderr)
        return 3
    rig_entry = rig_by_inst[rig_inst]

    # Select CLIPs
    selected: List[Dict] = []
    if args.filter:
        rx = re.compile(args.filter, re.IGNORECASE)
        adult_matches = sorted(
            [
                (name, inst, dur, ticks)
                for name, (inst, dur, ticks) in clip_catalog.items()
                if name.startswith(("a_", "a2o_", "a2a_")) and rx.search(name)
            ],
            key=lambda x: x[0],
        )[: args.max_clips]
        for name, inst, dur, ticks in adult_matches:
            selected.append({
                "clip": name,
                "id": re.sub(r"[^a-zA-Z0-9]+", "_", name).strip("_").lower(),
                "label": name,
                "category": "custom",
                "instance": inst,
                "duration": round(dur, 4),
                "ticks": ticks,
            })
    else:
        for spec in ESSENTIAL_PRESET:
            cname = spec["clip"]
            if cname not in clip_catalog:
                print(f"[sims4] Avertissement : clip absent du jeu de base : {cname}", file=sys.stderr)
                continue
            inst, dur, ticks = clip_catalog[cname]
            item = dict(spec)
            item["instance"] = inst
            item["duration"] = round(dur, 4)
            item["ticks"] = ticks
            selected.append(item)

    if not selected:
        print("[sims4] Aucune animation sélectionnée.", file=sys.stderr)
        return 4

    # Safety check: verify estimated uncompressed output size <= --max-size-mb (500 MB default)
    est_bytes = rig_entry.mem_size + sum(clip_by_inst[s["instance"]].mem_size for s in selected)
    est_mb = est_bytes / (1024 * 1024)
    print(f"[sims4] Sélection : 1 RIG + {len(selected)} CLIPs (~{est_mb:.2f} Mo décompressés)")
    if est_mb > args.max_size_mb and not args.yes:
        print(
            f"[sims4] ARRÊT SÉCURITÉ : taille estimée ({est_mb:.1f} Mo) > limite ({args.max_size_mb} Mo). "
            "Relancez avec --yes pour confirmer une extraction massive.",
            file=sys.stderr,
        )
        return 5

    out_dir = Path(args.out).resolve()
    clips_dir = out_dir / "clips"
    clips_dir.mkdir(parents=True, exist_ok=True)

    # Extract RIG
    with DBPFArchive(rig_entry.package_path) as arc:
        rig_bytes = arc.read_entry(rig_entry)
    if not rig_bytes:
        print("[sims4] Échec de lecture/décompression du RIG.", file=sys.stderr)
        return 6
    rig_parsed = parse_rig(rig_bytes)
    rig_out = out_dir / f"auRig_0x{rig_inst:016x}.rig"
    rig_out.write_bytes(rig_bytes)
    print(f"[sims4] RIG extrait : {rig_out} ({len(rig_parsed.bones)} os, {len(rig_bytes)} octets)")

    # Extract CLIPs grouped by source package
    clips_by_pkg: Dict[Path, List[Dict]] = {}
    for item in selected:
        c_entry = clip_by_inst[item["instance"]]
        clips_by_pkg.setdefault(c_entry.package_path, []).append(item)

    manifest_clips: List[Dict] = []
    total_written = len(rig_bytes)
    for pkg_path, items in clips_by_pkg.items():
        with DBPFArchive(pkg_path) as arc:
            for item in items:
                c_entry = clip_by_inst[item["instance"]]
                c_bytes = arc.read_entry(c_entry)
                if not c_bytes:
                    print(f"[sims4] Échec lecture CLIP {item['clip']}", file=sys.stderr)
                    continue
                fname = f"{item['clip']}.clip"
                fpath = clips_dir / fname
                fpath.write_bytes(c_bytes)
                total_written += len(c_bytes)
                entry_meta = dict(item)
                entry_meta["instance_hex"] = f"0x{item['instance']:016x}"
                entry_meta["file"] = f"clips/{fname}"
                entry_meta["bytes"] = len(c_bytes)
                entry_meta["source_package"] = pkg_path.name
                manifest_clips.append(entry_meta)

    # Preserve preset order in manifest
    order_map = {item["clip"]: idx for idx, item in enumerate(selected)}
    manifest_clips.sort(key=lambda x: order_map.get(x["clip"], 9999))

    manifest = {
        "sims4_dir": str(sims4_dir),
        "rig": {
            "name": "auRig",
            "instance_hex": f"0x{rig_inst:016x}",
            "file": rig_out.name,
            "bone_count": len(rig_parsed.bones),
            "bytes": len(rig_bytes),
            "source_package": rig_entry.package_path.name,
        },
        "clips": manifest_clips,
        "total_bytes": total_written,
    }
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"[sims4] Extraction terminée : {len(manifest_clips)} CLIPs + 1 RIG "
        f"({total_written / 1024:.1f} Ko) -> {manifest_path}"
    )
    return 0


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Extract Sims 4 adult RIG & CLIP assets from DBPF 2.1 packages.")
    p.add_argument("--sims4-dir", default=None, help="Chemin explicite vers le dossier The Sims 4 (auto-détecté sinon)")
    p.add_argument("--out", default="scratch/sims4_extracted", help="Dossier de sortie des ressources extraites")
    p.add_argument("--list", action="store_true", help="Lister les animations disponibles sans extraire")
    p.add_argument("--filter", default=None, help="Expression régulière pour filtrer les noms de CLIP (remplace le preset)")
    p.add_argument("--max-clips", type=int, default=20, help="Nombre maximal de CLIPs à lister/extraire avec --filter")
    p.add_argument("--rig-instance", default=None, help="Instance ID hexadécimal du RIG (défaut: auRig 0xd057fcc534c1bcbb)")
    p.add_argument("--max-size-mb", type=float, default=500.0, help="Limite de sécurité en Mo avant confirmation")
    p.add_argument("--yes", action="store_true", help="Confirmer une extraction dépassant --max-size-mb")
    return p


if __name__ == "__main__":
    raise SystemExit(extract_assets(build_arg_parser().parse_args()))
