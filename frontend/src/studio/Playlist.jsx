import { useRef } from "react";
import {
  clipAt,
  gainAt,
  clamp,
  putClip,
  patternSteps,
  automationLabels,
  pointsFor,
} from "./session.js";
import { Icon, MiniNotes, Tool } from "./Controls.jsx";
export function Playlist({
  doc,
  track,
  pattern,
  select,
  edit,
  tool,
  setTool,
  start,
  position,
  zoom,
  setZoom,
  open,
  repeat,
  setRepeat,
  importMidi,
  importAudio,
  addTrack,
}) {
  const drag = useRef(null);
  const beats = Array.from({ length: doc.bars }, (_, i) => i);
  function place(t, bar, pid, count = repeat) {
    edit(t.id, (old) =>
      putClip(old, bar, Math.min(count, doc.bars - bar), pid),
    );
  }
  function cut(t, c) {
    edit(t.id, (old) => ({
      ...old,
      clips: old.clips.filter((k) => k.bar !== c.bar),
    }));
  }
  function action(t, bar, c) {
    const pid = t.id === track.id ? pattern.id : t.patterns[0].id;
    if (tool === "erase") {
      if (c) cut(t, c);
      return;
    }
    if (tool === "select" && c) {
      select(t.id, c.pattern);
      return;
    }
    place(t, bar, pid);
    select(t.id, pid);
  }
  function onDrop(e, t) {
    e.preventDefault();
    const src = drag.current;
    if (!src || src.track !== t.id) return;
    const rect = e.currentTarget.getBoundingClientRect(),
      bar = clamp(
        Math.floor(((e.clientX - rect.left) / rect.width) * doc.bars),
        0,
        doc.bars - 1,
      );
    edit(t.id, (old) =>
      putClip(
        { ...old, clips: old.clips.filter((c) => c.bar !== src.clip.bar) },
        bar,
        Math.min(src.clip.bars, doc.bars - bar),
        src.clip.pattern,
      ),
    );
    drag.current = null;
  }
  return (
    <section className="ds-playlist" aria-label="Arreglo">
      <div className="ds-caption">
        <Icon name="list" />
        <strong>Arreglo</strong>
        <span>Pistas</span>
        <i />
        {[
          ["select", "pointer", "Seleccionar clip"],
          ["draw", "pen", "Dibujar clips"],
          ["erase", "erase", "Borrar clips"],
        ].map(([v, ic, l]) => (
          <Tool
            key={v}
            icon={ic}
            label={l}
            active={v === tool}
            onClick={() => setTool(v)}
          />
        ))}
        <label className="ds-span">
          Clip{" "}
          <select
            aria-label="Duración del clip"
            value={repeat}
            onChange={(e) => setRepeat(+e.target.value)}
          >
            {[1, 2, 4, 8].map((i) => (
              <option key={i} value={i}>
                {i} comp.
              </option>
            ))}
          </select>
        </label>
        <div className="ds-fill" />
        <Tool
          icon="minus"
          label="Alejar arreglo"
          disabled={zoom <= 1}
          onClick={() => setZoom((z) => z - 0.5)}
        />
        <Tool
          icon="plus"
          label="Acercar arreglo"
          disabled={zoom >= 4}
          onClick={() => setZoom((z) => z + 0.5)}
        />
      </div>
      <div className="ds-play-scroll">
        <div
          className="ds-sheet"
          style={{ "--bars": doc.bars, "--zoom": zoom }}
        >
          <div className="ds-sheet-row">
            <div className="ds-headlabel">
              <Icon name="layers" />
              Vista general
            </div>
            <div className="ds-overview">
              {doc.tracks.map((t) => (
                <div key={t.id}>
                  {t.clips.map((c) => (
                    <b
                      key={c.bar}
                      style={{
                        left: (c.bar / doc.bars) * 100 + "%",
                        width: (c.bars / doc.bars) * 100 + "%",
                        background: t.color,
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="ds-sheet-row">
            <div className="ds-headlabel">
              <Icon name="clock" />
              Compás
            </div>
            <div className="ds-ruler">
              {beats.map((b) => (
                <button
                  key={b}
                  title={"Ir al compás " + (b + 1)}
                  onClick={() => start(b * 16)}
                >
                  {(b % 2 === 0 || zoom > 1) && b + 1}
                </button>
              ))}
            </div>
          </div>
          {!doc.tracks.length && (
            <div className="ds-empty">
              <Icon name="wave" size={36} />
              <h2>Arreglo vacío</h2>
              <p>Importa el MIDI de tu banda o añade una pista de audio.</p>
              <div>
                <button onClick={importMidi}>Importar MIDI</button>
                <button onClick={importAudio}>Importar audio</button>
                <button onClick={addTrack}>Añadir pista</button>
              </div>
            </div>
          )}
          {doc.tracks.map((t, i) => (
            <div
              className="ds-lane-group"
              key={t.id}
              style={{ "--tint": t.color }}
            >
              <div className="ds-sheet-row">
                <div
                  className={
                    "ds-track-name" + (t.id === track.id ? " chosen" : "")
                  }
                >
                  <button
                    title={"Editar " + t.name}
                    onClick={() => {
                      select(t.id);
                      open("piano");
                    }}
                  >
                    <small>{String(i + 1).padStart(2, "0")}</small>
                    {t.name}
                  </button>
                  <button
                    aria-label={"Silenciar " + t.name}
                    aria-pressed={t.mute}
                    className="ds-strip-toggle"
                    onClick={() => edit(t.id, (v) => ({ ...v, mute: !v.mute }))}
                  >
                    M
                  </button>
                  <button
                    className="ds-strip-toggle"
                    aria-label={"Solo " + t.name}
                    aria-pressed={t.solo}
                    onClick={() => edit(t.id, (v) => ({ ...v, solo: !v.solo }))}
                  >
                    S
                  </button>
                  <label className="ds-strip-volume">
                    Volumen
                    <input
                      type="range"
                      aria-label={"Volumen de pista " + t.name}
                      min="0"
                      max="1"
                      step=".01"
                      value={t.volume}
                      onChange={(e) =>
                        edit(t.id, (v) => ({ ...v, volume: +e.target.value }))
                      }
                    />
                    <output>{Math.round(t.volume * 100)}%</output>
                  </label>
                </div>
                <div
                  className="ds-lane"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => onDrop(e, t)}
                >
                  {beats.map((bar) => {
                    const c = clipAt(t, bar);
                    if (c && c.bar !== bar) return null;
                    const p = t.patterns.find((p) => p.id === c?.pattern);
                    return (
                      <button
                        draggable={!!c}
                        key={bar}
                        aria-label={
                          t.name +
                          ", compás " +
                          (bar + 1) +
                          (c ? ", " + p.name : ", vacío")
                        }
                        className={c ? "ds-clip" : "ds-rest"}
                        style={{
                          gridColumn: bar + 1 + " / span " + (c?.bars || 1),
                        }}
                        onDragStart={() => {
                          if (c) drag.current = { track: t.id, clip: c };
                        }}
                        onDragEnd={() => (drag.current = null)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          if (c) cut(t, c);
                        }}
                        onClick={() => action(t, bar, c)}
                        onDoubleClick={() => {
                          select(t.id, c?.pattern);
                          open("piano");
                        }}
                      >
                        {c && (
                          <>
                            <span>
                              <Icon name="note" size={10} />
                              {p.name}
                            </span>
                            <MiniNotes
                              notes={p.notes}
                              steps={patternSteps(p)}
                            />
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
              {Object.keys(automationLabels)
                .filter((k) => pointsFor(t, k).length)
                .map((k) => (
                  <div className="ds-sheet-row" key={k}>
                    <div className="ds-track-name auto">
                      <button
                        onClick={() => {
                          select(t.id);
                          open("auto", k);
                        }}
                      >
                        <Icon name="wave" size={12} />
                        {automationLabels[k]}
                      </button>
                    </div>
                    <button
                      className="ds-envelope"
                      title={
                        "Automatizar " + automationLabels[k] + " de " + t.name
                      }
                      onClick={() => {
                        select(t.id);
                        open("auto", k);
                      }}
                    >
                      <svg
                        viewBox={"0 0 " + doc.bars + " 20"}
                        preserveAspectRatio="none"
                      >
                        <polyline
                          points={[
                            ...pointsFor(t, k),
                            { bar: doc.bars, value: gainAt(t, doc.bars, k) },
                          ]
                            .map((p) => p.bar + "," + (19 - p.value * 17))
                            .join(" ")}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                      <span>
                        {t.name} · {automationLabels[k]}
                      </span>
                    </button>
                  </div>
                ))}
            </div>
          ))}
          <div className="ds-sheet-tail">
            <div
              className="ds-playline"
              style={{ left: (position / 16 / doc.bars) * 100 + "%" }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
