import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Select from './Select.jsx';
import { assignComputerKey, computerBindings, pianoTransportCodes, validComputerCode } from './piano-computer.js';
import { pitchName } from './piano-take.js';

const keys = Array.from({ length: 88 }, (_, i) => i + 21);
const dark = pitch => [1, 3, 6, 8, 10].includes(pitch % 12);
const whites = keys.filter(pitch => !dark(pitch));
const cleanMapping = mapping => Object.fromEntries(computerBindings('custom', 4, mapping).map(({ code, pitch, label }) => [code, { pitch, label }]));

export default function PianoComputerEditor({ mapping, profiles, onSave, onDelete, onApply, onClose, storageError, projectEditor = false }) {
  const dialog = useRef(null), title = useId(), help = useId();
  const [draft, setDraft] = useState(() => cleanMapping(mapping)), [selected, setSelected] = useState(null);
  const [profile, setProfile] = useState(''), [name, setName] = useState(''), [notice, setNotice] = useState('');
  const labels = new Map(computerBindings('custom', 4, draft)
    .filter(key => !projectEditor || !pianoTransportCodes.includes(key.code)).map(key => [key.pitch, key.label]));
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current.showModal();
    return () => { dialog.current?.close(); previous?.focus({ preventScroll: true }); };
  }, []);
  const select = pitch => {
    setSelected(pitch); setNotice('');
    dialog.current.querySelector(`[data-pitch="${pitch}"]`)?.focus({ preventScroll: true });
  };
  function capture(event) {
    if (!event.target.closest('.piano-mapping-instrument') || selected === null || event.key === 'Tab' || event.key === 'Escape') return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || !validComputerCode(event.code)) return;
    // A dead accent still has a stable physical code on Spanish Mac keyboards.
    if (event.isComposing && event.key !== 'Dead') return;
    event.preventDefault(); event.stopPropagation();
    if (projectEditor && pianoTransportCodes.includes(event.code)) {
      setNotice('Espacio y las flechas están reservados para controlar el MIDI.');
      return;
    }
    const previous = draft[event.code];
    const next = assignComputerKey(draft, selected, event);
    setDraft(next);
    setNotice(`${next[event.code].label} asignada a ${pitchName(selected)}.${previous && previous.pitch !== selected ? ` Se quitó de ${pitchName(previous.pitch)}.` : ''}`);
  }
  return createPortal(<dialog ref={dialog} className="piano-studio piano-mapping-dialog" aria-labelledby={title} aria-describedby={help}
    onKeyDown={capture} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><div><h2 id={title}>Teclado personalizado</h2><p id={help}>Elige una nota y pulsa la tecla de tu Mac que quieras asignarle.</p></div>
      <button type="button" onClick={onClose} aria-label="Cerrar teclado personalizado">Cerrar</button></header>
    <div className="piano-mapping-toolbar">
      <label>Estilos guardados<Select aria-label="Estilos guardados" value={profile} onChange={event => {
        const saved = profiles.find(item => item.id === event.target.value);
        setProfile(saved?.id || ''); setName(saved?.name || ''); setNotice(''); setSelected(null);
        if (saved) setDraft(cleanMapping(saved.mapping));
      }}><option value="">Nuevo estilo</option>{profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
      <label>Nombre del estilo<input maxLength={60} value={name} placeholder="Mi teclado Mac" onChange={event => setName(event.target.value)} /></label>
      <button type="button" disabled={!name.trim() || !labels.size} onClick={() => {
        const id = profile || crypto.randomUUID();
        onSave({ id, name: name.trim(), mapping: draft }); setProfile(id); setNotice('Estilo guardado en este navegador.');
      }}>Guardar estilo</button>
      <button type="button" className="piano-danger" disabled={!profile} onClick={() => {
        onDelete(profile); setProfile(''); setName(''); setNotice('Estilo eliminado. Las asignaciones actuales siguen disponibles.');
      }}>Eliminar estilo</button>
    </div>
    <div className="piano-mapping-instrument" role="group" aria-label="88 teclas del piano, de La0 a Do8">
      {keys.map(pitch => {
        const black = dark(pitch), slot = whites.filter(key => key < pitch).length;
        return <button type="button" key={pitch} data-pitch={pitch} className={`piano-mapping-key ${black ? 'mapping-black' : 'mapping-white'}${labels.has(pitch) ? ' is-assigned' : ''}`}
          style={{ left: `${(black ? slot - .3 : slot) / 52 * 100}%`, width: `${(black ? .6 : 1) / 52 * 100}%` }}
          aria-label={`${pitchName(pitch)}${labels.has(pitch) ? `, asignada a ${labels.get(pitch)}` : ', sin asignar'}`}
          aria-pressed={selected === pitch} onClick={() => select(pitch)}>
          <kbd title={labels.get(pitch)}>{labels.get(pitch) || ''}</kbd>
          {!black && <small>{pitchName(pitch)}</small>}
        </button>;
      })}
    </div>
    <div className="piano-mapping-selection">
      <p role="status" aria-live="polite">{notice || (selected === null ? 'Selecciona una de las 88 notas para empezar.' : `${pitchName(selected)} seleccionada. Pulsa una tecla para asignarla.`)}</p>
      <button type="button" disabled={selected === null || !labels.has(selected)} onClick={() => {
        setDraft(Object.fromEntries(Object.entries(draft).filter(([, key]) => key.pitch !== selected)));
        setNotice(`Asignación de ${pitchName(selected)} eliminada.`);
      }}>Quitar asignación</button>
    </div>
    <p className="piano-help">Puedes tocar acordes. Una tecla del Mac corresponde a una nota. Tab y Esc permiten navegar y cerrar; los atajos con ⌘, Control y Opción conservan su función. Las teclas que macOS reserva para el sistema no se pueden capturar.</p>
    {storageError && <p role="alert" className="piano-help piano-danger">{storageError}</p>}
    <footer><span>{labels.size} de 88 notas asignadas</span><button type="button" onClick={onClose}>Cancelar</button>
      <button type="button" className="piano-primary" disabled={!labels.size} onClick={() => onApply(draft)}>Usar distribución</button></footer>
  </dialog>, document.body);
}
