import { useRef, useState } from "react";
import { Icon, Tool, Scope } from "./Controls.jsx";
import {
  note,
  noteName,
  clamp,
  patternSteps,
  automationLabels,
  pointsFor,
  withPoints,
  voices,
  fxNames,
  voiceNames,
  effectNames,
} from "./session.js";

export function PianoEditor({
  t,
  p,
  change,
  preview,
  position,
  mode,
  playing,
}) {
  const [base, setBase] = useState(48),
    [length, setLength] = useState(1),
    [velocity, setVelocity] = useState(0.78),
    [sel, setSel] = useState(null);
  const steps = patternSteps(p),
    cell = 100 / steps,
    rows = 24,
    grid = useRef(null);
  function update(a) {
    change({ ...p, notes: a });
  }
  const chosen = p.notes.find((n) => n.s === sel?.s && n.p === sel?.p);
  function paint(s, pitch) {
    const inside = p.notes.find(
      (n) => n.p === pitch && s >= n.s && s < n.s + n.l,
    );
    if (inside) {
      setSel(inside);
      preview(inside);
      return;
    }
    const n = note(s, pitch, Math.min(length, steps - s), velocity);
    update([...p.notes, n]);
    setSel(n);
    preview(n);
  }
  function pos(e) {
    const rect = grid.current.getBoundingClientRect();
    return [
      clamp(
        Math.floor((steps * (e.clientX - rect.left)) / rect.width),
        0,
        steps - 1,
      ),
      base +
        rows -
        1 -
        clamp(
          Math.floor((rows * (e.clientY - rect.top)) / rect.height),
          0,
          rows - 1,
        ),
    ];
  }
  function modify(patch) {
    if (chosen) {
      const next = { ...chosen, ...patch };
      update(p.notes.map((n) => (n === chosen ? next : n)));
      setSel(next);
    }
  }
  function remove() {
    if (chosen) update(p.notes.filter((n) => n !== chosen));
    setSel(null);
  }
  const pitches = Array.from({ length: rows }, (_, i) => base + rows - 1 - i);
  return (
    <div className="ds-piano-editor" style={{ "--cell": cell + "%" }}>
      <div className="ds-subtools">
        <label>
          Patrón{" "}
          <select
            aria-label="Compases del patrón"
            value={steps / 16}
            onChange={(e) => {
              const length = +e.target.value * 16;
              change({
                ...p,
                steps: length,
                notes: p.notes.filter((n) => n.s < length),
              });
              setSel(null);
            }}
          >
            {[1, 2, 3, 4, 5, 6, 7, 8].map((b) => (
              <option
                key={b}
                value={b}
                disabled={p.notes.some((n) => n.s >= b * 16)}
              >
                {b}
              </option>
            ))}
          </select>
        </label>
        <Tool
          icon="minus"
          label="Bajar octava"
          disabled={base <= 0}
          onClick={() => setBase((v) => v - 12)}
        />
        <Tool
          icon="plus"
          label="Subir octava"
          disabled={base >= 96}
          onClick={() => setBase((v) => v + 12)}
        />
        <label>
          Largo{" "}
          <select
            aria-label="Duración de nota"
            value={chosen?.l ?? length}
            onChange={(e) => {
              setLength(+e.target.value);
              modify({
                l: Math.min(+e.target.value, steps - (chosen?.s || 0)),
              });
            }}
          >
            {[...new Set([0.5, 1, 2, 4, 8, 16, chosen?.l ?? length])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n}>{n}</option>
              ))}
          </select>
        </label>
        <label>
          Vel.{" "}
          <input
            type="range"
            aria-label="Velocidad de nota"
            min=".01"
            max="1"
            step=".01"
            value={chosen?.v ?? velocity}
            onChange={(e) => {
              setVelocity(+e.target.value);
              modify({ v: +e.target.value });
            }}
          />
        </label>
        <Tool
          icon="erase"
          label="Eliminar nota seleccionada"
          disabled={!chosen}
          onClick={remove}
        />
      </div>
      <div className="ds-roll-ruler">
        <b>4/4</b>
        {Array.from({ length: steps / 16 }, (_, i) => i + 1).map((i) => (
          <span key={i}>{i}</span>
        ))}
      </div>
      <div className="ds-roll-content">
        <div className="ds-keys">
          {pitches.map((pitch) => (
            <button
              key={pitch}
              className={[1, 3, 6, 8, 10].includes(pitch % 12) ? "black" : ""}
              aria-label={"Escuchar " + noteName(pitch)}
              onClick={() => preview(note(0, pitch))}
            >
              {pitch % 12 === 0 && noteName(pitch)}
            </button>
          ))}
        </div>
        <div
          ref={grid}
          className="ds-note-grid"
          role="group"
          aria-label="Editor de notas"
          tabIndex="0"
          onClick={(e) => {
            if (e.target === grid.current) {
              const [s, pitch] = pos(e);
              paint(s, pitch);
            }
          }}
          onKeyDown={(e) => {
            if (e.target !== grid.current) return;
            if (e.key === "Enter") {
              e.preventDefault();
              paint(sel?.s ?? 0, sel?.p ?? base + 12);
            }
            if (e.key === "Delete" || e.key === "Backspace") {
              e.preventDefault();
              remove();
            }
            if (e.key.startsWith("Arrow")) {
              e.preventDefault();
              setSel({
                s: clamp(
                  (sel?.s ?? 0) +
                    (e.key === "ArrowRight"
                      ? 1
                      : e.key === "ArrowLeft"
                        ? -1
                        : 0),
                  0,
                  steps - 1,
                ),
                p: clamp(
                  (sel?.p ?? base + 12) +
                    (e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0),
                  base,
                  base + rows - 1,
                ),
              });
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!chosen) return;
            const [s, pitch] = pos(e);
            modify({ s, p: pitch, l: Math.min(chosen.l, steps - s) });
          }}
        >
          {p.notes
            .filter((n) => n.p >= base && n.p < base + rows)
            .map((n, i) => (
              <button
                key={[n.s, n.p, i].join("-")}
                className={"ds-midi-note" + (chosen === n ? " selected" : "")}
                title={noteName(n.p) + " · " + (n.s + 1)}
                aria-label={noteName(n.p) + ", paso " + (n.s + 1)}
                style={{
                  left: n.s * cell + "%",
                  top: ((base + rows - 1 - n.p) / rows) * 100 + "%",
                  width: Math.min(n.l, steps - n.s) * cell + "%",
                }}
                draggable
                onDragStart={() => setSel(n)}
                onClick={() => {
                  setSel(n);
                  preview(n);
                }}
                onDoubleClick={() => update(p.notes.filter((v) => v !== n))}
                onKeyDown={(e) => {
                  if (e.key === "Delete" || e.key === "Backspace") {
                    e.preventDefault();
                    update(p.notes.filter((v) => v !== n));
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  update(p.notes.filter((v) => v !== n));
                }}
              />
            ))}
          {sel && (
            <i
              className="ds-cursor"
              style={{
                left: sel.s * cell + "%",
                width: cell + "%",
                top: ((base + rows - 1 - sel.p) / rows) * 100 + "%",
              }}
            />
          )}
          {playing && (
            <i
              className="ds-roll-pos"
              style={{ left: (position % steps) * cell + "%" }}
            />
          )}
        </div>
      </div>
      <div className="ds-vel">
        <span>Intensidad</span>
        <div>
          {p.notes.map((n, i) => (
            <b
              key={i}
              style={{ left: n.s * cell + "%", height: n.v * 93 + "%" }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
export function Rack({
  doc,
  track,
  pattern,
  select,
  edit,
  position,
  playing,
  open,
}) {
  const [page, setPage] = useState(0);
  const pages = Math.max(
    ...doc.tracks.map(
      (t) =>
        patternSteps(
          t.patterns.find((p) => p.id === pattern.id) || t.patterns[0],
        ) / 16,
    ),
  );
  const shown = Math.min(page, pages - 1);
  return (
    <div className="ds-rack">
      {pages > 1 && (
        <label>
          Compás{" "}
          <select value={shown} onChange={(e) => setPage(+e.target.value)}>
            {Array.from({ length: pages }, (_, i) => (
              <option key={i} value={i}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      {doc.tracks.map((t) => {
        const p = t.patterns.find((v) => v.id === pattern.id) || t.patterns[0];
        return (
          <div className="ds-rack-row" key={t.id}>
            <button
              className={"ds-led" + (t.mute ? " off" : "")}
              aria-label={"Mute " + t.name}
              onClick={() => edit(t.id, (v) => ({ ...v, mute: !v.mute }))}
            />
            <button
              className="ds-channel"
              style={{ borderLeftColor: t.color }}
              onClick={() => {
                select(t.id, p.id);
                open("piano");
              }}
            >
              {t.name}
            </button>
            {Array.from({ length: 16 }, (_, step) => {
              const s = step + shown * 16,
                hit = p.notes.some((n) => n.s === s);
              return (
                <button
                  disabled={s >= patternSteps(p)}
                  key={s}
                  className={
                    "ds-step" +
                    (Math.floor(s / 4) % 2 ? " alt" : "") +
                    (hit ? " hit" : "") +
                    (playing && position % patternSteps(p) === s ? " now" : "")
                  }
                  aria-label={t.name + " paso " + (s + 1)}
                  aria-pressed={hit}
                  onClick={() => {
                    select(t.id, p.id);
                    edit(t.id, (v) => ({
                      ...v,
                      patterns: v.patterns.map((a) =>
                        a.id !== p.id
                          ? a
                          : {
                              ...a,
                              notes: hit
                                ? a.notes.filter((n) => n.s !== s)
                                : [
                                    ...a.notes,
                                    note(s, t.voice === "Bass" ? 36 : 60),
                                  ],
                            },
                      ),
                    }));
                  }}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
export function Mixer({ doc, track, select, edit, player }) {
  return (
    <div className="ds-mixer">
      {doc.tracks.map((t, i) => (
        <div
          key={t.id}
          className={"ds-strip" + (track.id === t.id ? " focus" : "")}
          style={{ "--tint": t.color }}
        >
          <button onClick={() => select(t.id)}>
            <small>PISTA {String(i + 1).padStart(2, "0")}</small>
            <b>{t.name}</b>
          </button>
          <div className="ds-fader">
            <input
              aria-label={"Volumen " + t.name}
              type="range"
              min="0"
              max="1"
              step=".01"
              value={t.volume}
              onChange={(e) =>
                edit(t.id, (v) => ({ ...v, volume: +e.target.value }))
              }
            />
            <Scope player={player} track={t.id} />
          </div>
          <label>
            Panorama
            <input
              aria-label={"Pan " + t.name}
              type="range"
              min="-1"
              max="1"
              step=".01"
              value={t.pan}
              onChange={(e) =>
                edit(t.id, (v) => ({ ...v, pan: +e.target.value }))
              }
            />
          </label>
          <div>
            {["mute", "solo"].map((k) => (
              <button
                className={"ds-square" + (t[k] ? " lit" : "")}
                key={k}
                aria-pressed={t[k]}
                aria-label={k + " " + t.name}
                onClick={() => edit(t.id, (v) => ({ ...v, [k]: !v[k] }))}
              >
                {k === "mute" ? "M" : "S"}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
export function Channel({ t, edit, toggleFx }) {
  const patch = (key, value) => edit(t.id, (v) => ({ ...v, [key]: value }));
  return (
    <div className="ds-inspector">
      <label>
        Nombre
        <input
          value={t.name}
          maxLength={120}
          onChange={(e) => patch("name", e.target.value || t.voice)}
        />
      </label>
      <label>
        Generador
        <select
          value={t.voice}
          onChange={(e) => patch("voice", e.target.value)}
        >
          {voices.map((v) => (
            <option key={v} value={v}>
              {voiceNames[v] ||
                {
                  triangle: "Triangular",
                  sine: "Senoidal",
                  square: "Cuadrada",
                  sawtooth: "Diente de sierra",
                }[v] ||
                v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Oscilador
        <select value={t.wave} onChange={(e) => patch("wave", e.target.value)}>
          {["triangle", "sine", "square", "sawtooth"].map((v) => (
            <option key={v} value={v}>
              {voiceNames[v] ||
                {
                  triangle: "Triangular",
                  sine: "Senoidal",
                  square: "Cuadrada",
                  sawtooth: "Diente de sierra",
                }[v] ||
                v}
            </option>
          ))}
        </select>
      </label>
      {[
        ["cutoff", "Filtro (Hz)", 100, 18000, 10],
        ["attack", "Ataque (s)", 0.001, 1, 0.001],
        ["release", "Liberación (s)", 0.02, 2, 0.01],
      ].map(([k, n, min, max, step]) => (
        <label key={k}>
          {n}
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={t[k]}
            onChange={(e) => patch(k, +e.target.value)}
          />
          <output>{t[k]}</output>
        </label>
      ))}
      <div className="ds-inserts">
        {fxNames.map((f) => (
          <button
            aria-pressed={t.fx.includes(f)}
            className={t.fx.includes(f) ? "lit" : ""}
            key={f}
            onClick={() => toggleFx(f)}
          >
            <Icon name="fx" />
            {effectNames[f]}
          </button>
        ))}
      </div>
    </div>
  );
}
export function Automation({ doc, t, edit, param, setParam }) {
  const points = pointsFor(t, param);
  const [bar, setBar] = useState(0),
    [level, setLevel] = useState(0.8);
  function setPoint(b, value) {
    setBar(b);
    setLevel(value);
    edit(t.id, (v) =>
      withPoints(
        v,
        param,
        [
          ...pointsFor(v, param).filter((p) => p.bar !== b),
          { bar: b, value },
        ].sort((a, c) => a.bar - c.bar),
      ),
    );
  }
  return (
    <div className="ds-auto-editor">
      <div className="ds-subtools">
        <label>
          Destino
          <select
            aria-label="Destino de automatización"
            value={param}
            onChange={(e) => setParam(e.target.value)}
          >
            {Object.entries(automationLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Compás{" "}
          <input
            type="number"
            min="1"
            max={doc.bars}
            value={bar + 1}
            onChange={(e) =>
              setBar(clamp(+e.target.value - 1, 0, doc.bars - 1))
            }
          />
        </label>
        <label>
          Valor{" "}
          <input
            type="range"
            min="0"
            max="1"
            step=".01"
            value={level}
            onChange={(e) => setLevel(+e.target.value)}
          />
        </label>
        <Tool
          icon="plus"
          label="Añadir punto"
          onClick={() => setPoint(bar, level)}
        />
        <Tool
          icon="erase"
          label="Borrar punto"
          disabled={!points.some((p) => p.bar === bar)}
          onClick={() =>
            edit(t.id, (v) =>
              withPoints(
                v,
                param,
                pointsFor(v, param).filter((p) => p.bar !== bar),
              ),
            )
          }
        />
      </div>
      <svg
        aria-label="Curva de automatización de volumen"
        viewBox="0 0 1000 200"
        preserveAspectRatio="none"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPoint(
            Math.round(
              clamp((e.clientX - r.left) / r.width, 0, 1) * (doc.bars - 1),
            ),
            Math.round(clamp(1 - (e.clientY - r.top) / r.height, 0, 1) * 100) /
              100,
          );
        }}
      >
        <polyline
          points={points
            .map(
              (p) =>
                (p.bar / Math.max(1, doc.bars - 1)) * 1000 +
                "," +
                (195 - p.value * 190),
            )
            .join(" ")}
          fill="none"
          stroke="#b9d995"
          strokeWidth="2"
        />
        {points.map((p) => (
          <circle
            key={p.bar}
            cx={(p.bar / Math.max(1, doc.bars - 1)) * 1000}
            cy={195 - p.value * 190}
            r="5"
            fill="#d3eaaa"
          />
        ))}
      </svg>
    </div>
  );
}
