import test from 'node:test';
import assert from 'node:assert/strict';
import { createSolo, duplicateSolo, insertSoloReference, renameSoloReferences, soloNameError } from './guitar-solos.js';
import { parseLyrics } from './lyrics.js';
import { continueTabLine, fitTabLines, referenceSolo, resizeSoloSection, scoreSections, soloEvents } from './guitar-solos.js';

// Saved solos from the previous default have twelve columns and no explicit grid.
function legacySolo(solos) {
  const solo = createSolo(solos);
  delete solo.pulsos;
  delete solo.divisiones;
  return { ...solo, cuerdas: Array.from({ length: 6 }, () => Array(12).fill(null)) };
}

test('continuation creates a complete independent TAB line with all measure bars', () => {
  const original = { ...referenceSolo(legacySolo([])), anchos: [50], barras: [4,8,12,16,20] };
  const next = continueTabLine(original);
  assert.deepEqual(next.saltos, [6]);
  assert.deepEqual(next.anchos, [50, 100]);
  assert.deepEqual(scoreSections(next).map(section => section.count), [24, 40]);
  assert.deepEqual(next.barras, [4,8,12,16,20,24,28,32,36,40,44,48,52,56,60]);
  assert.deepEqual(next.cuerdas.map(row => row.slice(0,24)), original.cuerdas);
  assert.ok(next.cuerdas.every(row => row.slice(24).every(note => note === null)));
  assert.deepEqual(resizeSoloSection(next, 1, 50).anchos, [50, 50]);
  assert.deepEqual(original.anchos, [50]);
});

test('overcrowded saved TABs split into readable lines without changing notes or timing', () => {
  const original = { ...createSolo([]), divisiones: Array(80).fill(2),
    cuerdas: Array.from({length: 6}, () => Array.from({length: 160}, (_, i) => i % 5 === 0 ? 12 : null)),
    barras: Array.from({length:39}, (_, i) => (i+1)*4), anchos: [100], vibratos: [{inicio:38, fin:43}] };
  const next = fitTabLines(original);
  assert.deepEqual(scoreSections(next).map(section => section.count), [40,40,40,40]);
  assert.deepEqual(next.saltos, [5,10,15]);
  assert.deepEqual(next.cuerdas, original.cuerdas);
  assert.deepEqual(soloEvents(next), soloEvents(original));
  assert.deepEqual(fitTabLines(next), next);
  assert.deepEqual(scoreSections(continueTabLine(next)).map(section => section.count), [40,40,40,40,40]);
});

test('duplicates notes and capo independently with a unique name and identity', () => {
  const original = { ...legacySolo([]), nombre: 'beyond', capotraste: 5 };
  original.cuerdas[0][0] = 12;
  const copy = duplicateSolo(original, [original, { nombre: 'beyond 2' }]);
  assert.equal(copy.nombre, 'beyond 3');
  assert.equal(copy.capotraste, 5);
  assert.notEqual(copy.id, original.id);
  assert.deepEqual(copy.cuerdas, original.cuerdas);
  copy.cuerdas[0][0] = 7;
  assert.equal(original.cuerdas[0][0], 12);
});

test('creates full TAB lines with ten 4/4 measures and four positions per measure', () => {
  const first = createSolo([]);
  const second = createSolo([first]);
  assert.equal(first.pulsos, 4);
  assert.deepEqual(first.divisiones, Array(40).fill(1));
  assert.equal(scoreSections(first).length, 1);
  assert.equal(first.nombre, 'solo');
  assert.equal(second.nombre, 'solo2');
  assert.notEqual(first.id, second.id);
  assert.deepEqual(first.cuerdas.map(row => row.length), [40, 40, 40, 40, 40, 40]);
  first.cuerdas[0][0] = 0;
  first.cuerdas[5][3] = 24;
  assert.equal(first.cuerdas[1][0], null);
  assert.equal(second.cuerdas[0][0], null);
  assert.equal(createSolo([{ nombre: 'SOLO' }, { nombre: 'solo2' }]).nombre, 'solo3');
});

