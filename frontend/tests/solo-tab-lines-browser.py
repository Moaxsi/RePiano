# Start the frontend with npm run dev, then run python3 tests/solo-sections-browser.py.
import subprocess, json, time, os, tempfile
from pathlib import Path
FRONTEND = Path(__file__).resolve().parents[1]
SESSION = subprocess.run(['npx', '--yes', 'agent-browser', 'session', 'id', '--scope', 'worktree', '--prefix', 'tab-lines'], cwd=FRONTEND, capture_output=True, text=True, check=True).stdout.strip()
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
 return ev(f"""(()=>{{const n=document.querySelector(\'[data-string="{s}"][data-column="{c}"]\');const r=n.getBoundingClientRect();n.dispatchEvent(new MouseEvent("contextmenu",{{bubbles:true,cancelable:true,clientX:r.x+5,clientY:r.y+5}}));return true}})()""")
def check(js): assert ev(js),js
run('open', 'http://127.0.0.1:5173/tests/solo-editor.html?default=1')
run('wait','[data-tab-section="0"]')
run('set','viewport','1440','1200')
def widths(): return ev('Array.from(document.querySelectorAll(".solo-tab-section"),n=>n.getBoundingClientRect().width)')
check('qaScore.pulsos===4 && qaScore.divisiones.length===40 && qaScore.divisiones.every(n=>n===1)')
check('document.querySelectorAll(".solo-tab-section").length===1 && document.querySelectorAll(".solo-beat-handle").length===10')
check('qaScore.cuerdas.every(row=>row.length===40 && row.every(n=>n===null))')
check('document.querySelector(".solo-tab-section").clientWidth >= document.querySelector(".solo-score-rows").clientWidth-2')
run('find','role','button','click','--name','+ Continuar debajo','--exact')
check('qaScore.cuerdas.every(row=>row.length===80) && document.querySelectorAll(".solo-tab-section").length===2')
check('document.querySelectorAll(".solo-score-row").length===2 && document.querySelectorAll(".solo-beat-handle").length===20')
before=widths(); before_notes=ev('JSON.stringify(qaScore.cuerdas)')
# Reduce only the second TAB line by dragging its own right edge.
x,y=ev('(()=>{const n=document.querySelectorAll(".solo-section-resize")[1];n.scrollIntoView({block:"center"});const r=n.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()')
mouse('move',x,y);mouse('down','left');mouse('move',x-before[1]/2,y,'--duration','180','--steps','12');mouse('up','left')
after=widths();assert abs(after[0]-before[0])<1
assert .45<after[1]/before[1]<.55,(before,after)
assert ev('JSON.stringify(qaScore.cuerdas)')==before_notes
check('document.querySelectorAll(".solo-tab-section")[1].querySelectorAll("[data-tab-cell]").length===240')
check('document.querySelectorAll(".solo-tab-section")[1].querySelector("[data-tab-cell]").clientWidth>=23')
# Reorder the whole reduced line, then restore it to full width with the keyboard.
run('focus','[data-tab-section="1"] .solo-section-handle');run('press','Alt+ArrowUp')
check('qaScore.anchos[0]>=45 && qaScore.anchos[0]<=55 && qaScore.anchos[1]===null')
run('focus','[data-tab-section="0"] .solo-section-resize')
for _ in range(10): run('press','ArrowRight')
check('qaScore.anchos[0]===100')
assert abs(widths()[0]-widths()[1])<1
run('screenshot',str(Path(tempfile.gettempdir())/'repiano-tab-lines.png'))
run('set','viewport','390','844')
check('document.documentElement.scrollWidth<=innerWidth')
# The connected section wraps to fit a phone and retains every note.
run('open','http://127.0.0.1:5173/tests/solo-editor.html?connected=1')
run('wait','[data-tab-section="0"]')
check('document.querySelectorAll(".solo-tab-section").length===1 && document.querySelectorAll(".solo-score-row").length>1')
check('qaScore.cuerdas[3][0]===2 && qaScore.cuerdas[0][14]===7')
# Reproduce a previously saved long TAB with 40 bar markers: ten per line.
run('open','http://127.0.0.1:5173/tests/solo-editor.html?crowded=1')
run('wait','[data-tab-section="3"]')
run('set','viewport','1440','1200')
check('document.querySelectorAll(".solo-tab-section").length===4')
check('Array.from(document.querySelectorAll(".solo-tab-section")).every(n=>n.querySelectorAll(".solo-beat-handle").length===10)')
check('Array.from(document.querySelectorAll(".guitar-tab-string")).every(n=>n.querySelectorAll("input").length===40)')
check('qaScore.cuerdas[0].length===160 && qaScore.cuerdas[0][155]===12')
run('find','role','button','click','--name','+ Continuar debajo','--exact')
check('document.querySelectorAll(".solo-tab-section").length===5 && qaScore.cuerdas[0].length===200')
check('document.querySelectorAll(".solo-tab-section")[4].querySelectorAll(".solo-beat-handle").length===10')
run('screenshot',str(Path(tempfile.gettempdir())/'repiano-ten-bars.png'))
assert not run('errors')['errors']
print('PASS: full-width TAB creation, ten 4/4 measures, full continuation, independent half-width resize, whole-line reorder, width restoration, preserved legacy notes, mobile overflow')
run('close')
