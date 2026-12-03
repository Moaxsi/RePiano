import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'motion/react';
import { createSolo, duplicateSolo, MAX_SOLOS, MAX_SOLO_BEATS, MAX_BEAT_COLUMNS, SOLO_STRINGS, scoreColumns, referenceSolo, resizeMeasureBoundary, barColumns, addBar, moveBarWithNotes, removeBar, setSoloGrid, resizeBeat, soloNameError, renameSoloReferences, scoreSections, resizeSoloSection, removeSoloSection } from './guitar-solos.js';
import './guitar-solos.css';
import Select from './Select.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import useSoloPlayback from './useSoloPlayback.js';
import useTabSelection from './useTabSelection.js';
import useSoloSections from './useSoloSections.js';
import { fitTabLines, continueTabLine, addMeasure, changeMeter } from './guitar-solos.js';

function Wave() {
  return <svg width="32" height="14" viewBox="0 0 32 14" fill="none" aria-hidden="true"><path d="M0 7Q4 -3 8 7T16 7T24 7T32 7" stroke="currentColor" strokeWidth="1.8" /></svg>;
}

export function GuitarTab({ solo, onChange, resetToken, lyrics = false }) {
  const score = fitTabLines(solo), editable = Boolean(onChange);
  const [active, setActive] = useState(0), [beat, setBeat] = useState(0);
  const [tool, setTool] = useState(false), [anchor, setAnchor] = useState(null);
  const [selectedBar, setSelectedBar] = useState(1);
  const [menu, setMenu] = useState(null), [movingBar, setMovingBar] = useState(null);
  const menuRef = useRef(null);
  const [notice, setNotice] = useState('');
  const [tempoInput, setTempoInput] = useState(String(score.tempo));
  useEffect(() => { setTempoInput(String(solo.tempo ?? 80)); }, [solo.tempo]);
  const inputs = useRef([]), root = useRef(null), lines = useRef([]), rowNodes = useRef([]), drag = useRef(null), followed = useRef(-1);
  const helpId = useId(), columns = scoreColumns(score), total = columns.length;
  const bars = barColumns(score);
  const fullRests = new Set(columns.filter(c => score.cuerdas.every(row => row[c.column] === -1)).map(c => c.column));
  const compound = score.denominador === 8;
  const numerator = score.pulsos * (compound ? 3 : 1);
  const signature = numerator + '/' + (compound ? 8 : 4);
  const restSymbols = compound ? { 1: '𝄽·', 3: '𝄾', 6: '𝄿' } : { 1: '𝄽', 2: '𝄾', 3: '𝄾', 4: '𝄿', 8: '𝅀' };
  const rhythms = compound
    ? [[1, 'Negra con puntillo'], [2, 'Dosillo'], [3, 'Corchea'], [6, 'Semicorchea']]
    : [[1, 'Negra'], [2, 'Corchea'], [3, 'Tresillo de corcheas'], [4, 'Semicorchea'], [8, 'Fusa']];
  const activeColumn = Math.min(active, total * 6 - 1) % total;
  const isRest = fullRests.has(activeColumn);
  const canRest = score.cuerdas.every(row => row[activeColumn] == null || row[activeColumn] === -1);
  const [readingWidth, setReadingWidth] = useState(640);
  useEffect(() => {
    if (!root.current) return;
    const observer = new ResizeObserver(([entry]) => setReadingWidth(entry.contentRect.width));
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const sections = scoreSections(score);
  const rows = sections.flatMap(section => {
    const width = readingWidth * (section.width ?? 100) / 100;
    const capacity = Math.max(1, Math.floor((width - 64) / (lyrics ? 32 : 24)));
    const result = [];
    for (let start = section.start; start < section.end;) {
      const limit = Math.min(section.end, start + capacity);
      const end = limit === section.end ? limit : bars.findLast(bar => bar > start && bar <= limit) ?? limit;
      result.push({ start, count: end - start });
      start = end;
    }
    return result;
  });
  const reduced = useReducedMotion();
  const measureAt = column => bars.filter(bar => bar <= column).length + 1;
  const playback = useSoloPlayback(solo, (time, follow = true) => {
    const current = columns.findLast(column => column.time <= time);
    const rowIndex = current ? rows.findIndex(row => current.column >= row.start && current.column < row.start + row.count) : -1;
    lines.current.forEach((line, i) => {
      if (!line) return;
      line.hidden = i !== rowIndex;
      if (i === rowIndex) line.style.transform = `translateX(${(current.column - rows[i].start + Math.min(1, (time - current.time) / current.duration)) * 100}%)`;
    });
    if (rowIndex !== followed.current) {
      if (follow && rowIndex >= 0) rowNodes.current[rowIndex]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      followed.current = rowIndex;
    }
  });
  const update = next => { playback.stop(); onChange?.(next); };
  const selection = useTabSelection({ root, score, update, enabled: editable && !tool && movingBar === null, setNotice });
  const sectionUI = useSoloSections({ root, sections, score, update, clearSelection: selection.clear, setNotice });
  useEffect(() => { sectionUI.cancel(); selection.clear(); setMenu(null); setMovingBar(null); drag.current = null; }, [resetToken]);
  const openMenu = (event, column, bar = false, notes = false, string = null, section = null, notesToCopy = null) => {
    event.preventDefault(); event.stopPropagation();
    const bounds = root.current.getBoundingClientRect();
    const height = section !== null ? 300 : string !== null ? 175 : bar ? 90 : 50;
    setMenu({ column, bar, notes, string, section, notesToCopy, x: Math.max(0, Math.min(event.clientX - bounds.left, bounds.width - 190)), y: Math.max(0, Math.min(event.clientY - bounds.top, Math.min(innerHeight - 12, bounds.bottom) - bounds.top - height)) });
  };
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector('button:not(:disabled)')?.focus();
    const close = e => { if (!menuRef.current?.contains(e.target)) setMenu(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);
  const shiftBar = (column, delta) => {
    const next = moveBarWithNotes(score, column, delta);
    if (barColumns(next)[bars.indexOf(column)] === column) { setNotice('La línea llegó al límite disponible sin desplazar notas anteriores.'); return; }
    update(next); setMovingBar(null);
    setNotice('Línea y acordes posteriores movidos juntos. Puedes deshacerlo.');
  };
  const seekPointer = (e, row) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    const column = Math.max(row.start, Math.min(row.start + row.count - 1, row.start + Math.floor((e.clientX - bounds.left) / bounds.width * row.count)));
    playback.seek(columns[column].time);
  };
  const seekAcrossRows = e => {
    const target = rowNodes.current.flatMap((node, index) => {
      if (!node || !rows[index]) return [];
      const bounds = node.querySelector('.guitar-tab-staff').getBoundingClientRect();
      return [{ bounds, row: rows[index], distance: Math.max(bounds.top - e.clientY, 0, e.clientY - bounds.bottom) }];
    }).sort((a, b) => a.distance - b.distance)[0];
    if (!target) return;
    const { bounds, row } = target;
    const c = Math.max(row.start, Math.min(row.start + row.count - 1, row.start + Math.floor((e.clientX - bounds.left - 64) / ((bounds.width - 64) / row.count))));
    playback.seek(columns[c].time);
  };
  const move = (event, string, col) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    let nextString = string, nextCol = col;
    if (event.key === 'ArrowRight' || event.key === 'Enter') nextCol = Math.min(total - 1, col + 1);
    else if (event.key === 'ArrowLeft') nextCol = Math.max(0, col - 1);
    else if (event.key === 'ArrowDown') nextString = Math.min(5, string + 1);
    else if (event.key === 'ArrowUp') nextString = Math.max(0, string - 1);
    else if (event.key === 'Home') nextCol = 0;
    else if (event.key === 'End') nextCol = total - 1;
    else return;
    event.preventDefault(); inputs.current[nextString * total + nextCol]?.focus();
  };
  const mark = column => {
    if (anchor === null) { setAnchor(column); setNotice('Ahora elige dónde termina el vibrato.'); return; }
    update({ ...score, vibratos: [...score.vibratos, { inicio: Math.min(anchor, column, total - 1), fin: Math.min(total - 1, Math.max(anchor, column)) }] });
    setAnchor(null); setTool(false); setNotice('Vibrato añadido. Puedes quitarlo con un clic en su línea.');
  };
  return <div ref={root} {...selection.handlers} className={`guitar-tab${lyrics ? ' is-lyrics-tab' : ''}${editable ? ' is-editable' : ''}${selection.floating ? ' is-dragging-notes' : ''}`} style={{ '--tab-max-columns': Math.max(...rows.map(row => row.count)) }}>
    <div className="solo-transport">
      <button type="button" className="solo-play" disabled={playback.state === 'loading'} onClick={() => { setNotice(''); playback.play(); }}>{playback.state === 'playing' ? 'Pausar' : playback.state === 'paused' ? 'Reanudar' : 'Reproducir'}</button>
      <button type="button" onClick={playback.stop} disabled={playback.state === 'stopped'}>Detener</button>
      {editable ? <>
        <label>Tempo <span><input aria-label="Tempo en BPM" type="number" min="30" max="240" step="1" value={tempoInput} onChange={event => setTempoInput(event.target.value)} onBlur={() => {
          const n = Number(tempoInput);
          if (Number.isInteger(n) && n >= 30 && n <= 240) { if (n !== score.tempo) update({ ...score, tempo: n }); }
          else { setTempoInput(String(score.tempo)); setNotice('Elige un tempo de 30 a 240 BPM.'); }
        }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} /> {compound ? 'BPM · negra con puntillo' : 'BPM'}</span></label>
        <label>Ritmo <Select aria-label="Valor rítmico de cada posición" value={rhythms.some(([n]) => n === score.divisiones[0]) && score.divisiones.every(n => n === score.divisiones[0]) ? score.divisiones[0] : ''} onChange={event => update(setSoloGrid(score, Number(event.target.value)))}>
          <option value="" disabled>Personalizado</option>{rhythms.map(([n, name]) => <option key={n} value={n}>{name} · {n} por pulso</option>)}
        </Select></label>
        <label>Compás <Select aria-label="Compás" value={signature} onChange={event => {
          const next = changeMeter(score, event.target.value);
          if (next === score) setNotice('No hay espacio para completar el compás.');
          else update(next);
        }}>{['2/4','3/4','4/4','6/8','9/8','12/8'].map(meter => <option key={meter} value={meter}>{meter}</option>)}</Select></label>
        <button type="button" aria-pressed={isRest} disabled={!canRest} title="Selecciona una posición vacía para silenciar las seis cuerdas" onClick={() => {
          update({ ...score, cuerdas: score.cuerdas.map(row => row.map((note, i) => i === activeColumn ? (isRest ? null : -1) : note)) });
          inputs.current[active]?.focus();
        }}>Silencio</button>
        <button className="solo-vibrato-tool" type="button" aria-pressed={tool} onClick={() => { setTool(!tool); setAnchor(null); }}><Wave /> Vibrato</button>
      </> : !lyrics && <span className="solo-timing">{signature} · {score.tempo} BPM{compound && ' (negra con puntillo)'}{score.capotraste > 0 ? ` · Capo ${score.capotraste}` : ''}</span>}
    </div>
    {lyrics && <p className="solo-reading-timing solo-timing">{signature} · {score.tempo} BPM{compound && ' (negra con puntillo)'}{score.capotraste > 0 ? ` · Capo ${score.capotraste}` : ''}</p>}
    {editable && <details className="solo-beat-disclosure"><summary>Ajustes</summary><div className="solo-beat-settings">
      <label>Pulso <Select aria-label="Pulso que quieres ajustar" value={Math.min(beat, score.divisiones.length - 1)} onChange={e => setBeat(Number(e.target.value))}>{score.divisiones.map((_,i) => <option key={i} value={i}>Compás {Math.floor(i / score.pulsos) + 1} · {i % score.pulsos + 1}</option>)}</Select></label>
      <label>Posiciones <input aria-label="Posiciones del pulso" type="number" min="1" max={MAX_BEAT_COLUMNS} value={score.divisiones[Math.min(beat, score.divisiones.length - 1)]} onChange={e => {
        const next = resizeBeat(score, Math.min(beat, score.divisiones.length - 1), Number(e.target.value));
        if (next.divisiones.join() === score.divisiones.join()) setNotice('Para reducir, borra primero las notas de las últimas posiciones de este pulso.');
        else { update(next); setNotice('Posiciones actualizadas. El pulso conserva su duración.'); }
      }} /></label>
      <label>Línea <Select aria-label="Línea de compás que quieres mover" value={Math.min(selectedBar, bars.length)} onChange={e => setSelectedBar(Number(e.target.value))}>{bars.map((c,i) => <option key={c} value={i+1}>{i+2}</option>)}</Select></label>
      <button type="button" disabled={!bars.length} onClick={() => shiftBar(bars[Math.min(selectedBar, bars.length) - 1], -1)}>Mover izquierda</button>
      <button type="button" disabled={!bars.length} onClick={() => shiftBar(bars[Math.min(selectedBar, bars.length) - 1], 1)}>Mover derecha</button>
      <button type="button" disabled={!bars.length} onClick={() => update(removeBar(score, bars[Math.min(selectedBar, bars.length)-1]))}>Quitar línea</button>
      <button type="button" onClick={() => update({ ...score, barras: undefined })}>Restablecer líneas</button>
    </div></details>}
    {editable && score.barras && (() => {
      const metricBars = columns.filter(c => c.column > 0 && c.part === 0 && c.beat % score.pulsos === 0);
      return metricBars.map(c => c.column).join() !== bars.join() && <div className="solo-meter-hint">
        <span>Las barras manuales difieren del compás {signature}.</span>
        <button type="button" onClick={() => update({ ...score, barras: undefined })}>Alinear barras al compás</button>
      </div>;
    })()}
    {tool && <p className="solo-tool-hint" role="status">{anchor === null ? 'Vibrato' : 'Final del vibrato'}<button type="button" onClick={() => { setTool(false); setAnchor(null); }}>Cancelar</button></p>}
    <span className="sr-only" id={helpId}>Escribe un traste de 0 a 24 o r para detener una cuerda. Usa las flechas para cambiar de posición. Command + clic para seleccionar notas. Arrastra para moverlas o usa Alt + flechas. Clic derecho para copiar o pegar. Command o Control + C copia la selección; Command o Control + V pega en la posición enfocada.</span>
    <div className="solo-score-rows" onKeyDown={e => { if (e.key === 'Escape') { setMovingBar(null); setMenu(null); } }}>

    {sectionUI.order.map(sectionIndex => {
      const section = sections[sectionIndex];
      const sectionRows = rows.map((row, rowIndex) => ({ row, rowIndex })).filter(({ row }) => row.start >= section.start && row.start < section.end);
      const maxColumns = Math.max(...sectionRows.map(({ row }) => row.count));
      const explicitWidth = sectionUI.width?.index === sectionIndex ? sectionUI.width.value : section.width;
      const firstBar = measureAt(section.start), lastBar = measureAt(section.end - 1);
      const label = `Compases ${firstBar}${lastBar > firstBar ? `–${lastBar}` : ''}`;
      return <motion.div layout={reduced ? false : 'position'} transition={{ layout: { duration: .2 } }} key={sectionUI.key(sectionIndex)}
        className={`solo-tab-section${sectionUI.source === sectionIndex ? ' is-section-source' : ''}`} data-tab-section={sectionIndex}
        style={{ width: `${explicitWidth ?? 100}%`, '--section-columns': maxColumns }}>
        {editable ? <button type="button" className="solo-section-handle" title="Mantén pulsado para mover; clic derecho para opciones" aria-label={`Mover sección ${sectionIndex + 1}: ${label}`} aria-haspopup="menu" {...sectionUI.handlers(sectionIndex)}
          onContextMenu={e => openMenu(e, section.start, false, false, null, sectionIndex)}
          onKeyDown={e => {
            if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); sectionUI.move(sectionIndex, sectionIndex + (e.key === 'ArrowDown' ? 1 : -1)); }
            if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10') || e.key === 'Enter' || e.key === ' ') { const r = e.currentTarget.getBoundingClientRect(); openMenu({ preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation(), clientX: r.left, clientY: r.bottom }, section.start, false, false, null, sectionIndex); }
          }}><span>{label}</span><span className="solo-section-tab-label">TAB</span></button> : <div className="solo-measure-title">{label}</div>}
        {sectionRows.map(({ row, rowIndex }) => <section key={row.start} className="solo-score-row" ref={node => { rowNodes.current[rowIndex] = node; }} aria-label={`Compases ${measureAt(row.start)} a ${measureAt(row.start + row.count - 1)}`} style={{ '--tab-columns': row.count }}>
      <div className="guitar-tab-beats" aria-label="Compases" onContextMenu={e => {
        if (!editable || e.target.closest('button')) return;
        const bounds = e.currentTarget.getBoundingClientRect();
        const column = row.start + Math.max(0, Math.min(row.count - 1, Math.round((e.clientX - bounds.left - 64) / (bounds.width - 64) * row.count)));
        openMenu(e, column);
      }} onClick={e => {
        if (movingBar === null || e.target.closest('button')) return;
        const bounds = e.currentTarget.getBoundingClientRect();
        shiftBar(movingBar, row.start + Math.round((e.clientX - bounds.left - 64) / (bounds.width - 64) * row.count) - movingBar);
      }}>
        <span aria-hidden="true" />{columns.slice(row.start, row.start + row.count).map(c => <span key={c.column}>{c.column === 0 || bars.includes(c.column) ? editable ? <button type="button" data-bar={c.column} className={`solo-beat-handle${c.column > 0 ? ' can-drag' : ''}`} aria-label={`Línea de compás ${c.column === 0 ? 1 : bars.indexOf(c.column) + 2}. Clic derecho para opciones.`}
          aria-haspopup="menu" aria-pressed={movingBar === c.column}
          onClick={() => { setBeat(c.beat); setSelectedBar(Math.max(1, bars.indexOf(c.column) + 1)); }}
          onContextMenu={e => openMenu(e, c.column, true)}
          onKeyDown={e => {
            if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10') || e.key === 'Enter' || e.key === ' ') {
              const r = e.currentTarget.getBoundingClientRect(); openMenu({ preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation(), clientX: r.left, clientY: r.bottom }, c.column, true);
            }
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault(); const delta = e.key === 'ArrowRight' ? 1 : -1;
              if (movingBar === c.column) shiftBar(c.column, delta);
              else update(resizeMeasureBoundary(score, bars.indexOf(c.column) + 1, delta));
            }
          }}
          onPointerDown={e => { if (!c.column || e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, width: (e.currentTarget.closest('.solo-score-row').clientWidth - 64) / row.count }; }}
          onPointerMove={e => { if (drag.current) e.currentTarget.style.transform = `translateX(${e.clientX - drag.current.x}px)`; }}
          onPointerUp={e => {
            e.currentTarget.style.transform = ''; if (!drag.current) return;
            const delta = Math.round((e.clientX - drag.current.x) / drag.current.width); drag.current = null;
            if (delta) {
              if (movingBar === c.column) shiftBar(c.column, delta);
              else update(resizeMeasureBoundary(score, bars.indexOf(c.column) + 1, delta));
            }
          }}
          onPointerCancel={e => { e.currentTarget.style.transform = ''; drag.current = null; }}>{c.column === 0 ? 1 : bars.indexOf(c.column) + 2}</button> : c.column === 0 ? 1 : bars.indexOf(c.column) + 2 : ''}</span>)}
      </div>
      <div className="solo-beat-count" aria-hidden="true"><span>Pulso</span>{columns.slice(row.start, row.start + row.count).map(c =>
        <span key={c.column} className={c.part === 0 ? 'downbeat' : ''}>{fullRests.has(c.column)
          ? <span className="solo-rest-symbol" title="Silencio">{restSymbols[c.count] || 'sil.'}</span>
          : c.part === 0 ? c.beat % score.pulsos + 1 : '·'}</span>)}</div>
      <div className="solo-seek-lane" role="slider" tabIndex={0} aria-label="Posición de reproducción" aria-valuemin={row.start + 1} aria-valuemax={row.start + row.count} aria-valuenow={Math.max(row.start + 1, Math.min(row.start + row.count, playback.column + 1))}
        onPointerDown={e => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); seekPointer(e, row); }}
        onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) seekPointer(e, row); }}
        onPointerUp={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
        onKeyDown={e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { e.preventDefault(); const c = e.key === 'Home' ? row.start : e.key === 'End' ? row.start + row.count - 1 : Math.max(0, Math.min(total - 1, playback.column + (e.key === 'ArrowRight' ? 1 : -1))); playback.seek(columns[c].time); } }} />
      <div className="solo-effect-lane" style={{ gridTemplateColumns: `64px repeat(${row.count}, minmax(0, 1fr))` }}>
        <span aria-hidden="true" />{columns.slice(row.start, row.start + row.count).map(c => {
          const effect = score.vibratos.findIndex(range => c.column >= range.inicio && c.column <= range.fin);
          return editable ? <button key={c.column} type="button" className={anchor === c.column ? 'is-anchor' : ''} disabled={!tool && effect < 0} aria-label={`${tool ? 'Colocar vibrato' : 'Quitar vibrato'}, posición ${c.column + 1}`} onClick={() => tool ? mark(c.column) : update({ ...score, vibratos: score.vibratos.filter((_,i) => i !== effect) })}>{effect >= 0 ? <Wave /> : tool ? '+' : ''}</button> : <span key={c.column}>{effect >= 0 && <Wave />}</span>;
        })}
      </div>
      <div className={`guitar-tab-staff${score.capotraste > 0 ? ' has-capo' : ''}`} role="group" aria-label={`Tablatura de ${solo.nombre}, desde el compás ${measureAt(row.start)}`} aria-describedby={editable ? helpId : undefined} onContextMenu={e => {
        if (!editable) return;
        const cell = e.target.closest('[data-tab-cell]');
        if (!cell) return;
        const string = Number(cell.dataset.string), column = Number(cell.dataset.column);
        const notes = cell.classList.contains('has-note');
        const notesToCopy = notes ? selection.selectNote({ string, column }) : null;
        openMenu(e, column, false, notes, string, null, notesToCopy);
      }}>
        {rowIndex === 0 && <span className="solo-time-signature" aria-label={`Compás ${signature}`}><span>{numerator}</span><span>{score.denominador || 4}</span></span>}
        {score.capotraste > 0 && <span className="guitar-tab-capo" aria-hidden="true"><span>Capo {score.capotraste}</span></span>}
        <div className="solo-playhead-track" aria-hidden="true"><span className="solo-playhead" ref={node => { lines.current[rowIndex] = node; }} hidden={playback.column < row.start || playback.column >= row.start + row.count} style={{ transform: `translateX(${(playback.column - row.start) * 100}%)` }}><button type="button" tabIndex={-1} aria-label="Arrastrar posición de reproducción" onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={e => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          seekAcrossRows(e);
        }} /></span></div>
        {SOLO_STRINGS.map((string, stringIndex) => <div className="guitar-tab-string" key={stringIndex}>
          <span className="guitar-tab-tuning" aria-hidden="true">{string}</span>
          {columns.slice(row.start, row.start + row.count).map(c => {
            const value = score.cuerdas[stringIndex][c.column] ?? null, position = stringIndex * total + c.column;
            return <div data-tab-cell="" data-string={stringIndex} data-column={c.column} style={{ '--string-index': stringIndex }} className={`guitar-tab-cell${c.column === 0 || bars.includes(c.column) ? ' starts-measure' : c.part === 0 ? ' starts-beat' : ''}${value !== null ? ' has-note' : ''}${selection.selected.has(`${stringIndex}:${c.column}`) ? ' is-selected' : ''}${selection.destinations.has(`${stringIndex}:${c.column}`) ? ' is-destination' : ''}`} key={c.column}>
              {editable ? <input ref={node => { inputs.current[position] = node; }} aria-label={`Cuerda ${stringIndex + 1} (${string}), posición ${c.column + 1}`} title={`Compás ${Math.floor(c.beat / score.pulsos) + 1}, pulso ${c.beat % score.pulsos + 1}, subdivisión ${c.part + 1} de ${c.count}`}
                tabIndex={Math.min(active, total * 6 - 1) === position ? 0 : -1} type="text" draggable={false} inputMode="numeric" autoComplete="off" pattern="([0-9]|1[0-9]|2[0-4]|r)?" maxLength={2} value={value === -1 ? 'r' : value ?? ''} aria-describedby={helpId}
                onFocus={event => { setActive(position); setBeat(c.beat); event.target.select(); }} onKeyDown={event => {
                  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                    const bounds = event.currentTarget.getBoundingClientRect();
                    if (value !== null) selection.selectNote({ string: stringIndex, column: c.column });
                    openMenu({ preventDefault: () => event.preventDefault(), stopPropagation: () => event.stopPropagation(), clientX: bounds.left, clientY: bounds.bottom }, c.column, false, value !== null, stringIndex);
                  } else move(event, stringIndex, c.column);
                }}
                onChange={event => {
                  const text = event.target.value.toLowerCase();
                  if (text !== 'r' && (!/^\d{0,2}$/u.test(text) || Number(text) > 24)) return;
                  update({ ...score, cuerdas: score.cuerdas.map((notes,i) => i === stringIndex ? notes.map((note,j) => j === c.column ? text === '' ? null : text === 'r' ? -1 : Number(text) : note) : notes) });
                }} /> : <span className="guitar-tab-note" aria-label={value === null ? undefined : `Cuerda ${stringIndex + 1}, posición ${c.column + 1}, ${value === -1 ? 'silencio' : 'traste ' + value}`}>{value === -1 ? 'r' : value ?? ' '}</span>}
            </div>;
          })}
        </div>)}
      </div>
    </section>)}
        {editable && <button type="button" className="solo-section-resize" aria-label={`Ajustar ancho de línea TAB ${sectionIndex + 1}`} title="Arrastra para ampliar o reducir esta línea TAB" {...sectionUI.handlers(sectionIndex, true)}
          onKeyDown={e => { if (['ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); const node = sectionUI.nodeAt(sectionIndex); update(resizeSoloSection(score, sectionIndex, node.clientWidth / node.parentElement.clientWidth * 100 + (e.key === 'ArrowRight' ? 5 : -5))); } }} />}
      </motion.div>;
    })}
    </div>
    {editable && <div className="solo-continue">
      <button type="button" onClick={() => { playback.stop(); playback.seek(0); rowNodes.current[0]?.scrollIntoView({ block: 'nearest' }); inputs.current[0]?.focus({ preventScroll: true }); }}>Volver al inicio</button>
      <button type="button" disabled={score.divisiones.length + score.pulsos > MAX_SOLO_BEATS} onClick={() => {
        update(addMeasure(score));
        requestAnimationFrame(() => inputs.current[total]?.focus());
      }}>+ Agregar compás</button>
      <button type="button" disabled={score.divisiones.length + score.pulsos * 10 > MAX_SOLO_BEATS} onClick={() => {
        update(continueTabLine(score)); setBeat(score.divisiones.length);
        requestAnimationFrame(() => { rowNodes.current.filter(Boolean).at(-1)?.scrollIntoView({ block: 'center', inline: 'nearest' }); inputs.current[total]?.focus({ preventScroll: true }); });
      }}>+ Continuar debajo</button>
    </div>}
    {selection.floating && createPortal(<div className="solo-floating-notes" ref={selection.floatingRef} aria-hidden="true" style={{ transform: `translate3d(${selection.floating.x}px, ${selection.floating.y}px, 0)` }}>
      {selection.floating.notes.map((note, i) => <span key={i} style={{ left: note.x, top: note.y }}>{note.fret}</span>)}
    </div>, document.body)}
    {selection.rectangle && <div className="solo-selection-box" style={selection.rectangle} aria-hidden="true" />}
    {menu && <div className="solo-context-menu" ref={menuRef} role="menu" aria-label={menu.section !== null ? 'Opciones de sección' : menu.string !== null ? 'Opciones de notas' : 'Opciones de línea de compás'} style={{ left: menu.x, top: menu.y }} onKeyDown={e => {
      const buttons = [...e.currentTarget.querySelectorAll('button:not(:disabled)')];
      if (e.key === 'Escape' || e.key === 'Tab') { setMenu(null); if (e.key === 'Escape') { e.preventDefault(); (menu.section !== null ? sectionUI.nodeAt(menu.section)?.querySelector('.solo-section-handle') : menu.string !== null ? inputs.current[menu.string * total + menu.column] : root.current.querySelector(`[data-bar="${menu.column}"]`))?.focus({ preventScroll: true }); } }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); buttons[(buttons.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus(); }
    }}>
      {menu.section !== null ? <>
        <button type="button" role="menuitem" disabled={menu.section === 0} onClick={() => { sectionUI.move(menu.section, menu.section - 1); setMenu(null); }}>Subir sección</button>
        <button type="button" role="menuitem" disabled={menu.section === sections.length - 1} onClick={() => { sectionUI.move(menu.section, menu.section + 1); setMenu(null); }}>Bajar sección</button>
        {[50, 100].map(width => <button type="button" role="menuitem" key={width} onClick={() => { update(resizeSoloSection(score, menu.section, width)); setMenu(null); }}>{width === 50 ? 'Mitad de ancho' : 'Ancho completo'}</button>)}
        {[-10, 10].map(delta => <button type="button" role="menuitem" key={delta} onClick={() => { const node = sectionUI.nodeAt(menu.section); update(resizeSoloSection(score, menu.section, node.clientWidth / node.parentElement.clientWidth * 100 + delta)); setMenu(null); }}>{delta < 0 ? 'Reducir ancho' : 'Ampliar ancho'}</button>)}
        <button type="button" role="menuitem" onClick={() => { selection.clear(); sectionUI.cancel(); sectionUI.removeIdentity(menu.section); update(removeSoloSection(score, menu.section)); setMenu(null); setNotice('Sección eliminada. Puedes deshacerlo.'); }}>Eliminar sección</button>
      </> : menu.string !== null ? <>
        {menu.notes && <button type="button" role="menuitem" onClick={() => { selection.copy(menu.notesToCopy ?? selection.selection); setMenu(null); }}>Copiar</button>}
        <button type="button" role="menuitem" onClick={() => { selection.paste({ string: menu.string, column: menu.column }); setMenu(null); }}>Pegar</button>
        {selection.selection.length > 0 && <button type="button" role="menuitem" onClick={() => { selection.remove(); setMenu(null); }}>Eliminar</button>}
        {selection.selection.length > 0 && <button type="button" role="menuitem" onClick={() => { selection.clear(); setMenu(null); }}>Deseleccionar</button>}
      </> : menu.bar ? <><button type="button" role="menuitem" disabled={menu.column === 0} onClick={() => { selection.clear(); setMovingBar(menu.column); setMenu(null); setNotice('Arrastra el número para mover la línea y todos los acordes posteriores.'); root.current.querySelector(`[data-bar="${menu.column}"]`)?.focus(); }}>Mover con acordes</button>
        <button type="button" role="menuitem" disabled={menu.column === 0} onClick={() => { update(removeBar(score, menu.column)); setMenu(null); setNotice('Línea eliminada. Las notas se conservan. Puedes deshacerlo.'); }}>Eliminar</button></>
      : <button type="button" role="menuitem" disabled={menu.column === 0 || bars.includes(menu.column)} onClick={() => { update(addBar(score, menu.column)); setMenu(null); setNotice('Línea agregada. Las notas conservan su posición.'); }}>Agregar línea</button>}
    </div>}
    {playback.error && <p className="solo-score-error" role="alert">{playback.error}</p>}
    <span className="sr-only" role="status">{notice}</span>
  </div>;
}

export function SoloBlock({ solo, lyrics = false }) {
  return <figure className="solo-block"><figcaption><span className="solo-block-label">Solo</span><span>{solo.nombre}</span></figcaption><GuitarTab solo={solo} lyrics={lyrics} /></figure>;
}

function SoloName({ solo, solos, index, onRename }) {
  const [name, setName] = useState(solo.nombre);
  const [error, setError] = useState('');
  const id = useId();
  const commit = () => {
    const issue = soloNameError(name, solos, index);
    setError(issue);
    if (!issue && name.trim() !== solo.nombre) onRename(name.trim());
  };
  return <label className="field solo-name" htmlFor={id}>
    <span>Nombre del solo</span>
    <input id={id} value={name} maxLength={60} required pattern={'[^\\[\\]\\r\\n]+'}
      aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : `${id}-help`}
      onChange={event => { setName(event.target.value); event.target.setCustomValidity(''); setError(''); }}
      onBlur={event => { const issue = soloNameError(name, solos, index); event.target.setCustomValidity(issue); commit(); }}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} />
    {error ? <span className="field-error" id={`${id}-error`}>{error}</span> : <span className="sr-only" id={`${id}-help`}>En Letras: [{solo.nombre}]</span>}
  </label>;
}

