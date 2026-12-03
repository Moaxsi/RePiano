import test from 'node:test';
import assert from 'node:assert/strict';
import { pianoComputerKeys, computerPitch, bindPianoComputer, computerBindings, assignComputerKey } from './piano-computer.js';

function setup() {
  const target = new EventTarget(); target.defaultView = new EventTarget();
  let editing = false, modal = false;
  target.closest = () => editing ? {} : null;
  const events = [], session = { mode: 'idle', audio() {}, input: event => events.push(event) };
  const cleanup = bindPianoComputer(target, session, { octave: 2, channel: 3, blocked: () => modal });
  const key = (type, code, flags = {}) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { code, ...flags }); target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { target, events, session, cleanup, key, edit: value => { editing = value; }, modal: value => { modal = value; } };
}

test('physical piano mapping preserves every semitone and the two gaps in the upper row', () => {
  assert.deepEqual(pianoComputerKeys.map(key => computerPitch(key.code, 4)), Array.from({ length: 18 }, (_, i) => 60 + i));
  assert.deepEqual(pianoComputerKeys.filter(key => !key.black).map(key => computerPitch(key.code, 2)), [36, 38, 40, 41, 43, 45, 47, 48, 50, 52, 53]);
  for (const code of ['KeyR', 'KeyI', 'Enter', 'Backspace']) assert.equal(computerPitch(code, 4), null);
  assert.equal(computerPitch('Quote', 8), 125);
  assert.equal(computerPitch('KeyA', -1), null);
});

test('chords hold independently, key repeat never retriggers, and release survives modifier changes', () => {
  const { events, key, cleanup } = setup();
  assert.equal(key('keydown', 'KeyA'), true);
  key('keydown', 'KeyD'); key('keydown', 'KeyG'); key('keydown', 'KeyA', { repeat: true }); key('keydown', 'KeyA');
  assert.deepEqual(events.map(e => [e.type, e.pitch]), [['on', 36], ['on', 40], ['on', 43]]);
  assert.ok(events.every(e => e.channel === 3));
  key('keyup', 'KeyD', { metaKey: true });
  assert.deepEqual(events.at(-1), { type: 'off', channel: 3, pitch: 40 });
  cleanup();
  assert.deepEqual(events.slice(-2).map(e => e.pitch), [36, 43]);
  key('keydown', 'KeyA'); assert.equal(events.length, 6);
});

test('text fields, dialogs, shortcuts, composition, loading and playback do not play notes', () => {
  const { events, key, session, edit, modal, cleanup } = setup();
  for (const flags of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { repeat: true }]) {
    assert.equal(key('keydown', 'KeyA', flags), false);
  }
  edit(true); key('keydown', 'KeyA'); edit(false);
  modal(true); key('keydown', 'KeyA'); modal(false);
  for (const mode of ['loading', 'play']) { session.mode = mode; key('keydown', 'KeyA'); }
  assert.equal(events.length, 0); cleanup();
});

test('blur, hidden page, field focus and cleanup release held notes', () => {
  const { target, events, key, edit, cleanup } = setup();
  key('keydown', 'KeyA'); target.defaultView.dispatchEvent(new Event('blur'));
  assert.equal(events.at(-1).type, 'off');
  key('keydown', 'KeyS'); target.hidden = true; target.dispatchEvent(new Event('visibilitychange'));
  assert.equal(events.at(-1).pitch, 38); assert.equal(events.at(-1).type, 'off');
  target.hidden = false; key('keydown', 'KeyD'); edit(true); target.dispatchEvent(new Event('focusin'));
  assert.equal(events.at(-1).pitch, 40); assert.equal(events.at(-1).type, 'off');
  cleanup(); assert.equal(events.length, 6);
});

test('custom assignments cover the 88-key range, retain Mac labels and move duplicate bindings', () => {
  let map = assignComputerKey({}, 21, { code: 'KeyQ', key: 'q' });
  map = assignComputerKey(map, 108, { code: 'Semicolon', key: 'ñ' });
  assert.deepEqual(computerBindings('custom', 4, map), [
    { code: 'KeyQ', pitch: 21, label: 'Q' }, { code: 'Semicolon', pitch: 108, label: 'Ñ' },
  ]);
  map = assignComputerKey(map, 60, { code: 'KeyQ', key: 'q' });
  assert.equal(computerBindings('custom', 4, map).some(key => key.pitch === 21), false);
  map = assignComputerKey(map, 108, { code: 'Quote', key: 'Dead' });
  assert.equal(map.Semicolon, undefined);
  assert.deepEqual(map.Quote, { pitch: 108, label: '´' });
  for (const code of ['MetaLeft', 'ControlRight', 'AltLeft', 'ShiftRight', 'Tab', 'Escape', 'Unidentified']) {
    assert.equal(assignComputerKey(map, 60, { code, key: code }), map);
  }
  assert.equal(assignComputerKey(map, 109, { code: 'KeyZ', key: 'z' }), map);
  assert.deepEqual(computerBindings('custom', 4, {bad: {pitch: 300, label: 'X'}}), []);
});

test('disabled bindings are silent and custom physical keys play chords on their assigned notes', () => {
  const target = new EventTarget(), events = [];
  const session = {mode: 'record', audio() {}, input: event => events.push(event)};
  const key = (type, code) => {
    const event = new Event(type, {cancelable:true}); Object.assign(event, {code}); target.dispatchEvent(event);
  };
  let cleanup = bindPianoComputer(target, session, { bindings: computerBindings('disabled') });
  key('keydown', 'KeyA'); key('keyup', 'KeyA'); assert.equal(events.length, 0); cleanup();
  cleanup = bindPianoComputer(target, session, { bindings: computerBindings('custom', 4, {
    KeyQ: {pitch: 21, label: 'Q'}, Semicolon: {pitch: 108, label: 'Ñ'},
  }) });
  key('keydown', 'KeyA'); key('keydown', 'KeyQ'); key('keydown', 'Semicolon'); key('keyup', 'KeyQ'); cleanup();
  assert.deepEqual(events.map(e => [e.type, e.pitch]), [['on',21], ['on',108], ['off',21], ['off',108]]);
});
