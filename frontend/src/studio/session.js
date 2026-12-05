export const voices = [
  "Kick",
  "Snare",
  "Hat",
  "Clap",
  "Bass",
  "Pluck",
  "Lead",
  "Pad",
  "Noise",
  "Keys",
];
export const voiceNames = {
  Kick: "Bombo",
  Snare: "Caja",
  Hat: "Charles",
  Clap: "Palmas",
  Bass: "Bajo",
  Pluck: "Punteo",
  Lead: "Sintetizador",
  Pad: "Colchón",
  Noise: "Ruido",
  Keys: "Piano",
};
export const effectNames = {
  Distructor: "Distorsión",
  "Blood Overdrive": "Saturación",
  "Fast Dist": "Distorsión rápida",
  "Soft Clipper": "Recorte suave",
  Squeeze: "Compresión",
  Delay: "Eco",
  Reverb: "Reverberación",
};
export const colors = [
  "#779656",
  "#a36564",
  "#6c9081",
  "#a46a49",
  "#a69a52",
  "#976190",
  "#667faf",
  "#7f6687",
  "#548e83",
  "#8e7882",
];
export const fxNames = [
  "Distructor",
  "Blood Overdrive",
  "Fast Dist",
  "Soft Clipper",
  "Squeeze",
  "Delay",
  "Reverb",
];
export const MAX_BARS = 256;
export const automationLabels = {
  volume: "Volumen",
  cutoff: "Filtro",
  pan: "Panorama",
  reverb: "Reverberación",
};
export function pointsFor(t, key) {
  return key === "volume" ? t.automation : t.lanes?.[key] || [];
}
export function withPoints(t, key, points) {
  return key === "volume"
    ? { ...t, automation: points }
    : { ...t, lanes: { ...t.lanes, [key]: points } };
}
export const uid = () => crypto.randomUUID();
export const patternSteps = (p) => p?.steps || 16;
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
export const noteName = (n) =>
  ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"][n % 12] +
  (Math.floor(n / 12) - 1);
