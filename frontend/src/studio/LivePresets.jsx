import { useEffect, useRef, useState } from "react";
import { request } from "../api.js";
import { noteName, uid } from "./session.js";
import {
  LiveKeyboard,
  effectRanges,
  liveKeys,
  liveOctaves,
  normalizeToneEffects,
  resizeLayers,
  resizeZone,
  sustainLevel,
  toneEffectGroups,
  usesLocalCompanion,
  validZones,
  zone,
  zoneColors,
} from "./live.js";
import { Icon } from "./Controls.jsx";
import LiveMidiSettings from "./LiveMidiSettings.jsx";
import { ActivityMeter, ControllerWheel, KnobFace, instrumentLabel, pianoKeys } from "./LiveInstrumentFeedback.jsx";
import { knobEffectValue, knobForMessage, knobNames, knobReading, loadShortcuts, matchesShortcut, midiLabel, midiMatches, midiMessage, normalizeKnobs, presetButtons, shortcutPreset, storeShortcut } from "./live-midi.js";
import { cachePreset, cachedPresets, duplicatePresetName, forgetPreset, lastPresetId, loadCachedPresets, presetDocument, presetDocuments, presetNameLimit, presetRoot as root, refreshPresets, rememberPreset, updatePresets } from "./live-library.js";
import { MidiMeter } from "./live-meter.js";
import "./live.css";

const instrumentName = (name) => name.replace(/^[^:]+:\s*/, "");
const needsCompanion = usesLocalCompanion();
const effectLabels = new Map(toneEffectGroups.flatMap(([, controls]) => controls.map(([id, label]) => [id, label])));

async function saveShortcutWithRetry(name, settings, attempt = 0) {
  try {
    return await storeShortcut(name, settings);
  } catch (error) {
    if (attempt >= 5) throw error;
    await new Promise((resolve) => setTimeout(resolve, Math.min(8000, 500 * 2 ** attempt)));
    return saveShortcutWithRetry(name, settings, attempt + 1);
  }
}

function paintLevel(meter, level) {
  if (!meter) return;
  const current = Number(meter.style.getPropertyValue("--signal"));
  const next = Math.min(1, level).toFixed(3);
  if (current === Number(next)) return;
  meter.dataset.active = String(Number(next) > current);
  meter.style.setProperty("--signal", next);
}

