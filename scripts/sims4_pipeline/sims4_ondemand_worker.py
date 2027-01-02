#!/usr/bin/env python3
"""
sims4_ondemand_worker.py — Persistent stdin/stdout JSON-line worker used by
Vite dev middleware (`scripts/sims4-animation-plugin.ts`) to extract and convert
any of the 23,080 Sims 4 adult animations on demand in ~5-15 ms per clip.

Supported modes:
  - "mixamo": canonical 52-bone Mixamo T-pose GLB for all room-3d characters
  - "aurig":  165-bone auRig animation-only GLB for Sims4ReferenceCharacter

Protocol (one JSON object per line on stdin -> one JSON object per line on stdout):
  Request:  {"id": 1, "clip": "a_dance_robot_x", "mode": "mixamo", "out": "/abs/path/out.glb"}
  Response: {"id": 1, "ok": true, "bytes": 123456}
"""

from __future__ import annotations

import gzip
import json
import math
import re
import os
import struct
import sys
import zlib
from pathlib import Path
from functools import lru_cache, partial
from typing import Dict, List, Optional, Sequence, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from sims4_formats import BoneTrack, COMP_NONE, COMP_ZLIB, Sims4Clip, Sims4Rig, discover_sims4_dir, fnv32, parse_clip, parse_rig, stitch_locomotion_pair
from extract_sims4_real_sim import export_custom_outfit_glb
from build_sims4_lara import export_lara_sim, read_accessories
from sims4_styles import StyleCatalog
from sims4_objects import TYPE_DST, TYPE_MLOD, build_asset_lookup, export_modl_to_glb
from sims4_asm import BED_NAME, extract_cuddle, extract_friendly_hug, load_bed_rig
from sims4_domestic import extract_domestic
from sims4_ww_props import export_ww_prop_anim, export_ww_prop_object
from export_sims4_mixamo_clips import (
    build_canonical_mixamo_rest,
    compute_s4_fk,
    qinv,
    qmul,
    qnorm,
    qrot,
    retarget_clip_to_mixamo,
    sample_quat_track,
    sample_vec_track,
    vadd,
    vnorm,
    vsub,
    write_mixamo_animation_glb,
)


def read_dbpf_blob(
    pkg_handles: Dict[str, object],
    sims4_dir: Path,
    rel_pkg: str,
    offset: int,
    file_size: int,
    compression: int,
) -> bytes:
    fh = pkg_handles.get(rel_pkg)
    if fh is None:
        fh = (sims4_dir / rel_pkg).open("rb")
        pkg_handles[rel_pkg] = fh
    fh.seek(offset)
    raw = fh.read(file_size)
    if len(raw) < file_size:
        raise IOError(f"Truncated DBPF entry in {rel_pkg} @ {offset}")
    if compression == COMP_NONE:
        return raw
    if compression == COMP_ZLIB:
        return zlib.decompress(raw)
    raise ValueError(f"Unsupported DBPF compression 0x{compression:04x} in {rel_pkg}")


def keep_initial_reference_frame(clip: Sims4Clip, rig: Sims4Rig) -> None:
    changes = clip.reference_frame_changes
    if not changes:
        return
    local_namespaces = {clip.reference_namespace}
    if not clip.reference_namespace and clip.actor_namespace:
        # A clip can start in its implicit actor frame and later name that same actor.
        local_namespaces.add(fnv32(clip.actor_namespace))
    if any(change.namespace not in local_namespaces for change in changes):
        # A change to another actor or slot needs its transform from the live scene.
        return

    root_bone = rig.bones[rig.index_by_name["b__ROOT_bind__"]]
    root = clip.tracks.get(root_bone.name_hash)
    if root is None:
        return  # Object and prop clips can have no Sim root track.

    # Keep the preview's starting placement and express each later segment in
    # the initial frame without interpolating across reference-frame boundaries.
    initial_inverse = qinv(qnorm(clip.initial_rotation))
    sorted_changes = sorted(changes, key=lambda change: change.time)
    seg_starts = [max(0, min(clip.tick_count, round(change.time / clip.tick_duration))) for change in sorted_changes]
    seg_offsets = [((0.0, 0.0, 0.0, 1.0), (0.0, 0.0, 0.0))] + [
        (
            qmul(initial_inverse, qnorm(change.rotation)),
            qrot(initial_inverse, vsub(change.position, clip.initial_position)),
        )
        for change in sorted_changes
    ]
    bounds = [0, *seg_starts, clip.tick_count]

    original_positions = sorted(root.positions)
    original_rotations = sorted(root.rotations)
    root.positions = []
    root.rotations = []
    last_pos = root_bone.pos
    last_rot = root_bone.quat
    prev_out_rot: Optional[Tuple[float, float, float, float]] = None

    for seg_idx in range(len(seg_offsets)):
        s0, s1 = bounds[seg_idx], bounds[seg_idx + 1]
        if s0 >= s1:
            continue
        offset_rotation, offset_position = seg_offsets[seg_idx]
        seg_pos = [kv for kv in original_positions if s0 <= kv[0] < s1]
        seg_rot = [kv for kv in original_rotations if s0 <= kv[0] < s1]
        for tick in range(s0, s1):
            position = (sample_vec_track(seg_pos, tick) if seg_pos else None) or last_pos
            rotation = (sample_quat_track(seg_rot, tick) if seg_rot else None) or last_rot
            last_pos = position
            last_rot = rotation
            out_pos = vadd(offset_position, qrot(offset_rotation, position))
            out_rot = qmul(offset_rotation, rotation)
            if prev_out_rot is not None:
                dot = sum(a * b for a, b in zip(prev_out_rot, out_rot))
                if dot < 0.0:
                    out_rot = (-out_rot[0], -out_rot[1], -out_rot[2], -out_rot[3])
            prev_out_rot = out_rot
            root.positions.append((tick, out_pos))
            root.rotations.append((tick, out_rot))


