import { CHORD_TYPES, chordRootNames, detectChords, noteName } from './chords.js';

export const GUITAR_TUNING = [40, 45, 50, 55, 59, 64];
export const OPEN_STRINGS = [0, 0, 0, 0, 0, 0];
export const MAX_FRET = 24;

export function toggleGuitarFret(strings, index, fret) {
  return strings.map((value, i) => i === index ? value === fret ? 0 : fret : value);
}

export function toggleGuitarMute(strings, index) {
  return strings.map((value, i) => i === index ? value < 0 ? 0 : -1 : value);
}

export function guitarNotes(strings, capo = 0) {
  return strings.flatMap((fret, index) => fret < 0 ? [] : [GUITAR_TUNING[index] + capo + fret]).sort((a, b) => a - b);
}

export function guitarBarres(strings) {
  const barres = [];
  for (const fret of new Set(strings.filter(f => f > 0))) {
    let run = [];
    const finish = () => {
      const pressed = run.filter(i => strings[i] === fret);
      const from = pressed[0], to = pressed.at(-1);
      // A barre can cross strings fretted higher, as in F and Bm.
      // Keep adjacent finger placements as dots unless the span covers 4 strings.
      if (pressed.length >= 2 && to - from >= 3) barres.push({ fret, from, to });
      run = [];
    };
    strings.forEach((value, i) => { if (value >= fret) run.push(i); else finish(); });
    finish();
  }
  return barres;
}

const OMIT_FIFTH = new Set(['7', 'maj7', 'm7', 'm(maj7)', '6', 'm6', '9', 'maj9', 'm9', '11', 'm11', 'maj11', '13', 'm13', 'maj13', '7(b9)', '7(#9)', '7(#11)']);
const SIMPLE_TYPES = new Set(['', 'm', 'dim', 'aug', 'sus2', 'sus4', '5', '7', 'maj7', 'm7', '6', 'm6']);
export function detectGuitarChords(strings) {
  const notes = guitarNotes(strings);
  const matches = detectChords(notes).map(c => ({ ...c, omittedFifth: false }));
  const pcs = [...new Set(notes.map(n => n % 12))];
  if (pcs.length >= 3) for (let root = 0; root < 12; root++) for (const [suffix, intervals] of CHORD_TYPES) {
    if (!OMIT_FIFTH.has(suffix) || !intervals.includes(7)) continue;
    const reduced = intervals.filter(i => i !== 7);
    if (reduced.length === pcs.length && reduced.every(i => pcs.includes((root + i) % 12))) {
      for (const spelling of chordRootNames(root)) {
        const name = spelling + suffix;
        if (!matches.some(c => c.name === name)) matches.push({ name, suffix, root, bass: notes[0] % 12, rootPosition: root === notes[0] % 12, omittedFifth: true });
      }
    }
  }
  // An unrelated open string can obscure a complete, simple fretted chord.
  // Offer that name without changing the position or the notes that are played.
  const frettedNotes = guitarNotes(strings.map(f => f > 0 ? f : -1));
  for (const chord of detectChords(frettedNotes)) {
    if (!SIMPLE_TYPES.has(chord.suffix)) continue;
    const chordPcs = new Set(frettedNotes.map(n => n % 12));
    const extraNotes = [...new Set(notes.filter(n => !chordPcs.has(n % 12)).map(noteName))];
    if (!extraNotes.length) continue;
    matches.push({ ...chord, omittedFifth: false, extraNotes, label: chord.name });
  }
  const priority = c => c.extraNotes ? 1 : SIMPLE_TYPES.has(c.suffix) ? 0 : 2;
  return matches.sort((a, b) => priority(a) - priority(b) || Number(a.omittedFifth) - Number(b.omittedFifth) || Number(b.rootPosition) - Number(a.rootPosition))
    .map(c => ({ ...c, label: c.label ?? (c.rootPosition ? c.name : `${c.name}/${noteName(c.bass)}`) }));
}

