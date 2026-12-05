"""Index the locally downloaded yoga clips and massage poses for Astra."""
import json
from itertools import batched

from import_romance import CACHE, RAW_CLIPS, ROOT, actor, scan

SOURCES = ROOT / "sources_backup/wellness"


def main():
    RAW_CLIPS.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    for category, filename, title, size, locations in (
        ("yoga", "Edward-Yoga", "Edward Ferso · Yoga", 1, []),
        ("massage", "(Pandora) Massage!!!", "Pandora · Pose massage", 2, ["MASSAGETABLE"]),
    ):
        clips, _ = scan(filename, SOURCES)
        ordered = sorted(clips, key=lambda name: int(name.rsplit("_", 1)[1]))
        scenes = []
        for number, names in enumerate(batched(ordered, size, strict=True), 1):
            scene_id = f"{category}-{number}"
            tracks = [actor(name, clips[name], scene_id, role) for role, name in enumerate(names)]
            scenes.append(dict(id=scene_id, label=f"{title} {number}", actors=tracks,
                               duration=max(track["duration"] for track in tracks),
                               locations=locations, objectClip=None, props=[]))
        target = CACHE / f"{category}.json"
        temporary = target.with_suffix(".tmp")
        temporary.write_text(json.dumps(scenes, ensure_ascii=False))
        temporary.replace(target)
        print(f"{category}: {len(scenes)} entries")


if __name__ == "__main__":
    main()
