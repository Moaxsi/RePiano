import test from 'node:test';
import assert from 'node:assert/strict';
import { videoEmbed, resolveSoundCloud, mediaLinks } from './video.js';

test('ordered media links preserve single links, private tokens and mixed providers', () => {
  const youtube = 'https://youtu.be/M7lc1UVf-VE';
  const drive = 'https://drive.google.com/file/d/example/view?resourcekey=abc';
  const sound = 'https://soundcloud.com/artist/song/s-secret?si=abc';
  assert.deepEqual(mediaLinks(null), []);
  assert.deepEqual(mediaLinks(youtube), [youtube]);
  const links = mediaLinks(`  ${youtube}\r\n\n${drive}\n ${sound} `);
  assert.deepEqual(links, [youtube, drive, sound]);
  assert.deepEqual(links.map(link => videoEmbed(link).provider), ['YouTube', 'Google Drive', 'SoundCloud']);
  assert.equal(videoEmbed(mediaLinks(`javascript:alert(1)\n${youtube}`)[0]), null);
});

test('SoundCloud share links and private track tokens are preserved', () => {
  for (const href of ['https://on.soundcloud.com/NMdW5HVohpSpe6cThm', 'https://soundcloud.com/artist/song/s-secret?si=abc']) {
    const media = videoEmbed(href);
    assert.equal(media.provider, 'SoundCloud');
    assert.equal(new URL(media.src).searchParams.get('url'), href);
    assert.equal(new URL(media.src).searchParams.get('auto_play'), 'false');
    assert.equal(media.height, 166);
  }
});

test('Spotify localized links and Apple Music individual songs use audio layouts', () => {
  const spotify = videoEmbed('https://open.spotify.com/intl-es/track/0Lr4kGOYn9l83EjuK6cZFQ?si=abc');
  assert.equal(spotify.src, 'https://open.spotify.com/embed/track/0Lr4kGOYn9l83EjuK6cZFQ');
  assert.equal(spotify.height, 152);
  const apple = videoEmbed('https://music.apple.com/pe/album/example/123456?i=789');
  assert.equal(apple.src, 'https://embed.music.apple.com/pe/album/example/123456?i=789');
  assert.equal(apple.height, 175);
  assert.equal(videoEmbed('https://music.apple.com/pe/playlist/example/pl.123').height, 450);
});

test('YouTube and Drive links still embed and retain resource keys', () => {
  assert.equal(videoEmbed('https://youtu.be/M7lc1UVf-VE').src, 'https://www.youtube.com/embed/M7lc1UVf-VE');
  assert.equal(videoEmbed('https://drive.google.com/file/d/example/view?resourcekey=abc').src, 'https://drive.google.com/file/d/example/preview?resourcekey=abc');
});

test('unsupported pages, spoofed hosts, credentials and unsafe schemes are rejected', () => {
  for (const href of ['', 'javascript:alert(1)', 'https://soundcloud.com.evil.test/a/b', 'https://evil.test/a', 'https://user:pass@soundcloud.com/a/b', 'https://soundcloud.com/artist', 'https://open.spotify.com/track/invalid', 'https://music.apple.com/pe/artist/example/123']) {
    assert.equal(videoEmbed(href), null, href);
  }
});

test('short SoundCloud links resolve using safe oEmbed URLs without autoplay', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ title: 'Example track', html: '<iframe src="https://w.soundcloud.com/player/?visual=true&amp;url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F123"></iframe>' }) }));
  const result = await resolveSoundCloud(videoEmbed('https://on.soundcloud.com/abc'));
  assert.equal(result.title, 'Example track');
  assert.equal(new URL(result.src).searchParams.get('visual'), 'false');
  assert.equal(new URL(result.src).searchParams.get('auto_play'), 'false');
  assert.equal(new URL(result.src).searchParams.get('url'), 'https://api.soundcloud.com/tracks/123');
});

test('oEmbed network failures and untrusted player URLs fail safely', async (t) => {
  const media = videoEmbed('https://on.soundcloud.com/abc');
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  await assert.rejects(resolveSoundCloud(media));
  globalThis.fetch.mock.mockImplementation(async () => ({ ok: true, json: async () => ({ html: '<iframe src="https://evil.test/player/"></iframe>' }) }));
  await assert.rejects(resolveSoundCloud(media));
});
