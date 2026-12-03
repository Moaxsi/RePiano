import test from 'node:test';
import assert from 'node:assert/strict';
import {detectChords, NOTE_NAMES, CHORD_TYPES, CHORD_ROOT_NAMES, chordRootNames} from './chords.js';
test('C E G A# resolves to C7, including inversions and doubled octaves',()=>{
  for(const keys of [[48,52,55,58],[52,55,58,60],[55,58,60,64],[58,60,64,67],[48,52,55,58,60]]) assert.equal(detectChords(keys)[0].name,'C7');
});
test('all accidental roots offer both spellings without changing pitches', () => {
  for (const root of [1,3,6,8,10]) for (const suffix of ['', 'm', '7', 'maj7']) {
    const intervals = CHORD_TYPES.find(([type]) => type === suffix)[1];
    const matches = detectChords(intervals.map(n => 48 + root + n));
    assert.equal(matches[0].name, CHORD_ROOT_NAMES[root] + suffix);
    for (const name of chordRootNames(root)) assert.ok(matches.some(c => c.name === name + suffix));
  }
});
test('every supported formula works on all twelve roots and in every inversion',()=>{
  for(let root=0;root<12;root++) for(const [suffix,intervals] of CHORD_TYPES){
    const pitches=intervals.map(n=>48+root+n);
    for(let inv=0;inv<pitches.length;inv++){
      assert.ok(detectChords(pitches).some(c=>c.name===NOTE_NAMES[root]+suffix), `${root} ${suffix} ${inv}`);
      pitches.push(pitches.shift()+12);
    }
  }
});
test('inversions retain chord name, Bb is preferred, and ambiguous chords offer choices',()=>{
  assert.equal(detectChords([52,55,60])[0].name,'C');
  assert.equal(detectChords([58,62,65])[0].name,'Bb');
  assert.ok(detectChords([58,62,65]).some(c=>c.name==='A#'));
  assert.ok(detectChords([48,52,55,57]).some(c=>c.name==='Am7'));
  assert.ok(detectChords([48,52,55,57]).some(c=>c.name==='C6'));
  assert.deepEqual(detectChords([48,49,50]),[]);
});
