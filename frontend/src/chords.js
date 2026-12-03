export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const CHORD_ROOT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export function chordRootNames(root) {
  const preferred = CHORD_ROOT_NAMES[root];
  const alternate = root === 6 ? 'Gb' : NOTE_NAMES[root];
  return preferred === alternate ? [preferred] : [preferred, alternate];
}
export const KEYS = Array.from({ length: 30 }, (_, i) => i + 48);
export const noteName = (n) => NOTE_NAMES[n % 12];
export const keyName = (n) => `${noteName(n)}${Math.floor(n / 12) - 1}`;
export const CHORD_TYPES = [
  ['', [0,4,7]], ['m',[0,3,7]], ['dim',[0,3,6]], ['aug',[0,4,8]],
  ['sus2',[0,2,7]], ['sus4',[0,5,7]], ['5',[0,7]],
  ['7',[0,4,7,10]], ['maj7',[0,4,7,11]], ['m7',[0,3,7,10]],
  ['m(maj7)',[0,3,7,11]], ['m7(b5)',[0,3,6,10]], ['dim7',[0,3,6,9]],
  ['7(#5)',[0,4,8,10]], ['maj7(#5)',[0,4,8,11]], ['7(b5)',[0,4,6,10]],
  ['6',[0,4,7,9]], ['m6',[0,3,7,9]], ['add9',[0,2,4,7]], ['m(add9)',[0,2,3,7]],
  ['9',[0,2,4,7,10]], ['maj9',[0,2,4,7,11]], ['m9',[0,2,3,7,10]],
  ['7(b9)',[0,1,4,7,10]], ['7(#9)',[0,3,4,7,10]], ['7(#11)',[0,4,6,7,10]],
  ['7sus4',[0,5,7,10]], ['9sus4',[0,2,5,7,10]], ['6/9',[0,2,4,7,9]],
  ['11',[0,2,4,5,7,10]], ['m11',[0,2,3,5,7,10]], ['maj11',[0,2,4,5,7,11]],
  ['13',[0,2,4,5,7,9,10]], ['13',[0,2,4,7,9,10]], ['13',[0,4,7,9,10]],
  ['m13',[0,2,3,5,7,9,10]], ['maj13',[0,2,4,7,9,11]],
  ['add11',[0,4,5,7]], ['m(add11)',[0,3,5,7]], ['add#11',[0,4,6,7]],
  ['7sus2',[0,2,7,10]], ['maj7sus2',[0,2,7,11]], ['maj7sus4',[0,5,7,11]],
  ['m6/9',[0,2,3,7,9]], ['m13',[0,2,3,7,9,10]], ['m13',[0,3,7,9,10]],
  ['maj13',[0,4,7,9,11]], ['13sus4',[0,5,7,9,10]],
  ['9(#5)',[0,2,4,8,10]], ['9(b5)',[0,2,4,6,10]],
  ['7(b13)',[0,4,7,8,10]], ['maj9(#11)',[0,2,4,6,7,11]],
];
export function detectChords(notes) {
  const pcs = [...new Set(notes.map(n => n % 12))];
  if (pcs.length < 2) return [];
  const bass = Math.min(...notes) % 12;
  const found = [];
  for (let root = 0; root < 12; root++) for (const [suffix, intervals] of CHORD_TYPES) {
    if (intervals.length === pcs.length && intervals.every(i => pcs.includes((root+i)%12))) {
      for (const spelling of chordRootNames(root)) {
        const name = spelling + suffix;
        if (!found.some(c => c.name === name)) found.push({name, suffix, root, bass, rootPosition: root === bass});
      }
    }
  }
  return found.sort((a,b) => Number(b.rootPosition)-Number(a.rootPosition));
}
