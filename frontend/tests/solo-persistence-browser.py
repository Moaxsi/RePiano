import subprocess, json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
SESSION=subprocess.run(['npx','--yes','agent-browser','session','id','--scope','worktree','--prefix','solo-persistence'],cwd=ROOT,capture_output=True,text=True,check=True).stdout.strip()
BASE=['npx','--yes','agent-browser','--session',SESSION,'--json']
def run(*args):
 p=subprocess.run(BASE+list(args),cwd=ROOT,capture_output=True,text=True)
 if p.returncode: raise RuntimeError(p.stdout+p.stderr)
 d=json.loads(p.stdout)
 if not d['success']:raise RuntimeError(d)
 return d['data']
def ev(js):return run('eval',js).get('result')
def check(js):assert ev(js),js
def click(name,role='button'):return run('find','role',role,'click','--name',name,'--exact')
def choose(name,option):click(name,'combobox');click(option,'option')
def wait(js):run('wait','--fn',f'Boolean({js})')
def solo():click('SOLO');run('wait','.piano-roll')
def pointer(action,*args):return run('mouse',action,*[str(round(v)) if isinstance(v,(int,float)) else str(v) for v in args])
def seek(ms):
 ev(f"(()=>{{const n=document.querySelector('[aria-label=\"Posición del solo en milisegundos\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,'{ms}');n.dispatchEvent(new Event('input',{{bubbles:true}}));n.dispatchEvent(new Event('change',{{bubbles:true}}));return true}})()")
def point(time,end):
 return ev(f"(()=>{{const r=document.querySelector('canvas.piano-roll').getBoundingClientRect();const line=r.height-Math.max(84,Math.min(146,r.height*.27));return [r.right-26,r.y+line-({end}-{time})*line/6000,line/6000]}})()")
def add_line(time,end):
 seek(end);x,y,_=point(time,end)
 ev(f"(()=>{{const n=document.querySelector('canvas.piano-roll');n.dispatchEvent(new MouseEvent('contextmenu',{{bubbles:true,cancelable:true,clientX:{x},clientY:{y}}}));return true}})()")
 label=ev("Array.from(document.querySelectorAll('[role=menuitem]')).find(n=>n.textContent.startsWith('Reemplazo ·')).textContent")
 click(label,'menuitem')
