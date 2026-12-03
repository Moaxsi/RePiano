import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMidi, writeMidi } from 'midi-file';
import { exportPianoMidi, importPianoMidi, midiSoloName } from './piano-midi.js';

const event = (type, deltaTime, data = {}) => ({ type, deltaTime, ...data });
const tempo = (deltaTime, microsecondsPerBeat) => event('setTempo', deltaTime, { microsecondsPerBeat });
const note = (type, deltaTime, channel, noteNumber, velocity = 0) => event(type, deltaTime, { channel, noteNumber, velocity });
const pedal = (deltaTime, channel, value) => event('controller', deltaTime, { channel, controllerType: 64, value });
const recorded = (tecla, canal, velocidad, inicio, fin) => ({ tecla, canal, velocidad, inicio, fin });
const file = (header, tracks, options) => Uint8Array.from(writeMidi({ header, tracks }, options)).buffer;

test('MIDI import combines tracks, follows tempo changes and sustain, and retains all pitches and channels', () => {
  const tracks = [
    [tempo(0, 500_000), tempo(480, 1_000_000), event('endOfTrack', 960)],
    [pedal(0, 0, 127), note('noteOn', 0, 0, 0, 90), note('noteOn', 0, 0, 60, 80),
      note('noteOff', 480, 0, 0), note('noteOff', 120, 0, 60), pedal(120, 0, 0), event('endOfTrack', 0)],
    [note('noteOn', 480, 15, 127, 127), note('noteOff', 480, 15, 127), event('endOfTrack', 0)],
  ];
  const take = importPianoMidi(file({ format: 1, ticksPerBeat: 480 }, tracks, { running: true, useByte9ForNoteOff: true }));
  assert.deepEqual(take.notas, [recorded(0, 1, 90, 0, 1000), recorded(60, 1, 80, 0, 1000), recorded(127, 16, 127, 500, 1500)]);
  assert.equal(take.duracion, 2500);
});

test('MIDI export and reimport preserve edits and nested notes on the same pitch and channel', () => {
  const notas = [recorded(48, 1, 81, 350, 1900), recorded(48, 1, 101, 450, 900),
    recorded(48, 1, 52, 900, 1200), recorded(112, 5, 100, 920, 1100)];
  const bytes = exportPianoMidi({ nombre: 'Mi canción', duracion: 2200, notas });
  const midi = parseMidi(bytes);
  assert.equal(midi.header.format, 1);
  assert.equal(new TextDecoder().decode(Uint8Array.from(midi.tracks[0][0].text, ch => ch.charCodeAt(0))), 'Mi canción');
  const imported = importPianoMidi(bytes.buffer);
  assert.deepEqual(imported.notas, notas);
  assert.equal(imported.duracion, 2200);
});

test('MIDI import supports timecode division and rejects incomplete and empty files', () => {
  const buffer = file({ format: 0, framesPerSecond: 25, ticksPerFrame: 40 }, [
    [note('noteOn', 10, 3, 74, 96), note('noteOff', 133, 3, 74), event('endOfTrack', 200)],
  ]);
  assert.deepEqual(importPianoMidi(buffer).notas, [recorded(74, 4, 96, 10, 143)]);
  assert.throws(() => importPianoMidi(buffer.slice(0, -2)), /MIDI válido/);
  assert.throws(() => importPianoMidi(file({ format: 0, ticksPerBeat: 480 }, [[event('endOfTrack', 0)]])), /no contiene notas/);
});

test('imported filenames become editable solo names without collisions', () => {
  assert.equal(midiSoloName('Intro.MIDI', [{ nombre: ' intro ' }, { nombre: 'Intro (2)' }]), 'Intro (3)');
  assert.equal(midiSoloName('x'.repeat(82) + '.mid', [{ nombre: 'x'.repeat(80) }]).length, 80);
});

test('instrument tracks retain their names, programs and distinct channels after download', () => {
  const canales = { 1: { nombre: 'Piano', programa: 0 }, 2: { nombre: 'Guitarra', programa: 25 }, 10: { nombre: 'Percusión' } };
  const notas = [recorded(60, 1, 80, 0, 700), recorded(60, 2, 77, 0, 600), recorded(36, 10, 90, 20, 100)];
  const bytes = exportPianoMidi({ nombre: 'Mezcla', duracion: 1000, notas, canales });
  const midi = parseMidi(bytes);
  assert.equal(midi.tracks.length, 4);
  const imported = importPianoMidi(bytes.buffer);
  assert.deepEqual(imported.notas.toSorted((a, b) => a.canal - b.canal), notas);
  for (const ch of Object.keys(canales)) {
    assert.equal(imported.canales[ch].nombre, canales[ch].nombre);
    assert.equal(imported.canales[ch].programa, canales[ch].programa);
  }
});

test('project downloads preserve pedal events and key release until the performance is edited', () => {
  const original = file({ format: 0, ticksPerBeat: 500 }, [[
    pedal(0, 0, 127), note('noteOn', 0, 0, 60, 80), note('noteOff', 100, 0, 60),
    pedal(180, 0, 0), event('endOfTrack', 0),
  ]]);
  const take = structuredClone(importPianoMidi(original, true));
  assert.deepEqual(exportPianoMidi(take), new Uint8Array(original));
  const edit = { ...take, notas: take.notas.map(n => ({ ...n, tecla: 65 })) };
  assert.deepEqual(importPianoMidi(exportPianoMidi(edit).buffer).notas, edit.notas);
});

test('MIDI download omits disabled notes and channels even when the original file is available', () => {
  const original = file({ format: 0, ticksPerBeat: 500 }, [[
    note('noteOn', 0, 0, 60, 80), note('noteOn', 0, 1, 64, 85), note('noteOn', 0, 2, 67, 90),
    note('noteOff', 100, 0, 60), note('noteOff', 0, 1, 64), note('noteOff', 0, 2, 67), event('endOfTrack', 0),
  ]]);
  const take = importPianoMidi(original, true);
  take.notas[0].desactivada = true;
  take.canales[2] = { nombre: "Canal 2", color: "#ffc056", desactivado: true };
  assert.deepEqual(importPianoMidi(exportPianoMidi(take).buffer).notas, [recorded(67, 3, 90, 0, 100)]);
  delete take.notas[0].desactivada;
  delete take.canales[2].desactivado;
  assert.deepEqual(exportPianoMidi(take), new Uint8Array(original));
});
