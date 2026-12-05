import { useEffect, useRef, useState } from "react";
import { request } from "../api.js";
import { noteName, uid } from "./session.js";
import {
  LiveKeyboard,
  liveKeys,
  splitZones,
  sustainLevel,
  usesLocalCompanion,
  validZones,
  zone,
  zoneColors,
} from "./live.js";
import { Icon } from "./Controls.jsx";
import "./live.css";

const pitches = Array.from({ length: 128 }, (_, n) => n);
const black = (n) => [1, 3, 6, 8, 10].includes(n % 12);
const instrumentName = (name) => name.replace(/^[^:]+:\s*/, "");
const root = "/api/studio/presets";
const needsCompanion = usesLocalCompanion();

export default function LivePresets({ onClose }) {
  const [zones, setZones] = useState(() => [zone()]);
  const [plugins, setPlugins] = useState([]),
    [library, setLibrary] = useState([]);
  const [presetFilter, setPresetFilter] = useState("");
  const [name, setName] = useState("Mi teclado"),
    [saved, setSaved] = useState(null);
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [msg, setMsg] = useState(
      needsCompanion
        ? "Conecta el motor de esta computadora para tocar."
        : "Buscando instrumentos instalados…",
    ),
    [midi, setMidi] = useState("Conectar MIDI");
  const [pedal, setPedal] = useState(false),
    [held, setHeld] = useState([]);
  const [filter, setFilter] = useState("");
  const engine = useRef(null),
    access = useRef(null),
    guard = useRef(false),
    dirty = useRef(false),
    documents = useRef(new Map());
  const pressMap = useRef(new Map()),
    dialog = useRef(null),
    closeButton = useRef(null);
  const report = (e) =>
    setMsg(
      e.status === 409
        ? "Otra pestaña está usando este teclado o guardó una versión más reciente."
        : e.status === 413
          ? "El preset excede el tamaño permitido. Guarda menos instrumentos en una sola configuración."
          : e.message,
    );
  function cleanKeys() {
    engine.current?.panic();
    pressMap.current.clear();
    setHeld([]);
    setPedal(false);
  }
  function key(source, n, v, on) {
    const board = engine.current;
    if (!board?.id || (on && guard.current)) return;
    if (on) {
      board.press(source, n, v);
      pressMap.current.set(source, n);
    } else {
      board.release(source);
      pressMap.current.delete(source);
    }
    setHeld([...pressMap.current.values()]);
  }
  function sustain(source, on) {
    engine.current?.pedal(source, on);
    setPedal(Boolean(engine.current?.pedals.size));
  }
  async function hasEdits() {
    const board = engine.current;
    return (
      dirty.current ||
      (board?.id &&
        board.editorUsed &&
        (await board.send("edited")).valor === "true")
    );
  }
  async function close() {
    if (guard.current) return;
    try {
      if (
        !(await hasEdits()) ||
        window.confirm("¿Cerrar el teclado sin guardar los últimos cambios?")
      ) {
        onClose();
      }
    } catch (e) {
      report(e);
      if (
        window.confirm(
          "No se pudo comprobar si el editor tiene cambios. ¿Cerrar el teclado?",
        )
      )
        onClose();
    }
  }
  function reportInventory(list) {
    setMsg(
      list.length
        ? `${list.length} instrumentos AU o VST3 disponibles en este equipo.`
        : "No se encontraron instrumentos AU o VST3. Instálalos y vuelve a detectar.",
    );
  }
  async function connectMotor(board = engine.current, restore = zones) {
    if (!board || board.closed || board.connecting || board.id) return;
    board.connecting = true;
    setConnecting(true);
    setMsg("Buscando instrumentos instalados…");
    try {
      const list = await board.connect();
      if (board.closed) return;
      const restored = restore.filter((z) => list.includes(z.plugin));
      if (restored.length) await board.configure(restored);
      if (board.closed) return;
      board.zones = restored;
      setPlugins(list);
      setReady(true);
      reportInventory(list);
    } catch (e) {
      if (!board.closed) {
        await board.disconnect();
        clearInterval(board.timer);
        board.id = null;
        report(e);
      }
    } finally {
      board.connecting = false;
      if (!board.closed) setConnecting(false);
    }
  }
  useEffect(() => {
    let active = true;
    const board = new LiveKeyboard((e) => {
      if (!active) return;
      if (e.status === 410) {
        setReady(false);
        board.id = null;
        clearInterval(board.timer);
      }
      report(e);
    });
    engine.current = board;
    if (!needsCompanion)
      Promise.resolve().then(() => {
        if (active) void connectMotor(board);
      });
    request(root)
      .then((rows) => {
        if (active) setLibrary(rows);
      })
      .catch((e) => {
        if (active) report(e);
      });
    const blur = () => {
      if (active) {
        for (const source of pressMap.current.keys())
          if (source.startsWith("key") || source.startsWith("touch")) {
            board.release(source);
            pressMap.current.delete(source);
          }
        board.pedal("space", false);
        setPedal(Boolean(board.pedals.size));
        setHeld([...pressMap.current.values()]);
      }
    };
    window.addEventListener("blur", blur);
    const hide = () => {
      if (document.hidden) blur();
    };
    document.addEventListener("visibilitychange", hide);
    const leave = () => {
      void board.disconnect();
    };
    window.addEventListener("pagehide", leave);
    return () => {
      active = false;
      window.removeEventListener("pagehide", leave);
      void board.close();
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  useEffect(() => {
    const origin = document.activeElement;
    closeButton.current?.focus();
    return () => {
      origin?.focus?.();
      if (access.current) {
        access.current.onstatechange = null;
        for (const input of access.current.inputs.values())
          input.onmidimessage = null;
      }
    };
  }, []);
  useEffect(() => {
    const handler = (e) => {
      const down = e.type === "keydown",
        k = e.key.toLowerCase();
      if (down && k === "tab") {
        const items = [
          ...dialog.current.querySelectorAll(
            "button:not(:disabled),select:not(:disabled),input:not(:disabled),a[href],summary",
          ),
        ].filter((el) => el.tabIndex >= 0 && el.offsetParent);
        if (
          (e.shiftKey && document.activeElement === items[0]) ||
          (!e.shiftKey && document.activeElement === items.at(-1))
        ) {
          e.preventDefault();
          (e.shiftKey ? items.at(-1) : items[0])?.focus();
        }
        return;
      }
      if (k === "escape" && down) {
        e.preventDefault();
        close();
        return;
      }
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (down && e.target.closest("input,select,textarea"))
      )
        return;
      if (e.repeat) return;
      const i = liveKeys.indexOf(k);
      if (k.length === 1 && i >= 0) {
        e.preventDefault();
        key("key" + k, 60 + i, 90, down);
      }
      if (e.code === "Space" && !(e.target.closest("button,summary,a") && down)) {
        e.preventDefault();
        sustain("space", down);
      }
    };
    window.addEventListener("keydown", handler);
    window.addEventListener("keyup", handler);
    return () => {
      window.removeEventListener("keydown", handler);
      window.removeEventListener("keyup", handler);
    };
  });
  async function run(message, fn) {
    if (guard.current) return;
    guard.current = true;
    setBusy(message);
    try {
      await fn();
    } catch (e) {
      report(e);
    } finally {
      guard.current = false;
      setBusy("");
    }
  }
  function apply(next) {
    engine.current.zones = next.filter((z) => plugins.includes(z.plugin));
    setZones(next);
    dirty.current = true;
  }
  async function showEditor(z) {
    const board = engine.current;
    await board.send("open-editor", z.channel);
    board.editorUsed = true;
    setMsg(
      "Editor nativo abierto. Guarda el preset para conservar los cambios.",
    );
  }
  async function changePlugin(z, plugin) {
    if (
      engine.current.editorUsed &&
      (await engine.current.send("edited", z.channel, "zone")).valor ===
        "true" &&
      !window.confirm(
        "¿Cambiar el instrumento con cambios sin guardar en el editor?",
      )
    )
      return;
    cleanKeys();
    const next = { ...z, plugin, state: ";" };
    await engine.current.configure([next], false);
    apply(zones.map((v) => (v === z ? next : v)));
    setMsg(plugin ? "Instrumento listo para tocar." : "Zona sin instrumento.");
  }
  function update(z, values) {
    cleanKeys();
    apply(zones.map((v) => (v === z ? { ...v, ...values } : v)));
  }
  function changeSustain(z, sustain) {
    const board = engine.current;
    apply(zones.map((v) => (v === z ? { ...v, sustain } : v)));
    if (plugins.includes(z.plugin)) {
      board.send("sustain", z.channel, String(sustain)).catch(report);
      if (board.pedals.size) board.midi(176 + z.channel, 64, sustain ? 127 : 0);
    }
  }
  async function divide(count) {
    const removed = zones.slice(count).filter((z) => z.plugin);
    if (
      removed.length &&
      !window.confirm("¿Quitar las zonas que exceden la nueva división?")
    )
      return;
    cleanKeys();
    if (removed.length) {
      await engine.current.configure(
        removed.map((z) => ({ ...z, plugin: "", state: ";" })),
        false,
      );
    }
    apply(splitZones(zones, count));
  }
  function cacheDocument(id, data) {
    const cache = documents.current;
    cache.delete(id);
    cache.set(id, data);
    if (cache.size > 6) cache.delete(cache.keys().next().value);
  }
  async function save(copy) {
    const board = engine.current;
    const snapshots = JSON.parse((await board.send("snapshot")).valor);
    const next = zones.map((z) => ({
      ...z,
      state: snapshots[z.channel]
        ? JSON.stringify(snapshots[z.channel])
        : z.state,
    }));
    const id = copy || !saved ? uid() : saved.id;
    const documento = { version: 1, zones: next };
    const row = await request(root + "/" + id, {
      method: "PUT",
      body: {
        nombre: name.trim(),
        revision: copy ? 0 : saved?.revision || 0,
        documento,
      },
    });
    cacheDocument(id, { ...row, documento });
    setSaved(row);
    setZones(next);
    setLibrary((prev) => [row, ...prev.filter((r) => r.id !== id)]);
    dirty.current = false;
    const paramsOnly = Object.values(snapshots).some(
      (state) => state.version === 2 && state.binary === null,
    );
    setMsg(
      paramsOnly
        ? "Preset guardado. Los instrumentos con estado muy grande conservaron sus parámetros."
        : "Preset guardado en Supabase.",
    );
    if (board.editorUsed) await board.send("saved");
  }
  async function load(row) {
    if (
      (await hasEdits()) &&
      !window.confirm("¿Abrir este preset y descartar los cambios sin guardar?")
    )
      return;
    const cached = documents.current.get(row.id);
    const data =
      cached?.revision === row.revision
        ? cached
        : await request(root + "/" + row.id);
    if (!validZones(data.documento.zones))
      throw Error("El preset contiene zonas no válidas.");
    cacheDocument(row.id, data);
    if (row.revision !== data.revision) {
      setLibrary((prev) =>
        prev.map((r) =>
          r.id === row.id
            ? { ...r, revision: data.revision, nombre: data.nombre }
            : r,
        ),
      );
    }
    const next = data.documento.zones.map((z) => ({
      ...z,
      sustain: sustainLevel(z.sustain),
      plugin:
        z.plugin && !plugins.includes(z.plugin)
          ? plugins.find(
              (p) => instrumentName(p) === instrumentName(z.plugin),
            ) || z.plugin
          : z.plugin,
    }));
    const missing = next.filter((z) => z.plugin && !plugins.includes(z.plugin));
    const board = engine.current;
    cleanKeys();
    await board.configure(next.filter((z) => plugins.includes(z.plugin)));
    board.editorUsed = false;
    apply(next);
    setName(data.nombre);
    setSaved({ id: row.id, nombre: data.nombre, revision: data.revision });
    dirty.current = false;
    setMsg(
      missing.length
        ? "Falta instalar " +
            missing.map((z) => instrumentName(z.plugin)).join(", ") +
            "."
        : "Preset cargado. Teclado listo.",
    );
  }
  async function connectMidi() {
    if (!navigator.requestMIDIAccess)
      throw Error(
        "Para conectar un teclado MIDI, abre el estudio en Chrome o Edge.",
      );
    const a = await navigator.requestMIDIAccess();
    if (engine.current?.closed) return;
    access.current = a;
    const bind = () => {
      cleanKeys();
      const inputs = [...a.inputs.values()].filter(
        (i) => i.state === "connected",
      );
      for (const input of inputs)
        input.onmidimessage = ({ data: [cmd, p, v] }) => {
          const prefix = input.id + "/" + (cmd & 15) + "/",
            type = cmd & 240;
          if (type === 144 || type === 128)
            key(prefix + p, p, v, type === 144 && v > 0);
          if (type === 176 && (p === 64 || p === 67))
            sustain(prefix + p, v >= 64);
          if (type === 176 && (p === 120 || p === 123)) cleanKeys();
        };
      setMidi(
        inputs.length
          ? inputs.map((i) => i.name).join(", ")
          : "Esperando teclado MIDI",
      );
    };
    a.onstatechange = bind;
    bind();
  }
  const visible = plugins.filter((p) =>
    p.toLowerCase().includes(filter.toLowerCase()),
  );
  const visiblePresets = library.filter((row) =>
    row.nombre.toLowerCase().includes(presetFilter.trim().toLowerCase()),
  );
  return (
    <section
      className="live-presets"
      role="dialog"
      aria-modal="true"
      aria-label="Presets de teclado"
      ref={dialog}
    >
      <header className="live-head">
        <div>
          <h2>Presets de teclado</h2>
          <span className="live-host" data-ready={ready}>
            {ready
              ? `${plugins.length} instrumentos detectados`
              : "Motor local sin conectar"}
          </span>
        </div>
        <button ref={closeButton} onClick={close}>
          Volver al estudio
        </button>
      </header>
      <div className="live-body">
        <aside className="live-library">
          <div className="live-library-title">
            <Icon name="folder" />
            <h3>Mis presets</h3>
          </div>
          {!!library.length && (
            <input
              type="search"
              aria-label="Buscar preset"
              placeholder="Buscar preset"
              value={presetFilter}
              onChange={(e) => setPresetFilter(e.target.value)}
            />
          )}
          <div className="live-library-list">
            {visiblePresets.length ? (
              visiblePresets.map((row) => (
                <button
                  className={row.id === saved?.id ? "current" : ""}
                  aria-pressed={row.id === saved?.id}
                  disabled={!ready || Boolean(busy)}
                  key={row.id}
                  onClick={() => run("Cargando preset…", () => load(row))}
                >
                  <Icon name="layers" />
                  <span>{row.nombre}</span>
                </button>
              ))
            ) : (
              <p>
                {library.length
                  ? "Sin resultados."
                  : "Aún no tienes presets guardados."}
              </p>
            )}
          </div>
        </aside>
        <main className="live-main">
          <div className="live-main-inner">
            <div className="live-actions">
              <label>
                Nombre del preset
                <input
                  value={name}
                  maxLength={120}
                  disabled={Boolean(busy)}
                  onChange={(e) => {
                    setName(e.target.value);
                    dirty.current = true;
                  }}
                />
              </label>
              <button
                className="live-primary"
                disabled={
                  !ready ||
                  Boolean(busy) ||
                  !name.trim() ||
                  !zones.some((z) => z.plugin)
                }
                onClick={() => run("Guardando preset…", () => save(false))}
              >
                <Icon name="save" /> Guardar preset
              </button>
              {saved && (
                <button
                  disabled={Boolean(busy) || !ready || !name.trim()}
                  onClick={() => run("Guardando copia…", () => save(true))}
                >
                  Guardar copia
                </button>
              )}
            </div>
            {needsCompanion && !ready && (
              <section
                className="live-connection"
                aria-labelledby="local-engine-title"
              >
                <h3 id="local-engine-title">
                  Motor de audio de esta computadora
                </h3>
                <p>
                  El motor local detecta tus instrumentos y los reproduce en
                  este equipo.
                </p>
                <div className="live-foot">
                  <button
                    className="live-primary"
                    disabled={connecting}
                    onClick={() => void connectMotor()}
                  >
                    {connecting ? "Conectando…" : "Conectar motor local"}
                  </button>
                  <a href="/api/studio/motor-local.zip" download>
                    Descargar motor local
                  </a>
                </div>
                <details>
                  <summary>Instalar y abrir el motor</summary>
                  <p>
                    Extrae el ZIP. Con Python 3.12, ejecuta en la carpeta del
                    motor:
                  </p>
                  <code>
                    python3.12 motor_local.py --instalar {location.origin}
                  </code>
                  <p>
                    En Windows usa <code>py -3.12</code> al comienzo. Deja el
                    motor abierto y permite el acceso local cuando Chrome te lo
                    pida.
                  </p>
                </details>
              </section>
            )}
            <section className="live-board" aria-label="Zonas del teclado">
              <div className="live-section">
                <h3>Zonas del teclado</h3>
                <label>
                  Dividir en{" "}
                  <select
                    value={zones.length}
                    disabled={!ready || Boolean(busy)}
                    onChange={(e) =>
                      run("Aplicando división…", () => divide(+e.target.value))
                    }
                  >
                    {Array.from({ length: 16 }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1} {i ? "zonas" : "zona"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="live-map" aria-label="Distribución de las zonas">
                {zones.map((z) => (
                  <div
                    key={z.channel}
                    style={{
                      marginLeft: (z.low / 128) * 100 + "%",
                      width: ((z.high - z.low + 1) / 128) * 100 + "%",
                      background: zoneColors[z.channel % 6],
                    }}
                  >
                    {z.channel + 1}
                  </div>
                ))}
              </div>
              <label className="live-filter">
                Buscar instrumento
                <input
                  type="search"
                  value={filter}
                  placeholder="Nombre, fabricante o formato"
                  onChange={(e) => setFilter(e.target.value)}
                />
              </label>
              {zones.map((z) => (
                <div
                  className="live-zone"
                  style={{ "--zone": zoneColors[z.channel % 6] }}
                  key={z.channel}
                >
                  <div className="live-zone-head">
                    <b>Zona {z.channel + 1}</b>
                    <label>
                      Instrumento
                      <select
                        disabled={!ready || Boolean(busy)}
                        value={z.plugin}
                        onChange={(e) =>
                          run("Cargando instrumento…", () =>
                            changePlugin(z, e.target.value),
                          )
                        }
                      >
                        <option value="">Elegir instrumento</option>
                        {[
                          ...new Set([
                            ...(z.plugin ? [z.plugin] : []),
                            ...visible,
                          ]),
                        ].map((p) => (
                          <option key={p} value={p}>
                            {instrumentName(p)} ·{" "}
                            {p.startsWith("AUi:") ? "AU" : "VST3"}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      disabled={!plugins.includes(z.plugin) || Boolean(busy)}
                      title={"Abrir la ventana de " + instrumentName(z.plugin)}
                      onClick={() =>
                        run("Abriendo editor nativo…", () => showEditor(z))
                      }
                    >
                      <Icon name="expand" /> Abrir editor
                    </button>
                  </div>
                  <div className="live-zone-controls">
                    {["low", "high"].map((field, i) => (
                      <label key={field}>
                        {i ? "Hasta" : "Desde"}
                        <select
                          disabled={Boolean(busy)}
                          value={z[field]}
                          onChange={(e) =>
                            update(z, { [field]: +e.target.value })
                          }
                        >
                          {pitches
                            .filter((n) => (i ? n >= z.low : n <= z.high))
                            .map((n) => (
                              <option key={n} value={n}>
                                {noteName(n)}
                              </option>
                            ))}
                        </select>
                      </label>
                    ))}
                    <label>
                      Volumen <output>{Math.round(z.volume * 100)}%</output>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step=".01"
                        value={z.volume}
                        disabled={Boolean(busy)}
                        onChange={(e) => {
                          const v = +e.target.value;
                          apply(
                            zones.map((x) =>
                              x === z ? { ...x, volume: v } : x,
                            ),
                          );
                          if (plugins.includes(z.plugin))
                            engine.current
                              .send("level", z.channel, String(v))
                              .catch(report);
                        }}
                      />
                    </label>
                    <label title="0 desactiva el sustain. En 9 el sonido tarda más en apagarse.">
                      Sustain
                      <select
                        value={z.sustain}
                        disabled={Boolean(busy)}
                        onChange={(e) => changeSustain(z, +e.target.value)}
                      >
                        {Array.from({ length: 10 }, (_, level) => (
                          <option key={level} value={level}>
                            {level || "0 · Apagado"}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              ))}
              <p className="live-hint">
                Sustain de 0 a 9. Con el pedal activo, cuanto más alto el nivel,
                más tarda en apagarse la nota.
              </p>
            </section>
            <section className="live-audition" aria-label="Probar sonidos">
              <div className="live-section">
                <h3>Probar sonidos</h3>
                <button
                  onClick={() => connectMidi().catch(report)}
                  disabled={!ready}
                >
                  {midi}
                </button>
              </div>
              <p>
                Toca en pantalla, conecta tu teclado MIDI o usa A W S E D F T G
                Y H U J K.
              </p>
              <div className="live-key-scroll">
                <div className="live-piano">
                  {pitches.slice(21, 109).map((n) => (
                    <button
                      key={n}
                      aria-label={noteName(n)}
                      title={noteName(n)}
                      tabIndex={n === 60 ? 0 : -1}
                      data-black={black(n)}
                      data-held={held.includes(n)}
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        key("touch" + e.pointerId, n, 90, true);
                      }}
                      onLostPointerCapture={(e) =>
                        key("touch" + e.pointerId, n, 0, false)
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.repeat)
                          key("test", n, 90, true);
                      }}
                      onKeyUp={(e) => {
                        if (e.key === "Enter") key("test", n, 0, false);
                      }}
                    >
                      {n % 12 === 0 ? noteName(n) : ""}
                    </button>
                  ))}
                </div>
              </div>
              <div className="live-foot">
                <button
                  disabled={!ready}
                  aria-pressed={pedal}
                  onClick={() =>
                    sustain("button", !engine.current.pedals.has("button"))
                  }
                >
                  Pedal {pedal ? "activo" : "apagado"}
                </button>
                <button disabled={!ready} onClick={cleanKeys}>
                  Cortar sonido
                </button>
              </div>
            </section>
          </div>
        </main>
      </div>
      <footer className="live-status-bar">
        <p role="status" className="live-status">
          {busy || msg}
        </p>
        {(ready || !needsCompanion) && (
          <button
            disabled={connecting || Boolean(busy)}
            onClick={() => {
              if (!ready) return void connectMotor();
              void run("Revisando instrumentos instalados…", async () => {
                const { valor } = await engine.current.send("rescan");
                const list = JSON.parse(valor);
                setPlugins(list);
                reportInventory(list);
              });
            }}
          >
            Volver a detectar
          </button>
        )}
      </footer>
    </section>
  );
}
