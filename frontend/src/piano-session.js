import { grandVoice, prepareGrand } from './grand-piano.js';
import { emptyTake, replacePass, trimTake, sustainLevel, replacementRanges, noteMuted, channelStyle } from './piano-take.js';

export class PianoSession {
  constructor(take = emptyTake) {
    this.take = take;
    this.mode = 'idle';
    this.cursor = 0;
    this.editorCursor = null;
    this.active = new Map();
    this.midiKeys = new Map();
    this.pedals = new Set();
    this.held = new Map();
    this.tails = new Map();
    this.seen = new Set();
    this.trail = [];
    this.undoStack = [];
    this.redoStack = [];
    this.scheduled = new Map();
    this.playRequest = 0;
    this.playbackPending = false;
    this.changed = () => {};
    this.update = () => {};
    this.warn = () => {};
    this.setScore(take);
  }

  setScore(take) {
    this.take = take;
    this.sustain = sustainLevel(take.ajustes);
    this.sustainSeconds = this.sustain * .24;
    this.blocks = [];
    for (let i = 0; i < take.notas.length; i += 128) {
      const notes = take.notas.slice(i, i + 128);
      this.blocks.push({ first: notes[0].inicio, last: Math.max(...notes.map(n => n.fin)), notes });
    }
    this.low = 21;
    this.high = 108;
    this.scoreChannels = new Set();
    for (const n of take.notas) { this.extend(n.tecla); this.scoreChannels.add(n.canal); }
  }

  extend(pitch) {
    if (pitch < this.low) this.low = pitch - pitch % 12;
    if (pitch > this.high) this.high = Math.min(127, pitch - pitch % 12 + 11);
  }

  visit(from, to, fn) {
    for (const block of this.blocks) {
      if (block.first > to) break;
      if (block.last < from) continue;
      for (const note of block.notes) if (note.fin > from && note.inicio <= to) fn(note);
    }
  }

