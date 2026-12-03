export const emptyTake = { nombre: 'Solo de piano', notas: [], duracion: 0, canales: {}, teclas: {} };
const palette = ['#a68aff', '#ffc056', '#52dbbe', '#69b8ff', '#f48dbf', '#c0da65', '#ff916e', '#83e3fa',
  '#cf96f4', '#e9bc95', '#9fe59c', '#dba8df', '#f2dc6b', '#91a7ff', '#ec8b91', '#69d5e0'];
export const channelStyle = (take, ch) => take.canales?.[ch] ?? { nombre: `Canal ${ch}`, color: palette[ch - 1] };
export const keyStyle = (take, ch, pitch) => take.teclas?.[`${ch}:${pitch}`] ?? channelStyle(take, ch);
export const noteColor = (take, note) => note.color ?? keyStyle(take, note.canal, note.tecla).color;
export const noteMuted = (take, note) => !!(note.desactivada || take.canales?.[note.canal]?.desactivado);
export const pitchName = pitch => ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'][pitch % 12] + (Math.floor(pitch / 12) - 1);
export const clockLabel = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${Math.floor(ms / 100) % 10}`;

// Punch into just the recorded time span, retaining both ends of crossing notes.
export function replacePass(take, from, to, incoming) {
  const kept = [];
  for (const note of take.notas) {
    if (note.fin <= from || note.inicio >= to) kept.push(note);
    else {
      if (note.inicio < from) kept.push({ ...note, fin: from });
      if (note.fin > to) kept.push({ ...note, inicio: to });
    }
  }
  return { ...take, notas: kept.concat(incoming).sort((a, b) => a.inicio - b.inicio),
    duracion: Math.max(take.duracion, to) };
}

export function trimTake(take, at) {
  return { ...take, duracion: at, notas: take.notas.filter(n => n.inicio < at)
    .map(n => n.fin > at ? { ...n, fin: at } : n) };
}

export function movePianoNotes(take, selection, timeDelta, pitchDelta) {
  const chosen = new Set(selection);
  const notes = take.notas.filter(n => chosen.has(n));
  if (!notes.length) return { take, selection: [] };
  let first = notes[0].inicio, last = notes[0].fin;
  let low = notes[0].tecla, high = low;
  for (const note of notes) {
    first = Math.min(first, note.inicio);
    last = Math.max(last, note.fin);
    low = Math.min(low, note.tecla);
    high = Math.max(high, note.tecla);
  }
  const dt = Math.max(-first, Math.min(3_600_000 - last, Math.round(timeDelta)));
  const dp = Math.max(-low, Math.min(127 - high, Math.round(pitchDelta)));
  if (!dt && !dp) return { take, selection: notes };
  const moved = notes.map(n => ({ ...n, inicio: n.inicio + dt, fin: n.fin + dt, tecla: n.tecla + dp }));
  const replacements = new Map(notes.map((n, i) => [n, moved[i]]));
  return { take: { ...take, notas: take.notas.map(n => replacements.get(n) || n).sort((a, b) => a.inicio - b.inicio),
    duracion: Math.max(take.duracion, last + dt) }, selection: moved };
}

export function deletePianoNotes(take, selection) {
  const chosen = new Set(selection);
  const notas = take.notas.filter(n => !chosen.has(n));
  return notas.length === take.notas.length ? take : { ...take, notas };
}

export function pianoRange(octaves, start = 3) {
  if (octaves === 'full') return { low: 21, high: 108 };
  const count = Math.max(1, Math.min(7, Number(octaves) || 1));
  const low = (Math.max(0, Math.min(9 - count, Number(start) || 0)) + 1) * 12;
  return { low, high: low + count * 12 - 1 };
}

// Some USB drivers timestamp immediate packets with zero or a different clock.
export function midiTime(stamp, received) {
  return stamp > 0 && stamp <= received && received - stamp < 1000 ? stamp : received;
}

export function midiEvent(data) {
  if (!data || data.length !== 3 || data[1] > 127 || data[2] > 127) return null;
  const [status, pitch, velocity] = data, type = status & 0xf0, channel = (status & 15) + 1;
  if (type === 0x90 && velocity) return { type: 'on', channel, pitch, velocity };
  if (type === 0x80 || type === 0x90) return { type: 'off', channel, pitch };
  if (type === 0xb0 && pitch === 64) return { type: 'pedal', channel, down: velocity >= 64 };
  if (type === 0xb0 && (pitch === 120 || pitch === 123)) return { type: 'clear', channel };
  return null;
}

export function sustainLevel(settings = {}) {
  if (Number.isFinite(settings?.nivelSustain)) return Math.max(0, Math.min(9, Math.round(settings.nivelSustain)));
  return settings?.sustain === false ? 0 : 5;
}

export function replacementRanges(take) {
  const lines = [...(take.reemplazos || [])].sort((a, b) => a - b), ranges = [];
  for (let i = 0; i < lines.length; i += 2) ranges.push([lines[i], lines[i + 1] ?? take.duracion]);
  return ranges;
}
export function setReplacementLines(take, lines) {
  const reemplazos = [...new Set(lines.map(t => Math.max(0, Math.min(take.duracion, Math.round(t)))))].sort((a, b) => a - b);
  return { ...take, reemplazos };
}
export function replacementNoteCount(take, from = 0) {
  const ranges = replacementRanges(take);
  return take.notas.filter(n => ranges.some(([start, end]) => n.fin > Math.max(start, from) && n.inicio < end && end > from)).length;
}
export function applyReplacement(take, from = 0) {
  let next = take;
  for (const [start, end] of replacementRanges(take)) {
    if (end > Math.max(start, from)) next = replacePass(next, Math.max(start, from), end, []);
  }
  return next;
}
export function replacementDragTime(take, index, origin, deltaY, scale, deltaEnd = 0) {
  const lines = take.reemplazos || [];
  const low = index > 0 ? lines[index - 1] + 1 : 0;
  const high = index + 1 < lines.length ? lines[index + 1] - 1 : take.duracion;
  return Math.max(low, Math.min(high, origin + Math.round((deltaY / scale + deltaEnd) / 25) * 25));
}
export function replacementCue(take, position) {
  for (const [start, end] of replacementRanges(take)) {
    if (position < start && start - position <= 3000) return `${Math.ceil((start - position) / 1000)} · Toca`;
    if (position >= start && position < Math.min(start + 700, end)) return 'Toca';
    if (position < end && end - position <= 3000) return `${Math.ceil((end - position) / 1000)} · Fin`;
    if (position >= end && position < end + 700) return 'Fin';
  }
  return '';
}
