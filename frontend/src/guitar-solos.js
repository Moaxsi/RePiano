export const SOLO_COLUMNS = 12;
export const SOLO_STRINGS = ['e', 'B', 'G', 'D', 'A', 'E'];
export const MAX_SOLOS = 32;

export const soloKey = name => (name || '').trim().toLocaleLowerCase('es');

export function createSolo(solos) {
  let number = 1;
  const names = new Set(solos.map(solo => soloKey(solo.nombre)));
  while (names.has(number === 1 ? 'solo' : `solo${number}`)) number++;
  return {
    id: crypto.randomUUID(),
    nombre: number === 1 ? 'solo' : `solo${number}`,
    capotraste: null,
    pulsos: 4,
    divisiones: Array(40).fill(1),
    cuerdas: SOLO_STRINGS.map(() => Array(40).fill(null)),
  };
}

export function duplicateSolo(solo, solos) {
  let number = 2;
  const names = new Set(solos.map(item => soloKey(item.nombre)));
  const base = solo.nombre.slice(0, 50);
  while (names.has(soloKey(`${base} ${number}`))) number++;
  return { ...solo, id: crypto.randomUUID(), nombre: `${base} ${number}`, cuerdas: solo.cuerdas.map(row => [...row]), divisiones: solo.divisiones ? [...solo.divisiones] : undefined, vibratos: solo.vibratos?.map(range => ({ ...range })), saltos: solo.saltos ? [...solo.saltos] : undefined, anchos: solo.anchos ? [...solo.anchos] : undefined, barras: solo.barras ? [...solo.barras] : undefined };
}

export function soloNameError(name, solos, index) {
  if (!name?.trim()) return 'Escribe un nombre para insertar este solo en Letras.';
  if (name.length > 60 || /[\[\]\r\n]/u.test(name)) return 'Usa hasta 60 caracteres, sin corchetes ni saltos de línea.';
  if (solos.some((solo, i) => i !== index && soloKey(solo.nombre) === soloKey(name))) return 'Ya existe un solo con ese nombre. Elige otro.';
  return '';
}

export function renameSoloReferences(lyrics, previous, next) {
  return (lyrics || '').replace(/\[([^\]\n]*)\]/gu, (token, name) =>
    soloKey(name) === soloKey(previous) ? `[${next.trim()}]` : token);
}

export function insertSoloReference(lyrics, name, start = lyrics.length, end = start) {
  const before = lyrics.slice(0, start);
  const after = lyrics.slice(end);
  const insertion = `${before && !before.endsWith('\n') ? '\n' : ''}[${name.trim()}]\n`;
  return { value: before + insertion + after, cursor: before.length + insertion.length };
}

export const MAX_SOLO_BEATS = 1024;
export const MAX_BEAT_COLUMNS = 8;
const TAB_TUNING = [64, 59, 55, 50, 45, 40];

export function soloScore(solo) {
  const pulsos = solo.pulsos ?? 4;
  const divisiones = solo.divisiones?.length ? solo.divisiones : Array(pulsos).fill(SOLO_COLUMNS / pulsos);
  return { ...solo, tempo: solo.tempo ?? 80, pulsos, divisiones, vibratos: solo.vibratos || [], saltos: solo.saltos || [] };
}

export function changeMeter(solo, signature) {
  const score = soloScore(solo);
  const [numerator, denominator] = signature.split('/').map(Number);
  const beats = denominator === 8 ? numerator / 3 : numerator;
  if (![4, 8].includes(denominator) || ![2, 3, 4].includes(beats)) return solo;
  const divisions = [...score.divisiones];
  const count = divisions.at(-1);
  while (divisions.length % beats) divisions.push(count);
  if (divisions.length > MAX_SOLO_BEATS) return solo;
  const padding = (divisions.length - score.divisiones.length) * count;
  // Regroup the same timeline. Manual boundaries belonged to the old meter.
  return { ...score, pulsos: beats, denominador: denominator, divisiones: divisions,
    barras: undefined, saltos: [], anchos: [], cuerdas: score.cuerdas.map(row => [...row, ...Array(padding).fill(null)]) };
}

export function scoreColumns(solo) {
  let column = 0;
  const score = soloScore(solo);
  return score.divisiones.flatMap((count, beat) => Array.from({ length: count }, (_, part) => ({
    column: column++, beat, part, count, time: (beat + part / count) * 60 / score.tempo,
    duration: 60 / score.tempo / count,
  })));
}