export const note = (s, p, l = 1, v = 0.78) => ({ s, p, l, v });
const drumSteps = [
  [0, 6, 8, 14],
  [4, 12],
  [0, 2, 4, 6, 8, 10, 12, 14],
  [4, 12],
];
const melodies = [
  [36, 36, 43, 39],
  [60, 67, 72, 63, 70, 67, 63, 58],
  [72, 75, 79, 77, 75, 70, 72, 67],
  [48, 55, 60, 63],
  [60],
  [55, 60, 63, 67, 58, 62, 65, 70],
];
export function makeTrack(voice, index = voices.indexOf(voice)) {
  const color = colors[index % colors.length];
  return {
    id: uid(),
    name: voice,
    voice,
    color,
    volume: 0.7,
    pan: 0,
    mute: false,
    solo: false,
    cutoff: voice === "Bass" ? 1100 : 6500,
    attack: voice === "Pad" ? 0.12 : 0.008,
    release: voice === "Pad" ? 0.6 : 0.13,
    wave: voice === "Bass" ? "sawtooth" : "triangle",
    fx: [],
    patterns: [{ id: uid(), name: voice + " 01", notes: [] }],
    clips: [],
    automation: [],
  };
}
function demoTrack(voice, i) {
  const t = makeTrack(voice, i),
    p = t.patterns[0];
  t.name = [
    "AcDrums",
    "Cerbera",
    "Closed hat",
    "Clap",
    "Bass 01",
    "Plucked",
    "Digi",
    "Harmo",
    "Noise",
    "SoloStrings",
  ][i];
  p.name = t.name;
  p.notes =
    i < 4
      ? drumSteps[i].map((s) => note(s, 60, 1, s % 4 ? 0.6 : 0.9))
      : melodies[i - 4].flatMap((pitch, j, arr) => {
          const s = j * (16 / arr.length),
            l = Math.max(1, Math.floor(16 / arr.length) - 0.25);
          return voice === "Pad"
            ? [note(s, pitch, l), note(s, pitch + 7, l, 0.5)]
            : [note(s, pitch, l)];
        });
  if (voice === "Pluck") {
    p.steps = 64;
    const motif = [0, 0, 0, 0, -2, -2, -2, -2, 3, 3, 3, 3, 5, 5, 0, 7];
    p.notes = Array.from({ length: 64 }, (_, s) => {
      const root = [53, 50, 48, 55][Math.floor(s / 16)],
        accent = motif[s % 16];
      return [
        note(s, root + accent, 0.88, 0.55 + (s % 4 === 0 ? 0.24 : 0)),
        note(s, root + accent + (s % 8 < 4 ? 12 : 7), 0.88, 0.52),
      ];
    }).flat();
  }
  const second = {
    id: uid(),
    name: t.name + " #2",
    steps: p.steps || 16,
    notes: p.notes.map((n, j) => ({
      ...n,
      p: n.p + (i >= 4 && j % 2 ? 3 : 0),
      v: n.v * 0.86,
    })),
  };
  t.patterns.push(second);
  for (let bar = 0; bar < 32;) {
    const length =
      i === 7 || i === 9 || i === 5 ? 4 : i === 1 || i === 4 ? 2 : 1;
    const active =
      (bar >= 4 || [1, 5, 7, 9].includes(i)) &&
      (i !== 6 || bar >= 8) &&
      (i !== 8 || bar % 8 === 7) &&
      (bar < 28 || ![1, 3, 7].includes(i)) &&
      (i !== 9 || bar % 12 < 8);
    if (active)
      t.clips.push({
        bar,
        bars: length,
        pattern: bar % 8 >= 6 ? second.id : p.id,
      });
    bar += length;
  }
  if ([1, 4, 7].includes(i))
    t.automation = [
      { bar: 0, value: 0.64 },
      { bar: 7, value: 0.8 },
      { bar: 14, value: 0.4 },
      { bar: 21, value: 1 },
      { bar: 31, value: 0.68 },
    ];
  if (i === 1 || i === 4)
    t.lanes = {
      cutoff: [
        { bar: 0, value: 0.2 },
        { bar: 8, value: 0.7 },
        { bar: 15, value: 0.3 },
        { bar: 28, value: 0.8 },
      ],
      pan: [
        { bar: 0, value: 0.5 },
        { bar: 16, value: 0.35 },
        { bar: 31, value: 0.6 },
      ],
    };
  return t;
}
export function newSession(demo = true) {
  const tracks = demo ? voices.map(demoTrack) : [];
  if (demo) {
    for (const [name, voice, color, pitch, start] of [
      ["Sub", "Bass", "#64799e", 36, 0],
      ["HighStrings", "Pad", "#997c80", 67, 12],
      ["LowStrings", "Pad", "#826d81", 48, 8],
      ["Air sweep", "Noise", "#598b83", 60, 20],
    ]) {
      const tr = makeTrack(voice);
      tr.name = name;
      tr.color = color;
      tr.volume = 0.28;
      tr.patterns[0].name = name;
      tr.patterns[0].notes = [
        note(0, pitch, 7, 0.63),
        note(8, pitch + 3, 7, 0.55),
      ];
      for (let b = start; b < 32; b += 8)
        tr.clips.push({ bar: b, bars: 4, pattern: tr.patterns[0].id });
      if (voice === "Noise")
        tr.automation = [
          { bar: 0, value: 0.1 },
          { bar: 20, value: 0.8 },
          { bar: 31, value: 0.1 },
        ];
      tracks.push(tr);
    }
  }
  return {
    version: 1,
    name: demo ? "Keep it Simple" : "Sin título",
    bpm: demo ? 106 : 120,
    bars: demo ? 32 : 16,
    swing: 0,
    master: 0.76,
    tracks,
  };
}
export function gainAt(t, bar, key = "volume") {
  const points = pointsFor(t, key);
  if (!points.length) return 1;
  const end = points.findIndex((p) => p.bar >= bar);
  if (end === 0) return points[0].value;
  if (end < 0) return points.at(-1).value;
  const a = points[end - 1],
    b = points[end];
  return a.value + ((b.value - a.value) * (bar - a.bar)) / (b.bar - a.bar);
}
export function clipAt(t, bar) {
  return t.clips.find((c) => bar >= c.bar && bar < c.bar + c.bars);
}
export function putClip(t, bar, bars, pattern) {
  const keep = t.clips.filter(
    (c) => c.bar + c.bars <= bar || c.bar >= bar + bars,
  );
  return {
    ...t,
    clips: [...keep, { bar, bars, pattern }].sort((a, b) => a.bar - b.bar),
  };
}
const num = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const int = (v, min, max) => Number.isInteger(v) && num(v, min, max);
const label = (v) =>
  typeof v === "string" && v.trim().length > 0 && v.length <= 120;
