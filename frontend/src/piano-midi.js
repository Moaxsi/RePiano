import { parseMidi } from 'midi-file';
import { noteMuted, emptyTake, channelStyle } from './piano-take.js';

const maxDuration = 3_600_000;
const maxNotes = 100_000;
const defaultTempo = 500_000;
const invalidFile = () => new Error('Elige un archivo MIDI válido (.mid o .midi).');

function readTracks(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 14 || view.getUint32(0) !== 0x4d546864 || view.getUint32(4) < 6) throw invalidFile();
  const count = view.getUint16(10);
  let offset = 8 + view.getUint32(4);
  for (let i = 0; i < count; i++) {
    if (offset + 8 > view.byteLength || view.getUint32(offset) !== 0x4d54726b) throw invalidFile();
    offset += 8 + view.getUint32(offset + 4);
  }
  if (!count || offset > view.byteLength) throw invalidFile();
  try {
    const parsed = parseMidi(new Uint8Array(buffer));
    if (parsed.tracks.some(track => track.at(-1)?.type !== 'endOfTrack')) throw invalidFile();
    return parsed;
  } catch {
    throw invalidFile();
  }
}

export function importPianoMidi(buffer, preserveSource = false, includeTrack = false) {
  const { header, tracks } = readTracks(buffer);
  if (header.format === 2) throw new Error('Elige un MIDI de formato 0 o 1. El formato 2 contiene secuencias independientes.');
  if (![0, 1].includes(header.format) || (header.format === 0 && tracks.length !== 1)) throw invalidFile();
  const { ticksPerBeat, framesPerSecond, ticksPerFrame } = header;
  if (!ticksPerBeat && (!ticksPerFrame || ![24, 25, 29, 30].includes(framesPerSecond))) throw invalidFile();
  const frameRate = framesPerSecond === 29 ? 30_000 / 1001 : framesPerSecond;
  let msPerTick = ticksPerBeat ? defaultTempo / ticksPerBeat / 1000 : 1000 / (frameRate * ticksPerFrame);

  const timeline = [], canales = {};
  for (const [track, events] of tracks.entries()) {
    const trackName = events.find(event => event.type === 'trackName')?.text;
    const channelNotes = new Set(events.filter(event => event.type === 'noteOn').map(event => event.channel));
    for (const channel of channelNotes) {
      const canal = channel + 1;
      const program = events.find(event => event.channel === channel && ['programChange', 'noteOn'].includes(event.type));
      if (canales[canal] || (!trackName && program?.type !== 'programChange')) continue;
      const style = { ...channelStyle(emptyTake, canal) };
      if (trackName && channelNotes.size === 1) {
        try { style.nombre = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(trackName, c => c.charCodeAt(0))).slice(0, 60); }
        catch { style.nombre = trackName.slice(0, 60); }
      }
      if (program?.type === 'programChange') style.programa = program.programNumber;
      canales[canal] = style;
    }
    let tick = 0;
    for (const event of events) {
      if (!Number.isInteger(event.deltaTime) || event.deltaTime < 0 || event.deltaTime > 0x0fffffff) throw invalidFile();
      tick += event.deltaTime;
      if (['noteOn', 'noteOff', 'setTempo', 'endOfTrack'].includes(event.type) ||
          (event.type === 'controller' && [64, 120, 121, 123].includes(event.controllerType))) {
        timeline.push({ event, tick, track });
      }
    }
  }
  timeline.sort((a, b) => a.tick - b.tick);

  const notas = [], active = new Map();
  const pedal = Array.from({ length: 16 }, () => ({ down: false, released: [] }));
  let previousTick = 0, time = 0, count = 0, duracion = 0;
  const finish = (note, at) => {
    const fin = Math.max(note.inicio + 1, at);
    if (fin > maxDuration) throw new Error('El solo MIDI puede durar hasta una hora.');
    duracion = Math.max(duracion, fin);
    notas.push({ ...note, fin });
  };
  const release = (note, at) => {
    const sustain = pedal[note.canal - 1];
    if (sustain.down) sustain.released.push(note);
    else finish(note, at);
  };

  for (const { event, tick, track } of timeline) {
    time += (tick - previousTick) * msPerTick;
    previousTick = tick;
    const at = Math.round(time), { channel, noteNumber, velocity } = event;
    if (at > maxDuration) throw new Error('El solo MIDI puede durar hasta una hora.');
    duracion = Math.max(duracion, at);
    switch (event.type) {
      case 'setTempo':
        if (!event.microsecondsPerBeat) throw invalidFile();
        if (ticksPerBeat) msPerTick = event.microsecondsPerBeat / ticksPerBeat / 1000;
        break;
      case 'noteOn':
      case 'noteOff': {
        if (!Number.isInteger(noteNumber) || noteNumber > 127 || !Number.isInteger(velocity) || velocity > 127) throw invalidFile();
        const key = track * 2048 + channel * 128 + noteNumber;
        if (event.type === 'noteOn') {
          if (++count > maxNotes) throw new Error('Elige un MIDI de hasta 100 000 notas.');
          if (!active.has(key)) active.set(key, { channel, notes: [], read: 0 });
          active.get(key).notes.push({ ...(includeTrack ? { pista: track } : {}), tecla: noteNumber, canal: channel + 1, velocidad: velocity, inicio: at });
        } else {
          const queue = active.get(key);
          if (queue) {
            release(queue.notes[queue.read++], at);
            if (queue.read === queue.notes.length) active.delete(key);
          }
        }
        break;
      }
      case 'controller': {
        if (!Number.isInteger(event.value) || event.value > 127) throw invalidFile();
        const sustain = pedal[channel];
        const control = event.controllerType;
        if (control === 64 || control === 121) sustain.down = control === 64 && event.value >= 64;
        if (!sustain.down || control === 120) {
          for (const note of sustain.released) finish(note, at);
          sustain.released = [];
        }
        if (control === 120 || control === 123) {
          for (const [key, queue] of active) {
            if (queue.channel !== channel) continue;
            for (const note of queue.notes.slice(queue.read)) {
              if (control === 120) finish(note, at);
              else release(note, at);
            }
            active.delete(key);
          }
        }
        break;
      }
    }
  }
  const end = Math.round(time);
  for (const queue of active.values()) for (const note of queue.notes.slice(queue.read)) finish(note, end);
  for (const { released } of pedal) for (const note of released) finish(note, end);
  if (!notas.length) throw new Error('El archivo MIDI no contiene notas. Selecciona otro archivo.');
  notas.sort((a, b) => a.inicio - b.inicio);
  const take = { ...emptyTake, notas, duracion, canales };
  if (preserveSource) take.midiOriginal = buffer;
  return take;
}

