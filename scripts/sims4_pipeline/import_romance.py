"""Index the locally downloaded romance mods for the Astra duo preview."""
import hashlib
import json
from pathlib import Path
import re
import struct
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from sims4_asm import TYPE_ASM, decode_packed_xml
from sims4_formats import DBPFArchive, TYPE_CLIP, discover_sims4_dir
from sims4_ondemand_worker import read_dbpf_blob

ROOT = Path(__file__).resolve().parents[2]
SOURCES = ROOT / "sources_backup/romance"
SIMS4 = ROOT / "public/animations/sims4"
CACHE = SIMS4 / "cache/ww"
RAW_CLIPS = ROOT / "sources_backup/wickedwhims/clips"
CONTROLLER = re.compile(r"@ClipController\(clip=([^,)]+)")
PACKS = (
    "Display of Affection", "Romantic Extensions", "New Romantic Hugs",
    "Kiss-n-Grind", "Passionate Gifts", "Mistletoe Kiss", "Romantic Complaints",
    "More Kisses", "Passionate Romance",
)


def packages(title, source):
    package = source / f"{title}.package"
    if package.is_file():
        return [package]
    with ZipFile(source / f"{title}.zip") as archive:
        directory = source / title
        directory.mkdir(exist_ok=True)
        paths = []
        for name in archive.namelist():
            if name.endswith(".package"):
                path = directory / Path(name).name
                path.write_bytes(archive.read(name))
                paths.append(path)
        return paths


def scan(title, source=SOURCES):
    clips, graphs = {}, []
    for path in packages(title, source):
        with DBPFArchive(path) as archive:
            for entry in archive.entries:
                if entry.type_id == TYPE_CLIP:
                    data = archive.read_entry(entry)
                    length, = struct.unpack_from("<I", data, 56)
                    name = data[60:60 + length].decode()
                    if name in clips and clips[name] != data:
                        raise ValueError(f"{title}: conflicting clip {name}")
                    clips[name] = data
                elif entry.type_id == TYPE_ASM:
                    graphs.append(decode_packed_xml(archive.read_entry(entry)))
    return clips, graphs


def controllers(node, known):
    result = {}
    for entry in node.findall("Controller"):
        role = entry.get("target")
        match = CONTROLLER.match(entry.get("controller", ""))
        if role in ("x", "y") and match and match[1] in known:
            result[role] = match[1]
    return result


def single_pair(groups):
    groups = list(groups)
    x = {group["x"] for group in groups if "x" in group}
    y = {group["y"] for group in groups if "y" in group}
    if len(x) == len(y) == 1:
        return next(iter(x)), next(iter(y))
    return None


def variants(state, known):
    # A branch may play both actors directly or select their postures separately.
    pairs = set()
    for branch in state.iter():
        direct = controllers(branch, known)
        if len(direct) == 2:
            pairs.add((direct["x"], direct["y"]))
        if branch.tag in ("State", "Choice"):
            pair = single_pair(controllers(node, known) for node in branch.iter())
            if pair:
                pairs.add(pair)
    return sorted(pairs)


def actor(name, raw, scene_id, role):
    header = raw.find(b"_pilC3S_")
    if header < 0:
        raise ValueError(f"Missing clip header: {name}")
    tick_duration, ticks = struct.unpack_from("<fI", raw, header + 16)
    asset = "ww-" + hashlib.sha256(scene_id.encode() + bytes([role]) + raw).hexdigest()[:24]
    path = RAW_CLIPS / f"{asset}.clip"
    if not path.exists():
        temp = path.with_suffix(".tmp")
        temp.write_bytes(raw)
        temp.replace(path)
    return dict(id=role, asset=asset, clip=name, duration=(max(2, ticks) - 1) * tick_duration,
                ticks=ticks, position=[0, 0, 0], yaw=0)


def main():
    RAW_CLIPS.mkdir(parents=True, exist_ok=True)
    catalog = json.loads((SIMS4 / "catalog.json").read_text())
    base_clips = {row[0]: row for row in catalog["clips"]}
    game, _ = discover_sims4_dir()
    game_handles = {}
    ww = json.loads((CACHE / "scenes.json").read_text())
    seen = {tuple(actor["clip"] for actor in scene["actors"]) for scene in ww}
    output = []
    for title in PACKS:
        clips, graphs = scan(title)
        known = clips.keys() if clips else base_clips.keys()
        if title == "New Romantic Hugs":
            graph = ET.Element("ASM")
            state = ET.SubElement(graph, "State", name="Leap Into Arms")
            for role in ("x", "y"):
                ET.SubElement(state, "Controller", target=role,
                              controller=f"@ClipController(clip=a2a_react_leapIntoArms_succeed_{role})")
            graphs.append(graph)
        start = len(output)
        used = set()
        for graph in graphs:
            for state in graph.findall("State"):
                label = state.attrib["name"]
                pairs = variants(state, known)
                for index, pair in enumerate(pairs, 1):
                    used.update(pair)
                    if pair in seen or pair[::-1] in seen:
                        continue
                    seen.add(pair)
                    key = "romance-" + hashlib.sha256((title + "\0" + "\0".join(pair)).encode()).hexdigest()[:24]
                    tracks = []
                    for role, name in enumerate(pair):
                        raw = clips.get(name)
                        if raw is None:
                            row = base_clips[name]
                            raw = read_dbpf_blob(game_handles, game, catalog["packages"][row[5]], *row[6:9])
                        tracks.append(actor(name, raw, key, role))
                    variant = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", label.replace("_", " "))
                    if title == "More Kisses" and label == "Utopya6":
                        variant = "Soothing Snuggle"
                    if len(pairs) > 1:
                        variant = f"{variant} {index}"
                    output.append(dict(id=key, label=f"{title} · {variant}", actors=tracks,
                                       duration=max(a["duration"] for a in tracks), locations=[],
                                       objectClip=None, props=[]))
        print(f"{title}: {len(output) - start} unique duos, {len(clips.keys() - used)} custom tracks outside identified pairs")
    temp = CACHE / "romance.json.tmp"
    temp.write_text(json.dumps(output, ensure_ascii=False, allow_nan=False))
    temp.replace(CACHE / "romance.json")


if __name__ == "__main__":
    main()