export function validSession(d) {
  if (
    !d ||
    d.version !== 1 ||
    !label(d.name) ||
    !num(d.bpm, 40, 300) ||
    !int(d.bars, 1, MAX_BARS) ||
    !num(d.swing, 0, 0.5) ||
    !num(d.master, 0, 1) ||
    !Array.isArray(d.tracks) ||
    d.tracks.length > 64
  )
    return false;
  const ids = new Set();
  return d.tracks.every((t) => {
    if (
      !t ||
      !label(t.id) ||
      ids.has(t.id) ||
      !label(t.name) ||
      !voices.includes(t.voice) ||
      !/^#[a-f0-9]{6}$/i.test(t.color) ||
      !num(t.volume, 0, 1) ||
      !num(t.pan, -1, 1) ||
      !num(t.cutoff, 100, 18000) ||
      !num(t.attack, 0.001, 1) ||
      !num(t.release, 0.02, 2) ||
      !["triangle", "sine", "sawtooth", "square"].includes(t.wave) ||
      !Array.isArray(t.fx) ||
      !t.fx.every((f) => fxNames.includes(f)) ||
      !Array.isArray(t.patterns) ||
      !t.patterns.length ||
      t.patterns.length > 128
    )
      return false;
    if (
      t.sample &&
      (t.sample.rate !== 22050 ||
        typeof t.sample.pcm !== "string" ||
        t.sample.pcm.length > 1764000 ||
        !t.sample.pcm.length ||
        t.sample.pcm.length % 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(t.sample.pcm))
    )
      return false;
    if (
      t.asset &&
      (!/^[a-f0-9]{64}$/.test(t.asset.id) ||
        !num(t.asset.seconds, 0.001, 86400))
    )
      return false;
    ids.add(t.id);
    const patterns = new Set();
    if (
      !t.patterns.every((p) => {
        if (
          !p ||
          !label(p.id) ||
          patterns.has(p.id) ||
          !label(p.name) ||
          !int(patternSteps(p), 16, 128) ||
          patternSteps(p) % 16 !== 0 ||
          !Array.isArray(p.notes) ||
          p.notes.length > 2048
        )
          return false;
        patterns.add(p.id);
        return p.notes.every(
          (n) =>
            n &&
            num(n.s, 0, patternSteps(p)) &&
            n.s < patternSteps(p) &&
            int(n.p, 0, 127) &&
            num(n.l, 0.001, MAX_BARS * 16) &&
            num(n.v, 1 / 127, 1),
        );
      })
    )
      return false;
    let until = 0;
    if (
      !Array.isArray(t.clips) ||
      !t.clips.every((c) => {
        if (
          !c ||
          !int(c.bar, until, d.bars - 1) ||
          !int(c.bars, 1, d.bars - c.bar) ||
          !patterns.has(c.pattern)
        )
          return false;
        until = c.bar + c.bars;
        return true;
      })
    )
      return false;
    return Object.keys(automationLabels).every((k) => {
      const pts = pointsFor(t, k);
      return (
        Array.isArray(pts) &&
        pts.every(
          (p, i) =>
            p &&
            int(p.bar, i ? pts[i - 1].bar + 1 : 0, d.bars - 1) &&
            num(p.value, 0, 1),
        )
      );
    });
  });
}
