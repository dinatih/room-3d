#!/usr/bin/env python3
"""
run_sims4_pipeline.py — End-to-end native Linux pipeline:
  1. Auto-detect The Sims 4 Steam install & extract auRig + curated adult CLIPs
  2. Convert extracted RIG + CLIPs via Blender CLI into public/models/sims4_reference_animations.glb

Usage:
  python3 scripts/sims4_pipeline/run_sims4_pipeline.py
  python3 scripts/sims4_pipeline/run_sims4_pipeline.py --sims4-dir "/path/to/The Sims 4" --split-clips public/animations/sims4
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent


def main() -> int:
    p = argparse.ArgumentParser(description="Run full Sims 4 DBPF2 -> Blender CLI -> GLB pipeline.")
    p.add_argument("--sims4-dir", default=None, help="Chemin explicite vers The Sims 4")
    p.add_argument("--filter", default=None, help="Regex personnalisée pour filtrer les CLIPs")
    p.add_argument("--max-clips", type=int, default=20, help="Nombre max de CLIPs avec --filter")
    p.add_argument("--work-dir", default=None, help="Dossier intermédiaire (temporaire par défaut)")
    p.add_argument("--output", default=str(REPO_ROOT / "public/models/sims4_reference_animations.glb"), help="GLB de sortie")
    p.add_argument("--split-clips", default=None, help="Exporter aussi des GLB séparés dans ce dossier")
    p.add_argument("--render-preview", default=None, help="Rendre un aperçu PNG de vérification")
    p.add_argument("--yes", action="store_true", help="Confirmer une extraction > 500 Mo")
    args = p.parse_args()

    blender_bin = shutil.which("blender")
    if not blender_bin:
        print("[sims4-pipeline] Erreur : `blender` introuvable dans le PATH.", file=sys.stderr)
        return 2

    temp_ctx = tempfile.TemporaryDirectory(prefix="sims4_extract_") if not args.work_dir else None
    work_dir = Path(temp_ctx.name) if temp_ctx else Path(args.work_dir).resolve()

    try:
        extract_cmd = [
            sys.executable,
            str(SCRIPT_DIR / "extract_sims4_assets.py"),
            "--out",
            str(work_dir),
            "--max-clips",
            str(args.max_clips),
        ]
        if args.sims4_dir:
            extract_cmd.extend(["--sims4-dir", args.sims4_dir])
        if args.filter:
            extract_cmd.extend(["--filter", args.filter])
        if args.yes:
            extract_cmd.append("--yes")

        print(f"[sims4-pipeline] Étape 1/2 : Extraction DBPF2 -> {work_dir}")
        r1 = subprocess.run(extract_cmd, check=False)
        if r1.returncode != 0:
            return r1.returncode

        convert_cmd = [
            blender_bin,
            "--background",
            "--python-exit-code",
            "1",
            "--python",
            str(SCRIPT_DIR / "convert_sims4_to_glb.py"),
            "--",
            "--input",
            str(work_dir),
            "--output",
            str(Path(args.output).resolve()),
        ]
        if args.split_clips:
            convert_cmd.extend(["--split-clips", str(Path(args.split_clips).resolve())])
        if args.render_preview:
            convert_cmd.extend(["--render-preview", str(Path(args.render_preview).resolve())])

        print(f"[sims4-pipeline] Étape 2/3 : Conversion Blender CLI -> {args.output}")
        r2 = subprocess.run(convert_cmd, check=False)
        if r2.returncode != 0:
            return r2.returncode

        mixamo_cmd = [
            sys.executable,
            str(SCRIPT_DIR / "export_sims4_mixamo_clips.py"),
            "--input",
            str(work_dir),
            "--out-dir",
            str(REPO_ROOT / "public/animations/sims4"),
            "--manifest-ts",
            str(REPO_ROOT / "src/features/scene/animations/sims4Manifest.ts"),
        ]
        print("[sims4-pipeline] Étape 3/3 : Export retargeté Mixamo (public/animations/sims4/ + sims4Manifest.ts)")
        r3 = subprocess.run(mixamo_cmd, check=False)
        return r3.returncode
    finally:
        if temp_ctx is not None:
            temp_ctx.cleanup()


if __name__ == "__main__":
    raise SystemExit(main())
