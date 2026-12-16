"""Index the locally downloaded hip-hop and bachata dance clips for the Sims 4 comparator."""
import json
import re
import struct

from import_romance import CACHE, RAW_CLIPS, ROOT, actor, scan

SOURCES = ROOT / "sources_backup/dance"


def clip_ticks(raw: bytes) -> int:
    header = raw.find(b"_pilC3S_")
    if header < 0:
        return 0
    _, ticks = struct.unpack_from("<fI", raw, header + 16)
    return ticks


def main():
    RAW_CLIPS.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    scenes = []

    solo_packs = (
        ("(Steven Studios) Hip Hop Swag Dance", "Steven Studios · Hip Hop Swag", "Hip-Hop"),
        ("(Steven Studios) APT Dance", "Steven Studios · APT Dance", "Hip-Hop"),
        ("(Steven Studios) Party Dances Loops 3", "Steven Studios · Party Dance", "Hip-Hop"),
        ("Mercuryfoam_GroupDanceMod_Pack3_v1.1", "Mercuryfoam · Hip Hop Pack 3", "Hip-Hop"),
    )
    for filename, title, style in solo_packs:
        clips, _ = scan(filename, SOURCES)
        ordered = sorted(clips)
        for idx, name in enumerate(ordered, 1):
            raw = clips[name]
            if clip_ticks(raw) <= 2:
                continue
            slug = re.sub(r"[^a-z0-9]+", "-", filename.lower()).strip("-")
            scene_id = f"dance-{slug}-{idx}"
            label = title if len(ordered) == 1 else f"{title} {idx}"
            track = actor(name, raw, scene_id, 0)
            scenes.append(dict(
                id=scene_id,
                label=label,
                sourcePackage=filename,
                duration=track["duration"],
                actors=[track],
                locations=[style],
                objectClip=None,
                props=[],
            ))

    # Ballroom & Bachata duo animations from Mercuryfoam / ModRevivor
    ballroom_pkg = "Mercuryfoam_ModRevivor_BallroomDanceMod_v2.6"
    b_clips, _ = scan(ballroom_pkg, SOURCES)
    by_base = {}
    for name, raw in b_clips.items():
        if clip_ticks(raw) <= 2:
            continue
        if name.endswith("_x"):
            by_base.setdefault(name[:-2], {})["x"] = (name, raw)
        elif name.endswith("_y"):
            by_base.setdefault(name[:-2], {})["y"] = (name, raw)

    for base in sorted(by_base):
        pair = by_base[base]
        if "x" not in pair or "y" not in pair:
            continue
        is_bachata = "bachata" in base.lower()
        style = "Bachata" if is_bachata else "Ballroom"
        clean_name = base.replace("a2a_", "").replace("_", " ").title()
        scene_id = f"dance-{base.lower()}"
        nx, rx = pair["x"]
        ny, ry = pair["y"]
        tx = actor(nx, rx, scene_id, 0)
        ty = actor(ny, ry, scene_id, 1)
        scenes.append(dict(
            id=scene_id,
            label=f"Mercuryfoam · {clean_name}",
            sourcePackage=ballroom_pkg,
            duration=max(tx["duration"], ty["duration"]),
            actors=[tx, ty],
            locations=[style],
            objectClip=None,
            props=[],
        ))

    target = CACHE / "dance.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(scenes, ensure_ascii=False))
    temporary.replace(target)
    print(f"dance: {len(scenes)} entries")


if __name__ == "__main__":
    main()
