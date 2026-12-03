import { importPianoMidi } from './piano-midi.js';

export async function transcribeAudio(file, signal, onStatus, mode = 'piano', preserveSource = false) {
  const mp3 = /\.mp3$/i.test(file.name), mp4 = /\.mp4$/i.test(file.name);
  if (!mp3 && !mp4) throw new Error('Selecciona un MP3 o un MP4 con sonido.');
  if (file.size > 128 * 1024 * 1024) throw new Error('Elige un archivo de hasta 128 MB.');
  const response = await fetch(`/api/transcribir?modo=${encodeURIComponent(mode)}`, {
    method: 'POST', headers: { 'Content-Type': mp3 ? 'audio/mpeg' : 'video/mp4' }, body: file, signal,
  });
  if (response.status === 413) throw new Error('Elige un archivo de hasta 128 MB.');
  if (response.status === 429) throw new Error('Hay otra transcripción en curso. Inténtalo cuando termine.');
  if (response.status === 503) throw new Error('La conversión de MP3 y MP4 a MIDI no está disponible en este servidor. Puedes importar un archivo MIDI.');
  if (!response.ok || !response.headers.get('content-type')?.includes('application/x-ndjson'))
    throw new Error('No se pudo conectar con el motor de audio. Vuelve a intentarlo.');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += value || '';
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const message = JSON.parse(line);
        if (message.error) throw new Error(message.error);
        if (message.estado) onStatus(message.estado);
        if (message.midi) {
          const bytes = Uint8Array.from(atob(message.midi), char => char.charCodeAt(0));
          return importPianoMidi(bytes.buffer, preserveSource);
        }
      }
      if (done) throw new Error('Se interrumpió la transcripción. Selecciona el archivo para reintentarlo.');
    }
  } finally {
    reader.releaseLock();
  }
}
