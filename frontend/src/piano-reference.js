import { videoEmbed } from './video.js';

export function pianoReference(value) {
  const media = videoEmbed(value);
  if (media && media.provider !== 'Google Drive') return { ...media,
    sync: ['YouTube', 'SoundCloud'].includes(media.provider),
    notice: media.provider === 'YouTube' ? 'El acompañamiento de YouTube sigue la posición del solo. Grabar, reproducir y pausar controlan también el audio.'
      : media.provider === 'Spotify' || media.provider === 'Apple Music' ? `${media.provider} permite escuchar desde su reproductor, pero este enlace no permite sincronizar una canción con el MIDI. Usa SoundCloud o un archivo de audio para grabar con acompañamiento sincronizado.` : '' };
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !/\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(url.pathname)) return null;
    return { href: url.href, src: url.href, provider: 'Audio', sync: true, kind: 'audio' };
  } catch { return null; }
}

const scripts = new Map();
export function loadPlayerScript(src, ready, callback) {
  if (ready()) return Promise.resolve(ready());
  if (!scripts.has(src)) scripts.set(src, new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => { scripts.delete(src); script.remove(); reject(new Error('El reproductor no respondió.')); }, 15000);
    const done = () => { clearTimeout(timer); resolve(ready()); };
    if (callback) {
      const previous = window[callback];
      window[callback] = (...args) => { previous?.(...args); done(); };
    } else script.onload = done;
    script.onerror = () => { clearTimeout(timer); scripts.delete(src); script.remove(); reject(new Error('No cargó el reproductor.')); };
    script.src = src; script.async = true; document.body.append(script);
  }));
  return scripts.get(src);
}
