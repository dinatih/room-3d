#!/usr/bin/env python3
"""
extract_sims4_real_sim.py — Extract a real textured, auRig-skinned female young adult
Sim directly from The Sims 4 ClientFullBuild*.package archives into
`public/models/sims4_real_sim.glb`.

Wait-free & pure Python/NumPy: reuses exact Sims4Rig 165-bone hierarchy so every
embedded clip and on-demand .aurig.glb animation deforms identically to the mannequin.
"""

from __future__ import annotations

import json
import math
import os
import struct
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from build_sims4_clothing_index import package_priority, parse_casp_lod_tgis
from sims4_formats import DBPFArchive, Sims4Rig, discover_sims4_dir, parse_rig
from sims4_textures import apply_female_skin_atlas, composite_rgba, decode_rle2_rgba, rgba_to_png_bytes

TYPE_CASP = 0x034AEECB
TYPE_GEOM = 0x015A1849
TYPE_RLE2 = 0x3453CF95
TYPE_RIG  = 0x8EAF13DE
AURIG_INSTANCE = 0xD057FCC534C1BCBB
STANDARD_CAS_PARTS = {
    "head": "yfHead",
    "top": "yfTop_Cardigan_Red",
    "bottom": "yfBottom_PantsSkinny_Red",
    "shoes": "yfShoes_SDX037Sneaker_SolidRed",
    "hair": "yfHair_PonyMidBraid_Red",
    "eyes": "yfMakeupEyeColor_Green",
}


@dataclass
class GeomMesh:
    positions: np.ndarray   # (N, 3) float32
    normals: np.ndarray     # (N, 3) float32
    uvs: np.ndarray         # (N, 2) float32
    joints: np.ndarray      # (N, 4) uint16 (rig bone indices)
    weights: np.ndarray     # (N, 4) float32 (normalized sum=1)
    indices: np.ndarray     # (M,) uint16/uint32


def read_rcol_first_chunk(buf: bytes) -> bytes:
    _, _, _, ext_cnt, int_cnt = struct.unpack_from("<IIIII", buf, 0)
    pos = 20 + int_cnt * 16 + ext_cnt * 16
    off, sz = struct.unpack_from("<II", buf, pos)
    return buf[off : off + sz]


