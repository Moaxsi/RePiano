import test from 'node:test';
import assert from 'node:assert/strict';
import { moveChord, restoreChordOrder } from './chord-order.js';

test('moving a chord inserts it and shifts the intervening chords without losing duplicates', () => {
  const original = [0, 1, 2, 3];
  assert.deepEqual(moveChord(original, 3, 0), [3, 0, 1, 2]);
  assert.deepEqual(moveChord(original, 0, 2), [1, 2, 0, 3]);
  assert.deepEqual(original, [0, 1, 2, 3]);
  assert.deepEqual(moveChord(original, -1, 2), original);
});

test('saved ordering requires the same song chords and a complete valid permutation', () => {
  const chords = [{ nombre: 'Bm' }, { nombre: 'D' }, { nombre: 'Bm' }];
  const signature = JSON.stringify(chords);
  assert.deepEqual(restoreChordOrder(chords, { signature, order: [2, 0, 1] }), [2, 0, 1]);
  for (const stored of [null, { signature, order: [0, 0, 2] }, { signature, order: [0, 1] }, { signature, order: [0, 1, 3] }, { signature: 'old', order: [2, 0, 1] }]) {
    assert.deepEqual(restoreChordOrder(chords, stored), [0, 1, 2]);
  }
});