test('solo references become blocks while chords, text and repeated fragments keep their order', () => {
  const first = legacySolo([]), second = legacySolo([first]);
  const lines = parseLyrics('[Intro]\n[D]voz [SOLO] más [Em]voz\n[solo2]\n\n[solo]', [first, second]);
  assert.equal(lines[0].words[0].parts[0].chord, 'Intro');
  assert.equal(lines[1].words[0].parts[0].chord, 'D');
  assert.equal(lines[2].solo, first);
  assert.equal(lines[3].words.flatMap(word => word.parts || []).at(-1).chord, 'Em');
  assert.equal(lines[4].solo, second);
  assert.equal(lines[5].words.length, 0);
  assert.equal(lines[6].solo, first);
  assert.equal(parseLyrics('[solo]')[0].words[0].parts[0].chord, 'solo');
  assert.deepEqual(parseLyrics('[solo][solo2]', [first, second]), [{ solo: first }, { solo: second }]);
});

test('renaming updates exact references without touching chords, text or other solos', () => {
  assert.equal(renameSoloReferences('[Solo] [solo2] [D] solo [ SOLO ]', 'solo', 'Puente'), '[Puente] [solo2] [D] solo [Puente]');
  assert.ok(soloNameError('  ', [], 0));
  assert.ok(soloNameError('[solo]', [], 0));
  assert.ok(soloNameError('a\nb', [], 0));
  assert.ok(soloNameError('SOLO', [{ nombre: 'solo' }], 1));
  assert.equal(soloNameError('solo', [{ nombre: 'solo' }], 0), '');
});

test('inserts at the lyric selection with separate lines and a cursor ready to continue', () => {
  assert.deepEqual(insertSoloReference('', 'solo'), { value: '[solo]\n', cursor: 7 });
  assert.equal(insertSoloReference('Verso\nCoro', 'solo').value, 'Verso\nCoro\n[solo]\n');
  assert.deepEqual(insertSoloReference('Verso\nCoro', 'solo', 6, 6), { value: 'Verso\n[solo]\nCoro', cursor: 13 });
  assert.equal(insertSoloReference('Verso\ntexto\nCoro', 'solo', 6, 12).value, 'Verso\n[solo]\nCoro');
});

test('score clocks follow BPM independently of moved pulse boundaries', async () => {
  const { soloScore, scoreColumns, moveBeatBoundary, resizeBeat } = await import('./guitar-solos.js');
  const original = { ...soloScore(legacySolo([])), tempo: 44 };
  original.cuerdas[0][5] = 7;
  const moved = moveBeatBoundary(original, 1, 1);
  assert.deepEqual(moved.divisiones, [4,2,3,3]);
  assert.equal(moved.cuerdas[0][5], 7);
  assert.equal(scoreColumns(moved)[4].time, 60 / 44);
  assert.equal(scoreColumns(moved)[6].time, 120 / 44);
  assert.deepEqual(moveBeatBoundary(original, 1, 100).divisiones, [5,1,3,3]);
  assert.deepEqual(moveBeatBoundary(original, 1, -100).divisiones, [1,5,3,3]);
  const enlarged = resizeBeat(original, 0, 5);
  assert.equal(enlarged.cuerdas[0][7], 7);
  assert.equal(scoreColumns(enlarged)[5].time, 60 / 44);
  assert.deepEqual(resizeBeat(enlarged, 0, 3).cuerdas, original.cuerdas);
  assert.deepEqual(original.divisiones, [3,3,3,3]);
});

test('continuation retains the same reference and appends complete measures', async () => {
  const { continueSolo, soloEvents, soloScore } = await import('./guitar-solos.js');
  const original = { ...soloScore(legacySolo([])), nombre: 'beyond', capotraste: 3, tempo: 60 };
  original.cuerdas[0][0] = 7;
  const next = continueSolo(original);
  next.cuerdas[5][12] = 0;
  assert.equal(next.id, original.id);
  assert.equal(next.nombre, 'beyond');
  assert.equal(next.cuerdas[0].length, 24);
  assert.equal(original.cuerdas[0].length, 12);
  assert.deepEqual(soloEvents(next).map(n => [n.midi,n.time]), [[74,0],[43,4]]);
  assert.equal(parseLyrics('[beyond]', [next])[0].solo.cuerdas[0].length, 24);
});

