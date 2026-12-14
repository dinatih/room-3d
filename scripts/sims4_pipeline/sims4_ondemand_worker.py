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

import json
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

from sims4_formats import COMP_NONE, COMP_ZLIB, Sims4Clip, Sims4Rig, discover_sims4_dir, fnv32, parse_clip, parse_rig
from extract_sims4_real_sim import export_custom_outfit_glb
from build_sims4_lara import export_lara_sim, read_accessories
from sims4_styles import StyleCatalog
from sims4_objects import TYPE_DST, TYPE_MLOD, build_asset_lookup, export_modl_to_glb
from sims4_asm import BED_NAME, extract_cuddle, extract_friendly_hug, load_bed_rig
from sims4_domestic import extract_domestic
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
    if not changes or any(change.namespace != clip.reference_namespace for change in changes):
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


def write_clip_placement_json(
    out_path: Path,
    rig: Sims4Rig,
    clip: Sims4Clip,
    object_clip: Optional[str] = None,
    actor_subroots: Optional[Dict[str, int]] = None,
) -> int:
    """Write native Sims 4 placement metadata (CLIP header + tick-0 FK/IK) for comparison alignment."""
    po: Dict[int, Tuple[float, float, float]] = {}
    ro: Dict[int, Tuple[float, float, float, float]] = {}
    for bh, tr in clip.tracks.items():
        bi = rig.index_by_hash.get(bh)
        if bi is None:
            continue
        if tr.positions:
            p0 = sample_vec_track(sorted(tr.positions), 0)
            if p0 is not None:
                po[bi] = p0
        if tr.rotations:
            r0 = sample_quat_track(sorted(tr.rotations), 0)
            if r0 is not None:
                ro[bi] = r0
    wp, wr = compute_s4_fk(rig, po, ro)

    rb_idx = rig.index_by_name["b__ROOT_bind__"]
    ref_name = next(
        (ns for ns in clip.explicit_namespaces if _fnv32_exact(ns) == clip.reference_namespace or fnv32(ns) == clip.reference_namespace),
        None,
    )

    best_root_ik = None
    best_root_w = 0.5
    hand_iks = []
    hand_bone_names = {0: "b__L_Hand__", 1: "b__R_Hand__"}
    for ik in clip.ik_assignments:
        if ik.namespace in ("x", "y") or not ik.weights or not ik.positions or not ik.rotations:
            continue
        w0 = _sample_scalar_at_tick0(ik.weights)
        if w0 <= 0.5:
            continue
        p0 = sample_vec_track(sorted(ik.positions), 0)
        r0 = sample_quat_track(sorted(ik.rotations), 0)
        if p0 is None or r0 is None:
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

    subroot_bone = None
    if actor_subroots and ref_name and (not best_root_ik or best_root_ik["bone"] == "b__ROOT__"):
        sub_idx = actor_subroots.get(ref_name.lower())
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
    }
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

    local_translations, tpose_world_rot, _ = build_canonical_mixamo_rest(rig)
    bed_hips_source = "b__Pelvis__"
    bed_translations, bed_tpose_rot, _ = build_canonical_mixamo_rest(rig, bed_hips_source)

    objects_idx_path = catalog_path.parent / "objects_index.json"
    objects_index_doc: Optional[Dict] = None
    objects_revision: Optional[str] = None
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

    def get_actor_subroots() -> Dict[str, int]:
        return get_objects_doc().get("actorSubroots", {})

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

    def resolve_companion_object_clip(clip_name: str, ref_name: Optional[str]) -> Optional[str]:
        idx = get_object_clips_index()
        if not idx:
            return None
        stem = re.sub(r"_(x|y|a|b|0|1)$", "", clip_name)
        suffix_map: Dict[str, List] = idx.get("clipsByStem", {}).get(stem)
        if not suffix_map:
            return None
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
        return None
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
                meta = cur_objects_meta.get("bed" if is_cuddle_bed else obj_key)
                if meta is None:
                    raise KeyError(f"No Sims 4 object indexed for category: {obj_key}")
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
                cur_objects_meta = get_objects_meta()
                meta = cur_objects_meta.get(obj_key)
                if meta is None or not meta.get("rig"):
                    raise KeyError(f"No Sims 4 object RIG indexed for category: {obj_key}")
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
                                             out_path, read_clothing_blob, lara_accessories)
                else:
                    nbytes = export_custom_outfit_glb(
                        sims4_dir, pkg_handles, clothing_worker_index, rig, outfit_spec, out_path,
                    )
            else:
                clip_name = req["clip"]
                if re.fullmatch(r"ww-[a-f0-9]{24}", clip_name):
                    root = Path(__file__).resolve().parents[2]
                    raw_path = root / "sources_backup/wickedwhims/clips" / f"{clip_name}.clip"
                    raw_clip = raw_path.read_bytes()
                else:
                    raw_clip = read_sim_clip(clip_name)
                comparison = req.get("comparison", False)
                clip_obj = parse_clip(raw_clip, include_ik=(mode == "placement"), include_events=comparison or mode == "placement")
                target_rig = dog_rigs["alRig"] if mode == "alrig" else rig
                if comparison:
                    keep_initial_reference_frame(clip_obj, target_rig)

                if mode == "placement":
                    ref_name = next(
                        (ns for ns in clip_obj.explicit_namespaces if _fnv32_exact(ns) == clip_obj.reference_namespace or fnv32(ns) == clip_obj.reference_namespace),
                        None,
                    )
                    companion_obj_clip = resolve_companion_object_clip(clip_name, ref_name)
                    actor_subroots = get_actor_subroots() if objects_idx_path.is_file() else None
                    nbytes = write_clip_placement_json(out_path, target_rig, clip_obj, companion_obj_clip, actor_subroots)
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
