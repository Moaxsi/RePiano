import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import RevealWords from './RevealWords.jsx';
import SearchField, { normalizeSearch } from './SearchField.jsx';
import PianoSoloLibrary from './PianoSoloLibrary.jsx';
import ChordEditor from './ChordKeyboard.jsx';
import GuitarChordEditor from './GuitarChordEditor.jsx';
import GuitarSoloEditor from './GuitarSolo.jsx';
import { insertSoloReference } from './guitar-solos.js';
import { LyricsText } from './Lyrics.jsx';
import { downloadPianoMidi, importPianoMidi } from './piano-midi.js';
import { pianoSoloState, selectedPianoSolo } from './solo-library.js';
import { listProjects, readProject, saveProject } from './projects.js';
import './project-studio.css';

const example = { id: 'piano-essence-iii', nombre: 'Piano Essence III', instrumento: 'piano' };
const instrumentName = instrument => instrument === 'piano' ? 'Piano' : 'Guitarra';
const projectDate = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', year: 'numeric' });
const instrumentCopy = { piano: 'Teclado, solos y editor MIDI', guitarra: 'Acordes, solos y tablaturas' };

function ProjectArrow() {
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 18 18 6M8 6h10v10" />
  </svg>;
}
const newProject = instrumento => ({
  id: crypto.randomUUID(), instrumento, revision: 0, nombre: '', acordes: [], letra: '', solosPiano: [], solos: [],
});

