import base64
import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import zlib

import numpy as np

from studio_live import Instrument, MAX_NATIVE_PRESET, OutputLimiter, catalog, validate_command


class LimiterTests(unittest.TestCase):
    def test_headroom_and_stereo_peaks(self):
        limiter = OutputLimiter(256, 48000)
        quiet = np.full((2, 256), 0.1, dtype=np.float32)
        np.testing.assert_array_equal(limiter.process(quiet.copy()), 0)
        np.testing.assert_allclose(limiter.process(quiet.copy()), quiet * limiter.headroom)

        limiter = OutputLimiter(256, 48000)
        for magnitude in (6.0, 0.03, -8.0, 2.0, 0.0):
            mix = np.full((2, 256), magnitude, dtype=np.float32)
            mix[1] *= 0.5
            output = limiter.process(mix)
            self.assertLessEqual(float(np.max(np.abs(output))), limiter.ceiling + 1e-6)
            np.testing.assert_allclose(output[1], output[0] * 0.5)


class InventoryTests(unittest.TestCase):
    def test_lists_other_instruments_and_preserves_scan_when_one_plugin_fails(self):
        with TemporaryDirectory() as folder:
            bundle = Path(folder) / "factory.VST3"
            bundle.touch()
            names = ["Broken", "Grand", "Strings", "Delay"]

            def load(_, plugin_name):
                if plugin_name == "Broken":
                    raise RuntimeError("Plugin unavailable")
                return type("Plugin", (), {
                    "name": plugin_name, "manufacturer_name": "Vendor",
                    "is_instrument": plugin_name != "Delay",
                })()

            with (patch("studio_live.plugin_paths", return_value=[str(bundle)]),
                  patch("studio_live.pedalboard.VST3Plugin") as vst,
                  patch("studio_live.pedalboard.load_plugin", side_effect=load)):
                vst.get_plugin_names_for_file.return_value = names
                found, _ = catalog()

            self.assertEqual(set(found), {"VST3i: Grand (Vendor)", "VST3i: Strings (Vendor)"})


class TestPlugin:
    name = "Instrumento de prueba"
    manufacturer_name = "Fabricante de prueba"

    def __init__(self):
        self.raw_state = b"{}"
        self._parameters = [type("Parameter", (), {"name": "Attack", "raw_value": 0.25})()]


class PresetTests(unittest.TestCase):
    def setUp(self):
        self.instrument = Instrument.__new__(Instrument)
        self.instrument.plugin = TestPlugin()
        self.instrument.defaults = b"{}"

    def test_compression_and_legacy_restore(self):
        raw = b"preset parameter value\n" * 512
        self.instrument.plugin.raw_state = raw
        state = self.instrument.snapshot()
        self.assertLess(len(state["binary"]), 400)
        self.assertEqual(zlib.decompress(base64.b64decode(state["binary"])), raw)
        self.instrument.restore(json.dumps(state))
        self.assertEqual(self.instrument.plugin.raw_state, raw)
        state.update(version=1, binary=base64.b64encode(b"legacy-state").decode())
        self.instrument.restore(json.dumps(state))
        self.assertEqual(self.instrument.plugin.raw_state, b"legacy-state")

    def test_large_native_state_keeps_parameters(self):
        self.instrument.plugin.raw_state = os.urandom(MAX_NATIVE_PRESET + 1024)
        state = self.instrument.snapshot()
        self.assertIsNone(state["binary"])
        self.instrument.plugin._parameters[0].raw_value = 0.5
        self.instrument.restore(json.dumps(state))
        self.assertEqual(self.instrument.plugin._parameters[0].raw_value, 0.25)

    def test_bad_control_order_does_not_reach_audio_host(self):
        for command in (("level", 0, "nan"), ("midi", 0, "144,128,1"), ("configure", 16, "[]")):
            with self.assertRaises(ValueError):
                validate_command(*command)


if __name__ == "__main__":
    unittest.main()
