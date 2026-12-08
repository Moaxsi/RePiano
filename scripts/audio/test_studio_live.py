import base64
import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest.mock import Mock, patch
import zlib

import numpy as np

from studio_live import (
    Host, Instrument, MAX_NATIVE_PRESET, OutputLimiter, PIANOVERSE_DAMPER_TAIL, PitchWheel,
    SUSTAIN_SECONDS, StringInstrument, ToneEffects, catalog, effect_values, native_state_key, validate_command,
)


class LimiterTests(unittest.TestCase):
    def test_headroom_and_stereo_peaks(self):
        limiter = OutputLimiter(256, 48000)
        quiet = np.full((2, 256), 0.1, dtype=np.float32)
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


class StagedPresetTests(unittest.TestCase):
    def test_cold_stage_keeps_live_midi_on_the_current_instrument(self):
        host = Host({"New": ("new", "New")})
        self.addCleanup(host.close_output)
        old, new = Mock(), Mock()
        host.slots[0] = old
        old.source, old.applied_state, old.playing = ("old", "Old"), None, False
        new.source, new.applied_state = ("new", "New"), ";"
        entered, release = Event(), Event()

        def load(*args):
            entered.set()
            if not release.wait(timeout=5):
                raise RuntimeError("The test did not release the loader.")
            return new

        zones = [[0, "New", ";", 0.7, 3, {}, 2]]
        with patch.object(host, "prepared_slot", side_effect=load):
            try:
                self.assertEqual(host.stage(["1", zones]), "loading")
                self.assertTrue(entered.wait(timeout=5))
                self.assertEqual(host.stage_status("1"), "loading")
                host.command("midi", 0, "144,60,90")
                host.apply_audio_commands()
                old.midi.assert_called_once_with(144, 60, 90)
            finally:
                release.set()
            host.staged[2].result(timeout=5)
            self.assertEqual(host.stage_status("1"), "ready")
            host.configure(None, replace=True, token="1")
            self.assertIs(host.slots[0], new)
            self.assertEqual(host.prepared_slot.call_count, 1)

    def test_equal_piano_states_reuse_distinct_instances_on_new_channels(self):
        source = ("piano", "Piano")
        host = Host({"Piano": source})
        self.addCleanup(host.close_output)
        instances = [Mock(source=source, applied_state="saved") for _ in range(3)]
        host.slots = dict(enumerate(instances))
        zones = [[ch, "Piano", 0, .7, ch + 2, {}, 2] for ch in (1, 2, 3)]

        self.assertEqual(host.stage(["1", zones, True, ["saved"]]), "ready")
        host.configure(None, replace=True, token="1")

        self.assertEqual(host.slots, {1: instances[1], 2: instances[2], 3: instances[0]})
        self.assertFalse(host.retiring)
        self.assertFalse(host.inactive)
        instances[0].set_sustain.assert_called_once_with(5)
        instances[0].release_for_switch.assert_called_once()