test('rests stay silent, stacked notes play together and strings sustain independently', async () => {
  const { soloEvents, soloScore, resizeBeat } = await import('./guitar-solos.js');
  const solo = { ...soloScore(legacySolo([])), tempo: 120, vibratos: [{ inicio: 0, fin: 2 }] };
  solo.cuerdas[0][0] = 0; solo.cuerdas[5][0] = 0; solo.cuerdas[0][3] = 2;
  const events = soloEvents(solo);
  assert.equal(events.length, 3);
  assert.deepEqual(events.map(n => n.time), [0,0,.5]);
  assert.equal(events[0].duration, .5);
  assert.equal(events[1].duration, 2);
  assert.equal(events[0].vibrato, true);
  assert.equal(events[2].vibrato, false);
  solo.cuerdas[0][2] = 9;
  assert.deepEqual(resizeBeat(solo,0,2),solo);
});

test('vibrato starts when the cursor reaches a marked range, including sustained strings', async () => {
  const { soloEvents, soloScore } = await import('./guitar-solos.js');
  const solo = { ...soloScore(legacySolo([])), tempo: 60, vibratos: [{ inicio: 3, fin: 5 }] };
  solo.cuerdas[0][0] = 7;
  const note = soloEvents(solo)[0];
  assert.equal(note.time, 0);
  assert.equal(note.duration, 4);
  assert.equal(note.modulation[0].start, 1);
  assert.ok(Math.abs(note.modulation[0].end - 2) < 1e-10);
});

test('inserting and removing positions keeps vibrato attached to the same notes', async () => {
  const { soloScore, resizeBeat } = await import('./guitar-solos.js');
  const solo = { ...soloScore(legacySolo([])), vibratos: [{ inicio: 3, fin: 5 }] };
  solo.cuerdas[0][3] = 7;
  const next = resizeBeat(solo, 0, 5);
  assert.equal(next.cuerdas[0][5], 7);
  assert.deepEqual(next.vibratos, [{ inicio: 5, fin: 7 }]);
  assert.deepEqual(resizeBeat(next,0,3).vibratos, solo.vibratos);
});

test('measure numbers continue across explicit lines without changing tempo or identity', async () => {
  const { referenceSolo, removeMeasure, addMeasure, scoreRows } = await import('./guitar-solos.js');
  const example = referenceSolo(legacySolo([]));
  const five = removeMeasure(example, 5);
  const next = addMeasure(five, true);
  assert.deepEqual(next.saltos, [5]);
  assert.deepEqual(scoreRows(next, 96).map(row => row.measures.map(m => m.index + 1)), [[1,2,3,4,5],[6]]);
  assert.equal(next.id, example.id);
  assert.equal(next.tempo, example.tempo);
  assert.deepEqual(scoreRows(addMeasure(next), 96).map(row => row.measures.map(m => m.index + 1)), [[1,2,3,4,5],[6,7]]);
});

test('removing a measure shifts notes, vibrato and explicit breaks together', async () => {
  const { referenceSolo, removeMeasure } = await import('./guitar-solos.js');
  const example = { ...referenceSolo(legacySolo([])), saltos: [5] };
  const next = removeMeasure(example, 1);
  assert.equal(next.cuerdas[0][10], 7);
  assert.deepEqual(next.vibratos, [{ inicio: 10, fin: 11 }]);
  assert.deepEqual(next.saltos, [4]);
  assert.equal(next.cuerdas[0].length, 20);
  assert.equal(example.cuerdas[0].length, 24);
});

