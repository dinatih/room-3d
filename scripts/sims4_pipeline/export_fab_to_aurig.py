#!/usr/bin/env python3
"""
export_fab_to_aurig.py — Convert all 321 Fab / ActorCore animations directly
from their raw FBX sources in `/home/dinatih/3D Resources/fab.com/` to
Sims 4 auRig (.aurig.glb) via Blender CLI (without passing through lara-native).

Usage:
  blender --background -noaudio --python-exit-code 1 --python scripts/sims4_pipeline/export_fab_to_aurig.py
"""

from __future__ import annotations

import argparse
import json
import math
import re
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_sims4_mixamo_clips import q_from_unit_vectors, qinv, qmul, qnorm, vsub
from export_to_aurig import (
    Q_IDENTITY,
    AuRigTemplate,
    retarget_deltas_to_aurig,
    write_aurig_glb,
)
from export_yoga_to_aurig import eval_aurig_fk_frames

FAB_DIR = Path("/home/dinatih/3D Resources/fab.com")
OUT_DIR = ROOT_DIR / "public/animations/aurig/fab"
MANIFEST_OUT = ROOT_DIR / "src/features/scene/animations/fabAurigManifest.json"
REPORT_REF = "d931a914~1:scripts/fab-import-report.json"
OLD_MANIFEST_REF = "d892cdbc~1:src/features/scene/animations/fabManifest.ts"
TARGET_FPS = 30


def _fab_bone_map(arm) -> Dict[str, str]:
    """Resolve canonical bone name -> source armature bone name for all Fab packs."""
    original_names = set(arm.data.bones.keys())
    names = {name.split(":")[-1] for name in original_names}
    mapping: Dict[str, Optional[str]] = {}
    if "CC_Base_Hip" in names:
        mapping = dict(
            Hips="CC_Base_Hip",
            Spine="CC_Base_Waist",
            Spine1="CC_Base_Spine01",
            Spine2="CC_Base_Spine02",
            Neck="CC_Base_NeckTwist02",
            Head="CC_Base_Head",
        )
        for side, short in [("Left", "L"), ("Right", "R")]:
            for target, source in [
                ("Shoulder", "Clavicle"), ("Arm", "Upperarm"), ("ForeArm", "Forearm"),
                ("Hand", "Hand"), ("UpLeg", "Thigh"), ("Leg", "Calf"),
                ("Foot", "Foot"), ("ToeBase", "ToeBase"),
            ]:
                mapping[side + target] = f"CC_Base_{short}_{source}"
            for finger in ["Thumb", "Index", "Middle", "Ring", "Pinky"]:
                for segment in range(1, 4):
                    source = "Mid" if finger == "Middle" else finger
                    mapping[f"{side}Hand{finger}{segment}"] = f"CC_Base_{short}_{source}{segment}"
    elif "pelvis" in names:
        spine_count = max(int(n.split("_")[1]) for n in names if re.fullmatch(r"spine_\d+", n))
        mapping = dict(
            Hips="pelvis",
            Spine="spine_01",
            Spine1="spine_02",
            Spine2=f"spine_{spine_count:02}",
            Neck="neck_02" if "neck_02" in names else "neck_01",
            Head="head",
        )
        for side, short in [("Left", "l"), ("Right", "r")]:
            for target, source in [
                ("Shoulder", "clavicle"), ("Arm", "upperarm"), ("ForeArm", "lowerarm"),
                ("Hand", "hand"), ("UpLeg", "thigh"), ("Leg", "calf"),
                ("Foot", "foot"), ("ToeBase", "ball"),
            ]:
                mapping[side + target] = f"{source}_{short}"
            for finger in ["Thumb", "Index", "Middle", "Ring", "Pinky"]:
                for segment in range(1, 4):
                    mapping[f"{side}Hand{finger}{segment}"] = f"{finger.lower()}_{segment:02}_{short}"
    else:
        two_spines = "Chest" in names and "Spine" in names and "Spine1" not in names
        motifect = "LeftShin" in names
        mapping = dict(
            Hips=None if motifect else "Hips",
            Spine="Spine1" if motifect else "Spine",
            Spine1="Spine2" if motifect else "Spine1",
            Spine2="Chest" if motifect or two_spines else ("Spine3" if "Spine3" in names else "Spine2"),
            Neck="Neck2" if motifect else ("Neck1" if "Neck1" in names else "Neck"),
            Head="Head",
        )
        for side in ["Left", "Right"]:
            for target in ["Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase"]:
                source = (
                    "Leg" if motifect and target == "UpLeg"
                    else "Shin" if motifect and target == "Leg"
                    else "Toes" if "LeftToes" in names and target == "ToeBase"
                    else target
                )
                mapping[side + target] = side + source
            for finger in ["Thumb", "Index", "Middle", "Ring", "Pinky"]:
                for segment in range(1, 4):
                    mapping[f"{side}Hand{finger}{segment}"] = f"{side}Hand{finger}{segment}"
    if "Chest" in names and "Spine" in names and "Spine1" not in names:
        mapping.pop("Spine1", None)
    spelling = {name.split(":")[-1].lower(): name for name in original_names}
    resolved: Dict[str, str] = {}
    for target, source in mapping.items():
        if source is None:
            continue
        actual = spelling.get(source.lower())
        if actual:
            resolved[target] = actual
    return resolved


