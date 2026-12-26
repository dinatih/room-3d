#!/usr/bin/env python3
"""
export_miley_hug_to_aurig.py — Export Miley CC3 dances/hugs and Mixamo Kiss clips
directly to Sims 4 auRig (.aurig.glb) via Blender CLI, compute FK & multi_actor alignment
metrics, render solo and multi_actor contact sheets, and generate mileyHugManifest.ts.

Usage:
  blender --background -noaudio --python-exit-code 1 --python scripts/sims4_pipeline/export_miley_hug_to_aurig.py -- --all --render --write-manifest
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_to_aurig import (
    AuRigTemplate,
    read_blender_armature,
    retarget_deltas_to_aurig,
    write_aurig_glb,
)
from export_yoga_to_aurig import (
    SPIKE_DEG_THRESHOLD,
    eval_aurig_fk_frames,
    q_angle_deg,
)

CATALOG_PATH = SCRIPT_DIR / "miley_hug_catalog.json"
OUT_DIR = ROOT_DIR / "public/animations/aurig/miley"
MIXAMO_OUT_DIR = ROOT_DIR / "public/animations/aurig/mixamo"
REPORT_PATH = SCRIPT_DIR / "miley_hug_export_report.json"
MANIFEST_JSON_PATH = ROOT_DIR / "src/features/scene/animations/mileyHugManifest.json"
RENDER_DIR = Path("/tmp/miley_batches")

BODY_AURIG_NAMES = (
    "b__ROOT_bind__", "b__Spine0__", "b__Spine1__", "b__Spine2__", "b__Neck__", "b__Head__",
    "b__L_Clavicle__", "b__L_UpperArm__", "b__L_Forearm__", "b__L_Hand__",
    "b__R_Clavicle__", "b__R_UpperArm__", "b__R_Forearm__", "b__R_Hand__",
    "b__L_Thigh__", "b__L_Calf__", "b__L_Foot__", "b__L_Toe__",
    "b__R_Thigh__", "b__R_Calf__", "b__R_Foot__", "b__R_Toe__",
)


def export_clip_entry(entry: Dict, tpl: AuRigTemplate) -> Dict:
    src_path = Path(entry["source"])
    if not src_path.exists():
        raise FileNotFoundError(f"Missing source file: {src_path}")

    times, hips_pos, deltas = read_blender_armature(src_path, tpl, target_fps=30)
    trans_tracks, rot_tracks = retarget_deltas_to_aurig(tpl, times, hips_pos, deltas)

    body_indices = [tpl.name_to_idx[n] for n in BODY_AURIG_NAMES]
    remaining_jumps = 0
    max_step_deg = 0.0
    for idx in body_indices:
        seq = rot_tracks[idx]
        for f in range(1, len(seq)):
            ang = q_angle_deg(seq[f - 1], seq[f])
            if ang > max_step_deg:
                max_step_deg = ang
            if ang > SPIKE_DEG_THRESHOLD:
                remaining_jumps += 1

    l_toe = tpl.name_to_idx["b__L_Toe__"]
    r_toe = tpl.name_to_idx["b__R_Toe__"]
    l_hand = tpl.name_to_idx["b__L_Hand__"]
    r_hand = tpl.name_to_idx["b__R_Hand__"]
    head = tpl.name_to_idx["b__Head__"]

    frames_wp = eval_aurig_fk_frames(tpl, trans_tracks, rot_tracks, len(times))
    min_toe_y = min(min(wp[l_toe][1], wp[r_toe][1]) for wp in frames_wp)
    min_hand_y = min(min(wp[l_hand][1], wp[r_hand][1]) for wp in frames_wp)
    min_pelvis_y = min(wp[tpl.root_bind_idx][1] for wp in frames_wp)
    max_head_y = max(wp[head][1] for wp in frames_wp)
    start_wp = frames_wp[0][tpl.root_bind_idx]

    is_mixamo = not entry["stem"].startswith("miley_armature_")
    target_dir = MIXAMO_OUT_DIR if is_mixamo else OUT_DIR
    rel_dir = "animations/aurig/mixamo" if is_mixamo else "animations/aurig/miley"
    out_path = target_dir / f"{entry['stem']}.aurig.glb"
    nbytes = write_aurig_glb(out_path, entry["id"], tpl, times, trans_tracks, rot_tracks)

    return {
        "id": entry["id"],
        "stem": entry["stem"],
        "category": entry["category"],
        "label": entry["label"],
        "path": f"{rel_dir}/{entry['stem']}.aurig.glb",
        "tags": entry["tags"],
        **({"aliases": entry["aliases"]} if "aliases" in entry else {}),
        **({"defaultRotYOffset": entry["defaultRotYOffset"]} if "defaultRotYOffset" in entry else {}),
        "frames": len(times),
        "duration": round(times[-1], 3),
        "sizeBytes": nbytes,
        "remainingJumpsGt25": remaining_jumps,
        "maxStepDeg": round(max_step_deg, 2),
        "startPelvisPos": [round(start_wp[0], 3), round(start_wp[1], 3), round(start_wp[2], 3)],
        "minPelvisY": round(min_pelvis_y, 3),
        "minToeY": round(min_toe_y, 3),
        "minHandY": round(min_hand_y, 3),
        "maxHeadY": round(max_head_y, 3),
    }


def _load_aurig_anim(anim_glb: Path):
    data = anim_glb.read_bytes()
    jlen, = struct.unpack_from("<I", data, 12)
    g = json.loads(data[20:20 + jlen])
    b = data[20 + jlen + 8:]
    accs, bvs, nodes = g["accessors"], g["bufferViews"], g["nodes"]
    anim = g["animations"][0]

    def read_acc(aidx: int):
        a = accs[aidx]
        bv = bvs[a["bufferView"]]
        off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        comps = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
        vals = struct.unpack_from(f"<{a['count'] * comps}f", b, off)
        return [vals[k * comps:(k + 1) * comps] for k in range(a["count"])]

    n_frames = accs[anim["samplers"][0]["input"]]["count"]
    channels = []
    for ch in anim["channels"]:
        vals = read_acc(anim["samplers"][ch["sampler"]]["output"])
        channels.append((ch["target"]["node"], ch["target"]["path"], vals))
    return nodes, n_frames, channels


def _apply_aurig_frame(arm, nodes, channels, frame_idx: int) -> None:
    from mathutils import Quaternion, Vector

    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)

    for ni, path, vals in channels:
        pb = arm.pose.bones.get(nodes[ni]["name"])
        if pb is None:
            continue
        val = vals[min(frame_idx, len(vals) - 1)]
        rt = Vector(nodes[ni].get("translation", [0, 0, 0]))
        rq_xyzw = nodes[ni].get("rotation", [0, 0, 0, 1])
        rq = Quaternion((rq_xyzw[3], rq_xyzw[0], rq_xyzw[1], rq_xyzw[2]))
        if path == "translation":
            pb.location = rq.inverted() @ (Vector(val) - rt)
        else:
            ar = Quaternion((val[3], val[0], val[1], val[2]))
            pb.rotation_quaternion = rq.inverted() @ ar


def _save_strip(panel_paths: List[Path], sheet_path: Path) -> None:
    import bpy

    imgs = [bpy.data.images.load(str(p)) for p in panel_paths]
    w, h = imgs[0].size[0], imgs[0].size[1]
    sheet = bpy.data.images.new("Sheet", width=w * len(imgs), height=h)
    dst = np.zeros((h, w * len(imgs), 4), dtype=np.float32)
    for k, img in enumerate(imgs):
        arr = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))
        dst[:, k * w:(k + 1) * w, :] = arr
    sheet.pixels[:] = dst.ravel().tolist()
    sheet.filepath_raw = str(sheet_path)
    sheet.file_format = "PNG"
    sheet.save()


def render_solo_sheets(entries: List[Dict], per_sheet: int = 6) -> List[Path]:
    import bpy
    from mathutils import Vector

    sim_model = ROOT_DIR / "public/models/sims4_real_sim.glb"
    RENDER_DIR.mkdir(parents=True, exist_ok=True)
    sheets: List[Path] = []

    for b_idx in range(0, len(entries), per_sheet):
        chunk = entries[b_idx:b_idx + per_sheet]
        sheet_num = b_idx // per_sheet
        panels: List[Path] = []
        for idx, entry in enumerate(chunk):
            nodes, n_frames, channels = _load_aurig_anim(OUT_DIR / f"{entry['stem']}.aurig.glb")
            mid_f = n_frames // 2

            bpy.ops.wm.read_factory_settings(use_empty=True)
            scene = bpy.context.scene
            scene.render.engine = "BLENDER_WORKBENCH"
            scene.display.shading.light = "STUDIO"
            scene.display.shading.color_type = "MATERIAL"
            scene.render.resolution_x = 380
            scene.render.resolution_y = 380

            bpy.ops.mesh.primitive_plane_add(size=4.0, location=(0, 0, 0))
            bpy.ops.import_scene.gltf(filepath=str(sim_model))
            arm = next(o for o in bpy.context.selected_objects if o.type == "ARMATURE")
            _apply_aurig_frame(arm, nodes, channels, mid_f)
            bpy.context.view_layer.update()

            w = arm.matrix_world @ arm.pose.bones["b__ROOT_bind__"].head
            cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
            scene.collection.objects.link(cam)
            scene.camera = cam
            target = Vector((w.x, w.y, max(0.35, min(0.95, w.z * 0.85))))
            cam.location = target + Vector((1.7, -2.1, 0.75))
            cam.rotation_euler = (target - cam.location).normalized().to_track_quat("-Z", "Y").to_euler()

            p_out = RENDER_DIR / f"solo_{sheet_num:02d}_p{idx}.png"
            scene.render.filepath = str(p_out)
            bpy.ops.render.render(write_still=True)
            panels.append(p_out)

        sheet_path = RENDER_DIR / f"solo_{sheet_num:02d}.png"
        _save_strip(panels, sheet_path)
        sheets.append(sheet_path)
    return sheets


def render_multi_actor_sheets(multi_actors: List[Dict], id_to_entry: Dict[str, Dict], per_sheet: int = 5) -> Tuple[List[Path], List[Dict]]:
    import bpy
    from mathutils import Euler, Vector

    sim_model = ROOT_DIR / "public/models/sims4_real_sim.glb"
    RENDER_DIR.mkdir(parents=True, exist_ok=True)
    sheets: List[Path] = []
    metrics: List[Dict] = []

    for b_idx in range(0, len(multi_actors), per_sheet):
        chunk = multi_actors[b_idx:b_idx + per_sheet]
        sheet_num = b_idx // per_sheet
        panels: List[Path] = []
        for idx, multi_actor in enumerate(chunk):
            ea = id_to_entry[multi_actor["animA"]]
            eb = id_to_entry[multi_actor["animB"]]
            nodes_a, nf_a, ch_a = _load_aurig_anim(OUT_DIR / f"{ea['stem']}.aurig.glb")
            nodes_b, nf_b, ch_b = _load_aurig_anim(OUT_DIR / f"{eb['stem']}.aurig.glb")

            # Use 60% of duration (captures bearhug arrival & active hug/kiss)
            f_ratio = 0.60 if multi_actor["id"] == "date_bearhug" else 0.50
            fa = min(nf_a - 1, int(round((nf_a - 1) * f_ratio)))
            fb = min(nf_b - 1, int(round((nf_b - 1) * f_ratio)))

            bpy.ops.wm.read_factory_settings(use_empty=True)
            scene = bpy.context.scene
            scene.render.engine = "BLENDER_WORKBENCH"
            scene.display.shading.light = "STUDIO"
            scene.display.shading.color_type = "MATERIAL"
            scene.render.resolution_x = 420
            scene.render.resolution_y = 420

            bpy.ops.mesh.primitive_plane_add(size=8.0, location=(0, 0, 0))

            bpy.ops.import_scene.gltf(filepath=str(sim_model))
            arm_a = next(o for o in bpy.context.selected_objects if o.type == "ARMATURE")
            _apply_aurig_frame(arm_a, nodes_a, ch_a, fa)

            # Root transform for Partner B matching Three.js group position (cm->m) and rotation.y
            off = multi_actor.get("offsetB", [0, 0, 0])
            rot_b = float(multi_actor.get("rotB", 0.0))
            grp_b = bpy.data.objects.new("PartnerB_Group", None)
            scene.collection.objects.link(grp_b)
            # Three.js (x, y, z) -> Blender (x, -z, y); rotY around Three.js +Y = Blender +Z
            grp_b.location = Vector((off[0] * 0.01, -off[2] * 0.01, off[1] * 0.01))
            grp_b.rotation_euler = Euler((0.0, 0.0, rot_b), "XYZ")

            bpy.ops.import_scene.gltf(filepath=str(sim_model))
            imported_b = list(bpy.context.selected_objects)
            for obj in imported_b:
                if obj.parent is None:
                    obj.parent = grp_b
            arm_b = next(o for o in imported_b if o.type == "ARMATURE")
            _apply_aurig_frame(arm_b, nodes_b, ch_b, fb)

            bpy.context.view_layer.update()
            pa = arm_a.matrix_world @ arm_a.pose.bones["b__ROOT_bind__"].head
            pb = arm_b.matrix_world @ arm_b.pose.bones["b__ROOT_bind__"].head
            ha = arm_a.matrix_world @ arm_a.pose.bones["b__Head__"].head
            hb = arm_b.matrix_world @ arm_b.pose.bones["b__Head__"].head
            dist_pelvis = (pa - pb).length
            dist_head = (ha - hb).length
            mid = (pa + pb) * 0.5

            cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
            scene.collection.objects.link(cam)
            scene.camera = cam
            target = Vector((mid.x, mid.y, max(0.45, mid.z * 0.85)))
            cam.location = target + Vector((2.1, -2.3, 0.85))
            cam.rotation_euler = (target - cam.location).normalized().to_track_quat("-Z", "Y").to_euler()

            p_out = RENDER_DIR / f"multi_actor_{sheet_num:02d}_p{idx}.png"
            scene.render.filepath = str(p_out)
            bpy.ops.render.render(write_still=True)
            panels.append(p_out)
            metrics.append({
                "id": multi_actor["id"],
                "sampleFrameRatio": f_ratio,
                "pelvisDistM": round(dist_pelvis, 3),
                "headDistM": round(dist_head, 3),
                "pelvisA_Y_m": round(pa.z, 3),
                "pelvisB_Y_m": round(pb.z, 3),
            })

        sheet_path = RENDER_DIR / f"multi_actor_{sheet_num:02d}.png"
        _save_strip(panels, sheet_path)
        sheets.append(sheet_path)
    return sheets, metrics


def write_manifest(entries: List[Dict], report_map: Dict[str, Dict]) -> None:
    defs = []
    for entry in entries:
        rep = report_map.get(entry["id"])
        if not rep:
            continue
        item: Dict = {
            "id": entry["id"],
            "category": entry["category"],
            "path": rep["path"],
            "label": entry["label"],
            "tags": entry["tags"],
            "duration": rep["duration"],
        }
        if "aliases" in entry:
            item["aliases"] = entry["aliases"]
        if "defaultRotYOffset" in entry:
            item["defaultRotYOffset"] = entry["defaultRotYOffset"]
        defs.append(item)

    lines = ["["]
    for i, item in enumerate(defs):
        suffix = "," if i < len(defs) - 1 else ""
        lines.append("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
    lines.append("]")
    MANIFEST_JSON_PATH.write_text("\n".join(lines) + "\n")


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--batch", type=int, default=0)
    parser.add_argument("--batch-size", type=int, default=6)
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--only-missing", action="store_true")
    parser.add_argument("--render", action="store_true")
    parser.add_argument("--render-only", action="store_true")
    parser.add_argument("--write-manifest", action="store_true")
    args = parser.parse_args(argv)

    catalog = json.loads(CATALOG_PATH.read_text())
    clips: List[Dict] = catalog["clips"]
    multi_actors: List[Dict] = catalog["multiActors"]
    id_to_entry = {c["id"]: c for c in clips}

    if args.all:
        batch_clips = clips
    else:
        s = args.batch * args.batch_size
        batch_clips = clips[s:s + args.batch_size]

    if not args.render_only:
        if "bpy" not in sys.modules:
            raise RuntimeError("Exporting FBX/GLB requires Blender CLI")
        tpl = AuRigTemplate()
        report_map: Dict[str, Dict] = {}
        if REPORT_PATH.exists():
            for item in json.loads(REPORT_PATH.read_text()).get("clips", []):
                report_map[item["id"]] = item

        for idx, entry in enumerate(batch_clips, start=1):
            target_dir = MIXAMO_OUT_DIR if not entry["stem"].startswith("miley_armature_") else OUT_DIR
            out_path = target_dir / f"{entry['stem']}.aurig.glb"
            if args.only_missing and entry["id"] in report_map and out_path.exists():
                continue
            res = export_clip_entry(entry, tpl)
            report_map[res["id"]] = res
            flag = " [WARN]" if res["remainingJumpsGt25"] > 0 or res["minToeY"] < -0.05 else ""
            print(
                f"[{idx}/{len(batch_clips)}] {res['stem']}: {res['frames']}f {res['duration']:.2f}s "
                f"rem={res['remainingJumpsGt25']} maxStep={res['maxStepDeg']}° "
                f"startP={res['startPelvisPos']} minToeY={res['minToeY']} minHandY={res['minHandY']}{flag}",
                flush=True,
            )

        ordered = [report_map[c["id"]] for c in clips if c["id"] in report_map]
        REPORT_PATH.write_text(json.dumps({"clips": ordered, "multiActors": []}, indent=2, ensure_ascii=False) + "\n")

        if args.write_manifest:
            write_manifest(clips, report_map)
            print(f"Updated {MANIFEST_JSON_PATH} ({len(ordered)} clips)", flush=True)

    if args.render or args.render_only:
        if "bpy" not in sys.modules:
            raise RuntimeError("Rendering requires Blender CLI")
        solo_sheets = render_solo_sheets(batch_clips, per_sheet=6)
        multi_actor_sheets, multi_actor_metrics = render_multi_actor_sheets(multi_actors, id_to_entry, per_sheet=5)
        for m in multi_actor_metrics:
            print(f"MULTI_ACTOR {m['id']}: pelvisDist={m['pelvisDistM']}m headDist={m['headDistM']}m pA_Y={m['pelvisA_Y_m']}m pB_Y={m['pelvisB_Y_m']}m", flush=True)
        print("Solo sheets:", [str(s) for s in solo_sheets], flush=True)
        print("MultiActor sheets:", [str(s) for s in multi_actor_sheets], flush=True)
        if REPORT_PATH.exists():
            rep = json.loads(REPORT_PATH.read_text())
            rep["multiActors"] = multi_actor_metrics
            REPORT_PATH.write_text(json.dumps(rep, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
