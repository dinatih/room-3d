"""Index downloaded activity, affection, concert, fashion, and group game animations."""
import json
import math

from import_dance import add_asm_duo_pack, add_solo_pack, clip_ticks
from import_romance import CACHE, RAW_CLIPS, ROOT, actor, scan
from sims4_formats import discover_sims4_dir
from sims4_objects import TYPE_OBJD, TYPE_RIG, build_asset_lookup

SOURCES = ROOT / "sources_backup/activities"


def add_consecutive_duo_pack(scenes, filename, title, style, *, separation_cm=45.0):
    clips, _ = scan(filename, SOURCES)
    ordered = sorted(
        (n for n in clips if clip_ticks(clips[n]) > 2 and not n.startswith("c_") and not n.startswith("c2")),
        key=lambda n: int(n.rsplit("_", 1)[1]) if n.rsplit("_", 1)[1].isdigit() else 0,
    )
    for idx in range(0, len(ordered) - 1, 2):
        nx, ny = ordered[idx], ordered[idx + 1]
        pair_num = idx // 2 + 1
        slug = filename.lower().replace(" ", "-").replace("[", "").replace("]", "")[:18]
        scene_id = f"act-{slug}-{pair_num}"
        tx = actor(nx, clips[nx], scene_id, 0, [0.0, 0.0, separation_cm], math.pi)
        ty = actor(ny, clips[ny], scene_id, 1, [0.0, 0.0, -separation_cm], 0.0)
        scenes.append(dict(
            id=scene_id,
            label=f"{title} {pair_num}",
            sourcePackage=filename,
            duration=max(tx["duration"], ty["duration"]),
            actors=[tx, ty],
            locations=[style],
            objectClip=None,
            props=[],
        ))


def main():
    RAW_CLIPS.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    game, _ = discover_sims4_dir()
    game_handles = {}
    game_assets = build_asset_lookup(game, (TYPE_OBJD, TYPE_RIG))
    jig_cache = {}
    scenes = []

    solo_packs = (
        ("Mercuryfoam_Hopscotch_v1.2.1", "Mercuryfoam · Marelle", "Jeu", None),
        ("Mercuryfoam_Roundog_MusicFestivalConcert_Mod_v1.11", "Mercuryfoam · Concert & Festival", "Fête / Concert", None),
        ("Mercuryfoam_TRMA_CapoeiraMod_v1.2", "Mercuryfoam · Arts Martiaux & Capoeira", "Fitness / Arts Martiaux", None),
        ("[UTOPYA]Animation_RunwayCatwalk", "Utopya · Défilé Catwalk", "Mode / Défilé", None),
        ("[UTOPYA]Animation_RunwayCrowd", "Utopya · Public Défilé", "Mode / Défilé", None),
    )
    for filename, title, style, prefix_filter in solo_packs:
        add_solo_pack(scenes, filename, title, style, prefix_filter=prefix_filter, sources_dir=SOURCES)

    add_consecutive_duo_pack(scenes, "Mercuryfoam_LieOnLap_v2", "Mercuryfoam · Allongé sur les genoux", "Affection")
    add_consecutive_duo_pack(scenes, "[Utopya] More Kiss Animation Pack", "Utopya · More Kiss", "Affection / Bisous")
    add_consecutive_duo_pack(scenes, "[Utopya]Romantic Kiss_Animation", "Utopya · Romantic Kiss", "Affection / Bisous")

    for pkg, creator, default_style in (
        ("Mercuryfoam_RomanticSurpriseProposalMod_(Beta)", "Mercuryfoam", "Romance / Demande"),
        ("[UTOPYA] Twister Mod 0.2.3", "Utopya", "Jeu / Twister"),
        ("[UTOPYA] Volleyball Mod a0.2.4", "Utopya", "Sport / Volleyball"),
    ):
        add_asm_duo_pack(scenes, pkg, creator, default_style, game, game_assets, game_handles, jig_cache, sources_dir=SOURCES)

    target = CACHE / "activities.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(scenes, ensure_ascii=False))
    temporary.replace(target)
    print(f"activities: {len(scenes)} entries")


if __name__ == "__main__":
    main()
