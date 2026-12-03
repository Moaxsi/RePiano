"""Transcribe one local media file and write a type-1 Standard MIDI File."""
import json
import logging
import math
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import mido
import numpy as np
from scipy.signal import find_peaks, resample_poly
import soundfile as sf
from demucs_onnx import separate

# Channel numbers below are zero-based on the MIDI wire.
PARTS = {
    "piano": ("Piano", 0, 0),
    "left": ("Mano izquierda", 0, 0),
    "right": ("Mano derecha", 1, 0),
    "guitar": ("Guitarra", 1, 25),
    "bass": ("Bajo", 2, 33),
    "vocals": ("Voz", 3, 53),
    "other": ("Otros instrumentos", 4, 0),
    "synth": ("Sintetizador", 0, 80),
    "drums": ("Percusión", 9, None),
}
RATE = 44100
MAX_SECONDS = 600


class MediaError(Exception):
    pass


def report(folder, **fields):
    temp = folder / "estado.tmp"
    temp.write_text(json.dumps(fields, ensure_ascii=False), encoding="utf-8")
    temp.replace(folder / "estado.json")


def decode(folder):
    source = next(folder.glob("entrada.*"))
    wav = folder / "mezcla.wav"
    result = subprocess.run([
        imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-loglevel", "error",
        "-protocol_whitelist", "file,pipe", "-f", "mp3" if source.suffix == ".mp3" else "mov",
        "-i", str(source), "-map", "0:a:0", "-vn", "-t", str(MAX_SECONDS + 1),
        "-ac", "2", "-ar", str(RATE), "-c:a", "pcm_s16le", str(wav),
    ], capture_output=True, timeout=120)
    if result.returncode or not wav.exists() or sf.info(wav).frames < 1:
        raise MediaError("No se pudo leer el sonido. Elige un MP3 o un MP4 con una pista de audio.")
    duration = sf.info(wav).duration
    if duration > MAX_SECONDS:
        raise MediaError("Elige un fragmento de hasta 10 minutos.")
    return wav, duration


def block_rms(audio, size):
    """RMS across both channels, bounded working memory even for full songs."""
    return np.array([np.sqrt(np.mean(np.square(audio[:, i:i + size])))
                     for i in range(0, audio.shape[1], size)])


def pitched_events(events, stem_level, mix_level):
    recent = {}
    for start, end, pitch, strength, _ in sorted(events, key=lambda n: (n[0], n[2])):
        # Padding and bleed can trigger the model in an otherwise silent passage.
        first = max(0, int(start * 50) - 1)
        last = min(len(mix_level), max(first + 1, math.ceil(min(end, start + 0.12) * 50)))
        if last <= first or mix_level[first:last].max() < 0.00025:
            continue
        if stem_level[first:last].max() < max(0.00015, 0.018 * mix_level[first:last].max()):
            continue
        lower = recent.get(pitch - 12)
        # A weak octave at the same attack that fades well before its fundamental
        # is often the second harmonic of a plucked string.
        if lower:
            onset, release, amplitude = lower
            if start - onset <= 0.035 and end - start < 0.72 * (release - onset) and strength < min(0.43, amplitude * 0.62):
                continue
        recent[pitch] = (start, end, strength)
        yield start, end, pitch, strength


