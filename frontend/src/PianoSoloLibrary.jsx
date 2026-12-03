import { useLayoutEffect, useRef, useState } from 'react';
import PianoSolo from './PianoSolo.jsx';
import { transcribeAudio } from './audio-midi.js';
import Select from './Select.jsx';
import { pianoSolos, pianoSoloState, selectedPianoSolo } from './solo-library.js';
import { emptyTake } from './piano-take.js';
import { importPianoMidi, midiSoloName } from './piano-midi.js';

export default function PianoSoloLibrary({ song, onChange, transportRef, savedActions, selectedId, onSelect, onConverting, preserveSource = false, projectEditor = false, transportShortcuts = projectEditor }) {
  const solos = pianoSolos(song);
  const defaultId = selectedPianoSolo(solos, song.soloPianoPredeterminado)?.id;
  const [selected, setSelected] = useState(defaultId);
  const [blank, setBlank] = useState(() => ({ ...emptyTake, id: crypto.randomUUID() }));
  const [importing, setImporting] = useState(false), [importError, setImportError] = useState('');
  const [importedId, setImportedId] = useState(null), [audioId, setAudioId] = useState(null);
  const fileInput = useRef(null), picker = useRef(null), finishImport = useRef(null);
  const audioInput = useRef(null), conversion = useRef(null);
  const [mode, setMode] = useState('piano');
  const [status, setStatus] = useState(''), [converting, setConverting] = useState(false);
  useLayoutEffect(() => () => conversion.current?.abort(), [song.id]);
  const active = selectedPianoSolo(solos, selectedId ?? selected, defaultId) || blank;
  const select = onSelect || setSelected;
  const canAdd = !!onChange && solos.length < 32;
  const update = (list, defaultSolo = defaultId, deletedId) => onChange?.(pianoSoloState(list, defaultSolo), deletedId);
  const replaceCurrent = take => active === blank ? [take] : solos.map(s => s.id === active.id ? take : s);
  const withCurrentTake = () => {
    const current = transportRef?.current?.pause();
    return current && current !== active ? replaceCurrent(current) : solos;
  };
  useLayoutEffect(() => {
    finishImport.current = (take, fileName) => {
      if (!canAdd) throw new Error('Puedes guardar hasta 32 solos por canción.');
      const ready = withCurrentTake();
      if (ready.length >= 32) throw new Error('Puedes guardar hasta 32 solos por canción.');
      const next = { ...take, id: crypto.randomUUID(), nombre: midiSoloName(fileName, ready) };
      update([...ready, next]);
      setImportedId(next.id);
      select(next.id);
      return next.id;
    };
  });
  useLayoutEffect(() => {
    if (active.id === importedId) picker.current?.querySelector('[role="combobox"]')?.focus({ preventScroll: true });
  }, [active.id, importedId]);
  async function importFile(event) {
    const input = event.currentTarget, file = input.files?.[0];
    input.value = '';
    if (!file || conversion.current) return;
    setStatus('');
    setImportError('');
    setImporting(true);
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error('Elige un archivo MIDI de hasta 16 MB.');
      const buffer = await file.arrayBuffer();
      if (!input.isConnected || input.matches(':disabled')) return;
      finishImport.current(importPianoMidi(buffer, preserveSource), file.name);
    } catch (error) {
      setImportError(error instanceof Error && !(error instanceof DOMException)
        ? error.message : 'No se pudo leer el MIDI. Vuelve a seleccionar el archivo.');
    } finally {
      setImporting(false);
    }
  }
  async function importAudio(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || conversion.current) return;
    const controller = new AbortController();
    conversion.current = controller;
    setConverting(true);
    onConverting?.(true);
    setImportError('');
    setStatus('Enviando el archivo al motor de RePiano…');
    try {
      const take = await transcribeAudio(file, controller.signal, setStatus, mode, preserveSource);
      if (controller.signal.aborted) return;
      setAudioId(finishImport.current(take, file.name));
      const parts = Object.values(take.canales).map(style => style.nombre).join(', ');
      setStatus(take.notas.length + ' notas. Canales detectados: ' + parts + '.');
    } catch (error) {
      if (controller.signal.aborted) setStatus('Conversión cancelada.');
      else {
        setStatus('');
        setImportError(error instanceof TypeError ? 'Se perdió la conexión con RePiano. Vuelve a seleccionar el archivo.' : error.message);
      }
    } finally {
      conversion.current = null;
      setConverting(false);
      onConverting?.(false);
    }
  }
  const choose = value => {
    setImportError('');
    if (!converting) setStatus('');
    if (value === '__import') { fileInput.current?.click(); return; }
    const ready = withCurrentTake();
    if (value === '__add') {
      let index = ready.length + 1;
      while (ready.some(s => s.nombre.toLowerCase() === `solo ${index}`)) index++;
      const next = { ...emptyTake, id: crypto.randomUUID(), nombre: `Solo ${index}` };
      update([...ready, next]); select(next.id);
    } else { if (ready !== solos) update(ready); select(value); }
  };
  const deleteActive = () => {
    transportRef?.current?.pause();
    const remaining = solos.filter(s => s.id !== active.id);
    const next = selectedPianoSolo(remaining, defaultId);
    if (!next) setBlank({ ...emptyTake, id: crypto.randomUUID() });
    update(remaining, next?.id, active.id);
    select(next?.id ?? null);
    setStatus('');
    setImportError('');
    requestAnimationFrame(() => picker.current?.querySelector('[role="combobox"]')?.focus({ preventScroll: true }));
  };
  const selector = <label ref={picker} className="piano-solo-picker"><span>Solo</span><Select aria-label="Solo de esta canción" aria-busy={importing} value={active.id} onChange={e => choose(e.target.value)}>
    {!solos.length && <option value={blank.id}>{blank.nombre}</option>}
    {solos.map(s => <option key={s.id} value={s.id}>{s.nombre || 'Solo sin nombre'}{s.id === defaultId ? ' · Predeterminado' : ''}</option>)}
    {canAdd && <option value="__add">Agregar solo</option>}
    {onChange && <option value="__import" disabled={!canAdd || importing || converting}>Importar MIDI</option>}
  </Select></label>;
  const audioAction = onChange && (converting
    ? <button type="button" onClick={() => conversion.current?.abort()}>Cancelar conversión</button>
     : <><label className="piano-mode"><span>Transcripción</span>
        <select value={mode} onChange={event => setMode(event.target.value)}>
          <option value="piano">Piano a dos manos</option><option value="piano-fiel">Piano con pedal original</option><option value="pop-piano">Pop · piano a dos manos</option>
          <option value="pop-synth">Pop · sintetizador</option><option value="todos">Todos los instrumentos</option>
        </select></label><button type="button" className="piano-audio-import" disabled={!canAdd || importing} onClick={() => audioInput.current?.click()}
        title="Crear un solo desde un MP3 o MP4 con sonido, de hasta 10 minutos y 128 MB">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M3 10v4m4-8v12m5-16v20m5-16v12m4-8v4" /></svg>
        Convertir audio a MIDI</button></>);
  return <>
    {onChange && <input type="file" ref={fileInput} hidden accept=".mid,.midi,audio/midi,audio/x-midi" onChange={importFile} />}
    {onChange && <input type="file" ref={audioInput} hidden accept=".mp3,.mp4,audio/mpeg,video/mp4" onChange={importAudio} />}
    <PianoSolo projectEditor={projectEditor} transportShortcuts={transportShortcuts} convertedAudio={active.id === audioId && !converting} audioAction={audioAction} importStatus={status} key={`${active.id}-${song.soloViewVersion || 0}`} savedActions={savedActions} value={active} transportRef={transportRef} soloSelector={selector}
    openFullKeyboard={active.id === importedId} importError={importError}
    onChange={onChange ? value => update(replaceCurrent(value)) : undefined}
    onDelete={onChange && active !== blank && !importing ? deleteActive : undefined}
    defaultSelector={onChange && solos.length > 0 ? <label>Solo predeterminado al abrir esta canción<Select aria-label="Solo predeterminado" value={defaultId} onChange={e => update(solos, e.target.value)}>
      {solos.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
    </Select></label> : null} />
  </>
}
