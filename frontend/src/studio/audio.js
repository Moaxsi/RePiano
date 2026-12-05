import { pointsFor, clipAt, gainAt, clamp, patternSteps } from "./session.js";

import { prepareStems } from "./media.js";
import { sampleBuffer } from "./samples.js";
const sampleCache = new WeakMap();
const buffers = new WeakMap();
function noise(ctx, seconds = 1) {
  const buffer = ctx.createBuffer(
    1,
    Math.ceil(ctx.sampleRate * seconds),
    ctx.sampleRate,
  );
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}
function resources(ctx) {
  if (!buffers.has(ctx)) {
    const impulse = noise(ctx, 1.3),
      data = impulse.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] *= (1 - i / data.length) ** 3;
    buffers.set(ctx, { noise: noise(ctx), impulse });
  }
  return buffers.get(ctx);
}
function distortion(name) {
  const amount = {
    Distructor: 12,
    "Fast Dist": 7,
    "Blood Overdrive": 4,
    "Soft Clipper": 1.8,
  }[name];
  return Float32Array.from(
    { length: 512 },
    (_, i) => Math.tanh(amount * ((2 * i) / 511 - 1)) / Math.tanh(amount),
  );
}
function strip(ctx, track, master) {
  const input = ctx.createGain(),
    pan = ctx.createStereoPanner(),
    meter = ctx.createAnalyser(),
    nodes = [input, pan, meter];
  let output = input,
    reverb = null;
  for (const fx of new Set([
    ...track.fx,
    ...(pointsFor(track, "reverb").length ? ["Reverb"] : []),
  ])) {
    if (fx === "Delay" || fx === "Reverb") {
      const wet = ctx.createGain();
      const effect =
        fx === "Delay" ? ctx.createDelay(1) : ctx.createConvolver();
      if (fx === "Delay") effect.delayTime.value = 0.24;
      else effect.buffer = resources(ctx).impulse;
      wet.gain.value = fx === "Delay" ? 0.32 : 0.25;
      if (fx === "Reverb") reverb = wet;
      output.connect(effect).connect(wet).connect(pan);
      nodes.push(effect, wet);
    } else {
      const effect =
        fx === "Squeeze"
          ? ctx.createDynamicsCompressor()
          : ctx.createWaveShaper();
      if (fx !== "Squeeze") effect.curve = distortion(fx);
      output.connect(effect);
      output = effect;
      nodes.push(effect);
    }
  }
  output.connect(pan).connect(meter).connect(master);
  meter.fftSize = 256;
  return {
    input,
    pan,
    meter,
    nodes,
    reverb,
    key: track.fx.join("|") + Boolean(pointsFor(track, "reverb").length),
  };
}
function graph(ctx) {
  const master = ctx.createGain(),
    meter = ctx.createAnalyser(),
    limiter = ctx.createDynamicsCompressor(),
    strips = new Map();
  meter.fftSize = 256;
  master.connect(limiter).connect(meter).connect(ctx.destination);
  function sync(doc) {
    master.gain.value = doc.master * 0.68;
    const solo = doc.tracks.some((t) => t.solo);
    for (const t of doc.tracks) {
      let s = strips.get(t.id);
      if (
        !s ||
        s.key !== t.fx.join("|") + Boolean(pointsFor(t, "reverb").length)
      ) {
        s?.nodes.forEach((n) => n.disconnect());
        s = strip(ctx, t, master);
        strips.set(t.id, s);
      }
      s.pan.pan.value = t.pan;
      s.input.gain.value = t.mute || (solo && !t.solo) ? 0 : t.volume;
    }
    for (const [id, s] of strips)
      if (!doc.tracks.some((t) => t.id === id)) {
        s.nodes.forEach((n) => n.disconnect());
        strips.delete(id);
      }
  }
  return {
    ctx,
    master,
    meter,
    strips,
    stems: new Map(),
    sync,
    close() {
      master.disconnect();
      meter.disconnect();
      limiter.disconnect();
      strips.forEach((s) => s.nodes.forEach((n) => n.disconnect()));
    },
  };
}
function voice(g, t, n, time, duration, level) {
  const ctx = g.ctx,
    strip = g.strips.get(t.id);
  if (!strip || level <= 0) return;
  const freq = 440 * 2 ** ((n.p - 69) / 12),
    kind = t.voice;
  const filter = ctx.createBiquadFilter(),
    env = ctx.createGain(),
    sources = [];
  filter.type = "lowpass";
  filter.frequency.value = t.cutoff;
  filter.connect(env).connect(strip.input);
  let peak = 0.32,
    attack = t.attack,
    tail = t.release,
    hold = duration;
  function osc(wave, hz, glide) {
    const o = ctx.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(hz, time);
    if (glide) o.frequency.exponentialRampToValueAtTime(glide, time + 0.1);
    sources.push(o);
    return o;
  }
  if (t.sample) {
    if (!sampleCache.has(ctx)) sampleCache.set(ctx, new Map());
    const cache = sampleCache.get(ctx);
    if (!cache.has(t.sample.pcm))
      cache.set(t.sample.pcm, sampleBuffer(ctx, t.sample));
    const src = ctx.createBufferSource();
    src.buffer = cache.get(t.sample.pcm);
    src.playbackRate.value = 2 ** ((n.p - 60) / 12);
    sources.push(src);
    hold = t.oneShot
      ? src.buffer.duration / src.playbackRate.value
      : Math.min(src.buffer.duration / src.playbackRate.value, duration);
    peak = 0.85;
  } else if (["Hat", "Snare", "Clap", "Noise"].includes(kind)) {
    const s = ctx.createBufferSource();
    s.buffer = resources(ctx).noise;
    s.loop = true;
    sources.push(s);
    filter.type = kind === "Hat" ? "highpass" : "bandpass";
    filter.frequency.value =
      kind === "Hat" ? 6800 : kind === "Noise" ? t.cutoff : 1900;
    attack = kind === "Noise" ? 0.08 : 0.002;
    hold = 0.008;
    tail = kind === "Hat" ? 0.08 : kind === "Noise" ? 0.5 : 0.16;
    peak = 0.56;
    if (kind === "Snare") osc("triangle", 190, 100);
  } else if (kind === "Kick") {
    osc("sine", 145, 45);
    attack = 0.002;
    hold = 0.01;
    tail = 0.28;
    peak = 0.88;
  } else {
    osc(t.wave, freq);
    if (kind === "Pad" || kind === "Lead") {
      const o = osc("sawtooth", freq);
      o.detune.value = 6;
      peak = 0.15;
    }
    if (kind === "Pluck" || kind === "Keys") {
      osc("sine", freq * 2);
      hold = Math.min(0.07, duration);
      tail = Math.max(0.18, t.release);
      peak = 0.21;
    }
  }
  const end = time + attack + hold + tail;
  env.gain.setValueAtTime(0.00001, time);
  env.gain.exponentialRampToValueAtTime(
    Math.max(0.00002, peak * n.v * level),
    time + attack,
  );
  env.gain.setTargetAtTime(0.00001, time + attack + hold, tail / 5);
  sources.forEach((s) => {
    s.connect(filter);
    s.start(time);
    s.stop(end + 0.01);
  });
  sources[0].onended = () => {
    sources.forEach((s) => s.disconnect());
    filter.disconnect();
    env.disconnect();
  };
}
function schedule(g, doc, index, time, opts) {
  const bar = Math.floor(index / 16),
    step = index % 16,
    unit = 15 / doc.bpm;
  if (opts.click && step % 4 === 0) {
    const ctx = g.ctx,
      o = ctx.createOscillator(),
      gain = ctx.createGain();
    o.frequency.value = step === 0 ? 1500 : 900;
    gain.gain.setValueAtTime(0.09, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
    o.connect(gain).connect(g.master);
    o.start(time);
    o.stop(time + 0.05);
    o.onended = () => {
      o.disconnect();
      gain.disconnect();
    };
  }
  for (const t of doc.tracks) {
    if (opts.mode === "pat" && t.id !== opts.track) continue;
    const at = index / 16,
      bus = g.strips.get(t.id),
      song = opts.mode === "song";
    const auto = (key) => song && pointsFor(t, key).length;
    if (auto("pan"))
      bus.pan.pan.setValueAtTime(gainAt(t, at, "pan") * 2 - 1, time);
    if (auto("reverb") && bus.reverb)
      bus.reverb.gain.setValueAtTime(gainAt(t, at, "reverb"), time);
    const clip = opts.mode === "pat" ? null : clipAt(t, bar);
    const pid = opts.mode === "pat" ? opts.pattern : clip?.pattern;
    const pat = t.patterns.find((p) => p.id === pid);
    if (!pat) continue;
    const local = index - (clip?.bar || 0) * 16;
    if (t.asset) {
      const buffer = g.stems.get(t.asset.id);
      if (
        buffer &&
        (local === 0 || opts.firstStep) &&
        local * unit < buffer.duration
      ) {
        const src = g.ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(bus.input);
        const duration = Math.min(
          buffer.duration - local * unit,
          ((clip?.bars ?? 1) * 16 - local) * unit,
        );
        if (duration > 0) src.start(time, local * unit, duration);
        src.onended = () => src.disconnect();
      }
      continue;
    }
    if (t.oneShot && local >= patternSteps(pat)) continue;
    for (const n of pat.notes)
      if (Math.floor(n.s) === local % patternSteps(pat))
        voice(
          g,
          auto("cutoff")
            ? { ...t, cutoff: 100 + gainAt(t, at, "cutoff") * 17900 }
            : t,
          n,
          time + ((n.s % 1) + (step % 2) * doc.swing) * unit,
          n.l * unit,
          opts.mode === "pat" ? 1 : gainAt(t, index / 16),
        );
  }
}
export function countSteps(doc, opts) {
  if (opts.mode !== "pat") return doc.bars * 16;
  const track = doc.tracks.find((t) => t.id === opts.track);
  return patternSteps(track?.patterns.find((p) => p.id === opts.pattern));
}
export class Player {
  async ready(doc) {
    if (!this.g) this.g = graph(new AudioContext());
    const g = this.g;
    await g.ctx.resume();
    await prepareStems(doc, g.ctx, g.stems);
    if (this.g === g) g.sync(doc);
    return g;
  }
  async preview(doc, t, n) {
    const g = await this.ready(doc);
    if (this.g === g)
      voice(g, t, n, g.ctx.currentTime + 0.005, (n.l * 15) / doc.bpm, 1);
  }
  async play(read, onStep, onEnd, from) {
    this.stop();
    const epoch = this.epoch;
    const g = await this.ready(read().doc);
    if (epoch !== this.epoch) return;
    let firstStep = true;
    let index = from,
      next = g.ctx.currentTime + 0.035,
      end = false;
    this.pending = [];
    this.step = from;
    const tick = () => {
      const { doc, opts } = read(),
        now = g.ctx.currentTime,
        max = countSteps(doc, opts);
      while (this.pending.length && this.pending[0].time <= now) {
        this.step = this.pending.shift().index;
        onStep(this.step);
      }
      if (end && now >= next) {
        this.stop();
        onEnd();
        return;
      }
      while (!end && next < now + 0.095) {
        schedule(g, doc, index, next, { ...opts, firstStep });
        firstStep = false;
        this.pending.push({ index, time: next });
        next += 15 / doc.bpm;
        if (++index >= max) {
          if (opts.loop) index = 0;
          else end = true;
        }
      }
    };
    tick();
    this.timer = setInterval(tick, 22);
  }
  stop() {
    this.epoch = (this.epoch || 0) + 1;
    clearInterval(this.timer);
    this.pending = [];
    if (this.g) {
      this.g.close();
      void this.g.ctx.close();
      this.g = null;
    }
  }
}
export async function wav(doc, opts) {
  const count = countSteps(doc, opts),
    unit = 15 / doc.bpm,
    rate = 44100;
  const frames = Math.ceil((count * unit + 2) * rate);
  const header = new ArrayBuffer(44),
    v = new DataView(header);
  function str(i, s) {
    for (const c of s) v.setUint8(i++, c.charCodeAt(0));
  }
  str(0, "RIFF");
  v.setUint32(4, 36 + 4 * frames, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, 4 * frames, true);
  const parts = [header];
  const stems = new Map();
  // Pre-roll sustains and effect tails before each chunk so long arrangements fit in memory.
  const longest = Math.max(
    0,
    ...doc.tracks.map((t) =>
      t.sample ? (t.sample.pcm.length * 0.375) / t.sample.rate : 0,
    ),
    ...doc.tracks.map((t) =>
      t.patterns.reduce(
        (max, p) => p.notes.reduce((m, n) => Math.max(m, n.l * unit), max),
        0,
      ),
    ),
  );
  const warmup = Math.ceil((longest + 4) * rate);
  for (let first = 0; first < frames; first += rate * 30) {
    const last = Math.min(frames, first + rate * 30),
      origin = Math.max(0, first - warmup);
    const ctx = new OfflineAudioContext(2, last - origin, rate);
    const g = graph(ctx);
    await prepareStems(doc, ctx, stems);
    g.stems = stems;
    g.sync(doc);
    for (
      let i = Math.ceil(origin / rate / unit);
      i < count && i * unit < last / rate;
      i++
    )
      schedule(g, doc, i, Math.max(0, i * unit - origin / rate), {
        ...opts,
        firstStep: i === Math.ceil(origin / rate / unit),
      });
    const buf = await ctx.startRendering(),
      left = buf.getChannelData(0),
      right = buf.getChannelData(1);
    const bytes = new DataView(new ArrayBuffer(4 * (last - first)));
    for (let i = first; i < last; i++) {
      bytes.setInt16(
        4 * (i - first),
        clamp(left[i - origin], -1, 1) * 32767,
        true,
      );
      bytes.setInt16(
        4 * (i - first) + 2,
        clamp(right[i - origin], -1, 1) * 32767,
        true,
      );
    }
    g.close();
    parts.push(bytes.buffer);
  }
  return new Blob(parts, { type: "audio/wav" });
}
