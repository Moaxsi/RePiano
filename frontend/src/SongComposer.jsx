import PianoSoloLibrary from './PianoSoloLibrary.jsx';
import useSoloSave from './useSoloSave.js';
import { pianoSolos, pianoSoloState, restoreSolos, selectedPianoSolo, soloState, soloStorageKey } from './solo-library.js';
import { downloadPianoMidi } from './piano-midi.js';
import GuitarEffects from "./GuitarEffects.jsx";
import GuitarVolume from "./GuitarVolume.jsx";
import GuitarSoloEditor, { SoloBlock } from './GuitarSolo.jsx';
import { insertSoloReference } from './guitar-solos.js';
import { effectsFrom, guitarParameters } from "./guitar-settings.js";
import RevealWords from "./RevealWords.jsx";
import Select from "./Select.jsx";
import ConfirmDialog from "./ConfirmDialog.jsx";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { catalogos, request } from "./api.js";
import { LyricsText, StrummingPattern } from "./Lyrics.jsx";
import ChordEditor from "./ChordKeyboard.jsx";
import GuitarChordEditor from "./GuitarChordEditor.jsx";
import { MediaPlayers } from "./MediaPlayer.jsx";
import MediaLinksEditor from "./MediaLinksEditor.jsx";
import { mediaLinks } from "./video.js";

const STEPS = ["Canción", "Ajustes", "Tonos", "Knobs", "Extras", "Letras", "Notas", "Guardar"];
const PARTS = ["UPPER1", "UPPER2", "LOWER"];
const configNew = (index = 0) => ({
  nombre: index ? `Configuración ${index + 1}` : "Principal",
  transpose: "",
  octavaSuperior: "",
  tempo: "",
  layer: "",
  split: "",
  puntoDivision: "",
  vinculacionK1K2: "",
  notas: "",
  partes: PARTS.map((parte) => ({
    parte,
    tonoNumero: "",
    octava: "",
    sustain: "",
    volumen: "",
    notas: "",
  })),
  knobs: [],
  parametros: [],
});
const songNew = (category) => ({
  nombre: "",
  artista: "",
  categoria: category,
  videoUrl: "",
  letra: "",
  rasgueo: "",
  acordes: [],
  solos: [],
  notas: "",
  configuraciones: [configNew()],
});
const integer = (value) =>
  value === "" || value == null ? null : Number(value);
const boolean = (value) =>
  value === "" || value == null ? null : value === true || value === "true";