export function soloEvents(solo) {
  const score = soloScore(solo), columns = scoreColumns(score);
  return columns.flatMap(({ column, time, duration }) => TAB_TUNING.flatMap((open, string) => {
    const fret = score.cuerdas[string][column];
    if (fret == null || fret === -1) return [];
    // A plucked string rings until it is played again; other strings can overlap.
    const next = columns.find(item => item.column > column && score.cuerdas[string][item.column] != null);
    const length = Math.max(duration, (next?.time ?? score.divisiones.length * 60 / score.tempo) - time);
    const modulation = score.vibratos.flatMap(range => {
      const start = columns[range.inicio]?.time, last = columns[range.fin];
      if (start === undefined || !last) return [];
      const from = Math.max(time, start), to = Math.min(time + length, last.time + last.duration);
      return to > from ? [{ start: from - time, end: to - time }] : [];
    });
    return [{ column, string, midi: open + (score.capotraste || 0) + fret, time, duration: length,
      vibrato: modulation.length > 0, modulation }];
  }));
}

export function continueSolo(solo) {
  const score = soloScore(solo);
  if (score.divisiones.length + score.pulsos > MAX_SOLO_BEATS) return score;
  const divisions = score.divisiones.slice(-score.pulsos);
  const count = divisions.reduce((a, b) => a + b, 0);
  return { ...score, barras: score.barras ? [...score.barras, score.cuerdas[0].length] : undefined, divisiones: [...score.divisiones, ...divisions], cuerdas: score.cuerdas.map(row => [...row, ...Array(count).fill(null)]) };
}

// Move a beat boundary without moving or deleting notes. Both beats keep their duration.
export function moveBeatBoundary(solo, beat, delta) {
  const score = soloScore(solo), divisions = [...score.divisiones];
  if (beat < 1 || beat >= divisions.length) return score;
  const change = Math.max(1 - divisions[beat - 1], Math.min(MAX_BEAT_COLUMNS - divisions[beat - 1],
    Math.max(divisions[beat] - MAX_BEAT_COLUMNS, Math.min(divisions[beat] - 1, delta))));
  divisions[beat - 1] += change;
  divisions[beat] -= change;
  return { ...score, divisiones: divisions };
}

export function resizeBeat(solo, beat, count) {
  const score = soloScore(solo), previous = score.divisiones[beat];
  const start = score.divisiones.slice(0, beat).reduce((a, b) => a + b, 0);
  if (!Number.isInteger(count) || count < 1 || count > MAX_BEAT_COLUMNS) return score;
  // Only remove empty trailing positions. The UI explains why a populated beat cannot shrink.
  if (count < previous && score.cuerdas.some(row => row.slice(start + count, start + previous).some(note => note !== null))) return score;
  const delta = count - previous, end = start + previous;
  const remap = column => column < start ? column : column < end ? Math.min(column, start + count - 1) : column + delta;
  return { ...score, divisiones: score.divisiones.map((n, i) => i === beat ? count : n),
    cuerdas: score.cuerdas.map(row => [...row.slice(0, start), ...row.slice(start, start + Math.min(count, previous)), ...Array(Math.max(0, delta)).fill(null), ...row.slice(end)]),
    barras: score.barras?.map(remap), vibratos: score.vibratos.map(range => ({ inicio: remap(range.inicio), fin: remap(range.fin) })) };
}

export function scoreMeasures(solo) {
  const score = soloScore(solo);
  let start = 0;
  return Array.from({ length: Math.ceil(score.divisiones.length / score.pulsos) }, (_, index) => {
    const beat = index * score.pulsos;
    const count = score.divisiones.slice(beat, beat + score.pulsos).reduce((a,b) => a+b, 0);
    const measure = { index, beat, start, count };
    start += count;
    return measure;
  });
}

export function scoreRows(solo, capacity = 32) {
  const score = soloScore(solo), rows = [];
  for (const measure of scoreMeasures(score)) {
    const width = score.anchos?.[score.saltos.filter(i => i <= measure.index).length];
    const limit = width ? Math.max(8, Math.floor(((capacity * 26 + 64) * width / 100 - 64) / 26)) : capacity;
    if (measure.count > limit) {
      let start = measure.start;
      for (let beat = measure.beat; beat < Math.min(score.divisiones.length, measure.beat + score.pulsos); beat++) {
        const count = score.divisiones[beat];
        if (beat === measure.beat || rows.at(-1).count + count > limit) rows.push({ start, count: 0, measures: [{ ...measure, start, continued: beat !== measure.beat }] });
        rows.at(-1).count += count;
        start += count;
      }
    } else {
      if (!rows.length || score.saltos.includes(measure.index) || rows.at(-1).count + measure.count > limit) {
        rows.push({ start: measure.start, count: 0, measures: [] });
      }
      rows.at(-1).count += measure.count;
      rows.at(-1).measures.push(measure);
    }
  }
  return rows;
}