class NoteReleaseTests(unittest.TestCase):
    def test_retrigger_releases_only_the_repeated_pitch(self):
        instrument = self.make_instrument(480)
        for pitch in (60, 64):
            instrument.midi(144, pitch, 90)
            instrument.midi(128, pitch, 0)
        instrument.midi(144, 60, 80)
        self.assertEqual(set(instrument.sustained), {64})
        self.assertEqual([tuple(event) for event, _ in instrument.events], [
            (144, 60, 90), (144, 64, 90), (128, 60, 0), (144, 60, 80),
        ])

    def test_pedal_up_keeps_tail_while_another_key_is_held(self):
        instrument = self.make_instrument(480)
        instrument.set_sustain(1)
        instrument.midi(176, 64, 127)
        instrument.midi(144, 60, 90)
        instrument.midi(128, 60, 0)
        instrument.midi(144, 64, 90)
        for _ in range(30):
            instrument.audio(480, 48000)
        instrument.midi(176, 64, 0)
        self.assertEqual(set(instrument.sustained), {60})
        self.assertEqual(set(instrument.held), {64})
        for _ in range(10):
            instrument.audio(480, 48000)
            self.assertIn(60, instrument.sustained)
        for _ in range(10):
            instrument.audio(480, 48000)
        self.assertEqual(set(instrument.held), {64})
        self.assertFalse(instrument.sustained)

    def test_new_attack_recovers_gain_without_cutting_the_previous_note(self):
        instrument = self.make_instrument(480)
        instrument.midi(144, 60, 90)
        instrument.audio(480, 48000)
        instrument.midi(128, 60, 0)
        for _ in range(30):
            previous = instrument.audio(480, 48000)
        instrument.midi(144, 64, 90)
        next_block = instrument.audio(480, 48000)
        self.assertAlmostEqual(next_block[0, 0], previous[0, -1], places=3)
        self.assertAlmostEqual(next_block[0, -1], instrument.level)
        self.assertIn(60, instrument.sustained)
        self.assertIn((bytes((144, 64, 90)), 0.0), instrument.plugin.call_args.args[0])
        self.assertNotIn((bytes((128, 60, 0)), 0.0), instrument.plugin.call_args.args[0])

    def test_attack_keeps_a_released_note_ringing_when_another_note_starts(self):
        instrument = self.make_instrument(480)
        instrument.set_effects(ToneEffects({"attack": 150}))
        instrument.midi(144, 60, 90)
        for _ in range(60):
            instrument.audio(480, 48000)
        instrument.midi(128, 60, 0)
        previous = instrument.audio(480, 48000)
        instrument.midi(144, 64, 90)
        next_block = instrument.audio(480, 48000)
        self.assertAlmostEqual(next_block[0, 0], previous[0, -1], places=3)
        self.assertIn(60, instrument.sustained)

    def test_repedaling_catches_the_tail_at_its_current_gain(self):
        instrument = self.make_instrument(480)
        instrument.midi(144, 60, 90)
        instrument.midi(128, 60, 0)
        for _ in range(20):
            previous = instrument.audio(480, 48000)
        instrument.midi(176, 64, 127)
        held = instrument.audio(480, 48000)
        self.assertAlmostEqual(held[0, 0], previous[0, -1], places=3)
        np.testing.assert_allclose(held, held[0, 0])
        instrument.midi(176, 64, 0)
        tail = instrument.audio(480, 48000)
        self.assertAlmostEqual(held[0, -1], tail[0, 0])
        self.assertGreater(tail[0, 0], tail[0, -1])

    def test_polymax_uses_its_voice_release_and_keeps_the_saved_patch(self):
        plugin = TestPlugin()
        plugin.name, plugin.manufacturer_name = "UADx PolyMAX Synth", "Universal Audio (UADx)"
        release = type("Release", (), {
            "name": "Amp Env Release", "raw_value": 0.06,
            "get_raw_value_for_text": lambda _, value: float(value) / 10,
        })()
        plugin._parameters.append(release)
        with patch("studio_live.pedalboard.load_plugin", return_value=plugin):
            instrument = Instrument(("plugin.vst3", "Synth"))

        instrument.set_sustain(4)
        self.assertAlmostEqual(release.raw_value, SUSTAIN_SECONDS[4] / 10)
        instrument.midi(176, 64, 127)
        instrument.midi(144, 60, 90)
        instrument.midi(128, 60, 0)
        instrument.midi(144, 64, 90)
        self.assertIn(60, instrument.sustained)
        instrument.midi(176, 64, 0)
        self.assertEqual(tuple(instrument.events[-1][0]), (128, 60, 0))
        self.assertEqual(instrument.held, {64})
        self.assertFalse(instrument.fade_end)
        self.assertAlmostEqual(instrument.capture_state()[1]["Amp Env Release"], 0.06)
        self.assertAlmostEqual(release.raw_value, SUSTAIN_SECONDS[4] / 10)
        instrument.set_sustain(0)
        self.assertAlmostEqual(release.raw_value, 0.06)

    def test_pianoverse_applies_sustain_per_note_without_the_pedal(self):
        plugin = Mock(side_effect=lambda *args, **kwargs: np.ones((2, 480), dtype=np.float32))
        plugin.name, plugin.manufacturer_name, plugin.raw_state = "Pianoverse", "IK Multimedia", b"preset"
        release = type("Release", (), {"name": "A Env Release", "raw_value": 0.0})()
        plugin._parameters = [release]
        with patch("studio_live.pedalboard.load_plugin", return_value=plugin):
            instrument = Instrument(("plugin.vst3", "Piano"))

        instrument.set_sustain(1)
        self.assertGreater(release.raw_value, 0)
        self.assertLess(release.raw_value, 1)
        instrument.midi(144, 60, 90)
        instrument.midi(128, 60, 0)
        self.assertEqual(tuple(instrument.events[-1][0]), (128, 60, 0))

        instrument.set_sustain(3)
        self.assertEqual(release.raw_value, 1)
        instrument.midi(144, 60, 90)
        instrument.midi(128, 60, 0)
        instrument.midi(144, 64, 90)
        delay_blocks = int(100 * (SUSTAIN_SECONDS[3] - PIANOVERSE_DAMPER_TAIL))
        for _ in range(delay_blocks - 2):
            instrument.audio(480, 48000)
            self.assertIn(60, instrument.sustained)
        for _ in range(5):
            instrument.audio(480, 48000)
        self.assertFalse(instrument.sustained)
        self.assertFalse(instrument.pedal)
        self.assertFalse(instrument.fade_end)
        self.assertEqual(instrument.held, {64})
        midi = [tuple(event) for call in plugin.call_args_list for event, _ in call.args[0]]
        self.assertEqual(midi.count((128, 60, 0)), 2)
        self.assertNotIn(176, [msg[0] for msg in midi])

        self.assertEqual(instrument.capture_state()[1]["A Env Release"], 0)
        self.assertEqual(release.raw_value, 1)
        instrument.set_sustain(0)
        self.assertEqual(release.raw_value, 0)

    def make_instrument(self, frames):
        plugin = Mock(side_effect=lambda *args, **kwargs: np.ones((2, frames), dtype=np.float32))
        plugin.raw_state = b"preset"
        with patch("studio_live.pedalboard.load_plugin", return_value=plugin):
            return Instrument(("plugin.vst3", "Synth"))

    def test_automatic_sustain_fades_to_silence_and_increases_with_level(self):
        def tail(level):
            instrument = self.make_instrument(480)
            instrument.set_sustain(level)
            instrument.midi(144, 60, 90)
            attack = instrument.audio(480, 48000)
            instrument.midi(128, 60, 0)
            blocks = []
            while not instrument.muted:
                blocks.append(instrument.audio(480, 48000))
            envelope = np.concatenate(blocks, axis=1)[0]
            self.assertAlmostEqual(envelope[0], attack[0, -1])
            self.assertTrue(np.all(np.diff(envelope) <= 0))
            self.assertLess(envelope[-1], 1e-5)
            self.assertEqual(instrument.audio(480, 48000), 0)
            self.assertIn((bytes((128, 60, 0)), 0.0), instrument.plugin.call_args.args[0])
            return envelope.size

        normal, maximum = tail(3), tail(9)
        self.assertGreaterEqual(normal, 4 * 48000)
        self.assertGreaterEqual(maximum, 20 * 48000)
        self.assertGreater(maximum, normal * 4)

    def test_pedal_holds_before_progressive_decay_even_after_a_long_hold(self):
        instrument = self.make_instrument(480)
        instrument.set_sustain(1)
        instrument.midi(176, 64, 127)
        instrument.midi(144, 60, 90)
        instrument.midi(128, 60, 0)
        for _ in range(30):
            np.testing.assert_allclose(instrument.audio(480, 48000), instrument.level)
        instrument.midi(176, 64, 0)
        first = instrument.audio(480, 48000)[0]
        self.assertAlmostEqual(first[0], instrument.level)
        self.assertLess(first[-1], first[0])
        instrument.set_sustain(0)
        after = instrument.audio(480, 48000)[0]
        self.assertAlmostEqual(after[0], first[-1], places=3)
        self.assertLess(after[-1], after[0])

    def test_panic_silences_audio_without_reloading_plugin_on_audio_thread(self):
        plugin = Mock(return_value=np.ones((2, 256), dtype=np.float32))
        plugin.raw_state = b"preset"
        with patch("studio_live.pedalboard.load_plugin", return_value=plugin):
            instrument = Instrument(("plugin.vst3", "Synth"))
        instrument.midi(144, 60, 90)
        instrument.silence()
        self.assertEqual(instrument.audio(256, 48000), 0)
        self.assertFalse(plugin.call_args.kwargs["reset"])
        self.assertIn((bytes((128, 60, 0)), 0.0), plugin.call_args.args[0])
        self.assertIn((bytes((176, 120, 0)), 0.0), plugin.call_args.args[0])


