"""Transport regressions with native audio and a deterministic YouTube API double."""
import json, subprocess
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
SESSION = subprocess.check_output(['npx', '--yes', 'agent-browser', 'session', 'id', '--scope', 'worktree', '--prefix', 'piano-reference'], cwd=ROOT, text=True).strip()
def run(*args):
    result = subprocess.run(['npx', '--yes', 'agent-browser', '--session', SESSION, '--json', *args], cwd=ROOT, capture_output=True, text=True)
    if result.returncode: raise RuntimeError(result.stdout + result.stderr)
    data = json.loads(result.stdout)
    if not data['success']: raise RuntimeError(data)
    return data['data']
def ev(code): return run('eval', code).get('result')
run('open', 'http://127.0.0.1:5173/tests/piano-studio.html')
run('wait', '--fn', '!!window.qaSession')
run('errors', '--clear')
run('find', 'role', 'button', 'click', '--name', 'Grabar', '--exact')
ev('qaSession.pause()')
result = ev('''(async () => {
 const check = (condition, message) => { if (!condition) throw new Error(message); };
 const wait = async fn => { const end = performance.now() + 8000; while (!fn()) { if (performance.now() > end) throw new Error('Transport timeout: ' + fn); await new Promise(r => setTimeout(r, 10)); } };
 const s = qaSession;
 s.commit({...s.take, duracion: 100000, ajustes: {audioUrl: 'http://127.0.0.1:5173/audio/grand/C4.mp3'}});
 await wait(() => document.querySelector('audio')?.readyState >= 3);
 const audio = document.querySelector('audio');
 check(audio.paused && s.mode === 'idle', 'native reference stays silent on entry');
 // 100 seconds of silence allows a real HTMLMediaElement seek past 1:16.
 const bytes = new ArrayBuffer(44 + 8000 * 100), v = new DataView(bytes);
 const text = (at, value) => [...value].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
 text(0, 'RIFF'); v.setUint32(4, bytes.byteLength - 8, true); text(8, 'WAVE'); text(12, 'fmt ');
 v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true);
 v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); text(36, 'data'); v.setUint32(40, bytes.byteLength - 44, true);
 new Uint8Array(bytes, 44).fill(128);
 const blob = URL.createObjectURL(new Blob([bytes], {type: 'audio/wav'})); audio.src = blob;
 await wait(() => audio.readyState >= 3);
 s.seek(76000);
 check(Math.abs(audio.currentTime - 76) < .05, 'native seek at 1:16');
 check(s.reference.enabled('record') && s.reference.enabled('play'), 'accompaniment enabled by default');
 check(!audio.controls && document.querySelector('.piano-display .piano-reference[aria-hidden="true"]'), 'no separate player below MIDI');
 const hiddenPlayer = () => document.querySelector('.piano-reference').inert && getComputedStyle(document.querySelector('.piano-reference')).clipPath === 'inset(50%)';
 check(hiddenPlayer(), 'reference is visually hidden in normal view');
 s.record(false); await wait(() => s.mode === 'record');
 check(!audio.paused && Math.abs(audio.currentTime * 1000 - s.time()) < 200, 'record starts at 1:16');
 document.querySelector('.piano-expand').click(); await new Promise(r => requestAnimationFrame(r));
 check(hiddenPlayer() && !audio.paused && document.querySelector('audio') === audio, 'fullscreen preserves hidden player and ongoing audio');
 document.querySelector('.piano-expand').click(); await new Promise(r => requestAnimationFrame(r));
 await new Promise(r => setTimeout(r, 150)); s.pause();
 check(s.cursor > 76100 && audio.paused && Math.abs(audio.currentTime * 1000 - s.cursor) < 100, 'silent recording and pause preserve time');
 s.record(false); await wait(() => s.mode === 'record');
 check(Math.abs(audio.currentTime * 1000 - s.time()) < 200, 'resume keeps audio and MIDI aligned'); s.pause();
 s.commit({...s.take, ajustes: {...s.take.ajustes, inicioAudioMs: 2500}});
 await wait(() => window.qaTake.ajustes?.inicioAudioMs === 2500); s.seek(76000);
 check(Math.abs(audio.currentTime - 78.5) < .05, 'offset applied exactly once');
 await s.play(); check(s.mode === 'play' && !audio.paused && Math.abs(audio.currentTime * 1000 - s.time() - 2500) < 200, 'playback shares offset and clock');
 s.pause(); URL.revokeObjectURL(blob);
 window.YT = {Player: function(mount, options) {
   const iframe = document.createElement('iframe'); iframe.title = 'YouTube test double'; iframe.width = '200'; iframe.height = '200'; mount.replaceWith(iframe);
   let at = 0, wall = 0, active = false;
   const player = {seeks: 0, isPlaying: () => active, seekTo(seconds) {player.seeks++; at = seconds; active = true; wall = performance.now(); queueMicrotask(() => options.events.onStateChange({data: 1}));}, playVideo() {active = true; wall = performance.now(); queueMicrotask(() => options.events.onStateChange({data: 1}));}, pauseVideo() {at = player.getCurrentTime(); active = false; options.events.onStateChange({data: 2});}, getCurrentTime() {return at + (active ? (performance.now() - wall) / 1000 : 0);}, destroy() {iframe.remove();}};
   check(options.playerVars.autoplay === 0, 'YouTube explicitly disables autoplay');
   window.qaYouTube = player; setTimeout(() => options.events.onReady(), 250); return player;
 }};
 s.commit({...s.take, ajustes: {audioUrl: 'https://youtu.be/dQw4w9WgXcQ', inicioAudioMs: 2500}});
 await new Promise(r => setTimeout(r, 20)); s.seek(76000); s.record(false);
 check(s.mode === 'loading', 'record waits for YouTube readiness'); s.pause();
 await new Promise(r => setTimeout(r, 300)); check(s.mode === 'idle' && !qaYouTube.isPlaying() && qaYouTube.seeks === 0, 'entry and cancelled pending start never seek or autoplay');
 s.seek(76000); check(qaYouTube.seeks === 0 && !qaYouTube.isPlaying(), 'idle scrubbing cannot autoplay YouTube');
 qaYouTube.playVideo(); await new Promise(r => setTimeout(r, 20));
 check(!qaYouTube.isPlaying() && s.mode === 'idle', 'unsolicited provider playback is stopped');
 s.record(false); await wait(() => s.mode === 'record');
 check(Math.abs(qaYouTube.getCurrentTime() * 1000 - s.time() - 2500) < 200, 'YouTube starts at matching minute plus offset');
 s.pause(); check(Math.abs(qaYouTube.getCurrentTime() * 1000 - s.cursor - 2500) < 100 && !qaYouTube.isPlaying(), 'YouTube pause aligns time without restarting');
 check(document.querySelector('.piano-display .piano-reference[aria-hidden="true"] iframe') && hiddenPlayer(), 'YouTube player stays hidden within MIDI');
 return 'PASS: native audio and YouTube adapter readiness, cancellation, 1:16 seek, pause, resume, offset, silent recording, default sync, and in-MIDI media';
})()''')
print(result)
errors = run('errors')
assert not errors.get('errors'), errors
run('close')
