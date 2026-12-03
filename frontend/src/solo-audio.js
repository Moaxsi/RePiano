// Karplus–Strong string synthesis, shared by the score's six strings.
export function stringBuffer(context, midi, seconds = 4) {
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const delay = context.sampleRate / frequency - 0.15;
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < Math.ceil(delay) + 1; i++) samples[i] = Math.random() * 2 - 1;
  const at = index => {
    const lower = Math.floor(index), fraction = index - lower;
    return (samples[lower] || 0) * (1 - fraction) + (samples[lower + 1] || 0) * fraction;
  };
  for (let i = Math.ceil(delay) + 1; i < samples.length; i++) samples[i] = .999 * (.85 * at(i - delay) + .15 * at(i - delay - 1));
  return buffer;
}

export function pluck(context, buffer, start, duration, modulation = [], level = .3) {
  const source = context.createBufferSource(), gain = context.createGain();
  const length = Math.min(buffer.duration, Math.max(.012, duration));
  source.buffer = buffer;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(level, start + .006);
  gain.gain.exponentialRampToValueAtTime(.001, start + length);
  source.connect(gain); gain.connect(context.destination);
  let oscillator, depth;
  if (modulation.length) {
    oscillator = context.createOscillator(); depth = context.createGain();
    oscillator.frequency.value = 5.5;
    const envelopes = modulation.filter(range => range.start < length).sort((a,b) => a.start - b.start);
    depth.gain.setValueAtTime(0, start);
    for (const range of envelopes) {
      const from = start + range.start, to = start + Math.min(length, range.end);
      const ramp = Math.min(.06, (to - from) / 3);
      depth.gain.setValueAtTime(0, from);
      depth.gain.linearRampToValueAtTime(24, from + ramp);
      depth.gain.setValueAtTime(24, to - ramp);
      depth.gain.linearRampToValueAtTime(0, to);
    }
    oscillator.connect(depth); depth.connect(source.detune);
    oscillator.start(start); oscillator.stop(start + length);
  }
  source.start(start); source.stop(start + length);
  source.onended = () => { source.disconnect(); gain.disconnect(); oscillator?.disconnect(); depth?.disconnect(); };
  return () => { try { source.stop(); oscillator?.stop(); } catch { /* Already ended. */ } };
}
