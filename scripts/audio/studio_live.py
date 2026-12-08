"""RePiano's local AU/VST3 instrument host. Audio and the native editor share the active plugin instance."""
import base64
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import contextmanager
from functools import lru_cache
import json
import math
import os
import re
from pathlib import Path
from queue import Empty, Queue, SimpleQueue
import subprocess
import sys
import zlib
from threading import Event, Lock, Thread

import numpy as np
import pedalboard
import sounddevice


def plugin_paths():
    paths = set(pedalboard.VST3Plugin.installed_plugins)
    if hasattr(pedalboard, "AudioUnitPlugin"):
        paths.update(pedalboard.AudioUnitPlugin.installed_plugins)
    extra = [Path(p).expanduser() for p in os.environ.get("REPIANO_PLUGIN_PATHS", "").split(os.pathsep) if p]
    if sys.platform == "darwin":
        for root in (Path("/Library"), Path.home() / "Library"):
            extra.extend(root / "Audio" / "Plug-Ins" / subdir for subdir in ("Components", "VST3"))
    extensions = (".vst3", ".component")
    for folder in extra:
        if folder.suffix.lower() in extensions:
            paths.add(str(folder))
            continue
        for root, subdirs, files in os.walk(folder):
            packages = [name for name in subdirs if name.lower().endswith(extensions)]
            paths.update(str(Path(root) / name) for name in packages)
            paths.update(str(Path(root) / name) for name in files if name.lower().endswith(extensions))
            subdirs[:] = [name for name in subdirs if name not in packages]
    return sorted({str(Path(path).resolve()) for path in paths if Path(path).exists()})


def catalog(previous=None):
    previous = previous or {}
    found = {}
    inventory = {}
    for path in plugin_paths():
        kind = "VST3i" if path.lower().endswith(".vst3") else "AUi"
        cls = pedalboard.VST3Plugin if kind == "VST3i" else getattr(pedalboard, "AudioUnitPlugin", None)
        if cls is None:
            continue
        try:
            stamp = Path(path).stat().st_mtime_ns
        except OSError:
            continue
        cached = previous.get(path)
        if cached and cached[0] == stamp:
            labels = cached[1]
        else:
            try:
                names = cls.get_plugin_names_for_file(path)
            except (ValueError, RuntimeError, ImportError, OSError):
                continue
            labels = {}
            failed = False
            for name in names:
                try:
                    plugin = pedalboard.load_plugin(path, plugin_name=name)
                    if plugin.is_instrument:
                        label = f"{kind}: {plugin.name} ({plugin.manufacturer_name})"
                        if not any(c in label for c in "\r\n\t"):
                            labels[label] = name
                except (ValueError, RuntimeError, ImportError, OSError):
                    failed = True
            if failed:
                found.update({label: (path, name) for label, name in labels.items()})
                continue
        inventory[path] = (stamp, labels)
        found.update({label: (path, name) for label, name in labels.items()})
    return found, inventory


# Seconds for the automatic release envelope at each sustain level.
SUSTAIN_SECONDS = (0, 0.18, 1.4, 4.0, 5.4, 7.1, 9.3, 12.2, 15.8, 20.0)
FAST_RELEASE = 0.04
ATTACK_RECOVERY = 0.008
MAX_ATTACK_MS = 7_000
SILENCE_PEAK = 0.0015
PIANOVERSE_DAMPER_TAIL = 0.35
MAX_INACTIVE_INSTRUMENTS = 16
MAX_WARM_PRESETS = 6
PRESET_FADE = 0.018
MAX_NATIVE_PRESET = 96 * 1024
MAX_PIANOVERSE_PRESET = 768 * 1024
MAX_RAW_PRESET = 8_000_000
INVENTORY_PATH = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".cache") / "RePiano" / "vst-inventory.json"
PIANOVERSE_DEFAULT_PATH = INVENTORY_PATH.with_name("pianoverse-default.json")
RECENT_CONFIG_PATH = INVENTORY_PATH.with_name("recent-instruments.json")
RECENT_CONFIG_LIMIT = 9_000_000
RECENT_PRESET_PATH = INVENTORY_PATH.with_name("last-preset.txt")


def is_pianoverse(name, vendor, plugin_format):
    return (name, vendor, plugin_format) == ("Pianoverse", "IK Multimedia", "VST3Plugin")


def native_preset_limit(name, vendor, plugin_format):
    # Pianoverse includes the selected piano and its mixer in its processor state.
    if is_pianoverse(name, vendor, plugin_format):
        return MAX_PIANOVERSE_PRESET
    return MAX_NATIVE_PRESET


@lru_cache(maxsize=16)
def native_state_key(source, encoded):
    if source[1] != "Pianoverse" or not encoded or not encoded.startswith("{"):
        return encoded
    try:
        state = json.loads(encoded)
        if (state["name"], state["vendor"], state["format"]) != (
            "Pianoverse", "IK Multimedia", "VST3Plugin"
        ) or not isinstance(state.get("binary"), str) or not state["binary"]:
            return encoded
        # In the installed VST3 format, restore() uses the binary state alone.
        # Parameter readings can differ because capture samples a live instrument.
        return state.get("version", 1), state["binary"]
    except (ValueError, TypeError, KeyError):
        return encoded


def read_inventory():
    try:
        cached = json.loads(INVENTORY_PATH.read_text(encoding="utf-8"))
        return {path: (stamp, labels) for path, (stamp, labels) in cached.items()
                if isinstance(stamp, int) and isinstance(labels, dict)
                and all(isinstance(name, str) and not any(c in label for c in "\r\n\t")
                        for label, name in labels.items())}
    except (OSError, ValueError, TypeError, AttributeError):
        return {}


def scan_instruments(previous=None):
    if previous is None:
        previous = read_inventory()
    sources, inventory = catalog(previous)
    try:
        INVENTORY_PATH.parent.mkdir(parents=True, exist_ok=True)
        if inventory != previous:
            temporary = INVENTORY_PATH.with_suffix(f".{os.getpid()}.tmp")
            temporary.write_text(json.dumps(inventory), encoding="utf-8")
            temporary.replace(INVENTORY_PATH)
    except (OSError, TypeError):
        pass
    return sources, inventory


