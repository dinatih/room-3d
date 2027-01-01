import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "sims4_pipeline"))

from sims4_formats import BoneTrack, ReferenceFrameChange, Sims4Clip, fnv32
from sims4_ondemand_worker import keep_initial_reference_frame


class Sims4ReferenceFrameTests(unittest.TestCase):
    def setUp(self):
        self.bone_hash = fnv32("b__ROOT_bind__")
        self.rest_position = (1, 1, 0)
        self.rest_rotation = (0, 0, 0, 1)
        self.track = BoneTrack(self.bone_hash, [(0, self.rest_position)], [(0, self.rest_rotation)])
        self.rig = SimpleNamespace(
            index_by_name={"b__ROOT_bind__": 0},
            bones=[SimpleNamespace(name_hash=self.bone_hash, pos=self.rest_position, quat=self.rest_rotation)],
        )

    def clip_with_frame_change(self, namespace):
        change = ReferenceFrameChange(2 / 30, fnv32(namespace), (0, 1, 0, 0), (0, 0, 0.75))
        return Sims4Clip(
            "reaction", "", 1 / 30, 4, {self.bone_hash: self.track},
            actor_namespace="y", reference_frame_changes=[change],
        )

    def test_change_to_own_namespace_preserves_translation_and_rotation(self):
        keep_initial_reference_frame(self.clip_with_frame_change("y"), self.rig)

        self.assertEqual(self.track.positions, [
            (0, self.rest_position), (1, self.rest_position),
            (2, (-1, 1, 0.75)), (3, (-1, 1, 0.75)),
        ])
        self.assertEqual(self.track.rotations[1], (1, self.rest_rotation))
        self.assertEqual(self.track.rotations[2], (2, (0, 1, 0, 0)))

    def test_partner_namespace_requires_the_live_scene(self):
        keep_initial_reference_frame(self.clip_with_frame_change("x"), self.rig)

        self.assertEqual(self.track.positions, [(0, self.rest_position)])
        self.assertEqual(self.track.rotations, [(0, self.rest_rotation)])
