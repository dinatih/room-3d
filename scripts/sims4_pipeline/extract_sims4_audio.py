#!/usr/bin/env python3
"""Extract Sims 4 sound events and decoded OGG audio for `_audio` clips.

Reads `event_type == 3` sound events from CLIP headers, resolves `0xFD04E3BE`
(PROPx) audio definitions to `0x01A527DB` (EA SNR+SNS / EALayer3) streams,
decodes them with `vgmstream-cli`, converts them to OGG Vorbis with `ffmpeg`,
and writes `public/audio/sims4/manifest.json`.
"""
from __future__ import annotations

import json
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Dict, List, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
sys.path.insert(0, str(SCRIPT_DIR))

from sims4_formats import DBPFArchive, DBPFEntry, discover_sims4_dir, fnv64, parse_clip  # noqa: E402

PROPX_TYPE = 0xFD04E3BE
SNS_TYPE = 0x01A527DB
VOICE_SUFFIXES = ("fa", "fb", "fc", "ma", "mb", "mc")


def find_vgmstream() -> str:
    on_path = shutil.which("vgmstream-cli")
    if on_path:
        return on_path
    local = Path.home() / ".local" / "bin" / "vgmstream-cli"
    if local.is_file():
        return str(local)
    raise FileNotFoundError("vgmstream-cli introuvable (PATH ou ~/.local/bin/vgmstream-cli).")


def read_propx_sns_ids(raw: bytes) -> Tuple[int, List[int]]:
    if len(raw) < 14:
        return 0, []
    parent = struct.unpack_from("<Q", raw, 2)[0]
    count = struct.unpack_from("<I", raw, 10)[0]
    ids: List[int] = []
    for i in range(count):
        off = 14 + i * 8
        if off + 8 > len(raw):
            break
        ids.append(struct.unpack_from("<Q", raw, off)[0])
    return parent, ids


def decode_sns_to_ogg(vgmstream: str, raw_sns: bytes, out_ogg: Path, tmp_dir: Path) -> bool:
    snr_path = tmp_dir / "stream.snr"
    wav_path = tmp_dir / "stream.wav"
    snr_path.write_bytes(raw_sns)
    if wav_path.exists():
        wav_path.unlink()
    r1 = subprocess.run([vgmstream, "-o", str(wav_path), str(snr_path)], capture_output=True)
    if r1.returncode != 0 or not wav_path.is_file():
        return False
    out_ogg.parent.mkdir(parents=True, exist_ok=True)
    r2 = subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav_path),
         "-c:a", "libvorbis", "-q:a", "4", str(out_ogg)],
        capture_output=True,
    )
    return r2.returncode == 0 and out_ogg.is_file()


