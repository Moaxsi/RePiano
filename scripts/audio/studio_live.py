"""RePiano's local AU/VST3 instrument host. Audio and the native editor share the active plugin instance."""
import base64
import json
import math
import os
import re
from pathlib import Path
from queue import Queue
import sys
import zlib
from threading import Event, Lock, Thread
from time import sleep

import numpy as np
import pedalboard
from pedalboard.io import AudioStream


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


# Seconds from the final key release to silence while using sustain.
SUSTAIN_SECONDS = (0, 0.18, 0.35, 0.65, 1.0, 1.5, 2.2, 3.2, 4.6, 6.4)
MAX_INACTIVE_INSTRUMENTS = 3
MAX_NATIVE_PRESET = 96 * 1024
MAX_RAW_PRESET = 8_000_000


class OutputLimiter:
    """Stereo sample-peak limiter with one block of lookahead."""
    ceiling = 10 ** (-1.5 / 20)
    headroom = 10 ** (-4 / 20)

    def __init__(self, frames, rate):
        self.pending = np.zeros((2, frames), dtype=np.float32)
        self.ramp = np.linspace(0, 1, frames, dtype=np.float32)
        self.release = math.exp(-frames / (0.09 * rate))
        self.pending_limit = self.gain = 1.0

    def process(self, mix):
        mix *= self.headroom
        if not np.isfinite(mix).all():
            np.nan_to_num(mix, copy=False, nan=0, posinf=0, neginf=0)
        peak = float(np.max(np.abs(mix)))
        required = self.ceiling / max(self.ceiling, peak)
        start = min(self.gain, self.pending_limit)
        end = min(self.pending_limit, required, 1 - (1 - start) * self.release)
        result = self.pending
        result *= start + (end - start) * self.ramp
        self.pending = mix
        self.pending_limit = required
        self.gain = end
        return result


class Instrument:
    def __init__(self, source):
        path, name = source
        self.source = source
        self.plugin = pedalboard.load_plugin(path, plugin_name=name)
        self.defaults = self.plugin.raw_state
        self.editor_baseline = None
        self.pending_snapshot = None
        self.events = []
        self.held = set()
        self.sustained = {}
        self.pedal = False
        self.sustain = 3
        self.level = 0.7
        self.clock = 0.0
        self.fade_start = 0.0
        self.fade_end = 0.0
        self.muted = True

    def controls(self):
        return {p.name: p for p in self.plugin._parameters
                if not p.name.lower().startswith(("midi cc", "midi_cc"))}

    def event(self, status, pitch, value):
        self.events.append((bytes((status, pitch, value)), 0.0))

    def release_sustain(self):
        for pitch in self.sustained:
            self.event(128, pitch, 0)
        self.sustained.clear()
        self.fade_end = 0.0

    def silence(self):
        self.release_sustain()
        for pitch in self.held:
            self.event(128, pitch, 0)
        self.held.clear()
        self.pedal = False
        self.muted = True

    def set_sustain(self, level):
        self.sustain = level
        if not level:
            self.release_sustain()

    def midi(self, status, pitch, value):
        kind = status & 240
        if kind == 144 and value:
            if self.fade_end:
                # A new phrase gets its own attack and never raises an old tail.
                self.release_sustain()
            if pitch in self.sustained:
                del self.sustained[pitch]
                self.event(128, pitch, 0)
            self.muted = False
            self.held.add(pitch)
            self.event(144, pitch, value)
        elif kind in (128, 144):
            if pitch not in self.held:
                return
            self.held.remove(pitch)
            if self.pedal and self.sustain:
                self.sustained[pitch] = self.clock + SUSTAIN_SECONDS[self.sustain]
                if not self.held:
                    self.fade_start = self.clock
                    self.fade_end = self.sustained[pitch]
            else:
                self.event(128, pitch, 0)
        elif kind == 176 and pitch == 64:
            self.pedal = value >= 64
            if not self.pedal and not self.fade_end:
                self.release_sustain()
        elif kind == 176 and pitch in (120, 123):
            self.silence()

    def audio(self, frames, rate):
        if self.muted and not self.events:
            return 0
        for pitch, deadline in list(self.sustained.items()):
            if deadline <= self.clock:
                del self.sustained[pitch]
                self.event(128, pitch, 0)
        was_muted = self.muted
        audio = self.plugin(self.events, duration=frames/rate, sample_rate=rate,
                            num_channels=2, buffer_size=frames, reset=False)
        self.events.clear()
        if self.fade_end:
            time = self.clock + np.arange(audio.shape[1]) / rate
            gain = np.maximum(0, (self.fade_end - time) / (self.fade_end - self.fade_start))
            audio *= gain ** 2
        self.clock += frames / rate
        if self.fade_end and self.clock >= self.fade_end:
            self.release_sustain()
            self.muted = True
        return 0 if was_muted else audio * self.level

    def snapshot(self):
        raw = self.plugin.raw_state
        self.pending_snapshot = raw
        compact = zlib.compress(raw, level=3) if len(raw) <= MAX_RAW_PRESET else b""
        parameters = {name: p.raw_value for name, p in self.controls().items()}
        has_native = bool(compact) and len(compact) <= MAX_NATIVE_PRESET
        if not has_native and not parameters:
            raise ValueError("Este instrumento no expone parámetros y su estado es demasiado grande para guardar.")
        return {
            "version": 2, "name": self.plugin.name, "vendor": self.plugin.manufacturer_name,
            "format": type(self.plugin).__name__,
            "binary": base64.b64encode(compact).decode() if has_native else None,
            "parameters": parameters,
        }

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
                if len(raw) > MAX_NATIVE_PRESET:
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


