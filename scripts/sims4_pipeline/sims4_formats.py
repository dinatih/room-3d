#!/usr/bin/env python3
"""
sims4_formats.py — Native Linux pure-Python parsers for The Sims 4 DBPF 2.1,
RIG (0x8EAF13DE), CLIP (0x6B20C4F3), and CLIP_HEADER (0xBC4A5044) resources.

Zero external dependencies (Python 3 standard library only).
"""

from __future__ import annotations

import math
import os
import re
import struct
import zlib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

TYPE_RIG = 0x8EAF13DE
TYPE_CLIP = 0x6B20C4F3
TYPE_CLIP_HEADER = 0xBC4A5044
TYPE_NAMEMAP = 0x0166038C

# Adult Unisex Sims 4 Rig (fnv64("auRig") | (1 << 63))
AU_RIG_INSTANCE = 0xD057FCC534C1BCBB
# Dog Sims 4 Rigs (178 bones each, Data/Simulation/SimulationPreload.package)
AL_RIG_INSTANCE = 0x0D5A13C5576B847C  # Adult Little Dog
CD_RIG_INSTANCE = 0xA38013B37167E55A  # Child / Puppy Dog
DOG_RIG_INSTANCES = {
    "alRig": AL_RIG_INSTANCE,
    "cdRig": CD_RIG_INSTANCE,
}

COMP_NONE = 0x0000
COMP_ZLIB = 0x5A42
COMP_DELETED = 0xFFE0


def fnv32(text: str) -> int:
    h = 0x811C9DC5
    for b in text.lower().encode("ascii"):
        h = ((h * 0x01000193) & 0xFFFFFFFF) ^ b
    return h


def fnv64(text: str) -> int:
    h = 0xCBF29CE484222325
    for b in text.lower().encode("ascii"):
        h = ((h * 0x100000001B3) & 0xFFFFFFFFFFFFFFFF) ^ b
    return h


def discover_sims4_dir(explicit_dir: Optional[str] = None) -> Tuple[Optional[Path], str]:
    """
    Locate The Sims 4 installation directory on Linux (Steam native, Flatpak,
    additional Steam libraries from libraryfolders.vdf, or active Steam download).

    Returns (path_or_None, status_string) where status_string is one of:
    'installed', 'downloading', 'not_found'.
    """
    if explicit_dir:
        p = Path(explicit_dir).expanduser().resolve()
        if (p / "Data" / "Client").is_dir():
            return p, "installed"
        return None, "not_found"

    home = Path.home()
    steam_roots = [
        home / ".steam" / "steam",
        home / ".local" / "share" / "Steam",
        home / ".var" / "app" / "com.valvesoftware.Steam" / ".local" / "share" / "Steam",
    ]

    # Parse libraryfolders.vdf to discover custom Steam library mounts
    extra_libraries: List[Path] = []
    for root in steam_roots:
        vdf = root / "steamapps" / "libraryfolders.vdf"
        if vdf.is_file():
            try:
                content = vdf.read_text(encoding="utf-8", errors="ignore")
                for m in re.finditer(r'"path"\s+"([^"]+)"', content):
                    lib = Path(m.group(1).replace("\\\\", "/"))
                    if lib not in extra_libraries:
                        extra_libraries.append(lib)
            except OSError:
                pass

    all_roots: List[Path] = []
    seen = set()
    for candidate in [*steam_roots, *extra_libraries]:
        try:
            resolved = candidate.resolve()
        except OSError:
            resolved = candidate
        if resolved not in seen:
            seen.add(resolved)
            all_roots.append(resolved)

    # 1. Check completed installation first
    for root in all_roots:
        game_dir = root / "steamapps" / "common" / "The Sims 4"
        if (game_dir / "Data" / "Client" / "ClientFullBuild0.package").is_file():
            return game_dir, "installed"

    # 2. Check active Steam download staging folder (AppID 1222670)
    for root in all_roots:
        dl_dir = root / "steamapps" / "downloading" / "1222670"
        if (dl_dir / "Data" / "Client" / "ClientFullBuild0.package").is_file():
            return dl_dir, "downloading"

    return None, "not_found"


