#!/usr/bin/env python3
"""
extract_sims4_dog_reference.py — Extract native Sims 4 EA dog GEOM meshes
(`alBody_Nude`, `alHead`, `alShoes_Nude`, `alEarsUp`, `alTailRing` on `alRig`,
and `adBody_Nude`, `adHead`, `adShoes_Nude`, `adEarsUp`, `adTailLong_Saber` on
`adRig`) into `public/models/sims4_dog_al_reference.glb` and
`public/models/sims4_dog_ad_reference.glb` with mannequin PBR materials and
their default `CAS_idle_stand_x` clip embedded.

Usage:
  python3 scripts/sims4_pipeline/extract_sims4_dog_reference.py
"""

from __future__ import annotations

import json
import os
import struct
import sys
from pathlib import Path
from typing import Dict, List, Sequence, Tuple

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from build_sims4_clothing_index import parse_casp_lod_tgis
from extract_sims4_real_sim import GeomMesh, TYPE_CASP, TYPE_GEOM, parse_geom_skinned, quat_to_mat4
from sims4_formats import (
    AD_RIG_INSTANCE,
    AL_RIG_INSTANCE,
    DBPFArchive,
    Sims4Clip,
    Sims4Rig,
    TYPE_CLIP,
    TYPE_CLIP_HEADER,
    TYPE_RIG,
    discover_sims4_dir,
    parse_clip,
    parse_rig,
    peek_s3clip_header,
)


def _read_casp_name(buf: bytes) -> str:
    pos = 12
    sz = 0
    shift = 0
    while pos < len(buf):
        b = buf[pos]
        pos += 1
        sz |= (b & 0x7F) << shift
        if not (b & 0x80):
            break
        shift += 7
    return buf[pos : pos + sz].decode("utf-16-be", errors="ignore")