class Host:
    def __init__(self, sources):
        self.sources = sources
        self.slots = {}
        self.inactive = {}
        self.lock = Lock()
        self.error = None
        self.output = None

    def play(self):
        try:
            with AudioStream(output_device_name=AudioStream.default_output_device_name,
                             buffer_size=256) as stream:
                frames, rate = int(stream.buffer_size), stream.sample_rate
                limiter = OutputLimiter(frames, rate)
                mix = np.zeros((2, frames), dtype=np.float32)
                while True:
                    mix.fill(0)
                    with self.lock:
                        for slot in self.slots.values():
                            mix += slot.audio(frames, rate)
                    mix = limiter.process(mix)
                    stream.write(mix, rate)
        except Exception:
            self.error = "No se pudo usar la salida de audio. Comprueba el dispositivo y vuelve a conectar."

    def configure(self, data, replace):
        if not isinstance(data, list) or len(data) > 16:
            raise ValueError("El teclado contiene zonas no válidas.")
        next_slots = {} if replace else self.slots.copy()
        visited = set()
        configured = []
        states = {}
        for config in data:
            channel, label, encoded, volume, sustain = config
            if (type(channel) is not int or not 0 <= channel < 16 or channel in visited
                    or (label and label not in self.sources) or not isinstance(encoded, str) or len(encoded) > 8_000_000
                    or type(volume) not in (int, float) or not 0 <= volume <= 1
                    or type(sustain) is not int or not 0 <= sustain <= 9):
                raise ValueError("La zona contiene ajustes no válidos.")
            visited.add(channel)
            if not label:
                next_slots.pop(channel, None)
                continue
            configured.append((channel, volume, sustain))
            source = self.sources[label]
            instrument = self.slots.get(channel)
            if instrument is None or instrument.source != source:
                instrument = self.inactive.get((channel, source))
            if instrument is None:
                instrument = Instrument(source)
                if encoded != ";":
                    instrument.restore(encoded)
            else:
                states[channel] = encoded
            next_slots[channel] = instrument

        with self.lock:
            backups = {}
            try:
                for channel, encoded in states.items():
                    slot = next_slots[channel]
                    backups[channel] = slot.plugin.raw_state
                    slot.restore(encoded)
            except Exception:
                for channel, raw in backups.items():
                    next_slots[channel].plugin.raw_state = raw
                raise
            for channel, volume, sustain in configured:
                slot = next_slots[channel]
                slot.silence()
                slot.level = volume
                slot.set_sustain(sustain)
                slot.editor_baseline = None
            for channel, slot in next_slots.items():
                self.inactive.pop((channel, slot.source), None)
            for channel, slot in self.slots.items():
                if next_slots.get(channel) is not slot:
                    slot.silence()
                    self.inactive[channel, slot.source] = slot
            while len(self.inactive) > MAX_INACTIVE_INSTRUMENTS:
                del self.inactive[next(iter(self.inactive))]
            self.slots = next_slots
        if next_slots and self.output is None:
            self.output = Thread(target=self.play, daemon=True)
            self.output.start()

    def command(self, verb, channel, value):
        if verb == "ping":
            return ""
        if self.error:
            raise ValueError(self.error)
        with self.lock:
            if verb == "midi":
                for event in value.split(";"):
                    status, pitch, velocity = map(int, event.split(","))
                    slot = self.slots.get(status & 15)
                    if slot:
                        slot.midi(status, pitch, velocity)
            elif verb == "snapshot":
                snapshots = {ch: slot.snapshot() for ch, slot in self.slots.items()}
                return json.dumps(snapshots, separators=(",", ":"))
            elif verb == "edited":
                slots = self.slots.values() if not value else [self.slots.get(channel)]
                return "true" if any(
                    slot and slot.editor_baseline is not None and slot.editor_baseline != slot.plugin.raw_state
                    for slot in slots
                ) else "false"
            elif verb == "saved":
                for slot in self.slots.values():
                    if slot.editor_baseline is not None and slot.pending_snapshot is not None:
                        slot.editor_baseline = slot.pending_snapshot
            else:
                slot = self.slots.get(channel)
                if slot is None:
                    raise ValueError("Primero carga un instrumento en esta zona.")
                if verb == "level":
                    slot.level = float(value)
                elif verb == "sustain":
                    slot.set_sustain(int(value))
                else:
                    raise ValueError("Acción desconocida.")
        return ""


