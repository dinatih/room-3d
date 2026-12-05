import struct
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts/sims4_pipeline"))
from sims4_textures import decode_dst_rgba


class TextureTests(unittest.TestCase):
    def test_dst5_color_and_alpha_planes_include_the_mips(self):
        # Two blocks on the first level and one block on the next.
        blocks = [bytes(range(start, start + 16)) for start in (12, 48, 96)]
        planes = b"".join(block[a:b] for a, b in ((0, 2), (8, 12), (2, 8), (12, 16)) for block in blocks)
        header = bytearray(128)
        header[:4] = b"DDS "
        struct.pack_into("<II", header, 12, 4, 8)
        header[84:88] = b"DXT5"
        expected = decode_dst_rgba(header + b"".join(blocks))
        header[84:88] = b"DST5"
        np.testing.assert_array_equal(decode_dst_rgba(header + planes), expected)
