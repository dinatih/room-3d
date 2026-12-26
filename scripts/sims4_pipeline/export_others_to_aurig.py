#!/usr/bin/env python3
"""
export_others_to_aurig.py — Export the 6 "Autres" animations directly from
their raw source rigs (Nitro/Inyeong, Sophia, Valby, Zoe, and High Five A/B)
to Sims 4 auRig (.aurig.glb) via Blender CLI, with XZ centering and FK toe
grounding at Y=0.

Usage:
  blender --background -noaudio --python-exit-code 1 --python scripts/sims4_pipeline/export_others_to_aurig.py --
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Dict, List, Tuple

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

LARA_SRC = Path("/home/dinatih/3D Resources/humans/lara_croft")
OUT_DIR = ROOT_DIR / "public/animations/aurig/others"
MANIFEST_OUT = ROOT_DIR / "src/features/scene/animations/othersAurigManifest.json"
GIT_OTHERS_REF = "97483605~1:public/animations/others"
TARGET_FPS = 30

# Explicit bone maps: canonical bone -> source bone name (or regex-free exact substring prefix)
NITRO_MAP = {
    "Hips": "Pelvis_06",
    "Spine": "Spine1_07",
    "Spine1": "Spine2_08",
    "Spine2": "Spine3_09",
    "Neck": "Neck_010",
    "Head": "Head_011",
    "LeftShoulder": "LeftClavicle_0134",
    "LeftArm": "LeftUpArm_1_0248",
    "LeftForeArm": "LeftElbow_0136",
    "LeftHand": "E_LeftHand_01_0158",
    "RightShoulder": "RightClavicle_0251",
    "RightArm": "RightUpArm_1_0277",
    "RightForeArm": "RightElbow_0253",
    "RightHand": "E_RightHand_01_0276",
    "LeftUpLeg": "LeftThigh_0281",
    "LeftLeg": "LeftKnee_0262",
    "LeftFoot": "LeftFoot_0282",
    "LeftToeBase": "LeftToe_0283",
    "RightUpLeg": "RightThigh_0284",
    "RightLeg": "RightKnee_0285",
    "RightFoot": "RightFoot_0286",
    "RightToeBase": "RightToe_0287",
}

SOPHIA_MAP = {
    "Hips": "root_hips_010",
    "Spine": "spine_lower_011",
    "Spine1": "spine_middle_012",
    "Spine2": "spine_upper_013",
    "Neck": "head_neck_lower_042",
    "Head": "head_neck_upper_044",
    "LeftShoulder": "arm_left_shoulder_1_014",
    "LeftArm": "arm_left_shoulder_2_015",
    "LeftForeArm": "arm_left_elbow_018",
    "LeftHand": "arm_left_wrist_021",
    "RightShoulder": "arm_right_shoulder_1_0472",
    "RightArm": "arm_right_shoulder_2_0473",
    "RightForeArm": "arm_right_elbow_0476",
    "RightHand": "arm_right_wrist_0479",
    "LeftUpLeg": "leg_left_thigh_0562",
    "LeftLeg": "leg_left_knee_0565",
    "LeftFoot": "leg_left_ankle_0568",
    "LeftToeBase": "leg_left_toes_0569",
    "RightUpLeg": "leg_right_thigh_0571",
    "RightLeg": "leg_right_knee_0574",
    "RightFoot": "leg_right_ankle_0577",
    "RightToeBase": "leg_right_toes_0578",
}

VALBY_MAP = {
    "Hips": "Bip001_Pelvis_014",
    "Spine": "Bip001_Spine_015",
    "Spine1": "Bip001_Spine1_016",
    "Spine2": "Bip001_Spine3_018",
    "Neck": "Bip001_Neck_019",
    "Head": "Bip001_Head_020",
    "LeftShoulder": "Bip001_L_Clavicle_061",
    "LeftArm": "Bip001_L_UpperArm_062",
    "LeftForeArm": "Bip001_L_Forearm_063",
    "LeftHand": "Bip001_L_Hand_064",
    "RightShoulder": "Bip001_R_Clavicle_0156",
    "RightArm": "Bip001_R_UpperArm_0157",
    "RightForeArm": "Bip001_R_Forearm_0158",
    "RightHand": "Bip001_R_Hand_0159",
    "LeftUpLeg": "Bip001_L_Thigh_0439",
    "LeftLeg": "Bip001_L_Calf_0440",
    "LeftFoot": "Bip001_L_Foot_0441",
    "LeftToeBase": "Bip001_L_Toe0_0442",
    "RightUpLeg": "Bip001_R_Thigh_0579",
    "RightLeg": "Bip001_R_Calf_0580",
    "RightFoot": "Bip001_R_Foot_0581",
    "RightToeBase": "Bip001_R_Toe0_0582",
}

ZOE_MAP = {
    "Hips": "CC_Base_Hip_04",
    "Spine": "CC_Base_Waist_035",
    "Spine1": "CC_Base_Spine01_036",
    "Spine2": "CC_Base_Spine02_037",
    "Head": "CC_Base_Head_040",
    "LeftShoulder": "CC_Base_L_Clavicle_051",
    "LeftArm": "CC_Base_L_Upperarm_052",
    "LeftForeArm": "CC_Base_L_Forearm_053",
    "LeftHand": "CC_Base_L_Hand_057",
    "RightShoulder": "CC_Base_R_Clavicle_079",
    "RightArm": "CC_Base_R_Upperarm_080",
    "RightForeArm": "CC_Base_R_Forearm_081",
    "RightHand": "CC_Base_R_Hand_085",
    "LeftUpLeg": "CC_Base_L_Thigh_06",
    "LeftLeg": "CC_Base_L_Calf_07",
    "LeftFoot": "CC_Base_L_Foot_08",
    "LeftToeBase": "CC_Base_L_ToeBase_010",
    "RightUpLeg": "CC_Base_R_Thigh_020",
    "RightLeg": "CC_Base_R_Calf_021",
    "RightFoot": "CC_Base_R_Foot_023",
    "RightToeBase": "CC_Base_R_ToeBase_024",
}

JOBS = [
    {
        "id": "inyeong-nitro-intro",
        "stem": "anim_inyeong_nitro_intro",
        "src": str(LARA_SRC / "nitro_anim_inyeong.glb"),
        "category": "emotes_gestures",
        "label": "Inyeong Nitro Signature Intro",
        "tags": ["signature", "inyeong", "nitro", "intro", "others"],
        "map": NITRO_MAP,
    },
    {
        "id": "sophia-victory-dance",
        "stem": "anim_sophia_victory_dance",
        "src": str(LARA_SRC / "sophia_doll_victory_dance-anim.glb"),
        "category": "dances",
        "label": "Sophia Victory Dance",
        "tags": ["signature", "sophia", "dance", "victory", "others"],
        "map": SOPHIA_MAP,
    },
    {
        "id": "valby-signature",
        "stem": "anim_valby_signature",
        "src": str(LARA_SRC / "valby_nano_body_suit.glb"),
        "category": "emotes_gestures",
        "label": "Valby Signature Emote & Pose",
        "tags": ["signature", "valby", "intro", "pose", "others"],
        "map": VALBY_MAP,
    },
    {
        "id": "zoe-intro",
        "stem": "anim_zoe_intro",
        "src": str(LARA_SRC / "zoe_nudetable_red_anim.glb"),
        "category": "emotes_gestures",
        "label": "Zoe Signature Pose & Motion",
        "tags": ["signature", "zoe", "intro", "pose", "others"],
        "map": ZOE_MAP,
    },
]


def _convert_custom(job: Dict, tpl: AuRigTemplate) -> Dict:
    import bpy
    from mathutils import Quaternion

    src_path = Path(job["src"])
    if not src_path.exists():
        raise FileNotFoundError(f"Missing source: {src_path}")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src_path))
    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not armatures:
        raise RuntimeError(f"No armature in {src_path}")
    # Pick the armature containing Hips bone
    hips_name = job["map"]["Hips"]
    arm = next((o for o in armatures if hips_name in o.data.bones), armatures[0])
    canon_to_src = {k: v for k, v in job["map"].items() if v in arm.data.bones}
    if "Hips" not in canon_to_src:
        raise RuntimeError(f"Hips bone {hips_name} not found in {src_path}")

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

    # Auto A-pose -> T-pose alignment
    src_a_to_t = {"L": Q_IDENTITY, "R": Q_IDENTITY}
    for side, ua, fa, target_vec in (
        ("L", "LeftArm", "LeftForeArm", (1.0, 0.0, 0.0)),
        ("R", "RightArm", "RightForeArm", (-1.0, 0.0, 0.0)),
    ):
        if ua in rest_wp and fa in rest_wp:
            arm_dir = vsub(rest_wp[fa], rest_wp[ua])
            ln = max(1e-6, math.sqrt(sum(c * c for c in arm_dir)))
            if arm_dir[1] / ln < -0.1:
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

    src_hips_rest_y = rest_wp["Hips"][1]
    hips_scale = tpl.hips_rest_y / src_hips_rest_y if src_hips_rest_y > 0.2 else 1.0

    scene = bpy.context.scene
    fps_src = scene.render.fps / max(1e-6, scene.render.fps_base)
    act = arm.animation_data.action if arm.animation_data else None
    f_start, f_end = act.frame_range if act is not None else (scene.frame_start, scene.frame_end)
    duration = max(0.0, (int(round(f_end)) - int(round(f_start))) / fps_src)
    n_out = max(2, int(round(duration * TARGET_FPS)) + 1)
    times = [i * (1.0 / TARGET_FPS) for i in range(n_out)]

    hips_positions: List[Tuple[float, float, float]] = []
    deltas_per_frame: List[Dict[str, Tuple[float, float, float, float]]] = []
    for t in times:
        sf = min(float(f_end), max(float(f_start), f_start + t * fps_src))
        scene.frame_set(int(math.floor(sf)), subframe=sf - math.floor(sf))
        dmap: Dict[str, Tuple[float, float, float, float]] = {}
        for canon, src_b in canon_to_src.items():
            m_world = arm.matrix_world @ arm.pose.bones[src_b].matrix
            dmap[canon] = qnorm(qmul(to_yup_quat(m_world.to_quaternion()), tpose_wr_inv[canon]))
            if canon == "Hips":
                hp = to_yup_pos(m_world.to_translation())
                hips_positions.append((hp[0] * hips_scale, hp[1] * hips_scale, hp[2] * hips_scale))
        deltas_per_frame.append(dmap)

    tr, rot = retarget_deltas_to_aurig(tpl, times, hips_positions, deltas_per_frame)
    r0 = tr[tpl.root_bind_idx][0]
    l_toe = tpl.name_to_idx["b__L_Toe__"]
    r_toe = tpl.name_to_idx["b__R_Toe__"]
    wp = eval_aurig_fk_frames(tpl, tr, rot, len(times))
    min_y = min(min(w[l_toe][1], w[r_toe][1]) for w in wp)
    tr[tpl.root_bind_idx] = [(x - r0[0], y - min_y, z - r0[2]) for x, y, z in tr[tpl.root_bind_idx]]

    out_path = OUT_DIR / f"{job['stem']}.aurig.glb"
    write_aurig_glb(out_path, job["id"], tpl, times, tr, rot)
    dur = round(times[-1] if times else 0.0, 3)
    print(f"OK {job['id']}: {len(times)}f {dur:.2f}s mapped={len(canon_to_src)}", flush=True)
    return {
        "id": job["id"],
        "category": job["category"],
        "path": f"animations/aurig/others/{job['stem']}.aurig.glb",
        "label": job["label"],
        "tags": job["tags"],
        "duration": dur,
    }


def main() -> None:
    from export_to_aurig import read_blender_armature

    tpl = AuRigTemplate()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    results: List[Dict] = []

    for job in JOBS:
        results.append(_convert_custom(job, tpl))

    # High Five A & B from Mixamo-rigged GLBs in git history
    with tempfile.TemporaryDirectory(prefix="others_hf_") as tmp:
        for cid, stem, label in (
            ("high-five-a", "anim_high_five_a", "High Five A"),
            ("high-five-b", "anim_high_five_b", "High Five B"),
        ):
            src_path = Path(tmp) / f"{stem}.glb"
            src_path.write_bytes(subprocess.check_output(["git", "show", f"{GIT_OTHERS_REF}/{stem}.glb"], cwd=ROOT_DIR))
            times, hips, deltas = read_blender_armature(src_path, tpl, target_fps=TARGET_FPS)
            tr, rot = retarget_deltas_to_aurig(tpl, times, hips, deltas)
            r0 = tr[tpl.root_bind_idx][0]
            l_toe = tpl.name_to_idx["b__L_Toe__"]
            r_toe = tpl.name_to_idx["b__R_Toe__"]
            wp = eval_aurig_fk_frames(tpl, tr, rot, len(times))
            min_y = min(min(w[l_toe][1], w[r_toe][1]) for w in wp)
            tr[tpl.root_bind_idx] = [(x - r0[0], y - min_y, z - r0[2]) for x, y, z in tr[tpl.root_bind_idx]]
            out_path = OUT_DIR / f"{stem}.aurig.glb"
            write_aurig_glb(out_path, cid, tpl, times, tr, rot)
            dur = round(times[-1] if times else 0.0, 3)
            print(f"OK {cid}: {len(times)}f {dur:.2f}s", flush=True)
            results.append({
                "id": cid,
                "category": "emotes_gestures",
                "path": f"animations/aurig/others/{stem}.aurig.glb",
                "label": label,
                "tags": ["emotes", "gesture", "multi-actor", "high-five", "others"],
                "duration": dur,
            })

    lines = ["["]
    for i, item in enumerate(results):
        suffix = "," if i < len(results) - 1 else ""
        lines.append("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + suffix)
    lines.append("]")
    MANIFEST_OUT.write_text("\n".join(lines) + "\n")
    print(f"Done! Wrote {MANIFEST_OUT} ({len(results)} clips).", flush=True)


if __name__ == "__main__":
    main()
