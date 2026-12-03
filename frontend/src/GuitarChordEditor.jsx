import { useEffect, useRef, useState, startTransition, ViewTransition } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChordCards } from './ChordKeyboard.jsx';
import GuitarFretboard from './GuitarFretboard.jsx';
import useChordSound from './useChordSound.js';
import { OPEN_STRINGS, GUITAR_SHAPES, GUITAR_TUNING, MAX_FRET, detectGuitarChords, firstVisibleFret, guitarNotes } from './guitar-chords.js';
import { keyName } from './chords.js';
import './chords.css';
import Select from './Select.jsx';

const PAGE_SIZE = 4;

function FretWindowInput({ value, min, max, onChange }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return <input type="text" inputMode="numeric" pattern="[0-9]*" maxLength={2} value={text}
    onFocus={e => e.target.select()} onBlur={() => setText(String(value))} onChange={e => {
      if (!/^\d{0,2}$/.test(e.target.value)) return;
      setText(e.target.value);
      const next = Number(e.target.value);
      if (next >= min && next <= max) onChange(next);
    }} />;
}

export default function GuitarChordEditor({ value = [], onChange, onOpenChange }) {
  const [open, setOpen] = useState(false), [strings, setStrings] = useState([...OPEN_STRINGS]);
  const [capoInput, setCapoInput] = useState(''), [start, setStart] = useState(1);
  const [editing, setEditing] = useState(null), [customName, setCustomName] = useState(null), [chosen, setChosen] = useState('');
  const [search, setSearch] = useState(''), [notice, setNotice] = useState('');
  const [panel, setPanel] = useState('acorde'), [page, setPage] = useState(0);
  const addRef = useRef(null), workbenchRef = useRef(null);
  const reduced = useReducedMotion(), { play, error } = useChordSound();
  const capo = Number(capoInput || 0);
  const notes = guitarNotes(strings, capo), matches = detectGuitarChords(strings);
  const detected = matches.find(c => c.label === chosen) || matches[0];
  const hiddenPoints = strings.some(f => f > 0 && (f < start || f >= start + 5));
  const name = (customName ?? detected?.label ?? '').trim();
  const shapes = GUITAR_SHAPES.filter(s => s.name.toLowerCase().includes(search.trim().toLowerCase()) && s.strings.every(f => f < 0 || f + capo <= MAX_FRET));
  const lastPage = Math.max(0, Math.ceil(shapes.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);
  useEffect(() => {
    onOpenChange?.(open);
    if (open) workbenchRef.current?.querySelector('.guitar-string-state')?.focus({ preventScroll: true });
  }, [open, onOpenChange]);
  const resetName = () => { setChosen(''); setCustomName(null); };
  const close = () => { setOpen(false); setEditing(null); requestAnimationFrame(() => addRef.current?.focus()); };
  const changeStrings = next => {
    const i = next.findIndex((f, i) => f !== strings[i]);
    setStrings(next); resetName();
    if (i >= 0 && next[i] >= 0) play([GUITAR_TUNING[i] + capo + next[i]], true);
  };
  const loadShape = shape => {
    setStrings([...shape.strings]); setStart(Math.min(firstVisibleFret(shape.strings), MAX_FRET - capo - 4)); resetName();
    const preferred = detectGuitarChords(shape.strings).find(c => c.label === shape.name);
    if (preferred) setChosen(preferred.label);
    play(guitarNotes(shape.strings, capo), true);
  };
  const save = () => {
    const chord = { nombre: name, notas: notes, cuerdas: [...strings], capotraste: capo };
    startTransition(() => onChange(editing === null ? [...value, chord] : value.map((c, i) => i === editing ? chord : c)));
    setNotice(`${name} ${editing === null ? 'añadido a tus acordes' : 'actualizado'}.`); close();
  };
  return <div className={`chord-editor guitar-chord-editor${open ? ' is-open' : ''}`}>
    <div className="chord-section-title"><div><p className="eyebrow">TU MAPA DE ACORDES</p><h2>Construye tu acorde.</h2><p>Marca el mástil, escucha las cuerdas y guarda tu posición.</p></div>
      <button ref={addRef} type="button" className="chord-primary" disabled={value.length >= 64} onClick={() => {
        setStrings([...OPEN_STRINGS]); setCapoInput(''); setStart(1); resetName(); setSearch(''); setPage(0); setPanel('acorde'); setEditing(null); setOpen(true);
      }}>+ Agregar acordes</button></div>
    <AnimatePresence initial={false}>{open && <motion.section ref={workbenchRef} className="chord-workbench guitar-workbench" key="guitar-workbench"
      initial={{ opacity: 0, y: reduced ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: .18 }}
      aria-label="Crear acorde de guitarra" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <div className="guitar-board-column"><GuitarFretboard strings={strings} capo={capo} start={start} onChange={changeStrings} />
        <p className="guitar-board-caption">○ al aire · pulsa arriba para silenciar · cejilla automática</p></div>
      <div className="guitar-control-column">
        <div className="guitar-result-heading"><div><span className="eyebrow">{detected ? 'ACORDE DETECTADO' : 'EXPLORA EL MÁSTIL'}</span>
          <h2 aria-live="polite" aria-atomic="true">{name || 'Tu combinación'}</h2></div>
          <button type="button" onClick={close} aria-label="Cancelar edición del acorde">Cancelar</button></div>
        <div className="guitar-panel-tabs" role="group" aria-label="Herramientas del acorde">
          <button type="button" aria-pressed={panel === 'acorde'} onClick={() => setPanel('acorde')}>Mi acorde</button>
          <button type="button" aria-pressed={panel === 'posiciones'} onClick={() => setPanel('posiciones')}>Posiciones <span>{GUITAR_SHAPES.length}</span></button>
        </div>
        <div className="guitar-panel-content">
          {panel === 'acorde' ? <div className="guitar-settings-panel">
            <label className="chord-custom">Nombre para guardar<input value={customName ?? detected?.label ?? ''} maxLength={60} onChange={e => setCustomName(e.target.value)} placeholder="Nombre del acorde" /></label>
            <div className="guitar-number-fields">
              <label>Capotraste<input type="text" inputMode="numeric" pattern="[0-9]*" maxLength={2} value={capoInput} placeholder="Sin capo" aria-describedby="guitar-capo-hint" onChange={e => {
                const text = e.target.value;
                if (!/^\d{0,2}$/.test(text) || Number(text) > 12) return;
                const next = Number(text || 0);
                setCapoInput(text); setStart(s => Math.min(s, MAX_FRET - next - 4));
                setStrings(s => s.map(f => f + next > MAX_FRET ? 0 : f)); resetName();
              }} /></label>
              <div className="guitar-view-field"><label>Primer traste visible<FretWindowInput value={start + capo} min={capo + 1} max={MAX_FRET - 4} onChange={fret => setStart(fret - capo)} /></label>{hiddenPoints && <button type="button" className="guitar-view-reset" aria-label="Ver puntos fuera de esta vista" onClick={() => setStart(Math.min(firstVisibleFret(strings), MAX_FRET - capo - 4))}>↩</button>}</div>
            </div>
            <p id="guitar-capo-hint" className="guitar-inline-help">1–12 · borra para quitarlo. Nombre sin transponer.</p>
            <p className="guitar-sounding-notes">{notes.length ? `Sonido: ${notes.map(keyName).join(' · ')}` : 'Todas las cuerdas están silenciadas.'}{detected?.omittedFifth ? ' · sin 5.ª' : ''}</p>
            {!detected && <p className="guitar-inline-help">Puedes guardar esta posición con tu propio nombre.</p>}
          </div> : <div className="guitar-library-panel">
            <label className="guitar-shape-search"><span className="guitar-visually-hidden">Buscar acorde</span><input type="search" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} placeholder="Buscar: C, Am, F#, D7…" /></label>
            <div className="guitar-shape-list">{shapes.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map((shape, i) => <button type="button" key={`${shape.name}-${i}`} onClick={() => loadShape(shape)}><strong>{shape.name}</strong><span>{shape.strings.map(f => f < 0 ? '×' : f).join(' · ')}</span></button>)}</div>
            {!shapes.length && <p className="guitar-inline-help">Sin posiciones. Puedes construirla en el mástil.</p>}
            <div className="guitar-library-pagination"><button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} aria-label="Posiciones anteriores">Anterior</button><span role="status">{shapes.length ? `${currentPage + 1} / ${lastPage + 1}` : '0 resultados'}</span><button type="button" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)} aria-label="Posiciones siguientes">Siguiente</button></div>
          </div>}
        </div>
        {matches.length > 1 && <label className="guitar-reading">Lecturas del acorde<Select aria-label="Lecturas del acorde" value={detected?.label || ''} onChange={e => { setChosen(e.target.value); setCustomName(null); }}>{matches.map(c => <option key={c.label} value={c.label}>{c.label}{c.omittedFifth ? ' (sin 5.ª)' : ''}{c.extraNotes ? ` (${c.extraNotes.join(', ')} al aire adicional)` : ''}</option>)}</Select></label>}
        {detected?.extraNotes && <p className="guitar-inline-help">{detected.extraNotes.join(', ')} al aire adicional. Puedes conservar este nombre o elegir la lectura completa.</p>}
        {error && <p className="guitar-inline-help" role="status">{error}</p>}
        <div className="chord-workbench-actions"><button type="button" disabled={strings.every(f => f === 0)} onClick={() => { setStrings([...OPEN_STRINGS]); resetName(); }}>Limpiar</button>
          <button type="button" disabled={!notes.length} onClick={() => play(notes, true)}>Escuchar</button>
          <button type="button" className="chord-primary" disabled={!notes.length || !name} onClick={save}>{editing === null ? 'Guardar acorde' : 'Actualizar'}</button></div>
      </div>
    </motion.section>}</AnimatePresence>
    <div className="guitar-saved"><p className="chord-notice" role="status">{notice}</p>
      <ViewTransition><div><ChordCards chords={value} onEdit={i => {
        const chord = value[i]; setEditing(i); setStrings([...chord.cuerdas]); setCapoInput(chord.capotraste ? String(chord.capotraste) : ''); setStart(Math.min(firstVisibleFret(chord.cuerdas), MAX_FRET - (chord.capotraste || 0) - 4));
        setCustomName(chord.nombre); setChosen(''); setPanel('acorde'); setOpen(true);
      }} onRemove={i => { startTransition(() => onChange(value.filter((_, j) => i !== j))); setNotice('Acorde quitado.'); setOpen(false); setEditing(null); }} /></div></ViewTransition>
      {!value.length && !open && <div className="chord-empty">Tus acordes aparecerán aquí con sus puntos y cejillas en morado.</div>}
    </div>
  </div>;
}