export function addMeasure(solo, below = false) {
  const score = soloScore(solo), next = continueSolo(score);
  if (next.divisiones.length === score.divisiones.length) return score;
  return { ...next, anchos: below ? [...scoreSections(score).map(s => s.width), null] : score.anchos, saltos: below ? [...score.saltos, scoreMeasures(score).length] : score.saltos };
}

export function removeMeasure(solo, index) {
  const score = soloScore(solo), measures = scoreMeasures(score), measure = measures[index];
  if (measures.length <= 1 || !measure) return score;
  const end = measure.start + measure.count;
  const remap = column => column < measure.start ? column : column >= end ? column - measure.count : null;
  return { ...score,
    barras: score.barras?.map(remap).filter(c => c !== null && c > 0),
    divisiones: score.divisiones.filter((_, i) => i < measure.beat || i >= measure.beat + score.pulsos),
    cuerdas: score.cuerdas.map(row => [...row.slice(0, measure.start), ...row.slice(end)]),
    saltos: [...new Set(score.saltos.map(i => i > index ? i - 1 : i).filter(i => i > 0 && i < measures.length - 1))],
    vibratos: score.vibratos.flatMap(range => {
      const inicio = remap(range.inicio), fin = remap(range.fin);
      if (inicio === null && fin === null) return [];
      return [{ inicio: inicio ?? measure.start, fin: fin ?? measure.start - 1 }].filter(r => r.fin >= r.inicio);
    }),
  };
}

// Only the notes visible in the user's reference; the rest of measure 6 is empty.
export function referenceSolo(solo) {
  const cuerdas = SOLO_STRINGS.map(() => Array(24).fill(null));
  for (const [string, position, fret] of [
    [3,0,2],[1,1,0],[0,2,3],
    [1,4,0],[2,5,0],[0,6,3],[1,7,0],
    [1,8,0],[0,10,3], [5,12,0],[0,14,7],
    [1,16,0],[2,17,0],[0,18,7],[1,19,0], [2,20,0],
  ]) cuerdas[string][position] = fret;
  return { ...soloScore(solo), cuerdas, pulsos: 4, denominador: 4, barras: undefined, divisiones: Array(24).fill(1), saltos: [], anchos: [], vibratos: [{ inicio: 14, fin: 15 }] };
}

// Bar lines are annotations: moving one never changes notes, subdivisions or audio.
export function barColumns(solo) {
  if (Array.isArray(solo.barras)) return solo.barras;
  return scoreMeasures(solo).slice(1).map(m => m.start);
}

export function resizeMeasureBoundary(solo, measure, delta) {
  const score = soloScore(solo), barras = [...barColumns(score)], index = measure - 1;
  if (index < 0 || index >= barras.length) return score;
  const total = score.cuerdas[0].length;
  barras[index] = Math.max((barras[index - 1] ?? 0) + 1,
    Math.min((barras[index + 1] ?? total) - 1, barras[index] + delta));
  return { ...score, barras };
}

export function removeBar(solo, column) {
  return { ...solo, barras: barColumns(solo).filter(c => c !== column) };
}

export function addBar(solo, column) {
  if (!Number.isInteger(column) || column <= 0 || column >= solo.cuerdas[0].length) return solo;
  return { ...solo, barras: [...new Set([...barColumns(solo), column])].sort((a, b) => a - b) };
}

// A selection contains only occupied cells. Clear all sources before writing any
// destinations so overlapping moves work in either direction without losing notes.
export function moveSelectedNotes(solo, selection, dx, dy = 0) {
  const notes = selection.filter(({ string, column }) => solo.cuerdas[string]?.[column] != null);
  if (!notes.length) return { score: solo, selection: [] };
  dx = Math.max(-Math.min(...notes.map(n => n.column)), Math.min(solo.cuerdas[0].length - 1 - Math.max(...notes.map(n => n.column)), Math.round(dx)));
  dy = Math.max(-Math.min(...notes.map(n => n.string)), Math.min(5 - Math.max(...notes.map(n => n.string)), Math.round(dy)));
  if (!dx && !dy) return { score: solo, selection: notes };
  const cuerdas = solo.cuerdas.map(row => [...row]);
  notes.forEach(n => { cuerdas[n.string][n.column] = null; });
  const moved = notes.map(n => ({ string: n.string + dy, column: n.column + dx }));
  moved.forEach((n, i) => { cuerdas[n.string][n.column] = solo.cuerdas[notes[i].string][notes[i].column]; });
  return { score: { ...solo, cuerdas }, selection: moved };
}