const openShapes = [
  ['C', [-1,3,2,0,1,0]], ['D', [-1,-1,0,2,3,2]], ['E', [0,2,2,1,0,0]],
  ['G', [3,2,0,0,0,3]], ['A', [-1,0,2,2,2,0]],
  ['Am', [-1,0,2,2,1,0]], ['Dm', [-1,-1,0,2,3,1]], ['Em', [0,2,2,0,0,0]],
  ['C7', [-1,3,2,3,1,0]], ['D7', [-1,-1,0,2,1,2]], ['E7', [0,2,0,1,0,0]],
  ['G7', [3,2,0,0,0,1]], ['A7', [-1,0,2,0,2,0]], ['B7', [-1,2,1,2,0,2]],
  ['Am7', [-1,0,2,0,1,0]], ['Dm7', [-1,-1,0,2,1,1]], ['Em7', [0,2,0,0,0,0]],
  ['Cmaj7', [-1,3,2,0,0,0]], ['Dmaj7', [-1,-1,0,2,2,2]], ['Amaj7', [-1,0,2,1,2,0]],
  ['Emaj7', [0,2,1,1,0,0]], ['Gmaj7', [3,2,0,0,0,2]],
  ['Asus2', [-1,0,2,2,0,0]], ['Asus4', [-1,0,2,2,3,0]],
  ['Dsus2', [-1,-1,0,2,3,0]], ['Dsus4', [-1,-1,0,2,3,3]], ['Esus4', [0,2,2,2,0,0]],
  ['Cadd9', [-1,3,2,0,3,0]], ['Aadd9', [-1,0,2,4,2,0]],
  ['C6', [-1,3,2,2,1,0]], ['A6', [-1,0,2,2,2,2]], ['Am6', [-1,0,2,2,1,2]],
  ['C/G', [3,3,2,0,1,0]], ['D/F#', [2,-1,0,2,3,2]], ['Am/E', [0,0,2,2,1,0]],
];
const movable = [
  ['', [0,2,2,1,0,0],4], ['m',[0,2,2,0,0,0],4], ['7',[0,2,0,1,0,0],4],
  ['m7',[0,2,0,0,0,0],4], ['maj7',[0,2,1,1,0,0],4], ['sus4',[0,2,2,2,0,0],4],
  ['',[-1,0,2,2,2,0],9], ['m',[-1,0,2,2,1,0],9], ['7',[-1,0,2,0,2,0],9],
  ['m7',[-1,0,2,0,1,0],9], ['maj7',[-1,0,2,1,2,0],9],
  ['5',[0,2,2,-1,-1,-1],4], ['5',[-1,0,2,2,-1,-1],9],
  ['dim',[-1,0,1,2,1,-1],9], ['dim7',[-1,0,1,-1,1,2],9],
  ['m7(b5)',[-1,0,1,0,1,-1],9], ['aug',[-1,0,3,2,2,-1],9],
  ['9',[-1,0,2,4,2,3],9], ['m9',[-1,0,2,4,1,3],9],
  ['13',[0,-1,0,1,2,2],4],
];
export const GUITAR_SHAPES = [
  ...openShapes.map(([name, strings]) => ({ name, strings, family: 'Abiertos' })),
  ...movable.flatMap(([suffix, shape, base]) => Array.from({ length: 12 }, (_, offset) => chordRootNames((base + offset) % 12).map(root => ({
    name: root + suffix,
    strings: shape.map(f => f < 0 ? -1 : f + offset),
    family: 'Móviles',
  }))).flat()),
].filter((shape, index, all) => all.findIndex(s => s.name === shape.name && s.strings.join() === shape.strings.join()) === index);

export function firstVisibleFret(strings) {
  const pressed = strings.filter(f => f > 0);
  return pressed.length && Math.max(...pressed) > 5 ? Math.min(20, Math.min(...pressed)) : 1;
}
