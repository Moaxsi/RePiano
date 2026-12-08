import assert from "node:assert/strict";
import test from "node:test";
import { newSession, validSession, putClip, gainAt } from "./studio/session.js";
import { referenceIn } from "./studio/files.js";
import { parseRoute } from "./routes.js";
import { knobForMessage, knobEffectValue, matchesShortcut, midiMatches, midiMessage, shortcutPreset } from "./studio/live-midi.js";
import { duplicatePresetName, presetNameLimit } from "./studio/live-library.js";
import { MidiMeter } from "./studio/live-meter.js";

test("el medidor conserva la cola de sustain por zona y responde al pedal y al corte", () => {
  const meter = new MidiMeter();
  const sustained = { channel: 0, sustain: 3, volume: 0.5 };
  const dry = { channel: 1, sustain: 0, volume: 1 };
  for (const zone of [sustained, dry]) {
    meter.record(144 + zone.channel, 60, 127, zone, 0);
    meter.record(176 + zone.channel, 64, 127, zone, 20);
    meter.record(128 + zone.channel, 60, 0, zone, 40);
  }
  assert.deepEqual(meter.read(sustained, 1000), { level: 0.5, falling: false });
  assert.deepEqual(meter.read(dry, 1000), { level: 0, falling: false });
  meter.record(176, 64, 0, sustained, 1000);
  const early = meter.read(sustained, 1300);
  const late = meter.read(sustained, 3000);
  assert.ok(early.falling && early.level < 0.5 && early.level > late.level && late.level > 0);
  meter.record(144, 62, 127, sustained, 3000);
  assert.ok(meter.read(sustained, 3000).level > 0.5);
  meter.record(176, 120, 0, sustained, 3001);
  assert.deepEqual(meter.read(sustained, 3001), { level: 0, falling: false });
});

test("duplicar presets reserva un nombre distinto aunque se copie una copia", () => {
  const library = [{ nombre: "Piano" }, { nombre: "Piano (copia)" }, { nombre: "PIANO (COPIA 2)" }];
  assert.equal(duplicatePresetName("Piano (copia)", library), "Piano (copia 3)");
  assert.equal(duplicatePresetName("a".repeat(120), []).length, presetNameLimit);
});

test("el atajo aprende Program Change con banco y distingue el mismo programa de otro banco", () => {
  const input = { id: "usb-casio", name: "CASIO USB-MIDI" };
  const banks = new Map();
  midiMessage(input, [176, 0, 116], banks);
  const learned = midiMessage(input, [192, 7], banks);
  assert.equal(learned.bank, "116/0");
  assert.ok(midiMatches(learned, midiMessage(input, [192, 7], banks)));
  midiMessage(input, [176, 0, 0], banks);
  assert.ok(!midiMatches(learned, midiMessage(input, [192, 7], banks)));
  const knob = midiMessage(input, [176, 74, 1], banks);
  assert.ok(midiMatches(knob, midiMessage(input, [176, 74, 127], banks), true));
  assert.equal(midiMessage(input, [176, 64, 127], banks), null);
  const list = [{ id: "a" }, { id: "b" }];
  assert.equal(shortcutPreset(list, "b"), list[1]);
  assert.equal(shortcutPreset(list, "previous"), undefined);
  assert.equal(shortcutPreset(list, "next"), undefined);
  assert.equal(matchesShortcut("TONE", { target: "b" }, midiMessage(input, [192, 0], banks)), true);
  assert.equal(matchesShortcut("TEMPO", { target: "a" }, midiMessage(input, [192, 3], banks)), true);
  assert.equal(matchesShortcut("TONE", { target: "b", binding: learned }, midiMessage(input, [192, 0], banks)), false);
});

test("la rueda CC 1 queda libre y las asignaciones aprendidas conservan su prioridad", () => {
  const cc = (number) => midiMessage({ id: "usb" }, [0xb3, number, 45], new Map());
  assert.deepEqual([1, 74, 71].map((n) => knobForMessage({}, cc(n))), [undefined, "K1", "K2"]);
  assert.equal(knobForMessage({ K3: { binding: cc(1) } }, cc(1)), "K3");
  assert.equal(knobForMessage({ K3: { binding: cc(74) } }, cc(74)), "K3");
  assert.equal(knobForMessage({}, cc(64)), undefined);
  assert.equal(knobForMessage({}, cc(20)), undefined);
  assert.equal(knobEffectValue([-150, 150], 45), -19);
  for (const range of [[-150,150], [0,300]]) {
    const values = Array.from({ length: 128 }, (_, i) => knobEffectValue(range, i));
    assert.equal(values[0], range[0]);
    assert.equal(values.at(-1), range[1]);
    assert.deepEqual(values, [...values].sort((a, b) => a - b));
  }
});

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

