"""Index the locally downloaded dance mods (hip-hop, pop/R&B, salsa, bachata, tango, club, etc.)."""
import json
import struct

from import_romance import CACHE, RAW_CLIPS, ROOT, actor, scan

SOURCES = ROOT / "sources_backup/dance"


def clip_ticks(raw: bytes) -> int:
    header = raw.find(b"_pilC3S_")
    if header < 0:
        return 0
    _, ticks = struct.unpack_from("<fI", raw, header + 16)
    return ticks


def add_solo_pack(scenes, filename, title, style, *, prefix_filter=None):
    clips, _ = scan(filename, SOURCES)
    ordered = sorted(clips)
    idx = 0
    for name in ordered:
        if name.startswith("c2o_") or name.startswith("c_"):
            continue
        if prefix_filter and not any(name.startswith(p) for p in prefix_filter):
            continue
        raw = clips[name]
        if clip_ticks(raw) <= 2:
            continue
        idx += 1
        slug = filename.lower().replace(" ", "-").replace("(", "").replace(")", "")[:20]
        scene_id = f"dance-{slug}-{idx}"
        if prefix_filter:
            suffix = name.split("_", 2)[-1].replace("_x", "").replace("_", " ").title()
            label = f"{title} · {suffix}"
        else:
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


def add_duo_pack(scenes, filename, creator, default_style, suffixes=("_x", "_y")):
    clips, _ = scan(filename, SOURCES)
    by_base = {}
    s0, s1 = suffixes
    for name, raw in clips.items():
        if name.startswith("c2o_") or name.startswith("c_") or clip_ticks(raw) <= 2:
            continue
        if name.endswith(s0):
            by_base.setdefault(name[:-len(s0)], {})["a"] = (name, raw)
        elif name.endswith(s1):
            by_base.setdefault(name[:-len(s1)], {})["b"] = (name, raw)

    for base in sorted(by_base):
        pair = by_base[base]
        if "a" not in pair or "b" not in pair:
            continue
        lower = base.lower()
        if "bachata" in lower:
            style = "Bachata"
        elif "salsa" in lower:
            style = "Salsa"
        else:
            style = default_style
        clean_name = base.replace("a2a_mercuryfoam_", "").replace("a2a_", "").replace("_", " ").title()
        scene_id = f"dance-{base.lower()}"
        na, ra = pair["a"]
        nb, rb = pair["b"]
        ta = actor(na, ra, scene_id, 0)
        tb = actor(nb, rb, scene_id, 1)
        scenes.append(dict(
            id=scene_id,
            label=f"{creator} · {clean_name}",
            sourcePackage=filename,
            duration=max(ta["duration"], tb["duration"]),
            actors=[ta, tb],
            locations=[style],
            objectClip=None,
            props=[],
        ))


def main():
    RAW_CLIPS.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    scenes = []

    solo_packs = (
        ("(Steven Studios) Hip Hop Swag Dance", "Steven Studios · Hip Hop Swag", "Hip-Hop", None),
        ("(Steven Studios) APT Dance", "Steven Studios · APT Dance (Rosé & Bruno Mars)", "Chorégraphie · Pop", None),
        ("(Steven Studios) Doja Style", "Steven Studios · Doja Style 1", "Chorégraphie · Pop/R&B", None),
        ("(Steven Studios) Doja Style2", "Steven Studios · Doja Style 2", "Chorégraphie · Pop/R&B", None),
        ("(Steven Studios) Pop Swag", "Steven Studios · Pop Swag", "Pop", None),
        ("(Steven Studios) Work it", "Steven Studios · Work It", "R&B / Pop", None),
        ("(Steven Studios) Party Dances Loops 3", "Steven Studios · Party Dance", "Hip-Hop / Club", None),
        ("Mercuryfoam_GroupDanceMod_Pack3_v1.1", "Mercuryfoam · Hip Hop Pack 3", "Hip-Hop", None),
        ("GroupDanceMod_Pack1_compiledby_Mercuryfoam_v1.3.1", "Mercuryfoam · Group Dance Pack 1", "Pop / Club", None),
        ("Mercuryfoam_Tango_AnimationOnly", "Mercuryfoam · Tango", "Tango", None),
        ("Mercuryfoam_Capoeira_Solo_Animations", "Mercuryfoam · Capoeira", "Capoeira · Afro-Latin", None),
        ("[Utopya]Animation_BreakDance", "Utopya · BreakDance", "Breakdance · Hip-Hop", None),
        ("[Utopya]Animation_NightClub Dance", "Utopya · NightClub Dance", "NightClub / Reggaeton", None),
        ("Mercuryfoam_Ballet_Barre_v2.1.1", "Mercuryfoam · Ballet Barre", "Ballet", ("a2o_mfballetbarre_",)),
        ("Mercuryfoam_SumbaFitnessWorkoutClass", "Mercuryfoam · Zumba Fitness", "Zumba · Latin", ("a2o_mfsumbadanceclass_", "a_mfsumba_")),
    )
    for filename, title, style, prefix_filter in solo_packs:
        add_solo_pack(scenes, filename, title, style, prefix_filter=prefix_filter)

    add_duo_pack(scenes, "Mercuryfoam_ModRevivor_BallroomDanceMod_v2.6", "Mercuryfoam", "Ballroom", ("_x", "_y"))
    add_duo_pack(scenes, "Mercuryfoam_Salsa_v1.5.3", "Mercuryfoam", "Salsa", ("_x", "_y"))
    add_duo_pack(scenes, "[UTOPYA] Wave-n-Grind Mod a0.1", "Utopya", "Dancehall / Club", ("_F", "_M"))

    target = CACHE / "dance.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(scenes, ensure_ascii=False))
    temporary.replace(target)
    print(f"dance: {len(scenes)} entries")


if __name__ == "__main__":
    main()
