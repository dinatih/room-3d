"""Extract EA soccerBall object CLIP trajectories from Delta/EP08 into soccerball_clips.json."""
import json
import struct
from pathlib import Path

from sims4_formats import DBPFArchive, TYPE_CLIP, discover_sims4_dir, parse_clip

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/animations/sims4/soccerball_clips.json"
BALL_BONE_HASH = 0xEF97D496


def main():
    s4, _ = discover_sims4_dir()
    if not s4:
        raise SystemExit("Sims 4 install not found")
    pkg = s4 / "Delta/EP08/ClientDeltaBuild0.package"
    if not pkg.is_file():
        raise SystemExit(f"Missing {pkg}")

    result = {}
    with DBPFArchive(pkg) as arc:
        for e in arc.entries:
            if e.type_id != TYPE_CLIP:
                continue
            d = arc.read_entry(e)
            if not d or len(d) < 60:
                continue
            nl, = struct.unpack_from("<I", d, 56)
            name = d[60:60 + nl].decode("utf-8", errors="replace")
            if not name.endswith("_soccerBall"):
                continue
            clip = parse_clip(d)
            track = clip.tracks.get(BALL_BONE_HASH)
            if not track or not track.positions:
                continue
            base_name = name[:-len("_soccerBall")]
            # Also map without trailing _x/_y if needed
            pos_list = [
                [round(f * clip.tick_duration, 4), [round(v, 4) for v in pos]]
                for f, pos in track.positions
            ]
            ys = [p[1][1] for p in pos_list]
            result[base_name] = {
                "duration": round(clip.duration, 4),
                "pelvisRelative": min(ys) < 0.0,
                "positions": pos_list,
            }

    OUT.write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
    print(f"Exported {len(result)} soccerBall trajectories -> {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