function payload(draft) {
  return {
    nombre: draft.nombre,
    artista: draft.artista,
    categoria: draft.categoria,
    notas: draft.notas,
    videoUrl: mediaLinks(draft.videoUrl).join("\n"),
    letra: draft.letra || "",
    rasgueo: draft.rasgueo?.trim().toUpperCase() || "",
    acordes: draft.acordes || [],
    solos: draft.solos || [],
    soloPiano: draft.soloPiano,
    solosPiano: draft.solosPiano,
    soloPianoPredeterminado: draft.soloPianoPredeterminado,
    revisionSolos: draft.revisionSolos,
    configuraciones: draft.configuraciones.map((c) => ({
      ...c,
      transpose: integer(c.transpose),
      octavaSuperior: integer(c.octavaSuperior),
      tempo: integer(c.tempo),
      layer: boolean(c.layer),
      split: boolean(c.split),
      vinculacionK1K2: boolean(c.vinculacionK1K2),
      partes: c.partes.map((p) => ({
        ...p,
        tonoNumero: integer(p.tonoNumero),
        octava: integer(p.octava),
        sustain: integer(p.sustain),
        volumen: integer(p.volumen),
      })),
      knobs: c.knobs.map((k) => ({
        ...k,
        funcionId: integer(k.funcionId),
        valor: integer(k.valor),
        orden: integer(k.orden),
        upper1: boolean(k.upper1),
        upper2: boolean(k.upper2),
        lower: boolean(k.lower),
        asignacionActual: boolean(k.asignacionActual),
      })),
    })),
  };
}
function Field({
  label,
  name,
  value,
  onChange,
  children,
  errors,
  type = "text",
  wide = false,
  ...props
}) {
  const id = `field-${name}`;
  return (
    <label className={`field${wide ? " field-wide" : ""}`} htmlFor={id}>
      <span>
        {label}
        {props.required && <span className="required-mark"> *</span>}
      </span>
      {children ? (
        <Select
          id={id}
          name={name}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!errors[name]}
          aria-describedby={errors[name] ? `${id}-error` : undefined}
          {...props}
        >
          {children}
        </Select>
      ) : type === "textarea" ? (
        <textarea
          id={id}
          name={name}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!errors[name]}
          aria-describedby={errors[name] ? `${id}-error` : undefined}
          maxLength={10000}
          rows={2}
          {...props}
        />
      ) : (
        <input
          id={id}
          name={name}
          type={type}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!errors[name]}
          aria-describedby={errors[name] ? `${id}-error` : undefined}
          maxLength={type === "text" ? 255 : undefined}
          step={type === "number" ? 1 : undefined}
          {...props}
        />
      )}
      {errors[name] && (
        <span className="field-error" id={`${id}-error`}>
          {errors[name]}
        </span>
      )}
    </label>
  );
}
export default function SongComposer({ instrument = "piano", category, initialSong, duplicateOf, onSaved, onCancel, onChordEditorChange }) {
  const guitar = instrument === "guitarra";
  const steps = guitar ? [0, 5, 9, 8, 10, 6, 7] : [0, 1, 2, 3, 4, 5, 10, 6, 7];
  const pianoTransport = useRef(null);
  const editing = initialSong?.id != null;
  const storageKey = editing ? `repiano-edicion-${initialSong.id}` : duplicateOf ? `repiano-duplicado-${duplicateOf}` : guitar ? `repiano-borrador-guitarra-${category}` : `repiano-borrador-${category}`;
  const [draft, setDraft] = useState(() => {
    let stored, snapshot;
    try { stored = JSON.parse(localStorage.getItem(storageKey) || sessionStorage.getItem(storageKey)); } catch {}
    const usable = Array.isArray(stored?.configuraciones) && stored.configuraciones.length && (stored.instrumento || 'piano') === instrument
      && stored.configuraciones.every(c => (guitar ? Array.isArray(c?.partes) : c?.partes?.length === 3)
        && Array.isArray(c.knobs) && Array.isArray(c.parametros));
    if (!editing && usable) return { ...stored, ...soloState(stored, instrument) };
    if (initialSong) {
      let recovery = null;
      if (editing) {
        try { snapshot = JSON.parse(localStorage.getItem(soloStorageKey(instrument, initialSong.id))); } catch {}
        recovery = restoreSolos(initialSong, usable ? stored : null, snapshot).recovery;
        if (usable && recovery) try { localStorage.setItem(`${storageKey}-recuperacion`, JSON.stringify(stored)); } catch {}
      }
      const configs = guitar && usable ? stored.configuraciones : initialSong.configuraciones;
      return {
        ...initialSong, ...soloState(initialSong, instrument), soloRecovery: recovery,
        configuraciones: configs.length ? configs.map(c => ({
          ...c, partes: PARTS.map(parte => ({ ...configNew().partes.find(p => p.parte === parte), ...c.partes.find(p => p.parte === parte) })),
        })) : [configNew()],
      };
    }
    return { ...songNew(category), instrumento: instrument, ...soloState({}, instrument) };
  });
  const soloSave = useSoloSave({ draft, initialSong, instrument, editing });
  const [selectedPianoId, setSelectedPianoId] = useState(null);
  const [midiDownloadError, setMidiDownloadError] = useState('');
  const [step, setStep] = useState(0),
    [configIndex, setConfigIndex] = useState(0),
    [partIndex, setPartIndex] = useState(0),
    [knobIndex, setKnobIndex] = useState(0),
    [paramIndex, setParamIndex] = useState(0);
  const [catalog, setCatalog] = useState(null),
    [catalogError, setCatalogError] = useState(false),
    [retry, setRetry] = useState(0);
  const [errors, setErrors] = useState({}),
    [message, setMessage] = useState(""),
    [saving, setSaving] = useState(false);
  const formRef = useRef(null),
    headingRef = useRef(null),
    errorRef = useRef(null),
    submitted = useRef(false),
    busy = useRef(false);
  const [confirmation, setConfirmation] = useState(null);
  const [draftStatus, setDraftStatus] = useState("");
  const reduced = useReducedMotion();
  const scrollRef = useRef(null);
  const [scrolled, setScrolled] = useState(false);
  const [guitarChordOpen, setGuitarChordOpen] = useState(false);
  useEffect(() => {
    onChordEditorChange?.(guitarChordOpen && step === 6);
    if (guitarChordOpen) scrollRef.current?.scrollTo({ top: 0 });
    return () => onChordEditorChange?.(false);
  }, [guitarChordOpen, step, onChordEditorChange]);
  const config = draft.configuraciones[configIndex];
  const stepIndex = steps.indexOf(step);
  const guitarEffects = effectsFrom(draft.configuraciones);
  const stepLabel = (i) => i === 10 ? "Solo" : i === 9 ? "Volumen" : i === 8 ? "Efectos" : STEPS[i];
  const lastStep = steps[steps.length - 1];
  useEffect(() => {
    if (!submitted.current)
      try {
        localStorage.setItem(storageKey, JSON.stringify(draft));
        setDraftStatus("Borrador guardado en este navegador");
      } catch { setDraftStatus("No se pudo guardar el borrador. Pulsa Guardar."); }
  }, [draft, storageKey]);
  useEffect(() => {
    if (guitar) return;
    let active = true;
    setCatalogError(false);
    catalogos()
      .then((value) => {
        if (active) setCatalog(value);
      })
      .catch(() => {
        if (active) setCatalogError(true);
      });
    return () => {
      active = false;
    };
  }, [retry, guitar]);
  useEffect(() => {
    scrollRef.current?.scrollTo({top:0});
    setScrolled(false);
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);
  const editSong = (key, value) => setDraft((d) => ({ ...d, [key]: value }));
  const lyricsSelection = useRef(null);
  const pendingLyricsCursor = useRef(null);
  const insertSolo = name => {
    const input = document.getElementById('field-letra');
    const selection = input ? { start: input.selectionStart, end: input.selectionEnd } : lyricsSelection.current;
    const inserted = insertSoloReference(draft.letra || '', name, selection?.start, selection?.end);
    editSong('letra', inserted.value);
    pendingLyricsCursor.current = inserted.cursor;
    setStep(5);
  };
  useEffect(() => {
    if (step !== 5 || pendingLyricsCursor.current === null) return;
    let frame;
    const focus = () => {
      const input = document.getElementById('field-letra');
      if (!input) { frame = requestAnimationFrame(focus); return; }
      input.focus();
      input.setSelectionRange(pendingLyricsCursor.current, pendingLyricsCursor.current);
      pendingLyricsCursor.current = null;
    };
    frame = requestAnimationFrame(focus);
    return () => cancelAnimationFrame(frame);
  }, [step, draft.letra]);
  const editConfig = (key, value) =>
    setDraft((d) => ({
      ...d,
      configuraciones: d.configuraciones.map((c, i) =>
        i === configIndex ? { ...c, [key]: value } : c,
      ),
    }));
  const editItem = (collection, index, key, value) =>
    editConfig(
      collection,
      config[collection].map((item, i) =>
        i === index ? { ...item, [key]: value } : item,
      ),
    );
  const configPath = `configuraciones.${configIndex}`;
  const field = (label, key, opts = {}) => (
    <Field
      key={key}
      label={label}
      name={`${configPath}.${key}`}
      value={config[key]}
      onChange={(v) => editConfig(key, v)}
      errors={errors}
      {...opts}
    />
  );
  const boolField = (label, key, collection, index) => (
    <Field
      key={key}
      label={label}
      name={
        collection
          ? `${configPath}.${collection}.${index}.${key}`
          : `${configPath}.${key}`
      }
      value={collection ? config[collection][index][key] : config[key]}
      onChange={(v) =>
        collection ? editItem(collection, index, key, v) : editConfig(key, v)
      }
      errors={errors}
    >
      <option value="">Sin anotar</option>
      <option value="true">Activado</option>
      <option value="false">Desactivado</option>
    </Field>
  );
  const move = (next) => {
    if (busy.current) return;
    if (steps.indexOf(next) > stepIndex && !formRef.current.reportValidity()) return;
    pianoTransport.current?.pause();
    setStep(next);
  };
  const selectConfig = (index) => {
    setConfigIndex(index);
    setKnobIndex(0);
    setParamIndex(0);
    setPartIndex(0);
  };
  const addConfig = () => {
    if (!formRef.current.reportValidity()) return;
    const index = draft.configuraciones.length;
    setDraft((d) => ({
      ...d,
      configuraciones: [...d.configuraciones, configNew(index)],
    }));
    selectConfig(index);
    setStep(1);
  };
  const jumpToError = (fields) => {
    const key = Object.keys(fields)[0];
    if (!key) return;
    const parts = key.split(".");
    if (parts[0] !== "configuraciones") setStep(['solos','soloPiano','solosPiano','soloPianoPredeterminado'].includes(parts[0]) ? 10 : ["letra", "rasgueo"].includes(parts[0]) ? 5 : ["notas", "acordes"].includes(parts[0]) ? 6 : 0);
    else {
      const idx = Number(parts[1]);
      if (Number.isInteger(idx)) selectConfig(idx);
      const section = parts[2];
      setStep(
        guitar ? 8 : section === "partes"
          ? 2
          : section === "knobs"
            ? 3
            : section === "parametros"
              ? 4
              : 1,
      );
      if (parts[3]) {
        if (section === "partes") setPartIndex(Number(parts[3]));
        if (section === "knobs") setKnobIndex(Number(parts[3]));
        if (section === "parametros") setParamIndex(Number(parts[3]));
      }
    }
    requestAnimationFrame(() => errorRef.current?.focus());
  };
  const save = async (e) => {
    e.preventDefault();
    const directSave = e.nativeEvent.submitter?.name === "save-changes";
    if (step !== lastStep && !directSave) {
      move(steps[stepIndex + 1]);
      return;
    }
    if (busy.current || (!guitar && !catalog)) return;
    busy.current = true;
    setSaving(true);
    setErrors({});
    setMessage("");
    try {
      const current = pianoTransport.current?.pause();
      const ready = current ? { ...draft, solosPiano: draft.solosPiano.map(s => s.id === current.id ? current : s),
        soloPiano: current.id === draft.soloPianoPredeterminado ? current : draft.soloPiano } : { ...draft };
      if (current && JSON.stringify(soloState(ready, instrument)) !== JSON.stringify(soloState(draft, instrument))) {
        setDraft(ready);
        soloSave.queue(ready);
      }
      if (editing) await soloSave.flush();
      ready.revisionSolos = editing ? soloSave.revision() : undefined;
      const saved = await request(editing ? `/api/canciones/${initialSong.id}` : "/api/canciones", {
        method: editing ? "PUT" : "POST",
        body: guitar ? { ...payload(ready), instrumento: instrument, configuraciones: [{ ...payload(ready).configuraciones[0], nombre: "Amplificador", partes: [], knobs: [], parametros: guitarParameters(guitarEffects) }] } : { ...payload(ready), instrumento: instrument },
      });
      submitted.current = true;
      try {
        localStorage.removeItem(storageKey);
        sessionStorage.removeItem(storageKey);
      } catch {}
      onSaved(saved);
    } catch (error) {
      setErrors(error.campos || {});
      setMessage(
        error.campos && Object.keys(error.campos).length
          ? "Revisa el campo indicado antes de guardar."
          : `${error.message} El borrador sigue disponible. Si hubo un corte de conexión, revisa tu biblioteca antes de volver a guardar.`,
      );
      jumpToError(error.campos || {});
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  const knob = config.knobs[knobIndex],
    param = config.parametros[paramIndex];
  const itemField = (label, collection, index, key, opts = {}) => (
    <Field
      key={key}
      label={label}
      name={`${configPath}.${collection}.${index}.${key}`}
      value={config[collection][index][key]}
      onChange={(v) => editItem(collection, index, key, v)}
      errors={errors}
      {...opts}
    />
  );
  const selectedSolo = !guitar && selectedPianoSolo(pianoSolos(draft), selectedPianoId, draft.soloPianoPredeterminado);
  const changePianoSolos = (state, deletedId) => {
    const removeFromRecovery = recovery => recovery && {
      ...recovery,
      ...pianoSoloState(pianoSolos(recovery).filter(solo => solo.id !== deletedId), recovery.soloPianoPredeterminado),
    };
    setDraft(d => ({ ...d, ...state, soloRecovery: deletedId ? removeFromRecovery(d.soloRecovery) : d.soloRecovery }));
    if (!deletedId) return;
    try {
      const key = `${storageKey}-recuperacion`, archive = JSON.parse(localStorage.getItem(key));
      if (archive) localStorage.setItem(key, JSON.stringify({
        ...removeFromRecovery(archive), soloRecovery: removeFromRecovery(archive.soloRecovery),
      }));
    } catch {}
  };
  const savedSoloActions = !guitar && <div className="piano-saved-actions">
    <button type="button" disabled={!selectedSolo?.notas.length} onClick={() => {
      setMidiDownloadError('');
      try { downloadPianoMidi((step === 10 && pianoTransport.current?.pause()) || selectedSolo); }
      catch { setMidiDownloadError('No se pudo descargar el MIDI. Vuelve a intentarlo.'); }
    }}>Descargar MIDI</button>
    {midiDownloadError && <p role="alert" className="piano-help">{midiDownloadError}</p>}
  </div>;
  return (
    <form onInvalid={event => {
      event.preventDefault();
      setMessage('Revisa el campo indicado antes de guardar.');
      event.target.setAttribute('aria-invalid', 'true');
      event.target.focus({ preventScroll: true });
    }} className={`composer${guitar ? ' composer-guitar' : ''}${step === 6 ? ' composer-notes' : ''}${guitar && step === 10 ? ' composer-solo' : ''}${!guitar && step === 10 ? ' composer-piano' : ''}${guitar && guitarChordOpen && step === 6 ? ' composer-guitar-chord' : ''}${scrolled ? ' composer-scrolled' : ''}`} ref={formRef} onSubmit={save} aria-busy={saving}>
      <div className="composer-scroll" ref={scrollRef} onScroll={e=>setScrolled(e.currentTarget.scrollTop>24)}>
      <div className="composer-topbar">
      <div className="composer-heading">
        <div>
          <p className="eyebrow">DALE UN LUGAR A TU SONIDO</p>
          <h1 ref={headingRef} tabIndex={-1} data-focus-heading><RevealWords key={step}>
            {step === 0 ? editing ? "Editar canción." : "Nueva canción." : stepLabel(step) + "."}
          </RevealWords></h1>
        </div>
        <span className="step-count">
          {String(stepIndex + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")}
        </span>
      </div>
      {duplicateOf && step === 0 && (
        <p className="duplicate-hint">
          Copia de «{initialSong.nombre}». Cambia el nombre y los ajustes que quieras antes de guardarla como una nueva canción.
        </p>
      )}
      <nav className="form-steps" aria-label={editing ? "Pasos de edición de canción" : "Pasos de nueva canción"}>
        {steps.map((i) => (
          <button
            type="button"
            key={i}
            aria-current={step === i ? "step" : undefined}
            onClick={() => move(i)}
            disabled={saving}
          >
            {stepLabel(i)}
            {step === i && <motion.span layoutId="form-step" />}
          </button>
        ))}
      </nav>
      </div>
      {message && (
        <div className="form-error" ref={errorRef} tabIndex={-1} role="alert">
          {message}
        </div>
      )}
      {catalogError && (
        <div className="catalog-status" role="status">
          No se pudieron cargar los tonos y funciones.{" "}
          <button type="button" onClick={() => setRetry((r) => r + 1)}>
            Reintentar conexión
          </button>
        </div>
      )}
      {!guitar && !catalog && !catalogError && (
        <p className="catalog-status" role="status">
          Cargando catálogo de tu piano…
        </p>
      )}
      {step > 0 && step < 5 && (
        <div className="config-toolbar">
          <label>
            Configuración
            <Select
              aria-label="Configuración que estás editando"
              value={configIndex}
              onChange={(e) => selectConfig(Number(e.target.value))}
              disabled={saving}
            >
              {draft.configuraciones.map((c, i) => (
                <option key={i} value={i}>
                  {c.nombre || `Configuración ${i + 1}`}
                </option>
              ))}
            </Select>
          </label>
          <button
            type="button"
            onClick={addConfig}
            disabled={saving || draft.configuraciones.length >= 20}
          >
            + Otra configuración
          </button>
          {draft.configuraciones.length > 1 && (
            <button
              type="button"
              className="remove-link"
              onClick={() => {
                setConfirmation({ title: "Quitar configuración", message: "Se quitará esta configuración del borrador.", confirmLabel: "Quitar", onConfirm: () => {
                  setDraft((d) => ({
                    ...d,
                    configuraciones: d.configuraciones.filter(
                      (_, i) => i !== configIndex,
                    ),
                  }));
                  selectConfig(0);
                } });
              }}
              disabled={saving}
            >
              Quitar
            </button>
          )}
        </div>
      )}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          className="form-body"
          key={step}
          initial={{ opacity: 0, y: reduced ? 0 : 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduced ? 0 : -12 }}
          transition={{ duration: 0.2 }}
        >
          <fieldset disabled={saving}>
            {step === 0 && (
              <div className="form-grid two-columns">
                <Field
                  label="Nombre de la canción"
                  name="nombre"
                  value={draft.nombre}
                  onChange={(v) => editSong("nombre", v)}
                  errors={errors}
                  required
                  autoComplete="off"
                />
                <Field
                  label="Artista / compositor"
                  name="artista"
                  value={draft.artista}
                  onChange={(v) => editSong("artista", v)}
                  errors={errors}
                />
                <Field
                  label="Repertorio"
                  name="categoria"
                  value={draft.categoria}
                  onChange={(v) => editSong("categoria", v)}
                  errors={errors}
                >
                  <option value="covers">Covers</option>
                  <option value="propias">Propias</option>
                </Field>
                <MediaLinksEditor value={draft.videoUrl} onChange={(value) => editSong("videoUrl", value)} error={errors.videoUrl} />
                <MediaPlayers value={draft.videoUrl} songName={draft.nombre || 'tu canción'} preview />
              </div>
            )}
            {step === 1 && (
              <div className="form-grid">
                {field("Nombre de la configuración", "nombre", {
                  required: true,
                })}
                {field("Transpose · semitonos", "transpose", {
                  type: "number",
                  min: -12,
                  max: 12,
                  placeholder: "−12 a +12",
                })}
                {field("U OCT · octava superior", "octavaSuperior", {
                  type: "number",
                  min: -3,
                  max: 3,
                  placeholder: "−3 a +3",
                })}
                {field("Tempo · BPM", "tempo", { type: "number", min: 1 })}
                {boolField("Layer", "layer")}
                {boolField("Split", "split")}
                {field("Punto de división", "puntoDivision", {
                  placeholder: "Nota / tecla",
                })}
                {boolField("Vincular K1 y K2", "vinculacionK1K2")}
                {field("Notas de configuración", "notas", {
                  type: "textarea",
                  wide: true,
                })}
              </div>
            )}
            {step === 2 && (
              <>
                <div className="sub-tabs" aria-label="Parte del teclado">
                  {PARTS.map((part, i) => (
                    <button
                      type="button"
                      key={part}
                      aria-pressed={partIndex === i}
                      onClick={() => {
                        setPartIndex(i);
                      }}
                    >
                      {part}
                    </button>
                  ))}
                </div>
                <div className="form-grid two-columns">
                  <Field label="Tono · número y nombre" name={`${configPath}.partes.${partIndex}.tonoNumero`}
                    value={config.partes[partIndex].tonoNumero} onChange={(v) => editItem("partes", partIndex, "tonoNumero", v)}
                    errors={errors} wide searchable>
                    <option value="">Sin tono anotado</option>
                    {catalog?.tonos.map((t) => <option key={t.numero} value={t.numero}>{t.numero} · {t.nombre}</option>)}
                  </Field>
                  <p className="tone-name field-wide">
                    {catalog?.tonos.find(
                      (t) =>
                        String(t.numero) ===
                        String(config.partes[partIndex].tonoNumero),
                    )?.nombre ||
                      "Sin tono anotado. El catálogo incluye 802 tonos."}
                  </p>
                  {itemField(
                    `OCT · ${PARTS[partIndex].replace("UPPER", "UPPER ")}`,
                    "partes",
                    partIndex,
                    "octava",
                    { type: "number", min: -3, max: 3, placeholder: "−3 a +3" },
                  )}
                  {itemField("Volumen", "partes", partIndex, "volumen", {
                    type: "number",
                  })}
                  {itemField(`Sustain · ${PARTS[partIndex].replace("UPPER", "UPPER ")}`, "partes", partIndex, "sustain", {
                    type: "number", min: 0, max: 9, placeholder: "0 a +9",
                  })}
                  {itemField(
                    "Notas de esta parte",
                    "partes",
                    partIndex,
                    "notas",
                    { type: "textarea", wide: true },
                  )}
                </div>
              </>
            )}
            {step === 3 && (
              <>
                <div className="item-toolbar">
                  <label>
                    Ajuste
                    <Select
                      aria-label="Ajuste de perilla"
                      value={knob ? knobIndex : ""}
                      onChange={(e) => setKnobIndex(Number(e.target.value))}
                    >
                      <option value="" disabled>
                        Sin ajustes
                      </option>
                      {config.knobs.map((k, i) => (
                        <option key={i} value={i}>
                          {i + 1} · {k.perilla}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <button
                    type="button"
                    disabled={config.knobs.length >= 100}
                    onClick={() => {
                      if (!formRef.current.reportValidity()) return;
                      setKnobIndex(config.knobs.length);
                      editConfig("knobs", [
                        ...config.knobs,
                        {
                          perilla: "K1",
                          funcionId: "",
                          valor: "",
                          upper1: "",
                          upper2: "",
                          lower: "",
                          orden: config.knobs.length + 1,
                          asignacionActual: "",
                          notas: "",
                        },
                      ]);
                    }}
                  >
                    + Añadir ajuste
                  </button>
                  {knob && (
                    <button
                      type="button"
                      className="remove-link"
                      onClick={() => {
                        editConfig(
                          "knobs",
                          config.knobs.filter((_, i) => i !== knobIndex),
                        );
                        setKnobIndex(0);
                      }}
                    >
                      Quitar ajuste
                    </button>
                  )}
                </div>
                {!knob ? (
                  <div className="form-empty">
                    <h2>El carácter está en los detalles.</h2>
                    <p>
                      Añade los valores de K1, K2 y K3, sus funciones y las
                      partes a las que se aplican. Puedes conservar varios
                      ajustes de una misma perilla.
                    </p>
                  </div>
                ) : (
                  <div className="form-grid">
                    {itemField("Perilla", "knobs", knobIndex, "perilla", {
                      children: ["K1", "K2", "K3"].map((v) => (
                        <option key={v}>{v}</option>
                      )),
                    })}
                    {itemField("Función", "knobs", knobIndex, "funcionId", {
                      required: true,
                      searchable: true,
                      children: (
                        <>
                          <option value="">Elige una función</option>
                          {catalog?.funciones.map((f, index) => (
                            <option key={f.id} value={f.id} data-search-number={f.modo === "INSTRUMENTO" ? index + 1 : undefined}>
                              {f.modo === "INSTRUMENTO" ? `${index + 1} ` : ""}{f.nombre} · {f.modo}
                            </option>
                          ))}
                        </>
                      ),
                    })}
                    {itemField("Valor", "knobs", knobIndex, "valor", {
                      required: true,
                      type: "number",
                      min:
                        catalog?.funciones.find(
                          (f) => String(f.id) === String(knob.funcionId),
                        )?.minimo ?? undefined,
                      max:
                        catalog?.funciones.find(
                          (f) => String(f.id) === String(knob.funcionId),
                        )?.maximo ?? undefined,
                    })}
                    {boolField(
                      "Aplicar a UPPER1",
                      "upper1",
                      "knobs",
                      knobIndex,
                    )}
                    {boolField(
                      "Aplicar a UPPER2",
                      "upper2",
                      "knobs",
                      knobIndex,
                    )}
                    {boolField("Aplicar a LOWER", "lower", "knobs", knobIndex)}
                    {itemField(
                      "Orden del ajuste",
                      "knobs",
                      knobIndex,
                      "orden",
                      { type: "number" },
                    )}
                    {boolField(
                      "Asignación actual",
                      "asignacionActual",
                      "knobs",
                      knobIndex,
                    )}
                    {itemField(
                      "Notas del ajuste",
                      "knobs",
                      knobIndex,
                      "notas",
                      { type: "textarea", wide: true },
                    )}
                  </div>
                )}
              </>
            )}
            {step === 4 && (
              <>
                <div className="item-toolbar">
                  <label>
                    Parámetro
                    <Select
                      aria-label="Parámetro adicional"
                      value={param ? paramIndex : ""}
                      onChange={(e) => setParamIndex(Number(e.target.value))}
                    >
                      <option value="" disabled>
                        Sin parámetros
                      </option>
                      {config.parametros.map((p, i) => (
                        <option key={i} value={i}>
                          {p.nombre || `Parámetro ${i + 1}`}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <button
                    type="button"
                    disabled={config.parametros.length >= 100}
                    onClick={() => {
                      if (!formRef.current.reportValidity()) return;
                      setParamIndex(config.parametros.length);
                      editConfig("parametros", [
                        ...config.parametros,
                        { nombre: "", valor: "", parte: "", notas: "" },
                      ]);
                    }}
                  >
                    + Añadir parámetro
                  </button>
                  {param && (
                    <button
                      type="button"
                      className="remove-link"
                      onClick={() => {
                        editConfig(
                          "parametros",
                          config.parametros.filter((_, i) => i !== paramIndex),
                        );
                        setParamIndex(0);
                      }}
                    >
                      Quitar parámetro
                    </button>
                  )}
                </div>
                {!param ? (
                  <div className="form-empty">
                    <h2>Tu configuración, sin dejar nada fuera.</h2>
                    <p>
                      Anota reverb, chorus, DSP, ritmo, tonos de letras u otros
                      parámetros por nombre y valor, tal como aparecen en tu
                      teclado.
                    </p>
                  </div>
                ) : (
                  <div className="form-grid two-columns">
                    {itemField(
                      "Nombre del parámetro",
                      "parametros",
                      paramIndex,
                      "nombre",
                      { required: true, placeholder: "Por ejemplo: Reverb" },
                    )}
                    {itemField("Valor", "parametros", paramIndex, "valor", {
                      required: true,
                    })}
                    {itemField(
                      "Parte / ámbito",
                      "parametros",
                      paramIndex,
                      "parte",
                      { placeholder: "UPPER1, UPPER2, LOWER o global" },
                    )}
                    {itemField(
                      "Notas del parámetro",
                      "parametros",
                      paramIndex,
                      "notas",
                      { type: "textarea", wide: true },
                    )}
                  </div>
                )}
              </>
            )}
            {step === 5 && (
              <div className="lyrics-editor">
                {guitar && <div className="strumming-editor">
                  <Field label="Rasgueo · opcional" name="rasgueo" value={draft.rasgueo}
                    onChange={v => editSong("rasgueo", v.toUpperCase())} errors={errors}
                    maxLength={120} pattern={'[DUdu\\s\\|·\\-]*'} placeholder="DDUDUD"
                    title="Usa D para abajo y U para arriba. Puedes separar grupos con espacios o |."
                    aria-describedby={errors.rasgueo ? "field-rasgueo-error strumming-help" : "strumming-help"} />
                  <p id="strumming-help" className="field-help">D = abajo · U = arriba. Separa grupos con espacios o |, por ejemplo: DDUDUD | DDU.</p>
                </div>}
                <p id="lyrics-help" className="field-help">
                  Escribe entre corchetes cualquier acorde o indicación, justo antes de la palabra o sílaba correspondiente.
                  Por ejemplo: <code>Me [Coro]verás [D]volar</code>. Todo lo que esté entre corchetes aparecerá encima, en dorado.
                  Conserva los saltos de línea para separar tus estrofas.
                  {guitar && <> Para mostrar una tablatura, escribe su nombre en una línea: <code>[solo]</code>. Crea tus fragmentos en el apartado Solo.</>}
                </p>
                {guitar && (draft.solos || []).length > 0 && <div className="solo-reference-actions" role="group" aria-label="Insertar solo en la letra">
                  <span>Insertar solo</span>{draft.solos.map(solo => <button key={solo.id || solo.nombre} type="button" onClick={() => insertSolo(solo.nombre)}>[{solo.nombre}]</button>)}
                </div>}
                <Field label="Letra, acordes e indicaciones · opcional" name="letra" type="textarea"
                  value={draft.letra} onChange={(v) => editSong("letra", v)}
                  errors={errors} maxLength={50000} rows={8}
                  onBlur={event => { lyricsSelection.current = { start: event.target.selectionStart, end: event.target.selectionEnd }; }}
                  aria-describedby={errors.letra ? "field-letra-error lyrics-help" : "lyrics-help"}
                  placeholder={"[Verso]\nMe verás [Em7]volar\n[G]Por la ciudad de la [A]furia"} />
                <section className="lyrics-preview" aria-labelledby="lyrics-preview-title">
                  <div className="lyrics-preview-heading">
                    <h2 id="lyrics-preview-title">Vista previa</h2>
                    <span>Así se verá al tocar</span>
                  </div>
                  {!guitar && (draft.solosPiano?.some(s => s.notas?.length) || draft.soloPiano?.notas?.length > 0) && <PianoSoloLibrary song={draft} />}
                {guitar && <StrummingPattern value={draft.rasgueo} />}
                  {draft.letra?.trim() ? <LyricsText value={draft.letra} solos={guitar ? draft.solos || [] : []} /> :
                    <p className="field-help">Tu letra y sus acordes aparecerán aquí mientras escribes.</p>}
                </section>
              </div>
            )}
            {guitar && step === 9 && <GuitarVolume value={guitarEffects} onChange={values => editConfig("parametros", guitarParameters(values))} />}
            {guitar && step === 8 && <GuitarEffects value={guitarEffects} onChange={values => editConfig("parametros", guitarParameters(values))} />}
            {!guitar && step === 10 && <>
              <PianoSoloLibrary song={draft} savedActions={savedSoloActions} transportRef={pianoTransport} selectedId={selectedPianoId}
                onSelect={id => { setSelectedPianoId(id); setMidiDownloadError(''); }} onChange={changePianoSolos} />
              {errors.soloPiano && <p className="field-error" role="alert">{errors.soloPiano}</p>}
            </>}
            {guitar && step === 10 && <>
              <GuitarSoloEditor solos={draft.solos || []} lyrics={draft.letra || ''}
                onChange={(solos, letra) => setDraft(d => ({ ...d, solos, letra }))} onInsert={insertSolo} />
              {errors.solos && <p className="field-error" role="alert">{errors.solos}</p>}
            </>}
            {step === 6 && <div className="song-notes-editor">
              <Field label="Notas de la canción" name="notas" type="textarea" wide value={draft.notas} onChange={v=>editSong("notas",v)} errors={errors} />
              {guitar ? <GuitarChordEditor value={draft.acordes || []} onChange={v=>editSong("acordes",v)} onOpenChange={setGuitarChordOpen} /> : <ChordEditor value={draft.acordes || []} onChange={v=>editSong("acordes",v)} />}
              {errors.acordes && <p className="field-error" role="alert">{errors.acordes}</p>}
            </div>}
            {step === 7 && (
              <div className="save-review">
                <p className="eyebrow">LISTA PARA VOLVER A SONAR</p>
                <h2>{draft.nombre || "Canción sin nombre"}</h2>
                {savedSoloActions}
                <p>
                  {draft.artista || "Sin artista"} ·{" "}
                  {draft.categoria === "covers" ? "Covers" : "Propias"}
                </p>
                {guitar ? <div className="guitar-review"><h2>Volumen y ecualización</h2><GuitarVolume value={guitarEffects} /><h2>Efectos</h2><GuitarEffects value={guitarEffects} /></div> : <div className="review-stats">
                  <span>
                    <strong>{draft.configuraciones.length}</strong>
                    Configuraciones
                  </span>
                  <span>
                    <strong>
                      {draft.configuraciones.reduce(
                        (n, c) =>
                          n +
                          c.partes.filter((p) => p.tonoNumero !== "" && p.tonoNumero != null).length,
                        0,
                      )}
                    </strong>
                    Tonos anotados
                  </span>
                  <span>
                    <strong>
                      {draft.configuraciones.reduce(
                        (n, c) => n + c.knobs.length,
                        0,
                      )}
                    </strong>
                    Ajustes de perilla
                  </span>
                </div>}
                {!guitar && (draft.solosPiano?.some(s => s.notas?.length) || draft.soloPiano?.notas?.length > 0) && <PianoSoloLibrary song={draft} />}
                {guitar && <StrummingPattern value={draft.rasgueo} />}
                {guitar && (draft.solos || []).length > 0 && <div className="solo-review"><h2>Solos · {draft.solos.length}</h2>{draft.solos.map((solo, i) => <SoloBlock key={solo.id || i} solo={solo} />)}</div>}
                <p>
                  Se guardará la canción con todas sus configuraciones. Los
                  campos vacíos se conservarán como «sin anotar».
                </p>
              </div>
            )}
          </fieldset>
        </motion.div>
      </AnimatePresence>
      </div>
      <ConfirmDialog request={confirmation} onClose={() => setConfirmation(null)} />
      <div className="composer-actions">
        <button
          type="button"
          className="back-link"
          onClick={() => (stepIndex ? move(steps[stepIndex - 1]) : onCancel())}
          disabled={saving}
        >
          {step ? "← Anterior" : "Cerrar borrador"}
        </button>
        <div className="solo-save-status">
          {['error', 'conflict'].includes(soloSave.status) && <span className="draft-hint" role="alert">{soloSave.message}</span>}
          {draftStatus.startsWith('No se pudo') && <span role="alert">{draftStatus}</span>}
          {soloSave.storageError && <span role="alert">No se pudo escribir la copia local. Mantén abierta la página hasta sincronizar.</span>}
          {soloSave.status === 'error' && <button type="button" onClick={soloSave.retry}>Reintentar guardado</button>}
        </div>
        <div className="composer-submit-actions">
        {(editing || step === 10) && step !== lastStep && (
          <button type="submit" name="save-changes" className={step === 10 ? "primary" : "save-changes-link"} disabled={saving || (!guitar && !catalog)}>
            {saving ? "Guardando…" : "Guardar"}
          </button>
        )}
        {step === 10 ? null : step !== lastStep ? (
          <motion.button
            type="submit"
            className="primary"
            disabled={saving}
            whileTap={{ scale: 0.96 }}
          >
            Continuar <span aria-hidden="true">→</span>
          </motion.button>
        ) : (
          <motion.button
            type="submit"
            className="primary"
            disabled={saving || (!guitar && !catalog)}
            whileTap={{ scale: 0.96 }}
          >
            {saving ? "Guardando…" : editing ? "Guardar" : "Guardar"}{" "}
            <span aria-hidden="true">↗</span>
          </motion.button>
        )}
        </div>
      </div>
    </form>
  );
}