test('the supplied reference keeps all sixteen visible notes and its partial sixth measure', async () => {
  const { referenceSolo, soloEvents, scoreRows } = await import('./guitar-solos.js');
  const score = referenceSolo({ ...legacySolo([]), capotraste: 3, tempo: 80 });
  assert.equal(soloEvents(score).length, 16);
  assert.deepEqual(soloEvents(score).map(n => [Math.floor(n.column / 4) + 1, n.string + 1, n.midi - [64,59,55,50,45,40][n.string] - 3]),
    [[1,4,2],[1,2,0],[1,1,3],[2,2,0],[2,3,0],[2,1,3],[2,2,0],[3,2,0],[3,1,3],[4,6,0],[4,1,7],[5,2,0],[5,3,0],[5,1,7],[5,2,0],[6,3,0]]);
  assert.deepEqual(scoreRows(score, 32).map(row => row.measures.map(m => m.index + 1)), [[1,2,3,4,5,6]]);
  assert.ok(scoreRows(score, 8).every(row => row.count <= 8));
  assert.ok(scoreRows(legacySolo([]), 8).every(row => row.count <= 8));
});

test('moving and removing bar lines preserves every note and its audio timing', async () => {
  const { referenceSolo, resizeMeasureBoundary, soloEvents, removeBar, barColumns } = await import('./guitar-solos.js');
  const score = referenceSolo(legacySolo([]));
  const next = resizeMeasureBoundary(score, 1, 2);
  assert.deepEqual(next.cuerdas, score.cuerdas);
  assert.deepEqual(next.divisiones, score.divisiones);
  assert.equal(barColumns(next)[0], 6);
  assert.deepEqual(soloEvents(next), soloEvents(score));
  const removed = removeBar(next, 6);
  assert.equal(barColumns(removed).includes(6), false);
  assert.deepEqual(soloEvents(removed), soloEvents(score));
  assert.equal(barColumns(resizeMeasureBoundary(score, 1, 999))[0], 7);
});

test('80 BPM uses 750 ms quarter notes, 375 ms eighths and 187.5 ms sixteenths', async () => {
  const { soloScore, scoreColumns } = await import('./guitar-solos.js');
  const score = { ...soloScore(legacySolo([])), tempo: 80, divisiones: [2,4,2,4] };
  const columns = scoreColumns(score);
  assert.equal(columns[1].time, .375);
  assert.equal(columns[2].time, .75);
  assert.equal(columns[3].time, .9375);
  assert.equal(columns.at(-1).time + columns.at(-1).duration, 3);
});

test('rhythmic value changes preserve frets while correcting playback speed', async () => {
  const { setSoloGrid, referenceSolo, soloEvents, scoreColumns } = await import('./guitar-solos.js');
  const original = referenceSolo(legacySolo([]));
  const eighths = setSoloGrid(original, 2);
  assert.deepEqual(eighths.cuerdas, original.cuerdas);
  assert.equal(scoreColumns(eighths)[1].time, .375);
  assert.equal(soloEvents(eighths).at(-1).time, 7.5);
  assert.equal(eighths.divisiones.length, 12);
});

test('adding a bar changes only annotations and keeps ordered unique boundaries', async () => {
  const { referenceSolo, addBar, barColumns, soloEvents } = await import('./guitar-solos.js');
  const original = referenceSolo(legacySolo([]));
  const next = addBar(original, 5);
  assert.deepEqual(barColumns(next), [4, 5, 8, 12, 16, 20]);
  assert.deepEqual(barColumns(addBar(next, 5)), barColumns(next));
  assert.equal(addBar(original, 0), original);
  assert.equal(addBar(original, 24), original);
  assert.deepEqual(soloEvents(next), soloEvents(original));
});

