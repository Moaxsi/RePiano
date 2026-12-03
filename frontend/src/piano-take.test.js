import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyTake, midiEvent, midiTime, replacePass, trimTake } from './piano-take.js';

test('punch recording preserves crossing notes and the music after the correction', () => {
  const held = { inicio:0, fin:900, tecla:60, velocidad:88, canal:2 };
  const other = { ...held, inicio:1000, fin:1200 };
  const correction = { ...held, inicio:300, fin:400, tecla:64 };
  const old = { ...emptyTake, duracion:1200, notas:[held, other] };
  const result = replacePass(old, 200, 500, [correction]);
  assert.deepEqual(result.notas, [{ ...held, fin:200 }, correction, { ...held, inicio:500 }, other]);
  assert.deepEqual(trimTake(result, 550).notas.at(-1), { ...held, inicio:500, fin:550 });
  assert.deepEqual(old.notas, [held, other]);
});

test('layer channels, pedals, immediate CoreMIDI packets and key release', () => {
  assert.deepEqual(midiEvent([0x91,60,120]), {type:'on',channel:2,pitch:60,velocity:120});
  assert.deepEqual(midiEvent([0x92,60,0]), {type:'off',channel:3,pitch:60});
  assert.deepEqual(midiEvent([0xb2,64,127]), {type:'pedal',channel:3,down:true});
  assert.equal(midiEvent([0xf8]), null);
  assert.deepEqual([0,1,2010,2007,9e9].map(t=>midiTime(t,2010)),[2010,2010,2010,2007,2010]);
});

test('moving piano groups preserves timing, channels, velocities and unselected notes', async () => {
  const { movePianoNotes } = await import('./piano-take.js');
  const a = { inicio:100, fin:101, tecla:60, canal:1, velocidad:90 };
  const b = { inicio:400, fin:900, tecla:64, canal:2, velocidad:70 };
  const untouched = { ...a, tecla:67 };
  const take = { ...emptyTake, duracion:1000, notas:[a, untouched, b] };
  const moved = movePianoNotes(take, [a, b], 1000, 12);
  assert.deepEqual(moved.selection, [{ ...a, inicio:1100, fin:1101, tecla:72 }, { ...b, inicio:1400, fin:1900, tecla:76 }]);
  assert.equal(moved.take.notas[0], untouched);
  assert.equal(moved.take.duracion, 1900);
  assert.equal(take.notas[0], a);
  assert.deepEqual(movePianoNotes(take, [a, b], -1000, 100).selection,
    [{ ...a, inicio:0, fin:1, tecla:123 }, { ...b, inicio:300, fin:800, tecla:127 }]);
  assert.equal(movePianoNotes(take, [a], 0, 0).take, take);
  const limit = { ...a, inicio:3_599_990, fin:3_600_000 };
  const capped = movePianoNotes({ ...take, notas:[limit] }, [limit], 1000, -100);
  assert.equal(capped.selection[0].fin, 3_600_000);
  assert.equal(capped.selection[0].tecla, 0);
});

test('deleting exact piano selections keeps simultaneous notes on other channels', async () => {
  const { deletePianoNotes } = await import('./piano-take.js');
  const a = { inicio:100, fin:200, tecla:60, canal:1, velocidad:90 }, b = { ...a, canal:2 };
  const take = { ...emptyTake, duracion:200, notas:[a, b] };
  assert.deepEqual(deletePianoNotes(take, [a]).notas, [b]);
  assert.equal(deletePianoNotes(take, []).notas, take.notas);
  assert.equal(take.notas.length, 2);
});

test('octave ranges preserve the full keyboard and clamp the last starting octave', async () => {
  const { pianoRange } = await import('./piano-take.js');
  assert.deepEqual(pianoRange('full'), { low:21, high:108 });
  assert.deepEqual(pianoRange(1, 3), { low:48, high:59 });
  assert.deepEqual(pianoRange(7, 9), { low:36, high:119 });
  assert.deepEqual(pianoRange(1, 0), { low:12, high:23 });
});