@dataclass(frozen=True)
class DBPFEntry:
    type_id: int
    group_id: int
    instance_id: int
    offset: int
    file_size: int
    mem_size: int
    compression: int
    package_path: Path

    @property
    def tgi(self) -> Tuple[int, int, int]:
        return (self.type_id, self.group_id, self.instance_id)


class DBPFArchive:
    """Fast DBPF 2.1 reader keeping one open file descriptor per archive."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self._fh = None
        self.entries: List[DBPFEntry] = []
        self._load_index()

    def __enter__(self) -> "DBPFArchive":
        self._fh = self.path.open("rb")
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        if self._fh is not None:
            self._fh.close()
            self._fh = None

    def _load_index(self) -> None:
        sz = self.path.stat().st_size
        if sz < 96:
            return
        with self.path.open("rb") as f:
            hdr = f.read(96)
            if hdr[:4] != b"DBPF":
                return
            idx_count = struct.unpack_from("<I", hdr, 36)[0]
            idx_size = struct.unpack_from("<I", hdr, 44)[0]
            idx_pos = struct.unpack_from("<Q", hdr, 64)[0]
            if idx_pos == 0:
                idx_pos = struct.unpack_from("<I", hdr, 40)[0]
            if idx_pos == 0 or idx_pos + idx_size > sz:
                return
            f.seek(idx_pos)
            idx_buf = f.read(idx_size)
            if len(idx_buf) < 4 or not any(idx_buf[:16]):
                return

        flags = struct.unpack_from("<I", idx_buf, 0)[0]
        pos = 4
        const_type = const_group = const_inst_hi = const_inst_lo = None
        if flags & 1:
            const_type = struct.unpack_from("<I", idx_buf, pos)[0]; pos += 4
        if flags & 2:
            const_group = struct.unpack_from("<I", idx_buf, pos)[0]; pos += 4
        if flags & 4:
            const_inst_hi = struct.unpack_from("<I", idx_buf, pos)[0]; pos += 4
        if flags & 8:
            const_inst_lo = struct.unpack_from("<I", idx_buf, pos)[0]; pos += 4

        entries: List[DBPFEntry] = []
        unpack_u32 = struct.Struct("<I").unpack_from
        unpack_tail = struct.Struct("<IIIHH").unpack_from
        buf_len = len(idx_buf)

        for _ in range(idx_count):
            if pos + 16 > buf_len:
                break
            if const_type is None:
                rtype = unpack_u32(idx_buf, pos)[0]; pos += 4
            else:
                rtype = const_type
            if const_group is None:
                rgroup = unpack_u32(idx_buf, pos)[0]; pos += 4
            else:
                rgroup = const_group
            if const_inst_hi is None:
                inst_hi = unpack_u32(idx_buf, pos)[0]; pos += 4
            else:
                inst_hi = const_inst_hi
            if const_inst_lo is None:
                inst_lo = unpack_u32(idx_buf, pos)[0]; pos += 4
            else:
                inst_lo = const_inst_lo

            offset, fsize_raw, mem_size, comp_type, _committed = unpack_tail(idx_buf, pos)
            pos += 16
            if comp_type == COMP_DELETED:
                continue
            entries.append(DBPFEntry(
                type_id=rtype,
                group_id=rgroup,
                instance_id=(inst_hi << 32) | inst_lo,
                offset=offset,
                file_size=fsize_raw & 0x7FFFFFFF,
                mem_size=mem_size,
                compression=comp_type,
                package_path=self.path,
            ))
        self.entries = entries

    def read_entry(self, entry: DBPFEntry) -> Optional[bytes]:
        close_after = False
        fh = self._fh
        if fh is None:
            fh = self.path.open("rb")
            close_after = True
        try:
            fh.seek(entry.offset)
            raw = fh.read(entry.file_size)
        finally:
            if close_after:
                fh.close()

        if len(raw) < entry.file_size:
            return None
        if entry.compression == COMP_NONE:
            return raw
        if entry.compression == COMP_ZLIB:
            try:
                return zlib.decompress(raw)
            except zlib.error:
                return None
        return None


@dataclass
class RigBone:
    index: int
    name: str
    parent: int
    opposing_index: int
    name_hash: int
    flags: int
    pos: Tuple[float, float, float]
    quat: Tuple[float, float, float, float]  # (x, y, z, w)
    scale: Tuple[float, float, float]


@dataclass
class Sims4Rig:
    major: int
    minor: int
    bones: List[RigBone]
    name_by_hash: Dict[int, str] = field(default_factory=dict)
    index_by_hash: Dict[int, int] = field(default_factory=dict)
    index_by_name: Dict[str, int] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self.name_by_hash = {b.name_hash: b.name for b in self.bones}
        self.index_by_hash = {b.name_hash: b.index for b in self.bones}
        self.index_by_name = {b.name: b.index for b in self.bones}


def parse_rig(data: bytes) -> Sims4Rig:
    """Parse Sims 4 RIG resource (0x8EAF13DE, v3.x/v4.x)."""
    if len(data) < 12:
        raise ValueError("RIG payload too small")
    major, minor, bone_count = struct.unpack_from("<III", data, 0)
    if major not in (3, 4) or bone_count == 0 or bone_count > 4096:
        raise ValueError(f"Unsupported RIG header: v{major}.{minor}, bones={bone_count}")

    pos = 12
    bones: List[RigBone] = []
    for i in range(bone_count):
        px, py, pz = struct.unpack_from("<3f", data, pos); pos += 12
        qx, qy, qz, qw = struct.unpack_from("<4f", data, pos); pos += 16
        sx, sy, sz = struct.unpack_from("<3f", data, pos); pos += 12
        nlen = struct.unpack_from("<I", data, pos)[0]; pos += 4
        name = data[pos:pos + nlen].decode("ascii", errors="replace"); pos += nlen
        opp, parent, name_hash, flags = struct.unpack_from("<iiII", data, pos); pos += 16
        bones.append(RigBone(
            index=i,
            name=name,
            parent=parent,
            opposing_index=opp,
            name_hash=name_hash,
            flags=flags,
            pos=(px, py, pz),
            quat=_quat_normalize((qx, qy, qz, qw)),
            scale=(sx, sy, sz),
        ))
    return Sims4Rig(major=major, minor=minor, bones=bones)


@dataclass
class ClipHeaderInfo:
    name: str
    tick_duration: float
    tick_count: int
    channel_count: int

    @property
    def duration(self) -> float:
        return self.tick_count * self.tick_duration


def peek_s3clip_header(data: bytes) -> Optional[ClipHeaderInfo]:
    """Quickly extract clip name and timing from a CLIP or CLIP_HEADER resource."""
    idx = data.find(b"_pilC3S_")
    if idx == -1 or idx + 48 > len(data):
        return None
    s3 = data[idx:]
    _ver, _flags, tick_dur, tick_cnt, chan_cnt, _pal_cnt, _off_ch, _off_src, off_name, _off_pal = (
        struct.unpack_from("<IIfIIIIIII", s3, 8)
    )
    if off_name >= len(s3):
        return None
    end_name = s3.find(b"\x00", off_name)
    if end_name == -1:
        end_name = len(s3)
    name = s3[off_name:end_name].decode("ascii", errors="replace")
    return ClipHeaderInfo(
        name=name,
        tick_duration=tick_dur,
        tick_count=tick_cnt,
        channel_count=chan_cnt,
    )


def peek_s3clip_bone_stats(
    data: bytes,
    rig_hashes: Optional[set[int]] = None,
    min_rot_deg: float = 0.5,
    min_pos_m: float = 0.005,
    min_scale_delta: float = 0.01,
) -> Tuple[set[int], bool]:
    """Extract target bone FNV32 hashes and detect static clips from decoded keyframe amplitude."""
    idx = data.find(b"_pilC3S_")
    if idx == -1 or idx + 48 > len(data):
        return set(), True
    s3 = memoryview(data)[idx:]
    _, _, _, _, chan_cnt, pal_cnt, off_chan, _, _, off_pal = struct.unpack_from("<IIfIIIIIII", s3, 8)
    if off_chan + chan_cnt * 20 > len(s3):
        return set(), True

    palette: Optional[Tuple[float, ...]] = None
    min_dot = math.cos(math.radians(min_rot_deg) * 0.5)
    min_pos_sq = min_pos_m * min_pos_m
    min_scale_sq = min_scale_delta * min_scale_delta

    bones: set[int] = set()
    is_moving = False
    for i in range(chan_cnt):
        data_off, target_hash, f_off, f_scale, f_cnt, ctype, stype = struct.unpack_from(
            "<IIffHBB", s3, off_chan + i * 20
        )
        if stype not in (1, 2, 3):
            continue
        bones.add(target_hash)
        if is_moving or f_cnt < 2 or abs(f_scale) <= 1e-5:
            continue
        if rig_hashes is not None and target_hash not in rig_hashes:
            continue

        raw = s3[data_off:]
        if stype == 2 and ctype == 0x14:
            if f_cnt * 12 > len(raw):
                continue
            _, fl, q0, q1, q2, q3 = struct.unpack_from("<HHHHHH", raw, 0)
            x0, y0, z0, w0 = _quat_normalize((
                f_off + (-1.0 if (fl & 1) else 1.0) * (q0 / 4095.0) * f_scale,
                f_off + (-1.0 if (fl & 2) else 1.0) * (q1 / 4095.0) * f_scale,
                f_off + (-1.0 if (fl & 4) else 1.0) * (q2 / 4095.0) * f_scale,
                f_off + (-1.0 if (fl & 8) else 1.0) * (q3 / 4095.0) * f_scale,
            ))
            for fi in range(1, f_cnt):
                _, fl, q0, q1, q2, q3 = struct.unpack_from("<HHHHHH", raw, fi * 12)
                x, y, z, w = _quat_normalize((
                    f_off + (-1.0 if (fl & 1) else 1.0) * (q0 / 4095.0) * f_scale,
                    f_off + (-1.0 if (fl & 2) else 1.0) * (q1 / 4095.0) * f_scale,
                    f_off + (-1.0 if (fl & 4) else 1.0) * (q2 / 4095.0) * f_scale,
                    f_off + (-1.0 if (fl & 8) else 1.0) * (q3 / 4095.0) * f_scale,
                ))
                if abs(x0 * x + y0 * y + z0 * z + w0 * w) < min_dot:
                    is_moving = True
                    break
        elif stype in (1, 3):
            threshold_sq = min_pos_sq if stype == 1 else min_scale_sq
            if ctype == 0x12 and f_cnt * 8 <= len(raw):
                _, fl, packed = struct.unpack_from("<HHI", raw, 0)
                min_x = max_x = f_off + (-1.0 if (fl & 1) else 1.0) * (((packed >> 0) & 0x3FF) / 1023.0) * f_scale
                min_y = max_y = f_off + (-1.0 if (fl & 2) else 1.0) * (((packed >> 10) & 0x3FF) / 1023.0) * f_scale
                min_z = max_z = f_off + (-1.0 if (fl & 4) else 1.0) * (((packed >> 20) & 0x3FF) / 1023.0) * f_scale
                for fi in range(1, f_cnt):
                    _, fl, packed = struct.unpack_from("<HHI", raw, fi * 8)
                    x = f_off + (-1.0 if (fl & 1) else 1.0) * (((packed >> 0) & 0x3FF) / 1023.0) * f_scale
                    y = f_off + (-1.0 if (fl & 2) else 1.0) * (((packed >> 10) & 0x3FF) / 1023.0) * f_scale
                    z = f_off + (-1.0 if (fl & 4) else 1.0) * (((packed >> 20) & 0x3FF) / 1023.0) * f_scale
                    if x < min_x: min_x = x
                    elif x > max_x: max_x = x
                    if y < min_y: min_y = y
                    elif y > max_y: max_y = y
                    if z < min_z: min_z = z
                    elif z > max_z: max_z = z
                dx, dy, dz = max_x - min_x, max_y - min_y, max_z - min_z
                if dx * dx + dy * dy + dz * dz >= threshold_sq:
                    is_moving = True
            elif ctype == 0x03 and pal_cnt > 0 and f_cnt * 10 <= len(raw) and off_pal + pal_cnt * 4 <= len(s3):
                if palette is None:
                    palette = struct.unpack_from(f"<{pal_cnt}f", s3, off_pal)
                plen = len(palette)
                min_x = min_y = min_z = math.inf
                max_x = max_y = max_z = -math.inf
                for fi in range(f_cnt):
                    _, fl, ix, iy, iz = struct.unpack_from("<HHHHH", raw, fi * 10)
                    if ix < plen and iy < plen and iz < plen:
                        x = f_off + (-1.0 if (fl & 1) else 1.0) * palette[ix] * f_scale
                        y = f_off + (-1.0 if (fl & 2) else 1.0) * palette[iy] * f_scale
                        z = f_off + (-1.0 if (fl & 4) else 1.0) * palette[iz] * f_scale
                        if x < min_x: min_x = x
                        if x > max_x: max_x = x
                        if y < min_y: min_y = y
                        if y > max_y: max_y = y
                        if z < min_z: min_z = z
                        if z > max_z: max_z = z
                if min_x <= max_x:
                    dx, dy, dz = max_x - min_x, max_y - min_y, max_z - min_z
                    if dx * dx + dy * dy + dz * dz >= threshold_sq:
                        is_moving = True
    return bones, not is_moving


def peek_s3clip_object_namespaces(data: bytes) -> List[str]:
    """Read referenced object namespaces from the CLIP wrapper header without decoding tracks."""
    if len(data) < 60:
        return []
    version, = struct.unpack_from("<I", data, 0)
    if not 11 <= version <= 18:
        return []
    pos = 56
    end = len(data)

    def uint() -> Optional[int]:
        nonlocal pos
        if pos + 4 > end:
            return None
        val, = struct.unpack_from("<I", data, pos)
        pos += 4
        return val

    def string() -> Optional[str]:
        nonlocal pos
        length = uint()
        if length is None or pos + length > end:
            return None
        val = data[pos : pos + length].decode("utf-8", errors="ignore")
        pos += length
        return val

    if string() is None or string() is None:
        return []
    ns_count = uint()
    if ns_count is None or ns_count > 64:
        return []
    namespaces: List[str] = []
    seen: set[str] = set()
    for _ in range(ns_count):
        ns = string()
        if ns is None:
            return namespaces
        low = ns.lower()
        if low and low not in ("x", "y", "a", "b", "0", "1", "carryobject") and low not in seen:
            seen.add(low)
            namespaces.append(ns)
    ik_count = uint()
    if ik_count is None or ik_count > 256:
        return namespaces
    for _ in range(ik_count):
        if pos + 4 > end:
            break
        pos += 4
        ns = string()
        bone = string()
        if ns is None or bone is None:
            break
        low = ns.lower()
        if low and low not in ("x", "y", "a", "b", "0", "1", "carryobject") and low not in seen:
            seen.add(low)
            namespaces.append(ns)
    return namespaces


def peek_s3clip_bone_hashes(data: bytes) -> set[int]:
    """Quickly extract target bone FNV32 hashes from S3Clip transform channels (stype 1..3)."""
    return peek_s3clip_bone_stats(data)[0]


@dataclass
class BoneTrack:
    bone_hash: int
    positions: List[Tuple[int, Tuple[float, float, float]]] = field(default_factory=list)
    rotations: List[Tuple[int, Tuple[float, float, float, float]]] = field(default_factory=list)
    scales: List[Tuple[int, Tuple[float, float, float]]] = field(default_factory=list)


@dataclass
class IKAssignment:
    chain: int
    slot: int
    namespace: str
    bone: str
    weights: List[Tuple[int, float]] = field(default_factory=list)
    positions: List[Tuple[int, Tuple[float, float, float]]] = field(default_factory=list)
    rotations: List[Tuple[int, Tuple[float, float, float, float]]] = field(default_factory=list)


@dataclass
class ReferenceFrameChange:
    time: float
    namespace: int
    rotation: Tuple[float, float, float, float]
    position: Tuple[float, float, float]


@dataclass
class Sims4Clip:
    name: str
    source_name: str
    tick_duration: float
    tick_count: int
    tracks: Dict[int, BoneTrack]  # keyed by bone FNV32 hash
    ik_assignments: List[IKAssignment] = field(default_factory=list)
    reference_namespace: int = 0
    initial_position: Tuple[float, float, float] = (0, 0, 0)
    initial_rotation: Tuple[float, float, float, float] = (0, 0, 0, 1)
    clip_duration: float = 0
    parent_events: List[Tuple[float, int, int, int]] = field(default_factory=list)
    reference_frame_changes: List[ReferenceFrameChange] = field(default_factory=list)
    actor_namespace: str = ""
    sound_events: List[Tuple[float, str]] = field(default_factory=list)
    visibility_events: List[Tuple[float, int, bool]] = field(default_factory=list)
    explicit_namespaces: List[str] = field(default_factory=list)

    @property
    def fps(self) -> float:
        return (1.0 / self.tick_duration) if self.tick_duration > 1e-6 else 30.0

    @property
    def duration(self) -> float:
        return self.tick_count * self.tick_duration


def _quat_normalize(q: Tuple[float, float, float, float]) -> Tuple[float, float, float, float]:
    n = math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3])
    if n < 1e-12:
        return (0.0, 0.0, 0.0, 1.0)
    return (q[0] / n, q[1] / n, q[2] / n, q[3] / n)


def parse_clip(data: bytes, *, include_ik: bool = False, include_events: bool = False) -> Sims4Clip:
    """
    Parse Sims 4 CLIP resource (0x6B20C4F3) by decoding its embedded _pilC3S_
    (S3Clip v2) skeletal animation block.

    Supports all bone transform channel encodings observed in Sims 4:
      - 0x14 (F4_Normalized): 12-bit quantized quaternions + 4 sign bits in flags
      - 0x12 (F3_Normalized): 3x10-bit packed vec3 + 3 sign bits in flags
      - 0x03 (F3_Palette):    3x uint16 palette indices + 3 sign bits in flags
      - 0x0b (Const Vec3):    constant (f_off, f_off, f_off)
      - 0x0c (Const Quat):    constant normalized (f_off, f_off, f_off, f_off)
      - 0x11 (Identity Quat): (0, 0, 0, 1)
    """
    idx = data.find(b"_pilC3S_")
    if idx == -1:
        raise ValueError("Missing _pilC3S_ codec block in CLIP resource")
    s3 = data[idx:]
    if len(s3) < 48:
        raise ValueError("Truncated _pilC3S_ header")

    (
        _ver,
        _flags,
        tick_dur,
        tick_cnt,
        chan_cnt,
        pal_cnt,
        off_chan,
        off_src,
        off_name,
        off_pal,
    ) = struct.unpack_from("<IIfIIIIIII", s3, 8)

    def read_cstr(offset: int) -> str:
        if offset >= len(s3):
            return ""
        end = s3.find(b"\x00", offset)
        if end == -1:
            end = len(s3)
        return s3[offset:end].decode("ascii", errors="replace")

    clip_name = read_cstr(off_name)
    source_name = read_cstr(off_src)

    palette: Tuple[float, ...] = ()
    if pal_cnt > 0 and off_pal + pal_cnt * 4 <= len(s3):
        palette = struct.unpack_from(f"<{pal_cnt}f", s3, off_pal)

    channels = [
        struct.unpack_from("<IIffHBB", s3, off_chan + i * 20)
        for i in range(chan_cnt)
    ]

    tracks: Dict[int, BoneTrack] = {}
    # IK streams reuse the vector/quaternion codecs with slot-indexed subtypes.
    # CLIP wrapper layout: https://github.com/thepancake1/_s4animtools/blob/rewrite/clip_processing/clip_header.py
    chains = ("b__L_Hand__", "b__R_Hand__", "b__L_Foot__", "b__R_Foot__", "b__ROOT_bind__")
    ik_tracks: Dict[Tuple[int, int], IKAssignment] = {}
    metadata = {}
    if include_ik or include_events:
        version, _, duration, *offset, reference = struct.unpack_from("<IIf7fI", data)
        if not 11 <= version <= 18:
            raise ValueError(f"{clip_name}: unsupported CLIP wrapper version {version}")
        pos = 56

        def uint():
            nonlocal pos
            value, = struct.unpack_from("<I", data, pos)
            pos += 4
            return value

        def string():
            nonlocal pos
            length = uint()
            value = data[pos:pos + length].decode("utf-8")
            pos += length
            return value

        string()  # CLIP name
        actor_namespace = string()
        explicit_namespaces = [string() for _ in range(uint())]
        for _ in range(uint()):
            chain, slot = struct.unpack_from("<HH", data, pos)
            pos += 4
            namespace, bone = string(), string()
            if include_ik:
                ik_tracks[fnv32(chains[chain]), slot] = IKAssignment(chain, slot, namespace, bone)
        metadata = dict(ik_assignments=list(ik_tracks.values()), reference_namespace=reference,
                        initial_rotation=tuple(offset[:4]), initial_position=tuple(offset[4:]),
                        clip_duration=duration, actor_namespace=actor_namespace, explicit_namespaces=explicit_namespaces)
        if include_events:
            events = []
            reference_frame_changes = []
            sound_events = []
            visibility_events = []
            # CLIP wrapper events consist of a type, a payload size and the payload.
            for _ in range(uint()):
                event_type, size = uint(), uint()
                if pos + size > idx:
                    raise ValueError(f"{clip_name}: truncated CLIP event")
                if event_type == 1:
                    if size < 24:
                        raise ValueError(f"{clip_name}: truncated parent event")
                    events.append(struct.unpack_from("<fIII", data, pos + 8))
                elif event_type == 3:
                    if size >= 16:
                        time, name_len = struct.unpack_from("<fI", data, pos + 8)
                        if 0 < name_len and 16 + name_len <= size:
                            sound_name = data[pos + 16:pos + 16 + name_len].decode("utf-8", errors="replace").rstrip("\x00")
                        else:
                            # Fixed-size null-terminated C string (Sims 4 Studio / WickedWhims).
                            sound_name = data[pos + 12:pos + size].split(b"\x00", 1)[0].decode("utf-8", errors="replace")
                        if sound_name:
                            sound_events.append((time, sound_name))
                elif event_type == 6:
                    if size < 17:
                        raise ValueError(f"{clip_name}: truncated visibility event")
                    time, namespace_hash, visible = struct.unpack_from("<fIB", data, pos + 8)
                    visibility_events.append((time, namespace_hash, bool(visible)))
                elif event_type == 12:
                    if size < 44:
                        raise ValueError(f"{clip_name}: truncated reference frame change")
                    time, namespace, *transform = struct.unpack_from("<fI7f", data, pos + 8)
                    reference_frame_changes.append(ReferenceFrameChange(
                        time, namespace, tuple(transform[:4]), tuple(transform[4:]),
                    ))
                pos += size
            metadata["parent_events"] = events
            metadata["reference_frame_changes"] = reference_frame_changes
            metadata["sound_events"] = sound_events
            metadata["visibility_events"] = visibility_events

    for i, ch in enumerate(channels):
        data_off, target_hash, f_off, f_scale, f_cnt, ctype, stype = ch
        raw = memoryview(s3)[data_off:]
        if stype in (1, 2, 3):
            track = tracks.setdefault(target_hash, BoneTrack(bone_hash=target_hash))
        elif include_ik and 14 <= stype < 25:
            assignment = ik_tracks.get((target_hash, stype - 14))
            if assignment:
                if ctype == 9:
                    assignment.weights.append((0, f_off))
                elif ctype == 5:
                    for fi in range(f_cnt):
                        tick, flags, value = struct.unpack_from("<HHB", raw, fi * 6)
                        sign = -1 if flags & 1 else 1
                        assignment.weights.append((tick, f_off + sign * value / 255 * f_scale))
                else:
                    raise ValueError(f"{clip_name}: unsupported IK weight codec {ctype:#x}")
            continue
        elif include_ik and stype >= 25:
            slot, rotation = divmod(stype - 25, 2)
            track = ik_tracks.get((target_hash, slot))
            if track is None:
                continue  # Codec reserves streams for unbound slots.
            stype = 2 if rotation else 1
            if ctype not in ((0x14, 0x0C, 0x11) if rotation else (0x03, 0x12, 0x0B)):
                raise ValueError(f"{clip_name}: unsupported IK transform codec {ctype:#x}")
        else:
            continue

        if stype in (1, 3):
            dest = track.positions if stype == 1 else track.scales
            if ctype == 0x12 and f_cnt > 0:
                for fi in range(f_cnt):
                    tick, fl, packed = struct.unpack_from("<HHI", raw, fi * 8)
                    x = f_off + (-1.0 if (fl & 1) else 1.0) * (((packed >> 0) & 0x3FF) / 1023.0) * f_scale
                    y = f_off + (-1.0 if (fl & 2) else 1.0) * (((packed >> 10) & 0x3FF) / 1023.0) * f_scale
                    z = f_off + (-1.0 if (fl & 4) else 1.0) * (((packed >> 20) & 0x3FF) / 1023.0) * f_scale
                    dest.append((tick, (x, y, z)))
            elif ctype == 0x03 and f_cnt > 0 and palette:
                plen = len(palette)
                for fi in range(f_cnt):
                    tick, fl, ix, iy, iz = struct.unpack_from("<HHHHH", raw, fi * 10)
                    if ix < plen and iy < plen and iz < plen:
                        x = f_off + (-1.0 if (fl & 1) else 1.0) * palette[ix] * f_scale
                        y = f_off + (-1.0 if (fl & 2) else 1.0) * palette[iy] * f_scale
                        z = f_off + (-1.0 if (fl & 4) else 1.0) * palette[iz] * f_scale
                        dest.append((tick, (x, y, z)))
            elif ctype == 0x0B:
                dest.append((0, (f_off, f_off, f_off)))

        elif stype == 2:
            if ctype == 0x14 and f_cnt > 0:
                for fi in range(f_cnt):
                    tick, fl, q0, q1, q2, q3 = struct.unpack_from("<HHHHHH", raw, fi * 12)
                    x = f_off + (-1.0 if (fl & 1) else 1.0) * (q0 / 4095.0) * f_scale
                    y = f_off + (-1.0 if (fl & 2) else 1.0) * (q1 / 4095.0) * f_scale
                    z = f_off + (-1.0 if (fl & 4) else 1.0) * (q2 / 4095.0) * f_scale
                    w = f_off + (-1.0 if (fl & 8) else 1.0) * (q3 / 4095.0) * f_scale
                    track.rotations.append((tick, _quat_normalize((x, y, z, w))))
            elif ctype == 0x0C:
                track.rotations.append((0, _quat_normalize((f_off, f_off, f_off, f_off))))
            elif ctype == 0x11:
                track.rotations.append((0, (0.0, 0.0, 0.0, 1.0)))

    return Sims4Clip(
        name=clip_name,
        source_name=source_name,
        tick_duration=tick_dur,
        tick_count=tick_cnt,
        tracks=tracks,
        **metadata,
    )


def stitch_locomotion_pair(clip_left: Sims4Clip, clip_right: Sims4Clip, stitched_name: str) -> Sims4Clip:
    """
    Concatenate a Sims 4 half-stride pair (LFoot + RFoot) into one seamless,
    in-place full-stride looping cycle.

    The last tick of clip_left matches tick 0 of clip_right, and the last tick
    of clip_right matches tick 0 of clip_left; we omit duplicate boundary ticks
    and close the loop cleanly at the final tick.
    """
    stride_a = max(1, clip_left.tick_count - 1)
    stride_b = max(1, clip_right.tick_count - 1)
    total_ticks = stride_a + stride_b + 1

    all_hashes = set(clip_left.tracks.keys()) | set(clip_right.tracks.keys())
    merged: Dict[int, BoneTrack] = {}

    def merge_channel(
        seq_a: Sequence[Tuple[int, Tuple]],
        seq_b: Sequence[Tuple[int, Tuple]],
    ) -> List[Tuple[int, Tuple]]:
        out: List[Tuple[int, Tuple]] = []
        for t, val in seq_a:
            if t < stride_a:
                out.append((t, val))
        for t, val in seq_b:
            if t < stride_b:
                out.append((stride_a + t, val))
        # Close loop with tick 0 of seq_a (or last value if only 1 frame)
        if seq_a:
            out.append((stride_a + stride_b, seq_a[0][1]))
        elif out:
            out.append((stride_a + stride_b, out[0][1]))
        return out

    for h in all_hashes:
        ta = clip_left.tracks.get(h)
        tb = clip_right.tracks.get(h)
        bt = BoneTrack(
            bone_hash=h,
            positions=merge_channel(ta.positions if ta else (), tb.positions if tb else ()),
            rotations=merge_channel(ta.rotations if ta else (), tb.rotations if tb else ()),
            scales=merge_channel(ta.scales if ta else (), tb.scales if tb else ()),
        )
        merged[h] = bt

    return Sims4Clip(
        name=stitched_name,
        source_name=f"{clip_left.name} + {clip_right.name}",
        tick_duration=clip_left.tick_duration,
        tick_count=total_ticks,
        tracks=merged,
    )
