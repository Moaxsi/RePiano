export async function readSample(bytes) {
  const ctx = new AudioContext();
  try {
    const buffer = await ctx.decodeAudioData(bytes);
    if (buffer.duration > 30)
      throw Error("Selecciona una muestra de hasta 30 segundos.");
    const rate = 22050,
      offline = new OfflineAudioContext(
        1,
        Math.ceil(buffer.duration * rate),
        rate,
      );
    const src = offline.createBufferSource();
    src.buffer = buffer;
    src.connect(offline.destination);
    src.start();
    const rendered = await offline.startRendering(),
      data = rendered.getChannelData(0);
    const view = new DataView(new ArrayBuffer(data.length * 2));
    for (let i = 0; i < data.length; i++)
      view.setInt16(i * 2, Math.min(1, Math.max(-1, data[i])) * 32767, true);
    const raw = new Uint8Array(view.buffer),
      parts = [];
    for (let i = 0; i < raw.length; i += 8192)
      parts.push(String.fromCharCode(...raw.subarray(i, i + 8192)));
    return { rate, pcm: btoa(parts.join("")) };
  } finally {
    await ctx.close();
  }
}
export function sampleBuffer(ctx, sample) {
  const raw = atob(sample.pcm),
    n = raw.length / 2,
    buffer = ctx.createBuffer(1, n, sample.rate),
    data = buffer.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const v = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8);
    data[i] = (v > 32767 ? v - 65536 : v) / 32768;
  }
  return buffer;
}
