"""Render one bar with an installed instrument, or process an imported sample."""
import base64
import json
from pathlib import Path
import sys
import wave

import numpy as np
from mido import Message
from pedalboard import load_plugin

def render(plugin_path, request_path, destination):
    request = json.loads(Path(request_path).read_text())
    plugin = load_plugin(plugin_path)
    if plugin.is_instrument:
        rate = 44100
        step = 15 / request["bpm"]
        events = []
        for note in request["notes"]:
            start = note["s"] * step
            end = start + note["l"] * step
            events.extend([Message("note_on", note=note["p"], velocity=max(1, round(note["v"] * 127)), time=start),
                           Message("note_off", note=note["p"], time=end)])
        events.sort(key=lambda event: (event.time, event.type == "note_on"))
        if not events:
            raise ValueError("empty pattern")
        audio = plugin(events, duration=max(16 * step, events[-1].time) + 0.35, sample_rate=rate)
    else:
        if not request.get("pcm"):
            return 3
        rate = 22050
        sample = np.frombuffer(base64.b64decode(request["pcm"], validate=True), dtype="<i2").astype("float32") / 32768
        audio = plugin(np.stack((sample, sample)), rate)
    audio = np.atleast_2d(audio)
    if not np.isfinite(audio).all() or np.max(np.abs(audio)) < 0.00001:
        return 4
    with wave.open(str(destination), "wb") as out:
        out.setnchannels(audio.shape[0])
        out.setsampwidth(2)
        out.setframerate(rate)
        out.writeframes((np.clip(audio.T, -1, 1) * 32767).astype("<i2").tobytes())
    return 0

if __name__ == "__main__":
    sys.exit(render(*sys.argv[1:]))
