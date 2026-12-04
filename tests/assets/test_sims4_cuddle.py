import json
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
PIPELINE = ROOT / "scripts" / "sims4_pipeline"
sys.path.insert(0, str(PIPELINE))
from sims4_asm import BED_ROOT, clip_asset, resolve_contacts
from sims4_formats import (
    IKAssignment, TYPE_CLIP, TYPE_CLIP_HEADER, discover_sims4_dir, fnv32, fnv64,
)


class CuddleExtractionTests(unittest.TestCase):
    def test_bed_track_available_header_only_and_missing(self):
        name = "test_bed"
        instance = fnv64(name)
        bone_hash = fnv32(BED_ROOT)
        rig = SimpleNamespace(name_by_hash={bone_hash: BED_ROOT})
        # A two-frame S3Clip with a constant bed translation channel.
        header = struct.pack("<8sIIfIIIIIII", b"_pilC3S_", 2, 0, 0.25, 2, 1, 0, 48, 68, 69, 0)
        channel = struct.pack("<IIffHBB", 0, bone_hash, 0.125, 1, 0, 0x0B, 1)
        codec = header + channel + b"\0" + name.encode() + b"\0"
        clip_header = struct.pack("<IIf", 18, 0, 0.25)
        assets = {(TYPE_CLIP, instance): codec, (TYPE_CLIP_HEADER, instance): clip_header}
        track = clip_asset(name, assets, rig)
        self.assertEqual(track["status"], "available")
        self.assertEqual(track["tracks"][BED_ROOT]["positions"], [(0, (0.125, 0.125, 0.125))])
        del assets[TYPE_CLIP, instance]
        self.assertEqual(clip_asset(name, assets, rig), {"status": "header-only", "duration": 0.25})
        self.assertEqual(clip_asset(name, {}, rig)["status"], "missing")

    def test_unresolved_contact_is_reported_by_name(self):
        assignments = [IKAssignment(4, 1, "bed", BED_ROOT, [(0, 1)], [(0, (0, 0, 0))], [(0, (0, 0, 0, 1))]),
                       IKAssignment(0, 6, "y", "missing_slot")]
        clip = SimpleNamespace(ik_assignments=assignments, name="test_x")
        rig = SimpleNamespace(index_by_name={BED_ROOT: 0})
        contacts, unresolved = resolve_contacts(clip, {"bed": "bedIKRef", "y": "y"}, {"bedIKRef": rig, "y": rig})
        self.assertEqual(contacts[0]["actor"], "bedIKRef")
        self.assertEqual(unresolved, ["test_x: y:missing_slot"])

    @unittest.skipIf(discover_sims4_dir()[0] is None, "Local Sims 4 installation required")
    def test_installed_asm_and_bed_skin(self):
        with tempfile.TemporaryDirectory() as folder:
            manifest_file = Path(folder) / "manifest.json"
            bed_file = Path(folder) / "bed.glb"
            jobs = [
                {"id": 1, "mode": "cuddle", "out": str(manifest_file)},
                {"id": 2, "mode": "object", "clip": "bed_cuddle", "out": str(bed_file)},
            ]
            result = subprocess.run([sys.executable, str(PIPELINE / "sims4_ondemand_worker.py")], cwd=ROOT,
                                    input="\n".join(map(json.dumps, jobs)), text=True, capture_output=True, check=True)
            replies = [json.loads(line) for line in result.stdout.splitlines()]
            self.assertTrue(all(reply["ok"] for reply in replies[1:]), replies)
            asm = json.loads(manifest_file.read_text())
            bed = bed_file.read_bytes()
            gltf = json.loads(bed[20:20 + struct.unpack_from("<I", bed, 12)[0]])

        self.assertEqual({name: len(state["variants"]) for name, state in asm["states"].items()},
                         {"Start": 1, "Asleep_Idle": 3, "Stop": 1, "mirror": 0})
        self.assertEqual({(edge["from"], edge["to"]) for edge in asm["connections"]},
                         {("entry", "mirror"), ("mirror", "Start"), ("Start", "Asleep_Idle"),
                          ("Asleep_Idle", "Stop"), ("Stop", "exit")})
        self.assertEqual(asm["mirror"]["choices"]["true"], {"x": True, "y": True, "bed": True})
        self.assertEqual(asm["bedIKRef"]["bone"], BED_ROOT)
        self.assertIn(BED_ROOT, asm["bed"]["markers"])
        self.assertEqual({gltf["nodes"][joint]["name"] for joint in gltf["skins"][0]["joints"]},
                         set(asm["bed"]["markers"]))
        for state in asm["states"].values():
            for variant in state["variants"]:
                self.assertFalse(variant["unresolved"])
                self.assertEqual(set(variant["controllers"]), {"x", "y", "bed"})
                self.assertIn(variant["bedTrack"]["status"], {"available", "header-only"})
                self.assertAlmostEqual(variant["bedTrack"]["duration"], variant["controllers"]["x"]["duration"], places=4)
        idle = asm["states"]["Asleep_Idle"]["variants"][0]
        self.assertTrue(any(contact["bone"] == "b__R_chestTarget_slot" and contact["weights"] == [[0, 0.5]]
                            for contact in idle["controllers"]["y"]["contacts"]))
        self.assertTrue(any(contact["chain"] == 0 and len(contact["weights"]) > 1
                            for contact in idle["controllers"]["x"]["contacts"]))
