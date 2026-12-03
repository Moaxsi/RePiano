import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import PianoRoll from './PianoRoll.jsx';
import PianoPopover from './PianoPopover.jsx';
import PianoReference from './PianoReference.jsx';
import PianoComputerEditor from './PianoComputerEditor.jsx';
import Select from './Select.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import { PianoSession } from './piano-session.js';
import { channelStyle, noteColor, noteMuted, deletePianoNotes, clockLabel, emptyTake, pianoRange, pitchName, sustainLevel, replacementCue, replacementNoteCount, applyReplacement, setReplacementLines } from './piano-take.js';
import { pianoReference } from './piano-reference.js';
import { usePianoMidi } from './usePianoMidi.js';
import { usePianoComputer } from './usePianoComputer.js';
import { computerBindings, pianoComputerKeys, pianoTransportCodes } from './piano-computer.js';
import './piano-solo.css';

const pitches = Array.from({ length: 128 }, (_, pitch) => pitch);
const colors = ['#a68aff', '#ffc056', '#52dbbe', '#69b8ff', '#f48dbf', '#c0da65', '#ff916e', '#83e3fa', '#cf96f4', '#e9bc95', '#9fe59c', '#dba8df'];
function preferences() {
  try { return JSON.parse(localStorage.getItem('repiano-piano-vista')) || {}; } catch { return {}; }
}
function SettingsIcon() {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="m9 3-.7 2.2-2 .9-2.1-.5-2 3.4 1.5 1.7v2.6L2.2 15l2 3.4 2.1-.5 2 .9L9 21h4l.7-2.2 2-.9 2.1.5 2-3.4-1.5-1.7v-2.6L19.8 9l-2-3.4-2.1.5-2-.9L13 3Z"/><circle cx="11" cy="12" r="3"/></svg>;
}
function ExpandIcon({ expanded }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={expanded ? 'M8 3v5H3m18 0h-5V3M3 16h5v5m8 0v-5h5' : 'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5'} /></svg>;
}
export default function PianoSolo({ value, onChange, onDelete, transportRef, soloSelector, defaultSelector, audioAction, importStatus, convertedAudio, savedActions, openFullKeyboard = false, importError, projectEditor = false, transportShortcuts = projectEditor }) {
  const [session] = useState(() => new PianoSession(value || emptyTake));
  const [, refresh] = useReducer(n => n + 1, 0);
  const listening = session.listening, canEdit = !!onChange, editable = canEdit && !listening;
  const [warning, setWarning] = useState(''), [confirmation, setConfirmation] = useState(null);
  const [channel, setChannel] = useState(1), [pitch, setPitch] = useState(60), [panel, setPanel] = useState(null);
  const [tone, setTone] = useState(null), [choosingToneColor, setChoosingToneColor] = useState(false);
  const toneTrigger = useRef(null);
  const [scope, setScope] = useState('channel'), [fullscreen, setFullscreen] = useState(false);
  const [prefs, setPrefs] = useState(preferences);
  const [fullOnImport, setFullOnImport] = useState(openFullKeyboard);
  const [mappingOpen, setMappingOpen] = useState(false), [prefsError, setPrefsError] = useState('');
  const [cue, setCue] = useState('');
  const [moreTools, setMoreTools] = useState(false);
  const lastCue = useRef('');
  const [referenceStatus, setReferenceStatus] = useState('');
  const referenceRetry = useRef(null);
  const [audioDraft, setAudioDraft] = useState(''), [audioError, setAudioError] = useState('');
  const octaves = !listening && !fullOnImport && /^[1-7]$/.test(String(prefs.octaves)) ? prefs.octaves : 'full';
  const start = Math.max(0, Math.min(9 - (Number(octaves) || 7), Number.isFinite(Number(prefs.start)) ? Number(prefs.start) : 3));
  const computerOctave = Number.isInteger(prefs.computerOctave) && prefs.computerOctave >= 0 && prefs.computerOctave <= 8 ? prefs.computerOctave : 4;
  const computerMode = ['disabled', 'custom'].includes(prefs.computerMode) ? prefs.computerMode : 'default';
  const profiles = Array.isArray(prefs.computerProfiles) ? prefs.computerProfiles.filter(item => item?.id && item?.name && item?.mapping) : [];
  const bindings = useMemo(() => {
    if (!editable) return [];
    const keys = computerBindings(computerMode, computerOctave, prefs.computerMapping);
    return transportShortcuts ? keys.filter(key => !pianoTransportCodes.includes(key.code)) : keys;
  }, [editable, computerMode, computerOctave, prefs.computerMapping, transportShortcuts]);
  const design = prefs.midiDesign === 'spatial' ? 'spatial' : 'default';
  const countIn = prefs.countIn !== false;
  const computerLow = (computerOctave + 1) * 12;
  const showComputerRange = editable && computerMode === 'default';
  const fullRange = showComputerRange ? {
    low: Math.min(session.low, computerLow), high: Math.max(session.high, computerLow + 17),
  } : { low: session.low, high: session.high };
  const range = octaves === 'full' ? fullRange : pianoRange(octaves, start);
  const timer = useRef(), slider = useRef(), keyLabel = useRef(), studio = useRef(), settingsTrigger = useRef(), channelTrigger = useRef(), fullTrigger = useRef();
  const listenTrigger = useRef(), listeningTransport = useRef(), rollEditor = useRef();
  const midi = usePianoMidi(session, canEdit), reduced = useReducedMotion();
  usePianoComputer(session, { editable, studio, bindings, channel, fullscreen, panel: mappingOpen ? 'mapping' : panel });
  const updatePrefs = change => setPrefs(p => ({ ...p, ...change }));
  useEffect(() => {
    try { localStorage.setItem('repiano-piano-vista', JSON.stringify(prefs)); setPrefsError(''); }
    catch { setPrefsError('No se pudo guardar en este navegador. Libera espacio o habilita el almacenamiento y vuelve a intentarlo.'); }
  }, [prefs]);
  useLayoutEffect(() => {
    session.punchEnabled = canEdit;
    session.update = refresh; session.changed = onChange || (() => {}); session.warn = setWarning;
    if (transportRef) transportRef.current = session;
    return () => {
      if (transportRef) transportRef.current = null;
      session.dispose(); session.update = () => {}; session.warn = () => {};
    };
  }, [session, transportRef, canEdit]);
  useLayoutEffect(() => { session.changed = onChange || (() => {}); }, [session, onChange]);
  useLayoutEffect(() => {
    const node = studio.current;
    if (!fullscreen) return;
    const previousOverflow = document.body.style.overflow;
    node.setAttribute('popover', 'manual'); node.showPopover();
    document.body.style.overflow = 'hidden';
    fullTrigger.current?.focus({ preventScroll: true });
    const escape = e => {
      if (document.querySelector('.piano-popover, dialog[open]')) return;
      if (e.key === 'Escape') { e.preventDefault(); setFullscreen(false); }
      if (e.key === 'Tab') {
        const items = [...node.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], canvas[tabindex]')].filter(n => n.getClientRects().length);
        const index = items.indexOf(document.activeElement);
        if (index < 0 || e.shiftKey && index === 0 || !e.shiftKey && index === items.length - 1) {
          e.preventDefault(); (e.shiftKey ? items.at(-1) : items[0])?.focus();
        }
      }
    };
    document.addEventListener('keydown', escape);
    return () => {
      node.hidePopover(); node.removeAttribute('popover'); document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', escape); fullTrigger.current?.focus({ preventScroll: true });
    };
  }, [fullscreen]);
  useEffect(() => {
    const hidden = () => { if (document.hidden) { session.pause(); session.silence(); } };
    const blur = () => {
      // Focus entering an embedded audio player is not leaving the editor.
      if (document.activeElement?.tagName !== 'IFRAME') { session.pause(); session.silence(); }
    };
    window.addEventListener('blur', blur); document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', hidden); };
  }, [session]);
  const onClock = useCallback(pos => {
    const nextCue = session.mode === 'play' && !session.listening ? replacementCue(session.take, pos) : '';
    if (nextCue !== lastCue.current) { lastCue.current = nextCue; setCue(nextCue); }
    if (timer.current) timer.current.textContent = clockLabel(session.mode === 'play' ? Math.min(pos, session.take.duracion) : pos);
    if (keyLabel.current) {
      const sounding = new Map();
      const takeMuted = ch => session.take.canales[ch]?.desactivado;
      if (session.mode === 'play' || session.listening) {
        session.visit(pos, pos, note => { if (!noteMuted(session.take, note)) sounding.set(note.tecla, note.canal); });
      }
      for (const key of session.active.values()) if (!takeMuted(key.channel)) sounding.set(key.pitch, key.channel);
      for (const key of session.midiKeys.values()) if (!takeMuted(key.channel)) sounding.set(key.pitch, key.channel);
      const pitches = [...sounding.keys()].sort((a, b) => a - b);
      const names = pitches.slice(0, 8).map(p => session.take.teclas[`${sounding.get(p)}:${p}`]?.nombre || pitchName(p));
      if (pitches.length > 8) names.push(`+${pitches.length - 8}`);
      const text = names.join(' · ');
      if (keyLabel.current.textContent !== text) keyLabel.current.textContent = text;
    }
    if (slider.current) slider.current.value = Math.min(pos, session.take.duracion);
  }, [session]);
  const take = session.take, recording = session.mode === 'record', playing = session.mode === 'play';
  const loading = session.mode === 'loading', counting = session.mode === 'countdown';
  const running = recording || playing || loading || counting, hasNotes = !!take.duracion;
  const settings = take.ajustes || {};
  const links = settings.enlaces || (settings.audioUrl ? [{ id: 'legacy-audio', nombre: 'Referencia original', url: settings.audioUrl, inicioAudioMs: settings.inicioAudioMs || 0 }] : []);
  const selectedLink = settings.enlaces ? links.find(l => l.id === settings.enlaceActivo) : links[0];
  const audioSettings = { ...settings, audioUrl: selectedLink?.url || '', inicioAudioMs: selectedLink?.inicioAudioMs || 0 };
  const reference = pianoReference(audioSettings.audioUrl);
  const chStyle = channelStyle(take, channel);
  const target = scope === 'channel' ? chStyle : take.teclas[`${channel}:${pitch}`] ?? { nombre: pitchName(pitch), color: chStyle.color };
  const channels = [...new Set([...session.scoreChannels, ...session.seen, ...Object.keys(take.canales).map(Number)])].sort((a, b) => a - b);
  if (!channels.length) channels.push(1);
  function openChannel(event, ch) {
    event.preventDefault();
    channelTrigger.current = event.currentTarget;
    setChannel(ch); setScope('channel');
    setPanel('channel');
  }
  useLayoutEffect(() => {
    const node = studio.current, scroll = node.closest('.composer-scroll');
    if (!scroll || fullscreen) return;
    const fit = () => {
      if (!matchMedia('(min-width: 901px)').matches) { node.style.removeProperty('--piano-editor-height'); return; }
      const timeline = node.querySelector('.piano-timeline').offsetHeight;
      const available = Math.min(scroll.getBoundingClientRect().bottom, innerHeight - 90) - node.getBoundingClientRect().top;
      node.style.setProperty('--piano-editor-height', `${Math.max(310, Math.min(750, available - timeline - 12))}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(scroll); observer.observe(node.querySelector('.piano-timeline'));
    window.addEventListener('resize', fit);
    return () => { observer.disconnect(); window.removeEventListener('resize', fit); };
  }, [fullscreen, listening]);
  function styleChange(change) {
    const collection = scope === 'channel' ? 'canales' : 'teclas', key = scope === 'channel' ? channel : `${channel}:${pitch}`;
    session.remember();
    session.commit({ ...take, [collection]: { ...take[collection], [key]: { ...target, ...change } } });
  }
  const changeSettings = change => session.edit({ ...session.take, ajustes: { ...session.take.ajustes, ...change } });
  function applyAudio() {
    const url = audioDraft.trim();
    if (url && !pianoReference(url)) { setAudioError('Usa un enlace de YouTube, SoundCloud, Spotify, Apple Music o un archivo MP3, WAV, OGG, M4A, AAC o FLAC.'); return; }
    if (!url) { setAudioError('Escribe un enlace para agregarlo.'); return; }
    if (links.length >= 32) { setAudioError('Puedes guardar hasta 32 enlaces por solo.'); return; }
    const link = { id: crypto.randomUUID(), nombre: `Enlace ${links.length + 1}`, url, inicioAudioMs: 0 };
    setAudioError(''); setAudioDraft('');
    changeSettings({ enlaces: [...links, link], enlaceActivo: link.id, audioUrl: url, inicioAudioMs: 0,
      ...(pianoReference(url)?.sync ? { escucharAlGrabar: true, escucharAlReproducir: true } : {}) });
  }
  function closePanel(restore) {
    const trigger = panel === 'settings' ? settingsTrigger : channelTrigger;
    setPanel(null); if (restore) trigger.current?.focus({ preventScroll: true });
  }
  function closeMapping() {
    setMappingOpen(false);
    requestAnimationFrame(() => settingsTrigger.current?.focus({ preventScroll: true }));
  }
  function openTone(target, anchor, offset) {
    toneTrigger.current = anchor;
    setChoosingToneColor(false);
    setTone({ ...target, offset });
  }
  function closeTone(restore) {
    const anchor = toneTrigger.current;
    setTone(null);
    if (restore) requestAnimationFrame(() => (anchor?.isConnected ? anchor : listeningTransport.current)?.focus({ preventScroll: true }));
  }
  function changeTone({ note, ch }, update) {
    const score = session.take;
    if (note) {
      session.editListening({ ...score, notas: score.notas.map(n => n === note ? { ...n, ...update } : n) });
    } else {
      session.editListening({ ...score, canales: { ...score.canales, [ch]: { ...channelStyle(score, ch), ...update } } });
    }
  }
  function toggleTone(target) {
    if (!target.note) { session.toggleChannel(target.ch); return; }
    changeTone(target, { desactivada: target.note.desactivada ? undefined : true });
  }
  const toneStyle = tone && channelStyle(take, tone.ch);
  const toneTitle = tone && (tone.note ? pitchName(tone.note.tecla) : toneStyle.nombre || `Canal ${tone.ch}`);
  const toneColor = tone && (tone.note ? noteColor(take, tone.note) : toneStyle.color);
  const toneMuted = tone && (tone.note ? tone.note.desactivada : toneStyle.desactivado);

  const requestPlay = useCallback(() => {
    setPanel(null); setWarning('');
    const score = session.take;
    const from = session.cursor >= score.duracion ? 0 : session.cursor;
    const affected = editable ? replacementNoteCount(score, from) : 0;
    if (!affected) { session.play(); return; }
    setConfirmation({ title: '¿Reemplazar las notas marcadas?',
      message: `Se borrará la parte marcada de ${affected} ${affected === 1 ? 'nota' : 'notas'} al iniciar la reproducción. Puedes recuperarla con ⌘/Ctrl + Z.`,
      confirmLabel: 'Reemplazar y reproducir', onConfirm: () => {
        if (session.take !== score) { requestPlay(); return; }
        session.edit(applyReplacement(score, from)); session.play();
      },
    });
  }, [editable, session]);
  useEffect(() => {
    if (!transportShortcuts) return;
    const onKeyDown = event => {
      const code = event.key === ' ' ? 'Space' : event.key;
      if (!pianoTransportCodes.includes(code) || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      if (target.closest?.('input:not([type=range]), textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=combobox], [role=listbox], [role=menu], [role=dialog]') ||
        document.querySelector('dialog[open], .piano-popover, .piano-context')) return;
      if (!studio.current.contains(target) &&
        (!projectEditor || target.closest?.('button, a[href], input, [role=button]'))) return;
      event.preventDefault();
      const focusRollFromTimeline = () => {
        if (target === slider.current) rollEditor.current?.focus();
      };
      if (code === 'Space') {
        if (event.repeat) return;
        if (session.mode !== 'idle') session.pause();
        else if (session.take.duracion) {
          focusRollFromTimeline();
          if (session.listening) session.play();
          else requestPlay();
        }
      } else if (code === 'ArrowUp' || code === 'ArrowDown') {
        if (!event.repeat) rollEditor.current?.startArrowScroll(code === 'ArrowUp' ? -1 : 1);
      } else if (session.take.duracion && !['record', 'countdown'].includes(session.mode)) {
        const position = Math.min(session.time(), session.take.duracion);
        const next = Math.max(0, Math.min(session.take.duracion, position + (code === 'ArrowLeft' ? -5000 : 5000)));
        if (next === position) return;
        const resume = session.mode === 'play' || session.playbackPending;
        session.seek(next);
        if (resume && next < session.take.duracion) {
          focusRollFromTimeline();
          session.play();
        }
      }
    };
    const onKeyUp = event => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        rollEditor.current?.releaseArrowScroll(event.key === 'ArrowUp' ? -1 : 1);
      }
    };
    const cancelScroll = () => rollEditor.current?.cancelArrowScroll();
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('focusin', cancelScroll);
    document.addEventListener('visibilitychange', cancelScroll);
    window.addEventListener('blur', cancelScroll);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('focusin', cancelScroll);
      document.removeEventListener('visibilitychange', cancelScroll);
      window.removeEventListener('blur', cancelScroll);
      cancelScroll();
    };
  }, [projectEditor, requestPlay, session, transportShortcuts]);
  const floatingTools = fullscreen || !projectEditor;
  const sourceTools = !listening && (soloSelector || (editable && audioAction)) && <div className="piano-source-tools">
    {soloSelector && <div className="piano-solo-tools">
      {soloSelector}
      {editable && onDelete && <button type="button" className="piano-danger" disabled={running} onClick={() => setConfirmation({
        title: '¿Eliminar este solo?', message: `«${take.nombre || 'Solo de piano'}» se eliminará con todas sus notas y ajustes. Esta acción es permanente.`,
        confirmLabel: 'Eliminar solo', onConfirm: onDelete,
      })}>Eliminar solo</button>}
    </div>}
    {editable && audioAction && <div className="piano-transcription-tools" role="group" aria-label="Conversión de audio">{audioAction}</div>}
  </div>;
  const commandBar = <div className="piano-command-bar">
      <div className="piano-tools" role="group" aria-label="Controles del piano">
        {listening ? <>
          <button ref={listeningTransport} type="button" className="piano-primary" aria-keyshortcuts={transportShortcuts ? 'Space' : undefined}
            onClick={() => running ? session.pause() : session.play()}>
            {loading ? 'Cancelar' : playing ? 'Pausar' : session.cursor > 0 && session.cursor < take.duracion ? 'Continuar' : 'Reproducir'}
          </button>
          <button type="button" onClick={() => {
            closeTone(false); session.leaveListening(); setWarning('');
            requestAnimationFrame(() => listenTrigger.current?.focus());
          }}>Salir de Escuchar</button>
          {canEdit && <div className="piano-history-tools" aria-label="Historial" role="group">
            <button type="button" disabled={!session.redoStack.length} onClick={() => session.redo()}>Rehacer</button>
          </div>}
        </> : <>
        {editable && !running && <button type="button" className="piano-primary" onClick={() => { setPanel(null); setWarning(''); session.record(countIn); }}><i className="rec-icon" />Grabar</button>}
        <button type="button" className={running || !editable ? 'piano-primary' : ''} disabled={!running && !hasNotes}
          aria-keyshortcuts={transportShortcuts ? 'Space' : undefined} onClick={() => running ? session.pause() : requestPlay()}>
          {loading || counting ? 'Cancelar' : running ? 'Pausar' : 'Reproducir'}
        </button>
        <button ref={listenTrigger} type="button" disabled={running || !hasNotes} onClick={() => {
          setPanel(null); setWarning(''); session.listen();
          requestAnimationFrame(() => listeningTransport.current?.focus());
        }}>Escuchar</button>
        {editable && <div className="piano-history-tools">
          <button type="button" disabled={running || !session.redoStack.length} onClick={() => session.redo()} title="Rehacer (⌘/Ctrl + Mayús + Z)">Rehacer</button>
          <button type="button" className="piano-danger" disabled={running || !hasNotes} onClick={() => setConfirmation({
            title: '¿Eliminar todas las notas?', message: 'Se vaciará esta interpretación. Puedes recuperarla con ⌘/Ctrl + Z.', confirmLabel: 'Eliminar todo',
            onConfirm: () => { session.remember(); session.cursor = 0; session.trail = []; session.commit({ ...session.take, notas: [], duracion: 0, reemplazos: [] }); },
          })}>Eliminar todo</button>
        </div>}
        </>}
      </div>
      {floatingTools && sourceTools}
      {listening && canEdit && <p className="piano-listen-help">Clic para silenciar o activar. Clic derecho para ver los ajustes.</p>}
    </div>;
  return <section ref={studio} className={`piano-studio${fullscreen ? ' piano-studio-full' : ''}`} aria-label={canEdit ? 'Grabador de solo de piano' : 'Solo de piano'}
    onKeyDown={e => {
      if (!canEdit || e.target.closest('input:not([type=range]), select, textarea, dialog, [role=dialog], [role=menu], [role=combobox], [role=listbox], [contenteditable=true]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && (listening || !running)) {
        e.preventDefault(); e.stopPropagation(); e.shiftKey ? session.redo() : session.undo();
      }
      if (e.key === 'Escape' && counting) session.pause();
    }}>
    <div className="piano-keyboard-width" style={{ '--piano-range-width': octaves === 'full' ? '100%' : `min(100%, ${Number(octaves) * 168 + 16}px)` }}>
      <div className={`piano-display${floatingTools ? '' : ' piano-display-docked'}`}>
        <div className="roll-meta"><span><i className={recording ? 'record-light' : ''} />{recording ? 'Grabando' : playing ? 'Reproduciendo' : loading ? 'Preparando sonido' : counting ? 'Prepárate para tocar' : listening ? session.cursor >= take.duracion ? 'Solo finalizado' : 'En pausa' : editable ? 'Monitor en vivo' : take.nombre || 'Solo grabado'}</span><span ref={keyLabel} /><span>{listening ? 'Modo Escuchar' : 'Grand piano'}</span></div>
        <div className="piano-legend" role="group" aria-label="Canales de la interpretación">
          {channels.map(ch => {
            const style = channelStyle(take, ch), name = style.nombre || `Canal ${ch}`;
            const shortName = /izquierda/i.test(name) ? 'Izq.' : /derecha/i.test(name) ? 'Der.' : `C${ch}`;
            const badge = <><i style={{ backgroundColor: style.color }} />{shortName}</>;
            if (!canEdit) return <span key={ch} title={name} aria-label={name}>{badge}</span>;
            const configure = event => {
              event.preventDefault();
              if (listening) openTone({ ch }, event.currentTarget);
              else openChannel(event, ch);
            };
            return <button type="button" key={ch} aria-label={name} aria-pressed={!style.desactivado}
              aria-haspopup="dialog" aria-expanded={listening ? tone?.ch === ch && !tone.note : panel === 'channel' && channel === ch}
              data-muted={style.desactivado || undefined}
              title={`${name} · ${style.desactivado ? 'Activar' : 'Silenciar'} · Clic derecho para ajustes`}
              onClick={() => session.toggleChannel(ch)} onContextMenu={configure}
              onKeyDown={e => { if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) configure(e); }}>
              {badge}</button>;
          })}
        </div>
        <PianoRoll key={listening ? 'listen' : 'studio'} session={session} design={design} editable={editable} listening={listening} onClock={onClock} bindings={bindings}
          projectEditor={projectEditor} transportShortcuts={transportShortcuts} editorRef={transportShortcuts ? rollEditor : undefined}
          onToneActions={listening && canEdit ? (note, anchor, offset) => openTone({ note, ch: note.canal }, anchor, offset) : undefined}
          onToggleTone={listening && canEdit ? note => toggleTone({ note }) : undefined} {...range} />
        <PianoReference session={session} settings={audioSettings} onStatus={setReferenceStatus} retryRef={referenceRetry} />
        <AnimatePresence>{cue && <motion.div className="piano-replacement-cue" role="status" aria-live="assertive" aria-atomic="true" key="replacement-cue"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>{cue}</motion.div>}</AnimatePresence>
        <AnimatePresence>{counting && <motion.div className="piano-countdown" key="countdown" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <span>Entra a tu ritmo</span><motion.strong key={session.countdown} initial={{ opacity: 0, scale: reduced ? 1 : .85 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 340, damping: 24 }}>{session.countdown}</motion.strong>
          <span role="status" aria-live="assertive">{session.countdown === 3 ? 'La grabación empieza ahora' : `Preparación ${session.countdown} de 3`}</span>
          <button type="button" onClick={() => session.pause()}>Cancelar</button>
        </motion.div>}</AnimatePresence>
      </div>
      <div className={floatingTools ? 'piano-floating-tools' : 'piano-docked-tools'} data-more={moreTools} role="group" aria-label="Vista y ajustes del piano">
        {commandBar}
        <div className="piano-view-tools">
          {floatingTools && !listening && <button type="button" className="piano-more" aria-expanded={moreTools}
            aria-label="Más controles" title="Más controles" onClick={() => setMoreTools(v => !v)}>···</button>}
          {!listening && <button type="button" ref={settingsTrigger} className="piano-settings-trigger" aria-expanded={panel === 'settings'} aria-haspopup="dialog" disabled={running}
            onClick={() => setPanel(panel === 'settings' ? null : 'settings')}><SettingsIcon />Ajustes</button>}
          <button ref={fullTrigger} type="button" className="piano-expand" aria-label={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'} title={fullscreen ? 'Salir de pantalla completa (Esc)' : 'Pantalla completa'} aria-pressed={fullscreen} onClick={() => { setPanel(null); setFullscreen(v => !v); }}><ExpandIcon expanded={fullscreen} /></button>
        </div>
        {!floatingTools && sourceTools}
      </div>
    </div>
    <div className="piano-timeline"><output ref={timer} aria-live="off">{clockLabel(session.cursor)}</output>
      <input ref={slider} type="range" aria-label="Posición del solo en milisegundos" min="0" max={take.duracion || 1} step="1" defaultValue="0" disabled={recording || counting || loading || !take.duracion} onChange={e => session.seek(Number(e.target.value))} />
      <span>{clockLabel(take.duracion)}</span></div>
    {importStatus && <div className="piano-import-feedback">
      <p role="status" className="piano-help">{importStatus}</p>
      {convertedAudio && editable && !panel && savedActions}
    </div>}
    {importError && <p role="alert" className="piano-help">{importError}</p>}
    {warning && <p role="status" className="piano-help">{warning} <button type="button" onClick={() => session.audio()}>Activar sonido</button></p>}
    {listening && tone && <PianoPopover anchor={toneTrigger} offset={tone.offset} compact title={toneTitle} onClose={closeTone}>
      <div className="piano-tone-actions">
        <button type="button" onClick={() => { toggleTone(tone); closeTone(true); }}>{toneMuted ? 'Activar' : 'Desactivar'}</button>
        <button type="button" aria-expanded={choosingToneColor} onClick={() => setChoosingToneColor(value => !value)}>Cambiar color</button>
        <button type="button" className="piano-danger" onClick={() => {
          if (tone.note) {
            session.editListening(deletePianoNotes(session.take, [tone.note]));
            closeTone(true);
          } else {
            closeTone(false);
            setConfirmation({ title: '¿Eliminar este canal?',
              message: `Se eliminarán las notas de «${toneTitle}». Puedes recuperarlas con ⌘/Ctrl + Z.`,
              confirmLabel: 'Eliminar canal', onConfirm: () => { session.removeChannel(tone.ch); listeningTransport.current?.focus(); } });
          }
        }}>{tone.note ? 'Eliminar nota' : 'Eliminar canal'}</button>
      </div>
      {choosingToneColor && <div className="piano-color-options piano-tone-colors" role="group" aria-label="Color de la nota o canal">{colors.map(color =>
        <button type="button" key={color} aria-label={`Color ${color}`} aria-pressed={toneColor === color}
          style={{ '--swatch': color }} onClick={() => { changeTone(tone, { color }); closeTone(true); }}>{toneColor === color ? '✓' : ''}</button>)}</div>}
    </PianoPopover>}
    {panel === 'settings' && <PianoPopover anchor={settingsTrigger} title="Ajustes del piano" onClose={closePanel}>
      <div className="piano-settings-fields">
        {editable && <>{savedActions}{defaultSelector}<label>Nombre del solo<input maxLength={80} value={take.nombre} onChange={e => session.commit({ ...take, nombre: e.target.value })} /></label>
          <label className="piano-sustain">Sustain <output>{sustainLevel(settings)} / 9</output><input type="range" aria-label="Sustain" min="0" max="9" step="1" value={sustainLevel(settings)} aria-valuetext={`${sustainLevel(settings)} de 9`} onChange={e => changeSettings({ nivelSustain: Number(e.target.value), sustain: Number(e.target.value) > 0 })} /><small>0 apaga el sustain; 9 prolonga más el sonido.</small></label>
          <label className="piano-check"><input type="checkbox" checked={countIn} onChange={e => updatePrefs({ countIn: e.target.checked })} />Cuenta previa de 3 segundos</label></>}
        {editable && !!take.reemplazos?.length && <details className="piano-marker-settings"><summary>Líneas de reemplazo</summary>
          {take.reemplazos.map((time, index) => <div className="piano-replacement-field" key={index}>
            <label>Línea {index + 1} (s)<input key={time} aria-label={`Línea de reemplazo ${index + 1} en segundos`} type="number" min="0" max={take.duracion / 1000} step="0.025" defaultValue={time / 1000}
              onBlur={e => {
                if (!e.target.validity.valid || e.target.value === '') { e.target.value = time / 1000; return; }
                const next = Math.round(Number(e.target.value) * 1000);
                if (next !== time) session.edit(setReplacementLines(session.take, session.take.reemplazos.map((t, i) => i === index ? next : t)));
              }} /></label>
            <button type="button" aria-label={`Quitar línea ${index + 1}`} onClick={() => session.edit({ ...session.take, reemplazos: session.take.reemplazos.filter((_, i) => i !== index) })}>Quitar</button>
          </div>)}
        </details>}
        <label>Diseño MIDI<Select aria-label="Diseño MIDI" value={design} onChange={e => updatePrefs({ midiDesign: e.target.value })}>
          <option value="default">Predeterminado</option>
          <option value="spatial">Diseño espacial</option>
        </Select></label>
        <div className="piano-fields"><label>Teclado<Select aria-label="Teclado" value={octaves} onChange={e => { setFullOnImport(false); updatePrefs({ octaves: e.target.value }); }}><option value="full">{fullRange.high - fullRange.low + 1} teclas</option>{Array.from({ length: 7 }, (_, i) => <option key={i} value={i + 1}>{i + 1} {i === 0 ? 'octava' : 'octavas'}</option>)}</Select></label>
          {octaves !== 'full' && <label>Desde<Select aria-label="Octava inicial" value={start} onChange={e => updatePrefs({ start: Number(e.target.value) })}>{Array.from({ length: 10 - Number(octaves) }, (_, i) => <option key={i} value={i}>C{i}</option>)}</Select></label>}</div>
        {editable && <><div className="piano-computer-settings"><h4>Teclado del ordenador</h4>
          <label>Distribución<Select aria-label="Distribución del teclado" value={computerMode} onChange={e => {
            if (e.target.value === 'custom') { setPanel(null); setMappingOpen(true); }
            else updatePrefs({ computerMode: e.target.value });
          }}><option value="default">Predeterminado</option><option value="disabled">Desactivado</option><option value="custom">Personalizado</option></Select></label>
          {computerMode === 'custom' && <><button type="button" onClick={() => { setPanel(null); setMappingOpen(true); }}>Editar personalizado</button>
            <p className="piano-help">{bindings.length} notas asignadas. Tus asignaciones se mantienen al volver a RePiano.</p></>}
          {computerMode === 'disabled' && <p className="piano-help">El teclado del Mac está desactivado y no se muestran letras sobre las teclas del piano. Puedes seguir tocando con el ratón o por MIDI.</p>}
          {computerMode === 'default' && <><label>Octava de la tecla A<Select aria-label="Octava de la tecla A" value={computerOctave} onChange={e => updatePrefs({ computerOctave: Number(e.target.value) })}>{Array.from({ length: 9 }, (_, i) => <option key={i} value={i}>C{i} · Do{i}</option>)}</Select></label>
          <div className="piano-computer-map" role="img" aria-label="A Do, W Do sostenido, S Re, E Re sostenido, D Mi, F Fa, T Fa sostenido, G Sol, Y Sol sostenido, H La, U La sostenido, J Si, K Do, O Do sostenido, L Re, P Re sostenido, Ñ Mi y la siguiente tecla Fa.">
            {pianoComputerKeys.filter(key => !key.black).map(key => <span className="computer-white" key={key.code}><kbd>{key.label}</kbd></span>)}
            {pianoComputerKeys.filter(key => key.black).map(key => <span className="computer-black" key={key.code} style={{ left: `${pianoComputerKeys.filter(k => !k.black && k.offset < key.offset).length / 11 * 100}%` }}><kbd>{key.label}</kbd></span>)}
          </div>
          <p className="piano-help">A empieza en C{computerOctave}. Las teclas de arriba son los sostenidos, con espacios entre Mi–Fa y Si–Do. Puedes tocar acordes. Las dos últimas teclas están a la derecha de L, antes de Enter; sus símbolos dependen de tu teclado. Al escribir en un campo, el piano no suena.</p></>}
        </div><div className="piano-midi-settings"><span>Teclado MIDI</span>{midi.ports.length ? <label>Entrada<Select aria-label="Entrada MIDI" value={midi.selected} onChange={e => midi.choose(e.target.value)}>{midi.ports.map(port => <option key={port.id} value={port.id}>{port.name || 'Entrada MIDI'}</option>)}</Select></label> : <button type="button" onClick={midi.connect}>Conectar teclado USB</button>}{midi.status && <p className="piano-help" role="status">{midi.status}</p>}</div>
          <div className="piano-audio-settings"><h4>Acompañamiento</h4>
            {audioSettings.audioUrl && <p className="piano-help" role="status">{referenceStatus}</p>}
            {audioSettings.audioUrl && referenceStatus.startsWith('No se pudo') && <button type="button" onClick={() => referenceRetry.current?.()}>Reintentar acompañamiento</button>}
            <label>Acompañamiento que se usa en este MIDI<Select aria-label="Acompañamiento del solo" value={selectedLink?.id || ''} onChange={e => {
              const link = links.find(l => l.id === e.target.value);
              changeSettings({ enlaces: links, enlaceActivo: e.target.value, audioUrl: link?.url || '', inicioAudioMs: link?.inicioAudioMs || 0 });
            }}><option value="">Solo sonido MIDI</option>{links.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}</Select></label>
            {selectedLink && <><label>Nombre del enlace<input maxLength={80} value={selectedLink.nombre} onChange={e => changeSettings({ enlaces: links.map(l => l.id === selectedLink.id ? { ...l, nombre: e.target.value } : l), enlaceActivo: selectedLink.id })} /></label>
              <p className="piano-help">{selectedLink.url}</p></>}
            <label>Nuevo enlace de referencia<input type="url" value={audioDraft} maxLength={2048} placeholder="https://…" aria-invalid={!!audioError} aria-describedby="piano-audio-help" onChange={e => setAudioDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyAudio(); } }} /></label>
            <button type="button" onClick={applyAudio}>Agregar otro link</button>{selectedLink && <button type="button" onClick={() => { setAudioError(''); changeSettings({ enlaces: links.filter(l => l.id !== selectedLink.id), enlaceActivo: '', audioUrl: '' }); }}>Quitar este enlace</button>}
            <p id="piano-audio-help" className="piano-help">{reference?.notice || 'SoundCloud o un archivo de audio permiten acompañar tu interpretación sin video. El audio empieza en el mismo minuto que el MIDI.'}</p>
            {audioError && <p role="alert" className="piano-help piano-danger">{audioError}</p>}
            <label>Inicio del audio (segundos)<input type="number" min="0" max="3600" step="0.1" disabled={!selectedLink} value={(selectedLink?.inicioAudioMs || 0) / 1000} onChange={e => { const inicioAudioMs = Math.round(Math.max(0, Math.min(3600, Number(e.target.value) || 0)) * 1000); changeSettings({ inicioAudioMs, enlaces: links.map(l => l.id === selectedLink.id ? { ...l, inicioAudioMs } : l), enlaceActivo: selectedLink.id }); }} /></label>
            <label className="piano-check"><input type="checkbox" checked={!!reference?.sync && settings.escucharAlGrabar !== false} disabled={!reference?.sync} onChange={e => changeSettings({ escucharAlGrabar: e.target.checked })} />Escuchar al grabar</label>
            <label className="piano-check"><input type="checkbox" checked={!!reference?.sync && settings.escucharAlReproducir !== false} disabled={!reference?.sync} onChange={e => changeSettings({ escucharAlReproducir: e.target.checked })} />Escuchar al reproducir</label>
            <p className="piano-help">Cada enlace conserva su desfase. Con inicio en 0, el minuto del audio coincide con el del MIDI. Sin enlace, se reproduce el piano.</p>
            <p className="piano-help">El acompañamiento se escucha mientras tocas. La toma guarda tus notas MIDI y el enlace de referencia.</p>
          </div></>}
      </div>
    </PianoPopover>}
    {editable && panel === 'channel' && <PianoPopover key={channel} anchor={channelTrigger} title={`Ajustes del canal ${channel}`} compact onClose={closePanel}>
      <div className="piano-settings-fields"><div className="piano-fields">
        <label>Aplicar a<Select aria-label="Aplicar a" value={scope} onChange={e => setScope(e.target.value)}><option value="channel">Canal completo</option><option value="key">Una tecla</option></Select></label>
        <label>Canal MIDI<Select aria-label="Canal MIDI" value={channel} onChange={e => setChannel(Number(e.target.value))}>{Array.from({ length: 16 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</Select></label>
        {scope === 'key' && <label>Tecla<Select aria-label="Tecla" value={pitch} onChange={e => setPitch(Number(e.target.value))}>{pitches.map(p => <option key={p} value={p}>{pitchName(p)}</option>)}</Select></label>}
      </div><label>Nombre<input maxLength={60} value={target.nombre} onChange={e => styleChange({ nombre: e.target.value })} /></label>
        <div className="piano-color-options" role="group" aria-label="Color de las notas">{colors.map(color => <button type="button" key={color} aria-label={`Color ${color}`} aria-pressed={target.color === color} style={{ '--swatch': color }} onClick={() => styleChange({ color })}>{target.color === color ? '✓' : ''}</button>)}</div>
        <label>Color personalizado<input aria-label="Color hexadecimal" defaultValue={target.color} pattern="#[0-9a-fA-F]{6}" key={`${channel}:${scope}:${pitch}:${target.color}`} onBlur={e => { if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) styleChange({ color: e.target.value }); else e.target.value = target.color; }} /></label>
        <button type="button" className="piano-danger" disabled={running} onClick={() => {
          setPanel(null);
          setConfirmation({ title: `¿Eliminar el canal ${channel}?`,
            message: 'Se quitarán sus notas y ajustes de esta interpretación. Puedes recuperarlos con ⌘/Ctrl + Z.',
            confirmLabel: 'Eliminar canal', onConfirm: () => {
              session.removeChannel(channel);
              setChannel(channels.find(ch => ch !== channel) || 1);
              if (keyLabel.current) keyLabel.current.textContent = '';
              requestAnimationFrame(() => studio.current?.querySelector('.piano-legend button')?.focus());
            },
          });
        }}>Eliminar canal</button>
      </div>
    </PianoPopover>}
    {prefsError && !mappingOpen && <p role="alert" className="piano-help piano-danger">{prefsError}</p>}
    {mappingOpen && <PianoComputerEditor mapping={prefs.computerMapping || {}} profiles={profiles} storageError={prefsError} projectEditor={projectEditor}
      onSave={profile => updatePrefs({ computerProfiles: [...profiles.filter(item => item.id !== profile.id), profile] })}
      onDelete={id => updatePrefs({ computerProfiles: profiles.filter(item => item.id !== id) })}
      onApply={mapping => { updatePrefs({ computerMode: 'custom', computerMapping: mapping }); closeMapping(); }}
      onClose={closeMapping} />}
    <ConfirmDialog request={confirmation} onClose={() => setConfirmation(null)} />
  </section>;
}