def _read_fab_fbx(fbx_path: Path, tpl: AuRigTemplate, target_fps: int = TARGET_FPS):
    import bpy
    from mathutils import Quaternion

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(fbx_path))

    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not armatures:
        raise RuntimeError(f"No armature in {fbx_path}")
    arm = max(armatures, key=lambda o: len(o.data.bones))
    canon_to_src = _fab_bone_map(arm)
    has_hips = "Hips" in canon_to_src

    q_z2y = Quaternion((1.0, 0.0, 0.0), -math.pi / 2.0)

    def to_yup_pos(vec) -> Tuple[float, float, float]:
        return (float(vec.x), float(vec.z), float(-vec.y))

    def to_yup_quat(q_bl) -> Tuple[float, float, float, float]:
        q = (q_z2y @ q_bl).normalized()
        return (float(q.x), float(q.y), float(q.z), float(q.w))

    rest_world_mat = {
        canon: arm.matrix_world @ arm.data.bones[src_b].matrix_local
        for canon, src_b in canon_to_src.items()
    }
    rest_wp = {c: to_yup_pos(m.to_translation()) for c, m in rest_world_mat.items()}
    rest_wr = {c: to_yup_quat(m.to_quaternion()) for c, m in rest_world_mat.items()}

    # Auto A-pose -> T-pose alignment if source arms point downward
    src_a_to_t = {"L": Q_IDENTITY, "R": Q_IDENTITY}
    for side, ua, fa, target_vec in (
        ("L", "LeftArm", "LeftForeArm", (1.0, 0.0, 0.0)),
        ("R", "RightArm", "RightForeArm", (-1.0, 0.0, 0.0)),
    ):
        if ua in rest_wp and fa in rest_wp:
            arm_dir = vsub(rest_wp[fa], rest_wp[ua])
            length = max(1e-6, math.sqrt(sum(c * c for c in arm_dir)))
            if arm_dir[1] / length < -0.1:
                src_a_to_t[side] = q_from_unit_vectors(arm_dir, target_vec)

    tpose_wr: Dict[str, Tuple[float, float, float, float]] = {}
    for canon, q in rest_wr.items():
        if canon.startswith("Left") and canon not in ("LeftShoulder", "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase"):
            tpose_wr[canon] = qnorm(qmul(src_a_to_t["L"], q))
        elif canon.startswith("Right") and canon not in ("RightShoulder", "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase"):
            tpose_wr[canon] = qnorm(qmul(src_a_to_t["R"], q))
        else:
            tpose_wr[canon] = q
    tpose_wr_inv = {c: qinv(q) for c, q in tpose_wr.items()}

    if has_hips:
        src_hips_rest_y = rest_wp["Hips"][1]
    elif "LeftUpLeg" in rest_wp and "RightUpLeg" in rest_wp:
        src_hips_rest_y = 0.5 * (rest_wp["LeftUpLeg"][1] + rest_wp["RightUpLeg"][1])
    else:
        src_hips_rest_y = tpl.hips_rest_y
    hips_scale = tpl.hips_rest_y / src_hips_rest_y if src_hips_rest_y > 0.2 else 1.0

    scene = bpy.context.scene
    fps_src = scene.render.fps / max(1e-6, scene.render.fps_base)
    act = arm.animation_data.action if arm.animation_data else None
    f_start, f_end = act.frame_range if act is not None else (scene.frame_start, scene.frame_end)
    duration = max(0.0, (int(round(f_end)) - int(round(f_start))) / fps_src)
    n_out = max(2, int(round(duration * target_fps)) + 1)
    times = [i * (1.0 / target_fps) for i in range(n_out)]

    hips_positions: List[Tuple[float, float, float]] = []
    deltas_per_frame: List[Dict[str, Tuple[float, float, float, float]]] = []

    for t in times:
        src_frame_f = min(float(f_end), max(float(f_start), f_start + t * fps_src))
        scene.frame_set(int(math.floor(src_frame_f)), subframe=src_frame_f - math.floor(src_frame_f))

        dmap: Dict[str, Tuple[float, float, float, float]] = {}
        for canon, src_b in canon_to_src.items():
            m_world = arm.matrix_world @ arm.pose.bones[src_b].matrix
            q_anim = to_yup_quat(m_world.to_quaternion())
            dmap[canon] = qnorm(qmul(q_anim, tpose_wr_inv[canon]))

        if has_hips:
            m_h = arm.matrix_world @ arm.pose.bones[canon_to_src["Hips"]].matrix
            hp = to_yup_pos(m_h.to_translation())
            hips_positions.append((hp[0] * hips_scale, hp[1] * hips_scale, hp[2] * hips_scale))
        elif "LeftUpLeg" in canon_to_src and "RightUpLeg" in canon_to_src:
            pl = to_yup_pos((arm.matrix_world @ arm.pose.bones[canon_to_src["LeftUpLeg"]].matrix).to_translation())
            pr = to_yup_pos((arm.matrix_world @ arm.pose.bones[canon_to_src["RightUpLeg"]].matrix).to_translation())
            hp = (0.5 * (pl[0] + pr[0]), 0.5 * (pl[1] + pr[1]), 0.5 * (pl[2] + pr[2]))
            hips_positions.append((hp[0] * hips_scale, hp[1] * hips_scale, hp[2] * hips_scale))
            dmap["Hips"] = Q_IDENTITY
        else:
            hips_positions.append((0.0, tpl.hips_rest_y, 0.0))
            dmap["Hips"] = Q_IDENTITY

        deltas_per_frame.append(dmap)

    return times, hips_positions, deltas_per_frame


