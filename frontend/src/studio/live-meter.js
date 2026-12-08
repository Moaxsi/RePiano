import { sustainLevel } from "./live.js";

// Approximate the local instrument host's sustain and release envelope in the MIDI meters.
const sustainSeconds = [0, 0.18, 1.4, 4, 5.4, 7.1, 9.3, 12.2, 15.8, 20];

function releaseDuration(zone) {
  const seconds = sustainSeconds[sustainLevel(zone?.sustain)] ?? 0;
  const offset = (zone?.effects?.release ?? 0) / 64;
  const duration = Math.min(32, seconds * 2 ** offset + 2.2 * Math.max(0, offset));
  return Math.max(160, duration * 1000);
}

function voiceLevel(voice, now, duration) {
  if (voice.releasedAt === null) return voice.level;
  const progress = Math.min(1, Math.max(0, now - voice.releasedAt) / duration);
  return voice.level * (1 - progress ** 1.5) ** 2;
}

export class MidiMeter {
  channels = new Map();

  clear() {
    this.channels.clear();
  }

  record(status, pitch, value, zone, now) {
    const kind = status & 240;
    const id = status & 15;
    if (kind === 176 && (pitch === 120 || pitch === 123)) {
      this.channels.delete(id);
      return true;
    }
    if (kind !== 128 && kind !== 144 && !(kind === 176 && pitch === 64)) return false;

    let channel = this.channels.get(id);
    if (!channel) {
      channel = { pedal: false, voices: new Map() };
      this.channels.set(id, channel);
    }
    const sustain = sustainLevel(zone?.sustain);
    if (kind === 176) {
      channel.pedal = value >= 64;
      const duration = releaseDuration(zone);
      for (const [note, voice] of channel.voices) {
        if (voice.held) continue;
        if (channel.pedal && sustain) {
          voice.level = voiceLevel(voice, now, duration);
          if (!voice.level) channel.voices.delete(note);
          else voice.releasedAt = null;
        } else {
          voice.releasedAt ??= now;
        }
      }
    } else if (kind === 144 && value) {
      channel.voices.set(pitch, { level: value / 127, held: true, releasedAt: null });
    } else {
      const voice = channel.voices.get(pitch);
      if (!voice) return false;
      voice.held = false;
      if (!channel.pedal || !sustain) voice.releasedAt = now;
    }
    return true;
  }

  read(zone, now) {
    const channel = this.channels.get(zone.channel);
    let energy = 0;
    let falling = false;
    if (channel) {
      const duration = releaseDuration(zone);
      const sustained = channel.pedal && sustainLevel(zone.sustain);
      for (const [pitch, voice] of channel.voices) {
        if (!voice.held && !sustained) voice.releasedAt ??= now;
        const level = voiceLevel(voice, now, duration);
        if (!level) {
          channel.voices.delete(pitch);
          continue;
        }
        energy += level ** 2;
        falling ||= voice.releasedAt !== null;
      }
    }
    return { level: Math.sqrt(energy) * zone.volume, falling };
  }
}
