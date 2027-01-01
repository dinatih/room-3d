"""Index and export WickedWhims animated prop objects (CC + base game) and CLIP animations."""
import argparse
import json
import struct
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Dict, Optional, Tuple

from sims4_formats import DBPFArchive, TYPE_CLIP, Sims4Rig, discover_sims4_dir, parse_clip, parse_rig
from sims4_objects import (
    TYPE_DST,
    TYPE_MLOD,
    TYPE_MODL,
    TYPE_OBJD,
    TYPE_RIG,
    build_asset_lookup,
    export_modl_to_glb,
    read_blob,
)

ROOT = Path(__file__).resolve().parents[2]
WW_DIR = ROOT / "public/animations/sims4/cache/ww"
COMMUNITY_DIR = ROOT / "sources_backup/wickedwhims/community"
INDEX_PATH = WW_DIR / "props_index.json"
TWISTER_MAT_PACKAGE = ROOT / "sources_backup/activities/[UTOPYA] Twister Mat 0.2.1.package"
TWISTER_MAT_GUID = 0x999ACE9CEF4ABF76
TWISTER_MAT_RIG = 0x21757903EA46C854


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


def _scan_base_game_objects(
    sims4_dir: Path,
    missing_guids: set,
    objects: Dict[str, Dict],
) -> int:
    if not missing_guids:
        return 0
    asset_lookup = build_asset_lookup(sims4_dir, (TYPE_MODL, TYPE_RIG))
    client_dir = sims4_dir / "Data" / "Client"
    sim_dir = sims4_dir / "Data" / "Simulation"
    objd_pkgs = [
        client_dir / "ClientDeltaBuild0.package",
        client_dir / "ClientFullBuild0.package",
        sim_dir / "SimulationDeltaBuild0.package",
        sim_dir / "SimulationFullBuild0.package",
        sim_dir / "SimulationPreload.package",
    ]
    found = 0
    for p in objd_pkgs:
        if not p.is_file():
            continue
        with DBPFArchive(p) as arc:
            for e in arc.entries:
                if e.type_id != TYPE_OBJD:
                    continue
                guid_key = str(e.instance_id)
                if guid_key not in missing_guids or guid_key in objects:
                    continue
                d = arc.read_entry(e)
                if len(d) < 20:
                    continue
                (nl,) = struct.unpack_from("<I", d, 6)
                if 10 + nl > len(d):
                    continue
                nm = d[10 : 10 + nl].decode("utf-8", errors="ignore")
                modl_inst: Optional[int] = None
                rig_inst: Optional[int] = None
                for off in range(10 + nl, len(d) - 15):
                    lo, hi, rtype = struct.unpack_from("<III", d, off)
                    cand = (lo << 32) | hi
                    if modl_inst is None and rtype == TYPE_MODL and (TYPE_MODL, cand) in asset_lookup:
                        modl_inst = cand
                    elif rig_inst is None and rtype == TYPE_RIG and (TYPE_RIG, cand) in asset_lookup:
                        rig_inst = cand
                    if modl_inst is not None and rig_inst is not None:
                        break
                if modl_inst is None:
                    continue
                m_rel, m_off, m_sz, m_comp = asset_lookup[(TYPE_MODL, modl_inst)]
                entry_meta: Dict = {
                    "source": "game",
                    "name": nm,
                    "modl": {
                        "pkg": m_rel,
                        "offset": m_off,
                        "fileSize": m_sz,
                        "compression": m_comp,
                    },
                }
                if rig_inst is not None:
                    r_rel, r_off, r_sz, r_comp = asset_lookup[(TYPE_RIG, rig_inst)]
                    entry_meta["rig"] = {
                        "pkg": r_rel,
                        "offset": r_off,
                        "fileSize": r_sz,
                        "compression": r_comp,
                    }
                objects[guid_key] = entry_meta
                found += 1
    return found