test('sparse selection moves overwrite destinations and preserve all other notes and bars', async () => {
  const { soloScore, moveSelectedNotes } = await import('./guitar-solos.js');
  const original = { ...soloScore(legacySolo([])), barras: [3, 7] };
  original.cuerdas[0][1] = 3; original.cuerdas[0][2] = 5;
  original.cuerdas[0][3] = 9; original.cuerdas[1][4] = 7;
  const selection = [{ string: 0, column: 1 }, { string: 0, column: 2 }];
  const { score, selection: moved } = moveSelectedNotes(original, selection, 1);
  assert.deepEqual(score.cuerdas[0].slice(0, 5), [null, null, 3, 5, null]);
  assert.equal(score.cuerdas[1][4], 7);
  assert.deepEqual(score.barras, original.barras);
  assert.deepEqual(score.divisiones, original.divisiones);
  assert.deepEqual(moved, [{ string: 0, column: 2 }, { string: 0, column: 3 }]);
  assert.equal(original.cuerdas[0][3], 9);
  const left = moveSelectedNotes(score, moved, -1).score;
  assert.deepEqual(left.cuerdas[0].slice(0, 4), [null, 3, 5, null]);
});

test('selected groups clamp together at grid edges and can change strings', async () => {
  const { soloScore, moveSelectedNotes } = await import('./guitar-solos.js');
  const original = soloScore(legacySolo([]));
  original.cuerdas[0][1] = 0; original.cuerdas[1][3] = 24;
  const selected = [{ string: 0, column: 1 }, { string: 1, column: 3 }];
  const { score, selection } = moveSelectedNotes(original, selected, 999, 999);
  assert.equal(score.cuerdas[4][9], 0); assert.equal(score.cuerdas[5][11], 24);
  assert.deepEqual(selection, [{ string: 4, column: 9 }, { string: 5, column: 11 }]);
  assert.equal(moveSelectedNotes(original, selected, 0, -1).score, original);
});

test('moving a bar with chords shifts the full suffix and extends without losing tail notes', async () => {
  const { referenceSolo, moveBarWithNotes, barColumns } = await import('./guitar-solos.js');
  const original = { ...referenceSolo(legacySolo([])), vibratos: [{ inicio: 16, fin: 18 }] };
  original.cuerdas[5][23] = 12;
  const next = moveBarWithNotes(original, 16, 3);
  assert.deepEqual(barColumns(next), [4, 8, 12, 19, 23]);
  assert.equal(next.cuerdas[5][26], 12);
  assert.equal(next.cuerdas[0][21], 7);
  assert.deepEqual(next.vibratos, [{ inicio: 19, fin: 21 }]);
  assert.deepEqual(next.cuerdas.map(row => row.slice(0, 16)), original.cuerdas.map(row => row.slice(0, 16)));
  assert.equal(next.divisiones.reduce((a, b) => a + b, 0), next.cuerdas[0].length);
  assert.equal(next.divisiones.length % next.pulsos, 0);
  assert.equal(original.cuerdas[5].length, 24);
});

test('moving a suffix left cannot collide with earlier notes or cross an earlier bar', async () => {
  const { referenceSolo, moveBarWithNotes, barColumns, MAX_SOLO_BEATS } = await import('./guitar-solos.js');
  const original = referenceSolo(legacySolo([]));
  const next = moveBarWithNotes(original, 16, -999);
  assert.equal(barColumns(next)[3], 15);
  assert.equal(next.cuerdas[0][14], 7);
  assert.equal(next.cuerdas[1][15], 0);
  const full = { ...original, divisiones: Array(MAX_SOLO_BEATS).fill(1), cuerdas: original.cuerdas.map(row => [...row, ...Array(MAX_SOLO_BEATS - row.length).fill(null)]) };
  assert.deepEqual(moveBarWithNotes(full, 16, 1), full);
});

test('leftward suffix moves keep crossing vibrato ranges valid', async () => {
  const { soloScore, moveBarWithNotes } = await import('./guitar-solos.js');
  const score = { ...soloScore(legacySolo([])), barras: [2, 8], vibratos: [{ inicio: 6, fin: 8 }] };
  const next = moveBarWithNotes(score, 8, -5);
  assert.ok(next.vibratos[0].inicio <= next.vibratos[0].fin);
  assert.ok(next.vibratos[0].inicio >= 0);
  assert.ok(next.vibratos[0].fin < next.cuerdas[0].length);
});


