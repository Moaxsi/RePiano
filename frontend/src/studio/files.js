import { parseMidi, writeMidi } from "midi-file";
import { importPianoMidi } from "../piano-midi.js";
import {
  clamp,
  makeTrack,
  newSession,
  uid,
  validSession,
  patternSteps,
  MAX_BARS,
} from "./session.js";

export function download(blob, name) {
  const a = document.createElement("a"),
    url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function loadDraft() {
  try {
    const saved = JSON.parse(localStorage.getItem("repiano-studio-session"));
    if (
      saved &&
      validSession(saved.doc) &&
      typeof saved.id === "string" &&
      Number.isInteger(saved.revision)
    )
      return saved;
  } catch {}
  return null;
}
export function midiOut(doc) {
  const ticks = 120,
    tracks = [
      [
        { deltaTime: 0, type: "trackName", text: doc.name },
        {
          deltaTime: 0,
          type: "setTempo",
          microsecondsPerBeat: Math.round(60000000 / doc.bpm),
        },
        { deltaTime: 0, type: "endOfTrack" },
      ],
    ];
  const solo = doc.tracks.some((tr) => tr.solo);
  doc.tracks.forEach((t, i) => {
    if (t.mute || (solo && !t.solo)) return;
    if (t.asset || t.sample) return;
    const channel = t.midiChannel ?? i % 16,
      events = [],
      track = [
        { deltaTime: 0, type: "trackName", text: t.name },
        {
          deltaTime: 0,
          type: "controller",
          channel,
          controllerType: 7,
          value: Math.round(t.volume * 127),
        },
        {
          deltaTime: 0,
          type: "controller",
          channel,
          controllerType: 10,
          value: Math.round((t.pan + 1) * 63.5),
        },
      ];
    if (Number.isInteger(t.program))
      track.push({
        deltaTime: 0,
        type: "programChange",
        channel,
        programNumber: t.program,
      });
    for (const c of t.clips) {
      const p = t.patterns.find((p) => p.id === c.pattern);
      for (let bar = c.bar; bar < c.bar + c.bars; bar += patternSteps(p) / 16)
        for (const n of p.notes) {
          const step = bar * 16 + n.s;
          if (step >= (c.bar + c.bars) * 16 || (t.oneShot && bar !== c.bar))
            continue;
          const on = Math.round((step + (n.s % 2) * doc.swing) * ticks);
          events.push(
            {
              at: on,
              type: "noteOn",
              channel,
              noteNumber: n.p,
              velocity: Math.max(1, Math.round(n.v * 127)),
            },
            {
              at: on + Math.round(n.l * ticks),
              type: "noteOff",
              channel,
              noteNumber: n.p,
              velocity: 0,
            },
          );
        }
    }
    let last = 0;
    for (const { at, ...event } of events.sort(
      (a, b) => a.at - b.at || (a.type === "noteOff" ? -1 : 1),
    )) {
      track.push({ ...event, deltaTime: at - last });
      last = at;
    }
    track.push({
      deltaTime: Math.max(0, doc.bars * 16 * ticks - last),
      type: "endOfTrack",
    });
    tracks.push(track);
  });
  return new Blob(
    [
      Uint8Array.from(
        writeMidi({
          header: {
            format: 1,
            numTracks: tracks.length,
            ticksPerBeat: 4 * ticks,
          },
          tracks,
        }),
      ),
    ],
    { type: "audio/midi" },
  );
}
export function midiIn(buffer, name, fallbackBpm) {
  const take = importPianoMidi(buffer, false, true);
  const source = parseMidi(new Uint8Array(buffer));
  const tempo = source.tracks.flat().find((e) => e.type === "setTempo");
  const bpm = tempo
    ? clamp(60000000 / tempo.microsecondsPerBeat, 40, 300)
    : 120;
  const doc = newSession(false),
    unit = 15000 / bpm;
  doc.name = name.slice(0, 120);
  doc.bpm = bpm;
  doc.swing = 0;
  doc.bars = Math.max(1, Math.ceil(take.duracion / unit / 16));
  if (doc.bars > MAX_BARS)
    throw Error("El MIDI supera los " + MAX_BARS + " compases del proyecto.");
  const groups = new Map();
  for (const n of take.notas) {
    const key = n.pista + "/" + n.canal;
    if (!groups.has(key))
      groups.set(key, {
        track: n.pista,
        channel: n.canal - 1,
        blocks: new Map(),
      });
    const blocks = groups.get(key).blocks,
      step = n.inicio / unit,
      bar = Math.floor(step / 64) * 4;
    if (!blocks.has(bar)) blocks.set(bar, []);
    blocks
      .get(bar)
      .push({
        s: step - bar * 16,
        p: n.tecla,
        l: Math.max(0.001, (n.fin - n.inicio) / unit),
        v: Math.max(1, n.velocidad) / 127,
      });
  }
  doc.tracks = Array.from(groups.values(), ({ track, channel, blocks }, i) => {
    const events = source.tracks[track];
    const program = events.find(
      (e) => e.channel === channel && e.type === "programChange",
    )?.programNumber;
    const voice =
      channel === 9
        ? "Kick"
        : program >= 32 && program <= 39
          ? "Bass"
          : program >= 80 && program <= 87
            ? "Lead"
            : program >= 88 && program <= 95
              ? "Pad"
              : program >= 24 && program <= 31
                ? "Pluck"
                : "Keys";
    const t = makeTrack(voice, i);
    t.midiChannel = channel;
    if (program !== undefined) t.program = program;
    t.name = (
      events.find((e) => e.type === "trackName")?.text ||
      "Pista " + (track + 1) + " · Canal " + (channel + 1)
    ).slice(0, 110);
    t.patterns = [];
    for (const [bar, notes] of blocks) {
      const bars = Math.min(4, doc.bars - bar),
        p = {
          id: uid(),
          name: t.name + " " + (bar + 1),
          steps: bars * 16,
          notes,
        };
      t.patterns.push(p);
      t.clips.push({ bar, bars, pattern: p.id });
    }
    return t;
  });
  if (!validSession(doc))
    throw Error("El MIDI supera la capacidad de edición de STUDIO.");
  return doc;
}
export function scanFiles(files) {
  const plugins = new Map();
  for (const file of files) {
    const parts = (file.webkitRelativePath || file.name).split("/");
    const part = parts.find((p) =>
      /\.(vst3?|component|clap|lv2|dll|so)$/i.test(p),
    );
    if (!part) continue;
    const ext = part.slice(part.lastIndexOf(".") + 1).toUpperCase();
    plugins.set(part, {
      nombre: part.slice(0, part.lastIndexOf(".")),
      formato: { COMPONENT: "AU", DLL: "VST", SO: "VST" }[ext] || ext,
    });
  }
  return [...plugins.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}

export function referenceIn(source) {
  const d = newSession(false),
    types = {
      kick: "Kick",
      snare: "Snare",
      hihat: "Hat",
      clap: "Clap",
      bass: "Bass",
      synth: "Lead",
      noise: "Noise",
    };
  if (
    !source.patterns?.length ||
    !Array.isArray(source.arrangement) ||
    !source.channels?.length
  )
    throw Error("Proyecto de referencia incompleto.");
  d.name = source.name;
  d.bpm = source.bpm;
  d.swing = clamp(source.swing / 2 || 0, 0, 0.5);
  const layout = [];
  let bars = 0;
  for (const block of source.arrangement) {
    const p = source.patterns.find((p) => p.id === block.patternId);
    if (!p || !Number.isInteger(block.repeats) || block.repeats < 1)
      throw Error("Arreglo de referencia inválido.");
    const span = Math.ceil(p.totalSteps / 16) * block.repeats;
    layout.push({ bar: bars, bars: span, pattern: p.id });
    bars += span;
  }
  d.bars = Math.max(1, bars);
  d.tracks = source.channels.map((c, index) => {
    const t = makeTrack(types[c.type], index),
      sp = c.synthParams || {};
    Object.assign(t, {
      name: c.name,
      volume: c.volume,
      pan: c.pan,
      mute: c.mute,
      solo: c.solo,
      color: c.color,
      cutoff: clamp(sp.filterCutoff || 6500, 100, 18000),
      attack: clamp(sp.attack || 0.001, 0.001, 1),
      release: clamp(sp.decay || 0.15, 0.02, 2),
      wave: sp.waveform || "triangle",
    });
    if (sp.distortion > 0.01) t.fx.push("Distructor");
    if (sp.delayMix > 0.01) t.fx.push("Delay");
    if (sp.reverbMix > 0.01) t.fx.push("Reverb");
    t.patterns = source.patterns.map((p) => {
      const steps = Math.ceil(p.totalSteps / 16) * 16;
      const melodic =
        index === source.pianoRollChannel && p.pianoRollNotes?.length;
      const notes = melodic
        ? p.pianoRollNotes.map((n) => ({
            s: Math.round(n.startStep),
            p: n.pitch,
            l: clamp(n.duration, 0.1, 128),
            v: clamp(n.velocity, 0.01, 1),
          }))
        : (p.channelSteps[index] || []).flatMap((v, s) =>
            v > 0
              ? [
                  {
                    s,
                    p: c.type === "bass" ? 36 : 60,
                    l: 1,
                    v: clamp(v, 0.01, 1),
                  },
                ]
              : [],
          );
      return { id: p.id, name: p.name, steps, notes };
    });
    t.clips = layout
      .filter((c) => t.patterns.find((p) => p.id === c.pattern)?.notes.length)
      .map((c) => ({ ...c }));
    for (const lane of source.automationLanes || []) {
      if (lane.channelIndex !== index) continue;
      const key = {
        volume: "volume",
        pan: "pan",
        filterCutoff: "cutoff",
        reverbMix: "reverb",
      }[lane.param];
      if (!key) continue;
      const byBar = new Map(
        lane.points.map((point) => [
          Math.round(point.time * (d.bars - 1)),
          point.value,
        ]),
      );
      const points = [...byBar]
        .sort(([a], [b]) => a - b)
        .map(([bar, value]) => ({ bar, value }));
      if (key === "volume") t.automation = points;
      else t.lanes = { ...t.lanes, [key]: points };
    }
    return t;
  });
  if (!validSession(d))
    throw Error(
      "Los parámetros del proyecto web exceden los límites de STUDIO.",
    );
  return d;
}