export function midiSoloName(fileName, solos) {
  const base = fileName.replace(/\.(midi?|mp[34])$/i, '').trim() || 'Solo MIDI';
  const names = new Set(solos.map(solo => solo.nombre.trim().toLowerCase()));
  let name = base.slice(0, 80).trimEnd();
  for (let i = 2; names.has(name.toLowerCase()); i++) {
    const suffix = ` (${i})`;
    name = base.slice(0, 80 - suffix.length).trimEnd() + suffix;
  }
  return name;
}

function writeDelta(bytes, delta) {
  for (let shift = 21; shift > 0; shift -= 7) {
    if (delta >= 1 << shift) bytes.push(0x80 | ((delta >>> shift) & 0x7f));
  }
  bytes.push(delta & 0x7f);
}

function writeTrack(events, duration, prefix = []) {
  events.sort((a, b) => a.at - b.at || a.status - b.status);
  const bytes = [...prefix];
  let previous = 0;
  for (const { at, status, pitch, velocity } of events) {
    writeDelta(bytes, at - previous);
    bytes.push(status, pitch, velocity);
    previous = at;
  }
  writeDelta(bytes, duration - previous);
  bytes.push(0xff, 0x2f, 0);
  return bytes;
}

function matchesSource(take, source) {
  if (take.duracion !== source.duracion || take.notas.length !== source.notas.length) return false;
  const channels = new Set([...Object.keys(take.canales || {}), ...Object.keys(source.canales)]);
  for (const key of channels) {
    const current = channelStyle(take, key), original = channelStyle(source, key);
    if (current.nombre !== original.nombre || current.programa !== original.programa) return false;
  }
  return take.notas.every((n, i) => {
    const other = source.notas[i];
    return n.inicio === other.inicio && n.fin === other.fin && n.tecla === other.tecla &&
      n.velocidad === other.velocidad && n.canal === other.canal;
  });
}

