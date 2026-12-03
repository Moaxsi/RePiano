import test from 'node:test';
import assert from 'node:assert/strict';
import { SoloSaveQueue, restoreSolos, soloState } from './solo-library.js';
import { emptyTake, setReplacementLines, replacementRanges, replacementCue, applyReplacement, replacementNoteCount, replacementDragTime } from './piano-take.js';

const guitar = { id: 79, instrumento: 'guitarra', revisionSolos: 4, solos: [{ id: 'beyond', nombre: 'beyond', cuerdas: [[3]] }] };
test('a stale empty draft cannot hide the saved guitar score; it remains recoverable', () => {
  const loaded = restoreSolos(guitar, { solos: [] });
  assert.deepEqual(loaded.solos, guitar.solos);
  assert.deepEqual(loaded.recovery.solos, []);
});
test('saved solos always open first and pending local edits remain available on demand', () => {
  const data = soloState({ solos: [{ id: 'new' }] }, 'guitarra');
  const snapshot = { pending: true, songId: 79, instrumento: 'guitarra', revision: 4, data };
  assert.deepEqual(restoreSolos(guitar, null, snapshot).solos, guitar.solos);
  assert.deepEqual(restoreSolos(guitar, null, snapshot).recovery, data);
  const conflict = restoreSolos({ ...guitar, revisionSolos: 5 }, null, snapshot);
  assert.deepEqual(conflict.solos, guitar.solos);
  assert.deepEqual(conflict.recovery, data);
});
test('autosave serializes edits made during an in-flight write and advances revisions', async () => {
  let finish;
  const sent = [], snapshots = [];
  const queue = new SoloSaveQueue({ revision: 4, persist: s => snapshots.push(s), status() {}, send: async (data, revision) => {
    sent.push({ data, revision });
    if (sent.length === 1) await new Promise(resolve => { finish = resolve; });
    return { revision: revision + 1 };
  } });
  queue.enqueue({ solos: [1] }); const pending = queue.flush();
  queue.enqueue({ solos: [1, 2] }); finish();
  assert.equal(await pending, 6);
  assert.deepEqual(sent.map(s => s.revision), [4, 5]);
  assert.deepEqual(sent[1].data.solos, [1, 2]);
  assert.equal(snapshots.at(-1).pending, false);
});
test('network failures retain pending edits for retry; conflicts never overwrite a newer revision', async () => {
  let fail = true, sends = 0;
  const data = { solos: [1] };
  const queue = new SoloSaveQueue({ send: async () => { sends++; if (fail) throw new Error('offline'); return { revision: 1 }; }, persist() {}, status() {} });
  queue.enqueue(data); await assert.rejects(queue.flush());
  assert.equal(queue.pending, data); fail = false; assert.equal(await queue.flush(), 1);
  queue.send = async () => { sends++; throw Object.assign(new Error('conflict'), { status: 409 }); };
  queue.enqueue(data); await assert.rejects(queue.flush()); const before = sends;
  await assert.rejects(queue.flush()); assert.equal(sends, before); assert.equal(queue.pending, data);
});
test('moving and pairing lines preserves notes until the replacement is explicitly applied', () => {
  const take = { ...emptyTake, duracion: 10000, notas: [{ tecla: 60, canal: 1, velocidad: 80, inicio: 0, fin: 10000 }] };
  const one = setReplacementLines(take, [3000]); assert.equal(one.notas.length, 1);
  const two = setReplacementLines(one, [3000, 7000]);
  assert.deepEqual(replacementRanges(two), [[3000, 7000]]);
  assert.equal(two.notas, take.notas);
  assert.equal(replacementNoteCount(two), 1);
  assert.deepEqual(applyReplacement(two).notas.map(n => [n.inicio, n.fin]), [[0, 3000], [7000, 10000]]);
  assert.equal(two.duracion, 10000);
  assert.equal(replacementCue(two, 500), '3 · Toca');
  assert.equal(replacementCue(two, 2000), '1 · Toca');
  assert.equal(replacementCue(two, 3000), 'Toca');
  assert.equal(replacementCue(two, 4500), '3 · Fin');
  assert.equal(replacementCue(two, 7000), 'Fin');
});

test('recovery stays available across repeated visits and never adopts another song snapshot', () => {
  const archived = soloState({ solos: [] }, 'guitarra');
  const stored = { ...guitar, soloRecovery: archived };
  assert.deepEqual(restoreSolos(guitar, stored).recovery, archived);
  const wrongSong = { pending:true, songId:80, instrumento:'guitarra', revision:4, data:archived };
  assert.equal(restoreSolos(guitar, null, wrongSong).recovery, null);
  assert.deepEqual(restoreSolos(guitar, null, wrongSong).solos, guitar.solos);
});

test('a single line replaces the tail and playback from a later cursor preserves earlier music', () => {
  const take = { ...emptyTake, duracion:10000, notas:[{ tecla:60, canal:1, velocidad:80, inicio:0, fin:10000 }] };
  const marked = setReplacementLines(take, [3000]);
  assert.equal(marked.notas, take.notas);
  assert.deepEqual(replacementRanges(marked), [[3000,10000]]);
  assert.deepEqual(applyReplacement(marked).notas.map(n => [n.inicio,n.fin]), [[0,3000]]);
  assert.deepEqual(applyReplacement(marked, 5000).notas.map(n => [n.inicio,n.fin]), [[0,5000]]);
  assert.equal(replacementNoteCount(marked, 10000), 0);
  assert.equal(replacementNoteCount(setReplacementLines(take, [10000])), 0);
});
test('line drags use the original grab offset, retain their time when held and follow viewport scrolling', () => {
  const take = { ...emptyTake, duracion:20000, reemplazos:[3007,12000] };
  assert.equal(replacementDragTime(take, 0, 3007, 0, .1), 3007);
  assert.equal(replacementDragTime(take, 0, 3007, 50, .1), 3507);
  assert.equal(replacementDragTime(take, 0, 3007, -50, .1), 2507);
  assert.equal(replacementDragTime(take, 0, 3007, 50, .1, 1000), 4507);
  assert.equal(replacementDragTime(take, 0, 3007, 2000, .1), 11999);
  assert.equal(replacementDragTime(take, 1, 12000, 2000, .1), 20000);
});
