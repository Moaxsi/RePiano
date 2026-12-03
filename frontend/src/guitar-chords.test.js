import test from 'node:test';
import assert from 'node:assert/strict';
import { guitarNotes, guitarBarres, detectGuitarChords, GUITAR_SHAPES, firstVisibleFret, OPEN_STRINGS, toggleGuitarFret, toggleGuitarMute } from './guitar-chords.js';

test('standard tuning keeps muted strings out and preserves unisons on separate strings', () => {
  assert.deepEqual(guitarNotes([0,2,2,1,0,0]), [40,47,52,56,59,64]);
  assert.deepEqual(guitarNotes([-1,-1,-1,-1,-1,-1]), []);
  assert.deepEqual(guitarNotes([-1,-1,-1,9,5,0]), [64,64,64]);
  assert.deepEqual(detectGuitarChords([-1,-1,-1,-1,-1,-1]), []);
});

test('the pictured Bb position offers a simple name and retains the full reading', () => {
  const strings = [0,1,3,3,3,1];
  const before = [...strings], notes = guitarNotes(strings);
  const matches = detectGuitarChords(strings);
  assert.equal(matches[0].label, 'Bb');
  assert.deepEqual(matches[0].extraNotes, ['E']);
  assert.ok(matches.some(c => c.label === 'A#'));
  assert.ok(matches.some(c => c.label === 'Bbadd#11/E' && !c.extraNotes));
  assert.deepEqual(strings, before);
  assert.deepEqual(guitarNotes(strings), notes);
  assert.equal(detectGuitarChords([-1,1,3,3,3,1])[0].label, 'Bb');
  assert.equal(detectGuitarChords([-1,1,3,3,3,1])[0].extraNotes, undefined);
});

test('simple names with extra open bass strings apply to other roots', () => {
  for (const [strings, label] of [[[0,4,6,6,6,4], 'Db'], [[0,6,8,8,8,6], 'Eb'], [[0,11,13,13,13,11], 'Ab']]) {
    assert.equal(detectGuitarChords(strings)[0].label, label);
  }
  assert.equal(detectGuitarChords([0,3,5,5,5,3])[0].label, 'C/E');
  for (const label of ['Bb', 'A#', 'Db', 'C#', 'Eb', 'D#', 'Ab', 'G#', 'Gb', 'F#']) {
    assert.ok(GUITAR_SHAPES.some(shape => shape.name === label), label);
  }
});

test('all curated open and movable voicings identify their intended chord', () => {
  for (const shape of GUITAR_SHAPES) assert.ok(detectGuitarChords(shape.strings).some(c => c.label === shape.name), `${shape.name}: ${shape.strings}`);
});

test('capo preserves position names and inversions while sounding pitches transpose', () => {
  const shapes = [[[-1,0,2,2,2,0], 'A'], [[0,2,2,1,0,0], 'E'], [[1,3,3,2,1,1], 'F']];
  for (const [strings, original] of shapes) {
    assert.equal(detectGuitarChords(strings)[0].label, original);
    for (const capo of [2,3,7,12]) {
      assert.equal(detectGuitarChords(strings, capo)[0].label, original);
      assert.deepEqual(guitarNotes(strings, capo), guitarNotes(strings).map(n => n + capo));
    }
  }
  assert.ok(detectGuitarChords([2,-1,0,2,3,2], 3).some(c => c.label === 'D/F#'));
});

test('barres connect endpoints across higher frets in F and Bm, preserving separate fingers', () => {
  assert.deepEqual(guitarBarres([-1,0,2,2,2,0]), []);
  assert.deepEqual(guitarBarres([1,3,3,2,1,1]), [{ fret: 1, from: 0, to: 5 }]);
  assert.deepEqual(guitarBarres([-1,2,4,4,3,2]), [{ fret: 2, from: 1, to: 5 }]);
  assert.deepEqual(guitarBarres([0,2,2,2,2,0]), [{ fret: 2, from: 1, to: 4 }]);
  assert.deepEqual(guitarBarres([1,3,1,2,1,1]), [{ fret: 1, from: 0, to: 5 }]);
  assert.deepEqual(guitarBarres([2,2,2,2,2,2]), [{ fret: 2, from: 0, to: 5 }]);
  assert.deepEqual(guitarBarres([1,1,0,1,1,1]), []);
  assert.deepEqual(guitarBarres([1,1,-1,1,1,1]), []);
  assert.deepEqual(guitarBarres([0,2,2,1,0,0]), []);
});

test('breaking a barre restores separate points without changing other strings', () => {
  const bm = [-1,2,4,4,3,2];
  const disconnected = toggleGuitarFret(bm, 5, 2);
  assert.deepEqual(disconnected, [-1,2,4,4,3,0]);
  assert.deepEqual(guitarBarres(disconnected), []);
  assert.deepEqual(guitarBarres(toggleGuitarFret(disconnected, 5, 2)), [{ fret: 2, from: 1, to: 5 }]);
  assert.deepEqual(guitarBarres([2,4,0,4,3,2]), []);
  assert.deepEqual(guitarBarres([2,4,-1,4,3,2]), []);
  assert.deepEqual(guitarBarres([2,4,1,4,3,2]), []);
});

test('strings start open, removing points restores open strings, and muting is explicit', () => {
  assert.deepEqual(OPEN_STRINGS, [0,0,0,0,0,0]);
  const selected = toggleGuitarFret(OPEN_STRINGS, 2, 2);
  assert.deepEqual(selected, [0,0,2,0,0,0]);
  assert.deepEqual(toggleGuitarFret(selected, 2, 2), OPEN_STRINGS);
  assert.deepEqual(toggleGuitarMute(selected, 2), [0,0,-1,0,0,0]);
  assert.deepEqual(toggleGuitarMute([0,0,-1,0,0,0], 2), OPEN_STRINGS);
  assert.deepEqual(toggleGuitarFret([0,0,-1,0,0,0], 2, 3), [0,0,3,0,0,0]);
});

test('guitar shell voicings are marked as missing the fifth and ambiguity stays selectable', () => {
  assert.ok(detectGuitarChords([-1,3,2,3,1,0]).some(c => c.label === 'C7' && c.omittedFifth));
  const matches = detectGuitarChords([-1,3,2,2,1,0]);
  assert.ok(matches.some(c => c.label === 'C6' && c.omittedFifth));
  assert.ok(matches.some(c => c.label === 'Am/C'));
  assert.equal(firstVisibleFret([8,10,10,9,8,8]), 8);
  assert.equal(firstVisibleFret([0,2,2,1,0,0]), 1);
});