def main() -> None:
    sims4_dir, status = discover_sims4_dir()
    if not sims4_dir:
        raise SystemExit(f"Installation Sims 4 introuvable ({status}).")
    vgmstream = find_vgmstream()
    print(f"Sims 4 : {sims4_dir}")
    print(f"Décodeur : {vgmstream}")

    catalog_path = REPO_ROOT / "public" / "animations" / "sims4" / "catalog.json"
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    pkgs = catalog["packages"]
    audio_clips = [row for row in catalog["clips"] if "_audio" in row[0].lower() or "_sing" in row[0].lower()]
    print(f"Clips _audio / _sing détectés : {len(audio_clips)}")

    clip_events: Dict[str, List[Tuple[float, str]]] = {}
    all_event_names = set()
    for row in audio_clips:
        name, pkg_idx, off, sz, comp = row[0], row[5], row[6], row[7], row[8]
        pkg_path = sims4_dir / pkgs[pkg_idx]
        with DBPFArchive(pkg_path) as arc:
            raw = arc.read_entry(DBPFEntry(0, 0, 0, off, sz, 0, comp, pkg_path))
        parsed = parse_clip(raw, include_events=True)
        events = sorted(parsed.sound_events, key=lambda item: item[0])
        clip_events[name] = events
        for _, ev_name in events:
            all_event_names.add(ev_name)

    # Map candidate voice PROPx hashes -> (event_name, voice_suffix)
    voice_targets: Dict[int, Tuple[str, str]] = {}
    base_events: Dict[int, str] = {}
    for ev in all_event_names:
        if ev.startswith("vo_"):
            for suf in VOICE_SUFFIXES:
                h = fnv64(f"{ev}_{suf}") | (1 << 63)
                voice_targets[h] = (ev, suf)
        else:
            h = fnv64(ev)
            base_events[h] = ev
            base_events[h | (1 << 63)] = ev
            base_events[h & 0x7FFFFFFFFFFFFFFF] = ev

    # Scan all base + EP/GP/SP/FP packages, Delta before Full so patches win
    all_pkgs = list(sims4_dir.rglob("*.package"))
    db_pkgs = sorted(
        all_pkgs,
        key=lambda p: (0 if "deltabuild" in p.name.lower() else 1, p.relative_to(sims4_dir).as_posix().lower()),
    )

    # First pass: index PROPx hits + SNS entries across Delta/FullBuild (Delta first wins)
    propx_by_voice: Dict[Tuple[str, str], Tuple[Path, DBPFEntry]] = {}
    base_propx_ids: Dict[int, str] = {}
    sns_index: Dict[int, Tuple[Path, DBPFEntry]] = {}
    foot_children: Dict[str, List[Tuple[Path, DBPFEntry]]] = {}

    for pkg in db_pkgs:
        with DBPFArchive(pkg) as arc:
            for e in arc.entries:
                if e.type_id == SNS_TYPE:
                    sns_index.setdefault(e.instance_id, (pkg, e))
                elif e.type_id == PROPX_TYPE:
                    if e.instance_id in voice_targets:
                        key = voice_targets[e.instance_id]
                        propx_by_voice.setdefault(key, (pkg, e))
                    if e.instance_id in base_events:
                        base_propx_ids[e.instance_id] = base_events[e.instance_id]

    # Second pass: find concrete child PROPx entries for base events (foot_step / foot_stepcas)
    for pkg in db_pkgs:
        with DBPFArchive(pkg) as arc:
            for e in arc.entries:
                if e.type_id != PROPX_TYPE:
                    continue
                if e.file_size < 14 or e.file_size > 4096:
                    continue
                raw = arc.read_entry(e)
                if not raw:
                    continue
                parent, sns_ids = read_propx_sns_ids(raw)
                if parent in base_propx_ids and sns_ids:
                    ev_name = base_propx_ids[parent]
                    if len(foot_children.get(ev_name, [])) < 12:
                        foot_children.setdefault(ev_name, []).append((pkg, e))

    out_dir = REPO_ROOT / "public" / "audio" / "sims4"
    out_dir.mkdir(parents=True, exist_ok=True)
    sound_files: Dict[str, List[str]] = {}
    decoded_cache: Dict[int, str] = {}

    def extract_sns(sns_id: int, rel_name: str, tmp_dir: Path) -> str | None:
        if sns_id in decoded_cache:
            return decoded_cache[sns_id]
        entry_info = sns_index.get(sns_id)
        if not entry_info:
            return None
        pkg, entry = entry_info
        with DBPFArchive(pkg) as arc:
            raw_sns = arc.read_entry(entry)
        if not raw_sns:
            return None
        out_ogg = out_dir / rel_name
        if not out_ogg.is_file():
            if not decode_sns_to_ogg(vgmstream, raw_sns, out_ogg, tmp_dir):
                return None
        url = f"/audio/sims4/{rel_name}"
        decoded_cache[sns_id] = url
        return url

    with tempfile.TemporaryDirectory(prefix="sims4_audio_") as tmp:
        tmp_dir = Path(tmp)

        # Extract footsteps (4 clean variants per footstep event)
        for ev_name, children in sorted(foot_children.items()):
            urls: List[str] = []
            seen_sns = set()
            for pkg, entry in children:
                if len(urls) >= 4:
                    break
                with DBPFArchive(pkg) as arc:
                    raw = arc.read_entry(entry)
                if not raw:
                    continue
                _, sns_ids = read_propx_sns_ids(raw)
                for sid in sns_ids:
                    if sid in seen_sns:
                        continue
                    seen_sns.add(sid)
                    url = extract_sns(sid, f"{ev_name}_{len(urls) + 1:02d}.ogg", tmp_dir)
                    if url:
                        urls.append(url)
                        break
            if urls:
                sound_files[ev_name] = urls
                print(f"  {ev_name}: {len(urls)} fichiers extraits")

        # Extract voices (up to 1 variant per voice suffix that exists, preferring fa/ma first)
        for ev_name in sorted(n for n in all_event_names if n.startswith("vo_")):
            urls: List[str] = []
            # Pick up to 1 female + 1 male voice variant (first available each)
            for group_sufs in (("fa", "fb", "fc"), ("ma", "mb", "mc")):
                for suf in group_sufs:
                    info = propx_by_voice.get((ev_name, suf))
                    if not info:
                        continue
                    pkg, entry = info
                    with DBPFArchive(pkg) as arc:
                        raw = arc.read_entry(entry)
                    if not raw:
                        continue
                    _, sns_ids = read_propx_sns_ids(raw)
                    for sid in sns_ids:
                        url = extract_sns(sid, f"{ev_name}_{suf}.ogg", tmp_dir)
                        if url:
                            urls.append(url)
                            break
                    if urls and any(u.endswith(f"_{suf}.ogg") for u in urls):
                        break
            if urls:
                sound_files[ev_name] = urls
                print(f"  {ev_name}: {len(urls)} fichiers extraits ({', '.join(Path(u).name for u in urls)})")
            else:
                print(f"  {ev_name}: aucun flux audio résolu")

    manifest_clips: Dict[str, List[Dict[str, object]]] = {}
    for clip_name, events in sorted(clip_events.items()):
        manifest_clips[clip_name] = [
            {"time": round(t, 4), "event": ev, "urls": sound_files.get(ev, [])}
            for t, ev in events
            if sound_files.get(ev)
        ]

    manifest_path = out_dir / "manifest.json"
    existing_manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.is_file() else {}
    merged_clips = dict(existing_manifest.get("clips", {}))
    merged_sounds = dict(existing_manifest.get("sounds", {}))
    merged_sounds.update(sound_files)
    for clip_name, ev_list in manifest_clips.items():
        if ev_list or clip_name not in merged_clips:
            merged_clips[clip_name] = ev_list
    manifest_path.write_text(
        json.dumps({"clips": dict(sorted(merged_clips.items())), "sounds": dict(sorted(merged_sounds.items()))}, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    total_ogg = len(list(out_dir.glob("*.ogg")))
    print(f"\nTerminé : {total_ogg} fichiers OGG dans {out_dir}")
    print(f"Manifest : {manifest_path}")


if __name__ == "__main__":
    main()