def build_props_index(out_path: Path = INDEX_PATH, sims4_dir: Optional[Path] = None) -> Dict:
    needed_guids = set()
    needed_clips = set()
    for catalog_path in sorted(WW_DIR.glob("*.json")):
        if catalog_path.name == out_path.name:
            continue
        data = json.loads(catalog_path.read_text(encoding="utf-8"))
        if not isinstance(data, list):
            continue
        for scene in data:
            if not isinstance(scene, dict):
                continue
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

    found_cc = len(objects)
    found_game = 0
    if sims4_dir is None:
        sims4_dir, _ = discover_sims4_dir()
    if sims4_dir is not None:
        missing_guids = needed_guids - set(objects.keys())
        found_game = _scan_base_game_objects(sims4_dir, missing_guids, objects)

    index = {
        "objects": objects,
        "clips": clips,
        "stats": {
            "neededGuids": len(needed_guids),
            "foundObjects": len(objects),
            "foundCommunityObjects": found_cc,
            "foundGameObjects": found_game,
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


def _load_package_rig(archive: DBPFArchive, instance: Optional[int] = None) -> Optional[Sims4Rig]:
    rig_entry = next((e for e in archive.entries
                      if e.type_id == TYPE_RIG and (instance is None or e.instance_id == instance)), None)
    if rig_entry is None:
        if instance is not None:
            raise KeyError(f"No RIG {instance:016x} in {archive.path.name}")
        return None
    return parse_rig(archive.read_entry(rig_entry))


def _resolve_modl_entry(archive: DBPFArchive):
    modls = [e for e in archive.entries if e.type_id == TYPE_MODL]
    if not modls:
        return None
    return modls[0]


def export_ww_prop_object(
    guid: str,
    out_path: Path,
    sims4_dir: Path,
    pkg_handles: Optional[Dict[str, object]] = None,
    game_asset_lookup: Optional[Dict[Tuple[int, int], Tuple[str, int, int, int]]] = None,
) -> int:
    if guid == str(TWISTER_MAT_GUID):
        meta = {"archive": str(TWISTER_MAT_PACKAGE.relative_to(ROOT)), "rigInstance": TWISTER_MAT_RIG}
    else:
        meta = load_props_index()["objects"].get(guid)
    if not meta:
        raise KeyError(f"No Sims 4 object indexed for WW prop GUID: {guid}")

    if meta.get("source") == "game":
        owns_handles = pkg_handles is None
        handles: Dict[str, object] = {} if pkg_handles is None else pkg_handles
        try:
            lookup = game_asset_lookup if game_asset_lookup is not None else build_asset_lookup(sims4_dir, (TYPE_MLOD, TYPE_DST))
            mm = meta["modl"]
            modl_loc = (mm["pkg"], mm["offset"], mm["fileSize"], mm["compression"])
            rig: Optional[Sims4Rig] = None
            if meta.get("rig"):
                rm = meta["rig"]
                rig = parse_rig(read_blob(handles, sims4_dir, (rm["pkg"], rm["offset"], rm["fileSize"], rm["compression"])))
            return export_modl_to_glb(
                sims4_dir,
                handles,
                lookup,
                modl_loc,
                out_path,
                rig=rig,
                anchor_rig=rig,
            )
        finally:
            if owns_handles:
                for handle in handles.values():
                    close = getattr(handle, "close", None)
                    if close:
                        close()

    with tempfile.TemporaryDirectory(prefix="ww-prop-obj-") as td:
        pkg_path = _extract_member(meta, Path(td))
        pkg_key = str(pkg_path.resolve())
        local_handles: Dict[str, object] = {}
        try:
            with DBPFArchive(pkg_path) as archive:
                modl_entry = _resolve_modl_entry(archive)
                if modl_entry is None:
                    raise KeyError(f"No MODL resource in WW prop package for GUID: {guid}")
                rig = _load_package_rig(archive, meta.get("rigInstance"))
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
    sims4_dir: Optional[Path] = None,
    pkg_handles: Optional[Dict[str, object]] = None,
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

        obj_rig: Optional[Sims4Rig] = None
        if obj_meta.get("source") == "game":
            if not obj_meta.get("rig"):
                raise KeyError(f"No RIG resource in base-game WW prop for GUID: {guid}")
            if sims4_dir is None:
                sims4_dir, _ = discover_sims4_dir()
            if sims4_dir is None:
                raise RuntimeError("The Sims 4 installation not found")
            owns_handles = pkg_handles is None
            handles: Dict[str, object] = {} if pkg_handles is None else pkg_handles
            try:
                rm = obj_meta["rig"]
                obj_rig = parse_rig(read_blob(handles, sims4_dir, (rm["pkg"], rm["offset"], rm["fileSize"], rm["compression"])))
            finally:
                if owns_handles:
                    for handle in handles.values():
                        close = getattr(handle, "close", None)
                        if close:
                            close()
        else:
            obj_pkg = _extract_member(obj_meta, temp_dir)
            with DBPFArchive(obj_pkg) as archive:
                obj_rig = _load_package_rig(archive)
            if obj_rig is None:
                raise KeyError(f"No RIG resource in WW prop package for GUID: {guid}")

        return write_aurig_animation_glb(out_path, obj_rig, clip_obj)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build-index", action="store_true", help="Scan community WW packages and base game and write props_index.json")
    args = parser.parse_args()
    if args.build_index:
        index = build_props_index(INDEX_PATH)
        print(json.dumps(index["stats"], indent=2))
        print(f"Wrote {INDEX_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
