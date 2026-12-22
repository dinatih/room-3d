"""Index and export WickedWhims animated prop objects and CLIP animations."""
import argparse
import json
import struct
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from sims4_formats import DBPFArchive, TYPE_CLIP, Sims4Rig, parse_clip, parse_rig
from sims4_objects import TYPE_DST, TYPE_MLOD, TYPE_MODL, TYPE_OBJD, TYPE_RIG, export_modl_to_glb

ROOT = Path(__file__).resolve().parents[2]
WW_DIR = ROOT / "public/animations/sims4/cache/ww"
COMMUNITY_DIR = ROOT / "sources_backup/wickedwhims/community"
SCENES_PATH = WW_DIR / "scenes.json"
INDEX_PATH = WW_DIR / "props_index.json"


def _read_clip_name(data: bytes) -> Optional[str]:
    if len(data) < 60:
        return None
    (length,) = struct.unpack_from("<I", data, 56)
    if length == 0 or length > len(data) - 60:
        return None
    return data[60 : 60 + length].decode("utf-8", errors="replace")


def _extract_member(source: Dict, temp_dir: Path) -> Path:
    archive_path = ROOT / source["archive"]
    member = source.get("member")
    if not member:
        return archive_path
    out = temp_dir / Path(member).name
    with zipfile.ZipFile(archive_path) as zf:
        out.write_bytes(zf.read(member))
    return out


def _scan_package(
    pkg_path: Path,
    source_meta: Dict,
    needed_guids: set,
    needed_clips: set,
    objects: Dict[str, Dict],
    clips: Dict[str, Dict],
) -> None:
    with DBPFArchive(pkg_path) as archive:
        for entry in archive.entries:
            if entry.type_id == TYPE_OBJD:
                guid_key = str(entry.instance_id)
                if guid_key in needed_guids and guid_key not in objects:
                    objects[guid_key] = source_meta
            elif entry.type_id == TYPE_CLIP and needed_clips:
                raw = archive.read_entry(entry)
                name = _read_clip_name(raw)
                if name and name in needed_clips and name not in clips:
                    clips[name] = {**source_meta, "instance": entry.instance_id}