  audio() {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext({ latencyHint: 'interactive' });
        prepareGrand(this.ctx).catch(() => this.warn('Algunas muestras no cargaron. Recarga para recuperar el piano de cola.'));
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => this.warn('Pulsa Sonido para activar el audio.'));
    } catch { this.warn('El navegador no pudo iniciar el audio.'); }
  }

  time(now = performance.now()) {
    if (this.mode === 'play') return this.cursor + Math.max(0, this.ctx.currentTime - this.audioStart) * 1000;
    return this.mode === 'record' ? Math.min(3_600_000, Math.max(this.cursor, this.cursor + now - this.started)) : this.cursor;
  }

  get listening() { return this.editorCursor !== null; }

  listen() {
    if (this.listening || this.mode !== 'idle' || !this.take.duracion) return;
    this.editorCursor = this.cursor;
    this.silence();
    this.seek(0);
    return this.play();
  }

  leaveListening() {
    if (!this.listening) return;
    const position = this.editorCursor;
    this.editorCursor = null;
    this.seek(position);
  }

  midiInput(event, now) {
    if (!event) return;
    const { type, channel, pitch } = event;
    const id = channel * 128 + pitch;
    if (type === 'on') this.midiKeys.set(id, { channel, pitch, wall: now });
    if (type === 'off') this.midiKeys.delete(id);
    this.input(event, now);
    if (type === 'clear') this.clearMidiKeys(channel);
  }

  clearMidiKeys(channel) {
    for (const [id, key] of this.midiKeys) if (!channel || key.channel === channel) this.midiKeys.delete(id);
  }

  input(e, now = performance.now()) {
    if (!e || this.listening || this.mode === 'loading') return;
    if (this.mode === 'play' && e.type === 'on' && (!this.punchEnabled || !this.replacementAt(this.time(now)))) return;
    if (this.mode === 'play' && !this.punchEnabled) return;
    const { channel, pitch } = e;
    const id = channel * 128 + pitch;
    if (e.type === 'pedal') {
      if (e.down) this.pedals.add(channel);
      else {
        this.pedals.delete(channel);
        for (const [k, voice] of this.held) if (voice.channel === channel) { voice.stop?.(); this.held.delete(k); }
      }
    } else if (e.type === 'clear') this.silence(now, channel);
    else if (e.type === 'off') {
      this.release(id, now);
    } else if (e.type === 'on') {
      this.release(id, now);
      this.held.get(id)?.stop?.(); this.held.delete(id);
      this.extend(pitch);
      const voice = { channel, pitch, velocity: e.velocity, wall: now, start: Math.round(this.time(now)),
        replacement: this.mode === 'play' ? this.replacementAt(this.time(now)) : null,
        stop: this.ctx && !this.take.canales[channel]?.desactivado ? grandVoice(this.ctx, pitch, e.velocity) : null };
      this.active.set(id, voice);
      this.lastKey = [channel, pitch];
      if (!this.seen.has(channel)) { this.seen.add(channel); this.update(); }
    }
  }

  release(id, now) {
    const voice = this.active.get(id);
    if (!voice) return;
    if (this.pedals.has(voice.channel)) this.held.set(id, voice);
    else {
      voice.stop?.(this.ctx ? this.ctx.currentTime + this.sustainSeconds : undefined);
      if (this.ctx && this.sustain) {
        this.tails.set(voice, setTimeout(() => this.tails.delete(voice), (this.sustainSeconds + .4) * 1000));
      }
    }
    this.active.delete(id);
    this.trail.push({ ...voice, endWall: now });
    if (this.mode === 'play' && voice.replacement) {
      const [from, to] = voice.replacement;
      const inicio = Math.max(from, voice.start), fin = Math.min(to, Math.max(inicio + 1, Math.round(this.time(now))));
      if (fin > inicio) (this.livePass ||= []).push({ canal: voice.channel, tecla: voice.pitch,
        velocidad: voice.velocity, inicio, fin });
    }
    if (this.mode === 'record') this.pass.push({ canal: voice.channel, tecla: voice.pitch,
      velocidad: voice.velocity, inicio: voice.start, fin: Math.max(voice.start + 1, Math.round(this.time(now))) });
  }

  silence(now = performance.now(), channel) {
    this.clearMidiKeys(channel);
    for (const [id, v] of this.active) if (!channel || channel === v.channel) this.release(id, now);
    for (const [id, v] of this.held) if (!channel || channel === v.channel) { v.stop?.(); this.held.delete(id); }
    for (const [voice, timer] of this.tails) if (!channel || voice.channel === channel) {
      clearTimeout(timer); voice.stop?.(); this.tails.delete(voice);
    }
    if (channel) this.pedals.delete(channel);
    else this.pedals.clear();
  }

  remember() {
    this.redoStack = [];
    this.undoStack.push({ take: this.take, cursor: this.editorCursor ?? this.cursor, seen: new Set(this.seen) });
    if (this.undoStack.length > 12) this.undoStack.shift();
  }

  commit(take) {
    this.setScore(take);
    this.changed(take);
    this.update();
  }

  edit(take) {
    if (take === this.take || this.listening || this.mode !== 'idle') return;
    this.remember();
    this.commit(take);
  }

  editListening(take) {
    if (!this.listening || take === this.take) return;
    this.remember();
    this.commit(take);
  }

  toggleChannel(channel) {
    const style = channelStyle(this.take, channel);
    const desactivado = !style.desactivado;
    if (desactivado) {
      for (const voices of [this.active.values(), this.held.values(), this.tails.keys()]) {
        for (const voice of voices) if (voice.channel === channel) { voice.stop?.(); voice.stop = null; }
      }
    }
    this.remember();
    this.commit({ ...this.take, canales: { ...this.take.canales, [channel]: { ...style, desactivado } } });
  }

  removeChannel(channel) {
    if (!this.listening && this.mode !== 'idle') return;
    this.remember();
    this.silence(performance.now(), channel);
    this.seen.delete(channel);
    this.trail = this.trail.filter(v => v.channel !== channel);
    if (this.lastKey?.[0] === channel) this.lastKey = null;
    const canales = { ...this.take.canales };
    delete canales[channel];
    const teclas = Object.fromEntries(Object.entries(this.take.teclas).filter(([key]) => !key.startsWith(channel + ':')));
    this.commit({ ...this.take, canales, teclas, notas: this.take.notas.filter(n => n.canal !== channel) });
  }

  record(countIn = false) {
    if (this.listening) return;
    this.pause();
    this.silence();
    this.audio();
    if (countIn) {
      this.mode = 'countdown';
      this.countdown = 1;
      this.update();
      this.countTimer = setInterval(() => {
        if (this.countdown < 3) { this.countdown++; this.update(); }
        else { clearInterval(this.countTimer); this.beginRecord(); }
      }, 1000);
    } else this.beginRecord();
  }

  beginRecord() {
    const request = this.playRequest;
    const start = () => {
      if (request !== this.playRequest) return;
      this.startRecord();
    };
    if (this.reference?.enabled('record')) {
      this.mode = 'loading'; this.update();
      this.reference.start(this.cursor).then(start).catch(() => {
        if (request !== this.playRequest) return;
        this.pause(); this.warn('No empezó el acompañamiento. Reintenta desde Ajustes o usa otro enlace.');
      });
    } else start();
  }

  replacementAt(position) { return replacementRanges(this.take).find(([a, b]) => position >= a && position < b); }

  checkpoint() {
    if (this.mode !== 'record' && !(this.mode === 'play' && this.livePass?.length)) return;
    const position = Math.min(3_600_000, Math.round(this.time()));
    if (this.mode === 'play') {
      this.changed({ ...this.take, notas: this.take.notas.concat(this.livePass).sort((a, b) => a.inicio - b.inicio) });
      return;
    }
    const incoming = this.pass.slice();
    for (const voice of this.active.values()) {
      if (position > voice.start) incoming.push({ canal: voice.channel, tecla: voice.pitch,
        velocidad: voice.velocity, inicio: voice.start, fin: position });
    }
    this.changed(replacePass(this.take, this.cursor, position, incoming));
  }

  startRecord() {
    this.silence();
    this.pass = [];
    this.trail = [];
    this.started = performance.now();
    this.mode = 'record';
    const checkpoint = () => {
      if (this.mode !== 'record') return;
      if (this.time() >= 3_600_000) { this.pause(); return; }
      this.checkpoint(); this.checkpointTimer = setTimeout(checkpoint, 1500);
    };
    this.checkpointTimer = setTimeout(checkpoint, 1500);
    this.update();
  }

  pause() {
    this.playRequest++;
    this.playbackPending = false;
    clearTimeout(this.checkpointTimer);
    this.reference?.pause();
    clearInterval(this.countTimer);
    if (this.mode === 'countdown') this.mode = 'idle';
    const position = Math.round(this.time());
    if (this.mode === 'loading') this.mode = 'idle';
    if (this.mode === 'record') {
      this.silence();
      this.mode = 'idle';
      if (this.pass.length || position > this.cursor) {
        this.remember();
        const end = this.pass.reduce((end, n) => Math.max(end, n.fin), position);
        const take = replacePass(this.take, this.cursor, end, this.pass);
        this.cursor = end;
        this.commit(take);
      }
      this.pass = [];
      this.trail = [];
    } else if (this.mode === 'play') {
      this.silence();
      clearInterval(this.timer);
      for (const stop of this.scheduled.values()) stop();
      this.scheduled.clear();
      this.cursor = Math.min(position, this.take.duracion);
      this.mode = 'idle';
      if (this.livePass?.length) {
        this.remember();
        const notes = this.take.notas.concat(this.livePass).sort((a, b) => a.inicio - b.inicio);
        this.livePass = []; this.commit({ ...this.take, notas: notes });
      }
    }
    this.reference?.seek?.(this.cursor);
    this.update();
    return this.take;
  }

  async play() {
    this.pause();
    this.silence();
    this.audio();
    if (!this.ctx || !this.take.duracion) return;
    this.mode = 'loading';
    this.playbackPending = true;
    this.update();
    const request = this.playRequest;
    try {
      await Promise.all([this.ctx.resume(), prepareGrand(this.ctx, [...new Set(this.take.notas.map(n => n.tecla))])]);
      if (request !== this.playRequest) return;
      if (this.cursor >= this.take.duracion) this.cursor = 0;
      if (!this.listening && this.reference?.enabled('play')) await this.reference.start(this.cursor);
    } catch {
      if (request === this.playRequest) {
        this.pause();
        this.warn('No se pudo iniciar el piano o el acompañamiento. Revisa Ajustes y vuelve a reproducir.');
      }
      return;
    }
    if (request !== this.playRequest) return;
    if (this.cursor >= this.take.duracion) this.cursor = 0;
    this.audioStart = this.ctx.currentTime;
    this.playbackPending = false;
    this.mode = 'play'; this.livePass = [];
    let score, next = 0;
    const schedule = note => {
      if (noteMuted(this.take, note) || this.scheduled.has(note)) return;
      const start = this.audioStart + (note.inicio - this.cursor) / 1000;
      const now = this.ctx.currentTime;
      const end = this.audioStart + (note.fin - this.cursor) / 1000;
      if (end <= now) return;
      const stop = grandVoice(this.ctx, note.tecla, note.velocidad, Math.max(now, start), Math.max(0, now - start));
      stop(end + this.sustainSeconds);
      this.scheduled.set(note, stop);
    };
    const tick = () => {
      const pos = this.time();
      if (score !== this.take) {
        const edited = score !== undefined;
        score = this.take;
        if (edited) {
          const kept = new Set(score.notas);
          for (const [note, stop] of this.scheduled) {
            if (!kept.has(note) || noteMuted(score, note)) {
              stop();
              this.scheduled.delete(note);
            }
          }
        }
        const from = edited ? pos : this.cursor;
        let low = 0, high = score.notas.length;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (score.notas[middle].inicio < from) low = middle + 1;
          else high = middle;
        }
        next = low;
        this.visit(from, from, note => { if (note.inicio < from) schedule(note); });
      }
      for (const [id, voice] of this.active) if (voice.replacement && pos >= voice.replacement[1]) this.release(id, performance.now());
      if (this.livePass.length && pos - (this.lastCheckpoint || 0) > 1500) { this.lastCheckpoint = pos; this.checkpoint(); }
      if (pos >= this.take.duracion + this.sustainSeconds * 1000) { this.pause(); return; }
      for (const n of this.scheduled.keys()) if (n.fin + this.sustainSeconds * 1000 + 400 < pos) this.scheduled.delete(n);
      while (next < this.take.notas.length && this.take.notas[next].inicio < pos + 100) schedule(this.take.notas[next++]);
    };
    this.timer = setInterval(tick, 25);
    tick();
    this.update();
  }

  seek(ms) {
    this.pause();
    this.cursor = Math.max(0, Math.min(this.take.duracion, Math.round(ms)));
    this.reference?.seek(this.cursor);
    this.trail = [];
    this.update();
  }

  trim() {
    this.pause();
    this.remember();
    this.commit(trimTake(this.take, this.cursor));
  }

  undo() {
    if (!this.listening) this.pause();
    const previous = this.undoStack.pop();
    if (previous) {
      this.redoStack.push({ take: this.take, cursor: this.editorCursor ?? this.cursor, seen: new Set(this.seen) });
      this.seen = previous.seen;
      if (!this.listening) this.cursor = previous.cursor;
      this.commit(previous.take);
    }
  }

  redo() {
    if (!this.listening) this.pause();
    const next = this.redoStack.pop();
    if (next) {
      this.undoStack.push({ take: this.take, cursor: this.editorCursor ?? this.cursor, seen: new Set(this.seen) });
      this.seen = next.seen;
      if (!this.listening) this.cursor = next.cursor;
      this.commit(next.take);
    }
  }

  dispose() {
    this.pause();
    this.silence();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