// Shift the chosen bar and the entire suffix together. Earlier notes are a hard
// left boundary. Rightward moves extend the grid instead of truncating the tail.
export function moveBarWithNotes(solo, column, delta) {
  const score = soloScore(solo), bars = barColumns(score), index = bars.indexOf(column);
  if (index < 0) return score;
  const previousNote = Math.max(-1, ...score.cuerdas.map(row => row.findLastIndex((n, i) => i < column && n != null)));
  const divisions = [...score.divisiones], subdivision = divisions.at(-1);
  const maxLength = score.cuerdas[0].length + Math.floor((MAX_SOLO_BEATS - divisions.length) / score.pulsos) * score.pulsos * subdivision;
  delta = Math.max(Math.max(bars[index - 1] ?? 0, previousNote) + 1 - column, Math.min(maxLength - score.cuerdas[0].length, Math.round(delta)));
  if (!delta) return score;
  const required = score.cuerdas[0].length + Math.max(0, delta);
  let length = score.cuerdas[0].length;
  while (length < required) {
    divisions.push(...Array(score.pulsos).fill(subdivision)); length += score.pulsos * subdivision;
  }
  const remap = c => c >= column ? c + delta : c;
  return { ...score, divisiones: divisions, barras: bars.map(remap),
    cuerdas: score.cuerdas.map(row => {
      const next = Array(length).fill(null);
      row.forEach((note, c) => { if (note != null) next[remap(c)] = note; });
      return next;
    }),
    vibratos: score.vibratos.map(r => ({ inicio: Math.min(remap(r.inicio), remap(r.fin)), fin: Math.max(remap(r.inicio), remap(r.fin)) })),
  };
}

// Interpret each existing position as the chosen rhythmic value, preserving frets.
export function setSoloGrid(solo, subdivisions) {
  const score = soloScore(solo);
  if (![1,2,3,4,6,8].includes(subdivisions)) return score;
  const beats = Math.ceil(score.cuerdas[0].length / (subdivisions * score.pulsos)) * score.pulsos;
  if (beats > MAX_SOLO_BEATS) return score;
  const length = beats * subdivisions;
  return { ...score, divisiones: Array(beats).fill(subdivisions), saltos: [], anchos: [],
    cuerdas: score.cuerdas.map(row => [...row, ...Array(length - row.length).fill(null)]) };
}

export function copySelectedNotes(solo, selection) {
  const notes = [...new Map(selection.map(note => [`${note.string}:${note.column}`, note])).values()]
    .filter(({ string, column }) => solo.cuerdas[string]?.[column] != null);
  if (!notes.length) return [];
  const left = Math.min(...notes.map(n => n.column)), top = Math.min(...notes.map(n => n.string));
  return notes.map(n => ({ string: n.string - top, column: n.column - left, fret: solo.cuerdas[n.string][n.column] }));
}

export function pasteSelectedNotes(solo, notes, target, replacement = []) {
  if (!notes.length || notes.some(n => !solo.cuerdas[n.string + target.string] ||
    n.column + target.column < 0 || n.column + target.column >= solo.cuerdas[0].length || n.string + target.string < 0)) {
    return { score: solo, selection: [] };
  }
  const cuerdas = deleteSelectedNotes(solo, replacement).cuerdas.map(row => [...row]);
  const selection = notes.map(n => ({ string: n.string + target.string, column: n.column + target.column }));
  selection.forEach((n, i) => { cuerdas[n.string][n.column] = notes[i].fret; });
  return { score: { ...solo, cuerdas }, selection };
}

export function deleteSelectedNotes(solo, selection) {
  const occupied = selection.filter(n => solo.cuerdas[n.string]?.[n.column] != null);
  if (!occupied.length) return solo;
  const cuerdas = solo.cuerdas.map(row => [...row]);
  occupied.forEach(n => { cuerdas[n.string][n.column] = null; });
  return { ...solo, cuerdas };
}