test('copy snapshots sparse notes including zero and pastes exact offsets over occupied destinations', async () => {
  const { soloScore, copySelectedNotes, pasteSelectedNotes } = await import('./guitar-solos.js');
  const original = { ...soloScore(legacySolo([])), barras: [4, 8] };
  original.cuerdas[1][2] = 0; original.cuerdas[2][5] = 12;
  original.cuerdas[3][6] = 9; original.cuerdas[4][9] = 8;
  original.cuerdas[3][7] = 24;
  const notes = copySelectedNotes(original, [{ string: 1, column: 2 }, { string: 2, column: 5 }, { string: 1, column: 2 }, { string: 0, column: 0 }]);
  assert.deepEqual(notes, [{ string: 0, column: 0, fret: 0 }, { string: 1, column: 3, fret: 12 }]);
  original.cuerdas[1][2] = 3;
  const result = pasteSelectedNotes(original, notes, { string: 3, column: 6 });
  assert.equal(result.score.cuerdas[3][6], 0);
  assert.equal(result.score.cuerdas[4][9], 12);
  assert.equal(result.score.cuerdas[3][7], 24);
  assert.equal(result.score.cuerdas[1][2], 3);
  assert.equal(original.cuerdas[3][6], 9);
  assert.deepEqual(result.score.barras, original.barras);
  assert.deepEqual(result.score.divisiones, original.divisiones);
  assert.deepEqual(result.selection, [{ string: 3, column: 6 }, { string: 4, column: 9 }]);
});

test('paste refuses a partial group at any edge without changing the score or clipboard', async () => {
  const { soloScore, copySelectedNotes, pasteSelectedNotes } = await import('./guitar-solos.js');
  const score = soloScore(legacySolo([]));
  score.cuerdas[0][0] = 7; score.cuerdas[1][3] = 0;
  const notes = copySelectedNotes(score, [{ string: 0, column: 0 }, { string: 1, column: 3 }]);
  for (const target of [{ string: 5, column: 0 }, { string: 0, column: 9 }, { string: -1, column: 0 }, { string: 0, column: -1 }]) {
    assert.equal(pasteSelectedNotes(score, notes, target).score, score);
  }
  assert.equal(pasteSelectedNotes(score, [], { string: 0, column: 0 }).score, score);
  const first = pasteSelectedNotes(score, notes, { string: 4, column: 8 });
  assert.equal(first.score.cuerdas[5][11], 0);
  const second = pasteSelectedNotes(first.score, notes, { string: 2, column: 4 });
  assert.equal(second.score.cuerdas[3][7], 0);
  assert.equal(second.score.cuerdas[5][11], 0);
});

test('paste replaces every selected destination atomically and failed paste leaves it intact', async () => {
  const { soloScore, pasteSelectedNotes, deleteSelectedNotes } = await import('./guitar-solos.js');
  const score = soloScore(legacySolo([])); score.cuerdas[0][1] = 9; score.cuerdas[2][3] = 8; score.cuerdas[5][8] = 4;
  const selected = [{ string: 0, column: 1 }, { string: 2, column: 3 }];
  const notes = [{ string: 0, column: 0, fret: 0 }, { string: 1, column: 2, fret: 12 }];
  const result = pasteSelectedNotes(score, notes, selected[0], selected).score;
  assert.equal(result.cuerdas[0][1], 0); assert.equal(result.cuerdas[1][3], 12);
  assert.equal(result.cuerdas[2][3], null); assert.equal(result.cuerdas[5][8], 4);
  assert.equal(pasteSelectedNotes(score, notes, { string: 5, column: 11 }, selected).score, score);
  const deleted = deleteSelectedNotes(score, selected);
  assert.equal(deleted.cuerdas[0][1], null); assert.equal(deleted.cuerdas[2][3], null);
  assert.equal(score.cuerdas[0][1], 9); assert.equal(deleted.cuerdas[5][8], 4);
});

