import test from 'node:test';
import assert from 'node:assert/strict';
import { pianoReference } from './piano-reference.js';

test('reference links declare actual synchronization support and preserve private tokens', () => {
  assert.equal(pianoReference('https://soundcloud.com/artist/song?secret_token=s-private').sync, true);
  assert.match(pianoReference('https://soundcloud.com/artist/song?secret_token=s-private').src, /s-private/);
  assert.equal(pianoReference('https://youtu.be/dQw4w9WgXcQ').sync, true);
  assert.match(pianoReference('https://youtu.be/dQw4w9WgXcQ').notice, /posición del solo/);
  assert.equal(pianoReference('https://open.spotify.com/track/1234567890123456789012').sync, false);
  assert.equal(pianoReference('https://music.apple.com/us/song/example/123456789').sync, false);
  assert.equal(pianoReference('https://example.com/music.MP3?token=abc').sync, true);
});

test('reference URLs reject unsafe schemes, spoofed providers and non-audio pages', () => {
  for (const value of ['', 'javascript:alert(1)', 'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ', 'https://user:pass@example.com/file.mp3', 'https://example.com/page', 'file:///music.wav'])
    assert.equal(pianoReference(value), null);
});