function SavedProjects({ navigate, revision, instrument, query = "", onSearch, expanded, onToggle }) {
  const [rows, setRows] = useState([]), [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    listProjects().then(list => { if (active) { setRows(list); setError(false); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [revision]);
  const available = rows.some(p => p.id === example.id) ? rows : [...rows, example];
  const terms = normalizeSearch(query).trim().split(/\s+/).filter(Boolean);
  const visible = available.filter(p => {
    if (instrument && p.instrumento !== instrument) return false;
    if (!terms.length) return true;
    const text = normalizeSearch(`${p.nombre} ${instrumentName(p.instrumento)}`);
    return terms.every(term => text.includes(term));
  });
  return <section className="project-library" aria-label="Proyectos guardados">
    <header><h2>Proyectos guardados</h2>{onToggle && <button type="button" className="project-library-toggle"
      aria-expanded={expanded} aria-controls="chooser-projects" aria-label={expanded ? 'Reducir proyectos guardados' : 'Ampliar proyectos guardados'}
      onClick={onToggle}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="m6 15 6-6 6 6" /></svg></button>}</header>
    {onSearch && <SearchField label="Buscar proyectos" value={query} onChange={onSearch} />}
    {error && <p role="alert">No se pudo leer el almacenamiento local.</p>}
    <p role="status" className={terms.length && !visible.length ? 'project-no-results' : 'sr-only'}>
      {terms.length > 0 && (visible.length === 0 ? 'No encontramos proyectos. Prueba con otro nombre o instrumento.'
        : visible.length === 1 ? '1 proyecto encontrado.' : `${visible.length} proyectos encontrados.`)}
    </p>
    <div className="project-results" id={onToggle ? "chooser-projects" : undefined}>
    {visible.map(p => <button type="button" className="project-row" key={p.id}
      onClick={() => navigate(`crear/${p.instrumento}/${p.id}`)}>
      <span><strong>{p.nombre}</strong><small>{instrumentName(p.instrumento)}{p === example ? ' · Ejemplo incluido' : p.updated ? ' · ' + projectDate.format(p.updated) : ''}</small></span>
      <ProjectArrow />
    </button>)}
    {!visible.length && !terms.length && <p className="field-help">Aquí aparecerá tu primer proyecto de {instrumentName(instrument).toLowerCase()}.</p>}
    </div>
  </section>;
}

export function ProjectChooser({ navigate, instrument, onPreview, reduced, query, onSearch }) {
  const [expanded, setExpanded] = useState(false);
  return <div className="project-chooser" data-expanded={expanded}>
    <h1 className="section-title" data-focus-heading tabIndex={-1}><RevealWords>Crear música</RevealWords></h1>
    <div className="project-instrument-slot" inert={expanded}><div className="project-instrument-clip"><div className="project-instruments" role="group" aria-label="Elige tu instrumento">
      {['piano', 'guitarra'].map(i => <motion.button type="button" className="project-instrument" key={i} data-preview={instrument === i}
        onHoverStart={() => onPreview(i)}
        onFocus={event => { if (event.currentTarget.matches(':focus-visible')) onPreview(i); }}
        whileTap={{ scale: reduced ? 1 : .99 }} onClick={() => navigate(`crear/${i}`)}>
        <span><strong>{instrumentName(i)}</strong><small>{instrumentCopy[i]}</small></span>
        <ProjectArrow />
      </motion.button>)}
    </div>
    </div></div>
    <SavedProjects navigate={navigate} query={query} onSearch={onSearch} expanded={expanded} onToggle={() => setExpanded(v => !v)} />
  </div>;
}

async function loadProject(id, instrument) {
  const project = await readProject(id);
  if (project?.instrumento === instrument) return project;
  if (id !== example.id || instrument !== 'piano') throw new Error('No se encontró este proyecto en el navegador.');
  const take = await exampleTake();
  return { ...newProject(instrument), ...example, ...pianoSoloState([take], take.id) };
}

async function exampleTake() {
  const response = await fetch('/ejemplos/piano-essence-iii.mid');
  if (!response.ok) throw new Error('No se pudo abrir el MIDI de ejemplo.');
  return { ...importPianoMidi(await response.arrayBuffer(), true), id: 'essence-dos-manos', nombre: example.nombre };
}

export function ProjectStudio({ instrument, projectId, navigate }) {
  const [project, setProject] = useState(() => projectId ? null : newProject(instrument));
  const [status, setStatus] = useState(''), [error, setError] = useState('');
  const [saving, setSaving] = useState(false), [converting, setConverting] = useState(false);
  const [loadingExample, setLoadingExample] = useState(false);
  const [activeSoloId, setActiveSoloId] = useState(null);
  const [dirty, setDirty] = useState(false);
  const transport = useRef(null), lyrics = useRef(null), title = useRef(null), lyricSelection = useRef(null);
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    loadProject(projectId, instrument).then(p => { if (active) setProject(p); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [instrument, projectId]);
  useEffect(() => {
    if (!dirty) return;
    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const edit = change => {
    setProject(p => ({ ...p, ...change }));
    setDirty(true); setStatus(''); setError('');
  };
  async function save(event) {
    event.preventDefault();
    if (saving || converting) return;
    if (!project.nombre.trim()) { title.current.focus(); setError('Escribe un nombre para guardar el proyecto.'); return; }
    const current = transport.current?.pause();
    const solos = project.solosPiano || [];
    const takes = solos.some(s => s.id === current?.id)
      ? solos.map(s => s.id === current.id ? current : s)
      : current?.notas.length ? [...solos, current] : solos;
    const data = { ...project, ...pianoSoloState(takes, project.soloPianoPredeterminado), nombre: project.nombre.trim() };
    delete data.soloPiano;
    setSaving(true); setError('');
    try {
      const saved = await saveProject(data);
      setProject(saved); setDirty(false); setStatus('Proyecto guardado.');
      if (!projectId) window.history.replaceState(null, '', `#crear/${instrument}/${saved.id}`);
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }
  function insertChord(name) {
    const field = lyrics.current, pos = field.selectionStart;
    const mark = `[${name}]`;
    edit({ letra: project.letra.slice(0, pos) + mark + project.letra.slice(pos) });
    field.focus();
    requestAnimationFrame(() => field.setSelectionRange(pos + mark.length, pos + mark.length));
  }
  function insertSolo(name) {
    const { start, end } = lyricSelection.current || {};
    const next = insertSoloReference(project.letra, name, start, end);
    edit({ letra: next.value });
    lyrics.current.focus();
    requestAnimationFrame(() => lyrics.current?.setSelectionRange(next.cursor, next.cursor));
  }
  if (!project) return <p role={error ? 'alert' : 'status'}>{error || 'Abriendo proyecto…'}</p>;
  const activeSolo = selectedPianoSolo(project.solosPiano || [], activeSoloId, project.soloPianoPredeterminado);
  const guitar = instrument === 'guitarra';
  const guitarSolos = project.solos || [];
  const Chords = instrument === 'piano' ? ChordEditor : GuitarChordEditor;
  return <div className="project-editor">
    <form onSubmit={save}><fieldset disabled={saving || loadingExample}>
      <div className="project-heading">
        <header><p className="eyebrow">Crear música</p>
          <h1 className="section-title" tabIndex={-1} data-focus-heading>Estudio de {instrumentName(instrument).toLowerCase()}</h1></header>
      <div className="project-titlebar">
        <label className="field">Nombre del proyecto<input ref={title} value={project.nombre} maxLength={120}
          placeholder="Proyecto sin título" onChange={e => edit({ nombre: e.target.value })} /></label>
        <button className="primary" type="submit" disabled={converting}>{saving ? 'Guardando…' : 'Guardar proyecto'}</button>
      </div>
      </div>
      <p className="project-status" role={error ? 'alert' : 'status'}>{error || status || (dirty ? 'Cambios sin guardar' : '')}</p>
      {instrument === 'piano' && <section className="project-midi"><div className="project-midi-heading">
        <h2>Editor MIDI</h2>
        {project.id === example.id && project.solosPiano.length < 32 && !project.solosPiano.some(s => s.id === 'essence-dos-manos') &&
          <button type="button" disabled={converting} onClick={async () => {
            setLoadingExample(true);
            try {
              const take = await exampleTake();
              const current = transport.current?.pause();
              setProject(p => {
                const solos = p.solosPiano.map(s => s.id === current?.id ? current : s);
                return { ...p, ...pianoSoloState([...solos, take], p.soloPianoPredeterminado) };
              });
              setDirty(true); setActiveSoloId(take.id); setError(''); setStatus('Versión a dos manos añadida.');
            } catch (e) { setError(e.message); }
            finally { setLoadingExample(false); }
          }}>Añadir ejemplo a dos manos</button>}
        </div>
        <PianoSoloLibrary projectEditor preserveSource song={project} onChange={edit} transportRef={transport} selectedId={activeSoloId} onSelect={setActiveSoloId} onConverting={setConverting}
          savedActions={<button type="button" disabled={!activeSolo?.notas.length} onClick={() => {
            const take = transport.current?.pause(); if (take?.notas.length) downloadPianoMidi(take);
          }}>Descargar MIDI</button>} /></section>}
      <Chords value={project.acordes} onChange={acordes => edit({ acordes })} />
      {guitar && <section className="project-guitar-solos" aria-labelledby="project-guitar-solo-heading">
        <h2 id="project-guitar-solo-heading">Solos de guitarra</h2>
        <GuitarSoloEditor solos={guitarSolos} lyrics={project.letra} onInsert={insertSolo}
          onChange={(solos, letra) => edit({ solos, letra })} />
      </section>}
      <section className="project-lyrics">
        <h2><label htmlFor="project-lyrics">Letra y acordes</label></h2>
        <p className="field-help" id="project-lyrics-help">Escribe el acorde antes de la sílaba, por ejemplo [Am]vuelvo a [G]casa.</p>
        {project.acordes.length > 0 && <div className="solo-reference-actions" role="group" aria-label="Insertar acorde">
          {project.acordes.map((chord, i) => <button type="button" key={i} onClick={() => insertChord(chord.nombre)}>[{chord.nombre}]</button>)}</div>}
        <textarea id="project-lyrics" ref={lyrics} rows={5} aria-describedby="project-lyrics-help" value={project.letra}
          onSelect={e => { lyricSelection.current = { start: e.target.selectionStart, end: e.target.selectionEnd }; }}
          onChange={e => edit({ letra: e.target.value })} />
        {project.letra && <div className="lyrics-preview"><LyricsText value={project.letra} solos={guitarSolos} /></div>}
      </section>
    </fieldset></form>
    <SavedProjects navigate={navigate} revision={project.revision} instrument={instrument} />
  </div>;
}
