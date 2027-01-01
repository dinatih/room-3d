"""Index the locally downloaded yoga clips."""
import json

from import_romance import CACHE, RAW_CLIPS, ROOT, actor, scan

SOURCES = ROOT / "sources_backup/wellness"


def main():
    RAW_CLIPS.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    clips, _ = scan("Edward-Yoga", SOURCES)
    ordered = sorted(clips, key=lambda name: int(name.rsplit("_", 1)[1]))
    scenes = []
    for number, name in enumerate(ordered, 1):
        scene_id = f"yoga-{number}"
        track = actor(name, clips[name], scene_id, 0)
        scenes.append(dict(id=scene_id, label=f"Edward Ferso · Yoga {number}", actors=[track],
                           duration=track["duration"], locations=[], objectClip=None, props=[]))
    target = CACHE / "yoga.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(scenes, ensure_ascii=False))
    temporary.replace(target)
    print(f"yoga: {len(scenes)} entries")


if __name__ == "__main__":
    main()
