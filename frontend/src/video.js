// Existing single links and ordered collections share the same saved text field.
export function mediaLinks(value) {
  return (value || '').split(/\r?\n/).map(link => link.trim()).filter(Boolean);
}

export function videoEmbed(value) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com', 'on.soundcloud.com'].includes(host)) {
      const short = host === 'on.soundcloud.com';
      if (!(short ? /^\/[A-Za-z0-9]+\/?$/ : /^\/[\w-]+\/(?:[\w-]+\/)*[\w-]+\/?$/).test(url.pathname)) return null;
      const player = new URL('https://w.soundcloud.com/player/');
      player.search = new URLSearchParams({ url: url.href, auto_play: 'false', color: '#8052ff', show_artwork: 'true', show_user: 'true' });
      return { src: player.href, provider: 'SoundCloud', href: url.href, kind: 'audio', height: 166, resolve: short };
    }
    if (host === 'open.spotify.com') {
      const match = url.pathname.match(/^\/(?:intl-[a-z]{2}\/)?(?:embed\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]{22})\/?$/);
      if (!match) return null;
      return { src: `https://open.spotify.com/embed/${match[1]}/${match[2]}`, provider: 'Spotify', href: url.href, kind: 'audio', height: ['track', 'episode'].includes(match[1]) ? 152 : 352 };
    }
    if (['music.apple.com', 'embed.music.apple.com'].includes(host)) {
      if (!/^\/[a-z]{2}\/(album|song|playlist)\/(?:[^/]+\/)?[\w.-]+\/?$/.test(url.pathname)) return null;
      const player = new URL(`https://embed.music.apple.com${url.pathname}`);
      if (url.searchParams.has('i')) player.searchParams.set('i', url.searchParams.get('i'));
      const single = url.pathname.includes('/song/') || url.searchParams.has('i');
      return { src: player.href, provider: 'Apple Music', href: url.href, kind: 'audio', height: single ? 175 : 450 };
    }
    let id;
    if (host === 'youtu.be') id = url.pathname.slice(1);
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host)) {
      id = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)\/?$/)?.[1];
    } else if (host === 'drive.google.com') {
      id = url.pathname.match(/^\/file\/d\/([\w-]+)(?:\/(?:view|preview|edit))?\/?$/)?.[1]
        || (['/open', '/uc'].includes(url.pathname) ? url.searchParams.get('id') : null);
      if (!id || !/^[\w-]+$/.test(id)) return null;
      const embed = new URL(`https://drive.google.com/file/d/${id}/preview`);
      if (url.searchParams.has('resourcekey')) embed.searchParams.set('resourcekey', url.searchParams.get('resourcekey'));
      return { src: embed.href, provider: 'Google Drive', href: url.href };
    }
    return id && /^[\w-]{11}$/.test(id)
      ? { src: `https://www.youtube.com/embed/${id}`, provider: 'YouTube', href: url.href }
      : null;
  } catch { return null; }
}

// Resolve share links through oEmbed, without injecting third-party HTML.
export async function resolveSoundCloud(media, signal) {
  const endpoint = new URL('https://soundcloud.com/oembed');
  endpoint.search = new URLSearchParams({ format: 'json', url: media.href });
  const response = await fetch(endpoint, { signal });
  if (!response.ok) throw new Error('No se pudo resolver el enlace de SoundCloud.');
  const data = await response.json();
  const src = data.html?.match(/\bsrc="([^"]+)"/)?.[1];
  const player = new URL(src?.replaceAll('&amp;', '&'));
  if (player.origin !== 'https://w.soundcloud.com' || player.pathname !== '/player/') throw new Error('Reproductor no válido.');
  player.searchParams.set('visual', 'false');
  player.searchParams.set('auto_play', 'false');
  player.searchParams.set('color', '#8052ff');
  return { ...media, src: player.href, title: typeof data.title === 'string' ? data.title : null, resolve: false };
}
