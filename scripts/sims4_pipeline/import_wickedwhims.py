"""Build the local room-3d scene catalog from WickedWhims animation packages."""
import argparse
import hashlib
import json
import math
import os
import struct
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

from sims4_formats import DBPFArchive, TYPE_CLIP, discover_sims4_dir, parse_clip, parse_rig
from sims4_ondemand_worker import keep_initial_reference_frame, write_aurig_animation_glb
from export_sims4_mixamo_clips import build_canonical_mixamo_rest, retarget_clip_to_mixamo, write_mixamo_animation_glb

ROOT = Path(__file__).resolve().parents[2]
SNIPPET = 0x7DF2169C


def fields(node):
    return {element.attrib["n"]: (element.text or "").strip() for element in node.findall("T")}


def collect(packages):
    clips, scenes = {}, {}
    for package in packages:
        with DBPFArchive(package) as archive:
            for entry in archive.entries:
                if entry.type_id == TYPE_CLIP:
                    data = archive.read_entry(entry)
                    # Tuning references the wrapper's UTF-8 name. The embedded
                    # S3 animation can have a different name assigned by its exporter.
                    if not data or len(data) < 60:
                        raise ValueError(f"Truncated CLIP {entry.instance_id:#x} in {package}")
                    length, = struct.unpack_from("<I", data, 56)
                    if length == 0 or length > len(data) - 60:
                        raise ValueError(f"Invalid CLIP name in {package} at {entry.offset}")
                    name = data[60:60 + length].decode()
                    if name in clips and clips[name] != data:
                        raise ValueError(f"Conflicting CLIP {name} in {package}")
                    clips[name] = data
                elif entry.type_id == SNIPPET:
                    root = ET.fromstring(archive.read_entry(entry))
                    for index, scene in enumerate(root.findall("./L[@n='animations_list']/U")):
                        key = f"{root.attrib['s']}/{index}"
                        if key in scenes:
                            raise ValueError(f"Duplicate tuning {key} in {package}")
                        scenes[key] = (scene, package.stem)
    return clips, scenes


def export(packages, output, *, defer=False, keep_going=False):
    clips, tunings = collect(packages)
    if not tunings:
        raise ValueError("No animations_list scene tuning in the supplied packages")
    if not defer:
        catalog = json.loads((ROOT / "public/animations/sims4/catalog.json").read_text())
        game, _ = discover_sims4_dir()
        meta = catalog["rig"]
        with DBPFArchive(game / meta["pkg"]) as archive:
            rig = parse_rig(archive.read_entry(next(e for e in archive.entries if e.offset == meta["offset"])))
        rest, axes, _ = build_canonical_mixamo_rest(rig)
    output.mkdir(parents=True, exist_ok=True)
    records = []
    with tempfile.TemporaryDirectory(dir=output) as temp:
        staging = Path(temp)
        for key, (tuning, source_package) in tunings.items():
            try:
                data = fields(tuning)
                actors = []
                for item in tuning.findall("./L[@n='animation_actors_list']/U"):
                    actor = fields(item)
                    name = actor.get("animation_clip_name") or actor["animation_name"]
                    raw = clips[name]
                    digest = hashlib.sha256(key.encode() + actor["actor_id"].encode() + raw).hexdigest()[:24]
                    asset = f"ww-{digest}"
                    if defer:
                        header = raw.find(b"_pilC3S_")
                        if header == -1 or len(raw) - header < 48:
                            raise ValueError(f"Invalid S3 clip header for {name} in {key}")
                        tick_duration, tick_count = struct.unpack_from("<fI", raw, header + 16)
                        raw_dir = ROOT / "sources_backup/wickedwhims/clips"
                        raw_dir.mkdir(parents=True, exist_ok=True)
                        raw_path = raw_dir / f"{asset}.clip"
                        if not raw_path.exists():
                            raw_path.write_bytes(raw)
                    else:
                        clip = parse_clip(raw, include_events=True)
                        tick_duration, tick_count = clip.tick_duration, clip.tick_count
                        times, hips, rotations, positions = retarget_clip_to_mixamo(rig, clip, axes)
                        keep_initial_reference_frame(clip, rig)
                        write_aurig_animation_glb(staging / f"{asset}.aurig.glb", rig, clip)
                        write_mixamo_animation_glb(staging / f"{asset}.glb", asset, rest, times, hips, rotations, positions)
                    actors.append({
                        "id": int(actor["actor_id"]),
                        "clip": name,
                        "asset": asset,
                        # At zero object yaw WW applies x along the object's forward
                        # (+Z) and z along forward rotated by +90 degrees (+X).
                        "position": [100 * float(actor.get(f"animation_{axis}_offset") or 0) for axis in "zyx"],
                        "yaw": math.radians(float(actor.get("animation_angle_offset") or actor.get("animation_facing_offset") or 0)),
                        "duration": (max(2, tick_count) - 1) * tick_duration,
                        "ticks": tick_count,
                    })
                actors.sort(key=lambda actor: actor["id"])
                if not actors or len({actor["id"] for actor in actors}) != len(actors):
                    raise ValueError(f"Invalid actor list in {key}")
                duration = max(actor["duration"] for actor in actors)
                if data.get("animation_loops", "1") == "1":
                    duration -= float(data.get("animation_negative_duration_offset") or 0)
                if duration <= 0 or not math.isfinite(duration):
                    raise ValueError(f"Invalid scene duration {duration} in {key}")
                locations = data.get("animation_locations", "").split(",")
                custom_locations = [
                    loc.strip()
                    for loc in data.get("animation_custom_locations", "").split(",")
                    if loc.strip() and loc.strip().upper() != "NONE"
                ]
                records.append({
                    "id": key,
                    "source": "WickedWhims",
                    "sourcePackage": source_package,
                    "label": data.get("animation_raw_display_name") or data.get("animation_stage_name") or key,
                    "actors": actors,
                    "locations": [location.strip() for location in locations if location.strip()],
                    **({"customLocations": custom_locations} if custom_locations else {}),
                    "duration": duration,
                    "objectClip": data.get("object_animation_clip_name"),
                    "stage": data.get("animation_stage_name"),
                    "nextStages": data.get("animation_next_stages"),
                    "props": [fields(item) for item in tuning.findall("./L[@n='animation_props_list']/U")],
                })
            except (KeyError, ValueError, struct.error) as error:
                if not keep_going:
                    raise
                print(f"Skipped scene {key}: {error}", file=sys.stderr)
        for file in staging.glob("*.glb"):
            os.replace(file, output / file.name)
        manifest = staging / "scenes.json"
        manifest.write_text(json.dumps(records, ensure_ascii=False, allow_nan=False))
        os.replace(manifest, output / manifest.name)
    print(f"{len(records)} scenes, {sum(len(s['actors']) for s in records)} actor tracks in {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packages", nargs="+", type=Path)
    parser.add_argument("--defer", action="store_true", help="Generate animation files on first use in Vite")
    parser.add_argument("--keep-going", action="store_true", help="Report individual invalid scenes and continue")
    args = parser.parse_args()
    export(args.packages, ROOT / "public/animations/sims4/cache/ww", defer=args.defer, keep_going=args.keep_going)
