"""Computer keyboard, persisted octave and fullscreen layout checks."""
import json, subprocess
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
SESSION = subprocess.check_output(['npx', '--yes', 'agent-browser', 'session', 'id', '--scope', 'worktree', '--prefix', 'piano-computer'], cwd=ROOT, text=True).strip()
def run(*args):
    p = subprocess.run(['npx', '--yes', 'agent-browser', '--session', SESSION, '--json', *args], cwd=ROOT, capture_output=True, text=True)
    if p.returncode: raise RuntimeError(p.stdout + p.stderr)
    result = json.loads(p.stdout)
    if not result['success']: raise RuntimeError(result)
    return result['data']
def ev(code): return run('eval', code).get('result')
def check(code): assert ev(code), code
def button(name): run('find', 'role', 'button', 'click', '--name', name, '--exact')
run('open', 'http://127.0.0.1:5173/tests/piano-studio.html')
run('wait', '--fn', '!!window.qaSession')
ev('localStorage.setItem("repiano-piano-vista", JSON.stringify({countIn:false}))')
run('reload'); run('wait', '--fn', '!!window.qaSession'); run('errors', '--clear')
button('Ajustes')
run('find', 'role', 'combobox', 'click', '--name', 'Octava de la tecla A', '--exact')
run('find', 'role', 'option', 'click', '--name', 'C2 · Do2', '--exact')
run('find', 'label', 'Nombre del solo', 'fill', 'asdf')
check('!qaSession.lastKey && qaSession.active.size===0')
run('press', 'Escape'); run('press', 'a'); check('qaSession.lastKey[1]===36 && qaSession.active.size===0')
run('press', 'w'); check('qaSession.lastKey[1]===37')
run('press', 's'); check('qaSession.lastKey[1]===38')
button('Pantalla completa'); run('press', 'a'); check('qaSession.lastKey[1]===36')
check('document.querySelector(".piano-timeline").getBoundingClientRect().top >= document.querySelector(".piano-roll").getBoundingClientRect().bottom')
check('document.querySelector(".piano-command-bar").getBoundingClientRect().bottom < 200')
button('Grabar'); run('wait', '--fn', 'qaSession.mode==="record"')
assert ev('''(async()=>{
 const key = (type,code) => document.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true,cancelable:true}));
 for(const code of ['KeyA','KeyD','KeyG']) key('keydown',code);
 if(qaSession.active.size!==3) return false;
 key('keydown','KeyA');
 if(qaSession.active.size!==3) return false;
 await new Promise(r=>setTimeout(r,120));
 for(const code of ['KeyA','KeyD','KeyG']) key('keyup',code);
 qaSession.pause();
 return [36,40,43].every(pitch=>qaSession.take.notas.some(n=>n.tecla===pitch && n.fin-n.inicio>=100)) && qaSession.active.size===0;
})()''')
for width,height in [(375,812),(844,390)]:
    run('set', 'viewport', str(width), str(height))
    check('document.documentElement.scrollWidth<=innerWidth')
    check('document.querySelector(".piano-timeline").getBoundingClientRect().top >= document.querySelector(".piano-roll").getBoundingClientRect().bottom')
    check('Array.from(document.querySelectorAll(".piano-command-bar button")).every(b=>b.getBoundingClientRect().bottom < document.querySelector(".piano-timeline").getBoundingClientRect().top)')
button('Salir de pantalla completa'); run('press','a'); check('qaSession.lastKey[1]===36')
run('reload'); run('wait','--fn','!!window.qaSession'); run('press','a'); check('qaSession.lastKey[1]===36')
errors=run('errors'); assert not errors.get('errors'), errors
print('PASS: physical A/W/S mapping, chords, recording, text fields, saved octave, normal/fullscreen keyboard and timeline layout at desktop, phone and landscape sizes')
run('close')
