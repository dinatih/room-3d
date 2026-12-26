#!/usr/bin/env python3
"""
export_cmu_to_aurig.py — Convert the 26 curated CMU SMPL-H .npz clips directly
to Sims 4 auRig (.aurig.glb) in pure Python (no Blender required), with
XZ centering and FK toe grounding at Y=0.

Usage:
  python3 scripts/sims4_pipeline/export_cmu_to_aurig.py
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Dict, List

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_to_aurig import (
    AuRigTemplate,
    read_smpl_npz,
    retarget_deltas_to_aurig,
    write_aurig_glb,
)
from export_yoga_to_aurig import MOYO_AURIG_SCALE, eval_aurig_fk_frames

CMU_ROOT = Path("/home/dinatih/3D Resources/animations/CMU")
OUT_DIR = ROOT_DIR / "public/animations/aurig/cmu"
MANIFEST_OUT = ROOT_DIR / "src/features/scene/animations/cmuAurigManifest.json"
TARGET_FPS = 30

CMU_CLIPS: List[Dict] = [
    {"id": "cmu-drink-bottle", "stem": "cmu_drink_bottle", "src": "13/13_07_stageii.npz", "category": "interactions", "label": "Déboucher une bouteille et boire (CMU)", "tags": ["cmu", "drink", "bottle"]},
    {"id": "cmu-drink-bottle-recap", "stem": "cmu_drink_bottle_recap", "src": "13/13_08_stageii.npz", "category": "interactions", "label": "Déboucher, boire et reboucher la bouteille (CMU)", "tags": ["cmu", "drink", "bottle"]},
    {"id": "cmu-drink-soda", "stem": "cmu_drink_soda", "src": "13/13_09_stageii.npz", "category": "interactions", "label": "Boire un soda (CMU)", "tags": ["cmu", "drink", "soda"]},
    {"id": "cmu-sit-high-stool", "stem": "cmu_sit_high_stool", "src": "13/13_01_stageii.npz", "category": "interactions", "label": "Tabouret haut : s’asseoir et se relever (CMU)", "tags": ["cmu", "sitting", "stool"]},
    {"id": "cmu-sit-high-stool-02", "stem": "cmu_sit_high_stool_02", "src": "13/13_02_stageii.npz", "category": "interactions", "label": "Tabouret haut : s’asseoir et se relever — prise 2 (CMU)", "tags": ["cmu", "sitting", "stool"]},
    {"id": "cmu-sit-high-stool-03", "stem": "cmu_sit_high_stool_03", "src": "13/13_03_stageii.npz", "category": "interactions", "label": "Tabouret haut : s’asseoir et se relever — prise 3 (CMU)", "tags": ["cmu", "sitting", "stool"]},
    {"id": "cmu-sit-stool-chin-hand", "stem": "cmu_sit_stool_chin_hand", "src": "13/13_04_stageii.npz", "category": "interactions", "label": "Tabouret bas : menton dans la main (CMU)", "tags": ["cmu", "sitting", "stool"]},
    {"id": "cmu-sit-stool-fidget", "stem": "cmu_sit_stool_fidget", "src": "13/13_05_stageii.npz", "category": "interactions", "label": "Tabouret bas : s’agiter et se relever (CMU)", "tags": ["cmu", "sitting", "stool"]},
    {"id": "cmu-sit-stool-elbow-out", "stem": "cmu_sit_stool_elbow_out", "src": "13/13_06_stageii.npz", "category": "interactions", "label": "Tabouret bas : mains au menton, coude écarté, se relever (CMU)", "tags": ["cmu", "sitting", "stool"]},
    {"id": "cmu-clean-windows-21", "stem": "cmu_clean_windows_21", "src": "13/13_21_stageii.npz", "category": "interactions", "label": "Laver les vitres — prise 21 (CMU)", "tags": ["cmu", "cleaning", "window"]},
    {"id": "cmu-clean-windows-22", "stem": "cmu_clean_windows_22", "src": "13/13_22_stageii.npz", "category": "interactions", "label": "Laver les vitres — prise 22 (CMU)", "tags": ["cmu", "cleaning", "window"]},
    {"id": "cmu-sweep-floor-alt", "stem": "cmu_sweep_floor_alt", "src": "13/13_24_stageii.npz", "category": "interactions", "label": "Balayer le sol : autre prise (CMU)", "tags": ["cmu", "cleaning", "sweep"]},
    {"id": "cmu-sweep-floor-25", "stem": "cmu_sweep_floor_25", "src": "13/13_25_stageii.npz", "category": "interactions", "label": "Balayer le sol — prise 25 (CMU)", "tags": ["cmu", "cleaning", "sweep"]},
    {"id": "cmu-climb-ladder-33", "stem": "cmu_climb_ladder_33", "src": "13/13_33_stageii.npz", "category": "interactions", "label": "Monter une échelle — prise 33 (CMU)", "tags": ["cmu", "climb", "ladder"]},
    {"id": "cmu-climb-ladder-34", "stem": "cmu_climb_ladder_34", "src": "13/13_34_stageii.npz", "category": "interactions", "label": "Monter une échelle — prise 34 (CMU)", "tags": ["cmu", "climb", "ladder"]},
    {"id": "cmu-everyday-dance-boxing-04", "stem": "cmu_everyday_dance_boxing_04", "src": "15/15_04_stageii.npz", "category": "emotes_gestures", "label": "Séquence mixte : ménage, gestes, danse et boxe — prise 4 (CMU)", "tags": ["cmu", "mixed", "dance", "boxing"]},
    {"id": "cmu-everyday-dance-boxing-05", "stem": "cmu_everyday_dance_boxing_05", "src": "15/15_05_stageii.npz", "category": "emotes_gestures", "label": "Séquence mixte : ménage, gestes, danse et boxe — prise 5 (CMU)", "tags": ["cmu", "mixed", "dance", "boxing"]},
    {"id": "vacuuming", "stem": "anim_vacuuming", "src": "79/79_77_stageii.npz", "category": "interactions", "label": "Passer l'aspirateur (CMU)", "tags": ["cmu", "cleaning", "vacuum"]},
    {"id": "vacuuming-alt", "stem": "anim_vacuuming_alt", "src": "80/80_18_stageii.npz", "category": "interactions", "label": "Passer l'aspirateur — variante (CMU)", "tags": ["cmu", "cleaning", "vacuum"]},
    {"id": "sweeping-floor", "stem": "anim_sweeping_floor", "src": "13/13_23_stageii.npz", "category": "interactions", "label": "Balayer le sol (CMU)", "tags": ["cmu", "cleaning", "sweep"]},
    {"id": "cleaning-windows", "stem": "anim_cleaning_windows", "src": "13/13_20_stageii.npz", "category": "interactions", "label": "Laver les vitres (CMU)", "tags": ["cmu", "cleaning", "window"]},
    {"id": "get-up-bed", "stem": "anim_get_up_bed", "src": "140/140_01_stageii.npz", "category": "interactions", "label": "Se relever (lit / sol) (CMU)", "tags": ["cmu", "bed", "get-up"]},
    {"id": "basketball-cmu", "stem": "anim_basketball_cmu", "src": "06/06_01_stageii.npz", "category": "sports_fitness", "label": "Basket : Jeu & Dribbles (CMU)", "tags": ["cmu", "sport", "basketball"]},
    {"id": "soccer-kick", "stem": "anim_soccer_kick", "src": "10/10_01_stageii.npz", "category": "sports_fitness", "label": "Football : Frappe au but (CMU)", "tags": ["cmu", "sport", "soccer"]},
    {"id": "multi-actor-martial-arts-combat", "stem": "anim_duo_martial_arts", "src": "60/60_01_stageii.npz", "category": "combat", "label": "Combat d’arts martiaux multi-acteurs (CMU)", "tags": ["cmu", "combat", "martial-arts"]},
    {"id": "multi-actor-martial-arts-combat-b", "stem": "anim_duo_martial_arts_b", "src": "60/60_02_stageii.npz", "category": "combat", "label": "Combat d’arts martiaux multi-acteurs — prise 2 (CMU)", "tags": ["cmu", "combat", "martial-arts"]},
]


def main() -> None:
    tpl = AuRigTemplate()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    results: List[Dict] = []
    t0 = time.time()

    for idx, entry in enumerate(CMU_CLIPS, start=1):
        src_path = CMU_ROOT / entry["src"]
        if not src_path.exists():
            raise FileNotFoundError(f"Missing CMU source: {src_path}")
        out_path = OUT_DIR / f"{entry['stem']}.aurig.glb"

        times, hips, deltas = read_smpl_npz(
            src_path,
            tpl,
            target_fps=TARGET_FPS,
            translation_scale=MOYO_AURIG_SCALE,
            z_up_override=True,
            ground_to_floor=False,
        )
        n = len(times)
        tr, rot = retarget_deltas_to_aurig(tpl, times, hips, deltas)

        # Center initial XZ at (0, 0) and ground lowest FK toe to Y=0.
        r0 = tr[tpl.root_bind_idx][0]
        l_toe = tpl.name_to_idx["b__L_Toe__"]
        r_toe = tpl.name_to_idx["b__R_Toe__"]
        wp = eval_aurig_fk_frames(tpl, tr, rot, n)
        min_y = min(min(w[l_toe][1], w[r_toe][1]) for w in wp)
        tr[tpl.root_bind_idx] = [(x - r0[0], y - min_y, z - r0[2]) for x, y, z in tr[tpl.root_bind_idx]]

        write_aurig_glb(out_path, entry["id"], tpl, times, tr, rot)
        dur = round(times[-1] if times else 0.0, 3)
        results.append({
            "id": entry["id"],
            "category": entry["category"],
            "path": f"animations/aurig/cmu/{entry['stem']}.aurig.glb",
            "label": entry["label"],
            "tags": entry["tags"],
            "duration": dur,
        })
        print(f"[{idx}/{len(CMU_CLIPS)}] {entry['stem']} ({n}f, {dur:.2f}s)", flush=True)

    lines = ["["]
    for i, item in enumerate(results):
        suffix = "," if i < len(results) - 1 else ""
        lines.append("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
    lines.append("]")
    MANIFEST_OUT.write_text("\n".join(lines) + "\n")
    print(f"Done! Wrote {MANIFEST_OUT} ({len(results)} clips) in {time.time() - t0:.1f}s.", flush=True)


if __name__ == "__main__":
    main()
