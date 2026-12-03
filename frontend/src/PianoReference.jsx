import { useEffect, useRef, useState } from 'react';
import { pianoReference, loadPlayerScript } from './piano-reference.js';
import { resolveSoundCloud } from './video.js';

// One transport adapter per solo. Closing settings never destroys the player.
export default function PianoReference({ session, settings, onStatus, retryRef }) {
  const media = pianoReference(settings.audioUrl), host = useRef(null), config = useRef(settings);
  const [status, setStatus] = useState('Preparando acompañamiento…');
  const [attempt, setAttempt] = useState(0);
  config.current = settings;
  useEffect(() => { onStatus?.(status); }, [status, onStatus]);
  useEffect(() => {
    if (retryRef) retryRef.current = () => setAttempt(a => a + 1);
    return () => { if (retryRef) retryRef.current = null; };
  }, [retryRef]);
  useEffect(() => {
    if (!media) return;
    let disposed = false, player, adapter, readyTimer, startTimer, driftTimer, pending;
    let initialized = false, started = false, correcting = false, failed = false;
    const abort = new AbortController();
    const node = host.current;
    node.replaceChildren(); setStatus('Preparando acompañamiento…');
    const offset = () => Number(config.current.inicioAudioMs) || 0;
    const begin = () => {
      if (!initialized || !pending || disposed) return;
      adapter.seek(pending.ms + offset());
      Promise.resolve(adapter.play()).catch(fail);
    };
    const ready = () => {
      if (disposed || initialized) return;
      initialized = true; clearTimeout(readyTimer);
      setStatus(media.sync ? 'Acompañamiento listo' : 'Escucha de referencia');
      if (pending) begin();
      else {
        adapter?.pause();
        if (media.provider !== 'YouTube') adapter?.seek(session.cursor + offset());
      }
    };
    const playing = () => {
      if (disposed) return;
      if (!pending && !started) { adapter?.pause(); return; }
      started = true; clearTimeout(startTimer); pending?.resolve(); pending = null;
    };
    const fail = () => {
      if (disposed) return;
      failed = true; clearTimeout(readyTimer); clearTimeout(startTimer);
      pending?.reject(new Error('Audio no disponible.')); pending = null;
      if (!session.listening && ['record', 'play'].includes(session.mode)) session.pause();
      setStatus('No se pudo iniciar el acompañamiento. Reintenta o usa otro enlace.');
    };
    const observe = (position, paused = false) => {
      if (disposed || !started || !['record', 'play'].includes(session.mode)) return;
      if (paused) { session.pause(); return; }
      const expected = session.time() + offset();
      if (!correcting && Math.abs(position - expected) > 350) {
        correcting = true; adapter.seek(expected);
        setTimeout(() => { correcting = false; }, 700);
      }
    };
    session.reference = {
        enabled: mode => media.sync && config.current[mode === 'record' ? 'escucharAlGrabar' : 'escucharAlReproducir'] !== false,
        start: ms => new Promise((resolve, reject) => {
          if (failed) { reject(new Error('Audio no disponible.')); return; }
          pending?.reject(new Error('Cancelado.'));
          pending = { resolve, reject, ms }; started = false;
          startTimer = setTimeout(fail, 12000);
          begin();
        }),
        pause() {
          started = false; clearTimeout(startTimer);
          pending?.reject(new Error('Cancelado.')); pending = null;
          if (initialized) adapter?.pause();
        },
        seek: ms => { if (initialized && (media.provider !== 'YouTube' || started || pending)) adapter?.seek(ms + offset()); },
      };
    const connect = controls => { adapter = controls; };
    readyTimer = setTimeout(fail, 18000);
    const init = async () => {
      if (media.provider === 'Audio') {
        player = document.createElement('audio'); player.preload = 'auto'; player.src = media.src;
        player.addEventListener('canplay', ready); player.addEventListener('playing', playing);
        player.addEventListener('error', fail);
        player.addEventListener('ended', () => { if (started) session.pause(); });
        player.addEventListener('pause', () => { if (started) session.pause(); });
        connect({ seek: ms => { player.currentTime = ms / 1000; }, play: () => player.play(), pause: () => player.pause() });
        node.append(player);
        driftTimer = setInterval(() => observe(player.currentTime * 1000), 750);
      } else if (media.provider === 'SoundCloud') {
        const resolved = media.resolve ? await resolveSoundCloud(media, abort.signal) : media;
        await loadPlayerScript('https://w.soundcloud.com/player/api.js', () => window.SC?.Widget);
        if (disposed) return;
        const iframe = document.createElement('iframe'); iframe.title = 'Acompañamiento de SoundCloud'; iframe.allow = 'autoplay'; iframe.src = resolved.src; node.append(iframe);
        player = window.SC.Widget(iframe);
        const events = window.SC.Widget.Events;
        connect({ seek: ms => player.seekTo(ms), play: () => player.play(), pause: () => player.pause() });
        player.bind(events.READY, ready); player.bind(events.PLAY, playing); player.bind(events.ERROR, fail);
        player.bind(events.PAUSE, () => { if (started) session.pause(); });
        player.bind(events.FINISH, () => { if (started) session.pause(); });
        player.bind(events.PLAY_PROGRESS, event => observe(event.currentPosition));
      } else if (media.provider === 'YouTube') {
        await loadPlayerScript('https://www.youtube.com/iframe_api', () => window.YT?.Player, 'onYouTubeIframeAPIReady');
        if (disposed) return;
        const mount = document.createElement('div'); node.append(mount);
        player = new window.YT.Player(mount, { width: 200, height: 200, videoId: new URL(media.src).pathname.split('/').pop(),
          playerVars: { autoplay: 0, playsinline: 1, origin: location.origin }, events: {
            onReady: ready, onError: fail, onAutoplayBlocked: fail,
            onStateChange: e => {
              if (e.data === 1) playing();
              if ((e.data === 0 || e.data === 2) && started) session.pause();
            },
          } });
        connect({ seek: ms => player.seekTo?.(ms / 1000, true), play: () => player.playVideo?.(), pause: () => player.pauseVideo?.() });
        driftTimer = setInterval(() => observe((player.getCurrentTime?.() || 0) * 1000), 750);
      } else {
        const iframe = document.createElement('iframe'); iframe.title = `Referencia de ${media.provider}`;
        iframe.src = media.src; iframe.allow = 'autoplay; encrypted-media'; iframe.onload = ready; node.append(iframe);
      }
    };
    init().catch(fail);
    return () => {
      disposed = true; abort.abort(); clearTimeout(readyTimer); clearTimeout(startTimer); clearInterval(driftTimer);
      pending?.reject(new Error('Cancelado.')); pending = null;
      if (media.provider === 'YouTube') player?.destroy?.();
      else if (media.provider === 'SoundCloud' && player) {
        player.pause(); for (const event of Object.values(window.SC.Widget.Events)) player.unbind(event);
      } else if (media.provider === 'Audio' && player) { player.pause(); player.removeAttribute('src'); player.load(); }
      session.reference = null; node.replaceChildren();
    };
  }, [session, settings.audioUrl, attempt]);
  if (!media) return null;
  return <div className="piano-reference" aria-hidden="true" inert>
    <div ref={host} className="piano-reference-player" />
  </div>;
}
