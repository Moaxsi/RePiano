import { useEffect, useRef, useState } from 'react';
import { soloEvents, soloScore, scoreColumns } from './guitar-solos.js';
import { pluck, stringBuffer } from './solo-audio.js';

export default function useSoloPlayback(solo, onTime) {
  const engine = useRef(null), callback = useRef(onTime), generation = useRef(0);
  callback.current = onTime;
  const [state, setState] = useState('stopped');
  const [error, setError] = useState('');
  const position = useRef(0);
  const [column, setColumn] = useState(0);
  const stop = () => {
    generation.current++;
    const current = engine.current;
    if (current) {
      clearInterval(current.timer); cancelAnimationFrame(current.frame);
      current.voices.forEach(cancel => cancel());
      current.context.close().catch(() => {});
      engine.current = null;
    }
    position.current = 0; setColumn(0);
    setState('stopped'); callback.current?.(0, false);
  };
  useEffect(() => { stop(); return stop; }, [solo]); // Score edits invalidate the scheduled sound and cursor together.
  const play = async () => {
    const token = ++generation.current;
    try {
      let current = engine.current;
      if (current) {
        if (state === 'playing') {
          await current.context.suspend();
          if (token === generation.current) setState('paused');
          return;
        }
        await current.context.resume();
        if (token === generation.current) setState('playing');
        return;
      }
      const score = soloScore(solo), timeline = scoreColumns(score), context = new AudioContext();
      current = { context, events: soloEvents(score), voices: [], buffers: new Map(), index: 0 };
      engine.current = current;
      setState('loading');
      await context.resume();
      if (token !== generation.current) return;
      // Generate only the pitches used in the piece, once per playback.
      for (const note of current.events) if (!current.buffers.has(note.midi)) current.buffers.set(note.midi, stringBuffer(context, note.midi));
      current.origin = context.currentTime + .08 - position.current;
      current.start = position.current;
      current.index = current.events.findIndex(note => note.time >= position.current);
      if (current.index < 0) current.index = current.events.length;
      current.total = score.divisiones.length * 60 / score.tempo;
      const schedule = () => {
        while (current.index < current.events.length && current.events[current.index].time + current.origin < context.currentTime + .15) {
          const note = current.events[current.index++];
          current.voices.push(pluck(context, current.buffers.get(note.midi), current.origin + note.time, note.duration, note.modulation, .23));
        }
      };
      const frame = () => {
        const elapsed = Math.max(current.start, context.currentTime - current.origin);
        if (elapsed >= current.total) { stop(); return; }
        position.current = Math.max(0, elapsed);
        setColumn(timeline.findLast(c => c.time <= position.current)?.column ?? 0);
        callback.current?.(position.current);
        current.frame = requestAnimationFrame(frame);
      };
      schedule(); current.timer = setInterval(schedule, 25); current.frame = requestAnimationFrame(frame);
      setError(''); setState('playing');
    } catch {
      stop(); setError('No se pudo iniciar el audio. Pulsa Reproducir para intentarlo otra vez.');
    }
  };
  const seek = time => {
    const columns = scoreColumns(solo), end = columns.at(-1)?.time ?? 0;
    position.current = Math.max(0, Math.min(end, time));
    setColumn(columns.findLast(c => c.time <= position.current)?.column ?? 0);
    const current = engine.current;
    if (current) {
      current.voices.forEach(cancel => cancel()); current.voices = [];
      current.origin = current.context.currentTime + .03 - position.current;
      current.start = position.current;
      current.index = current.events.findIndex(note => note.time >= position.current);
      if (current.index < 0) current.index = current.events.length;
    }
    callback.current?.(position.current);
  };
  return { state, play, stop, seek, column, error };
}