def synth_events(events, analysis, stem_level, mix_level):
    """Confirm attacks on the separated keyboard, including slow synth envelopes."""
    events = list(pitched_events(events, stem_level, mix_level))
    starts = np.array([n[0] for n in events])
    rate = RATE / 4
    width, hop = 400, 55
    padded = np.pad(analysis, (width // 2, width))
    window = np.hanning(width)
    kernels = {}
    for start, end, pitch, strength in events:
        left = np.searchsorted(starts, start - .035)
        right = np.searchsorted(starts, start + .035, side="right")
        if strength < .56 and any(pitch - lower in (12, 19) and strength < .73 * amplitude
                                  for _, _, lower, amplitude in events[left:right]):
            continue
        if pitch not in kernels:
            frequency = 440 * 2 ** ((pitch - 69) / 12)
            kernels[pitch] = window * np.exp(-2j * np.pi * frequency * np.arange(width) / rate)
        first = max(0, round((start - .105) * rate))
        last = min(len(analysis), round(min(end, start + .065) * rate))
        if last > first + hop:
            frames = np.lib.stride_tricks.sliding_window_view(padded[first:last + width], width)[::hop]
            energy = np.abs(frames @ kernels[pitch])
            peak = energy.max()
            # Align to a rising fundamental only if it emerged from a quiet
            # baseline. Preserve the model timing for legato or ambiguous attacks.
            above = energy > .22 * peak
            rises = np.flatnonzero(above[1:] & ~above[:-1]) + 1
            if peak > .015 and len(rises) and energy[:3].min() < .12 * peak:
                closest = min(rises, key=lambda i: abs((first + i * hop) / rate - start))
                start = min(end - .001, (first + closest * hop) / rate)
        yield start, end, pitch, strength


def drum_events(samples):
    # Process overlapping blocks so a long track never needs its full STFT in RAM.
    for begin in range(0, len(samples), 20 * RATE):
        left = max(0, begin - RATE // 4)
        end = min(len(samples), begin + 20 * RATE)
        block = samples[left:min(len(samples), end + RATE // 4)]
        for start, finish, pitch, strength in drum_band_events(block):
            if begin <= start * RATE + left < end:
                yield start + left / RATE, finish + left / RATE, pitch, strength


def drum_band_events(samples):
    """Separate transient attacks in low, middle and high frequency bands."""
    import librosa
    hop = 220
    spectrum = np.abs(librosa.stft(samples, n_fft=2048, hop_length=hop))
    freqs = np.fft.rfftfreq(2048, 1 / RATE)
    for low, high, pitch in [(35, 160, 36), (180, 2500, 38), (5000, 16000, 42)]:
        energy = np.sqrt(np.mean(spectrum[(freqs >= low) & (freqs < high)] ** 2, axis=0))
        if not energy.size or energy.max() < 0.03:
            continue
        flux = np.maximum(0, np.diff(energy, prepend=0))
        peaks, _ = find_peaks(np.pad(flux, 1), height=max(0.012, flux.max() * 0.08),
                              prominence=max(0.01, flux.max() * 0.05), distance=9)
        for index in peaks - 1:
            start = max(0, (index * hop - 512) / RATE)
            yield start, start + 0.075, pitch, math.sqrt(energy[index] / energy.max())


def write_track(midi, part, notes, duration, pedal=()):
    name, channel, program = PARTS[part]
    events = []
    for start, end, pitch, strength in notes:
        begin = max(0, min(duration - 1, round(start * 1000)))
        finish = max(begin + 1, min(duration, round(end * 1000)))
        events.extend([(begin, 1, int(pitch), max(1, min(127, round(strength * 127)))),
                       (finish, 0, int(pitch), 0)])
    if not events:
        return 0
    track = midi.add_track(name)
    if program is not None:
        track.append(mido.Message("program_change", channel=channel, program=program))
    count = len(events) // 2
    events.extend((min(duration, round(t * 1000)), 2, 64, 127 if down else 0) for t, down in pedal)
    previous = 0
    for at, on, note, velocity in sorted(events):
        if on == 2:
            track.append(mido.Message("control_change", channel=channel, control=64, value=velocity, time=at - previous))
            previous = at
            continue
        track.append(mido.Message("note_on" if on else "note_off", channel=channel, note=note,
                                  velocity=velocity, time=at - previous))
        previous = at
    track.append(mido.MetaMessage("end_of_track", time=duration - previous))
    return count


def full_mix(folder, wav, midi, seconds):
    report(folder, estado="Separando los instrumentos de la mezcla…")
    stems = separate(wav, model="htdemucs_6s", precision="fp16weights", providers="cpu", progress=False)
    from basic_pitch import FilenameSuffix, build_icassp_2022_model_path
    from basic_pitch.inference import Model, predict
    model = Model(build_icassp_2022_model_path(FilenameSuffix.onnx))
    source, _ = sf.read(wav, dtype="float32", always_2d=True)
    mix_level = block_rms(source.T, RATE // 50)
    del source
    levels = {part: block_rms(audio, RATE // 50) for part, audio in stems.items()}
    strongest = max(level.max() for level in levels.values())
    total = 0
    for part, (name, _, _) in PARTS.items():
        if part not in stems:
            continue
        audio = stems.pop(part)
        if levels[part].max() < max(0.0006, strongest * 0.035):
            continue
        report(folder, estado="Transcribiendo " + name.lower() + "…")
        if part == "drums":
            notes = drum_events(audio.mean(axis=0))
        else:
            path = folder / "instrumento.wav"
            sf.write(path, audio.T, RATE, subtype="FLOAT")
            _, _, pitched = predict(path, model, melodia_trick=False)
            notes = pitched_events(pitched, levels[part], mix_level)
        total += write_track(midi, part, notes, round(seconds * 1000))
        if total > 100000:
            raise MediaError("Se superaron las 100 000 notas. Prueba con un fragmento más corto.")
    return total


def isolated_keys(wav):
    stems = separate(wav, model="htdemucs_6s", stems=["piano", "other"],
                     precision="fp16weights", providers="cpu", progress=False)
    # Synths and electric pianos often land in Demucs' residual 'other' stem.
    piano = stems.pop("piano")
    piano += stems.pop("other")
    return piano.mean(axis=0)


def keyboards(folder, wav, midi, seconds, mode):
    from piano_alta_resolucion import activations, decode_notes, playable_hands
    if mode in {"piano", "piano-fiel"}:
        mix, _ = sf.read(wav, dtype="float32", always_2d=True)
        signal = mix.mean(axis=1)
        del mix
    else:
        report(folder, estado="Separando batería, voz, bajo y guitarras…")
        signal = isolated_keys(wav)

    duration = round(seconds * 1000)
    if mode == "pop-synth":
        from basic_pitch import FilenameSuffix, build_icassp_2022_model_path
        from basic_pitch.inference import Model, predict
        # Separation can assign a sustained synth to a different instrument
        # near a window boundary. Average a second, time-aligned estimate.
        report(folder, estado="Recuperando teclados entre ventanas de la mezcla…")
        shifted = folder / "desplazada.wav"
        padding = 2 * RATE
        with sf.SoundFile(wav) as source, sf.SoundFile(shifted, "w", RATE, 2, subtype="PCM_16") as dest:
            dest.write(np.zeros((padding, 2), dtype=np.float32))
            for block in source.blocks(blocksize=RATE, dtype="float32"):
                dest.write(block)
        signal += isolated_keys(shifted)[padding:padding + len(signal)]
        signal *= .5
        shifted.unlink()
        mix, _ = sf.read(wav, dtype="float32", always_2d=True)
        mix_level = block_rms(mix.T, RATE // 50)
        timing = resample_poly(mix.mean(axis=1), 1, 4)
        del mix
        report(folder, estado="Detectando las notas sostenidas del sintetizador…")
        path = folder / "teclado.wav"
        sf.write(path, signal, RATE, subtype="FLOAT")
        model = Model(build_icassp_2022_model_path(FilenameSuffix.onnx))
        _, _, events = predict(path, model, onset_threshold=.53, frame_threshold=.32,
                               minimum_note_length=75, melodia_trick=False)
        level = block_rms(signal[None], RATE // 50)
        notes = synth_events(events, timing, level, mix_level)
        return write_track(midi, "synth", notes, duration)

    def progress(fraction):
        report(folder, estado=f"Detectando ataques, duración y pedal del piano · {fraction:.0%}")
    progress(0)
    from huggingface_hub.errors import LocalEntryNotFoundError
    try:
        heads = activations(signal, RATE, progress)
    except LocalEntryNotFoundError as error:
        raise MediaError("Falta el modelo de piano. Ejecuta scripts/audio/preparar.sh en el servidor y reintenta.") from error
    notes, pedal = decode_notes(heads, pop=mode == "pop-piano")
    if mode == "piano-fiel":
        return write_track(midi, "piano", notes, duration, pedal)
    left, right = playable_hands(notes)
    return write_track(midi, "left", left, duration) + write_track(midi, "right", right, duration)


def transcribe(folder, mode="piano"):
    wav, seconds = decode(folder)
    midi = mido.MidiFile(type=1, ticks_per_beat=500, charset="utf-8")
    midi.add_track().append(mido.MetaMessage("set_tempo", tempo=500000))
    if mode == "todos":
        total = full_mix(folder, wav, midi, seconds)
    elif mode in {"piano", "piano-fiel", "pop-piano", "pop-synth"}:
        total = keyboards(folder, wav, midi, seconds, mode)
    else:
        raise MediaError("Elige un modo de transcripción válido.")
    if total > 100000:
        raise MediaError("Se superaron las 100 000 notas. Prueba con un fragmento más corto.")
    if not total:
        raise MediaError("No se detectaron notas. Prueba con un fragmento donde se oiga el instrumento con claridad.")
    midi.save(folder / "solo.mid")


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    try:
        transcribe(folder, sys.argv[2] if len(sys.argv) > 2 else "piano")
    except MediaError as error:
        report(folder, error=str(error))
        sys.exit(1)
    except Exception:
        logging.exception("Error en la transcripción local")
        report(folder, error="Falló el motor de transcripción. Comprueba su instalación y vuelve a intentarlo.")
        sys.exit(1)