export function exportPianoMidi(take) {
  const audible = take.notas.filter(note => !noteMuted(take, note));
  if (audible.length === take.notas.length && take.midiOriginal instanceof ArrayBuffer && matchesSource(take, importPianoMidi(take.midiOriginal))) {
    return new Uint8Array(take.midiOriginal);
  }
  const name = new TextEncoder().encode(take.nombre.trim() || emptyTake.nombre);
  const headerEvents = [0, 0xff, 0x03];
  writeDelta(headerEvents, name.length);
  headerEvents.push(...name, 0, 0xff, 0x51, 3, defaultTempo >> 16, (defaultTempo >> 8) & 0xff, defaultTempo & 0xff);
  const channels = new Map(), endsByKey = new Map();
  const notes = audible.sort((a, b) => a.inicio - b.inicio || a.fin - b.fin);
  let duration = take.duracion;
  for (const { tecla, canal, velocidad, inicio, fin } of notes) {
    const key = canal * 128 + tecla;
    if (!endsByKey.has(key)) endsByKey.set(key, []);
    const ends = endsByKey.get(key);
    // Note-off events in a track pair with note-ons in order. Put nested notes in parallel tracks.
    let low = 0, high = ends.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (ends[middle] > fin) low = middle + 1;
      else high = middle;
    }
    ends[low] = fin;
    if (!channels.has(canal)) channels.set(canal, []);
    const lanes = channels.get(canal);
    const events = lanes[low] ?? (lanes[low] = []);
    const channel = canal - 1;
    events.push({ at: inicio, status: 0x90 | channel, pitch: tecla, velocity: velocidad },
      { at: fin, status: 0x80 | channel, pitch: tecla, velocity: 0 });
    duration = Math.max(duration, fin);
  }
  const lanes = [];
  for (const [canal, channelLanes] of channels) {
    const style = take.canales?.[canal], prefix = [];
    if (style?.nombre) {
      const label = new TextEncoder().encode(style.nombre);
      prefix.push(0, 0xff, 3);
      writeDelta(prefix, label.length);
      prefix.push(...label);
    }
    if (Number.isInteger(style?.programa)) prefix.push(0, 0xc0 | (canal - 1), style.programa);
    for (const events of channelLanes) lanes.push({ events, prefix });
  }
  const format = lanes.length > 1 || lanes[0]?.prefix.length ? 1 : 0;
  const tracks = format === 1 ? [writeTrack([], duration, headerEvents), ...lanes.map(lane => writeTrack(lane.events, duration, lane.prefix))]
    : [writeTrack(lanes[0]?.events || [], duration, headerEvents)];
  if (tracks.length > 65_535) throw new Error('Hay demasiadas notas superpuestas para exportar este solo.');
  const bytes = new Uint8Array(tracks.reduce((size, track) => size + 8 + track.length, 14));
  const header = new DataView(bytes.buffer);
  header.setUint32(0, 0x4d546864);
  header.setUint32(4, 6);
  header.setUint16(8, format);
  header.setUint16(10, tracks.length);
  // At 120 BPM and 500 ticks per beat each tick is one millisecond.
  header.setUint16(12, 500);
  let offset = 14;
  for (const track of tracks) {
    header.setUint32(offset, 0x4d54726b);
    header.setUint32(offset + 4, track.length);
    bytes.set(track, offset + 8);
    offset += 8 + track.length;
  }
  return bytes;
}

export function downloadPianoMidi(take) {
  const name = (take.nombre.trim() || emptyTake.nombre).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
  const url = URL.createObjectURL(new Blob([exportPianoMidi(take)], { type: 'audio/midi' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.mid`;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
