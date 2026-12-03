import { useState, useRef, startTransition } from 'react';
import { motion, AnimatePresence, Reorder, useDragControls, useReducedMotion } from 'motion/react';
import { KEYS, noteName, keyName, detectChords } from './chords.js';
import './chords.css';
import GuitarFretboard from './GuitarFretboard.jsx';
import useSound from './useChordSound.js';

export function Keyboard({notes, onToggle}) {
  const whites = KEYS.filter(n => !noteName(n).includes('#'));
  const reduced = useReducedMotion();
  return <div className={`chord-keyboard${onToggle ? ' interactive' : ''}`} role={onToggle ? 'group' : 'img'} aria-label={onToggle ? 'Teclado de dos octavas y media. Pulsa para seleccionar o quitar notas.' : `Teclas seleccionadas: ${notes.map(keyName).join(', ')}`}>
    {KEYS.map(n => {
      const black = noteName(n).includes('#');
      const x = black ? whites.filter(w=>w<n).length - 0.32 : whites.indexOf(n);
      const props = {className:`chord-key ${black ? 'black' : 'white'}${notes.includes(n) ? ' selected' : ''}`, style:{left:`${x/whites.length*100}%`,width:`${(black ? .64 : 1)/whites.length*100}%`}};
      return onToggle ? <motion.button {...props} key={n} type="button" aria-label={keyName(n)} aria-pressed={notes.includes(n)} onClick={()=>onToggle(n)} whileTap={reduced ? undefined : {scaleY: .96}} transition={{type:'spring',stiffness:550,damping:30}}><span>{noteName(n)}</span>{notes.includes(n) && <i aria-hidden="true" />}</motion.button>
        : <div {...props} key={n} aria-hidden="true">{notes.includes(n) && <i />}</div>;
    })}
  </div>;
}

function ChordCard({ chord, index, count, identity, onEdit, onRemove, onReorder, play }) {
  const controls = useDragControls();
  const reduced = useReducedMotion();
  const [dragging, setDragging] = useState(false);
  const Card = onReorder ? Reorder.Item : motion.article;
  const move = (to, element) => {
    if (to < 0 || to >= count) return;
    const card = element.closest('.chord-card');
    onReorder(index, to);
    requestAnimationFrame(() => card?.focus({ preventScroll: true }));
  };
  return <Card as={onReorder ? 'article' : undefined} value={onReorder ? identity : undefined}
    layout="position" initial={false}
    transition={{ layout: reduced ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 34 }, default: { duration: reduced ? 0 : .18 } }}
    {...(onReorder ? {
      dragListener: false, dragControls: controls, dragMomentum: false,
      onPointerDown: e => {
        if (!e.isPrimary || e.button !== 0 || e.target.closest('button, a, input, select, textarea')) return;
        controls.start(e);
      },
      onDragStart: () => setDragging(true), onDragEnd: () => setDragging(false),
      onPointerCancel: () => setDragging(false),
      whileDrag: { scale: reduced ? 1 : 1.025, boxShadow: '0 12px 32px #0009', backgroundColor: '#15101f' },
    } : {})}
    className={`chord-card${chord.cuerdas ? ' guitar-card' : ''}${onReorder ? ' is-reorderable' : ''}${dragging ? ' is-dragging' : ''}`}
    data-chord-index={index} tabIndex={onReorder ? 0 : undefined}
    aria-label={onReorder ? `${chord.nombre}, posición ${index + 1} de ${count}` : undefined}
    aria-keyshortcuts={onReorder ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
    onKeyDown={e => {
      if (onReorder && e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        move(index + (e.key === 'ArrowUp' ? -1 : 1), e.currentTarget);
      }
    }}>
    <div className="chord-card-title"><h3>{chord.nombre}</h3><button type="button" onClick={()=>play(chord.notas, !!chord.cuerdas)} aria-label={`Escuchar ${chord.nombre}`}>Escuchar</button></div>
    {chord.cuerdas ? <GuitarFretboard strings={chord.cuerdas} capo={chord.capotraste || 0} /> : <Keyboard notes={chord.notas} />}
    <p className="chord-note-list">{chord.cuerdas && <>Guitarra · {chord.capotraste ? `Capotraste ${chord.capotraste}` : 'Sin capotraste'}<br /></>}{chord.notas.map(keyName).join(' · ')}</p>
    {onReorder && <div className="chord-order-actions">
      <button type="button" disabled={index === 0} aria-label={`Subir ${chord.nombre}`} onClick={e => move(index - 1, e.currentTarget)}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 19V5m-6 6 6-6 6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <button type="button" disabled={index === count - 1} aria-label={`Bajar ${chord.nombre}`} onClick={e => move(index + 1, e.currentTarget)}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 5v14m-6-6 6 6 6-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </div>}
    {onEdit && <div className="chord-card-actions"><button type="button" onClick={()=>onEdit(index)}>Editar</button><button type="button" onClick={()=>onRemove(index)} aria-label={`Quitar ${chord.nombre}`}>Quitar</button></div>}
  </Card>;
}