class StringTransitionTests(unittest.TestCase):
    def test_new_chord_gets_its_own_attack_while_the_old_chord_fades(self):
        frames, rate = 480, 48000
        def plugin(*args, **kwargs):
            return np.ones((2, frames), dtype=np.float32)
        primary, alternate = (Mock(side_effect=plugin, raw_state=b"patch") for _ in range(2))
        with patch("studio_live.pedalboard.load_plugin", side_effect=[primary, alternate]):
            instrument = StringInstrument(("Pocket Strings.vst3", "Pocket Strings"))
            instrument.prepare_alternate(frames, rate)
        instrument.set_sustain(9)
        instrument.set_effects(ToneEffects({"attackMs": 300}))
        for p in (60, 64, 67):
            instrument.midi(144, p, 90)
        for _ in range(35):
            instrument.audio(frames, rate)
        for p in (60, 64, 67):
            instrument.midi(128, p, 0)
        for _ in range(25):
            previous = instrument.audio(frames, rate)

        for p in (62, 65, 69):
            instrument.midi(144, p, 90)
        mixed = instrument.audio(frames, rate)
        self.assertIs(instrument.lead, instrument.alternate)
        self.assertAlmostEqual(mixed[0, 0], previous[0, -1], places=4)
        self.assertEqual(set(instrument.sustained), {60, 64, 67})
        self.assertEqual(instrument.alternate.held, {62, 65, 69})
        self.assertAlmostEqual(instrument.alternate.attack_start, 0)
        self.assertLess(instrument.fade_end - instrument.clock, 1.2)
        for _ in range(125):
            instrument.audio(frames, rate)
        self.assertTrue(instrument.muted)
        self.assertFalse(instrument.sustained)
        self.assertEqual(instrument.alternate.held, {62, 65, 69})
        instrument.midi(176, 120, 0)
        self.assertEqual(instrument.audio(frames, rate), 0)
        self.assertFalse(instrument.playing)


