import { useEffect, useId, useState } from 'react';
import { videoEmbed, resolveSoundCloud, mediaLinks } from './video.js';

export default function MediaPlayer({ value, songName = 'tu canción', preview = false, showHeading = true }) {
  const media = videoEmbed(value);
  if (!media) return null;
  return <Player key={media.href} media={media} songName={songName} preview={preview} showHeading={showHeading} />;
}

export function MediaPlayers({ value, songName, preview = false }) {
  const links = mediaLinks(value).filter(link => videoEmbed(link));
  if (!links.length) return null;
  return <div className="media-stack field-wide">
    {links.map((link, index) => <MediaPlayer key={`${index}:${link}`} value={link}
      songName={songName} preview={preview} showHeading={index === 0} />)}
  </div>;
}

function Player({ media, songName, preview, showHeading }) {
  const headingId = useId();
  const [resolved, setResolved] = useState(media.resolve ? null : media);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!media.resolve) return;
    const controller = new AbortController();
    setResolved(null);
    setError(false);
    // Avoid requests for every character while a share link is being typed.
    const debounce = setTimeout(async () => {
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const result = await resolveSoundCloud(media, controller.signal);
        if (!controller.signal.aborted) setResolved(result);
      } catch {
        if (!cancelled) setError(true);
      } finally { clearTimeout(timeout); }
    }, 450);
    let cancelled = false;
    return () => { cancelled = true; clearTimeout(debounce); controller.abort(); };
  }, [media.href, attempt]);

  const audio = media.kind === 'audio';
  return <section className={`song-video media-player${audio ? ' media-player-audio' : ''}${preview ? ' media-preview field-wide' : ''}`} aria-labelledby={showHeading ? headingId : undefined} aria-label={showHeading ? undefined : `${media.provider}: ${songName}`}>
    {showHeading && <><p className="eyebrow">{preview ? 'VISTA PREVIA' : 'ESCUCHA Y TOCA'}</p>
    <div className="material-heading">
      <h2 id={headingId}>{audio ? 'Escucha la canción' : 'Video de referencia'}</h2>
      <span className="media-provider">{media.provider}</span>
    </div></>}
    {resolved?.title && <p className="media-track-title">{resolved.title}</p>}
    {!resolved && <div className="media-placeholder" style={{ minHeight: media.height }} role="status" aria-live="polite">
      <p>{error ? 'No pudimos cargar SoundCloud. Reintenta o abre el enlace original.' : 'Preparando el reproductor de SoundCloud…'}</p>
      {error && <button className="media-retry" type="button" onClick={() => setAttempt(attempt + 1)}>Reintentar</button>}
    </div>}
    {resolved && <iframe src={resolved.src} title={`${media.provider}: ${songName}`} loading="lazy"
      style={audio ? { height: media.height } : undefined}
      allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
    <div className="media-footer">
      <p className="field-help">{['Spotify', 'Apple Music'].includes(media.provider)
        ? 'El servicio puede ofrecer una vista previa o pedirte iniciar sesión para escuchar la canción completa.'
        : 'Pulsa reproducir para escuchar. Si no está disponible aquí, abre el enlace original.'}</p>
      <a href={media.href} target="_blank" rel="noopener noreferrer">Abrir en {media.provider} <span aria-hidden="true">↗</span></a>
    </div>
  </section>;
}
