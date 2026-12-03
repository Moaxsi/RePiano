import test from 'node:test';
import assert from 'node:assert/strict';
import { PianoSession } from './piano-session.js';
import { emptyTake, movePianoNotes, deletePianoNotes } from './piano-take.js';

function setup(t, take = emptyTake) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const intervals = new Map(); let id = 0;
  t.mock.method(globalThis, 'setInterval', fn => { intervals.set(++id, fn); return id; });
  t.mock.method(globalThis, 'clearInterval', key => intervals.delete(key));
  const session = new PianoSession(take);
  session.audio = () => {};
  return { session, intervals, clock: value => { now = value; } };
}

test('optional 1, 2, 3 preparation records only after the countdown and can be cancelled', t => {
  const { session, intervals, clock } = setup(t);
  session.record(true);
  assert.equal(session.mode, 'countdown'); assert.equal(session.countdown, 1);
  const tick = [...intervals.values()][0];
  clock(1000); tick(); assert.equal(session.countdown, 2);
  clock(2000); tick(); assert.equal(session.countdown, 3);
  clock(3000); tick(); assert.equal(session.mode, 'record'); assert.equal(intervals.size, 0);
  clock(3100); session.input({ type:'on', channel:2, pitch:64, velocity:92 });
  clock(3101); session.input({ type:'off', channel:2, pitch:64 });
  clock(3200); session.pause();
  assert.deepEqual(session.take.notas, [{ inicio:100, fin:101, tecla:64, canal:2, velocidad:92 }]);
  session.record(true); session.pause();
  assert.equal(session.mode, 'idle'); assert.equal(intervals.size, 0);
  assert.equal(session.take.notas.length, 1);
  session.record(false); assert.equal(session.mode, 'record'); session.pause();
});

test('group movement, deletion and clearing are recoverable with undo and redo', t => {
  const a = { inicio:0, fin:10, tecla:60, canal:1, velocidad:90 };
  const take = { ...emptyTake, duracion:100, notas:[a], canales:{ 1:{ nombre:'Melodía', color:'#a68aff' } } };
  const { session } = setup(t, take);
  const moved = movePianoNotes(take, [a], 200, 4);
  session.edit(moved.take); assert.equal(session.take.notas[0].tecla, 64);
  session.undo(); assert.equal(session.take, take);
  session.redo(); assert.equal(session.take, moved.take);
  session.edit(deletePianoNotes(session.take, moved.selection)); assert.equal(session.take.notas.length, 0);
  session.undo(); assert.equal(session.take.notas.length, 1);
  session.remember(); session.cursor = 0; session.commit({ ...session.take, notas:[], duracion:0 });
  session.undo(); assert.equal(session.take, moved.take);
  assert.equal(session.take.canales[1].nombre, 'Melodía');
  session.edit({ ...session.take, nombre:'Nueva toma' }); assert.equal(session.redoStack.length, 0);
});

test('sustain and MIDI pedal extend sound without extending recorded notes', t => {
  const { session, clock } = setup(t, { ...emptyTake, ajustes: { sustain: true } });
  session.record();
  clock(100); session.input({ type:'on', channel:1, pitch:60, velocity:90 });
  let stops = 0;
  session.active.get(188).stop = () => stops++;
  session.input({ type:'pedal', channel:1, down:true });
  clock(200); session.input({ type:'off', channel:1, pitch:60 });
  assert.equal(session.active.size, 0); assert.equal(session.held.size, 1); assert.equal(stops, 0);
  assert.deepEqual(session.pass[0], { inicio:100, fin:200, tecla:60, canal:1, velocidad:90 });
  clock(800); session.input({ type:'pedal', channel:1, down:false });
  assert.equal(stops, 1); assert.equal(session.held.size, 0);
  session.pause(); assert.equal(session.take.notas[0].fin, 200);
  assert.equal(session.take.ajustes.sustain, true);
});