class LiveControlTests(unittest.TestCase):
    def test_custom_pitch_wheel_range_is_in_semitones_in_both_directions(self):
        rate, frames = 48000, 256
        frequency = 262
        for semitones in (-24, -12, 12, 24):
            effect = PitchWheel()
            audio = []
            for start in range(0, rate, frames):
                tone = np.sin(2 * np.pi * frequency * np.arange(start, start + frames) / rate)
                audio.append(effect.process(np.stack([tone, tone * 0.5]).astype(np.float32), rate, semitones))
            sample = np.concatenate(audio, axis=1)[:, -24000:]
            spectrum = np.abs(np.fft.rfft(sample[0] * np.hanning(sample.shape[1])))
            self.assertAlmostEqual(np.argmax(spectrum) * 2, frequency * 2 ** (semitones / 12), delta=2)
            np.testing.assert_allclose(sample[1], sample[0] * 0.5, atol=1e-6)

    def test_preloaded_switch_reuses_the_plugin_and_fades_the_old_sound(self):
        frames, rate = 256, 48000
        host = Host({"A": ("a", "A"), "B": ("b", "B")})
        self.addCleanup(host.close_output)
        host.output = Mock(blocksize=frames, samplerate=rate, active=False)
        plugins = []
        def load(path, plugin_name):
            value = 1.0 if path == "a" else 0.0
            plugin = Mock(name=plugin_name, raw_state=b"patch",
                          side_effect=lambda *args, **kwargs: np.full((2, frames), value, dtype=np.float32))
            plugin.name = plugin_name
            plugin.manufacturer_name = "Test"
            plugin._parameters = []
            plugins.append(plugin)
            return plugin
        a = [[0, "A", ";", 0.7, 3, {}, 2]]
        b = [[0, "B", ";", 0.7, 3, {}, 2]]
        with patch("studio_live.pedalboard.load_plugin", side_effect=load):
            host.configure(a, True)
            host.command("midi", 0, "144,60,90")
            mix = np.zeros((2, frames), dtype=np.float32)
            host.mix_audio(mix, frames, rate)
            reference = mix[0, -1]
            host.prepare(b)
            host.warm_jobs[0].result(timeout=5)
            host.configure(b, True)
            self.assertEqual(len(plugins), 2)
            host.mix_audio(mix, frames, rate)
            self.assertAlmostEqual(mix[0, 0], reference)
            self.assertLess(mix[0, -1], reference)
            for _ in range(5):
                host.mix_audio(mix, frames, rate)
            self.assertFalse(host.retiring)

    def test_legato_attack_is_fast_and_silence_restarts_the_timed_attack(self):
        instrument = NoteReleaseTests().make_instrument(256)
        instrument.set_bend_range(0)
        validate_command("midi", 0, "224,127,127")
        instrument.midi(224, 127, 127)
        self.assertEqual(instrument.bend_value, 8192)
        instrument.set_bend_range(2)
        self.assertEqual(instrument.bend_value, 16383)
        instrument.set_effects(ToneEffects({"attackMs": 10_000}))
        instrument.midi(144, 60, 100)
        for _ in range(375):
            previous = instrument.audio(256, 48000)
        instrument.midi(128, 60, 0)
        instrument.midi(144, 64, 100)
        following = instrument.audio(256, 48000)
        self.assertAlmostEqual(following[0, 0], previous[0, -1], places=4)
        self.assertEqual(instrument.audio(256, 48000)[0, -1], instrument.level)
        instrument.silence()
        instrument.midi(144, 65, 100)
        self.assertEqual(instrument.attack_start, instrument.clock)
        self.assertEqual(instrument.attack_duration, 7)
        self.assertEqual(instrument.audio(256, 48000)[0, 0], 0)
        for _ in range(18):
            instrument.audio(256, 48000)
        instrument.midi(144, 69, 100)
        self.assertEqual(instrument.attack_duration, 7)