run('open','http://127.0.0.1:5174/tests/solo-persistence.html')
ev("Object.keys(localStorage).filter(k=>k.includes('91001')||k.includes('91002')).forEach(k=>localStorage.removeItem(k))")
run('reload');run('wait','[name=nombre]');run('set','viewport','1600','1000')
# Opening a saved song ignores a pending draft without any recovery banner or automatic write.
ev("(()=>{const data={solos:[],solosPiano:[{...qaSong.solosPiano[0],nombre:'Borrador pendiente',notas:[]}],soloPianoPredeterminado:'intro'};localStorage.setItem('repiano-solos-piano-91001',JSON.stringify({pending:true,revision:0,songId:91001,instrumento:'piano',data}));return true})()")
run('reload');run('wait','[name=nombre]');solo();run('errors','--clear')
check("document.querySelector('canvas').getAttribute('aria-label').includes('8 notas')")
check("!document.querySelector('.solo-recovery,.piano-roll-navigation,.piano-replacement-controls,.piano-history')")
check("!document.querySelector('.composer-actions').textContent.includes('Solos guardados')&&qaSong.revisionSolos===0")
check("document.querySelector('canvas.piano-roll').getBoundingClientRect().height>=450")
# Wheel navigation remains available without displaying history messages.
x,y,_=point(13000,16000);pointer('move',x,y);pointer('wheel',-300)
check("!document.querySelector('.piano-history')")
# A single marker plans the tail but leaves notes intact, including after a cancelled Play.
add_line(3000,6000);wait("qaSong.solosPiano[0].reemplazos?.length===1")
check("qaSong.solosPiano[0].notas.length===8")
seek(0);click('Reproducir');run('wait','dialog[open]');check("qaSong.solosPiano[0].notas.length===8")
click('Cancelar');check("!document.querySelector('dialog[open]')")
# Connecting and moving lines is non-destructive.
add_line(7000,9000);wait("qaSong.solosPiano[0].reemplazos.length===2")
check("qaSong.solosPiano[0].notas.length===8")
seek(7000);x,y,scale=point(3000,7000)
pointer('move',x,y);pointer('down','left');wait("document.querySelector('[data-marker-floating]')")
run('screenshot',str(ROOT.parent/'artifacts'/'piano-line-floating-qa.png'))
pointer('move',x,y+1000*scale,'--duration','240','--steps','12');pointer('up','left')
wait("Math.abs(qaSong.solosPiano[0].reemplazos[0]-4000)<=25")
check("qaSong.solosPiano[0].notas.length===8")
click('Deshacer');wait("qaSong.solosPiano[0].reemplazos[0]===3000")
# Grabbing the line off-center must not jump on hold or on release.
x,y,scale=point(3000,7000);pointer('move',x,y+8);pointer('down','left');wait("document.querySelector('[data-marker-floating]')")
pointer('up','left');check("qaSong.solosPiano[0].reemplazos[0]===3000")
# Dragging the boundary at the keyboard edge keeps scrolling while held.
x,y,scale=point(7000,7000);pointer('move',x,y-2);pointer('down','left')
pointer('move',x,y+50,'--duration','350','--steps','10');wait("document.querySelector('[data-marker-floating]')")
pointer('up','left');wait("qaSong.solosPiano[0].reemplazos[1]>7100")
click('Deshacer');wait("qaSong.solosPiano[0].reemplazos[1]===7000")
# Escape cancels a floating move without editing the markers.
seek(7000);x,y,scale=point(3000,7000);pointer('move',x,y);pointer('down','left');pointer('move',x,y+30,'--duration','180','--steps','8');run('press','Escape');pointer('up','left')
check("qaSong.solosPiano[0].reemplazos[0]===3000&&!document.querySelector('[data-marker-floating]')")
# Playback confirms deletion, then gives the entry cue and accepts a replacement note.
seek(0);click('Reproducir');run('wait','dialog[open]');check("qaSong.solosPiano[0].notas.length===8")
click('Reemplazar y reproducir');wait("qaSong.solosPiano[0].notas.length===7")
wait("document.querySelector('.piano-replacement-cue')?.textContent==='Toca'")
ev("(()=>{const n=document.querySelector('canvas.piano-roll');n.focus();const init={key:'a',code:'KeyA',bubbles:true,cancelable:true};n.dispatchEvent(new KeyboardEvent('keydown',init));setTimeout(()=>n.dispatchEvent(new KeyboardEvent('keyup',init)),200);return true})()")
click('Pausar');wait("qaSong.solosPiano[0].notas.some(n=>n.inicio>=3000&&n.fin<=7000)")
click('Deshacer');click('Deshacer');wait("qaSong.solosPiano[0].notas.length===8")
# Multiple solos and their selected accompaniment remain persistent.
choose('Solo de esta canción','Agregar solo');click('Ajustes');run('find','label','Nombre del solo','fill','Final QA');choose('Solo predeterminado','Final QA')
run('find','label','Nuevo enlace de referencia','fill','https://example.com/one.mp3');click('Agregar otro link')
run('find','label','Nuevo enlace de referencia','fill','https://youtu.be/35UTD2Sm4NU');click('Agregar otro link');choose('Acompañamiento del solo','Solo sonido MIDI')
wait("qaSong.solosPiano.length===2&&qaSong.solosPiano[1].ajustes.enlaces.length===2&&qaSong.solosPiano[1].ajustes.enlaceActivo===''")
run('press','Escape');run('reload');run('wait','[name=nombre]');solo()
check("document.querySelector('[aria-label=\"Solo de esta canción\"]').textContent.includes('Final QA')")
choose('Solo de esta canción','Intro QA');ev('window.qaOffline=true');click('Ajustes');run('find','label','Nombre del solo','fill','Intro sin conexión')
wait("JSON.parse(localStorage.getItem('repiano-solos-piano-91001'))?.pending===true")
run('press','Escape');run('reload');run('wait','[name=nombre]');solo()
check("qaSong.solosPiano[0].nombre==='Intro QA'&&!document.querySelector('.solo-recovery')")
# The saved solo stays selected after reopening and Settings has no draft recovery action.
click('Ajustes')
check("!document.querySelector('.piano-settings-fields').textContent.includes('Recuperar borrador anterior')")
run('press','Escape')
choose('Solo de esta canción','Intro QA')
run('set','viewport','375','812');run('set','media','dark','reduced-motion');check('document.documentElement.scrollWidth<=innerWidth')
run('screenshot',str(ROOT.parent/'artifacts'/'piano-solos-mobile-qa.png'))
run('set','viewport','812','375');check('document.documentElement.scrollWidth<=innerWidth')
run('set','viewport','1600','1000');wait("document.querySelector('canvas.piano-roll').height>0&&document.querySelector('canvas.piano-roll').height<1800")
run('screenshot',str(ROOT.parent/'artifacts'/'piano-solos-desktop-qa.png'))
run('open','http://127.0.0.1:5174/tests/solo-persistence.html?instrument=guitarra');run('wait','[name=nombre]')
ev("localStorage.setItem('repiano-edicion-91002',JSON.stringify({...qaSong,solos:[]}))")
run('reload');run('wait','[name=nombre]');click('SOLO');run('wait','.solo-edit-card')
check("!document.querySelector('.solo-recovery')&&document.querySelectorAll('.solo-edit-card').length===1")
print('PASS: saved-first clean opening; hidden history/replacement panels; tall piano; floating/off-center/keyboard-edge drags and Escape; deferred paired/tail deletion with Cancel; real playback/punch/undo; persistent solos/links/default; saved score after an offline draft; mobile/landscape/reduced motion; saved guitar score')