export default function GuitarSoloEditor({ solos, lyrics, onChange, onInsert }) {
  const [selected, setSelected] = useState(0);
  const [confirmation, setConfirmation] = useState(null);
  const [history, setHistory] = useState([]);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const addRef = useRef(null);
  const reduced = useReducedMotion();
  const index = Math.min(selected, Math.max(0, solos.length - 1));
  const solo = solos[index];
  const change = (next, nextLyrics = lyrics) => {
    if (JSON.stringify(next) === JSON.stringify(solos) && nextLyrics === lyrics) return;
    setHistory(previous => [...previous.slice(-39), { solos, lyrics, selected: index }]);
    onChange(next, nextLyrics);
  };
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    onChange(previous.solos, previous.lyrics);
    setSelected(previous.selected); setHistory(history.slice(0, -1));
    setRevision(value => value + 1);
    setNotice('Último cambio deshecho.');
  };
  const add = () => {
    const next = createSolo(solos);
    change([...solos, next]);
    setSelected(solos.length);
    setNotice(`${next.nombre} creado. Ya puedes escribir en las cuerdas.`);
  };
  return <div className="solo-editor" onKeyDownCapture={event => {
    if (event.target.closest('.solo-name') || event.target.getAttribute('aria-label') === 'Tempo en BPM') return;
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
      event.preventDefault(); event.stopPropagation(); undo();
    }
  }}>
    <div className="solo-intro">
      <button ref={addRef} type="button" className="solo-add" onClick={add} disabled={solos.length >= MAX_SOLOS}>+ Agregar solo</button>
    </div>
    {<div className="solo-picker" role="group" aria-label="Elegir solo">
      {solos.map((item, i) => <button type="button" key={item.id || i} aria-pressed={index === i} onClick={() => setSelected(i)}>{item.nombre}</button>)}
    </div>}
    {solo ? <motion.section className="solo-edit-card" key={solo.id || index}
      initial={{ opacity: 0, y: reduced ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .16 }} aria-label={`Editar ${solo.nombre}`}>
      <div className="solo-card-heading">
        <SoloName key={solo.nombre} solo={solo} solos={solos} index={index} onRename={name => {
          change(solos.map((item, i) => i === index ? { ...item, nombre: name } : item), renameSoloReferences(lyrics, solo.nombre, name));
          setNotice(`Nombre actualizado a ${name}, también en Letras.`);
        }} />
        <label className="field solo-capo-field"><span>Capotraste · opcional</span>
          <input type="number" min={0} max={12} step={1} value={solo.capotraste ?? ''} placeholder="Sin capo"
            onChange={event => { const value = event.target.value; change(solos.map((item, i) => i === index ? { ...item, capotraste: value === '' ? null : Number(value) } : item)); }} />
        </label>
      </div>
      <GuitarTab solo={solo} resetToken={revision} onChange={next => change(solos.map((item, i) => i === index ? next : item))} />
      <div className="solo-card-actions">
        <button type="button" className="solo-insert" onClick={() => onInsert(solo.nombre)}>Insertar en Letras <span aria-hidden="true">↗</span></button>
        <button type="button" className="solo-duplicate" onClick={() => {
          setConfirmation({ title: 'Cargar ejemplo', message: 'Se reemplazarán las notas de este solo. Puedes deshacerlo.', confirmLabel: 'Cargar', onConfirm: () => {
          change(solos.map((item, i) => i === index ? referenceSolo(item) : item));
          setNotice('Ejemplo de la imagen cargado: cinco compases completos y el inicio del sexto.');
          } });
        }}>Cargar ejemplo</button>
        <button type="button" className="solo-duplicate" disabled={solos.length >= MAX_SOLOS} onClick={() => {
          if (!addRef.current?.closest('form')?.reportValidity()) return;
          const copy = duplicateSolo(solo, solos);
          change([...solos, copy]);
          setSelected(solos.length);
          setNotice(`${copy.nombre} creado como copia de ${solo.nombre}.`);
        }}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="8" y="8" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" stroke="currentColor" strokeWidth="1.5" /></svg>Duplicar solo</button>
        <button type="button" className="remove-link" onClick={() => {
          setConfirmation({ title: `Quitar «${solo.nombre}»`, message: 'Sus referencias en Letras se conservarán. Puedes deshacer esta acción.', confirmLabel: 'Quitar', onConfirm: () => {
          change(solos.filter((_, i) => i !== index));
          setSelected(Math.max(0, index - 1));
          addRef.current?.focus();
          setNotice(`${solo.nombre} eliminado. Puedes deshacerlo.`);
          } });
        }}>Quitar solo</button>
      </div>
    </motion.section> : <div className="solo-empty">
      <div className="solo-empty-lines" aria-hidden="true">{SOLO_STRINGS.map((string, i) => <span key={i}>{string}<i /></span>)}</div>
      <h3>Un espacio para tu próximo solo.</h3><p>Agrega un solo, escribe los números y úsalo como <code>[solo]</code> en Letras.</p>
    </div>}
    <ConfirmDialog request={confirmation} onClose={() => setConfirmation(null)} />
    <div className="solo-editor-footer">
      <button type="button" disabled={!history.length} onClick={undo}>Deshacer</button>
    </div>
    <span className="sr-only" role="status">{notice}</span>
  </div>;
}