class ToneEffectsTests(unittest.TestCase):
    def test_attack_is_a_smooth_time_in_milliseconds(self):
        def note(attack_ms):
            instrument = NoteReleaseTests().make_instrument(480)
            instrument.set_effects(ToneEffects({"attackMs": attack_ms}))
            instrument.midi(144, 60, 90)
            return np.concatenate([instrument.audio(480, 48000)[0] for _ in range(701)]) / instrument.level

        instant, medium, slow = (note(ms) for ms in (0, 3_000, 20_000))
        np.testing.assert_allclose(instant, 1)
        self.assertEqual(slow[0], 0)
        self.assertTrue(np.all(np.diff(slow) >= 0))
        self.assertAlmostEqual(slow[168_000], 0.5)
        self.assertAlmostEqual(medium[144_000], 1)
        self.assertAlmostEqual(slow[336_000], 1)
        self.assertEqual(effect_values({"attack": 150, "attackMs": 0}), {})
        with self.assertRaises(ValueError):
            effect_values({"attackMs": 20_001})

    def test_per_tone_levels_and_delay_keeps_its_tail(self):
        host = Host({})
        first, second = (NoteReleaseTests().make_instrument(480) for _ in range(2))
        host.slots = {0: first, 1: second}
        host.command("effects", 0, '{"delay":127,"pan":64}')
        host.mix_audio(np.empty((2, 480), dtype=np.float32), 480, 48000)
        self.assertEqual(first.effects.settings, {"delay": 127, "pan": 64})
        self.assertIsNone(second.effects)
        impulse = np.zeros((2, 480), dtype=np.float32)
        impulse[:, 0] = 1
        immediate = first.effects.process(impulse, 480, 48000, 0)
        self.assertEqual(float(np.max(np.abs(immediate[0]))), 0)
        echo_peaks = [
            float(np.max(np.abs(first.effects.process(0, 480, 48000, 0)[1])))
            for _ in range(45)
        ]
        self.assertGreater(max(echo_peaks), 0.2)
        self.assertLess(max(echo_peaks), np.max(immediate[1]))
        host.command("effects", 0, "{}")
        host.mix_audio(np.empty_like(impulse), 480, 48000)
        self.assertIsNone(first.effects)

    def test_cutoff_changes_high_frequencies_and_validates_control_ranges(self):
        rate, frames = 48000, 4800
        phase = np.arange(frames, dtype=np.float32) * (8000 * 2 * np.pi / rate)
        audio = np.stack((np.sin(phase), np.sin(phase))) * 0.2
        mellow = ToneEffects({"cutoff": -64}).process(audio.copy(), frames, rate, 0)
        bright = ToneEffects({"cutoff": 64}).process(audio.copy(), frames, rate, 0)
        self.assertLess(np.std(mellow[:, 480:]), np.std(audio) / 8)
        self.assertGreater(np.std(bright[:, 480:]), np.std(audio) * 1.4)
        self.assertEqual(len(effect_values({"delay": 127, "cutoff": -64, "eqLow": 12})), 3)
        for values in ({"delay": 301}, {"cutoff": -151}, {"eqLow": 151}, {"unknown": 1}, {"delay": True}):
            with self.assertRaises(ValueError):
                effect_values(values)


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
        self.instrument.amp_release = None

    def test_compression_and_legacy_restore(self):
        raw = b"preset parameter value\n" * 512
        self.instrument.plugin.raw_state = raw
        state = self.instrument.encode_snapshot(self.instrument.capture_state())
        self.assertLess(len(state["binary"]), 400)
        self.assertEqual(zlib.decompress(base64.b64decode(state["binary"])), raw)
        self.instrument.restore(json.dumps(state))
        self.assertEqual(self.instrument.plugin.raw_state, raw)
        state.update(version=1, binary=base64.b64encode(b"legacy-state").decode())
        self.instrument.restore(json.dumps(state))
        self.assertEqual(self.instrument.plugin.raw_state, b"legacy-state")

    def test_large_native_state_keeps_parameters(self):
        self.instrument.plugin.raw_state = os.urandom(MAX_NATIVE_PRESET + 1024)
        state = self.instrument.encode_snapshot(self.instrument.capture_state())
        self.assertIsNone(state["binary"])
        self.instrument.plugin._parameters[0].raw_value = 0.5
        self.instrument.restore(json.dumps(state))
        self.assertEqual(self.instrument.plugin._parameters[0].raw_value, 0.25)

    def test_pianoverse_local_default_keeps_the_large_native_piano_state(self):
        self.instrument.plugin = type("VST3Plugin", (TestPlugin,), {
            "name": "Pianoverse", "manufacturer_name": "IK Multimedia",
        })()
        piano_state = os.urandom(MAX_NATIVE_PRESET + 1024)
        self.instrument.plugin.raw_state = piano_state
        snapshot = self.instrument.encode_snapshot(self.instrument.capture_state())
        self.assertIsNotNone(snapshot["binary"])

        with TemporaryDirectory() as folder:
            path = Path(folder) / "pianoverse-default.json"
            path.write_text(json.dumps(snapshot), encoding="utf-8")
            self.instrument.plugin.raw_state = b"empty"
            with patch("studio_live.PIANOVERSE_DEFAULT_PATH", path):
                self.instrument.load_local_default()
            self.assertEqual(self.instrument.plugin.raw_state, piano_state)

    def test_pianoverse_reuses_equal_native_state_across_layers(self):
        source = ("Pianoverse.vst3", "Pianoverse")
        piano = {"version": 2, "name": "Pianoverse", "vendor": "IK Multimedia",
                 "format": "VST3Plugin", "binary": "native"}
        first = json.dumps({**piano, "parameters": {"A Env Release": 0.5}})
        second = json.dumps({**piano, "parameters": {"A Env Release": 1}})
        host = Host({})
        active = [Mock(source=source, applied_state=first) for _ in range(3)]
        host.slots = dict(enumerate(active))
        keys = {ch: host.slot_key(ch, source, second) for ch in (1, 2, 3)}
        slots = host.cached_slots(keys, reuse=True)
        self.assertEqual(set(slots.values()), set(active))
        third = json.dumps({**piano, "binary": "other"})
        self.assertNotEqual(native_state_key(source, first), native_state_key(source, third))

    def test_meter_and_local_preset_commands(self):
        validate_command("meters", 0, "")
        validate_command("recent-preset", 0, "")
        with self.assertRaises(ValueError):
            validate_command("meters", 0, "bad")
        host = Host({})
        self.assertEqual(json.loads(host.command("meters", 0, ""))["master"], 0)
        with TemporaryDirectory() as folder, patch(
            "studio_live.RECENT_PRESET_PATH", Path(folder) / "last-preset.txt"
        ):
            selected = "c2fdaaf2-9140-4daf-94a0-8d5d7468775c"
            validate_command("recent-preset", 0, selected)
            host.command("recent-preset", 0, selected)
            self.assertEqual(Host({}).command("recent-preset", 0, ""), selected)

    def test_bad_control_order_does_not_reach_audio_host(self):
        for command in (("level", 0, "nan"), ("midi", 0, "144,128,1"), ("configure", 16, "[]")):
            with self.assertRaises(ValueError):
                validate_command(*command)


if __name__ == "__main__":
    unittest.main()
