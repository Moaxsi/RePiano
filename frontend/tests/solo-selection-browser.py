# Start the frontend with npm run dev, then run python3 tests/solo-selection-browser.py.
import subprocess, json, time, os, tempfile
from pathlib import Path
FRONTEND = Path(__file__).resolve().parents[1]
SESSION = subprocess.run(['npx', '--yes', 'agent-browser', 'session', 'id', '--scope', 'worktree', '--prefix', 'solo-selection'], cwd=FRONTEND, capture_output=True, text=True, check=True).stdout.strip()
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
run('open', 'http://127.0.0.1:5173/tests/solo-editor.html')
run('wait','[data-tab-cell]');run('errors','--clear');run('set','viewport','1440','1100')
def box(s1,c1,s2,c2):
 x,y=point(s1,c1);tx,ty=point(s2,c2)
 mouse('move',x,y);mouse('down','left');mouse('move',tx,ty+10,'--duration','180','--steps','12');mouse('up','left')
box(0,0,1,4)
check('document.querySelectorAll(".is-selected").length===2')
context(0,1);run('find','role','menuitem','click','--name','Copiar','--exact')
context(3,5);run('find','role','menuitem','click','--name','Pegar','--exact')
check('qaScore.cuerdas[3][5]===3 && qaScore.cuerdas[4][7]===0')
run('fill','[data-string="5"][data-column="6"] input','7')
box(3,4,5,8)
check('document.querySelectorAll(".is-selected").length===3')
context(3,5);run('find','role','menuitem','click','--name','Pegar','--exact')
check('qaScore.cuerdas[3][5]===3 && qaScore.cuerdas[4][7]===0 && qaScore.cuerdas[5][6]===null && qaScore.cuerdas[0][1]===3')
context(3,5);run('find','role','menuitem','click','--name','Eliminar','--exact')
check('qaScore.cuerdas[3][5]===null && qaScore.cuerdas[4][7]===null && qaScore.cuerdas[0][1]===3')
run('find','role','button','click','--name','Deshacer','--exact')
check('qaScore.cuerdas[3][5]===3 && qaScore.cuerdas[4][7]===0')
box(3,4,5,8);run('focus','[data-string="3"][data-column="5"] input');run('press','Backspace')
check('qaScore.cuerdas[3][5]===null && qaScore.cuerdas[4][7]===null')
errors=run('errors')['errors'];assert not errors,errors
print('PASS: copy on first menu click, exact sparse paste, replacing the whole selected group, preserving copied sources, bulk menu deletion, undo, Backspace deletion, no browser errors')
run('close')
