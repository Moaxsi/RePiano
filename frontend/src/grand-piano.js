const roots = Array.from({ length: 30 }, (_, i) => 21 + 3 * i);
const buffers = new Map();
const loading = new Map();
const outputs = new WeakMap();

function loadSample(ctx, root) {
  if (buffers.has(root)) return Promise.resolve();
  if (!loading.has(root)) {
    const note = ['C', '', '', 'Ds', '', '', 'Fs', '', '', 'A'][root % 12];
    const url = `/audio/grand/${note}${Math.floor(root / 12) - 1}.mp3`;
    loading.set(root, fetch(url).then(response => {
      if (!response.ok) throw new Error('Muestra de piano no disponible.');
      return response.arrayBuffer();
    }).then(bytes => ctx.decodeAudioData(bytes)).then(buffer => buffers.set(root, buffer))
      .finally(() => loading.delete(root)));
  }
  return loading.get(root);
}

const nearest = pitch => Math.min(108, Math.max(21, 21 + Math.round((pitch - 21) / 3) * 3));

export function prepareGrand(ctx, pitches) {
  return Promise.all((pitches ? [...new Set(pitches.map(nearest))] : roots).map(root => loadSample(ctx, root)));
}

export function grandVoice(ctx, pitch, velocity, start = ctx.currentTime, elapsed = 0) {
  if (!outputs.has(ctx)) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.connect(ctx.destination);
    outputs.set(ctx, limiter);
  }
  const root = nearest(pitch);
  const buffer = buffers.get(root);
  const gain = ctx.createGain();
  const level = 1.65 * (velocity / 127) ** 1.4;
  let source;
  let offset = 0;
  if (buffer) {
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** ((pitch - root) / 12);
    offset = Math.min(buffer.duration, elapsed * source.playbackRate.value);
    gain.gain.value = level;
  } else {
    // Keep the live attack responsive while the local samples decode.
    source = ctx.createOscillator();
    source.type = 'triangle';
    source.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
    gain.gain.setValueAtTime(0.18 * level, start);
    gain.gain.setTargetAtTime(0.0001, start + 0.01, 0.75);
  }
  source.connect(gain).connect(outputs.get(ctx));
  source.onended = () => { source.disconnect(); gain.disconnect(); };
  if (buffer) source.start(start, offset);
  else source.start(start);
  return (end = ctx.currentTime) => {
    if (end < start) {
      source.stop(end);
      return;
    }
    gain.gain.cancelAndHoldAtTime(end);
    gain.gain.setTargetAtTime(0, Math.max(start, end), 0.065);
    source.stop(Math.max(start, end) + 0.4);
  };
}
