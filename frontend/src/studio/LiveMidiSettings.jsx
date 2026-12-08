import { useEffect, useRef } from "react";
import { Icon } from "./Controls.jsx";
import { KnobFace, instrumentLabel } from "./LiveInstrumentFeedback.jsx";
import { knobControllers, knobNames, knobReading, midiLabel, presetButtons } from "./live-midi.js";
import { effectRanges, toneEffectGroups, zoneColors } from "./live.js";

const shortcutIcons = { TONE: "note", RHYTHM: "metronome", REGISTRATION: "layers", TEMPO: "clock" };

function messageBadge(binding, defaultProgram) {
  if (!binding) return defaultProgram ? "PC " + String(defaultProgram).padStart(2, "0") : "Sin asignar";
  if (binding.type === "pc") return "PC " + String(binding.number + 1).padStart(2, "0");
  if (binding.type === "cc") return "CC " + binding.number;
  if (binding.type === "note") return "Nota " + binding.number;
  return binding.number === 250 ? "Inicio MIDI" : "Parada MIDI";
}

export default function LiveMidiSettings({
  mode, knobs, shortcuts, shortcutReady, shortcutMessage, zones, library, learning, message, connected, onKnob, onShortcut, onLearn, onClose,
}) {
  const dialog = useRef(null);
  const close = useRef(null);
  useEffect(() => {
    const panel = dialog.current;
    const trigger = document.activeElement;
    panel.showModal();
    close.current?.focus();
    return () => {
      panel.close();
      trigger?.focus({ preventScroll: true });
    };
  }, []);

  const isKnob = mode === "knobs";
  return (
    <dialog className="live-tone-panel live-midi-panel" data-mode={mode} ref={dialog} id={"live-midi-" + mode}
      aria-labelledby="live-midi-title" aria-describedby="live-midi-help" onCancel={(event) => {
        event.preventDefault();
        onClose();
      }} onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) onClose();
      }}>
      <header className="live-tone-header">
        <div>
          <h3 id="live-midi-title"><Icon name={isKnob ? "mix" : "key"} /> {isKnob ? "Knobs" : "Atajos de presets"}</h3>
          <p id="live-midi-help">
            {isKnob
              ? "Elige un efecto y sus zonas. Guarda el preset para conservar las asignaciones y los valores de cada zona."
              : shortcutReady
                ? "Elige un preset y, si quieres vincular un control, pulsa Aprender MIDI. Los cambios se guardan en RePiano y se recuperan al abrir Studio."
                : shortcutMessage}
          </p>
        </div>
        <div className="live-modal-actions">
          <span className="live-midi-status" data-connected={connected}>{connected ? "MIDI Conectado" : "Sin conexión MIDI"}</span>
          <button type="button" ref={close} aria-label="Cerrar ajustes MIDI" onClick={onClose}><Icon name="close" /></button>
        </div>
      </header>
      <div className="live-midi-grid">
        {isKnob ? knobNames.map((name) => {
          const knob = knobs[name];
          const controller = knob?.binding?.number ?? knobControllers[name];
          return (
            <section className="live-midi-card" key={name} aria-labelledby={"live-knob-" + name}>
              <header className="live-midi-card-head">
                <h4 id={"live-knob-" + name}>{name}</h4>
                <span className="live-message-badge" title={knob?.binding ? midiLabel(knob.binding) : undefined}>
                  {controller === undefined ? "Sin CC asignado" : "CC " + controller}
                </span>
                <button type="button" aria-pressed={learning === name} aria-label={"MIDI Learn " + name}
                  onClick={() => onLearn(name, true)}><Icon name="piano" size={13} /> MIDI Learn</button>
              </header>
              <KnobFace active={Boolean(knob?.effect)} reading={knobReading(knob, zones, effectRanges)} detailed />
              <label>
                Efecto
                <select value={knob?.effect ?? ""} onChange={(event) => onKnob(name, { effect: event.target.value })}>
                  <option value="">Sin efecto</option>
                  {toneEffectGroups.map(([group, controls]) => (
                    <optgroup key={group} label={group}>
                      {controls.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              <div className="live-knob-zones" role="group" aria-label={"Zonas de " + name}>
                <span>Zonas</span>
                {zones.filter((zone) => zone.plugin).map(({ channel, plugin }) => {
                  const label = "Zona " + (channel + 1) + " · " + instrumentLabel(plugin);
                  return (
                    <label key={channel} style={{ "--zone": zoneColors[channel % zoneColors.length] }}>
                      <input type="checkbox" checked={knob?.zones?.includes(channel) ?? false} onChange={(event) => {
                        const selected = knob?.zones ?? [];
                        onKnob(name, { zones: event.target.checked ? [...selected, channel] : selected.filter((item) => item !== channel) });
                      }} />
                      <i aria-hidden="true" />
                      <span title={plugin}>{label}</span>
                    </label>
                  );
                })}
                {!zones.some((zone) => zone.plugin) && <span>Carga un instrumento para asignar una zona.</span>}
              </div>
            </section>
          );
        }) : presetButtons.map((name, index) => {
          const shortcut = shortcuts[name];
          const missing = shortcut?.target && !library.some(({ id }) => id === shortcut.target);
          return (
            <section className="live-midi-card" key={name} aria-labelledby={"live-shortcut-" + name}>
              <header className="live-midi-card-head">
                <h4 id={"live-shortcut-" + name}><Icon name={shortcutIcons[name]} /> {name}</h4>
                <span className="live-message-badge" data-assigned={Boolean(shortcut?.target)}
                  title={shortcut?.binding ? midiLabel(shortcut.binding) : undefined}>
                  {messageBadge(shortcut?.binding, shortcut?.target ? index + 1 : 0)}
                </span>
                <button type="button" disabled={!shortcutReady || !shortcut?.target} aria-pressed={learning === name}
                  aria-label={"Aprender MIDI " + name} onClick={() => onLearn(name, false)}>
                  <Icon name="piano" size={13} /> Aprender MIDI
                </button>
              </header>
              <label>
                Cambiar a
                <select aria-label={"Preset de " + name} data-assigned={Boolean(shortcut?.target && !missing)}
                  disabled={!shortcutReady} value={shortcut?.target ?? ""} onChange={(event) => onShortcut(name, { target: event.target.value })}>
                  <option value="">Desactivado</option>
                  {missing && <option value={shortcut.target}>Preset no disponible</option>}
                  {library.map(({ id, nombre }) => <option key={id} value={id}>{nombre}</option>)}
                </select>
              </label>
            </section>
          );
        })}
      </div>
      <footer className="live-midi-footer">
        <p className="live-learn-status" role="status">{message || (!isKnob && (shortcutMessage || "Pulsa Aprender MIDI y presiona un botón físico de tu controlador."))}</p>
        <button type="button" className="live-primary" onClick={onClose}>{isKnob ? "Aplicar" : "Listo"}</button>
      </footer>
    </dialog>
  );
}
