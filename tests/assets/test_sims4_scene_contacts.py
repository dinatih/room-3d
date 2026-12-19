import sys
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from types import SimpleNamespace

PIPELINE = Path(__file__).resolve().parents[2] / "scripts" / "sims4_pipeline"
sys.path.insert(0, str(PIPELINE))
from sims4_formats import IKAssignment
from sims4_scene_contacts import compile_asm_actor_contacts


class SceneContactsTests(unittest.TestCase):
    def setUp(self):
        self.graph = ET.fromstring("""
            <ASM>
              <IkConfiguration name="normal"><MapNamespace namespace="partner" actor="y" /></IkConfiguration>
              <IkConfiguration name="mirrored"><MapNamespace namespace="partner" actor="x" /></IkConfiguration>
              <State name="normal">
                <Controller target="x" controller="@ClipController(clip=lead, loop_count=#1)" ik_configuration="normal" />
              </State>
              <State name="mirrored">
                <Controller target="x" controller="@ClipController(clip=lead, loop_count=#1)" ik_configuration="mirrored" />
              </State>
            </ASM>
        """)
        self.rig = SimpleNamespace(index_by_name={"b__Head__": 0})
        contact = IKAssignment(0, 0, "partner", "b__Head__",
                               [(1, 0.25), (2, 1.0)], [(1, (0.1, 0, 0))], [(1, (0, 0, 0, 1))])
        self.clips = {
            "lead": SimpleNamespace(tick_duration=1 / 30, ik_assignments=[contact]),
            "partner": SimpleNamespace(tick_duration=1 / 30, ik_assignments=[]),
        }

    def test_namespace_comes_from_the_played_state(self):
        for state_name, target in (("normal", 1), ("mirrored", 0)):
            with self.subTest(state=state_name):
                state = self.graph.find(f"./State[@name='{state_name}']")
                contacts, unresolved = compile_asm_actor_contacts(self.graph, state, tuple(self.clips), self.clips, self.rig)
                self.assertFalse(unresolved)
                contact, = contacts
                self.assertEqual((contact["actor"], contact["targetActor"]), (0, target))
                self.assertEqual(contact["weights"], [(1, 0.25), (2, 1.0)])

    def test_conflicting_role_bindings_are_unresolved(self):
        state = self.graph.find("./State[@name='normal']")
        state.append(self.graph.find("./State[@name='mirrored']/Controller"))
        contacts, unresolved = compile_asm_actor_contacts(self.graph, state, tuple(self.clips), self.clips, self.rig)
        self.assertTrue(unresolved)
        self.assertEqual(contacts, [])