def build_props_index(out_path: Path = INDEX_PATH) -> Dict:
    scenes = json.loads(SCENES_PATH.read_text(encoding="utf-8"))
    needed_guids = set()
    needed_clips = set()
    for scene in scenes:
        for prop in scene.get("props") or []:
            for g in (prop.get("prop_guids") or "").split(","):
                g = g.strip()
                if g.isdigit():
                    needed_guids.add(g)
            clip_name = (prop.get("prop_animation_clip_name") or "").strip()
            if clip_name:
                needed_clips.add(clip_name)

    objects: Dict[str, Dict] = {}
    clips: Dict[str, Dict] = {}

    if COMMUNITY_DIR.exists():
        with tempfile.TemporaryDirectory(prefix="ww-props-idx-") as td:
            temp_dir = Path(td)
            for pkg_path in sorted(COMMUNITY_DIR.rglob("*.package")):
                meta = {"archive": str(pkg_path.relative_to(ROOT))}
                _scan_package(pkg_path, meta, needed_guids, needed_clips, objects, clips)

            for zip_path in sorted(COMMUNITY_DIR.rglob("*.zip")):
                rel_zip = str(zip_path.relative_to(ROOT))
                try:
                    with zipfile.ZipFile(zip_path) as zf:
                        members = [m for m in zf.namelist() if m.lower().endswith(".package")]
                        for idx, member in enumerate(members):
                            tmp_pkg = temp_dir / f"{zip_path.stem}_{idx}.package"
                            tmp_pkg.write_bytes(zf.read(member))
                            try:
                                meta = {"archive": rel_zip, "member": member}
                                _scan_package(tmp_pkg, meta, needed_guids, needed_clips, objects, clips)
                            finally:
                                tmp_pkg.unlink(missing_ok=True)
                except zipfile.BadZipFile:
                    continue

    index = {
        "objects": objects,
        "clips": clips,
        "stats": {
            "neededGuids": len(needed_guids),
            "foundObjects": len(objects),
            "neededClips": len(needed_clips),
            "foundClips": len(clips),
        },
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")
    return index


_cached_index: Optional[Dict] = None


def load_props_index() -> Dict:
    global _cached_index
    if _cached_index is None:
        if not INDEX_PATH.exists():
            _cached_index = build_props_index(INDEX_PATH)
        else:
            _cached_index = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
    return _cached_index


def _load_package_rig(archive: DBPFArchive) -> Optional[Sims4Rig]:
    rig_entry = next((e for e in archive.entries if e.type_id == TYPE_RIG), None)
    if rig_entry is None:
        return None
    return parse_rig(archive.read_entry(rig_entry))


def _resolve_modl_entry(archive: DBPFArchive):
    # Prefer the MODL in the CC package directly (most CC prop packages carry a single object MODL).
    modls = [e for e in archive.entries if e.type_id == TYPE_MODL]
    if not modls:
        return None
    return modls[0]


def export_ww_prop_object(
    guid: str,
    out_path: Path,
    sims4_dir: Path,
) -> int:
    index = load_props_index()
    meta = index["objects"].get(guid)
    if not meta:
        raise KeyError(f"No Sims 4 object indexed for WW prop GUID: {guid}")

    with tempfile.TemporaryDirectory(prefix="ww-prop-obj-") as td:
        pkg_path = _extract_member(meta, Path(td))
        pkg_key = str(pkg_path.resolve())
        local_handles: Dict[str, object] = {}
        try:
            with DBPFArchive(pkg_path) as archive:
                modl_entry = _resolve_modl_entry(archive)
                if modl_entry is None:
                    raise KeyError(f"No MODL resource in WW prop package for GUID: {guid}")
                rig = _load_package_rig(archive)
                asset_lookup: Dict[Tuple[int, int], Tuple[str, int, int, int]] = {}
                for e in archive.entries:
                    if e.type_id in (TYPE_MLOD, TYPE_DST):
                        key = (e.type_id, e.instance_id)
                        if key not in asset_lookup:
                            asset_lookup[key] = (pkg_key, e.offset, e.file_size, e.compression)
                modl_loc = (pkg_key, modl_entry.offset, modl_entry.file_size, modl_entry.compression)
                return export_modl_to_glb(
                    sims4_dir,
                    local_handles,
                    asset_lookup,
                    modl_loc,
                    out_path,
                    rig=rig,
                    anchor_rig=rig,
                )
        finally:
            for handle in local_handles.values():
                close = getattr(handle, "close", None)
                if close:
                    close()


def export_ww_prop_anim(
    guid: str,
    clip_name: str,
    out_path: Path,
    write_aurig_animation_glb,
) -> int:
    index = load_props_index()
    clip_meta = index["clips"].get(clip_name)
    if not clip_meta:
        raise KeyError(f"Unknown Sims 4 clip for WW prop: {clip_name}")

    with tempfile.TemporaryDirectory(prefix="ww-prop-anim-") as td:
        temp_dir = Path(td)
        clip_pkg = _extract_member(clip_meta, temp_dir)
        target_inst = int(clip_meta["instance"])
        with DBPFArchive(clip_pkg) as archive:
            entry = next(
                (e for e in archive.entries if e.type_id == TYPE_CLIP and e.instance_id == target_inst),
                None,
            )
            if entry is None:
                raise KeyError(f"WW prop CLIP instance {target_inst:#x} missing for {clip_name}")
            clip_obj = parse_clip(archive.read_entry(entry))

        obj_meta = index["objects"].get(guid)
        if not obj_meta:
            raise KeyError(f"No Sims 4 object indexed for WW prop GUID: {guid}")
        obj_pkg = _extract_member(obj_meta, temp_dir)
        with DBPFArchive(obj_pkg) as archive:
            obj_rig = _load_package_rig(archive)
        if obj_rig is None:
            raise KeyError(f"No RIG resource in WW prop package for GUID: {guid}")

        return write_aurig_animation_glb(out_path, obj_rig, clip_obj)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build-index", action="store_true", help="Scan community WW packages and write props_index.json")
    args = parser.parse_args()
    if args.build_index:
        index = build_props_index(INDEX_PATH)
        print(json.dumps(index["stats"], indent=2))
        print(f"Wrote {INDEX_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