def validate_command(verb, channel, value):
    if not 0 <= channel < 16:
        raise ValueError("El número de zona no es válido.")
    if verb in ("configure", "patch"):
        valid = len(value) <= 14_000_000 and value.startswith("[")
    elif verb == "midi":
        valid = len(value) <= 8192 and re.fullmatch(r"[0-9]{1,3},[0-9]{1,3},[0-9]{1,3}(;[0-9]{1,3},[0-9]{1,3},[0-9]{1,3})*", value)
        if valid:
            for event in value.split(";"):
                status, pitch, velocity = map(int, event.split(","))
                if status >> 4 not in (8, 9, 11) or pitch > 127 or velocity > 127:
                    valid = False
                    break
    elif verb == "level":
        valid = re.fullmatch(r"(?:0(?:\.[0-9]{1,8})?|1(?:\.0{1,8})?)", value)
    elif verb == "sustain":
        valid = re.fullmatch(r"[0-9]", value)
    elif verb == "edited":
        valid = value in ("", "zone")
    else:
        valid = verb in ("ping", "snapshot", "saved", "open-editor", "close-editor", "rescan") and not value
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


def serve(folder):
    sources, inventory = catalog()
    host = Host(sources)
    gui = Queue()

    def publish(name, data):
        tmp = folder / (name + ".tmp")
        tmp.write_text(data, encoding="utf-8")
        tmp.replace(folder / name)

    def receive():
        editor = None
        seq = 1
        while True:
            msg = folder / f"{seq}.in"
            if not msg.exists():
                sleep(.002)
                continue
            try:
                verb, channel, value = msg.read_text(encoding="utf-8").split("\t", 2)
                channel = int(channel)
                validate_command(verb, channel, value)
                if verb == "close-editor":
                    if editor:
                        editor.set()
                    answer = "OK "
                elif verb in ("configure", "patch", "open-editor", "rescan"):
                    if editor:
                        editor.set()
                    reply = Queue(maxsize=1)
                    editor = EditorEvent(reply) if verb == "open-editor" else None
                    gui.put((verb, channel, value, reply, editor))
                    answer = reply.get()
                else:
                    answer = "OK " + host.command(verb, channel, value)
            except ValueError as e:
                answer = "ERROR " + str(e)[:200]
            except Exception:
                answer = "ERROR No se pudo aplicar la configuración del instrumento."
            msg.unlink()
            publish(f"{seq}.out", answer)
            seq += 1

    publish("instruments", "\n".join(sorted(host.sources)))
    Thread(target=receive, daemon=True).start()
    while True:
        verb, channel, value, reply, editor = gui.get()
        try:
            if verb in ("configure", "patch"):
                host.configure(json.loads(value), replace=verb == "configure")
                reply.put("OK ")
            elif verb == "rescan":
                host.sources, inventory = catalog(inventory)
                reply.put("OK " + json.dumps(sorted(host.sources)))
            else:
                with host.lock:
                    slot = host.slots.get(channel)
                    if slot is None:
                        raise ValueError("Primero carga un instrumento en esta zona.")
                    if slot.editor_baseline is None:
                        slot.editor_baseline = slot.plugin.raw_state
                slot.plugin.show_editor(editor)
                if not editor.visible:
                    reply.put("ERROR El instrumento se cerró antes de mostrar su editor.")
        except Exception as e:
            if editor is None or not editor.visible:
                message = str(e)[:200] if isinstance(e, ValueError) else (
                    "El plugin no pudo abrir su editor nativo."
                    if editor else "No se pudo aplicar el preset del instrumento."
                )
                reply.put("ERROR " + message)


if __name__ == "__main__":
    serve(Path(sys.argv[1]))
