import { useEffect, useRef, useState } from 'react';

import { prepareGrand, grandVoice } from './grand-piano.js';

export default function useChordSound() {
  const context = useRef(null);
  const [error, setError] = useState('');
  useEffect(() => () => { context.current?.close().catch(() => {}); }, []);
  const play = async (notes, guitar = false) => {
    if (!notes.length) return;
    try {
      context.current ||= new AudioContext();
      const ctx = context.current;
      await ctx.resume();
      setError('');
      if (!guitar) {
        await prepareGrand(ctx, notes);
        const start = ctx.currentTime;
        for (const pitch of notes) grandVoice(ctx, pitch, 108, start)(start + 1.45);
        return;
      }
      notes.forEach((n, index) => {
        const gain = ctx.createGain();
        const start = ctx.currentTime + index * 0.035;
        const level = 0.24 / Math.sqrt(notes.length);
        const frequency = 440 * 2 ** ((n - 69) / 12);
        const period = Math.round(ctx.sampleRate / frequency);
        const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 2.8), ctx.sampleRate);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < period; i++) samples[i] = Math.random() * 2 - 1;
        for (let i = period; i < samples.length; i++) samples[i] = 0.498 * (samples[i - period] + samples[i - period + 1]);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(level, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 2.7);
        source.connect(gain); gain.connect(ctx.destination);
        source.start(start); source.stop(start + 2.8);
        source.onended = () => { source.disconnect(); gain.disconnect(); };
      });
    } catch { setError('El sonido no está disponible en este navegador.'); }
  };
  return { play, error };
}
