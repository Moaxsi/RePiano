import assert from "node:assert/strict";
import test from "node:test";
import { newSession, validSession, putClip, gainAt } from "./studio/session.js";
import { referenceIn } from "./studio/files.js";
import { parseRoute } from "./routes.js";
test("STUDIO and the old about link reach the same editor", () => {
  for (const hash of ["studio", "acerca"])
    assert.equal(parseRoute(hash).stage, "studio");
});
test("demo patterns, automation and repeated clips survive project serialization", () => {
  const d = JSON.parse(JSON.stringify(newSession()));
  assert.ok(validSession(d));
  const t = d.tracks[5],
    p = t.patterns[0];
  assert.equal(p.steps, 64);
  assert.ok(p.notes.some((n) => n.s > 48));
  const replaced = putClip(t, 2, 4, p.id);
  assert.deepEqual(
    replaced.clips.slice(0, 2).map((c) => c.bar),
    [2, 8],
  );
  assert.equal(
    gainAt(
      {
        ...t,
        automation: [
          { bar: 0, value: 0 },
          { bar: 4, value: 1 },
        ],
      },
      2,
    ),
    0.5,
  );
  d.tracks[0].patterns[0].notes[0].p = 144;
  assert.equal(validSession(d), false);
});
test("reference compositions keep pattern lengths, repeats and volume automation", () => {
  const source = {
    name: "Test",
    bpm: 120,
    swing: 0,
    channels: [
      { name: "Lead", type: "synth", color: "#778899", volume: 0.6, pan: 0 },
    ],
    patterns: [
      {
        id: "p",
        name: "Melody",
        totalSteps: 32,
        pianoRollNotes: [
          { startStep: 18, pitch: 62, duration: 2, velocity: 0.7 },
        ],
        channelSteps: [[]],
      },
    ],
    pianoRollChannel: 0,
    arrangement: [{ patternId: "p", repeats: 2 }],
    automationLanes: [
      { channelIndex: 0, param: "volume", points: [{ time: 1, value: 0.5 }] },
    ],
  };
  const doc = referenceIn(source),
    track = doc.tracks[0];
  assert.equal(doc.bars, 4);
  assert.equal(track.clips[0].bars, 4);
  assert.equal(track.patterns[0].notes[0].s, 18);
  assert.equal(track.automation[0].bar, 3);
});

import { LiveKeyboard, splitZones, validZones, zone } from "./studio/live.js";
import { midiIn, midiOut } from "./studio/files.js";
import { writeMidi, parseMidi } from "midi-file";
test("el pedal respeta las zonas, las fuentes simultáneas y los solapamientos", () => {
  const k = new LiveKeyboard(() => {});
  k.zones = splitZones([zone()], 3).map((z) => ({
    ...z,
    plugin: "Sintetizador",
  }));
  k.zones[0].high = 65;
  k.zones[0].sustain = false;
  const messages = [];
  k.midi = (...m) => messages.push(m);
  k.press("teclado", 60, 80);
  k.press("pantalla", 60, 90);
  k.pedal("pedal", true);
  k.pedal("botón", true);
  k.release("teclado");
  k.release("pantalla");
  k.pedal("pedal", false);
  k.pedal("botón", false);
  assert.deepEqual(messages, [
    [144, 60, 80],
    [145, 60, 80],
    [177, 64, 127],
    [178, 64, 127],
    [128, 60, 0],
    [129, 60, 0],
    [177, 64, 0],
    [178, 64, 0],
  ]);
});
test("carga presets anteriores y envía los niveles de sustain y estado en una orden", async () => {
  const keyboard = new LiveKeyboard(() => {});
  const zones = splitZones([zone()], 3).map((entry, i) => ({
    ...entry,
    plugin: "Sintetizador",
    state: '{"version":1}',
    sustain: [false, true, 9][i],
  }));
  assert.ok(validZones(zones));
  assert.ok(!validZones([{ ...zones[0], sustain: 10 }]));
  keyboard.send = async (command, channel, value) => {
    assert.equal(command, "configure");
    assert.equal(channel, 0);
    assert.deepEqual(
      JSON.parse(value),
      zones.map((entry, i) => [
        i,
        entry.plugin,
        entry.state,
        entry.volume,
        [0, 3, 9][i],
      ]),
    );
  };
  await keyboard.configure(zones);
});
test("importar pistas que comparten canal conserva nombres, tiempo sin cuantizar y programa", async () => {
  const tracks = ["Bajo", "Guitarra"].map((text, i) => [
    { deltaTime: 0, type: "trackName", text },
    { deltaTime: 0, type: "programChange", channel: 0, programNumber: 32 + i },
    {
      deltaTime: 60,
      type: "noteOn",
      channel: 0,
      noteNumber: 50 + i,
      velocity: 90,
    },
    {
      deltaTime: 420,
      type: "noteOff",
      channel: 0,
      noteNumber: 50 + i,
      velocity: 0,
    },
    { deltaTime: 0, type: "endOfTrack" },
  ]);
  const doc = midiIn(
    Uint8Array.from(
      writeMidi({
        header: { format: 1, numTracks: 2, ticksPerBeat: 480 },
        tracks,
      }),
    ).buffer,
    "Prueba",
    120,
  );
  assert.deepEqual(
    doc.tracks.map((t) => t.name),
    ["Bajo", "Guitarra"],
  );
  assert.ok(Math.abs(doc.tracks[0].patterns[0].notes[0].s - 0.5) < 0.01);
  assert.ok(validSession(doc));
  const output = parseMidi(new Uint8Array(await midiOut(doc).arrayBuffer()));
  assert.deepEqual(
    output.tracks
      .slice(1)
      .map((t) => t.find((e) => e.type === "programChange").programNumber),
    [32, 33],
  );
});