test('reordering unequal sections moves complete beat grids, notes, widths, bars and crossing vibratos', async () => {
  const { soloScore, addMeasure, moveSoloSection, scoreSections, barColumns } = await import('./guitar-solos.js');
  let score = soloScore(legacySolo([]));
  score = addMeasure(addMeasure(score), true);
  score = { ...score, anchos: [80, 45], barras: [5, 12, 24, 30], vibratos: [{ inicio: 22, fin: 26 }] };
  score.cuerdas[0][0] = 3; score.cuerdas[5][25] = 0;
  const next = moveSoloSection(score, 1, 0);
  assert.deepEqual(next.saltos, [1]); assert.deepEqual(next.anchos, [45, 80]);
  assert.equal(next.cuerdas[5][1], 0); assert.equal(next.cuerdas[0][12], 3);
  assert.deepEqual(barColumns(next), [6, 12, 17, 24]);
  assert.deepEqual(next.vibratos, [{ inicio: 0, fin: 2 }, { inicio: 34, fin: 35 }]);
  assert.deepEqual(scoreSections(next).map(s => s.count), [12, 24]);
  const back = moveSoloSection(next, 0, 1);
  assert.deepEqual(back.cuerdas, score.cuerdas); assert.deepEqual(back.divisiones, score.divisiones);
  assert.equal(score.cuerdas[0][0], 3);
});

test('deleting sections preserves the survivors and last-section removal keeps a valid empty score', async () => {
  const { soloScore, addMeasure, removeSoloSection, scoreSections } = await import('./guitar-solos.js');
  let score = addMeasure(addMeasure(soloScore(legacySolo([])), true), true);
  score = { ...score, anchos: [100, 60, 40], vibratos: [{ inicio: 25, fin: 27 }] };
  score.cuerdas[0][0] = 3; score.cuerdas[2][14] = 12; score.cuerdas[5][26] = 0;
  const next = removeSoloSection(score, 1);
  assert.deepEqual(next.saltos, [1]); assert.deepEqual(next.anchos, [100, 40]);
  assert.equal(next.cuerdas[5][14], 0); assert.equal(next.cuerdas[2][14], null);
  assert.deepEqual(next.vibratos, [{ inicio: 13, fin: 15 }]);
  const empty = removeSoloSection(removeSoloSection(next, 0), 0);
  assert.equal(scoreSections(empty).length, 1); assert.equal(empty.id, score.id);
  assert.ok(empty.cuerdas.every(row => row.length === 12 && row.every(n => n === null)));
  assert.deepEqual(empty.saltos, []); assert.deepEqual(empty.vibratos, []);
});

test('section width changes only layout, wraps within the available width and duplicates independently', async () => {
  const { soloScore, addMeasure, resizeSoloSection, scoreRows, soloEvents } = await import('./guitar-solos.js');
  const score = addMeasure(addMeasure(soloScore(legacySolo([]))), true); score.cuerdas[0][2] = 7;
  const next = resizeSoloSection(score, 0, 30);
  assert.deepEqual(next.cuerdas, score.cuerdas); assert.deepEqual(soloEvents(next), soloEvents(score));
  assert.deepEqual(next.anchos, [30, null]);
  assert.ok(scoreRows(next, 40).filter(row => row.start < 24).every(row => row.count <= 10));
  const copy = duplicateSolo(next, [next]); copy.anchos[0] = 80;
  assert.equal(next.anchos[0], 30);
  assert.deepEqual(resizeSoloSection(next, 1, 999).anchos, [30, 100]);
});

test('6/8 groups six eighths into two dotted-quarter pulses and an explicit rest damps the string', async () => {
  const { changeMeter, setSoloGrid, scoreMeasures, scoreColumns } = await import('./guitar-solos.js');
  const score = setSoloGrid(changeMeter(legacySolo([]), '6/8'), 3);
  score.tempo = 60;
  score.cuerdas[0][0] = 0;
  score.cuerdas[1][0] = 3;
  score.cuerdas[0][2] = -1;
  assert.equal(scoreMeasures(score)[0].count, 6);
  assert.equal(scoreColumns(score)[6].time, 2);
  const events = soloEvents(score);
  assert.equal(events.length, 2);
  assert.equal(events[0].duration, 2 / 3);
  assert.ok(events[1].duration > events[0].duration);
});