export function scoreSections(solo) {
  const score = soloScore(solo), measures = scoreMeasures(score);
  const starts = [0, ...score.saltos].sort((a, b) => a - b);
  return starts.map((first, index) => {
    const last = starts[index + 1] ?? measures.length;
    const beat = first * score.pulsos, endBeat = Math.min(last * score.pulsos, score.divisiones.length);
    const start = measures[first].start;
    const end = measures[last]?.start ?? score.cuerdas[0].length;
    return { index, first, last, beat, endBeat, start, end, count: end - start, width: score.anchos?.[index] ?? null };
  });
}

// Keep saved long sections readable instead of squeezing all their cells into
// one staff. Break only between complete rhythmic measures, preserving audio.
export function fitTabLines(solo) {
  const score = soloScore(solo), measures = scoreMeasures(score), bars = barColumns(score);
  const saltos = [], anchos = [];
  for (const section of scoreSections(score)) {
    let start = section.start, lineBars = 0;
    if (section.first) saltos.push(section.first);
    anchos.push(section.width);
    for (const measure of measures.slice(section.first, section.last)) {
      const end = measure.start + measure.count;
      const countBars = bars.filter(column => column > measure.start && column < end).length + 1;
      if (measure.start > start && (end - start > 40 || lineBars + countBars > 10)) {
        saltos.push(measure.index); anchos.push(section.width);
        start = measure.start; lineBars = 0;
      }
      lineBars += countBars;
    }
  }
  return { ...score, saltos, anchos };
}

// Start a new line with ten empty measures, one position per pulse.
export function continueTabLine(solo) {
  const score = fitTabLines(solo), sections = scoreSections(score);
  const divisions = Array(score.pulsos * 10).fill(1);
  if (score.divisiones.length + divisions.length > MAX_SOLO_BEATS) return score;
  const count = divisions.reduce((sum, value) => sum + value, 0);
  const start = score.cuerdas[0].length;
  const newBars = [];
  let column = start;
  divisions.forEach((value, beat) => { if (beat % score.pulsos === 0) newBars.push(column); column += value; });
  return { ...score,
    divisiones: [...score.divisiones, ...divisions],
    cuerdas: score.cuerdas.map(row => [...row, ...Array(count).fill(null)]),
    saltos: [...score.saltos, scoreMeasures(score).length],
    anchos: [...sections.map(section => section.width), 100],
    barras: score.barras ? [...score.barras, ...newBars] : undefined,
  };
}

export function resizeSoloSection(solo, index, width) {
  const sections = scoreSections(solo);
  if (!sections[index] || !Number.isFinite(width)) return solo;
  const anchos = sections.map(section => section.width);
  anchos[index] = Math.max(20, Math.min(100, Math.round(width)));
  return { ...solo, anchos };
}

function assembleSections(solo, sections) {
  const score = soloScore(solo), divisiones = [], saltos = [], anchos = [], barras = [], vibratos = [];
  const cuerdas = score.cuerdas.map(() => []);
  let offset = 0;
  for (const section of sections) {
    if (offset) { saltos.push(divisiones.length / score.pulsos); barras.push(offset); }
    divisiones.push(...score.divisiones.slice(section.beat, section.endBeat));
    anchos.push(section.width);
    score.cuerdas.forEach((row, i) => cuerdas[i].push(...row.slice(section.start, section.end)));
    const remap = column => offset + column - section.start;
    barras.push(...barColumns(score).filter(c => c > section.start && c < section.end).map(remap));
    for (const range of score.vibratos) {
      const inicio = Math.max(section.start, range.inicio), fin = Math.min(section.end - 1, range.fin);
      if (inicio <= fin) vibratos.push({ inicio: remap(inicio), fin: remap(fin) });
    }
    offset += section.count;
  }
  return { ...score, divisiones, saltos, anchos, cuerdas, barras: [...new Set(barras)].sort((a, b) => a - b), vibratos: vibratos.sort((a, b) => a.inicio - b.inicio) };
}

export function moveSoloSection(solo, from, to) {
  const sections = scoreSections(solo);
  if (!sections[from] || !sections[to] || from === to) return solo;
  const [section] = sections.splice(from, 1);
  sections.splice(to, 0, section);
  return assembleSections(solo, sections);
}

export function removeSoloSection(solo, index) {
  const sections = scoreSections(solo);
  if (!sections[index]) return solo;
  if (sections.length === 1) {
    const score = soloScore(solo), divisiones = score.divisiones.slice(0, score.pulsos);
    return { ...score, divisiones, cuerdas: score.cuerdas.map(() => Array(divisiones.reduce((a, b) => a + b, 0)).fill(null)), barras: [], saltos: [], vibratos: [], anchos: [] };
  }
  return assembleSections(solo, sections.filter((_, i) => i !== index));
}
