# Run with Vite and the backend available. Uses an isolated browser and test score.
import json, subprocess, time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
SESSION=subprocess.check_output(['npx','--yes','agent-browser','session','id','--scope','worktree','--prefix','piano-check'],cwd=ROOT,text=True).strip()
def run(*args):
 p=subprocess.run(['npx','--yes','agent-browser','--session',SESSION,'--json',*args],cwd=ROOT,capture_output=True,text=True)
 if p.returncode: raise RuntimeError(p.stdout+p.stderr)
 result=json.loads(p.stdout)
 if not result['success']: raise RuntimeError(result)
 return result['data']
def ev(code): return run('eval',code).get('result')
def check(code): assert ev(code),code
def button(name): run('find','role','button','click','--name',name,'--exact')
def wait(code): run('wait','--fn',code)
run('open','http://127.0.0.1:5173/tests/piano-studio.html');wait('!!window.qaSession');run('errors','--clear');ev('localStorage.removeItem("repiano-piano-vista")');run('open','http://127.0.0.1:5173/tests/piano-studio.html');wait('!!window.qaSession')
run('set','viewport','1440','900')
check('!document.querySelector(".piano-selection-tools") && !document.querySelector("#piano-edit-help")')
button('Pantalla completa');check('document.querySelector(".piano-studio-full").matches(":popover-open") && !document.fullscreenElement')
check('document.querySelector(".piano-roll").getBoundingClientRect().bottom < innerHeight')
button('Canal 1');check('document.querySelector(".piano-popover").matches(":popover-open")')
button('Color #52dbbe');check('qaTake.canales[1].color==="#52dbbe"')
run('press','Escape');check('!document.querySelector(".piano-popover") && !!document.querySelector(".piano-studio-full")')
button('Ajustes');run('find','label','Sustain','fill','9');run('find','label','Cuenta previa de 3 segundos','click')
run('find','label','Nuevo enlace de referencia','fill','http://127.0.0.1:5173/audio/grand/C4.mp3');button('Agregar otro link')
wait('document.querySelector("audio")?.readyState >= 3')
run('find','label','Escuchar al grabar','check');run('find','label','Escuchar al reproducir','check');run('press','Escape')
check('qaTake.ajustes.sustain && qaTake.ajustes.escucharAlGrabar && qaTake.ajustes.escucharAlReproducir')
button('Reproducir');wait('qaSession.mode === "play"')
check('!document.querySelector("audio").paused && Math.abs(document.querySelector("audio").currentTime*1000-qaSession.time()) < 200')
# The note's colored pixels move toward the keyboard between consecutive frames.
a,b=ev('(async()=>{qaSession.seek(0);const reference=qaSession.reference;qaSession.reference=null;await qaSession.play();const sample=()=>{const c=document.querySelector("canvas"),g=c.getContext("2d"),im=g.getImageData(0,0,c.width,Math.floor(c.height*.65));let total=0,count=0;for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++){const i=(y*im.width+x)*4;if(im.data[i]===82&&im.data[i+1]===219&&im.data[i+2]===190){total+=y;count++}}return count?total/count:null};await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));let a=sample();while(a===null){await new Promise(r=>requestAnimationFrame(r));a=sample()}await new Promise(r=>setTimeout(r,300));const result=[a,sample()];qaSession.pause();qaSession.reference=reference;return result})()');assert b is not None and b>a,(a,b)
check('qaSession.mode==="idle" && document.querySelector("audio").paused')
ev('qaSession.seek(1000)');check('Math.abs(document.querySelector("audio").currentTime-1)<.15')
button('Grabar');wait('qaSession.mode === "record"');ev('(async()=>{qaSession.input({type:"on",channel:1,pitch:67,velocity:100});await new Promise(r=>setTimeout(r,150));qaSession.input({type:"off",channel:1,pitch:67});await new Promise(r=>setTimeout(r,250));qaSession.pause();return true})()')
check('qaTake.notas.some(n=>n.tecla===67 && n.fin-n.inicio < 350) && qaTake.ajustes.sustain')
button('Eliminar todo');button('Eliminar todo');check('qaTake.notas.length===0');button('Deshacer');check('qaTake.notas.length>0')
for w,h in [(375,812),(844,390)]:
 run('set','viewport',str(w),str(h))
 wait('document.querySelector(".piano-studio-full").getBoundingClientRect().height === innerHeight')
 check('document.documentElement.scrollWidth<=innerWidth')
 check('Array.from(document.querySelectorAll(".piano-command-bar button")).every(b=>{const r=b.getBoundingClientRect();return r.top>=0 && r.bottom<=innerHeight})')
 button('Canal 1');check('document.querySelector(".piano-popover").getBoundingClientRect().right<=innerWidth');run('press','Escape')
run('press','Escape');check('!document.querySelector(".piano-studio-full")')
errors=run('errors');assert not errors.get('errors'),errors
print('PASS: fullscreen, panels, channel colors, sustain, audio start/pause/seek, falling notes, recording, undo, small screen and landscape')
run('close')