def discover_instruments():
    # A native plugin may take seconds to initialize or crash while being probed.
    # Keep it off the process that renders the active keyboard.
    result = subprocess.run(
        [sys.executable, str(Path(__file__).resolve()), "--scan-instruments"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, encoding="utf-8",
        timeout=60, check=True,
        creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
    )
    return {label: tuple(source) for label, source in json.loads(result.stdout).items()}


# The browser sends the Casio control values. Zero is neutral on every control.
BIPOLAR = (-150, 150)
UNIPOLAR = (0, 300)
EFFECT_RANGES = {
    "cutoff": BIPOLAR, "resonance": UNIPOLAR, "attack": BIPOLAR, "attackMs": (0, 20_000), "release": BIPOLAR,
    "portamento": UNIPOLAR, "modulation": UNIPOLAR, "modulationRange": UNIPOLAR,
    "vibratoRate": BIPOLAR, "vibratoDepth": BIPOLAR, "vibratoDelay": BIPOLAR,
    "partVolume": UNIPOLAR, "pan": BIPOLAR, "reverb": UNIPOLAR, "chorus": UNIPOLAR, "delay": UNIPOLAR,
    "eqLow": BIPOLAR, "eqMid1": BIPOLAR, "eqMid2": BIPOLAR, "eqHigh": BIPOLAR,
    "eqIn": UNIPOLAR, "eqOut": UNIPOLAR,
}


def effect_values(values):
    if not isinstance(values, dict) or any(
        key not in EFFECT_RANGES or type(value) is not int
        or not EFFECT_RANGES[key][0] <= value <= EFFECT_RANGES[key][1]
        for key, value in values.items()
    ):
        raise ValueError("La zona contiene efectos no válidos.")
    return {key: value for key, value in values.items()
            if value and (key != "attack" or "attackMs" not in values)}


class EffectStage:
    # Each processor keeps its history when another control moves. A transition
    # renders both settings for one short ramp, then adopts the latest target.
    def __init__(self, key, board):
        self.current = self.target = (key, board)
        self.transition = None
        self.frames_done = 0
        self.target_key = key
        self.parameters = []

    def set_target(self, target):
        self.parameters.clear()
        self.target = target
        self.target_key = target[0] if target else None
        if self.frames_done or not self.current or not target:
            return
        current, updated = self.current[1], target[1]
        if len(current) != len(updated) or any(type(a) is not type(b) for a, b in zip(current, updated)):
            return
        self.target = self.current
        self.parameters = [
            (old, name, getattr(new, name))
            for old, new in zip(current, updated)
            for name in self.smooth_parameters.get(type(old), ())
            if not isinstance(old, pedalboard.Chorus) or self.smooth_mix or name != "mix"
        ]

    smooth_mix = True
    smooth_parameters = {
        pedalboard.LadderFilter: ("cutoff_hz", "resonance"),
        pedalboard.LowShelfFilter: ("gain_db",),
        pedalboard.HighShelfFilter: ("gain_db",),
        pedalboard.PeakFilter: ("gain_db",),
        pedalboard.Gain: ("gain_db",),
        pedalboard.Chorus: ("rate_hz", "depth", "mix"),
        pedalboard.Delay: ("feedback", "mix"),
        pedalboard.Reverb: ("wet_level", "dry_level"),
    }

    def reset(self):
        self.current = self.target
        for plugin, name, value in self.parameters:
            setattr(plugin, name, value)
        self.parameters.clear()
        self.transition = None
        self.frames_done = 0
        if self.current:
            self.current[1].reset()

    @property
    def finished(self):
        return self.current is None and self.target is None and self.transition is None

    def vibrato_mix(self, mix):
        for processor in (self.current, self.target, self.transition):
            if processor:
                processor[1][0].mix = mix

    def process(self, audio, rate, frames):
        if self.parameters:
            smoothing = 1 - math.exp(-frames / (rate * 0.015))
            remaining = []
            for plugin, name, target in self.parameters:
                current = getattr(plugin, name)
                change = target - current
                if abs(change) > 0.001:
                    remaining.append((plugin, name, target))
                    target = current + change * smoothing
                setattr(plugin, name, target)
            self.parameters = remaining
        if self.transition is None and self.frames_done == 0 and self.target is not self.current:
            self.transition = self.target
            self.frames_done = 1  # Zero means no transition, including a transition to dry.
        current = self.current[1](audio, rate, buffer_size=frames, reset=False) if self.current else audio
        if not self.frames_done:
            return current
        target = self.transition[1](audio, rate, buffer_size=frames, reset=False) if self.transition else audio
        length = max(2, int(rate * 0.012))
        start = self.frames_done - 1
        count = min(current.shape[1], target.shape[1])
        fade = np.minimum(1, (start + np.arange(count, dtype=np.float32)) / (length - 1))
        result = current[:, :count] * (1 - fade) + target[:, :count] * fade
        self.frames_done += count
        if self.frames_done > length:
            self.current, self.transition, self.frames_done = self.transition, None, 0
        return result


class ToneEffects:
    order = ("filter", "eqIn", "eqLow", "eqMid1", "eqMid2", "eqHigh", "vibrato", "chorus", "delay", "reverb")
    vibrato_delay = vibrato_mix = 0

    def __init__(self, settings):
        self.settings = settings
        def get(name):
            return settings.get(name, 0)

        self.release = get("release") / 64
        legacy_attack = min(0.3, 1.35 * (max(0, get("attack")) / 64) ** 2)
        self.attack = min(MAX_ATTACK_MS, settings.get("attackMs", round(1000 * legacy_attack))) / 1000
        self.portamento = min(1.8, 0.85 * (get("portamento") / 127) ** 1.5)
        pan = max(-1, min(1, get("pan") / 64))
        self.balance = (math.sqrt(1 - max(0, pan)), math.sqrt(1 + min(0, pan)))
        boost = 6 * get("partVolume") / 300 + 6 * get("eqOut") / 300
        self.gain = 10 ** (boost / 20)
        self.tail = 0
        self.remaining = 0
        self.silence = None
        self.stages = {}
        self.previous_gain = self.output_gain

        def add(key, settings, *plugins):
            self.stages[key] = EffectStage(settings, pedalboard.Pedalboard(plugins))

        filters = []
        cutoff, resonance = get("cutoff"), get("resonance")
        if cutoff < 0 or resonance:
            darken = max(0, -cutoff)
            octaves = 4.3 * min(darken, 64) / 64 + 1.57 * max(0, darken - 64) / 86
            hz = 5000 * 2 ** -octaves
            peak = 0.68 * resonance / 300
            filters.append(pedalboard.LadderFilter(cutoff_hz=hz, resonance=peak))
        if cutoff > 0:
            gain = 10 * cutoff / 150
            filters.append(pedalboard.HighShelfFilter(cutoff_frequency_hz=2300, gain_db=gain))
        if filters:
            add("filter", (cutoff, resonance), *filters)
        if get("eqIn"):
            add("eqIn", get("eqIn"), pedalboard.Gain(gain_db=6 * get("eqIn") / 300))
        for key, hz, filter_type in (
            ("eqLow", 160, pedalboard.LowShelfFilter),
            ("eqMid1", 500, pedalboard.PeakFilter),
            ("eqMid2", 2400, pedalboard.PeakFilter),
            ("eqHigh", 6000, pedalboard.HighShelfFilter),
        ):
            value = get(key)
            if value:
                db = min(8, abs(value)) + 4 * max(0, abs(value) - 8) / 142
                add(key, value, filter_type(cutoff_frequency_hz=hz, gain_db=math.copysign(db, value)))
        if any(get(key) for key in ("modulation", "modulationRange", "vibratoRate", "vibratoDepth", "vibratoDelay")):
            rate = max(0.45, min(18, 5 * 2 ** (1.35 * get("vibratoRate") / 64)))
            depth = 0.08 + 0.08 * get("vibratoDepth") / 150 + 0.20 * get("modulation") / 300 + 0.22 * get("modulationRange") / 300
            depth = max(0.02, min(0.50, depth))
            self.vibrato_mix = min(0.42, 0.16 + 0.26 * get("modulation") / 300)
            self.vibrato_delay = min(2.4, 0.12 * 2 ** (3.2 * get("vibratoDelay") / 64))
            vibrato = pedalboard.Chorus(rate_hz=rate, depth=depth, centre_delay_ms=3.5, mix=0)
            add("vibrato", (rate, depth), vibrato)
            self.stages["vibrato"].smooth_mix = False
        if get("chorus"):
            add("chorus", get("chorus"), pedalboard.Chorus(rate_hz=0.9, depth=0.32, centre_delay_ms=9, mix=min(0.96, 0.8 * get("chorus") / 127)))
        if get("delay"):
            send = get("delay")
            amount = send / 300
            feedback = 0.30 + 0.25 * amount
            mix = 0.48 * amount ** 0.8
            add("delay", send, pedalboard.Delay(delay_seconds=0.34, feedback=feedback, mix=mix))
            self.tail = 3.4 + 1.7 * amount
        if get("reverb"):
            wet = min(0.93, 0.65 * get("reverb") / 127)
            add("reverb", get("reverb"), pedalboard.Reverb(room_size=0.79, damping=0.42, wet_level=wet, dry_level=1 - 0.4 * wet))
            self.tail = max(self.tail, 4.5)

    @property
    def output_gain(self):
        return tuple(self.gain * balance for balance in self.balance)

    def transition_from(self, previous):
        if previous:
            self.remaining = previous.remaining
            self.silence = previous.silence
            self.previous_gain = previous.previous_gain
        else:
            self.previous_gain = (1, 1)

        for key in self.order:
            old = previous.stages.get(key) if previous else None
            new = self.stages.get(key)
            if old:
                if new is None or old.target_key != new.target_key:
                    old.set_target(new.current if new else None)
                self.stages[key] = old
            elif new:
                new.set_target(new.current)
                new.current = None

    def clear(self):
        self.remaining = 0
        for stage in self.stages.values():
            stage.reset()

    def process(self, audio, frames, rate, phrase_age):
        if isinstance(audio, np.ndarray):
            self.remaining = int(self.tail * rate)
        elif self.remaining:
            if self.silence is None or self.silence.shape[1] != frames:
                self.silence = np.zeros((2, frames), dtype=np.float32)
            audio = self.silence.copy()
            self.remaining = max(0, self.remaining - frames)
        else:
            return 0
        ramp = max(0, min(1, (phrase_age - self.vibrato_delay) / 0.15)) if "vibrato" in self.stages else 0
        for key in self.order:
            stage = self.stages.get(key)
            if stage:
                if key == "vibrato":
                    stage.vibrato_mix(self.vibrato_mix * ramp)
                audio = stage.process(audio, rate, frames)
                if stage.finished:
                    del self.stages[key]
        for channel, gain in enumerate(self.output_gain):
            previous = self.previous_gain[channel]
            if gain != previous and audio.shape[1]:
                audio[channel] *= np.linspace(previous, gain, audio.shape[1], dtype=np.float32)
            elif gain != 1:
                audio[channel] *= gain
        self.previous_gain = self.output_gain
        return audio


class OutputLimiter:
    """Stereo sample-peak limiter without an extra playback buffer."""
    ceiling = 10 ** (-1.5 / 20)
    headroom = 10 ** (-4 / 20)

    def __init__(self, frames, rate):
        self.ramp = np.linspace(0, 1, frames, dtype=np.float32)
        self.envelope = np.empty(frames, dtype=np.float32)
        self.release = math.exp(-frames / (0.09 * rate))
        self.gain = 1.0

    def process(self, mix):
        mix *= self.headroom
        if not np.isfinite(mix).all():
            np.nan_to_num(mix, copy=False, nan=0, posinf=0, neginf=0)
        peak = float(np.max(np.abs(mix)))
        required = self.ceiling / max(self.ceiling, peak)
        start = min(self.gain, required)
        end = min(required, 1 - (1 - start) * self.release)
        if start == end:
            if start != 1:
                mix *= start
        else:
            np.multiply(self.ramp, end - start, out=self.envelope)
            self.envelope += start
            mix *= self.envelope
        self.gain = end
        return mix


class PitchWheel:
    """Stereo phase vocoder for plugins with a fixed native bend range."""
    size = 2048
    hop = 256
    window = np.hanning(size).astype(np.float32)
    overlap_gain = hop / np.sum(window ** 2)
    unity_window = window ** 2 * overlap_gain
    bins = np.arange(size // 2 + 1)
    advance = 2 * np.pi * bins * hop / size

    def __init__(self):
        self.history = np.zeros((2, self.size), dtype=np.float32)
        self.tail = np.zeros_like(self.history)
        self.spectrum = np.zeros((2, self.bins.size), dtype=np.complex64)
        self.clear()

    def clear(self):
        self.history.fill(0)
        self.tail.fill(0)
        self.previous = self.phase = None
        self.pending = 0
        self.mix = 0.0
        self.ratio = 1.0

    def stretch(self, target):
        self.ratio += 0.6 * (target - self.ratio)
        spectrum = np.fft.rfft(np.roll(self.history * self.window, self.size // 2, axis=1))
        angles = np.angle(spectrum)
        if self.previous is None:
            self.phase = angles.copy()
        else:
            drift = (angles - self.previous - self.advance + np.pi) % (2 * np.pi) - np.pi
            self.phase = (self.phase + (self.advance + drift) * self.ratio + np.pi) % (2 * np.pi) - np.pi
        self.previous = angles
        positions = self.bins * self.ratio
        valid = positions < self.bins[-1]
        index = positions[valid].astype(np.intp)
        fraction = positions[valid] - index
        bins = np.abs(spectrum[:, valid]) * np.exp(1j * self.phase[:, valid])
        self.spectrum.fill(0)
        for ch in range(2):
            np.add.at(self.spectrum[ch], index, bins[ch] * (1 - fraction))
            np.add.at(self.spectrum[ch], index + 1, bins[ch] * fraction)
        frame = np.fft.irfft(self.spectrum, n=self.size)
        gain = self.overlap_gain * math.sqrt(max(self.ratio, 1 / self.ratio))
        self.tail += np.roll(frame, self.size // 2, axis=1) * self.window * gain

    def process(self, audio, rate, semitones):
        target = 2 ** (semitones / 12)
        frames = audio.shape[1]
        wet = float(semitones != 0)
        shifted = np.empty_like(audio) if wet or self.mix else None
        offset = 0
        while offset < frames:
            count = min(frames - offset, self.hop - self.pending)
            end = offset + count
            if shifted is not None:
                shifted[:, offset:end] = self.tail[:, self.pending:self.pending + count]
            start = self.size - self.hop + self.pending
            self.history[:, start:start + count] = audio[:, offset:end]
            self.pending += count
            offset = end
            if self.pending == self.hop:
                self.tail[:, :-self.hop] = self.tail[:, self.hop:]
                self.tail[:, -self.hop:] = 0
                if shifted is None:
                    self.tail += self.history * self.unity_window
                    self.previous = None
                    self.ratio = 1.0
                else:
                    self.stretch(target)
                self.history[:, :-self.hop] = self.history[:, self.hop:]
                self.pending = 0
        if shifted is None:
            return audio
        ramp = np.minimum(np.arange(1, frames + 1, dtype=np.float32) / max(1, round(rate * 0.014)), 1)
        blend = self.mix + (wet - self.mix) * ramp
        self.mix = float(blend[-1])
        return audio * (1 - blend) + shifted * blend


class Instrument:
    def __init__(self, source):
        path, name = source
        self.source = source
        self.plugin = pedalboard.load_plugin(path, plugin_name=name)
        self.defaults = self.plugin.raw_state
        self.applied_state = ";"
        self.editor_baseline = None
        self.pending_snapshot = None
        self.events = []
        self.held = set()
        self.sustained = {}
        self.pedal = False
        self.sustain = 3
        self.release_delay = SUSTAIN_SECONDS[self.sustain]
        self.fade_start = self.fade_end = 0.0
        self.fade_gain = self.fade_target = 1.0
        self.frame_times = None
        release_name = {
            ("UADx PolyMAX Synth", "Universal Audio (UADx)"): "Amp Env Release",
            ("Pianoverse", "IK Multimedia"): "A Env Release",
        }.get((self.plugin.name, self.plugin.manufacturer_name))
        self.amp_release = self.controls().get(release_name) if release_name else None
        self.preset_release = self.live_release = None
        self.level = 0.7
        self.previous_level = None
        self.effects = None
        self.effect_tail = None
        self.release_time = self.release_delay
        self.phrase_start = 0.0
        self.attack_start = 0.0
        self.attack_duration = self.attack_entry_gain = 0.0
        self.audible = False
        self.dry_audible = False
        self.bend_range = 2
        self.wheel = 8192
        self.bend_value = 8192
        self.pitch_wheel = None
        self.last_pitch = None
        self.last_note_at = 0.0
        self.glide_start = self.glide_end = 0.0
        self.glide_bend = 0
        self.clock = 0.0
        self.muted = True
        self.quiet_frames = 0

    def controls(self):
        return {p.name: p for p in self.plugin._parameters
                if not p.name.lower().startswith(("midi cc", "midi_cc"))}

    def event(self, status, pitch, value):
        self.events.append((bytes((status, pitch, value)), 0.0))

    def set_effects(self, effects, smooth=True):
        previous = self.effects
        before = previous.release if previous else 0
        after = effects.release if effects else 0
        self.effects = effects
        if smooth:
            old = previous or self.effect_tail
            self.effect_tail = None
            if not self.muted:
                if effects is not None:
                    effects.transition_from(old)
                elif old is not None:
                    self.effect_tail = ToneEffects({})
                    self.effect_tail.transition_from(old)
        if before != after:
            Instrument.set_sustain(self, self.sustain)
        if self.glide_end and not (effects and effects.portamento):
            self.glide_end = 0
            self.send_bend()

    def set_bend_range(self, semitones):
        self.bend_range = semitones
        if semitones not in (0, 2) and self.pitch_wheel is None:
            self.pitch_wheel = PitchWheel()
        for control, value in ((101, 0), (100, 0), (6, 2), (38, 0), (101, 127), (100, 127)):
            self.event(176, control, value)
        self.send_bend()

    def send_bend(self, glide=0):
        wheel = self.wheel - 8192 if self.bend_range == 2 else 0
        bend = max(0, min(16383, 8192 + wheel + glide))
        if bend != self.bend_value:
            self.event(224, bend & 127, bend >> 7)
            self.bend_value = bend

    def begin_phrase(self, pitch):
        fresh = not self.held
        if fresh:
            self.phrase_start = self.clock
            length = self.effects.portamento if self.effects else 0
            if length and self.last_pitch is not None and self.clock - self.last_note_at < 1.2:
                self.glide_bend = max(-8192, min(8191, (self.last_pitch - pitch) * 4096))
                if self.glide_bend:
                    self.glide_start = self.clock
                    self.glide_end = self.clock + length
                    self.advance_glide()
        elif self.glide_end:
            # Leave chords at concert pitch.
            self.glide_end = 0
            self.send_bend()
        self.last_pitch = pitch
        self.last_note_at = self.clock

    def advance_glide(self):
        remaining = max(0, (self.glide_end - self.clock) / (self.glide_end - self.glide_start))
        self.send_bend(round(self.glide_bend * remaining ** 2))
        if not remaining:
            self.glide_end = 0

    def release_sustain(self):
        for pitch in self.sustained:
            self.event(128, pitch, 0)
        self.sustained.clear()

    def gain_at(self, time):
        if not self.fade_end:
            return self.fade_target
        remaining = (self.fade_end - time) / (self.fade_end - self.fade_start)
        if self.fade_target == 0:
            return self.fade_gain * (1 - (1 - remaining) ** 1.5) ** 2
        return 1 - (1 - self.fade_gain) * remaining

    def attack_gain(self, elapsed):
        progress = np.clip(elapsed / self.attack_duration, 0, 1) if self.attack_duration else 1.0
        return self.attack_entry_gain + (1 - self.attack_entry_gain) * progress ** 2 * (3 - 2 * progress)

    def start_fade(self, duration, target=0.0):
        self.fade_gain = self.gain_at(self.clock)
        self.fade_target = target
        self.fade_start = self.clock
        self.fade_end = self.clock + duration

    def silence(self):
        self.release_sustain()
        for pitch in self.held:
            self.event(128, pitch, 0)
        self.held.clear()
        self.fade_end, self.fade_target = 0.0, 1.0
        self.pedal = False
        if self.effects:
            self.effects.clear()
        self.effect_tail = None
        self.glide_end = 0
        self.wheel = 8192
        self.send_bend()
        if self.pitch_wheel:
            self.pitch_wheel.clear()
        self.last_pitch = None
        for control in (64, 123, 120):
            self.event(176, control, 0)
        self.muted = True
        self.audible = self.dry_audible = False
        self.previous_level = None

    def release_for_switch(self):
        self.midi(176, 64, 0)
        for pitch in tuple(self.held):
            self.midi(128, pitch, 0)
        self.midi(224, 0, 64)

    def set_sustain(self, level):
        offset = self.effects.release if self.effects else 0
        duration = min(32, SUSTAIN_SECONDS[level] * 2 ** offset + 2.2 * max(0, offset))
        previous_duration, self.release_time = self.release_time, duration
        release = self.amp_release
        self.release_delay = duration
        if release is not None:
            # Use the plugin's envelope per voice. Pianoverse has a normalized
            # damper control, so longer settings let the samples decay before Note Off.
            if self.live_release is None or release.raw_value != self.live_release:
                self.preset_release = release.raw_value
            if release.name == "A Env Release":
                raw = min(1.0, duration / PIANOVERSE_DAMPER_TAIL)
                self.release_delay = max(0.0, duration - PIANOVERSE_DAMPER_TAIL)
            else:
                raw = release.get_raw_value_for_text(f"{duration:.2f}") if duration else 0.0
                raw = max(0.0, min(1.0, raw))
                self.release_delay = 0.0
            target = raw if offset < 0 else max(self.preset_release, raw)
            if target != release.raw_value:
                release.raw_value = target
            self.live_release = release.raw_value if duration or offset else None
        if level == self.sustain and duration == previous_duration:
            return
        if self.pedal and bool(level) != bool(self.sustain):
            self.event(176, 64, 127 if level else 0)
        self.sustain = level
        fading_out = self.fade_end and self.fade_target == 0
        released_on_disable = not duration and release is None and self.sustained and not self.held
        if fading_out or released_on_disable:
            self.start_fade(duration or FAST_RELEASE)
        elif not duration:
            self.release_sustain()

    def midi(self, status, pitch, value, continuing=False):
        kind = status & 240
        if kind == 144 and value:
            elapsed = self.clock - self.attack_start
            sounding = self.audible or self.dry_audible or continuing
            if not self.held and not sounding:
                self.attack_entry_gain = 0
                self.attack_start = self.clock
                self.attack_duration = self.effects.attack if self.effects else 0
            elif self.muted and continuing:
                self.attack_start = self.clock
                self.attack_entry_gain = 0
                self.attack_duration = ATTACK_RECOVERY
            elif sounding and elapsed < self.attack_duration and (not self.held or elapsed >= 0.08):
                # Keep the current signal level and rise quickly on a chord change.
                self.attack_entry_gain = float(self.attack_gain(elapsed))
                self.attack_start = self.clock
                self.attack_duration = ATTACK_RECOVERY
            if self.muted:
                self.fade_end, self.fade_target = 0.0, 1.0
            elif self.fade_target < 1:
                # Keep the notes from the previous phrase and restore full gain
                # smoothly for the new attack.
                self.start_fade(ATTACK_RECOVERY, 1.0)
            if pitch in self.sustained:
                del self.sustained[pitch]
                self.event(128, pitch, 0)
            if pitch in self.held:
                self.event(128, pitch, 0)
            self.muted = False
            self.quiet_frames = 0
            self.begin_phrase(pitch)
            self.held.add(pitch)
            self.event(144, pitch, value)
        elif kind in (128, 144):
            if pitch not in self.held:
                return
            self.held.remove(pitch)
            if self.release_delay or (self.sustain and self.pedal):
                self.sustained[pitch] = self.clock
                if not self.held and not (self.pedal and self.sustain) and self.amp_release is None:
                    self.start_fade(self.release_time)
            else:
                self.event(128, pitch, 0)
        elif kind == 224:
            self.wheel = (value << 7) | pitch
            if self.glide_end:
                self.advance_glide()
            else:
                self.send_bend()
        elif kind == 176 and pitch == 64:
            down = value >= 64
            if down == self.pedal:
                return
            self.pedal = down
            if not self.sustain:
                return
            self.event(176, 64, value)
            if down and self.fade_end and self.fade_target == 0:
                self.fade_target = self.gain_at(self.clock)
                self.fade_end = 0.0
            elif not down and self.sustained:
                if not self.release_delay:
                    self.release_sustain()
                else:
                    # Released voices get a fresh tail even with other keys held.
                    for note in self.sustained:
                        self.sustained[note] = self.clock
                    if not self.held and self.amp_release is None:
                        self.start_fade(self.release_time)
        elif kind == 176 and pitch in (120, 123):
            self.silence()

    def render(self, events, frames, rate):
        # Round up inside the frame so duration conversion cannot drop a sample.
        return self.plugin(events, duration=(frames + 0.25) / rate, sample_rate=rate,
                           num_channels=2, buffer_size=frames, reset=False)

    def audio(self, frames, rate):
        if self.muted and not self.events:
            return 0
        if self.sustained and (not self.fade_end or self.fade_target != 0) and not (self.pedal and self.sustain):
            cutoff = self.clock - self.release_delay
            for pitch, released_at in list(self.sustained.items()):
                if released_at <= cutoff:
                    del self.sustained[pitch]
                    self.event(128, pitch, 0)
        if self.glide_end and self.clock > self.glide_start:
            self.advance_glide()
        events, self.events = self.events, []
        audio = self.render(events, frames, rate)
        if self.pitch_wheel and audio.shape[1]:
            wheel = self.wheel - 8192
            semitones = self.bend_range * wheel / (8191 if wheel > 0 else 8192) if self.bend_range not in (0, 2) else 0
            audio = self.pitch_wheel.process(audio, rate, semitones)
        attack_age = self.clock - self.attack_start
        attacking = attack_age < self.attack_duration
        if self.fade_end or attacking:
            if self.frame_times is None or len(self.frame_times) != frames:
                self.frame_times = np.arange(frames, dtype=np.float64) / rate
        if attacking:
            elapsed = attack_age + self.frame_times[:audio.shape[1]]
            audio *= self.attack_gain(elapsed)
        if self.fade_end:
            remaining = self.fade_end - self.clock - self.frame_times[:audio.shape[1]]
            remaining = np.maximum(remaining / (self.fade_end - self.fade_start), 0)
            if self.fade_target == 0:
                audio *= self.fade_gain * (1 - (1 - remaining) ** 1.5) ** 2
            else:
                audio *= 1 - (1 - self.fade_gain) * remaining
        elif self.fade_target != 1:
            audio *= self.fade_target
        self.clock += frames / rate
        if self.muted:
            self.dry_audible = False
            return 0
        if self.fade_end and self.clock >= self.fade_end:
            self.fade_end = 0.0
            if self.fade_target == 0:
                self.release_sustain()
                self.event(176, 120, 0)
                self.muted = True
        elif not self.held and not self.sustained:
            if np.max(audio, initial=0) < 1e-5 and np.min(audio, initial=0) > -1e-5:
                self.quiet_frames += frames
                self.muted = self.quiet_frames >= rate
            else:
                self.quiet_frames = 0
        if self.previous_level is None or self.previous_level == self.level:
            audio *= self.level
        elif audio.shape[1]:
            audio *= np.linspace(self.previous_level, self.level, audio.shape[1], dtype=np.float32)
        self.previous_level = self.level
        self.dry_audible = bool(np.max(np.abs(audio), initial=0) >= SILENCE_PEAK)
        return audio

    def output_audio(self, frames, rate):
        audio = self.audio(frames, rate)
        result = self.process_effects(audio, frames, rate, self.clock - self.phrase_start)
        self.audible = isinstance(result, np.ndarray) and bool(np.max(np.abs(result), initial=0) >= SILENCE_PEAK)
        return result

    def process_effects(self, audio, frames, rate, phrase_age):
        effects = self.effects or self.effect_tail
        if effects is None:
            return audio
        result = effects.process(audio, frames, rate, phrase_age)
        if self.effect_tail and (not isinstance(result, np.ndarray) or not effects.stages):
            self.effect_tail = None
        return result

    @property
    def playing(self):
        return (not self.muted or self.events or (self.effects and self.effects.remaining)
                or (self.effect_tail and self.effect_tail.remaining))

    @contextmanager
    def preset_envelope(self):
        release = self.amp_release
        if release is None or self.live_release is None or release.raw_value != self.live_release:
            yield
            return
        release.raw_value = self.preset_release
        try:
            yield
        finally:
            release.raw_value = self.live_release

    def preset_state(self):
        with self.preset_envelope():
            return self.plugin.raw_state

    def capture_state(self):
        with self.preset_envelope():
            raw = self.plugin.raw_state
            parameters = {name: p.raw_value for name, p in self.controls().items()}
        self.pending_snapshot = raw
        return (raw, parameters, self.plugin.name, self.plugin.manufacturer_name, type(self.plugin).__name__)

    @staticmethod
    def encode_snapshot(state):
        raw, parameters, name, vendor, plugin_format = state
        compact = zlib.compress(raw, level=3) if len(raw) <= MAX_RAW_PRESET else b""
        has_native = bool(compact) and len(compact) <= native_preset_limit(name, vendor, plugin_format)
        if not has_native and not parameters:
            raise ValueError("Este instrumento no expone parámetros y su estado es demasiado grande para guardar.")
        return {
            "version": 2, "name": name, "vendor": vendor,
            "format": plugin_format,
            "binary": base64.b64encode(compact).decode() if has_native else None,
            "parameters": parameters,
        }

    def load_local_default(self):
        plugin = self.plugin
        if not is_pianoverse(plugin.name, plugin.manufacturer_name, type(plugin).__name__):
            return
        # The local file contains a state captured from this computer's installed piano.
        try:
            with PIANOVERSE_DEFAULT_PATH.open(encoding="utf-8") as source:
                limit = 4 * MAX_PIANOVERSE_PRESET // 3 + 32_768
                state = source.read(limit + 1)
        except FileNotFoundError:
            return
        if len(state) > limit:
            raise ValueError("El preset inicial de Pianoverse excede el tamaño permitido.")
        self.restore(state)

    def restore(self, encoded):
        if encoded == ";":
            self.plugin.raw_state = self.defaults
            return
        if not encoded.startswith("{"):
            raise ValueError("Este preset antiguo usa otro motor. Vuelve a elegir el instrumento y guarda una copia.")
        state = json.loads(encoded)
        if (state["name"], state["vendor"]) != (self.plugin.name, self.plugin.manufacturer_name):
            raise ValueError("El instrumento instalado no corresponde al preset.")
        version = state.get("version", 1)
        if version not in (1, 2):
            raise ValueError("El preset usa un formato de ajustes incompatible.")
        if state["format"] == type(self.plugin).__name__ and state.get("binary"):
            raw = base64.b64decode(state["binary"], validate=True)
            if version == 2:
                if len(raw) > native_preset_limit(state["name"], state["vendor"], state["format"]):
                    raise ValueError("Los ajustes del instrumento exceden el tamaño permitido.")
                decoder = zlib.decompressobj()
                raw = decoder.decompress(raw, MAX_RAW_PRESET + 1)
                if len(raw) > MAX_RAW_PRESET or not decoder.eof or decoder.unused_data:
                    raise ValueError("Los ajustes comprimidos del instrumento no son válidos.")
            self.plugin.raw_state = raw
        else:
            values = state["parameters"]
            controls = self.controls()
            if not values or (set(values) - {"Master Bypass"}) - set(controls):
                raise ValueError("Instala el mismo formato del instrumento para recuperar este sonido.")
            self.plugin.raw_state = self.defaults
            for key, value in values.items():
                if type(value) not in (int, float) or not 0 <= value <= 1:
                    raise ValueError("El preset contiene un parámetro no válido.")
                if key in controls:
                    controls[key].raw_value = value


class StringInstrument(Instrument):
    """Two Pocket Strings instances let a released chord fade under a new attack."""

    def prepare_alternate(self, frames, rate):
        self.alternate = Instrument(self.source)
        self.alternate.plugin.raw_state = self.plugin.raw_state
        self.alternate.render([], frames, rate)
        self.lead = self
        self.editing = False

    def set_effects(self, effects):
        super().set_effects(effects)
        # Process effects on the combined signal, with the same attack on both lanes.
        self.alternate.set_effects(effects, smooth=False)

    def set_sustain(self, level):
        super().set_sustain(level)
        self.alternate.set_sustain(level)

    def set_bend_range(self, semitones):
        super().set_bend_range(semitones)
        self.alternate.set_bend_range(semitones)

    def midi(self, status, pitch, value):
        kind = status & 240
        if kind in (176, 224):
            if kind == 176 and pitch in (120, 123):
                self.silence()
            else:
                super().midi(status, pitch, value)
                self.alternate.midi(status, pitch, value)
            return

        lead = self.lead
        if kind == 144 and value and lead.sustained and (not lead.pedal or (lead.effects and lead.effects.attack)):
            spare = self.alternate if lead is self else self
            overlap = 0.16 + 0.22 * math.sqrt(lead.release_time)
            if not self.editing and not lead.held and spare.muted:
                # Keep the old chord at its current gain as the new attack starts.
                isolated = lead.sustained.keys() == {pitch} and not lead.pedal
                lead.start_fade(min(overlap, 0.18) if isolated else overlap)
                spare.last_pitch = lead.last_pitch
                spare.last_note_at = spare.clock - (lead.clock - lead.last_note_at)
                self.lead = lead = spare
            else:
                # In legato or a rapid change, keep the held notes and let the
                # released ones go into the instrument's natural release sooner.
                cutoff = lead.clock + overlap / 2 - lead.release_delay
                for note, released_at in lead.sustained.items():
                    lead.sustained[note] = min(released_at, cutoff)
        other = self.alternate if lead is self else self
        Instrument.midi(lead, status, pitch, value, continuing=self.audible or other.dry_audible)

    def silence(self):
        super().silence()
        self.alternate.silence()
        self.lead = self

    def release_for_switch(self):
        self.midi(176, 64, 0)
        for pitch in tuple(self.lead.held):
            self.midi(128, pitch, 0)
        self.midi(224, 0, 64)

    def audio(self, frames, rate):
        self.alternate.level = self.level
        return super().audio(frames, rate) + self.alternate.audio(frames, rate)

    def output_audio(self, frames, rate):
        audio = self.audio(frames, rate)
        result = self.process_effects(audio, frames, rate, self.lead.clock - self.lead.phrase_start)
        self.audible = isinstance(result, np.ndarray) and bool(np.max(np.abs(result), initial=0) >= SILENCE_PEAK)
        return result

    @property
    def playing(self):
        return super().playing or not self.alternate.muted or self.alternate.events

    @contextmanager
    def edit_patch(self, lock):
        with lock:
            if self.lead is self.alternate:
                self.silence()
            before = self.plugin.raw_state
            self.editing = True
        try:
            yield
        finally:
            with lock:
                state = self.plugin.raw_state
                if state != before:
                    self.alternate.silence()
                    self.alternate.plugin.raw_state = state
                self.editing = False


class Host:
    def __init__(self, sources):
        self.sources = sources
        self.slots = {}
        self.inactive = {}
        self.warming = {}
        self.warm_jobs = []
        self.prepared_stages = {}
        self.cache_lock = Lock()
        self.plugin_loader = Lock()
        self.output_lock = Lock()
        self.preloader = None
        self.loader = None
        self.staged = None
        self.retiring = {}
        self.lock = Lock()
        self.audio_queue = SimpleQueue()
        self.control_updates = {}
        self.pending_switch = SimpleQueue()
        self.control_lock = Lock()
        self.levels = ({}, 0.0, False)
        self.underruns = self.render_gaps = 0
        self.workers = None
        self.worker_count = min(4, (os.cpu_count() or 1) // 2)
        self.error = None
        self.output = None
        self.recent_configs = []

    def apply_audio_commands(self):
        while True:
            try:
                verb, channel, value = self.audio_queue.get_nowait()
            except Empty:
                break
            if verb == "midi":
                for status, pitch, velocity in value:
                    slot = self.slots.get(status & 15)
                    if slot:
                        slot.midi(status, pitch, velocity)
                    if status >> 4 == 11 and pitch == 120:
                        for old in self.retiring:
                            old.silence()
                        self.retiring.clear()
        with self.control_lock:
            changes, self.control_updates = self.control_updates, {}
        for (verb, channel), value in changes.items():
            slot = self.slots.get(channel)
            if slot is None:
                continue
            try:
                if verb == "effects":
                    slot.set_effects(value)
                elif verb == "sustain":
                    slot.set_sustain(value)
                elif verb == "bend-range":
                    slot.set_bend_range(value)
                else:
                    slot.level = value
            except Exception:
                self.error = f"No se pudo actualizar el sonido de la zona {channel + 1}."

    @staticmethod
    def signal_level(audio):
        if not isinstance(audio, np.ndarray) or not audio.size:
            return 0.0
        flat = audio.reshape(-1)
        power = float(np.dot(flat, flat)) / flat.size
        if not math.isfinite(power) or power < 1e-9:
            return 0.0
        # RMS responds to actual signal energy, including register, effects and decay.
        return round(max(0.0, min(1.0, (10 * math.log10(power) + 58) / 55)) ** 1.65, 3)

    def render_slot(self, channel, slot, frames, rate):
        try:
            return slot.output_audio(frames, rate)
        except Exception:
            slot.silence()
            # Stop retrying a plugin that fails even when processing panic.
            slot.events.clear()
            if isinstance(slot, StringInstrument):
                slot.alternate.events.clear()
            self.error = f"El instrumento de la zona {channel + 1} no pudo procesar el audio."
            return 0

    def mix_audio(self, mix, frames, rate, measure=False):
        mix.fill(0)
        if not self.lock.acquire(blocking=False):
            return False
        try:
            self.apply_audio_commands()
            try:
                pending = self.pending_switch.get_nowait()
            except Empty:
                pending = None
            if pending and pending[0].set_running_or_notify_cancel():
                finished, swap = pending
                try:
                    swap()
                except Exception as error:
                    finished.set_exception(error)
                else:
                    finished.set_result(None)
            active = [(channel, slot) for channel, slot in self.slots.items() if slot.playing]
            # Distinct plugin instances can render concurrently. Keep single-layer
            # playback on the callback thread to avoid worker scheduling overhead.
            if self.workers and len(active) > 1:
                pending = [self.workers.submit(self.render_slot, channel, slot, frames, rate)
                           for channel, slot in active[1:]]
                buffers = [self.render_slot(*active[0], frames, rate)]
                buffers.extend(job.result() for job in pending)
            else:
                buffers = [self.render_slot(channel, slot, frames, rate) for channel, slot in active]
            if measure:
                self.levels = ({ch: self.signal_level(audio) for (ch, _), audio in zip(active, buffers)},
                               0.0, bool(active or self.retiring))
            for slot, (channel, remaining) in list(self.retiring.items()):
                if remaining <= 0 or not slot.playing:
                    slot.silence()
                    del self.retiring[slot]
                    continue
                audio = self.render_slot(channel, slot, frames, rate)
                if isinstance(audio, np.ndarray):
                    fade = np.clip((remaining - np.arange(audio.shape[1]) / rate) / PRESET_FADE, 0, 1)
                    audio *= fade
                    buffers.append(audio)
                self.retiring[slot] = (channel, remaining - frames / rate)
            for audio in buffers:
                if isinstance(audio, np.ndarray):
                    count = min(audio.shape[1], frames)
                    mix[:, :count] += audio[:, :count]
            return True
        finally:
            self.lock.release()

    def close_output(self):
        if self.preloader:
            self.preloader.shutdown(cancel_futures=True)
        if self.loader:
            self.loader.shutdown(cancel_futures=True)
        with self.output_lock:
            if self.output:
                self.output.close()
        if self.workers:
            self.workers.shutdown()

    def open_output(self):
        preferred = None
        if sys.platform == "win32":
            preferred = next((api["default_output_device"] for api in sounddevice.query_hostapis()
                              if api["name"] == "Windows WASAPI" and api["default_output_device"] >= 0), None)
        for device in dict.fromkeys((preferred, None)):
            # Use a stable render size for the plugins. Avoid the Windows
            # default host's large device buffer when falling back from WASAPI.
            profiles = [(512, 0.045)]
            if sys.platform != "win32":
                profiles.insert(0, (256, 0.018))
            for block_size, latency in profiles:
                stream = None
                mix = limiter = ramp = None
                last_frame = np.zeros(2, dtype=np.float32)
                interrupted = False
                meter_frames = 0
                try:
                    rate = sounddevice.query_devices(device, "output")["default_samplerate"]

                    def fill(out, frames, timing, status):
                        nonlocal mix, limiter, ramp, interrupted, meter_frames
                        if status.output_underflow:
                            self.underruns += 1
                        meter_frames += frames
                        measure = meter_frames >= rate / 40
                        if measure:
                            meter_frames = 0
                        if mix is None or mix.shape[1] != frames:
                            mix = np.empty((2, frames), dtype=np.float32)
                            gain = limiter.gain if limiter else 1.0
                            limiter = OutputLimiter(frames, rate)
                            limiter.gain = gain
                            ramp = np.linspace(0, 1, min(frames, max(2, int(rate * 0.002))), dtype=np.float32)
                        if self.mix_audio(mix, frames, rate, measure):
                            out[:] = limiter.process(mix).T
                            if measure:
                                zones, _, active = self.levels
                                self.levels = (zones, self.signal_level(mix), active)
                            if interrupted:
                                out[:len(ramp)] *= ramp[:, None]
                            interrupted = False
                        else:
                            # A native preset read may occupy the plugin for a block.
                            # Ramp across that gap instead of inserting a hard step.
                            self.render_gaps += 1
                            out.fill(0)
                            out[:len(ramp)] = (1 - ramp[:, None]) * last_frame
                            interrupted = True
                        last_frame[:] = out[-1]

                    stream = sounddevice.OutputStream(device=device, channels=2, dtype="float32",
                                                      samplerate=rate, blocksize=block_size, latency=latency,
                                                      callback=fill)
                    stream.start()
                    return stream
                except sounddevice.PortAudioError:
                    if stream is not None:
                        stream.close()
        raise ValueError("No se pudo usar la salida de audio. Comprueba el dispositivo y vuelve a conectar.")

    def zone_specs(self, data):
        if not isinstance(data, list) or len(data) > 16:
            raise ValueError("El teclado contiene zonas no válidas.")
        visited = set()
        for config in data:
            if not isinstance(config, list) or len(config) not in (5, 6, 7):
                raise ValueError("La zona contiene ajustes no válidos.")
            channel, label, encoded, volume, sustain = config[:5]
            effects = effect_values(config[5]) if len(config) >= 6 else {}
            bend = config[6] if len(config) == 7 else 2
            if (type(channel) is not int or not 0 <= channel < 16 or channel in visited
                    or not isinstance(label, str) or (label and label not in self.sources)
                    or not isinstance(encoded, str) or len(encoded) > 8_000_000
                    or type(volume) not in (int, float) or not 0 <= volume <= 1
                    or type(sustain) is not int or not 0 <= sustain <= 9
                    or type(bend) is not int or not 0 <= bend <= 24):
                raise ValueError("La zona contiene ajustes no válidos.")
            visited.add(channel)
            yield channel, label, encoded, volume, sustain, effects, bend

    def ensure_output(self):
        if self.output is None:
            with self.output_lock:
                if self.output is None:
                    self.output = self.open_output()
        return self.output

    def prewarm_output(self):
        try:
            self.ensure_output()
        except (ValueError, sounddevice.PortAudioError):
            # A later configuration retries if the device was unavailable on startup.
            pass

    def read_recent(self):
        try:
            with RECENT_CONFIG_PATH.open(encoding="utf-8") as file:
                data = json.loads(file.read(RECENT_CONFIG_LIMIT + 1))
            if isinstance(data, list):
                presets = [data]  # Single configuration from earlier engines.
            else:
                presets = data["presets"]
            return [config for config in presets[:2] if isinstance(config, list) and len(config) <= 16
                    and all(isinstance(entry, list) and len(entry) == 5
                            and isinstance(entry[1], str) and isinstance(entry[2], str) for entry in config)]
        except (OSError, ValueError, TypeError, KeyError):
            return []

    def prewarm_recent(self, presets):
        for data in presets:
            try:
                specs = list(self.zone_specs([config for config in data if config[1] in self.sources]))
            except (ValueError, TypeError, IndexError):
                continue
            self.warm_slots(specs, self.sources)

    def warm_slots(self, specs, sources):
        keys = {ch: self.slot_key(ch, sources[label], state) for ch, label, state, *_ in specs if label}
        slots = self.cached_slots(keys, reuse=True)
        self.load_missing_slots(specs, sources, slots, skip_failures=True)

    @staticmethod
    def slot_key(channel, source, state):
        return channel, source, native_state_key(source, state)

    def load_missing_slots(self, specs, sources, slots, skip_failures=False):
        for ch, label, state, *_ in specs:
            if not label or slots[ch] is not None:
                continue
            try:
                slots[ch] = self.prepared_slot(ch, label, state, sources[label])
            except Exception:
                if not skip_failures:
                    raise
        return slots

    def remember_recent(self):
        labels = {source: label for label, source in self.sources.items()}
        config = [[channel, labels[slot.source], slot.applied_state, slot.level, slot.sustain]
                  for channel, slot in self.slots.items()
                  if slot.applied_state is not None and slot.source in labels]
        if not config or config in self.recent_configs:
            return
        signature = {(entry[1], entry[2]) for entry in config}
        presets = [config, *[old for old in self.recent_configs
                             if {(entry[1], entry[2]) for entry in old} != signature][:1]]
        try:
            encoded = json.dumps({"presets": presets}, ensure_ascii=False)
            if len(encoded) > RECENT_CONFIG_LIMIT:
                return
            RECENT_CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
            temporary = RECENT_CONFIG_PATH.with_suffix(f".{os.getpid()}.tmp")
            temporary.write_text(encoded, encoding="utf-8")
            temporary.replace(RECENT_CONFIG_PATH)
            self.recent_configs = presets
        except OSError:
            pass

    def remember_slot(self, key, slot):
        self.inactive.pop(key, None)
        self.inactive[key] = slot
        if is_pianoverse(slot.plugin.name, slot.plugin.manufacturer_name, type(slot.plugin).__name__):
            piano_keys = [candidate for candidate in self.inactive if candidate[1] == key[1]]
            if len(piano_keys) > 3:
                del self.inactive[piano_keys[0]]
        while len(self.inactive) > MAX_INACTIVE_INSTRUMENTS:
            del self.inactive[next(iter(self.inactive))]

    def cached_slot(self, key):
        channel, source, encoded = key
        active = self.slots.get(channel)
        if active is not None and (active.source, native_state_key(active.source, active.applied_state)) == (source, encoded):
            return active
        return self.inactive.get(key)

    def cached_slots(self, keys, reuse=False):
        with self.cache_lock:
            slots = {channel: self.cached_slot(key) for channel, key in keys.items()}
            if reuse:
                reserved = {slot for slot in slots.values() if slot is not None}
                candidates = list(dict.fromkeys((*self.slots.values(), *self.inactive.values())))
                for channel, slot in slots.items():
                    if slot is not None:
                        continue
                    _, source, state = keys[channel]
                    for candidate in candidates:
                        if candidate not in reserved and (
                            candidate.source, native_state_key(candidate.source, candidate.applied_state)
                        ) == (source, state):
                            slots[channel] = candidate
                            reserved.add(candidate)
                            break
        return slots

    def prepared_slot(self, channel, label, encoded, source=None):
        if source is None:
            source = self.sources[label]
        key = self.slot_key(channel, source, encoded)
        with self.cache_lock:
            slot = self.cached_slot(key)
            if slot is not None:
                if key in self.inactive:
                    self.remember_slot(key, slot)
                return slot
            future = self.warming.get(key)
            if future is None:
                self.warming[key] = future = Future()
                create = True
            else:
                create = False
        if not create:
            return future.result()

        try:
            # Some vendors share native state across instances while loading.
            with self.plugin_loader:
                kind = StringInstrument if label.split(": ", 1)[-1] == "Pocket Strings (Crow Hill)" else Instrument
                slot = kind(source)
                if encoded == ";":
                    slot.load_local_default()
                else:
                    slot.restore(encoded)
                    slot.applied_state = encoded
                stream = self.ensure_output()
                frames, rate = stream.blocksize, stream.samplerate
                slot.render([], frames, rate)
                if isinstance(slot, StringInstrument):
                    slot.prepare_alternate(frames, rate)
            with self.cache_lock:
                self.remember_slot(key, slot)
            future.set_result(slot)
            return slot
        except Exception as error:
            future.set_exception(error)
            raise
        finally:
            with self.cache_lock:
                self.warming.pop(key, None)

    def prepare(self, data):
        cache_key = None
        if isinstance(data, list) and len(data) == 2 and isinstance(data[0], str):
            cache_key, data = data
            if not cache_key or len(cache_key) > 100 or any(ord(char) < 32 for char in cache_key):
                raise ValueError("La preparación del preset no es válida.")
            existing = self.prepared_stages.get(cache_key)
            if existing and not existing[1].done():
                return ""
        specs = list(self.zone_specs(data))
        sources = self.sources
        self.warm_jobs = [job for job in self.warm_jobs if not job.done()]
        if len(self.warm_jobs) >= MAX_WARM_PRESETS:
            return "busy"
        if self.preloader is None:
            self.preloader = ThreadPoolExecutor(1, thread_name_prefix="repiano-preload")
        keys = {channel: self.slot_key(channel, sources[label], state)
                for channel, label, state, *_ in specs if label}
        slots = self.cached_slots(keys, reuse=True)
        if any(slot is None for slot in slots.values()):
            future = self.preloader.submit(self.warm_slots, specs, sources)
            self.warm_jobs.append(future)
        else:
            future = Future()
            future.set_result(None)
        if cache_key:
            self.prepared_stages[cache_key] = (specs, future)
            while len(self.prepared_stages) > 24:
                self.prepared_stages.pop(next(iter(self.prepared_stages)))
        return ""

    def cancel_unprepared_stage(self):
        if self.staged is None:
            return
        future = self.staged[2]
        if any(entry[1] is future for entry in self.prepared_stages.values()):
            return
        future.cancel()

    def stage(self, data):
        if not isinstance(data, list):
            raise ValueError("La preparación del preset no es válida.")
        if len(data) in (3, 4) and isinstance(data[1], str):
            token, cache_key, replace = data[:3]
            master = data[3] if len(data) == 4 else 1
            if (not valid_stage_token(token) or type(replace) is not bool
                    or type(master) not in (float, int) or not 0 <= master <= 1):
                raise ValueError("La preparación del preset no es válida.")
            cached = self.prepared_stages.get(cache_key)
            if cached is None:
                return "missing"
            config, background = cached
            # A selected preset can jump ahead of queued background loads.
            background.cancel()
            specs = [(ch, label, state, level * master, *rest)
                     for ch, label, state, level, *rest in config]
            if any(label and label not in self.sources for _, label, *_ in specs):
                return "missing"
            return self.stage_slots(token, specs, replace)
        if len(data) not in (2, 3, 4):
            raise ValueError("La preparación del preset no es válida.")
        token, zones = data[:2]
        replace = data[2] if len(data) >= 3 else True
        if not valid_stage_token(token) or type(replace) is not bool:
            raise ValueError("La preparación del preset no es válida.")
        if len(data) == 4:
            states = data[3]
            if (not isinstance(states, list) or len(states) > 16
                    or not all(isinstance(state, str) for state in states)
                    or not isinstance(zones, list) or len(zones) > 16
                    or not all(isinstance(zone, list) and len(zone) >= 3 and type(zone[2]) is int
                               and 0 <= zone[2] < len(states) for zone in zones)):
                raise ValueError("La preparación del preset no es válida.")
            zones = [[*entry[:2], states[entry[2]], *entry[3:]] for entry in zones]
        return self.stage_slots(token, list(self.zone_specs(zones)), replace)

    def stage_slots(self, token, specs, replace):
        sources = self.sources
        keys = {ch: self.slot_key(ch, sources[label], state) for ch, label, state, *_ in specs if label}
        slots = self.cached_slots(keys, reuse=replace)
        self.cancel_unprepared_stage()
        if any(slot is None for slot in slots.values()):
            if self.loader is None:
                self.loader = ThreadPoolExecutor(1, thread_name_prefix="repiano-selected")

            future = self.loader.submit(self.load_missing_slots, specs, sources, slots)
        else:
            future = Future()
            future.set_result(slots)
        self.staged = (token, specs, future, replace)
        return self.stage_status(token)

    def staged_config(self, token):
        if self.staged is None or self.staged[0] != token:
            raise ValueError("Vuelve a preparar el sonido antes de activarlo.")
        return self.staged[1:]

    def stage_status(self, token):
        _, future, _ = self.staged_config(token)
        if not future.done():
            return "loading"
        future.result()
        return "ready"

    def configure(self, data, replace, token=None):
        if token is None:
            specs = list(self.zone_specs(data))
            prepared = None
            self.cancel_unprepared_stage()
        else:
            specs, future, requested_replace = self.staged_config(token)
            if requested_replace != replace or not future.done():
                raise ValueError("El sonido aún se está preparando.")
            prepared = future.result()
        self.staged = None
        next_slots = {} if replace else self.slots.copy()
        configured = []
        for channel, label, encoded, volume, sustain, values, bend in specs:
            if not label:
                next_slots.pop(channel, None)
                continue
            next_slots[channel] = prepared[channel] if prepared is not None else self.prepared_slot(channel, label, encoded)
            configured.append((channel, volume, sustain, ToneEffects(values) if values else None, bend))

        if len(next_slots) > 1 and self.workers is None and self.worker_count >= 2:
            self.workers = ThreadPoolExecutor(self.worker_count, thread_name_prefix="repiano-render")
        previous_slots = self.slots
        previous_instances = set(previous_slots.values())
        next_instances = set(next_slots.values())

        def swap():
            for channel, volume, sustain, effects, bend in configured:
                slot = next_slots[channel]
                self.retiring.pop(slot, None)
                if replace and slot in previous_instances:
                    slot.release_for_switch()
                elif slot.playing:
                    slot.silence()
                slot.level = volume
                slot.set_effects(effects)
                slot.set_sustain(sustain)
                slot.set_bend_range(bend)
                slot.editor_baseline = None
            for channel, slot in previous_slots.items():
                if slot not in next_instances:
                    if slot.playing and next_slots:
                        self.retiring[slot] = (channel, PRESET_FADE)
                    else:
                        slot.silence()
            if not next_slots:
                for slot in self.retiring:
                    slot.silence()
                self.retiring.clear()
            self.slots = next_slots

        if self.output is not None and self.output.active:
            finished = Future()
            self.pending_switch.put((finished, swap))
            try:
                finished.result(timeout=2)
            except TimeoutError:
                if finished.cancel():
                    raise ValueError("La salida de audio no respondió al cambiar de preset.") from None
                finished.result()
        else:
            with self.lock:
                self.apply_audio_commands()
                swap()
        with self.cache_lock:
            for key, slot in list(self.inactive.items()):
                if slot in next_instances:
                    del self.inactive[key]
            for channel, slot in previous_slots.items():
                if slot not in next_instances and slot.applied_state is not None:
                    self.remember_slot(self.slot_key(channel, slot.source, slot.applied_state), slot)

    def command(self, verb, channel, value):
        if verb == "ping":
            return ""
        if verb == "midi":
            self.audio_queue.put((verb, 0, [tuple(map(int, event.split(","))) for event in value.split(";")]))
            return ""
        if verb == "meters":
            zones, master, active = self.levels
            return json.dumps({"zones": zones, "master": master, "active": active,
                               "underruns": self.underruns, "renderGaps": self.render_gaps})
        if verb == "recent-preset":
            if value:
                RECENT_PRESET_PATH.parent.mkdir(parents=True, exist_ok=True)
                temporary = RECENT_PRESET_PATH.with_suffix(f".{os.getpid()}.tmp")
                temporary.write_text(value, encoding="ascii")
                temporary.replace(RECENT_PRESET_PATH)
                return ""
            try:
                saved = RECENT_PRESET_PATH.read_text(encoding="ascii")
                return saved if re.fullmatch(r"[a-f0-9-]{36}", saved) else ""
            except (OSError, UnicodeError):
                return ""
        if self.error and verb != "prepare":
            error, self.error = self.error, None
            raise ValueError(error)
        if verb == "prepare":
            return self.prepare(json.loads(value))
        if verb == "stage":
            return self.stage(json.loads(value))
        if verb == "stage-status":
            return self.stage_status(value)
        if verb == "controls":
            changes = json.loads(value)
            if not isinstance(changes, list) or len(changes) > 16:
                raise ValueError("Los controles MIDI no son válidos.")
            prepared = []
            for entry in changes:
                if (not isinstance(entry, list) or len(entry) != 2
                        or type(entry[0]) is not int or not 0 <= entry[0] < 16):
                    raise ValueError("Los controles MIDI no son válidos.")
                values = effect_values(entry[1])
                prepared.append((entry[0], ToneEffects(values) if values else None))
            with self.control_lock:
                self.control_updates.update({("effects", ch): effects for ch, effects in prepared})
            return ""
        if verb in ("level", "sustain", "effects", "bend-range"):
            if channel not in self.slots:
                raise ValueError("Primero carga un instrumento en esta zona.")
            if verb == "effects":
                values = effect_values(json.loads(value))
                prepared = ToneEffects(values) if values else None
            else:
                prepared = int(value) if verb in ("sustain", "bend-range") else float(value)
            with self.control_lock:
                self.control_updates[verb, channel] = prepared
            return ""
        if verb == "snapshot":
            with self.lock:
                self.apply_audio_commands()
                states = {ch: slot.capture_state() for ch, slot in self.slots.items()}
            # Compression and JSON can take several audio blocks on large presets.
            snapshots = {ch: Instrument.encode_snapshot(state) for ch, state in states.items()}
            return json.dumps(snapshots, separators=(",", ":"))
        with self.lock:
            if verb == "edited":
                slots = self.slots.values() if not value else [self.slots.get(channel)]
                return "true" if any(
                    slot and slot.editor_baseline is not None and slot.editor_baseline != slot.preset_state()
                    for slot in slots
                ) else "false"
            elif verb == "saved":
                for slot in self.slots.values():
                    if slot.editor_baseline is not None and slot.pending_snapshot is not None:
                        slot.editor_baseline = slot.pending_snapshot
            else:
                raise ValueError("Acción desconocida.")
        return ""


def valid_stage_token(token):
    return isinstance(token, str) and re.fullmatch(r"[0-9]{1,12}", token)


def validate_command(verb, channel, value):
    if not 0 <= channel < 16:
        raise ValueError("El número de zona no es válido.")
    if verb in ("configure", "patch", "prepare", "stage"):
        valid = len(value) <= 14_000_000 and value.startswith("[")
    elif verb == "recent-preset":
        valid = not value or re.fullmatch(r"[a-f0-9-]{36}", value)
    elif verb in ("stage-status", "activate", "activate-patch"):
        valid = valid_stage_token(value)
    elif verb == "controls":
        valid = len(value) <= 16_384 and value.startswith("[")
    elif verb == "bend-range":
        valid = re.fullmatch(r"(?:[0-9]|1[0-9]|2[0-4])", value)
    elif verb == "midi":
        valid = len(value) <= 8192 and re.fullmatch(r"[0-9]{1,3},[0-9]{1,3},[0-9]{1,3}(;[0-9]{1,3},[0-9]{1,3},[0-9]{1,3})*", value)
        if valid:
            for event in value.split(";"):
                status, pitch, velocity = map(int, event.split(","))
                if status >> 4 not in (8, 9, 11, 14) or pitch > 127 or velocity > 127:
                    valid = False
                    break
    elif verb == "level":
        valid = re.fullmatch(r"(?:0(?:\.[0-9]{1,8})?|1(?:\.0{1,8})?)", value)
    elif verb == "sustain":
        valid = re.fullmatch(r"[0-9]", value)
    elif verb == "effects":
        valid = len(value) <= 1024 and value.startswith("{")
    elif verb == "edited":
        valid = value in ("", "zone")
    else:
        valid = verb in ("ping", "snapshot", "saved", "open-editor", "close-editor", "rescan",
                         "inventory", "refresh-inventory", "meters") and not value
    if not valid:
        raise ValueError("La orden de audio no es válida.")


class EditorEvent(Event):
    def __init__(self, reply):
        super().__init__()
        self.reply = reply
        self.checked = False
        self.visible = False

    def is_set(self):
        # Pedalboard 0.9.26 checks once before creating the window and then
        # from the native event loop, after it has displayed the editor.
        if self.checked and not self.visible:
            if sys.platform == "darwin":
                from studio_window import float_editor
                float_editor()
            self.visible = True
            self.reply.put("OK ")
        self.checked = True
        return super().is_set()


def serve(commands, responses):
    sources = {label: (path, name) for path, (_, labels) in read_inventory().items()
               if Path(path).exists() for label, name in labels.items()}
    host = Host(sources)
    gui = Queue()
    scanner = ThreadPoolExecutor(1, thread_name_prefix="repiano-inventory")
    discovery = scanner.submit(discover_instruments)
    scan_error = ""

    def publish(data):
        print("REPIANO " + data, file=responses, flush=True)

    def receive():
        nonlocal discovery, scan_error
        editor = None
        for message in commands:
            try:
                verb, channel, value = message.rstrip("\r\n").split("\t", 2)
                channel = int(channel)
                if verb == "midi-queue":
                    try:
                        validate_command("midi", channel, value)
                        host.command("midi", channel, value)
                    except ValueError:
                        pass
                    continue
                validate_command(verb, channel, value)
                if discovery is not None and discovery.done():
                    try:
                        host.sources = discovery.result()
                    except (OSError, ValueError, subprocess.SubprocessError):
                        scan_error = "No se pudo actualizar la lista de instrumentos instalados."
                    discovery = None
                if verb in ("inventory", "refresh-inventory"):
                    if verb == "refresh-inventory" and discovery is None:
                        discovery = scanner.submit(discover_instruments)
                        scan_error = ""
                    answer = "OK " + json.dumps({"instrumentos": sorted(host.sources),
                                                 "buscando": discovery is not None, "error": scan_error})
                elif verb == "rescan":
                    # Older clients expect this command to return the final list.
                    if discovery is None:
                        discovery = scanner.submit(discover_instruments)
                    host.sources = discovery.result()
                    discovery, scan_error = None, ""
                    answer = "OK " + json.dumps(sorted(host.sources))
                elif verb == "close-editor":
                    if editor:
                        editor.set()
                    answer = "OK "
                elif verb in ("configure", "patch", "activate", "activate-patch", "open-editor"):
                    if editor:
                        editor.set()
                    reply = Queue(maxsize=1)
                    editor = EditorEvent(reply) if verb == "open-editor" else None
                    gui.put((verb, channel, value, reply, editor))
                    answer = reply.get()
                else:
                    answer = "OK " + host.command(verb, channel, value)
            except ValueError as e:
                answer = "ERROR " + " ".join(str(e).splitlines())[:200]
            except Exception:
                answer = "ERROR No se pudo aplicar la configuración del instrumento."
            publish(answer)
        if editor:
            editor.set()
        gui.put(None)

    publish("READY " + "\t".join(sorted(host.sources)))
    host.recent_configs = host.read_recent()
    host.preloader = ThreadPoolExecutor(1, thread_name_prefix="repiano-preload")
    if host.recent_configs:
        host.warm_jobs.append(host.preloader.submit(host.prewarm_recent, host.recent_configs))
    Thread(target=receive, daemon=True).start()
    Thread(target=host.prewarm_output, daemon=True).start()
    while True:
        order = gui.get()
        if order is None:
            host.close_output()
            scanner.shutdown(wait=False, cancel_futures=True)
            return
        verb, channel, value, reply, editor = order
        try:
            if verb in ("configure", "patch"):
                host.configure(json.loads(value), replace=verb == "configure")
                reply.put("OK ")
            elif verb in ("activate", "activate-patch"):
                host.configure(None, replace=verb == "activate", token=value)
                reply.put("OK ")
            else:
                with host.lock:
                    slot = host.slots.get(channel)
                    if slot is None:
                        raise ValueError("Primero carga un instrumento en esta zona.")
                    if slot.editor_baseline is None:
                        slot.editor_baseline = slot.preset_state()
                    slot.applied_state = None
                if isinstance(slot, StringInstrument):
                    with slot.edit_patch(host.lock):
                        slot.plugin.show_editor(editor)
                else:
                    slot.plugin.show_editor(editor)
                if not editor.visible:
                    reply.put("ERROR El instrumento se cerró antes de mostrar su editor.")
        except Exception as e:
            if editor is None or not editor.visible:
                message = " ".join(str(e).splitlines())[:200] if isinstance(e, ValueError) else (
                    "El plugin no pudo abrir su editor nativo."
                    if editor else "No se pudo aplicar el preset del instrumento."
                )
                reply.put("ERROR " + message)
        else:
            if verb != "open-editor":
                host.remember_recent()


if __name__ == "__main__":
    # Keep native plugin logs away from the command pipe.
    with os.fdopen(os.dup(sys.stdout.fileno()), "w", encoding="utf-8") as responses:
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        sys.stdin.reconfigure(encoding="utf-8")
        if sys.argv[1:] == ["--scan-instruments"]:
            json.dump(scan_instruments()[0], responses)
        else:
            serve(sys.stdin, responses)