import { LiveKeyboard, resizeLayers, validZones, zone } from "./studio/live.js";

test("el MIDI sigue saliendo mientras el motor prepara un instrumento frío", async (t) => {
  const keyboard = new LiveKeyboard(() => {});
  keyboard.id = "session";
  keyboard.stagedPresets = true;
  const actions = [];
  let staged;
  t.mock.method(globalThis, "fetch", async (_url, { body }) => {
    const { accion } = JSON.parse(body);
    actions.push(accion);
    if (accion === "stage") {
      await new Promise((resolve) => { staged = resolve; });
    }
    return new Response(JSON.stringify({ valor: accion === "stage" ? "ready" : "" }));
  });
  const loading = keyboard.stage([]);
  keyboard.midi(144, 60, 90);
  await Promise.resolve();
  await keyboard.queue;
  assert.deepEqual(actions, ["stage", "midi"]);
  staged();
  await keyboard.activate(await loading, []);
  assert.deepEqual(actions, ["stage", "midi", "activate"]);
});

test("una respuesta MIDI tardía conserva la sesión y permite seguir tocando", async (t) => {
  const errors = [];
  const keyboard = new LiveKeyboard((error) => errors.push(error));
  keyboard.id = "session";
  let sent = 0;
  t.mock.method(globalThis, "fetch", async () => {
    if (sent++ === 0) throw new DOMException("signal timed out", "TimeoutError");
    return new Response(JSON.stringify({ valor: "" }));
  });

  keyboard.midi(144, 60, 90);
  await Promise.resolve();
  await keyboard.queue;
  keyboard.midi(128, 60, 0);
  await Promise.resolve();
  await keyboard.queue;
  assert.equal(keyboard.id, "session");
  assert.equal(sent, 2);
  assert.deepEqual(errors, []);
});
import { midiIn, midiOut } from "./studio/files.js";
import { writeMidi, parseMidi } from "midi-file";
test("el pedal respeta las zonas, las fuentes simultáneas y los solapamientos", () => {
  const k = new LiveKeyboard(() => {});
  k.touch = true;
  k.zones = [zone(0, 21, 65), zone(1, 50, 78), zone(2, 79, 108)].map((z) => ({
    ...z,
    plugin: "Sintetizador",
  }));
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
    [176, 64, 127],
    [177, 64, 127],
    [178, 64, 127],
    [128, 60, 0],
    [129, 60, 0],
    [176, 64, 0],
    [177, 64, 0],
    [178, 64, 0],
  ]);
});
test("carga presets anteriores y envía los niveles de sustain y estado en una orden", async () => {
  const keyboard = new LiveKeyboard(() => {});
  const zones = resizeLayers([zone()], 3).map((entry, i) => ({
    ...entry,
    plugin: "Sintetizador",
    state: '{"version":1}',
    sustain: [false, true, 9][i],
  }));
  assert.ok(validZones(zones));
  assert.ok(!validZones([{ ...zones[0], sustain: 10 }]));
  assert.ok(!validZones([{ ...zones[0], octave: 3 }]));
  const { octave, ...legacy } = zones[0];
  assert.ok(validZones([legacy]));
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
test("los efectos de cada tono se guardan y se envían por separado", async () => {
  const keyboard = new LiveKeyboard(() => {});
  const effects = { cutoff: -150, delay: 300, attackMs: 10000 };
  const zones = [{ ...zone(), effects }, zone(1)];
  const stored = JSON.parse(JSON.stringify({ version: 1, zones })).zones;
  assert.ok(validZones(stored));
  assert.equal(validZones([{ ...zone(), effects: { delay: -1 } }]), false);
  assert.equal(validZones([{ ...zone(), effects: { cutoff: 151 } }]), false);
  assert.equal(validZones([{ ...zone(), effects: { attackMs: 20001 } }]), false);
  assert.ok(validZones([{ ...zone(), effects: { attack: -64 } }]));
  assert.deepEqual(keyboard.compatibleEffects({ attack: -64 }), {});
  assert.deepEqual(keyboard.compatibleEffects({ attack: 25 }), { attackMs: 206 });
  keyboard.send = async (_action, _channel, payload) => JSON.parse(payload);
  keyboard.supportsEffects = true;
  keyboard.nativeMeters = true;
  let configured = await keyboard.configure(stored);
  assert.deepEqual(configured[0][5], { ...effects, attackMs: 7000 });
  assert.equal(configured[1].length, 5);
  keyboard.attackMilliseconds = false;
  configured = await keyboard.configure(stored);
  assert.deepEqual(configured[0][5], { cutoff: -150, delay: 300, attack: 30 });
  keyboard.supportsEffects = false;
  configured = await keyboard.configure(stored);
  assert.equal(configured[0].length, 5);
});
test("la misma tecla toca dos octavas y suelta las notas originales", () => {
  const keyboard = new LiveKeyboard(() => {});
  const messages = [];
  keyboard.touch = true;
  keyboard.midi = (...message) => messages.push(message);
  const first = { ...zone(), plugin: "Piano" };
  keyboard.zones = resizeLayers([first], 2);
  assert.equal(keyboard.zones[0], first);
  assert.equal(keyboard.zones[1].low, first.low);
  assert.equal(keyboard.zones[1].high, first.high);
  Object.assign(keyboard.zones[1], { plugin: "Piano", octave: -1 });
  keyboard.press("do", 60, 80);
  keyboard.zones[1].octave = 1;
  keyboard.release("do");
  assert.deepEqual(messages, [[144, 60, 80], [145, 48, 80], [128, 60, 0], [129, 48, 0]]);
});

test("una nota transpuesta fuera del rango MIDI solo se omite en su capa", () => {
  const keyboard = new LiveKeyboard(() => {});
  const messages = [];
  keyboard.midi = (...message) => messages.push(message);
  keyboard.zones = [
    { ...zone(0, 0, 127), plugin: "Piano", octave: -2 },
    { ...zone(1, 0, 90), plugin: "Piano", octave: 2 },
  ];
  keyboard.press("grave", 12, 80);
  keyboard.release("grave");
  assert.deepEqual(messages, [[145, 36, 112], [129, 36, 0]]);
});

test("Touch OFF iguala pulsaciones suaves y fuertes en todas las capas", () => {
  const keyboard = new LiveKeyboard(() => {});
  const messages = [];
  keyboard.midi = (...message) => messages.push(message);
  keyboard.zones = [zone(), { ...zone(1), octave: -1 }].map((z) => ({ ...z, plugin: "Piano" }));
  keyboard.press("midi:suave", 60, 14);
  keyboard.release("midi:suave");
  keyboard.press("midi:fuerte", 60, 127);
  keyboard.release("midi:fuerte");
  keyboard.press("pantalla", 60, 90);
  keyboard.release("pantalla");
  keyboard.press("midi:sin-ataque", 60, 0);
  assert.deepEqual(messages.filter(([status]) => status >= 144), [
    [144, 60, 112], [145, 48, 112],
    [144, 60, 112], [145, 48, 112],
    [144, 60, 112], [145, 48, 112],
  ]);
});

test("las notas pendientes se agrupan sin cruzar órdenes de control", async (t) => {
  const calls = [];
  let finish;
  t.mock.method(globalThis, "fetch", async (_url, { body }) => {
    calls.push(JSON.parse(body));
    if (calls.length === 1) await new Promise((resolve) => { finish = resolve; });
    return new Response("{}");
  });
  const keyboard = new LiveKeyboard(() => {});
  keyboard.id = "session";
  keyboard.midi(144, 60, 80);
  await new Promise(setImmediate);
  keyboard.midi(144, 64, 80);
  await new Promise(setImmediate);
  keyboard.midi(128, 60, 0);
  await new Promise(setImmediate);
  const control = keyboard.send("level", 0, "0.3");
  keyboard.midi(128, 64, 0);
  await new Promise(setImmediate);
  assert.equal(calls.length, 1);
  finish();
  await control;
  await keyboard.queue;
  assert.deepEqual(calls.map(({ accion, valor }) => [accion, valor]), [
    ["midi", "144,60,80"],
    ["midi", "144,64,80;128,60,0"],
    ["level", "0.3"],
    ["midi", "128,64,0"],
  ]);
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