test('recording waits for reference audio and cancellation cannot start a stale take', async t => {
  const { session, clock } = setup(t);
  let resolve, stopped = 0, sought;
  session.reference = { enabled: () => true, start: () => new Promise(r => { resolve = r; }), pause: () => stopped++, seek: ms => { sought = ms; } };
  session.record(); assert.equal(session.mode, 'loading');
  session.pause(); resolve(); await Promise.resolve();
  assert.equal(session.mode, 'idle'); assert.equal(session.take.notas.length, 0);
  session.record(); clock(2000); resolve(); await Promise.resolve();
  assert.equal(session.mode, 'record'); assert.equal(session.time(), 0);
  clock(2300); session.input({ type:'on', channel:1, pitch:64, velocity:80 });
  clock(2400); session.input({ type:'off', channel:1, pitch:64 }); session.pause();
  assert.equal(session.take.notas[0].inicio, 300); assert.equal(session.take.notas[0].fin, 400);
  session.seek(150); assert.equal(sought, 150); assert.ok(stopped > 0);
});

test('reference failure leaves recording idle without overwriting the take', async t => {
  const { session } = setup(t);
  session.reference = { enabled: () => true, start: () => Promise.reject(new Error('blocked')), pause: () => {} };
  let warning; session.warn = text => { warning = text; };
  session.record(); await Promise.resolve(); await Promise.resolve();
  assert.equal(session.mode, 'idle'); assert.equal(session.take, emptyTake); assert.match(warning, /acompañamiento/);
});

test('sustain levels change sound release independently of the MIDI note length', t => {
  const { session, clock } = setup(t);
  assert.equal(session.sustain, 5);
  session.commit({ ...emptyTake, ajustes: null });
  assert.equal(session.sustain, 5);
  for (const level of [0, 1, 5, 9]) {
    session.commit({ ...emptyTake, ajustes: { nivelSustain: level } });
    session.ctx = { currentTime: 20 };
    session.active.set(188, { channel: 1, pitch: 60, wall: 100, start: 100, stop: end => {
      assert.equal(end, 20 + level * .24);
    } });
    clock(150); session.release(188, 150);
    assert.equal(session.trail.at(-1).endWall, 150);
    // Stop the already-released tails before the next level.
    for (const timer of session.tails.values()) clearTimeout(timer);
    session.tails.clear(); session.ctx = null;
  }
  session.commit({ ...emptyTake, ajustes: { sustain: true } });
  assert.equal(session.sustain, 5);
  session.commit({ ...emptyTake, ajustes: { sustain: false } });
  assert.equal(session.sustain, 0);
});

test('silent recording preserves elapsed time and resumes the reference at the same minute', async t => {
  const { session, clock } = setup(t);
  const starts = [], seeks = [];
  session.cursor = 76000;
  session.reference = { enabled: () => true, start: async ms => { starts.push(ms); }, pause() {}, seek: ms => seeks.push(ms) };
  session.record(); await Promise.resolve();
  clock(3000); session.pause();
  assert.equal(session.cursor, 79000);
  assert.equal(session.take.duracion, 79000);
  assert.equal(seeks.at(-1), 79000);
  session.record(); await Promise.resolve();
  assert.deepEqual(starts, [76000, 79000]);
  session.pause();
});

test('recording checkpoints preserve held notes and outside music before stopping', t => {
  const outside = { inicio:10000, fin:11000, tecla:72, canal:1, velocidad:80 };
  const { session, clock } = setup(t, { ...emptyTake, duracion:12000, notas:[outside] });
  let snapshot; session.changed = value => { snapshot = value; };
  session.record(); clock(100); session.input({ type:'on', channel:1, pitch:60, velocity:90 });
  clock(2000); session.checkpoint();
  assert.equal(snapshot.notas[0].inicio, 100);
  assert.equal(snapshot.notas[0].fin, 2000);
  assert.ok(snapshot.notas.includes(outside));
  assert.equal(session.active.size, 1);
  session.pause();
});