def write_aurig_animation_glb(out_path: Path, rig: Sims4Rig, clip: Sims4Clip) -> int:
    """
    Write a compact animation-only glTF 2.0 (.glb) targeting the 165-bone
    Sims4_auRig node names (`b__ROOT__`, `b__ROOT_bind__`, etc.).
    """
    bin_buf = bytearray()
    buffer_views: List[Dict] = []
    accessors: List[Dict] = []

    def append_bytes(raw: bytes) -> int:
        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        off = len(bin_buf)
        bin_buf.extend(raw)
        buffer_views.append({"buffer": 0, "byteOffset": off, "byteLength": len(raw)})
        return len(buffer_views) - 1

    def add_float_acc(values: Sequence[float], acc_type: str, comps: int, minmax: bool = False) -> int:
        raw = struct.pack(f"<{len(values)}f", *values)
        bv = append_bytes(raw)
        count = len(values) // comps
        acc: Dict = {"bufferView": bv, "componentType": 5126, "count": count, "type": acc_type}
        if minmax and count > 0:
            acc["min"] = [min(values[c::comps]) for c in range(comps)]
            acc["max"] = [max(values[c::comps]) for c in range(comps)]
        accessors.append(acc)
        return len(accessors) - 1

    # Nodes: 0..N-1 matching auRig hierarchy so GLTFLoader builds valid tracks
    children_of: Dict[int, List[int]] = {}
    roots: List[int] = []
    for b in rig.bones:
        if b.parent < 0:
            roots.append(b.index)
        else:
            children_of.setdefault(b.parent, []).append(b.index)

    nodes: List[Dict] = []
    for b in rig.bones:
        node: Dict = {
            "name": b.name,
            "translation": [float(b.pos[0]), float(b.pos[1]), float(b.pos[2])],
            "rotation": [float(b.quat[0]), float(b.quat[1]), float(b.quat[2]), float(b.quat[3])],
        }
        if b.index in children_of:
            node["children"] = children_of[b.index]
        nodes.append(node)

    samplers: List[Dict] = []
    channels: List[Dict] = []
    time_cache: Dict[Tuple[int, ...], int] = {}

    def get_time_acc(ticks: Sequence[int]) -> int:
        key = tuple(ticks)
        if key not in time_cache:
            times = [t * clip.tick_duration for t in ticks]
            time_cache[key] = add_float_acc(times, "SCALAR", 1, minmax=True)
        return time_cache[key]

    tick_last = max(1, clip.tick_count - 1)

    for bone_hash, tr in clip.tracks.items():
        b_idx = rig.index_by_hash.get(bone_hash)
        if b_idx is None:
            continue

        if tr.positions:
            pos_keys = sorted(tr.positions, key=lambda x: x[0])
            ticks = [t for t, _ in pos_keys]
            vals = [v for _, v in pos_keys]
            if ticks[-1] < tick_last:
                ticks.append(tick_last)
                vals.append(vals[-1])
            t_acc = get_time_acc(ticks)
            v_flat = [float(c) for v in vals for c in v]
            v_acc = add_float_acc(v_flat, "VEC3", 3)
            samplers.append({"input": t_acc, "interpolation": "LINEAR", "output": v_acc})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": b_idx, "path": "translation"}})

        if tr.rotations:
            rot_keys = sorted(tr.rotations, key=lambda x: x[0])
            ticks = [t for t, _ in rot_keys]
            vals = [q for _, q in rot_keys]
            if ticks[-1] < tick_last:
                ticks.append(tick_last)
                vals.append(vals[-1])
            # Ensure hemisphere continuity along track
            for k in range(1, len(vals)):
                pa, pb = vals[k - 1], vals[k]
                if pa[0] * pb[0] + pa[1] * pb[1] + pa[2] * pb[2] + pa[3] * pb[3] < 0.0:
                    vals[k] = (-pb[0], -pb[1], -pb[2], -pb[3])
            t_acc = get_time_acc(ticks)
            q_flat = [float(c) for q in vals for c in q]
            q_acc = add_float_acc(q_flat, "VEC4", 4)
            samplers.append({"input": t_acc, "interpolation": "LINEAR", "output": q_acc})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": b_idx, "path": "rotation"}})

    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)

    gltf_json = {
        "asset": {"version": "2.0", "generator": "room-3d Sims4 auRig on-demand"},
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": roots}],
        "nodes": nodes,
        "animations": [{"name": clip.name, "channels": channels, "samplers": samplers}],
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }
    json_bytes = json.dumps(gltf_json, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    header = struct.pack("<4sII", b"glTF", 2, total_len)
    json_chunk = struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
    bin_chunk = struct.pack("<I4s", len(bin_buf), b"BIN\x00") + bytes(bin_buf)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(".glb.tmp")
    tmp_path.write_bytes(header + json_chunk + bin_chunk)
    os.replace(tmp_path, out_path)
    return total_len


def _fnv32_exact(text: str) -> int:
    h = 0x811C9DC5
    for b in text.encode("ascii", errors="ignore"):
        h = ((h * 0x01000193) & 0xFFFFFFFF) ^ b
    return h


def _sample_scalar_at_tick0(keys: Sequence[Tuple[int, float]]) -> float:
    if not keys:
        return 0.0
    return float(min(keys, key=lambda kv: kv[0])[1])


def _vcross(a: Tuple[float, float, float], b: Tuple[float, float, float]) -> Tuple[float, float, float]:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _mat3_to_quat(
    c0: Tuple[float, float, float],
    c1: Tuple[float, float, float],
    c2: Tuple[float, float, float],
) -> Tuple[float, float, float, float]:
    m00, m10, m20 = c0
    m01, m11, m21 = c1
    m02, m12, m22 = c2
    tr = m00 + m11 + m22
    if tr > 0.0:
        s = 0.5 / math.sqrt(tr + 1.0)
        return qnorm(((m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s))
    if m00 > m11 and m00 > m22:
        s = 2.0 * math.sqrt(1.0 + m00 - m11 - m22)
        return qnorm((0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s))
    if m11 > m22:
        s = 2.0 * math.sqrt(1.0 + m11 - m00 - m22)
        return qnorm(((m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s))
    s = 2.0 * math.sqrt(1.0 + m22 - m00 - m11)
    return qnorm(((m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s))


def _palm_frame(
    wrist: Tuple[float, float, float],
    index: Tuple[float, float, float],
    middle: Tuple[float, float, float],
    pinky: Tuple[float, float, float],
) -> Tuple[float, float, float, float]:
    forward = vnorm(vsub(middle, wrist))
    across = vsub(index, pinky)
    normal = vnorm(_vcross(across, forward))
    across = _vcross(forward, normal)
    return _mat3_to_quat(across, forward, normal)


_PROP_ATTACH_BONES = ("b__R_Stigmata", "b__L_Stigmata", "b__R_Prop__", "b__L_Prop__")
_LEFT_DEFAULT_PROP_CATS = frozenset({"guitar", "violin", "archery", "dirtydishes"})
_SECONDARY_SUBPROP_CHILDS = frozenset({"utensil", "fork", "violinbow", "toolarrow", "0x6a34d8b6", "0x3c219f36", "0x0acf82e4"})
_CLEANING_PROP_CATS = frozenset({"spraybottle", "bottlespray", "sponge", "vacuumstanding", "mop"})
_DRONA_LOCKER_CLIPS = ("a2o_storageLockers_open_x", "a2o_storageLockers_close_x")
# Compare normalized grip channels within one quantization step of the CLIP codecs.
_GRIP_POSITION_PRECISION = 1 / 1023
_GRIP_ROTATION_PRECISION = 1 / 4095


def _is_track_non_rest(rig: Sims4Rig, clip: Sims4Clip, bone_name: str) -> bool:
    bi = rig.index_by_name.get(bone_name)
    if bi is None:
        return False
    b = rig.bones[bi]
    tr = clip.tracks.get(b.name_hash)
    if tr is None:
        return False
    for _, p in tr.positions:
        if any(abs(a - r) > 1e-3 for a, r in zip(p, b.pos)):
            return True
    for _, q in tr.rotations:
        if abs(sum(a * r for a, r in zip(q, b.quat))) < 0.9999:
            return True
    return False


def _hand_parent_events(rig: Sims4Rig, clip: Sims4Clip):
    ns_lookup: Dict[int, str] = {}
    for ns in ("x", "y", *clip.explicit_namespaces):
        ns_lookup[fnv32(ns)] = ns
        ns_lookup[_fnv32_exact(ns)] = ns

    actor_hashes = {fnv32("x"), fnv32("y"), _fnv32_exact("x"), _fnv32_exact("y")}
    for t, child_h, parent_h, bone_h in clip.parent_events:
        bone_name = rig.name_by_hash.get(bone_h)
        if bone_name in _PROP_ATTACH_BONES and parent_h in actor_hashes:
            yield t, ns_lookup.get(child_h) or f"0x{child_h:08x}", ns_lookup[parent_h], bone_name


def _prop_grip_pose(rig: Sims4Rig, clip: Sims4Clip, bone_name: str, tick: float):
    bone = rig.bones[rig.index_by_name[bone_name]]
    track = clip.tracks.get(bone.name_hash)
    if not track or not track.positions or not track.rotations:
        return None
    return sample_vec_track(track.positions, tick), sample_quat_track(track.rotations, tick)


def _same_prop_grip(first, second) -> bool:
    pos_a, rot_a = first
    pos_b, rot_b = second
    sign = -1 if sum(a * b for a, b in zip(rot_a, rot_b)) < 0 else 1
    return (
        all(abs(a - b) <= _GRIP_POSITION_PRECISION for a, b in zip(pos_a, pos_b))
        and all(abs(a - sign * b) <= _GRIP_ROTATION_PRECISION for a, b in zip(rot_a, rot_b))
    )


def _bowl_placement(rig: Sims4Rig, clip: Sims4Clip, grips) -> dict | None:
    # At-surface meals target the food slot. The animated hand may be holding a utensil.
    table_targets = [
        (weight, tick, ik) for ik in clip.ik_assignments
        if ik.namespace == "surface" and ik.bone == "_ctnm_eat_" and ik.positions and ik.rotations
        for tick, weight in ik.weights if weight > 0.5
    ]
    if table_targets:
        _, tick, ik = max(table_targets, key=lambda target: target[0])
        wp, wr = _sample_clip_fk(rig, clip, tick)
        hand = rig.index_by_name[("b__L_Hand__", "b__R_Hand__")[ik.chain]]
        rot = qnorm(qmul(wr[hand], qinv(sample_quat_track(ik.rotations, tick))))
        pos = vsub(wp[hand], qrot(rot, sample_vec_track(ik.positions, tick)))
        return {"kind": "table", "anchor": {"pos": pos, "rot": rot}}

    bowl_names = {"carryobject", "bowl", "mixingbowl", "consumable"}
    aliases = {hash_ns(name) for name in ("carryObject", "bowl", "mixingBowl", "consumable") for hash_ns in (fnv32, _fnv32_exact)}
    release_time = next((t for t, child, parent, target in clip.parent_events if child in aliases and not parent and not target), None)
    hand_events = list(_hand_parent_events(rig, clip))
    attachment = next((event for event in hand_events if event[1].lower() in bowl_names), None)
    if attachment:
        pickup_time, _, _, bone = attachment
    else:
        occupied = {event[3] for event in hand_events}
        candidates = [
            bone for bone in ("b__R_Stigmata", "b__L_Stigmata")
            if bone not in occupied and _is_track_non_rest(rig, clip, bone)
        ]
        matches = [
            bone for bone in candidates
            if (pose := _prop_grip_pose(rig, clip, bone, 0))
            and any(_same_prop_grip(pose, grip) for grip in grips)
        ]
        # A utensil parent event also identifies the other hand as the only available prop bone.
        if not matches and (occupied or release_time is not None):
            matches = candidates
        if len(matches) != 1:
            return None
        bone, = matches
        pickup_time = 0

    result = {"kind": "hand", "bone": bone}
    if pickup_time > 0 or release_time is not None:
        pickup = release_time is None
        time = pickup_time if pickup else release_time
        transition = {"time": round(time, 4), "pickup": pickup}
        if "_inventory_" not in clip.name:
            wp, wr = _sample_clip_fk(rig, clip, round(time / clip.tick_duration))
            index = rig.index_by_name[bone]
            transition["anchor"] = {"pos": wp[index], "rot": wr[index]}
        result["transition"] = transition
    return result


def _drona_grip(rig: Sims4Rig, clip: Sims4Clip, tick: int, side: str):
    positions, _ = _sample_clip_fk(rig, clip, tick)
    thumb = positions[rig.index_by_name[f"b__{side}_Thumb1__"]]
    fingers = positions[rig.index_by_name[f"b__{side}_Mid0__"]]
    return tuple((a + b) / 2 for a, b in zip(thumb, fingers))


_QY180 = (0.0, 1.0, 0.0, 0.0)


def _mirror_quat_x(q: Tuple[float, float, float, float]) -> Tuple[float, float, float, float]:
    return (q[0], -q[1], -q[2], q[3])


def _mirror_clip_x(name: str, source: Sims4Clip, rig: Sims4Rig) -> Sims4Clip:
    """Mirror an auRig clip across the YZ plane (X -> -X) without negative scale."""
    def swap_side(bone_name: str) -> str:
        if "_L_" in bone_name:
            return bone_name.replace("_L_", "_R_", 1)
        if "_R_" in bone_name:
            return bone_name.replace("_R_", "_L_", 1)
        return bone_name

    partner_idx = [rig.index_by_name.get(swap_side(b.name), i) for i, b in enumerate(rig.bones)]
    tracks = {b.name_hash: BoneTrack(b.name_hash, [], [], []) for b in rig.bones}
    for tick in range(source.tick_count):
        wp, wr = _sample_clip_fk(rig, source, tick)
        m_wp = [(-wp[j][0], wp[j][1], wp[j][2]) for j in partner_idx]
        m_wr = [
            _mirror_quat_x(wr[j]) if b.parent < 0 else qnorm(qmul(_mirror_quat_x(wr[j]), _QY180))
            for b, j in zip(rig.bones, partner_idx)
        ]
        for i, b in enumerate(rig.bones):
            if b.parent < 0:
                lp, lr = m_wp[i], m_wr[i]
            else:
                pi = qinv(m_wr[b.parent])
                lp = qrot(pi, vsub(m_wp[i], m_wp[b.parent]))
                lr = qnorm(qmul(pi, m_wr[i]))
            tr = tracks[b.name_hash]
            tr.positions.append((tick, lp))
            tr.rotations.append((tick, lr))
    return Sims4Clip(name, source.name, source.tick_duration, source.tick_count, tracks)


def _drona_locker_clip(rig: Sims4Rig, actor: Sims4Clip, door: Sims4Clip, door_bone, opening: bool):
    ik = next(ik for ik in actor.ik_assignments if ik.chain == 0 and ik.namespace == "locker" and ik.bone == door_bone.name)
    weights = sorted(ik.weights)
    reach, peak = max(weights, key=lambda key: key[1])
    release = max(tick for tick, weight in weights if weight >= peak / 2)
    if reach >= release or not ik.rotations:
        raise ValueError(f"{actor.name}: contact main gauche du casier incomplet")

    def angle(tick):
        rotation = sample_quat_track(door.tracks[door_bone.name_hash].rotations, tick)
        return 2 * math.acos(min(1, abs(sum(a * b for a, b in zip(rotation, door_bone.quat)))))

    angles = [angle(tick) for tick in range(door.tick_count)]
    wide, shut = max(angles), min(angles)
    start = angles[reach]
    stop = wide if opening else shut
    motion_end = next(
        tick for tick in range(reach + 1, door.tick_count)
        if abs(angles[tick] - stop) <= 2 * _GRIP_ROTATION_PRECISION
    )
    if abs(stop - start) <= _GRIP_ROTATION_PRECISION:
        raise ValueError(f"{door.name}: course du battant absente")

    progress = float(not opening)
    frames = []
    for tick in range(actor.tick_count):
        if tick < reach:
            weight = _sample_scalar_at_tick(weights, tick) / peak
        elif tick <= release:
            door_tick = reach + (motion_end - reach) * (tick - reach) / (release - reach)
            advance = min(1.0, max(0.0, (angle(door_tick) - start) / (stop - start)))
            progress = max(progress, advance) if opening else min(progress, 1 - advance)
            if tick == release:
                progress = float(opening)
            weight = 1.0
        else:
            weight = _sample_scalar_at_tick(weights, tick) / _sample_scalar_at_tick(weights, release)
        frames.append((round(tick * actor.tick_duration, 6), [progress, min(1.0, max(0.0, weight))]))

    # Use the grasp as the hand catches the closed door, and the press just before it lets go.
    closed_contact = reach if opening else release
    wrist = qnorm(qmul(qinv(actor.initial_rotation), sample_quat_track(ik.rotations, closed_contact)))
    wrist_r = qnorm(qmul(_mirror_quat_x(wrist), _QY180))
    return {"frames": frames, "wristRotation": wrist, "wristRotationR": wrist_r}, _drona_grip(rig, actor, reach, "L"), reach, release


def _drona_lower_clip(name, source: Sims4Clip, approach: int, slide: list):
    """Keep the original descent, hold the working pose, then retrace the planted foot path."""
    hold = len(slide) - 1
    end = approach * 2 + hold

    def channel(keys, sample):
        if not keys:
            return []
        descent = [(0, sample(keys, 0)), *((t, v) for t, v in keys if 0 < t < approach), (approach, sample(keys, approach))]
        return descent + [(end - t, v) for t, v in reversed(descent)]

    tracks = {
        key: BoneTrack(key, channel(track.positions, sample_vec_track), channel(track.rotations, sample_quat_track),
                       channel(track.scales, sample_vec_track))
        for key, track in source.tracks.items()
    }
    return Sims4Clip(name, source.name, source.tick_duration, end + 1, tracks)


def _drona_lower_frames(source, approach, frames, reach, release):
    hold = release - reach
    end = 2 * approach + hold
    reach_weights = [(i, f[1][1]) for i, f in enumerate(frames[:reach + 1])]
    # Retiming the native reach envelope to the descent keeps the band stationary until contact.
    frames_out = []
    for tick in range(end + 1):
        if tick < approach:
            pair = [frames[0][1][0], _sample_scalar_at_tick(reach_weights, tick * reach / approach)]
        elif tick <= approach + hold:
            pair = frames[reach + tick - approach][1]
        else:
            pair = [frames[-1][1][0], _sample_scalar_at_tick(reach_weights, (end - tick) * reach / approach)]
        frames_out.append((round(tick * source.tick_duration, 6), pair))
    return frames_out


def _cleaning_grips(rig: Sims4Rig, clips):
    grips = {}
    for clip in clips:
        # A handoff can use a temporary prop bone (e.g. flipping a sponge). Only
        # the last attachment is carried across the clip boundary.
        final_attachments = {
            child.lower(): bone_name for _, child, _, bone_name in _hand_parent_events(rig, clip)
            if child.lower() in _CLEANING_PROP_CATS
        }
        for category, bone_name in final_attachments.items():
            pose = _prop_grip_pose(rig, clip, bone_name, clip.tick_count - 1)
            if pose is not None:
                grips.setdefault(category, {}).setdefault(bone_name, set()).add(pose)
    return grips


def _inherited_cleaning_bones(rig: Sims4Rig, clip: Sims4Clip, categories, grips):
    authored = {child.lower() for _, child, _, _ in _hand_parent_events(rig, clip)}
    inherited = {}
    for category in sorted(categories - authored):
        # A continuation keeps the local grip transform authored in the clip that attached the prop.
        matches = []
        for bone_name, poses in grips.get(category, {}).items():
            pose = _prop_grip_pose(rig, clip, bone_name, 0)
            if pose is not None and any(_same_prop_grip(pose, known) for known in poses):
                matches.append(bone_name)
        if len(matches) != 1:
            raise ValueError(f"{clip.name}: prise de {category} indéterminée ({', '.join(matches) or 'aucune correspondance'})")
        inherited[category] = matches[0]
    return inherited


def _resolve_prop_attachment(
    rig: Sims4Rig,
    clip: Sims4Clip,
    wp: Sequence[Tuple[float, float, float]],
    wr: Sequence[Tuple[float, float, float, float]],
) -> Optional[Dict]:
    if "b__R_Stigmata" not in rig.index_by_name or "b__L_Stigmata" not in rig.index_by_name:
        return None

    parts = clip.name.split("_")
    category = parts[1].lower() if len(parts) >= 2 and parts[0].lower() == "a2o" else ""

    primary_events: List[Dict] = []
    secondary_bones: List[str] = []
    for t, child_name, parent_name, bone_name in _hand_parent_events(rig, clip):
        if child_name.lower() in _SECONDARY_SUBPROP_CHILDS and child_name.lower() != category:
            secondary_bones.append(bone_name)
            continue
        primary_events.append({
            "time": round(float(t), 4),
            "child": child_name,
            "parent": parent_name,
            "bone": bone_name,
        })
    primary_events.sort(key=lambda ev: ev["time"])

    if primary_events:
        chosen_bone = primary_events[0]["bone"]
    elif secondary_bones:
        occupied = set(secondary_bones)
        if "b__R_Stigmata" in occupied and "b__L_Stigmata" not in occupied and _is_track_non_rest(rig, clip, "b__L_Stigmata"):
            chosen_bone = "b__L_Stigmata"
        elif "b__L_Stigmata" in occupied and "b__R_Stigmata" not in occupied and _is_track_non_rest(rig, clip, "b__R_Stigmata"):
            chosen_bone = "b__R_Stigmata"
        else:
            chosen_bone = "b__L_Stigmata" if category in _LEFT_DEFAULT_PROP_CATS else "b__R_Stigmata"
    else:
        r_active = _is_track_non_rest(rig, clip, "b__R_Stigmata")
        l_active = _is_track_non_rest(rig, clip, "b__L_Stigmata")
        if l_active and not r_active:
            chosen_bone = "b__L_Stigmata"
        elif r_active and not l_active:
            chosen_bone = "b__R_Stigmata"
        else:
            chosen_bone = "b__L_Stigmata" if category in _LEFT_DEFAULT_PROP_CATS else "b__R_Stigmata"

    palm_offsets: Dict[str, Dict[str, List[float]]] = {}
    for side, (hand_n, idx_n, mid_n, pnk_n, stig_n) in (
        ("R", ("b__R_Hand__", "b__R_Index0__", "b__R_Mid0__", "b__R_Pinky0__", "b__R_Stigmata")),
        ("L", ("b__L_Hand__", "b__L_Index0__", "b__L_Mid0__", "b__L_Pinky0__", "b__L_Stigmata")),
    ):
        if all(n in rig.index_by_name for n in (hand_n, idx_n, mid_n, pnk_n, stig_n)):
            hi = rig.index_by_name[hand_n]
            si = rig.index_by_name[stig_n]
            pq = _palm_frame(
                wp[hi],
                wp[rig.index_by_name[idx_n]],
                wp[rig.index_by_name[mid_n]],
                wp[rig.index_by_name[pnk_n]],
            )
            pq_inv = qinv(pq)
            pos_local = qrot(pq_inv, vsub(wp[si], wp[hi]))
            rot_local = qnorm(qmul(pq_inv, wr[si]))
            palm_offsets[side] = {
                "pos": [round(float(v), 5) for v in pos_local],
                "rot": [round(float(v), 5) for v in rot_local],
            }

    ns_lookup: Dict[int, str] = {}
    for ns in ("x", "y", *clip.explicit_namespaces):
        ns_lookup[fnv32(ns)] = ns
        ns_lookup[_fnv32_exact(ns)] = ns
    visibility_events = [
        {
            "time": round(float(t), 4),
            "child": ns_lookup[ns_h],
            "visible": bool(visible),
        }
        for t, ns_h, visible in sorted(clip.visibility_events, key=lambda ev: ev[0])
        if ns_h in ns_lookup
    ]

    result = {
        "bone": chosen_bone,
        "events": primary_events,
        "palmOffsets": palm_offsets,
    }
    if visibility_events:
        result["visibilityEvents"] = visibility_events
    return result


def _sample_scalar_at_tick(samples: Sequence[Tuple[int, float]], tick: int) -> float:
    if not samples:
        return 0.0
    ordered = sorted(samples)
    if tick <= ordered[0][0]:
        return float(ordered[0][1])
    if tick >= ordered[-1][0]:
        return float(ordered[-1][1])
    for i in range(1, len(ordered)):
        t1, v1 = ordered[i]
        if t1 >= tick:
            t0, v0 = ordered[i - 1]
            u = (tick - t0) / max(1, t1 - t0)
            return float(v0 + (v1 - v0) * u)
    return float(ordered[-1][1])


def _sample_clip_fk(rig: Sims4Rig, clip: Sims4Clip, tick: int):
    po: Dict[int, Tuple[float, float, float]] = {}
    ro: Dict[int, Tuple[float, float, float, float]] = {}
    for bh, tr in clip.tracks.items():
        bi = rig.index_by_hash.get(bh)
        if bi is None:
            continue
        if tr.positions:
            p0 = sample_vec_track(sorted(tr.positions), tick)
            if p0 is not None:
                po[bi] = p0
        if tr.rotations:
            r0 = sample_quat_track(sorted(tr.rotations), tick)
            if r0 is not None:
                ro[bi] = r0
    return compute_s4_fk(rig, po, ro)


def _quat_rotate(q: Sequence[float], v: Sequence[float]) -> Tuple[float, float, float]:
    qx, qy, qz, qw = q
    vx, vy, vz = v
    ix = qw * vx + qy * vz - qz * vy
    iy = qw * vy + qz * vx - qx * vz
    iz = qw * vz + qx * vy - qy * vx
    iw = -qx * vx - qy * vy - qz * vz
    return (
        ix * qw + iw * -qx + iy * -qz - iz * -qy,
        iy * qw + iw * -qy + iz * -qx - ix * -qz,
        iz * qw + iw * -qz + ix * -qy - iy * -qx,
    )


def _solve_partner_ik_transform(
    rig: Sims4Rig, clip: Sims4Clip, partner_clip: Sims4Clip
) -> Tuple[Optional[List[float]], Optional[float]]:
    """Solve partner offset and relative yaw from cross-actor hand IKs at peak weight."""
    if not clip.name.endswith(("_x", "_y")):
        return None, None
    lead_role = clip.name[-1]
    partner_role = "y" if lead_role == "x" else "x"
    hand_bones = {0: "b__L_Hand__", 1: "b__R_Hand__"}
    constraints: List[Tuple[Tuple[float, float, float], Tuple[float, float, float], float]] = []
    fk_cache: Dict[Tuple[int, int], Tuple] = {}

    def get_fk(which: int, c: Sims4Clip, tick: int):
        key = (which, tick)
        if key not in fk_cache:
            fk_cache[key] = _sample_clip_fk(rig, c, tick)
        return fk_cache[key]

    for src_is_lead, src_clip, tgt_clip, tgt_role in (
        (True, clip, partner_clip, partner_role),
        (False, partner_clip, clip, lead_role),
    ):
        for ik in src_clip.ik_assignments:
            if ik.namespace != tgt_role or ik.chain not in hand_bones:
                continue
            if not ik.weights or not ik.positions or ik.bone not in rig.index_by_name:
                continue
            best_tick, best_w = max(ik.weights, key=lambda pair: pair[1])
            if best_w <= 0.5:
                continue
            p_ik = sample_vec_track(sorted(ik.positions), best_tick)
            if p_ik is None:
                continue
            wp_src, _ = get_fk(0 if src_is_lead else 1, src_clip, best_tick)
            wp_tgt, wr_tgt = get_fk(1 if src_is_lead else 0, tgt_clip, best_tick)
            hb_idx = rig.index_by_name[hand_bones[ik.chain]]
            tb_idx = rig.index_by_name[ik.bone]
            rot_p = _quat_rotate(wr_tgt[tb_idx], p_ik)
            tgt_pt = (wp_tgt[tb_idx][0] + rot_p[0], wp_tgt[tb_idx][1] + rot_p[1], wp_tgt[tb_idx][2] + rot_p[2])
            hand_pt = wp_src[hb_idx]
            if src_is_lead:
                constraints.append((hand_pt, tgt_pt, best_w))
            else:
                constraints.append((tgt_pt, hand_pt, best_w))
    if not constraints:
        return _solve_massage_chair_foot_hand_transform(rig, clip, partner_clip, lead_role, get_fk)
    tw = sum(w for _, _, w in constraints)
    mean_a = tuple(sum(a[i] * w for a, _, w in constraints) / tw for i in range(3))
    mean_b = tuple(sum(b[i] * w for _, b, w in constraints) / tw for i in range(3))
    cos_sum = sum(w * ((a[0] - mean_a[0]) * (b[0] - mean_b[0]) + (a[2] - mean_a[2]) * (b[2] - mean_b[2])) for a, b, w in constraints)
    sin_sum = sum(w * ((a[0] - mean_a[0]) * (b[2] - mean_b[2]) - (a[2] - mean_a[2]) * (b[0] - mean_b[0])) for a, b, w in constraints)
    has_rot = cos_sum * cos_sum + sin_sum * sin_sum > 1e-8
    yaw = math.atan2(sin_sum, cos_sum) if has_rot else 0.0
    cy, sy = math.cos(yaw), math.sin(yaw)
    rot_b = (mean_b[0] * cy + mean_b[2] * sy, mean_b[1], -mean_b[0] * sy + mean_b[2] * cy)
    offset = [round(mean_a[i] - rot_b[i], 5) for i in range(3)]
    return offset, (round(yaw, 5) if has_rot else None)


def _solve_massage_chair_foot_hand_transform(
    rig: Sims4Rig,
    clip: Sims4Clip,
    partner_clip: Sims4Clip,
    lead_role: str,
    get_fk,
) -> Tuple[Optional[List[float]], Optional[float]]:
    """Align facing massageChair foot/pedicure pairs via the raised foot and therapist hands."""
    if not clip.name.startswith("a2a_massageChair_"):
        return None, None
    x_idx, y_idx = (0, 1) if lead_role == "x" else (1, 0)
    x_clip, y_clip = (clip, partner_clip) if lead_role == "x" else (partner_clip, clip)
    if any(abs(v) > 1e-4 for v in x_clip.initial_position) or any(abs(v) > 1e-4 for v in y_clip.initial_position):
        return None, None
    wp_x, _ = get_fk(x_idx, x_clip, 0)
    wp_y, _ = get_fk(y_idx, y_clip, 0)
    lf = wp_x[rig.index_by_name["b__L_Foot__"]]
    lt = wp_x[rig.index_by_name["b__L_Toe__"]]
    rf = wp_x[rig.index_by_name["b__R_Foot__"]]
    rt = wp_x[rig.index_by_name["b__R_Toe__"]]
    if abs(lf[1] - rf[1]) <= 0.05:
        return None, None
    foot_a, foot_b = (lf, lt) if lf[1] > rf[1] else (rf, rt)
    lm = wp_y[rig.index_by_name["b__L_Mid0__"]]
    rm = wp_y[rig.index_by_name["b__R_Mid0__"]]
    # Both actors face each other along Z (yaw = pi): rot_y(p, pi) = (-p.x, p.y, -p.z).
    # Aligning the raised foot/toe midpoint with the palm-knuckle midpoint in XZ keeps both grounded at Y=0.
    foot_mid = ((foot_a[0] + foot_b[0]) * 0.5, (foot_a[2] + foot_b[2]) * 0.5)
    hand_mid = ((lm[0] + rm[0]) * 0.5, (lm[2] + rm[2]) * 0.5)
    return [round(foot_mid[0] + hand_mid[0], 5), 0.0, round(foot_mid[1] + hand_mid[1], 5)], round(math.pi, 5)


def write_clip_placement_json(
    out_path: Path,
    rig: Sims4Rig,
    clip: Sims4Clip,
    object_clip: Optional[str] = None,
    actor_subroots: Optional[Dict[str, int]] = None,
    clip_subroots: Optional[Dict[str, Dict[str, int]]] = None,
    partner_ik_offset: Optional[List[float]] = None,
    inherited_bones: Optional[Dict[str, str]] = None,
    partner_ik_yaw: Optional[float] = None,
    bowl_grips: Optional[tuple] = None,
    drona: Optional[dict] = None,
) -> int:
    """Write native Sims 4 placement metadata (CLIP header + tick-0 FK/IK) for comparison alignment."""
    wp, wr = _sample_clip_fk(rig, clip, 0)

    rb_idx = rig.index_by_name["b__ROOT_bind__"]
    ref_name = next(
        (ns for ns in clip.explicit_namespaces if _fnv32_exact(ns) == clip.reference_namespace or fnv32(ns) == clip.reference_namespace),
        None,
    )

    best_root_ik = None
    best_root_w = 0.5
    hand_iks = []
    actor_iks = []
    hand_bone_names = {0: "b__L_Hand__", 1: "b__R_Hand__"}
    for ik in clip.ik_assignments:
        if not ik.weights or not ik.positions or not ik.rotations:
            continue
        w0 = _sample_scalar_at_tick0(ik.weights)
        if w0 <= 0.0:
            continue
        p0 = sample_vec_track(sorted(ik.positions), 0)
        r0 = sample_quat_track(sorted(ik.rotations), 0)
        if p0 is None or r0 is None:
            continue
        if ik.namespace in ("x", "y"):
            if ik.chain in hand_bone_names:
                hb_idx = rig.index_by_name[hand_bone_names[ik.chain]]
                actor_iks.append({
                    "chain": ik.chain,
                    "namespace": ik.namespace,
                    "bone": ik.bone,
                    "weight": round(w0, 4),
                    "frame": "start",
                    "pos": [round(float(v), 5) for v in p0],
                    "rot": [round(float(v), 5) for v in r0],
                    "simHandPos": [round(float(v), 5) for v in wp[hb_idx]],
                })
            continue
        if w0 <= 0.5:
            continue
        if ik.chain == 4 and w0 >= best_root_w:
            best_root_w = w0
            best_root_ik = {
                "namespace": ik.namespace,
                "bone": ik.bone,
                "weight": round(w0, 4),
                "pos": [round(float(v), 5) for v in p0],
                "rot": [round(float(v), 5) for v in r0],
            }
        elif ik.chain in hand_bone_names:
            hb_idx = rig.index_by_name[hand_bone_names[ik.chain]]
            hand_iks.append({
                "chain": ik.chain,
                "namespace": ik.namespace,
                "bone": ik.bone,
                "weight": round(w0, 4),
                "pos": [round(float(v), 5) for v in p0],
                "rot": [round(float(v), 5) for v in r0],
                "simHandPos": [round(float(v), 5) for v in wp[hb_idx]],
                "simHandRot": [round(float(v), 5) for v in wr[hb_idx]],
            })

    actor_bone_pose = None
    actor_bone_pose_end = None
    if clip.name.startswith("a2a_"):
        actor_bone_pose = {
            bone.name: {
                "pos": [round(float(v), 5) for v in wp[i]],
                "rot": [round(float(v), 5) for v in wr[i]],
            }
            for i, bone in enumerate(rig.bones)
            if "target_slot" in bone.name.lower()
        }
        end_tick = max(0, clip.tick_count - 1)
        if end_tick > 0:
            wp_end, wr_end = _sample_clip_fk(rig, clip, end_tick)
            actor_bone_pose_end = {
                bone.name: {
                    "pos": [round(float(v), 5) for v in wp_end[i]],
                    "rot": [round(float(v), 5) for v in wr_end[i]],
                }
                for i, bone in enumerate(rig.bones)
                if "target_slot" in bone.name.lower()
            }
            if not actor_iks:
                for ik in clip.ik_assignments:
                    if ik.namespace not in ("x", "y") or ik.chain not in hand_bone_names:
                        continue
                    if not ik.weights or not ik.positions or not ik.rotations:
                        continue
                    w_end = _sample_scalar_at_tick(ik.weights, end_tick)
                    if w_end <= 0.0:
                        continue
                    p_end = sample_vec_track(sorted(ik.positions), end_tick)
                    r_end = sample_quat_track(sorted(ik.rotations), end_tick)
                    if p_end is None or r_end is None:
                        continue
                    hb_idx = rig.index_by_name[hand_bone_names[ik.chain]]
                    actor_iks.append({
                        "chain": ik.chain,
                        "namespace": ik.namespace,
                        "bone": ik.bone,
                        "weight": round(w_end, 4),
                        "frame": "end",
                        "pos": [round(float(v), 5) for v in p_end],
                        "rot": [round(float(v), 5) for v in r_end],
                        "simHandPos": [round(float(v), 5) for v in wp_end[hb_idx]],
                    })

    subroot_bone = None
    if ref_name and (not best_root_ik or best_root_ik["bone"] == "b__ROOT__"):
        ref_key = ref_name.lower()
        sub_idx = clip_subroots.get(clip.name, {}).get(ref_key) if clip_subroots else None
        if sub_idx is None and actor_subroots:
            sub_idx = actor_subroots.get(ref_key)
        if sub_idx is not None:
            subroot_bone = f"b__subroot__{sub_idx}"

    payload = {
        "clip": clip.name,
        "referenceNamespace": clip.reference_namespace,
        "referenceName": ref_name,
        "subrootBone": subroot_bone,
        "objectClip": object_clip,
        "initialPosition": [round(float(v), 5) for v in clip.initial_position],
        "initialRotation": [round(float(v), 5) for v in clip.initial_rotation],
        "rootBindStartPos": [round(float(v), 5) for v in wp[rb_idx]],
        "rootBindStartRot": [round(float(v), 5) for v in wr[rb_idx]],
        "hasReferenceFrameChanges": bool(clip.reference_frame_changes),
        "rootIk": best_root_ik,
        "handIks": hand_iks,
        "actorIks": actor_iks,
        "actorBonePose": actor_bone_pose,
        "actorBonePoseEnd": actor_bone_pose_end,
        "partnerIkOffset": partner_ik_offset,
        "partnerIkYaw": partner_ik_yaw,
        "propAttachment": _resolve_prop_attachment(rig, clip, wp, wr),
    }
    if inherited_bones:
        payload["propAttachment"]["inheritedBones"] = inherited_bones
    if bowl_grips is not None:
        payload["bowl"] = _bowl_placement(rig, clip, bowl_grips)
    if drona is not None:
        payload["drona"] = drona
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(".json.tmp")
    tmp_path.write_bytes(raw)
    os.replace(tmp_path, out_path)
    return len(raw)


def main() -> int:
    catalog_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("public/animations/sims4/catalog.json")
    if not catalog_path.is_file():
        print(json.dumps({"fatal": f"Catalog not found: {catalog_path}"}), flush=True)
        return 2

    sims4_dir, _ = discover_sims4_dir()
    if sims4_dir is None:
        print(json.dumps({"fatal": "The Sims 4 installation not found"}), flush=True)
        return 2

    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    packages: List[str] = catalog["packages"]
    clip_lookup: Dict[str, Tuple[str, int, int, int]] = {}
    for row in catalog["clips"]:
        # [name, pIdx, cIdx, ticks, dur, pkgIdx, off, sz, comp]
        clip_lookup[row[0]] = (packages[row[5]], row[6], row[7], row[8])

    pkg_handles: Dict[str, object] = {}
    rig_meta = catalog["rig"]
    rig_bytes = read_dbpf_blob(
        pkg_handles,
        sims4_dir,
        rig_meta["pkg"],
        rig_meta["offset"],
        rig_meta["fileSize"],
        rig_meta["compression"],
    )
    rig = parse_rig(rig_bytes)

    dog_rigs: Dict[str, Sims4Rig] = {}
    dog_catalog_path = catalog_path.parent / "dog_catalog.json"
    if dog_catalog_path.is_file():
        dog_catalog = json.loads(dog_catalog_path.read_text(encoding="utf-8"))
        dog_packages: List[str] = dog_catalog["packages"]
        for row in dog_catalog["clips"]:
            clip_lookup.setdefault(row[0], (dog_packages[row[5]], row[6], row[7], row[8]))
        for rname, rmeta in dog_catalog.get("rigs", {}).items():
            rbytes = read_dbpf_blob(
                pkg_handles,
                sims4_dir,
                rmeta["pkg"],
                rmeta["offset"],
                rmeta["fileSize"],
                rmeta["compression"],
            )
            dog_rigs[rname] = parse_rig(rbytes)

    def read_sim_clip(name: str) -> bytes:
        if name not in clip_lookup:
            raise KeyError(f"Unknown Sims 4 clip: {name}")
        rel_pkg, off, size, compression = clip_lookup[name]
        return read_dbpf_blob(pkg_handles, sims4_dir, rel_pkg, off, size, compression)

    @lru_cache(maxsize=1)
    def bowl_grips():
        # Eating carries the pickup grip. Checking freshness and dumping use a different local grip.
        pickup = parse_clip(read_sim_clip("a2o_bowl_carry_pickUp_high_seated_x"))
        dump = parse_clip(read_sim_clip("a2o_bowl_dumpInto_ground_x"))
        return (
            _prop_grip_pose(rig, pickup, "b__R_Stigmata", pickup.tick_count - 1),
            _prop_grip_pose(rig, dump, "b__R_Stigmata", 0),
        )

    cleaning_props_by_clip = {
        name: _CLEANING_PROP_CATS.intersection(categories)
        for name, categories in catalog.get("clipObjects", {}).items()
        if _CLEANING_PROP_CATS.intersection(categories)
    }

    @lru_cache(maxsize=1)
    def cleaning_grips():
        return _cleaning_grips(rig, (parse_clip(read_sim_clip(name), include_events=True) for name in cleaning_props_by_clip))

    local_translations, tpose_world_rot, _ = build_canonical_mixamo_rest(rig)
    bed_hips_source = "b__Pelvis__"
    bed_translations, bed_tpose_rot, _ = build_canonical_mixamo_rest(rig, bed_hips_source)

    objects_idx_path = catalog_path.parent / "objects_index.json"
    objects_index_doc: Optional[Dict] = None
    objects_revision: Optional[str] = None
    tuning_objects_idx_path = catalog_path.parent / "objects_by_tuning.json.gz"
    tuning_objects_doc: Optional[Dict] = None
    tuning_objects_revision: Optional[str] = None
    catalog_sources_path = catalog_path.parent / "catalog-sources.json.gz"
    catalog_sources_doc: Optional[Dict] = None
    catalog_sources_revision: Optional[str] = None
    object_clips_idx_path = catalog_path.parent / "object_clips_index.json"
    object_clips_data: Optional[Dict] = None
    object_clips_revision: Optional[str] = None
    object_asset_lookup: Optional[Dict[Tuple[int, int], Tuple[str, int, int, int]]] = None
    cuddle_bed_rig = None
    styles = None

    def get_objects_doc() -> Dict:
        nonlocal objects_index_doc, objects_revision
        if not objects_idx_path.is_file():
            raise FileNotFoundError(f"Objects index missing: {objects_idx_path}")
        with objects_idx_path.open(encoding="utf-8") as index_file:
            info = os.fstat(index_file.fileno())
            revision = f"{info.st_ino}-{info.st_mtime_ns}"
            if objects_index_doc is None or revision != objects_revision:
                objects_index_doc = json.load(index_file)
                objects_revision = revision
        return objects_index_doc

    def get_objects_meta() -> Dict[str, Dict]:
        return get_objects_doc().get("categories", {})

    def get_tuning_objects_meta() -> Dict[str, Dict]:
        nonlocal tuning_objects_doc, tuning_objects_revision
        if not tuning_objects_idx_path.is_file():
            return {}
        info = os.stat(tuning_objects_idx_path)
        revision = f"{info.st_ino}-{info.st_mtime_ns}"
        if tuning_objects_doc is None or revision != tuning_objects_revision:
            with gzip.open(tuning_objects_idx_path, "rt", encoding="utf-8") as gz_file:
                tuning_objects_doc = json.load(gz_file).get("objects", {})
            tuning_objects_revision = revision
        return tuning_objects_doc

    def resolve_object_meta(obj_key: str) -> Optional[Dict]:
        if obj_key.startswith("tuning-"):
            return get_tuning_objects_meta().get(obj_key.removeprefix("tuning-"))
        return get_objects_meta().get(obj_key)

    def get_catalog_sources() -> Optional[Dict]:
        nonlocal catalog_sources_doc, catalog_sources_revision
        if not catalog_sources_path.is_file():
            return None
        info = os.stat(catalog_sources_path)
        revision = f"{info.st_ino}-{info.st_mtime_ns}"
        if catalog_sources_doc is None or revision != catalog_sources_revision:
            with gzip.open(catalog_sources_path, "rt", encoding="utf-8") as gz_file:
                catalog_sources_doc = json.load(gz_file)
            catalog_sources_revision = revision
        return catalog_sources_doc

    def get_actor_subroots() -> Dict[str, int]:
        return get_objects_doc().get("actorSubroots", {})

    def get_clip_subroots() -> Dict[str, Dict[str, int]]:
        return get_objects_doc().get("clipSubroots", {})

    def get_object_clips_index() -> Optional[Dict]:
        nonlocal object_clips_data, object_clips_revision
        if not object_clips_idx_path.is_file():
            return None
        with object_clips_idx_path.open(encoding="utf-8") as index_file:
            info = os.fstat(index_file.fileno())
            revision = f"{info.st_ino}-{info.st_mtime_ns}"
            if object_clips_data is None or revision != object_clips_revision:
                raw_idx = json.load(index_file)
                by_name = {}
                for suffix_map in raw_idx.get("clipsByStem", {}).values():
                    for row in suffix_map.values():
                        by_name[row[0]] = row
                raw_idx["byName"] = by_name
                object_clips_data = raw_idx
                object_clips_revision = revision
        return object_clips_data

    def resolve_asm_object_clip(clip_name: str, ref_name: Optional[str]) -> Optional[str]:
        sources = get_catalog_sources()
        idx = get_object_clips_index()
        if not sources or not idx:
            return None
        by_name = idx.get("byName", {})
        ref_low = (ref_name or "").lower()
        candidates: List[str] = []
        fallback: List[str] = []
        for asm_id, group_idx in sources.get("asmMatches", {}).get(clip_name) or ():
            graph = sources.get("graphs", {}).get(asm_id)
            if not graph:
                continue
            groups = graph.get("groups") or ()
            if not (0 <= group_idx < len(groups)):
                continue
            for ctrl in groups[group_idx].get("controllers") or ():
                target = (ctrl.get("target") or "").lower()
                if target in ("x", "y", "carryobject"):
                    continue
                match = re.search(r"@ClipController\(clip=([^,\)]+)", ctrl.get("controller") or "")
                if not match:
                    continue
                cname = match.group(1).strip()
                if "{" in cname or cname not in by_name:
                    continue
                if ref_low and target == ref_low:
                    candidates.append(cname)
                else:
                    fallback.append(cname)
        if candidates:
            return candidates[0]
        if len(set(fallback)) == 1:
            return fallback[0]
        return None

    def resolve_companion_object_clip(clip_name: str, ref_name: Optional[str]) -> Optional[str]:
        idx = get_object_clips_index()
        if not idx:
            return None
        stem = re.sub(r"_(x|y|a|b|0|1)$", "", clip_name)
        suffix_map: Dict[str, List] = idx.get("clipsByStem", {}).get(stem)
        if suffix_map:
            cat_token = (clip_name.split("_")[1] if "_" in clip_name else "").lower()
            ref_low = (ref_name or "").lower()
            for preferred in (ref_low, cat_token):
                if not preferred:
                    continue
                for sfx, row in suffix_map.items():
                    if sfx.lower() == preferred:
                        return row[0]
            if len(suffix_map) == 1:
                return next(iter(suffix_map.values()))[0]
        return resolve_asm_object_clip(clip_name, ref_name)

    @lru_cache(maxsize=1)
    def drona_previews():
        index = get_object_clips_index()
        rm = get_objects_meta()["locker"]["rig"]
        locker = parse_rig(read_dbpf_blob(pkg_handles, sims4_dir, rm["pkg"], rm["offset"], rm["fileSize"], rm["compression"]))
        door_bone = locker.bones[locker.index_by_name["_bind_door"]]
        squat = parse_clip(read_sim_clip("a2o_book_carry_pickUp_low_x"))
        bend = parse_clip(read_sim_clip("a2o_islandConservation_cleanUp_beach_start_x"))
        high = parse_clip(read_sim_clip("a2o_pottedPlants_plantSeed_highPlus_x"))
        shoulder = rig.index_by_name["b__L_UpperArm__"]
        r_hand = rig.index_by_name["b__R_Hand__"]
        squat_bottom = min(range(squat.tick_count), key=lambda tick: _sample_clip_fk(rig, squat, tick)[0][shoulder][1])
        high_peak = max(range(high.tick_count), key=lambda tick: _sample_clip_fk(rig, high, tick)[0][r_hand][1])
        postures = {"squat": (squat, squat_bottom), "bend": (bend, bend.tick_count - 1), "high": (high, high_peak)}
        previews, assets, grips = {}, {}, []
        for clip_name, opening in zip(_DRONA_LOCKER_CLIPS, (True, False)):
            phase = "open" if opening else "close"
            actor = parse_clip(read_sim_clip(clip_name), include_ik=True, include_events=True)
            keep_initial_reference_frame(actor, rig)
            companion = resolve_companion_object_clip(clip_name, "locker")
            _, pkg_i, off, size, compression = index["byName"][companion]
            door = parse_clip(read_dbpf_blob(pkg_handles, sims4_dir, index["packages"][pkg_i], off, size, compression))
            preview, grip, reach, release = _drona_locker_clip(rig, actor, door, door_bone, opening)
            grips.append(grip)
            # True auRig bone-track mirror so right-hand stand matches the authored left-hand locker gesture.
            assets[f"drona-stand-{phase}-r"] = _mirror_clip_x(f"drona-stand-{phase}-r", actor, rig)
            profiles = {}
            for name, (source, approach) in postures.items():
                asset = f"drona-{name}-{phase}"
                frames = preview["frames"]
                lower_clip = _drona_lower_clip(asset, source, approach, frames[reach:release + 1])
                assets[asset] = lower_clip
                if name in ("squat", "high"):
                    # Native pickUp_low and plantSeed_highPlus reach with the right hand; mirror for left-hand selection.
                    assets[f"{asset}-l"] = _mirror_clip_x(f"{asset}-l", lower_clip, rig)
                else:
                    assets[f"{asset}-r"] = _mirror_clip_x(f"{asset}-r", lower_clip, rig)
                profile = {"asset": asset, "frames": _drona_lower_frames(source, approach, frames, reach, release)}
                positions, rotations = _sample_clip_fk(rig, source, approach)
                if name in ("squat", "high"):
                    # Use the authored right-hand reach plane so squat stays reachable and high clears the face.
                    profile["closedDepth"] = positions[r_hand][2]
                elif name == "bend":
                    # Keep the bent head clear of the Kallax front while remaining within arm reach.
                    head_i = rig.index_by_name["b__Head__"]
                    spine_i = rig.index_by_name["b__Spine2__"]
                    head_len = math.dist(positions[head_i], positions[spine_i])
                    head_up_z = qrot(rotations[head_i], (1.0, 0.0, 0.0))[2]
                    profile["closedDepth"] = positions[head_i][2] + head_len * head_up_z + 0.055
                profiles[name] = profile
            preview["profiles"] = profiles
            previews[clip_name] = preview
        for preview in previews.values():
            preview["gripCenter"] = [(a + b) / 2 for a, b in zip(*grips)]
        return previews, assets

    clothing_idx_path = catalog_path.parent / "clothing_worker_index.json"
    clothing_worker_index: Optional[Dict] = None
    clothing_revision = None
    read_clothing_blob = partial(read_dbpf_blob, pkg_handles, sims4_dir)

    @lru_cache(maxsize=1)
    def lara_accessories():
        return read_accessories(sims4_dir, rig)

    print(json.dumps({"ready": True, "clips": len(clip_lookup)}), flush=True)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            mode = req.get("mode", "mixamo")
            out_path = Path(req["out"]).resolve()

            if mode == "cuddle":
                nbytes = extract_cuddle(sims4_dir, pkg_handles, read_sim_clip, rig, out_path)
            elif mode == "hug":
                nbytes = extract_friendly_hug(read_sim_clip, rig, out_path)
            elif mode == "domestic":
                nbytes = extract_domestic(sims4_dir, read_sim_clip, rig, out_path)
            elif mode == "object":
                obj_key = req.get("object") or req["clip"]
                cur_objects_meta = get_objects_meta()
                if object_asset_lookup is None:
                    object_asset_lookup = build_asset_lookup(sims4_dir, (TYPE_MLOD, TYPE_DST))
                is_cuddle_bed = obj_key == "bed_cuddle"
                meta = cur_objects_meta.get("bed") if is_cuddle_bed else resolve_object_meta(obj_key)
                if meta is None:
                    raise KeyError(f"No Sims 4 object indexed for key: {obj_key}")
                if is_cuddle_bed and cuddle_bed_rig is None:
                    if meta["name"] != BED_NAME:
                        raise ValueError(f"Cuddle needs {BED_NAME}, found {meta['name']}")
                    _, cuddle_bed_rig = load_bed_rig(sims4_dir, pkg_handles)
                anchor_rig = cuddle_bed_rig if is_cuddle_bed else None
                if anchor_rig is None and meta.get("rig"):
                    rm = meta["rig"]
                    anchor_rig = parse_rig(read_dbpf_blob(
                        pkg_handles, sims4_dir, rm["pkg"], rm["offset"], rm["fileSize"], rm["compression"]
                    ))
                nbytes = export_modl_to_glb(
                    sims4_dir,
                    pkg_handles,
                    object_asset_lookup,
                    (meta["pkg"], meta["offset"], meta["fileSize"], meta["compression"]),
                    out_path,
                    rig=anchor_rig,
                    anchor_rig=anchor_rig,
                )
            elif mode == "objanim":
                obj_key = req["object"]
                obj_clip_name = req["clip"]
                meta = resolve_object_meta(obj_key)
                if meta is None or not meta.get("rig"):
                    raise KeyError(f"No Sims 4 object RIG indexed for key: {obj_key}")
                idx = get_object_clips_index()
                if not idx or obj_clip_name not in idx.get("byName", {}):
                    raise KeyError(f"Unknown Sims 4 object clip: {obj_clip_name}")
                rm = meta["rig"]
                obj_rig = parse_rig(read_dbpf_blob(
                    pkg_handles, sims4_dir, rm["pkg"], rm["offset"], rm["fileSize"], rm["compression"]
                ))
                _, pkg_i, off, sz, comp = idx["byName"][obj_clip_name]
                raw_obj_clip = read_dbpf_blob(pkg_handles, sims4_dir, idx["packages"][pkg_i], off, sz, comp)
                obj_clip_obj = parse_clip(raw_obj_clip)
                nbytes = write_aurig_animation_glb(out_path, obj_rig, obj_clip_obj)
            elif mode == "wwprop":
                guid = req["object"]
                if object_asset_lookup is None:
                    object_asset_lookup = build_asset_lookup(sims4_dir, (TYPE_MLOD, TYPE_DST))
                nbytes = export_ww_prop_object(guid, out_path, sims4_dir, pkg_handles, object_asset_lookup)
            elif mode == "wwpropanim":
                guid = req["object"]
                clip_name = req["clip"]
                nbytes = export_ww_prop_anim(guid, clip_name, out_path, write_aurig_animation_glb, sims4_dir, pkg_handles)
            elif mode in ("style-catalog", "style-thumbnail", "style-preview"):
                if styles is None:
                    styles = StyleCatalog(sims4_dir)
                if mode == "style-catalog":
                    nbytes = styles.write_catalog(out_path)
                elif mode == "style-thumbnail":
                    frame, part_id = req["clip"].split("/")
                    nbytes = styles.thumbnail(frame, part_id, out_path)
                else:
                    actor, *parts = req["clip"].split("~")
                    nbytes = styles.export(actor, parts, rig, out_path)
            elif mode == "outfit":
                outfit_spec = req.get("outfit") or req["clip"]
                with clothing_idx_path.open(encoding="utf-8") as index_file:
                    info = os.fstat(index_file.fileno())
                    revision = f"{info.st_ino}-{info.st_mtime_ns}"
                    if req.get("outfitRevision", revision) != revision:
                        raise ValueError("Le catalogue de vêtements a changé. Rechargez la page.")
                    if clothing_worker_index is None or revision != clothing_revision:
                        clothing_worker_index = json.load(index_file)
                        clothing_revision = revision
                if outfit_spec.startswith('lara_'):
                    nbytes = export_lara_sim(rig, clothing_worker_index, outfit_spec.removeprefix('lara_'),
                                             out_path, read_clothing_blob, lara_accessories, sims4_dir=sims4_dir)
                else:
                    nbytes = export_custom_outfit_glb(
                        sims4_dir, pkg_handles, clothing_worker_index, rig, outfit_spec, out_path,
                    )
            elif mode == "aurig" and re.fullmatch(r"drona-(?:stand|squat|bend|high)-(?:open|close)(?:-[lr])?", req["clip"]):
                nbytes = write_aurig_animation_glb(out_path, rig, drona_previews()[1][req["clip"]])
            else:
                clip_name = req["clip"]
                comparison = req.get("comparison", False)
                imported = re.fullmatch(r"ww-[a-f0-9]{24}", clip_name) is not None
                bake_reference_frame = comparison or (imported and mode == "aurig")
                if clip_name.startswith("walk-cycle-") and mode == "aurig":
                    source = SCRIPT_DIR.parents[1] / "src/features/sims4-comparison/sims4WalkStyles.json"
                    left, right = json.loads(source.read_text())[clip_name]["steps"]
                    clip_obj = stitch_locomotion_pair(parse_clip(read_sim_clip(left)), parse_clip(read_sim_clip(right)), clip_name)
                else:
                    if imported:
                        root = Path(__file__).resolve().parents[2]
                        raw_path = root / "sources_backup/wickedwhims/clips" / f"{clip_name}.clip"
                        raw_clip = raw_path.read_bytes()
                    else:
                        raw_clip = read_sim_clip(clip_name)
                    clip_obj = parse_clip(raw_clip, include_ik=(mode == "placement"), include_events=bake_reference_frame or mode == "placement")
                target_rig = dog_rigs["alRig"] if mode == "alrig" else rig
                if bake_reference_frame:
                    keep_initial_reference_frame(clip_obj, target_rig)

                if mode == "placement":
                    ref_name = next(
                        (ns for ns in clip_obj.explicit_namespaces if _fnv32_exact(ns) == clip_obj.reference_namespace or fnv32(ns) == clip_obj.reference_namespace),
                        None,
                    )
                    companion_obj_clip = resolve_companion_object_clip(clip_name, ref_name)
                    actor_subroots = get_actor_subroots() if objects_idx_path.is_file() else None
                    clip_subroots = get_clip_subroots() if objects_idx_path.is_file() else None
                    partner_ik_offset = None
                    partner_ik_yaw = None
                    if clip_name.startswith("a2a_") and clip_name.endswith(("_x", "_y")):
                        partner_name = clip_name[:-1] + ("y" if clip_name.endswith("_x") else "x")
                        if partner_name in clip_lookup:
                            partner_clip_obj = parse_clip(read_sim_clip(partner_name), include_ik=True)
                            partner_ik_offset, partner_ik_yaw = _solve_partner_ik_transform(target_rig, clip_obj, partner_clip_obj)
                    cleaning_props = cleaning_props_by_clip.get(clip_name)
                    inherited_bones = (
                        _inherited_cleaning_bones(target_rig, clip_obj, cleaning_props, cleaning_grips())
                        if cleaning_props else None
                    )
                    nbytes = write_clip_placement_json(
                        out_path, target_rig, clip_obj, companion_obj_clip, actor_subroots, clip_subroots, partner_ik_offset, inherited_bones, partner_ik_yaw,
                        bowl_grips=bowl_grips() if clip_name.startswith(("a2o_bowl_", "a2o_mixingBowl_carry_")) else None,
                        drona=drona_previews()[0][clip_name] if clip_name in _DRONA_LOCKER_CLIPS else None,
                    )
                elif mode in ("aurig", "alrig"):
                    nbytes = write_aurig_animation_glb(out_path, target_rig, clip_obj)
                elif mode == "mixamo":
                    if clip_name.startswith("a2a_bed_"):
                        # The bed interaction rotates the anatomical pelvis independently of ROOT_bind.
                        rest_positions = bed_translations
                        times, hips_pos, bone_rots, bone_pos = retarget_clip_to_mixamo(
                            rig, clip_obj, bed_tpose_rot, bed_hips_source
                        )
                    else:
                        rest_positions = local_translations
                        times, hips_pos, bone_rots, bone_pos = retarget_clip_to_mixamo(rig, clip_obj, tpose_world_rot)
                    tmp_path = out_path.with_suffix(".glb.tmp")
                    nbytes = write_mixamo_animation_glb(tmp_path, clip_name, rest_positions, times, hips_pos, bone_rots, bone_pos)
                    os.replace(tmp_path, out_path)
                else:
                    raise ValueError(f"Invalid mode: {mode}")

            print(json.dumps({"id": req_id, "ok": True, "bytes": nbytes}), flush=True)
        except Exception as exc:
            print(json.dumps({"id": req_id, "ok": False, "error": str(exc)}), flush=True)

    for fh in pkg_handles.values():
        fh.close()
    if styles is not None:
        styles.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
