#!/usr/bin/env python3
"""Extract WickedWhims custom audio (AUDT -> SNS -> OGG) for clips with sound events.

Scans `sources_backup/wickedwhims/clips/*.clip` with the fixed `event_type == 3`
parser (supporting both length-prefixed EA strings and fixed 128-byte null-
terminated C strings from Sims 4 Studio / WW), resolves referenced `0xFD04E3BE`
(PROPx/AUDT) resources to `0x01A527DB` (EALayer3 SNR+SNS) streams across all
WW `.package` files, decodes them to `public/audio/sims4/ww/*.ogg`, and merges
them into `public/audio/sims4/manifest.json`.
"""
from __future__ import annotations

import json
import re
import struct
import sys
import tempfile
from pathlib import Path
from typing import Dict, List, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
sys.path.insert(0, str(SCRIPT_DIR))

from extract_sims4_audio import decode_sns_to_ogg, find_vgmstream, read_propx_sns_ids  # noqa: E402
from sims4_formats import DBPFArchive, DBPFEntry, fnv64, parse_clip  # noqa: E402

PROPX_TYPE = 0xFD04E3BE
SNS_TYPE = 0x01A527DB


def safe_filename(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("_")


def parse_sound_events_fast(data: bytes) -> List[Tuple[float, str]]:
    """Fast header-only parser for event_type == 3 sound events (avoids decoding tracks)."""
    idx = data.find(b"_pilC3S_")
    if idx < 0:
        idx = data.find(b"_3PC")
    if idx < 0:
        return []
    pos = 56
    if pos + 8 > idx:
        return []

    def uint() -> int:
        nonlocal pos
        v = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        return v

    def skip_str() -> None:
        nonlocal pos
        n = uint()
        pos += n

    try:
        skip_str()  # clip name
        skip_str()  # actor namespace
        for _ in range(uint()):
            skip_str()
        for _ in range(uint()):
            pos += 4
            skip_str()
            skip_str()
        event_count = uint()
        events: List[Tuple[float, str]] = []
        for _ in range(event_count):
            if pos + 8 > idx:
                break
            event_type, size = uint(), uint()
            if pos + size > idx:
                break
            if event_type == 3 and size >= 16:
                time, name_len = struct.unpack_from("<fI", data, pos + 8)
                if 0 < name_len and 16 + name_len <= size:
                    sound_name = data[pos + 16:pos + 16 + name_len].decode("utf-8", errors="replace").rstrip("\x00")
                else:
                    sound_name = data[pos + 12:pos + size].split(b"\x00", 1)[0].decode("utf-8", errors="replace")
                if sound_name:
                    events.append((time, sound_name))
            pos += size
        return sorted(events, key=lambda item: item[0])
    except Exception:
        return []


def main() -> None:
    vgmstream = find_vgmstream()
    ww_dir = REPO_ROOT / "sources_backup" / "wickedwhims"
    clip_dir = ww_dir / "clips"
    out_dir = REPO_ROOT / "public" / "audio" / "sims4"
    ww_out_dir = out_dir / "ww"
    ww_out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = out_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.is_file() else {"clips": {}, "sounds": {}}

    # 1. Index all AUDT & SNS inside WW packages
    ww_pkgs = sorted(ww_dir.rglob("*.package"))
    audt_index: Dict[int, Tuple[Path, DBPFEntry]] = {}
    sns_index: Dict[int, Tuple[Path, DBPFEntry]] = {}
    for pkg in ww_pkgs:
        with DBPFArchive(pkg) as arc:
            for e in arc.entries:
                if e.type_id == PROPX_TYPE:
                    audt_index.setdefault(e.instance_id, (pkg, e))
                elif e.type_id == SNS_TYPE:
                    sns_index.setdefault(e.instance_id, (pkg, e))
    print(f"Indexed WW packages ({len(ww_pkgs)}): {len(audt_index)} AUDT, {len(sns_index)} SNS")

    # 2. Fast-scan all WW clips for sound_events
    clip_files = sorted(clip_dir.glob("*.clip"))
    clip_events: Dict[str, List[Tuple[float, str]]] = {}
    all_event_names = set()
    for p in clip_files:
        evs = parse_sound_events_fast(p.read_bytes())
        if evs:
            clip_events[p.stem] = evs
            for _, s in evs:
                all_event_names.add(s)
    print(f"WW clips with sound events: {len(clip_events)} / {len(clip_files)} ({len(all_event_names)} unique events)")

    # 3. Resolve event names -> SNS IDs inside WW AUDT index
    event_to_sns: Dict[str, List[int]] = {}
    for ev_name in sorted(all_event_names):
        h = fnv64(ev_name)
        for cand in (h, h | (1 << 63), h & 0x7FFFFFFFFFFFFFFF):
            info = audt_index.get(cand)
            if not info:
                continue
            pkg, entry = info
            with DBPFArchive(pkg) as arc:
                raw = arc.read_entry(entry)
            if not raw:
                continue
            _, sns_ids = read_propx_sns_ids(raw)
            valid = [sid for sid in sns_ids if sid in sns_index]
            if valid:
                event_to_sns[ev_name] = valid
                break

    print(f"WW events resolved to WW SNS audio: {len(event_to_sns)} / {len(all_event_names)}")

    # 4. Decode unique SNS streams (up to 1 stream per event to stay lightweight)
    decoded_by_sns: Dict[int, str] = {}
    sounds: Dict[str, List[str]] = dict(manifest.get("sounds", {}))
    new_ogg = 0
    with tempfile.TemporaryDirectory(prefix="ww_audio_") as tmp:
        tmp_dir = Path(tmp)
        for ev_name, sns_ids in sorted(event_to_sns.items()):
            sid = sns_ids[0]
            if sid in decoded_by_sns:
                sounds[ev_name] = [decoded_by_sns[sid]]
                continue
            pkg, entry = sns_index[sid]
            with DBPFArchive(pkg) as arc:
                raw_sns = arc.read_entry(entry)
            if not raw_sns:
                continue
            fname = f"{safe_filename(ev_name)}.ogg"
            out_ogg = ww_out_dir / fname
            if not out_ogg.is_file():
                if not decode_sns_to_ogg(vgmstream, raw_sns, out_ogg, tmp_dir):
                    continue
                new_ogg += 1
            url = f"/audio/sims4/ww/{fname}"
            decoded_by_sns[sid] = url
            sounds[ev_name] = [url]

    # 5. Merge into manifest.json (also keep existing EA sounds like foot_step / foot_stepcas!)
    clips: Dict[str, List[Dict[str, object]]] = dict(manifest.get("clips", {}))
    ww_linked = 0
    for clip_key, evs in sorted(clip_events.items()):
        mapped = [
            {"time": round(t, 4), "event": ev, "urls": sounds[ev]}
            for t, ev in evs
            if sounds.get(ev)
        ]
        if mapped:
            clips[clip_key] = mapped
            ww_linked += 1

    manifest_path.write_text(
        json.dumps({"clips": clips, "sounds": sounds}, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"Decoded {new_ogg} new WW OGG files into {ww_out_dir}")
    print(f"Linked {ww_linked} WW clips into {manifest_path} (total clips with audio: {len(clips)})")


if __name__ == "__main__":
    main()