def write_dog_reference_glb(
    out_path: Path,
    rig: Sims4Rig,
    primitives: List[Tuple[str, GeomMesh, int]],
    materials: List[Dict],
    clip: Sims4Clip,
) -> int:
    bin_buf = bytearray()
    buffer_views: List[Dict] = []
    accessors: List[Dict] = []

    def append_bytes(raw: bytes, target: int | None = None) -> int:
        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        off = len(bin_buf)
        bin_buf.extend(raw)
        bv: Dict = {"buffer": 0, "byteOffset": off, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        buffer_views.append(bv)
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

    children_of: Dict[int, List[int]] = {}
    roots: List[int] = []
    world_mats: List[np.ndarray] = [np.eye(4, dtype=np.float32)] * len(rig.bones)
    nodes: List[Dict] = []

    for b in rig.bones:
        ml = quat_to_mat4(b.quat, b.pos, b.scale)
        if b.parent < 0:
            roots.append(b.index)
            world_mats[b.index] = ml
        else:
            children_of.setdefault(b.parent, []).append(b.index)
            world_mats[b.index] = world_mats[b.parent] @ ml
        nodes.append({
            "name": b.name,
            "translation": [float(b.pos[0]), float(b.pos[1]), float(b.pos[2])],
            "rotation": [float(b.quat[0]), float(b.quat[1]), float(b.quat[2]), float(b.quat[3])],
        })

    for b in rig.bones:
        if b.index in children_of:
            nodes[b.index]["children"] = children_of[b.index]

    ibm_cols = np.stack([np.linalg.inv(m).T for m in world_mats], axis=0).astype("<f4")
    ibm_bv = append_bytes(ibm_cols.tobytes())
    accessors.append({"bufferView": ibm_bv, "componentType": 5126, "count": len(rig.bones), "type": "MAT4"})
    ibm_acc = len(accessors) - 1

    gltf_primitives: List[Dict] = []
    for _pname, geom, mat_idx in primitives:
        pos_bv = append_bytes(geom.positions.astype("<f4").tobytes(), 34962)
        pos_acc = len(accessors)
        accessors.append({
            "bufferView": pos_bv,
            "componentType": 5126,
            "count": len(geom.positions),
            "type": "VEC3",
            "min": geom.positions.min(axis=0).astype(float).tolist(),
            "max": geom.positions.max(axis=0).astype(float).tolist(),
        })
        nrm_bv = append_bytes(geom.normals.astype("<f4").tobytes(), 34962)
        nrm_acc = len(accessors)
        accessors.append({"bufferView": nrm_bv, "componentType": 5126, "count": len(geom.normals), "type": "VEC3"})

        uv_bv = append_bytes(geom.uvs.astype("<f4").tobytes(), 34962)
        uv_acc = len(accessors)
        accessors.append({"bufferView": uv_bv, "componentType": 5126, "count": len(geom.uvs), "type": "VEC2"})

        jnt_bv = append_bytes(geom.joints.astype("<u2").tobytes(), 34962)
        jnt_acc = len(accessors)
        accessors.append({"bufferView": jnt_bv, "componentType": 5123, "count": len(geom.joints), "type": "VEC4"})

        wgt_bv = append_bytes(geom.weights.astype("<f4").tobytes(), 34962)
        wgt_acc = len(accessors)
        accessors.append({"bufferView": wgt_bv, "componentType": 5126, "count": len(geom.weights), "type": "VEC4"})

        if int(geom.indices.max()) < 65536:
            idx_bytes = geom.indices.astype("<u2").tobytes()
            idx_ctype = 5123
        else:
            idx_bytes = geom.indices.astype("<u4").tobytes()
            idx_ctype = 5125
        idx_bv = append_bytes(idx_bytes, 34963)
        idx_acc = len(accessors)
        accessors.append({"bufferView": idx_bv, "componentType": idx_ctype, "count": len(geom.indices), "type": "SCALAR"})

        gltf_primitives.append({
            "attributes": {
                "POSITION": pos_acc,
                "NORMAL": nrm_acc,
                "TEXCOORD_0": uv_acc,
                "JOINTS_0": jnt_acc,
                "WEIGHTS_0": wgt_acc,
            },
            "indices": idx_acc,
            "material": mat_idx,
            "mode": 4,
        })

    mesh_node_idx = len(nodes)
    nodes.append({"name": "Sims4_DogReference_Mesh", "mesh": 0, "skin": 0})
    scene_roots = roots + [mesh_node_idx]

    # Embed default idle clip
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
            v_acc = add_float_acc([float(c) for v in vals for c in v], "VEC3", 3)
            samplers.append({"input": t_acc, "interpolation": "LINEAR", "output": v_acc})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": b_idx, "path": "translation"}})
        if tr.rotations:
            rot_keys = sorted(tr.rotations, key=lambda x: x[0])
            ticks = [t for t, _ in rot_keys]
            vals = [q for _, q in rot_keys]
            if ticks[-1] < tick_last:
                ticks.append(tick_last)
                vals.append(vals[-1])
            for k in range(1, len(vals)):
                pa, pb = vals[k - 1], vals[k]
                if pa[0] * pb[0] + pa[1] * pb[1] + pa[2] * pb[2] + pa[3] * pb[3] < 0.0:
                    vals[k] = (-pb[0], -pb[1], -pb[2], -pb[3])
            t_acc = get_time_acc(ticks)
            q_acc = add_float_acc([float(c) for q in vals for c in q], "VEC4", 4)
            samplers.append({"input": t_acc, "interpolation": "LINEAR", "output": q_acc})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": b_idx, "path": "rotation"}})

    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)

    gltf_json = {
        "asset": {"version": "2.0", "generator": "room-3d Sims4 Dog Reference extractor"},
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": scene_roots}],
        "nodes": nodes,
        "meshes": [{"name": "Sims4_DogReference", "primitives": gltf_primitives}],
        "skins": [{"name": "Sims4_DogSkin", "inverseBindMatrices": ibm_acc, "joints": list(range(len(rig.bones)))}],
        "materials": materials,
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


def main() -> int:
    sims4_dir, status = discover_sims4_dir()
    if sims4_dir is None:
        print("[sims4-dog-ref] Dossier The Sims 4 introuvable.", file=sys.stderr)
        return 2
    print(f"[sims4-dog-ref] Sims 4 ({status}): {sims4_dir}")

    with DBPFArchive(sims4_dir / "Data/Simulation/SimulationPreload.package") as arc:
        rigs_by_inst = {
            e.instance_id: parse_rig(arc.read_entry(e))
            for e in arc.entries
            if e.type_id == TYPE_RIG and e.instance_id in (AL_RIG_INSTANCE, AD_RIG_INSTANCE)
        }
    al_rig = rigs_by_inst[AL_RIG_INSTANCE]
    ad_rig = rigs_by_inst[AD_RIG_INSTANCE]

    specs = [
        {
            "rig": al_rig,
            "parts": ("alBody_Nude", "alHead", "alShoes_Nude", "alEarsUp", "alTailRing"),
            "idle_clip": "al_CAS_idle_stand_x",
            "out": REPO_ROOT / "public/models/sims4_dog_al_reference.glb",
            "materials": [
                {"name": "Sims4_Dog_Body", "pbrMetallicRoughness": {"baseColorFactor": [0.78, 0.72, 0.64, 1.0], "roughnessFactor": 0.65, "metallicFactor": 0.0}},
                {"name": "Sims4_Dog_Accent", "pbrMetallicRoughness": {"baseColorFactor": [0.58, 0.50, 0.42, 1.0], "roughnessFactor": 0.70, "metallicFactor": 0.0}},
            ],
        },
        {
            "rig": ad_rig,
            "parts": ("adBody_Nude", "adHead", "adShoes_Nude", "adEarsUp", "adTailLong_Saber"),
            "idle_clip": "ad_CAS_idle_stand_x",
            "out": REPO_ROOT / "public/models/sims4_dog_ad_reference.glb",
            "materials": [
                {"name": "Sims4_Dog_Body", "pbrMetallicRoughness": {"baseColorFactor": [0.74, 0.68, 0.60, 1.0], "roughnessFactor": 0.65, "metallicFactor": 0.0}},
                {"name": "Sims4_Dog_Accent", "pbrMetallicRoughness": {"baseColorFactor": [0.52, 0.44, 0.37, 1.0], "roughnessFactor": 0.70, "metallicFactor": 0.0}},
            ],
        },
    ]

    wanted_parts = {p for s in specs for p in s["parts"]}
    wanted_clips = {s["idle_clip"] for s in specs}
    casps: Dict[str, bytes] = {}
    clips: Dict[str, Sims4Clip] = {}

    with DBPFArchive(sims4_dir / "Delta/EP04/ClientDeltaBuild0.package") as arc:
        by_ti = {(e.type_id, e.instance_id): e for e in arc.entries}
        for e in arc.entries:
            if e.type_id == TYPE_CASP and len(casps) < len(wanted_parts):
                buf = arc.read_entry(e)
                if not buf:
                    continue
                pname = _read_casp_name(buf)
                if pname in wanted_parts:
                    casps[pname] = buf
            elif e.type_id == TYPE_CLIP_HEADER and len(clips) < len(wanted_clips):
                info = peek_s3clip_header(arc.read_entry(e) or b"")
                if info and info.name in wanted_clips and (TYPE_CLIP, e.instance_id) in by_ti:
                    clips[info.name] = parse_clip(arc.read_entry(by_ti[(TYPE_CLIP, e.instance_id)]))

        for spec in specs:
            rig: Sims4Rig = spec["rig"]
            primitives: List[Tuple[str, GeomMesh, int]] = []
            for part in spec["parts"]:
                casp_buf = casps.get(part)
                if casp_buf is None:
                    raise RuntimeError(f"CASP introuvable dans Delta/EP04 : {part}")
                lods = parse_casp_lod_tgis(casp_buf)
                if not lods or 0 not in lods:
                    raise RuntimeError(f"LOD0 introuvable pour {part}")
                mat_idx = 1 if ("Shoes" in part or "Ears" in part or "Tail" in part) else 0
                for inst, _grp, kind in lods[0]:
                    if kind != TYPE_GEOM:
                        continue
                    ge = by_ti.get((TYPE_GEOM, inst))
                    if ge is None:
                        raise RuntimeError(f"GEOM 0x{inst:016x} introuvable pour {part}")
                    geom = parse_geom_skinned(arc.read_entry(ge), rig)
                    primitives.append((part, geom, mat_idx))
            total_bytes = write_dog_reference_glb(
                spec["out"], rig, primitives, spec["materials"], clips[spec["idle_clip"]]
            )
            verts = sum(len(g.positions) for _, g, _ in primitives)
            print(f"[sims4-dog-ref] Exporté {spec['out']} ({verts} sommets, {len(primitives)} primitives, {total_bytes / 1024:.1f} Ko)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
