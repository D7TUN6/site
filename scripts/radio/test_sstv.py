import json
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import sstv


class SlotReplacementTests(unittest.TestCase):
    def test_existing_slots_remain_readable_during_generation(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            output = root / "output"
            day = output / "day"
            day.mkdir(parents=True)
            current = day / "slot_01.wav"
            current.write_bytes(b"old")
            stale = day / "slot_02.wav"
            stale.write_bytes(b"stale")
            plan = root / "plan.json"
            plan.write_text(json.dumps({"modes": {"day": [["title"]], "night": []}}))

            def render(**kwargs):
                self.assertEqual(current.read_bytes(), b"old")
                kwargs["out_png"].write_bytes(b"png")
                kwargs["out_jpg"].write_bytes(b"jpg")

            def encode(source, destination, mode):
                self.assertEqual(current.read_bytes(), b"old")
                with wave.open(str(destination), "wb") as writer:
                    writer.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
                    writer.writeframes(b"\x00\x00" * 80)

            args = ["sstv.py", "--input", str(plan), "--out-dir", str(output)]
            with (
                patch.object(sys, "argv", args),
                patch.object(sstv, "resolve_font", return_value="unused"),
                patch.object(sstv, "render_card", side_effect=render),
                patch.object(sstv, "encode_sstv", side_effect=encode),
            ):
                self.assertEqual(sstv.main(), 0)

            self.assertNotEqual(current.read_bytes(), b"old")
            self.assertEqual(stale.read_bytes(), b"stale")
            self.assertIn(str(current), (output / "sstv_day.m3u8").read_text())


if __name__ == "__main__":
    unittest.main()