def _load_old_manifest_meta() -> Dict[str, Dict]:
    raw_ts = subprocess.check_output(["git", "show", OLD_MANIFEST_REF], cwd=ROOT_DIR, text=True)
    idx = raw_ts.index("= [")
    json_str = raw_ts[idx + 2:].strip().rstrip(";")
    items = json.loads(json_str)
    return {item["id"]: item for item in items}


def _resolve_fbx(source_name: str, entry_file: str, zip_cache: Dict[str, zipfile.ZipFile], tmp_dir: Path) -> Path:
    src_path = FAB_DIR / source_name
    if src_path.suffix.lower() == ".fbx":
        if not src_path.exists():
            raise FileNotFoundError(f"Missing FBX source: {src_path}")
        return src_path

    if src_path.suffix.lower() == ".zip":
        zf = zip_cache.get(source_name)
        if zf is None:
            zf = zipfile.ZipFile(src_path, "r")
            zip_cache[source_name] = zf
        names = zf.namelist()
        # Match by full relative path inside zip, or trailing path after top folder, or basename
        rel_after_top = entry_file.split("/", 1)[1] if "/" in entry_file else entry_file
        target = None
        for candidate in (entry_file, rel_after_top):
            for n in names:
                if n == candidate or n.endswith("/" + candidate):
                    target = n
                    break
            if target:
                break
        if target is None:
            base = Path(entry_file).name.lower()
            for n in names:
                if Path(n).name.lower() == base:
                    target = n
                    break
        if target is None:
            # Handle nested zip archives (e.g. source/AnimUE4_GettingUp_UP.zip inside anim-ue4--gettingup-up.zip)
            base = Path(entry_file).name.lower()
            for n in names:
                if n.lower().endswith(".zip"):
                    import io
                    with zipfile.ZipFile(io.BytesIO(zf.read(n))) as inner_zf:
                        for inner_n in inner_zf.namelist():
                            if Path(inner_n).name.lower() == base:
                                dest = tmp_dir / Path(source_name).stem / inner_n
                                if not dest.exists():
                                    dest.parent.mkdir(parents=True, exist_ok=True)
                                    dest.write_bytes(inner_zf.read(inner_n))
                                return dest
            raise FileNotFoundError(f"Could not find {entry_file} inside {source_name}")
        dest = tmp_dir / Path(source_name).stem / target
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(zf.read(target))
        return dest

    # Extracted directory source
    direct = FAB_DIR / entry_file
    if direct.exists():
        return direct
    raise FileNotFoundError(f"Unsupported or missing Fab source: {source_name} / {entry_file}")


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--only-missing", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args(argv)

    rep = json.loads(subprocess.check_output(["git", "show", REPORT_REF], cwd=ROOT_DIR))
    meta_map = _load_old_manifest_meta()
    entries = rep["imported"]
    if args.limit > 0:
        entries = entries[:args.limit]

    tpl = AuRigTemplate()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    zip_cache: Dict[str, zipfile.ZipFile] = {}
    results: List[Dict] = []
    errors: List[Dict] = []
    t0 = time.time()

    with tempfile.TemporaryDirectory(prefix="fab_aurig_") as tmp:
        tmp_dir = Path(tmp)
        for idx, entry in enumerate(entries, start=1):
            cid = entry["id"]
            old_path = entry["path"]  # e.g. animations/fab/combat/back-kick.glb
            parts = old_path.split("/")
            pack = parts[2]
            stem = Path(parts[-1]).stem
            rel_out = f"animations/aurig/fab/{pack}/{stem}.aurig.glb"
            out_path = ROOT_DIR / "public" / rel_out

            old_meta = meta_map.get(cid, {})
            if args.only_missing and out_path.exists():
                results.append({
                    "id": cid,
                    "category": old_meta.get("category", "emotes_gestures"),
                    "path": rel_out,
                    "label": old_meta.get("label", stem),
                    "tags": old_meta.get("tags", ["fab", f"fab-{pack}"]),
                    "duration": old_meta.get("duration", 0.0),
                })
                continue

            try:
                fbx_path = _resolve_fbx(entry["source"], entry["file"], zip_cache, tmp_dir)
                times, hips, deltas = _read_fab_fbx(fbx_path, tpl, target_fps=TARGET_FPS)
                n = len(times)
                tr, rot = retarget_deltas_to_aurig(tpl, times, hips, deltas)

                # Center initial XZ at (0, 0) and ground lowest FK toe to Y=0.
                r0 = tr[tpl.root_bind_idx][0]
                l_toe = tpl.name_to_idx["b__L_Toe__"]
                r_toe = tpl.name_to_idx["b__R_Toe__"]
                wp = eval_aurig_fk_frames(tpl, tr, rot, n)
                min_y = min(min(w[l_toe][1], w[r_toe][1]) for w in wp)
                tr[tpl.root_bind_idx] = [(x - r0[0], y - min_y, z - r0[2]) for x, y, z in tr[tpl.root_bind_idx]]

                write_aurig_glb(out_path, cid, tpl, times, tr, rot)
                dur = round(times[-1] if times else 0.0, 3)
                results.append({
                    "id": cid,
                    "category": old_meta.get("category", "emotes_gestures"),
                    "path": rel_out,
                    "label": old_meta.get("label", stem),
                    "tags": old_meta.get("tags", ["fab", f"fab-{pack}"]),
                    "duration": dur,
                })
                if idx <= 5 or idx % 25 == 0 or idx == len(entries):
                    print(f"[{idx}/{len(entries)}] {pack}/{stem} ({n}f, {dur:.2f}s) — {idx / (time.time() - t0):.1f} clip/s", flush=True)
            except Exception as exc:
                errors.append({"id": cid, "source": entry["source"], "file": entry["file"], "error": str(exc)})
                print(f"[{idx}/{len(entries)}] ERROR {cid}: {exc}", flush=True)

    for zf in zip_cache.values():
        zf.close()

    lines = ["["]
    for i, item in enumerate(results):
        suffix = "," if i < len(results) - 1 else ""
        lines.append("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
    lines.append("]")
    MANIFEST_OUT.write_text("\n".join(lines) + "\n")
    print(f"Done! Exported {len(results)}/{len(entries)} Fab clips ({len(errors)} errors) in {time.time() - t0:.1f}s.", flush=True)
    if errors:
        err_path = Path("/tmp/fab_aurig_errors.json")
        err_path.write_text(json.dumps(errors, indent=2, ensure_ascii=False) + "\n")
        print(f"Errors written to {err_path}", flush=True)


if __name__ == "__main__":
    main()
