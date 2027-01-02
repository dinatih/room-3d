import gzip
import json
import unittest
from pathlib import Path
from xml.etree import ElementTree as ET


CATALOG = Path(__file__).resolve().parents[2] / "public/animations/sims4"


class Sims4CatalogSourcesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with gzip.open(CATALOG / "catalog-sources.json.gz", "rt", encoding="utf-8") as source:
            cls.sources = json.load(source)

    def test_cooler_clip_keeps_the_native_roles_and_parameterized_graph(self):
        for item in ("bowl", "drinkBottle", "drinkTumbler"):
            with self.subTest(item=item):
                name = f"a2o_{item}_carry_pickUp_cooler_x"
                clip = self.sources["clips"][name]
                self.assertEqual(clip["wrapper"]["namespaces"], ["x", "surface", "carryObject"])
                self.assertIn("_IKTarget_", [bone for _, _, namespace, bone in clip["wrapper"]["ik_targets"]
                                            if namespace == "surface"])

                [(asm_id, group)] = self.sources["asmMatches"][name]
                graph = self.sources["graphs"][asm_id]
                self.assertEqual(graph["name"], "GetPut_Cooler_Get")
                self.assertEqual(graph["groups"][group]["state"], "Get")
                surface, actor = graph["groups"][group]["controllers"]
                self.assertEqual(surface["target"], "surface")
                self.assertEqual(surface["controller"], "@ClipController(clip=a2o_carryObject_carry_pickUp_cooler_surface, loop_count=#1)")
                self.assertEqual(actor["controller"], "@ClipController(clip=a2o_{carryObject:carryObject}_carry_pickUp_cooler_x, loop_count=#1)")

        with gzip.open(CATALOG / "catalog-asm-xml.json.gz", "rt", encoding="utf-8") as source:
            xml = json.load(source)[asm_id]
        self.assertEqual(ET.fromstring(xml).attrib["name"], "GetPut_Cooler_Get")

    def test_other_clip_roles_and_direct_asm_references_are_kept(self):
        seated = self.sources["clips"]["a2o_bowl_carry_pickUp_high_seated_x"]
        self.assertEqual(seated["wrapper"]["namespaces"], ["x", "sitTemplate", "carryObject"])

        names = {self.sources["graphs"][asm_id]["name"]
                 for clip, matches in self.sources["asmMatches"].items() if clip.startswith("a2a_bed_cuddle_")
                 for asm_id, _ in matches}
        self.assertIn("Bed_Cuddle_Asleep_Idle", names)

    def test_cooler_tuning_chain_links_game_objects_to_asm(self):
        with gzip.open(CATALOG / "catalog-tuning.json.gz", "rt", encoding="utf-8") as source:
            tuning = json.load(source)

        [(asm_id, _)] = self.sources["asmMatches"]["a2o_bowl_carry_pickUp_cooler_x"]
        self.assertEqual(self.sources["graphs"][asm_id]["name"], "GetPut_Cooler_Get")

        anim_ids = tuning["asmAnimations"][asm_id]
        self.assertIn("103029", anim_ids)
        anim = tuning["animations"]["103029"]
        self.assertEqual(anim["name"], "Cooler_Get")
        self.assertEqual(anim["begin_states"], ["Get", "exit"])
        self.assertEqual(anim["target_name"], "surface")
        self.assertEqual(anim["create_target_name"], "carryObject")
        self.assertIn("103034", anim["interactions"])

        inter = tuning["interactions"]["103034"]
        self.assertEqual(inter["name"], "cooler_CreateSnack")
        obj_names = {tuning["objects"][oid]["name"] for oid in inter["objects"]}
        self.assertIn("object_Cooler_LowQuality_01", obj_names)
        self.assertIn("object_Cooler_HighQuality_01", obj_names)

    def test_rig_verified_asm_objects_and_tuning_definitions_resolve_cooler(self):
        with gzip.open(CATALOG / "objects_by_tuning.json.gz", "rt", encoding="utf-8") as source:
            tuning_objects = json.load(source)["objects"]
        with gzip.open(CATALOG / "asm_objects.json.gz", "rt", encoding="utf-8") as source:
            bindings = json.load(source)["bindings"]
        obj_clips = json.loads((CATALOG / "object_clips_index.json").read_text(encoding="utf-8"))
        clip_names = {row[0] for smap in obj_clips["clipsByStem"].values() for row in smap.values()}

        [(asm_id, _)] = self.sources["asmMatches"]["a2o_bowl_carry_pickUp_cooler_x"]
        binding = bindings[f"{asm_id}:surface:a2o_carryObject_carry_pickUp_cooler_surface"]
        self.assertIn("a2o_carryObject_carry_pickUp_cooler_surface", clip_names)
        self.assertEqual(binding["objects"], ["102245", "102246"])
        self.assertEqual(tuning_objects["102245"]["name"], "cooler_GP01GENcheap_set1")
        self.assertEqual(tuning_objects["102246"]["name"], "cooler_SP12GENwagon_set1")
        self.assertEqual(binding["matchedBones"], 10)