test('playback replacement accepts only notes within red boundaries and clips held notes at the end', t => {
  const { session, clock } = setup(t, { ...emptyTake, duracion:10000, reemplazos:[3000,7000] });
  session.punchEnabled = true; session.mode = 'play'; session.audioStart = 0; session.ctx = { currentTime:1 };
  session.input({ type:'on', channel:1, pitch:60, velocity:90 }); assert.equal(session.active.size, 0);
  session.ctx.currentTime = 4;
  // Supply the voice directly so this test does not need a Web Audio device.
  session.active.set(188, { channel:1, pitch:60, velocity:90, start:4000, wall:0, replacement:[3000,7000] });
  session.ctx.currentTime = 8; clock(8000); session.input({ type:'off', channel:1, pitch:60 });
  assert.deepEqual(session.livePass.map(n => [n.inicio, n.fin]), [[4000,7000]]);
  session.pause(); assert.equal(session.take.notas[0].fin, 7000); assert.equal(session.take.duracion,10000);
});

test('a fast replacement tap is retained even when both events share the same millisecond', t => {
  const { session } = setup(t, { ...emptyTake, duracion:10000, reemplazos:[3000,7000] });
  session.punchEnabled = true; session.mode = 'play'; session.audioStart = 0; session.ctx = { currentTime:4 };
  session.active.set(188, { channel:1, pitch:60, velocity:90, start:4000, wall:0, replacement:[3000,7000] });
  session.input({ type:'off', channel:1, pitch:60 });
  assert.deepEqual(session.livePass.map(n => [n.inicio,n.fin]), [[4000,4001]]);
  session.pause();
});

test('deleting a channel preserves other notes, key styles and timing and can be undone', () => {
  const note = { canal: 1, tecla: 60, inicio: 10, fin: 300, velocidad: 90 };
  const other = { ...note, canal: 11 };
  const style = { color: '#abcdef', nombre: 'Teclado' };
  const score = { ...emptyTake, notas: [note, other], duracion: 1200, canales: { 1: style, 11: style },
    teclas: { '1:60': style, '11:60': style }, reemplazos: [500] };
  const session = new PianoSession(score);
  session.removeChannel(1);
  assert.deepEqual(session.take, { ...score, notas: [other], canales: { 11: style }, teclas: { '11:60': style } });
  assert.deepEqual([...session.scoreChannels], [11]);
  session.undo(); assert.deepEqual(session.take, score);
  session.redo(); assert.deepEqual(session.take.notas, [other]);
});

test('muting a hand silences its MIDI voices independently and keeps the recorded notes', t => {
  const { session, clock } = setup(t);
  session.record();
  const send = (type, channel, pitch) => session.midiInput({ type, channel, pitch, velocity: 90 }, performance.now());
  send('on', 1, 48);
  send('on', 2, 67);
  const left = session.active.get(128 + 48), right = session.active.get(256 + 67);
  const stopLeft = t.mock.fn(), stopRight = t.mock.fn();
  left.stop = stopLeft;
  right.stop = stopRight;
  session.toggleChannel(1);
  assert.equal(stopLeft.mock.callCount(), 1);
  assert.equal(stopRight.mock.callCount(), 0);
  assert.equal(session.take.canales[1].desactivado, true);
  // A muted note-on must not create an audio node even with an active context.
  session.ctx = { currentTime: 0 };
  send('on', 1, 50);
  assert.equal(session.active.get(128 + 50).stop, null);
  clock(200);
  send('off', 1, 48);
  send('off', 1, 50);
  send('off', 2, 67);
  session.pause();
  assert.deepEqual(session.take.notas.map(n => n.tecla).sort(), [48, 50, 67]);
  session.toggleChannel(1);
  assert.equal(session.take.canales[1].desactivado, false);
  session.undo();
  assert.equal(session.take.canales[1].desactivado, true);
});
