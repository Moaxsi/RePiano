import { useEffect, useRef, useState } from "react";
import { request } from "../api.js";
import { Player, wav } from "./audio.js";
import {
  uid,
  voices,
  voiceNames,
  makeTrack,
  newSession,
  validSession,
  clamp,
  note,
  patternSteps,
  MAX_BARS,
  pointsFor,
  automationLabels,
} from "./session.js";
import { download, loadDraft, midiIn, midiOut, referenceIn } from "./files.js";
import { presets, preset } from "./presets.js";
import { importStem, uploadStems, portable, unpack } from "./media.js";
import { readSample } from "./samples.js";
import { Tool, Icon, MiniNotes, Scope } from "./Controls.jsx";
import { Playlist } from "./Playlist.jsx";
import { PianoEditor, Rack, Mixer, Channel, Automation } from "./Editors.jsx";
import LivePresets from "./LivePresets.jsx";
import { preloadPresetLibrary } from "./live-library.js";
import Browser from "./Browser.jsx";
import "./studio.css";

const titles = {
  piano: "Editor de notas",
  rack: "Secuenciador",
  mixer: "Mezclador",
  channel: "Ajustes de pista",
  auto: "Automatización",
  help: "Guía de STUDIO",
  project: "Ajustes del proyecto",
};
const icons = {
  piano: "piano",
  rack: "rack",
  mixer: "mix",
  channel: "sliders",
  auto: "wave",
  project: "file",
  help: "book",
};
const keymap = "awsedftgyhujk";
function Menu({ name, items }) {
  const ref = useRef(null);
  return (
    <details
      className="ds-menu"
      ref={ref}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget))
          e.currentTarget.open = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          ref.current.open = false;
          ref.current.firstChild.focus();
        }
      }}
    >
      <summary>{name}</summary>
      <div>
        {items.map(([label, action, disabled]) => (
          <button
            key={label}
            disabled={disabled}
            onClick={() => {
              ref.current.open = false;
              action();
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </details>
  );
}
function remember(session) {
  localStorage.setItem("repiano-studio-session", JSON.stringify(session));
}
export default function Studio() {
  useEffect(preloadPresetLibrary, []);
  const [session, setSession] = useState(() => ({
      doc: newSession(false),
      id: uid(),
      revision: 0,
    })),
    { doc, id, revision } = session;
  const [initial] = useState(session),
    [fallback] = useState(() => makeTrack("Keys"));
  const [tid, setTid] = useState(""),
    [pid, setPid] = useState("");
  const t = doc.tracks.find((tr) => tr.id === tid) || doc.tracks[0] || fallback;
  const p = t.patterns.find((pat) => pat.id === pid) || t.patterns[0];
  const [panel, setPanel] = useState(null),
    [big, setBig] = useState(false),
    [browser, setBrowser] = useState(false),
    [picker, setPicker] = useState(false),
    [live, setLive] = useState(() => new URLSearchParams(window.location.search).get("presets") === "1");
  const [param, setParam] = useState("volume");
  const [tool, setTool] = useState("select"),
    [zoom, setZoom] = useState(1),
    [repeat, setRepeat] = useState(1),
    [mode, setMode] = useState("song"),
    [loop, setLoop] = useState(true),
    [click, setClick] = useState(false);
  const [playing, setPlaying] = useState(false),
    [pos, setPos] = useState(0),
    [rec, setRec] = useState(false),
    [midi, setMidi] = useState(false);
  const [msg, notify] = useState("Proyecto listo"),
    [remote, setRemote] = useState(null),
    [busy, setBusy] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false),
    [mic, setMic] = useState(false);
  const [player] = useState(() => new Player()),
    current = useRef(null),
    hist = useRef({ undo: [], redo: [] }),
    snap = useRef(session);
  const file = useRef(null),
    sample = useRef(null),
    lock = useRef(false),
    alive = useRef(true),
    midiRef = useRef(null),
    recorder = useRef(null),
    micTimer = useRef(0);
  const win = useRef(null),
    drag = useRef(null),
    surface = useRef(null),
    offset = useRef({ x: 0, y: 0 });
  current.current = {
    doc,
    opts: { track: t.id, pattern: p.id, mode, loop, click },
    rec,
    playing,
    pos,
    t,
    p,
  };
  snap.current = session;
  useEffect(() => {
    if (session === initial) return;
    try {
      remember(session);
    } catch {
      notify(
        "Almacenamiento local lleno. Exporta el proyecto para conservar los cambios.",
      );
    }
  }, [session, initial]);
  useEffect(() => {
    player.g?.sync(doc);
  }, [doc, player]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      player.stop();
      clearTimeout(micTimer.current);
      const r = recorder.current;
      if (r?.state === "recording") r.stop();
      r?.stream.getTracks().forEach((t) => t.stop());
      if (midiRef.current) {
        midiRef.current.onstatechange = null;
        for (const input of midiRef.current.inputs.values())
          input.onmidimessage = null;
      }
    };
  }, [player]);
  function change(fn) {
    const previous = snap.current,
      next = fn(previous.doc);
    if (next === previous.doc) return;
    hist.current.undo.push(previous.doc);
    if (hist.current.undo.length > 64) hist.current.undo.shift();
    hist.current.redo = [];
    snap.current = { ...previous, doc: next };
    setSession(snap.current);
  }
  const edit = (id, fn) =>
    change((d) => ({
      ...d,
      tracks: d.tracks.map((tr) => (tr.id === id ? fn(tr) : tr)),
    }));
  function changePattern(value) {
    edit(t.id, (tr) => ({
      ...tr,
      patterns: tr.patterns.map((p) => (p.id === value.id ? value : p)),
    }));
  }
  function select(id, pid) {
    setTid(id);
    setPid(pid || "");
  }
  function history(from, to) {
    const h = hist.current;
    if (!h[from].length) return;
    h[to].push(snap.current.doc);
    const next = { ...snap.current, doc: h[from].pop() };
    snap.current = next;
    setSession(next);
  }
  function open(v, k) {
    if (
      ["piano", "auto", "channel", "rack"].includes(v) &&
      !snap.current.doc.tracks.length
    ) {
      notify("Añade una pista o importa un archivo para empezar.");
      return;
    }
    if (k) setParam(k);
    setPanel(v);
    setBig(false);
    offset.current = { x: 0, y: 0 };
    if (win.current) win.current.style.translate = "0px 0px";
  }
  function stop(at = 0) {
    player.stop();
    setPlaying(false);
    setPos(at);
  }
  function seek(at) {
    if (playing) void play(at);
    else setPos(at);
  }
  async function play(at = pos) {
    const start = mode === "pat" ? at % patternSteps(p) : at % (doc.bars * 16);
    setPlaying(true);
    setPos(start);
    try {
      await player.play(
        () => current.current,
        setPos,
        () => {
          setPlaying(false);
          setPos(0);
        },
        start,
      );
    } catch {
      if (alive.current) {
        setPlaying(false);
        notify("No se pudo iniciar el dispositivo de audio.");
      }
    }
  }
  function switchMode() {
    stop();
    setMode((v) => (v === "song" ? "pat" : "song"));
  }
  function trigger(n, record = true) {
    const live = current.current;
    if (!live.doc.tracks.length || document.querySelector(".live-presets"))
      return;
    player
      .preview(live.doc, live.t, n)
      .catch(() => notify("No se pudo reproducir la nota."));
    if (!live.rec || !record) return;
    const s =
      (live.playing ? (player.step ?? 0) : live.pos) % patternSteps(live.p);
    edit(live.t.id, (tr) => ({
      ...tr,
      patterns: tr.patterns.map((p) =>
        p.id !== live.p.id
          ? p
          : {
              ...p,
              notes: [
                ...p.notes.filter((v) => v.s !== s || v.p !== n.p),
                { ...n, s },
              ],
            },
      ),
    }));
    if (!live.playing) setPos((s + 1) % patternSteps(live.p));
  }
  function add(voice, sound = null, name = voiceNames[voice], asset = null) {
    if (doc.tracks.length >= 64) {
      notify("El proyecto admite 64 canales.");
      return;
    }
    const tr = makeTrack(voice, doc.tracks.length);
    tr.name = name.slice(0, 120);
    if (sound) {
      tr.sample = sound;
      tr.oneShot = true;
    }
    tr.patterns[0].name = (tr.name + " 01").slice(0, 120);
    if (asset) {
      tr.asset = asset;
      tr.oneShot = true;
    }
    if (sound || asset) {
      tr.patterns[0].notes = [note(0, 60, 16)];
      const bar = Math.min(doc.bars - 1, Math.floor(pos / 16)),
        seconds = asset?.seconds ?? atob(sound.pcm).length / (sound.rate * 2);
      if (bar + Math.ceil((seconds * doc.bpm) / 240) > MAX_BARS) {
        notify("La pista supera la duración máxima del arreglo.");
        return;
      }
      tr.clips = [
        {
          bar,
          bars: Math.min(MAX_BARS - bar, Math.ceil((seconds * doc.bpm) / 240)),
          pattern: tr.patterns[0].id,
        },
      ];
    }
    change((d) => ({
      ...d,
      bars: Math.max(d.bars, ...tr.clips.map((c) => c.bar + c.bars)),
      tracks: [...d.tracks, tr],
    }));
    select(tr.id);
    open(null);
    notify("Canal añadido · " + tr.name);
  }
  function addPattern(copy = false) {
    if (t.patterns.length >= 128) return;
    const v = {
      id: uid(),
      name: t.name + " #" + (t.patterns.length + 1),
      steps: patternSteps(p),
      notes: copy ? p.notes.map((n) => ({ ...n })) : [],
    };
    edit(t.id, (tr) => ({ ...tr, patterns: [...tr.patterns, v] }));
    select(t.id, v.id);
    open("piano");
  }
  function toggleFx(f) {
    edit(t.id, (tr) => ({
      ...tr,
      fx: tr.fx.includes(f) ? tr.fx.filter((v) => v !== f) : [...tr.fx, f],
    }));
    notify(t.name + " · " + f);
  }
  function replace(next) {
    if (!validSession(next.doc))
      throw Error("Este proyecto no tiene un formato compatible.");
    if (
      hist.current.undo.length &&
      !window.confirm("¿Abrir otro proyecto y reemplazar el borrador actual?")
    )
      return;
    stop();
    hist.current = { undo: [], redo: [] };
    snap.current = next;
    setSession(next);
    select(next.doc.tracks[0]?.id || "");
    setCloudOpen(false);
    open(null);
    notify("Proyecto abierto · " + next.doc.name);
  }
  async function cloud() {
    try {
      const list = await request("/api/studio/proyectos");
      if (Array.isArray(list)) setRemote(list);
      else throw Error();
    } catch {
      notify(
        "Supabase no está disponible. Puedes guardar una copia en Archivo.",
      );
    }
  }
  async function loadRemote(key) {
    try {
      const r = await request("/api/studio/proyectos/" + key);
      replace({ id: key, revision: r.revision, doc: r.documento });
    } catch (e) {
      notify(e.message);
    }
  }
  async function save(asCopy = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    const saved = snap.current,
      key = asCopy ? uid() : saved.id;
    try {
      await uploadStems(saved.doc);
      const r = await request("/api/studio/proyectos/" + key, {
        method: "PUT",
        body: {
          nombre: saved.doc.name,
          revision: asCopy ? 0 : saved.revision,
          documento: saved.doc,
        },
      });
      if (!r?.revision) throw Error();
      if (snap.current.id === saved.id) {
        const next = { ...snap.current, id: key, revision: r.revision };
        snap.current = next;
        setSession(next);
        notify(
          next.doc === saved.doc
            ? "Guardado en Supabase · " + saved.doc.name
            : "Versión guardada. Hay cambios posteriores en el borrador.",
        );
      }
      void cloud();
    } catch (e) {
      notify(
        e.status === 409
          ? "Otra sesión guardó cambios. Usa Archivo > Guardar como copia."
          : "No se pudo guardar en Supabase. Conserva una copia desde Archivo.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function importFile(f) {
    if (!f) return;
    try {
      if (/\.(flp|rpp|als|logicx)$/i.test(f.name))
        throw Error(
          "Exporta un MIDI o pistas de audio desde tu DAW para abrirlos aquí.",
        );
      if (f.size > (/\.studio\.json$/i.test(f.name) ? 512_000_000 : 12_000_000))
        throw Error("El archivo supera el tamaño admitido.");
      const name = f.name.replace(/\.[^.]+$/, "");
      const next = /\.midi?$/i.test(f.name)
        ? midiIn(await f.arrayBuffer(), name, doc.bpm)
        : JSON.parse(await f.text());
      replace({
        id: uid(),
        revision: 0,
        doc: next.channels
          ? referenceIn(next)
          : validSession(next)
            ? await unpack(next)
            : next,
      });
    } catch (e) {
      notify(e.message);
    }
  }
  async function importSound(bytes, name) {
    try {
      const sound = await readSample(bytes);
      if (alive.current) add("Keys", sound, name);
    } catch (e) {
      notify(e.message || "No se pudo decodificar el audio.");
    }
  }
  async function renderNative(plugin) {
    const source = snap.current.id;
    notify("Renderizando " + p.name + " con " + plugin.nombre + "…");
    try {
      const res = await fetch("/api/studio/plugins/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plugin,
          bpm: doc.bpm,
          notes: p.notes,
          pcm: t.sample?.pcm,
        }),
      });
      if (!res.ok)
        throw Error(
          (await res.json()).message || "No se pudo renderizar el plugin.",
        );
      const sound = await readSample(await res.arrayBuffer());
      if (alive.current && snap.current.id === source)
        add("Keys", sound, plugin.nombre);
    } catch (e) {
      notify(e.message);
    }
  }
  async function microphone() {
    if (recorder.current?.state === "recording") {
      recorder.current.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      let r;
      try {
        r = new MediaRecorder(stream);
      } catch (e) {
        stream.getTracks().forEach((t) => t.stop());
        throw e;
      }
      recorder.current = r;
      const chunks = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = async () => {
        clearTimeout(micTimer.current);
        stream.getTracks().forEach((t) => t.stop());
        if (!alive.current) return;
        setMic(false);
        await importSound(
          await new Blob(chunks).arrayBuffer(),
          "Toma de micrófono",
        );
      };
      r.start();
      setMic(true);
      notify("Grabando micrófono · pulsa MIC para terminar");
      micTimer.current = setTimeout(() => {
        if (r.state === "recording") r.stop();
      }, 29000);
    } catch {
      notify("No se pudo abrir el micrófono. Revisa el permiso de audio.");
    }
  }
  async function connectMidi() {
    if (!navigator.requestMIDIAccess) {
      notify(
        "Este navegador no ofrece entrada MIDI. Usa el teclado del ordenador.",
      );
      return;
    }
    try {
      const access = await navigator.requestMIDIAccess();
      if (!alive.current) return;
      midiRef.current = access;
      const bind = () => {
        for (const input of access.inputs.values())
          input.onmidimessage = (e) => {
            const [cmd, pitch, vel] = e.data;
            if ((cmd & 240) === 144 && vel)
              trigger(note(0, pitch, 1, vel / 127));
          };
        setMidi(access.inputs.size > 0);
        notify(access.inputs.size + " entradas MIDI disponibles");
      };
      access.onstatechange = bind;
      bind();
    } catch {
      notify("Acceso MIDI denegado. Revisa los permisos del navegador.");
    }
  }
  async function renderWav() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    notify("Renderizando WAV…");
    try {
      const blob = await wav(doc, { ...current.current.opts, click: false });
      download(blob, doc.name + ".wav");
      notify("WAV exportado");
    } catch {
      notify("No se pudo exportar el WAV.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const actions = useRef(null);
  actions.current = { play, stop, save, history, trigger, open };
  useEffect(() => {
    const down = (e) => {
      if (document.querySelector(".live-presets")) return;
      const input = e.target.closest(
          "input,select,textarea,[contenteditable=true]",
        ),
        a = actions.current;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        a.save();
        return;
      }
      if (input || e.altKey) return;
      if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() === "z") {
          e.preventDefault();
          e.shiftKey ? a.history("redo", "undo") : a.history("undo", "redo");
        }
        return;
      }
      if (e.repeat) return;
      if (e.key === "Escape") {
        setCloudOpen(false);
        a.open(null);
        return;
      }
      if (/^F[5-9]$/.test(e.key)) {
        e.preventDefault();
        a.open(
          { F5: null, F6: "rack", F7: "piano", F8: "channel", F9: "mixer" }[
            e.key
          ],
        );
        return;
      }
      if (e.code === "Space" && !e.target.closest("button,summary")) {
        e.preventDefault();
        current.current.playing
          ? a.stop(current.current.pos)
          : a.play(current.current.pos);
      }
      if (e.key.length === 1 && keymap.includes(e.key.toLowerCase()))
        a.trigger(note(0, 60 + keymap.indexOf(e.key.toLowerCase())));
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);
  const fileMenu = [
    [
      "Recuperar borrador",
      () => {
        const draft = loadDraft();
        if (draft) replace(draft);
        else notify("No hay un borrador en este navegador.");
      },
    ],
    [
      "Nuevo proyecto",
      () => replace({ doc: newSession(false), id: uid(), revision: 0 }),
    ],
    [
      "Abrir desde Supabase",
      () => {
        setCloudOpen(true);
        cloud();
      },
    ],
    ["Guardar en Supabase", () => save(), busy],
    ["Guardar como copia", () => save(true), busy],
    ["Ajustes del proyecto", () => open("project")],
    ["Importar proyecto o MIDI", () => file.current.click()],
    [
      "Descargar proyecto",
      async () => {
        try {
          download(
            new Blob([JSON.stringify(await portable(doc))], {
              type: "application/json",
            }),
            doc.name + ".studio.json",
          );
        } catch (e) {
          notify(e.message);
        }
      },
    ],
    ["Exportar WAV", renderWav, busy],
    ["Exportar MIDI", () => download(midiOut(doc), doc.name + ".mid")],
  ];
  function pointerDown(e) {
    if (big || e.target.closest("button")) return;
    const bounds = win.current.getBoundingClientRect(),
      parent = surface.current.getBoundingClientRect();
    drag.current = {
      sx: e.clientX,
      sy: e.clientY,
      dx: offset.current.x,
      dy: offset.current.y,
      bounds,
      parent,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function pointerMove(e) {
    const d = drag.current;
    if (!d) return;
    const x =
        d.dx +
        clamp(
          e.clientX - d.sx,
          d.parent.left - d.bounds.left,
          d.parent.right - d.bounds.right,
        ),
      y =
        d.dy +
        clamp(
          e.clientY - d.sy,
          d.parent.top - d.bounds.top,
          d.parent.bottom - d.bounds.bottom,
        );
    offset.current = { x, y };
    win.current.style.translate = x + "px " + y + "px";
  }
  return (
    <div className="daw">
      <h1 className="sr-only" tabIndex="-1" data-focus-heading>
        RePiano STUDIO
      </h1>
      {live && <LivePresets onClose={() => setLive(false)} />}
      <div className="ds-top">
        <button
          className="ds-preset-launch"
          onClick={() => {
            stop(pos);
            setLive(true);
          }}
        >
          <Icon name="layers" /> PRESETS
        </button>
        <div className="ds-menubar">
          <Menu name="Archivo" items={fileMenu} />
          <Menu
            name="Editar"
            items={[
              [
                "Deshacer",
                () => history("undo", "redo"),
                !hist.current.undo.length,
              ],
              [
                "Rehacer",
                () => history("redo", "undo"),
                !hist.current.redo.length,
              ],
              [
                "Eliminar canal",
                () => {
                  if (
                    window.confirm(
                      "¿Quitar el canal " + t.name + " y sus clips?",
                    )
                  )
                    change((d) => ({
                      ...d,
                      tracks: d.tracks.filter((tr) => tr.id !== t.id),
                    }));
                },
                !doc.tracks.length,
              ],
            ]}
          />
          <Menu
            name="Añadir"
            items={[
              ...voices.map((v) => [voiceNames[v], () => add(v)]),
              ["Importar muestra", () => sample.current.click()],
            ]}
          />
          <Menu
            name="Patrones"
            items={[
              ["Nuevo patrón", () => addPattern()],
              ["Duplicar patrón", () => addPattern(true)],
              ["Editar patrón", () => open("piano")],
              [
                "Renombrar patrón",
                () => {
                  const name = window
                    .prompt("Nombre del patrón", p.name)
                    ?.trim();
                  if (name) changePattern({ ...p, name: name.slice(0, 120) });
                },
              ],
              [
                "Eliminar patrón",
                () => {
                  if (window.confirm("¿Quitar este patrón y sus clips?"))
                    edit(t.id, (tr) => ({
                      ...tr,
                      patterns: tr.patterns.filter((a) => a.id !== p.id),
                      clips: tr.clips.filter((c) => c.pattern !== p.id),
                    }));
                },
                t.patterns.length === 1,
              ],
            ]}
          />
          <Menu
            name="Ver"
            items={[
              ["Arreglo", () => open(null)],
              ...Object.keys(titles)
                .filter((k) => !["help", "project"].includes(k))
                .map((k) => [titles[k], () => open(k)]),
              ["Biblioteca", () => setBrowser((v) => !v)],
              ["Selector de patrones", () => setPicker((v) => !v)],
            ]}
          />
          <Menu
            name="Opciones"
            items={[
              ["Ajustes del proyecto", () => open("project")],
              ["Conectar MIDI", connectMidi],
              ["Grabar micrófono", microphone],
            ]}
          />
          <Menu
            name="Plantillas"
            items={Object.keys(presets).map((k) => [
              "Plantilla · " + k,
              () => replace({ id: uid(), revision: 0, doc: preset(k) }),
            ])}
          />
          <Menu
            name="Ayuda"
            items={[["Atajos y controles", () => open("help")]]}
          />
        </div>
        <div className="ds-transport">
          <button
            className={"ds-mode " + mode}
            onClick={switchMode}
            aria-label="Cambiar modo patrón o canción"
          >
            <b>Patrón</b>
            <b>Canción</b>
          </button>
          <Tool
            icon="play"
            label={playing ? "Pausar" : "Reproducir"}
            active={playing}
            onClick={() => (playing ? stop(pos) : play())}
          />
          <Tool icon="stop" label="Detener" onClick={() => stop()} />
          <button
            title="Grabar notas del teclado o MIDI"
            aria-label="Grabar notas"
            aria-pressed={rec}
            className={"ds-rec" + (rec ? " on" : "")}
            onClick={() => setRec((v) => !v)}
          >
            <Icon name="record" />
          </button>
        </div>
        <label className="ds-bpm">
          <input
            type="number"
            aria-label="Tempo BPM"
            min="40"
            max="300"
            step=".1"
            key={doc.bpm}
            defaultValue={doc.bpm}
            onBlur={(e) => {
              const bpm = clamp(Number(e.target.value) || 120, 40, 300);
              e.target.value = bpm;
              if (doc.bpm !== bpm) change((d) => ({ ...d, bpm }));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
          <small>BPM</small>
        </label>
        <div className="ds-tools">
          <Tool
            icon="metronome"
            label="Metrónomo"
            active={click}
            onClick={() => setClick((v) => !v)}
          />
          <Tool
            icon="loop"
            label="Repetir"
            active={loop}
            onClick={() => setLoop((v) => !v)}
          />
          <Tool
            icon="key"
            label="Conectar entrada MIDI"
            active={midi}
            onClick={connectMidi}
          />
        </div>
        <div className="ds-time" aria-label="Posición de reproducción">
          <small>B : B : S</small>
          {Math.floor(pos / 16) + 1}
          <b>:</b>
          {String(Math.floor((pos % 16) / 4) + 1).padStart(2, "0")}
          <b>:</b>
          {String((pos % 4) + 1).padStart(2, "0")}
        </div>
        <Scope player={player} />
        <div className="ds-tools">
          <Tool
            icon="undo"
            label="Deshacer"
            disabled={!hist.current.undo.length}
            onClick={() => history("undo", "redo")}
          />
          <Tool
            icon="redo"
            label="Rehacer"
            disabled={!hist.current.redo.length}
            onClick={() => history("redo", "undo")}
          />
          <Tool
            icon="save"
            label="Guardar proyecto en Supabase"
            disabled={busy}
            onClick={() => save()}
          />
          <Tool
            icon="load"
            label="Exportar audio WAV"
            disabled={busy}
            onClick={renderWav}
          />
        </div>
      </div>
      <div className="ds-toolbar">
        <button className="ds-title-box" onClick={() => open("project")}>
          <strong>{doc.name}</strong>
          <span>RePiano Studio</span>
        </button>
        <label className="ds-master">
          <Icon name="speaker" />
          <input
            aria-label="Volumen general"
            type="range"
            min="0"
            max="1"
            step=".01"
            value={doc.master}
            onChange={(e) => change((d) => ({ ...d, master: +e.target.value }))}
          />
        </label>
        <div className="ds-tools">
          <Tool
            icon="folder"
            label="Mostrar biblioteca"
            active={browser}
            onClick={() => setBrowser((v) => !v)}
          />
          <Tool
            icon="layers"
            label="Mostrar selector de patrones"
            active={picker}
            onClick={() => setPicker((v) => !v)}
          />
        </div>
        {doc.tracks.length > 0 && (
          <label className="ds-pattern">
            <Icon name="note" />
            <select
              aria-label="Patrón activo"
              value={p.id}
              onChange={(e) => setPid(e.target.value)}
            >
              {t.patterns.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <Tool
              icon="plus"
              label="Añadir patrón"
              onClick={() => addPattern()}
            />
          </label>
        )}
        <div className="ds-tools">
          {[
            ["list", "Arreglo", null],
            ["rack", "Secuenciador", "rack"],
            ["piano", "Editor de notas", "piano"],
            ["mix", "Mezclador", "mixer"],
            ["wave", "Automatización", "auto"],
            ["sliders", "Instrumento y efectos", "channel"],
          ].map(([ic, l, v]) => (
            <Tool
              key={ic}
              icon={ic}
              label={l}
              active={panel === v}
              onClick={() => open(panel === v ? null : v)}
            />
          ))}
        </div>
        <button className={"ds-mic" + (mic ? " lit" : "")} onClick={microphone}>
          {mic ? "Detener MIC" : "MIC"}
        </button>
        <div className="ds-fill" />
        <span className="ds-sign">
          RePiano <b>STUDIO</b>
        </span>
      </div>
      <div className="ds-work" ref={surface}>
        {browser && (
          <Browser
            doc={doc}
            t={t}
            select={select}
            open={open}
            add={add}
            toggleFx={toggleFx}
            cloud={cloud}
            loadRemote={loadRemote}
            remoteProjects={remote}
            notify={notify}
            renderNative={renderNative}
          />
        )}
        {picker && (
          <aside className="ds-picker">
            <div className="ds-caption">
              <Icon name="layers" />
              <strong>Patrones</strong>
            </div>
            <div>
              {doc.tracks.flatMap((tr) =>
                tr.patterns.map((pat) => (
                  <button
                    key={tr.id + pat.id}
                    className={
                      tr.id === t.id && p.id === pat.id ? "current" : ""
                    }
                    style={{ "--tint": tr.color }}
                    onClick={() => select(tr.id, pat.id)}
                    onDoubleClick={() => {
                      select(tr.id, pat.id);
                      open("piano");
                    }}
                  >
                    <span>
                      <Icon name="piano" size={12} />
                      {pat.name}
                    </span>
                    <MiniNotes notes={pat.notes} steps={patternSteps(pat)} />
                  </button>
                )),
              )}
            </div>
          </aside>
        )}
        <Playlist
          importMidi={() => file.current.click()}
          importAudio={() => sample.current.click()}
          addTrack={() => add("Keys")}
          doc={doc}
          track={t}
          pattern={p}
          select={select}
          edit={edit}
          tool={tool}
          setTool={setTool}
          start={seek}
          position={pos}
          zoom={zoom}
          setZoom={setZoom}
          open={open}
          repeat={repeat}
          setRepeat={setRepeat}
        />
        {panel && (
          <section
            ref={win}
            className={"ds-window ds-window-" + panel + (big ? " max" : "")}
            aria-label={titles[panel]}
          >
            <div
              className="ds-caption ds-handle"
              onPointerDown={pointerDown}
              onPointerMove={pointerMove}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
            >
              <Icon name={icons[panel]} />
              <strong>{titles[panel]}</strong>
              <span>
                {["piano", "channel", "auto"].includes(panel)
                  ? t.name
                  : doc.name}
              </span>
              <div className="ds-fill" />
              <Tool
                icon="expand"
                label="Cambiar tamaño del editor"
                onClick={() => {
                  offset.current = { x: 0, y: 0 };
                  win.current.style.translate = "0px 0px";
                  setBig((v) => !v);
                }}
              />
              <Tool
                icon="close"
                label="Cerrar editor"
                onClick={() => open(null)}
              />
            </div>
            {panel === "piano" && (
              <PianoEditor
                key={p.id}
                t={t}
                p={p}
                change={changePattern}
                preview={trigger}
                position={pos}
                playing={playing}
              />
            )}
            {panel === "rack" && (
              <Rack
                doc={doc}
                track={t}
                pattern={p}
                edit={edit}
                position={pos}
                playing={playing}
                select={select}
                open={open}
              />
            )}
            {panel === "mixer" && (
              <Mixer
                doc={doc}
                track={t}
                edit={edit}
                select={select}
                player={player}
              />
            )}
            {panel === "channel" && (
              <Channel t={t} edit={edit} toggleFx={toggleFx} />
            )}
            {panel === "auto" && (
              <Automation
                doc={doc}
                t={t}
                edit={edit}
                param={param}
                setParam={setParam}
              />
            )}
            {panel === "project" && (
              <div className="ds-inspector">
                <label>
                  Proyecto
                  <input
                    key={id}
                    maxLength={120}
                    defaultValue={doc.name}
                    onBlur={(e) => {
                      const name = e.target.value.trim() || doc.name;
                      e.target.value = name;
                      change((d) => ({ ...d, name }));
                    }}
                  />
                </label>
                <label>
                  Compases
                  <input
                    type="number"
                    min={Math.max(
                      1,
                      ...doc.tracks.flatMap((tr) => [
                        ...tr.clips.map((c) => c.bar + c.bars),
                        ...Object.keys(automationLabels).flatMap((k) =>
                          pointsFor(tr, k).map((p) => p.bar + 1),
                        ),
                      ]),
                    )}
                    max={MAX_BARS}
                    defaultValue={doc.bars}
                    onBlur={(e) => {
                      const bars = clamp(
                        Math.round(+e.target.value),
                        +e.target.min,
                        MAX_BARS,
                      );
                      e.target.value = bars;
                      change((d) => ({ ...d, bars }));
                    }}
                  />
                </label>
                <label>
                  Swing
                  <input
                    type="range"
                    min="0"
                    max=".5"
                    step=".01"
                    value={doc.swing}
                    onChange={(e) =>
                      change((d) => ({ ...d, swing: +e.target.value }))
                    }
                  />
                  <output>{Math.round(doc.swing * 100)}%</output>
                </label>
                <button onClick={() => save()} disabled={busy}>
                  Guardar proyecto en Supabase
                </button>
              </div>
            )}
            {panel === "help" && (
              <div className="ds-help">
                {[
                  ["Espacio", "Reproducir o pausar"],
                  [
                    "F5 / F6 / F7 / F9",
                    "Arreglo, secuenciador, editor de notas y mezclador",
                  ],
                  [
                    "A W S E D F…",
                    "Tocar notas. Activa el botón rojo para grabarlas.",
                  ],
                  [
                    "Arreglo",
                    "Lápiz para colocar clips. Arrastra un clip para moverlo. Clic derecho o goma para borrarlo.",
                  ],
                  [
                    "Editor de notas",
                    "Pulsa la cuadrícula para añadir notas. Selecciona una para cambiar su duración o velocidad. Usa las flechas y Enter sobre la cuadrícula.",
                  ],
                  [
                    "Plugins",
                    "Los efectos internos procesan el audio. Detecta módulos locales y usa Renderizar para convertir un patrón o una muestra a audio con un AU o VST3.",
                  ],
                  [
                    "Archivo",
                    "El borrador se conserva en este navegador. Guarda en Supabase para abrirlo desde otro equipo.",
                  ],
                ].map(([a, b]) => (
                  <p key={a}>
                    <strong>{a}</strong>
                    {b}
                  </p>
                ))}
              </div>
            )}
          </section>
        )}
        {cloudOpen && (
          <section className="ds-cloud" aria-label="Abrir proyecto">
            <div className="ds-caption">
              <strong>Proyectos en Supabase</strong>
              <div className="ds-fill" />
              <Tool
                icon="close"
                label="Cerrar proyectos"
                onClick={() => setCloudOpen(false)}
              />
            </div>
            {remote === null ? (
              <button onClick={cloud}>Consultar proyectos</button>
            ) : remote.length ? (
              remote.map((r) => (
                <button key={r.id} onClick={() => loadRemote(r.id)}>
                  <Icon name="file" />
                  {r.nombre}
                  <small>r{r.revision}</small>
                </button>
              ))
            ) : (
              <p>Todavía no hay proyectos guardados.</p>
            )}
          </section>
        )}
      </div>
      <div className="ds-status">
        <b className={playing ? "live" : ""} />
        <span role="status">{msg}</span>
        <div className="ds-fill" />
        <span>
          {doc.tracks.length} canales · {doc.bars} compases
        </span>
      </div>
      <input
        ref={file}
        type="file"
        hidden
        accept=".json,.mid,.midi"
        onChange={(e) => {
          importFile(e.target.files[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={sample}
        type="file"
        hidden
        accept="audio/*"
        onChange={async (e) => {
          const f = e.target.files[0];
          e.target.value = "";
          if (f) {
            try {
              const source = snap.current.id;
              const asset = await importStem(f);
              if (alive.current && snap.current.id === source) {
                stop(pos);
                add("Keys", null, f.name, asset);
              }
            } catch (e) {
              notify(e.message || "No se pudo leer el audio.");
            }
          }
        }}
      />
    </div>
  );
}