export function ChordCards({chords = [], chordIds, onEdit, onRemove, onReorder, onOrderChange}) {
  const {play, error} = useSound();
  const Grid = onReorder ? Reorder.Group : motion.div;
  return <div className="chord-collection">
    {chords.length > 0 && <div className="chord-section-title"><h2>Acordes de la canción</h2><span>{chords.length} {chords.length===1?'guardado':'guardados'}</span></div>}
    <Grid className="chord-grid" {...(onReorder ? { as: 'div', axis: 'y', values: chordIds, onReorder: onOrderChange } : {})}>
      {chords.map((chord,index) => <ChordCard key={chordIds?.[index] ?? `${chord.nombre}:${chord.notas.join(',')}:${index}`}
        chord={chord} index={index} count={chords.length} identity={chordIds?.[index]}
        onEdit={onEdit} onRemove={onRemove} onReorder={onReorder} play={play} />)}
    </Grid>
    {error && <p role="status">{error}</p>}
  </div>;
}

export default function ChordEditor({value = [], onChange}) {
  const [open,setOpen] = useState(false), [notes,setNotes] = useState([]), [chosen,setChosen] = useState(''), [editing,setEditing] = useState(null), [customName,setCustomName] = useState(null);
  const [notice,setNotice] = useState('');
  const addRef = useRef(null), workbenchRef = useRef(null);
  const reduced = useReducedMotion(), {play,error} = useSound();
  const matches = detectChords(notes), detected = matches.find(c=>c.name===chosen) || matches[0];
  const name = (customName ?? detected?.name ?? '').trim();
  const close = () => {setOpen(false); setEditing(null); addRef.current?.focus();};
  const save = () => {
    const chord = {nombre:name,notas:notes};
    startTransition(()=>onChange(editing === null ? [...value,chord] : value.map((c,i)=>i===editing?chord:c)));
    setNotice(`${name} ${editing===null?'añadido a tus acordes':'actualizado'}.`); close();
  };
  return <div className="chord-editor">
    <div className="chord-section-title"><div><p className="eyebrow">TU MAPA DE ACORDES</p><h2>Construye tu acorde.</h2><p>Selecciona las teclas, escucha y guarda tu posición.</p></div>
      <button ref={addRef} type="button" className="chord-primary" disabled={value.length>=64} onClick={()=>{setNotes([]);setChosen('');setCustomName(null);setEditing(null);setOpen(true);}}>+ Agregar acordes</button></div>
    <AnimatePresence initial={false}>{open && <motion.section ref={workbenchRef} className="chord-workbench" key={editing ?? 'new'} initial={{opacity:0,y:reduced?0:12}} animate={{opacity:1,y:0}} exit={{opacity:0,y:reduced?0:6}} transition={{duration:.2}} onAnimationComplete={()=>{if(open)workbenchRef.current?.scrollIntoView({block:'start',behavior:reduced?'instant':'smooth'});}} aria-label="Crear acorde">
      <div className="chord-result"><div><span className="eyebrow">{detected ? 'ACORDE DETECTADO' : 'EXPLORA EL TECLADO'}</span><h3 aria-live="polite" aria-atomic="true">{name || (notes.length ? 'Tu combinación' : 'Elige las notas')}</h3><p>{notes.length ? notes.map(noteName).join(' · ') : 'Por ejemplo: C, E, G y A# para C7.'}</p></div>
        <label className="chord-custom">Nombre para guardar<input value={customName ?? detected?.name ?? ''} maxLength={60} onChange={e=>setCustomName(e.target.value)} placeholder="Escribe el nombre que prefieras" /></label></div>
      <div className="chord-keyboard-scroll"><Keyboard notes={notes} onToggle={n=>{const added=!notes.includes(n);setNotes(added?[...notes,n].sort((a,b)=>a-b):notes.filter(x=>x!==n));setChosen('');play([n]);}} /></div>
      <div className="chord-range"><span>C3</span><span>2½ octavas · selecciona o desmarca cada tecla</span><span>F5</span></div>
      {matches.length>1 && <div className="chord-alternatives"><span>También puede leerse como:</span>{matches.map(c=><button type="button" key={c.name} aria-pressed={name===c.name} onClick={()=>{setChosen(c.name);setCustomName(null);}}>{c.name}</button>)}</div>}
      {notes.length>0 && !detected && <p className="chord-help">Sin coincidencia exacta. Puedes guardar esta posición con tu propio nombre.</p>}
      <div className="chord-workbench-actions"><button type="button" disabled={!notes.length} onClick={()=>{setNotes([]);setChosen('');setCustomName(null);}}>Limpiar</button><button type="button" disabled={!notes.length} onClick={()=>play(notes)}>Escuchar acorde</button><button type="button" onClick={close}>Cancelar</button><button className="chord-primary" type="button" disabled={!notes.length || !name} onClick={save}>{editing===null?'Agregar acorde':'Actualizar acorde'}</button></div>
      {error && <p role="status">{error}</p>}
    </motion.section>}</AnimatePresence>
    <p className="chord-notice" role="status">{notice}</p>
    <ChordCards chords={value} onEdit={i=>{setEditing(i);setNotes([...value[i].notas]);setChosen(value[i].nombre);setCustomName(value[i].nombre);setOpen(true);}} onRemove={i=>{startTransition(()=>onChange(value.filter((_,j)=>j!==i)));setNotice('Acorde quitado.');setOpen(false);setEditing(null);}} />
    {!value.length && !open && <div className="chord-empty">Tus acordes aparecerán aquí con sus teclas marcadas en morado.</div>}
  </div>;
}