function ZoneMap({ zones, disabled, onResize }) {
  const drag = useRef(null);
  return (
    <div className="live-map" aria-label="Distribución de las zonas">
      {zones.map((z) => (
        <div className="live-map-row" key={z.channel} style={{ "--zone": zoneColors[z.channel % zoneColors.length] }}>
          <div className="live-map-track">
            <span className="live-map-note" style={{ "--start": (z.low / 128) * 100 + "%" }}>
              {z.channel + 1} · {noteName(z.low)} a {noteName(z.high)}
            </span>
            <div
              className="live-map-range"
              style={{
                "--start": (z.low / 128) * 100 + "%",
                "--width": ((z.high - z.low + 1) / 128) * 100 + "%",
              }}
            >
              {["low", "high"].map((edge) => (
                <button
                  key={edge}
                  type="button"
                  disabled={disabled}
                  role="slider"
                  data-edge={edge}
                  aria-label={`Zona ${z.channel + 1}, límite ${edge === "low" ? "inferior" : "superior"}`}
                  aria-valuemin={edge === "low" ? 0 : z.low}
                  aria-valuemax={edge === "low" ? z.high : 127}
                  aria-valuenow={z[edge]}
                  aria-valuetext={noteName(z[edge])}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || drag.current) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const track = e.currentTarget.closest(".live-map-track");
                    drag.current = { id: e.pointerId, x: e.clientX, pitch: z[edge], width: track.clientWidth };
                  }}
                  onPointerMove={(e) => {
                    const start = drag.current;
                    if (start?.id !== e.pointerId || !start.width) return;
                    const pitch = start.pitch + ((e.clientX - start.x) * 128) / start.width;
                    onResize(z, edge, resizeZone(z, edge, pitch));
                  }}
                  onLostPointerCapture={(e) => {
                    if (drag.current?.id === e.pointerId) drag.current = null;
                  }}
                  onKeyDown={(e) => {
                    const pitch = {
                      ArrowLeft: z[edge] - 1, ArrowDown: z[edge] - 1,
                      ArrowRight: z[edge] + 1, ArrowUp: z[edge] + 1,
                      Home: 0, End: 127,
                    }[e.key];
                    if (pitch === undefined) return;
                    e.preventDefault();
                    onResize(z, edge, resizeZone(z, edge, pitch));
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ToneEffects({ zone, enabled, bendAvailable, busy, onChange, onBend, onClose }) {
  const panel = useRef(null);
  const bendRange = zone.bendRange ?? 2;
  const values = normalizeToneEffects(zone.effects) || {};

  useEffect(() => {
    const popup = panel.current;
    popup.showModal();
    return () => popup.close();
  }, []);

  return (
    <dialog
      className="live-tone-panel"
      ref={panel}
      style={{ "--zone": zoneColors[zone.channel % zoneColors.length] }}
      id={'live-effects-' + zone.channel}
      aria-labelledby={'live-effects-title-' + zone.channel}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom)
          onClose();
      }}
    >
      <header className="live-tone-header">
        <div className="live-tone-title">
          <h4 id={'live-effects-title-' + zone.channel}>Tone Settings</h4>
          <span className="live-tone-badge" title={instrumentName(zone.plugin)}>Zona {zone.channel + 1} · {instrumentLabel(zone.plugin)}</span>
        </div>
        <div className="live-modal-actions">
          <button type="button" disabled={!enabled || busy || !Object.values(values).some(Boolean)} onClick={() => onChange({})}>
            <Icon name="undo" /> Reset
          </button>
          <button type="button" autoFocus aria-label="Close tone settings" onClick={onClose}><Icon name="close" /></button>
        </div>
      </header>
      {!enabled && <p className="live-hint">Connect or update the audio engine to apply effects.</p>}
      <fieldset className="live-bend-range" disabled={busy}>
        <legend>Pitch Bend</legend>
        <label>
          Alcance
          <input type="range" min="0" max="24" step="1" value={bendRange}
            style={{ "--level": 100 * bendRange / 24 + "%" }}
            aria-valuetext={bendRange > 0 ? "Más o menos " + bendRange + " semitonos" : "Desactivado"}
            onChange={(event) => onBend(+event.target.value)} />
          <output>{bendRange > 0 ? "±" + bendRange : 0} semitonos</output>
        </label>
        {!bendAvailable && <p className="live-hint">Actualiza el motor para aplicar este ajuste al tocar.</p>}
      </fieldset>
      <div className="live-tone-groups">
      {toneEffectGroups.map(([group, controls]) => (
        <fieldset key={group} disabled={!enabled || busy}>
          <legend>{group}</legend>
          <div className="live-faders">
            {controls.map(([id, label, [min, max], unit]) => {
              const value = values[id] ?? 0;
              const level = ((value - min) / (max - min)) * 100;
              const zero = (-min / (max - min)) * 100;
              const displayValue = unit === "s" ? Number((value / 1000).toFixed(3)) : value;
              return (
                <label className="live-fader" key={id}>
                  <span>{label}</span>
                  <span className="live-fader-track" style={{ "--from": Math.min(level, zero) + "%", "--to": Math.max(level, zero) + "%" }}>
                    <input
                      type="range"
                      aria-label={label}
                      aria-orientation="vertical"
                      aria-valuetext={unit ? displayValue + " " + unit : undefined}
                      min={min}
                      max={max}
                      step={unit === "s" ? 10 : 1}
                      value={value}
                      onChange={(event) => onChange({ [id]: +event.target.value })}
                    />
                  </span>
                  <output>{value > 0 && min < 0 ? "+" : ""}{displayValue}{unit && " " + unit}</output>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      </div>
    </dialog>
  );
}

export default function LivePresets({ onClose }) {
  const [zones, setZones] = useState(() => [zone()]);
  const [plugins, setPlugins] = useState([]),
    [library, setLibrary] = useState(cachedPresets);
  const [presetFilter, setPresetFilter] = useState("");
  const [name, setName] = useState("Mi teclado"),
    [saved, setSaved] = useState(null);
  const [editingName, setEditingName] = useState(false);
  const presetName = useRef(null);
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (editingName && !busy) {
      presetName.current?.focus();
      presetName.current?.select();
    }
  }, [editingName, busy]);
  const [waitingForMotor, setWaitingForMotor] = useState(false);
  const [scanning, setScanning] = useState(true);
  const [msg, setMsg] = useState(
      "Buscando instrumentos instalados…",
    ),
    [midi, setMidi] = useState("Conectar MIDI");
  const [filter, setFilter] = useState("");
  const [effectsZone, setEffectsZone] = useState(null);
  const [effectsAvailable, setEffectsAvailable] = useState(false);
  const [touch, setTouch] = useState(false);
  const [masterLevel, setMasterLevel] = useState(1);
  const [requestedPreset, setRequestedPreset] = useState(null);
  const [notice, setNotice] = useState("");
  const [liveControls, setLiveControls] = useState(false);
  const [midiConnected, setMidiConnected] = useState(false);
  const [midiPanel, setMidiPanel] = useState(null);
  const [learning, setLearning] = useState(null);
  const [learnMessage, setLearnMessage] = useState("");
  const [knobs, setKnobs] = useState({});
  const [shortcuts, setShortcuts] = useState({});
  const [shortcutReady, setShortcutReady] = useState(false);
  const [shortcutMessage, setShortcutMessage] = useState("Cargando atajos…");
  const shortcutSave = useRef(Promise.resolve());
  const knobsRef = useRef({}), shortcutsRef = useRef(shortcuts), knobPaint = useRef(null);
  const learned = useRef(null), pendingMidi = useRef(null), midiHandler = useRef(null);
  const banks = useRef(new Map()), midiPorts = useRef(new Map());
  const pitchWheel = useRef(null), pitchInput = useRef(null), controllerPaint = useRef(null);
  const meters = useRef(new Map()), masterMeter = useRef(null);
  const [meterActivity] = useState(() => new MidiMeter());
  const meterFrame = useRef(null), meterTimer = useRef(null);
  const meterRequest = useRef(null), meterUntil = useRef(0);
  const switching = useRef(false), nextPreset = useRef(null), selection = useRef(null);
  const activation = useRef(null);
  const restorePreset = useRef(lastPresetId());
  const prepared = useRef(new Set());
  const installedPlugins = useRef([]);
  const activePreset = useRef(null);
  const engine = useRef(null),
    access = useRef(null),
    guard = useRef(false),
    dirty = useRef(false),
    currentZones = useRef(zones);
  const pressMap = useRef(new Map()),
    piano = useRef(null),
    paint = useRef(null),
    dialog = useRef(null),
    closeButton = useRef(null);
  const report = (e) =>
    setNotice(
      e.status === 409
        ? "Hay una versión más reciente de este preset."
        : e.status === 413
          ? "El preset excede el tamaño permitido. Guarda menos instrumentos en una sola configuración."
          : e.name === "TimeoutError"
            ? "La operación de audio tardó demasiado. Puedes volver a seleccionar el preset."
            : e.message,
    );
  function highlightKeys() {
    if (paint.current !== null) return;
    paint.current = requestAnimationFrame(() => {
      paint.current = null;
      const held = new Set(pressMap.current.values());
      for (const key of piano.current?.children || []) {
        const pressed = String(held.has(Number(key.dataset.note)));
        if (key.dataset.held !== pressed) key.dataset.held = pressed;
      }
    });
  }
  function paintNativeMeters() {
    const board = engine.current, id = board?.id;
    if (!id || meterRequest.current || document.hidden) return;
    clearTimeout(meterTimer.current);
    meterTimer.current = null;
    const reading = board.meterLevels();
    meterRequest.current = reading;
    reading.then(({ zones, master, active }) => {
      if (id !== board.id || meterRequest.current !== reading) return;
      for (const [channel, meter] of meters.current) paintLevel(meter, zones[channel] ?? 0);
      paintLevel(masterMeter.current, master);
      if (active || performance.now() < meterUntil.current)
        meterTimer.current = setTimeout(paintNativeMeters, 30);
    }).catch(() => {}).finally(() => {
      if (meterRequest.current === reading) meterRequest.current = null;
    });
  }
  function paintMeters() {
    if (engine.current?.nativeMeters) {
      paintNativeMeters();
      return;
    }
    clearTimeout(meterTimer.current);
    meterTimer.current = null;
    if (meterFrame.current !== null) return;
    meterFrame.current = requestAnimationFrame((now) => {
      meterFrame.current = null;
      let energy = 0;
      let falling = false;
      for (const zone of currentZones.current) {
        const estimate = meterActivity.read(zone, now);
        paintLevel(meters.current.get(zone.channel), estimate.level);
        energy += estimate.level ** 2;
        falling ||= estimate.falling;
      }
      paintLevel(masterMeter.current, Math.sqrt(energy) * (engine.current?.masterLevel ?? 1));
      if (falling && !document.hidden) meterTimer.current = setTimeout(paintMeters, 24);
    });
  }
  function resetMeters() {
    meterActivity.clear();
    meterUntil.current = 0;
    for (const meter of meters.current.values()) paintLevel(meter, 0);
    paintLevel(masterMeter.current, 0);
    paintMeters();
  }
  function cleanKeys() {
    engine.current?.panic();
    paintControllers();
    pressMap.current.clear();
    resetMeters();
    highlightKeys();
  }
  function key(source, n, v, on) {
    if (activation.current) {
      activation.current.push(() => key(source, n, v, on));
      return;
    }
    const board = engine.current;
    if (!board?.id) return;
    if (on) {
      if (pressMap.current.has(source)) return;
      board.press(source, n, v);
      pressMap.current.set(source, n);
    } else {
      if (!pressMap.current.has(source)) return;
      board.release(source);
      pressMap.current.delete(source);
    }
    highlightKeys();
  }
  function sustain(source, on) {
    if (activation.current) {
      activation.current.push(() => sustain(source, on));
      return;
    }
    const board = engine.current;
    if (!board?.id) return;
    board.pedal(source, on);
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
        window.confirm("¿Cerrar el teclado y descartar los cambios pendientes de los presets?")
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
        : "No se encontraron instrumentos AU o VST3. Instálalos y actualiza la lista.",
    );
  }
  function showInventory(state) {
    const list = state.instrumentos;
    showPlugins(list);
    setScanning(state.buscando);
    if (state.error) setNotice(state.error);
    else if (!state.buscando) reportInventory(list);
  }
  function showPlugins(list) {
    const previous = installedPlugins.current;
    if (previous.length === list.length && previous.every((name, index) => name === list[index])) return;
    installedPlugins.current = list;
    prepared.current.clear();
    setPlugins(list);
  }
  useEffect(() => {
    let active = true;
    let retry, connecting = false, failures = 0, yielded = false;
    function schedule(delay = 0) {
      clearTimeout(retry);
      if (active && !document.hidden) retry = setTimeout(() => {
        retry = null;
        void connect();
      }, delay);
    }
    async function connect() {
      if (!active || connecting || board.id || document.hidden || (yielded && !document.hasFocus())) return;
      connecting = true;
      try {
        let list = await board.connect();
        if (!active || !board.id || document.hidden) {
          await board.detach();
          return;
        }
        const id = board.id;
        if (board.stagedPresets && currentZones.current.some((z) => z.plugin && !list.includes(z.plugin))) {
          let state = await board.inventory();
          while (active && id === board.id && !document.hidden && state.buscando
            && currentZones.current.some((z) => z.plugin && !state.instrumentos.includes(z.plugin))) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            if (active && id === board.id && !document.hidden) state = await board.inventory();
          }
          list = state.instrumentos;
        }
        if (!active || id !== board.id || document.hidden) return;
        const restored = currentZones.current.filter((z) => list.includes(z.plugin));
        if (restored.length) await board.configure(restored);
        if (!active || !board.id || document.hidden) return;
        board.zones = restored;
        failures = 0;
        yielded = false;
        setWaitingForMotor(false);
        showPlugins(list);
        setEffectsAvailable(board.wideEffects);
        setLiveControls(board.liveControls);
        prepared.current.clear();
        if (board.nativeMeters && !activePreset.current && !nextPreset.current && !dirty.current) {
          const recent = await board.recentPreset().catch(() => "");
          if (active && id === board.id && !nextPreset.current) restorePreset.current = recent || restorePreset.current;
        }
        if (!active || id !== board.id) return;
        setReady(true);
        setScanning(board.stagedPresets);
        if (!board.stagedPresets || list.length) reportInventory(list);
      } catch (error) {
        void board.detach();
        if (!active || document.hidden) return;
        if (failures >= 2) {
          setWaitingForMotor(true);
          report(error);
        }
        schedule(Math.min(5000, 500 * 2 ** Math.min(failures++, 4)));
      } finally {
        connecting = false;
        if (active && !board.id && !retry && !document.hidden && !yielded) schedule(350);
      }
    }
    const board = new LiveKeyboard((error) => {
      if (!active) return;
      yielded = error.status === 410;
      pressMap.current.clear();
      resetMeters();
      highlightKeys();
      paintControllers();
      setReady(false);
      schedule();
    }, (status, pitch, value) => {
      const zone = currentZones.current[status & 15];
      if (board.nativeMeters) {
        meterUntil.current = performance.now() + 180;
        paintNativeMeters();
      } else if (meterActivity.record(status, pitch, value, zone, performance.now())) paintMeters();
    });
    engine.current = board;
    schedule();
    let shortcutRetry, shortcutDelay = 1000;
    const loadMidiShortcuts = async () => {
      try {
        const settings = await loadShortcuts();
        if (!active) return;
        shortcutsRef.current = settings;
        setShortcuts(settings);
        setShortcutReady(true);
        setShortcutMessage("");
      } catch {
        if (!active) return;
        setShortcutMessage("Conectando los atajos con RePiano…");
        shortcutRetry = setTimeout(loadMidiShortcuts, shortcutDelay);
        shortcutDelay = Math.min(10000, shortcutDelay * 2);
      }
    };
    void loadMidiShortcuts();
    void loadCachedPresets().then((rows) => { if (active) setLibrary(rows); });
    refreshPresets()
      .then((rows) => {
        if (active) {
          setLibrary(rows);
        }
      })
      .catch((e) => {
        if (active) report(e);
      });
    const blur = () => {
      if (active) {
        for (const source of pressMap.current.keys())
          if (!source.startsWith("midi:")) {
            board.release(source);
            pressMap.current.delete(source);
          }
        sustain("space", false);
        highlightKeys();
      }
    };
    window.addEventListener("blur", blur);
    const leave = () => {
      cleanKeys();
      void board.detach();
      setReady(false);
    };
    const visibility = () => {
      if (!document.hidden) {
        schedule();
        paintMeters();
      }
    };
    const resume = () => schedule();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("pagehide", leave);
    return () => {
      active = false;
      clearTimeout(retry);
      clearTimeout(shortcutRetry);
      pressMap.current.clear();
      if (paint.current !== null) {
        cancelAnimationFrame(paint.current);
        paint.current = null;
      }
      meterActivity.clear();
      meterRequest.current = null;
      clearTimeout(meterTimer.current);
      if (meterFrame.current !== null) cancelAnimationFrame(meterFrame.current);
      meterTimer.current = meterFrame.current = null;
      window.removeEventListener("pagehide", leave);
      void board.close();
      if (knobPaint.current !== null) cancelAnimationFrame(knobPaint.current);
      knobPaint.current = null;
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, []);
  useEffect(() => {
    const board = engine.current, id = board?.id;
    if (!ready || !scanning || !board?.stagedPresets || !id) return;
    let timer, active = true;
    async function poll() {
      try {
        const state = await board.inventory();
        if (!active || id !== board.id) return;
        showInventory(state);
        if (state.buscando) timer = setTimeout(poll, 250);
      } catch (error) {
        if (active && id === board.id) {
          setScanning(false);
          report(error);
        }
      }
    }
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [ready, scanning]);
  useEffect(() => {
    const origin = document.activeElement;
    closeButton.current?.focus();
    return () => {
      origin?.focus?.();
      if (knobPaint.current !== null) cancelAnimationFrame(knobPaint.current);
      knobPaint.current = null;
      if (controllerPaint.current !== null) {
        cancelAnimationFrame(controllerPaint.current);
        controllerPaint.current = null;
      }
      if (access.current) {
        access.current.onstatechange = null;
        for (const input of midiPorts.current.values()) {
          input.onmidimessage = null;
          void input.close().catch(() => {});
        }
        midiPorts.current.clear();
        access.current = null;
      }
    };
  }, []);
  useEffect(() => {
    const handler = (e) => {
      const down = e.type === "keydown",
        k = e.key.toLowerCase(),
        source = "key:" + (e.code || k);
      if (!down) {
        if (pressMap.current.has(source)) {
          e.preventDefault();
          key(source, 0, 0, false);
        }
        if (e.code === "Space" && engine.current?.pedals.has("space")) {
          e.preventDefault();
          sustain("space", false);
        }
        return;
      }
      if (e.target.closest?.(".live-midi-panel")) return;
      if ((k === "tab" || k === "escape") && e.target.closest?.(".live-tone-panel")) return;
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
      const formInput = e.target.closest?.("input,select,textarea");
      if (e.metaKey || e.ctrlKey || e.altKey || (formInput && !formInput.matches(".live-fader input[type='range']")))
        return;
      if (e.repeat) return;
      const i = liveKeys.indexOf(k);
      if (k.length === 1 && i >= 0) {
        e.preventDefault();
        key(source, 60 + i, 90, true);
      }
      if (e.code === "Space" && !e.target.closest?.("button,summary,a")) {
        e.preventDefault();
        sustain("space", true);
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
    setBusy(true);
    setNotice("");
    setMsg(message);
    try {
      await fn();
    } catch (e) {
      report(e);
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  function apply(next, installed = installedPlugins.current) {
    currentZones.current = next;
    engine.current.zones = next.filter((z) => installed.includes(z.plugin));
    setZones(next);
    paintMeters();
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
    const board = engine.current;
    const next = { ...z, plugin, state: ";", effects: {} };
    const config = [next];
    const token = await board.stage(config, undefined, false);
    cleanKeys();
    await board.activate(token, config, false);
    apply(currentZones.current.map((v) => v.channel === z.channel ? next : v));
    setMsg(plugin ? "Instrumento listo para tocar." : "Zona sin instrumento.");
  }
  function update(z, values) {
    apply(currentZones.current.map((v) => (v.channel === z.channel ? { ...v, ...values } : v)));
  }
  function changeSustain(z, sustain) {
    const board = engine.current;
    update(z, { sustain });
    if (plugins.includes(z.plugin)) {
      board.send("sustain", z.channel, String(sustain)).catch(report);
    }
  }
  function changeEffects(z, values) {
    const base = currentZones.current.find((entry) => entry.channel === z.channel)?.effects;
    const effects = Object.keys(values).length ? { ...base, ...values } : {};
    update(z, { effects });
    const board = engine.current;
    if (plugins.includes(z.plugin) && board.wideEffects) {
      if (board.liveControls) board.knobs([[z.channel, effects]]).catch(report);
      else board.adjust("effects", z.channel, JSON.stringify(board.compatibleEffects(effects))).catch(report);
    }
  }
  function closeEffects() {
    setEffectsZone(null);
  }
  async function changeLayerCount(count) {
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
    apply(resizeLayers(zones, count));
    if (effectsZone >= count) setEffectsZone(null);
  }
  async function newPreset() {
    const board = engine.current;
    if (board.zones.length) {
      await board.configure([]);
      cleanKeys();
    }
    restorePreset.current = null;
    selection.current = null;
    activePreset.current = null;
    board.editorUsed = false;
    setSaved(null);
    setName("Nuevo preset");
    setEditingName(true);
    setEffectsZone(null);
    setKnobSettings({});
    stopLearning();
    apply([zone()]);
    dirty.current = false;
    setMsg("Elige un instrumento y guarda el nuevo preset.");
  }
  async function save(copy) {
    const board = engine.current;
    const needsSnapshot = board.editorUsed || currentZones.current.some(
      (z) => z.state === ";" && installedPlugins.current.includes(z.plugin),
    );
    const snapshots = needsSnapshot ? JSON.parse((await board.send("snapshot")).valor) : {};
    const next = currentZones.current.map((z) => ({
      ...z,
      state: snapshots[z.channel]
        ? JSON.stringify(snapshots[z.channel])
        : z.state,
    }));
    const id = copy || !saved ? uid() : saved.id;
    const title = copy ? duplicatePresetName(name, library) : name.trim();
    const documento = { version: 1, zones: next, knobs: normalizeKnobs(knobsRef.current, next, effectRanges) };
    const row = await request(root + "/" + id, {
      method: "PUT",
      body: {
        nombre: title,
        revision: copy ? 0 : saved?.revision || 0,
        documento,
      },
    });
    cachePreset(id, { ...row, documento });
    activePreset.current = row;
    setName(row.nombre);
    setEditingName(false);
    setSaved(row);
    selection.current = row.id;
    rememberPreset(row.id);
    if (board.nativeMeters) void board.recentPreset(row.id).catch(() => {});
    currentZones.current = next;
    setZones(next);
    setLibrary(updatePresets((prev) => [row, ...prev.filter((r) => r.id !== id)]));
    dirty.current = false;
    const paramsOnly = Object.values(snapshots).some(
      (state) => state.version === 2 && state.binary === null,
    );
    setMsg(
      paramsOnly
        ? "Preset guardado. Los instrumentos con estado muy grande conservaron sus parámetros."
        : copy ? "Preset duplicado." : "Preset guardado en Supabase.",
    );
    if (board.editorUsed) await board.send("saved");
  }
  async function deletePreset(preset) {
    await request(root + "/" + preset.id + "?revision=" + preset.revision, { method: "DELETE" });
    forgetPreset(preset.id);
    setLibrary(updatePresets((prev) => prev.filter((row) => row.id !== preset.id)));
    activePreset.current = null;
    setSaved(null);
    selection.current = null;
    if (lastPresetId() === preset.id) rememberPreset(null);
    dirty.current = true;
    setMsg("Preset eliminado. El sonido actual queda abierto como borrador.");
  }
  function playableZones(data, installed = plugins) {
    if (!validZones(data.documento?.zones)) throw Error("El preset contiene zonas no válidas.");
    return data.documento.zones.map((z) => ({
      ...z,
      sustain: sustainLevel(z.sustain),
      octave: z.octave ?? 0,
      bendRange: z.bendRange ?? 2,
      effects: normalizeToneEffects(z.effects),
      plugin:
        z.plugin && !installed.includes(z.plugin)
          ? installed.find(
              (p) => instrumentName(p) === instrumentName(z.plugin),
            ) || z.plugin
          : z.plugin,
    }));
  }
  function preparationKey(row, board) {
    return row.id + "/" + row.revision + (board.nativeMeters ? "" : "/" + board.masterLevel);
  }
  async function warmPreset(row) {
    const board = engine.current;
    if (!board?.id || !board.liveControls) return;
    const key = preparationKey(row, board);
    if (prepared.current.has(key)) return;
    const id = board.id;
    const data = await presetDocument(row);
    if (id !== board.id || prepared.current.has(key) || key !== preparationKey(row, board)) return;
    const installed = installedPlugins.current;
    const next = playableZones(data, installed);
    const available = next.filter((z) => installed.includes(z.plugin));
    if (!available.length || next.some((z) => z.plugin && !installed.includes(z.plugin))) return;
    prepared.current.add(key);
    if (prepared.current.size > 24) prepared.current.delete(prepared.current.values().next().value);
    try {
      const result = await board.prepare(available, key);
      if (result?.valor === "busy") {
        prepared.current.delete(key);
        return "busy";
      }
    } catch {
      prepared.current.delete(key);
    }
  }
  const presetPriority = () => {
    const recent = shortcutPreset(library, lastPresetId());
    const targets = presetButtons.map((name) => shortcutPreset(library, shortcuts[name]?.target));
    return [...new Set([recent, ...targets, ...library].filter(Boolean))].slice(0, 8);
  };
  useEffect(() => {
    for (const row of presetPriority()) void presetDocument(row).catch(() => {});
  }, [library, shortcuts]);
  useEffect(() => {
    if (!ready || !liveControls || !plugins.length || requestedPreset
      || library.some(({ id }) => id === restorePreset.current)) return;
    const batch = presetPriority().filter((row) => row.id !== saved?.id);
    let cancelled = false;
    (async () => {
      for (const row of batch) {
        if (cancelled) break;
        while (!cancelled && await warmPreset(row).catch(() => {}) === "busy") {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [ready, liveControls, library, plugins, saved?.id, shortcuts, requestedPreset, masterLevel]);

  async function load(row, wanted) {
    const board = engine.current;
    const cached = presetDocuments.get(row.id);
    const data = cached?.revision === row.revision ? cached : await presetDocument(row);
    if (!wanted()) return;
    let installed = installedPlugins.current;
    let next = playableZones(data, installed);
    while (scanning && board.stagedPresets && next.some((z) => z.plugin && !installed.includes(z.plugin))) {
      const state = await board.inventory();
      if (!wanted()) return;
      installed = state.instrumentos;
      next = playableZones(data, installed);
      if (!state.buscando || next.every((z) => !z.plugin || installed.includes(z.plugin))) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (!wanted()) return;
    }
    const available = next.filter((z) => installed.includes(z.plugin));
    const missing = next.filter((z) => z.plugin && !installed.includes(z.plugin));
    if (!available.length && missing.length) {
      throw Error("Falta instalar " + missing.map((z) => instrumentName(z.plugin)).join(", ") + ".");
    }
    const key = preparationKey({ ...row, revision: data.revision }, board);
    const token = await board.stage(available, wanted, true, !missing.length
      && (board.nativeMeters || prepared.current.has(key)) ? key : undefined);
    if (!wanted()) return;
    const events = [];
    if (!board.liveControls) cleanKeys();
    activation.current = events;
    const session = board.id;
    try {
      await board.activate(token, available);
      if (board.id !== session) return;
      board.held.clear();
      board.notes.clear();
      pressMap.current.clear();
      resetMeters();
      highlightKeys();
      if (row.revision !== data.revision) {
        setLibrary(updatePresets((prev) => prev.map((r) => r.id === row.id
          ? { ...r, revision: data.revision, nombre: data.nombre } : r)));
      }
      setKnobSettings(normalizeKnobs(data.documento.knobs, next, effectRanges));
      stopLearning();
      board.editorUsed = false;
      apply(next, installed);
      if (board.pedals.size) for (const z of available) board.midi(176 + z.channel, 64, 127);
      if (board.bend !== 8192) board.pitchBend(board.bend);
      setEffectsZone(null);
      setName(data.nombre);
      setEditingName(false);
      activePreset.current = { id: row.id, nombre: data.nombre, revision: data.revision };
      setSaved(activePreset.current);
      selection.current = row.id;
      rememberPreset(row.id);
      if (board.nativeMeters) void board.recentPreset(row.id).catch(() => {});
      dirty.current = false;
      if (missing.length) setNotice("Falta instalar " + missing.map((z) => instrumentName(z.plugin)).join(", ") + ".");
      setMsg(data.nombre + " activo.");
    } finally {
      activation.current = null;
      if (board.id === session) for (const play of events) play();
    }
  }
  function switchPreset(row) {
    if (!row || (guard.current && !switching.current)) return;
    restorePreset.current = null;
    nextPreset.current = row;
    setRequestedPreset(row.id);
    void applyRequestedPreset();
  }
  async function applyRequestedPreset() {
    const board = engine.current;
    if (!ready || !board?.id || guard.current || !nextPreset.current) return;
    const id = board.id;
    switching.current = true;
    try {
      await run("", async () => {
        while (nextPreset.current && id === board.id) {
          const intent = nextPreset.current;
          nextPreset.current = null;
          setNotice("");
          if (intent.id === selection.current && !dirty.current && !board.editorUsed) continue;
          try {
            await load(intent, () => id === board.id && !nextPreset.current);
            if (id !== board.id && !nextPreset.current && selection.current !== intent.id) nextPreset.current = intent;
          } catch (error) {
            if (id !== board.id && !nextPreset.current) nextPreset.current = intent;
            else if (!nextPreset.current) report(error);
          }
        }
      });
    } finally {
      switching.current = false;
      if (!nextPreset.current) setRequestedPreset(null);
    }
  }
  useEffect(() => {
    const last = library.find(({ id }) => id === restorePreset.current);
    if (ready && last && !nextPreset.current && !busy) switchPreset(last);
    else if (ready && !busy) void applyRequestedPreset();
  }, [ready, library, busy]);
  function movePitch(value) {
    if (activation.current) {
      activation.current.push(() => movePitch(value));
      return;
    }
    const board = engine.current;
    if (board?.id && board.bend !== value) board.pitchBend(value);
    paintControllers();
  }
  function changeMaster(value) {
    setMasterLevel(value);
    engine.current?.setMasterLevel(value)?.catch(report);
    paintMeters();
  }
  function paintControllers() {
    if (controllerPaint.current !== null) return;
    controllerPaint.current = requestAnimationFrame(() => {
      controllerPaint.current = null;
      const value = engine.current?.bend ?? 8192;
      const bend = value - 8192;
      const offset = bend / (bend > 0 ? 8191 : 8192);
      pitchWheel.current?.style.setProperty("--travel", 26 * offset + "px");
      if (pitchInput.current) {
        pitchInput.current.value = String(value);
        pitchInput.current.setAttribute("aria-valuetext", bend ? Math.round(100 * offset) + "%" : "Centro");
      }
    });
  }
  function setKnobSettings(settings) {
    knobsRef.current = settings;
    setKnobs(settings);
  }
  function moveKnob(name, raw) {
    if (activation.current) {
      activation.current.push(() => moveKnob(name, raw));
      return;
    }
    const knob = knobsRef.current[name];
    if (!knob?.effect || !knob.zones?.length || !engine.current?.liveControls || (guard.current && !switching.current)) return;
    const value = knobEffectValue(effectRanges.get(knob.effect), raw);
    const changes = [];
    const next = currentZones.current.map((z) => {
      if (!knob.zones.includes(z.channel) || !plugins.includes(z.plugin) || (z.effects?.[knob.effect] ?? 0) === value) return z;
      const effects = { ...z.effects, [knob.effect]: value };
      changes.push([z.channel, effects]);
      return { ...z, effects };
    });
    if (!changes.length) return;
    dirty.current = true;
    currentZones.current = next;
    engine.current.zones = next.filter((z) => plugins.includes(z.plugin));
    engine.current.knobs(changes).catch(report);
    if (knobPaint.current === null) knobPaint.current = requestAnimationFrame(() => {
      knobPaint.current = null;
      setZones(currentZones.current);
    });
  }
  function updateKnob(name, change) {
    const previous = knobsRef.current[name] ?? { zones: [], effect: "", binding: null };
    setKnobSettings({ ...knobsRef.current, [name]: { ...previous, ...change } });
    dirty.current = true;
    if ("effect" in change) {
      learned.current = change.effect ? { name, isKnob: true } : null;
      setLearning(learned.current?.name ?? null);
      setLearnMessage(change.effect ? "Gira " + name + " para usar su señal MIDI." : "");
    }
  }
  function startLearning(name, isKnob) {
    if (learned.current?.name === name && learned.current.isKnob === isKnob) {
      stopLearning();
      return;
    }
    learned.current = { name, isKnob };
    setLearning(name);
    setLearnMessage(isKnob ? "Gira la perilla MIDI que quieres vincular a " + name + "." : "Pulsa un control MIDI para vincularlo a " + name + ".");
  }
  function updateShortcut(name, change) {
    const next = { ...shortcutsRef.current, [name]: { ...shortcutsRef.current[name], ...change } };
    shortcutsRef.current = next;
    setShortcuts(next);
    stopLearning();
    setShortcutMessage("Guardando atajo…");
    const saving = shortcutSave.current.catch(() => {}).then(() => saveShortcutWithRetry(name, next[name]));
    shortcutSave.current = saving;
    saving.then(() => {
      if (shortcutsRef.current === next) setShortcutMessage("Atajo guardado en RePiano.");
    }, () => {
      if (shortcutsRef.current === next) setShortcutMessage("No se pudo guardar el atajo en RePiano. Vuelve a conectar y prueba otra vez.");
    });
  }
  function stopLearning(message = "") {
    learned.current = null;
    setLearning(null);
    setLearnMessage(message);
  }
  function handleMidi(input, data) {
    const [cmd, p, v] = data;
    const type = cmd & 240, prefix = "midi:" + input.id + "/" + (cmd & 15) + "/";
    if (type === 224) {
      movePitch((v << 7) | p);
      return;
    }
    if (type === 176 && (p === 64 || p === 67)) return sustain(prefix + p, v >= 64);
    if (type === 176 && (p === 120 || p === 123)) return cleanKeys();
    const message = midiMessage(input, data, banks.current);
    const waiting = learned.current;
    const wheel = message?.type === "cc" && message.number === 1;
    if (wheel && !waiting?.isKnob) {
      const knob = !waiting && knobForMessage(knobsRef.current, message);
      if (knob) moveKnob(knob, message.value);
      return;
    }
    if (waiting && message && (!waiting.isKnob || message.type === "cc")) {
      const { name, isKnob } = waiting;
      const mapped = knobForMessage(knobsRef.current, message);
      const matchesKnob = mapped && (!isKnob || mapped !== name) ? mapped : null;
      const matchesButton = !wheel && presetButtons.find((entry) => shortcutsRef.current[entry]?.target && (isKnob || entry !== name)
        && midiMatches(shortcutsRef.current[entry]?.binding, message, isKnob));
      if (matchesKnob || matchesButton) {
        setLearnMessage("Esa señal está asignada a " + (matchesKnob || matchesButton) + ". Usa otra señal.");
        return;
      }
      if (isKnob) {
        const { value, ...binding } = message;
        updateKnob(name, { binding });
        moveKnob(name, value);
        stopLearning(name + " · " + midiLabel(binding));
      } else {
        updateShortcut(name, { binding: message });
      }
      return;
    }
    if (message && (!waiting || waiting.isKnob)) {
      const assigned = presetButtons.find((name) => shortcutsRef.current[name]?.binding
        && matchesShortcut(name, shortcutsRef.current[name], message));
      const button = assigned ?? presetButtons.find((name) => matchesShortcut(name, shortcutsRef.current[name], message));
      if (button) {
        switchPreset(shortcutPreset(library, shortcutsRef.current[button].target));
        return;
      }
      const knob = knobForMessage(knobsRef.current, message);
      if (knob) moveKnob(knob, message.value);
    }
    if (type === 144 || type === 128) key(prefix + p, p, v, type === 144 && v > 0);
  }
  useEffect(() => { midiHandler.current = handleMidi; });
  async function connectMidi() {
    if (access.current) return access.current.onstatechange?.();
    if (!navigator.requestMIDIAccess)
      throw Error(
        "Para conectar un teclado MIDI, abre el estudio en Chrome o Edge.",
      );
    const board = engine.current;
    let a;
    try {
      pendingMidi.current ??= navigator.requestMIDIAccess();
      a = await pendingMidi.current;
    } catch (error) {
      if (error.name === "NotAllowedError") throw Error("Permite el acceso MIDI en el navegador y vuelve a conectar.");
      throw error;
    } finally {
      pendingMidi.current = null;
    }
    if (board?.closed || board !== engine.current || access.current) return;
    access.current = a;
    const opening = new Map();
    let generation = 0;
    const bind = async () => {
      const run = ++generation;
      const inputs = [...a.inputs.values()].filter((input) => input.state === "connected");
      const next = new Map(inputs.map((input) => [input.id, input]));
      for (const [id, old] of midiPorts.current) {
        if (next.get(id) === old) continue;
        opening.delete(old);
        old.onmidimessage = null;
        const prefix = "midi:" + id + "/";
        for (const source of pressMap.current.keys()) if (source.startsWith(prefix)) key(source, 0, 0, false);
        for (const source of engine.current?.pedals || []) if (source.startsWith(prefix)) sustain(source, false);
        for (const port of banks.current.keys()) if (port.startsWith(id + "/")) banks.current.delete(port);
        engine.current?.pitchBend(8192);
        paintControllers();
      }
      midiPorts.current = next;
      for (const input of inputs) {
        if (!input.onmidimessage) input.onmidimessage = ({ data }) => midiHandler.current?.(input, data);
      }
      const opened = await Promise.all(inputs.map((input) => {
        if (input.connection === "open") return input;
        if (!opening.has(input)) {
          opening.set(input, input.open().then(() => input, () => null)
            .finally(() => opening.delete(input)));
        }
        return opening.get(input);
      }));
      if (generation !== run || access.current !== a) return;
      const names = opened.filter(Boolean).map((input) => input.name || input.id);
      setMidiConnected(Boolean(names.length));
      setMidi(names.length ? names.join(", ") : inputs.length ? "Reintentar conexión MIDI" : "Esperando teclado MIDI");
    };
    a.onstatechange = bind;
    await bind();
  }
  useEffect(() => {
    void connectMidi().catch(() => setMidi("Conectar MIDI"));
  }, []);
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
        <span className="live-host" data-ready={ready} aria-live="polite">
          {waitingForMotor ? "Esperando el motor"
            : plugins.length || (ready && !scanning) ? `${plugins.length} VST3/AU`
            : "Detectando instrumentos…"}
        </span>
        <button className="live-midi-status" type="button" data-connected={midiConnected} title={midi}
          onClick={() => connectMidi().catch(report)}>
          {midiConnected ? "MIDI Conectado" : midi}
        </button>
        {ready && (
          <button type="button" aria-label="Actualizar instrumentos" title="Actualizar instrumentos"
            disabled={scanning || Boolean(busy)}
            onClick={() => {
              const board = engine.current;
              if (board.stagedPresets) {
                void board.inventory(true).then(showInventory).catch(report);
                return;
              }
              void run("Revisando instrumentos instalados…", async () => {
                const { valor } = await board.send("rescan");
                const list = JSON.parse(valor);
                setPlugins(list);
                reportInventory(list);
              });
            }}>
            <Icon name="loop" />
          </button>
        )}
        <button ref={closeButton} onClick={close}><span aria-hidden="true">‹</span> Volver al estudio</button>
      </header>
      <div className="live-body">
        <aside className="live-library">
          <div className="live-library-title">
            <Icon name="folder" size={18} />
            <h3>Mis presets</h3>
            <span className="live-library-count">{library.length}</span>
          </div>
          <label className="live-search live-preset-search">
            <Icon name="search" />
            <input type="search" aria-label="Buscar preset" placeholder="Buscar preset…"
              value={presetFilter} onChange={(e) => setPresetFilter(e.target.value)} />
          </label>
          <div className="live-library-list">
            {visiblePresets.length ? (
              visiblePresets.map((row) => {
                const namesakes = library.filter((preset) => preset.nombre === row.nombre);
                const label = namesakes.length > 1
                  ? row.nombre + " (" + (namesakes.indexOf(row) + 1) + ")"
                  : row.nombre;
                return (
                <button
                  className={row.id === saved?.id ? "current" : ""}
                  aria-pressed={row.id === saved?.id}
                  aria-busy={row.id === requestedPreset && row.id !== saved?.id}
                  disabled={busy && !switching.current}
                  key={row.id}
                  onPointerEnter={() => void warmPreset(row).catch(() => {})}
                  onFocus={() => void warmPreset(row).catch(() => {})}
                  onClick={() => switchPreset(row)}
                >
                  <span className="live-preset-mark" aria-hidden="true">{label.charAt(0).toUpperCase()}</span>
                  <span className="live-preset-label">{label}</span>
                  {row.id === requestedPreset && row.id !== saved?.id && <span className="live-layer-badge" aria-live="polite">Cargando…</span>}
                  {row.id === saved?.id && <span className="live-layer-badge">{zones.length} {zones.length === 1 ? "capa" : "capas"}</span>}
                </button>
                );
              })
            ) : (
              <p>
                {library.length
                  ? "Sin resultados."
                  : "Aún no tienes presets guardados."}
              </p>
            )}
          </div>
          <div className="live-library-footer">
            <button type="button" aria-haspopup="dialog" aria-expanded={midiPanel === "shortcuts"}
              onClick={() => setMidiPanel("shortcuts")}>
              <Icon name="key" /> Atajos MIDI
            </button>
          </div>
        </aside>
        <div className="live-main" role="region" aria-label="Editor de presets">
          <div className="live-main-inner">
            <div className="live-actions">
              <div className="live-preset-heading">
                <input ref={presetName} className="live-preset-name" aria-label="Nombre del preset"
                  value={name} maxLength={presetNameLimit} readOnly={!editingName} disabled={Boolean(busy)}
                  onBlur={() => setEditingName(false)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || !editingName) return;
                    e.preventDefault();
                    e.currentTarget.blur();
                  }}
                  onChange={(e) => {
                    setName(e.target.value);
                    dirty.current = true;
                  }} />
                <p>{saved ? "Preset activo" : "Preset sin guardar"} · {zones.length} {zones.length === 1 ? "capa" : "capas"} · {zones.filter((z) => z.plugin).length} instrumentos</p>
              </div>
              <div className="live-preset-actions" role="group" aria-label="Acciones del preset">
                <button type="button" className="live-preset-icon" title="Crear nuevo preset" aria-label="Crear nuevo preset"
                  disabled={!ready || Boolean(busy)} onClick={() => run("Abriendo nuevo preset…", newPreset)}>
                  <Icon name="filePlus" size={19} />
                </button>
                <button type="button" className="live-preset-icon" title="Editar nombre del preset" aria-label="Editar nombre del preset"
                  disabled={Boolean(busy)} onClick={() => setEditingName(true)}>
                  <Icon name="pen" size={19} />
                </button>
                <button type="button" className="live-preset-icon" title="Guardar preset" aria-label="Guardar preset"
                  disabled={!ready || Boolean(busy) || !name.trim() || !zones.some((z) => z.plugin)}
                  onClick={() => run("Guardando preset…", () => save(false))}>
                  <Icon name="save" size={19} />
                </button>
                <button type="button" className="live-preset-icon" title="Duplicar preset" aria-label="Duplicar preset"
                  disabled={!saved || Boolean(busy) || !ready || !name.trim()}
                  onClick={() => run("Duplicando preset…", () => save(true))}>
                  <Icon name="copy" size={19} />
                </button>
                <button type="button" className="live-preset-icon" title="Eliminar preset" aria-label="Eliminar preset"
                  disabled={!saved || Boolean(busy)} onClick={() => {
                    if (window.confirm("¿Eliminar el preset «" + saved.nombre + "»?"))
                      run("Eliminando preset…", () => deletePreset(saved));
                  }}>
                  <Icon name="trash" size={19} />
                </button>
                <button type="button" className="live-preset-icon" title="Knobs" aria-label="Knobs"
                  aria-haspopup="dialog" aria-expanded={midiPanel === "knobs"} onClick={() => setMidiPanel("knobs")}>
                  <Icon name="mix" size={19} />
                </button>
                <select aria-label="Capas" value={zones.length} disabled={!ready || Boolean(busy)}
                  onChange={(e) => run("Aplicando capas…", () => changeLayerCount(+e.target.value))}>
                  {Array.from({ length: 16 }, (_, i) => (
                    <option key={i} value={i + 1}>Capas: {i + 1} {i ? "capas" : "capa"}</option>
                  ))}
                </select>
              </div>
            </div>
            {notice && <p className="live-preset-notice" role="alert">{notice}</p>}
            {needsCompanion && ((!ready && waitingForMotor) || (ready && !liveControls)) && (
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
                  <a href="/api/studio/motor-local.zip" download>
                    {ready ? "Descargar actualización del motor" : "Descargar motor local"}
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
              <h3>Zonas del teclado</h3>
              <ZoneMap
                zones={zones}
                disabled={Boolean(busy)}
                onResize={(z, edge, pitch) => {
                  if (pitch !== z[edge]) update(z, { [edge]: pitch });
                }}
              />
            </section>
            <label className="live-search live-filter">
              <Icon name="search" />
              <input type="search" aria-label="Buscar instrumento"
                value={filter} placeholder="Buscar instrumento (nombre, fabricante o formato)…"
                onChange={(e) => setFilter(e.target.value)} />
            </label>
            <div className="live-zone-grid">
              {zones.map((z) => (
                <div
                  className="live-zone"
                  style={{ "--zone": zoneColors[z.channel % zoneColors.length] }}
                  key={z.channel}
                >
                  <b className="live-zone-badge">Zona {z.channel + 1}</b>
                  <ActivityMeter meterRef={(node) => {
                    if (node) meters.current.set(z.channel, node);
                    else meters.current.delete(z.channel);
                  }} />
                  <div className="live-zone-head">
                    <label>
                      <span className="sr-only">Instrumento de la zona {z.channel + 1}</span>
                      <select
                        disabled={!ready || Boolean(busy)}
                        value={z.plugin}
                        title={instrumentName(z.plugin)}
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
                            {instrumentLabel(p)} ·{" "}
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
                    <button
                      className="live-tone-toggle"
                      type="button"
                      disabled={!z.plugin || Boolean(busy)}
                      aria-label={'Ajustes de la zona ' + (z.channel + 1)}
                      aria-haspopup="dialog"
                      aria-expanded={effectsZone === z.channel}
                      aria-controls={'live-effects-' + z.channel}
                      onClick={() => setEffectsZone(effectsZone === z.channel ? null : z.channel)}
                    >
                      <Icon name="sliders" /> Ajustes
                    </button>
                  </div>
                  {effectsZone === z.channel && (
                    <ToneEffects
                      zone={z}
                      enabled={ready && effectsAvailable && plugins.includes(z.plugin)}
                      busy={Boolean(busy)}
                      bendAvailable={liveControls}
                      onBend={(bendRange) => {
                        update(z, { bendRange });
                        if (plugins.includes(z.plugin)) {
                          const board = engine.current;
                          board.setBendRange(z.channel, bendRange).catch(report);
                          if (bendRange && board.bend !== 8192) board.pitchBend(board.bend);
                        }
                      }}
                      onChange={(values) => changeEffects(z, values)}
                      onClose={closeEffects}
                    />
                  )}
                  <div className="live-zone-controls">
                    <div className="live-octave">
                      <span>OCT</span>
                      <div className="live-stepper" role="group" aria-label={`Octava de la zona ${z.channel + 1}`}>
                        <button type="button" aria-label="Bajar octava"
                          disabled={Boolean(busy) || z.octave <= liveOctaves[0]}
                          onClick={() => update(z, { octave: z.octave - 1 })}><Icon name="minus" size={13} /></button>
                        <output>{z.octave > 0 ? "+" : ""}{z.octave}</output>
                        <button type="button" aria-label="Subir octava"
                          disabled={Boolean(busy) || z.octave >= liveOctaves.at(-1)}
                          onClick={() => update(z, { octave: z.octave + 1 })}><Icon name="plus" size={13} /></button>
                      </div>
                    </div>
                    <label className="live-volume">
                      Volumen <output>{Math.round(z.volume * 100)}%</output>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step=".01"
                        value={z.volume}
                        style={{ "--level": z.volume * 100 + "%" }}
                        disabled={Boolean(busy)}
                        onChange={(e) => {
                          const v = +e.target.value;
                          update(z, { volume: v });
                          if (plugins.includes(z.plugin))
                            engine.current
                              .setZoneLevel(z.channel, v)
                              .catch(report);
                        }}
                      />
                    </label>
                    <label className="live-sustain" title="3 deja una cola clara al soltar la tecla. 9 prolonga el sonido para frases y acordes amplios.">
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
            </div>
            <p className="live-hint">
              Con OCT −1, la misma tecla hace sonar esta capa una octava más grave.
            </p>
          </div>
        </div>
      </div>
      <section className="live-audition" aria-label="Probar sonidos" aria-describedby="live-key-help">
        <p id="live-key-help" className="sr-only">Toca en pantalla, conecta tu teclado MIDI o usa A W S E D F T G Y H U J K.</p>
        <div className="live-keybed">
          <div className="live-wheels">
            <ControllerWheel label="Pitch Bend" wheelRef={pitchWheel} inputRef={pitchInput}
              disabled={!ready || !liveControls} onPitch={movePitch} />
            <ControllerWheel label="Modulación" />
            <div className="live-master">
              <div className="live-master-strip">
                <input className="live-master-fader" aria-label="Volumen máster" aria-orientation="vertical"
                  aria-valuetext={Math.round(masterLevel * 100) + "%"} type="range"
                  min="0" max="1" step=".01" value={masterLevel} disabled={!ready || busy}
                  onChange={(event) => changeMaster(+event.target.value)} />
                <ActivityMeter master meterRef={masterMeter} />
              </div>
              <span className="live-vu-label">Máster <output>{Math.round(masterLevel * 100)}%</output></span>
            </div>
          </div>
          <div className="live-key-scroll">
            <div className="live-key-surface">
              <div className="live-piano" ref={piano}>
                {pianoKeys.map(({ note: n, black, position }) => (
                  <button
                    key={n}
                    aria-label={noteName(n)}
                    title={noteName(n)}
                    tabIndex={n === 60 ? 0 : -1}
                    data-black={black}
                    data-note={n}
                    data-held="false"
                    style={black ? { "--key-position": position } : undefined}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      key("touch" + e.pointerId, n, 90, true);
                    }}
                    onPointerUp={(e) => key("touch" + e.pointerId, n, 0, false)}
                    onPointerCancel={(e) => key("touch" + e.pointerId, n, 0, false)}
                    onLostPointerCapture={(e) =>
                      key("touch" + e.pointerId, n, 0, false)
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.repeat)
                        key("test" + n, n, 90, true);
                    }}
                    onKeyUp={(e) => {
                      if (e.key === "Enter") key("test" + n, n, 0, false);
                    }}
                    onBlur={() => key("test" + n, n, 0, false)}
                  >
                    {n === 21 || n % 12 === 0 ? noteName(n) : ""}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="live-dock-controls">
          <div className="live-foot">
            <button disabled={!ready} aria-pressed={touch}
              title="Activa la sensibilidad a la velocidad de tu teclado MIDI"
              onClick={() => {
                const next = !touch;
                engine.current.touch = next;
                setTouch(next);
              }}>
              <Icon name="pointer" /> Touch {touch ? "ON" : "OFF"}
            </button>
            <button disabled={!ready} onClick={cleanKeys}><Icon name="stop" /> Cortar sonido</button>
          </div>
          <div className="live-dock-knobs">
            {knobNames.map((key) => {
              const effect = knobs[key]?.effect;
              const label = effectLabels.get(effect);
              return (
                <button type="button" key={key} aria-haspopup="dialog" onClick={() => setMidiPanel("knobs")}>
                  <KnobFace active={Boolean(effect)} reading={knobReading(knobs[key], zones, effectRanges)} />
                  {key}: {label ?? "Sin efecto"}
                </button>
              );
            })}
          </div>
        </div>
      </section>
      {midiPanel && <LiveMidiSettings
        mode={midiPanel} knobs={knobs} shortcuts={shortcuts} zones={zones} library={library}
        shortcutReady={shortcutReady} shortcutMessage={shortcutMessage}
        learning={learning} message={learnMessage} connected={midiConnected}
        onKnob={updateKnob} onShortcut={updateShortcut} onLearn={startLearning}
        onClose={() => { stopLearning(); setMidiPanel(null); }}
      />}
      <p className="sr-only" role="status">{msg}</p>
    </section>
  );
}
