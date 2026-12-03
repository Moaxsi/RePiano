import test from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS, VOLUME_CONTROLS, GUITAR_SETTINGS, effectsFrom, guitarParameters, visibleSettings } from './guitar-settings.js';

test('existing amplifier settings round-trip without mixing volume and pedal groups', () => {
  const legacy = [{ parametros: [{ nombre: 'Volume', valor: '7.4' }, { nombre: 'Bass', valor: '3.2' }, { nombre: 'Gain', valor: '0.4' }] }];
  const saved = guitarParameters({ ...effectsFrom(legacy), Treble: 6.5 });
  assert.equal(saved.length, 12);
  const loaded = effectsFrom([{ parametros: saved }]);
  assert.equal(loaded.Volume, 7.4);
  assert.equal(loaded.Bass, 3.2);
  assert.equal(loaded.Gain, .4);
  assert.equal(loaded.Treble, 6.5);
  assert.equal(new Set(GUITAR_SETTINGS).size, 12);
  assert.ok(VOLUME_CONTROLS.every(name => !EFFECTS.includes(name)));
});

test('read-only controls show positive settings only; editing retains every control', () => {
  const values = { Volume: 7.4, Bass: 3.2, Middle: 0, Treble: '0', Gain: .4, Reverb: 0 };
  assert.deepEqual(visibleSettings(VOLUME_CONTROLS, values), ['Volume', 'Bass']);
  assert.deepEqual(visibleSettings(EFFECTS, values), ['Gain']);
  assert.deepEqual(visibleSettings(VOLUME_CONTROLS, values, true), VOLUME_CONTROLS);
  assert.deepEqual(visibleSettings(EFFECTS, {}, true), EFFECTS);
  assert.deepEqual(visibleSettings(EFFECTS, {}), []);
});
