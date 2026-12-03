# Start the frontend with npm run dev, then run python3 tests/solo-editor-browser.py.
import subprocess, json, time, os, tempfile
from pathlib import Path
FRONTEND = Path(__file__).resolve().parents[1]
SESSION = subprocess.run(['npx', '--yes', 'agent-browser', 'session', 'id', '--scope', 'worktree', '--prefix', 'solo-qa'], cwd=FRONTEND, capture_output=True, text=True, check=True).stdout.strip()
BASE=['npx','--yes','agent-browser','--session',SESSION,'--json']
def run(*args):
 p=subprocess.run(BASE+list(args),capture_output=True,text=True,cwd=FRONTEND)
 if p.returncode: raise RuntimeError(p.stdout+p.stderr)
 d=json.loads(p.stdout)
 if not d['success']: raise RuntimeError(d)
 return d['data']
def ev(js): return run('eval',js).get('result')
def point(s,c): return ev(f'(()=>{{const r=document.querySelector(\'[data-string="{s}"][data-column="{c}"]\').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}})()')
def mouse(action,*args):return run('mouse',action,*[str(round(a)) if isinstance(a,(int,float)) else str(a) for a in args])
def context(s,c):
 return ev(f'(()=>{{const n=document.querySelector(\'[data-string="{s}"][data-column="{c}"]\');const r=n.getBoundingClientRect();n.dispatchEvent(new MouseEvent("contextmenu",{{bubbles:true,cancelable:true,clientX:r.x+5,clientY:r.y+5}}));return true}})()')
def check(js): assert ev(js),js
run('open',os.environ.get('SOLO_TEST_URL', 'http://127.0.0.1:5173/tests/solo-editor.html'))
run('wait','[data-tab-cell]');run('errors','--clear')
run('set','viewport','1440','1100')
# Rectangle selects two sparse notes with different strings and positions.
x1,y1=point(0,0);x2,y2=point(1,4)
mouse('move',x1,y1);mouse('down','left');mouse('move',x2,y2+12,'--duration','180','--steps','12');mouse('up','left')
check('document.querySelectorAll(".is-selected").length === 2')
context(0,1)
check('JSON.stringify(Array.from(document.querySelectorAll("[role=menuitem]")).map(n=>n.textContent))===JSON.stringify(["Copiar","Pegar","Eliminar","Deseleccionar"])')
run('find','role','menuitem','click','--name','Copiar','--exact')
# Paste anchor over an existing 12. Zero and offsets must survive.
context(2,6);run('find','role','menuitem','click','--name','Pegar','--exact')
check('qaScore.cuerdas[2][6]===3 && qaScore.cuerdas[3][8]===0 && qaScore.cuerdas[0][1]===3 && qaScore.cuerdas[1][3]===0')
run('find','role','button','click','--name','Deshacer','--exact')
check('qaScore.cuerdas[2][6]===12 && qaScore.cuerdas[3][8]===null')
# Empty target must expose Paste and keep the clipboard after undo.
context(3,7);check('Array.from(document.querySelectorAll("[role=menuitem]")).some(n=>n.textContent==="Pegar")')
run('find','role','menuitem','click','--name','Pegar','--exact')
check('qaScore.cuerdas[3][7]===3 && qaScore.cuerdas[4][9]===0')
# Group drag overwrites existing destination, clears both sources, same offsets.
x,y=point(3,7);tx,ty=point(1,4)
mouse('move',x,y);mouse('down','left')
check('document.querySelectorAll(".solo-floating-notes span").length===2')
mouse('move',tx,ty,'--duration','200','--steps','12')
check('Array.from(document.querySelectorAll(".is-selected input")).every(n=>getComputedStyle(n).color==="rgba(0, 0, 0, 0)")')
run('screenshot',str(Path(tempfile.gettempdir()) / 'solo-group-floating-qa.png'))
mouse('up','left')
check('qaScore.cuerdas[3][7]===null && qaScore.cuerdas[4][9]===null && qaScore.cuerdas[1][4]===3 && qaScore.cuerdas[2][6]===0 && !document.querySelector(".solo-floating-notes")')
# Escape while dragging must leave all data unchanged and remove the ghost.
before=ev('JSON.stringify(qaScore)');x,y=point(1,4);tx,ty=point(2,5)
mouse('move',x,y);mouse('down','left');mouse('move',tx,ty);run('press','Escape');mouse('up','left')
assert ev('JSON.stringify(qaScore)')==before
check('!document.querySelector(".solo-floating-notes")')
# Keyboard clipboard uses the focused cell as anchor.
run('click','[data-string="0"][data-column="1"] input');run('press','Control+c')
run('click','[data-string="5"][data-column="10"] input');run('press','Control+v')
check('qaScore.cuerdas[5][10]===3')
# Keyboard context menu exposes the same actions and restores focus on Escape.
run('press','Shift+F10')
check('document.querySelector("[role=menu]")?.getAttribute("aria-label")==="Opciones de notas"')
run('press','Escape')
check('document.activeElement.closest("[data-tab-cell]")?.dataset.string==="5"')
# Single drag and hold leaves no duplicate; then undo restores it.
x,y=point(5,10);tx,ty=point(4,9)
mouse('move',x,y);mouse('down','left');time.sleep(.3);check('!!document.querySelector(".solo-floating-notes")')
mouse('move',tx,ty);mouse('up','left')
check('qaScore.cuerdas[5][10]===null && qaScore.cuerdas[4][9]===3')
run('find','role','button','click','--name','Deshacer','--exact')
check('qaScore.cuerdas[5][10]===3 && qaScore.cuerdas[4][9]===null')
# Reduced motion keeps the ghost usable without lift animation.
run('set','media','dark','reduced-motion');x,y=point(0,1)
mouse('move',x,y);mouse('down','left')
check('getComputedStyle(document.querySelector(".solo-floating-notes span")).animationName==="none"')
run('press','Escape');mouse('up','left')
run('set','viewport','375','812')
check('document.documentElement.scrollWidth<=innerWidth')
print('PASS: real pointer group/single drag, floating preview, sources hidden, overwrite, sparse clipboard offsets, zero frets, empty-cell paste, undo, Escape, keyboard copy/paste, reduced motion, 375px overflow')
errors = run('errors')['errors']
assert not errors, errors
print('PASS: no browser JavaScript errors')
run('close')
