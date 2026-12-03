"""High-resolution piano inference with continuous, unquantized performance time."""
import math

import numpy as np
import onnxruntime as ort
from huggingface_hub import hf_hub_download
from scipy.signal import find_peaks, resample_poly

# Kong et al., High-resolution Piano Transcription with Pedals (CC BY 4.0).
# ONNX conversion by LanOss, see README for the upstream model and attribution.
REPO = "LanOss/mobimml-piano-transcription"
REVISION = "7dff58faf160d4c0bf13be48e30e614faecdba72"
RATE = 16000
HOP = 160


def model_path(offline=True):
    return hf_hub_download(REPO, "piano_transcription.onnx", revision=REVISION, local_files_only=offline)


def activations(samples, source_rate, progress):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    model = ort.InferenceSession(model_path(), options, providers=["CPUExecutionProvider"])
    divisor = math.gcd(RATE, source_rate)
    signal = resample_poly(samples, RATE // divisor, source_rate // divisor)
    frames = math.ceil(len(signal) / HOP)
    heads = ["reg_onset_output", "reg_offset_output", "frame_output", "velocity_output", "pedal_frame_output"]
    result = [np.empty((frames, 1 if key.startswith("pedal") else 88), np.float32) for key in heads]
    # Retain the middle eight seconds. Context on both sides prevents duplicate
    # attacks at joins and allows long notes to continue across windows.
    padded = np.pad(signal, (RATE, 9 * RATE))
    for start in range(0, frames, 800):
        block = padded[start * HOP:start * HOP + 10 * RATE]
        outputs = model.run(heads, {"waveform": block[None]})
        count = min(800, frames - start)
        for dest, src in zip(result, outputs):
            dest[start:start + count] = src[0, 100:100 + count]
        progress(min(frames, start + count) / frames)
    return result


def peak_time(values, i):
    if not 0 < i < len(values) - 1:
        return i / 100
    left, middle, right = values[i - 1:i + 2]
    curvature = 2 * middle - left - right
    shift = np.clip((right - left) / (2 * curvature), -.5, .5) if curvature > 0 else 0
    return (i + shift) / 100


def decode_notes(heads, pop=False):
    onsets, offsets, frames, velocities, pedal = heads
    notes = []
    for key in range(88):
        onset, offset, active = onsets[:, key], offsets[:, key], frames[:, key]
        threshold = .46 if pop else .30
        candidates = find_peaks(np.pad(onset, 1), height=threshold * .78, distance=3)[0] - 1
        # A quiet independent strike must establish its own pitch after the attack.
        strikes = [s for s in candidates if onset[s] >= threshold or (
            np.mean(active[s:s + 8]) >= .58 and
            (s < 3 or active[max(0, s - 6):s].min() < .24)
        )]
        releases = find_peaks(np.pad(offset, 1), height=.3, distance=3)[0] - 1
        for i, start in enumerate(strikes):
            limit = strikes[i + 1] if i + 1 < len(strikes) else len(active)
            if np.max(active[start:min(limit, start + 10)]) < (.24 if pop else .12):
                continue
            # Some piano samples excite a strong octave harmonic. Only veto a
            # weak upper attack when the lower key has an independent, much
            # stronger onset within 20 ms. Confident played octaves survive.
            if key >= 12 and onset[start] < .55:
                lower = onsets[max(0, start - 2):start + 3, key - 12].max()
                if lower > .8 and lower > 1.6 * onset[start]:
                    continue
            drop = start + 2
            while drop < limit and active[drop] >= .1:
                drop += 1
            if key >= 12 and offset[start:min(limit, drop + 6)].max() < .12:
                # An octave overtone can have a convincing onset but no release
                # of its own. Compare it only with a simultaneous stronger strike.
                first = max(0, start - 2)
                lower_key = key - 12
                lower = first + np.argmax(onsets[first:start + 3, lower_key])
                if (onsets[lower, lower_key] > .85 and onset[start] < .97 * onsets[lower, lower_key]
                        and velocities[start, key] < .85 * velocities[lower, lower_key]
                        and offsets[start:min(limit, drop + 6), lower_key].max() > .5):
                    continue
            end = min(drop, limit) / 100
            idx = releases.searchsorted(start + 2)
            if idx < len(releases):
                release = releases[idx]
                if release < limit and release <= drop + 5 and release - start >= (drop - start) / 2:
                    end = peak_time(offset, release)
            at = max(0., peak_time(onset, start))
            if i + 1 < len(strikes):
                end = min(end, peak_time(onset, limit) - .001)
            notes.append((at, max(at + .001, end), key + 21, float(velocities[start, key])))
    # Hysteresis prevents controller chatter around half-pedal.
    changes = []
    down = False
    for i, value in enumerate(pedal[:, 0]):
        if (not down and value >= .65) or (down and value <= .35):
            down = not down
            changes.append((i / 100, down))
    if down:
        changes.append((len(pedal) / 100, False))
    return notes, changes


def playable_hands(notes):
    """Assign detected attacks to two reachable parts, preserving their timing."""
    groups = []
    for note in sorted(notes):
        if (not groups or note[0] - groups[-1][0][0] > .045
                or any(n[2] == note[2] for n in groups[-1])):
            groups.append([])
        groups[-1].append(note)

    hands = [[], []]
    held = [[], []]
    centers = [52., 72.]
    for group in groups:
        group.sort(key=lambda n: n[2])
        pitches = [n[2] for n in group]
        def split_cost(i):
            # Two close chord tones usually belong together when a more distant
            # melody was struck in the same group.
            cost = max(0, 8 - (pitches[i] - pitches[i - 1])) * 1.5 if 0 < i < len(group) else 0.
            for h, part in enumerate((pitches[:i], pitches[i:])):
                if part:
                    cost += sum(abs(p - centers[h]) for p in part)
                    cost += 5 * max(0, part[-1] - part[0] - 12)
                    cost += 18 * max(0, len(part) - (2 if h else 3))
            return cost
        split = min(range(len(group) + 1), key=split_cost)
        for h, part in enumerate((group[:split], group[split:])):
            if not part:
                continue
            # Anchor the bass and the top voice. Keep only supported inner tones
            # within an octave of that anchor, favouring independent loud attacks.
            anchor = part[-1] if h else part[0]
            width = 2 if h else 3
            candidates = [n for n in part if n is not anchor and
                          abs(n[2] - anchor[2]) <= 12 and n[3] >= .50 * anchor[3]]
            chosen = [anchor, *sorted(candidates, key=lambda n: -n[3])[:width - 1]]
            start = min(n[0] for n in chosen)
            new_pitches = [n[2] for n in chosen]
            # Release a previous shape before the next melodic attack or when
            # holding it would need extra fingers or extend the hand too far.
            remaining = []
            for n in reversed(held[h]):
                if n[1] <= start:
                    continue
                combined = new_pitches + [n[2]]
                if h or n[2] in new_pitches or len(combined) > width or max(combined) - min(combined) > 12:
                    n[1] = max(n[0] + .001, start - .012)
                else:
                    remaining.append(n)
                    new_pitches.append(n[2])
            held[h] = remaining[::-1]
            for at, end, pitch, velocity in chosen:
                strength = min(1., velocity * (1.04 if h else .84))
                if not h and group[split:]:
                    melody = group[-1][3]
                    strength = min(strength, max(.28, .92 * melody))
                note = [at, end, pitch, strength]
                hands[h].append(note)
                held[h].append(note)
            center = sum(n[2] for n in chosen) / len(chosen)
            centers[h] = .7 * centers[h] + .3 * center
        # Keep a middle-register melody from pulling the two hand centres together.
        middle = (centers[0] + centers[1]) / 2
        centers = [min(centers[0], middle - 6), max(centers[1], middle + 6)]
    return hands
