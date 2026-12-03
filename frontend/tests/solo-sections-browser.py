# Start the frontend with npm run dev, then run python3 tests/solo-sections-browser.py.
import subprocess, json, time, os, tempfile
from pathlib import Path
FRONTEND = Path(__file__).resolve().parents[1]
SESSION = subprocess.run(['npx', '--yes', 'agent-browser', 'session', 'id', '--scope', 'worktree', '--prefix', 'solo-sections'], cwd=FRONTEND, capture_output=True, text=True, check=True).stdout.strip()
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
run('open', 'http://127.0.0.1:5173/tests/solo-editor.html?sections=1')
run('wait','[data-tab-section="2"]');run('errors','--clear')
run('set','viewport','1440','1200');mouse('up','left')
ev('Object.assign(document.querySelector(".solo-score-rows").style,{maxHeight:"700px",overflowY:"auto"})')
def section_point(i, selector):
 return ev(f"""(()=>{{const node=document.querySelector('[data-tab-section="{i}"] {selector}');node.scrollIntoView({{block:'nearest',behavior:'instant'}});const r=node.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}})()""")
def section_menu(i):
 return ev(f"""(()=>{{const n=document.querySelector('[data-tab-section="{i}"] .solo-section-handle');const r=n.getBoundingClientRect();n.dispatchEvent(new MouseEvent("contextmenu",{{bubbles:true,cancelable:true,clientX:r.x+5,clientY:r.y+5}}));return true}})()""")
# Resize uses the right edge, commits once, preserves all notes and supports undo.
before=ev('JSON.stringify(qaScore.cuerdas)')
x,y=section_point(0,'.solo-section-resize');mouse('move',x,y);mouse('down','left');mouse('move',x-300,y,'--duration','180','--steps','12');mouse('up','left')
check('qaScore.anchos[0]<90 && qaScore.anchos[0]>50')
assert ev('JSON.stringify(qaScore.cuerdas)')==before
run('find','role','button','click','--name','Deshacer','--exact')
check('qaScore.anchos[0]===100')
# The section ghost contains every string and note. Moving the second section up reflows the first.
ev("""document.querySelector('[data-tab-section="1"]').dataset.qaIdentity="moving" """)
x,y=section_point(1,'.solo-section-handle');tx,ty=section_point(0,'.solo-section-handle')
mouse('move',x,y);mouse('down','left')
check('document.querySelectorAll(".solo-floating-section .guitar-tab-string").length===6')
check('document.querySelector(".solo-score-rows > .solo-tab-section").dataset.tabSection==="0"')
mouse('move',tx,ty,'--duration','200','--steps','12')
check('document.querySelector(".solo-score-rows > .solo-tab-section").dataset.tabSection==="1"')
run('screenshot',str(Path(tempfile.gettempdir())/'solo-section-moving-qa.png'))
mouse('up','left')
check('qaScore.cuerdas[1][1]===7 && qaScore.cuerdas[0][12]===3 && qaScore.anchos[0]===70 && qaScore.anchos[1]===100')
check('!document.querySelector(".solo-floating-section")')
check("""document.querySelector('[data-tab-section="0"]').dataset.qaIdentity==="moving" """)
# Reorder again by menu, then delete that entire section and undo both operations.
section_menu(0);run('find','role','menuitem','click','--name','Bajar sección','--exact')
check('qaScore.cuerdas[0][0]===3 && qaScore.cuerdas[1][13]===7')
section_menu(1);run('find','role','menuitem','click','--name','Eliminar sección','--exact')
check('qaScore.cuerdas[0].length===24 && qaScore.cuerdas[2][13]===12 && qaScore.vibratos[0].inicio===13 && qaScore.anchos[1]===50')
run('find','role','button','click','--name','Deshacer','--exact')
check('qaScore.cuerdas[1][13]===7 && qaScore.cuerdas[0].length===36')
# Escape cancels a section drag without changing saved content.
before=ev('JSON.stringify(qaScore)');x,y=section_point(0,'.solo-section-handle')
mouse('move',x,y);mouse('down','left');run('wait','--fn','!!document.querySelector(".solo-floating-section")');run('press','Escape');mouse('up','left')
assert ev('JSON.stringify(qaScore)')==before
check('!document.querySelector(".solo-floating-section")')
# Width has a keyboard alternative; menu supports keyboard and section movement.
run('focus','[data-tab-section="0"] .solo-section-resize');run('press','ArrowLeft');check('qaScore.anchos[0]<100')
run('focus','[data-tab-section="1"] .solo-section-handle');run('press','Alt+ArrowUp');check('qaScore.cuerdas[1][1]===7')
# Only the intended section disappears; deleting the final one leaves an editable empty measure.
for i in [2,1,0]:
 section_menu(i);run('find','role','menuitem','click','--name','Eliminar sección','--exact')
check('document.querySelectorAll(".solo-score-rows > .solo-tab-section").length===1 && qaScore.cuerdas.flat().every(n=>n===null)')
errors=run('errors')['errors'];assert not errors,errors
print('PASS: section resize, undo, floating group drag, live section order, menu/keyboard reorder, deletion, vibrato remapping, last-section empty measure, Escape, no browser errors')
run('close')