def parse_geom_skinned(buf: bytes, rig: Sims4Rig) -> GeomMesh:
    g = read_rcol_first_chunk(buf)
    magic, ver, tgi_off, _ = struct.unpack_from("<4sIII", g, 0)
    if magic != b"GEOM":
        raise ValueError(f"Expected GEOM magic, got {magic!r}")
    pos = 16
    _, mtnf_sz = struct.unpack_from("<II", g, pos)
    pos += 8 + mtnf_sz
    _, _, num_verts, num_vfmt = struct.unpack_from("<IIII", g, pos)
    pos += 16

    vfmts: List[Tuple[int, int, int, int]] = []
    stride = 0
    for _ in range(num_vfmt):
        usage, dtype, sz = struct.unpack_from("<IIB", g, pos)
        pos += 9
        vfmts.append((usage, dtype, sz, stride))
        stride += sz

    vraw = g[pos : pos + num_verts * stride]
    pos += num_verts * stride
    _, = struct.unpack_from("<I", g, pos)
    pos += 4
    bpe = g[pos]
    pos += 1
    num_idx, = struct.unpack_from("<I", g, pos)
    pos += 4
    iraw = g[pos : pos + num_idx * bpe]

    tgi_start = 12 + tgi_off
    # Immediately preceding tgi_start (or before a 4-8 byte ver>=15 suffix):
    # num_bones (u32) + num_bones * bone_hash (u32)
    bone_hashes: List[int] = []
    for end_off in (tgi_start, tgi_start - 4, tgi_start - 8, tgi_start - 12):
        if bone_hashes or end_off <= pos:
            continue
        for cand_off in range(end_off - 4, max(pos - 1, end_off - 1024), -4):
            cnt, = struct.unpack_from("<I", g, cand_off)
            if 1 <= cnt <= 200 and cand_off + 4 + cnt * 4 == end_off:
                hashes = list(struct.unpack_from(f"<{cnt}I", g, cand_off + 4))
                if sum(1 for h in hashes if h in rig.index_by_hash) >= max(1, cnt // 2):
                    bone_hashes = hashes
                    break
    if not bone_hashes:
        raise ValueError(f"Failed to locate GEOM bone hash table (ver={ver})")

    local_to_rig = np.array(
        [rig.index_by_hash.get(h, 0) for h in bone_hashes], dtype=np.uint16
    )

    arr_u8 = np.frombuffer(vraw, dtype=np.uint8).reshape(num_verts, stride)

    def read_f32(off: int, comps: int) -> np.ndarray:
        return np.frombuffer(
            np.ascontiguousarray(arr_u8[:, off : off + comps * 4]).tobytes(),
            dtype="<f4",
        ).reshape(num_verts, comps)

    positions = np.zeros((num_verts, 3), dtype=np.float32)
    normals = np.tile(np.array([[0.0, 1.0, 0.0]], dtype=np.float32), (num_verts, 1))
    uv0 = np.zeros((num_verts, 2), dtype=np.float32)
    joints = np.zeros((num_verts, 4), dtype=np.uint16)
    weights = np.zeros((num_verts, 4), dtype=np.float32)
    weights[:, 0] = 1.0

    uv_seen = False
    for usage, dtype, sz, off in vfmts:
        if usage == 1 and sz == 12:
            positions = read_f32(off, 3)
        elif usage == 2 and sz == 12:
            normals = read_f32(off, 3)
        elif usage == 3 and sz == 8 and not uv_seen:
            uv0 = read_f32(off, 2)
            uv_seen = True
        elif usage == 4 and sz == 4:
            j_local = arr_u8[:, off : off + 4].astype(np.intp)
            j_local = np.clip(j_local, 0, len(local_to_rig) - 1)
            joints = local_to_rig[j_local]
        elif usage == 5 and sz == 4:
            w = arr_u8[:, off : off + 4].astype(np.float32) / 255.0
            w_sum = np.sum(w, axis=1, keepdims=True)
            weights = np.where(w_sum > 1e-6, w / np.maximum(w_sum, 1e-6), weights)

    # Zero-weight joints should point to bone 0 cleanly
    joints = np.where(weights > 0.0, joints, np.uint16(0))
    idx_dtype = "<u2" if bpe == 2 else "<u4"
    indices = np.frombuffer(iraw, dtype=idx_dtype).astype(np.uint32)

    return GeomMesh(
        positions=positions,
        normals=normals,
        uvs=uv0,
        joints=joints,
        weights=weights,
        indices=indices,
    )


def quat_to_mat4(q_xyzw: Sequence[float], pos: Sequence[float], scale: Sequence[float] = (1.0, 1.0, 1.0)) -> np.ndarray:
    x, y, z, w = q_xyzw
    n = math.sqrt(x * x + y * y + z * z + w * w)
    if n > 1e-12:
        x /= n; y /= n; z /= n; w /= n
    else:
        x = y = z = 0.0; w = 1.0
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    sx, sy, sz = scale
    m = np.eye(4, dtype=np.float32)
    m[0, 0] = (1.0 - 2.0 * (yy + zz)) * sx
    m[0, 1] = (2.0 * (xy - wz)) * sy
    m[0, 2] = (2.0 * (xz + wy)) * sz
    m[1, 0] = (2.0 * (xy + wz)) * sx
    m[1, 1] = (1.0 - 2.0 * (xx + zz)) * sy
    m[1, 2] = (2.0 * (yz - wx)) * sz
    m[2, 0] = (2.0 * (xz - wy)) * sx
    m[2, 1] = (2.0 * (yz + wx)) * sy
    m[2, 2] = (1.0 - 2.0 * (xx + yy)) * sz
    m[0, 3] = pos[0]
    m[1, 3] = pos[1]
    m[2, 3] = pos[2]
    return m


def read_casp_tgis(buf: bytes) -> List[Tuple[int, int, int]]:
    _, off_tgi, _ = struct.unpack_from("<III", buf, 0)
    pos = off_tgi + 8
    cnt = buf[pos]
    pos += 1
    return [struct.unpack_from("<QII", buf, pos + i * 16) for i in range(cnt)]


def find_casps(pkgs: Sequence[Path], names: Sequence[str]):
    want = set(names)
    found: Dict[str, Tuple[Path, bytes]] = {}
    by_tgi: Dict[Tuple[int, int, int], Tuple[Path, object]] = {}
    by_ti: Dict[Tuple[int, int], Tuple[Path, object]] = {}
    rig_bytes: Optional[bytes] = None

    for p in pkgs:
        with DBPFArchive(p) as arc:
            for e in arc.entries:
                if e.type_id in (TYPE_GEOM, TYPE_RLE2):
                    by_tgi[(e.type_id, e.group_id, e.instance_id)] = (p, e)
                    by_ti[(e.type_id, e.instance_id)] = (p, e)
                elif e.type_id == TYPE_RIG and e.instance_id == AURIG_INSTANCE and rig_bytes is None:
                    rig_bytes = arc.read_entry(e)
                elif e.type_id == TYPE_CASP and len(found) < len(want):
                    d = arc.read_entry(e)
                    nlen = d[12]
                    if nlen < 80:
                        pname = d[13 : 13 + nlen].decode("utf-16-be", errors="ignore")
                        if pname in want and pname not in found:
                            found[pname] = (p, d)
    return found, by_tgi, by_ti, rig_bytes


def collect_cas_resources(install: Path, names: Iterable[str]):
    """Scan Sims 4 packages in priority order and resolve requested CASPs, assets, and auRig."""
    want = {name.lower(): name for name in names}
    casps: Dict[str, bytes] = {}
    by_tgi: Dict[Tuple[int, int, int], Tuple[Path, object]] = {}
    by_ti: Dict[Tuple[int, int], Tuple[Path, object]] = {}
    rig_bytes: Optional[bytes] = None

    packages = sorted(
        install.rglob('*.package'),
        key=lambda p: package_priority(p.relative_to(install).as_posix()),
    )
    for pkg_path in packages:
        with DBPFArchive(pkg_path) as archive:
            for entry in archive.entries:
                if entry.type_id in (TYPE_GEOM, TYPE_RLE2):
                    loc = (pkg_path, entry)
                    by_tgi[(entry.type_id, entry.group_id, entry.instance_id)] = loc
                    by_ti[(entry.type_id, entry.instance_id)] = loc
                elif entry.type_id == TYPE_RIG and entry.instance_id == AURIG_INSTANCE:
                    rig_bytes = archive.read_entry(entry)
                elif entry.type_id == TYPE_CASP:
                    data = archive.read_entry(entry)
                    if len(data) < 16:
                        continue
                    nlen = data[12]
                    if nlen <= 2 or 13 + nlen > len(data):
                        continue
                    pname = data[13:13 + nlen].decode('utf-16-be', errors='ignore')
                    low = pname.lower()
                    if low in want:
                        casps[low] = data

    missing = [orig for low, orig in want.items() if low not in casps]
    if missing:
        raise RuntimeError(f'Pièces CAS introuvables : {", ".join(missing)}')
    if rig_bytes is None:
        raise RuntimeError('Squelette auRig introuvable dans Les Sims 4')
    return casps, by_tgi, by_ti, parse_rig(rig_bytes)


def read_from(pkg_cache: Dict[Path, DBPFArchive], loc: Tuple[Path, object]) -> bytes:
    p, e = loc
    arc = pkg_cache.get(p)
    if arc is None:
        arc = DBPFArchive(p)
        pkg_cache[p] = arc
    return arc.read_entry(e)


def write_real_sim_glb(
    out_path: Path,
    rig: Sims4Rig,
    primitives: List[Tuple[str, GeomMesh, int]],  # (name, geom, material_idx)
    materials_spec: List[Dict],
    images_png: List[bytes],
    rig_scale: float = 1.0,
) -> int:
    bin_buf = bytearray()
    buffer_views: List[Dict] = []
    accessors: List[Dict] = []

    def append_bytes(raw: bytes, target: Optional[int] = None) -> int:
        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        off = len(bin_buf)
        bin_buf.extend(raw)
        bv: Dict = {"buffer": 0, "byteOffset": off, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        buffer_views.append(bv)
        return len(buffer_views) - 1

    # 1. Embed PNG images
    gltf_images: List[Dict] = []
    for png in images_png:
        bv = append_bytes(png)
        gltf_images.append({"bufferView": bv, "mimeType": "image/png"})

    # 2. Rig hierarchy (nodes 0..len(rig.bones)-1), then Skinned Mesh node
    children_of: Dict[int, List[int]] = {}
    roots: List[int] = []
    world_mats: List[np.ndarray] = [np.eye(4, dtype=np.float32)] * len(rig.bones)
    nodes: List[Dict] = []
    for b in rig.bones:
        scaled_pos = (b.pos[0] * rig_scale, b.pos[1] * rig_scale, b.pos[2] * rig_scale)
        ml = quat_to_mat4(b.quat, scaled_pos, b.scale)
        if b.parent < 0:
            roots.append(b.index)
            world_mats[b.index] = ml
        else:
            children_of.setdefault(b.parent, []).append(b.index)
            world_mats[b.index] = world_mats[b.parent] @ ml
        node: Dict = {
            "name": b.name,
            "translation": [float(scaled_pos[0]), float(scaled_pos[1]), float(scaled_pos[2])],
            "rotation": [float(b.quat[0]), float(b.quat[1]), float(b.quat[2]), float(b.quat[3])],
        }
        nodes.append(node)

    for b in rig.bones:
        if b.index in children_of:
            nodes[b.index]["children"] = children_of[b.index]

    # Inverse bind matrices in column-major glTF MAT4 layout
    ibm_cols = np.stack([np.linalg.inv(m).T for m in world_mats], axis=0).astype("<f4")
    ibm_bv = append_bytes(ibm_cols.tobytes())
    accessors.append({
        "bufferView": ibm_bv,
        "componentType": 5126,
        "count": len(rig.bones),
        "type": "MAT4",
    })
    ibm_acc = len(accessors) - 1

    # 3. Mesh primitives
    gltf_primitives: List[Dict] = []
    for pname, geom, mat_idx in primitives:
        scaled_positions = geom.positions if abs(rig_scale - 1.0) < 1e-6 else (geom.positions * rig_scale).astype(np.float32)
        pos_bv = append_bytes(scaled_positions.astype("<f4").tobytes(), 34962)
        pos_acc = len(accessors)
        accessors.append({
            "bufferView": pos_bv,
            "componentType": 5126,
            "count": len(scaled_positions),
            "type": "VEC3",
            "min": scaled_positions.min(axis=0).astype(float).tolist(),
            "max": scaled_positions.max(axis=0).astype(float).tolist(),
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
    nodes.append({"name": "Sims4_RealSim_Mesh", "mesh": 0, "skin": 0})
    scene_roots = roots + [mesh_node_idx]

    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)

    gltf_json = {
        "asset": {"version": "2.0", "generator": "room-3d Sims4 RealSim extractor"},
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": scene_roots}],
        "nodes": nodes,
        "meshes": [{"name": "Sims4_RealSim", "primitives": gltf_primitives}],
        "skins": [{
            "name": "auRig",
            "inverseBindMatrices": ibm_acc,
            "skeleton": roots[0],
            "joints": [b.index for b in rig.bones],
        }],
        "textures": [{"sampler": 0, "source": i} for i in range(len(gltf_images))],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "images": gltf_images,
        "materials": materials_spec,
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


def enhance_breast_rig_weights(geom: GeomMesh, rig: Sims4Rig, boost: float = 1.45, max_w: float = 0.88) -> GeomMesh:
    """Boost b__CAS_L_Breast__ / b__CAS_R_Breast__ skinning influence smoothly so breast physics drives the full bust."""
    l_idx = rig.index_by_name.get("b__CAS_L_Breast__")
    r_idx = rig.index_by_name.get("b__CAS_R_Breast__")
    if l_idx is None and r_idx is None:
        return geom

    joints = geom.joints.copy()
    weights = geom.weights.copy()
    for target in (l_idx, r_idx):
        if target is None:
            continue
        mask = joints == target
        has_bone = np.any(mask, axis=1)
        if not np.any(has_bone):
            continue
        cur_w = np.where(mask, weights, 0.0).sum(axis=1)
        new_w = np.clip(cur_w * boost, 0.0, max_w)
        other_old = np.maximum(1.0 - cur_w, 1e-6)
        other_scale = np.where(has_bone, (1.0 - new_w) / other_old, 1.0)
        for v_i in np.flatnonzero(has_bone):
            for k in range(4):
                if joints[v_i, k] == target:
                    weights[v_i, k] = new_w[v_i] * (weights[v_i, k] / max(cur_w[v_i], 1e-6))
                else:
                    weights[v_i, k] *= other_scale[v_i]
        row_sums = weights.sum(axis=1, keepdims=True)
        weights = np.where(row_sums > 1e-6, weights / np.maximum(row_sums, 1e-6), weights)

    return GeomMesh(
        positions=geom.positions,
        normals=geom.normals,
        uvs=geom.uvs,
        joints=joints,
        weights=weights,
        indices=geom.indices,
    )


def recompute_smooth_normals(positions: np.ndarray, indices: np.ndarray, fallback_normals: np.ndarray) -> np.ndarray:
    """Recompute seam-welded area-weighted smooth vertex normals after volumetric morphing."""
    tris = indices.reshape(-1, 3)
    v0 = positions[tris[:, 0]]
    v1 = positions[tris[:, 1]]
    v2 = positions[tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)

    v_norm = np.zeros_like(positions, dtype=np.float64)
    np.add.at(v_norm, tris[:, 0], fn)
    np.add.at(v_norm, tris[:, 1], fn)
    np.add.at(v_norm, tris[:, 2], fn)

    # Weld normals across identical vertex coordinates (e.g. UV seams)
    acc_by_pos: Dict[Tuple[int, int, int], np.ndarray] = {}
    keys = [
        (int(round(p[0] * 10000)), int(round(p[1] * 10000)), int(round(p[2] * 10000)))
        for p in positions
    ]
    for i, key in enumerate(keys):
        if key in acc_by_pos:
            acc_by_pos[key] += v_norm[i]
        else:
            acc_by_pos[key] = v_norm[i].copy()
    for i, key in enumerate(keys):
        v_norm[i] = acc_by_pos[key]

    lens = np.linalg.norm(v_norm, axis=1, keepdims=True)
    out = np.where(lens > 1e-10, v_norm / np.maximum(lens, 1e-10), fallback_normals).astype(np.float32)
    return out


def weld_body_normals(
    primitives: Sequence[Tuple[str, GeomMesh, int]],
    head_name: str = "Head",
) -> List[Tuple[str, GeomMesh, int]]:
    """Recompute smooth vertex normals welded across all body primitives so waist and limb cuts stay seamless."""
    def pos_keys(positions: np.ndarray) -> List[Tuple[int, int, int]]:
        coords = np.rint(positions * 10000.0).astype(np.int64)
        return [tuple(row) for row in coords.tolist()]

    head_normals: Dict[Tuple[int, int, int], np.ndarray] = {}
    raw_norms: Dict[int, List[Tuple[int, int, int]]] = {}
    acc_by_pos: Dict[Tuple[int, int, int], np.ndarray] = {}

    for idx, (pname, geom, mat_idx) in enumerate(primitives):
        if mat_idx != 0:
            continue
        keys = pos_keys(geom.positions)
        if pname == head_name:
            for key, normal in zip(keys, geom.normals):
                head_normals.setdefault(key, normal)
            continue
        tris = geom.indices.reshape(-1, 3)
        v0 = geom.positions[tris[:, 0]]
        v1 = geom.positions[tris[:, 1]]
        v2 = geom.positions[tris[:, 2]]
        fn = np.cross(v1 - v0, v2 - v0)
        vn = np.zeros_like(geom.positions, dtype=np.float64)
        np.add.at(vn, tris[:, 0], fn)
        np.add.at(vn, tris[:, 1], fn)
        np.add.at(vn, tris[:, 2], fn)
        raw_norms[idx] = keys
        for i, key in enumerate(keys):
            if key in acc_by_pos:
                acc_by_pos[key] += vn[i]
            else:
                acc_by_pos[key] = vn[i].copy()

    welded_primitives: List[Tuple[str, GeomMesh, int]] = []
    for idx, (pname, geom, mat_idx) in enumerate(primitives):
        if idx not in raw_norms:
            welded_primitives.append((pname, geom, mat_idx))
            continue
        keys = raw_norms[idx]
        welded = np.empty_like(geom.normals, dtype=np.float32)
        for i, key in enumerate(keys):
            if key in head_normals:
                welded[i] = head_normals[key]
            else:
                vec = acc_by_pos[key]
                norm = float(np.linalg.norm(vec))
                welded[i] = (vec / norm).astype(np.float32) if norm > 1e-10 else geom.normals[i]
        welded_primitives.append((
            pname,
            GeomMesh(
                positions=geom.positions,
                normals=welded,
                uvs=geom.uvs,
                joints=geom.joints,
                weights=geom.weights,
                indices=geom.indices,
            ),
            mat_idx,
        ))
    return welded_primitives


def _compute_body_masks(geom: GeomMesh, rig: Sims4Rig) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Compute smooth anatomical masks: torso_mask (excluding arms/hands & feet), arm_mid_mask (excluding fingers/wrists), neck_taper."""
    pos = geom.positions
    x, y = pos[:, 0], pos[:, 1]

    arm_hashes = {
        idx for idx, b in enumerate(rig.bones)
        if any(tok in b.name.lower() for tok in ("arm", "hand", "wrist", "thumb", "index", "mid", "ring", "pinky", "finger", "clavicle", "shoulder"))
    }
    upper_arm_hashes = {
        idx for idx, b in enumerate(rig.bones)
        if any(tok in b.name.lower() for tok in ("upperarm", "forearm", "bicep", "elbow"))
    }
    arm_w = np.zeros(len(pos), dtype=np.float32)
    upper_arm_w = np.zeros(len(pos), dtype=np.float32)
    for k in range(4):
        arm_w += np.where(np.isin(geom.joints[:, k], list(arm_hashes)), geom.weights[:, k], 0.0)
        upper_arm_w += np.where(np.isin(geom.joints[:, k], list(upper_arm_hashes)), geom.weights[:, k], 0.0)

    torso_bone_mask = np.clip(1.0 - arm_w * 1.5, 0.0, 1.0)
    lateral_guard = np.clip((0.23 - np.abs(x)) / 0.05, 0.0, 1.0)
    foot_taper = np.clip((y - 0.20) / 0.16, 0.0, 1.0)
    neck_taper = np.clip((1.55 - y) / 0.06, 0.0, 1.0)
    torso_mask = torso_bone_mask * lateral_guard * foot_taper * neck_taper
    # Arm tube mask restricted away from torso (|X| > 0.19) and away from wrists/hands (|X| < 0.56)
    arm_mid_mask = np.clip(upper_arm_w * 1.4, 0.0, 1.0) * np.clip((np.abs(x) - 0.17) / 0.05, 0.0, 1.0) * np.clip((0.56 - np.abs(x)) / 0.06, 0.0, 1.0)
    return torso_mask, arm_mid_mask, foot_taper * neck_taper


def _apply_limb_radial(pos: np.ndarray, dx: np.ndarray, dy: np.ndarray, dz: np.ndarray, leg_factor: np.ndarray, arm_factor: np.ndarray, arm_mid_mask: np.ndarray) -> None:
    """Scale legs smoothly around each leg's centerline (L/R) and arms around each arm axis so thigh gaps and limb centers stay crisp."""
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    # Legs (Y = 0.20..0.90): centerline sits at X ≈ ±0.095 at crotch -> ±0.088 at ankle, Z ≈ -0.015
    leg_zone = np.clip((0.92 - y) / 0.12, 0.0, 1.0) * np.clip((y - 0.15) / 0.10, 0.0, 1.0) * np.clip((0.24 - np.abs(x)) / 0.05, 0.0, 1.0)
    leg_sign = np.where(x >= 0.0, 1.0, -1.0)
    leg_cx = leg_sign * (0.088 + 0.014 * np.clip((y - 0.16) / 0.74, 0.0, 1.0))
    leg_cz = -0.015 * np.clip((y - 0.16) / 0.74, 0.0, 1.0)
    dx += (x - leg_cx) * leg_factor * leg_zone
    dz += (z - leg_cz) * leg_factor * leg_zone

    # A-pose arm axis runs roughly along Y ≈ 1.425 - 0.85 * (|X| - 0.18), Z ≈ -0.018
    arm_y_axis = 1.425 - 0.85 * np.maximum(np.abs(x) - 0.18, 0.0)
    arm_z_axis = -0.018 - 0.04 * np.maximum(np.abs(x) - 0.18, 0.0)
    dy += (y - arm_y_axis) * arm_factor * arm_mid_mask
    dz += (z - arm_z_axis) * arm_factor * arm_mid_mask


def morph_voluminous_curvy(geom: GeomMesh, rig: Sims4Rig) -> GeomMesh:
    """Apply smooth anatomical volumetric morph (bust, glutes, hips, thighs, torso) preserving seams & skinning."""
    pos = geom.positions.copy()
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    mask, _, _ = _compute_body_masks(geom, rig)

    dx = np.zeros_like(x)
    dy = np.zeros_like(y)
    dz = np.zeros_like(z)

    # 1. Hips / Pelvis / Thighs / Curvy Torso smooth radial scaling
    hip_bell = np.exp(-((y - 0.90) / 0.20) ** 2)
    thigh_bell = np.exp(-((y - 0.65) / 0.22) ** 2)
    waist_bell = np.exp(-((y - 1.16) / 0.14) ** 2)
    rib_bell = np.exp(-((y - 1.36) / 0.15) ** 2)

    width_factor = 0.28 * hip_bell + 0.24 * thigh_bell + 0.08 * waist_bell + 0.10 * rib_bell
    depth_factor = 0.20 * hip_bell + 0.22 * thigh_bell + 0.08 * waist_bell + 0.08 * rib_bell
    dx += x * width_factor * mask
    dz += z * depth_factor * mask

    # 2. Voluminous Glutes (broad smooth C2 hemisphere centered around Y=0.90, X=+-0.078, Z=-0.045)
    rear_gate = np.clip((-z + 0.02) / 0.09, 0.0, 1.0)
    for sign_x in (-1.0, 1.0):
        bx = sign_x * 0.078
        by = 0.905
        bz = -0.045
        dist2 = ((x - bx) / 0.145) ** 2 + ((y - by) / 0.175) ** 2 + ((z - bz) / 0.145) ** 2
        glute_w = np.exp(-dist2) * rear_gate * mask
        dz -= 0.088 * glute_w
        dx += sign_x * 0.030 * glute_w
        dy -= 0.012 * glute_w

    # 3. Voluminous Bust (smooth rounded dome centered around L/R chest without under-bust crease)
    front_gate = np.clip((z + 0.01) / 0.08, 0.0, 1.0)
    for sign_x in (-1.0, 1.0):
        bx = sign_x * 0.068
        by = 1.375
        bz = 0.065
        dist2 = ((x - bx) / 0.118) ** 2 + ((y - by) / 0.122) ** 2 + ((z - bz) / 0.125) ** 2
        side_gate = np.clip((x * sign_x + 0.020) / 0.055, 0.0, 1.0)
        bw = np.exp(-dist2) * front_gate * side_gate * mask
        dz += 0.086 * bw
        dx += sign_x * 0.032 * bw
        dy -= 0.008 * bw

    pos[:, 0] += dx
    pos[:, 1] += dy
    pos[:, 2] += dz

    smooth_nrm = recompute_smooth_normals(pos, geom.indices, geom.normals)
    return GeomMesh(positions=pos, normals=smooth_nrm, uvs=geom.uvs, joints=geom.joints, weights=geom.weights, indices=geom.indices)


def morph_slender_thin(geom: GeomMesh, rig: Sims4Rig) -> GeomMesh:
    """Apply maximal slender female morph (narrow waist/hips/torso, slim thighs & arms, flat tummy, delicate bust)."""
    pos = geom.positions.copy()
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    mask, arm_mid_mask, _ = _compute_body_masks(geom, rig)

    dx = np.zeros_like(x)
    dy = np.zeros_like(y)
    dz = np.zeros_like(z)

    # Torso & pelvis slimming above crotch (Y >= 0.88)
    torso_up = np.clip((y - 0.86) / 0.10, 0.0, 1.0) * mask
    waist_bell = np.exp(-((y - 1.15) / 0.15) ** 2)
    hip_bell = np.exp(-((y - 0.94) / 0.14) ** 2)
    rib_bell = np.exp(-((y - 1.36) / 0.15) ** 2)
    dx -= x * (0.24 * waist_bell + 0.17 * hip_bell + 0.18 * rib_bell) * torso_up
    dz -= z * (0.25 * waist_bell + 0.20 * hip_bell + 0.18 * rib_bell) * torso_up

    # Gentle bust & glutes reduction (smooth inward contraction around chest/rear)
    front_gate = np.clip((z + 0.01) / 0.07, 0.0, 1.0)
    for sign_x in (-1.0, 1.0):
        dist2 = ((x - sign_x * 0.068) / 0.105) ** 2 + ((y - 1.375) / 0.110) ** 2 + ((z - 0.065) / 0.110) ** 2
        bw = np.exp(-dist2) * front_gate * torso_up
        dz -= 0.026 * bw
        dx -= sign_x * 0.010 * bw

    rear_gate = np.clip((-z + 0.02) / 0.08, 0.0, 1.0)
    for sign_x in (-1.0, 1.0):
        dist2 = ((x - sign_x * 0.072) / 0.125) ** 2 + ((y - 0.915) / 0.145) ** 2 + ((z + 0.045) / 0.125) ** 2
        gw = np.exp(-dist2) * rear_gate * mask
        dz += 0.020 * gw

    # Radial slimming around each leg centerline & each arm axis
    thigh_slim = np.exp(-((y - 0.66) / 0.24) ** 2)
    calf_slim = np.exp(-((y - 0.34) / 0.18) ** 2)
    _apply_limb_radial(pos, dx, dy, dz, -(0.31 * thigh_slim + 0.24 * calf_slim), np.full_like(x, -0.26), arm_mid_mask)

    pos[:, 0] += dx
    pos[:, 1] += dy
    pos[:, 2] += dz

    smooth_nrm = recompute_smooth_normals(pos, geom.indices, geom.normals)
    return GeomMesh(positions=pos, normals=smooth_nrm, uvs=geom.uvs, joints=geom.joints, weights=geom.weights, indices=geom.indices)


def morph_athletic_fit(geom: GeomMesh, rig: Sims4Rig) -> GeomMesh:
    """Apply athletic/sporty female morph (toned V-back/shoulders, tight narrow core, lifted firm glutes, sculpted quads/calves/arms)."""
    pos = geom.positions.copy()
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    mask, arm_mid_mask, _ = _compute_body_masks(geom, rig)

    dx = np.zeros_like(x)
    dy = np.zeros_like(y)
    dz = np.zeros_like(z)

    # Athletic V-taper: subtle broader shoulders/upper back, cinched tight waist/abs
    shoulder_bell = np.exp(-((y - 1.43) / 0.10) ** 2)
    waist_bell = np.exp(-((y - 1.15) / 0.13) ** 2)
    hip_bell = np.exp(-((y - 0.94) / 0.12) ** 2)
    dx += x * (0.09 * shoulder_bell - 0.14 * waist_bell + 0.04 * hip_bell) * mask
    dz += z * (0.06 * shoulder_bell - 0.14 * waist_bell + 0.04 * hip_bell) * mask

    # Firm lifted athletic glutes (higher peak, sculpted rather than wide)
    rear_gate = np.clip((-z + 0.02) / 0.08, 0.0, 1.0)
    for sign_x in (-1.0, 1.0):
        dist2 = ((x - sign_x * 0.072) / 0.115) ** 2 + ((y - 0.945) / 0.135) ** 2 + ((z + 0.048) / 0.115) ** 2
        gw = np.exp(-dist2) * rear_gate * mask
        dz -= 0.036 * gw
        dy += 0.010 * gw
        dx += sign_x * 0.008 * gw

    # Firm medium lifted bust
    front_gate = np.clip((z + 0.01) / 0.08, 0.0, 1.0)
    for sign_x in (-1.0, 1.0):
        dist2 = ((x - sign_x * 0.066) / 0.095) ** 2 + ((y - 1.385) / 0.098) ** 2 + ((z - 0.065) / 0.105) ** 2
        bw = np.exp(-dist2) * front_gate * mask
        dz += 0.022 * bw
        dy += 0.006 * bw

    # Sculpted quads, hamstrings, athletic calves & toned biceps/forearms
    quad_bell = np.exp(-((y - 0.72) / 0.16) ** 2)
    calf_bell = np.exp(-((y - 0.37) / 0.10) ** 2)
    _apply_limb_radial(pos, dx, dy, dz, 0.11 * quad_bell + 0.13 * calf_bell, np.full_like(x, 0.11), arm_mid_mask)

    pos[:, 0] += dx
    pos[:, 1] += dy
    pos[:, 2] += dz

    smooth_nrm = recompute_smooth_normals(pos, geom.indices, geom.normals)
    return GeomMesh(positions=pos, normals=smooth_nrm, uvs=geom.uvs, joints=geom.joints, weights=geom.weights, indices=geom.indices)


def morph_slim_athletic(geom: GeomMesh, rig: Sims4Rig) -> GeomMesh:
    """Apply very slender yet athletic female morph (narrow waist/hips, lean limbs, subtle shoulder taper, firm glutes)."""
    pos = geom.positions.copy()
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    mask, arm_mid_mask, _ = _compute_body_masks(geom, rig)

    dx = np.zeros_like(x)
    dy = np.zeros_like(y)
    dz = np.zeros_like(z)

    torso_up = np.clip((y - 0.86) / 0.10, 0.0, 1.0) * mask
    shoulder_bell = np.exp(-((y - 1.43) / 0.10) ** 2)
    rib_bell = np.exp(-((y - 1.35) / 0.14) ** 2)
    waist_bell = np.exp(-((y - 1.15) / 0.14) ** 2)
    hip_bell = np.exp(-((y - 0.94) / 0.13) ** 2)
    dx += x * (0.04 * shoulder_bell - 0.14 * rib_bell - 0.25 * waist_bell - 0.14 * hip_bell) * torso_up
    dz += z * (0.02 * shoulder_bell - 0.14 * rib_bell - 0.25 * waist_bell - 0.15 * hip_bell) * torso_up

    # Compact, lifted athletic bust
    front_gate = np.clip((z + 0.01) / 0.07, 0.0, 1.0)
    for sign_x in (-1.0, 1.0):
        dist2 = ((x - sign_x * 0.066) / 0.100) ** 2 + ((y - 1.385) / 0.102) ** 2 + ((z - 0.065) / 0.105) ** 2
        bw = np.exp(-dist2) * front_gate * torso_up
        dz -= 0.010 * bw
        dy += 0.006 * bw
        dx -= sign_x * 0.006 * bw

    # Firm lifted lean glutes
    rear_gate = np.clip((-z + 0.02) / 0.08, 0.0, 1.0)
    for sign_x in (-1.0, 1.0):
        dist2 = ((x - sign_x * 0.070) / 0.115) ** 2 + ((y - 0.945) / 0.132) ** 2 + ((z + 0.046) / 0.115) ** 2
        gw = np.exp(-dist2) * rear_gate * mask
        dz -= 0.018 * gw
        dy += 0.010 * gw

    # Very lean, toned thighs, calves and arms
    thigh_slim = np.exp(-((y - 0.66) / 0.22) ** 2)
    calf_slim = np.exp(-((y - 0.35) / 0.16) ** 2)
    _apply_limb_radial(pos, dx, dy, dz, -(0.20 * thigh_slim + 0.14 * calf_slim), np.full_like(x, -0.18), arm_mid_mask)

    pos[:, 0] += dx
    pos[:, 1] += dy
    pos[:, 2] += dz

    smooth_nrm = recompute_smooth_normals(pos, geom.indices, geom.normals)
    return GeomMesh(positions=pos, normals=smooth_nrm, uvs=geom.uvs, joints=geom.joints, weights=geom.weights, indices=geom.indices)


def morph_petite_adult(geom: GeomMesh, rig: Sims4Rig) -> GeomMesh:
    """Delicate petite adult female torso/limb slimming prior to uniform 0.835x stature scaling (~153.9 cm)."""
    pos = geom.positions.copy()
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    mask, arm_mid_mask, _ = _compute_body_masks(geom, rig)

    dx = np.zeros_like(x)
    dy = np.zeros_like(y)
    dz = np.zeros_like(z)

    torso_up = np.clip((y - 0.88) / 0.10, 0.0, 1.0) * mask
    frame_bell = np.exp(-((y - 1.24) / 0.28) ** 2)
    dx -= x * (0.09 * frame_bell) * torso_up
    dz -= z * (0.08 * frame_bell) * torso_up

    thigh_slim = np.exp(-((y - 0.62) / 0.24) ** 2)
    _apply_limb_radial(pos, dx, dy, dz, -0.09 * thigh_slim, np.full_like(x, -0.09), arm_mid_mask)

    pos[:, 0] += dx
    pos[:, 1] += dy
    pos[:, 2] += dz

    smooth_nrm = recompute_smooth_normals(pos, geom.indices, geom.normals)
    return GeomMesh(positions=pos, normals=smooth_nrm, uvs=geom.uvs, joints=geom.joints, weights=geom.weights, indices=geom.indices)


DEFAULT_MATERIALS_SPEC = [
    {
        "name": "Sims4_Body_Mat",
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": 0},
            "metallicFactor": 0.0,
            "roughnessFactor": 0.78,
        },
    },
    {
        "name": "Sims4_Hair_Mat",
        "alphaMode": "MASK",
        "alphaCutoff": 0.4,
        "doubleSided": True,
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": 1},
            "metallicFactor": 0.0,
            "roughnessFactor": 0.65,
        },
    },
]

MORPH_VARIANTS = {
    "standard": (None, 1.0),
    "curvy": (morph_voluminous_curvy, 1.0),
    "thin": (morph_slender_thin, 1.0),
    "fit": (morph_athletic_fit, 1.0),
    "slim_athletic": (morph_slim_athletic, 1.0),
    "petite": (morph_petite_adult, 0.835),
}


_LAST_OUTFIT_BASE: Optional[Tuple[Dict, str, List[Tuple[str, GeomMesh, int]], List[bytes]]] = None


def export_custom_outfit_glb(
    sims4_dir: Path,
    pkg_handles: Dict[str, object],
    worker_index: Dict,
    rig: Sims4Rig,
    outfit_spec: str,
    out_path: Path,
) -> int:
    """
    Build any indexed adult female Sims 4 outfit + body morph on demand into a GLB.
    outfit_spec format: `<morph>_<t|f><idx>_<bottomIdx|-1>_<shoesIdx>_<hairIdx>`
    """
    global _LAST_OUTFIT_BASE
    import zlib
    from sims4_formats import COMP_NONE, COMP_ZLIB

    parts = outfit_spec.split("_")
    if len(parts) != 5:
        raise ValueError(f"Invalid Sims 4 outfit spec: {outfit_spec}")
    morph_id, main_tok, bottom_tok, shoes_tok, hair_tok = parts
    if morph_id not in MORPH_VARIANTS:
        raise ValueError(f"Unknown morph variant: {morph_id}")
    if main_tok != "n" and not (main_tok.startswith("t") or main_tok.startswith("f")):
        raise ValueError(f"Invalid outfit main token: {main_tok}")

    base_key = f"{main_tok}_{bottom_tok}_{shoes_tok}_{hair_tok}"
    if _LAST_OUTFIT_BASE is not None and _LAST_OUTFIT_BASE[0] is worker_index and _LAST_OUTFIT_BASE[1] == base_key:
        _, _, base_primitives, images_png = _LAST_OUTFIT_BASE
    else:
        packages: List[str] = worker_index["packages"]
        assets: Dict[str, List] = worker_index["assets"]
        items: Dict[str, List] = worker_index["items"]
        head_entry = worker_index["head"]

        def read_loc(pkg_idx: int, off: int, sz: int, comp: int) -> bytes:
            rel_pkg = packages[pkg_idx]
            fh = pkg_handles.get(rel_pkg)
            if fh is None:
                fh = (sims4_dir / rel_pkg).open("rb")
                pkg_handles[rel_pkg] = fh
            fh.seek(off)
            raw = fh.read(sz)
            if comp == COMP_NONE:
                return raw
            if comp == COMP_ZLIB:
                return zlib.decompress(raw)
            raise ValueError(f"Unsupported DBPF compression 0x{comp:04x}")

        def read_asset(key: str) -> bytes:
            pidx, off, sz, comp = assets[key]
            return read_loc(pidx, off, sz, comp)

        def load_rle(key: str) -> Optional[np.ndarray]:
            return decode_rle2_rgba(read_asset(key))

        def load_geoms(keys: Sequence[str]) -> List[GeomMesh]:
            return [parse_geom_skinned(read_asset(k), rig) for k in keys]

        head_rle_key, head_geom_keys = head_entry[5], head_entry[6]
        body_tex = load_rle(head_rle_key)
        if body_tex is None:
            raise ValueError("Failed decoding yfHead base texture")
        body_tex = apply_female_skin_atlas(body_tex, sims4_dir)
        head_geoms = load_geoms(head_geom_keys)

        is_nude = main_tok == "n"
        is_full_body = main_tok.startswith("f")
        main_idx = 0 if is_nude else int(main_tok[1:])
        hair_idx = int(hair_tok)

        nude_rows = worker_index["nude"]
        shoe_row = nude_rows["shoes"] if is_nude else items["shoes"][int(shoes_tok)]
        hair_row = items["hair"][hair_idx]

        shoe_tex = load_rle(shoe_row[5])
        if shoe_tex is not None:
            body_tex = composite_rgba(body_tex, shoe_tex)
        shoe_lod0 = max(load_geoms(shoe_row[6]), key=lambda g: len(g.positions))

        hair_tex = load_rle(hair_row[5])
        if hair_tex is None:
            hair_tex = np.full((64, 64, 4), 120, dtype=np.uint8)
        hair_lod0 = max(load_geoms(hair_row[6]), key=lambda g: len(g.positions))

        base_primitives = [("Head", geom, 0) for geom in head_geoms]

        if is_full_body:
            body_row = items["fullBody"][main_idx]
            bt = load_rle(body_row[5])
            if bt is not None:
                body_tex = composite_rgba(body_tex, bt)
            body_geoms = [g for g in load_geoms(body_row[6]) if len(g.positions) > 0]
            filtered = [g for g in body_geoms if float(g.positions[:, 1].max()) > 0.185] or body_geoms
            for i, bg in enumerate(filtered):
                base_primitives.append((f"FullBody_{i}", enhance_breast_rig_weights(bg, rig), 0))
        else:
            top_row = nude_rows["top"] if is_nude else items["top"][main_idx]
            bot_row = nude_rows["bottom"] if is_nude else items["bottom"][int(bottom_tok)]
            bt_bot = load_rle(bot_row[5])
            if bt_bot is not None:
                body_tex = composite_rgba(body_tex, bt_bot)
            bt_top = load_rle(top_row[5])
            if bt_top is not None:
                body_tex = composite_rgba(body_tex, bt_top)

            top_geoms = [g for g in load_geoms(top_row[6]) if len(g.positions) > 0]
            for i, tg in enumerate(top_geoms):
                base_primitives.append((f"Top_{i}", enhance_breast_rig_weights(tg, rig), 0))

            bot_geoms = [g for g in load_geoms(bot_row[6]) if len(g.positions) > 0]
            bot_filtered = [g for g in bot_geoms if float(g.positions[:, 1].max()) > 0.185] or bot_geoms
            for i, bg in enumerate(bot_filtered):
                base_primitives.append((f"Bottom_{i}", bg, 0))

        base_primitives.append(("Shoes", shoe_lod0, 0))
        base_primitives.append(("Hair", hair_lod0, 1))

        images_png = [
            rgba_to_png_bytes(body_tex, max_dim=1024),
            rgba_to_png_bytes(hair_tex, max_dim=1024),
        ]
        _LAST_OUTFIT_BASE = (worker_index, base_key, base_primitives, images_png)

    morph_fn, rig_scale = MORPH_VARIANTS[morph_id]
    if morph_fn is None:
        primitives = base_primitives
    else:
        primitives = weld_body_normals([
            (pname, geom if pname in ("Head", "Hair") else morph_fn(geom, rig), midx)
            for pname, geom, midx in base_primitives
        ])

    return write_real_sim_glb(out_path, rig, primitives, DEFAULT_MATERIALS_SPEC, images_png, rig_scale=rig_scale)


def main() -> int:
    s4_dir, _ = discover_sims4_dir()
    if s4_dir is None:
        print("The Sims 4 installation not found", file=sys.stderr)
        return 2

    client_dir = s4_dir / "Data" / "Client"
    pkgs = sorted(client_dir.glob("ClientFullBuild*.package")) + sorted(client_dir.glob("ClientDeltaBuild*.package"))

    part_names = tuple(STANDARD_CAS_PARTS.values())
    found, by_tgi, by_ti, rig_bytes = find_casps(pkgs, part_names)
    if rig_bytes is None:
        print("auRig not found in Sims 4 archives", file=sys.stderr)
        return 2
    for name in part_names:
        if name not in found:
            print(f"Missing CASP {name}", file=sys.stderr)
            return 2

    rig = parse_rig(rig_bytes)
    pkg_cache: Dict[Path, DBPFArchive] = {}

    def load_geom(tgi: Tuple[int, int, int]) -> GeomMesh:
        inst, grp, typ = tgi
        loc = by_tgi.get((typ, grp, inst)) or by_ti[(typ, inst)]
        return parse_geom_skinned(read_from(pkg_cache, loc), rig)

    def load_rle_rgba(tgi: Tuple[int, int, int]) -> np.ndarray:
        inst, grp, typ = tgi
        loc = by_tgi.get((typ, grp, inst)) or by_ti[(typ, inst)]
        img = decode_rle2_rgba(read_from(pkg_cache, loc))
        if img is None:
            raise ValueError(f"Failed decoding RLE2 0x{inst:016x}")
        return img

    head_casp = found[STANDARD_CAS_PARTS["head"]][1]
    head_tgis = read_casp_tgis(head_casp)
    top_casp = found[STANDARD_CAS_PARTS["top"]][1]
    top_tgis = read_casp_tgis(top_casp)
    bot_tgis = read_casp_tgis(found[STANDARD_CAS_PARTS["bottom"]][1])
    shoe_tgis = read_casp_tgis(found[STANDARD_CAS_PARTS["shoes"]][1])
    hair_tgis = read_casp_tgis(found[STANDARD_CAS_PARTS["hair"]][1])
    eyes_tgis = read_casp_tgis(found[STANDARD_CAS_PARTS["eyes"]][1])

    # Pick diffuse RLE2 (first RLE2 entry in each CASP)
    def first_rle(tgis: Sequence[Tuple[int, int, int]]) -> np.ndarray:
        for tgi in tgis:
            if tgi[2] == TYPE_RLE2:
                return load_rle_rgba(tgi)
        raise ValueError("CASP has no RLE2 texture")

    # Build combined skin + clothes atlas (1024x2048): clean female skin -> eyes -> shoes -> bottom -> top
    body_tex = apply_female_skin_atlas(first_rle(head_tgis), s4_dir)
    for part_tgis in (eyes_tgis, shoe_tgis, bot_tgis, top_tgis):
        body_tex = composite_rgba(body_tex, first_rle(part_tgis))
    hair_tex = first_rle(hair_tgis)

    head_lods = parse_casp_lod_tgis(head_casp)
    if head_lods is None:
        raise ValueError("yfHead CASP has no LOD0")
    # LOD0 contains both the face and the skinned interior of the mouth.
    head_geoms = [load_geom(t) for t in head_lods[0] if t[2] == TYPE_GEOM]
    top_lods = parse_casp_lod_tgis(top_casp)
    if not top_lods or not any(t[2] == TYPE_GEOM for t in top_lods[0]):
        raise ValueError("Cardigan CASP has no LOD0 geometry")
    top_geoms = [load_geom(t) for t in top_lods[0] if t[2] == TYPE_GEOM]
    bot_geoms = [t for t in bot_tgis if t[2] == TYPE_GEOM]
    shoe_geoms = [t for t in shoe_tgis if t[2] == TYPE_GEOM]
    hair_geoms = [t for t in hair_tgis if t[2] == TYPE_GEOM]

    # Load candidates and pick LOD0 cleanly
    shoe_loaded = [(load_geom(t), t) for t in shoe_geoms]
    shoe_lod0 = max(shoe_loaded, key=lambda x: len(x[0].positions))[0]

    # Bottom LOD0 consists of its 4 height slices (Group 0x00ee679a ankle, 0x0058de95..97 calf..hips).
    # Keep calf + knee + pelvis slices (Y max > 0.185m) matching LOD0 vertices cleanly without ankle poke-through.
    bot_loaded = [load_geom(t) for t in bot_geoms]
    # First 4 entries in CASP for yfBottom are LOD0 slices (total 92+66+88+515 = highest poly group)
    bot_slices = [g for g in bot_loaded[:4] if float(g.positions[:, 1].max()) > 0.185]

    # Hair: pick highest-vertex full-head LOD0 mesh (un-hat-chopped)
    hair_loaded = [load_geom(t) for t in hair_geoms]
    hair_lod0 = max(hair_loaded, key=lambda x: len(x.positions))

    primitives: List[Tuple[str, GeomMesh, int]] = [
        *(("Head", geom, 0) for geom in head_geoms),
        *((f"Top_{idx}", enhance_breast_rig_weights(geom, rig), 0) for idx, geom in enumerate(top_geoms)),
        ("Shoes", shoe_lod0, 0),
    ]
    for idx, bslice in enumerate(bot_slices):
        primitives.append((f"Bottom_{idx}", bslice, 0))
    primitives.append(("Hair", hair_lod0, 1))

    materials_spec = [
        {
            "name": "Sims4_Body_Mat",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "metallicFactor": 0.0,
                "roughnessFactor": 0.78,
            },
        },
        {
            "name": "Sims4_Hair_Mat",
            "alphaMode": "MASK",
            "alphaCutoff": 0.4,
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 1},
                "metallicFactor": 0.0,
                "roughnessFactor": 0.65,
            },
        },
    ]

    # Keep crisp 1024px height on PNGs so textures stay fast & compact
    images_png = [
        rgba_to_png_bytes(body_tex, max_dim=1024),
        rgba_to_png_bytes(hair_tex, max_dim=1024),
    ]

    out_path = Path("public/models/sims4_real_sim.glb")
    total_len = write_real_sim_glb(out_path, rig, primitives, materials_spec, images_png)
    print(f"Exported {out_path} ({total_len / 1024:.1f} KiB, {len(primitives)} primitives, {len(rig.bones)} bones)")

    variants = [
        ("curvy", morph_voluminous_curvy, 1.0),
        ("thin", morph_slender_thin, 1.0),
        ("fit", morph_athletic_fit, 1.0),
        ("petite", morph_petite_adult, 0.835),
    ]
    for suffix, morph_fn, rig_scale in variants:
        morphed_primitives = weld_body_normals([
            (pname, geom if pname in ("Head", "Hair") else morph_fn(geom, rig), midx)
            for pname, geom, midx in primitives
        ])
        out_var = Path(f"public/models/sims4_real_sim_{suffix}.glb")
        total_var = write_real_sim_glb(out_var, rig, morphed_primitives, materials_spec, images_png, rig_scale=rig_scale)
        print(f"Exported {out_var} ({total_var / 1024:.1f} KiB, {len(morphed_primitives)} primitives, {len(rig.bones)} bones, scale={rig_scale})")

    for arc in pkg_cache.values():
        arc.__exit__(None, None, None)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
